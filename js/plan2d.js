// Éditeur de plan 2D — tracé façon SketchUp (inférences, verrouillage d'axe, saisie des cotes)
// Unités : mètres, axe Y vers le bas (vue de dessus).
import { uid, blobURL } from './db.js';
import { DAMAGE, dist, projectOnSegment, pointInPolygon, polygonArea, centroid, fmtM, fmtM2 } from './model.js';
import { prompt } from './ui.js';
import { pinColor as pinColorPlan } from './view3d.js';
import { apply, invert, isAffine, rectify, fromAnchors, mul, translate } from './geom.js';
import { footprint } from './mesh.js';

const SNAP_PX = 12, AXIS_PX = 10;
const C_X = '#D62828', C_Y = '#2A9D3A', C_PERP = '#B4239E', C_END = '#0E9F6E', C_MID = '#0891B2';
const DRAFT_TOOLS = ['wall', 'room', 'rect', 'volume', 'dim'];
const r2 = (v) => Math.round(v * 100) / 100;

export class Plan2D {
  constructor(canvas, app) {
    this.c = canvas; this.ctx = canvas.getContext('2d'); this.app = app;
    this.view = { ox: 200, oy: 150, scale: 60 };
    this.tool = 'select';
    this.draft = null;
    this.mouse = { x: 0, y: 0, sx: 0, sy: 0 };
    this.drag = null;
    this.typed = '';
    this.lockDir = null;
    this.layerMode = 'move';
    this.imgs = new Map(); this.rects = new Map();
    this._bind();
    this._bindVcb();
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
    if (!pts.length) for (const l of this.p.layers || []) { const b = this.layerCorners(l); if (b) pts.push(...b); }
    if (!pts.length) { this.view = { ox: this.w / 2 - 5 * 50, oy: this.h / 2 - 4 * 50, scale: 50 }; this.draw(); return; }
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const s = Math.min((this.w - 120) / Math.max(1, maxX - minX), (this.h - 120) / Math.max(1, maxY - minY));
    this.view.scale = Math.max(4, Math.min(250, s));
    this.view.ox = this.w / 2 - (minX + maxX) / 2 * this.view.scale;
    this.view.oy = this.h / 2 - (minY + maxY) / 2 * this.view.scale;
    this.draw();
  }

  // Outils : tout outil de création revient en navigation une fois l'objet créé
  setTool(t) {
    this.tool = t; this.draft = null; this.typed = ''; this.lockDir = null;
    this.c.style.cursor = t === 'select' ? 'default' : 'crosshair';
    const hints = {
      select: 'Navigation : glisser dans le vide pour se déplacer, molette pour zoomer. Cliquer un élément pour le sélectionner et le déplacer. Espace revient toujours ici.',
      wall: 'Murs : cliquez (ou appuyez-glissez-relâchez) d\'un point à l\'autre. Maj = verrouiller la direction ; → axe X, ← axe Y. Tapez une longueur puis Entrée. Échap pour finir.',
      rect: 'Pièce rectangulaire : cliquez un angle puis l\'angle opposé, ou tapez les dimensions « 4,5;3,2 » puis Entrée.',
      room: 'Pièce quelconque : cliquez chaque angle (angles droits proposés automatiquement), revenez au premier point pour fermer.',
      door: 'Cliquez sur un mur pour poser une porte.',
      window: 'Cliquez sur un mur pour poser une fenêtre.',
      volume: 'Volume libre : cliquez deux angles opposés, ou tapez « largeur;profondeur;hauteur » puis Entrée.',
      photo: 'Cliquez pour placer un point de prise de vue 360° (la photo peut être associée plus tard).',
      label: 'Cliquez pour poser une étiquette.',
      dim: 'Cote : cliquez deux points.',
      landmark: 'Cliquez pour poser un repère de calage (angle de porte, pied de poteau, prise…).',
      photoloc: 'Cliquez l\'endroit d\'où la photo a été prise, puis un second point dans la direction visée.',
      layer: 'Calque : glissez pour le déplacer. Utilisez le panneau de droite pour le caler par points ou le redresser.',
    };
    this.app.hint(hints[t] || '');
    this.app.onPlanTool?.(t);
    this.updateVcb();
    this.draw();
  }
  done() { this.setTool('select'); }

  // ---------------------------------------------------------------- Inférences (façon SketchUp)
  endpoints(skipDraftLast = true) {
    const out = [];
    for (const w of this.p.walls) out.push(w.a, w.b);
    for (const r of this.p.rooms) out.push(...r.points);
    for (const l of this.p.landmarks || []) out.push(l);
    for (const v of this.p.volumes) out.push(...volCorners(v));
    if (this.draft?.pts) out.push(...this.draft.pts);
    return out;
  }
  infer(m, { from = null, prevDir = null, exclude = [] } = {}) {
    const S = this.view.scale, tol = SNAP_PX / S;
    const ends = this.endpoints().filter(q => !exclude.includes(q));
    // verrouillage de direction (Maj ou flèches)
    if (from && this.lockDir) {
      const d = this.lockDir.d;
      let t = (m.x - from.x) * d.x + (m.y - from.y) * d.y;
      let guide = null;
      const e = nearest(ends, m, tol);
      if (e) { t = (e.x - from.x) * d.x + (e.y - from.y) * d.y; guide = { a: e, color: this.lockDir.color }; }
      const q = { x: from.x + d.x * r2(t), y: from.y + d.y * r2(t) };
      return { ...q, kind: 'lock', color: this.lockDir.color, label: this.lockDir.name + ' (verrouillé)', dir: d, guide };
    }
    const e = nearest(ends.filter(q => !from || dist(q, from) > 1e-6 || (this.draft?.pts?.length > 2 && q === this.draft.pts[0])), m, tol);
    if (e) return { x: e.x, y: e.y, kind: 'end', color: C_END, label: 'Extrémité' };
    for (const w of this.p.walls) { const mid = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }; if (dist(mid, m) < tol * 0.8) return { ...mid, kind: 'mid', color: C_MID, label: 'Milieu' }; }
    if (from) {
      const dirs = [{ d: { x: 1, y: 0 }, name: 'Axe X', color: C_X }, { d: { x: 0, y: 1 }, name: 'Axe Y', color: C_Y }];
      if (prevDir) {
        const pd = norm(prevDir), pp = { x: -pd.y, y: pd.x };
        const notAxis = (v) => Math.min(Math.abs(v.x), Math.abs(v.y)) > 0.02;
        if (notAxis(pp)) { dirs.push({ d: pp, name: 'Perpendiculaire', color: C_PERP }, { d: pd, name: 'Parallèle', color: C_PERP }); }
      }
      // directions des murs proches (bâtiment en biais)
      for (const w of this.p.walls) {
        const wd = norm({ x: w.b.x - w.a.x, y: w.b.y - w.a.y });
        if (Math.min(Math.abs(wd.x), Math.abs(wd.y)) < 0.02) continue;
        if (!dirs.some(x => Math.abs(x.d.x * wd.x + x.d.y * wd.y) > 0.999)) dirs.push({ d: wd, name: 'Parallèle au mur', color: C_PERP }, { d: { x: -wd.y, y: wd.x }, name: 'Perpendiculaire au mur', color: C_PERP });
      }
      let best = null;
      for (const c of dirs) {
        const t = (m.x - from.x) * c.d.x + (m.y - from.y) * c.d.y;
        const q = { x: from.x + c.d.x * t, y: from.y + c.d.y * t };
        const off = dist(q, m) * S;
        if (off < AXIS_PX && Math.abs(t) * S > 4 && (!best || off < best.off)) best = { ...c, t, off };
      }
      if (best) {
        let t = r2(best.t), guide = null;
        // alignement avec une extrémité existante le long de l'axe
        for (const q of ends) {
          if (dist(q, from) < 1e-6) continue;
          const tq = (q.x - from.x) * best.d.x + (q.y - from.y) * best.d.y;
          if (Math.abs(tq - best.t) * S < 7) { t = tq; guide = { a: q, color: best.color }; break; }
        }
        return { x: from.x + best.d.x * t, y: from.y + best.d.y * t, kind: 'axis', color: best.color, label: best.name, dir: best.d, guide };
      }
    }
    // sur un mur
    for (const w of this.p.walls) { const r = projectOnSegment(m, w.a, w.b); if (r.d * S < 7) return { x: r.q.x, y: r.q.y, kind: 'on', color: C_X, label: 'Sur le mur' }; }
    // alignement horizontal/vertical avec une extrémité
    let ax = null, ay = null;
    for (const q of ends) {
      if (!ax && Math.abs(q.x - m.x) * S < 7) ax = q;
      if (!ay && Math.abs(q.y - m.y) * S < 7) ay = q;
    }
    if (ax || ay) return { x: ax ? ax.x : r2(m.x), y: ay ? ay.y : r2(m.y), kind: 'align', color: C_PERP, label: 'Aligné', guides: [ax && { a: ax, color: C_Y }, ay && { a: ay, color: C_X }].filter(Boolean) };
    return { x: r2(m.x), y: r2(m.y), kind: 'free' };
  }

  // ---------------------------------------------------------------- Sélection
  hit(w) {
    const tol = 8 / this.view.scale;
    const p = this.p;
    const sel = this.app.sel;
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
    for (const ph of p.photos || []) { const q = photoPos(ph); if (q && dist(w, q) < 10 / this.view.scale) return { type: 'shot', id: ph.id }; }
    for (const l of p.labels) {
      if (l.kind === 'dim') { if (projectOnSegment(w, l.a, l.b).d < tol) return { type: 'label', id: l.id }; }
      else if (Math.abs(w.x - l.x) < (l.text.length * 4 + 6) / this.view.scale && Math.abs(w.y - l.y) < 9 / this.view.scale) return { type: 'label', id: l.id };
    }
    for (const o of p.openings) {
      const wl = p.walls.find(x => x.id === o.wallId); if (!wl) continue;
      const c = { x: wl.a.x + (wl.b.x - wl.a.x) * o.t, y: wl.a.y + (wl.b.y - wl.a.y) * o.t };
      if (dist(w, c) < Math.max(o.width / 2, tol)) return { type: 'opening', id: o.id };
    }
    for (let i = p.volumes.length - 1; i >= 0; i--) if (pointInPolygon(w, footprint(p.volumes[i]))) return { type: 'volume', id: p.volumes[i].id };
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
      const ns = Math.max(2, Math.min(800, this.view.scale * k));
      this.view.ox = sx - (sx - this.view.ox) * ns / this.view.scale;
      this.view.oy = sy - (sy - this.view.oy) * ns / this.view.scale;
      this.view.scale = ns; this.draw();
    }, { passive: false });
    c.addEventListener('pointerdown', e => this.down(e));
    c.addEventListener('pointermove', e => this.move(e));
    c.addEventListener('pointerup', e => this.up(e));
    c.addEventListener('dblclick', e => this.dbl(e));
    window.addEventListener('keydown', e => this.key(e));
    window.addEventListener('keyup', e => { if (e.key === 'Shift' && this.lockDir?.shift) { this.lockDir = null; this.refreshDraft(); } });
  }
  _bindVcb() {
    this.vcb = document.getElementById('vcbIn');
    this.vcbLbl = document.getElementById('vcbLbl');
    if (!this.vcb) return;
    this.vcb.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); this.typed = this.vcb.value; this.applyTyped(); this.vcb.blur(); }
      if (e.key === 'Escape') { this.vcb.blur(); }
      e.stopPropagation();
    });
  }
  _pos(e) {
    const r = this.c.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    return { sx, sy, ...this.toW(sx, sy) };
  }
  lastFixed() { return this.draft?.pts?.at(-1) || this.draft?.a || null; }
  prevDir() { const p = this.draft?.pts; return p?.length >= 2 ? { x: p.at(-1).x - p.at(-2).x, y: p.at(-1).y - p.at(-2).y } : null; }

  down(e) {
    this.c.setPointerCapture(e.pointerId);
    const m = this._pos(e);
    this.downAt = { sx: m.sx, sy: m.sy, hadDraft: !!this.draft };
    if (e.button === 1 || e.button === 2) { this.drag = { kind: 'pan', sx: m.sx, sy: m.sy, ox: this.view.ox, oy: this.view.oy }; return; }
    if (e.button !== 0) return;
    const p = this.p, s = p.settings;
    if (DRAFT_TOOLS.includes(this.tool)) {
      if (!this.draft) this.startDraft(this.infer(m));
      return;
    }
    switch (this.tool) {
      case 'select': {
        const h = this.hit(m);
        if (!h) { this.app.select(null); this.drag = { kind: 'pan', sx: m.sx, sy: m.sy, ox: this.view.ox, oy: this.view.oy }; return; }
        if (h.type === 'pin3d') { const pin = p.pins3d.find(x => x.id === h.id); this.app.pinClick(null, pin); return; }
        if (h.type === 'shot') { this.app.openPhotoItem({ kind: 'libre', ph: p.photos.find(x => x.id === h.id) }); return; }
        this.app.select(h.type, h.id);
        this.app.commit();
        this.drag = { kind: 'obj', h, start: m, orig: JSON.parse(JSON.stringify(this.app.getSel())), moved: false };
        if (h.type === 'wall') {
          const o = this.app.getSel(); this.drag.joined = [];
          const keys = h.handle === 'a' || h.handle === 'b' ? [h.handle] : ['a', 'b'];
          for (const k of keys) { const pt = { ...o[k] }; p.walls.forEach(w2 => ['a', 'b'].forEach(k2 => { if (w2 !== o && dist(w2[k2], pt) < 1e-3) this.drag.joined.push([w2, k2, k]); })); }
          this.drag.joinedOrig = this.drag.joined.map(([w2, k2]) => ({ ...w2[k2] }));
        }
        return;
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
        this.app.select('opening', o.id); this.app.changed(); this.done();
        return;
      }
      case 'photo': {
        this.app.commit();
        const num = (Math.max(0, ...p.photoPoints.map(x => x.num)) + 1);
        const pp = { id: uid('pp'), num, name: 'P' + num, x: m.x, y: m.y, camHeight: s.camHeight, yaw: 0, photoBlobId: null, pins: [], calib: [] };
        p.photoPoints.push(pp); this.app.ppId = pp.id;
        this.app.select('photo', pp.id); this.app.changed(); this.done();
        return;
      }
      case 'landmark': {
        const pt = this.infer(m);
        prompt('Repère de calage', [
          { key: 'n', label: 'Nom', value: 'R' + ((p.landmarks?.length || 0) + 1) },
          { key: 'z', label: 'Hauteur au-dessus du sol (m)', type: 'number', value: 0, hint: '0 = au sol. Ex. : haut d\'un chambranle de porte ≈ 2,04 m.' }]).then(r => {
          if (r) {
            this.app.commit();
            const l = { id: uid('lm'), name: r.n || 'R', x: pt.x, y: pt.y, z: r.z || 0 };
            (p.landmarks ||= []).push(l); this.app.select('landmark', l.id); this.app.changed();
          }
          this.done();
        });
        return;
      }
      case 'label': {
        prompt('Étiquette', [{ key: 't', label: 'Texte', value: '' }]).then(r => {
          if (r?.t) {
            this.app.commit();
            const l = { id: uid('l'), kind: 'text', x: m.x, y: m.y, text: r.t, size: 13 };
            p.labels.push(l); this.app.select('label', l.id); this.app.changed();
          }
          this.done();
        });
        return;
      }
      case 'layer': this.layerDown(m, e); return;
      case 'photoloc': {
        const ph = p.photos?.find(x => x.id === this.app.locPhotoId); if (!ph) { this.done(); return; }
        if (!this.locStart) { this.locStart = { x: m.x, y: m.y }; this.draw(); return; }
        this.app.commit();
        ph.x = +this.locStart.x.toFixed(2); ph.y = +this.locStart.y.toFixed(2); ph.yaw = Math.atan2(m.y - this.locStart.y, m.x - this.locStart.x);
        this.locStart = null; this.app.changed(); this.done(); this.app.renderToolbar();
        return;
      }
    }
  }

  move(e) {
    const m = this._pos(e);
    this.mouse = m; this.shift = e.shiftKey;
    const d = this.drag;
    if (d?.kind === 'pan') { this.view.ox = d.ox + m.sx - d.sx; this.view.oy = d.oy + m.sy - d.sy; this.draw(); return; }
    if (d?.kind === 'layer') { const L = d.layer; L.off = { x: d.ox + m.x - d.start.x, y: d.oy + m.y - d.start.y }; this.draw(); return; }
    if (d?.kind === 'obj') { this.dragObj(m, e); return; }
    if (this.draft) { this.refreshDraft(); return; }
    if (DRAFT_TOOLS.includes(this.tool)) { this.hover = this.infer(m); this.draw(); }
    else if (this.tool === 'photoloc' && this.locStart) this.draw();
    else if (this.tool === 'layer' && this.layerMode !== 'move') { this.hover = { x: m.x, y: m.y }; this.draw(); }
    else this.hover = null;
    if (this.tool === 'select' && !d) {
      const h = this.hit(m);
      this.c.style.cursor = h ? (h.handle != null ? 'grab' : 'move') : 'default';
    }
    this.updateInfo();
  }
  refreshDraft() {
    const d = this.draft; if (!d) return;
    const m = this.mouse;
    if (d.pts) d.cur = this.infer(m, { from: d.pts.at(-1), prevDir: this.prevDir() });
    else d.cur = this.infer(m, { from: d.kind === 'dim' ? d.a : null });
    if (this.shift && !this.lockDir && d.pts && d.cur) this.lockCurrent(true);
    this.updateVcb(); this.updateInfo(); this.draw();
  }
  lockCurrent(shift = false) {
    const d = this.draft; if (!d?.pts || !d.cur) return;
    const from = d.pts.at(-1);
    let dir = d.cur.dir, name = d.cur.label || 'Direction', color = d.cur.color || '#131226';
    if (!dir) { const v = { x: d.cur.x - from.x, y: d.cur.y - from.y }; if (Math.hypot(v.x, v.y) < 1e-6) return; dir = norm(v); name = 'Direction'; color = '#131226'; }
    this.lockDir = { d: dir, name: name.replace(' (verrouillé)', ''), color, shift };
  }

  up(e) {
    const d = this.drag; this.drag = null;
    if (d?.kind === 'obj') { if (d.moved) this.app.changed(); else this.app.dropCommit(); return; }
    if (d?.kind === 'layer') { this.app.changed(); return; }
    if (d?.kind === 'pan') return;
    if (e.button !== 0 || !this.draft || !this.downAt) return;
    const m = this._pos(e);
    const moved = Math.hypot(m.sx - this.downAt.sx, m.sy - this.downAt.sy) > 6;
    // clic-clic ou appuyer-glisser-relâcher
    if (!this.downAt.hadDraft && !moved) return; // premier point posé au clic
    this.mouse = m; this.refreshDraft();
    this.commitPoint();
  }

  // Valide le point courant du tracé
  commitPoint(q = this.draft?.cur) {
    const d = this.draft; if (!d || !q) return;
    if (d.pts) {
      const first = d.pts[0];
      if (d.pts.length >= 3 && dist(q, first) < 1e-6) { this.finishDraft(true); return; }
      if (dist(q, d.pts.at(-1)) < 1e-6) return;
      d.pts.push({ x: q.x, y: q.y });
      this.typed = ''; this.lockDir = null;
      // un mur qui rejoint un mur existant termine la polyligne (comme SketchUp)
      if (d.kind === 'wall' && q.kind === 'end' && d.pts.length >= 2 && this.p.walls.some(w => dist(w.a, q) < 1e-6 || dist(w.b, q) < 1e-6)) { this.finishDraft(false); return; }
      this.refreshDraft();
      return;
    }
    if (d.kind === 'rect' || d.kind === 'volume') { this.makeRect(d.a, q, null); return; }
    if (d.kind === 'dim') { this.makeDim(d.a, q); return; }
  }
  startDraft(q) {
    const k = this.tool;
    if (k === 'wall' || k === 'room') this.draft = { kind: k, pts: [{ x: q.x, y: q.y }], cur: q };
    else this.draft = { kind: k, a: { x: q.x, y: q.y }, cur: q };
    this.typed = ''; this.lockDir = null;
    this.updateVcb(); this.draw();
  }

  makeRect(a, b, dims) {
    let w = b.x - a.x, d = b.y - a.y, hgt = null;
    if (dims) { w = Math.sign(w || 1) * dims[0]; d = Math.sign(d || 1) * dims[1]; hgt = dims[2] ?? null; }
    if (Math.abs(w) < 0.05 || Math.abs(d) < 0.05) return;
    const p = this.p, s = p.settings, kind = this.draft.kind;
    this.app.commit();
    if (kind === 'rect') {
      const pts = [a, { x: a.x + w, y: a.y }, { x: a.x + w, y: a.y + d }, { x: a.x, y: a.y + d }].map(q => ({ x: r2(q.x), y: r2(q.y) }));
      const r = { id: uid('r'), name: 'Pièce ' + (p.rooms.length + 1), points: pts, damage: 0, floor: '#D8CBB5' };
      p.rooms.push(r);
      if (s.createWallsWithRoom) this.mkWalls(pts, true);
      this.draft = null; this.app.select('room', r.id);
    } else {
      const v = { id: uid('v'), name: 'Volume ' + (p.volumes.length + 1), kind: 'box', x: r2(a.x + w / 2), y: r2(a.y + d / 2), elev: 0, w: r2(Math.abs(w)), d: r2(Math.abs(d)), h: hgt ?? 0.9, rot: 0, color: '#8C7B6B', opacity: 1, damage: 0 };
      p.volumes.push(v); this.draft = null; this.app.select('volume', v.id);
    }
    this.app.changed(); this.done();
  }
  makeDim(a, b) {
    if (dist(a, b) < 0.01) return;
    this.app.commit();
    const l = { id: uid('l'), kind: 'dim', a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, offset: 0.3 };
    this.p.labels.push(l); this.draft = null; this.app.select('label', l.id); this.app.changed(); this.done();
  }

  dragObj(m, e) {
    const d = this.drag, h = d.h, o = this.app.getSel(); if (!o) return;
    let dx = m.x - d.start.x, dy = m.y - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) * this.view.scale < 3) return;
    d.moved = true;
    if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    dx = r2(dx); dy = r2(dy);
    if (h.type === 'wall') {
      if (h.handle === 'a' || h.handle === 'b') {
        const other = h.handle === 'a' ? o.b : o.a;
        const q = this.infer(m, { from: other, exclude: [o[h.handle], ...d.joined.map(([w2, k2]) => w2[k2])] });
        o[h.handle] = { x: q.x, y: q.y }; d.joined.forEach(([w2, k2]) => w2[k2] = { x: q.x, y: q.y });
        this.hover = q;
      } else {
        o.a = { x: d.orig.a.x + dx, y: d.orig.a.y + dy }; o.b = { x: d.orig.b.x + dx, y: d.orig.b.y + dy };
        d.joined.forEach(([w2, k2], i) => { w2[k2] = { x: d.joinedOrig[i].x + dx, y: d.joinedOrig[i].y + dy }; });
      }
    } else if (h.type === 'room') {
      if (typeof h.handle === 'number') { const q = this.infer(m, { exclude: [o.points[h.handle]] }); o.points[h.handle] = { x: q.x, y: q.y }; this.hover = q; }
      else o.points = d.orig.points.map(q => ({ x: q.x + dx, y: q.y + dy }));
    } else if (h.type === 'volume') { o.x = d.orig.x + dx; o.y = d.orig.y + dy; }
    else if (h.type === 'photo') {
      if (h.handle === 'yaw') { o.yaw = Math.atan2(m.y - o.y, m.x - o.x); if (e.shiftKey) o.yaw = Math.round(o.yaw / (Math.PI / 12)) * Math.PI / 12; }
      else { o.x = d.orig.x + dx; o.y = d.orig.y + dy; }
    } else if (h.type === 'landmark') { o.x = d.orig.x + dx; o.y = d.orig.y + dy; }
    else if (h.type === 'label') {
      if (o.kind === 'dim') {
        if (h.handle === 'a' || h.handle === 'b') { const q = this.infer(m, { exclude: [o[h.handle]] }); o[h.handle] = { x: q.x, y: q.y }; }
        else { o.a = { x: d.orig.a.x + dx, y: d.orig.a.y + dy }; o.b = { x: d.orig.b.x + dx, y: d.orig.b.y + dy }; }
      } else { o.x = d.orig.x + dx; o.y = d.orig.y + dy; }
    } else if (h.type === 'opening') {
      const wl = this.p.walls.find(x => x.id === o.wallId);
      if (wl) o.t = projectOnSegment(m, wl.a, wl.b).t;
    }
    this.draw();
  }

  dbl() { if (this.draft?.pts) this.finishDraft(this.tool === 'room'); }

  key(e) {
    if (!this.app.isActive('plan')) return;
    if (e.target.closest('input,textarea,select,[contenteditable]')) return;
    if (e.key === ' ' && !this.draft) { if (this.tool !== 'select') { this.done(); this.app.renderToolbar(); } e.preventDefault(); return; }
    if (this.draft) {
      if (/^[0-9.,;xX* ]$/.test(e.key) || (e.key === 'Backspace' && this.typed)) {
        this.typed = e.key === 'Backspace' ? this.typed.slice(0, -1) : this.typed + e.key;
        this.updateVcb(); e.preventDefault(); return;
      }
      if (e.key === 'Enter') { if (this.typed) this.applyTyped(); else if (this.draft.pts) this.finishDraft(this.tool === 'room'); e.preventDefault(); return; }
      if (e.key === 'ArrowRight') { this.lockDir = { d: { x: 1, y: 0 }, name: 'Axe X', color: C_X }; this.refreshDraft(); e.preventDefault(); return; }
      if (e.key === 'ArrowLeft') { this.lockDir = { d: { x: 0, y: 1 }, name: 'Axe Y', color: C_Y }; this.refreshDraft(); e.preventDefault(); return; }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { this.lockDir = null; this.refreshDraft(); e.preventDefault(); return; }
      if (e.key === 'Shift' && !this.lockDir) { this.shift = true; this.lockCurrent(true); this.refreshDraft(); return; }
      if (e.key === 'Escape') { if (this.draft.pts?.length >= 2) this.finishDraft(false); else { this.draft = null; this.done(); } this.app.renderToolbar(); return; }
    }
    if (e.key === 'Escape') { if (this.tool !== 'select') { this.done(); this.app.renderToolbar(); } else this.app.select(null); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.app.sel) { this.app.deleteSel(); e.preventDefault(); }
  }

  // Saisie au clavier (boîte « Longueur / Dimensions » en bas à droite)
  applyTyped() {
    const d = this.draft, raw = (this.typed || '').trim(); this.typed = '';
    if (!d || !raw) { this.updateVcb(); return; }
    const nums = parseDims(raw);
    if (!nums.length) { this.updateVcb(); return; }
    if (d.pts) {
      const from = d.pts.at(-1), cur = d.cur || from;
      let dir = this.lockDir?.d || cur.dir || norm({ x: cur.x - from.x, y: cur.y - from.y });
      if (!isFinite(dir.x) || (dir.x === 0 && dir.y === 0)) dir = { x: 1, y: 0 };
      const L = nums[0];
      this.commitPoint({ x: r2(from.x + dir.x * L), y: r2(from.y + dir.y * L), kind: 'typed' });
    } else if (d.kind === 'rect' || d.kind === 'volume') {
      if (nums.length < 2) { this.app.hint('Tapez deux dimensions séparées par « ; » (ex. 4,5;3,2), puis Entrée.'); return; }
      this.makeRect(d.a, d.cur || d.a, nums);
    } else if (d.kind === 'dim') {
      const cur = d.cur || d.a, dir = norm({ x: cur.x - d.a.x, y: cur.y - d.a.y });
      if (isFinite(dir.x)) this.makeDim(d.a, { x: d.a.x + dir.x * nums[0], y: d.a.y + dir.y * nums[0] });
    }
    this.updateVcb();
  }
  updateVcb() {
    if (!this.vcb) return;
    const d = this.draft, box = this.vcb.parentElement;
    const lbl = { wall: 'Longueur', room: 'Longueur', rect: 'Dimensions', volume: 'Dimensions', dim: 'Longueur' }[this.tool];
    box.classList.toggle('hidden', !lbl);
    if (!lbl) return;
    this.vcbLbl.textContent = lbl;
    if (document.activeElement === this.vcb) return;
    if (this.typed) { this.vcb.value = this.typed; box.classList.add('typing'); return; }
    box.classList.remove('typing');
    let v = '';
    if (d?.pts && d.cur) v = fmtNum(dist(d.pts.at(-1), d.cur));
    else if (d?.a && d.cur) v = d.kind === 'dim' ? fmtNum(dist(d.a, d.cur)) : `${fmtNum(Math.abs(d.cur.x - d.a.x))};${fmtNum(Math.abs(d.cur.y - d.a.y))}`;
    this.vcb.value = v;
  }

  finishDraft(close) {
    const d = this.draft; this.draft = null; this.typed = ''; this.lockDir = null;
    if (!d?.pts) { this.done(); return; }
    const pts = d.pts.filter((q, i) => i === 0 || dist(q, d.pts[i - 1]) > 1e-3);
    if (close && pts.length > 2 && dist(pts[0], pts.at(-1)) < 1e-3) pts.pop();
    const p = this.p;
    if (pts.length < 2) { this.done(); this.app.renderToolbar(); return; }
    this.app.commit();
    if (d.kind === 'wall') this.mkWalls(pts, close);
    else if (d.kind === 'room' && pts.length >= 3) {
      const r = { id: uid('r'), name: 'Pièce ' + (p.rooms.length + 1), points: pts.map(q => ({ ...q })), damage: 0, floor: '#D8CBB5' };
      p.rooms.push(r);
      if (p.settings.createWallsWithRoom) this.mkWalls(pts, true);
      this.app.select('room', r.id);
    }
    this.app.changed();
    this.done(); this.app.renderToolbar();
  }
  mkWalls(list, closed) {
    const p = this.p, s = p.settings;
    const n = closed ? list.length : list.length - 1;
    for (let i = 0; i < n; i++) {
      const a = list[i], b = list[(i + 1) % list.length];
      if (p.walls.some(w => (dist(w.a, a) < 1e-3 && dist(w.b, b) < 1e-3) || (dist(w.a, b) < 1e-3 && dist(w.b, a) < 1e-3))) continue;
      p.walls.push({ id: uid('w'), a: { ...a }, b: { ...b }, thickness: s.wallThickness, height: s.wallHeight, damage: 0, color: '#F2EFE9' });
    }
  }

  updateInfo() {
    const info = document.getElementById('planInfo'); if (!info) return;
    const m = this.mouse;
    let t = `x ${m.x?.toFixed(2)}  y ${m.y?.toFixed(2)}`;
    const L = this.p?.layers?.find(l => l.id === this.app.activeLayerId);
    if (this.tool === 'layer' && L) t += `  |  calque « ${L.name} »` + (this.layerMode === 'anchor' ? ` — ancrage ${this.anchorDraft ? '2/2 : cliquez la position réelle sur le plan' : '1/2 : cliquez un point sur le calque'}` : this.layerMode === 'rectify' ? ` — redressement : angle ${(this.rectifyPts?.length || 0) + 1}/4` : this.layerMode === 'scale' ? ` — échelle : point ${(this.scalePts?.length || 0) + 1}/2` : '');
    info.textContent = t;
  }

  // ---------------------------------------------------------------- Calques (plans, photos, drone)
  layerH(L) { return mul(translate(L.off?.x || 0, L.off?.y || 0), L.H); }
  layerCorners(L) {
    const img = this.imgs.get(L.blobId); if (!img) return null;
    const H = this.layerH(L), W = img.naturalWidth, Hh = img.naturalHeight;
    return [[0, 0], [W, 0], [W, Hh], [0, Hh]].map(([u, v]) => apply(H, u, v));
  }
  async loadLayers() {
    for (const L of this.p?.layers || []) {
      if (this.imgs.has(L.blobId)) continue;
      const url = await blobURL(L.blobId); if (!url) continue;
      const img = new Image(); img.src = url; await img.decode().catch(() => { });
      this.imgs.set(L.blobId, img);
    }
    this.draw();
  }
  rectified(L) {
    const img = this.imgs.get(L.blobId); if (!img) return null;
    const key = L.blobId + JSON.stringify(L.H);
    const c = this.rects.get(L.id);
    if (c?.key === key) return c.r;
    const r = rectify(img, L.H);
    this.rects.set(L.id, { key, r });
    return r;
  }
  drawLayer(L) {
    const img = this.imgs.get(L.blobId); if (!img) return;
    const { ctx, dpr } = this, S = this.view.scale, { ox, oy } = this.view;
    ctx.save(); ctx.globalAlpha = L.opacity ?? 0.6;
    const off = L.off || { x: 0, y: 0 };
    if (isAffine(L.H)) {
      const H = this.layerH(L);
      ctx.setTransform(dpr * S * H[0], dpr * S * H[3], dpr * S * H[1], dpr * S * H[4], dpr * (ox + S * H[2]), dpr * (oy + S * H[5]));
      ctx.drawImage(img, 0, 0);
    } else {
      const r = this.rectified(L);
      if (r) { const s = this.toS({ x: r.minX + off.x, y: r.minY + off.y }); ctx.drawImage(r.canvas, s.x, s.y, r.w * S, r.h * S); }
    }
    ctx.restore();
  }
  // point du plan → coordonnées image du calque
  toLayer(L, q) { const Hi = invert(this.layerH(L)); return Hi ? apply(Hi, q.x, q.y) : null; }

  layerDown(m, e) {
    const L = this.p.layers?.find(l => l.id === this.app.activeLayerId);
    if (!L) { this.app.hint('Sélectionnez d\'abord un calque dans le panneau de droite.'); return; }
    if (L.locked && this.layerMode === 'move') { this.app.hint('Ce calque est verrouillé (cadenas dans le panneau).'); return; }
    if (this.layerMode === 'move') { this.app.commit(); this.drag = { kind: 'layer', layer: L, start: m, ox: L.off?.x || 0, oy: L.off?.y || 0 }; return; }
    if (this.layerMode === 'anchor') {
      if (!this.anchorDraft) { const uv = this.toLayer(L, m); if (!uv) return; this.anchorDraft = { u: uv.x, v: uv.y, src: { x: m.x, y: m.y } }; }
      else {
        const q = this.infer(m);
        this.app.commit();
        (L.anchors ||= []).push({ id: uid('a'), u: this.anchorDraft.u, v: this.anchorDraft.v, x: q.x, y: q.y });
        this.anchorDraft = null;
        this.solveLayer(L);
      }
      this.updateInfo(); this.draw(); return;
    }
    if (this.layerMode === 'rectify') {
      const uv = this.toLayer(L, m); if (!uv) return;
      (this.rectifyPts ||= []).push({ u: uv.x, v: uv.y, x: m.x, y: m.y });
      if (this.rectifyPts.length === 4) {
        const pts = this.rectifyPts; this.rectifyPts = null;
        const guessW = (dist(pts[0], pts[1]) + dist(pts[2], pts[3])) / 2, guessH = (dist(pts[1], pts[2]) + dist(pts[3], pts[0])) / 2;
        prompt('Redresser le calque', [{ key: 'd', label: 'Dimensions réelles du rectangle cliqué (côté 1→2 ; côté 2→3), en mètres', value: `${fmtNum(guessW)};${fmtNum(guessH)}`, hint: 'Ex. façade de 12,40 m sur pignon de 8,20 m : « 12,4;8,2 ». Les 4 angles doivent avoir été cliqués dans l\'ordre (sens horaire ou non).' }]).then(r => {
          const nums = parseDims(r?.d || '');
          if (nums.length < 2) { this.draw(); return; }
          this.app.commit();
          const o = pts[0], ang = Math.atan2(pts[1].y - o.y, pts[1].x - o.x);
          const ax = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2); // côté 1→2 aligné sur un axe
          const ux = { x: Math.cos(ax), y: Math.sin(ax) };
          const cross = (pts[1].x - o.x) * (pts[2].y - o.y) - (pts[1].y - o.y) * (pts[2].x - o.x);
          const uy = cross >= 0 ? { x: -ux.y, y: ux.x } : { x: ux.y, y: -ux.x };
          const [W, Hh] = nums;
          const tg = [o, { x: o.x + ux.x * W, y: o.y + ux.y * W }, { x: o.x + ux.x * W + uy.x * Hh, y: o.y + ux.y * W + uy.y * Hh }, { x: o.x + uy.x * Hh, y: o.y + uy.y * Hh }];
          L.anchors = pts.map((q, i) => ({ id: uid('a'), u: q.u, v: q.v, x: r2(tg[i].x), y: r2(tg[i].y) }));
          this.solveLayer(L);
          this.app.hint('Calque redressé. Déplacez-le (outil Calque, mode Déplacer) ou ajoutez des ancrages pour l\'ajuster sur la maquette.');
        });
      }
      this.updateInfo(); this.draw(); return;
    }
    if (this.layerMode === 'scale') {
      (this.scalePts ||= []).push({ x: m.x, y: m.y });
      if (this.scalePts.length === 2) {
        const [a, b] = this.scalePts; this.scalePts = null;
        const dcur = dist(a, b);
        prompt('Mise à l\'échelle du calque', [{ key: 'd', label: 'Distance réelle entre les 2 points (m)', value: fmtNum(dcur) }]).then(r => {
          const v = parseDims(r?.d || '')[0]; if (!(v > 0)) { this.draw(); return; }
          this.app.commit();
          const k = v / dcur, H = this.layerH(L);
          // échelle autour du point a
          const S = [k, 0, a.x * (1 - k), 0, k, a.y * (1 - k), 0, 0, 1];
          L.H = mul(S, H); L.off = { x: 0, y: 0 }; L.anchors = [];
          this.app.changed();
        });
      }
      this.updateInfo(); this.draw();
    }
  }
  solveLayer(L) {
    const A = L.anchors || [];
    if (A.length === 1) {
      const H = this.layerH(L), q = apply(H, A[0].u, A[0].v);
      L.off = { x: (L.off?.x || 0) + A[0].x - q.x, y: (L.off?.y || 0) + A[0].y - q.y };
    } else if (A.length >= 2) {
      const H = fromAnchors(A);
      if (H) { L.H = H; L.off = { x: 0, y: 0 }; }
    }
    this.app.changed();
  }
  setLayerMode(m) { this.layerMode = m; this.anchorDraft = null; this.rectifyPts = null; this.scalePts = null; if (this.tool !== 'layer') this.setTool('layer'); this.updateInfo(); this.draw(); }

  drawLayerEditing() {
    const L = this.p.layers?.find(l => l.id === this.app.activeLayerId); if (!L || this.tool !== 'layer') return;
    const { ctx } = this;
    const cs = this.layerCorners(L);
    if (cs) {
      ctx.strokeStyle = '#16769F'; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5; ctx.beginPath();
      cs.forEach((q, i) => { const s = this.toS(q); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); }); ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
    }
    const H = this.layerH(L);
    (L.anchors || []).forEach((a, i) => {
      const src = this.toS(apply(H, a.u, a.v)), tg = this.toS(a);
      ctx.strokeStyle = '#E6A200'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(src.x, src.y); ctx.lineTo(tg.x, tg.y); ctx.stroke();
      ctx.strokeStyle = '#CE0019'; ctx.beginPath(); ctx.moveTo(tg.x - 7, tg.y); ctx.lineTo(tg.x + 7, tg.y); ctx.moveTo(tg.x, tg.y - 7); ctx.lineTo(tg.x, tg.y + 7); ctx.stroke();
      ctx.fillStyle = '#E6A200'; ctx.beginPath(); ctx.arc(src.x, src.y, 8, 0, 7); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '800 10px "Nunito Sans", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(i + 1, src.x, src.y + 3.5);
    });
    if (this.anchorDraft) {
      const s = this.toS(this.anchorDraft.src), mm = this.mouse;
      ctx.strokeStyle = '#E6A200'; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(mm.sx, mm.sy); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#E6A200'; ctx.beginPath(); ctx.arc(s.x, s.y, 8, 0, 7); ctx.fill();
    }
    for (const list of [this.rectifyPts, this.scalePts]) if (list?.length) {
      ctx.strokeStyle = '#16769F'; ctx.lineWidth = 2; ctx.beginPath();
      list.forEach((q, i) => { const s = this.toS(q); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
      ctx.lineTo(this.mouse.sx, this.mouse.sy); ctx.stroke();
      list.forEach((q, i) => { const s = this.toS(q); ctx.fillStyle = '#16769F'; ctx.beginPath(); ctx.arc(s.x, s.y, 8, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '800 10px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(i + 1, s.x, s.y + 3.5); });
    }
  }

  // ---------------------------------------------------------------- Dessin
  draw(opts = {}) {
    const { ctx, dpr } = this; if (!dpr) return;
    const p = this.p; if (!p) return;
    const S = this.view.scale;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = opts.export ? '#fff' : '#FBFBFD'; ctx.fillRect(0, 0, this.w, this.h);
    const sel = opts.export ? null : this.app.sel;

    for (const L of p.layers || []) if (L.visible !== false) this.drawLayer(L);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!opts.export || opts.grid) this.drawGrid();

    for (const r of p.rooms) {
      ctx.beginPath(); r.points.forEach((q, i) => { const s = this.toS(q); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); }); ctx.closePath();
      ctx.fillStyle = r.damage ? DAMAGE[r.damage].color + 'AA' : (r.floor || '#D8CBB5') + '66';
      ctx.fill();
      if (sel?.type === 'room' && sel.id === r.id) { ctx.strokeStyle = '#CE0019'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.stroke(); ctx.setLineDash([]); r.points.forEach(q => this.handle(this.toS(q))); }
      const c = this.toS(centroid(r.points));
      ctx.textAlign = 'center'; ctx.fillStyle = '#021F5F'; ctx.font = '700 13px "Nunito Sans", sans-serif';
      ctx.fillText(r.name, c.x, c.y);
      ctx.font = '11px "Nunito Sans", sans-serif'; ctx.fillStyle = '#4A4D63';
      ctx.fillText(fmtM2(Math.abs(polygonArea(r.points))), c.x, c.y + 14);
    }
    for (const v of p.volumes) {
      const c = this.toS(v);
      ctx.fillStyle = (v.damage ? DAMAGE[v.damage].color : v.color) + 'CC';
      ctx.strokeStyle = '#131226'; ctx.lineWidth = 1;
      ctx.beginPath(); footprint(v).forEach((q, i) => { const s2 = this.toS(q); i ? ctx.lineTo(s2.x, s2.y) : ctx.moveTo(s2.x, s2.y); }); ctx.closePath();
      ctx.fill(); ctx.stroke();
      if (sel?.type === 'volume' && sel.id === v.id) { ctx.strokeStyle = '#CE0019'; ctx.lineWidth = 2.5; ctx.stroke(); }
      if (S * Math.min(v.w, v.d) > 30) { ctx.fillStyle = '#fff'; ctx.font = '600 11px "Nunito Sans", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(v.name, c.x, c.y + 4); }
    }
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
    for (const l of p.landmarks || []) {
      const sl = this.toS(l), isSel = sel?.type === 'landmark' && sel.id === l.id;
      ctx.fillStyle = '#E6A200'; ctx.strokeStyle = isSel ? '#CE0019' : '#fff'; ctx.lineWidth = isSel ? 3 : 2;
      ctx.beginPath(); ctx.moveTo(sl.x, sl.y - 8); ctx.lineTo(sl.x + 8, sl.y); ctx.lineTo(sl.x, sl.y + 8); ctx.lineTo(sl.x - 8, sl.y); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#7A5500'; ctx.font = '800 11px "Nunito Sans", sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(l.name + (l.z ? ` (${l.z} m)` : ''), sl.x + 11, sl.y + 4);
    }
    for (const pin of p.pins3d || []) {
      const sp = this.toS(pin.pos);
      ctx.fillStyle = pinColorPlan(pin); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.rect(sp.x - 8, sp.y - 8, 16, 16); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '800 10px "Nunito Sans", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(pin.num, sp.x, sp.y + 3.5);
    }
    // photos classiques localisées (appareil + direction de visée)
    for (const ph of p.photos || []) {
      const q = photoPos(ph); if (!q) continue;
      const s = this.toS(q), yaw = photoYaw(ph);
      if (yaw != null) { ctx.fillStyle = 'rgba(22,118,159,.18)'; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.arc(s.x, s.y, 30, yaw - 0.4, yaw + 0.4); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = ph.cam ? '#16769F' : '#4A4D63'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(s.x - 9, s.y - 6, 18, 13, 3); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(s.x, s.y + 0.5, 3.2, 0, 7); ctx.fill();
    }
    if (this.tool === 'photoloc' && this.locStart) { const a = this.toS(this.locStart); ctx.strokeStyle = '#16769F'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(this.mouse.sx, this.mouse.sy); ctx.stroke(); ctx.fillStyle = '#16769F'; ctx.beginPath(); ctx.arc(a.x, a.y, 6, 0, 7); ctx.fill(); }
    for (const pp of p.photoPoints) {
      const s = this.toS(pp);
      const isSel = sel?.type === 'photo' && sel.id === pp.id;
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
    if (!opts.export) { this.drawDraft(); this.drawLayerEditing(); }
    this.drawNorthAndScale(opts.export);
  }

  drawDraft() {
    const { ctx } = this, d = this.draft, p = this.p, S = this.view.scale;
    const inf = d?.cur || (DRAFT_TOOLS.includes(this.tool) ? this.hover : null) || (this.drag?.kind === 'obj' ? this.hover : null);
    if (d?.pts) {
      const pts = [...d.pts, ...(d.cur ? [d.cur] : [])];
      ctx.strokeStyle = '#2E3142'; ctx.lineCap = 'square'; ctx.lineWidth = d.kind === 'wall' ? Math.max(2, p.settings.wallThickness * S) : 2;
      ctx.globalAlpha = .35; ctx.beginPath();
      d.pts.forEach((q, i) => { const s = this.toS(q); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); }); ctx.stroke();
      ctx.globalAlpha = 1; ctx.lineCap = 'butt';
      if (d.cur) {
        const a = this.toS(d.pts.at(-1)), b = this.toS(d.cur);
        ctx.strokeStyle = d.cur.color || '#131226'; ctx.lineWidth = d.cur.kind === 'axis' || d.cur.kind === 'lock' ? 3 : 2;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        if (d.kind === 'wall' && d.pts.length > 0) { ctx.globalAlpha = .25; ctx.lineWidth = Math.max(2, p.settings.wallThickness * S); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.globalAlpha = 1; }
        this.dimText(d.pts.at(-1), d.cur, this.typed ? this.typed + ' m' : fmtM(dist(d.pts.at(-1), d.cur)), 18);
        if (d.pts.length >= 2) this.angleArc(d.pts.at(-2), d.pts.at(-1), d.cur);
      }
      pts.slice(0, -1).forEach(q => this.handle(this.toS(q), '#2E3142'));
    }
    if ((d?.kind === 'rect' || d?.kind === 'volume') && d.cur) {
      const a = this.toS(d.a), b = this.toS(d.cur);
      ctx.fillStyle = d.kind === 'rect' ? 'rgba(216,203,181,.45)' : 'rgba(140,123,107,.4)';
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.strokeStyle = '#2E3142'; ctx.lineWidth = 2; ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      this.dimText({ x: d.a.x, y: Math.min(d.a.y, d.cur.y) }, { x: d.cur.x, y: Math.min(d.a.y, d.cur.y) }, fmtM(Math.abs(d.cur.x - d.a.x)), -16);
      this.dimText({ x: Math.max(d.a.x, d.cur.x), y: d.a.y }, { x: Math.max(d.a.x, d.cur.x), y: d.cur.y }, fmtM(Math.abs(d.cur.y - d.a.y)), (d.cur.y > d.a.y ? -1 : 1) * 16);
    }
    if (d?.kind === 'dim' && d.cur) this.dimLine({ a: d.a, b: d.cur, offset: 0.3 }, true);
    if (inf && inf.kind && inf.kind !== 'free') {
      const s = this.toS(inf);
      for (const g of [inf.guide, ...(inf.guides || [])].filter(Boolean)) {
        const a = this.toS(g.a); ctx.strokeStyle = g.color; ctx.lineWidth = 1; ctx.setLineDash([2, 4]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(s.x, s.y); ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.fillStyle = inf.color || '#131226'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath();
      if (inf.kind === 'end') ctx.arc(s.x, s.y, 6, 0, 7); else if (inf.kind === 'mid') { ctx.moveTo(s.x, s.y - 7); ctx.lineTo(s.x + 6, s.y + 4); ctx.lineTo(s.x - 6, s.y + 4); ctx.closePath(); } else ctx.rect(s.x - 4, s.y - 4, 8, 8);
      ctx.fill(); ctx.stroke();
      if (inf.label) {
        ctx.font = '700 11px "Nunito Sans", sans-serif'; ctx.textAlign = 'left';
        const tw = ctx.measureText(inf.label).width;
        ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.fillRect(s.x + 12, s.y + 10, tw + 10, 18);
        ctx.strokeStyle = inf.color || '#131226'; ctx.lineWidth = 1; ctx.strokeRect(s.x + 12.5, s.y + 10.5, tw + 9, 17);
        ctx.fillStyle = inf.color || '#131226'; ctx.fillText(inf.label, s.x + 17, s.y + 23);
      }
    }
  }
  angleArc(a, b, c) {
    const { ctx } = this;
    const sb = this.toS(b);
    const a1 = Math.atan2(a.y - b.y, a.x - b.x), a2 = Math.atan2(c.y - b.y, c.x - b.x);
    let deg = Math.abs((a2 - a1) * 180 / Math.PI) % 360; if (deg > 180) deg = 360 - deg;
    if (dist(b, c) * this.view.scale < 30) return;
    ctx.strokeStyle = Math.abs(deg - 90) < 0.5 ? C_PERP : '#868AA0'; ctx.lineWidth = 1;
    let diff = a2 - a1; while (diff > Math.PI) diff -= 2 * Math.PI; while (diff < -Math.PI) diff += 2 * Math.PI;
    ctx.beginPath(); ctx.arc(sb.x, sb.y, 22, a1, a2, diff < 0); ctx.stroke();
    const mid = a1 + diff / 2;
    ctx.font = '700 10px "Nunito Sans", sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = ctx.strokeStyle;
    ctx.fillText(deg.toFixed(deg % 1 ? 1 : 0) + '°', sb.x + Math.cos(mid) * 36, sb.y + Math.sin(mid) * 36 + 3);
  }

  drawGrid() {
    const { ctx } = this, S = this.view.scale;
    const tl = this.toW(0, 0), br = this.toW(this.w, this.h);
    const step = S > 40 ? 0.5 : S > 15 ? 1 : S > 4 ? 5 : 10;
    ctx.lineWidth = 1;
    for (let x = Math.floor(tl.x / step) * step; x <= br.x; x += step) {
      const sx = Math.round(this.view.ox + x * S) + .5;
      ctx.strokeStyle = Math.abs(x) < 1e-6 ? '#F0B5BC' : Math.abs(x % 5) < 1e-6 ? '#D9DCE6' : (Math.abs(x % 1) < 1e-6 ? '#E8EAF0' : '#F1F2F6');
      ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, this.h); ctx.stroke();
    }
    for (let y = Math.floor(tl.y / step) * step; y <= br.y; y += step) {
      const sy = Math.round(this.view.oy + y * S) + .5;
      ctx.strokeStyle = Math.abs(y) < 1e-6 ? '#B5DDBD' : Math.abs(y % 5) < 1e-6 ? '#D9DCE6' : (Math.abs(y % 1) < 1e-6 ? '#E8EAF0' : '#F1F2F6');
      ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(this.w, sy); ctx.stroke();
    }
  }
  drawNorthAndScale(exp) {
    const { ctx } = this;
    const S = this.view.scale;
    const opts = [0.5, 1, 2, 5, 10, 20, 50, 100];
    const L = opts.find(v => v * S > 70) || 100;
    const x0 = exp ? this.w - 20 - L * S : this.w - 250 - L * S, y0 = this.h - 22;
    ctx.fillStyle = '#131226'; ctx.fillRect(x0, y0, L * S / 2, 5);
    ctx.fillStyle = '#fff'; ctx.fillRect(x0 + L * S / 2, y0, L * S / 2, 5);
    ctx.strokeStyle = '#131226'; ctx.lineWidth = 1; ctx.strokeRect(x0 + .5, y0 + .5, L * S, 5);
    ctx.fillStyle = '#131226'; ctx.font = '600 11px "Nunito Sans", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('0', x0, y0 - 4); ctx.fillText(L + ' m', x0 + L * S, y0 - 4);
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

// ---------------------------------------------------------------- utilitaires
export function photoPos(ph) { return ph.cam ? { x: ph.cam.pos[0], y: ph.cam.pos[2] } : ph.x != null ? { x: ph.x, y: ph.y } : null; }
export function photoYaw(ph) {
  if (ph.cam) { const [x, y, z, w] = ph.cam.quat; const fx = -(2 * (x * z + w * y)), fz = -(1 - 2 * (x * x + y * y)); return Math.atan2(fz, fx); }
  return ph.yaw ?? null;
}
function nearest(list, m, tol) { let best = null, bd = tol; for (const q of list) { const d = dist(q, m); if (d < bd) { bd = d; best = q; } } return best; }
function norm(v) { const L = Math.hypot(v.x, v.y) || 1; return { x: v.x / L, y: v.y / L }; }
export function volCorners(v) { return v.kind === 'cyl' && !v.parts?.length ? [] : footprint(v); }
const fmtNum = (v) => (Math.round(v * 100) / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
// « 4,5;3,2 » « 4.5;3.2 » « 4,5 x 3,2 » « 4.5 3.2 » → [4.5, 3.2]
export function parseDims(s) {
  s = String(s).trim();
  let parts;
  if (s.includes(';')) parts = s.split(';');
  else if (/[xX*]/.test(s)) parts = s.split(/[xX*]/);
  else if (/\s/.test(s)) parts = s.split(/\s+/);
  else parts = [s];
  return parts.map(x => parseFloat(x.trim().replace(',', '.'))).filter(v => isFinite(v) && v > 0);
}
