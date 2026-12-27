import { clamp } from '../core/geo.js';

export class MapView {
  constructor(miniCanvas, bigCanvas, meta, image, districts, pois) {
    this.mini = miniCanvas;
    this.miniCtx = miniCanvas.getContext('2d');
    this.big = bigCanvas;
    this.bigCtx = bigCanvas.getContext('2d');
    this.meta = meta;
    this.map = meta.map;
    this.image = image;
    this.districts = districts || [];
    this.pois = pois || [];
    this.miniZoom = 2.7;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this._resizeMini();
    this.bigScale = 1;
    this.bigOx = 0;
    this.bigOy = 0;
  }

  /** Точка «я здесь» из геолокации: рисуем на обеих картах. */
  setMe(fix) {
    this.me = fix && isFinite(fix.x) ? fix : null;
  }

  _drawMe(ctx, mx, mz, scale, accuracy) {
    // круг точности и синяя точка, как в обычных картах
    const r = Math.max(9, (accuracy || 25) / scale);
    ctx.beginPath();
    ctx.arc(mx, mz, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(70, 160, 255, 0.18)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(120, 190, 255, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(mx, mz, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#4aa3ff';
    ctx.strokeStyle = '#eaf4ff';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
  }

  setRoute(path) {
    this.route = path && path.length > 1 ? path : null;
  }

  _strokeRoute(ctx, toScreen) {
    if (!this.route) return;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < this.route.length; i++) {
      const [x, y] = toScreen(this.route[i][0], this.route[i][1]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(6, 20, 22, 0.75)';
    ctx.lineWidth = 5.5;
    ctx.stroke();
    ctx.strokeStyle = '#33e0c6';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    const end = this.route[this.route.length - 1];
    const [ex, ey] = toScreen(end[0], end[1]);
    ctx.beginPath();
    ctx.arc(ex, ey, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = '#33e0c6';
    ctx.fill();
    ctx.restore();
  }

  _resizeMini() {
    const size = 220;
    this.mini.width = size * this.dpr;
    this.mini.height = size * this.dpr;
    this.miniCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.miniSize = size;
  }

  _imgPx(x, z) {
    return [(x - this.map.minX) / this.map.scale, (z - this.map.minZ) / this.map.scale];
  }

  drawMini(player) {
    const ctx = this.miniCtx;
    const size = this.miniSize;
    const c = size / 2;
    const zoom = this.miniZoom;
    const cropW = size / zoom;
    const cropH = size / zoom;
    const [ix, iz] = this._imgPx(player.pos.x, player.pos.z);

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, size, size);
    ctx.clip();
    ctx.fillStyle = '#0b1014';
    ctx.fillRect(0, 0, size, size);

    ctx.translate(c, c);
    ctx.rotate(player.yaw);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      this.image,
      ix - cropW / 2, iz - cropH / 2, cropW, cropH,
      -cropW / 2 * zoom, -cropH / 2 * zoom, cropW * zoom, cropH * zoom,
    );

    this._strokeRoute(ctx, (x, z) => [
      (x - player.pos.x) / this.map.scale * zoom,
      (z - player.pos.z) / this.map.scale * zoom,
    ]);

    // ориентиры
    for (const p of this.pois) {
      const dx = (p.x - player.pos.x) / this.map.scale * zoom;
      const dz = (p.z - player.pos.z) / this.map.scale * zoom;
      if (Math.abs(dx) > c + 6 || Math.abs(dz) > c + 6) continue;
      const kind = this.meta.poiKinds[p.k];
      if (kind === 'church' || kind === 'theatre' || kind === 'museum' || kind === 'stadium'
        || kind === 'tower' || kind === 'rock' || kind === 'attraction' || kind === 'viewpoint') {
        ctx.beginPath();
        ctx.arc(dx, dz, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = kind === 'church' ? '#f4d79a' : '#f2c078';
        ctx.fill();
      }
    }
    ctx.restore();

    // игрок
    ctx.save();
    ctx.translate(c, c);
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fillStyle = '#7fd4c1';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 4;
    ctx.fill();
    ctx.restore();

    if (this.me) {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(player.yaw);
      this._drawMe(
        ctx,
        (this.me.x - player.pos.x) / this.map.scale * zoom,
        (this.me.z - player.pos.z) / this.map.scale * zoom,
        this.map.scale / zoom,
        this.me.accuracy,
      );
      ctx.restore();
    }

    // рамка-виньетка
    const grad = ctx.createRadialGradient(c, c, size * 0.32, c, c, size * 0.72);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  resizeBig() {
    const dpr = this.dpr;
    const w = this.big.clientWidth;
    const h = this.big.clientHeight;
    this.big.width = Math.max(1, Math.floor(w * dpr));
    this.big.height = Math.max(1, Math.floor(h * dpr));
    this.bigCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pad = 26;
    const s = Math.min((w - pad * 2) / this.map.w, (h - pad * 2) / this.map.h);
    this.bigScale = s;
    this.bigOx = (w - this.map.w * s) / 2;
    this.bigOy = (h - this.map.h * s) / 2;
    this.bigW = w;
    this.bigH = h;
  }

  drawBig(player) {
    if (!this.bigW) this.resizeBig();
    const ctx = this.bigCtx;
    const { bigW: w, bigH: h, bigScale: s, bigOx: ox, bigOy: oy } = this;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#070b0e';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.image, ox, oy, this.map.w * s, this.map.h * s);

    const toScreen = (x, z) => [
      ox + (x - this.map.minX) / this.map.scale * s,
      oy + (z - this.map.minZ) / this.map.scale * s,
    ];

    this._strokeRoute(ctx, toScreen);

    // районы
    const fs = clamp(h / 620, 0.72, 1);
    const placed = [];
    const hasRoom = (x, y, r) => placed.every(([px, py, pr]) => Math.hypot(px - x, py - y) > r + pr);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const d of this.districts) {
      if (d.k !== 'suburb' && d.k !== 'city' && d.k !== 'borough') continue;
      if (!/район|Красноярск|Академ|Солнечный|Северный|Взлётка|Покровка|Студгородок/i.test(d.n)) continue;
      const [sx, sy] = toScreen(d.x, d.z);
      if (!hasRoom(sx, sy, 26 * fs)) continue;
      placed.push([sx, sy, 26 * fs]);
      ctx.font = `600 ${Math.round(13 * fs)}px system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(232, 238, 243, 0.82)';
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 6;
      ctx.fillText(d.n.toUpperCase(), sx, sy);
    }

    // ориентиры
    for (const p of this.pois) {
      const kind = this.meta.poiKinds[p.k];
      if (!['church', 'theatre', 'museum', 'stadium', 'tower', 'rock', 'attraction', 'viewpoint', 'mall', 'station', 'university', 'townhall'].includes(kind)) continue;
      const [sx, sy] = toScreen(p.x, p.z);
      ctx.beginPath();
      ctx.arc(sx, sy, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = kind === 'church' ? '#f4d79a' : '#f2c078';
      ctx.fill();
    }

    // метки крупных ориентиров
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 5;
    ctx.font = `500 ${Math.round(11 * fs)}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(200, 215, 225, 0.85)';
    let shown = 0;
    for (const p of this.pois) {
      if (shown > 26) break;
      const kind = this.meta.poiKinds[p.k];
      if (!['church', 'theatre', 'museum', 'stadium', 'rock', 'tower'].includes(kind)) continue;
      const [sx, sy] = toScreen(p.x, p.z);
      if (sx < 20 || sy < 20 || sx > w - 20 || sy > h - 20) continue;
      if (!hasRoom(sx, sy - 9, 20 * fs)) continue;
      placed.push([sx, sy - 9, 20 * fs]);
      ctx.fillText(p.n, sx, sy - 9);
      shown++;
    }
    ctx.shadowBlur = 0;

    // игрок
    const [px, py] = toScreen(player.pos.x, player.pos.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-player.yaw + Math.PI);
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(7, 9);
    ctx.lineTo(0, 5);
    ctx.lineTo(-7, 9);
    ctx.closePath();
    ctx.fillStyle = '#7fd4c1';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 8;
    ctx.fill();
    ctx.restore();

    if (this.me) {
      const [mx, my] = toScreen(this.me.x, this.me.z);
      this._drawMe(ctx, mx, my, this.map.scale / s, this.me.accuracy);
    }

    // масштабная линейка
    const metersPerPx = this.map.scale / s;
    const barMeters = 2000;
    const barPx = barMeters / metersPerPx;
    ctx.strokeStyle = 'rgba(230, 240, 245, 0.7)';
    ctx.lineWidth = 2;
    const bx = 30;
    const by = h - 40;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + barPx, by);
    ctx.moveTo(bx, by - 5);
    ctx.lineTo(bx, by + 5);
    ctx.moveTo(bx + barPx, by - 5);
    ctx.lineTo(bx + barPx, by + 5);
    ctx.stroke();
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(230, 240, 245, 0.8)';
    ctx.textAlign = 'left';
    ctx.fillText('2 км', bx + barPx + 8, by + 4);
  }

  screenToWorld(clientX, clientY) {
    if (!this.bigW) this.resizeBig();
    const rect = this.big.getBoundingClientRect();
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    const mx = (lx - this.bigOx) / this.bigScale;
    const mz = (ly - this.bigOy) / this.bigScale;
    if (mx < 0 || mz < 0 || mx > this.map.w || mz > this.map.h) return null;
    return [this.map.minX + mx * this.map.scale, this.map.minZ + mz * this.map.scale];
  }
}

export { clamp };
