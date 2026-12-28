#!/usr/bin/env python3
"""Сборка векторных тайлов карты из скачанных данных OSM.

Читает data/raw/chunk_*.json (Overpass, out geom), раскладывает объекты по слоям
и пишет по файлу на слой: tippecanoe берёт имя слоя только из -L, поэтому
сваливать всё в один файл нельзя.

    python3 tools/build_map_tiles.py            # -> data/build/<слой>.geojsonl
    bash tools/build_map_tiles.sh               # tippecanoe + pmtiles convert

Слои: place, landuse, water, waterway, road, rail, building, poi.
"""

import glob
import gzip
import json
import math
import os
import sys

RAW = "data/raw"
WATER = "data/water.json.gz"

# проекция мира игры: те же числа, что в public/js/core/geo.js
ORIGIN_LAT = 56.010
ORIGIN_LON = 92.870
R_EARTH = 6378137
COS_LAT = math.cos(math.radians(ORIGIN_LAT))
OUT_DIR = "data/build"
LAYERS = ("place", "landuse", "water", "waterway", "road", "rail", "building", "poi")

# класс дороги -> минимальный зум, на котором её видно
ROAD_MINZOOM = {
    "motorway": 6, "motorway_link": 7, "trunk": 7, "trunk_link": 8,
    "primary": 8, "primary_link": 9, "secondary": 9, "secondary_link": 10,
    "tertiary": 10, "tertiary_link": 11, "unclassified": 12, "residential": 12,
    "living_street": 13, "pedestrian": 13, "service": 14, "track": 14,
    "footway": 14, "path": 14, "cycleway": 14, "steps": 14, "bridleway": 14,
    "corridor": 15, "platform": 15, "construction": 15, "proposed": 15,
}

PLACE_MINZOOM = {"city": 6, "borough": 8, "town": 9, "suburb": 10,
                 "quarter": 12, "neighbourhood": 13, "village": 11}

POI_KEYS = ("tourism", "historic", "amenity", "leisure", "shop", "office",
            "man_made", "military", "power")

WATER_TAGS = ("water", "reservoir", "basin", "riverbank", "dock")


def line(coords):
    return {"type": "LineString", "coordinates": coords}


def poly(coords):
    if len(coords) < 4:
        return None
    if coords[0] != coords[-1]:
        coords = coords + [coords[0]]
    return {"type": "Polygon", "coordinates": [coords]}


def way_coords(el):
    geom = el.get("geometry")
    if not geom:
        return None
    pts = []
    for g in geom:
        if g is None or "lat" not in g or "lon" not in g:
            return None
        pts.append([round(g["lon"], 6), round(g["lat"], 6)])
    return pts if len(pts) >= 2 else None


def world_to_lonlat(x, z):
    lat = ORIGIN_LAT + (-z / R_EARTH) * 180 / math.pi
    lon = ORIGIN_LON + (x / (R_EARTH * COS_LAT)) * 180 / math.pi
    return round(lon, 6), round(lat, 6)


def water_from_world(write):
    """Енисей и прочие водоёмы из наших данных: в OSM это отношения, у них нет
    геометрии в выгрузке overpass, а в мире игры контуры уже посчитаны."""
    if not os.path.exists(WATER):
        return 0
    with gzip.open(WATER, "rt", encoding="utf-8") as f:
        polys = json.load(f).get("polys") or []
    added = 0
    for outer, holes in polys:
        rings = []
        for ring in [outer, *(holes or [])]:
            coords = [list(world_to_lonlat(x, z)) for x, z in ring]
            if len(coords) < 4:
                continue
            if coords[0] != coords[-1]:
                coords.append(coords[0])
            rings.append(coords)
        if not rings:
            continue
        write("water", {
            "type": "Feature",
            "geometry": {"type": "Polygon", "coordinates": rings},
            "properties": {"kind": "river", "name": ""},
        })
        added += 1
    return added


def layer_of(tags):
    """Возвращает (layer, geometry_type, props) или None."""
    name = tags.get("name") or tags.get("name:ru") or ""

    if "highway" in tags:
        cls = tags["highway"]
        return "road", "line", {
            "cls": cls, "name": name, "minzoom": ROAD_MINZOOM.get(cls, 15),
            "bridge": 1 if tags.get("bridge") not in (None, "no") else 0,
            "tunnel": 1 if tags.get("tunnel") not in (None, "no") else 0,
        }

    if tags.get("railway") in ("rail", "tram", "light_rail", "narrow_gauge", "subway"):
        return "rail", "line", {"kind": tags["railway"], "name": name, "minzoom": 10}

    if tags.get("natural") == "water" or tags.get("landuse") in ("reservoir", "basin"):
        return "water", "poly", {"kind": tags.get("water") or tags.get("landuse") or "water", "name": name, "minzoom": 5}
    if tags.get("waterway") in WATER_TAGS or tags.get("waterway") == "riverbank":
        return "water", "poly", {"kind": tags["waterway"], "name": name, "minzoom": 5}
    if tags.get("waterway") in ("river", "stream", "canal", "drain", "ditch"):
        return "waterway", "line", {"kind": tags["waterway"], "name": name, "minzoom": 9}

    if tags.get("building") or tags.get("building:part"):
        kind = tags.get("building") if tags.get("building") not in (None, "yes") else "yes"
        return "building", "poly", {"kind": kind, "name": name, "minzoom": 13}

    land = tags.get("landuse")
    leisure = tags.get("leisure")
    natural = tags.get("natural")
    if land or leisure in ("park", "garden", "pitch", "golf_course", "cemetery") \
            or natural in ("wood", "scrub", "grassland", "heath", "bare_rock", "sand") \
            or tags.get("amenity") in ("parking", "grave_yard"):
        kind = land or leisure or natural or tags.get("amenity")
        return "landuse", "poly", {"kind": kind, "name": name, "minzoom": 10}

    return None


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    counts = {}
    bbox = [180, 90, -180, -90]
    seen = set()
    outs = {}

    def write(layer, feat):
        out = outs.get(layer)
        if out is None:
            out = outs[layer] = open(os.path.join(OUT_DIR, f"{layer}.geojsonl"), "w", encoding="utf-8")
        out.write(json.dumps(feat, ensure_ascii=False, separators=(",", ":")) + "\n")
        counts[layer] = counts.get(layer, 0) + 1

    try:
        _collect(write, counts, bbox, seen)
        water_from_world(write)
    finally:
        for out in outs.values():
            out.close()

    total = 0
    for layer in LAYERS:
        path = os.path.join(OUT_DIR, f"{layer}.geojsonl")
        size = os.path.getsize(path) if os.path.exists(path) else 0
        total += size
        print(f"  {layer:10s} {counts.get(layer, 0):7d} {size / 1e6:6.1f} МБ")
    print(f"итого {total / 1e6:.1f} МБ, bbox {bbox}")



def _collect(write, counts, bbox, seen):
    for path in sorted(glob.glob(os.path.join(RAW, "chunk_*.json"))):
        with open(path, encoding="utf-8") as f:
            data = json.load(f)

        for el in data.get("elements", []):
            tags = el.get("tags") or {}
            eid = (el["type"], el["id"])
            if eid in seen:
                continue
            seen.add(eid)

            if el["type"] == "node":
                lat, lon = el.get("lat"), el.get("lon")
                if lat is None:
                    continue
                place = tags.get("place")
                if place in PLACE_MINZOOM and tags.get("name"):
                    feat = {
                        "type": "Feature", "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
                        "properties": {"tippecanoe": {"layer": "place", "minzoom": PLACE_MINZOOM[place]},
                                       "kind": place, "name": tags["name"]},
                    }
                    write("place", feat)
                    continue
                # точки интереса: есть имя и понятный тип
                if not tags.get("name"):
                    continue
                key = next((k for k in POI_KEYS if k in tags), None)
                if not key:
                    continue
                if key == "amenity" and tags["amenity"] in ("bench", "waste_basket", "bicycle_parking", "parking_space", "toilets", "shelter"):
                    continue
                feat = {
                    "type": "Feature", "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
                    "properties": {"tippecanoe": {"layer": "poi", "minzoom": 13},
                                   "kind": tags[key], "name": tags["name"]},
                }
                write("poi", feat)
                continue

            if el["type"] != "way":
                continue

            spec = layer_of(tags)
            if not spec:
                continue
            layer, gtype, props = spec
            coords = way_coords(el)
            if not coords:
                continue
            geom = line(coords) if gtype == "line" else poly(coords)
            if not geom:
                continue

            props.pop("minzoom")
            feat = {"type": "Feature", "geometry": geom, "properties": props}
            write(layer, feat)

            for lon, lat in coords:
                if lon < bbox[0]:
                    bbox[0] = lon
                if lat < bbox[1]:
                    bbox[1] = lat
                if lon > bbox[2]:
                    bbox[2] = lon
                if lat > bbox[3]:
                    bbox[3] = lat

if __name__ == "__main__":
    sys.exit(main())
