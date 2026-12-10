"""
PDF (scanned map) -> deep-zoom JPEG tiles + public/maps.json entry.

Usage (PowerShell):
  python preprocess\make_tiles.py --pdf .\14-1_.pdf --id baghani-1 --name "Baghani Sheet 1 (JL 14)" --scale-in-ft 330
Needs: poppler (pdfimages) in PATH, pip install pillow
"""
import argparse, json, math, subprocess, tempfile, os, glob
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
T = 256

ap = argparse.ArgumentParser()
ap.add_argument("--pdf", required=True)
ap.add_argument("--id", required=True)
ap.add_argument("--name", required=True)
ap.add_argument("--scale-in-ft", type=float, default=330.0, help="feet per inch on the original sheet (16in=1mile -> 330)")
ap.add_argument("--out", default="public/maps")
a = ap.parse_args()

with tempfile.TemporaryDirectory() as tmp:
    # extract the embedded scan at native resolution (no re-sampling)
    subprocess.run(["pdfimages", "-j", "-f", "1", "-l", "1", a.pdf, os.path.join(tmp, "p")], check=True)
    src = sorted(glob.glob(os.path.join(tmp, "p-*")))[0]
    ppi = float(subprocess.run(["pdfimages", "-list", a.pdf], capture_output=True, text=True).stdout.split("\n")[2].split()[12])
    img = Image.open(src).convert("RGB")
    W, H = img.size
    N = max(0, math.ceil(math.log2(max(W, H) / T)))
    base = os.path.join(a.out, a.id)
    for z in range(N + 1):
        f = 2 ** (N - z)                     # native px per tile-px at this zoom
        lw, lh = math.ceil(W / f), math.ceil(H / f)
        lvl = img if f == 1 else img.resize((lw, lh), Image.LANCZOS)
        for ty in range(math.ceil(lh / T)):
            for tx in range(math.ceil(lw / T)):
                tile = lvl.crop((tx * T, ty * T, min(lw, (tx + 1) * T), min(lh, (ty + 1) * T)))
                canvas = Image.new("RGB", (T, T), (232, 228, 218))
                canvas.paste(tile, (0, 0))
                d = os.path.join(base, str(z), str(tx)); os.makedirs(d, exist_ok=True)
                canvas.save(os.path.join(d, f"{ty}.jpg"), quality=82)
        print("zoom", z, "done")

mp = os.path.join(a.out, "..", "maps.json")
data = json.load(open(mp)) if os.path.exists(mp) else []
data = [m for m in data if m["id"] != a.id]
data.append({"id": a.id, "name": a.name, "width": W, "height": H, "maxZoom": N, "ppi": ppi, "feetPerInch": a.scale_in_ft})
json.dump(data, open(mp, "w"), ensure_ascii=False, indent=2)
print("OK", W, H, "N =", N, "ppi", ppi)
