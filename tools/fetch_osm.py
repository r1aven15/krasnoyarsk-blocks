#!/usr/bin/env python3
"""Скачивание данных OpenStreetMap по Красноярску, Сосновоборску и Дивногорску.

Каждый чанк сетки сохраняется в data/raw/<префикс>_<i>_<j>.json.
Повторный запуск докачивает только отсутствующие чанки.

Области заданы отдельно, а не одним большим прямоугольником: между городами
десятки километров тайги и полей, и качать их целиком незачем.
"""
from __future__ import annotations

import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import requests

# (имя области, bbox = south, west, north, east, префикс файлов)
AREAS = [
    # Красноярск: с севера Сосновоборск почти вплотную, край области — его окраина
    ("kras", (55.915, 92.660, 56.112, 93.030), "chunk"),
    # запад: Овсянка, Слизнево, Дивногорск по трассе и берегу Енисея
    ("west", (55.930, 92.300, 56.040, 92.680), "chunk_w"),
    # юго-западный край Дивногорска и плотина ГЭС
    ("west2", (55.910, 92.235, 55.935, 92.315), "chunk_w2"),
    # восточные окраины Красноярска: Солонцы, Дрокино
    ("east", (56.090, 93.020, 56.170, 93.120), "chunk_e"),
    # Сосновоборск (центр 56.121, 93.339)
    ("sosnovo", (56.095, 93.300, 56.160, 93.415), "chunk_s"),
]
BBOX = AREAS[0][1]
STEP = 0.040
OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "data", "raw")

ENDPOINTS = [
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass-api.de/api/interpreter",
]

QUERY = """[out:json][timeout:300];
(
  way["building"]({s},{w},{n},{e});
  way["highway"]({s},{w},{n},{e});
  way["railway"~"^(rail|light_rail|tram|narrow_gauge)$"]({s},{w},{n},{e});
  way["waterway"]({s},{w},{n},{e});
  way["natural"~"^(water|wood|scrub|grassland|heath|beach|sand|bare_rock|scree|wetland)$"]({s},{w},{n},{e});
  relation["natural"="water"]({s},{w},{n},{e});
  way["landuse"]({s},{w},{n},{e});
  way["leisure"~"^(park|garden|pitch|stadium|playground|sports_centre|golf_course|nature_reserve|common|dog_park)$"]({s},{w},{n},{e});
  way["amenity"~"^(school|university|college|hospital|parking|grave_yard|marketplace|theatre|cinema|place_of_worship|townhall|stadium|bus_station)$"]({s},{w},{n},{e});
  way["historic"]({s},{w},{n},{e});
  way["man_made"~"^(tower|bridge|pier|breakwater|water_tower|chimney|mast)$"]({s},{w},{n},{e});
  way["aeroway"~"^(runway|taxiway|apron)$"]({s},{w},{n},{e});
  node["place"]({s},{w},{n},{e});
  node["tourism"~"^(attraction|museum|viewpoint|artwork)$"]({s},{w},{n},{e});
  node["historic"]({s},{w},{n},{e});
  node["amenity"~"^(theatre|cinema|place_of_worship|university|townhall|stadium|hospital)$"]({s},{w},{n},{e});
  node["leisure"="stadium"]({s},{w},{n},{e});
  node["man_made"~"^(tower|mast)$"]({s},{w},{n},{e});
);
out geom;"""


def area_chunks(name, bbox, prefix):
    s, w, n, e = bbox
    i = 0
    lat = s
    while lat < n - 1e-9:
        lat2 = min(lat + STEP, n)
        lon = w
        j = 0
        while lon < e - 1e-9:
            lon2 = min(lon + STEP, e)
            yield prefix, i, j, (round(lat, 6), round(lon, 6), round(lat2, 6), round(lon2, 6))
            lon = lon2
            j += 1
        lat = lat2
        i += 1


def chunks():
    for name, bbox, prefix in AREAS:
        yield from area_chunks(name, bbox, prefix)


def fetch(args):
    prefix, i, j, bbox = args
    path = os.path.join(OUT_DIR, f"{prefix}_{i}_{j}.json")
    if os.path.exists(path) and os.path.getsize(path) > 64:
        return path, "cached", os.path.getsize(path)
    q = QUERY.format(s=bbox[0], w=bbox[1], n=bbox[2], e=bbox[3])
    last = None
    for attempt in range(6):
        url = ENDPOINTS[attempt % len(ENDPOINTS)]
        try:
            r = requests.post(url, data={"data": q}, headers={"User-Agent": "KrasnoyarskCitySim/1.0"},
                              timeout=420)
            if r.status_code == 200:
                data = r.json()
                with open(path, "w", encoding="utf-8") as f:
                    json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
                return path, f"ok({len(data.get('elements', []))})", os.path.getsize(path)
            last = f"HTTP {r.status_code}"
        except Exception as exc:  # noqa: BLE001
            last = f"{type(exc).__name__}: {exc}"[:120]
        time.sleep(3 + attempt * 4)
    return path, f"FAIL {last}", 0


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    jobs = list(chunks())
    print(f"чанков: {len(jobs)}", flush=True)
    total = 0
    with ThreadPoolExecutor(max_workers=3) as pool:
        for k, (path, status, size) in enumerate(pool.map(fetch, jobs), 1):
            total += size
            print(f"[{k}/{len(jobs)}] {os.path.basename(path)} {status} {size/1e6:.1f}MB "
                  f"(всего {total/1e6:.0f}MB)", flush=True)
    print("готово", flush=True)


if __name__ == "__main__":
    sys.exit(main())
