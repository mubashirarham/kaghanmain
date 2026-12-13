"""
Kaghan Properties — DHA Margalla Enclave Vector CAD Overlay Extractor
---------------------------------------------------------------------
Extracts georeferenced vector plot polygons, plot numbers, exact edge dimensions,
neighboring plot blueprints, street/amenity labels, land-use zones, and a compact
client-side search index directly from the local Civil 3D Master Plan PDF:
    assets/docs/margalla-enclave-master-plan.pdf

Outputs to assets/maps/margalla-enclave/:
    meta.json               Society metadata, blocks, classes, landuse key, Esri Wayback releases
    plots-compact.json      Quantized vector polygons & attributes for all selectable plots
    landuse-compact.json    Vector polygons for parks, lakes/creeks, greenbelts, civic, schools, utilities
    labels.json             Rotated street names & landmark/amenity labels
    search.json             Ultra-compact instant search index (plots, streets, blocks, landmarks)
    dims/<0..f>.json        16 sharded architectural blueprint files (exact sides, corners, neighbors, compass)
"""

import hashlib
import json
import math
import os
import re
import time
from collections import Counter

import numpy as np
import pymupdf
import shapely
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import polygonize, unary_union
from shapely.strtree import STRtree

ROOT = r"d:\Kaghan Main"
PDF_PATH = os.path.join(ROOT, "assets", "docs", "margalla-enclave-master-plan.pdf")
OUT_DIR = os.path.join(ROOT, "assets", "maps", "margalla-enclave")
DIMS_DIR = os.path.join(OUT_DIR, "dims")
os.makedirs(DIMS_DIR, exist_ok=True)

# ---------------------------------------------------------------------------
# 1. Rigid Similarity Georeferencing (PDF -> Rotated -> Web Mercator -> WGS84)
#    Calibrated via 5 distributed landmarks across DHA Margalla Enclave.
#    Preserves exact 1:1 CAD aspect ratios and 90-degree plot angles.
# ---------------------------------------------------------------------------
EARTH_R = 6378137.0
MID_LAT = 33.697
COS_MID_LAT = math.cos(math.radians(MID_LAT))


def latlng_to_merc(lat, lng):
    x = EARTH_R * math.radians(lng)
    y = EARTH_R * math.log(math.tan(math.pi / 4.0 + math.radians(lat) / 2.0))
    return x, y


def merc_to_latlng(x, y):
    lng = math.degrees(x / EARTH_R)
    lat = math.degrees(2.0 * math.atan(math.exp(y / EARTH_R)) - math.pi / 2.0)
    return lat, lng


def rgb_hex(c):
    if not c:
        return None
    if len(c) == 1:
        v = int(round(c[0] * 255))
        return f"#{v:02x}{v:02x}{v:02x}"
    return "#{:02x}{:02x}{:02x}".format(*(int(round(x * 255)) for x in c[:3]))


PALETTE = [
    ("5M", (194, 76, 106)),
    ("10M", (255, 191, 0)),
    ("1K", (255, 159, 127)),
    ("1K_P2", (242, 207, 222)),
    ("COM", (0, 127, 255)),
    ("COM2", (0, 191, 255)),
    ("APT", (209, 188, 138)),
    ("PARK", (0, 255, 0)),
    ("GREEN", (165, 221, 110)),
    ("GREEN2", (165, 221, 0)),
    ("WATER", (0, 255, 255)),
    ("CIVIC", (255, 0, 0)),
    ("CIVIC2", (203, 85, 93)),
    ("EDU", (255, 255, 0)),
    ("UTIL", (110, 221, 165)),
    ("UTIL2", (255, 0, 255)),
    ("WHITE", (255, 255, 255)),
]


def classify_rgb(r, g, b):
    best_k, best_d = "WHITE", 999999
    for k, (pr, pg, pb) in PALETTE:
        d = (int(r) - pr) ** 2 + (int(g) - pg) ** 2 + (int(b) - pb) ** 2
        if d < best_d:
            best_d = d
            best_k = k
    return best_k if best_d < 4500 else "OTHER"


# Spatial Block definitions for DHA Margalla Enclave (Phase I + Phase II)
BLOCKS = [
    {"id": "ME-1", "label": "J-2/1 (ME-1)", "aliases": ["ME-1", "ME1", "J-2/1", "J2/1", "Sector A"], "lon": 73.1847, "lat": 33.6907},
    {"id": "ME-2", "label": "J-2/2 (ME-2)", "aliases": ["ME-2", "ME2", "J-2/2", "J2/2", "Sector B"], "lon": 73.1707, "lat": 33.6963},
    {"id": "ME-3", "label": "J-2/3 (ME-3)", "aliases": ["ME-3", "ME3", "J-2/3", "J2/3", "Sector C"], "lon": 73.1866, "lat": 33.7061},
    {"id": "ME-4", "label": "J-2/4 (ME-4)", "aliases": ["ME-4", "ME4", "J-2/4", "J2/4", "Sector D"], "lon": 73.1908, "lat": 33.6960},
    {"id": "Lake District", "label": "Lake District", "aliases": ["Lake District", "LD", "Lake"], "lon": 73.1809, "lat": 33.6953},
    {"id": "Phase II", "label": "Phase II (Kuri Ext.)", "aliases": ["Phase II", "Phase 2", "P2", "Kuri", "Extension"], "lon": 73.1965, "lat": 33.6868},
]

# Approximate spatial polygons for accurate Block assignment in (lng, lat)
BLOCK_POLYS = {
    "Phase II": Polygon([
        (73.1815, 33.6852), (73.1860, 33.6865), (73.1920, 33.6895),
        (73.1945, 33.6915), (73.2040, 33.6970), (73.2180, 33.6970),
        (73.2180, 33.6750), (73.1750, 33.6750), (73.1750, 33.6838),
    ]),
    "Lake District": Polygon([
        (73.1765, 33.6922), (73.1835, 33.6928), (73.1848, 33.6978),
        (73.1818, 33.7005), (73.1770, 33.6982), (73.1752, 33.6948),
    ]),
    "ME-2": Polygon([
        (73.1550, 33.6800), (73.1755, 33.6850), (73.1755, 33.6948),
        (73.1772, 33.6988), (73.1778, 33.7055), (73.1680, 33.7070),
        (73.1550, 33.7040),
    ]),
    "ME-3": Polygon([
        (73.1750, 33.7000), (73.1825, 33.7005), (73.1870, 33.6995),
        (73.1945, 33.7010), (73.2100, 33.7060), (73.2050, 33.7220),
        (73.1700, 33.7200),
    ]),
    "ME-4": Polygon([
        (73.1848, 33.6930), (73.1925, 33.6910), (73.2040, 33.6950),
        (73.2040, 33.7040), (73.1865, 33.7000), (73.1842, 33.6970),
    ]),
    "ME-1": Polygon([
        (73.1730, 33.6830), (73.1865, 33.6860), (73.1942, 33.6912),
        (73.1848, 33.6932), (73.1755, 33.6932),
    ]),
}


def assign_block(lng, lat):
    pt = Point(lng, lat)
    for b_id in ["Phase II", "Lake District", "ME-2", "ME-3", "ME-4", "ME-1"]:
        if BLOCK_POLYS[b_id].contains(pt):
            return b_id
    # Nearest block center fallback
    best_id, best_d = "ME-1", 1e9
    for b in BLOCKS:
        d = (lng - b["lon"]) ** 2 + (lat - b["lat"]) ** 2
        if d < best_d:
            best_d = d
            best_id = b["id"]
    return best_id


def clean_street_name(raw):
    s = re.sub(r"\s+", " ", raw).strip()
    s = re.sub(r"\bSTREET\s+NO[-\s]*(\d+[A-Z]?)", r"Street-\1", s, flags=re.I)
    s = re.sub(r"\bST\s*NO[-\s]*(\d+[A-Z]?)", r"Street-\1", s, flags=re.I)
    s = re.sub(r"\bSt-(\d+[A-Z]?)", r"Street-\1", s, flags=re.I)
    s = re.sub(r"\(?\s*(\d{2,3})'\s*W(?:ide)?\s*\)?", r" (\1' Wide)", s, flags=re.I)
    s = re.sub(r"\(?\s*(\d{2,3})'\s*ROW\s*\)?", r" (\1' ROW)", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def extract_street_width_ft(name):
    m = re.search(r"(\d{2,3})\s*['’]", name or "")
    return int(m.group(1)) if m else 0


def snap_standard_ft(val):
    for std in (20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 100, 120, 150, 200):
        if abs(val - std) <= 0.65:
            return float(std)
    return round(val, 1)


def main():
    t0 = time.time()
    print(f"Opening {PDF_PATH} ...", flush=True)
    doc = pymupdf.open(PDF_PATH)
    page = doc[0]
    rot_mat = page.rotation_matrix

    # Fit rigid similarity transform: rotated PDF (rx, -ry) -> Web Mercator (mx, my)
    gcps = [
        ((1227.7, 932.1), (33.706757, 73.178094)),  # Botanical Garden
        ((989.0, 1040.9), (33.701216, 73.181324)),  # Sports Club
        ((674.7, 1053.8), (33.693938, 73.181902)),  # Grand Mosque
        ((369.7, 996.8), (33.686973, 73.180366)),   # P.Building 3.43K
        ((615.5, 590.5), (33.692403, 73.169030)),   # Police Station
    ]
    src_pts, dst_pts = [], []
    for (x0, y0), (lat, lng) in gcps:
        pr = pymupdf.Point(x0, y0) * rot_mat
        src_pts.append([pr.x, -pr.y])
        dst_pts.append(list(latlng_to_merc(lat, lng)))
    src_pts = np.array(src_pts)
    dst_pts = np.array(dst_pts)
    src_c = src_pts.mean(0)
    dst_c = dst_pts.mean(0)
    z_s = (src_pts[:, 0] - src_c[0]) + 1j * (src_pts[:, 1] - src_c[1])
    z_d = (dst_pts[:, 0] - dst_c[0]) + 1j * (dst_pts[:, 1] - dst_c[1])
    c_sim = np.vdot(z_s, z_d) / np.vdot(z_s, z_s)
    scale_merc = abs(c_sim)
    theta_rad = math.atan2(c_sim.imag, c_sim.real)
    ft_per_pt = scale_merc * COS_MID_LAT * 3.28084
    sqft_per_sqpt = ft_per_pt ** 2
    print(f"Rigid georef: {ft_per_pt:.4f} ft/pt ({sqft_per_sqpt:.2f} sq ft/sq pt), theta={math.degrees(theta_rad):.3f} deg", flush=True)

    def pdf_to_merc(x, y):
        pr = pymupdf.Point(x, y) * rot_mat
        z = ((pr.x - src_c[0]) + 1j * (-pr.y - src_c[1])) * c_sim + (dst_c[0] + 1j * dst_c[1])
        return z.real, z.imag

    def pdf_to_latlng(x, y):
        mx, my = pdf_to_merc(x, y)
        return merc_to_latlng(mx, my)

    def pdf_to_ground_ft(x, y):
        # Local East-North coordinates in feet (true north = +y, true east = +x)
        mx, my = pdf_to_merc(x, y)
        return (mx - dst_c[0]) * COS_MID_LAT * 3.28084, (my - dst_c[1]) * COS_MID_LAT * 3.28084

    # Render rotated page at 2x for fast, accurate fill-color classification
    scale_r = 2.0
    pix = page.get_pixmap(matrix=pymupdf.Matrix(scale_r, scale_r))
    img_arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)[:, :, :3]
    img_h, img_w = img_arr.shape[:2]

    def sample_poly_color(poly):
        minx, miny, maxx, maxy = poly.bounds
        cx, cy = poly.centroid.x, poly.centroid.y
        pts_raw = [(cx, cy)]
        for fx, fy in ((0.28, 0.28), (0.72, 0.28), (0.28, 0.72), (0.72, 0.72), (0.5, 0.22), (0.5, 0.78), (0.22, 0.5), (0.78, 0.5)):
            px = minx + (maxx - minx) * fx
            py = miny + (maxy - miny) * fy
            if poly.contains(Point(px, py)):
                pts_raw.append((px, py))
        votes = Counter()
        for x, y in pts_raw:
            pr = pymupdf.Point(x, y) * rot_mat
            ix = int(round(pr.x * scale_r))
            iy = int(round(pr.y * scale_r))
            if 0 <= ix < img_w and 0 <= iy < img_h:
                r, g, b = img_arr[iy, ix]
                if int(r) + int(g) + int(b) < 170:
                    continue
                votes[classify_rgb(r, g, b)] += 1
        if not votes:
            return "WHITE"
        non_w = [(k, v) for k, v in votes.items() if k not in ("WHITE", "OTHER")]
        if non_w:
            non_w.sort(key=lambda kv: -kv[1])
            return non_w[0][0]
        return votes.most_common(1)[0][0]

    # -----------------------------------------------------------------------
    # 2. Parse Drawings & Text from PDF
    # -----------------------------------------------------------------------
    print("Reading PDF drawings and text...", flush=True)
    drawings = page.get_drawings()
    td = page.get_text("dict")

    plot_num_pts = []
    street_labels = []
    poi_labels = []
    dim_tags = []

    for b in td["blocks"]:
        if b.get("type") != 0:
            continue
        for ln in b["lines"]:
            t = "".join(sp["text"] for sp in ln["spans"]).strip()
            if not t:
                continue
            bb = ln["bbox"]
            cx, cy = (bb[0] + bb[2]) / 2.0, (bb[1] + bb[3]) / 2.0
            sz = ln["spans"][0]["size"]
            dvec = ln.get("dir", (1.0, 0.0))
            # Transform text direction vector to map bearing angle (degrees clockwise from East)
            p0r = pymupdf.Point(cx, cy) * rot_mat
            p1r = pymupdf.Point(cx + dvec[0] * 10, cy + dvec[1] * 10) * rot_mat
            vx, vy = (p1r.x - p0r.x), -(p1r.y - p0r.y)  # y-up rotated
            # Rotate by theta_rad
            gx = vx * math.cos(theta_rad) - vy * math.sin(theta_rad)
            gy = vx * math.sin(theta_rad) + vy * math.cos(theta_rad)
            # MapLibre text-rotate is degrees clockwise from horizontal East (+x, y-down screen -> -gy)
            ang_deg = math.degrees(math.atan2(-gy, gx))
            # Keep text right-side-up (-90..90)
            while ang_deg > 90:
                ang_deg -= 180
            while ang_deg <= -90:
                ang_deg += 180

            if re.fullmatch(r"\d{2,3}\s*['’\"]?\s*[xX×]\s*\d{2,3}['’\"]?", t):
                dim_tags.append((t, cx, cy))
            elif re.fullmatch(r"(?:[A-Z]{1,2}-?)?\d{1,4}[A-Z]?", t) and sz < 3.0 and not re.fullmatch(r"\d+\.\d+", t):
                plot_num_pts.append((t, cx, cy, sz, ang_deg))
            elif re.search(r"street|st[\s.\-]|road|rd\b|ave|avenue|boulevard|blvd|link|ring|creek|bypass|park lane|circulation|service road", t, re.I):
                street_labels.append((clean_street_name(t), cx, cy, sz, ang_deg, gx, gy))
            elif not re.match(r"^(PYLON|Ph\s|@|Nexus|300\.0)", t, re.I) and len(t) >= 2 and sz >= 2.0:
                poi_labels.append((t, cx, cy, sz, ang_deg))

    print(f"Parsed texts: {len(plot_num_pts)} plot numbers, {len(street_labels)} streets, {len(poi_labels)} POIs, {len(dim_tags)} dim tags", flush=True)

    # -----------------------------------------------------------------------
    # 3. Extract Land-Use Polygons by Fill Color
    # -----------------------------------------------------------------------
    print("Extracting vector land-use polygons...", flush=True)
    LANDUSE_COLOR_MAP = {
        "#00ff00": "park",
        "#00ffff": "water",
        "#a5dd6e": "green",
        "#a5dd00": "green",
        "#ff0000": "civic",
        "#ffff00": "education",
        "#6edda5": "utility",
        "#ff00ff": "utility",
    }
    lu_buckets = {k: [] for k in set(LANDUSE_COLOR_MAP.values())}

    for d in drawings:
        fc = rgb_hex(d.get("fill"))
        u_type = LANDUSE_COLOR_MAP.get(fc)
        if not u_type:
            continue
        cur = []
        for it in d["items"]:
            if it[0] in ("l", "c"):
                p1 = (it[1].x, it[1].y)
                p2 = (it[2].x, it[2].y) if it[0] == "l" else (it[4].x, it[4].y)
                if cur and (abs(cur[-1][0] - p1[0]) > 0.08 or abs(cur[-1][1] - p1[1]) > 0.08):
                    if len(cur) >= 3:
                        p = Polygon(cur)
                        if p.area > 0.05:
                            lu_buckets[u_type].append(p if p.is_valid else p.buffer(0))
                    cur = [p1, p2]
                else:
                    if not cur:
                        cur.append(p1)
                    cur.append(p2)
            elif it[0] == "re":
                r = it[1]
                lu_buckets[u_type].append(Polygon([(r.x0, r.y0), (r.x1, r.y0), (r.x1, r.y1), (r.x0, r.y1)]))
            elif it[0] == "qu":
                q = it[1]
                lu_buckets[u_type].append(Polygon([(q.ul.x, q.ul.y), (q.ur.x, q.ur.y), (q.lr.x, q.lr.y), (q.ll.x, q.ll.y)]))
        if len(cur) >= 3:
            p = Polygon(cur)
            if p.area > 0.05:
                lu_buckets[u_type].append(p if p.is_valid else p.buffer(0))

    landuse_polys_pdf = []  # (u_type, Polygon)
    park_polys_pdf = []
    water_polys_pdf = []
    for u_type, plist in lu_buckets.items():
        if not plist:
            continue
        merged = shapely.union_all(plist, grid_size=0.08)
        if merged.is_empty:
            continue
        geoms = list(merged.geoms) if isinstance(merged, MultiPolygon) else ([merged] if isinstance(merged, Polygon) else [])
        kept = 0
        for g in geoms:
            if not isinstance(g, Polygon) or g.area < 4.0:
                continue
            # Filter out thin CAD perimeter boundary ribbons (very low circularity) in civic/red layer
            if u_type == "civic":
                perim = g.length or 1.0
                compactness = (4.0 * math.pi * g.area) / (perim * perim)
                if compactness < 0.06:
                    continue
            g_simp = g.simplify(0.18, preserve_topology=True)
            if not g_simp.is_empty and isinstance(g_simp, Polygon):
                landuse_polys_pdf.append((u_type, g_simp))
                kept += 1
                if u_type == "park":
                    park_polys_pdf.append(g_simp)
                elif u_type == "water":
                    water_polys_pdf.append(g_simp)
        print(f"  Land-use '{u_type}': {len(plist)} triangles -> {kept} clean vector polygons", flush=True)

    park_tree = STRtree(park_polys_pdf) if park_polys_pdf else None
    water_tree = STRtree(water_polys_pdf) if water_polys_pdf else None

    # -----------------------------------------------------------------------
    # 4. Polygonize All Individual Plot Boundaries
    # -----------------------------------------------------------------------
    print("Polygonizing individual plot boundaries...", flush=True)
    PLOT_STROKE_COLORS = {"#000000", "#007fff", "#bf00ff", "#0000ff"}
    EXT = 0.18
    segs = []
    for d in drawings:
        if d.get("type") != "s":
            continue
        if rgb_hex(d.get("color")) not in PLOT_STROKE_COLORS:
            continue
        for it in d["items"]:
            if it[0] == "l":
                x1, y1, x2, y2 = it[1].x, it[1].y, it[2].x, it[2].y
                L = math.hypot(x2 - x1, y2 - y1)
                if L < 0.05:
                    continue
                if L > 0.6:
                    ux, uy = (x2 - x1) / L, (y2 - y1) / L
                    x1 -= ux * EXT
                    y1 -= uy * EXT
                    x2 += ux * EXT
                    y2 += uy * EXT
                segs.append(LineString([(x1, y1), (x2, y2)]))
            elif it[0] == "c":
                p0, p1, p2, p3 = it[1], it[2], it[3], it[4]
                pts = [
                    (
                        (1 - t) ** 3 * p0.x + 3 * (1 - t) ** 2 * t * p1.x + 3 * (1 - t) * t ** 2 * p2.x + t ** 3 * p3.x,
                        (1 - t) ** 3 * p0.y + 3 * (1 - t) ** 2 * t * p1.y + 3 * (1 - t) * t ** 2 * p2.y + t ** 3 * p3.y,
                    )
                    for t in (k / 6.0 for k in range(7))
                ]
                segs.append(LineString(pts))

    unioned = shapely.union_all(segs, grid_size=0.12)
    raw_polys = [p for p in polygonize(unioned) if 3.5 < p.area < 850.0]
    raw_tree = STRtree(raw_polys)

    # Match plot numbers to polygons
    poly_nums = {}
    for t, cx, cy, sz, ang in plot_num_pts:
        pt = Point(cx, cy)
        hits = raw_tree.query(pt, predicate="within")
        if len(hits):
            best = min((int(h) for h in hits), key=lambda idx: raw_polys[idx].area)
            poly_nums.setdefault(best, []).append((t, cx, cy, sz, ang))
        else:
            hits2 = raw_tree.query(pt.buffer(0.6), predicate="intersects")
            if len(hits2):
                best = min((int(h) for h in hits2), key=lambda idx: raw_polys[idx].distance(pt))
                if raw_polys[best].distance(pt) < 0.45:
                    poly_nums.setdefault(best, []).append((t, cx, cy, sz, ang))

    # Build final clean plot list (all numbered plots + clearly plot-colored commercial/apt/residential plots)
    PLOT_FILL_COLORS = {"5M", "10M", "1K", "1K_P2", "COM", "COM2", "APT", "CIVIC2"}
    selected_indices = []
    for idx, poly in enumerate(raw_polys):
        has_num = idx in poly_nums
        col_k = sample_poly_color(poly)
        if has_num:
            # Exclude huge green/park/water polygons that accidentally grabbed a stray number
            if col_k in ("PARK", "GREEN", "GREEN2", "WATER") and poly.area > 120:
                continue
            selected_indices.append((idx, col_k, poly_nums[idx]))
        elif col_k in ("COM", "COM2", "APT") and 6.0 < poly.area < 450.0:
            selected_indices.append((idx, col_k, []))

    print(f"Selected {len(selected_indices)} clean plot polygons!", flush=True)

    # Build spatial index of all selected plots + land-use polygons for road-facing & neighbor lookup
    sel_polys_pdf = [raw_polys[idx] for idx, _, _ in selected_indices]
    sel_tree = STRtree(sel_polys_pdf)

    occupied_geoms = sel_polys_pdf + [g for _, g in landuse_polys_pdf]
    occ_tree = STRtree(occupied_geoms)

    # Index street labels in STRtree
    street_pts_pdf = [Point(s[1], s[2]) for s in street_labels]
    street_tree = STRtree(street_pts_pdf) if street_pts_pdf else None

    # -----------------------------------------------------------------------
    # 5. Compute Rich Attributes, Exact Dimensions, Neighbors & Blueprint Data
    # -----------------------------------------------------------------------
    print("Computing exact dimensions, streets, categories, and neighbor blueprints...", flush=True)

    # First pass: generate stable IDs and basic attributes for every plot
    plot_records = []
    for i, (orig_idx, col_k, nums) in enumerate(selected_indices):
        poly = sel_polys_pdf[i]
        c_pdf = poly.centroid
        lat, lng = pdf_to_latlng(c_pdf.x, c_pdf.y)

        # Pick best plot number (closest to centroid if multiple)
        if nums:
            nums_sorted = sorted(nums, key=lambda n: math.hypot(n[1] - c_pdf.x, n[2] - c_pdf.y))
            pnum, _, _, _, text_ang = nums_sorted[0]
        else:
            pnum = f"C-{i + 1}" if col_k in ("COM", "COM2") else (f"APT-{i + 1}" if col_k == "APT" else f"P-{i + 1}")
            # Angle from minimum rotated rectangle long edge
            mrr = poly.minimum_rotated_rectangle
            mc = list(mrr.exterior.coords)
            e0 = (mc[1][0] - mc[0][0], mc[1][1] - mc[0][1])
            text_ang = 0.0

        # Exact geometric area in sq ft and sq yd
        exact_sqft = poly.area * sqft_per_sqpt
        sqyd = int(round(exact_sqft / 9.0))
        marla = exact_sqft / 225.0

        # Classify size class & type cleanly using BOTH fill color AND geometric area
        is_comm = col_k in ("COM", "COM2") or bool(re.match(r"^C\d", pnum, re.I))
        is_apt = (col_k == "APT" and exact_sqft >= 5500) or pnum.startswith("APT-")
        if is_comm:
            k_cls = "COM"
            ptype = "Commercial"
        elif is_apt:
            k_cls = "APT"
            ptype = "Apartments"
        else:
            ptype = "Residential"
            if exact_sqft < 1450:
                k_cls = "5M"
            elif exact_sqft < 1920:
                k_cls = "8M"
            elif exact_sqft < 3300:
                k_cls = "10M"
            elif exact_sqft < 6800:
                k_cls = "1K"
            else:
                k_cls = "APT"
                ptype = "Apartments"

        # Standard nominal size label
        if k_cls == "5M":
            size_label = "5 Marla"
            plan_area = 1125
        elif k_cls == "8M":
            size_label = f"{round(marla, 1):g} Marla"
            plan_area = int(round(marla)) * 225
        elif k_cls == "10M":
            size_label = "10 Marla"
            plan_area = 2250 if exact_sqft < 2370 else 2450
        elif k_cls == "1K":
            size_label = "1 Kanal"
            plan_area = 4500
        elif k_cls == "COM":
            size_label = f"{round(marla, 1):g} Marla" if marla < 20 else f"{round(marla / 20.0, 2):g} Kanal"
            plan_area = int(round(exact_sqft / 25.0) * 25)
        else:
            size_label = f"{round(marla / 20.0, 2):g} Kanal" if marla >= 20 else f"{round(marla, 1):g} Marla"
            plan_area = int(round(exact_sqft / 25.0) * 25)

        block_id = assign_block(lng, lat)

        # Deterministic 8-char hex plot ID
        h_raw = f"me|{block_id}|{pnum}|{round(lng, 5)}|{round(lat, 5)}"
        sid = hashlib.sha1(h_raw.encode("utf-8")).hexdigest()[:8]

        plot_records.append({
            "idx": i,
            "sid": sid,
            "n": pnum,
            "b": block_id,
            "k": k_cls,
            "t": ptype,
            "size_label": size_label,
            "exact_sqft": exact_sqft,
            "plan_area": plan_area,
            "sqyd": sqyd,
            "lat": lat,
            "lng": lng,
            "ang": round(text_ang, 1),
            "poly_pdf": poly,
            "col_k": col_k,
        })

    # Deduplicate any colliding sids just in case
    seen_sids = set()
    for rec in plot_records:
        while rec["sid"] in seen_sids:
            rec["sid"] = hashlib.sha1((rec["sid"] + "x").encode()).hexdigest()[:8]
        seen_sids.add(rec["sid"])

    # Second pass: compute street name, front edge orientation, side lengths, category, and blueprint dims!
    street_dict = []
    street_to_id = {}

    def get_street_idx(sname):
        if sname not in street_to_id:
            street_to_id[sname] = len(street_dict)
            street_dict.append(sname)
        return street_to_id[sname]

    block_ids_order = [b["id"] for b in BLOCKS]
    block_to_idx = {bid: i for i, bid in enumerate(block_ids_order)}

    # Prepare 16 sharded blueprint dictionaries
    dim_shards = {f"{h:x}": {} for h in range(16)}

    # Global coordinate origin for quantized polygon encoding (1e-6 deg = ~11cm)
    all_lngs, all_lats = [], []
    compact_plots = []
    search_items = []
    block_counts = Counter()
    class_counts = Counter()
    cat_counts = Counter()

    # Pre-convert plot polygons to ground-feet coordinates for crisp architectural blueprints
    ground_polys = []
    for rec in plot_records:
        poly_s = rec["poly_pdf"].simplify(0.06, preserve_topology=True)
        if not isinstance(poly_s, Polygon) or poly_s.is_empty:
            poly_s = rec["poly_pdf"]
        ext_coords = list(poly_s.exterior.coords)[:-1]
        g_pts = [pdf_to_ground_ft(x, y) for x, y in ext_coords]
        gp = Polygon(g_pts)
        # Ensure counter-clockwise orientation in standard East(+x)/North(+y) ground feet
        if not gp.exterior.is_ccw:
            g_pts = list(reversed(g_pts))
            gp = Polygon(g_pts)
        ground_polys.append((gp, g_pts))

    for i, rec in enumerate(plot_records):
        poly_pdf = rec["poly_pdf"]
        gp, g_pts = ground_polys[i]
        n_v = len(g_pts)
        if n_v < 3:
            continue

        # Identify major straight edges & detect which edges face open road vs neighbors vs park
        edges = []
        road_edge_indices = []
        park_facing = False
        lake_facing = False

        # Simplify PDF polygon for edge probing (tolerance 0.08pt ≈ 0.67 ft)
        poly_e = poly_pdf.simplify(0.08, preserve_topology=True)
        if not isinstance(poly_e, Polygon) or len(poly_e.exterior.coords) < 4:
            poly_e = poly_pdf
        e_pdf = list(poly_e.exterior.coords)[:-1]
        # Convert to ground feet CCW
        e_g = [pdf_to_ground_ft(x, y) for x, y in e_pdf]
        if not Polygon(e_g).exterior.is_ccw:
            e_pdf = list(reversed(e_pdf))
            e_g = list(reversed(e_g))

        m_e = len(e_g)
        for ei in range(m_e):
            p1g, p2g = e_g[ei], e_g[(ei + 1) % m_e]
            seg_ft = math.hypot(p2g[0] - p1g[0], p2g[1] - p1g[1])
            p1p, p2p = e_pdf[ei], e_pdf[(ei + 1) % m_e]
            seg_pt = math.hypot(p2p[0] - p1p[0], p2p[1] - p1p[1])
            if seg_ft < 1.5 or seg_pt < 0.15:
                continue
            # Midpoint & outward normal in PDF space
            mxp, myp = (p1p[0] + p2p[0]) / 2.0, (p1p[1] + p2p[1]) / 2.0
            dxp, dyp = (p2p[0] - p1p[0]) / seg_pt, (p2p[1] - p1p[1]) / seg_pt
            # Try both normals and pick the one outside poly_pdf
            cand1 = Point(mxp + dyp * 0.45, myp - dxp * 0.45)
            cand2 = Point(mxp - dyp * 0.45, myp + dxp * 0.45)
            if not poly_pdf.contains(cand1):
                out_nx, out_ny = dyp, -dxp
            else:
                out_nx, out_ny = -dyp, dxp

            probe_near = Point(mxp + out_nx * 0.9, myp + out_ny * 0.9)
            probe_far = Point(mxp + out_nx * 2.2, myp + out_ny * 2.2)

            # Check park / lake adjacency
            if park_tree is not None and len(park_tree.query(probe_far, predicate="within")):
                park_facing = True
            if water_tree is not None and len(water_tree.query(probe_far, predicate="within")):
                lake_facing = True

            # Check if probe lands in open road space (not hitting any plot or landuse polygon)
            hit_near = occ_tree.query(probe_near, predicate="within")
            is_road = len(hit_near) == 0
            edges.append({
                "ei": ei,
                "p1g": p1g,
                "p2g": p2g,
                "len_ft": seg_ft,
                "mid_pdf": (mxp, myp),
                "probe_far": (probe_far.x, probe_far.y),
                "is_road": is_road,
            })
            if is_road and seg_ft >= 12.0:
                road_edge_indices.append(len(edges) - 1)

        # Match nearest aligned street label
        street_name = ""
        best_st_score = 1e9
        c_pdf = poly_pdf.centroid
        if street_tree is not None:
            cand_st = street_tree.query(c_pdf.buffer(45.0), predicate="intersects")
            if len(cand_st) == 0:
                cand_st = street_tree.query(c_pdf.buffer(120.0), predicate="intersects")
            for si in cand_st:
                st_lbl, sx, sy, _, _, sgx, sgy = street_labels[int(si)]
                dist = math.hypot(sx - c_pdf.x, sy - c_pdf.y)
                # Prefer street closer to a road-facing probe point
                if road_edge_indices:
                    min_probe_d = min(
                        math.hypot(sx - edges[ri]["probe_far"][0], sy - edges[ri]["probe_far"][1])
                        for ri in road_edge_indices
                    )
                    score = min_probe_d * 0.85 + dist * 0.15
                else:
                    score = dist
                if score < best_st_score:
                    best_st_score = score
                    street_name = st_lbl

        if not street_name:
            street_name = f"{rec['b']} Internal Street"

        # Choose FRONT edge (road-facing edge closest to matched street, preferring shorter frontage for residential)
        front_edge = None
        if road_edge_indices:
            # Prefer shorter road edge if two perpendicular road edges exist (corner plot)
            road_cands = [edges[ri] for ri in road_edge_indices]
            road_cands.sort(key=lambda e: e["len_ft"])
            front_edge = road_cands[0]
        elif edges:
            # Fallback: shortest major edge (>= 12 ft)
            major = [e for e in edges if e["len_ft"] >= 12.0] or edges
            major.sort(key=lambda e: e["len_ft"])
            front_edge = major[0]

        # Detect corner plot (2+ roughly perpendicular road edges OR chamfered corner vertices)
        is_corner = False
        if len(road_edge_indices) >= 2:
            # Check angle between road edges
            for a_i in range(len(road_edge_indices)):
                for b_i in range(a_i + 1, len(road_edge_indices)):
                    ea = edges[road_edge_indices[a_i]]
                    eb = edges[road_edge_indices[b_i]]
                    va = (ea["p2g"][0] - ea["p1g"][0], ea["p2g"][1] - ea["p1g"][1])
                    vb = (eb["p2g"][0] - eb["p1g"][0], eb["p2g"][1] - eb["p1g"][1])
                    la = math.hypot(*va) or 1
                    lb = math.hypot(*vb) or 1
                    cos_a = abs((va[0] * vb[0] + va[1] * vb[1]) / (la * lb))
                    if cos_a < 0.45:  # roughly perpendicular (63°–117°)
                        is_corner = True
                        break
                if is_corner:
                    break
        if not is_corner and len(g_pts) >= 7:
            # Curved corner splay (bezier sampled into multiple short segments)
            short_segs = sum(1 for k in range(len(g_pts)) if math.hypot(g_pts[(k+1)%len(g_pts)][0]-g_pts[k][0], g_pts[(k+1)%len(g_pts)][1]-g_pts[k][1]) < 4.5)
            if short_segs >= 3:
                is_corner = True

        st_width = extract_street_width_ft(street_name)
        cats = []
        if is_corner:
            cats.append("Corner")
        if park_facing:
            cats.append("Park Facing")
        elif lake_facing:
            cats.append("Lake Facing")
        if st_width >= 80:
            cats.append("Main Boulevard")
        category = " · ".join(cats[:2]) if cats else "General"

        # -------------------------------------------------------------------
        # Rotate plot + neighbors into local blueprint frame (FRONT at bottom!)
        # In CCW ground feet (East=+x, North=+y), walking p1 -> p2 along a bottom
        # front edge goes LEFT-to-RIGHT (+x direction)!
        # -------------------------------------------------------------------
        if front_edge:
            fx = front_edge["p2g"][0] - front_edge["p1g"][0]
            fy = front_edge["p2g"][1] - front_edge["p1g"][1]
            front_ang = math.atan2(fy, fx)  # angle of front edge in ground East/North
        else:
            front_ang = 0.0

        # Rotate clockwise by front_ang so front edge becomes (+x, 0) horizontal at bottom (y=0)
        # Wait: in SVG y goes DOWN! So let's use standard screen SVG convention (y-down) where:
        #   - Front edge is at BOTTOM (y = h), going left->right (+x)
        #   - Back edge is at TOP (y = 0)
        #   - Left edge is at x = 0, Right edge is at x = w
        # In ground East(+x)/North(+y):
        #   local_u (right) =  cos(a)*dx + sin(a)*dy
        #   local_v (up/back) = -sin(a)*dx + cos(a)*dy
        # Wait: since polygon is CCW and interior is to the LEFT of p1->p2,
        # local_v > 0 is INSIDE the plot (towards BACK)!
        # So in SVG (y-down), svg_x = local_u, svg_y = max_v - local_v (so BACK is at y=0, FRONT is at y=h)!
        cos_f = math.cos(front_ang)
        sin_f = math.sin(front_ang)
        gcx, gcy = gp.centroid.x, gp.centroid.y

        def to_local_uv(gx, gy):
            dx, dy = gx - gcx, gy - gcy
            return dx * cos_f + dy * sin_f, -dx * sin_f + dy * cos_f

        uv_pts = [to_local_uv(x, y) for x, y in g_pts]
        min_u = min(p[0] for p in uv_pts)
        max_u = max(p[0] for p in uv_pts)
        min_v = min(p[1] for p in uv_pts)
        max_v = max(p[1] for p in uv_pts)
        w_ft = max_u - min_u
        h_ft = max_v - min_v

        # Convert to decifeet integers in SVG coords (x right, y down: back at y=0, front at y=h)
        w_d = max(10, int(round(w_ft * 10)))
        h_d = max(10, int(round(h_ft * 10)))

        def uv_to_svg_d(u, v):
            return int(round((u - min_u) * 10)), int(round((max_v - v) * 10))

        outline_d = []
        for u, v in uv_pts:
            sx, sy = uv_to_svg_d(u, v)
            outline_d.extend([sx, sy])

        # Compute clean 4-side lengths (Front, Left, Back, Right) from simplified edges in local uv space
        sides_out = []
        side_lengths = {"Front": 0.0, "Back": 0.0, "Left": 0.0, "Right": 0.0}
        e_uv = [to_local_uv(x, y) for x, y in e_g]
        for ei in range(len(e_uv)):
            u1, v1 = e_uv[ei]
            u2, v2 = e_uv[(ei + 1) % len(e_uv)]
            seg_l = math.hypot(u2 - u1, v2 - v1)
            if seg_l < 5.0:
                continue
            du, dv = u2 - u1, v2 - v1
            ang = math.degrees(math.atan2(dv, du))
            # Classify side by orientation in CCW local_uv frame:
            # Front (bottom, going right): ang near 0°
            # Right (right, going up):     ang near +90°
            # Back  (top, going left):     ang near ±180°
            # Left  (left, going down):    ang near -90°
            if -45 <= ang <= 45:
                sname = "Front"
            elif 45 < ang <= 135:
                sname = "Right"
            elif -135 <= ang < -45:
                sname = "Left"
            else:
                sname = "Back"
            sx1, sy1 = uv_to_svg_d(u1, v1)
            sx2, sy2 = uv_to_svg_d(u2, v2)
            snapped = snap_standard_ft(seg_l)
            if seg_l > side_lengths[sname]:
                side_lengths[sname] = snapped
            sides_out.append([sname, int(round(snapped * 10)), sx1, sy1, sx2, sy2])

        # Clean summary dimensions string (Front × Depth)
        f_ft = snap_standard_ft(side_lengths["Front"] or w_ft)
        d_ft = snap_standard_ft(max(side_lengths["Left"], side_lengths["Right"]) or h_ft)
        dim_str = f"{f_ft:g} × {d_ft:g} ft"

        # True North angle in SVG blueprint space (degrees clockwise from Up):
        # True North vector in ground is (0, +1). In local_uv: (sin_f, cos_f).
        # In SVG (y-down): (sin_f, -cos_f). Clockwise from SVG Up (0, -1) is atan2(sin_f, cos_f) = front_ang!
        north_deg = round(math.degrees(front_ang), 1)

        # Extract clipped neighboring plots within ~12 pt (~100 ft)
        clip_box = box(-260, -260, w_d + 260, h_d + 160)
        neighbors_out = []
        nb_hits = sel_tree.query(poly_pdf.buffer(11.0), predicate="intersects")
        for nhi in nb_hits:
            nhi = int(nhi)
            if nhi == i:
                continue
            nb_gp, nb_pts = ground_polys[nhi]
            nb_svg_pts = [uv_to_svg_d(*to_local_uv(x, y)) for x, y in nb_pts]
            try:
                nb_poly_svg = Polygon(nb_svg_pts)
                if not nb_poly_svg.is_valid:
                    nb_poly_svg = nb_poly_svg.buffer(0)
                clipped = nb_poly_svg.intersection(clip_box)
                if clipped.is_empty:
                    continue
                if isinstance(clipped, MultiPolygon):
                    clipped = max(clipped.geoms, key=lambda g: g.area)
                if not isinstance(clipped, Polygon) or clipped.area < 4000:
                    continue
                flat_nb = []
                for x, y in list(clipped.exterior.coords)[:-1]:
                    flat_nb.extend([int(round(x)), int(round(y))])
                rp = clipped.representative_point()
                neighbors_out.append([plot_records[nhi]["n"], flat_nb, int(round(rp.x)), int(round(rp.y))])
            except Exception:
                continue

        # Save blueprint entry in 16-way shard
        shard_key = rec["sid"][0]
        dim_shards[shard_key][rec["sid"]] = {
            "w": w_d,
            "h": h_d,
            "o": outline_d,
            "s": sides_out,
            "nb": neighbors_out[:12],
            "n": north_deg,
            "ea": round(rec["exact_sqft"], 1),
            "pa": rec["plan_area"],
            "c": 1 if is_corner else 0,
            "ps": [f_ft, d_ft],
        }

        # Convert exact simplified polygon to WGS84 ring for compact vector JSON
        wgs_ring = []
        for x, y in list(poly_e.exterior.coords)[:-1]:
            plat, plng = pdf_to_latlng(x, y)
            wgs_ring.append((plng, plat))
            all_lngs.append(plng)
            all_lats.append(plat)

        s_idx = get_street_idx(street_name)
        b_idx = block_to_idx[rec["b"]]
        block_counts[rec["b"]] += 1
        class_counts[rec["k"]] += 1
        cat_counts[category] += 1

        compact_plots.append({
            "sid": rec["sid"],
            "n": rec["n"],
            "s": s_idx,
            "b": b_idx,
            "k": rec["k"],
            "t": rec["t"][0],  # R / C / A
            "c": category,
            "a": rec["sqyd"],
            "sf": int(round(rec["exact_sqft"])),
            "sl": rec["size_label"],
            "d": dim_str,
            "ll": [round(rec["lng"], 6), round(rec["lat"], 6)],
            "r": rec["ang"],
            "ring": wgs_ring,
        })

        search_items.append([
            rec["sid"],
            rec["n"],
            s_idx,
            b_idx,
            rec["k"],
            round(rec["lng"], 5),
            round(rec["lat"], 5),
            rec["sqyd"],
            dim_str,
        ])

    # -----------------------------------------------------------------------
    # 6. Quantize Coordinates & Write Output Files
    # -----------------------------------------------------------------------
    origin_lng = round(min(all_lngs), 5)
    origin_lat = round(min(all_lats), 5)
    max_lng = round(max(all_lngs), 5)
    max_lat = round(max(all_lats), 5)
    Q = 1_000_000  # 1e-6 deg (~11 cm precision)

    # Compact array representation for plots-compact.json
    # Each plot: [sid, n, s_idx, b_idx, k, t, c, sqyd, sqft, size_label, dim_str, q_lng, q_lat, rot, [dlng0, dlat0, ...]]
    packed_plots = []
    for cp in compact_plots:
        qring = []
        for plng, plat in cp["ring"]:
            qring.append(int(round((plng - origin_lng) * Q)))
            qring.append(int(round((plat - origin_lat) * Q)))
        packed_plots.append([
            cp["sid"],
            cp["n"],
            cp["s"],
            cp["b"],
            cp["k"],
            cp["t"],
            cp["c"],
            cp["a"],
            cp["sf"],
            cp["sl"],
            cp["d"],
            int(round((cp["ll"][0] - origin_lng) * Q)),
            int(round((cp["ll"][1] - origin_lat) * Q)),
            cp["r"],
            qring,
        ])

    plots_payload = {
        "v": "kaghan-me-v1",
        "q": [origin_lng, origin_lat, Q],
        "blocks": block_ids_order,
        "blockLabels": [b["label"] for b in BLOCKS],
        "streets": street_dict,
        "plots": packed_plots,
    }
    plots_path = os.path.join(OUT_DIR, "plots-compact.json")
    with open(plots_path, "w", encoding="utf-8") as f:
        json.dump(plots_payload, f, separators=(",", ":"))

    # Compact landuse polygons
    packed_lu = []
    for u_type, g_pdf in landuse_polys_pdf:
        qring = []
        for x, y in list(g_pdf.exterior.coords)[:-1]:
            plat, plng = pdf_to_latlng(x, y)
            qring.append(int(round((plng - origin_lng) * Q)))
            qring.append(int(round((plat - origin_lat) * Q)))
        if len(qring) >= 6:
            packed_lu.append([u_type, qring])

    # Society outer footprint hull (buffered union of plots + landuse for clean white street canvas)
    print("Building society background road canvas outline...", flush=True)
    hull_geoms = [p.buffer(18.0) for p in sel_polys_pdf[::5]] + [g.buffer(12.0) for _, g in landuse_polys_pdf]
    soc_union = shapely.union_all(hull_geoms, grid_size=2.0).buffer(-10.0).simplify(3.0, preserve_topology=True)
    soc_outline_rings = []
    soc_polys = list(soc_union.geoms) if isinstance(soc_union, MultiPolygon) else ([soc_union] if isinstance(soc_union, Polygon) else [])
    for sp in soc_polys:
        if sp.area < 400:
            continue
        qring = []
        for x, y in list(sp.exterior.coords)[:-1]:
            plat, plng = pdf_to_latlng(x, y)
            qring.append(int(round((plng - origin_lng) * Q)))
            qring.append(int(round((plat - origin_lat) * Q)))
        if len(qring) >= 6:
            soc_outline_rings.append(qring)

    lu_payload = {
        "v": "kaghan-me-v1",
        "q": [origin_lng, origin_lat, Q],
        "canvas": soc_outline_rings,
        "features": packed_lu,
    }
    lu_path = os.path.join(OUT_DIR, "landuse-compact.json")
    with open(lu_path, "w", encoding="utf-8") as f:
        json.dump(lu_payload, f, separators=(",", ":"))

    # Labels JSON (streets + POIs)
    out_labels = []
    seen_lbl = set()
    for st_name, cx, cy, sz, ang, _, _ in street_labels:
        lat, lng = pdf_to_latlng(cx, cy)
        key = (st_name, round(lng, 4), round(lat, 4))
        if key in seen_lbl:
            continue
        seen_lbl.add(key)
        is_major = extract_street_width_ft(st_name) >= 60 or bool(re.search(r"avenue|ave|boulevard|blvd|bypass|kuri|main road|creek|ring", st_name, re.I))
        out_labels.append({
            "t": st_name,
            "k": "rd" if is_major else "st",
            "x": round(lng, 6),
            "y": round(lat, 6),
            "a": round(ang, 1),
            "z": 14.0 if is_major else 15.6,
        })

    # Merge stacked multi-line POI labels (e.g. "Mosque" + "2.46 K") when very close
    used_poi = set()
    for idx_a, (ta, xa, ya, sza, anga) in enumerate(poi_labels):
        if idx_a in used_poi:
            continue
        # Skip pure numbers or area-only lines if we can attach them to a header nearby
        if re.fullmatch(r"[\d.,]+\s*(?:K|KANAL|M|MARLA)?", ta, re.I):
            continue
        if len(ta) < 3:
            continue
        used_poi.add(idx_a)
        text_comb = ta
        for idx_b, (tb, xb, yb, szb, _) in enumerate(poi_labels):
            if idx_b in used_poi:
                continue
            if math.hypot(xb - xa, yb - ya) < 8.5 and re.search(r"(\d+\.?\d*\s*K|KANAL|FACILITY|PARK|MOSQUE|MASJID|SCHOOL|BLDG)", tb, re.I):
                text_comb = f"{text_comb}\n{tb}"
                used_poi.add(idx_b)
                break
        lat, lng = pdf_to_latlng(xa, ya)
        u_cat = "civic"
        if re.search(r"park|garden|green|play\s*ground|landscape", text_comb, re.I):
            u_cat = "park"
        elif re.search(r"school|college|edu|shrine|darbar|g\s*\.\s*y|grave", text_comb, re.I):
            u_cat = "education"
        elif re.search(r"stp|s\.t\.p|water|grid|swm|s\.w\.m|utility", text_comb, re.I):
            u_cat = "utility"
        elif re.search(r"commercial|hotel|apart", text_comb, re.I):
            u_cat = "commercial"
        minz = 13.4 if ("BOTANICAL" in text_comb.upper() or sza >= 10) else (14.4 if sza >= 4.0 else 15.0)
        out_labels.append({
            "t": text_comb,
            "k": "lu",
            "u": u_cat,
            "x": round(lng, 6),
            "y": round(lat, 6),
            "a": round(anga, 1),
            "z": minz,
        })

    labels_path = os.path.join(OUT_DIR, "labels.json")
    with open(labels_path, "w", encoding="utf-8") as f:
        json.dump({"v": "kaghan-me-v1", "labels": out_labels}, f, separators=(",", ":"))

    # Search JSON
    search_payload = {
        "v": "kaghan-me-v1",
        "blocks": block_ids_order,
        "blockLabels": [b["label"] for b in BLOCKS],
        "streets": street_dict,
        "plots": search_items,
        "landmarks": [
            {"t": l["t"].replace("\n", " "), "u": l.get("u", "poi"), "x": l["x"], "y": l["y"]}
            for l in out_labels if l["k"] == "lu"
        ],
    }
    search_path = os.path.join(OUT_DIR, "search.json")
    with open(search_path, "w", encoding="utf-8") as f:
        json.dump(search_payload, f, separators=(",", ":"))

    # Write 16 sharded blueprint dim files
    total_dim_bytes = 0
    for sk, sdict in dim_shards.items():
        dp = os.path.join(DIMS_DIR, f"{sk}.json")
        with open(dp, "w", encoding="utf-8") as f:
            json.dump(sdict, f, separators=(",", ":"))
        total_dim_bytes += os.path.getsize(dp)

    # Meta JSON (including Esri World Imagery Wayback public releases 2014–2025)
    meta_blocks = []
    for b in BLOCKS:
        meta_blocks.append({
            **b,
            "plots": block_counts.get(b["id"], 0),
        })

    meta_payload = {
        "v": "kaghan-me-v1",
        "slug": "margalla-enclave",
        "name": "DHA Margalla Enclave",
        "marla_sqft": 225,
        "bbox": [origin_lng, origin_lat, max_lng, max_lat],
        "center": [round((origin_lng + max_lng) / 2, 5), round((origin_lat + max_lat) / 2, 5)],
        "plots": len(compact_plots),
        "georef": {
            "model": "rigid_similarity",
            "ft_per_pt": round(ft_per_pt, 4),
            "rotation_deg": round(math.degrees(theta_rad), 3),
            "note": "Extracted from DHA Margalla Enclave Phase I & II Civil 3D Master Plan. Approximate positions for interactive reference."
        },
        "blocks": meta_blocks,
        "classes": [
            {"k": "5M", "label": "5 Marla (25×45)", "color": "#DB878E", "plots": class_counts.get("5M", 0)},
            {"k": "8M", "label": "7–8 Marla", "color": "#E2A384", "plots": class_counts.get("8M", 0)},
            {"k": "10M", "label": "10 Marla (35×65/70)", "color": "#EFCA5D", "plots": class_counts.get("10M", 0)},
            {"k": "1K", "label": "1 Kanal (50×90)", "color": "#F7C0AD", "plots": class_counts.get("1K", 0)},
            {"k": "COM", "label": "Commercial", "color": "#5DA5EF", "plots": class_counts.get("COM", 0)},
            {"k": "APT", "label": "Apartments", "color": "#DFCFAD", "plots": class_counts.get("APT", 0)},
        ],
        "landuse": [
            {"u": "park", "label": "Park & Playgrounds", "color": "#5DEF5D"},
            {"u": "water", "label": "Lake & Nallahs", "color": "#5DEFEF"},
            {"u": "green", "label": "Green Belt & Botanical", "color": "#C0E799"},
            {"u": "civic", "label": "Mosques & Public Bldgs", "color": "#EF5D5D"},
            {"u": "education", "label": "Schools & Graveyard", "color": "#EFEF5D"},
            {"u": "utility", "label": "Utilities & STP", "color": "#93E7B9"},
        ],
        "wayback": [
            {"id": 10, "d": "2014-02-20", "lbl": "Feb 2014"},
            {"id": 1052, "d": "2014-11-10", "lbl": "Nov 2014"},
            {"id": 15084, "d": "2015-03-18", "lbl": "Mar 2015"},
            {"id": 2168, "d": "2017-03-17", "lbl": "Mar 2017"},
            {"id": 12576, "d": "2018-03-30", "lbl": "Mar 2018"},
            {"id": 16062, "d": "2019-10-30", "lbl": "Oct 2019"},
            {"id": 29260, "d": "2020-06-05", "lbl": "Jun 2020"},
            {"id": 10321, "d": "2021-06-23", "lbl": "Jun 2021"},
            {"id": 44710, "d": "2022-02-01", "lbl": "Feb 2022"},
            {"id": 46399, "d": "2023-01-02", "lbl": "Jan 2023"},
            {"id": 32553, "d": "2023-10-30", "lbl": "Oct 2023"},
            {"id": 25285, "d": "2025-01-22", "lbl": "Jan 2025"},
            {"id": 22252, "d": "2025-09-06", "lbl": "Sep 2025"},
        ],
    }
    meta_path = os.path.join(OUT_DIR, "meta.json")
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta_payload, f, indent=2)

    elapsed = time.time() - t0
    print(f"\n=== EXTRACTION COMPLETE in {elapsed:.1f}s ===", flush=True)
    print(f"Total Selectable Vector Plots : {len(compact_plots)}")
    print(f"By Block   : {dict(block_counts)}")
    print(f"By Class   : {dict(class_counts)}")
    print(f"By Category: {cat_counts.most_common(8)}")
    print(f"Output File Sizes:")
    print(f"  meta.json            : {os.path.getsize(meta_path) / 1024:.1f} KB")
    print(f"  plots-compact.json   : {os.path.getsize(plots_path) / 1024:.1f} KB")
    print(f"  landuse-compact.json : {os.path.getsize(lu_path) / 1024:.1f} KB")
    print(f"  labels.json          : {os.path.getsize(labels_path) / 1024:.1f} KB")
    print(f"  search.json          : {os.path.getsize(search_path) / 1024:.1f} KB")
    print(f"  dims/ (16 shards)    : {total_dim_bytes / 1024:.1f} KB (avg {total_dim_bytes / 16 / 1024:.1f} KB/shard)")

    # Print sample Plot 15 on Street-63 to verify!
    st63 = [cp for cp in compact_plots if cp["n"] == "15" and "63" in street_dict[cp["s"]]]
    if st63:
        s0 = st63[0]
        print("\nVerification Sample (Street-63 Plot 15):", {k: v for k, v in s0.items() if k != "ring"}, "street=", street_dict[s0["s"]])
        print("  Blueprint dim entry:", dim_shards[s0["sid"][0]][s0["sid"]])


if __name__ == "__main__":
    main()
