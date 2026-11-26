"""FIFO job queue with exactly ONE worker thread.

Why one worker: if two engine processes ran at the same time they would compete for the same
CPU cores, and an "8-thread" run would only get part of the machine – every speedup number would
be wrong. So jobs run strictly one after another; the HTTP server itself stays responsive.

Job kinds
  compare    sequential + one (threads, schedule)            → speedup for one configuration
  sweep      sequential + many thread counts (one schedule)   → strong-scaling curve
  schedules  sequential + one thread count × many schedules   → static vs dynamic vs guided
Finished jobs are appended to data/jobs.jsonl and reloaded on restart (history survives).
"""
import itertools
import json
import queue
import threading
import time
import traceback

import images
from config import JOBS_LOG
from engine_runner import run_engine
from metrics import pixels_of, summarize

_jobs: dict[str, dict] = {}
_q: "queue.Queue[str]" = queue.Queue()
_lock = threading.Lock()


# ------------------------------------------------------------------ persistence
def _load_history():
    if not JOBS_LOG.exists():
        return 0
    max_id = 0
    for line in JOBS_LOG.read_text().splitlines():
        try:
            j = json.loads(line)
        except json.JSONDecodeError:
            continue
        _jobs[j["id"]] = j
        digits = "".join(ch for ch in j["id"] if ch.isdigit())
        max_id = max(max_id, int(digits or 0))
    return max_id


def _persist(job: dict):
    with open(JOBS_LOG, "a") as f:
        f.write(json.dumps({k: v for k, v in job.items() if k != "steps"}) + "\n")


_ids = itertools.count(_load_history() + 1)


# ------------------------------------------------------------------ submit
def _new(kind: str, params: dict, steps: list[dict]) -> dict:
    jid = f"{kind[0]}{next(_ids)}"
    job = {"id": jid, "kind": kind, "params": params, "status": "queued",
           "created": time.time(), "started": None, "finished": None,
           "progress": {"done": 0, "total": len(steps), "current": None},
           "steps": steps, "runs": [], "result": None, "error": None}
    with _lock:
        _jobs[jid] = job
    _q.put(jid)
    return _public(job)


def _base(workload, n, image_id, filt, reps):
    p = {"workload": workload, "n": n, "filter": filt, "reps": reps}
    if workload == "file":
        meta = images.get_upload(image_id or "")
        if not meta:
            raise ValueError("unknown image_id – upload an image first")
        p.update(image_id=image_id, n=meta["pixels"], width=meta["width"], height=meta["height"],
                 input_preview_url=meta["preview_url"])
    return p


def submit_compare(workload, n, image_id, threads, filt, reps, schedule) -> dict:
    p = _base(workload, n, image_id, filt, reps) | {"threads": threads, "schedule": schedule}
    out = workload == "file"
    return _new("compare", p, [{"threads": 0, "schedule": schedule, "out": False},
                               {"threads": threads, "schedule": schedule, "out": out}])


def submit_sweep(workload, n, image_id, thread_list, filt, reps, schedule) -> dict:
    ts = sorted(set(thread_list))
    p = _base(workload, n, image_id, filt, reps) | {"threads": ts, "schedule": schedule}
    steps = [{"threads": 0, "schedule": schedule, "out": False}]
    steps += [{"threads": t, "schedule": schedule, "out": workload == "file" and t == ts[-1]} for t in ts]
    return _new("sweep", p, steps)


def submit_schedules(workload, n, image_id, threads, filt, reps, schedules) -> dict:
    if workload == "batch":
        raise ValueError("schedule comparison applies to row-parallel workloads (big, file)")
    ss = list(dict.fromkeys(schedules))
    p = _base(workload, n, image_id, filt, reps) | {"threads": threads, "schedules": ss}
    steps = [{"threads": 0, "schedule": ss[0], "out": False}]
    steps += [{"threads": threads, "schedule": s, "out": False} for s in ss]
    return _new("schedules", p, steps)


# ------------------------------------------------------------------ query
def _public(job: dict) -> dict:
    out = {k: v for k, v in job.items() if k != "steps"}
    out["queue_position"] = _position(job["id"])
    if job["status"] == "running" and job["started"]:
        out["elapsed_s"] = time.time() - job["started"]
    elif job["finished"] and job["started"]:
        out["elapsed_s"] = job["finished"] - job["started"]
    return out


def get(jid: str) -> dict | None:
    job = _jobs.get(jid)
    return _public(job) if job else None


def list_jobs(limit: int = 50) -> list[dict]:
    ids = sorted(_jobs, key=lambda j: _jobs[j]["created"], reverse=True)[:limit]
    return [_public(_jobs[j]) for j in ids]


def cancel(jid: str) -> bool:
    job = _jobs.get(jid)
    if job and job["status"] == "queued":
        job["status"] = "cancelled"
        job["finished"] = time.time()
        _persist(job)
        return True
    return False


def queue_state() -> dict:
    running = [j for j in _jobs.values() if j["status"] == "running"]
    queued = [j for j in _jobs.values() if j["status"] == "queued"]
    return {"running": running[0]["id"] if running else None, "queued": len(queued)}


def _position(jid: str) -> int | None:
    if _jobs[jid]["status"] != "queued":
        return None
    queued = [j for j in list(_q.queue) if _jobs[j]["status"] == "queued"]
    return queued.index(jid) + 1 if jid in queued else None


# ------------------------------------------------------------------ worker
def _execute(job: dict):
    p = job["params"]
    arg = images.ppm_path(p["image_id"]) if p["workload"] == "file" else p["n"]
    out_ppm = images.output_paths(job["id"])[0]
    for i, st in enumerate(job["steps"]):
        label = "sequential baseline" if st["threads"] == 0 else f"{st['threads']} threads · {st['schedule']}"
        job["progress"]["current"] = label
        job["runs"] += run_engine(p["workload"], arg, st["threads"], p["filter"], p["reps"],
                                  st["schedule"], out_ppm if st["out"] else None)
        job["progress"]["done"] = i + 1

    seq = [r["time_s"] for r in job["runs"] if r["threads"] == 0]
    par: dict = {}
    for r in job["runs"]:
        if r["threads"] > 0:
            key = (r["threads"], r["schedule"]) if job["kind"] == "schedules" else r["threads"]
            par.setdefault(key, []).append(r["time_s"])
    pixels = pixels_of(p["workload"], p["n"])
    rows = summarize(seq, par, pixels, p["n"] if p["workload"] == "batch" else None)
    best = max(rows[1:], key=lambda r: r["speedup"]) if len(rows) > 1 else rows[0]
    result = {"rows": rows, "verified": len({r["checksum"] for r in job["runs"]}) == 1,
              "best": {"label": best["label"], "speedup": best["speedup"], "time_s": best["time_s"]},
              "pixels": pixels}
    if any(st["out"] for st in job["steps"]):
        result |= images.finalize_output(job["id"])
    job["result"] = result


def _worker():
    while True:
        jid = _q.get()
        job = _jobs[jid]
        if job["status"] == "cancelled":
            continue
        job["status"], job["started"] = "running", time.time()
        try:
            _execute(job)
            job["status"] = "done"
        except Exception as e:  # noqa: BLE001 – report any engine failure to the UI
            job["status"], job["error"] = "error", str(e)
            traceback.print_exc()
        finally:
            job["finished"] = time.time()
            job["progress"]["current"] = None
            _persist(job)


threading.Thread(target=_worker, daemon=True, name="engine-worker").start()
