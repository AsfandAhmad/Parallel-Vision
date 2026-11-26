# Parallel Vision: Parallel Image Convolution with OpenMP

PDC semester project by Taha Raza (23k-0861), Asfand Ahmed (23k-0698) and Asad ur Rehman (23k-0902).

Gaussian blur, sharpening and Sobel edge detection, implemented sequentially and in parallel with
**OpenMP**. They are benchmarked on a 20000 × 20000 image and on a 500-image batch, and
demonstrated through a separate **backend** (FastAPI + C engine) and a **SaaS-style web frontend** (HTML/CSS/JS, no build step).

## Run (two terminals)

```bash
backend/run.sh      # builds the engine, creates backend/.venv, API on http://localhost:8010 (docs: /docs)
frontend/run.sh     # web UI on http://localhost:8501 (Python standard library only)
```

The two parts are independent. Each has its own start script (only the backend needs a Python environment), and they
talk only over HTTP (the frontend server forwards `/api` calls). On different machines:
`HOST=0.0.0.0 backend/run.sh` and `PARALLELLAB_API=http://<backend-ip>:8010 HOST=0.0.0.0 frontend/run.sh`.

## Layout

| Path | Contents |
|---|---|
| `backend/engine/` | `photofilter.c` (C + OpenMP), `benchmark.sh`, `plot.py`, `build_report.py`, results, plots, samples |
| `backend/api/` | FastAPI: job queue (one job at a time), metrics, uploads |
| `frontend/` | Parallel Vision web app: dashboard, new run (live progress, before/after), benchmarks, runs history, reports, system · dark/light theme · Ctrl+K command palette |
| `report/` | `report.pdf`, `report.docx` (+ UI screenshots) |
| `steps/` | step-by-step implementation guide (01 … 09) |
| `explanation.md`, `architecture.md` | parallel design and system architecture |

## Headline results (i5-1235U, 12 hardware threads)

| Workload | Sequential | Best parallel | Speedup |
|---|---|---|---|
| Gaussian 5×5, 20000² | 17.31 s | 4.11 s (12 threads) | **4.21×** |
| Sobel edge, 20000² | 7.69 s | 1.93 s (8 threads) | 3.98× |
| Sharpen 3×3, 20000² | 5.02 s | 1.36 s (8 threads) | 3.70× |
| Sharpen, 500 × 2000² batch | 31.4 s | 8.69 s (12 threads) | 3.62× |

Every parallel output is byte-identical to the sequential output (checksum verified).

## Image credits

The sample photos (`backend/engine/library/`, `frontend/public/img/photos/`) come from the
[NASA Image and Video Library](https://images.nasa.gov): ISS and Space Shuttle Earth
observations and a James Webb Space Telescope mirror segment. NASA images are generally not
copyrighted; NASA does not endorse this project. The full list with NASA IDs is in
`frontend/public/img/photos/credits.json` and on the app's System page.
