// Calage d'une photo classique (non 360°) sur la maquette : on glisse les angles de la maquette
// sur les mêmes angles de la photo ; position, orientation et focale de l'appareil sont calculées.
import * as THREE from 'three';
import { h, modal, toast } from './ui.js';
import { blobURL } from './db.js';
import { calibCandidates, nelderMead } from './pano.js';
import { volParts, partEdges, toWorld } from './mesh.js';

const W3 = (W) => new THREE.Vector3(W.x, W.z, W.y); // plan → three

export async function calibratePhoto(app, photo) {
  const p = app.p;
  const img = new Image(); img.src = await blobURL(photo.blobId); await img.decode();
  const aspect = img.naturalWidth / img.naturalHeight;
  const dispW = Math.min(window.innerWidth - 120, 1250), dispH = Math.round(dispW / aspect);
  const H = Math.min(dispH, window.innerHeight - 280), Wd = Math.round(H * aspect);
  const canvas = h('canvas', { width: Wd * 2, height: H * 2, style: { width: Wd + 'px', height: H + 'px' }, class: 'pc-canvas' });
  const ctx = canvas.getContext('2d');
  const layer = h('div', { class: 'pc-layer', style: { width: Wd + 'px', height: H + 'px' } });
  const stage = h('div', { class: 'pc-stage', style: { width: Wd + 'px', height: H + 'px' } }, canvas, layer);

  // état de la caméra : position (repère three), lacet, tangage, roulis, focale verticale
  const fromDesc = (d) => { const q = new THREE.Quaternion().fromArray(d.quat); const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); return { x: d.pos[0], y: d.pos[1], z: d.pos[2], yaw: e.y, pitch: e.x, roll: e.z, fov: d.fov }; };
  let S = photo.cam ? fromDesc(photo.cam) : fromDesc({ ...app.v3.camDesc() });
  if (!photo.cam) S.fov = Math.min(80, Math.max(30, app.v3.camera.fov));
  let calib = JSON.parse(JSON.stringify(photo.calib || []));
  const opts = { lockFov: false, alpha: 0.85 };
  const cam = new THREE.PerspectiveCamera(50, aspect, 0.02, 500);
  const apply = (s) => { cam.position.set(s.x, s.y, s.z); cam.quaternion.setFromEuler(new THREE.Euler(s.pitch, s.yaw, s.roll, 'YXZ')); cam.fov = s.fov; cam.updateMatrixWorld(); cam.updateProjectionMatrix(); };
  const ndc = (W, s) => { if (s) apply(s); const v = W3(W).project(cam); return { x: v.x, y: v.y, ok: v.z > -1 && v.z < 1 }; };
  const toPx = (n) => ({ x: (n.x + 1) / 2 * Wd, y: (1 - n.y) / 2 * H });

  // résolution
  function solve() {
    const n = calib.length; if (!n) return;
    const base = { ...S };
    const free = n >= 4 ? ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'fov'] : n >= 2 ? ['yaw', 'pitch', 'roll', 'fov'] : ['yaw', 'pitch'];
    const keys = free.filter(k => !(opts.lockFov && k === 'fov'));
    const steps = { x: .5, y: .3, z: .5, yaw: .1, pitch: .1, roll: .05, fov: 5 };
    const toS = (v) => { const s = { ...base }; keys.forEach((k, i) => s[k] = v[i]); return s; };
    const cost = (v) => {
      const s = toS(v); if (s.fov < 8 || s.fov > 120) return 1e6;
      apply(s); let c = 0;
      for (const k of calib) { const q = W3(k.W).project(cam); if (q.z <= -1 || q.z >= 1) { c += 10; continue; } const tx = k.u * 2 - 1, ty = 1 - k.v * 2; c += ((q.x - tx) * aspect) ** 2 + (q.y - ty) ** 2; }
      if (s.y < 0.05) c += (0.05 - s.y) * 10;
      return c;
    };
    let best = nelderMead(cost, keys.map(k => base[k]), keys.map(k => steps[k]), 1500);
    best = nelderMead(cost, best, keys.map(k => steps[k] / 4), 1000);
    S = toS(best);
  }
  const residuals = () => { apply(S); return calib.map(k => { const q = W3(k.W).project(cam); return Math.hypot((q.x - (k.u * 2 - 1)) / 2 * Wd, ((1 - k.v * 2) - q.y) / 2 * H); }); };

  // dessin : photo + maquette en filigrane
  let cands = calibCandidates(p);
  function draw() {
    apply(S);
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.drawImage(img, 0, 0, Wd, H);
    ctx.globalAlpha = opts.alpha;
    const seg = (A, B, col) => { const N = 12; ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.beginPath(); let prev = false; for (let i = 0; i <= N; i++) { const t = i / N; const v = W3({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, z: A.z + (B.z - A.z) * t }).project(cam); if (v.z > -1 && v.z < 1) { const q = toPx(v); prev ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); prev = true; } else prev = false; } ctx.stroke(); };
    for (const w of p.walls) {
      const a = { ...w.a, z: 0 }, b = { ...w.b, z: 0 }, at = { ...w.a, z: w.height }, bt = { ...w.b, z: w.height };
      seg(a, b, '#00E5FF'); seg(at, bt, '#00E5FF'); seg(a, at, '#00E5FF'); seg(b, bt, '#00E5FF');
    }
    for (const v of p.volumes) for (const part of volParts(v)) { const Wp = part.verts.map(q => toWorld(v, q)); for (const [a, b] of partEdges(part)) seg(Wp[a], Wp[b], '#FFD400'); }
    ctx.globalAlpha = 1;
    // points d'appui : trait entre position calculée et position voulue
    for (const k of calib) { const q = toPx(W3(k.W).project(cam)), t = { x: k.u * Wd, y: k.v * H }; ctx.strokeStyle = '#4D915E'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(t.x, t.y); ctx.stroke(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(t.x, t.y, 5, 0, 7); ctx.fill(); ctx.strokeStyle = '#4D915E'; ctx.stroke(); }
    dots();
    info();
  }
  function dots() {
    layer.innerHTML = '';
    const linked = new Set(calib.map(c => c.key));
    for (const c of cands) {
      const n = ndc(c.W); if (!n.ok) continue;
      const q = toPx(n); if (q.x < -10 || q.y < -10 || q.x > Wd + 10 || q.y > H + 10) continue;
      const el = h('div', { class: 'calib-dot ' + c.kind + (linked.has(c.key) ? ' linked' : ''), title: c.name ? 'Repère ' + c.name : 'Angle de la maquette', style: { left: q.x + 'px', top: q.y + 'px' } });
      if (c.name) el.dataset.name = c.name;
      el.addEventListener('pointerdown', ev => drag(ev, el, c));
      layer.append(el);
    }
  }
  function drag(ev, el, c) {
    ev.preventDefault(); el.setPointerCapture(ev.pointerId); el.classList.add('drag');
    const r = layer.getBoundingClientRect();
    const mv = (e) => { el.style.left = (e.clientX - r.left) + 'px'; el.style.top = (e.clientY - r.top) + 'px'; };
    const up = (e) => {
      el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up);
      if (Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) > 3) {
        calib = calib.filter(k => k.key !== c.key);
        calib.push({ key: c.key, W: { ...c.W }, name: c.name || null, u: (e.clientX - r.left) / Wd, v: (e.clientY - r.top) / H });
        solve();
      }
      draw();
    };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
  }
  const status = h('div', { class: 'pc-status' });
  function info() {
    const res = residuals(), n = calib.length;
    const txt = n === 0 ? 'Glissez un point de la maquette (cyan = pied de mur, violet = haut, jaune = repère) sur le même angle de la photo.'
      : n < 4 ? `${n} point(s) : orientation${n >= 2 ? ' et focale' : ''} calées. À partir de 4 points, la position de l'appareil est aussi calculée.`
        : `${n} points : position, orientation et focale calculées.`;
    status.innerHTML = '';
    status.append(h('b', {}, txt), n ? h('span', { class: 'hint' }, ` Écart moyen ${(res.reduce((a, b) => a + b, 0) / n).toFixed(1)} px · focale ${S.fov.toFixed(1)}° vertical · appareil à ${S.y.toFixed(2)} m du sol`) : null);
  }
  const alpha = h('input', { type: 'range', min: 0, max: 1, step: .05, value: opts.alpha, style: { width: '110px' }, oninput: e => { opts.alpha = +e.target.value; draw(); } });
  const bar = h('div', { class: 'sketch-tools' },
    h('button', { class: 'btn small', title: 'Placez d\'abord la vue 3D à peu près au point de prise de vue', onclick: () => { S = fromDesc(app.v3.camDesc()); S.fov = app.v3.camera.fov; if (calib.length) solve(); draw(); } }, '⟲ Partir de la vue 3D actuelle'),
    h('label', { class: 'hint', style: { display: 'flex', gap: '4px', alignItems: 'center' } }, h('input', { type: 'checkbox', onchange: e => { opts.lockFov = e.target.checked; } }), 'focale connue (ne pas recalculer)'),
    h('label', { class: 'hint', style: { display: 'flex', gap: '4px', alignItems: 'center' } }, 'maquette', alpha),
    h('label', { class: 'hint', style: { display: 'flex', gap: '4px', alignItems: 'center' } }, h('input', { type: 'checkbox', onchange: e => { cands = calibCandidates(p, { withObjects: e.target.checked }); draw(); } }), 'angles des objets aussi'),
    h('button', { class: 'btn small danger', onclick: () => { calib = []; draw(); } }, 'Effacer les points'));
  draw();
  const body = h('div', { class: 'sketch-wrap' }, bar, h('p', { class: 'hint', style: { margin: 0 } }, 'Conseil : dans la vue 3D, placez-vous approximativement là où la photo a été prise avant d\'ouvrir le calage. Utilisez des points éloignés les uns des autres (angles au sol et en hauteur).'), stage, status);
  const ok = await modal({ title: 'Caler la photo sur la maquette', body, large: true, actions: [{ label: 'Annuler', value: false }, { label: 'Enregistrer le calage', class: 'primary', value: true }] });
  if (!ok) return false;
  apply(S);
  photo.cam = { pos: cam.position.toArray(), quat: cam.quaternion.toArray(), fov: S.fov, aspect };
  photo.calib = calib;
  toast('Photo calée : elle peut s\'ouvrir dans la vue 3D au bon point de vue et servir de fond aux croquis 3D.');
  return true;
}
