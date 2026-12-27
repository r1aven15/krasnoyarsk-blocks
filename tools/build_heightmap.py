"""Рельеф для кубического Красноярска: data/heightmap.json.

Источник — открытые Terrarium-тайлы AWS (elevation-tiles-prod), высота в метрах.
Собираем мозаику тайлов z=13, сэмплируем регулярную сетку в мировых метрах
(та же проекция, что в js/core/geo.js) и кладём Int16 со смещением min.

Запуск: python3 tools/build_heightmap.py
"""
import base64
import io
import json
import math
import os
import urllib.request

from PIL import Image

ZOOM = 13
STEP = 40.0
ORIGIN_LAT = 56.010
ORIGIN_LON = 92.870
R_EARTH = 6378137
COS_LAT = math.cos(math.radians(ORIGIN_LAT))
CACHE = os.path.join(os.path.dirname(__file__), '.cache', 'terrarium')

# границы карты из data/meta.json плюс запас
# сетка выровнена по мировому шагу 40 м: узлы совпадают с узлами земли в клетках
# запад расширен до Дивногорска (-31 км), иначе там плоский блин вместо гор
MIN_X, MAX_X = -34000.0, 10760.0
MIN_Z, MAX_Z = -13000.0, 10800.0


def world_to_lat_lon(x, z):
    lat = ORIGIN_LAT + (-z / R_EARTH) * 180 / math.pi
    lon = ORIGIN_LON + (x / (R_EARTH * COS_LAT)) * 180 / math.pi
    return lat, lon


def lon_to_tile_x(lon, n):
    return (lon + 180.0) / 360.0 * n


def lat_to_tile_y(lat, n):
    r = math.radians(lat)
    return (1.0 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2.0 * n


def tile_path(z, x, y):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, f'{z}_{x}_{y}.png')
    if not os.path.exists(path):
        url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
        with urllib.request.urlopen(url, timeout=60) as r:
            data = r.read()
        with open(path, 'wb') as f:
            f.write(data)
    return path


def tile_heights(path):
    img = Image.open(path).convert('RGB')
    px = img.load()
    w, h = img.size
    out = [[0.0] * w for _ in range(h)]
    for y in range(h):
        row = out[y]
        for x in range(w):
            r, g, b = px[x, y]
            row[x] = (r * 256 + g + b / 256.0) - 32768.0
    return out


def main():
    n = 2 ** ZOOM
    lat_top, lon_left = world_to_lat_lon(MIN_X, MIN_Z)
    lat_bot, lon_right = world_to_lat_lon(MAX_X, MAX_Z)

    tx0 = int(lon_to_tile_x(lon_left, n)) - 1
    tx1 = int(lon_to_tile_x(lon_right, n)) + 1
    ty0 = int(lat_to_tile_y(lat_top, n)) - 1
    ty1 = int(lat_to_tile_y(lat_bot, n)) + 1

    print(f'тайлы z{ZOOM}: x {tx0}..{tx1}, y {ty0}..{ty1}')
    tiles = {}
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            tiles[(tx, ty)] = tile_heights(tile_path(ZOOM, tx, ty))
    print(f'скачано тайлов: {len(tiles)}')

    def sample(lat, lon):
        fx = lon_to_tile_x(lon, n) - tx0
        fy = lat_to_tile_y(lat, n) - ty0
        px = fx * 256.0
        py = fy * 256.0
        x0, y0 = int(math.floor(px)), int(math.floor(py))
        dx, dy = px - x0, py - y0
        acc = 0.0
        for ox, oy, wgt in ((0, 0, (1 - dx) * (1 - dy)), (1, 0, dx * (1 - dy)),
                            (0, 1, (1 - dx) * dy), (1, 1, dx * dy)):
            gx, gy = x0 + ox, y0 + oy
            tx, lx = divmod(gx, 256)
            ty, ly = divmod(gy, 256)
            t = tiles.get((tx0 + tx, ty0 + ty))
            if t is None:
                continue
            acc += t[ly][lx] * wgt
        return acc

    nx = int(round((MAX_X - MIN_X) / STEP)) + 1
    nz = int(round((MAX_Z - MIN_Z) / STEP)) + 1
    values = []
    lo, hi = 1e9, -1e9
    for j in range(nz):
        z = MIN_Z + j * STEP
        lat, _ = world_to_lat_lon(MIN_X, z)
        row = []
        for i in range(nx):
            x = MIN_X + i * STEP
            _, lon = world_to_lat_lon(x, MIN_Z)
            h = sample(lat, lon)
            row.append(h)
            lo = min(lo, h)
            hi = max(hi, h)
        values.append(row)

    ints = []
    for row in values:
        for h in row:
            ints.append(int(round(h - lo)))

    raw = bytearray()
    for v in ints:
        raw += int(v).to_bytes(2, 'little', signed=False)

    out = {
        'step': STEP,
        'x0': MIN_X,
        'z0': MIN_Z,
        'w': nx,
        'h': nz,
        'min': round(lo, 1),
        'max': round(hi, 1),
        'data': base64.b64encode(bytes(raw)).decode('ascii'),
    }
    path = os.path.join(os.path.dirname(__file__), '..', 'data', 'heightmap.json')
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(out, f, separators=(',', ':'))
    size = os.path.getsize(path)
    print(f'сетка {nx}x{nz}, высоты {lo:.0f}..{hi:.0f} м, файл {size / 1024:.0f} КБ')
    for name, lat, lon in [
        ('Покровка', 56.0290, 92.9420),
        ('центр', 56.0100, 92.8700),
        ('Николаевская сопка', 56.0320, 92.8580),
        ('Академгородок', 55.9945, 92.7780),
        ('Столбы', 55.9480, 92.7050),
        ('ГЭС', 55.9333, 92.7500),
    ]:
        x = (lon - ORIGIN_LON) * math.pi / 180 * R_EARTH * COS_LAT
        z = -((lat - ORIGIN_LAT) * math.pi / 180) * R_EARTH
        print(f'  {name}: {sample(lat, lon):.0f} м  (x {x:.0f}, z {z:.0f})')


if __name__ == '__main__':
    main()
