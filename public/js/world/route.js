import * as THREE from 'three';
import { MeshBuilder, stripInto, displaceToTerrain } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { CELL, cellKey, cellOf } from '../core/geo.js';
import { fetchJSON } from '../core/net.js';

const ROUTE_MAT = makeFlatMaterial();
const QUANT = 4;

const nodeKey = (x, z) => `${Math.round(x / QUANT)}:${Math.round(z / QUANT)}`;

function segmentsOfCell(data, cx, cz) {
  // контуры дорог лежат в дециметрах и локальны для клетки: переводим в мировые метры
  const ox = cx * CELL, oz = cz * CELL;
  const out = [];
  for (const road of data.r || []) {
    const flat = road[0];
    for (let i = 0; i + 3 < flat.length; i += 2) {
      out.push(
        flat[i] / 10 + ox, flat[i + 1] / 10 + oz,
        flat[i + 2] / 10 + ox, flat[i + 3] / 10 + oz,
      );
    }
  }
  return out;
}

/** Граф пешеходных связей по осям дорог: узлы квантуются на сетку 3 м. */
function buildGraph(segmentChunks, tolerance = 22) {
  const nodes = new Map();
  const adj = new Map();
  const push = (x, z) => {
    const k = nodeKey(x, z);
    // узлы свариваются по грубой сетке, но координата остаётся точной
    if (!nodes.has(k)) nodes.set(k, [x, z]);
    return k;
  };
  const link = (a, b, w) => {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push([b, w]);
    adj.get(b).push([a, w]);
  };

  for (const segs of segmentChunks) {
    for (let i = 0; i < segs.length; i += 4) {
      const x1 = segs[i], z1 = segs[i + 1], x2 = segs[i + 2], z2 = segs[i + 3];
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < 0.5 || len > 400) continue;
      link(push(x1, z1), push(x2, z2), len);
    }
  }
  weld({ nodes, adj }, tolerance);
  return { nodes, adj };
}

/**
 * Сшивка близких узлов. Дороги в данных обрезаны по границам клеток, и на стыках
 * концы не всегда совпадают: без сшивки граф распадается на куски и маршрут
 * «не находится» между соседними улицами.
 */
function weld(graph, tolerance = 22) {
  const { nodes, adj } = graph;
  const bucket = new Map();
  const key = (x, z) => `${Math.floor(x / tolerance)}:${Math.floor(z / tolerance)}`;
  for (const [k, p] of nodes) {
    const b = key(p[0], p[1]);
    if (!bucket.has(b)) bucket.set(b, []);
    bucket.get(b).push(k);
  }
  const linkOnce = (a, b, w) => {
    const list = adj.get(a);
    if (!list) return;
    for (const [nb] of list) if (nb === b) return;
    adj.get(a).push([b, w]);
    adj.get(b).push([a, w]);
  };

  for (const [k, p] of nodes) {
    const bx = Math.floor(p[0] / tolerance);
    const bz = Math.floor(p[1] / tolerance);
    let made = 0;
    for (let dx = -1; dx <= 1 && made < 3; dx++) {
      for (let dz = -1; dz <= 1 && made < 3; dz++) {
        for (const other of bucket.get(`${bx + dx}:${bz + dz}`) || []) {
          if (other === k) continue;
          const q = nodes.get(other);
          const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (d > 0.4 && d <= tolerance) {
            linkOnce(k, other, d);
            made++;
          }
        }
      }
    }
  }
}

function nearestNode(graph, x, z) {
  let best = null, bestD = Infinity;
  for (const [k, p] of graph.nodes) {
    const d = (p[0] - x) ** 2 + (p[1] - z) ** 2;
    if (d < bestD) { bestD = d; best = k; }
    if (bestD < 36) break;
  }
  return best ? { key: best, dist: Math.sqrt(bestD) } : null;
}

/** Двоичная куча — без неё A* на тысячах узлов заметно тормозит. */
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(item) {
    const a = this.a;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

function astar(graph, startKey, goalKey) {
  const { nodes, adj } = graph;
  const goal = nodes.get(goalKey);
  const g = new Map([[startKey, 0]]);
  const prev = new Map();
  const open = new Heap();
  const h = (k) => {
    const p = nodes.get(k);
    return p && goal ? Math.hypot(p[0] - goal[0], p[1] - goal[1]) : 0;
  };
  open.push([h(startKey), startKey]);
  const closed = new Set();

  while (open.size) {
    const [, cur] = open.pop();
    if (cur === goalKey) break;
    if (closed.has(cur)) continue;
    closed.add(cur);
    const gCur = g.get(cur) ?? Infinity;
    for (const [nb, w] of adj.get(cur) || []) {
      const ng = gCur + w;
      if (ng < (g.get(nb) ?? Infinity)) {
        g.set(nb, ng);
        prev.set(nb, cur);
        open.push([ng + h(nb) * 1.05, nb]);
      }
    }
  }

  if (!prev.has(goalKey) && startKey !== goalKey) return null;
  const path = [];
  let cur = goalKey;
  while (cur) {
    const p = nodes.get(cur);
    if (!p) break;
    path.push([p[0], p[1]]);
    if (cur === startKey) break;
    cur = prev.get(cur);
  }
  if (!path.length) return null;
  path.reverse();
  return path;
}

/**
 * Пешеходный маршрут по улицам. Недостающие клетки подгружаются на лету,
 * поэтому маршрут работает и за пределами текущего радиуса прорисовки.
 */
export async function computeRoute(world, from, to, onProgress = () => {}) {
  const [c0, r0] = cellOf(Math.min(from[0], to[0]) - 300, Math.min(from[1], to[1]) - 300);
  const [c1, r1] = cellOf(Math.max(from[0], to[0]) + 300, Math.max(from[1], to[1]) + 300);

  const chunks = [];
  let total = 0;
  for (let cx = c0; cx <= c1; cx++) {
    for (let cz = r0; cz <= r1; cz++) total++;
  }
  let done = 0;

  for (let cx = c0; cx <= c1; cx++) {
    for (let cz = r0; cz <= r1; cz++) {
      const key = cellKey(cx, cz);
      const loaded = world.cells.get(key);
      if (loaded && loaded.segments && loaded.segments.length) {
        const segs = loaded.segments;
        const flat = new Float64Array((segs.length / 5) * 4);
        for (let i = 0, j = 0; i + 4 < segs.length; i += 5, j += 4) {
          flat[j] = segs[i];
          flat[j + 1] = segs[i + 1];
          flat[j + 2] = segs[i + 2];
          flat[j + 3] = segs[i + 3];
        }
        chunks.push(flat);
      } else if (world.available.has(key)) {
        try {
          const data = await fetchJSON(`data/cells/${key}.json`);
          chunks.push(segmentsOfCell(data, cx, cz));
        } catch { /* клетки может не быть в наборе */ }
      }
      done++;
      if (done % 3 === 0) onProgress(done / total);
    }
  }

  let path = null;
  let a = null;
  let b = null;
  let last = null;

  // дороги в данных обрезаны по клеткам, поэтому дырки на стыках лечим
  // прогрессивно растущим допуском сшивки
  for (const tolerance of [22, 60, 150]) {
    const graph = buildGraph(chunks, tolerance);
    if (!graph.nodes.size) { last = { error: 'пусто', nodes: 0 }; continue; }
    a = nearestNode(graph, from[0], from[1]);
    b = nearestNode(graph, to[0], to[1]);
    if (!a || !b) { last = { error: 'нет узлов', nodes: graph.nodes.size }; continue; }
    if (a.dist > 260 || b.dist > 260) {
      last = { error: 'далеко', a: Math.round(a.dist), b: Math.round(b.dist), nodes: graph.nodes.size };
      continue;
    }
    path = astar(graph, a.key, b.key);
    if (path) break;
    last = { error: 'нет связи', a: Math.round(a.dist), b: Math.round(b.dist), nodes: graph.nodes.size, tolerance };
  }

  if (!path) return last || { error: 'не найдено' };

  let length = 0;
  for (let i = 1; i < path.length; i++) {
    length += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  }
  return { path, length };
}

/** Линия маршрута в городе: плоская лента поверх дорог. */
export function makeRouteMesh(path) {
  const pts = [];
  for (const [x, z] of path) pts.push(x, z);
  const mb = new MeshBuilder();
  const color = new THREE.Color(0x33e0c6);
  stripInto(mb, pts, 1.6, 0.16, color);
  const geo = displaceToTerrain(mb.geometry(), 0.16);
  const mesh = new THREE.Mesh(geo, ROUTE_MAT);
  mesh.name = 'route';
  mesh.frustumCulled = false;
  return mesh;
}

export { CELL };
