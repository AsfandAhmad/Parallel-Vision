"""Paths and limits for the API layer."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent   # PDC_Project/
BACKEND = ROOT / "backend"
CODE = BACKEND / "engine"                              # C + OpenMP engine
ENGINE = CODE / "photofilter"                          # the C + OpenMP compute engine
RESULTS_CSV = CODE / "results.csv"                     # official benchmark (Step 7)
SUMMARY_JSON = CODE / "summary.json"
PLOTS_DIR = CODE / "plots"
SAMPLES_DIR = CODE / "samples"
LIBRARY_DIR = CODE / "library"                         # NASA sample photos (public domain)
FRONTEND_DIST = ROOT / "frontend" / "dist"

DATA_DIR = BACKEND / "data"                            # runtime data (uploads, outputs, history)
UPLOAD_DIR = DATA_DIR / "uploads"
OUTPUT_DIR = DATA_DIR / "outputs"
JOBS_LOG = DATA_DIR / "jobs.jsonl"
for d in (UPLOAD_DIR, OUTPUT_DIR):
    d.mkdir(parents=True, exist_ok=True)

FILTERS = {
    "blur":    {"label": "Gaussian blur 5×5", "kernel": [[1, 4, 6, 4, 1], [4, 16, 24, 16, 4], [6, 24, 36, 24, 6], [4, 16, 24, 16, 4], [1, 4, 6, 4, 1]], "scale": "1/256", "macs": 25},
    "sharpen": {"label": "Sharpen 3×3",       "kernel": [[0, -1, 0], [-1, 5, -1], [0, -1, 0]], "scale": "1", "macs": 9},
    "edge":    {"label": "Sobel edge 3×3",    "kernel": [[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]], "kernel_y": [[-1, -2, -1], [0, 0, 0], [1, 2, 1]], "scale": "√(Gx²+Gy²)", "macs": 18},
}
WORKLOADS = {
    "big":   {"label": "Synthetic large image (rows split across threads)", "param": "size",  "min": 500, "max": 20000, "default": 4000},
    "batch": {"label": "Batch of 2000×2000 images (images split across threads)", "param": "count", "min": 1, "max": 500, "default": 48},
    "file":  {"label": "Your uploaded image (rows split across threads)", "param": "image_id", "min": 0, "max": 0, "default": 0},
}
SCHEDULES = ["dynamic,16", "static", "guided", "dynamic,1", "dynamic,64", "static,16", "guided,4"]
DEFAULT_SCHEDULE = "dynamic,16"
BATCH_IMAGE_PIXELS = 2000 * 2000

MAX_THREADS = 16
MAX_REPEATS = 5
MAX_UPLOAD_PIXELS = 60_000_000          # ~60 MP (≈180 MB RGB in memory, ×2 for output)
MAX_UPLOAD_BYTES = 80 * 1024 * 1024
PREVIEW_MAX_SIDE = 1600                 # PNG previews sent to the browser
