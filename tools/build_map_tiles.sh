#!/usr/bin/env bash
# Пересборка векторных тайлов карты: GeoJSONL по слоям -> mbtiles -> pmtiles.
#
#   bash tools/build_map_tiles.sh
#
# Нужны tippecanoe (с tile-join) и pmtiles (protomaps/go-pmtiles). pmtiles можно
# положить в PATH или указать путь в PMTILES=/путь/к/pmtiles.
#
# Дома строятся отдельным проходом с -Z13: иначе на обзорных зумах в тайл
# набивается двадцать тысяч коробок и он распухает до полумегабайта.
set -euo pipefail
cd "$(dirname "$0")/.."

PMTILES="${PMTILES:-pmtiles}"
OUT=data/build

python3 tools/build_map_tiles.py

"$PMTILES" --help >/dev/null 2>&1 || {
  echo "нет pmtiles: скачайте https://github.com/protomaps/go-pmtiles/releases" >&2
  exit 1
}

tippecanoe -o "$OUT/base.mbtiles" -f -Z0 -z14 \
  --drop-densest-as-needed --extend-zooms-if-still-dropping \
  --simplification=4 -n "Красноярск" \
  -L place:"$OUT/place.geojsonl" \
  -L landuse:"$OUT/landuse.geojsonl" \
  -L water:"$OUT/water.geojsonl" \
  -L waterway:"$OUT/waterway.geojsonl" \
  -L road:"$OUT/road.geojsonl" \
  -L rail:"$OUT/rail.geojsonl" \
  -L poi:"$OUT/poi.geojsonl"

tippecanoe -o "$OUT/building.mbtiles" -f -Z13 -z14 \
  --drop-densest-as-needed --extend-zooms-if-still-dropping \
  --simplification=2 \
  -L building:"$OUT/building.geojsonl"

tile-join -f -o "$OUT/map.mbtiles" -n "Красноярск" "$OUT/base.mbtiles" "$OUT/building.mbtiles"

mkdir -p public/map
"$PMTILES" convert "$OUT/map.mbtiles" public/map/city.pmtiles
ls -lh public/map/city.pmtiles
