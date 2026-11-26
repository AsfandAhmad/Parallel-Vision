"""Builds the composite figures for the report (report/figures/): the NASA dataset montage and the
before/after strip of real engine outputs. Run after the photos exist in library/ and frontend/public/img/photos/."""
import json, os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
PHOTOS = os.path.join(ROOT, "frontend", "public", "img", "photos")
OUT = os.path.join(ROOT, "report", "figures")
SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
SANS_B = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def cover(im, w, h):
    r = max(w / im.width, h / im.height)
    im = im.resize((int(im.width * r) + 1, int(im.height * r) + 1), Image.LANCZOS)
    l, t = (im.width - w) // 2, (im.height - h) // 2
    return im.crop((l, t, l + w, t + h))


def montage():
    lib = json.load(open(os.path.join(HERE, "library", "library.json")))
    W, H, gap, cap, cols = 420, 300, 16, 86, 4
    rows = (len(lib) + cols - 1) // cols
    big, small = ImageFont.truetype(SANS_B, 30), ImageFont.truetype(SANS, 25)
    m = Image.new("RGB", (cols * W + (cols - 1) * gap, rows * (H + cap) + (rows - 1) * gap), "white")
    d = ImageDraw.Draw(m)
    for i, x in enumerate(lib):
        cx, cy = (i % cols) * (W + gap), (i // cols) * (H + cap + gap)
        m.paste(cover(Image.open(os.path.join(HERE, "library", f"{x['slug']}.jpg")).convert("RGB"), W, H), (cx, cy))
        d.text((cx, cy + H + 8), x["title"], font=big, fill=(20, 24, 29))
        d.text((cx, cy + H + 46), f"{x['width']} × {x['height']}", font=small, fill=(95, 100, 108))
    m.save(os.path.join(OUT, "nasa_dataset.jpg"), quality=86)


def outputs():
    pairs = [("glaciers", "edge", "Himalayan glaciers · Sobel edge"),
             ("city", "sharpen", "City lights · Sharpen 3×3"),
             ("dunes", "blur", "Sand dunes · Gaussian blur 5×5")]
    W, H, gap, cap = 560, 360, 16, 58
    font = ImageFont.truetype(SANS_B, 30)
    m = Image.new("RGB", (2 * W + gap, len(pairs) * (H + cap) + (len(pairs) - 1) * gap), "white")
    d = ImageDraw.Draw(m)
    for i, (s, f, label) in enumerate(pairs):
        y = i * (H + cap + gap)
        for j, name in enumerate([f"{s}-orig.jpg", f"{s}-{f}.jpg"]):
            m.paste(cover(Image.open(os.path.join(PHOTOS, name)).convert("RGB"), W, H), (j * (W + gap), y))
        d.text((0, y + H + 10), label, font=font, fill=(20, 24, 29))
    m.save(os.path.join(OUT, "real_outputs.jpg"), quality=86)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    montage(); outputs()
    print("figures written to", OUT)
