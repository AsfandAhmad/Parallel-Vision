/*
 * Parallel Image Convolution and Filtering using OpenMP
 * PDC Semester Project - Taha Raza (23k-0861), Asfand Ahmed (23k-0698), Asad ur Rehman (23k-0902)
 *
 * Filters : Gaussian blur (5x5), Sharpen (3x3), Sobel edge detection (3x3, Gx+Gy)
 * Workload A ("big")  : one very large RGB image (default 20000 x 20000), rows split across threads
 * Workload B ("batch"): many 2000 x 2000 RGB images, whole images split across threads
 *
 * Build : gcc -O3 -march=native -fopenmp photofilter.c -o photofilter -lm
 * Usage : ./photofilter big   <size>    <threads> <filter> <reps> [schedule]
 *         ./photofilter batch <count>   <threads> <filter> <reps>
 *         ./photofilter file  <in.ppm>  <threads> <filter> <reps> [schedule] [out.ppm]
 *         ./photofilter samples <outdir>          (writes before/after crops as PPM)
 * schedule (Workload A / file only): static | dynamic | guided, optional chunk e.g. "dynamic,16"
 *          default "dynamic,16". Applied through omp_set_schedule + schedule(runtime).
 * filter: blur | sharpen | edge
 * Prints one CSV line per repetition: workload,filter,threads,run,time_s,checksum
 */
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <math.h>
#include <omp.h>

typedef struct { int w, h; uint8_t *d; } Image;   /* RGB, row-major, 3 bytes per pixel */

static inline int clampi(int v, int lo, int hi) { return v < lo ? lo : (v > hi ? hi : v); }

/* ------------------------------------------------------------------ kernels */
static const float GAUSS5[25] = {
    1, 4, 6, 4, 1,   4, 16, 24, 16, 4,   6, 24, 36, 24, 6,   4, 16, 24, 16, 4,   1, 4, 6, 4, 1 };
static const float SHARPEN3[9] = { 0, -1, 0,  -1, 5, -1,  0, -1, 0 };
static const float SOBEL_X[9]  = { -1, 0, 1,  -2, 0, 2,  -1, 0, 1 };
static const float SOBEL_Y[9]  = { -1, -2, -1,  0, 0, 0,  1, 2, 1 };

/* ------------------------------------------------------------------ image helpers */
static Image img_alloc(int w, int h) {
    Image im = { w, h, malloc((size_t)w * h * 3) };
    if (!im.d) { fprintf(stderr, "out of memory (%d x %d)\n", w, h); exit(1); }
    return im;
}

/* Synthetic test image: gradient background + circles + rectangles + noise.
 * Generated in parallel (also does NUMA-friendly "first touch"). */
static void img_generate(Image im, unsigned seed) {
    int w = im.w, h = im.h;
    #pragma omp parallel for schedule(static)
    for (int y = 0; y < h; y++) {
        unsigned s = seed * 2654435761u ^ (unsigned)y * 40503u;
        for (int x = 0; x < w; x++) {
            s = s * 1664525u + 1013904223u;
            int noise = (int)(s >> 27) - 16;                      /* -16..15 */
            int r = 255 * x / w, g = 255 * y / h, b = 128;
            int cx = (x / 500) * 500 + 250, cy = (y / 500) * 500 + 250;
            int dx = x - cx, dy = y - cy;
            if (dx * dx + dy * dy < 180 * 180) { r = 255 - r; g = 60; b = 230; }
            if (((x + (int)seed * 37) % 700) < 60 || ((y + (int)seed * 53) % 900) < 40) { r = g = b = 20; }
            size_t i = ((size_t)y * w + x) * 3;
            im.d[i]     = (uint8_t)clampi(r + noise, 0, 255);
            im.d[i + 1] = (uint8_t)clampi(g + noise, 0, 255);
            im.d[i + 2] = (uint8_t)clampi(b + noise, 0, 255);
        }
    }
}

static void ppm_write(const char *path, Image im, int x0, int y0, int cw, int ch) {
    FILE *f = fopen(path, "wb");
    if (!f) { perror(path); return; }
    fprintf(f, "P6\n%d %d\n255\n", cw, ch);
    for (int y = y0; y < y0 + ch; y++) fwrite(im.d + ((size_t)y * im.w + x0) * 3, 3, cw, f);
    fclose(f);
}

/* Reads a binary PPM (P6, maxval 255). Comments (#...) in the header are skipped. */
static int ppm_skip(FILE *f) {
    int c;
    while ((c = fgetc(f)) != EOF) {
        if (c == '#') { while ((c = fgetc(f)) != EOF && c != '\n'); }
        else if (c != ' ' && c != '\n' && c != '\r' && c != '\t') { ungetc(c, f); return 1; }
    }
    return 0;
}
static Image ppm_read(const char *path) {
    FILE *f = fopen(path, "rb");
    if (!f) { perror(path); exit(1); }
    char magic[3] = {0};
    int w, h, maxv;
    if (fread(magic, 1, 2, f) != 2 || strcmp(magic, "P6")) { fprintf(stderr, "%s: not a P6 PPM\n", path); exit(1); }
    if (!ppm_skip(f) || fscanf(f, "%d", &w) != 1 || !ppm_skip(f) || fscanf(f, "%d", &h) != 1 ||
        !ppm_skip(f) || fscanf(f, "%d", &maxv) != 1 || maxv != 255 || w <= 0 || h <= 0) {
        fprintf(stderr, "%s: unsupported PPM header\n", path); exit(1);
    }
    fgetc(f);                                     /* single whitespace after maxval */
    Image im = img_alloc(w, h);
    if (fread(im.d, 3, (size_t)w * h, f) != (size_t)w * h) { fprintf(stderr, "%s: truncated\n", path); exit(1); }
    fclose(f);
    return im;
}

static uint64_t checksum(Image im) {           /* used to verify parallel == sequential */
    uint64_t s = 0;
    size_t n = (size_t)im.w * im.h * 3;
    #pragma omp parallel for reduction(+:s) schedule(static)
    for (size_t i = 0; i < n; i++) s += (uint64_t)im.d[i] * (i % 251 + 1);
    return s;
}

/* ------------------------------------------------------------------ one output row
 * Computes row y of `out` from `in`. Reads rows y-r..y+r of the input (read-only, shared),
 * writes only row y of the output (disjoint) -> no data races, no locks needed. */
static inline void conv_row(const Image in, Image out, int y, const float *k, int r, float norm) {
    int w = in.w, h = in.h, ks = 2 * r + 1;
    for (int x = 0; x < w; x++) {
        float s0 = 0, s1 = 0, s2 = 0;
        for (int i = -r; i <= r; i++) {
            const uint8_t *row = in.d + (size_t)clampi(y + i, 0, h - 1) * w * 3;
            for (int j = -r; j <= r; j++) {
                const uint8_t *p = row + clampi(x + j, 0, w - 1) * 3;
                float kv = k[(i + r) * ks + (j + r)];
                s0 += kv * p[0]; s1 += kv * p[1]; s2 += kv * p[2];
            }
        }
        uint8_t *o = out.d + ((size_t)y * w + x) * 3;
        o[0] = (uint8_t)clampi((int)lrintf(s0 * norm), 0, 255);
        o[1] = (uint8_t)clampi((int)lrintf(s1 * norm), 0, 255);
        o[2] = (uint8_t)clampi((int)lrintf(s2 * norm), 0, 255);
    }
}

static inline void sobel_row(const Image in, Image out, int y) {
    int w = in.w, h = in.h;
    for (int x = 0; x < w; x++) {
        float gx[3] = {0}, gy[3] = {0};
        for (int i = -1; i <= 1; i++) {
            const uint8_t *row = in.d + (size_t)clampi(y + i, 0, h - 1) * w * 3;
            for (int j = -1; j <= 1; j++) {
                const uint8_t *p = row + clampi(x + j, 0, w - 1) * 3;
                float kx = SOBEL_X[(i + 1) * 3 + j + 1], ky = SOBEL_Y[(i + 1) * 3 + j + 1];
                for (int c = 0; c < 3; c++) { gx[c] += kx * p[c]; gy[c] += ky * p[c]; }
            }
        }
        uint8_t *o = out.d + ((size_t)y * w + x) * 3;
        for (int c = 0; c < 3; c++) o[c] = (uint8_t)clampi((int)lrintf(sqrtf(gx[c] * gx[c] + gy[c] * gy[c])), 0, 255);
    }
}

static inline void filter_row(const Image in, Image out, int y, int f) {
    if (f == 0)      conv_row(in, out, y, GAUSS5, 2, 1.0f / 256.0f);
    else if (f == 1) conv_row(in, out, y, SHARPEN3, 1, 1.0f);
    else             sobel_row(in, out, y);
}

/* ------------------------------------------------------------------ whole-image filters */
/* Sequential baseline: one thread, rows in order. */
static void filter_seq(const Image in, Image out, int f) {
    for (int y = 0; y < in.h; y++) filter_row(in, out, y, f);
}

/* Parallel (Workload A): the row loop is divided among the OpenMP thread team.
 * schedule(runtime): the policy is chosen at run time with omp_set_schedule() (see
 * set_schedule). Default is dynamic,16: rows are handed out in chunks of 16, which balances
 * load on hybrid CPUs (fast P-cores + slower E-cores) where equal static chunks would leave
 * the fast cores idle waiting for the slow ones. */
static void filter_par(const Image in, Image out, int f) {
    #pragma omp parallel for schedule(runtime)
    for (int y = 0; y < in.h; y++) filter_row(in, out, y, f);
}

/* Parses "static", "dynamic,16", "guided,4" ... and applies it to schedule(runtime) loops. */
static void set_schedule(const char *s) {
    omp_sched_t kind = omp_sched_dynamic;
    int chunk = 16;
    if (s && *s) {
        if (!strncmp(s, "static", 6))       { kind = omp_sched_static;  chunk = 0; }
        else if (!strncmp(s, "dynamic", 7)) { kind = omp_sched_dynamic; chunk = 16; }
        else if (!strncmp(s, "guided", 6))  { kind = omp_sched_guided;  chunk = 1; }
        else { fprintf(stderr, "unknown schedule %s\n", s); exit(1); }
        const char *c = strchr(s, ',');
        if (c) chunk = atoi(c + 1);
    }
    omp_set_schedule(kind, chunk);   /* chunk 0 = implementation default (static: equal blocks) */
}

static int filter_id(const char *s) {
    if (!strcmp(s, "blur")) return 0;
    if (!strcmp(s, "sharpen")) return 1;
    if (!strcmp(s, "edge")) return 2;
    fprintf(stderr, "unknown filter %s\n", s); exit(1);
}

/* ------------------------------------------------------------------ Workload A */
static void run_big(int size, int threads, const char *fname, int reps) {
    int f = filter_id(fname);
    omp_set_num_threads(threads > 0 ? threads : 1);
    Image in = img_alloc(size, size), out = img_alloc(size, size);
    img_generate(in, 1);
    memset(out.d, 0, (size_t)size * size * 3);
    for (int r = 0; r < reps; r++) {
        double t0 = omp_get_wtime();
        if (threads == 0) filter_seq(in, out, f); else filter_par(in, out, f);
        double t = omp_get_wtime() - t0;
        printf("big,%s,%d,%d,%.4f,%llu\n", fname, threads, r, t, (unsigned long long)checksum(out));
        fflush(stdout);
    }
    free(in.d); free(out.d);
}

/* ------------------------------------------------------------------ Workload B
 * A pool of POOL distinct 2000x2000 input images is kept in memory (stands in for files on
 * disk); job n filters pool[n % POOL]. Each thread owns a private output buffer, so the
 * images are processed completely independently (coarse-grained task parallelism). */
#define POOL 8
#define BW 2000
static void run_batch(int count, int threads, const char *fname, int reps) {
    int f = filter_id(fname);
    int T = threads > 0 ? threads : 1;
    omp_set_num_threads(T);
    Image pool[POOL];
    for (int i = 0; i < POOL; i++) { pool[i] = img_alloc(BW, BW); img_generate(pool[i], 100 + i); }
    Image *outs = malloc(sizeof(Image) * T);
    for (int t = 0; t < T; t++) outs[t] = img_alloc(BW, BW);

    for (int r = 0; r < reps; r++) {
        uint64_t total = 0;
        double t0 = omp_get_wtime();
        if (threads == 0) {
            for (int n = 0; n < count; n++) {
                filter_seq(pool[n % POOL], outs[0], f);
                total += outs[0].d[(n * 7919) % (BW * BW * 3)];
            }
        } else {
            #pragma omp parallel for schedule(dynamic, 1) reduction(+:total)
            for (int n = 0; n < count; n++) {
                Image o = outs[omp_get_thread_num()];      /* private buffer per thread */
                filter_seq(pool[n % POOL], o, f);           /* whole image on one thread */
                total += o.d[(n * 7919) % (BW * BW * 3)];
            }
        }
        double t = omp_get_wtime() - t0;
        printf("batch,%s,%d,%d,%.4f,%llu\n", fname, threads, r, t, (unsigned long long)total);
        fflush(stdout);
    }
    for (int i = 0; i < POOL; i++) free(pool[i].d);
    for (int t = 0; t < T; t++) free(outs[t].d);
    free(outs);
}

/* ------------------------------------------------------------------ user image (file mode)
 * Same row-parallel algorithm as Workload A, applied to a real image uploaded by the user. */
static void run_file(const char *in_path, int threads, const char *fname, int reps, const char *out_path) {
    int f = filter_id(fname);
    omp_set_num_threads(threads > 0 ? threads : 1);
    Image in = ppm_read(in_path), out = img_alloc(in.w, in.h);
    for (int r = 0; r < reps; r++) {
        double t0 = omp_get_wtime();
        if (threads == 0) filter_seq(in, out, f); else filter_par(in, out, f);
        double t = omp_get_wtime() - t0;
        printf("file,%s,%d,%d,%.4f,%llu\n", fname, threads, r, t, (unsigned long long)checksum(out));
        fflush(stdout);
    }
    if (out_path && *out_path) ppm_write(out_path, out, 0, 0, out.w, out.h);
    free(in.d); free(out.d);
}

/* ------------------------------------------------------------------ sample images */
static void run_samples(const char *dir) {
    char p[512];
    Image in = img_alloc(2000, 2000), out = img_alloc(2000, 2000);
    img_generate(in, 7);
    snprintf(p, sizeof p, "%s/original.ppm", dir); ppm_write(p, in, 500, 500, 800, 800);
    const char *names[3] = { "blur", "sharpen", "edge" };
    for (int f = 0; f < 3; f++) {
        filter_par(in, out, f);
        snprintf(p, sizeof p, "%s/%s.ppm", dir, names[f]); ppm_write(p, out, 500, 500, 800, 800);
    }
    free(in.d); free(out.d);
}

int main(int argc, char **argv) {
    if (argc >= 3 && !strcmp(argv[1], "samples")) { run_samples(argv[2]); return 0; }
    if (argc < 6) {
        fprintf(stderr, "usage: %s big|batch <size|count> <threads(0=sequential)> <blur|sharpen|edge> <reps> [schedule]\n"
                        "       %s file <in.ppm> <threads> <filter> <reps> [schedule] [out.ppm]\n"
                        "       %s samples <outdir>\n", argv[0], argv[0], argv[0]);
        return 1;
    }
    int threads = atoi(argv[3]), reps = atoi(argv[5]);
    set_schedule(argc >= 7 ? argv[6] : NULL);
    if (!strcmp(argv[1], "big"))        run_big(atoi(argv[2]), threads, argv[4], reps);
    else if (!strcmp(argv[1], "batch")) run_batch(atoi(argv[2]), threads, argv[4], reps);
    else if (!strcmp(argv[1], "file"))  run_file(argv[2], threads, argv[4], reps, argc >= 8 ? argv[7] : NULL);
    else { fprintf(stderr, "unknown mode %s\n", argv[1]); return 1; }
    return 0;
}
