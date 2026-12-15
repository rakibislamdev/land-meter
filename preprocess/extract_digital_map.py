r"""
Automatically extract closed plot/dag polygons from tiled Mouza map images
into a compact digital vector map JSON: public/maps/<id>-digital.json.

Uses:
  1. Adaptive local-contrast ink extraction + main mouza network isolation
  2. Per-plot morphological notch healing (eliminates inward bites from Bangla dag numbers touching walls)
  3. Exact Euclidean Voronoi expansion (cv2.distanceTransformWithLabels) so adjacent plots
     meet dead-center on the middle of every boundary ink line with zero gap.

Usage (PowerShell):
  python preprocess\extract_digital_map.py --id baghani-1
  python preprocess\extract_digital_map.py --all
"""
import argparse
import json
import math
import os
import time
import cv2
import numpy as np
from PIL import Image

T = 256


def stitch_zoom(map_dir: str, width: int, height: int, max_zoom: int, target_zoom: int):
    f = 2 ** (max_zoom - target_zoom)
    lw, lh = math.ceil(width / f), math.ceil(height / f)
    canvas = np.full((lh, lw, 3), (232, 228, 218), dtype=np.uint8)
    zdir = os.path.join(map_dir, str(target_zoom))
    for tx in range(math.ceil(lw / T)):
        xdir = os.path.join(zdir, str(tx))
        if not os.path.isdir(xdir):
            continue
        for ty in range(math.ceil(lh / T)):
            p = os.path.join(xdir, f"{ty}.jpg")
            if not os.path.exists(p):
                continue
            im = np.array(Image.open(p).convert("RGB"))
            y0, x0 = ty * T, tx * T
            y1, x1 = min(lh, y0 + T), min(lw, x0 + T)
            canvas[y0:y1, x0:x1] = im[: y1 - y0, : x1 - x0]
    return canvas, f


def extract_plots(img_rgb: np.ndarray, scale_f: int, preview_path: str | None = None, crop_preview_path: str | None = None):
    h, w = img_rgb.shape[:2]
    gray = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2GRAY)

    # 1. Local darkness relative to paper background (removes uneven scan lighting)
    blur_bg = cv2.GaussianBlur(gray, (0, 0), sigmaX=25)
    diff = blur_bg.astype(np.int16) - gray.astype(np.int16)

    # Boundary ink lines are darker and higher-contrast than faint blue/pencil annotations
    ink = ((diff > 30) & (gray < 170)).astype(np.uint8) * 255

    # Minimal 3x3 cross closing to bridge 1px hairline breaks without merging nearby digits into walls
    k_cross = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))
    ink_closed = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, k_cross, iterations=1)

    # 2. Keep only the main Mouza boundary network (largest connected component(s) of ink).
    # Automatically drops isolated Bangla dag digits, legend boxes, and margin text.
    num_l, labels, stats, _ = cv2.connectedComponentsWithStats(ink_closed, connectivity=8)
    if num_l <= 1:
        return []

    comp_areas = [(i, int(stats[i, cv2.CC_STAT_AREA])) for i in range(1, num_l)]
    comp_areas.sort(key=lambda x: x[1], reverse=True)
    largest_area = comp_areas[0][1]

    wall_mask = np.zeros_like(ink_closed)
    for cid, area in comp_areas:
        if area < max(20000, largest_area * 0.20):
            break
        wall_mask[labels == cid] = 255

    # 3. Find enclosed interior regions = connected components of (~wall_mask)
    interior = cv2.bitwise_not(wall_mask)
    ff = interior.copy()
    mask_ff = np.zeros((h + 2, w + 2), np.uint8)
    for seed in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
        if ff[seed[1], seed[0]] == 255:
            cv2.floodFill(ff, mask_ff, seed, 0)

    # Exterior background mask (everything flood-filled from image borders)
    exterior_mask = (interior == 255) & (ff == 0)

    n_reg, reg_labels, reg_stats, _ = cv2.connectedComponentsWithStats(ff, connectivity=4)

    min_area = max(90, int(360 / (scale_f * scale_f)))
    max_area = int(600000 / (scale_f * scale_f))

    # Build clean seed label map:
    #   0          = wall pixels (to be split along exact centerline)
    #   1..K       = valid plots
    #   EXT_LABEL  = exterior background (so outer plot edges also stop at exact centerline!)
    seed_labels = np.zeros((h, w), dtype=np.int32)
    valid_rids = []
    for rid in range(1, n_reg):
        area_z = int(reg_stats[rid, cv2.CC_STAT_AREA])
        if min_area <= area_z <= max_area:
            valid_rids.append(rid)

    EXT_LABEL = len(valid_rids) + 1
    seed_labels[exterior_mask] = EXT_LABEL

    # Also mark huge internal voids (> max_area) as exterior so plots next to rivers/open areas stop at centerline
    for rid in range(1, n_reg):
        area_z = int(reg_stats[rid, cv2.CC_STAT_AREA])
        if area_z > max_area:
            seed_labels[reg_labels == rid] = EXT_LABEL

    # 4. Per-plot digit-notch healing BEFORE Voronoi expansion:
    # If a handwritten Bangla digit touched a boundary line, it carved a concave notch into this plot.
    # Closing each plot individually (restricted strictly to wall/tiny-hole pixels, never overwriting other plots)
    # heals the digit notch cleanly back to the straight boundary line!
    k_heal_small = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
    k_heal_med = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (23, 23))

    # First place all raw valid plot seeds so we know where other plots are
    for new_id, rid in enumerate(valid_rids, start=1):
        x = int(reg_stats[rid, cv2.CC_STAT_LEFT])
        y = int(reg_stats[rid, cv2.CC_STAT_TOP])
        bw = int(reg_stats[rid, cv2.CC_STAT_WIDTH])
        bh = int(reg_stats[rid, cv2.CC_STAT_HEIGHT])
        sub_reg = reg_labels[y : y + bh, x : x + bw] == rid
        seed_labels[y : y + bh, x : x + bw][sub_reg] = new_id

    # Now heal inward digit notches per plot without ever encroaching on another plot or exterior
    pad = 14
    for new_id, rid in enumerate(valid_rids, start=1):
        x = int(reg_stats[rid, cv2.CC_STAT_LEFT])
        y = int(reg_stats[rid, cv2.CC_STAT_TOP])
        bw = int(reg_stats[rid, cv2.CC_STAT_WIDTH])
        bh = int(reg_stats[rid, cv2.CC_STAT_HEIGHT])
        x0, y0 = max(0, x - pad), max(0, y - pad)
        x1, y1 = min(w, x + bw + pad), min(h, y + bh + pad)

        sub_seed = seed_labels[y0:y1, x0:x1]
        mine = (sub_seed == new_id).astype(np.uint8) * 255

        # Choose healing kernel proportional to plot size (smaller plots get gentler close so narrow shapes stay true)
        k_heal = k_heal_small if min(bw, bh) < 42 else k_heal_med
        healed = cv2.morphologyEx(mine, cv2.MORPH_CLOSE, k_heal)

        # Fill any internal holes (e.g. closed loops inside digits 0, 4, 8)
        cnts_h, _ = cv2.findContours(healed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if cnts_h:
            cv2.drawContours(healed, cnts_h, -1, 255, thickness=cv2.FILLED)

        # Only claim pixels that are currently wall/unassigned (sub_seed == 0) AND not directly touching another plot
        # (erode `other` by 1px? Actually keep a 1px buffer from other seeds so Voronoi still splits the wall at centerline!)
        other = ((sub_seed > 0) & (sub_seed != new_id)).astype(np.uint8) * 255
        other_buf = cv2.dilate(other, k_cross, iterations=2)
        claim = (healed == 255) & (sub_seed == 0) & (other_buf == 0)
        sub_seed[claim] = new_id

    # 5. Exact Euclidean Voronoi expansion across all remaining wall pixels!
    # Every wall pixel is assigned to its mathematically nearest region (plot or exterior),
    # placing every shared boundary DEAD-CENTER on the middle of the ink line with ZERO gap!
    wall_unknown = (seed_labels == 0).astype(np.uint8) * 255
    _, cc_labels = cv2.distanceTransformWithLabels(wall_unknown, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_CCOMP)
    lut = np.zeros(int(cc_labels.max()) + 1, dtype=np.int32)
    nz = seed_labels > 0
    lut[cc_labels[nz]] = seed_labels[nz]
    expanded = lut[cc_labels]

    # 6. Extract crisp simplified polygons from the centerline-expanded regions
    plots = []
    for new_id, rid in enumerate(valid_rids, start=1):
        x = int(reg_stats[rid, cv2.CC_STAT_LEFT])
        y = int(reg_stats[rid, cv2.CC_STAT_TOP])
        bw = int(reg_stats[rid, cv2.CC_STAT_WIDTH])
        bh = int(reg_stats[rid, cv2.CC_STAT_HEIGHT])
        margin = 16
        x0, y0 = max(0, x - margin), max(0, y - margin)
        x1, y1 = min(w, x + bw + margin), min(h, y + bh + margin)

        roi = (expanded[y0:y1, x0:x1] == new_id).astype(np.uint8) * 255
        contours, _ = cv2.findContours(roi, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not contours:
            continue
        cnt = max(contours, key=cv2.contourArea)
        peri = cv2.arcLength(cnt, True)
        if peri < 20:
            continue

        # Tight simplification to keep boundaries crisp & flush along shared centerlines
        eps = max(1.6, min(4.0, 0.0055 * peri))
        approx = cv2.approxPolyDP(cnt, eps, True)
        if len(approx) < 3:
            continue

        pts = [
            [int(round((int(pt[0][0]) + x0) * scale_f)), int(round((int(pt[0][1]) + y0) * scale_f))]
            for pt in approx
        ]

        # Exact shoelace area & area-weighted centroid in native px^2
        s = 0.0
        cx_acc = 0.0
        cy_acc = 0.0
        n_pts = len(pts)
        for i in range(n_pts):
            x1p, y1p = pts[i]
            x2p, y2p = pts[(i + 1) % n_pts]
            cross = x1p * y2p - x2p * y1p
            s += cross
            cx_acc += (x1p + x2p) * cross
            cy_acc += (y1p + y2p) * cross
        area_native = abs(s) / 2.0
        if area_native < 300:
            continue
        if abs(s) > 1e-6:
            cx = int(round(cx_acc / (3.0 * s)))
            cy = int(round(cy_acc / (3.0 * s)))
        else:
            cx = int(round(sum(p[0] for p in pts) / n_pts))
            cy = int(round(sum(p[1] for p in pts) / n_pts))

        plots.append({
            "pts": pts,
            "cx": cx,
            "cy": cy,
            "areaPx": round(area_native, 1),
        })

    # Sort plots top-to-bottom (in horizontal bands), then left-to-right for natural numbering
    plots.sort(key=lambda p: (p["cy"] // 220, p["cx"]))
    for idx, p in enumerate(plots, start=1):
        p["id"] = idx

    if preview_path or crop_preview_path:
        vis = img_rgb.copy()
        overlay = vis.copy()
        rng = np.random.default_rng(42)
        polys_z = []
        for p in plots:
            arr = np.array([[pt[0] / scale_f, pt[1] / scale_f] for pt in p["pts"]], dtype=np.int32)
            polys_z.append(arr)
            col = tuple(int(c) for c in rng.integers(60, 190, size=3))
            cv2.fillPoly(overlay, [arr], col)
        cv2.addWeighted(overlay, 0.25, vis, 0.75, 0, vis)
        cv2.polylines(vis, polys_z, True, (11, 90, 84), 1, cv2.LINE_AA)

        if preview_path:
            os.makedirs(os.path.dirname(preview_path), exist_ok=True)
            ph = 1400
            pw = int(round(w * ph / h))
            Image.fromarray(vis).resize((pw, ph), Image.LANCZOS).save(preview_path, quality=88)

        if crop_preview_path and plots:
            # Save a zoomed-in crop around the northern cluster (top 25% of plots) for sharp visual verification
            xs = [pt[0] / scale_f for p in plots[:45] for pt in p["pts"]]
            ys = [pt[1] / scale_f for p in plots[:45] for pt in p["pts"]]
            cx0 = max(0, int(min(xs)) - 40)
            cy0 = max(0, int(min(ys)) - 40)
            cx1 = min(w, int(max(xs)) + 40)
            cy1 = min(h, int(max(ys)) + 40)
            Image.fromarray(vis[cy0:cy1, cx0:cx1]).save(crop_preview_path, quality=92)

    return plots


def process_map(info: dict, maps_root: str, target_zoom: int, preview_dir: str | None):
    t0 = time.time()
    mid = info["id"]
    map_dir = os.path.join(maps_root, mid)
    print(f"[{mid}] Stitching zoom {target_zoom}...")
    img, f = stitch_zoom(map_dir, info["width"], info["height"], info["maxZoom"], target_zoom)
    preview_path = os.path.join(preview_dir, f"{mid}-preview.jpg") if preview_dir else None
    crop_path = os.path.join(preview_dir, f"{mid}-crop.jpg") if preview_dir else None
    print(f"[{mid}] Segmenting plots (image {img.shape[1]}x{img.shape[0]}, scale={f}x)...")
    plots = extract_plots(img, f, preview_path, crop_path)

    total_area_px = round(sum(p["areaPx"] for p in plots), 1)
    if plots:
        all_x = [pt[0] for p in plots for pt in p["pts"]]
        all_y = [pt[1] for p in plots for pt in p["pts"]]
        bounds = [min(all_x), min(all_y), max(all_x), max(all_y)]
    else:
        bounds = [0, 0, info["width"], info["height"]]

    out_path = os.path.join(maps_root, f"{mid}-digital.json")
    payload = {
        "mapId": mid,
        "generatedAt": int(time.time() * 1000),
        "plotCount": len(plots),
        "totalAreaPx": total_area_px,
        "bounds": bounds,
        "plots": plots,
    }
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, separators=(",", ":"))

    ft_per_px = info["feetPerInch"] / info["ppi"]
    total_dec = total_area_px * ft_per_px * ft_per_px / 435.6
    print(
        f"[{mid}] Done in {time.time() - t0:.1f}s -> {len(plots)} plots, "
        f"total {total_dec:.2f} decimal ({total_dec / 100:.2f} acres), "
        f"saved {os.path.getsize(out_path) / 1024:.1f} KB"
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--id", help="Single map id from public/maps.json")
    ap.add_argument("--all", action="store_true", help="Process all maps in public/maps.json")
    ap.add_argument("--zoom", type=int, default=5, help="Zoom level to stitch (default 5)")
    ap.add_argument("--preview-dir", default=None, help="Optional directory for verification previews")
    args = ap.parse_args()

    maps_json = os.path.join("public", "maps.json")
    maps = json.load(open(maps_json, encoding="utf-8"))
    targets = maps if args.all or not args.id else [m for m in maps if m["id"] == args.id]
    for m in targets:
        process_map(m, os.path.join("public", "maps"), args.zoom, args.preview_dir)


if __name__ == "__main__":
    main()
