"""Speedup, efficiency, Karp–Flatt serial fraction and throughput."""
import csv
import statistics
from config import RESULTS_CSV, BATCH_IMAGE_PIXELS


def speedup(t_seq: float, t_par: float) -> float:
    return t_seq / t_par if t_par > 0 else 0.0


def efficiency(s: float, p: int) -> float:
    return s / p if p > 0 else 0.0


def karp_flatt(s: float, p: int) -> float | None:
    """Experimentally determined serial fraction e = (1/S − 1/p) / (1 − 1/p)."""
    if p <= 1 or s <= 0:
        return None
    return (1 / s - 1 / p) / (1 - 1 / p)


def pixels_of(workload: str, n: int) -> int:
    """Pixels processed by one engine run (for megapixels/second)."""
    if workload == "batch":
        return n * BATCH_IMAGE_PIXELS
    if workload == "big":
        return n * n
    return n                      # file: n is already the pixel count


def _row(threads: int, label: str, times: list[float], t_seq: float, pixels: int, images: int | None) -> dict:
    t = statistics.median(times)
    s = speedup(t_seq, t)
    row = {"threads": threads, "label": label, "time_s": t, "speedup": s,
           "efficiency": efficiency(s, threads) if threads else 1.0,
           "karp_flatt": karp_flatt(s, threads) if threads else None,
           "mpix_per_s": pixels / t / 1e6 if t > 0 else None,
           "runs": len(times), "stdev_s": statistics.stdev(times) if len(times) > 1 else 0.0}
    if images:
        row["images_per_s"] = images / t if t > 0 else None
    return row


def summarize(seq_times: list[float], par: dict, pixels: int = 0, images: int | None = None) -> list[dict]:
    """par: key → list of times, where key is a thread count (int) or (threads, schedule).
    Returns one row per configuration (sequential first)."""
    t_seq = statistics.median(seq_times)
    rows = [_row(0, "Sequential", seq_times, t_seq, pixels, images)]
    for key in sorted(par, key=lambda k: (k if isinstance(k, int) else k[0], str(k))):
        threads, sched = (key, None) if isinstance(key, int) else key
        r = _row(threads, f"{threads}" if sched is None else f"{threads} · {sched}", par[key], t_seq, pixels, images)
        if sched is not None:
            r["schedule"] = sched
        rows.append(r)
    return rows


def official_results() -> dict:
    """Reads engine/results.csv (the full 20k / 500-image benchmark from Step 7)."""
    if not RESULTS_CSV.exists():
        return {"series": []}
    data, checks = {}, {}
    for r in csv.DictReader(open(RESULTS_CSV)):
        key = (r["workload"], r["filter"])
        data.setdefault(key, {}).setdefault(int(r["threads"]), []).append(float(r["time_s"]))
        checks.setdefault(key, set()).add(r["checksum"])
    series = []
    for (w, f), d in data.items():
        if 0 not in d:
            continue
        par = {t: v for t, v in d.items() if t > 0}
        n = 20000 if w == "big" else 500
        series.append({"workload": w, "filter": f, "n": n, "verified": len(checks[(w, f)]) == 1,
                       "rows": summarize(d[0], par, pixels_of(w, n), n if w == "batch" else None)})
    return {"series": series}
