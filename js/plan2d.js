// Éditeur de plan 2D (façon Sweet Home 3D) — unités : mètres, axe Y vers le bas (vue de dessus)
import { uid, blobURL } from './db.js';
import { DAMAGE, dist, projectOnSegment, pointInPolygon, polygonArea, centroid, fmtM, fmtM2 } from './model.js';
import { prompt } from './ui.js';
import { pinColor as pinColorPlan } from './view3d.js';

const SNAP_PX = 12;

export class Plan2D {
  constructor(canvas, app) {
    this.c = canvas; this.ctx = canvas.getContext('2d'); this.app = app;
    this.view = { ox: 200, oy: 150, scale: 60 };
    this.tool = 'select';
    this.draft = null;     // tracé en cours
    this.mouse = { x: 0, y: 0, wx: 0, wy: 0 };
    this.drag = null;
    this.typed = '';
    this.bgImg = null; this.bgId = null;
    this._bind();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
  }
  get p() { return this.app.p; }

  resize() {
    const r = this.c.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.c.width = Math.max(1, r.width * dpr); this.c.height = Math.max(1, r.height * dpr);
    this.dpr = dpr; this.w = r.width; this.h = r.height;
    this.draw();
  }
  toW(sx, sy) { return { x: (sx - this.view.ox) / this.view.scale, y: (sy - this.view.oy) / this.view.scale }; }
  toS(p) { return { x: this.view.ox + p.x * this.view.scale, y: this.view.oy + p.y * this.view.scale }; }

  fit() {
    const pts = [];
    this.p.walls.forEach(w => pts.push(w.a, w.b));
    this.p.rooms.forEach(r => pts.push(...r.points));
    this.p.volumes.forEach(v => pts.push({ x: v.x, y: v.y }));
    this.p.photoPoints.forEach(v => pts.push(v));
    if (!pts.length) { this.view = { ox: this.w / 2 - 5 * 50, oy: this.h / 2 - 4 * 50, scale: 50 }; this.draw(); return; }
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const s = Math.min((this.w - 120) / Math.max(1, maxX - minX), (this.h - 120) / Math.max(1, maxY - minY));
    this.view.scale = Math.max(8, Math.min(250, s));
    this.view.ox = this.w / 2 - (minX + maxX) / 2 * this.view.scale;
    this.view.oy = this.h / 2 - (minY + maxY) / 2 * this.view.scale;
    this.draw();
  }

  setTool(t) {
    this.tool = t; this.draft = null; this.typed = '';
    this.c.style.cursor = t === 'select' ? 'default' : 'crosshair';
    const hints = {
      select: 'Cliquer pour sélectionner, glisser pour déplacer. Glisser dans le vide = se déplacer. Molette = zoom. Suppr = effacer.',
      wall: 'Cliquer pour poser chaque angle. Tapez une longueur (ex. 3.45) puis Entrée. Maj = angles droits. Double-clic ou Échap pour finir.',
      room: 'Cliquer les angles de la pièce, revenir au premier point (ou double-clic) pour fermer. Les murs sont créés automatiquement.',
      door: 'Cliquer sur un mur pour poser une porte.',
      window: 'Cliquer sur un mur pour poser une fenêtre.',
      volume: 'Glisser pour dessiner un volume libre (meuble, objet, bloc). Il se règle ensuite en 3D.',
      photo: 'Cliquer pour placer un point de prise de vue 360° (P1, P2…). La photo peut être associée plus tard.',
      label: 'Cliquer pour poser une étiquette de texte.',
      dim: 'Cliquer deux points pour poser une cote.',
      landmark: 'Cliquer pour poser un repère de calage (angle de porte, pied de poteau, prise…), à retrouver ensuite sur les photos 360°.',
      calib: 'Glisser le calque pour le déplacer. Cliquer deux points d\'une distance connue pour mettre le calque à l\'échelle.',
    };
    this.app.hint(hints[t] || '');
    this.draw();
  }

  // ---------------------------------------------------------------- Accrochage
  snap(w, { from = null, ortho = false } = {}) {
    const tol = SNAP_PX / this.view.scale;
    let best = null, bd = tol;
    const consider = (pt) => { const d = dist(w, pt); if (d < bd) { bd = d; best = { x: pt.x, y: pt.y, snapped: true }; } };
    this.p.walls.forEach(wl => { consider(wl.a); consider(wl.b); });
    this.p.rooms.forEach(r => r.points.forEach(consider));
    if (this.draft?.pts) this.draft.pts.slice(0, -1).forEach(consider);
    if (best) return best;
    let p = { ...w };
    if (from) {
      const dx = p.x - from.x, dy = p.y - from.y, L = Math.hypot(dx, dy);
      let a = Math.atan2(dy, dx);
      const step = ortho ? Math.PI / 2 : Math.PI / 4;
      const snapA = Math.round(a / step) * step;
      if (ortho || Math.abs(snapA - a) < 0.07) {
        a = snapA;
        const g = this.p.settings.grid;
        const Ls = Math.round(L / g) * g;
        return { x: from.x + Math.cos(a) * Ls, y: from.y + Math.sin(a) * Ls };
      }
    }
    const g = this.p.settings.grid;
    return { x: Math.round(p.x / g) * g, y: Math.round(p.y / g) * g };
  }

  // ---------------------------------------------------------------- Sélection
  hit(w) {
    const tol = 8 / this.view.scale;
    const p = this.p;
    const sel = this.app.sel;
    // poignées de l'objet sélectionné
    if (sel) {
      const o = this.app.getSel();
      if (sel.type === 'wall' && o) {
        if (dist(w, o.a) < tol * 1.3) return { type: 'wall', id: o.id, handle: 'a' };
        if (dist(w, o.b) < tol * 1.3) return { type: 'wall', id: o.id, handle: 'b' };
      }
      if (sel.type === 'room' && o) {
        const i = o.points.findIndex(q => dist(w, q) < tol * 1.3);
        if (i >= 0) return { type: 'room', id: o.id, handle: i };
      }
      if (sel.type === 'photo' && o) {
        const tip = { x: o.x + Math.cos(o.yaw) * 30 / this.view.scale, y: o.y + Math.sin(o.yaw) * 30 / this.view.scale };
        if (dist(w, tip) < tol * 1.5) return { type: 'photo', id: o.id, handle: 'yaw' };
      }
      if (sel.type === 'label' && o?.kind === 'dim') {
        if (dist(w, o.a) < tol * 1.3) return { type: 'label', id: o.id, handle: 'a' };
        if (dist(w, o.b) < tol * 1.3) return { type: 'label', id: o.id, handle: 'b' };
      }
    }
    for (const pp of p.photoPoints) if (dist(w, pp) < 12 / this.view.scale) return { type: 'photo', id: pp.id };
    for (const l of p.landmarks || []) if (dist(w, l) < 9 / this.view.scale) return { type: 'landmark', id: l.id };
    for (const pin of p.pins3d || []) if (dist(w, pin.pos) < 9 / this.view.scale) return { type: 'pin3d', id: pin.id };
    for (const l of p.labels) {
      if (l.kind === 'dim') { if (projectOnSegment(w, l.a, l.b).d < tol) return { type: 'label', id: l.id }; }
      else if (Math.abs(w.x - l.x) < (l.text.length * 4 + 6) / this.view.scale && Math.abs(w.y - l.y) < 9 / this.view.scale) return { type: 'label', id: l.id };
    }
    for (const o of p.openings) {
      const wl = p.walls.find(x => x.id === o.wallId); if (!wl) continue;
      const c = { x: wl.a.x + (wl.b.x - wl.a.x) * o.t, y: wl.a.y + (wl.b.y - wl.a.y) * o.t };
      if (dist(w, c) < Math.max(o.width / 2, tol)) return { type: 'opening', id: o.id };
    }
    for (let i = p.volumes.length - 1; i >= 0; i--) {
      const v = p.volumes[i];
      const r = -v.rot * Math.PI / 180;
      const dx = w.x - v.x, dy = w.y - v.y;
      const lx = dx * Math.cos(r) - dy * Math.sin(r), ly = dx * Math.sin(r) + dy * Math.cos(r);
      if (v.kind === 'cyl' ? Math.hypot(lx, ly) < v.w / 2 : (Math.abs(lx) < v.w / 2 && Math.abs(ly) < v.d / 2)) return { type: 'volume', id: v.id };
    }
    for (const wl of p.walls) if (projectOnSegment(w, wl.a, wl.b).d < wl.thickness / 2 + tol * 0.5) return { type: 'wall', id: wl.id };
    for (let i = p.rooms.length - 1; i >= 0; i--) if (pointInPolygon(w, p.rooms[i].points)) return { type: 'room', id: p.rooms[i].id };
    return null;
  }

  // ---------------------------------------------------------------- Événements
  _bind() {
    const c = this.c;
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const k = Math.exp(-e.deltaY * 0.0015);
      const r = c.getBoundingClientRect();
      const sx = e.clientX - r.left, sy = e.clientY - r.top;
      const ns = Math.max(4, Math.min(600, this.view.scale * k));
      this.view.ox = sx - (sx - this.view.ox) * ns / this.view.scale;
      this.view.oy = sy - (sy - this.view.oy) * ns / this.view.scale;
      this.view.scale = ns; this.draw();
    }, { passive: false });
    c.addEventListener('pointerdown', e => this.down(e));
    c.addEventListener('pointermove', e => this.move(e));
    c.addEventListener('pointerup', e => this.up(e));
    c.addEventListener('dblclick', e => this.dbl(e));
    window.addEventListener('keydown', e => this.key(e));
  }
  _pos(e) {
    const r = this.c.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    return { sx, sy, ...this.toW(sx, sy) };
  }

  down(e) {
    this.c.setPointerCapture(e.pointerId);
    const m = this._pos(e);
    if (e.button === 1 || e.button === 2) { this.drag = { kind: 'pan', sx: m.sx, sy: m.sy, ox: this.view.ox, oy: this.view.oy }; return; }
    const p = this.p, s = p.settings;
    switch (this.tool) {
      case 'select': {
        const h = this.hit(m);
        if (!h) { this.app.select(null); this.drag = { kind: 'pan', sx: m.sx, sy: m.sy, ox: this.view.ox, oy: this.view.oy }; return; }
        if (h.type === 'pin3d') { const pin = p.pins3d.find(x => x.id === h.id); this.app.editPin(null, pin); return; }
        this.app.select(h.type, h.id);
        this.app.commit();
        this.drag = { kind: 'obj', h, start: m, orig: JSON.parse(JSON.stringify(this.app.getSel())), moved: false };
        if (h.type === 'wall' && (h.handle === 'a' || h.handle === 'b')) {
          // déplacer aussi les extrémités jointes
          const o = this.app.getSel(); const pt = { ...o[h.handle] };
          this.drag.joined = [];
          p.walls.forEach(w2 => ['a', 'b'].forEach(k => { if (w2 !== o && dist(w2[k], pt) < 1e-3) this.drag.joined.push([w2, k]); }));
        }
        return;
      }
      case 'wall':
      case 'room': {
        const prev = this.draft?.pts?.at(-1) || null;
        const pt = this.snap(m, { from: prev, ortho: e.shiftKey });
        if (!this.draft) { this.draft = { kind: this.tool, pts: [pt, { ...pt }] }; }
        else {
          const first = this.draft.pts[0];
          if (this.tool === 'room' && this.draft.pts.length > 3 && dist(pt, first) < SNAP_PX / this.view.scale) { this.finishDraft(true); return; }
          this.draft.pts[this.draft.pts.length - 1] = pt;
          this.draft.pts.push({ ...pt });
        }
        this.typed = '';
        this.draw(); return;
      }
      case 'door': case 'window': {
        let best = null;
        p.walls.forEach(wl => { const r = projectOnSegment(m, wl.a, wl.b); if (r.d < wl.thickness / 2 + 0.3 && (!best || r.d < best.d)) best = { ...r, wl }; });
        if (!best) { this.app.hint('Cliquez sur un mur.'); return; }
        this.app.commit();
        const o = this.tool === 'door'
          ? { id: uid('o'), type: 'door', wallId: best.wl.id, t: best.t, width: 0.83, height: 2.04, sill: 0, open: 'gauche' }
          : { id: uid('o'), type: 'window', wallId: best.wl.id, t: best.t, width: 1.2, height: 1.15, sill: 0.95 };
        p.openings.push(o);
        this.app.select('opening', o.id); this.app.changed();
        return;
      }
      case 'volume': {
        const pt = this.snap(m);
        this.draft = { kind: 'volume', a: pt, b: { ...pt } }; return;
      }
      case 'photo': {
        this.app.commit();
        const num = (Math.max(0, ...p.photoPoints.map(x => x.num)) + 1);
        const pp = { id: uid('pp'), num, name: 'P' + num, x: m.x, y: m.y, camHeight: s.camHeight, yaw: 0, photoBlobId: null, pins: [] };
        p.photoPoints.push(pp);
        this.app.select('photo', pp.id); this.app.changed();
        this.setTool('select');
        return;
      }
      case 'landmark': {
        const pt = this.snap(m);
        prompt('Repère de calage', [
          { key: 'n', label: 'Nom', value: 'R' + ((p.landmarks?.length || 0) + 1) },
          { key: 'z', label: 'Hauteur au-dessus du sol (m)', type: 'number', value: 0, hint: '0 = au sol. Ex. : haut d\'un chambranle de porte ≈ 2,04 m.' }]).then(r => {
          if (!r) return;
          this.app.commit();
          const l = { id: uid('lm'), name: r.n || 'R', x: pt.x, y: pt.y, z: r.z || 0 };
          (p.landmarks ||= []).push(l); this.app.select('landmark', l.id); this.app.changed();
        });
        return;
      }
      case 'label': {
        prompt('Étiquette', [{ key: 't', label: 'Texte', value: '' }]).then(r => {
          if (!r?.t) return;
          this.app.commit();
          const l = { id: uid('l'), kind: 'text', x: m.x, y: m.y, text: r.t, size: 13 };
          p.labels.push(l); this.app.select('label', l.id); this.app.changed();
        });
        return;
      }
      case 'dim': {
        const pt = this.snap(m);
        if (!this.draft) this.draft = { kind: 'dim', a: pt, b: { ...pt } };
        else {
          this.app.commit();
          const l = { id: uid('l'), kind: 'dim', a: this.draft.a, b: pt, offset: 0.3 };
          p.labels.push(l); this.draft = null; this.app.select('label', l.id); this.app.changed();
        }
        return;
      }
      case 'calib': {
        if (!p.background) return;
        if (e.altKey || this.draft) {
          if (!this.draft) this.draft = { kind: 'calib', a: { x: m.x, y: m.y }, b: { x: m.x, y: m.y } };
          else {
            const a = this.draft.a, b = { x: m.x, y: m.y };
            this.draft = null;
            const d = dist(a, b);
            prompt('Mise à l\'échelle du calque', [{ key: 'd', label: 'Distance réelle entre les 2 points (m)', type: 'number', value: d.toFixed(2) }]).then(r => {
              if (!r || !(r.d > 0)) return;
              this.app.commit();
              const k = r.d / d, bg = p.background;
              // mise à l'échelle autour du point a
              bg.x = a.x + (bg.x - a.x) * k; bg.y = a.y + (bg.y - a.y) * k; bg.scale *= k;
              this.app.changed();
            });
          }
          this.draw(); return;
        }
        this.app.commit();
        this.drag = { kind: 'bg', start: m, ox: p.background.x, oy: p.background.y };
        return;
      }
    }
  }

  move(e) {
    const m = this._pos(e);
    this.mouse = m;
    const d = this.drag;
    if (d?.kind === 'pan') { this.view.ox = d.ox + m.sx - d.sx; this.view.oy = d.oy + m.sy - d.sy; this.draw(); return; }
    if (d?.kind === 'bg') { this.p.background.x = d.ox + m.x - d.start.x; this.p.background.y = d.oy + m.y - d.start.y; this.draw(); return; }
    if (d?.kind === 'obj') { this.dragObj(m, e); return; }
    if (this.draft) {
      if (this.draft.pts) {
        const prev = this.draft.pts[this.draft.pts.length - 2];
        this.draft.pts[this.draft.pts.length - 1] = this.snap(m, { from: prev, ortho: e.shiftKey });
      } else if (this.draft.kind === 'volume' || this.draft.kind === 'dim') this.draft.b = this.snap(m);
      else if (this.draft.kind === 'calib') this.draft.b = { x: m.x, y: m.y };
      this.draw();
    }
    if (this.tool === 'select' && !d) {
      const h = this.hit(m);
      this.c.style.cursor = h ? (h.handle != null ? 'grab' : 'move') : 'default';
    }
    this.updateInfo();
  }

  dragObj(m, e) {
    const d = this.drag, h = d.h, o = this.app.getSel(); if (!o) return;
    let dx = m.x - d.start.x, dy = m.y - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) * this.view.scale < 3) return;
    d.moved = true;
    const g = this.p.settings.grid;
    const sn = v => Math.round(v / g) * g;
    if (h.type === 'wall') {
      if (h.handle === 'a' || h.handle === 'b') {
        const other = h.handle === 'a' ? o.b : o.a;
        const pt = this.snap(m, { from: other, ortho: e.shiftKey });
        o[h.handle] = pt; d.joined.forEach(([w2, k]) => w2[k] = { ...pt });
      } else {
        dx = sn(dx); dy = sn(dy);
        o.a = { x: d.orig.a.x + dx, y: d.orig.a.y + dy }; o.b = { x: d.orig.b.x + dx, y: d.orig.b.y + dy };
      }
    } else if (h.type === 'room') {
      if (typeof h.handle === 'number') o.points[h.handle] = this.snap(m);
      else { dx = sn(dx); dy = sn(dy); o.points = d.orig.points.map(q => ({ x: q.x + dx, y: q.y + dy })); }
    } else if (h.type === 'volume') { o.x = sn(d.orig.x + dx); o.y = sn(d.orig.y + dy); }
    else if (h.type === 'photo') {
      if (h.handle === 'yaw') { o.yaw = Math.atan2(m.y - o.y, m.x - o.x); if (e.shiftKey) o.yaw = Math.round(o.yaw / (Math.PI / 12)) * Math.PI / 12; }
      else { o.x = d.orig.x + dx; o.y = d.orig.y + dy; }
    } else if (h.type === 'landmark') { o.x = d.orig.x + dx; o.y = d.orig.y + dy;
    } else if (h.type === 'label') {
      if (o.kind === 'dim') {
        if (h.handle === 'a' || h.handle === 'b') o[h.handle] = this.snap(m);
        else { o.a = { x: d.orig.a.x + dx, y: d.orig.a.y + dy }; o.b = { x: d.orig.b.x + dx, y: d.orig.b.y + dy }; }
      } else { o.x = d.orig.x + dx; o.y = d.orig.y + dy; }
    } else if (h.type === 'opening') {
      const wl = this.p.walls.find(x => x.id === o.wallId);
      if (wl) o.t = projectOnSegment(m, wl.a, wl.b).t;
    }
    this.draw();
  }

  up(e) {
    const d = this.drag; this.drag = null;
    if (d?.kind === 'obj') { if (d.moved) this.app.changed(); else this.app.dropCommit(); }
    if (d?.kind === 'bg') this.app.changed();
    if (this.draft?.kind === 'volume') {
      const { a, b } = this.draft; this.draft = null;
      const w = Math.abs(b.x - a.x), dd = Math.abs(b.y - a.y);
      if (w < 0.05 || dd < 0.05) { this.draw(); return; }
      this.app.commit();
      const n = this.p.volumes.length + 1;
      const v = { id: uid('v'), name: 'Volume ' + n, kind: 'box', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, elev: 0, w, d: dd, h: 0.9, rot: 0, color: '#8C7B6B', opacity: 1, damage: 0 };
      this.p.volumes.push(v); this.app.select('volume', v.id); this.app.changed();
    }
  }

  dbl() { if (this.draft?.pts) { this.draft.pts.pop(); this.finishDraft(this.tool === 'room'); } }

  key(e) {
    if (!this.app.isActive('plan')) return;
    if (e.target.closest('input,textarea,select,[contenteditable]')) return;
    if (this.draft?.pts && (/^[0-9.,]$/.test(e.key) || e.key === 'Backspace')) {
      this.typed = e.key === 'Backspace' ? this.typed.slice(0, -1) : this.typed + e.key.replace(',', '.');
      this.updateInfo(); e.preventDefault(); return;
    }
    if (e.key === 'Enter' && this.draft?.pts) {
      const L = parseFloat(this.typed);
      if (L > 0) {
        const pts = this.draft.pts, a = pts[pts.length - 2], b = pts[pts.length - 1];
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const np = { x: a.x + Math.cos(ang) * L, y: a.y + Math.sin(ang) * L };
        pts[pts.length - 1] = np; pts.push({ ...np }); this.typed = ''; this.draw(); this.updateInfo();
      } else { this.draft.pts.pop(); this.finishDraft(this.tool === 'room'); }
      e.preventDefault(); return;
    }
    if (e.key === 'Escape') {
      if (this.draft?.pts) { this.draft.pts.pop(); this.finishDraft(false); }
      else { this.draft = null; this.setTool('select'); }
      this.draw();
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.app.sel) { this.app.deleteSel(); e.preventDefault(); }
  }

  finishDraft(close) {
    const d = this.draft; this.draft = null; this.typed = '';
    if (!d?.pts) return;
    // dédoublonnage
    const pts = d.pts.filter((q, i) => i === 0 || dist(q, d.pts[i - 1]) > 1e-3);
    if (close && pts.length > 2 && dist(pts[0], pts.at(-1)) < 1e-3) pts.pop();
    const p = this.p, s = p.settings;
    if (pts.length < 2) { this.draw(); return; }
    this.app.commit();
    const mkWalls = (list, closed) => {
      const n = closed ? list.length : list.length - 1;
      for (let i = 0; i < n; i++) {
        const a = list[i], b = list[(i + 1) % list.length];
        // éviter les doublons de murs existants
        if (p.walls.some(w => (dist(w.a, a) < 1e-3 && dist(w.b, b) < 1e-3) || (dist(w.a, b) < 1e-3 && dist(w.b, a) < 1e-3))) continue;
        p.walls.push({ id: uid('w'), a: { ...a }, b: { ...b }, thickness: s.wallThickness, height: s.wallHeight, damage: 0, color: '#F2EFE9' });
      }
    };
    if (d.kind === 'wall') mkWalls(pts, close);
    else if (d.kind === 'room' && pts.length >= 3) {
      const r = { id: uid('r'), name: 'Pièce ' + (p.rooms.length + 1), points: pts.map(q => ({ ...q })), damage: 0, floor: '#D8CBB5' };
      p.rooms.push(r);
      if (s.createWallsWithRoom) mkWalls(pts, true);
      this.app.select('room', r.id);
    }
    this.app.changed();
    this.draw();
  }

  updateInfo() {
    const info = document.getElementById('planInfo');
    const m = this.mouse;
    let t = `x ${m.x?.toFixed(2)}  y ${m.y?.toFixed(2)}`;
    if (this.draft?.pts?.length >= 2) {
      const pts = this.draft.pts, a = pts.at(-2), b = pts.at(-1);
      t += `  |  segment ${fmtM(dist(a, b))}`;
      if (this.typed) t += `  →  saisie : ${this.typed} m (Entrée)`;
    }
    if (this.draft?.kind === 'volume') t += `  |  ${fmtM(Math.abs(this.draft.b.x - this.draft.a.x))} × ${fmtM(Math.abs(this.draft.b.y - this.draft.a.y))}`;
    if (this.draft?.kind === 'dim' || this.draft?.kind === 'calib') t += `  |  ${fmtM(dist(this.draft.a, this.draft.b))}`;
    info.textContent = t;
  }

  // ---------------------------------------------------------------- Dessin
  async loadBg() {
    const bg = this.p.background;
    if (!bg?.blobId) { this.bgImg = null; this.bgId = null; return; }
    if (this.bgId === bg.blobId) return;
    const url = await blobURL(bg.blobId);
    const img = new Image(); img.src = url; await img.decode().catch(() => {});
    this.bgImg = img; this.bgId = bg.blobId; this.draw();
  }

  draw(opts = {}) {
    const { ctx, dpr } = this; if (!dpr) return;
    const p = this.p; if (!p) return;
    const S = this.view.scale;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = opts.export ? '#fff' : '#FBFBFD'; ctx.fillRect(0, 0, this.w, this.h);
    const sel = opts.export ? null : this.app.sel;

    // calque photo / plan de fond
    const bg = p.background;
    if (bg?.visible !== false && this.bgImg && bg?.blobId === this.bgId) {
      ctx.save(); ctx.globalAlpha = bg.opacity ?? 0.5;
      const o = this.toS(bg);
      ctx.translate(o.x, o.y); ctx.rotate((bg.rot || 0) * Math.PI / 180);
      ctx.drawImage(this.bgImg, 0, 0, this.bgImg.naturalWidth * bg.scale * S, this.bgImg.naturalHeight * bg.scale * S);
      ctx.restore();
    }
    // grille
    if (!opts.export || opts.grid) this.drawGrid();

    // pièces
    for (const r of p.rooms) {
      ctx.beginPath(); r.points.forEach((q, i) => { const s = this.toS(q); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); }); ctx.closePath();
      ctx.fillStyle = r.damage ? DAMAGE[r.damage].color + 'AA' : (r.floor || '#D8CBB5') + '66';
      ctx.fill();
      if (sel?.type === 'room' && sel.id === r.id) { ctx.strokeStyle = '#CE0019'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.stroke(); ctx.setLineDash([]); }
      const c = this.toS(centroid(r.points));
      ctx.textAlign = 'center'; ctx.fillStyle = '#021F5F'; ctx.font = '700 13px "Nunito Sans", sans-serif';
      ctx.fillText(r.name, c.x, c.y);
      ctx.font = '11px "Nunito Sans", sans-serif'; ctx.fillStyle = '#4A4D63';
      ctx.fillText(fmtM2(Math.abs(polygonArea(r.points))), c.x, c.y + 14);
    }
    // volumes
    for (const v of p.volumes) {
      const c = this.toS(v);
      ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(v.rot * Math.PI / 180);
      ctx.fillStyle = (v.damage ? DAMAGE[v.damage].color : v.color) + 'CC';
      ctx.strokeStyle = '#131226'; ctx.lineWidth = 1;
      ctx.beginPath();
      if (v.kind === 'cyl') ctx.ellipse(0, 0, v.w / 2 * S, v.w / 2 * S, 0, 0, Math.PI * 2);
      else ctx.rect(-v.w / 2 * S, -v.d / 2 * S, v.w * S, v.d * S);
      ctx.fill(); ctx.stroke();
      if (sel?.type === 'volume' && sel.id === v.id) { ctx.strokeStyle = '#CE0019'; ctx.lineWidth = 2.5; ctx.stroke(); }
      ctx.restore();
      if (S * Math.min(v.w, v.d) > 30) { ctx.fillStyle = '#fff'; ctx.font = '600 11px "Nunito Sans", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(v.name, c.x, c.y + 4); }
    }
    // murs
    ctx.lineCap = 'square';
    for (const w of p.walls) {
      const a = this.toS(w.a), b = this.toS(w.b);
      ctx.strokeStyle = w.damage ? DAMAGE[w.damage].color : '#2E3142';
      ctx.lineWidth = Math.max(2, w.thickness * S);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.lineCap = 'butt';
    for (const w of p.walls) {
      if (sel?.type === 'wall' && sel.id === w.id) {
        const a = this.toS(w.a), b = this.toS(w.b);
        ctx.strokeStyle = '#CE0019'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        this.handle(a); this.handle(b);
        this.dimText(w.a, w.b, fmtM(dist(w.a, w.b)), 16 + w.thickness * S / 2);
      }
    }
    // ouvertures
    for (const o of p.openings) {
      const w = p.walls.find(x => x.id === o.wallId); if (!w) continue;
      const L = dist(w.a, w.b), ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L;
      const c = { x: w.a.x + ux * L * o.t, y: w.a.y + uy * L * o.t };
      const p1 = this.toS({ x: c.x - ux * o.width / 2, y: c.y - uy * o.width / 2 });
      const p2 = this.toS({ x: c.x + ux * o.width / 2, y: c.y + uy * o.width / 2 });
      ctx.strokeStyle = '#FBFBFD'; ctx.lineWidth = Math.max(2, w.thickness * S) + 1;
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
      const isSel = sel?.type === 'opening' && sel.id === o.id;
      ctx.strokeStyle = isSel ? '#CE0019' : '#021F5F'; ctx.lineWidth = isSel ? 2 : 1.3;
      const nx = -uy, ny = ux, T = w.thickness * S / 2;
      if (o.type === 'window') {
        [-T, 0, T].forEach(off => { ctx.beginPath(); ctx.moveTo(p1.x + nx * off, p1.y + ny * off); ctx.lineTo(p2.x + nx * off, p2.y + ny * off); ctx.stroke(); });
      } else {
        const side = o.open === 'droite' ? -1 : 1;
        const hinge = side > 0 ? p1 : p2, other = side > 0 ? p2 : p1;
        const r = o.width * S, a0 = Math.atan2(other.y - hinge.y, other.x - hinge.x);
        const leaf = { x: hinge.x + nx * r * side, y: hinge.y + ny * r * side };
        ctx.beginPath(); ctx.moveTo(hinge.x, hinge.y); ctx.lineTo(leaf.x, leaf.y); ctx.stroke();
        const a1 = Math.atan2(leaf.y - hinge.y, leaf.x - hinge.x);
        let diff = a1 - a0; while (diff > Math.PI) diff -= 2 * Math.PI; while (diff < -Math.PI) diff += 2 * Math.PI;
        ctx.beginPath(); ctx.setLineDash([3, 3]); ctx.arc(hinge.x, hinge.y, r, a0, a1, diff < 0); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    // étiquettes & cotes
    for (const l of p.labels) {
      const isSel = sel?.type === 'label' && sel.id === l.id;
      if (l.kind === 'dim') { this.dimLine(l, isSel); continue; }
      const s = this.toS(l);
      ctx.font = `700 ${l.size || 13}px "Nunito Sans", sans-serif`; ctx.textAlign = 'center';
      const tw = ctx.measureText(l.text).width;
      ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(s.x - tw / 2 - 4, s.y - 11, tw + 8, 17);
      if (isSel) { ctx.strokeStyle = '#CE0019'; ctx.strokeRect(s.x - tw / 2 - 4, s.y - 11, tw + 8, 17); }
      ctx.fillStyle = l.color || '#CE0019'; ctx.fillText(l.text, s.x, s.y + 2);
    }
    // repères de calage
    for (const l of p.landmarks || []) {
      const sl = this.toS(l), isSel = sel?.type === 'landmark' && sel.id === l.id;
      ctx.fillStyle = '#E6A200'; ctx.strokeStyle = isSel ? '#CE0019' : '#fff'; ctx.lineWidth = isSel ? 3 : 2;
      ctx.beginPath(); ctx.moveTo(sl.x, sl.y - 8); ctx.lineTo(sl.x + 8, sl.y); ctx.lineTo(sl.x, sl.y + 8); ctx.lineTo(sl.x - 8, sl.y); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#7A5500'; ctx.font = '800 11px "Nunito Sans", sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(l.name + (l.z ? ` (${l.z} m)` : ''), sl.x + 11, sl.y + 4);
    }
    // indices posés sur la maquette 3D
    for (const pin of p.pins3d || []) {
      const sp = this.toS(pin.pos);
      ctx.fillStyle = pinColorPlan(pin); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.rect(sp.x - 8, sp.y - 8, 16, 16); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '800 10px "Nunito Sans", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(pin.num, sp.x, sp.y + 3.5);
    }
    // points de vue 360
    for (const pp of p.photoPoints) {
      const s = this.toS(pp);
      const isSel = sel?.type === 'photo' && sel.id === pp.id;
      // cône de visée (centre de la photo)
      ctx.fillStyle = 'rgba(206,0,25,.18)';
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.arc(s.x, s.y, 34, pp.yaw - 0.45, pp.yaw + 0.45); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#CE0019'; ctx.lineWidth = 2;
      const tip = { x: s.x + Math.cos(pp.yaw) * 30, y: s.y + Math.sin(pp.yaw) * 30 };
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
      if (isSel) this.handle(tip, '#CE0019');
      ctx.beginPath(); ctx.arc(s.x, s.y, 11, 0, Math.PI * 2);
      ctx.fillStyle = pp.photoBlobId ? '#021F5F' : '#868AA0'; ctx.fill();
      ctx.lineWidth = isSel ? 3 : 2; ctx.strokeStyle = isSel ? '#CE0019' : '#fff'; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '800 10px "Nunito Sans", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(pp.name.length > 3 ? 'P' + pp.num : pp.name, s.x, s.y + 3.5);
      if (pp.pins?.length) { ctx.fillStyle = '#CE0019'; ctx.beginPath(); ctx.arc(s.x + 10, s.y - 10, 7, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '800 9px sans-serif'; ctx.fillText(pp.pins.length, s.x + 10, s.y - 7); }
    }
    // tracé en cours
    const d = this.draft;
    if (d?.pts) {
      ctx.strokeStyle = '#CE0019'; ctx.lineWidth = d.kind === 'wall' ? Math.max(2, p.settings.wallThickness * S) : 2;
      ctx.globalAlpha = .6; ctx.beginPath();
      d.pts.forEach((q, i) => { const s = this.toS(q); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
      ctx.stroke(); ctx.globalAlpha = 1;
      d.pts.forEach(q => this.handle(this.toS(q)));
      const a = d.pts.at(-2), b = d.pts.at(-1);
      if (a && b) this.dimText(a, b, this.typed ? this.typed + ' m' : fmtM(dist(a, b)), 18);
    }
    if (d?.kind === 'volume') {
      const a = this.toS(d.a), b = this.toS(d.b);
      ctx.strokeStyle = '#CE0019'; ctx.setLineDash([5, 4]); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.setLineDash([]);
    }
    if (d?.kind === 'dim') this.dimLine({ a: d.a, b: d.b, offset: 0.3 }, true);
    if (d?.kind === 'calib') { const a = this.toS(d.a), b = this.toS(d.b); ctx.strokeStyle = '#16769F'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); this.handle(a, '#16769F'); this.handle(b, '#16769F'); }

    this.drawNorthAndScale(opts.export);
  }

  drawGrid() {
    const { ctx } = this, S = this.view.scale;
    const tl = this.toW(0, 0), br = this.toW(this.w, this.h);
    const step = S > 40 ? 0.5 : S > 15 ? 1 : 5;
    ctx.lineWidth = 1;
    for (let x = Math.floor(tl.x / step) * step; x <= br.x; x += step) {
      const sx = Math.round(this.view.ox + x * S) + .5;
      ctx.strokeStyle = Math.abs(x % 5) < 1e-6 ? '#D9DCE6' : (Math.abs(x % 1) < 1e-6 ? '#E8EAF0' : '#F1F2F6');
      ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, this.h); ctx.stroke();
    }
    for (let y = Math.floor(tl.y / step) * step; y <= br.y; y += step) {
      const sy = Math.round(this.view.oy + y * S) + .5;
      ctx.strokeStyle = Math.abs(y % 5) < 1e-6 ? '#D9DCE6' : (Math.abs(y % 1) < 1e-6 ? '#E8EAF0' : '#F1F2F6');
      ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(this.w, sy); ctx.stroke();
    }
  }
  drawNorthAndScale(exp) {
    const { ctx } = this;
    // échelle graphique
    const S = this.view.scale;
    const opts = [0.5, 1, 2, 5, 10, 20, 50];
    const L = opts.find(v => v * S > 70) || 50;
    const x0 = this.w - 20 - L * S, y0 = this.h - 22;
    ctx.fillStyle = '#131226'; ctx.fillRect(x0, y0, L * S / 2, 5);
    ctx.fillStyle = '#fff'; ctx.fillRect(x0 + L * S / 2, y0, L * S / 2, 5);
    ctx.strokeStyle = '#131226'; ctx.lineWidth = 1; ctx.strokeRect(x0 + .5, y0 + .5, L * S, 5);
    ctx.fillStyle = '#131226'; ctx.font = '600 11px "Nunito Sans", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('0', x0, y0 - 4); ctx.fillText(L + ' m', x0 + L * S, y0 - 4);
    // nord
    const nx = this.w - 34, ny = 40, a = (this.p.north || 0) * Math.PI / 180 - Math.PI / 2;
    ctx.save(); ctx.translate(nx, ny); ctx.rotate(a + Math.PI / 2);
    ctx.fillStyle = '#CE0019'; ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(7, 8); ctx.lineTo(0, 3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#021F5F'; ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(-7, 8); ctx.lineTo(0, 3); ctx.closePath(); ctx.fill();
    ctx.rotate(-(a + Math.PI / 2)); ctx.fillStyle = '#021F5F'; ctx.font = '800 12px "Nunito Sans", sans-serif';
    ctx.fillText('N', Math.cos(a) * 28, Math.sin(a) * 28 + 4);
    ctx.restore();
  }
  handle(s, col = '#CE0019') { const { ctx } = this; ctx.fillStyle = '#fff'; ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath(); ctx.rect(s.x - 4.5, s.y - 4.5, 9, 9); ctx.fill(); ctx.stroke(); }
  dimText(a, b, txt, off = 14) {
    const { ctx } = this;
    const sa = this.toS(a), sb = this.toS(b);
    const L = Math.hypot(sb.x - sa.x, sb.y - sa.y); if (L < 1) return;
    const nx = -(sb.y - sa.y) / L, ny = (sb.x - sa.x) / L;
    const mx = (sa.x + sb.x) / 2 + nx * off, my = (sa.y + sb.y) / 2 + ny * off;
    ctx.font = '700 11px "Nunito Sans", sans-serif'; ctx.textAlign = 'center';
    const tw = ctx.measureText(txt).width;
    ctx.fillStyle = '#021F5F'; ctx.fillRect(mx - tw / 2 - 4, my - 9, tw + 8, 16);
    ctx.fillStyle = '#fff'; ctx.fillText(txt, mx, my + 3);
  }
  dimLine(l, isSel) {
    const { ctx } = this;
    const L = dist(l.a, l.b); if (L < 1e-3) return;
    const nx = -(l.b.y - l.a.y) / L, ny = (l.b.x - l.a.x) / L, o = l.offset ?? 0.3;
    const a = this.toS({ x: l.a.x + nx * o, y: l.a.y + ny * o }), b = this.toS({ x: l.b.x + nx * o, y: l.b.y + ny * o });
    const a0 = this.toS(l.a), b0 = this.toS(l.b);
    ctx.strokeStyle = isSel ? '#CE0019' : '#16769F'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(a0.x, a0.y); ctx.lineTo(a.x, a.y); ctx.moveTo(b0.x, b0.y); ctx.lineTo(b.x, b.y); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    [a, b].forEach(s => { ctx.beginPath(); ctx.moveTo(s.x - 4, s.y + 4); ctx.lineTo(s.x + 4, s.y - 4); ctx.lineWidth = 2; ctx.stroke(); ctx.lineWidth = 1; });
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    ctx.font = '700 11px "Nunito Sans", sans-serif'; ctx.textAlign = 'center';
    const txt = fmtM(L), tw = ctx.measureText(txt).width;
    ctx.fillStyle = '#fff'; ctx.fillRect(mx - tw / 2 - 3, my - 8, tw + 6, 14);
    ctx.fillStyle = isSel ? '#CE0019' : '#16769F'; ctx.fillText(txt, mx, my + 3);
    if (isSel) { this.handle(a0); this.handle(b0); }
  }

  // Export PNG haute définition (pour le rapport)
  snapshot(scale = 2) {
    const saved = { c: this.c, dpr: this.dpr, ctx: this.ctx };
    const off = document.createElement('canvas');
    off.width = this.w * scale; off.height = this.h * scale;
    this.c = off; this.dpr = scale; this.ctx = off.getContext('2d');
    this.draw({ export: true });
    Object.assign(this, saved);
    this.draw();
    return off.toDataURL('image/png');
  }
}
