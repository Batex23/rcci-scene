// Éditeur de croquis : formes modifiables à tout moment (sélection, déplacement, poignées, texte)
// et, quand l'image vient de la maquette / d'une photo calée, croquis 3D dans la perspective de l'image.
import * as THREE from 'three';
import { h, modal } from './ui.js';
import { camFromDesc } from './view3d.js';

const COLORS = ['#CE0019', '#021F5F', '#131226', '#E6A200', '#4D915E', '#16769F', '#FFFFFF'];
const uid = () => 's' + Math.random().toString(36).slice(2, 9);
const fmtM = (v) => (Math.round(v * 100) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 }) + ' m';

// opts : { title, background (url), shapes, camera (description), width, height }
// renvoie { blob, shapes, w, h } ou null
export async function openSketch({ title = 'Croquis', background = null, shapes: initial = [], camera = null, width = 1400, height = 900 } = {}) {
  let bg = null;
  if (background) { bg = new Image(); bg.src = background; await bg.decode().catch(() => { bg = null; }); }
  if (bg) { const k = Math.min(1, 1800 / bg.naturalWidth); width = Math.round(bg.naturalWidth * k); height = Math.round(bg.naturalHeight * k); }
  const cam = camera ? camFromDesc({ ...camera, aspect: width / height }) : null;

  const canvas = h('canvas', { class: 'sketch-canvas', width, height, tabindex: 0 });
  const ctx = canvas.getContext('2d');
  const wrap = h('div', { class: 'sketch-stage' }, canvas);
  let shapes = JSON.parse(JSON.stringify(initial || []));
  const undo = [], redo = [];
  const snap = () => { undo.push(JSON.stringify(shapes)); if (undo.length > 80) undo.shift(); redo.length = 0; };
  const st = { tool: 'select', color: COLORS[0], size: 4, cur: null, sel: null, drag: null, grid: !!cam, z0: 0 };

  // ---------------------------------------------------------------- perspective
  const proj = (p) => { const v = new THREE.Vector3(p[0], p[1], p[2]).project(cam); return { x: (v.x + 1) / 2 * width, y: (1 - v.y) / 2 * height, ok: v.z < 1 && v.z > -1 }; };
  const rayAt = (pt) => { const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(pt.x / width * 2 - 1, -(pt.y / height * 2 - 1)), cam); return rc.ray; };
  const onPlane = (pt, y0 = st.z0) => { const r = rayAt(pt); if (Math.abs(r.direction.y) < 1e-6) return null; const t = (y0 - r.origin.y) / r.direction.y; if (t <= 0) return null; const q = r.origin.clone().add(r.direction.clone().multiplyScalar(t)); return [q.x, y0, q.z]; };
  const heightAt = (pt, base) => { // hauteur sur la verticale passant par base
    const r = rayAt(pt), o = r.origin, d = r.direction, B = new THREE.Vector3(base[0], base[1], base[2]), n = new THREE.Vector3(0, 1, 0);
    const w0 = B.clone().sub(o), b = n.dot(d), dd = n.dot(w0), ee = d.dot(w0), den = 1 - b * b; if (den < 1e-5) return 0;
    return (b * ee - dd) / den;
  };
  const boxCorners = (s) => { // A, B (arête), C (profondeur), hauteur
    const [A, B, C] = s.w; if (!B) return null;
    const ux = [B[0] - A[0], B[2] - A[2]], L = Math.hypot(ux[0], ux[1]) || 1e-6; ux[0] /= L; ux[1] /= L;
    const n = [-ux[1], ux[0]]; const d = C ? (C[0] - B[0]) * n[0] + (C[2] - B[2]) * n[1] : 0;
    const y = A[1];
    return { base: [A, B, [B[0] + n[0] * d, y, B[2] + n[1] * d], [A[0] + n[0] * d, y, A[2] + n[1] * d]], L, d: Math.abs(d) };
  };

  // ---------------------------------------------------------------- dessin
  function strokeStyle(s) { ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = s.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; }
  function label(txt, x, y, color) {
    ctx.font = '800 13px "Nunito Sans", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(txt).width; ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fillRect(x - tw / 2 - 4, y - 9, tw + 8, 18);
    ctx.fillStyle = color; ctx.fillText(txt, x, y); ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
  }
  function poly(pts, close) { ctx.beginPath(); pts.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); if (close) ctx.closePath(); ctx.stroke(); }
  function drawShape(s) {
    strokeStyle(s);
    const P = s.pts || [], a = P[0], b = P.at(-1);
    switch (s.tool) {
      case 'pen': ctx.beginPath(); P.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.stroke(); break;
      case 'line': ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); break;
      case 'arrow': {
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        const ang = Math.atan2(b.y - a.y, b.x - a.x), L = 10 + s.size * 3;
        ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - L * Math.cos(ang - 0.4), b.y - L * Math.sin(ang - 0.4)); ctx.lineTo(b.x - L * Math.cos(ang + 0.4), b.y - L * Math.sin(ang + 0.4)); ctx.closePath(); ctx.fill(); break;
      }
      case 'rect': ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); break;
      case 'ellipse': ctx.beginPath(); ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2 || 1, Math.abs(b.y - a.y) / 2 || 1, 0, 0, Math.PI * 2); ctx.stroke(); break;
      case 'text': {
        const fs = 12 + s.size * 3;
        ctx.font = `700 ${fs}px "Nunito Sans", sans-serif`; ctx.textBaseline = 'top';
        const tw = ctx.measureText(s.text).width; s._bb = { x: a.x - 4, y: a.y - 3, w: tw + 8, h: fs + 6 };
        ctx.fillStyle = s.color === '#FFFFFF' ? 'rgba(19,18,38,.7)' : 'rgba(255,255,255,.85)'; ctx.fillRect(s._bb.x, s._bb.y, s._bb.w, s._bb.h);
        ctx.fillStyle = s.color; ctx.fillText(s.text, a.x, a.y); ctx.textBaseline = 'alphabetic'; break;
      }
      case 'num': {
        const r = 12 + s.size * 1.5;
        ctx.beginPath(); ctx.arc(a.x, a.y, r, 0, Math.PI * 2); ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
        ctx.fillStyle = s.color === '#FFFFFF' ? '#131226' : '#fff'; ctx.font = `800 ${r * 1.1}px "Nunito Sans", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(s.text, a.x, a.y + 1); ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic'; s._bb = { x: a.x - r, y: a.y - r, w: 2 * r, h: 2 * r }; break;
      }
      // --- croquis 3D (coordonnées monde) ---
      case 'p-line': {
        if (!cam || s.w.length < 2) break; const A = proj(s.w[0]), B = proj(s.w[1]);
        poly([A, B]); if (s.dims !== false) label(fmtM(Math.hypot(s.w[1][0] - s.w[0][0], s.w[1][2] - s.w[0][2], s.w[1][1] - s.w[0][1])), (A.x + B.x) / 2, (A.y + B.y) / 2 - 12, s.color); break;
      }
      case 'p-rect': {
        if (!cam || s.w.length < 2) break; const [A, C] = s.w, y = A[1];
        const Q = [A, [C[0], y, A[2]], C, [A[0], y, C[2]]].map(proj); ctx.globalAlpha = .18; ctx.beginPath(); Q.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1; poly(Q, true);
        if (s.dims !== false) { label(fmtM(Math.abs(C[0] - A[0])), (Q[0].x + Q[1].x) / 2, (Q[0].y + Q[1].y) / 2 - 12, s.color); label(fmtM(Math.abs(C[2] - A[2])), (Q[1].x + Q[2].x) / 2 + 10, (Q[1].y + Q[2].y) / 2, s.color); }
        break;
      }
      case 'p-wall': {
        if (!cam || s.w.length < 2) break; const [A, B] = s.w, H = s.h || 0;
        const Q = [A, B, [B[0], B[1] + H, B[2]], [A[0], A[1] + H, A[2]]].map(proj);
        ctx.globalAlpha = .18; ctx.beginPath(); Q.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1; poly(Q, true);
        if (s.dims !== false) { label(fmtM(Math.hypot(B[0] - A[0], B[2] - A[2])), (Q[0].x + Q[1].x) / 2, (Q[0].y + Q[1].y) / 2 + 12, s.color); if (H) label('H ' + fmtM(H), (Q[1].x + Q[2].x) / 2 + 14, (Q[1].y + Q[2].y) / 2, s.color); }
        break;
      }
      case 'p-box': {
        if (!cam || s.w.length < 2) break; const bc = boxCorners(s); if (!bc) break; const H = s.h || 0;
        const base = bc.base.map(proj), top = bc.base.map(q => proj([q[0], q[1] + H, q[2]]));
        ctx.globalAlpha = .12; ctx.beginPath(); top.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
        poly(base, true); if (H) { poly(top, true); base.forEach((q, i) => poly([q, top[i]])); }
        if (s.dims !== false) { label(fmtM(bc.L), (base[0].x + base[1].x) / 2, (base[0].y + base[1].y) / 2 + 12, s.color); if (bc.d > 0.01) label(fmtM(bc.d), (base[1].x + base[2].x) / 2 + 12, (base[1].y + base[2].y) / 2, s.color); if (H) label('H ' + fmtM(H), (base[2].x + top[2].x) / 2 + 16, (base[2].y + top[2].y) / 2, s.color); }
        break;
      }
    }
  }
  function drawGrid() {
    if (!cam || !st.grid) return;
    const c = onPlane({ x: width / 2, y: height * 0.75 }) || [cam.position.x, st.z0, cam.position.z];
    const cx = Math.round(c[0]), cz = Math.round(c[2]);
    ctx.save(); ctx.lineWidth = 1;
    for (let k = -10; k <= 10; k++) {
      ctx.strokeStyle = k === 0 ? 'rgba(206,0,25,.55)' : 'rgba(0,229,255,.35)';
      seg3([cx + k, st.z0, cz - 10], [cx + k, st.z0, cz + 10]);
      ctx.strokeStyle = k === 0 ? 'rgba(42,157,58,.6)' : 'rgba(0,229,255,.35)';
      seg3([cx - 10, st.z0, cz + k], [cx + 10, st.z0, cz + k]);
    }
    ctx.restore();
  }
  function seg3(a, b) { // segment 3D découpé pour rester devant la caméra
    const N = 20; let prev = null; ctx.beginPath();
    for (let i = 0; i <= N; i++) { const t = i / N, q = proj([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); if (q.ok) { prev ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); prev = q; } else prev = null; }
    ctx.stroke();
  }
  function paint() {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
    if (bg) ctx.drawImage(bg, 0, 0, width, height);
    else { ctx.strokeStyle = '#EEF0F5'; ctx.lineWidth = 1; for (let x = 0; x < width; x += 25) { ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, height); ctx.stroke(); } for (let y = 0; y < height; y += 25) { ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(width, y + .5); ctx.stroke(); } }
    drawGrid();
    shapes.forEach(drawShape);
    if (st.cur) drawShape(st.cur);
    const s = shapes.find(x => x.id === st.sel);
    if (s) { const bb = bounds(s); ctx.save(); ctx.strokeStyle = '#16769F'; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5; ctx.strokeRect(bb.x - 6, bb.y - 6, bb.w + 12, bb.h + 12); ctx.restore(); handles(s).forEach(hd => { ctx.fillStyle = '#fff'; ctx.strokeStyle = '#16769F'; ctx.lineWidth = 2; ctx.fillRect(hd.x - 5, hd.y - 5, 10, 10); ctx.strokeRect(hd.x - 5, hd.y - 5, 10, 10); }); }
  }
  function screenPts(s) {
    if (!s.tool.startsWith('p-')) return s.pts;
    if (s.tool === 'p-box') { const bc = boxCorners(s); if (!bc) return s.w.map(proj); return [...bc.base, ...bc.base.map(q => [q[0], q[1] + (s.h || 0), q[2]])].map(proj); }
    if (s.tool === 'p-wall') { const [A, B] = s.w, H = s.h || 0; return [A, B, [B[0], B[1] + H, B[2]], [A[0], A[1] + H, A[2]]].map(proj); }
    if (s.tool === 'p-rect') { const [A, C] = s.w; return [A, [C[0], A[1], A[2]], C, [A[0], A[1], C[2]]].map(proj); }
    return s.w.map(proj);
  }
  function bounds(s) {
    if (s._bb && (s.tool === 'text' || s.tool === 'num')) return s._bb;
    const P = screenPts(s); const xs = P.map(q => q.x), ys = P.map(q => q.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  function handles(s) {
    if (['line', 'arrow', 'rect', 'ellipse'].includes(s.tool)) return [{ ...s.pts[0], k: 0 }, { ...s.pts.at(-1), k: 1 }];
    if (s.tool === 'p-line' || s.tool === 'p-rect') return s.w.map((q, k) => ({ ...proj(q), k }));
    return [];
  }
  function hit(pt) {
    for (let i = shapes.length - 1; i >= 0; i--) {
      const s = shapes[i], bb = bounds(s), tol = 8 + s.size;
      if (pt.x < bb.x - tol || pt.x > bb.x + bb.w + tol || pt.y < bb.y - tol || pt.y > bb.y + bb.h + tol) continue;
      if (['text', 'num', 'rect', 'ellipse', 'p-rect', 'p-wall', 'p-box'].includes(s.tool)) return s;
      const P = screenPts(s);
      for (let k = 0; k < P.length - 1; k++) if (segD(pt, P[k], P[k + 1]) < tol) return s;
    }
    return null;
  }

  // ---------------------------------------------------------------- interactions
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * width / r.width, y: (e.clientY - r.top) * height / r.height }; };
  let textInput = null;
  function editText(s, isNew) {
    closeText();
    const r = canvas.getBoundingClientRect(), k = r.width / width;
    const inp = h('input', { class: 'sketch-text', value: s.text || '', style: { left: (s.pts[0].x * k) + 'px', top: (s.pts[0].y * k - 4) + 'px', color: s.color, fontSize: Math.max(13, (12 + s.size * 3) * k) + 'px' } });
    wrap.append(inp); textInput = { inp, s, isNew };
    let ready = false;
    setTimeout(() => { inp.focus(); inp.select(); ready = true; }, 60);
    inp.addEventListener('pointerdown', ev => ev.stopPropagation());
    inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') closeText(); if (ev.key === 'Escape') { inp.value = s.text || ''; closeText(); } });
    inp.addEventListener('blur', () => { if (ready) closeText(); });
  }
  function closeText() {
    if (!textInput) return; const { inp, s, isNew } = textInput; textInput = null;
    const v = inp.value.trim(); inp.remove();
    if (!v) { if (isNew) shapes = shapes.filter(x => x !== s); }
    else { if (!isNew && v !== s.text) snap(); s.text = v; }
    paint();
  }
  canvas.addEventListener('dblclick', e => { const s = hit(pos(e)); if (s?.tool === 'text') { st.sel = s.id; editText(s, false); } });
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId); canvas.focus();
    const p = pos(e);
    if (st.tool === 'select') {
      const s = shapes.find(x => x.id === st.sel);
      const hd = s && handles(s).find(q => Math.hypot(q.x - p.x, q.y - p.y) < 9);
      if (hd) { snap(); st.drag = { kind: 'handle', s, k: hd.k, start: p }; return; }
      const t = hit(p); st.sel = t?.id || null; syncProps();
      if (t) { snap(); st.drag = { kind: 'move', s: t, start: p, orig: JSON.parse(JSON.stringify(t)), w0: t.w ? onPlane(p, t.w[0][1]) : null }; }
      paint(); return;
    }
    if (st.tool === 'text') { snap(); const s = { id: uid(), tool: 'text', color: st.color, size: st.size, pts: [p], text: '' }; shapes.push(s); st.sel = s.id; paint(); editText(s, true); return; }
    if (st.tool === 'num') { snap(); const n = shapes.filter(s => s.tool === 'num').length + 1; const s = { id: uid(), tool: 'num', color: st.color, size: st.size, pts: [p], text: String(n) }; shapes.push(s); st.sel = s.id; paint(); return; }
    if (st.tool.startsWith('p-')) { perspClick(p); return; }
    st.cur = { id: uid(), tool: st.tool, color: st.color, size: st.size, pts: [p, p] };
  });
  canvas.addEventListener('pointermove', e => {
    const p = pos(e);
    if (st.drag) {
      const d = st.drag, s = d.s, dx = p.x - d.start.x, dy = p.y - d.start.y;
      if (d.kind === 'move') {
        if (s.pts) s.pts = d.orig.pts.map(q => ({ x: q.x + dx, y: q.y + dy }));
        if (s.w && d.w0) { const w1 = onPlane(p, d.orig.w[0][1]); if (w1) { const ox = w1[0] - d.w0[0], oz = w1[2] - d.w0[2]; s.w = d.orig.w.map(q => [q[0] + ox, q[1], q[2] + oz]); } }
      } else {
        if (s.pts) { if (d.k === 0) s.pts[0] = p; else s.pts[s.pts.length - 1] = p; }
        if (s.w) { const q = onPlane(p, s.w[d.k][1]); if (q) s.w[d.k] = q; }
      }
      paint(); return;
    }
    if (st.cur) {
      if (st.cur.tool === 'pen') st.cur.pts.push(p);
      else if (st.cur.pts) st.cur.pts[1] = e.shiftKey ? constrain(st.cur.pts[0], p, st.cur.tool) : p;
      else perspMove(p);
      paint();
    }
  });
  canvas.addEventListener('pointerup', () => {
    if (st.drag) { st.drag = null; paint(); return; }
    if (st.cur && st.cur.pts) { const s = st.cur; st.cur = null; const a = s.pts[0], b = s.pts.at(-1); if (s.tool === 'pen' || Math.hypot(b.x - a.x, b.y - a.y) > 3) { snap(); shapes.push(s); st.sel = s.id; } paint(); }
  });
  function constrain(a, b, tool) {
    if (tool === 'rect' || tool === 'ellipse') { const m = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)); return { x: a.x + Math.sign(b.x - a.x) * m, y: a.y + Math.sign(b.y - a.y) * m }; }
    const ang = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) * (Math.PI / 4), L = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: a.x + Math.cos(ang) * L, y: a.y + Math.sin(ang) * L };
  }
  // croquis 3D : clics successifs
  function perspClick(p) {
    const need = { 'p-line': 2, 'p-rect': 2, 'p-wall': 3, 'p-box': 4 }[st.tool];
    if (!st.cur) { const q = onPlane(p); if (!q) return; st.cur = { id: uid(), tool: st.tool, color: st.color, size: st.size, w: [q, q], h: 0, step: 1 }; paint(); return; }
    const c = st.cur; c.step++;
    if (c.step >= need) { snap(); shapes.push(c); st.sel = c.id; st.cur = null; paint(); return; }
    if (c.tool === 'p-box' && c.step === 2) c.w.push(c.w[1].slice());
    paint();
  }
  function perspMove(p) {
    const c = st.cur;
    if (c.tool === 'p-wall' && c.step >= 2) { c.h = Math.max(0, heightAt(p, c.w[1]) - c.w[1][1]); return; }
    if (c.tool === 'p-box' && c.step >= 3) { c.h = Math.max(0, heightAt(p, c.w[2] ? boxCorners(c).base[2] : c.w[1]) - c.w[0][1]); return; }
    const q = onPlane(p); if (!q) return;
    c.w[c.step] = q;
  }
  const keyH = (e) => {
    if (textInput || !document.body.contains(canvas)) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && st.sel) { snap(); shapes = shapes.filter(s => s.id !== st.sel); st.sel = null; paint(); e.preventDefault(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { doUndo(); e.preventDefault(); }
    if (e.key === 'Escape' && st.cur) { st.cur = null; paint(); e.stopPropagation(); }
  };
  document.addEventListener('keydown', keyH, true);
  const doUndo = () => { if (!undo.length) return; redo.push(JSON.stringify(shapes)); shapes = JSON.parse(undo.pop()); st.sel = null; paint(); };
  const doRedo = () => { if (!redo.length) return; undo.push(JSON.stringify(shapes)); shapes = JSON.parse(redo.pop()); paint(); };

  // ---------------------------------------------------------------- barre d'outils
  const tools = [['select', '⬚ Sélection'], ['pen', '✎ Main levée'], ['line', '╱ Trait'], ['arrow', '➜ Flèche'], ['rect', '▭ Rectangle'], ['ellipse', '◯ Ellipse'], ['text', 'T Texte'], ['num', '① Repère']];
  const ptools = [['p-line', '⟋ Ligne au sol'], ['p-rect', '▱ Rectangle au sol'], ['p-wall', '▯ Panneau vertical'], ['p-box', '⬚ Boîte 3D']];
  const toolBtn = ([id, label]) => h('button', { class: 'btn small' + (st.tool === id ? ' on' : ''), 'data-tool': id, onclick: () => { st.tool = id; st.cur = null; bar.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === id)); canvas.style.cursor = id === 'select' ? 'default' : 'crosshair'; hint.textContent = HINTS[id] || ''; paint(); } }, label);
  const HINTS = {
    select: 'Cliquez une forme pour la sélectionner : glissez pour la déplacer, tirez les poignées, double-cliquez un texte pour le modifier, Suppr pour l\'effacer. Couleur et épaisseur s\'appliquent à la forme sélectionnée.',
    'p-line': 'Ligne au sol : 2 clics. La longueur réelle s\'affiche.', 'p-rect': 'Rectangle au sol : 2 angles opposés.',
    'p-wall': 'Panneau vertical : 2 points au sol, puis montez la souris pour la hauteur et cliquez.', 'p-box': 'Boîte 3D : 2 angles au sol, la profondeur, puis la hauteur.',
    text: 'Cliquez puis tapez le texte (Entrée pour valider).', pen: 'Maj = trait droit pour les autres outils.',
  };
  const colorBtns = h('div', { class: 'swatches' }, COLORS.map(c => h('button', { style: { background: c }, class: c === st.color ? 'on' : '', title: c, onclick: (e) => { st.color = c; colorBtns.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); const s = shapes.find(x => x.id === st.sel); if (s) { snap(); s.color = c; paint(); } } })));
  const sizeIn = h('input', { type: 'range', min: 1, max: 20, value: st.size, style: { width: '90px' }, oninput: e => { st.size = +e.target.value; const s = shapes.find(x => x.id === st.sel); if (s) { s.size = st.size; paint(); } } });
  function syncProps() { const s = shapes.find(x => x.id === st.sel); if (!s) return; sizeIn.value = s.size; colorBtns.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.title === s.color)); }
  const hint = h('div', { class: 'hint' }, HINTS.select);
  const bar = h('div', { class: 'sketch-tools' },
    tools.map(toolBtn),
    h('span', { style: { width: '6px' } }), colorBtns, h('span', { class: 'hint' }, 'Épaisseur'), sizeIn,
    h('button', { class: 'btn small', title: 'Annuler (Ctrl+Z)', onclick: doUndo }, '↶'), h('button', { class: 'btn small', title: 'Rétablir', onclick: doRedo }, '↷'),
    h('button', { class: 'btn small danger', onclick: () => { if (!st.sel) return; snap(); shapes = shapes.filter(s => s.id !== st.sel); st.sel = null; paint(); } }, 'Supprimer la forme'),
    h('button', { class: 'btn small danger', onclick: () => { snap(); shapes = []; st.sel = null; paint(); } }, 'Tout effacer'));
  const pbar = cam ? h('div', { class: 'sketch-tools persp' }, h('b', { class: 'hint', style: { color: 'var(--bleu)' } }, 'Croquis 3D :'), ptools.map(toolBtn),
    h('label', { class: 'hint', style: { display: 'flex', gap: '4px', alignItems: 'center' } }, h('input', { type: 'checkbox', checked: st.grid, onchange: e => { st.grid = e.target.checked; paint(); } }), 'grille au sol'),
    h('label', { class: 'hint', style: { display: 'flex', gap: '4px', alignItems: 'center' } }, 'plan de travail à', h('input', { type: 'number', step: 0.05, value: 0, style: { width: '70px' }, onchange: e => { st.z0 = parseFloat(e.target.value) || 0; paint(); } }), 'm')) : null;
  paint();

  const body = h('div', { class: 'sketch-wrap' }, bar, pbar, wrap, hint);
  const ok = await modal({ title, body, large: true, actions: [{ label: 'Annuler', value: false }, { label: 'Enregistrer le croquis', class: 'primary', value: true }] });
  document.removeEventListener('keydown', keyH, true);
  if (!ok) return null;
  closeText(); st.cur = null; st.sel = null; paint();
  shapes.forEach(s => delete s._bb);
  const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
  return { blob, shapes, w: width, h: height };
}

function segD(p, a, b) { const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1; let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); }
