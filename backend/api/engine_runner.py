"""Runs the C/OpenMP engine as a subprocess and parses its CSV output.

Each run is a fresh process with its own OMP_* environment, so thread pools and caches from a
previous run (with a different thread count) never influence the next measurement.
All times come from omp_get_wtime() INSIDE the engine; Python/HTTP overhead is never measured.
"""
import os
import subprocess
from config import ENGINE, DEFAULT_SCHEDULE


class EngineError(RuntimeError):
    pass


def run_engine(workload: str, arg: str | int, threads: int, filt: str, reps: int,
               schedule: str = DEFAULT_SCHEDULE, out_path: str | None = None) -> list[dict]:
    """threads = 0 → sequential baseline. `arg` is size (big), count (batch) or a PPM path (file).
    Returns one dict per repetition."""
    if not ENGINE.exists():
        raise EngineError(f"engine binary not found at {ENGINE} – run `make` in backend/engine/")
    env = dict(os.environ,
               OMP_NUM_THREADS=str(max(threads, 1)),
               OMP_PROC_BIND="false",
               OMP_DYNAMIC="false")
    cmd = [str(ENGINE), workload, str(arg), str(threads), filt, str(reps), schedule]
    if out_path:
        cmd.append(out_path)
    proc = subprocess.run(cmd, capture_output=True, text=True, env=env, timeout=1800)
    if proc.returncode != 0:
        raise EngineError(proc.stderr.strip() or f"engine exited with {proc.returncode}")
    runs = []
    for line in proc.stdout.strip().splitlines():
        w, f, t, r, time_s, checksum = line.split(",")
        runs.append({"workload": w, "filter": f, "threads": int(t), "run": int(r),
                     "schedule": schedule if int(t) > 0 else "sequential",
                     "time_s": float(time_s), "checksum": checksum})
    if not runs:
        raise EngineError("engine produced no output")
    return runs
