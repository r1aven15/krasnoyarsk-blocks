#!/usr/bin/env python3
"""Собирает воду города из OSM в public/map/water.geojson.

Енисей в OSM — отношение-мультиполигон: у него нет готового контура, поэтому
в тайлы он попадал только из маски мира игры, а та грубее и с дырами — вместо
реки местами просвечивала земля.

    curl -A "krasnoyarsk-3d/1.0" --data-urlencode 'data=...' \\
        https://overpass-api.de/api/interpreter -o data/raw/water_city.json
    python3 tools/build_water_geojson.py

Запрос Overpass (bbox — город и окрестности):

    [out:json][timeout:180];
    (
      way["natural"="water"](55.90,92.55,56.18,93.10);
      relation["natural"="water"](55.90,92.55,56.18,93.10);
      way["waterway"="riverbank"](55.90,92.55,56.18,93.10);
      relation["waterway"="riverbank"](55.90,92.55,56.18,93.10);
    );
    out geom;

Кольца собираются из кусков членов отношения, дыры-острова сохраняются,
мелкий шум (дыры меньше MIN_HOLE_M2, кольца-обрывки) отбрасывается, контуры
упрощаются Дугласом-Пекером до SIMPLIFY_M метров.
"""

import json
import math
import os

SRC = "data/raw/water_city.json"
OUT = "public/map/water.geojson"

MIN_HOLE_M2 = 20000.0  # острова меньше 2 га заливаем водой: в реке это мелкие камешки и щели контура
MIN_RING_M2 = 400.0    # совсем мелкие лужи не рисуем
SIMPLIFY_M = 1.5       # допуск упрощения контура

LAT0 = 56.010
M_PER_DEG_LAT = 111132.0
M_PER_DEG_LON = 111320.0 * math.cos(math.radians(LAT0))


def to_m(lon, lat):
    return ((lon - 92.870) * M_PER_DEG_LON, (lat - LAT0) * M_PER_DEG_LAT)


def ring_area(ring):
    s = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        s += x1 * y2 - x2 * y1
    return abs(s) / 2


def stitch(segments):
    """Склеивает куски линий в замкнутые кольца по совпадению концов."""
    def key(pt):
        return (round(pt[0], 7), round(pt[1], 7))

    segs = [list(s) for s in segments if len(s) >= 2]
    rings = []
    while segs:
        ring = segs.pop()
        changed = True
        while changed and ring[0] != ring[-1]:
            changed = False
            for i, seg in enumerate(segs):
                if key(seg[0]) == key(ring[-1]):
                    ring.extend(seg[1:])
                elif key(seg[-1]) == key(ring[-1]):
                    ring.extend(reversed(seg[:-1]))
                elif key(seg[-1]) == key(ring[0]):
                    ring[:0] = seg[:-1]
                elif key(seg[0]) == key(ring[0]):
                    ring[:0] = list(reversed(seg[1:]))
                else:
                    continue
                segs.pop(i)
                changed = True
                break
        if ring[0] != ring[-1]:
            ring.append(ring[0])
        if len(ring) >= 4:
            rings.append(ring)
    return rings


def douglas_peucker(pts, tol):
    if len(pts) < 3 or tol <= 0:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy) or 1e-12
        far, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            dist = abs(dy * (px - ax) - dx * (py - ay)) / norm
            if dist > far:
                far, idx = dist, i
        if far > tol:
            keep[idx] = True
            stack.append((a, idx))
            stack.append((idx, b))
    return [p for p, k in zip(pts, keep) if k]


def simplify(ring, tol=SIMPLIFY_M):
    """Упрощает кольцо, не теряя замкнутости и минимум трёх точек."""
    if len(ring) <= 4:
        return ring
    pts = ring[:-1]
    out = douglas_peucker(pts + [pts[0]], tol)[:-1]
    if len(out) < 3:
        return ring
    return out + [out[0]]


def in_ring(pt, ring):
    x, z = pt
    inside = False
    for i in range(len(ring)):
        x1, z1 = ring[i]
        x2, z2 = ring[(i + 1) % len(ring)]
        if (z1 > z) != (z2 > z):
            xi = x1 + (z - z1) * (x2 - x1) / (z2 - z1)
            if xi > x:
                inside = not inside
    return inside


def lonlat_ring(ring_m):
    return [[round(92.870 + x / M_PER_DEG_LON, 6), round(LAT0 + y / M_PER_DEG_LAT, 6)]
            for x, y in ring_m]


def build_polygons(rings_m):
    """Раскладывает кольца на полигоны по вложенности: чётная глубина — контур,
    нечётная — дыра-остров внутри ближайшего контура."""
    rings = sorted(rings_m, key=ring_area, reverse=True)
    info = []
    for i, ring in enumerate(rings):
        depth, parent = 0, -1
        for j in range(i):
            if in_ring(ring[0], rings[j]):
                depth += 1
                parent = j
        info.append((ring, depth, parent))

    polys = {id(rings[i]): (ring, []) for i, (ring, depth, _) in enumerate(info) if depth % 2 == 0}
    for ring, depth, parent in info:
        if depth % 2 == 1 and parent >= 0:
            entry = polys.get(id(rings[parent]))
            if entry:
                entry[1].append(ring)
    return list(polys.values())


def main():
    if not os.path.exists(SRC):
        raise SystemExit(f"нет {SRC}: сначала скачайте выгрузку Overpass (см. docstring)")

    with open(SRC, encoding="utf-8") as f:
        data = json.load(f)

    features = []
    skipped = 0

    for el in data["elements"]:
        if el["type"] == "way":
            geom = el.get("geometry") or []
            if len(geom) < 4:
                skipped += 1
                continue
            rings = stitch([[(p["lon"], p["lat"]) for p in geom]])
        else:
            outer = [[(p["lon"], p["lat"]) for p in (m.get("geometry") or [])]
                     for m in el.get("members", []) if m.get("role") in ("outer", "") and m.get("geometry")]
            inner = [[(p["lon"], p["lat"]) for p in (m.get("geometry") or [])]
                     for m in el.get("members", []) if m.get("role") == "inner" and m.get("geometry")]
            rings = stitch(outer) + stitch(inner)
        if not rings:
            skipped += 1
            continue

        rings_m = [[to_m(lon, lat) for lon, lat in ring] for ring in rings]
        polys = build_polygons(rings_m)

        coords = []
        for outer, holes in polys:
            if ring_area(outer) < MIN_RING_M2:
                continue
            shell = lonlat_ring(simplify(outer))
            ring_coords = [shell]
            for hole in holes:
                if ring_area(hole) < MIN_HOLE_M2:
                    continue
                ring_coords.append(lonlat_ring(simplify(hole)))
            coords.append(ring_coords)
        if not coords:
            skipped += 1
            continue

        tags = el.get("tags") or {}
        features.append({
            "type": "Feature",
            "geometry": {"type": "Polygon", "coordinates": coords[0]} if len(coords) == 1
            else {"type": "MultiPolygon", "coordinates": coords},
            "properties": {"kind": tags.get("water") or tags.get("waterway") or "water",
                           "name": tags.get("name", "")},
        })

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": features}, f,
                  ensure_ascii=False, separators=(",", ":"))

    size = os.path.getsize(OUT)
    print(f"{OUT}: {len(features)} объектов, пропущено {skipped}, {size / 1024:.0f} КБ")


if __name__ == "__main__":
    main()
