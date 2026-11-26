"""User image uploads: store as PPM for the C engine + PNG previews for the browser."""
import io
import json
import time
import uuid

from PIL import Image, ImageOps

from config import LIBRARY_DIR, UPLOAD_DIR, OUTPUT_DIR, MAX_UPLOAD_PIXELS, PREVIEW_MAX_SIDE

Image.MAX_IMAGE_PIXELS = MAX_UPLOAD_PIXELS * 2      # Pillow decompression-bomb guard


class ImageError(ValueError):
    pass


def _preview(im: Image.Image, path):
    p = im.copy()
    p.thumbnail((PREVIEW_MAX_SIDE, PREVIEW_MAX_SIDE))
    p.save(path, "PNG", optimize=True)


def save_upload(data: bytes, filename: str, iid: str | None = None, extra: dict | None = None) -> dict:
    try:
        im = Image.open(io.BytesIO(data))
        im = ImageOps.exif_transpose(im).convert("RGB")
    except Image.DecompressionBombError as e:
        raise ImageError(f"image is too large (limit {MAX_UPLOAD_PIXELS/1e6:.0f} MP)") from e
    except Exception as e:  # noqa: BLE001
        raise ImageError("not a supported image file (use PNG, JPG, BMP, WebP or TIFF)") from e
    w, h = im.size
    if w * h > MAX_UPLOAD_PIXELS:
        raise ImageError(f"image is {w}×{h} ({w*h/1e6:.1f} MP); limit is {MAX_UPLOAD_PIXELS/1e6:.0f} MP")
    if w < 16 or h < 16:
        raise ImageError("image is too small (minimum 16×16)")
    iid = iid or uuid.uuid4().hex[:12]
    im.save(UPLOAD_DIR / f"{iid}.ppm", "PPM")
    _preview(im, UPLOAD_DIR / f"{iid}.png")
    meta = {"id": iid, "name": filename, "width": w, "height": h, "pixels": w * h,
            "megapixels": round(w * h / 1e6, 2), "uploaded": time.time(),
            "preview_url": f"/data/uploads/{iid}.png", **(extra or {})}
    (UPLOAD_DIR / f"{iid}.json").write_text(json.dumps(meta))
    return meta


def library() -> list[dict]:
    p = LIBRARY_DIR / "library.json"
    return json.loads(p.read_text()) if p.exists() else []


def use_library(slug: str) -> dict:
    """Registers a library photo as an input image (once) and returns its upload metadata."""
    item = next((x for x in library() if x["slug"] == slug), None)
    if not item:
        raise ImageError(f"unknown sample '{slug}'")
    iid = "lib" + "".join(ch for ch in slug if ch.isalnum())
    meta = get_upload(iid)
    if meta:
        return meta
    data = (LIBRARY_DIR / f"{slug}.jpg").read_bytes()
    return save_upload(data, f"{item['title']}.jpg", iid=iid, extra={"library": slug, "credit": f"NASA · {item['mission']}"})


def get_upload(iid: str) -> dict | None:
    if not iid.isalnum():
        return None
    p = UPLOAD_DIR / f"{iid}.json"
    return json.loads(p.read_text()) if p.exists() else None


def list_uploads() -> list[dict]:
    items = [json.loads(p.read_text()) for p in UPLOAD_DIR.glob("*.json")]
    return sorted(items, key=lambda m: m["uploaded"], reverse=True)


def ppm_path(iid: str) -> str:
    return str(UPLOAD_DIR / f"{iid}.ppm")


def output_paths(job_id: str) -> tuple[str, str, str]:
    """(engine PPM output, full PNG, preview PNG URL)."""
    return (str(OUTPUT_DIR / f"{job_id}.ppm"), str(OUTPUT_DIR / f"{job_id}.png"), f"/data/outputs/{job_id}_preview.png")


def finalize_output(job_id: str) -> dict:
    """Converts the engine's PPM output to PNGs and deletes the large PPM."""
    ppm, full_png, _ = output_paths(job_id)
    im = Image.open(ppm).convert("RGB")
    im.save(full_png, "PNG")
    _preview(im, OUTPUT_DIR / f"{job_id}_preview.png")
    (OUTPUT_DIR / f"{job_id}.ppm").unlink(missing_ok=True)
    return {"output_url": f"/data/outputs/{job_id}.png", "output_preview_url": f"/data/outputs/{job_id}_preview.png"}
