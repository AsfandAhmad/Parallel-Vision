"""Reads results.csv, computes speedup/efficiency, draws graphs, converts sample images to PNG."""
import csv, statistics, os, json
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from PIL import Image

os.chdir(os.path.dirname(os.path.abspath(__file__)))
os.makedirs("plots", exist_ok=True)
rows = list(csv.DictReader(open("results.csv")))

data = {}  # (workload, filter) -> {threads: [times]}
for r in rows:
    data.setdefault((r["workload"], r["filter"]), {}).setdefault(int(r["threads"]), []).append(float(r["time_s"]))

summary = {}
for key, d in data.items():
    med = {t: statistics.median(v) for t, v in d.items()}
    seq = med[0]
    summary[key] = [(t, med[t], seq / med[t], seq / med[t] / t) for t in sorted(med) if t > 0]
    summary[key].insert(0, (0, seq, 1.0, 1.0))

labels = {("big", "sharpen"): "20k×20k – Sharpen 3×3", ("big", "edge"): "20k×20k – Sobel edge",
          ("big", "blur"): "20k×20k – Gaussian 5×5", ("batch", "sharpen"): "Batch 500×(2000×2000) – Sharpen"}
order = [k for k in labels if k in summary]

def fig(ylabel, title, idx, fname, ideal=False):
    plt.figure(figsize=(7, 4.5))
    for k in order:
        pts = [p for p in summary[k] if p[0] > 0]
        plt.plot([p[0] for p in pts], [p[idx] for p in pts], marker="o", label=labels[k])
    tmax = max(p[0] for k in order for p in summary[k])
    if ideal == "speedup":
        plt.plot([1, tmax], [1, tmax], "k--", lw=1, label="Ideal (linear)")
    if ideal == "eff":
        plt.axhline(1.0, color="k", ls="--", lw=1, label="Ideal (100%)")
    plt.axvline(12, color="grey", ls=":", lw=1)
    plt.text(12.2, plt.ylim()[1] * 0.92, "12 hw threads", color="grey", fontsize=8)
    plt.xlabel("Number of OpenMP threads"); plt.ylabel(ylabel); plt.title(title)
    plt.xticks([1, 2, 4, 8, 12, 16]); plt.grid(alpha=0.3); plt.legend(fontsize=8)
    plt.tight_layout(); plt.savefig(f"plots/{fname}", dpi=150); plt.close()

fig("Execution time (s)", "Execution time vs threads", 1, "time.png")
fig("Speedup  S = T_seq / T_p", "Speedup vs threads", 2, "speedup.png", ideal="speedup")
fig("Efficiency  E = S / p", "Efficiency vs threads", 3, "efficiency.png", ideal="eff")

# checksum verification: every run of a (workload, filter) must give the same checksum
verify = {}
for r in rows:
    verify.setdefault((r["workload"], r["filter"]), set()).add(r["checksum"])

json.dump({"summary": {f"{k[0]}|{k[1]}": v for k, v in summary.items()},
           "verified": {f"{k[0]}|{k[1]}": len(v) == 1 for k, v in verify.items()}},
          open("summary.json", "w"), indent=1)

for name in ["original", "blur", "sharpen", "edge"]:
    p = f"samples/{name}.ppm"
    if os.path.exists(p):
        Image.open(p).save(f"samples/{name}.png")
print(json.dumps({f"{k[0]}|{k[1]}": [(t, round(tm, 3), round(s, 2), round(e, 2)) for t, tm, s, e in v] for k, v in summary.items()}, indent=1))
print("verified:", {f"{k[0]}|{k[1]}": len(v) == 1 for k, v in verify.items()})
