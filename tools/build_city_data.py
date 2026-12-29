#!/usr/bin/env python3
"""OSM (Красноярск) -> игровые данные.

Вход:  data/raw/chunk_*.json  (Overpass, out geom)
Выход: data/meta.json
       data/cells/<cx>_<cz>.json.gz   (здания, дороги, землепользование, POI)
       data/water.json.gz             (полигоны воды, глобально)
       data/landmarks.json            (ориентиры, районы, подписи)
       data/map.png                   (обзорная карта города)
"""
from __future__ import annotations

import glob
import gzip
import json
import math
import os
import sys
import time
from collections import defaultdict

from shapely.geometry import LineString, MultiLineString, Point, Polygon, box
from shapely.ops import linemerge, polygonize, unary_union

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
RAW = os.path.join(ROOT, "data", "raw")
OUT = os.path.join(ROOT, "data")
CELL = 1000.0
ORIGIN_LAT, ORIGIN_LON = 56.010, 92.870
R_EARTH = 6378137.0

_COS_LAT = math.cos(math.radians(ORIGIN_LAT))


def project(lat: float, lon: float) -> tuple[float, float]:
    """Локальная равнопромежуточная проекция: истинные метры от центра города."""
    x = math.radians(lon - ORIGIN_LON) * R_EARTH * _COS_LAT
    z = -math.radians(lat - ORIGIN_LAT) * R_EARTH
    return x, z


# ---------------------------------------------------------------- классификация
ROAD_CLASSES = {
    "motorway": (22, "highway"), "motorway_link": (11, "highway"),
    "trunk": (20, "highway"), "trunk_link": (10, "highway"),
    "primary": (17, "highway"), "primary_link": (9, "highway"),
    "secondary": (15, "highway"), "secondary_link": (8, "highway"),
    "tertiary": (12, "highway"), "tertiary_link": (7, "highway"),
    "unclassified": (9, "street"), "residential": (9, "street"),
    "living_street": (7, "street"), "road": (8, "street"),
    "service": (5, "service"), "track": (3, "dirt"),
    "pedestrian": (8, "pedestrian"), "footway": (3, "foot"),
    "path": (2.5, "foot"), "steps": (3, "steps"), "corridor": (2.5, "foot"),
    "cycleway": (2.5, "foot"), "bridleway": (2, "foot"),
    "construction": (6, "service"),
}
SKIP_ROADS = {"proposed", "raceway", "bus_guideway", "platform", "elevator", "escape"}

BUILDING_KINDS = [
    "apartments", "house", "residential", "garage", "garages", "industrial",
    "warehouse", "retail", "commercial", "office", "school", "university",
    "hospital", "church", "civic", "sport", "roof", "shed", "yes",
]
BUILDING_DEFAULT_H = {
    "apartments": 16, "house": 7, "residential": 12, "garage": 3, "garages": 3,
    "industrial": 9, "warehouse": 8, "retail": 7, "commercial": 12, "office": 16,
    "school": 10, "university": 14, "hospital": 14, "church": 14, "civic": 12,
    "sport": 12, "roof": 3, "shed": 3, "yes": 9,
}
BUILDING_KIND_MAP = {
    "apartments": "apartments", "house": "house", "detached": "house", "semidetached_house": "house",
    "terrace": "house", "bungalow": "house", "hut": "shed", "cabin": "house", "farm": "house",
    "residential": "residential", "dormitory": "residential",
    "garage": "garage", "garages": "garages", "carport": "garages",
    "industrial": "industrial", "factory": "industrial", "manufacture": "industrial",
    "warehouse": "warehouse", "storage_tank": "industrial",
    "retail": "retail", "kiosk": "retail", "supermarket": "retail", "mall": "retail",
    "commercial": "commercial", "office": "office",
    "school": "school", "kindergarten": "school", "college": "university", "university": "university",
    "hospital": "hospital", "clinic": "hospital",
    "church": "church", "cathedral": "church", "chapel": "church", "mosque": "church", "temple": "church",
    "civic": "civic", "public": "civic", "government": "civic", "train_station": "civic",
    "transportation": "civic", "stadium": "sport", "sports_hall": "sport", "pavilion": "sport",
    "roof": "roof", "shed": "shed", "hanger": "warehouse", "barn": "shed", "greenhouse": "shed",
    "yes": "yes", "construction": "yes", "service": "yes",
}

LANDUSE_KINDS = [
    "forest", "scrub", "park", "grass", "sport", "industrial", "parking",
    "cemetery", "barren", "sand", "rock", "wetland", "campus", "runway", "playground",
    "residential", "commercial", "railway",
]

POI_KINDS = ["church", "stadium", "theatre", "museum", "university", "townhall",
             "tower", "historic", "attraction", "viewpoint", "hospital", "mall", "station", "rock"]

# ориентиры, которые нельзя потерять, даже если их нет в OSM-выборке
EXTRA_LANDMARKS = [
    ("Красноярская ГЭС", "tower", 55.9333, 92.7500, 120),
    ("Скалы Столбы", "rock", 55.9480, 92.7050, 90),
    ("Бобровый лог", "attraction", 55.9400, 92.7900, 40),
    ("Николаевская сопка", "viewpoint", 56.0320, 92.8600, 20),
    ("Караульная гора", "viewpoint", 56.0146, 92.8732, 20),
]


def num(value, default=0.0):
    try:
        return float(str(value).replace(",", ".").split()[0])
    except Exception:  # noqa: BLE001
        return default


def building_height(tags: dict, kind: str) -> float:
    h = 0.0
    if "height" in tags:
        h = num(tags["height"], 0)
    if h <= 0 and "building:height" in tags:
        h = num(tags["building:height"], 0)
    if h <= 0 and "building:levels" in tags:
        h = num(tags["building:levels"], 0) * 3.3 + 1.2
    if h <= 0 and "levels" in tags:
        h = num(tags["levels"], 0) * 3.3 + 1.2
    if h <= 0:
        h = BUILDING_DEFAULT_H.get(kind, 9)
    return max(2.5, min(h, 260.0))


ROOF_KINDS = ["flat", "gabled", "hipped", "pyramidal", "skillion", "dome", "round"]

ROOF_SHAPE_MAP = {
    "flat": "flat", "gabled": "gabled", "gable": "gabled", "hipped": "hipped",
    "half-hipped": "hipped", "pyramidal": "pyramidal", "cone": "pyramidal",
    "skillion": "skillion", "lean_to": "skillion", "shed": "skillion",
    "dome": "dome", "onion": "dome", "round": "round", "gambrel": "gabled",
    "saltbox": "gabled", "mansard": "hipped",
}

# самые частые имена цветов OSM; остальное — через hex
NAMED_COLORS = {
    "white": 0xECEAE2, "lightgrey": 0xC9C7C0, "lightgray": 0xC9C7C0,
    "grey": 0x9A9893, "gray": 0x9A9893, "darkgrey": 0x66645F, "darkgray": 0x66645F,
    "black": 0x33312D, "silver": 0xBDBDB6,
    "red": 0x9B3A2E, "darkred": 0x7B2A22, "brown": 0x6F4A32, "darkbrown": 0x513320,
    "beige": 0xD2C3A2, "sand": 0xCBB38A, "cream": 0xE4DAC2, "yellow": 0xC9AC55,
    "orange": 0xB5732F, "green": 0x4F6A42, "darkgreen": 0x36502F, "olive": 0x6E7043,
    "blue": 0x3E5871, "lightblue": 0x7C98AE, "turquoise": 0x3E8E86,
    "pink": 0xC49A94, "maroon": 0x6A3A34, "purple": 0x5C4A6B,
    "brick": 0x8E4A3A, "terracotta": 0x9C5A42, "asphalt": 0x4A4844,
    "concrete": 0xA8A49B, "copper": 0x6E8C74, "steel": 0x8C9296, "wood": 0x7A5A3C,
}


def parse_color(value):
    """`building:colour` → 0xRRGGBB или 0, если не разобрали."""
    if not value:
        return 0
    v = str(value).strip().lower().replace(" ", "")
    if v.startswith("#"):
        hexpart = v[1:]
        if len(hexpart) == 3:
            hexpart = "".join(c * 2 for c in hexpart)
        try:
            return int(hexpart[:6], 16)
        except ValueError:
            return 0
    return NAMED_COLORS.get(v, 0)


def classify_landuse(tags: dict) -> str | None:
    nat, lu, le, am, aero = (tags.get("natural"), tags.get("landuse"),
                             tags.get("leisure"), tags.get("amenity"), tags.get("aeroway"))
    if nat in ("wood",) or lu == "forest":
        return "forest"
    if nat in ("scrub", "heath"):
        return "scrub"
    if nat in ("beach", "sand"):
        return "sand"
    if nat in ("bare_rock", "scree", "cliff"):
        return "rock"
    if nat == "wetland":
        return "wetland"
    if le in ("park", "nature_reserve", "common", "garden", "dog_park"):
        return "park"
    if le in ("pitch", "stadium", "sports_centre", "golf_course"):
        return "sport"
    if le == "playground":
        return "playground"
    if lu in ("grass", "meadow", "village_green", "recreation_ground", "greenfield"):
        return "grass"
    if lu == "residential":
        return "residential"
    if lu in ("commercial", "retail"):
        return "commercial"
    if lu == "railway":
        return "railway"
    if lu in ("industrial", "military", "port"):
        return "industrial"
    if lu in ("cemetery",) or am == "grave_yard":
        return "cemetery"
    if lu in ("quarry", "landfill", "brownfield", "construction"):
        return "barren"
    if am == "parking":
        return "parking"
    if am in ("school", "university", "college", "hospital"):
        return "campus"
    if aero in ("runway", "taxiway", "apron"):
        return "runway"
    return None


def classify_poi(tags: dict) -> str | None:
    am, to, hi, mm, le = (tags.get("amenity"), tags.get("tourism"), tags.get("historic"),
                          tags.get("man_made"), tags.get("leisure"))
    if am == "place_of_worship":
        return "church"
    if le == "stadium" or am == "stadium":
        return "stadium"
    if am == "theatre":
        return "theatre"
    if am == "cinema":
        return "theatre"
    if to == "museum":
        return "museum"
    if am in ("university", "college"):
        return "university"
    if am == "townhall":
        return "townhall"
    if mm in ("tower", "mast", "water_tower", "chimney"):
        return "tower"
    if hi:
        return "historic"
    if to in ("attraction", "artwork"):
        return "attraction"
    if to == "viewpoint":
        return "viewpoint"
    if am == "hospital":
        return "hospital"
    if am in ("bus_station", "ferry_terminal") or tags.get("railway") == "station":
        return "station"
    return None


# ---------------------------------------------------------------- сборка воды
def ring_lines(members):
    lines = []
    for m in members:
        if m.get("type") != "way":
            continue
        geom = m.get("geometry") or []
        if len(geom) < 2:
            continue
        coords = [project(p["lat"], p["lon"]) for p in geom]
        lines.append((m.get("role", "outer"), LineString(coords)))
    return lines


def assemble_water_relation(members):
    outer = [ln for role, ln in ring_lines(members) if role != "inner"]
    inner = [ln for role, ln in ring_lines(members) if role == "inner"]
    if not outer:
        return []
    try:
        merged = linemerge(outer) if len(outer) > 1 else outer
        if isinstance(merged, LineString):
            merged = MultiLineString([merged])
        polys = [p for p in polygonize(merged) if p.area > 200]
    except Exception:  # noqa: BLE001
        return []
    if not polys:
        return []
    total = unary_union(polys)
    if inner:
        try:
            total = total.difference(unary_union([p for p in polygonize(unary_union(inner))]))
        except Exception:  # noqa: BLE001
            pass
    return explode_polygons(total)


def explode_polygons(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    if geom.geom_type == "MultiPolygon":
        return list(geom.geoms)
    if geom.geom_type == "GeometryCollection":
        out = []
        for g in geom.geoms:
            out.extend(explode_polygons(g))
        return out
    return []


def min_rect(poly):
    """Габаритный прямоугольник минимальной площади: (cx, cz, w, d, angle).

    Дом рисуется кубом по этому прямоугольнику, поэтому он должен быть как
    можно ближе к пятну: габарит по осям (AABB) у косо стоящих домов вдвое
    больше пятна и вылезает на проезжую часть.
    """
    rect = poly.minimum_rotated_rectangle
    if rect.geom_type != "Polygon":
        return None
    pts = list(rect.exterior.coords)[:4]
    if len(pts) < 4:
        return None
    sides = []
    for i in range(4):
        (x1, z1), (x2, z2) = pts[i], pts[(i + 1) % 4]
        sides.append((math.hypot(x2 - x1, z2 - z1), x1, z1, x2, z2))
    long_side = max(sides, key=lambda s: s[0])
    short_side = min(sides, key=lambda s: s[0])
    w = long_side[0]
    d = short_side[0]
    if w < 0.5 or d < 0.5:
        return None
    angle = math.atan2(long_side[4] - long_side[2], long_side[3] - long_side[1])
    c = rect.centroid
    return (c.x, c.y, w, d, angle)


def box_polygon(cx, cz, w, d, angle):
    """Прямоугольник дома как полигон shapely."""
    ca, sa = math.cos(angle), math.sin(angle)
    hx, hz = w / 2, d / 2
    pts = []
    for lx, lz in ((-hx, -hz), (hx, -hz), (hx, hz), (-hx, hz)):
        pts.append((cx + lx * ca - lz * sa, cz + lx * sa + lz * ca))
    return Polygon(pts)


def as_polygon(geom):
    """Оставляет крупнейший кусок: после резки shapely может вернуть MultiPolygon."""
    if geom is None or geom.is_empty:
        return None
    if geom.geom_type == "Polygon":
        return geom
    parts = [g for g in getattr(geom, "geoms", []) if g.geom_type == "Polygon" and g.area > 0]
    return max(parts, key=lambda g: g.area) if parts else None


def decompose(poly, rect, max_parts=3, gain=0.12, min_area=25.0):
    """Режет сложное пятно на 1–3 прямоугольника.

    П-образный дом или завод с двором одним габаритом не описать: коробка
    накрыла бы двор, и игрок упирался бы в стену посреди двора. Режем по
    линиям, где сумма площадей детских габаритов минимальна.
    """
    if rect is None:
        return []
    _, _, w, d, angle = rect
    if poly.area < min_area or w * d <= poly.area * (1 + gain):
        return [rect]

    from shapely import affinity

    deg = math.degrees(angle)
    local = affinity.rotate(poly, -deg, origin=(0, 0))
    minx, minz, maxx, maxz = local.bounds
    parts = [local]
    out = []
    while parts and len(out) + len(parts) <= max_parts:
        part = as_polygon(parts.pop(0))
        if part is None:
            continue
        bx0, bz0, bx1, bz1 = part.bounds
        best = None
        axis = 0 if (bx1 - bx0) >= (bz1 - bz0) else 1
        coords = sorted({round(p[axis], 1) for p in part.exterior.coords})
        base_area = part.minimum_rotated_rectangle.area
        for cut in coords[1:-1]:
            if axis == 0:
                a = part.intersection(box(bx0 - 1, bz0 - 1, cut, bz1 + 1))
                b = part.intersection(box(cut, bz0 - 1, bx1 + 1, bz1 + 1))
            else:
                a = part.intersection(box(bx0 - 1, bz0 - 1, bx1 + 1, cut))
                b = part.intersection(box(bx0 - 1, cut, bx1 + 1, bz1 + 1))
            if a.is_empty or b.is_empty:
                continue
            a = as_polygon(a.buffer(0) if not a.is_valid else a)
            b = as_polygon(b.buffer(0) if not b.is_valid else b)
            if a is None or b is None or a.area < min_area or b.area < min_area:
                continue
            total = a.minimum_rotated_rectangle.area + b.minimum_rotated_rectangle.area
            if best is None or total < best[0]:
                best = (total, a, b)
        if best is None or best[0] > base_area * (1 - gain):
            out.append(part)
            continue
        parts.extend([best[1], best[2]])

    out.extend(parts)
    boxes = []
    for part in out[:max_parts]:
        r = part.minimum_rotated_rectangle
        if r.geom_type != "Polygon" or part.area < min_area * 0.5:
            continue
        pts = list(r.exterior.coords)[:4]
        sides = []
        for i in range(4):
            (x1, z1), (x2, z2) = pts[i], pts[(i + 1) % 4]
            sides.append((math.hypot(x2 - x1, z2 - z1), x1, z1, x2, z2))
        long_side = max(sides, key=lambda v: v[0])
        short_side = min(sides, key=lambda v: v[0])
        if long_side[0] < 0.5 or short_side[0] < 0.5:
            continue
        c = r.centroid
        # обратно в мировые оси: угол реза известен, поэтому поворачиваем угол
        ang = math.atan2(long_side[4] - long_side[2], long_side[3] - long_side[1]) + math.radians(deg)
        wx = c.x * math.cos(math.radians(deg)) - c.y * math.sin(math.radians(deg))
        wz = c.x * math.sin(math.radians(deg)) + c.y * math.cos(math.radians(deg))
        boxes.append((wx, wz, long_side[0], short_side[0], ang))
    return boxes


def norm_addr(value):
    return " ".join(str(value or "").lower().replace("ё", "е").split())


def load_overrides():
    """Правки от людей: data/overrides/<cx>_<cz>.json.

    Файл живёт между сборками и не перезаписывается OSM, поэтому улучшения,
    сделанные по фотографиям, не теряются при обновлении данных.
    """
    folder = os.path.join(OUT, "overrides")
    if not os.path.isdir(folder):
        return []
    out = []
    for path in sorted(glob.glob(os.path.join(folder, "*.json"))):
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
        except Exception as e:  # noqa: BLE001
            print(f"  правка {os.path.basename(path)} не читается: {e}")
            continue
        for op in data.get("ops") or []:
            op["_file"] = os.path.basename(path)
            out.append(op)
    return out


def parse_hex(value, default=0):
    if not value:
        return default
    text = str(value).strip().lstrip("#")
    if len(text) == 3:
        text = "".join(ch * 2 for ch in text)
    try:
        return int(text[:6], 16)
    except ValueError:
        return default


def apply_overrides(boxes, ops):
    """Убирает и добавляет коробки по правкам.

    op: {"op": "remove", "address": "...", "at": [x, z]}
        {"op": "box", "address": "...", "dx": 0, "dz": 0, "w": 20, "d": 12,
         "angle": 0, "h": 15, "kind": "civic", "roof": "flat",
         "color": "#c9bfa6", "roofColor": "#8b8378"}
        {"op": "box", "x": 120, "z": -1400, ...} — без адреса, по координатам
    """
    if not ops:
        return boxes, {"removed": 0, "added": 0}

    removed = added = 0
    for op in ops:
        kind = op.get("op")
        addr = norm_addr(op.get("address"))
        at = op.get("at")

        def matches(item):
            if addr:
                if norm_addr(item[11]) != addr:
                    return False
                if at:
                    d = math.hypot(item[0] - at[0], item[1] - at[1])
                    return d < 60
                return True
            return False

        if kind == "remove":
            keep = [b for b in boxes if not matches(b)]
            removed += len(boxes) - len(keep)
            boxes = keep
            continue

        if kind != "box":
            continue

        base = None
        if addr:
            hits = [b for b in boxes if matches(b)]
            if hits:
                base = hits[0]
        if op.get("x") is not None and op.get("z") is not None:
            bx, bz = float(op["x"]), float(op["z"])
        elif base is not None:
            bx = base[0] + float(op.get("dx", 0))
            bz = base[1] + float(op.get("dz", 0))
        else:
            print(f"  правка {op.get('_file')}: не нашёл дом «{op.get('address')}», пропускаю")
            continue

        bw = float(op.get("w") or (base[2] if base else 10))
        bd = float(op.get("d") or (base[3] if base else 8))
        ang = math.radians(float(op.get("angle") or (math.degrees(base[4]) if base else 0)))
        h = float(op.get("h") or (base[5] if base else 9))
        kind_name = op.get("kind") or (base[6] if base else "yes")
        sd = int(op.get("seed") or (base[7] if base else abs(hash(op.get("address", "x"))) % 997))
        roof_name = op.get("roof") or (base[8] if base else "flat")
        facade = parse_hex(op.get("color"), base[9] if base else 0)
        roof_color = parse_hex(op.get("roofColor"), base[10] if base else 0)
        if kind_name not in BUILDING_KINDS:
            kind_name = "yes"
        if roof_name not in ROOF_KINDS:
            roof_name = "flat"
        # "tier": false — дом по фото с плоской кровлей, без верхнего уступа
        no_tier = 1 if op.get("tier") is False else 0
        boxes.append((bx, bz, bw, bd, ang, h, kind_name, sd % 997, roof_name,
                      facade, roof_color, op.get("address") or (base[11] if base else ""), True, no_tier))
        added += 1

    return boxes, {"removed": removed, "added": added}


def road_ribbons(roads):
    """Проезжая часть как полигон: осевая линия, раздутая на полширины."""
    out = []
    for line, group, flags, name, width in roads:
        if flags & 1 or width <= 0 or line.length < 0.5:
            continue
        out.append(line.buffer(width / 2, cap_style=2, join_style=2))
    return out


def clearance_pass(boxes, roads, margin=0.35, max_push=9.0):
    """Разводит коробки домов и проезжую часть.

    1. Дом, который залез на асфальт меньше чем на 40 % своего пятна, отъезжает
       от дороги: он стоит у дороги, а не на ней.
    2. Асфальт, который проходит сквозь дом, вырезается — под стеной его нет.

    boxes: [(cx, cz, w, d, angle, ...хвост атрибутов)]
    """
    from shapely.strtree import STRtree

    ribbons = road_ribbons(roads)
    if not ribbons or not boxes:
        return boxes, roads, {"moved": 0, "roads_cut": 0}

    tree = STRtree(ribbons)
    moved = 0
    fixed = []
    for item in boxes:
        cx, cz, w, d, angle = item[:5]
        if len(item) > 12 and item[12]:
            # коробку поставил человек по фото — место не сдвигаем
            fixed.append(item)
            continue
        poly = box_polygon(cx, cz, w, d, angle)
        cand = tree.query(poly)
        hit = None
        for i in cand:
            rb = ribbons[int(i)]
            if rb.intersects(poly) and rb.intersection(poly).area > 0.5:
                hit = rb if hit is None else unary_union([hit, rb])
        if hit is None:
            fixed.append(item)
            continue
        overlap = hit.intersection(poly).area
        # дом реально стоит поперёк дороги (навес, проездная арка) — не трогаем,
        # такой асфальт срежет второй проход
        if overlap > 0.4 * poly.area:
            fixed.append(item)
            continue
        c = poly.centroid
        edge = hit.exterior if hit.geom_type == "Polygon" else hit.boundary
        nearest = edge.interpolate(edge.project(c))
        vx, vz = c.x - nearest.x, c.y - nearest.y
        vl = math.hypot(vx, vz)
        if vl < 1e-3:
            fixed.append(item)
            continue
        vx, vz = vx / vl, vz / vl
        step = 0.5
        done = False
        while step <= max_push:
            if box_polygon(cx + vx * step, cz + vz * step, w, d, angle).distance(hit) > margin:
                fixed.append((cx + vx * step, cz + vz * step) + tuple(item[2:]))
                moved += 1
                done = True
                break
            step += 0.5
        if not done:
            fixed.append(item)

    boxes = fixed

    # асфальт под домами не нужен: режем осевые линии по коробкам
    btree = STRtree([box_polygon(*b[:5]) for b in boxes])
    cut = 0
    new_roads = []
    for line, group, flags, name, width in roads:
        if flags & 1:
            new_roads.append((line, group, flags, name, width))
            continue
        probe = line.buffer(width / 2 + 1.0, cap_style=2, join_style=2)
        idx = btree.query(probe)
        blockers = [box_polygon(*boxes[int(i)][:5]).buffer(0.25) for i in idx]
        blockers = [b for b in blockers if b.intersects(probe)]
        if not blockers:
            new_roads.append((line, group, flags, name, width))
            continue
        rest = line.difference(unary_union(blockers))
        parts = [rest] if rest.geom_type == "LineString" else list(getattr(rest, "geoms", []))
        kept = [p for p in parts if p.geom_type == "LineString" and p.length > 2.0]
        if len(kept) == 1 and kept[0].equals(line):
            new_roads.append((line, group, flags, name, width))
            continue
        if not kept:
            continue
        cut += 1
        for p in kept:
            new_roads.append((p, group, flags, name, width))
    roads = new_roads

    return boxes, roads, {"moved": moved, "roads_cut": cut}


def gz_write(path, payload):
    with open(path, "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0) as f:
        f.write(payload.encode("utf-8"))


def expected_chunks():
    sys.path.insert(0, os.path.dirname(__file__))
    from fetch_osm import AREAS, STEP

    total = 0
    for _name, (s, w, n, e), _prefix in AREAS:
        total += math.ceil((n - s) / STEP - 1e-9) * math.ceil((e - w) / STEP - 1e-9)
    return total


def load_osm():
    seen = set()
    elements = []
    files = sorted(glob.glob(os.path.join(RAW, "chunk_*.json")))
    if not files:
        raise SystemExit("нет data/raw — сначала запусти tools/fetch_osm.py")
    want = expected_chunks()
    if len(files) < want:
        raise SystemExit(
            f"выгрузка OSM неполная: {len(files)} чанков из {want}. "
            "Запусти tools/fetch_osm.py — он докачает недостающие, иначе город потеряет районы"
        )
    for path in files:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        for el in data.get("elements", []):
            key = (el["type"], el["id"])
            if key in seen:
                continue
            seen.add(key)
            elements.append(el)
    return elements


def main():
    elements = load_osm()
    os.makedirs(os.path.join(OUT, "cells"), exist_ok=True)

    buildings = []          # (polygon, height, kind, seed)
    roads = []              # (linestring, cls, flags, name)
    landuse = []            # (polygon, kind)
    water_polys = []        # polygons
    water_lines = []        # (linestring, width)
    pois = []               # (x, z, kind, name, height)
    districts = []          # (x, z, name, kind)

    seed = 0
    for el in elements:
        tags = el.get("tags") or {}
        if el["type"] == "way":
            geom = el.get("geometry") or []
            if len(geom) < 2:
                continue
            coords = [project(p["lat"], p["lon"]) for p in geom]
            closed = len(coords) >= 4 and coords[0] == coords[-1]

            if "building" in tags:
                if not closed:
                    continue
                try:
                    poly = Polygon(coords)
                    if not poly.is_valid:
                        poly = poly.buffer(0)
                    if poly.is_empty or poly.area < 6:
                        continue
                    polys = explode_polygons(poly)
                except Exception:  # noqa: BLE001
                    continue
                raw_kind = tags.get("building", "yes")
                kind = BUILDING_KIND_MAP.get(raw_kind, "yes")
                h = building_height(tags, kind)
                seed += 1
                roof = ROOF_SHAPE_MAP.get(str(tags.get("roof:shape", "flat")).lower(), "flat")
                facade = parse_color(tags.get("building:colour"))
                roof_color = parse_color(tags.get("roof:colour"))
                addr_num = str(tags.get("addr:housenumber", "")).strip()
                addr_street = str(tags.get("addr:street", "")).strip()
                addr = f"{addr_street} {addr_num}".strip() if addr_num else ""
                for p in polys:
                    buildings.append((p, h, kind, seed, roof, facade, roof_color, addr))
                poi_kind = classify_poi(tags)
                if poi_kind and tags.get("name"):
                    c = polys[0].centroid
                    pois.append((c.x, c.y, poi_kind, tags["name"], h))
                continue

            if "highway" in tags:
                cls = tags["highway"]
                if cls in SKIP_ROADS:
                    continue
                if tags.get("tunnel") in ("yes", "building_passage") or tags.get("covered") == "yes":
                    continue
                info = ROAD_CLASSES.get(cls)
                if not info:
                    continue
                width, group = info
                flags = 0
                if tags.get("bridge") in ("yes", "viaduct", "movable"):
                    flags |= 1
                if tags.get("layer") and num(tags["layer"]) > 0:
                    flags |= 1
                roads.append((LineString(coords), group, flags, tags.get("name", ""), width))
                continue

            if "railway" in tags and tags.get("railway") in ("rail", "light_rail", "tram", "narrow_gauge"):
                if tags.get("tunnel") == "yes":
                    continue
                roads.append((LineString(coords), "rail", 1 if tags.get("bridge") == "yes" else 0,
                              tags.get("name", ""), 4.0))
                continue

            if "waterway" in tags:
                kind = tags["waterway"]
                w = {"river": 26, "canal": 14, "stream": 5, "ditch": 3, "drain": 3}.get(kind, 4)
                water_lines.append((LineString(coords), w))
                continue

            if tags.get("natural") == "water" or tags.get("waterway") == "riverbank":
                if closed:
                    try:
                        poly = Polygon(coords)
                        if not poly.is_valid:
                            poly = poly.buffer(0)
                        water_polys.extend(explode_polygons(poly))
                    except Exception:  # noqa: BLE001
                        pass
                continue

            kind = classify_landuse(tags)
            if kind and closed:
                try:
                    poly = Polygon(coords)
                    if not poly.is_valid:
                        poly = poly.buffer(0)
                    if poly.area > 120:
                        for p in explode_polygons(poly):
                            landuse.append((p, kind))
                except Exception:  # noqa: BLE001
                    pass
                continue

            poi_kind = classify_poi(tags)
            if poi_kind and tags.get("name"):
                try:
                    poly = Polygon(coords) if closed else None
                    if poly and not poly.is_valid:
                        poly = poly.buffer(0)
                    centroid = poly.centroid if poly and not poly.is_empty else Point(coords[0])
                except Exception:  # noqa: BLE001
                    centroid = Point(coords[0])
                height = 0
                if poi_kind == "tower" and tags.get("height"):
                    height = num(tags["height"], height)
                pois.append((centroid.x, centroid.y, poi_kind, tags["name"], height))
            continue

        if el["type"] == "relation":
            if tags.get("natural") == "water" or tags.get("waterway") == "riverbank":
                water_polys.extend(assemble_water_relation(el.get("members") or []))
            continue

        if el["type"] == "node":
            x, z = project(el["lat"], el["lon"])
            if tags.get("place"):
                districts.append((x, z, tags.get("name", ""), tags["place"]))
            poi_kind = classify_poi(tags)
            if poi_kind and tags.get("name"):
                pois.append((x, z, poi_kind, tags["name"], 0))
            if tags.get("shop") in ("mall", "department_store") and tags.get("name"):
                pois.append((x, z, "mall", tags["name"], 0))

    for name, kind, lat, lon, h in EXTRA_LANDMARKS:
        x, z = project(lat, lon)
        pois.append((x, z, kind, name, h))

    print(f"домов {len(buildings)} — габариты, резка сложных пятен и развод с дорогами")
    boxes = []
    huge = 0
    for poly, h, kind, sd, roof, facade, roof_color, addr in buildings:
        for b in decompose(poly, min_rect(poly)):
            # пятно больше 2,5 га — это территория завода или рынка, а не дом:
            # коробка на полкилометра накрыла бы дороги и дворы
            if b[2] * b[3] > 25000:
                huge += 1
                continue
            boxes.append((b[0], b[1], b[2], b[3], b[4], h, kind, sd, roof, facade, roof_color, addr))
    print(f"  коробок {len(boxes)}, отброшено территорий {huge}")
    ops = load_overrides()
    if ops:
        boxes, ov = apply_overrides(boxes, ops)
        print(f"  правок {len(ops)}: убрано {ov['removed']}, добавлено {ov['added']}")
    boxes, roads, clr = clearance_pass(boxes, roads)
    print(f"  отодвинуто от дороги: {clr['moved']}, участков дорог срезано под домами: {clr['roads_cut']}")

    # ---------------------------------------------------------------- клетки
    cells = defaultdict(lambda: {"b": [], "r": [], "l": [], "w": [], "p": [], "names": [], "addr": []})
    name_index = {}

    def cell_of(x, z):
        return int(math.floor(x / CELL)), int(math.floor(z / CELL))

    def local(x, z, cx, cz):
        return round(x - cx * CELL, 1), round(z - cz * CELL, 1)

    def dm(v):
        return int(round(v * 10))

    def name_id(cell_key, cell, name):
        if not name:
            return -1
        key = (cell_key, name)
        if key in name_index:
            return name_index[key]
        cell["names"].append(name)
        name_index[key] = len(cell["names"]) - 1
        return name_index[key]

    for item in boxes:
        bx, bz, bw, bd, bang, h, kind, sd, roof, facade, roof_color, addr = item[:12]
        cx, cz = cell_of(bx, bz)
        cell = cells[(cx, cz)]
        # коробка в десятых долях метра и угол в сотых градуса — этого хватает
        box_spec = [dm(bx - cx * CELL), dm(bz - cz * CELL), dm(bw), dm(bd), int(round(math.degrees(bang) * 100))]
        addr_list = cell["addr"]
        addr_id = -1
        if addr:
            if addr not in addr_list:
                addr_list.append(addr)
            addr_id = addr_list.index(addr)
        entry = [box_spec, dm(h), BUILDING_KINDS.index(kind), sd % 997,
                 ROOF_KINDS.index(roof), facade, roof_color, addr_id]
        if len(item) > 13 and item[13]:
            entry.append(1)  # без верхнего уступа (tier: false в правке)
        cell["b"].append(entry)

    for line, group, flags, name, width in roads:
        minx, minz, maxx, maxz = line.bounds
        c0, r0 = cell_of(minx, minz)
        c1, r1 = cell_of(maxx, maxz)
        for cx in range(c0, c1 + 1):
            for cz in range(r0, r1 + 1):
                bx = box(cx * CELL, cz * CELL, (cx + 1) * CELL, (cz + 1) * CELL)
                if not line.intersects(bx):
                    continue
                part = line.intersection(bx)
                for seg in getattr(part, "geoms", [part]):
                    if seg.is_empty or seg.geom_type != "LineString" or len(seg.coords) < 2:
                        continue
                    cell = cells[(cx, cz)]
                    flat = []
                    for x, z in seg.coords:
                        lx, lz = local(x, z, cx, cz)
                        flat.extend((dm(lx), dm(lz)))
                    cell["r"].append([flat, group, flags, name_id((cx, cz), cell, name), int(width * 10)])

    for poly, kind in landuse:
        minx, minz, maxx, maxz = poly.bounds
        c0, r0 = cell_of(minx, minz)
        c1, r1 = cell_of(maxx, maxz)
        for cx in range(c0, c1 + 1):
            for cz in range(r0, r1 + 1):
                bx = box(cx * CELL, cz * CELL, (cx + 1) * CELL, (cz + 1) * CELL)
                if not poly.intersects(bx):
                    continue
                try:
                    part = poly.intersection(bx)
                except Exception:  # noqa: BLE001
                    continue
                for p in explode_polygons(part):
                    if p.area < 60:
                        continue
                    cell = cells[(cx, cz)]
                    ring = list(p.exterior.coords)[:-1]
                    flat = []
                    for x, z in ring:
                        lx, lz = local(x, z, cx, cz)
                        flat.extend((dm(lx), dm(lz)))
                    if len(flat) >= 6:
                        cell["l"].append([flat, LANDUSE_KINDS.index(kind)])

    for line, width in water_lines:
        minx, minz, maxx, maxz = line.bounds
        c0, r0 = cell_of(minx, minz)
        c1, r1 = cell_of(maxx, maxz)
        for cx in range(c0, c1 + 1):
            for cz in range(r0, r1 + 1):
                bx = box(cx * CELL, cz * CELL, (cx + 1) * CELL, (cz + 1) * CELL)
                if not line.intersects(bx):
                    continue
                part = line.intersection(bx)
                for seg in getattr(part, "geoms", [part]):
                    if seg.is_empty or seg.geom_type != "LineString":
                        continue
                    cell = cells[(cx, cz)]
                    flat = []
                    for x, z in seg.coords:
                        lx, lz = local(x, z, cx, cz)
                        flat.extend((dm(lx), dm(lz)))
                    cell["w"].append([flat, int(width * 10)])

    for x, z, kind, name, h in pois:
        cx, cz = cell_of(x, z)
        cell = cells[(cx, cz)]
        lx, lz = local(x, z, cx, cz)
        cell["p"].append([dm(lx), dm(lz), POI_KINDS.index(kind), name_id((cx, cz), cell, name), int(h)])

    # ---------------------------------------------------------------- запись
    written = 0
    written_keys = []
    for (cx, cz), cell in cells.items():
        if not (cell["b"] or cell["r"] or cell["l"] or cell["p"]):
            continue
        written_keys.append([cx, cz])
        path = os.path.join(OUT, "cells", f"{cx}_{cz}.json.gz")
        gz_write(path, json.dumps(cell, ensure_ascii=False, separators=(",", ":")))
        written += 1

    water = []
    for p in water_polys:
        ring = [[round(x, 1), round(z, 1)] for x, z in p.exterior.coords[:-1]]
        holes = [[[round(x, 1), round(z, 1)] for x, z in h.coords[:-1]] for h in p.interiors]
        if len(ring) >= 3:
            water.append([ring, holes])
    gz_write(os.path.join(OUT, "water.json.gz"), json.dumps({"polys": water}, separators=(",", ":")))

    landmarks = [{"n": n, "k": k, "x": round(x, 1), "z": round(z, 1), "h": round(h, 1)}
                 for x, z, k, n, h in pois]
    with open(os.path.join(OUT, "landmarks.json"), "w", encoding="utf-8") as f:
        json.dump({"poi": landmarks,
                   "districts": [{"n": n, "k": k, "x": round(x, 1), "z": round(z, 1)}
                                 for x, z, n, k in districts]}, f, ensure_ascii=False)

    # адреса для поиска «Мира 100»: имя + центр пятна
    addr_index = []
    for poly, h, kind, sd, roof, facade, roof_color, addr in buildings:
        if not addr:
            continue
        c = poly.centroid
        addr_index.append([addr, round(c.x, 1), round(c.y, 1)])
    with open(os.path.join(OUT, "addresses.json"), "w", encoding="utf-8") as f:
        json.dump(addr_index, f, ensure_ascii=False, separators=(",", ":"))

    meta = {
        "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON},
        "cell": CELL,
        "cells": sorted(written_keys),
        "buildingKinds": BUILDING_KINDS,
        "roofKinds": ROOF_KINDS,
        "landuseKinds": LANDUSE_KINDS,
        "roadClasses": sorted({g for _, g, _, _, _ in roads}),
        "poiKinds": POI_KINDS,
        "stats": {"buildings": len(buildings), "roads": len(roads), "landuse": len(landuse),
                  "waterPolys": len(water_polys), "pois": len(pois), "cells": written},
    }
    with open(os.path.join(OUT, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False)

    previous = os.path.join(OUT, "meta.json")
    if os.path.exists(previous):
        with open(previous, encoding="utf-8") as f:
            was = json.load(f).get("stats", {}).get("buildings")
        now = len(buildings)
        if was and now < was * 0.9:
            raise SystemExit(
                f"зданий стало {now} вместо {was} — похоже на неполную выгрузку OSM; "
                "сборка отменена"
            )

    print(json.dumps(meta["stats"], ensure_ascii=False))
    make_map_png(buildings, roads, landuse, water_polys, meta)


def make_map_png(buildings, roads, landuse, water_polys, meta):
    from PIL import Image, ImageDraw

    xs, zs = [], []
    for poly, *_ in buildings:
        b = poly.bounds
        xs += [b[0], b[2]]
        zs += [b[1], b[3]]
    minx, maxx = min(xs) - 300, max(xs) + 300
    minz, maxz = min(zs) - 300, max(zs) + 300
    scale = 12.0  # метров на пиксель
    img_w = int((maxx - minx) / scale)
    img_h = int((maxz - minz) / scale)
    img = Image.new("RGB", (img_w, img_h), (26, 32, 30))
    draw = ImageDraw.Draw(img)

    def to_px(x, z):
        return ((x - minx) / scale, (z - minz) / scale)

    colors = {"forest": (26, 44, 33), "scrub": (32, 48, 34), "park": (30, 56, 38),
              "grass": (33, 50, 36), "sport": (44, 60, 40), "industrial": (38, 38, 38),
              "parking": (44, 44, 44), "cemetery": (34, 44, 36), "barren": (48, 44, 38),
              "sand": (60, 56, 42), "rock": (44, 42, 40), "wetland": (28, 44, 40),
              "campus": (40, 48, 40), "runway": (46, 46, 48), "playground": (38, 54, 40)}
    for poly, kind in landuse:
        pts = [to_px(x, z) for x, z in poly.exterior.coords]
        if len(pts) >= 3:
            draw.polygon(pts, fill=colors.get(kind, (34, 44, 36)))

    for p in water_polys:
        pts = [to_px(x, z) for x, z in p.exterior.coords]
        if len(pts) >= 3:
            draw.polygon(pts, fill=(18, 42, 62))

    road_colors = {"highway": (86, 92, 100), "street": (62, 68, 76), "service": (52, 58, 64),
                   "foot": (46, 52, 56), "pedestrian": (58, 64, 70), "steps": (46, 52, 56),
                   "dirt": (60, 56, 46), "rail": (70, 62, 54)}
    for line, group, flags, name, width in roads:
        pts = [to_px(x, z) for x, z in line.coords]
        if len(pts) < 2:
            continue
        wpx = max(1, int(width / scale))
        draw.line(pts, fill=road_colors.get(group, (60, 66, 72)), width=wpx, joint="curve")

    for poly, h, kind, sd, roof, facade, roof_color, addr in buildings:
        pts = [to_px(x, z) for x, z in poly.exterior.coords]
        if len(pts) >= 3:
            shade = 46 + min(28, int(h * 0.7))
            draw.polygon(pts, fill=(shade, shade + 6, shade + 12))

    img.save(os.path.join(OUT, "map.png"), optimize=True)
    meta["map"] = {"minX": minx, "minZ": minz, "maxX": maxx, "maxZ": maxz, "scale": scale,
                   "w": img_w, "h": img_h}
    # метка сборки: клиент по ней понимает, что кэш клеток устарел
    meta["build"] = int(time.time())
    with open(os.path.join(OUT, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False)
    print("map.png", img_w, "x", img_h)


if __name__ == "__main__":
    sys.exit(main())
