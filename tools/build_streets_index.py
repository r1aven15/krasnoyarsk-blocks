"""Собирает индекс улиц для поиска: data/streets.json = [[название, x, z], ...].

Точка улицы — середина самого длинного её отрезка: по ней удобно телепортироваться.
Запуск: python3 tools/build_streets_index.py
"""
import glob
import gzip
import json
import os

CELL = 1000


def main():
    best = {}
    files = sorted(glob.glob('data/cells/*.json.gz'))
    for path in files:
        cx, cz = os.path.basename(path).split('.')[0].split('_')
        ox, oz = int(cx) * CELL, int(cz) * CELL
        with gzip.open(path, 'rt', encoding='utf-8') as f:
            data = json.load(f)
        names = data.get('names') or []
        for road in data.get('r') or []:
            flat, name_idx = road[0], road[3]
            if not names or name_idx >= len(names):
                continue
            name = names[name_idx]
            if not name:
                continue
            best_len, best_pt = best.get(name, (0, None))
            for i in range(0, len(flat) - 3, 2):
                x1, z1 = flat[i] / 10 + ox, flat[i + 1] / 10 + oz
                x2, z2 = flat[i + 2] / 10 + ox, flat[i + 3] / 10 + oz
                length = ((x2 - x1) ** 2 + (z2 - z1) ** 2) ** 0.5
                if length > best_len:
                    best_len = length
                    best_pt = (round((x1 + x2) / 2, 1), round((z1 + z2) / 2, 1))
            best[name] = (best_len, best_pt)

    out = [[name, pt[0], pt[1]] for name, (_, pt) in best.items() if pt]
    out.sort(key=lambda row: row[0])
    with open('data/streets.json', 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(f'улиц в индексе: {len(out)} → data/streets.json')


if __name__ == '__main__':
    main()
