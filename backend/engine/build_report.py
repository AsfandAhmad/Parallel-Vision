"""Builds report/report.html (then converted to PDF / DOCX with LibreOffice).

Structure (as required): Abstract · Introduction · Dataset Description · Methodology ·
Implementation (code screenshots with PDC concepts highlighted) · Results · Observations and Conclusion.
Every number comes from the measured data files in this folder:
  summary.json          official benchmark (from results.csv, via plot.py)
  schedule_results.csv  loop-schedule experiment (schedule_bench.sh)
  photo_results.json    engine runs on NASA photos (from the web app)
"""
import base64, csv, json, os, platform, statistics, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
REPORT = os.path.join(ROOT, "report")

S = json.load(open(os.path.join(HERE, "summary.json")))
summ, ver = S["summary"], S["verified"]
photos = json.load(open(os.path.join(HERE, "photo_results.json")))
library = json.load(open(os.path.join(HERE, "library", "library.json")))
n_runs = sum(1 for _ in open(os.path.join(HERE, "results.csv"))) - 1

sched = {}
for r in csv.DictReader(open(os.path.join(HERE, "schedule_results.csv"))):
    sched.setdefault(r["schedule"], []).append(float(r["time_s"]))
sched_seq = statistics.median(sched["sequential"])
sched_rows = [(k, statistics.median(v), min(v), max(v)) for k, v in sched.items() if k != "sequential"]
sched_ok = len({r["checksum"] for r in csv.DictReader(open(os.path.join(HERE, "schedule_results.csv")))}) == 1

cpu = subprocess.run("lscpu | grep 'Model name' | cut -d: -f2", shell=True, capture_output=True, text=True).stdout.strip()
gcc = subprocess.run("gcc --version | head -1", shell=True, capture_output=True, text=True).stdout.strip()


# ------------------------------------------------------------------ helpers
def b64(path):
    return base64.b64encode(open(path, "rb").read()).decode()

def fig(path, caption, max_w=560, border=True, scale=None):
    """Embeds an image with explicit width AND height (keeps the aspect ratio in LibreOffice).
    max_w: largest width in CSS px (page text width is about 640 px). scale: fixed px-per-px factor
    (used for code screenshots so the code text has the same size in every figure)."""
    if not os.path.exists(path):
        return ""
    from PIL import Image
    w0, h0 = Image.open(path).size
    w = min(max_w, round(w0 * scale)) if scale else min(max_w, w0)
    h = round(h0 * w / w0)
    mime = "image/png" if path.endswith(".png") else "image/jpeg"
    bd = "border:1px solid #bbb;" if border else ""
    return (f'<p class="c" align="center" style="margin:10px 0 14px;page-break-inside:avoid"><img src="data:{mime};base64,{b64(path)}" width="{w}" height="{h}" '
            f'style="width:{w}px;height:{h}px;{bd}"/><br/><span class="cap">{caption}</span></p>')

def code_fig(name, caption):
    return fig(os.path.join(REPORT, 'code', name), caption, max_w=640, scale=0.5)

def row(key, t):
    return next(r for r in summ[key] if r[0] == t)

def kf(s, p):
    return (1 / s - 1 / p) / (1 - 1 / p) if p > 1 else None

T = "<table width='100%' border='1' cellpadding='2' cellspacing='0' style='page-break-inside:avoid'>"

def scaling_table(key, title):
    h = f"<p class='tt' style='page-break-after:avoid'>{title}</p>{T}<tr><th>Threads</th><th>Median time (s)</th><th>Speedup</th><th>Efficiency</th><th>Karp–Flatt e</th></tr>"
    for t, tm, sp, ef in summ[key]:
        e = kf(sp, t)
        h += (f"<tr><td>{'Sequential' if t == 0 else t}</td><td>{tm:.3f}</td><td>{sp:.2f}×</td>"
              f"<td>{ef * 100:.0f}%</td><td>{'' if e is None else f'{e:.3f}'}</td></tr>")
    return h + "</table>"

big = {f: summ[f"big|{f}"] for f in ("sharpen", "edge", "blur")}
batch = summ["batch|sharpen"]
best = {k: max(v[1:], key=lambda r: r[2]) for k, v in summ.items()}
peak_key = max(best, key=lambda k: best[k][2]); peak = best[peak_key]
blur_seq, blur_best = big["blur"][0][1], min(r[1] for r in big["blur"][1:])
FN = {"blur": "Gaussian blur 5×5", "sharpen": "Sharpen 3×3", "edge": "Sobel edge"}
all_ok = all(ver.values()) and sched_ok and all(p["verified"] for p in photos)
dyn = dict((k, m) for k, m, *_ in sched_rows)
gain = (dyn["static"] / min(dyn["dynamic,1"], dyn["dynamic,16"]) - 1) * 100

# ------------------------------------------------------------------ document
html = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>Parallel Vision – PDC Project Report</title>
<style>
body {{ font-family: 'Liberation Serif', 'Times New Roman', serif; font-size: 12pt; line-height: 1.45; margin: 0; }}
h1 {{ text-align:center; font-size: 21pt; margin: 0 0 4px; }} .sub {{ text-align:center; color:#444; margin:0; }}
h2 {{ font-size: 15pt; border-bottom: 1px solid #888; margin-top: 26px; padding-bottom: 2px; }}
h3 {{ font-size: 12.5pt; margin: 16px 0 6px; }}
td, th {{ border: 1px solid #777; padding: 2px 6px; text-align: center; font-size: 10.5pt; line-height: 1.25; }} th {{ background: #e9e9e9; }}
td.l {{ text-align:left; }}
h2, h3, .tt {{ page-break-after: avoid; }} table {{ page-break-inside: avoid; }} p.c {{ page-break-inside: avoid; }}
.c {{ text-align:center; }} .cap {{ font-size: 10.5pt; color: #333; }} .tt {{ font-weight: bold; margin: 14px 0 4px; }}
code {{ font-family: 'Liberation Mono', monospace; font-size: 10.5pt; }}
pre {{ font-family: 'Liberation Mono', monospace; font-size: 10pt; background: #f4f4f4; border: 1px solid #ccc; padding: 8px; }}
</style></head><body>

<h1>Parallel Vision: Parallel Image Convolution and Filtering using OpenMP</h1>
<p class="sub">Parallel and Distributed Computing · Semester Project Report</p>
<p class="sub">Parallel model: OpenMP (shared memory) · Language: C11</p>
<br/>
<table width='60%' border='1' cellpadding='4' cellspacing='0' align='center'>
<tr><th>Name</th><th>Roll Number</th></tr>
<tr><td>Taha Raza</td><td>23k-0861</td></tr><tr><td>Asfand Ahmed</td><td>23k-0698</td></tr><tr><td>Asad ur Rehman</td><td>23k-0902</td></tr></table>

<h2>Abstract</h2>
<table width='100%' border='1' cellpadding='10' cellspacing='0'><tr><td class='l' align='left' style='background:#f6f6f6;text-align:justify'>Image filters such as Gaussian blur, sharpening and Sobel edge detection are 2D convolutions: every output pixel is a
weighted sum of a small neighbourhood of input pixels, and no output pixel depends on another. We implemented the three
filters in C, first sequentially and then with OpenMP, splitting image rows (and, for batches, whole images) across CPU threads.
On a 20000 × 20000 RGB image (400 million pixels) the 5×5 Gaussian blur went from {blur_seq:.2f} s on one thread to
{blur_best:.2f} s with 12 threads, a speedup of {best['big|blur'][2]:.2f}×. Sobel reached {best['big|edge'][2]:.2f}×, sharpening
{best['big|sharpen'][2]:.2f}× and a batch of 500 images of 2000 × 2000 pixels {best['batch|sharpen'][2]:.2f}×. All {n_runs} timed runs of
the main benchmark produced output identical to the sequential version. Speedup flattens after about 8 threads on the test laptop
(Intel i5-1235U: 2 performance cores and 8 efficiency cores), which we attribute to the slower efficiency cores, shared memory
bandwidth and the 15 W power limit.</td></tr></table>

<h2>1. Introduction</h2>
<p>Convolution filters are used in photo editing, medical imaging, satellite image processing and as the first layers of
convolutional neural networks. Their cost grows with image size and kernel size: one pass of a 5×5 filter over a 20000 × 20000
RGB image needs about 3 × 10<sup>10</sup> multiply-add operations, which takes {blur_seq:.1f} s on one core of our test machine.</p>
<p>The problem suits parallel computing because each output pixel can be computed independently. The input image is only read
and each output pixel is written once, so threads can work on different parts of the image without locks.</p>
<p>The objectives of the project were:</p>
<ol>
<li>implement Gaussian blur, sharpening and Sobel edge detection sequentially as a baseline;</li>
<li>parallelise them with OpenMP for one very large image and for a large batch of images;</li>
<li>measure execution time with 1, 2, 4, 8, 12 and 16 threads and compute speedup and efficiency;</li>
<li>check that every parallel result is identical to the sequential result;</li>
<li>explain the scaling we observe on a hybrid laptop CPU.</li>
</ol>

<h2>2. Dataset Description</h2>
<p>We used three datasets. The first two are generated by the program so the experiments can be repeated exactly; the third is a
set of real photographs.</p>
{T}
<tr><th>Dataset</th><th>Content</th><th>Size</th><th>Used for</th></tr>
<tr><td>A. Large synthetic image</td><td class='l' align='left'>1 RGB image, 20000 × 20000 pixels</td><td>400 MP · 1.2 GB (+1.2 GB output)</td><td>Workload A: one image, rows split across threads</td></tr>
<tr><td>B. Synthetic batch</td><td class='l' align='left'>500 RGB images of 2000 × 2000, drawn from a pool of 8 distinct images</td><td>2000 MP processed per run</td><td>Workload B: whole images split across threads</td></tr>
<tr><td>C. NASA photographs</td><td class='l' align='left'>7 Earth-observation and telescope photos, resized to at most 1600 px</td><td>1.0–1.7 MP each</td><td>Real-image runs and demonstration</td></tr>
</table>

<h3>2.1 Dataset A: large synthetic image</h3>
<p>The image is generated in memory by <code>img_generate()</code>: a colour gradient across the image, a circle of radius 180 px
every 500 px, dark horizontal and vertical bars, and pseudo-random noise of ±16 grey levels from a fixed seed. Pixels are stored as
8-bit RGB in one contiguous row-major buffer (3 bytes per pixel). We chose a synthetic image because convolution time depends only
on the number of pixels, not on what the image shows, and because generating it avoids reading a 1.2 GB file before every run.</p>
{fig(os.path.join(HERE, 'samples', 'original.png'), 'Figure 1 – 800 × 800 crop of the synthetic test image (dataset A).', 220)}

<h3>2.2 Dataset B: batch of 500 images</h3>
<p>Eight different 2000 × 2000 images (12 MB each) are generated with seeds 100–107 and kept in memory. Job <i>n</i> of the batch
filters image <i>n</i> mod 8, so one run processes 500 images (2 × 10<sup>9</sup> pixels). Keeping the pool in memory removes disk
I/O from the measurement, so the timing shows only the parallel computation.</p>

<h3>2.3 Dataset C: NASA photographs</h3>
<p>To test the filters on real images we used seven photos from the NASA Image and Video Library (images.nasa.gov), which are not
copyrighted. Satellite and space-station imagery is a real application of these filters. The photos were resized to at most
1600 px on the longer side.</p>
{T}<tr><th>Photo</th><th>Pixels</th><th>Source</th><th>NASA ID</th></tr>
{''.join(f"<tr><td class='l' align='left'>{x['title']}</td><td>{x['width']} × {x['height']}</td><td>{x['mission']}</td><td>{x['nasa_id']}</td></tr>" for x in library)}
</table>
{fig(os.path.join(REPORT, 'figures', 'nasa_dataset.jpg'), 'Figure 2 – The seven NASA photographs of dataset C.', 560, border=False)}

<h2>3. Methodology</h2>
<h3>3.1 Convolution and the three filters</h3>
<p>For an input image <i>I</i> and a (2r+1) × (2r+1) kernel <i>K</i>, each output pixel is
<b>O(y,x) = Σ<sub>i=−r..r</sub> Σ<sub>j=−r..r</sub> K(i,j) · I(y+i, x+j)</b>, computed separately for R, G and B.
At the image border the nearest edge pixel is used (clamp-to-edge). Results are rounded and clamped to 0–255.</p>
{T}<tr><th>Filter</th><th>Kernel</th><th>Operations per pixel per channel</th></tr>
<tr><td>Gaussian blur</td><td>5×5, (1 4 6 4 1)ᵀ(1 4 6 4 1) / 256</td><td>25 multiply-adds</td></tr>
<tr><td>Sharpen</td><td>3×3 [0 −1 0; −1 5 −1; 0 −1 0]</td><td>9 multiply-adds</td></tr>
<tr><td>Sobel edge detection</td><td>3×3 G<sub>x</sub> and G<sub>y</sub>, output √(G<sub>x</sub>² + G<sub>y</sub>²)</td><td>18 multiply-adds + 1 square root</td></tr>
</table>

<h3>3.2 Sequential baseline</h3>
<p>The baseline processes the rows one after another on a single thread. It calls the same per-row function as the parallel
version and is compiled with the same flags (<code>gcc -O3 -march=native -fopenmp</code>), so the measured speedup comes only from
parallel execution.</p>

<h3>3.3 Parallel decomposition</h3>
<p><b>Workload A (domain decomposition by rows).</b> The outer loop over image rows is parallelised with
<code>#pragma omp parallel for</code>. OpenMP forks a team of <i>p</i> threads, hands out the rows, and joins the threads at an implicit
barrier. We parallelise the outer loop rather than the inner pixel loop so that each work unit is a whole row (coarse granularity),
there is one fork/join per image, and each thread writes a contiguous block of memory, which avoids false sharing. A thread needs the
r rows above and below its rows (the halo); in shared memory it reads them directly, whereas in a distributed (MPI) version they would
have to be sent as messages.</p>
<p><b>Workload B (task decomposition by image).</b> Each loop iteration filters one complete image on one thread, using
<code>schedule(dynamic,1)</code>. Every thread writes into its own output buffer, and a per-image value is combined with
<code>reduction(+:total)</code>.</p>
<p><b>Loop scheduling.</b> The row loop uses <code>schedule(runtime)</code>, so the schedule can be changed without recompiling. The
default is <code>dynamic,16</code> (chunks of 16 rows given to whichever thread is free). The test CPU mixes fast and slow cores; with
<code>static</code> every thread gets an equal block and the fast cores wait for the slow ones at the barrier. We measured this
directly (Section 5.3).</p>

<h3>3.4 Correctness check</h3>
<p>After every run the program computes a weighted checksum of the whole output image (in parallel, with a reduction). A parallel
run is correct if its checksum equals the sequential run's checksum for the same filter and image.</p>

<h3>3.5 Experimental setup</h3>
{T}<tr><th>Item</th><th>Value</th></tr>
<tr><td>CPU</td><td>{cpu}: 10 cores (2 performance cores with Hyper-Threading + 8 efficiency cores), 12 hardware threads</td></tr>
<tr><td>Memory / OS</td><td>16 GB · {platform.system()} {platform.release()}</td></tr>
<tr><td>Compiler</td><td>{gcc}, flags -O3 -march=native -fopenmp</td></tr>
<tr><td>Thread counts</td><td>sequential, 1, 2, 4, 8, 12, 16</td></tr>
<tr><td>Repetitions</td><td>3 per configuration for dataset A, 2 for dataset B; the median is reported</td></tr>
<tr><td>Timing</td><td><code>omp_get_wtime()</code> around the filtering only (no image generation, no file I/O)</td></tr>
</table>
<p>Metrics: speedup <b>S(p) = T<sub>seq</sub> / T<sub>p</sub></b>, efficiency <b>E(p) = S(p) / p</b>, and the Karp–Flatt
experimentally determined serial fraction <b>e = (1/S − 1/p) / (1 − 1/p)</b>. If e grows with p, the limit is parallel
overhead or contention rather than a fixed serial part of the program.</p>

<h2>4. Implementation</h2>
<p>The screenshots below are taken from the project source. Highlighted lines mark where a PDC concept is applied; the numbered
legend under each screenshot explains it.</p>
{T}<tr><th>PDC concept</th><th>Where in the code</th><th>Figure</th></tr>
<tr><td class='l' align='left'>Data parallelism, fork–join, work sharing</td><td class='l' align='left'><code>#pragma omp parallel for</code> in <code>filter_par()</code></td><td>3</td></tr>
<tr><td class='l' align='left'>Loop scheduling (static / dynamic / guided)</td><td class='l' align='left'><code>schedule(runtime)</code> + <code>omp_set_schedule()</code></td><td>3</td></tr>
<tr><td class='l' align='left'>Shared vs private data, halo reads, disjoint writes</td><td class='l' align='left'><code>conv_row()</code></td><td>4</td></tr>
<tr><td class='l' align='left'>Task parallelism, private buffers, dynamic scheduling</td><td class='l' align='left'><code>run_batch()</code></td><td>5</td></tr>
<tr><td class='l' align='left'>Reduction</td><td class='l' align='left'><code>checksum()</code>, <code>run_batch()</code></td><td>5, 6</td></tr>
<tr><td class='l' align='left'>Parallel initialisation (first touch)</td><td class='l' align='left'><code>img_generate()</code></td><td>7</td></tr>
</table>

<h3>4.1 Sequential and parallel row loop</h3>
<p>Both versions call <code>filter_row()</code> for each row. The only difference is the OpenMP pragma, which turns the loop into a
work-shared loop executed by the thread team (marker 2). <code>set_schedule()</code> applies the schedule passed on the command line
(marker 3).</p>
{code_fig('code_parallel_rows.png', 'Figure 3 – Sequential baseline, parallel row loop and run-time loop schedule (photofilter.c).')}

<h3>4.2 One output row: what is shared and what is private</h3>
<p>Each thread computes whole rows. The accumulators are declared inside the loop, so each thread has its own (marker 4). The input
is shared and only read, including the halo rows above and below (marker 5). Each thread writes only to its own output row
(marker 6), so no synchronisation is needed inside the loop.</p>
{code_fig('code_conv_row.png', 'Figure 4 – The convolution of one output row (conv_row).')}

<h3>4.3 Batch workload: whole images per thread</h3>
<p>For dataset B, one iteration is one complete image (marker 7). Dynamic scheduling with chunk size 1 gives the next image to
whichever thread finishes first. Each thread writes into <code>outs[omp_get_thread_num()]</code> (marker 8), and timing covers only
the parallel loop (marker 9).</p>
{code_fig('code_batch.png', 'Figure 5 – Batch processing of 500 images (run_batch).')}

<h3>4.4 Reduction and parallel initialisation</h3>
<p>The checksum adds up every byte of the output. With <code>reduction(+:s)</code> each thread sums its share privately and OpenMP
adds the partial sums once at the end (marker 10), which avoids a race on a shared variable. The test image is also generated in
parallel (marker 11), so each memory page is first written by the thread that will later read it.</p>
{code_fig('code_reduction.png', 'Figure 6 – Checksum with an OpenMP reduction.')}
{code_fig('code_generate.png', 'Figure 7 – Parallel generation of the test image.')}

<h2>5. Results</h2>
<h3>5.1 Dataset A: 20000 × 20000 image</h3>
{scaling_table('big|sharpen', 'Table 1 – Sharpen 3×3')}
{scaling_table('big|edge', 'Table 2 – Sobel edge detection')}
{scaling_table('big|blur', 'Table 3 – Gaussian blur 5×5')}

<h3>5.2 Dataset B: 500 images of 2000 × 2000</h3>
{scaling_table('batch|sharpen', 'Table 4 – Sharpen 3×3 on the batch')}
<p>The sequential batch took {batch[0][1]:.1f} s ({500 / batch[0][1]:.1f} images per second); with 12 threads it took
{row('batch|sharpen', 12)[1]:.1f} s ({500 / row('batch|sharpen', 12)[1]:.1f} images per second).</p>

{fig(os.path.join(HERE, 'plots', 'time.png'), 'Figure 8 – Execution time against number of threads.', 430)}
{fig(os.path.join(HERE, 'plots', 'speedup.png'), 'Figure 9 – Speedup against number of threads. The dashed line is ideal linear speedup.', 430)}
{fig(os.path.join(HERE, 'plots', 'efficiency.png'), 'Figure 10 – Parallel efficiency against number of threads.', 430)}

<h3>5.3 Loop schedules</h3>
<p>Gaussian blur on a 12000 × 12000 image with 12 threads, 3 repetitions per schedule (median reported; range = fastest and slowest
of the 3 runs). Sequential median: {sched_seq:.3f} s.</p>
{T}<tr><th>Schedule</th><th>Median time (s)</th><th>Range (s)</th><th>Speedup</th></tr>
{''.join(f"<tr><td>{k}</td><td>{m:.3f}</td><td>{lo:.3f} – {hi:.3f}</td><td>{sched_seq / m:.2f}×</td></tr>" for k, m, lo, hi in sched_rows)}
</table>

<h3>5.4 Real photographs (dataset C)</h3>
{T}<tr><th>Photo</th><th>Size</th><th>Filter</th><th>Sequential (ms)</th><th>12 threads (ms)</th><th>Speedup</th><th>Identical output</th></tr>
{''.join(f"<tr><td class='l' align='left'>{p['image']}</td><td>{p['width']} × {p['height']}</td><td>{FN[p['filter']]}</td><td>{p['seq_s'] * 1000:.1f}</td><td>{p['par_s'] * 1000:.1f}</td><td>{p['speedup']:.2f}×</td><td>{'yes' if p['verified'] else 'no'}</td></tr>" for p in photos)}
</table>
<p>These photos have only 1.6–1.7 MP, so each run lasts a few milliseconds and the speedups vary more between repetitions than on
dataset A.</p>
{fig(os.path.join(REPORT, 'figures', 'real_outputs.jpg'), 'Figure 11 – Engine output on NASA photos (left: input, right: output computed with 12 threads).', 430, border=False)}

<h3>5.5 Correctness</h3>
<p>{'For every filter and dataset, all parallel runs (1–16 threads, all schedules) produced the same checksum as the sequential run.' if all_ok else 'Some parallel runs did not match the sequential checksum; see results.csv.'}
This covers the {n_runs} runs of the main benchmark, the {sum(len(v) for v in sched.values())} runs of the schedule experiment and the
photo runs.</p>

<h2>6. Observations and Conclusion</h2>
<h3>6.1 Observations</h3>
<p><b>Speedup rises until about 8 threads and then flattens.</b> Gaussian blur went from {row('big|blur', 2)[2]:.2f}× at 2 threads
to {row('big|blur', 8)[2]:.2f}× at 8 and {row('big|blur', 12)[2]:.2f}× at 12. Sharpen and Sobel were fastest at 8 threads
({row('big|sharpen', 8)[2]:.2f}× and {row('big|edge', 8)[2]:.2f}×) and slightly slower at 12.</p>
<p><b>The hybrid CPU caps the achievable speedup.</b> Only 2 of the 10 cores are performance cores. Threads beyond the first four run
on efficiency cores that are roughly half as fast, or share a core through Hyper-Threading. As a rough estimate, the machine offers
the equivalent of 6–7 performance cores rather than 12, before memory and power limits.</p>
<p><b>Memory bandwidth limits the 3×3 filters.</b> Sharpen does 9 multiply-adds per pixel per channel and reached
{best['big|sharpen'][2]:.2f}×; the 5×5 Gaussian blur does 25 and reached {best['big|blur'][2]:.2f}×. Filters with more arithmetic
per byte loaded scale better because the shared memory bus saturates later.</p>
<p><b>The serial fraction grows with the thread count.</b> For Gaussian blur the Karp–Flatt value e is
{kf(row('big|blur', 2)[2], 2):.3f} at 2 threads and {kf(row('big|blur', 16)[2], 16):.3f} at 16. Our timed region contains no serial
code, so the growth comes from overhead and contention (memory, slower cores, frequency drops), not from a fixed serial part.</p>
<p><b>One OpenMP thread is slower than the sequential code for the 3×3 filters</b> ({row('big|sharpen', 1)[2]:.2f}× for sharpen,
{row('big|edge', 1)[2]:.2f}× for Sobel): the OpenMP runtime and dynamic scheduling add overhead, and the operating system may place the
single thread on an efficiency core.</p>
<p><b>Oversubscription does not help.</b> 16 threads on 12 hardware threads were equal to or slower than 12 threads for every filter.</p>
<p><b>Dynamic scheduling was about {gain:.0f}% faster than static</b> on the 12000 × 12000 image ({dyn['static']:.3f} s for static
against {min(dyn['dynamic,1'], dyn['dynamic,16']):.3f} s for dynamic). This matches the expectation for fast and slow cores, but the
difference is small. On smaller images (2000–6000 pixels per side) the ranking changed between runs, because each run lasted under 0.3 s.</p>
<p><b>Batch processing scaled less than single-image processing</b> ({best['batch|sharpen'][2]:.2f}× against
{best['big|sharpen'][2]:.2f}× for the same filter), likely because 12 threads each working on separate 12 MB images put more
pressure on the shared caches and memory than threads that share one image.</p>

<h3>6.2 Conclusion</h3>
<p>We implemented Gaussian blur, sharpening and Sobel edge detection in C and parallelised them with OpenMP using one
<code>parallel for</code> over image rows and one over images in a batch. On a 12-thread laptop CPU the best speedup was
{peak[2]:.2f}× ({FN.get(peak_key.split('|')[1], peak_key)}, {peak[0]} threads), and every parallel result was identical to the
sequential one. The algorithm itself parallelises well: there is no shared write and no serial part in the timed loop. The limits we
measured come from the hardware: heterogeneous cores, shared memory bandwidth and power limits.</p>
<p>Possible next steps are tiling the image for better cache reuse, a separable Gaussian (2K instead of K² operations per pixel),
explicit SIMD with <code>#pragma omp simd</code>, and a GPU (CUDA) or distributed (MPI) version for comparison.</p>

</body></html>"""

os.makedirs(REPORT, exist_ok=True)
open(os.path.join(REPORT, "report.html"), "w").write(html)
print("report.html written")
