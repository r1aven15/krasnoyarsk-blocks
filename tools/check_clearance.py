#!/usr/bin/env python3
"""Проверка: не стоит ли дом поперёк проезжей части.

Идёт по осевым линиям дорог из data/cells и ищет точки, попавшие внутрь
коробки дома. Такая точка — это место, где игрок упрётся в стену посреди
дороги. Печатает долю заблокированных метров и худшие клетки.

Запуск: python3 tools/check_clearance.py [--limit 5]
"""
from __future__ import annotations

import glob
import gzip
import json
import math
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CELLS = os.path.join(ROOT, "data", "cells")
CELL = 1000.0


def inside_box(x, z, b):
    dx = x - b["cx"]
    dz = z - b["cz"]
    lx = dx * b["cos"] + dz * b["sin"]
    lz = -dx * b["sin"] + dz * b["cos"]
    return abs(lx) <= b["w"] / 2 and abs(lz) <= b["d"] / 2


def load_cell(cx, cz):
    path = os.path.join(CELLS, f"{cx}_{cz}.json.gz")
    if not os.path.exists(path):
        return None
    with gzip.open(path, "rt") as f:
        return json.load(f)


def boxes_of(cell, cx, cz):
    out = []
    ox, oz = cx * CELL, cz * CELL
    for entry in cell.get("b") or []:
        spec = entry[0]
        if not spec or len(spec) < 5:
            continue
        ang = math.radians(spec[4] / 100)
        out.append({
            "cx": spec[0] / 10 + ox,
            "cz": spec[1] / 10 + oz,
            "w": spec[2] / 10,
            "d": spec[3] / 10,
            "cos": math.cos(ang),
            "sin": math.sin(ang),
        })
    return out


class Grid:
    """Пространственная сетка 50 м: иначе проверка всех точек тонет в домах."""

    STEP = 50.0

    def __init__(self, boxes):
        self.cells = {}
        for b in boxes:
            ex = abs(b["w"] / 2 * b["cos"]) + abs(b["d"] / 2 * b["sin"])
            ez = abs(b["w"] / 2 * b["sin"]) + abs(b["d"] / 2 * b["cos"])
            x0 = int(math.floor((b["cx"] - ex) / self.STEP))
            x1 = int(math.floor((b["cx"] + ex) / self.STEP))
            z0 = int(math.floor((b["cz"] - ez) / self.STEP))
            z1 = int(math.floor((b["cz"] + ez) / self.STEP))
            for gx in range(x0, x1 + 1):
                for gz in range(z0, z1 + 1):
                    self.cells.setdefault((gx, gz), []).append(b)

    def blocked(self, x, z):
        key = (int(math.floor(x / self.STEP)), int(math.floor(z / self.STEP)))
        return any(inside_box(x, z, b) for b in self.cells.get(key, ()))


def main():
    limit = 5
    if "--limit" in sys.argv:
        limit = int(sys.argv[sys.argv.index("--limit") + 1])

    cache = {}
    total_len = 0.0
    blocked_len = 0.0
    worst = []

    for path in sorted(glob.glob(os.path.join(CELLS, "*.json.gz"))):
        cx, cz = (int(v) for v in os.path.basename(path)[:-8].split("_"))
        cell = load_cell(cx, cz)
        if not cell or not cell.get("r"):
            continue
        # дома самой клетки и соседей: дорога у границы может упираться в соседний дом
        boxes = []
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                key = (cx + dx, cz + dz)
                if key not in cache:
                    n = load_cell(*key)
                    cache[key] = boxes_of(n, *key) if n else []
                boxes.extend(cache[key])
        if not boxes:
            continue
        grid = Grid(boxes)

        cell_blocked = 0.0
        cell_len = 0.0
        for flat, group, flags, name, width in cell["r"]:
            if flags & 1:
                continue
            pts = [(flat[i] / 10 + cx * CELL, flat[i + 1] / 10 + cz * CELL)
                   for i in range(0, len(flat), 2)]
            for i in range(len(pts) - 1):
                (x1, z1), (x2, z2) = pts[i], pts[i + 1]
                seg = math.hypot(x2 - x1, z2 - z1)
                if seg < 0.01:
                    continue
                steps = max(1, int(seg / 2.0))
                cell_len += seg
                for k in range(steps):
                    t = (k + 0.5) / steps
                    x = x1 + (x2 - x1) * t
                    z = z1 + (z2 - z1) * t
                    if grid.blocked(x, z):
                        cell_blocked += seg / steps
        total_len += cell_len
        blocked_len += cell_blocked
        if cell_blocked > 0.5:
            worst.append((cell_blocked, cell_len, f"{cx}_{cz}"))

    worst.sort(reverse=True)
    pct = 100 * blocked_len / max(total_len, 1)
    print(f"дорог {total_len / 1000:.0f} км, из них под домами {blocked_len / 1000:.2f} км ({pct:.2f} %)")
    for blocked, length, key in worst[:limit]:
        print(f"  клетка {key}: {blocked:.0f} м из {length:.0f} м")
    return 0 if pct < 0.5 else 1


if __name__ == "__main__":
    sys.exit(main())
