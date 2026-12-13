"""
Kaghan Properties — Bahria Enclave Islamabad Vector CAD Overlay Extractor
-------------------------------------------------------------------------
Builds the complete georeferenced vector plot map for Bahria Enclave Phase I & II
from the official AutoCAD Master Plan DWG:
    BE-I & PH-I&II  updated MP (04-01-2024).dwg -> be_raw.json

Outputs to assets/maps/bahria-enclave/ (100% compatible with Kaghan full-map.js & Admin Plot Picker):
    meta.json               Society metadata, sectors, plot classes, land-use legend, Esri Wayback releases
    plots-compact.json      Quantized vector polygons & attributes for all selectable plots
    landuse-compact.json    Vector polygons for parks, mosques, nallas, civic, society road canvas
    labels.json             Rotated street, avenue, sector & landmark labels
    search.json             Compact instant search index
    dims/<0..f>.json        16 sharded architectural plot blueprints (exact edge feet, neighbors, compass)
"""

import hashlib
import json
import math
import os
import re
import time
from collections import Counter

import numpy as np
import shapely
from shapely.geometry import MultiPolygon, Point, Polygon, box
from shapely.strtree import STRtree

ROOT = r"d:\Kaghan Main"
SCRATCH = r"C:\Users\KAMI\.gemini\antigravity\brain\ea503820-28d7-474d-b483-65a06c7166f6\scratch"
RAW_JSON = os.path.join(SCRATCH, "be_raw.json")
OUT_DIR = os.path.join(ROOT, "assets", "maps", "bahria-enclave")
DIMS_DIR = os.path.join(OUT_DIR, "dims")
os.makedirs(DIMS_DIR, exist_ok=True)

# ---------------------------------------------------------------------------
# 1. Verified Exact 1.000-ft Rigid Similarity Georeferencing
#    Calibrated visually over Z16 Google Hybrid Satellite across 6.5 km
#    (Sector B2 / Trafalgar Square <-> City Center / Sector J / Simly Dam Rd)
# ---------------------------------------------------------------------------
EARTH_R = 6378137.0
MID_LAT = 33.688
COS_LAT = math.cos(math.radians(MID_LAT))
MERC_PER_FT = 0.3048 / COS_LAT
ROT_DEG = 2.38
SHIFT_E_M = -22.0
SHIFT_N_M = 92.0
PIVOT_CAD = (50696.0, 101193.0)
PIVOT_GPS = (33.6901504, 73.2111056)


def latlng_to_merc(lat, lng):
    return (
        EARTH_R * math.radians(lng),
        EARTH_R * math.log(math.tan(math.pi / 4.0 + math.radians(lat) / 2.0)),
    )


def merc_to_latlng(x, y):
    return (
        math.degrees(2.0 * math.atan(math.exp(y / EARTH_R)) - math.pi / 2.0),
        math.degrees(x / EARTH_R),
    )


_RAD = math.radians(ROT_DEG)
_A = MERC_PER_FT * math.cos(_RAD)
_B = MERC_PER_FT * math.sin(_RAD)
_MX0, _MY0 = latlng_to_merc(PIVOT_GPS[0], PIVOT_GPS[1])
_TX = _MX0 - (_A * PIVOT_CAD[0] - _B * PIVOT_CAD[1]) + SHIFT_E_M / COS_LAT
_TY = _MY0 - (_B * PIVOT_CAD[0] + _A * PIVOT_CAD[1]) + SHIFT_N_M / COS_LAT
_COS_R = math.cos(_RAD)
_SIN_R = math.sin(_RAD)


def cad_to_latlng(cx, cy):
    mx = _A * cx - _B * cy + _TX
    my = _B * cx + _A * cy + _TY
    return merc_to_latlng(mx, my)


def cad_to_ground_ft(cx, cy):
    # Rotate CAD feet into true East/North ground feet
    return (cx * _COS_R - cy * _SIN_R, cx * _SIN_R + cy * _COS_R)


# Verified Bahria Enclave Islamabad Sectors (geographic anchors across Phase I & II)
SECTORS = [
    {"id": "A", "label": "Sector A", "aliases": ["A", "Sector A", "Sec A"], "lon": 73.2085, "lat": 33.6885},
    {"id": "B1", "label": "Sector B1", "aliases": ["B1", "Sector B1", "B-1"], "lon": 73.2125, "lat": 33.6922},
    {"id": "B2", "label": "Sector B2", "aliases": ["B2", "Sector B2", "B-2"], "lon": 73.2175, "lat": 33.6948},
    {"id": "C", "label": "Sector C", "aliases": ["C", "Sector C", "Sec C"], "lon": 73.2055, "lat": 33.6830},
    {"id": "C1", "label": "Sector C1", "aliases": ["C1", "Sector C1", "C-1"], "lon": 73.2005, "lat": 33.6790},
    {"id": "C2", "label": "Sector C2", "aliases": ["C2", "Sector C2", "C-2"], "lon": 73.2090, "lat": 33.6765},
    {"id": "C3", "label": "Sector C3", "aliases": ["C3", "Sector C3", "C-3"], "lon": 73.2135, "lat": 33.6795},
    {"id": "E", "label": "Sector E", "aliases": ["E", "Sector E", "Sec E"], "lon": 73.2190, "lat": 33.6835},
    {"id": "F", "label": "Sector F", "aliases": ["F", "Sector F", "Sec F"], "lon": 73.2255, "lat": 33.6830},
    {"id": "F1", "label": "Sector F1", "aliases": ["F1", "Sector F1", "F-1"], "lon": 73.2295, "lat": 33.6795},
    {"id": "G", "label": "Sector G", "aliases": ["G", "Sector G", "Sec G"], "lon": 73.2355, "lat": 33.6775},
    {"id": "H", "label": "Sector H", "aliases": ["H", "Sector H", "Sec H"], "lon": 73.2415, "lat": 33.6760},
    {"id": "I", "label": "Sector I", "aliases": ["I", "Sector I", "Sec I"], "lon": 73.2475, "lat": 33.6780},
    {"id": "J", "label": "Sector J", "aliases": ["J", "Sector J", "Sec J"], "lon": 73.2475, "lat": 33.6820},
    {"id": "K", "label": "Sector K", "aliases": ["K", "Sector K", "Sec K"], "lon": 73.2515, "lat": 33.6850},
    {"id": "L", "label": "Sector L", "aliases": ["L", "Sector L", "Sec L"], "lon": 73.2570, "lat": 33.6895},
    {"id": "M", "label": "Sector M", "aliases": ["M", "Sector M", "Sec M"], "lon": 73.2345, "lat": 33.6860},
    {"id": "N", "label": "Sector N", "aliases": ["N", "Sector N", "Sec N"], "lon": 73.2275, "lat": 33.6895},
    {"id": "O", "label": "Sector O", "aliases": ["O", "Sector O", "Sec O"], "lon": 73.2385, "lat": 33.6905},
    {"id": "P", "label": "Sector P", "aliases": ["P", "Sector P", "Sec P"], "lon": 73.2450, "lat": 33.6935},
    {"id": "Q", "label": "Sector Q", "aliases": ["Q", "Sector Q", "Sec Q"], "lon": 73.2525, "lat": 33.6925},
]

WAYBACK = [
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
]

CLASS_META = {
    "5M":  {"label": "5 Marla (26×45)", "color": "#DB878E"},
    "8M":  {"label": "8 Marla (30×60)", "color": "#E2A384"},
    "9M":  {"label": "9 Marla (35×65)", "color": "#E6B57E"},
    "10M": {"label": "10 Marla (35×70)", "color": "#EFCA5D"},
    "1K":  {"label": "1 Kanal (50×90)", "color": "#F7C0AD"},
    "2K":  {"label": "2 Kanal / Farmhouse", "color": "#9CC8B0"},
    "COM": {"label": "Commercial", "color": "#5DA5EF"},
    "APT": {"label": "Apartments", "color": "#DFCFAD"},
}

PLOT_LAYERS_CLASS = {
    "H_26'X45'": "5M",
    "Hold-H-26'X45'": "5M",
    "Hatch 28 X 45": "5M",
    "H-PLOTS-30'X60'": "8M",
    "Hold-H-30'X60'": "8M",
    "H-30'X65'": "8M",
    "Hold-H-30'X65'": "8M",
    "cleared plots 30'x60' (30-05-2022)": "8M",
    "H-35'X65'": "9M",
    "H-35'X70'": "10M",
    "Hold-H-35'X70'": "10M",
    "OUT OF BOUNDARY 35'x70'": "10M",
    "H-40'X60'": "10M",
    "H-50'X90'": "1K",
    "Hold-H-50'X90'": "1K",
    "H-75X120": "2K",
    "Hold-H-75X120": "2K",
    "H-90'X200'": "2K",
    "Farm house 4 Kanal": "2K",
    "H-COMM 30' X 40'": "COM",
    "H-COMM 40' X 45'": "COM",
    "H-COMM 30' X 30'": "COM",
    "H-COMM": "COM",
    "H-COMM 40' X 30'": "COM",
    "H-HOLD-COMM 40'X45'": "COM",
    "H-HOLD-COMM 30'X40'": "COM",
    "H-HOLD-COM": "COM",
    "Mortgage Plots Hatch Commercial": "COM",
    "Hatch 30 x 40": "COM",
    "Hold-H-30 x 40": "COM",
    "H-APRTMENTS": "APT",
    "Mortgage Plots Hatch Residential": "AUTO_RES",
    "H-HOLD-PLOTS": "AUTO_RES",
}

LANDUSE_LAYERS = {
    "H-OS": "park",
    "H-MEDIAN": "green",
    "H-PB": "civic",
    "H-GY": "education",
    "NALLA": "water",
    "NALLA PROTECTION": "water",
    "H-RESERVE": "green",
    "H-RES-RESV": "green",
    "H-PARKING": "utility",
    "PARKING": "utility",
}

STD_FEET = [20, 25, 26, 28, 30, 32, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100, 120, 150, 180, 200]


def snap_ft(val):
    for s in STD_FEET:
        if abs(val - s) <= 1.2:
            return float(s)
    return round(val, 1)


def classify_area_res(sqft):
    if sqft < 1500:
        return "5M"
    if sqft < 2100:
        return "8M"
    if sqft < 2380:
        return "9M"
    if sqft < 3400:
        return "10M"
    if sqft < 6500:
        return "1K"
    return "2K"


def size_label_from_class(k, sqft):
    if k == "5M":
        return "5 Marla"
    if k == "8M":
        return "8 Marla"
    if k == "9M":
        return "9 Marla"
    if k == "10M":
        return "10 Marla"
    if k == "1K":
        return "1 Kanal"
    if k == "2K":
        return "4 Kanal" if sqft > 13000 else "2 Kanal"
    marlas = sqft / 225.0
    if marlas >= 20:
        return f"{marlas / 20:.1f} Kanal".replace(".0 ", " ")
    return f"{marlas:.1f} Marla".replace(".0 ", " ")


def assign_sector(lng, lat):
    best_id = "A"
    best_d = 1e9
    for s in SECTORS:
        d = ((lng - s["lon"]) * COS_LAT) ** 2 + (lat - s["lat"]) ** 2
        if d < best_d:
            best_d = d
            best_id = s["id"]
    return best_id


def extract_width_ft(st_name):
    m = re.search(r"(\d{2,3})\s*['’]?\s*WIDE", st_name, re.I)
    return int(m.group(1)) if m else 40


def main():
    t0 = time.time()
    print("Loading Bahria Enclave raw DWG export...", flush=True)
    with open(RAW_JSON, "r", encoding="utf-8") as f:
        raw = json.load(f)

    hatches = raw["hatches"]
    texts = raw["texts"]

    # 1. Separate plot polygons vs land-use polygons (exclude Legend box X > 67600)
    plot_geoms = []  # (poly_cad, k, layer)
    lu_geoms = []    # (u_type, poly_cad)

    seen_centroids = set()
    for h in hatches:
        layer = h["l"]
        pts = h["r"]
        if len(pts) < 3:
            continue
        if max(p[0] for p in pts) > 67600 or min(p[0] for p in pts) < 44500:
            continue
        if min(p[1] for p in pts) < 92500 or max(p[1] for p in pts) > 106000:
            continue
        try:
            poly = Polygon(pts)
            if not poly.is_valid:
                poly = poly.buffer(0)
            if isinstance(poly, MultiPolygon):
                poly = max(poly.geoms, key=lambda g: g.area)
            if not isinstance(poly, Polygon) or poly.is_empty:
                continue
        except Exception:
            continue

        area = poly.area
        if layer in PLOT_LAYERS_CLASS:
            if area < 450 or area > 95000:
                continue
            # Deduplicate identical hatches stacked on overlapping CAD layers
            c = poly.centroid
            ck = (int(round(c.x / 6.0)), int(round(c.y / 6.0)))
            if ck in seen_centroids:
                continue
            seen_centroids.add(ck)

            k = PLOT_LAYERS_CLASS[layer]
            if k == "AUTO_RES":
                k = classify_area_res(area)
            elif k == "COM" and area > 45000:
                # Very huge commercial blocks -> keep as commercial parcel
                pass
            plot_geoms.append((poly, k, layer))
        elif layer in LANDUSE_LAYERS:
            if area < 400 or area > 4000000:
                continue
            u_type = LANDUSE_LAYERS[layer]
            lu_geoms.append((u_type, poly.simplify(1.5, preserve_topology=True)))

    print(f"Filtered {len(plot_geoms)} unique plot polygons and {len(lu_geoms)} land-use polygons ({time.time()-t0:.1f}s)", flush=True)

    # 2. Separate CAD text layers -> Plot Numbers, Street Names, Landmarks/POIs
    PLOT_NO_LAYERS = {"T-PLOT-NO", "PLOT NO", "T-5M-PLOT-NO", "T-8M-PLOT-NO", "T-COMM-PLOT-NO", "Model House Numbering"}
    STREET_LAYERS = {"T-ST-NO", "NEW T-ST-NO"}
    POI_LAYERS = {"T-LU", "N Catgery", "T-PLOT-CATAGORY", "T_LU"}

    plot_no_pts = []     # (Point, text, rot_deg)
    street_pts = []      # (Point, text, h, rot_deg)
    poi_labels = []      # (text, x, y, h, rot_deg)

    for t in texts:
        x, y, txt, layer, h, ang = t["x"], t["y"], t["t"], t["l"], t["h"], t["a"]
        if x > 67600 or x < 44500 or y < 92500 or y > 106000:
            continue
        if not txt or len(txt) > 90:
            continue

        if layer in PLOT_NO_LAYERS:
            # Clean valid plot numbers like "15", "23-A", "101B", "C-12"
            if len(txt) <= 10 and re.match(r"^[A-Z0-9][A-Z0-9\-/]*$", txt, re.I) and not re.search(r"(MARLA|KANAL|WIDE|STREET|ROAD|AVE|BLOCK|SEC)", txt, re.I):
                plot_no_pts.append((Point(x, y), txt.upper(), ang))
        elif layer in STREET_LAYERS:
            if len(txt) >= 3:
                street_pts.append((Point(x, y), txt, h, ang))
        elif layer in POI_LAYERS:
            if len(txt) >= 3 and not re.fullmatch(r"[\d.,\-]+", txt) and not re.search(r"Allowable FAR|Basements|Clear|Hold", txt, re.I):
                poi_labels.append((txt, x, y, h, ang))
        elif layer in ("TEXT", "0"):
            if re.match(r"^\d{1,4}[A-Z]?$", txt, re.I) and h <= 16:
                plot_no_pts.append((Point(x, y), txt.upper(), ang))
            elif re.search(r"(STREET|ROAD|AVENUE|BOULEVARD|LANE)", txt, re.I) and len(txt) <= 45:
                street_pts.append((Point(x, y), txt, h, ang))

    print(f"Indexed {len(plot_no_pts)} plot numbers, {len(street_pts)} street labels, {len(poi_labels)} POI labels", flush=True)

    pno_tree = STRtree([p for p, _, _ in plot_no_pts]) if plot_no_pts else None
    st_tree = STRtree([p for p, _, _, _ in street_pts]) if street_pts else None
    lu_park_polys = [g for u, g in lu_geoms if u in ("park", "green")]
    lu_water_polys = [g for u, g in lu_geoms if u == "water"]
    park_tree = STRtree(lu_park_polys) if lu_park_polys else None
    water_tree = STRtree(lu_water_polys) if lu_water_polys else None

    # 3. Pre-build plot records & ground-feet polygons
    sel_polys_cad = []
    ground_polys = []
    plot_records = []
    used_sids = set()
    auto_seq = Counter()

    for idx, (poly, k, layer) in enumerate(plot_geoms):
        poly_s = poly.simplify(0.4, preserve_topology=True)
        if not poly_s.is_valid:
            poly_s = poly_s.buffer(0)
        if isinstance(poly_s, MultiPolygon):
            poly_s = max(poly_s.geoms, key=lambda g: g.area)
        if not isinstance(poly_s, Polygon) or len(poly_s.exterior.coords) < 4:
            continue

        c = poly_s.centroid
        lat, lng = cad_to_latlng(c.x, c.y)
        sec_id = assign_sector(lng, lat)

        # Match CAD Plot Number (inside polygon first, else nearest within 18 ft)
        pno = ""
        pno_ang = 0.0
        if pno_tree is not None:
            hits = pno_tree.query(poly_s.buffer(6.0))
            best_d = 1e9
            for hi in hits:
                pt, txt, ang = plot_no_pts[int(hi)]
                if poly_s.contains(pt):
                    d = pt.distance(c)
                    if d < best_d:
                        best_d = d
                        pno = txt
                        pno_ang = ang
            if not pno:
                hits2 = pno_tree.query(poly_s.buffer(18.0))
                for hi in hits2:
                    pt, txt, ang = plot_no_pts[int(hi)]
                    d = pt.distance(c)
                    if d < best_d:
                        best_d = d
                        pno = txt
                        pno_ang = ang

        if not pno:
            auto_seq[sec_id] += 1
            prefix = "C" if k == "COM" else ("A" if k == "APT" else "")
            pno = f"{prefix}{auto_seq[sec_id]}"

        # Stable deterministic 8-hex sid
        h_src = f"be|{sec_id}|{pno}|{round(c.x,1)}|{round(c.y,1)}"
        sid = hashlib.sha1(h_src.encode("utf-8")).hexdigest()[:8]
        while sid in used_sids:
            h_src += "x"
            sid = hashlib.sha1(h_src.encode("utf-8")).hexdigest()[:8]
        used_sids.add(sid)

        # Ground-feet polygon (CCW oriented)
        g_pts = [cad_to_ground_ft(x, y) for x, y in list(poly_s.exterior.coords)[:-1]]
        gp = Polygon(g_pts)
        if not gp.is_valid:
            gp = gp.buffer(0)
        if isinstance(gp, MultiPolygon):
            gp = max(gp.geoms, key=lambda g: g.area)
        if not isinstance(gp, Polygon):
            continue
        gp = shapely.geometry.polygon.orient(gp, sign=1.0)
        g_pts_ccw = list(gp.exterior.coords)[:-1]

        sqft = float(gp.area)
        sqyd = max(1, int(round(sqft / 9.0)))
        t_code = "C" if k == "COM" else ("A" if k == "APT" else "R")

        # Normalize text rotation to -90..+90 for clean MapLibre label readability
        lbl_rot = -(pno_ang + ROT_DEG)
        while lbl_rot > 90:
            lbl_rot -= 180
        while lbl_rot < -90:
            lbl_rot += 180

        sel_polys_cad.append(poly_s)
        ground_polys.append((gp, g_pts_ccw))
        plot_records.append({
            "sid": sid,
            "n": pno,
            "b": sec_id,
            "k": k,
            "t": t_code,
            "lng": lng,
            "lat": lat,
            "exact_sqft": sqft,
            "sqyd": sqyd,
            "size_label": size_label_from_class(k, sqft),
            "ang": round(lbl_rot, 1),
        })

    print(f"Prepared {len(plot_records)} Bahria Enclave plot records ({time.time()-t0:.1f}s)", flush=True)
    sel_tree = STRtree(sel_polys_cad)

    # 4. Build Blueprints (Front/Back/Left/Right dimensions, neighbors, corner/park status)
    street_dict = []
    street_to_idx = {}

    def get_st_idx(nm):
        if nm not in street_to_idx:
            street_to_idx[nm] = len(street_dict)
            street_dict.append(nm)
        return street_to_idx[nm]

    sec_ids_order = [s["id"] for s in SECTORS]
    sec_to_idx = {sid: i for i, sid in enumerate(sec_ids_order)}
    sec_counts = Counter()
    class_counts = Counter()
    dim_shards = {h: {} for h in "0123456789abcdef"}

    compact_plots = []
    search_items = []
    all_lngs, all_lats = [], []

    for i, rec in enumerate(plot_records):
        poly_cad = sel_polys_cad[i]
        gp, g_pts = ground_polys[i]
        c_cad = poly_cad.centroid

        # Nearest street label within 260 ft
        street_name = f"Sector {rec['b']}"
        if st_tree is not None:
            s_hits = st_tree.query(c_cad.buffer(260.0))
            best_sd = 1e9
            for shi in s_hits:
                pt, stxt, _, _ = street_pts[int(shi)]
                d = pt.distance(c_cad)
                if d < best_sd:
                    best_sd = d
                    street_name = stxt

        # Simplified polygon for clean 4-side detection
        gp_e = gp.simplify(1.2, preserve_topology=True)
        if not isinstance(gp_e, Polygon) or len(gp_e.exterior.coords) < 4:
            gp_e = gp
        e_g = list(gp_e.exterior.coords)[:-1]

        # Neighbor detection in CAD space (adjacent plots share an edge within 4 ft)
        adj_hits = sel_tree.query(poly_cad.buffer(4.0))
        adj_polys = [sel_polys_cad[int(j)] for j in adj_hits if int(j) != i]

        # Check which edges of the plot face open space/road vs adjacent plots
        cad_e = poly_cad.simplify(1.2, preserve_topology=True)
        if not isinstance(cad_e, Polygon) or len(cad_e.exterior.coords) < 4:
            cad_e = poly_cad
        cad_pts = list(cad_e.exterior.coords)[:-1]
        # Match CAD edges to ground edges
        open_edges = []
        for ei in range(len(e_g)):
            p1g = e_g[ei]
            p2g = e_g[(ei + 1) % len(e_g)]
            elen = math.hypot(p2g[0] - p1g[0], p2g[1] - p1g[1])
            if elen < 10.0:
                continue
            # Midpoint in ground space -> check outward normal (+4ft outside CCW edge = right-hand normal)
            dx = (p2g[0] - p1g[0]) / elen
            dy = (p2g[1] - p1g[1]) / elen
            out_gx = (p1g[0] + p2g[0]) / 2.0 + dy * 6.0
            out_gy = (p1g[1] + p2g[1]) / 2.0 - dx * 6.0
            # Transform outward probe back to CAD space
            ox = out_gx * _COS_R + out_gy * _SIN_R
            oy = -out_gx * _SIN_R + out_gy * _COS_R
            probe = Point(ox, oy)
            blocked = any(ap.contains(probe) or ap.distance(probe) < 2.0 for ap in adj_polys)
            if not blocked:
                open_edges.append({"len": elen, "p1g": p1g, "p2g": p2g})

        # Pick Front edge (prefer shorter open edge for residential plots, longest open for corner/com)
        if open_edges:
            if rec["k"] in ("5M", "8M", "9M", "10M", "1K", "2K"):
                front_edge = min(open_edges, key=lambda e: abs(e["len"] - (gp.area ** 0.5) * 0.72))
            else:
                front_edge = max(open_edges, key=lambda e: e["len"])
            fx = front_edge["p2g"][0] - front_edge["p1g"][0]
            fy = front_edge["p2g"][1] - front_edge["p1g"][1]
            front_ang = math.atan2(fy, fx)
        else:
            # Fallback to shortest major edge
            best_e = None
            for ei in range(len(e_g)):
                p1g, p2g = e_g[ei], e_g[(ei + 1) % len(e_g)]
                l = math.hypot(p2g[0] - p1g[0], p2g[1] - p1g[1])
                if l >= 12.0 and (best_e is None or l < best_e[0]):
                    best_e = (l, p1g, p2g)
            front_ang = math.atan2(best_e[2][1] - best_e[1][1], best_e[2][0] - best_e[1][0]) if best_e else 0.0

        # Corner check: 2+ nearly perpendicular open edges
        is_corner = False
        if len(open_edges) >= 2:
            angs = [math.degrees(math.atan2(e["p2g"][1] - e["p1g"][1], e["p2g"][0] - e["p1g"][0])) % 180 for e in open_edges]
            for a1 in angs:
                for a2 in angs:
                    diff = abs(a1 - a2)
                    diff = min(diff, 180 - diff)
                    if 55 <= diff <= 125:
                        is_corner = True
                        break
                if is_corner:
                    break

        park_facing = bool(park_tree is not None and len(park_tree.query(poly_cad.buffer(45.0))) > 0)
        st_width = extract_width_ft(street_name)
        cats = []
        if is_corner:
            cats.append("Corner")
        if park_facing:
            cats.append("Park Facing")
        if st_width >= 80:
            cats.append("Main Boulevard")
        category = " · ".join(cats[:2]) if cats else "General"

        # Rotate into local blueprint frame (FRONT at bottom!)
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
        w_d = max(10, int(round(w_ft * 10)))
        h_d = max(10, int(round(h_ft * 10)))

        def uv_to_svg_d(u, v):
            return int(round((u - min_u) * 10)), int(round((max_v - v) * 10))

        outline_d = []
        for u, v in uv_pts:
            sx, sy = uv_to_svg_d(u, v)
            outline_d.extend([sx, sy])

        sides_out = []
        side_lengths = {"Front": 0.0, "Back": 0.0, "Left": 0.0, "Right": 0.0}
        e_uv = [to_local_uv(x, y) for x, y in e_g]
        for ei in range(len(e_uv)):
            u1, v1 = e_uv[ei]
            u2, v2 = e_uv[(ei + 1) % len(e_uv)]
            seg_l = math.hypot(u2 - u1, v2 - v1)
            if seg_l < 5.0:
                continue
            ang = math.degrees(math.atan2(v2 - v1, u2 - u1))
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
            snapped = snap_ft(seg_l)
            if seg_l > side_lengths[sname]:
                side_lengths[sname] = snapped
            sides_out.append([sname, int(round(snapped * 10)), sx1, sy1, sx2, sy2])

        f_ft = snap_ft(side_lengths["Front"] or w_ft)
        d_ft = snap_ft(max(side_lengths["Left"], side_lengths["Right"]) or h_ft)
        dim_str = f"{f_ft:g} × {d_ft:g} ft"
        north_deg = round(math.degrees(front_ang), 1)

        # Clipped neighbor outlines within 95 ft
        clip_box = box(-260, -260, w_d + 260, h_d + 160)
        neighbors_out = []
        nb_hits = sel_tree.query(poly_cad.buffer(95.0))
        for nhi in nb_hits:
            nhi = int(nhi)
            if nhi == i:
                continue
            _, nb_pts = ground_polys[nhi]
            nb_svg = [uv_to_svg_d(*to_local_uv(x, y)) for x, y in nb_pts]
            try:
                nb_poly = Polygon(nb_svg)
                if not nb_poly.is_valid:
                    nb_poly = nb_poly.buffer(0)
                clipped = nb_poly.intersection(clip_box)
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

        shard_key = rec["sid"][0]
        dim_shards[shard_key][rec["sid"]] = {
            "w": w_d,
            "h": h_d,
            "o": outline_d,
            "s": sides_out,
            "nb": neighbors_out[:12],
            "n": north_deg,
            "ea": round(rec["exact_sqft"], 1),
            "pa": round(rec["exact_sqft"], 0),
            "c": 1 if is_corner else 0,
            "ps": [f_ft, d_ft],
        }

        # Convert CAD polygon to WGS84 ring
        wgs_ring = []
        for x, y in list(poly_cad.exterior.coords)[:-1]:
            plat, plng = cad_to_latlng(x, y)
            wgs_ring.append((plng, plat))
            all_lngs.append(plng)
            all_lats.append(plat)

        s_idx = get_st_idx(street_name)
        b_idx = sec_to_idx[rec["b"]]
        sec_counts[rec["b"]] += 1
        class_counts[rec["k"]] += 1

        compact_plots.append({
            "sid": rec["sid"],
            "n": rec["n"],
            "s": s_idx,
            "b": b_idx,
            "k": rec["k"],
            "t": rec["t"],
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

    # 5. Quantize & Serialize all files
    origin_lng = round(min(all_lngs), 5)
    origin_lat = round(min(all_lats), 5)
    max_lng = round(max(all_lngs), 5)
    max_lat = round(max(all_lats), 5)
    Q = 1_000_000

    packed_plots = []
    for cp in compact_plots:
        qring = []
        for plng, plat in cp["ring"]:
            qring.append(int(round((plng - origin_lng) * Q)))
            qring.append(int(round((plat - origin_lat) * Q)))
        packed_plots.append([
            cp["sid"], cp["n"], cp["s"], cp["b"], cp["k"], cp["t"], cp["c"],
            cp["a"], cp["sf"], cp["sl"], cp["d"],
            int(round((cp["ll"][0] - origin_lng) * Q)),
            int(round((cp["ll"][1] - origin_lat) * Q)),
            cp["r"], qring,
        ])

    with open(os.path.join(OUT_DIR, "plots-compact.json"), "w", encoding="utf-8") as f:
        json.dump({
            "v": "kaghan-be-v1",
            "q": [origin_lng, origin_lat, Q],
            "blocks": sec_ids_order,
            "blockLabels": [s["label"] for s in SECTORS],
            "streets": street_dict,
            "plots": packed_plots,
        }, f, separators=(",", ":"))

    # Landuse + Society Canvas
    packed_lu = []
    for u_type, g_cad in lu_geoms:
        qring = []
        for x, y in list(g_cad.exterior.coords)[:-1]:
            plat, plng = cad_to_latlng(x, y)
            qring.append(int(round((plng - origin_lng) * Q)))
            qring.append(int(round((plat - origin_lat) * Q)))
        if len(qring) >= 6:
            packed_lu.append([u_type, qring])

    print("Building Bahria Enclave society road-canvas outline...", flush=True)
    hull_geoms = [p.buffer(160.0) for p in sel_polys_cad[::6]] + [g.buffer(100.0) for _, g in lu_geoms[::2]]
    soc_union = shapely.union_all(hull_geoms, grid_size=10.0).buffer(-85.0).simplify(25.0, preserve_topology=True)
    soc_polys = list(soc_union.geoms) if isinstance(soc_union, MultiPolygon) else ([soc_union] if isinstance(soc_union, Polygon) else [])
    soc_outline_rings = []
    outline_wgs = []
    for sp in soc_polys:
        if sp.area < 40000:
            continue
        qring = []
        ring_ll = []
        for x, y in list(sp.exterior.coords)[:-1]:
            plat, plng = cad_to_latlng(x, y)
            qring.append(int(round((plng - origin_lng) * Q)))
            qring.append(int(round((plat - origin_lat) * Q)))
            ring_ll.append([round(plng, 5), round(plat, 5)])
        if len(qring) >= 6:
            soc_outline_rings.append(qring)
            outline_wgs.append(ring_ll)

    with open(os.path.join(OUT_DIR, "landuse-compact.json"), "w", encoding="utf-8") as f:
        json.dump({
            "v": "kaghan-be-v1",
            "q": [origin_lng, origin_lat, Q],
            "canvas": soc_outline_rings,
            "features": packed_lu,
        }, f, separators=(",", ":"))

    # Labels (Streets + POIs + Sector headings)
    out_labels = []
    seen_lbl = set()
    for pt, st_name, h, ang in street_pts:
        lat, lng = cad_to_latlng(pt.x, pt.y)
        key = (st_name.lower(), round(lng, 3), round(lat, 3))
        if key in seen_lbl:
            continue
        seen_lbl.add(key)
        is_major = extract_width_ft(st_name) >= 60 or bool(re.search(r"avenue|boulevard|jinnah|simly|link road", st_name, re.I))
        rot_l = -(ang + ROT_DEG)
        while rot_l > 90:
            rot_l -= 180
        while rot_l < -90:
            rot_l += 180
        out_labels.append({
            "t": st_name,
            "k": "rd" if is_major else "st",
            "x": round(lng, 6),
            "y": round(lat, 6),
            "a": round(rot_l, 1),
            "z": 13.8 if is_major else 15.6,
        })

    landmarks_search = []
    for txt, x, y, h, ang in poi_labels:
        lat, lng = cad_to_latlng(x, y)
        key = (txt.lower(), round(lng, 3), round(lat, 3))
        if key in seen_lbl:
            continue
        seen_lbl.add(key)
        u_cat = "park" if re.search(r"park|zoo|aviary|lake|green|fountain", txt, re.I) else (
            "civic" if re.search(r"mosque|masjid|hospital|civic|trafalgar|club|commercial|office", txt, re.I) else (
            "education" if re.search(r"school|university|college|g\.?yard", txt, re.I) else "utility"))
        out_labels.append({
            "t": txt,
            "k": "lu",
            "u": u_cat,
            "x": round(lng, 6),
            "y": round(lat, 6),
            "a": 0.0,
            "z": 13.6 if h >= 20 else 14.8,
        })
        landmarks_search.append({"t": txt, "u": u_cat, "x": round(lng, 5), "y": round(lat, 5)})

    # Add Sector center labels
    for s in SECTORS:
        if sec_counts[s["id"]] > 0:
            out_labels.append({
                "t": s["label"],
                "k": "lu",
                "u": "sector",
                "x": s["lon"],
                "y": s["lat"],
                "a": 0.0,
                "z": 13.2,
            })

    with open(os.path.join(OUT_DIR, "labels.json"), "w", encoding="utf-8") as f:
        json.dump({"v": "kaghan-be-v1", "labels": out_labels}, f, separators=(",", ":"))

    with open(os.path.join(OUT_DIR, "search.json"), "w", encoding="utf-8") as f:
        json.dump({
            "v": "kaghan-be-v1",
            "blocks": sec_ids_order,
            "blockLabels": [s["label"] for s in SECTORS],
            "streets": street_dict,
            "plots": search_items,
            "landmarks": landmarks_search[:400],
        }, f, separators=(",", ":"))

    # Write 16 blueprint shards
    for sk, sdata in dim_shards.items():
        with open(os.path.join(DIMS_DIR, f"{sk}.json"), "w", encoding="utf-8") as f:
            json.dump(sdata, f, separators=(",", ":"))

    # Write meta.json
    blocks_out = []
    for s in SECTORS:
        cnt = sec_counts[s["id"]]
        if cnt > 0:
            blocks_out.append({**s, "plots": cnt})

    classes_out = []
    for k, meta_c in CLASS_META.items():
        if class_counts[k] > 0:
            classes_out.append({"k": k, "label": meta_c["label"], "color": meta_c["color"], "plots": class_counts[k]})

    meta = {
        "v": "kaghan-be-v1",
        "slug": "bahria-enclave",
        "name": "Bahria Enclave",
        "mode": "vector-plots",
        "marla_sqft": 225,
        "bbox": [origin_lng, origin_lat, max_lng, max_lat],
        "center": [round((origin_lng + max_lng) / 2.0, 5), round((origin_lat + max_lat) / 2.0, 5)],
        "plots": len(compact_plots),
        "georef": {
            "model": "rigid_similarity_1ft",
            "rotation_deg": ROT_DEG,
            "note": "Extracted from Bahria Enclave Phase I & II Updated Master Plan DWG (2024). Approximate positions for interactive reference.",
        },
        "blocks": blocks_out,
        "classes": classes_out,
        "landuse": [
            {"u": "park", "label": "Parks, Zoo & Open Spaces", "color": "#5DEF5D"},
            {"u": "water", "label": "Lakes & Nallahs", "color": "#5DEFEF"},
            {"u": "green", "label": "Green Belts & Reserves", "color": "#C0E799"},
            {"u": "civic", "label": "Mosques & Public Bldgs", "color": "#EF5D5D"},
            {"u": "education", "label": "Schools & Graveyard", "color": "#EFEF5D"},
            {"u": "utility", "label": "Parking & Utilities", "color": "#93E7B9"},
        ],
        "outline": outline_wgs,
        "wayback": WAYBACK,
    }
    with open(os.path.join(OUT_DIR, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)

    plots_kb = os.path.getsize(os.path.join(OUT_DIR, "plots-compact.json")) / 1024
    lu_kb = os.path.getsize(os.path.join(OUT_DIR, "landuse-compact.json")) / 1024
    print(f"\nDONE Bahria Enclave in {time.time()-t0:.1f}s!")
    print(f"  Total Clickable Plots : {len(compact_plots)}")
    print(f"  Sectors populated     : {len(blocks_out)}")
    print(f"  Classes breakdown     : {dict(class_counts)}")
    print(f"  plots-compact.json    : {plots_kb:.0f} KB | landuse-compact.json : {lu_kb:.0f} KB")
    print(f"  BBox                  : {meta['bbox']}")


if __name__ == "__main__":
    main()
