"""PDC Project – Backend API (FastAPI).

Run:  backend/run.sh   (or: cd backend/api && ../.venv/bin/uvicorn app:app --port 8010)
Docs: http://localhost:8010/docs

The API contains NO image processing logic of its own. Every filter run is done by the C/OpenMP
engine (backend/engine/photofilter), started as a subprocess by the single-worker job queue.
"""
import os
import platform
import subprocess
from typing import Literal

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

import images
import job_queue
from config import (DATA_DIR, DEFAULT_SCHEDULE, ENGINE, FILTERS, FRONTEND_DIST, MAX_REPEATS,
                    MAX_THREADS, MAX_UPLOAD_BYTES, LIBRARY_DIR, PLOTS_DIR, RESULTS_CSV, SAMPLES_DIR, SCHEDULES,
                    WORKLOADS)
from metrics import official_results

app = FastAPI(title="Parallel Vision – OpenMP Image Convolution API", version="2.0")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://localhost:8501"],
                   allow_methods=["*"], allow_headers=["*"])

Filter = Literal["blur", "sharpen", "edge"]
Workload = Literal["big", "batch", "file"]
_SCHED_KINDS = ("static", "dynamic", "guided")


def _valid_schedule(s: str) -> str:
    kind, _, chunk = s.partition(",")
    if kind not in _SCHED_KINDS or (chunk and (not chunk.isdigit() or not 1 <= int(chunk) <= 4096)):
        raise ValueError(f"schedule must be one of {_SCHED_KINDS} with optional ',chunk' (1–4096), got '{s}'")
    return s


class _Base(BaseModel):
    workload: Workload = "big"
    n: int = Field(4000, description="image size (big) or number of images (batch); ignored for file")
    image_id: str | None = Field(None, description="uploaded image id (workload=file)")
    filter: Filter = "blur"
    repeats: int = Field(1, ge=1, le=MAX_REPEATS)

    @model_validator(mode="after")
    def _check_n(self):
        if self.workload == "file":
            if not self.image_id:
                raise ValueError("image_id is required for workload 'file'")
            return self
        w = WORKLOADS[self.workload]
        if not w["min"] <= self.n <= w["max"]:
            raise ValueError(f"n must be between {w['min']} and {w['max']} for workload '{self.workload}'")
        return self


class JobRequest(_Base):
    threads: int = Field(8, ge=1, le=MAX_THREADS)
    schedule: str = DEFAULT_SCHEDULE

    @model_validator(mode="after")
    def _sched(self):
        _valid_schedule(self.schedule)
        return self


class SweepRequest(_Base):
    threads: list[int] = Field(default_factory=lambda: [1, 2, 4, 8, 12, 16])
    schedule: str = DEFAULT_SCHEDULE

    @model_validator(mode="after")
    def _check(self):
        if not self.threads or len(self.threads) > 16 or any(t < 1 or t > MAX_THREADS for t in self.threads):
            raise ValueError(f"threads must be 1–16 values in 1..{MAX_THREADS}")
        _valid_schedule(self.schedule)
        return self


class ScheduleRequest(_Base):
    threads: int = Field(12, ge=1, le=MAX_THREADS)
    schedules: list[str] = Field(default_factory=lambda: ["static", "dynamic,16", "guided"])

    @model_validator(mode="after")
    def _check(self):
        if self.workload == "batch":
            raise ValueError("schedule comparison applies to row-parallel workloads: 'big' or 'file'")
        if not 1 <= len(self.schedules) <= 8:
            raise ValueError("give 1–8 schedules")
        for s in self.schedules:
            _valid_schedule(s)
        return self


def _submit(fn, *args):
    try:
        return fn(*args)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


# ------------------------------------------------------------------ system / metadata
def _lscpu() -> dict:
    try:
        out = subprocess.run(["lscpu"], capture_output=True, text=True).stdout
        return {k.strip(): v.strip() for k, v in (l.split(":", 1) for l in out.splitlines() if ":" in l)}
    except FileNotFoundError:
        return {}


@app.get("/api/health")
def health():
    return {"ok": True, "engine_built": ENGINE.exists(), "queue": job_queue.queue_state()}


@app.get("/api/system")
def system():
    cpu = _lscpu()
    cores = int(cpu.get("Core(s) per socket", 0) or 0) * int(cpu.get("Socket(s)", 1) or 1)
    mem = None
    try:
        mem = round(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2**30, 1)
    except (ValueError, OSError):
        pass
    return {
        "cpu_model": cpu.get("Model name", platform.processor()),
        "logical_cpus": os.cpu_count(),
        "physical_cores": cores or None,
        "threads_per_core": cpu.get("Thread(s) per core"),
        "max_mhz": cpu.get("CPU max MHz"),
        "l1d_cache": cpu.get("L1d cache"), "l2_cache": cpu.get("L2 cache"), "l3_cache": cpu.get("L3 cache"),
        "memory_gb": mem,
        "os": f"{platform.system()} {platform.release()}",
        "max_threads_allowed": MAX_THREADS,
        "engine_built": ENGINE.exists(),
    }


@app.get("/api/meta")
def meta():
    """Everything the UI needs to build its forms."""
    return {"filters": FILTERS, "workloads": WORKLOADS, "schedules": SCHEDULES,
            "default_schedule": DEFAULT_SCHEDULE, "max_threads": MAX_THREADS, "max_repeats": MAX_REPEATS}


@app.get("/api/filters")
def filters():
    return FILTERS


@app.get("/api/workloads")
def workloads():
    return WORKLOADS


# ------------------------------------------------------------------ uploads
@app.post("/api/images", status_code=201)
async def upload_image(file: UploadFile = File(...)):
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, f"file larger than {MAX_UPLOAD_BYTES // 2**20} MB")
    try:
        return images.save_upload(data, file.filename or "upload")
    except images.ImageError as e:
        raise HTTPException(422, str(e)) from e


@app.get("/api/library")
def library():
    """Sample photos (NASA, public domain) that can be filtered without uploading."""
    return images.library()


@app.post("/api/library/{slug}")
def use_library(slug: str):
    try:
        return images.use_library(slug)
    except images.ImageError as e:
        raise HTTPException(404, str(e)) from e


@app.get("/api/images")
def list_images():
    return images.list_uploads()


# ------------------------------------------------------------------ jobs
@app.post("/api/jobs", status_code=202)
def create_job(req: JobRequest):
    """Sequential baseline + one parallel configuration → speedup, efficiency, verified."""
    return _submit(job_queue.submit_compare, req.workload, req.n, req.image_id, req.threads,
                   req.filter, req.repeats, req.schedule)


@app.post("/api/benchmarks", status_code=202)
def create_benchmark(req: SweepRequest):
    """Strong-scaling sweep: sequential first, then each thread count."""
    return _submit(job_queue.submit_sweep, req.workload, req.n, req.image_id, req.threads,
                   req.filter, req.repeats, req.schedule)


@app.post("/api/schedules", status_code=202)
def create_schedule_comparison(req: ScheduleRequest):
    """Same thread count, different OpenMP loop schedules (static / dynamic / guided)."""
    return _submit(job_queue.submit_schedules, req.workload, req.n, req.image_id, req.threads,
                   req.filter, req.repeats, req.schedules)


@app.get("/api/jobs")
def list_jobs(limit: int = 50):
    return job_queue.list_jobs(limit)


@app.get("/api/jobs/{jid}")
def get_job(jid: str):
    job = job_queue.get(jid)
    if not job:
        raise HTTPException(404, "job not found")
    return job


@app.delete("/api/jobs/{jid}")
def cancel_job(jid: str):
    if not job_queue.cancel(jid):
        raise HTTPException(409, "only queued jobs can be cancelled")
    return {"cancelled": jid}


# ------------------------------------------------------------------ official results (Step 7)
@app.get("/api/results")
def results():
    return official_results()


@app.get("/api/results/csv")
def results_csv():
    if not RESULTS_CSV.exists():
        raise HTTPException(404, "run backend/engine/benchmark.sh first")
    return FileResponse(RESULTS_CSV, media_type="text/csv", filename="results.csv")


@app.get("/api/report")
def report_pdf():
    pdf = DATA_DIR.parent.parent / "report" / "report.pdf"
    if not pdf.exists():
        raise HTTPException(404, "build the report with backend/engine/build_report.py first")
    return FileResponse(pdf, media_type="application/pdf", filename="PDC_OpenMP_Report.pdf")


@app.get("/api/samples")
def samples():
    names = ["original", "blur", "sharpen", "edge"]
    return [{"name": n, "url": f"/samples/{n}.png"} for n in names if (SAMPLES_DIR / f"{n}.png").exists()]


# ------------------------------------------------------------------ static files
app.mount("/plots", StaticFiles(directory=PLOTS_DIR, check_dir=False), name="plots")
app.mount("/samples", StaticFiles(directory=SAMPLES_DIR, check_dir=False), name="samples")
app.mount("/library", StaticFiles(directory=LIBRARY_DIR, check_dir=False), name="library")
app.mount("/data", StaticFiles(directory=DATA_DIR), name="data")
if FRONTEND_DIST.exists():
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
