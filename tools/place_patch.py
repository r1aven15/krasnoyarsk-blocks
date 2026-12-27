#!/usr/bin/env python3
"""Заготовка правки места по адресу.

Находит дом в data/addresses.json и data/cells, показывает, что о нём известно,
и кладёт в data/overrides/<клетка>.json заготовку правки: её потом заполняют
размерами и цветами по фотографиям и пересобирают данные.

    python3 tools/place_patch.py "улица Мира 10"
    python3 tools/place_patch.py --list "Мира"
    python3 tools/place_patch.py --near 56.0109 92.8521
"""
from __future__ import annotations

import gzip
import json
import math
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DATA = os.path.join(ROOT, "data")
CELL = 1000.0


def norm(value):
    return " ".join(str(value or "").lower().replace("ё", "е").split())


def load_addresses():
    with open(os.path.join(DATA, "addresses.json"), encoding="utf-8") as f:
        return json.load(f)


def load_cell(cx, cz):
    path = os.path.join(DATA, "cells", f"{cx}_{cz}.json.gz")
    if not os.path.exists(path):
        return None
    with gzip.open(path, "rt") as f:
        return json.load(f)


def boxes_by_address(cx, cz, addr):
    cell = load_cell(cx, cz)
    if not cell:
        return []
    names = cell.get("addr") or []
    out = []
    for entry in cell.get("b") or []:
        idx = entry[7] if len(entry) > 7 else -1
        if idx < 0 or idx >= len(names) or norm(names[idx]) != norm(addr):
            continue
        spec = entry[0]
        out.append({
            "x": round(spec[0] / 10 + cx * CELL, 1),
            "z": round(spec[1] / 10 + cz * CELL, 1),
            "w": round(spec[2] / 10, 1),
            "d": round(spec[3] / 10, 1),
            "angle": round(spec[4] / 100, 1),
            "h": round(entry[1] / 10, 1),
            "cell": f"{cx}_{cz}",
        })
    return out


def find(query):
    """Точное совпадение адреса, иначе вхождение подстроки."""
    addresses = load_addresses()
    q = norm(query)
    exact = [a for a in addresses if norm(a[0]) == q]
    return exact if exact else [a for a in addresses if q in norm(a[0])][:20]


def stub(cell_key, addr, base):
    path = os.path.join(DATA, "overrides", f"{cell_key}.json")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    payload = {"cell": cell_key, "updated": "", "photos": [], "ops": []}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            payload = json.load(f)
    payload.setdefault("ops", [])
    # заготовка повторяет текущий дом: остаётся вписать размеры и цвета по фото
    payload["ops"].append({
        "op": "box",
        "address": addr,
        "w": base["w"],
        "d": base["d"],
        "angle": base["angle"],
        "h": base["h"],
        "color": "",
        "roofColor": "",
        "_todo": "размеры и цвета по фотографиям; лишние коробки — отдельными op",
    })
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write("\n")
    return path


def main():
    args = sys.argv[1:]
    if not args:
        print(__doc__)
        return 2

    if args[0] == "--list":
        for addr, x, z in find(" ".join(args[1:])):
            print(f"  {addr}  ({x:.0f}, {z:.0f})")
        return 0

    if args[0] == "--near":
        lat, lon = float(args[1]), float(args[2])
        x = math.radians(lon - 92.870) * 6378137.0 * math.cos(math.radians(56.010))
        z = -math.radians(lat - 56.010) * 6378137.0
        best = min(load_addresses(), key=lambda a: math.hypot(a[1] - x, a[2] - z))
        print(f"ближайший адрес: {best[0]} ({best[1]:.0f}, {best[2]:.0f})")
        args = [best[0]]

    query = " ".join(args)
    hits = find(query)
    if not hits:
        print(f"адрес «{query}» не найден")
        return 1
    addr, x, z = hits[0]
    cx, cz = int(math.floor(x / CELL)), int(math.floor(z / CELL))
    boxes = boxes_by_address(cx, cz, addr)
    if not boxes:
        print(f"адрес {addr} есть в индексе, но домов в клетке {cx}_{cz} нет")
        return 1
    print(f"{addr}: {len(boxes)} коробок в клетке {cx}_{cz}")
    for b in boxes:
        print(f"  x={b['x']:.1f} z={b['z']:.1f}  {b['w']}x{b['d']} м  угол {b['angle']}°  h={b['h']} м")
    path = stub(f"{cx}_{cz}", addr, boxes[0])
    print(f"заготовка правки: {os.path.relpath(path, ROOT)}")
    print("дальше: заполнить размеры и цвета по фото, затем python3 tools/build_city_data.py")
    return 0


if __name__ == "__main__":
    sys.exit(main())
