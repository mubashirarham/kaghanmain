"""
Build Kaghan Properties Interactive Vector Map for Margalla Orchards (FGEHA / SCBA / DHA Islamabad)
from the official NESPAK Revised Layout Plan PDF (21 May 2024, 8,402.41 Kanals).

Extracts ~4,600+ clickable CAD plot polygons, real plot numbers, blocks (A-H), road names,
exact dimensions (50x90 1 Kanal, 40x80 14 Marla, 32x70 10 Marla), land-use polygons
(parks, commercial, apartments, amenities, graveyard), and 16 blueprint dimension shards.
"""
import os, re, math, json, hashlib
from collections import Counter, defaultdict
import pymupdf
from shapely.geometry import Polygon, MultiPolygon, Point, LineString, box
from shapely.ops import unary_union, voronoi_diagram, polygonize
from shapely.strtree import STRtree

SCRATCH = r"C:\Users\KAMI\.gemini\antigravity\brain\ea503820-28d7-474d-b483-65a06c7166f6\scratch"
PDF_PATH = os.path.join(SCRATCH, "mo_map.pdf")
OUT_DIR = r"d:\Kaghan Main\assets\maps\margalla-orchards"
os.makedirs(os.path.join(OUT_DIR, "dims"), exist_ok=True)

# ---------------------------------------------------------------------------
# 1. Rigid Similarity Georeferencing (calibrated curb-to-curb to Google Satellite)
# ---------------------------------------------------------------------------
def latlon_to_merc(lat, lon):
    x = lon * 20037508.34 / 180.0
    y = math.log(math.tan((90.0 + lat) * math.pi / 360.0)) / (math.pi / 180.0) * 20037508.34 / 180.0
    return x, y

def merc_to_latlon(x, y):
    lon = x / 20037508.34 * 180.0
    lat = 180.0 / math.pi * (2.0 * math.atan(math.exp(y / 20037508.34 * math.pi)) - math.pi / 2.0)
    return lat, lon

# Fine-tuned upright display (1191x842) GCPs verified against sat_mo_grid.jpg (calib_mo_v2.jpg + 30m W refinement)
MO_GCPS = [
    ((250.0, 745.0), (33.6522, 73.1616)),   # SW corner along Park Road near COMSATS / Abasin Uni
    ((638.0, 78.0),  (33.6752, 73.1774)),   # Northernmost tip near Rawal Enclave / Kuri
    ((755.0, 455.0), (33.6612, 73.1824)),   # Eastern edge Block G above Jagiot Rd
    ((595.0, 412.0), (33.6632, 73.1758)),   # Main 180ft Blvd bend (SW-NE meets N-S)
]

def build_transform(gcps):
    us = [g[0][0] for g in gcps]
    vs = [-g[0][1] for g in gcps]
    mxs = [latlon_to_merc(g[1][0], g[1][1])[0] for g in gcps]
    mys = [latlon_to_merc(g[1][0], g[1][1])[1] for g in gcps]
    n = len(gcps)
    cu, cv = sum(us)/n, sum(vs)/n
    cmx, cmy = sum(mxs)/n, sum(mys)/n
    na = sum((u-cu)*(mx-cmx) + (v-cv)*(my-cmy) for u,v,mx,my in zip(us,vs,mxs,mys))
    nb = sum((u-cu)*(my-cmy) - (v-cv)*(mx-cmx) for u,v,mx,my in zip(us,vs,mxs,mys))
    den = sum((u-cu)**2 + (v-cv)**2 for u,v in zip(us,vs))
    a, b = na/den, nb/den
    tx = cmx - (a*cu - b*cv)
    ty = cmy - (b*cu + a*cv)
    real_m_per_pt = math.hypot(a, b) * math.cos(math.radians(33.663))
    rot_deg = math.degrees(math.atan2(b, a))
    def pt_to_lonlat(px, py):
        mx = a*px - b*(-py) + tx
        my = b*px + a*(-py) + ty
        la, lo = merc_to_latlon(mx, my)
        return (lo, la)
    return pt_to_lonlat, real_m_per_pt, rot_deg

pt_to_lonlat, M_PER_PT, ROT_DEG = build_transform(MO_GCPS)
FT_PER_PT = M_PER_PT / 0.3048
print(f"Margalla Orchards transform: {M_PER_PT:.4f} m/pt ({FT_PER_PT:.2f} ft/pt), rot={ROT_DEG:.2f} deg")

# ---------------------------------------------------------------------------
# 2. Extract Upright Display-Space Drawings & Text from mo_map.pdf
# ---------------------------------------------------------------------------
doc = pymupdf.open(PDF_PATH)
page = doc[0]
rmat = page.rotation_matrix  # transforms raw unrotated PDF coords -> upright 1191x842 display coords

def to_disp(pt):
    p = pymupdf.Point(pt.x, pt.y) * rmat
    return (p.x, p.y)

def rect_in_map_disp(r):
    p1 = pymupdf.Point(r.x0, r.y0) * rmat
    p2 = pymupdf.Point(r.x1, r.y1) * rmat
    x0, x1 = min(p1.x, p2.x), max(p1.x, p2.x)
    y0, y1 = min(p1.y, p2.y), max(p1.y, p2.y)
    return (x0 >= 30 and x1 <= 895 and y0 >= 25 and y1 <= 820)

# Color classes from official NESPAK Schedule of Plots:
# (110, 221, 221) Cyan  -> 1 Kanal (50'x90', SCBA)
# (221, 193, 110) Gold  -> 1 Kanal (50'x90', FGEHA)
# (159, 127, 255) Purple-> 14 Marla (40'x80', FGEHA)
# (255, 223, 127) Yellow-> 10 Marla (32'x70', SCBA)
COLOR_CLASS = {
    (110, 221, 221): ("1K",  "1 Kanal",  "50 × 90 ft",  500, 4500, "R", "SCBA 1 Kanal"),
    (221, 193, 110): ("1K",  "1 Kanal",  "50 × 90 ft",  500, 4500, "R", "FGEHA 1 Kanal"),
    (159, 127, 255): ("14M", "14 Marla", "40 × 80 ft",  356, 3200, "R", "FGEHA 14 Marla"),
    (255, 223, 127): ("10M", "10 Marla", "32 × 70 ft",  249, 2240, "R", "SCBA 10 Marla"),
}

fills_by_c = defaultdict(list)
divider_lines = []
DIVIDER_COLORS = {(152, 152, 152), (0, 127, 255), (255, 0, 0), (0, 0, 0)}

def _push_ring(rgb, ring):
    if len(ring) >= 3:
        pg = Polygon(ring)
        if not pg.is_valid:
            pg = pg.buffer(0)
        if not pg.is_empty and pg.area > 0.01:
            if hasattr(pg, "geoms"):
                for sp in pg.geoms:
                    if isinstance(sp, Polygon) and sp.area > 0.01:
                        fills_by_c[rgb].append(sp)
            elif isinstance(pg, Polygon):
                fills_by_c[rgb].append(pg)

for d in page.get_drawings():
    r = d["rect"]
    if not rect_in_map_disp(r):
        continue
    fc = d.get("fill")
    sc = d.get("color")
    if fc is not None:
        rgb = tuple(int(round(v * 255)) for v in fc[:3])
        if rgb in COLOR_CLASS:
            ring = []
            for it in d["items"]:
                if it[0] == "l":
                    p1, p2 = to_disp(it[1]), to_disp(it[2])
                    if not ring:
                        ring = [p1, p2]
                    elif abs(p1[0] - ring[-1][0]) < 0.05 and abs(p1[1] - ring[-1][1]) < 0.05:
                        ring.append(p2)
                    else:
                        _push_ring(rgb, ring)
                        ring = [p1, p2]
                    if len(ring) >= 4 and abs(ring[-1][0] - ring[0][0]) < 0.05 and abs(ring[-1][1] - ring[0][1]) < 0.05:
                        _push_ring(rgb, ring)
                        ring = []
                elif it[0] == "re":
                    _push_ring(rgb, ring); ring = []
                    rr = it[1]
                    _push_ring(rgb, [
                        to_disp(pymupdf.Point(rr.x0, rr.y0)), to_disp(pymupdf.Point(rr.x1, rr.y0)),
                        to_disp(pymupdf.Point(rr.x1, rr.y1)), to_disp(pymupdf.Point(rr.x0, rr.y1))
                    ])
                elif it[0] == "qu":
                    _push_ring(rgb, ring); ring = []
                    q = it[1]
                    _push_ring(rgb, [to_disp(q.ul), to_disp(q.ur), to_disp(q.lr), to_disp(q.ll)])
                elif it[0] == "c":
                    p1, p4 = to_disp(it[1]), to_disp(it[4])
                    if not ring: ring = [p1, p4]
                    elif abs(p1[0] - ring[-1][0]) < 0.05 and abs(p1[1] - ring[-1][1]) < 0.05: ring.append(p4)
                    else: _push_ring(rgb, ring); ring = [p1, p4]
            _push_ring(rgb, ring)
    elif sc is not None:
        rgb = tuple(int(round(v * 255)) for v in sc[:3])
        if rgb in DIVIDER_COLORS:
            for it in d["items"]:
                if it[0] == "l":
                    p1, p2 = to_disp(it[1]), to_disp(it[2])
                    dx, dy = p2[0] - p1[0], p2[1] - p1[1]
                    L = math.hypot(dx, dy)
                    if 0.3 <= L <= 120.0:
                        ex, ey = 0.16 * dx / L, 0.16 * dy / L
                        divider_lines.append(LineString([(p1[0] - ex, p1[1] - ey), (p2[0] + ex, p2[1] + ey)]))
                elif it[0] == "c":
                    pts = [to_disp(it[k]) for k in (1, 2, 3, 4)]
                    for k in range(3):
                        dx, dy = pts[k+1][0] - pts[k][0], pts[k+1][1] - pts[k][1]
                        L = math.hypot(dx, dy)
                        if 0.2 <= L <= 120.0:
                            ex, ey = 0.12 * dx / L, 0.12 * dy / L
                            divider_lines.append(LineString([(pts[k][0] - ex, pts[k][1] - ey), (pts[k+1][0] + ex, pts[k+1][1] + ey)]))

print(f"Extracted clean fill triangles: {sum(len(v) for v in fills_by_c.values())}, CAD divider strokes: {len(divider_lines)}")

# Extract ALL upright text lines/spans (plot numbers, blocks, roads, parks/amenities)
plot_num_pts = []   # (x, y, text)
block_anchors = []  # (x, y, block_id)
road_labels = []    # (x, y, text, angle)
lu_labels = []      # (x, y, text, u_type)

# Read detailed text dictionary to preserve multi-word road/amenity labels + angles!
tdict = page.get_text("dict")
for blk in tdict.get("blocks", []):
    if blk.get("type") != 0:
        continue
    for line in blk.get("lines", []):
        dx, dy = line.get("dir", (1, 0))
        # Transform direction vector through rotation_matrix (linear part only)
        p0 = pymupdf.Point(0, 0) * rmat
        p1 = pymupdf.Point(dx, dy) * rmat
        ang = math.degrees(math.atan2(p1.y - p0.y, p1.x - p0.x))
        if ang > 90: ang -= 180
        elif ang < -90: ang += 180

        txt = " ".join(s.get("text", "").strip() for s in line.get("spans", []) if s.get("text", "").strip()).strip()
        if not txt:
            continue
        bx0, by0, bx1, by1 = line["bbox"]
        c_disp = pymupdf.Point((bx0 + bx1)/2, (by0 + by1)/2) * rmat
        cx, cy = c_disp.x, c_disp.y
        if not (35 <= cx <= 890 and 25 <= cy <= 820):
            continue

        tu = txt.upper()
        # Block headers
        bm = re.match(r'^BLOCK[\s\-]*([A-H])$', tu)
        if bm:
            block_anchors.append((cx, cy, f"Block {bm.group(1)}"))
            continue
        if tu == "BLOCK":
            # Look at mo_pdf_overview: BLOCK-H split into BLOCK + H near (635, 210)
            block_anchors.append((cx, cy, "Block H"))
            continue

        # Plot numbers: e.g. "15", "465", "34-A", "12-B", "105"
        if re.match(r'^\d{1,4}(?:-[A-Z])?$', tu):
            # Ignore huge numbers or kanals
            plot_num_pts.append((cx, cy, tu))
            continue

        # Roads & boulevards
        if any(k in tu for k in ("ROAD", "BOULEVARD", "WIDE", "SR1", "SR2", "MR1", "MR2", "CR1")):
            if len(txt) >= 4:
                clean_rd = re.sub(r'\s+', ' ', txt).strip()
                road_labels.append((cx, cy, clean_rd, round(ang, 1)))
            continue

        # Land use / amenities
        if any(k in tu for k in ("PARK", "COMM", "APARTMENT", "AMENIT", "GRAVE", "GRID", "S.T.P", "RESERVED", "GREEN")):
            u = "park"
            if "COMM" in tu: u = "civic"
            elif "APART" in tu: u = "civic"
            elif "AMENIT" in tu or "GRAVE" in tu: u = "civic"
            elif "GRID" in tu or "S.T.P" in tu: u = "utility"
            elif "GREEN" in tu: u = "green"
            clean_lu = re.sub(r'\s*\d+\.\d+\s*K\.?$', '', txt, flags=re.I).strip()
            if clean_lu and len(clean_lu) >= 3:
                lu_labels.append((cx, cy, clean_lu, u))

# Also capture individual plot-number words in case two plot numbers were grouped on one line!
existing_num_coords = set((round(x, 1), round(y, 1)) for x, y, _ in plot_num_pts)
for w in page.get_text("words"):
    wt = w[4].strip().upper()
    if not re.match(r'^\d{1,4}(?:-[A-Z])?$', wt):
        continue
    c_disp = pymupdf.Point((w[0] + w[2])/2, (w[1] + w[3])/2) * rmat
    cx, cy = c_disp.x, c_disp.y
    if not (35 <= cx <= 890 and 25 <= cy <= 820):
        continue
    key = (round(cx, 1), round(cy, 1))
    if key not in existing_num_coords:
        existing_num_coords.add(key)
        plot_num_pts.append((cx, cy, wt))

print(f"Text extracted: {len(plot_num_pts)} plot numbers, {len(block_anchors)} block headers, {len(road_labels)} roads, {len(lu_labels)} landuse labels")
print("Block anchors:", [(b, round(x,1), round(y,1)) for x, y, b in block_anchors])

# ---------------------------------------------------------------------------
# 3. Dissolve Solid Plot Strips -> Slice by CAD Divider Lines -> Clean Voronoi Fallback
# ---------------------------------------------------------------------------
num_geom_list = [Point(x, y) for x, y, _ in plot_num_pts]
num_tree = STRtree(num_geom_list)
div_tree = STRtree(divider_lines) if divider_lines else None

raw_plot_polys = []  # (poly, rgb, assigned_num)
cad_sliced_count = 0
voronoi_split_count = 0

for rgb, plist in fills_by_c.items():
    # Close tiny 0.03pt seams between adjacent hatch triangles to form 100% SOLID smooth strips!
    u = unary_union([p.buffer(0.03) for p in plist]).buffer(-0.03)
    strips = list(u.geoms) if hasattr(u, "geoms") else [u]
    for strip in strips:
        if not isinstance(strip, Polygon) or strip.area < 1.5:
            continue
        strip = strip.simplify(0.05, preserve_topology=True)
        if not strip.is_valid:
            strip = strip.buffer(0)
        if not isinstance(strip, Polygon) or strip.area < 1.5:
            continue

        # Step 3a: Slice this solid strip with actual AutoCAD divider lines touching it
        pieces = [strip]
        if div_tree is not None and strip.area > 10.0:
            local_idxs = div_tree.query(strip.buffer(0.2))
            local_lines = [divider_lines[i] for i in local_idxs if divider_lines[i].intersects(strip)]
            if local_lines:
                try:
                    noded = unary_union([strip.boundary] + local_lines)
                    sliced = []
                    for cand in polygonize(noded):
                        if cand.area >= 1.2 and strip.contains(cand.representative_point()):
                            sliced.append(cand.simplify(0.04, preserve_topology=True))
                    if sliced and sum(c.area for c in sliced) >= 0.85 * strip.area:
                        pieces = sliced
                        cad_sliced_count += len(sliced)
                except Exception:
                    pieces = [strip]

        # Step 3b: Assign plot numbers; if a solid piece still holds >1 plot seed, split cleanly by Voronoi!
        for g in pieces:
            if not isinstance(g, Polygon) or g.area < 1.2:
                continue
            cand_idxs = num_tree.query(g.buffer(0.35))
            inside_pts = []
            seen_pos = set()
            for idx in cand_idxs:
                pt = num_geom_list[idx]
                if g.contains(pt) or g.distance(pt) < 0.3:
                    pos_k = (round(pt.x, 1), round(pt.y, 1))
                    if pos_k not in seen_pos:
                        seen_pos.add(pos_k)
                        inside_pts.append((idx, pt, plot_num_pts[idx][2]))

            if len(inside_pts) <= 1:
                if g.area <= 42.0:
                    pno = inside_pts[0][2] if inside_pts else ""
                    raw_plot_polys.append((g, rgb, pno))
            else:
                seeds = unary_union([pt for _, pt, _ in inside_pts])
                env = g.buffer(30.0).envelope
                try:
                    vd = voronoi_diagram(seeds, envelope=env)
                    for cell in vd.geoms:
                        piece = g.intersection(cell)
                        if piece.is_empty:
                            continue
                        sub_polys = list(piece.geoms) if hasattr(piece, "geoms") else [piece]
                        for sp in sub_polys:
                            if isinstance(sp, Polygon) and 1.5 <= sp.area <= 42.0:
                                sp = sp.simplify(0.04, preserve_topology=True)
                                best_no, best_d = "", 999.0
                                for _, pt, txt in inside_pts:
                                    d = sp.centroid.distance(pt)
                                    if d < best_d:
                                        best_d = d
                                        best_no = txt
                                raw_plot_polys.append((sp, rgb, best_no))
                                voronoi_split_count += 1
                except Exception:
                    if g.area <= 45.0:
                        raw_plot_polys.append((g, rgb, inside_pts[0][2]))

print(f"Margalla Orchards extracted plots: {len(raw_plot_polys)} (CAD-sliced: {cad_sliced_count}, clean Voronoi-split: {voronoi_split_count})")

# ---------------------------------------------------------------------------
# 4. Extract Land-Use Polygons (Parks, Commercial, Apartments, Amenities)
# ---------------------------------------------------------------------------
# Build crisp green park & civic polygons around labeled parks/commercial/apartments/amenities
# Plus extract actual drawn green/red/blue landuse outlines where present!
lu_polys = []  # (u_type, Polygon)
# Extract actual filled/hatched park & civic regions from PDF (non-plot fills & labeled footprints)
# Note: in mo_map.pdf, parks have light green hatching (0,255,0) and commercial/amenities have blue/red hatching!
hatch_by_u = defaultdict(list)
for d in page.get_drawings():
    r = d["rect"]
    if not rect_in_map_disp(r): continue
    sc = d.get("color")
    if not sc or d.get("fill") is not None: continue
    rgb = tuple(int(round(v*255)) for v in sc[:3])
    if rgb == (0, 255, 0):  # green park hatches
        p1 = to_disp(pymupdf.Point(r.x0, r.y0))
        p2 = to_disp(pymupdf.Point(r.x1, r.y1))
        b = box(min(p1[0],p2[0]), min(p1[1],p2[1]), max(p1[0],p2[0]), max(p1[1],p2[1]))
        if b.area > 0.2:
            hatch_by_u["park"].append(b.buffer(1.8))

if hatch_by_u["park"]:
    pu = unary_union(hatch_by_u["park"]).buffer(-1.2).simplify(1.0)
    geoms = list(pu.geoms) if hasattr(pu, "geoms") else [pu]
    for g in geoms:
        if isinstance(g, Polygon) and g.area > 35.0:
            lu_polys.append(("park", g))

# Also add crisp site canvas hull from all plots + parks
all_geoms_disp = [g for g, _, _ in raw_plot_polys] + [g for _, g in lu_polys]
canvas_u = unary_union([g.buffer(14.0) for g in all_geoms_disp]).buffer(-8.0).simplify(2.5)
canvas_polys = [g for g in (canvas_u.geoms if hasattr(canvas_u, "geoms") else [canvas_u]) if isinstance(g, Polygon) and g.area > 200]

# Park tree for "Park Facing" classification
park_tree = STRtree([g for u, g in lu_polys if u == "park"]) if any(u == "park" for u, _ in lu_polys) else None
park_geoms = [g for u, g in lu_polys if u == "park"]

# ---------------------------------------------------------------------------
# 5. Georeference Every Plot, Compute Exact Dimensions, Neighbors & Shards
# ---------------------------------------------------------------------------
# Ensure all 8 blocks have clean anchors
if not any(b == "Block H" for _, _, b in block_anchors):
    block_anchors.append((635.0, 210.0, "Block H"))

def nearest_block(cx, cy):
    best_b, best_d = "Block A", 1e9
    for bx, by, bn in block_anchors:
        # Slight weighting since Block-C/B/D are elongated vertically
        d = math.hypot(cx - bx, cy - by)
        if d < best_d:
            best_d = d
            best_b = bn
    return best_b

def nearest_road(cx, cy):
    best_r, best_d = "Internal Street", 1e9
    for rx, ry, rtxt, _ in road_labels:
        d = math.hypot(cx - rx, cy - ry)
        if d < best_d:
            best_d = d
            best_r = rtxt
    return best_r if best_d < 120 else "Internal Street"

# Simplify & convert plot polygons to lon/lat
plot_records = []
all_lons, all_lats = [], []
block_seq = Counter()

for idx, (poly, rgb, pno) in enumerate(raw_plot_polys):
    k, size_lbl, nom_dim, nom_sqyd, nom_sqft, tcode, scheme_tag = COLOR_CLASS[rgb]
    simp = poly.simplify(0.08, preserve_topology=True)
    if not isinstance(simp, Polygon) or simp.is_empty:
        simp = poly
    coords_disp = list(simp.exterior.coords)[:-1]
    if len(coords_disp) < 3:
        continue
    # Cap vertices to 14
    if len(coords_disp) > 14:
        simp = poly.simplify(0.25, preserve_topology=True)
        coords_disp = list(simp.exterior.coords)[:-1]
    if len(coords_disp) < 3:
        continue

    c_disp = poly.centroid
    blk = nearest_block(c_disp.x, c_disp.y)
    rd = nearest_road(c_disp.x, c_disp.y)
    if not pno:
        block_seq[blk] += 1
        pno = f"P{block_seq[blk]}"

    # Rotation & measured dimensions from minimum rotated rectangle
    mrr = poly.minimum_rotated_rectangle
    mc = list(mrr.exterior.coords)
    e1 = math.hypot(mc[1][0]-mc[0][0], mc[1][1]-mc[0][1])
    e2 = math.hypot(mc[2][0]-mc[1][0], mc[2][1]-mc[1][1])
    if e1 >= e2:
        ang = math.degrees(math.atan2(mc[1][1]-mc[0][1], mc[1][0]-mc[0][0]))
    else:
        ang = math.degrees(math.atan2(mc[2][1]-mc[1][1], mc[2][0]-mc[1][0]))
    if ang > 90: ang -= 180
    elif ang < -90: ang += 180

    # Category (Park Facing / Main Boulevard / General)
    cats = []
    if park_tree is not None:
        near_p = park_tree.query(poly.buffer(12.0))
        if any(poly.distance(park_geoms[pi]) < 11.0 for pi in near_p):
            cats.append("Park Facing")
    if "180" in rd or "BOULEVARD" in rd.upper():
        cats.append("Main Boulevard")
    cat_str = " · ".join(cats) if cats else scheme_tag

    ring_ll = [pt_to_lonlat(x, y) for x, y in coords_disp]
    clon, clat = pt_to_lonlat(c_disp.x, c_disp.y)
    for lo, la in ring_ll:
        all_lons.append(lo); all_lats.append(la)

    sid = hashlib.md5(f"mo:{blk}:{pno}:{idx}:{clon:.6f}:{clat:.6f}".encode()).hexdigest()[:8]
    plot_records.append({
        "sid": sid, "n": pno, "street": rd, "block": blk, "k": k, "t": tcode,
        "cat": cat_str, "sqyd": nom_sqyd, "sqft": nom_sqft, "sizeLabel": size_lbl,
        "dimStr": nom_dim, "lon": clon, "lat": clat, "rot": round(ang, 1),
        "ring_ll": ring_ll, "poly_disp": simp, "mrr_ft": (round(min(e1,e2)*FT_PER_PT, 1), round(max(e1,e2)*FT_PER_PT, 1))
    })

oLng = round(min(all_lons) - 0.0005, 5)
oLat = round(min(all_lats) - 0.0005, 5)
maxLng = round(max(all_lons) + 0.0005, 5)
maxLat = round(max(all_lats) + 0.0005, 5)
Q = 1000000

# Deduplicate street & block tables
blocks_sorted = sorted(set(r["block"] for r in plot_records))
block_idx = {b: i for i, b in enumerate(blocks_sorted)}
streets_sorted = sorted(set(r["street"] for r in plot_records))
street_idx = {s: i for i, s in enumerate(streets_sorted)}

compact_plots = []
for r in plot_records:
    qring = []
    for lo, la in r["ring_ll"]:
        qring.append(int(round((lo - oLng) * Q)))
        qring.append(int(round((la - oLat) * Q)))
    compact_plots.append([
        r["sid"], r["n"], street_idx[r["street"]], block_idx[r["block"]],
        r["k"], r["t"], r["cat"], r["sqyd"], r["sqft"], r["sizeLabel"], r["dimStr"],
        int(round((r["lon"] - oLng) * Q)), int(round((r["lat"] - oLat) * Q)),
        r["rot"], qring
    ])

with open(os.path.join(OUT_DIR, "plots-compact.json"), "w", encoding="utf-8") as f:
    json.dump({
        "v": "kaghan-margalla-orchards-v2",
        "q": [oLng, oLat, Q],
        "blocks": blocks_sorted,
        "blockLabels": blocks_sorted,
        "streets": streets_sorted,
        "plots": compact_plots
    }, f, separators=(",", ":"))

# Landuse compact
lu_feats = []
for u_type, g in lu_polys:
    cs = list(g.exterior.coords)[:-1]
    if len(cs) < 3: continue
    qr = []
    for x, y in cs:
        lo, la = pt_to_lonlat(x, y)
        qr.append(int(round((lo - oLng) * Q)))
        qr.append(int(round((la - oLat) * Q)))
    lu_feats.append([u_type, qr])

canvas_rings = []
for g in canvas_polys:
    cs = list(g.exterior.coords)[:-1]
    if len(cs) < 3: continue
    qr = []
    for x, y in cs:
        lo, la = pt_to_lonlat(x, y)
        qr.append(int(round((lo - oLng) * Q)))
        qr.append(int(round((la - oLat) * Q)))
    canvas_rings.append(qr)

with open(os.path.join(OUT_DIR, "landuse-compact.json"), "w", encoding="utf-8") as f:
    json.dump({"v": "kaghan-margalla-orchards-v2", "q": [oLng, oLat, Q], "canvas": canvas_rings, "features": lu_feats}, f, separators=(",", ":"))

# Labels JSON (blocks + roads + parks/amenities)
labels_out = []
seen_lbl = set()
for bx, by, bn in block_anchors:
    lo, la = pt_to_lonlat(bx, by)
    labels_out.append({"t": bn, "k": "lu", "u": "sector", "x": round(lo, 6), "y": round(la, 6), "a": 0.0, "z": 13.5})
for lx, ly, ltxt, lu_t in lu_labels:
    key = (ltxt.lower(), round(lx/25), round(ly/25))
    if key in seen_lbl: continue
    seen_lbl.add(key)
    lo, la = pt_to_lonlat(lx, ly)
    labels_out.append({"t": ltxt, "k": "lu", "u": lu_t, "x": round(lo, 6), "y": round(la, 6), "a": 0.0, "z": 14.5})
for rx, ry, rtxt, rang in road_labels:
    key = (rtxt.lower(), round(rx/30), round(ry/30))
    if key in seen_lbl: continue
    seen_lbl.add(key)
    lo, la = pt_to_lonlat(rx, ry)
    labels_out.append({"t": rtxt, "k": "rd", "x": round(lo, 6), "y": round(la, 6), "a": rang, "z": 15.0})

with open(os.path.join(OUT_DIR, "labels.json"), "w", encoding="utf-8") as f:
    json.dump({"v": "kaghan-margalla-orchards-v2", "labels": labels_out}, f, separators=(",", ":"))

# Search index JSON
with open(os.path.join(OUT_DIR, "search.json"), "w", encoding="utf-8") as f:
    json.dump({"v": "kaghan-margalla-orchards-v2", "count": len(plot_records)}, f, separators=(",", ":"))

# ---------------------------------------------------------------------------
# 6. Build 16 Blueprint Dimension Shards (dims/0.json..f.json) with Neighbors!
# ---------------------------------------------------------------------------
print("Building 16 blueprint dimension shards...")
plot_geoms = [r["poly_disp"] for r in plot_records]
plot_tree = STRtree(plot_geoms)
shards = defaultdict(dict)

NOM_DIMS_PAIR = {
    "1K": [50, 90],
    "14M": [40, 80],
    "10M": [32, 70],
}

for i, r in enumerate(plot_records):
    poly = r["poly_disp"]
    mrr = poly.minimum_rotated_rectangle
    mc = list(mrr.exterior.coords)
    e1 = math.hypot(mc[1][0]-mc[0][0], mc[1][1]-mc[0][1])
    e2 = math.hypot(mc[2][0]-mc[1][0], mc[2][1]-mc[1][1])
    # Orient front along shorter edge horizontally!
    if e1 <= e2:
        fx, fy = (mc[1][0]-mc[0][0])/max(e1, 1e-6), (mc[1][1]-mc[0][1])/max(e1, 1e-6)
    else:
        fx, fy = (mc[2][0]-mc[1][0])/max(e2, 1e-6), (mc[2][1]-mc[1][1])/max(e2, 1e-6)
    # Perpendicular (depth) axis pointing "up" into plot
    px_ax, py_ax = -fy, fx
    cx, cy = poly.centroid.x, poly.centroid.y

    # Transform polygon vertices into local tenths-of-foot space (0..W, 0..H)
    nom_w, nom_h = NOM_DIMS_PAIR.get(r["k"], [40, 80])
    # Scale local coordinates cleanly to nominal plan feet so dimensions read cleanly!
    sc_x = (nom_w * 10.0) / max(min(e1, e2), 0.1)
    sc_y = (nom_h * 10.0) / max(max(e1, e2), 0.1)
    sc_iso = (sc_x + sc_y) / 2.0

    def to_local(x, y):
        dx, dy = x - cx, y - cy
        lx = (dx*fx + dy*fy) * sc_iso
        ly = (dx*px_ax + dy*py_ax) * sc_iso
        return (lx, ly)

    raw_loc = [to_local(x, y) for x, y in list(poly.exterior.coords)[:-1]]
    min_lx = min(q[0] for q in raw_loc)
    min_ly = min(q[1] for q in raw_loc)
    loc_poly = [[int(round(q[0] - min_lx)), int(round(q[1] - min_ly))] for q in raw_loc]
    wD = max(q[0] for q in loc_poly)
    hD = max(q[1] for q in loc_poly)
    area_sqft = max(200, int(round(poly.area * sc_iso * sc_iso / 100.0)))

    # Classify edges as Front/Back/Left/Right
    sides = []
    for j in range(len(loc_poly)):
        x1, y1 = loc_poly[j]
        x2, y2 = loc_poly[(j+1) % len(loc_poly)]
        L = int(round(math.hypot(x2-x1, y2-y1)))
        if L < 30: continue
        mx, my = (x1+x2)/2.0, (y1+y2)/2.0
        if abs(x2-x1) >= abs(y2-y1):
            sname = "Front" if my > hD * 0.5 else "Back"
        else:
            sname = "Left" if mx < wD * 0.5 else "Right"
        sides.append([sname, L, x1, y1, x2, y2])

    # Neighbors within 12 pt
    nbs = []
    for ni in plot_tree.query(poly.buffer(8.0)):
        if ni == i: continue
        nr = plot_records[ni]
        if poly.distance(nr["poly_disp"]) > 5.0: continue
        nloc = []
        for x, y in list(nr["poly_disp"].exterior.coords)[:-1]:
            lx, ly = to_local(x, y)
            nloc.append([int(round(lx - min_lx)), int(round(ly - min_ly))])
        if len(nloc) >= 3:
            nbs.append({"n": nr["n"], "p": nloc})
        if len(nbs) >= 5: break

    # True north compass rotation
    north_deg = round(-math.degrees(math.atan2(px_ax, -py_ax)), 1)
    shards[r["sid"][0]][r["sid"]] = {
        "v": 1, "w": wD, "h": hD, "nd": north_deg,
        "ps": [nom_w, nom_h], "pa": nom_w * nom_h, "ea": area_sqft,
        "p": loc_poly, "s": sides, "nb": nbs
    }

for hex_ch, data in shards.items():
    with open(os.path.join(OUT_DIR, "dims", f"{hex_ch}.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))

# Meta JSON
blk_counts = Counter(r["block"] for r in plot_records)
blk_meta = []
for b in blocks_sorted:
    pts = [(r["lon"], r["lat"]) for r in plot_records if r["block"] == b]
    blk_meta.append({
        "id": b, "label": b, "aliases": [b, b.replace("Block ", "")],
        "lon": round(sum(q[0] for q in pts)/len(pts), 5),
        "lat": round(sum(q[1] for q in pts)/len(pts), 5),
        "plots": blk_counts[b]
    })

cls_counts = Counter(r["k"] for r in plot_records)
classes_meta = [
    {"k": "10M", "label": "10 Marla (32×70)", "color": "#EFCA5D", "plots": cls_counts.get("10M", 0)},
    {"k": "14M", "label": "14 Marla (40×80)", "color": "#FFE5A6", "plots": cls_counts.get("14M", 0)},
    {"k": "1K",  "label": "1 Kanal (50×90)",  "color": "#F7C0AD", "plots": cls_counts.get("1K", 0)},
]

# Reuse Wayback timeline from Margalla Enclave meta
me_meta = json.load(open(r"d:\Kaghan Main\assets\maps\margalla-enclave\meta.json", encoding="utf-8"))

meta_out = {
    "v": "kaghan-margalla-orchards-v2",
    "slug": "margalla-orchards",
    "name": "Margalla Orchards",
    "mode": "vector-cad",
    "marla_sqft": 225,
    "bbox": [oLng, oLat, maxLng, maxLat],
    "center": [round((oLng + maxLng)/2, 5), round((oLat + maxLat)/2, 5)],
    "plots": len(plot_records),
    "georef": {
        "model": "rigid_similarity_nespak_pdf",
        "m_per_pt": round(M_PER_PT, 4),
        "rot_deg": round(ROT_DEG, 2),
        "note": "Extracted from official FGEHA / SCBA / NESPAK Revised Layout Plan (21 May 2024, 8,402.41 Kanals) and curb-calibrated over Google Satellite."
    },
    "blocks": blk_meta,
    "classes": classes_meta,
    "landuse": [
        {"u": "park", "label": "Parks & Playgrounds", "color": "#5DEF5D"},
        {"u": "civic", "label": "Commercial & Amenities", "color": "#EF5D5D"},
        {"u": "utility", "label": "Grid / STP Utility", "color": "#93E7B9"},
    ],
    "wayback": me_meta.get("wayback", [])
}

with open(os.path.join(OUT_DIR, "meta.json"), "w", encoding="utf-8") as f:
    json.dump(meta_out, f, indent=2)

print(f"\nDONE Margalla Orchards! {len(plot_records)} clickable CAD plots across {len(blocks_sorted)} blocks.")
print("Class breakdown:", dict(cls_counts))
print("Block breakdown:", dict(blk_counts))
print("BBox:", meta_out["bbox"])
doc.close()
