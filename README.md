# Parallel Vision

Parallel image convolution with **OpenMP**. Parallel Vision applies Gaussian blur, sharpening and
Sobel edge detection to very large images. It runs each filter once on a single thread and once on
many threads, and checks that both produce exactly the same output.

On a 12-thread laptop CPU (Intel i5-1235U), a 5×5 Gaussian blur of a 20000 × 20000 RGB image
(400 million pixels) drops from **17.31 s** on one thread to **4.11 s** on 12 threads (**4.21×**).

Semester project for *Parallel and Distributed Computing* by Taha Raza (23k-0861), Asfand Ahmed
(23k-0698) and Asad ur Rehman (23k-0902).

---

## How it works

Every output pixel of a convolution is a weighted sum of its neighbours in the input image. No
output pixel depends on another, so the work splits cleanly across threads:

- **One large image:** `#pragma omp parallel for schedule(runtime)` splits the image rows across
  threads. Each thread reads the shared input, including the neighbouring rows it needs, and writes
  only its own output rows. That means no locks and no atomics.
- **A batch of images:** `#pragma omp parallel for schedule(dynamic,1)` gives each thread whole
  images. Each thread writes into its own output buffer.
- **Verification:** a checksum of the output, computed with `reduction(+:s)`, must match the
  sequential run.
- **Loop schedule:** `static`, `dynamic` or `guided` is chosen when you run the program, not when you
  compile it. That lets you compare schedules without recompiling.

The project has three parts, which run as separate programs:

| Part | Folder | What it does |
|---|---|---|
| Engine | `backend/engine/` | `photofilter.c`: all filtering, sequential and parallel (C11 + OpenMP) |
| Backend | `backend/api/` | FastAPI server. Runs the engine with a chosen thread count, one job at a time, and computes speedup, efficiency and throughput |
| Frontend | `frontend/` | Web app (HTML/CSS/JS, no build step). Start runs, watch progress, compare results |

---

## Requirements

- Linux (tested on Ubuntu 24.04) or macOS with Homebrew GCC
- **GCC with OpenMP** (`gcc -fopenmp`) and `make`
- **Python 3.10+** with `venv`

```bash
# Ubuntu / Debian
sudo apt install build-essential python3 python3-venv
```

On macOS, Apple's `clang` does not ship OpenMP. Install GCC with `brew install gcc` and build with
`make CC=gcc-14` (use the version Homebrew installed).

---

## Run the project

Open two terminals in the project folder.

**Terminal 1: backend**
```bash
backend/run.sh
```
On first start this compiles the engine, creates `backend/.venv` and installs the Python packages.
The API runs on http://localhost:8010, with interactive docs at http://localhost:8010/docs.

**Terminal 2: frontend**
```bash
frontend/run.sh
```
Open **http://localhost:8501**. The frontend needs only Python's standard library.

### Using the app

- **New run:** pick a sample photo, upload your own image, or choose a synthetic size. Then pick a
  filter, a thread count and a loop schedule, and press **Run**. You get the sequential time, the
  parallel time, the speedup and efficiency, and a before/after view.
- **Benchmarks:** thread-scaling sweeps, a loop-schedule comparison and batch throughput.
- **Runs:** history of all runs. Click a row for details.
- **Reports:** the official benchmark results with charts and a CSV download.
- Press **Ctrl+K** for the command palette.

### Options

```bash
PORT=9000 backend/run.sh                                  # API on another port
HOST=0.0.0.0 backend/run.sh                               # make the API reachable from other machines
PARALLELLAB_API=http://<backend-ip>:8010 frontend/run.sh  # frontend talking to a remote backend
HOST=0.0.0.0 PORT=8600 frontend/run.sh                    # expose the UI on the network
```

---

## Use the engine directly

```bash
cd backend/engine
make                                   # gcc -O3 -march=native -fopenmp

# ./photofilter <mode> <size|count|file> <threads> <filter> <repetitions> [schedule]
#   threads 0 = sequential baseline · filter: blur | sharpen | edge · schedule: static | dynamic,16 | guided ...
./photofilter big 20000 0 blur 1                    # sequential, 20000 x 20000 image
./photofilter big 20000 12 blur 3 dynamic,16        # 12 threads, 3 repetitions
./photofilter batch 500 12 sharpen 1                # 500 images of 2000 x 2000
./photofilter file input.ppm 8 edge 1 dynamic,16 out.ppm
```

Each repetition prints one CSV line: `workload,filter,threads,run,time_s,checksum`. The checksum is
the same for every thread count when the parallel output matches the sequential one.

A 20000 × 20000 run needs about 2.4 GB of RAM. Use a smaller size such as `8000` on machines with
less memory.

### Reproduce the benchmark

```bash
cd backend/engine
./benchmark.sh                         # 3 filters on 20000², batch of 500; 1–16 threads → results.csv (about 12 min)
./schedule_bench.sh                    # static / dynamic / guided on 12000², 12 threads → schedule_results.csv
../.venv/bin/python plot.py            # speedup, efficiency and time graphs → plots/, summary.json
```

---

## Results

Intel i5-1235U (2 performance cores + 8 efficiency cores, 12 hardware threads), 16 GB RAM,
GCC 13.3, `-O3 -march=native -fopenmp`. Median of 3 runs (2 for the batch).

| Workload | Sequential | Best parallel | Speedup |
|---|---|---|---|
| Gaussian blur 5×5, 20000² | 17.31 s | 4.11 s (12 threads) | **4.21×** |
| Sobel edge, 20000² | 7.69 s | 1.93 s (8 threads) | 3.98× |
| Sharpen 3×3, 20000² | 5.02 s | 1.36 s (8 threads) | 3.70× |
| Sharpen, 500 × 2000² batch | 31.4 s | 8.69 s (12 threads) | 3.62× |

Every parallel run produced output identical to the sequential run. Speedup flattens after about
8 threads. Only 2 of the 10 cores are performance cores, and the shared memory bandwidth and the
15 W power limit cap the rest. On a 12000² blur with 12 threads, `dynamic` scheduling was about 5%
faster than `static` (5.05× vs 4.82×).

---

## Project structure

```
backend/
├── run.sh                 start the backend (build engine, create venv, start API)
├── engine/
│   ├── photofilter.c      the C + OpenMP engine
│   ├── Makefile
│   ├── benchmark.sh       main benchmark → results.csv
│   ├── schedule_bench.sh  loop-schedule experiment → schedule_results.csv
│   ├── plot.py            graphs → plots/
│   ├── library/           sample photos used by the app
│   └── samples/           before/after crops of the synthetic image
└── api/
    ├── app.py             HTTP routes
    ├── job_queue.py       one-at-a-time job queue
    ├── engine_runner.py   runs the engine with OMP_NUM_THREADS
    ├── metrics.py         speedup, efficiency, Karp–Flatt
    ├── images.py          uploads and sample photos
    └── config.py
frontend/
├── run.sh                 start the frontend
├── server.py              serves the app and forwards /api to the backend
└── public/                index.html, css/, js/, img/
```

---

## Image credits

The sample photos in `backend/engine/library/` and `frontend/public/img/photos/` are Earth
observation photos from the International Space Station and the Space Shuttle, plus a James Webb
Space Telescope mirror segment. They come from the
[NASA Image and Video Library](https://images.nasa.gov). NASA images are generally not copyrighted.
NASA does not endorse this project. The full list with NASA IDs is in
`frontend/public/img/photos/credits.json`.
