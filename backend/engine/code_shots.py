"""Renders annotated screenshots of the real source code for the report (report/code/*.png).

Each figure shows a line range of an actual source file with line numbers and light syntax
colouring. Lines where a PDC concept is applied get a highlight band and a numbered marker,
explained in a legend under the code. Line ranges are found by searching the source, so the
figures stay in sync with the code.
"""
import os
import re
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, "report", "code")
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
FONT_B = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
SANS_B = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

C_KW = r"\b(static|inline|const|void|int|float|unsigned|uint8_t|uint64_t|size_t|for|if|else|return|typedef|struct|while|double|char)\b"
PY_KW = r"\b(def|for|in|if|else|try|except|finally|while|return|import|from|as|with|and|or|not|None|True|False)\b"
COL = {"text": (36, 41, 47), "kw": (153, 28, 118), "pragma": (15, 110, 120), "comment": (120, 128, 136),
       "num": (180, 84, 10), "str": (10, 100, 50), "ln": (160, 165, 170)}


def find_range(path, start_pat, end_pat=None, extra=0):
    lines = open(path).read().split("\n")
    s = next(i for i, l in enumerate(lines) if re.search(start_pat, l))
    if end_pat:
        e = next(i for i in range(s + 1, len(lines)) if re.search(end_pat, lines[i]))
    else:                                     # until the closing brace in column 0
        e = next(i for i in range(s + 1, len(lines)) if lines[i].startswith("}"))
    return s + 1, e + 1 + extra               # 1-based, inclusive


def tokens(line, lang):
    """Yields (text, colour) pieces for simple syntax colouring."""
    if lang == "c" and line.strip().startswith("#pragma"):
        yield line, "pragma"; return
    cm = line.find("//" if lang == "c" else "#")
    if lang == "c" and "/*" in line and (cm < 0 or line.find("/*") < cm):
        cm = line.find("/*")
    code, comment = (line[:cm], line[cm:]) if cm >= 0 else (line, "")
    kw = C_KW if lang == "c" else PY_KW
    pat = re.compile(rf"({kw})|(\"[^\"]*\"|'[^']*')|(\b\d+(?:\.\d+)?f?\b)")
    pos = 0
    for m in pat.finditer(code):
        if m.start() > pos:
            yield code[pos:m.start()], "text"
        yield m.group(0), "kw" if m.group(1) else "str" if m.group(2) else "num"
        pos = m.end()
    if pos < len(code):
        yield code[pos:], "text"
    if comment:
        yield comment, "comment"


def render(name, path, rng, marks, title, lang="c"):
    """marks: {line_number: (marker_no, legend_text)}"""
    lines = open(path).read().split("\n")[rng[0] - 1: rng[1]]
    f, fb = ImageFont.truetype(FONT, 17), ImageFont.truetype(FONT_B, 17)
    s, sb = ImageFont.truetype(SANS, 17), ImageFont.truetype(SANS_B, 17)
    lh, pad, gutter = 27, 22, 64
    longest = max(f.getlength(l.replace("\t", "    ")) for l in lines)
    legend_w = max(s.getlength(text) for _, text in set(marks.values())) + 80
    width = int(max(900, gutter + 8 + longest + 70, legend_w))
    legend = sorted(set(marks.values()))
    h = 46 + pad + len(lines) * lh + pad + 18 + len(legend) * 30 + pad
    im = Image.new("RGB", (width, h), (255, 255, 255))
    d = ImageDraw.Draw(im)
    # title bar
    d.rectangle([0, 0, width, 46], fill=(242, 240, 235))
    for i, c in enumerate([(235, 95, 87), (245, 190, 79), (98, 197, 84)]):
        d.ellipse([18 + i * 22, 17, 30 + i * 22, 29], fill=c)
    d.text((96, 13), title, font=sb, fill=(40, 44, 52))
    d.text((width - 16, 13), f"lines {rng[0]}–{rng[1]}", font=s, fill=(110, 116, 124), anchor="ra")
    y0 = 46 + pad
    in_block = False
    for i, line in enumerate(lines):
        n, y = rng[0] + i, y0 + i * lh
        if n in marks:
            d.rectangle([0, y - 3, width, y + lh - 4], fill=(255, 244, 194))
            d.rectangle([0, y - 3, 5, y + lh - 4], fill=(15, 110, 120))
        d.text((gutter - 14, y), str(n), font=f, fill=COL["ln"], anchor="ra")
        x = gutter + 8
        src = line.replace("\t", "    ")
        if lang == "c" and (in_block or (src.lstrip().startswith("/*") and "*/" not in src)):
            pieces = [(src, "comment")]
            in_block = "*/" not in src
        else:
            pieces = tokens(src, lang)
        for txt, kind in pieces:
            font = fb if kind in ("pragma", "kw") else f
            d.text((x, y), txt, font=font, fill=COL[kind])
            x += d.textlength(txt, font=font)
        if n in marks:
            no = marks[n][0]
            cx, cy = width - 34, y + 10
            d.ellipse([cx - 13, cy - 13, cx + 13, cy + 13], fill=(15, 110, 120))
            d.text((cx, cy), str(no), font=sb, fill="white", anchor="mm")
    # legend
    y = y0 + len(lines) * lh + pad
    d.line([0, y, width, y], fill=(227, 223, 214), width=2)
    y += 18
    for no, text in legend:
        d.ellipse([pad, y, pad + 22, y + 22], fill=(15, 110, 120))
        d.text((pad + 11, y + 11), str(no), font=ImageFont.truetype(SANS_B, 14), fill="white", anchor="mm")
        d.text((pad + 34, y + 1), text, font=s, fill=(40, 44, 52))
        y += 30
    os.makedirs(OUT, exist_ok=True)
    im.save(os.path.join(OUT, name), optimize=True)
    return os.path.join(OUT, name)


def line_of(path, pat, after=1):
    lines = open(path).read().split("\n")
    return next(i + 1 for i, l in enumerate(lines) if i + 1 >= after and re.search(pat, l))


if __name__ == "__main__":
    C = os.path.join(HERE, "photofilter.c")
    JQ = os.path.join(ROOT, "backend", "api", "job_queue.py")
    ER = os.path.join(ROOT, "backend", "api", "engine_runner.py")

    # Figure A: sequential baseline vs parallel row loop + runtime schedule
    a = find_range(C, r"^static void filter_seq")
    b = find_range(C, r"^static void set_schedule")
    rng = (a[0], b[1])
    render("code_parallel_rows.png", C, rng, {
        line_of(C, r"for \(int y = 0; y < in.h; y\+\+\) filter_row", a[0]): (1, "Sequential baseline: one thread processes rows 0 … h-1 in order (time T₁)."),
        line_of(C, r"#pragma omp parallel for schedule\(runtime\)"): (2, "Data parallelism / fork–join: OpenMP splits the row loop across the thread team; implicit barrier at the end."),
        line_of(C, r"omp_set_schedule\(kind, chunk\)"): (3, "Loop scheduling: static / dynamic / guided chosen at run time (default dynamic,16 for hybrid P/E cores)."),
    }, "photofilter.c  ·  sequential vs parallel row loop")

    # Figure B: the convolution kernel for one row (data sharing)
    r = find_range(C, r"^static inline void conv_row")
    render("code_conv_row.png", C, r, {
        line_of(C, r"float s0 = 0, s1 = 0, s2 = 0;"): (4, "Private data: accumulators declared inside the loop body, so each thread has its own copy."),
        line_of(C, r"const uint8_t \*row = in.d \+ \(size_t\)clampi\(y \+ i"): (5, "Shared, read-only input: a thread reads neighbour rows y-r … y+r (the halo) directly from shared memory."),
        line_of(C, r"uint8_t \*o = out.d \+ \(\(size_t\)y \* w \+ x\) \* 3;", r[0]): (6, "Disjoint writes: only row y of the shared output is written, so no locks or atomics are needed."),
    }, "photofilter.c  ·  conv_row(): one output row of a K×K convolution")

    # Figure C: batch workload (task parallelism)
    r = find_range(C, r"^static void run_batch")
    render("code_batch.png", C, r, {
        line_of(C, r"#pragma omp parallel for schedule\(dynamic, 1\) reduction"): (7, "Task parallelism: one whole image per iteration, schedule(dynamic,1) for load balance; reduction(+:total)."),
        line_of(C, r"Image o = outs\[omp_get_thread_num\(\)\]"): (8, "Private output buffer per thread (outs[thread id]): threads share nothing but the read-only input pool."),
        line_of(C, r"double t0 = omp_get_wtime\(\);", r[0]): (9, "Wall-clock timing with omp_get_wtime() around the compute region only."),
    }, "photofilter.c  ·  run_batch(): 500 images, whole images per thread")

    # Figure D: reductions and first-touch initialisation
    g = find_range(C, r"^static void img_generate")
    k = find_range(C, r"^static uint64_t checksum")
    render("code_reduction.png", C, (k[0], k[1]), {
        line_of(C, r"#pragma omp parallel for reduction\(\+:s\) schedule\(static\)"): (10, "Reduction: each thread sums its part privately; OpenMP combines the partial sums once at the end."),
    }, "photofilter.c  ·  checksum(): verification that parallel output = sequential output")
    render("code_generate.png", C, (g[0], g[0] + 4), {
        line_of(C, r"#pragma omp parallel for schedule\(static\)", g[0]): (11, "Parallel initialisation (first touch): each thread writes the rows it will later process."),
    }, "photofilter.c  ·  img_generate(): synthetic test image, built in parallel")

    # Figure E: backend – fair measurement
    w = find_range(JQ, r"^def _worker", r"^threading.Thread", extra=0)
    render("code_worker.png", JQ, w, {
        line_of(JQ, r"^threading.Thread\(target=_worker"): (13, "Exactly one worker thread: engine runs never overlap, so a p-thread run gets the whole CPU."),
        line_of(JQ, r"_execute\(job\)", w[0]): (12, "Each step starts a fresh engine process (sequential baseline first, then parallel runs)."),
    }, "backend/api/job_queue.py  ·  single-worker queue", lang="py")
    e = find_range(ER, r"^def run_engine", r"proc = subprocess.run")
    render("code_runner.png", ER, (e[0], e[1] + 1), {
        line_of(ER, r"OMP_NUM_THREADS=str\(max\(threads, 1\)\)"): (14, "Thread count set per run through the OpenMP environment variable OMP_NUM_THREADS."),
    }, "backend/api/engine_runner.py  ·  launching the engine", lang="py")
    print("code screenshots written to", OUT)
