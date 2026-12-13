"""
Kaghan Properties — Park View City & Margalla Orchards Vector Zone Builder + Unified maps.json Registry
-------------------------------------------------------------------------------------------------------
Builds accurately georeferenced interactive sector/block vector maps for:
  - assets/maps/park-view-city/
  - assets/maps/margalla-orchards/
And generates the unified multi-society registry:
  - assets/maps/maps.json  (DHA Margalla Enclave, Bahria Enclave, Park View City, Margalla Orchards)
"""

import hashlib
import json
import math
import os
from shapely.geometry import Polygon, MultiPolygon
import shapely

ROOT = r"d:\Kaghan Main"
MAPS_DIR = os.path.join(ROOT, "assets", "maps")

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


def poly_area_sqyd(ring):
    # Approximate planar area in sq.yards at lat 33.69
    cos_lat = math.cos(math.radians(33.69))
    pts_m = [(lng * 111320 * cos_lat, lat * 111000) for lng, lat in ring]
    p = Polygon(pts_m)
    return max(100, int(round(p.area * 1.19599)))


def build_zone_society(cfg):
    slug = cfg["slug"]
    out_dir = os.path.join(MAPS_DIR, slug)
    os.makedirs(out_dir, exist_ok=True)

    zones = cfg["zones"]
    lu_items = cfg["landuse_polys"]
    labels = cfg["labels"]

    all_lngs = [p[0] for z in zones for p in z["ring"]] + [p[0] for _, r in lu_items for p in r]
    all_lats = [p[1] for z in zones for p in z["ring"]] + [p[1] for _, r in lu_items for p in r]
    origin_lng = round(min(all_lngs) - 0.0005, 5)
    origin_lat = round(min(all_lats) - 0.0005, 5)
    max_lng = round(max(all_lngs) + 0.0005, 5)
    max_lat = round(max(all_lats) + 0.0005, 5)
    Q = 1_000_000

    blocks_meta = []
    block_ids = []
    block_labels = []
    streets = [cfg["main_boulevard"]]
    packed_plots = []
    search_plots = []
    class_counts = {}

    for idx, z in enumerate(zones):
        ring = z["ring"]
        p = Polygon(ring)
        c = p.centroid
        sid = hashlib.sha1(f"{slug}|{z['id']}".encode("utf-8")).hexdigest()[:8]
        sqyd = poly_area_sqyd(ring)
        qring = []
        for plng, plat in ring:
            qring.append(int(round((plng - origin_lng) * Q)))
            qring.append(int(round((plat - origin_lat) * Q)))

        block_ids.append(z["id"])
        block_labels.append(z["label"])
        blocks_meta.append({
            "id": z["id"],
            "label": z["label"],
            "aliases": [z["id"], z["label"]],
            "lon": round(c.x, 5),
            "lat": round(c.y, 5),
            "plots": z.get("est_plots", 1),
        })

        k = z["k"]
        class_counts[k] = class_counts.get(k, 0) + 1
        t_code = "C" if k == "COM" else ("A" if k == "APT" else "R")

        packed_plots.append([
            sid,
            z["short"],
            0,
            idx,
            k,
            t_code,
            z.get("category", "Sector Zone"),
            sqyd,
            sqyd * 9,
            z.get("size_summary", "5M · 10M · 1K"),
            z.get("dims_note", "Block Zone"),
            int(round((c.x - origin_lng) * Q)),
            int(round((c.y - origin_lat) * Q)),
            0.0,
            qring,
        ])
        search_plots.append([
            sid,
            z["label"],
            0,
            idx,
            k,
            round(c.x, 5),
            round(c.y, 5),
            sqyd,
            z.get("size_summary", "Block Zone"),
        ])

    with open(os.path.join(out_dir, "plots-compact.json"), "w", encoding="utf-8") as f:
        json.dump({
            "v": f"kaghan-{slug}-v1",
            "q": [origin_lng, origin_lat, Q],
            "blocks": block_ids,
            "blockLabels": block_labels,
            "streets": streets,
            "plots": packed_plots,
        }, f, separators=(",", ":"))

    packed_lu = []
    for u_type, ring in lu_items:
        qring = []
        for plng, plat in ring:
            qring.append(int(round((plng - origin_lng) * Q)))
            qring.append(int(round((plat - origin_lat) * Q)))
        packed_lu.append([u_type, qring])

    # Build clean society boundary outline from union of all zones + landuse
    all_polys = [Polygon(z["ring"]).buffer(0.0004) for z in zones] + [Polygon(r).buffer(0.0003) for _, r in lu_items]
    soc_union = shapely.union_all(all_polys).buffer(-0.00015).simplify(0.00015, preserve_topology=True)
    soc_polys = list(soc_union.geoms) if isinstance(soc_union, MultiPolygon) else ([soc_union] if isinstance(soc_union, Polygon) else [])
    canvas_q = []
    outline_wgs = []
    for sp in soc_polys:
        qr = []
        ow = []
        for plng, plat in list(sp.exterior.coords)[:-1]:
            qr.append(int(round((plng - origin_lng) * Q)))
            qr.append(int(round((plat - origin_lat) * Q)))
            ow.append([round(plng, 5), round(plat, 5)])
        if len(qr) >= 6:
            canvas_q.append(qr)
            outline_wgs.append(ow)

    with open(os.path.join(out_dir, "landuse-compact.json"), "w", encoding="utf-8") as f:
        json.dump({
            "v": f"kaghan-{slug}-v1",
            "q": [origin_lng, origin_lat, Q],
            "canvas": canvas_q,
            "features": packed_lu,
        }, f, separators=(",", ":"))

    with open(os.path.join(out_dir, "labels.json"), "w", encoding="utf-8") as f:
        json.dump({"v": f"kaghan-{slug}-v1", "labels": labels}, f, separators=(",", ":"))

    landmarks = [{"t": l["t"], "u": l.get("u", "Landmark"), "x": l["x"], "y": l["y"]} for l in labels if l["k"] == "lu"]
    with open(os.path.join(out_dir, "search.json"), "w", encoding="utf-8") as f:
        json.dump({
            "v": f"kaghan-{slug}-v1",
            "blocks": block_ids,
            "blockLabels": block_labels,
            "streets": streets,
            "plots": search_plots,
            "landmarks": landmarks,
        }, f, separators=(",", ":"))

    classes_out = []
    for cm in cfg["classes"]:
        if class_counts.get(cm["k"], 0) > 0:
            classes_out.append({**cm, "plots": class_counts[cm["k"]]})

    meta = {
        "v": f"kaghan-{slug}-v1",
        "slug": slug,
        "name": cfg["name"],
        "mode": "vector-zones",
        "marla_sqft": 225,
        "bbox": [origin_lng, origin_lat, max_lng, max_lat],
        "center": [round((origin_lng + max_lng) / 2.0, 5), round((origin_lat + max_lat) / 2.0, 5)],
        "plots": cfg["total_est_plots"],
        "zonesCount": len(zones),
        "georef": {
            "model": "satellite_georeferenced_blocks",
            "note": cfg["note"],
        },
        "blocks": blocks_meta,
        "classes": classes_out,
        "landuse": [
            {"u": "park", "label": "Parks & Botanical Gardens", "color": "#5DEF5D"},
            {"u": "water", "label": "Lakes & Streams", "color": "#5DEFEF"},
            {"u": "civic", "label": "Mosques & Commercial Hubs", "color": "#EF5D5D"},
        ],
        "outline": outline_wgs,
        "wayback": WAYBACK,
    }
    with open(os.path.join(out_dir, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)

    print(f"Built {cfg['name']} ({slug}): {len(zones)} interactive block zones, {len(labels)} labels, bbox={meta['bbox']}")
    return meta


# ---------------------------------------------------------------------------
# 1. Park View City Islamabad (Aligned directly to Z15 Google Satellite grid)
# ---------------------------------------------------------------------------
PVC_CONFIG = {
    "slug": "park-view-city",
    "name": "Park View City",
    "main_boulevard": "Park View Main Boulevard (400' Wide)",
    "total_est_plots": 11479,
    "note": "Georeferenced Block & Commercial District Master Layout for Park View City Islamabad (CDA Zone IV). Pin exact plots anywhere via Admin Panel.",
    "classes": [
        {"k": "5M", "label": "5 Marla Residential", "color": "#DB878E"},
        {"k": "10M", "label": "10 Marla Residential", "color": "#EFCA5D"},
        {"k": "1K", "label": "1–2 Kanal Residential", "color": "#F7C0AD"},
        {"k": "COM", "label": "Downtown & The Walk Commercial", "color": "#5DA5EF"},
    ],
    "zones": [
        {
            "id": "Downtown", "label": "Downtown Islamabad", "short": "DOWNTOWN", "k": "COM", "est_plots": 540,
            "category": "Commercial Hub · Lake View", "size_summary": "6M · 8M Commercial", "dims_note": "Downtown Lake Ring",
            "ring": [[73.2008, 33.7192], [73.2052, 33.7196], [73.2072, 33.7176], [73.2070, 33.7143], [73.2044, 33.7136], [73.2016, 33.7148], [73.2002, 33.7170]]
        },
        {
            "id": "The Walk", "label": "The Walk Commercial", "short": "THE WALK", "k": "COM", "est_plots": 230,
            "category": "High-Street Commercial", "size_summary": "1 Kanal Commercial", "dims_note": "M1 Road Boulevard",
            "ring": [[73.2062, 33.7204], [73.2122, 33.7206], [73.2122, 33.7193], [73.2062, 33.7192]]
        },
        {
            "id": "H Block", "label": "Block H", "short": "BLOCK H", "k": "10M", "est_plots": 1240,
            "category": "Possession · Developed", "size_summary": "5M · 10M · 1K", "dims_note": "Central Block H",
            "ring": [[73.2074, 33.7192], [73.2140, 33.7192], [73.2145, 33.7145], [73.2082, 33.7140], [73.2073, 33.7165]]
        },
        {
            "id": "C Block", "label": "Block C & Terrace C", "short": "BLOCK C", "k": "10M", "est_plots": 1180,
            "category": "Terrace Ridge · Central", "size_summary": "10M · 1K Terrace", "dims_note": "Central Boulevard",
            "ring": [[73.2125, 33.7212], [73.2185, 33.7208], [73.2188, 33.7172], [73.2142, 33.7172], [73.2124, 33.7193]]
        },
        {
            "id": "B Block", "label": "Block B", "short": "BLOCK B", "k": "10M", "est_plots": 1150,
            "category": "Developed · Park Facing", "size_summary": "5M · 10M · 1K", "dims_note": "North of M2 Rd",
            "ring": [[73.2130, 33.7242], [73.2196, 33.7242], [73.2198, 33.7210], [73.2128, 33.7212]]
        },
        {
            "id": "A Block", "label": "Block A", "short": "BLOCK A", "k": "5M", "est_plots": 1420,
            "category": "Possession · Built Houses", "size_summary": "5M · 10M Residential", "dims_note": "Malot Road Gate",
            "ring": [[73.2198, 33.7235], [73.2255, 33.7222], [73.2248, 33.7186], [73.2188, 33.7188]]
        },
        {
            "id": "D Block", "label": "Block D", "short": "BLOCK D", "k": "1K", "est_plots": 860,
            "category": "Margalla Hills Foothills", "size_summary": "1 Kanal · 2 Kanal", "dims_note": "Northern Ridge",
            "ring": [[73.2108, 33.7278], [73.2178, 33.7282], [73.2188, 33.7243], [73.2124, 33.7242]]
        },
        {
            "id": "E Block", "label": "Block E", "short": "BLOCK E", "k": "1K", "est_plots": 780,
            "category": "Hillside Terrace", "size_summary": "1 Kanal Residential", "dims_note": "Upper Terrace",
            "ring": [[73.2042, 33.7238], [73.2116, 33.7266], [73.2126, 33.7222], [73.2055, 33.7204]]
        },
        {
            "id": "F Block", "label": "Block F", "short": "BLOCK F", "k": "5M", "est_plots": 1320,
            "category": "Hill View · South-Central", "size_summary": "5M · 10M · 1K", "dims_note": "South of M2 Rd",
            "ring": [[73.2148, 33.7170], [73.2238, 33.7176], [73.2245, 33.7136], [73.2165, 33.7130]]
        },
        {
            "id": "Overseas Block", "label": "Overseas Block", "short": "OVERSEAS", "k": "5M", "est_plots": 1680,
            "category": "Overseas Exclusive", "size_summary": "5M · 10M · 1K", "dims_note": "East Malot Corridor",
            "ring": [[73.2245, 33.7212], [73.2315, 33.7208], [73.2318, 33.7152], [73.2246, 33.7155]]
        },
        {
            "id": "J Block", "label": "Block J (Privilege)", "short": "BLOCK J", "k": "5M", "est_plots": 1079,
            "category": "Gumrah Kas Valley View", "size_summary": "5M · 10M Residential", "dims_note": "South-East Extension",
            "ring": [[73.2215, 33.7135], [73.2298, 33.7145], [73.2292, 33.7095], [73.2210, 33.7098]]
        },
    ],
    "landuse_polys": [
        ("water", [[73.2028, 33.7175], [73.2044, 33.7178], [73.2054, 33.7166], [73.2051, 33.7151], [73.2036, 33.7148], [73.2025, 33.7160]]),
        ("park", [[73.2172, 33.7232], [73.2194, 33.7232], [73.2194, 33.7218], [73.2172, 33.7218]]),
        ("park", [[73.2185, 33.7128], [73.2212, 33.7128], [73.2212, 33.7112], [73.2185, 33.7112]]),
    ],
    "labels": [
        {"t": "Downtown Lake & Dancing Fountain", "k": "lu", "u": "water", "x": 73.2040, "y": 33.7163, "a": 0.0, "z": 13.5},
        {"t": "The Walk Commercial", "k": "lu", "u": "civic", "x": 73.2092, "y": 33.7199, "a": 0.0, "z": 14.0},
        {"t": "Block A", "k": "lu", "u": "sector", "x": 73.2222, "y": 33.7208, "a": 0.0, "z": 13.2},
        {"t": "Block B & Park", "k": "lu", "u": "park", "x": 73.2165, "y": 33.7226, "a": 0.0, "z": 13.2},
        {"t": "Block C / Terrace C", "k": "lu", "u": "sector", "x": 73.2156, "y": 33.7190, "a": 0.0, "z": 13.2},
        {"t": "Block D", "k": "lu", "u": "sector", "x": 73.2150, "y": 33.7262, "a": 0.0, "z": 13.2},
        {"t": "Block E", "k": "lu", "u": "sector", "x": 73.2090, "y": 33.7232, "a": 0.0, "z": 13.2},
        {"t": "Block F", "k": "lu", "u": "sector", "x": 73.2195, "y": 33.7153, "a": 0.0, "z": 13.2},
        {"t": "Block H", "k": "lu", "u": "sector", "x": 73.2108, "y": 33.7166, "a": 0.0, "z": 13.2},
        {"t": "Block J", "k": "lu", "u": "sector", "x": 73.2255, "y": 33.7118, "a": 0.0, "z": 13.2},
        {"t": "Overseas Block", "k": "lu", "u": "sector", "x": 73.2280, "y": 33.7182, "a": 0.0, "z": 13.2},
        {"t": "Main Boulevard (M1 Rd)", "k": "rd", "x": 73.2090, "y": 33.7200, "a": 0.0, "z": 14.2},
        {"t": "M2 Road", "k": "rd", "x": 73.2202, "y": 33.7199, "a": -16.0, "z": 14.2},
        {"t": "Malot Road", "k": "rd", "x": 73.2275, "y": 33.7224, "a": -18.0, "z": 14.0},
    ],
}

# ---------------------------------------------------------------------------
# 2. DHA Margalla Orchards (FGEHA / DHA / SCBAP Park Road Scheme, Zone IV)
#    Aligned directly to the real Park Road earthwork corridor on Z15 Satellite
# ---------------------------------------------------------------------------
MO_CONFIG = {
    "slug": "margalla-orchards",
    "name": "Margalla Orchards",
    "main_boulevard": "Margalla Orchard Boulevard (Park Road)",
    "total_est_plots": 4429,
    "note": "Georeferenced Block & Commercial Walk Layout for DHA / FGEHA Margalla Orchards (Main Park Road, CDA Zone IV). Pin exact plots anywhere via Admin Panel.",
    "classes": [
        {"k": "10M", "label": "10 Marla Residential", "color": "#C7E4C4"},
        {"k": "14M", "label": "14 Marla Residential", "color": "#FFE5A6"},
        {"k": "1K", "label": "1 Kanal Residential", "color": "#FFBBA6"},
        {"k": "COM", "label": "Margalla Orchards Walk (Commercial)", "color": "#5DA5EF"},
    ],
    "zones": [
        {
            "id": "Block A", "label": "Block A (Park Road Front)", "short": "BLOCK A", "k": "1K", "est_plots": 640,
            "category": "Main Park Road Gateway", "size_summary": "1 Kanal · 14 Marla", "dims_note": "Opposite COMSATS / IQRA",
            "ring": [[73.1604, 33.6538], [73.1654, 33.6578], [73.1688, 33.6552], [73.1642, 33.6512]]
        },
        {
            "id": "Orchards Walk", "label": "Margalla Orchards Walk", "short": "ORCHARDS WALK", "k": "COM", "est_plots": 453,
            "category": "Commercial Boulevard", "size_summary": "Commercial Plazas & Plots", "dims_note": "Central Spine Boulevard",
            "ring": [[73.1646, 33.6562], [73.1738, 33.6618], [73.1748, 33.6604], [73.1656, 33.6548]]
        },
        {
            "id": "Block B", "label": "Block B", "short": "BLOCK B", "k": "1K", "est_plots": 690,
            "category": "Central Residential", "size_summary": "1 Kanal Residential", "dims_note": "South of Main Boulevard",
            "ring": [[73.1660, 33.6550], [73.1735, 33.6598], [73.1758, 33.6564], [73.1690, 33.6524]]
        },
        {
            "id": "Block C", "label": "Block C", "short": "BLOCK C", "k": "1K", "est_plots": 620,
            "category": "North-West Gumrah Kas", "size_summary": "1 Kanal Residential", "dims_note": "North of Main Boulevard",
            "ring": [[73.1640, 33.6595], [73.1715, 33.6634], [73.1734, 33.6615], [73.1662, 33.6572]]
        },
        {
            "id": "Block D", "label": "Block D", "short": "BLOCK D", "k": "14M", "est_plots": 540,
            "category": "Central Terrace", "size_summary": "14 Marla · 1 Kanal", "dims_note": "Mid-Scheme Core",
            "ring": [[73.1718, 33.6648], [73.1782, 33.6656], [73.1788, 33.6606], [73.1738, 33.6602]]
        },
        {
            "id": "Block E", "label": "Block E", "short": "BLOCK E", "k": "10M", "est_plots": 510,
            "category": "Eastern Green Belt", "size_summary": "10 Marla · 14 Marla", "dims_note": "East of Central Spine",
            "ring": [[73.1760, 33.6688], [73.1832, 33.6684], [73.1828, 33.6632], [73.1774, 33.6638]]
        },
        {
            "id": "Block G", "label": "Block G", "short": "BLOCK G", "k": "1K", "est_plots": 520,
            "category": "Park Enclave Adjacent", "size_summary": "1 Kanal Residential", "dims_note": "North-West Plateau",
            "ring": [[73.1704, 33.6728], [73.1774, 33.6728], [73.1774, 33.6682], [73.1712, 33.6682]]
        },
        {
            "id": "Block H", "label": "Block H (Kuri Link)", "short": "BLOCK H", "k": "10M", "est_plots": 456,
            "category": "Northern Extension", "size_summary": "10 Marla · 1 Kanal", "dims_note": "Rawal Enclave / Kuri Edge",
            "ring": [[73.1776, 33.6758], [73.1846, 33.6752], [73.1842, 33.6695], [73.1776, 33.6695]]
        },
    ],
    "landuse_polys": [
        ("park", [[73.1682, 33.6626], [73.1710, 33.6636], [73.1718, 33.6620], [73.1690, 33.6612]]),
        ("park", [[73.1744, 33.6682], [73.1772, 33.6684], [73.1772, 33.6664], [73.1744, 33.6664]]),
    ],
    "labels": [
        {"t": "Margalla Orchards Walk", "k": "lu", "u": "civic", "x": 73.1695, "y": 33.6582, "a": 0.0, "z": 13.6},
        {"t": "Block A", "k": "lu", "u": "sector", "x": 73.1646, "y": 33.6545, "a": 0.0, "z": 13.2},
        {"t": "Block B", "k": "lu", "u": "sector", "x": 73.1710, "y": 33.6560, "a": 0.0, "z": 13.2},
        {"t": "Block C", "k": "lu", "u": "sector", "x": 73.1688, "y": 33.6606, "a": 0.0, "z": 13.2},
        {"t": "Block D", "k": "lu", "u": "sector", "x": 73.1756, "y": 33.6630, "a": 0.0, "z": 13.2},
        {"t": "Block E", "k": "lu", "u": "sector", "x": 73.1798, "y": 33.6660, "a": 0.0, "z": 13.2},
        {"t": "Block G", "k": "lu", "u": "sector", "x": 73.1740, "y": 33.6705, "a": 0.0, "z": 13.2},
        {"t": "Block H", "k": "lu", "u": "sector", "x": 73.1810, "y": 33.6725, "a": 0.0, "z": 13.2},
        {"t": "Orchard Main Boulevard", "k": "rd", "x": 73.1700, "y": 33.6584, "a": -32.0, "z": 14.0},
        {"t": "Main Park Road", "k": "rd", "x": 73.1610, "y": 33.6522, "a": 36.0, "z": 13.8},
    ],
}


def extract_margalla_outline():
    lu_path = os.path.join(MAPS_DIR, "margalla-enclave", "landuse-compact.json")
    with open(lu_path, "r", encoding="utf-8") as f:
        lu = json.load(f)
    oLng, oLat, Q = lu["q"]
    out = []
    for qring in lu.get("canvas", []):
        ring = []
        # Subsample every 2nd vertex so maps.json stays lightweight
        step = max(2, (len(qring) // 160) * 2)
        for j in range(0, len(qring), step):
            ring.append([round(oLng + qring[j] / Q, 5), round(oLat + qring[j + 1] / Q, 5)])
        if len(ring) >= 3:
            out.append(ring)
    return out


def main():
    pvc_meta = build_zone_society(PVC_CONFIG)
    mo_meta = build_zone_society(MO_CONFIG)

    me_meta = json.load(open(os.path.join(MAPS_DIR, "margalla-enclave", "meta.json"), encoding="utf-8"))
    be_meta = json.load(open(os.path.join(MAPS_DIR, "bahria-enclave", "meta.json"), encoding="utf-8"))

    # Simplify outlines slightly for snappy maps.json overview layer
    def slim_outline(outlines):
        res = []
        for ring in (outlines or []):
            step = max(1, len(ring) // 85)
            slim = ring[::step]
            if len(slim) >= 3:
                res.append(slim)
        return res

    catalog = {
        "v": "kaghan-maps-v2",
        "defaultSlug": "margalla-enclave",
        "societies": [
            {
                "slug": "margalla-enclave",
                "name": "DHA Margalla Enclave",
                "shortName": "Margalla Enclave",
                "city": "Islamabad",
                "zone": "CDA Zone IV · Kurri Road",
                "mode": "vector-plots",
                "badge": "9,727 CAD Plots",
                "plots": me_meta["plots"],
                "blocksCount": len(me_meta.get("blocks", [])),
                "bbox": me_meta["bbox"],
                "center": me_meta["center"],
                "defaultZoom": 14.6,
                "hasDims": True,
                "hasCadRaster": True,
                "assetBase": "assets/maps/margalla-enclave",
                "outline": slim_outline(extract_margalla_outline()),
            },
            {
                "slug": "bahria-enclave",
                "name": "Bahria Enclave",
                "shortName": "Bahria Enclave",
                "city": "Islamabad",
                "zone": "CDA Zone IV · Jinnah & Enclave Ave",
                "mode": "vector-plots",
                "badge": f"{be_meta['plots']:,} CAD Plots",
                "plots": be_meta["plots"],
                "blocksCount": len(be_meta.get("blocks", [])),
                "bbox": be_meta["bbox"],
                "center": be_meta["center"],
                "defaultZoom": 14.0,
                "hasDims": True,
                "hasCadRaster": False,
                "assetBase": "assets/maps/bahria-enclave",
                "outline": slim_outline(be_meta.get("outline", [])),
            },
            {
                "slug": "park-view-city",
                "name": "Park View City",
                "shortName": "Park View City",
                "city": "Islamabad",
                "zone": "CDA Zone IV · Malot Road",
                "mode": "vector-zones",
                "badge": "11 Interactive Blocks",
                "plots": pvc_meta["plots"],
                "blocksCount": len(pvc_meta.get("blocks", [])),
                "bbox": pvc_meta["bbox"],
                "center": pvc_meta["center"],
                "defaultZoom": 14.4,
                "hasDims": False,
                "hasCadRaster": False,
                "assetBase": "assets/maps/park-view-city",
                "outline": slim_outline(pvc_meta.get("outline", [])),
            },
            {
                "slug": "margalla-orchards",
                "name": "Margalla Orchards",
                "shortName": "Margalla Orchards",
                "city": "Islamabad",
                "zone": "CDA Zone IV · Main Park Road",
                "mode": "vector-zones",
                "badge": "8 Interactive Blocks",
                "plots": mo_meta["plots"],
                "blocksCount": len(mo_meta.get("blocks", [])),
                "bbox": mo_meta["bbox"],
                "center": mo_meta["center"],
                "defaultZoom": 14.5,
                "hasDims": False,
                "hasCadRaster": False,
                "assetBase": "assets/maps/margalla-orchards",
                "outline": slim_outline(mo_meta.get("outline", [])),
            },
        ],
    }

    reg_path = os.path.join(MAPS_DIR, "maps.json")
    with open(reg_path, "w", encoding="utf-8") as f:
        json.dump(catalog, f, indent=2)
    print(f"\nWrote unified multi-society registry -> {reg_path} ({os.path.getsize(reg_path)/1024:.1f} KB)")


if __name__ == "__main__":
    main()
