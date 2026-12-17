// Visionneuse 360° (équirectangulaire)
// - épingles (indices) posées sur la photo ; indices de la maquette et repères projetés
// - relevé de pièce : angles au sol cliqués → volumes reconstruits (échelle = hauteur de l'appareil)
// - calage : on glisse les angles de la maquette sur la photo → position, orientation et hauteur calculées
// - photo comparée (avant / après déblaiement…) en fondu, au même point de vue
import * as THREE from 'three';
import { blobURL } from './db.js';
import { dist } from './model.js';
import { pinColor } from './view3d.js';
import { volParts, partEdges, toWorld, toLocal, legacyParts } from './mesh.js';

// Direction monde (x, y = haut, z = y du plan) pour une longitude/latitude de la photo
export function panoDir(lon, lat, yaw = 0) {
  const t = yaw + lon;
  return new THREE.Vector3(Math.cos(t) * Math.cos(lat), Math.sin(lat), Math.sin(t) * Math.cos(lat));
}
// Point du monde {x, y (plan), z (hauteur)} → longitude/latitude dans la photo d'un point de vue
export function worldToLonLat(pose, W) {
  const dx = W.x - pose.x, dz = W.y - pose.y, dy = W.z - pose.camHeight;
  const c = Math.cos(-pose.yaw), s = Math.sin(-pose.yaw);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return { lon: Math.atan2(lz, lx), lat: Math.atan2(dy, Math.hypot(lx, lz)), d: Math.hypot(lx, lz, dy) };
}
const unit = (lon, lat) => [Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat)];
const angErr = (a, b) => { const u = unit(a.lon, a.lat), v = unit(b.lon, b.lat); return Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))); };

// Points d'appui proposés pour le calage : angles des murs (pied et tête) + repères
export function calibCandidates(p, { withObjects = false } = {}) {
  const out = new Map();
  const k = (v) => Math.round(v * 100) / 100;
  for (const w of p.walls) for (const e of [w.a, w.b]) for (const z of [0, w.height]) {
    const key = `c:${k(e.x)},${k(e.y)},${k(z)}`;
    if (!out.has(key)) out.set(key, { key, W: { x: e.x, y: e.y, z }, kind: z ? 'haut' : 'sol' });
  }
  for (const l of p.landmarks || []) out.set('lm:' + l.id, { key: 'lm:' + l.id, W: { x: l.x, y: l.y, z: l.z }, kind: 'repere', name: l.name });
  // sommets des objets 3D
  if (withObjects) for (const v of p.volumes) for (const part of volParts(v)) for (const q of part.verts) {
    if (out.size > 400) break;
    const W = toWorld(v, q), key = `v:${k(W.x)},${k(W.y)},${k(W.z)}`;
    if (!out.has(key)) out.set(key, { key, W, kind: W.z > 0.02 ? 'haut' : 'sol' });
  }
  return [...out.values()];
}

// Résolution de la pose (Nelder-Mead) à partir des correspondances photo ↔ maquette
export function solvePose(pp, calib, { lockHeight = false } = {}) {
  const n = calib.length;
  if (!n) return null;
  const pose0 = { x: pp.x, y: pp.y, yaw: pp.yaw, camHeight: pp.camHeight };
  if (n === 1) {
    const c = calib[0], pred = worldToLonLat(pose0, c.W);
    return { ...pose0, yaw: pose0.yaw + (pred.lon - c.lon) };
  }
  const freeH = n >= 3 && !lockHeight;
  const toPose = (v) => ({ yaw: v[0], x: v[1], y: v[2], camHeight: freeH ? v[3] : pose0.camHeight });
  // la caméra reste dans l'emprise des points d'appui (+ marge) et à une hauteur réaliste
  const xs = calib.map(c => c.W.x).concat(pose0.x), ys = calib.map(c => c.W.y).concat(pose0.y);
  const span = Math.max(4, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const bx = [Math.min(...xs) - span, Math.max(...xs) + span], by = [Math.min(...ys) - span, Math.max(...ys) + span];
  const cost = (v) => {
    const ps = toPose(v);
    let pen = 0;
    if (ps.camHeight < 0.2) pen += (0.2 - ps.camHeight) * 10; if (ps.camHeight > 4) pen += (ps.camHeight - 4) * 10;
    if (ps.x < bx[0]) pen += bx[0] - ps.x; if (ps.x > bx[1]) pen += ps.x - bx[1];
    if (ps.y < by[0]) pen += by[0] - ps.y; if (ps.y > by[1]) pen += ps.y - by[1];
    let s = 0; for (const c of calib) s += angErr(worldToLonLat(ps, c.W), c) ** 2;
    // légère préférence pour la position de départ (stabilise les cas à 2 points)
    s += 1e-5 * ((ps.x - pose0.x) ** 2 + (ps.y - pose0.y) ** 2);
    return s + pen * pen + pen;
  };
  // départ : orientation donnée par le premier point
  const start1 = solvePose(pp, [calib[0]]);
  const v0 = [start1.yaw, pose0.x, pose0.y, pose0.camHeight].slice(0, freeH ? 4 : 3);
  const steps = [0.15, 0.4, 0.4, 0.2];
  let best = nelderMead(cost, v0, steps.slice(0, v0.length), 600);
  // relance depuis l'orientation opposée pour éviter un minimum local
  const alt = nelderMead(cost, [v0[0] + Math.PI, ...v0.slice(1)], steps.slice(0, v0.length), 600);
  if (cost(alt) < cost(best)) best = alt;
  return toPose(best);
}
export function nelderMead(f, x0, step, iters) {
  const n = x0.length;
  let S = [x0.slice()];
  for (let i = 0; i < n; i++) { const x = x0.slice(); x[i] += step[i]; S.push(x); }
  let F = S.map(f);
  for (let it = 0; it < iters; it++) {
    const idx = F.map((v, i) => i).sort((a, b) => F[a] - F[b]); S = idx.map(i => S[i]); F = idx.map(i => F[i]);
    if (Math.abs(F[n] - F[0]) < 1e-12) break;
    const c = Array(n).fill(0); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += S[i][j] / n;
    const lerp = (t) => c.map((v, j) => v + t * (S[n][j] - v));
    const xr = lerp(-1), fr = f(xr);
    if (fr < F[0]) { const xe = lerp(-2), fe = f(xe); if (fe < fr) { S[n] = xe; F[n] = fe; } else { S[n] = xr; F[n] = fr; } }
    else if (fr < F[n - 1]) { S[n] = xr; F[n] = fr; }
    else { const xc = lerp(0.5), fc = f(xc); if (fc < F[n]) { S[n] = xc; F[n] = fc; } else { for (let i = 1; i <= n; i++) { S[i] = S[i].map((v, j) => S[0][j] + 0.5 * (v - S[0][j])); F[i] = f(S[i]); } } }
  }
  return S[F.indexOf(Math.min(...F))];
}

export const VERT = `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
export const FRAG = `uniform sampler2D map; uniform sampler2D map2; uniform float mixv; uniform float off2; uniform float bright; varying vec3 vDir;
const float PI = 3.141592653589793;
void main(){ vec3 d = normalize(vDir); float lon = atan(d.z, d.x); float lat = asin(clamp(d.y,-1.0,1.0));
 vec2 uv = vec2(lon/(2.0*PI)+0.5, lat/PI+0.5); vec4 c = texture2D(map, uv);
 if (mixv > 0.0) { vec2 uv2 = vec2(fract(uv.x - off2/(2.0*PI)), uv.y); c = mix(c, texture2D(map2, uv2), mixv); }
 gl_FragColor = vec4(c.rgb*bright, 1.0);
 #include <colorspace_fragment>
}`;

export async function loadTex(renderer, id) {
  const url = await blobURL(id);
  const tex = await new THREE.TextureLoader().loadAsync(url);
  tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.wrapS = THREE.RepeatWrapping; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

export class Pano {
  constructor(host, pinsLayer, app) {
    this.host = host; this.layer = pinsLayer; this.app = app;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    host.append(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.01, 200);
    this.mat = new THREE.ShaderMaterial({ uniforms: { map: { value: null }, map2: { value: null }, mixv: { value: 0 }, off2: { value: 0 }, bright: { value: 1 } }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false });
    this.sphere = new THREE.Mesh(new THREE.SphereGeometry(100, 96, 64), this.mat);
    this.scene.add(this.sphere);
    this.overlay = new THREE.Group(); this.scene.add(this.overlay);
    this.lon = 0; this.lat = 0;
    this.mode = 'nav';
    this.releve = null;
    this.showModel = false;
    this.pp = null;
    this._bind();
    new ResizeObserver(() => this.resize()).observe(host);
    const loop = () => { requestAnimationFrame(loop); if (!this.active || !this.pp) return; this.render(); };
    loop();
  }
  get p() { return this.app.p; }
  resize() {
    const r = this.host.getBoundingClientRect(); if (!r.width) return;
    this.renderer.setSize(r.width, r.height); this.w = r.width; this.h = r.height;
    this.camera.aspect = r.width / r.height; this.camera.updateProjectionMatrix();
  }
  setActive(a) { this.active = a; if (a) this.resize(); }

  async load(pp) {
    this.pp = pp; this.releve = null;
    this.layer.innerHTML = '';
    if (!pp?.photoBlobId) { this.mat.uniforms.map.value = null; this.buildOverlay(); return false; }
    if (this.texId !== pp.photoBlobId) {
      const tex = await loadTex(this.renderer, pp.photoBlobId);
      this.mat.uniforms.map.value?.dispose();
      this.mat.uniforms.map.value = tex; this.texId = pp.photoBlobId;
    }
    await this.loadCompare();
    this.buildOverlay();
    return true;
  }
  async loadCompare() {
    const c = this.pp?.compare;
    if (c?.blobId && this.tex2Id !== c.blobId) {
      const t = await loadTex(this.renderer, c.blobId);
      this.mat.uniforms.map2.value?.dispose(); this.mat.uniforms.map2.value = t; this.tex2Id = c.blobId;
    }
    this.applyCompare();
  }
  applyCompare() {
    const c = this.pp?.compare;
    this.mat.uniforms.mixv.value = c?.blobId && this.mat.uniforms.map2.value ? (c.mix ?? 0) : 0;
    this.mat.uniforms.off2.value = (c?.offset || 0) * Math.PI / 180;
  }

  lookAt(lon, lat) { this.lon = lon; this.lat = lat; }

  _bind() {
    const el = this.renderer.domElement;
    let drag = null;
    el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, lon: this.lon, lat: this.lat, moved: false }; });
    el.addEventListener('pointermove', e => {
      if (!drag) { this.hover(e); return; }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) > 3) drag.moved = true;
      const k = (this.camera.fov * Math.PI / 180) / this.h;
      this.lon = drag.lon - dx * k;
      this.lat = Math.max(-1.55, Math.min(1.55, drag.lat + dy * k));
    });
    el.addEventListener('pointerup', e => {
      const d = drag; drag = null;
      if (d && !d.moved) this.click(e);
    });
    el.addEventListener('dblclick', e => this.dbl(e));
    el.addEventListener('wheel', e => {
      e.preventDefault();
      this.camera.fov = Math.max(15, Math.min(110, this.camera.fov * Math.exp(e.deltaY * 0.001)));
      this.camera.updateProjectionMatrix();
    }, { passive: false });
    window.addEventListener('keydown', e => {
      if (!this.active || e.target.closest('input,textarea,select,[contenteditable]')) return;
      if (e.key === 'Escape') this.app.setPanoMode('nav');
      if ((e.key === 'z' && (e.ctrlKey || e.metaKey)) && this.releve?.pts.length) { this.releve.pts.pop(); this.updateReleve(); e.stopImmediatePropagation(); e.preventDefault(); }
    }, true);
  }

  dirAt(clientX, clientY) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const m = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(m, this.camera);
    const d = rc.ray.direction.clone().normalize();
    return { d, lon: Math.atan2(d.z, d.x), lat: Math.asin(d.y) };
  }
  dirFromEvent(e) { return this.dirAt(e.clientX, e.clientY); }

  hover(e) {
    if (!this.pp) return;
    if (this.mode === 'objet') { this.hoverDir = this.dirFromEvent(e); this.buildOverlay(); return; }
    if (this.mode !== 'releve') return;
    const { lon, lat } = this.dirFromEvent(e);
    this.hoverDir = { lon, lat }; this.buildOverlay();
    const info = document.getElementById('panoInfo');
    const h = this.pp.camHeight;
    if (!this.releve?.ceilMode && lat < -0.02) info.textContent = `Distance au sol estimée : ${(h / Math.tan(-lat)).toFixed(2)} m — cliquez les angles sol/mur dans l'ordre`;
    else if (this.releve?.ceilMode) info.textContent = 'Cliquez un angle mur/plafond pour mesurer la hauteur sous plafond';
  }

  click(e) {
    if (!this.pp) return;
    const { lon, lat } = this.dirFromEvent(e);
    if (this.mode === 'pin') { this.app.addPin(this.pp, lon, lat); return; }
    if (this.mode === 'objet') { this.objetClick(lon, lat); return; }
    if (this.mode === 'releve') {
      if (!this.releve) this.releve = { pts: [], ceil: null, ceilMode: false, ortho: true };
      if (this.releve.ceilMode) {
        if (lat <= 0.01 || this.releve.pts.length < 3) return;
        const poly = this.relevePoly(false);
        const r = rayPolyDist(lon, poly);
        if (r) { this.releve.ceil = this.pp.camHeight + r * Math.tan(lat); this.releve.ceilMode = false; }
      } else {
        if (lat >= -0.02) { this.app.hint('Cliquez sous l\'horizon : un angle entre le sol et le mur.'); return; }
        this.releve.pts.push({ lon, lat });
      }
      this.updateReleve();
    }
  }

  // ---------------------------------------------------------------- Calage
  // Ajoute/remplace une correspondance et recalcule la pose du point de vue
  setCalib(cand, lon, lat) {
    const pp = this.pp;
    this.app.commit();
    pp.calib = (pp.calib || []).filter(c => c.key !== cand.key);
    pp.calib.push({ key: cand.key, W: { ...cand.W }, lon, lat, name: cand.name || null });
    this.applyCalib();
  }
  applyCalib() {
    const pp = this.pp;
    const pose = solvePose(pp, pp.calib || [], { lockHeight: !!pp.lockHeight });
    if (pose) Object.assign(pp, { x: +pose.x.toFixed(3), y: +pose.y.toFixed(3), yaw: pose.yaw, camHeight: +pose.camHeight.toFixed(3) });
    pp.yaw = Math.atan2(Math.sin(pp.yaw), Math.cos(pp.yaw));
    this.app.changed();
    this.buildOverlay();
  }
  calibResiduals() {
    const pp = this.pp; if (!pp) return [];
    return (pp.calib || []).map(c => ({ ...c, err: angErr(worldToLonLat(pp, c.W), c) * 180 / Math.PI }));
  }

  // ---------------------------------------------------------------- Objet 3D dessiné dans la photo
  floorLocal(lon, lat) { if (lat >= -0.01) return null; const r = this.pp.camHeight / Math.tan(-lat); return { x: Math.cos(lon) * r, y: Math.sin(lon) * r }; }
  localToPlan(q) { const pp = this.pp, c = Math.cos(pp.yaw), s = Math.sin(pp.yaw); return { x: pp.x + q.x * c - q.y * s, y: pp.y + q.x * s + q.y * c }; }
  // état courant de l'objet : A, B (arête au sol), C (largeur), hauteur
  objetShape(hover = this.hoverDir) {
    const o = this.objet; if (!o) return null;
    const pts = [...o.pts];
    let H = o.h;
    if (hover) {
      if (pts.length < 3) { const f = this.floorLocal(hover.lon, hover.lat); if (f) pts.push(f); }
      else if (H == null) { const C = pts[2]; const rC = Math.hypot(C.x, C.y); H = Math.max(0.02, this.pp.camHeight + rC * Math.tan(hover.lat)); }
    }
    if (pts.length < 2) return { pts, H: null };
    const [A, B] = pts, L = Math.hypot(B.x - A.x, B.y - A.y) || 1e-6;
    const ux = { x: (B.x - A.x) / L, y: (B.y - A.y) / L }, n = { x: -ux.y, y: ux.x };
    let d = 0; if (pts[2]) d = (pts[2].x - B.x) * n.x + (pts[2].y - B.y) * n.y;
    const corners = [A, B, { x: B.x + n.x * d, y: B.y + n.y * d }, { x: A.x + n.x * d, y: A.y + n.y * d }];
    return { pts, A, B, L, d, ux, n, corners, H };
  }
  objetClick(lon, lat) {
    this.objet ||= { pts: [], h: null };
    const o = this.objet;
    if (o.pts.length < 3) {
      const f = this.floorLocal(lon, lat);
      if (!f) { this.app.hint('Cliquez au sol (sous l\'horizon), au pied de l\'objet.'); return; }
      o.pts.push(f);
      const steps = ['', 'Cliquez le 2e angle au sol (le long d\'un côté de l\'objet).', 'Cliquez un point du côté opposé pour donner la profondeur.', 'Montez la souris jusqu\'au sommet de l\'objet, à l\'aplomb du dernier angle, puis cliquez.'];
      this.app.hint(steps[o.pts.length]);
    } else {
      const sh = this.objetShape({ lon, lat });
      this.app.createVolumeFromPano(sh.corners.map(q => this.localToPlan(q)), sh.H);
      this.objet = null;
    }
    this.buildOverlay(); this.app.refreshPanel();
  }

  // ---------------------------------------------------------------- Relevé
  relevePoly(ortho = this.releve?.ortho) {
    const h = this.pp.camHeight;
    let pts = (this.releve?.pts || []).map(q => { const r = h / Math.tan(-q.lat); return { x: Math.cos(q.lon) * r, y: Math.sin(q.lon) * r }; });
    if (ortho && pts.length >= 3) pts = orthogonalize(pts);
    return pts;
  }
  releveStats() {
    const poly = this.relevePoly();
    if (poly.length < 3) return null;
    let per = 0, area = 0;
    for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; per += dist(a, b); area += a.x * b.y - b.x * a.y; }
    return { n: poly.length, per, area: Math.abs(area / 2), ceil: this.releve.ceil, edges: poly.map((a, i) => dist(a, poly[(i + 1) % poly.length])) };
  }
  releveToPlan() {
    const pp = this.pp, c = Math.cos(pp.yaw), s = Math.sin(pp.yaw);
    return this.relevePoly().map(q => ({ x: +(pp.x + q.x * c - q.y * s).toFixed(3), y: +(pp.y + q.x * s + q.y * c).toFixed(3) }));
  }
  updateReleve() { this.buildOverlay(); this.app.refreshPanel(); }

  // ---------------------------------------------------------------- Surimpressions 3D
  buildOverlay() {
    const g = this.overlay; g.traverse(o => o.geometry?.dispose?.()); g.clear();
    if (!this.pp) return;
    const pp = this.pp, h = pp.camHeight;
    const line = (pts, color, opacity = 1) => {
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false }));
      l.renderOrder = 5; g.add(l);
    };
    const c = Math.cos(-pp.yaw), s = Math.sin(-pp.yaw);
    const toL = (q, z = 0) => { const dx = q.x - pp.x, dy = q.y - pp.y; return new THREE.Vector3(dx * c - dy * s, z - h, dx * s + dy * c); };
    if (this.mode === 'calage') {
      // horizon et verticales de contrôle (l'appareil doit être de niveau)
      const hz = []; for (let i = 0; i <= 128; i++) { const a = i / 128 * Math.PI * 2; hz.push(new THREE.Vector3(Math.cos(a) * 50, 0, Math.sin(a) * 50)); }
      line(hz, '#ffffff', .45);
    }
    if (this.showModel || this.mode === 'calage' || this.mode === 'objedit') {
      for (const w of this.p.walls) {
        const a = toL(w.a), b = toL(w.b), at = toL(w.a, w.height), bt = toL(w.b, w.height);
        line([a, b], '#00E5FF', .9); line([at, bt], '#00E5FF', .6); line([a, at], '#00E5FF', .6); line([b, bt], '#00E5FF', .6);
      }
      for (const v of this.p.volumes) for (const part of volParts(v)) {
        const W = part.verts.map(q => toWorld(v, q)), ed = this.mode === 'objedit' && v.id === this.objId;
        for (const [a, b] of partEdges(part)) line([toL(W[a], W[a].z), toL(W[b], W[b].z)], ed ? '#FF2D3D' : '#FFD400', ed ? 1 : .85);
      }
    }
    // objet en cours de dessin
    if (this.mode === 'objet' && this.objet) {
      const sh = this.objetShape();
      if (sh?.corners) {
        const H = sh.H, fl = (q, z) => new THREE.Vector3(q.x, z - h, q.y);
        line([...sh.corners, sh.corners[0]].map(q => fl(q, 0)), '#FF2D3D', 1);
        if (H != null) { line([...sh.corners, sh.corners[0]].map(q => fl(q, H)), '#FF2D3D', 1); sh.corners.forEach(q => line([fl(q, 0), fl(q, H)], '#FF2D3D', 1)); }
      }
    }
    if (this.releve?.pts.length) {
      const poly = this.relevePoly();
      const raw = this.relevePoly(false);
      const fl = poly.map(q => new THREE.Vector3(q.x, -h, q.y));
      line(poly.length >= 3 ? [...fl, fl[0]] : fl, '#FF2D3D', 1);
      // segment en cours (suit la souris) avec sa longueur
      const hv = this.hoverDir && !this.releve.ceilMode ? this.floorLocal(this.hoverDir.lon, this.hoverDir.lat) : null;
      const last = this.relevePoly(false).at(-1);
      if (hv && last) line([new THREE.Vector3(last.x, -h, last.y), new THREE.Vector3(hv.x, -h, hv.y)], '#FFFFFF', .9);
      if (this.releve.ortho && poly.length >= 3) line([...raw, raw[0]].map(q => new THREE.Vector3(q.x, -h, q.y)), '#ffffff', .35);
      const H = this.releve.ceil;
      if (H) {
        const cl = poly.map(q => new THREE.Vector3(q.x, H - h, q.y));
        line([...cl, cl[0]], '#FFB000', 1);
        poly.forEach(q => line([new THREE.Vector3(q.x, -h, q.y), new THREE.Vector3(q.x, H - h, q.y)], '#FFB000', .8));
      }
    }
  }

  render() {
    this.camera.lookAt(new THREE.Vector3(Math.cos(this.lon) * Math.cos(this.lat), Math.sin(this.lat), Math.sin(this.lon) * Math.cos(this.lat)));
    this.renderer.render(this.scene, this.camera);
    this.updateDom();
  }

  project(lon, lat, margin = 1.2) {
    const v = new THREE.Vector3(Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat));
    const fwd = new THREE.Vector3(); this.camera.getWorldDirection(fwd);
    if (v.dot(fwd) < 0.05) return null;
    v.project(this.camera);
    if (Math.abs(v.x) > margin || Math.abs(v.y) > margin) return null;
    return { x: (v.x + 1) / 2 * this.w, y: (1 - v.y) / 2 * this.h };
  }

  // Éléments HTML superposés : épingles, indices 3D, repères, points voisins, calage
  updateDom() {
    const pp = this.pp; if (!pp) return;
    if (this._dragging) return;
    const want = new Map();
    for (const pin of pp.pins || []) want.set('pin_' + pin.id, { kind: 'pin', pin, lon: pin.lon, lat: pin.lat });
    for (const pin of this.p.pins3d || []) { const ll = worldToLonLat(pp, pin.pos); if (ll.d > 0.2) want.set('p3_' + pin.id, { kind: 'pin3d', pin, ...ll }); }
    if (this.mode !== 'calage') for (const l of this.p.landmarks || []) want.set('lm_' + l.id, { kind: 'lm', l, ...worldToLonLat(pp, l) });
    if (this.mode === 'nav' || this.mode === 'pin') for (const o of this.p.photoPoints) {
      if (o.id === pp.id) continue;
      const dx = o.x - pp.x, dy = o.y - pp.y, D = Math.hypot(dx, dy);
      if (D < 0.05) continue;
      want.set('hs_' + o.id, { kind: 'hs', o, lon: Math.atan2(dy, dx) - pp.yaw, lat: -Math.atan(pp.camHeight / D), D });
    }
    (this.releve?.pts || []).forEach((q, i) => want.set('rc_' + i, { kind: 'rc', lon: q.lon, lat: q.lat }));
    // cotes en direct (relevé et objet)
    const dimAt = (key, a, b, z, txt) => { const mx = (a.x + b.x) / 2, mz = (a.y + b.y) / 2; want.set(key, { kind: 'dim', txt: txt ?? fmtLen(Math.hypot(b.x - a.x, b.y - a.y)), lon: Math.atan2(mz, mx), lat: Math.atan2(z - pp.camHeight, Math.hypot(mx, mz)) }); };
    if (this.releve?.pts.length) {
      const poly = this.relevePoly(), n = poly.length;
      for (let i = 0; i < n - (n >= 3 ? 0 : 1); i++) dimAt('dm_' + i, poly[i], poly[(i + 1) % n], 0);
      const hv = this.hoverDir && !this.releve.ceilMode ? this.floorLocal(this.hoverDir.lon, this.hoverDir.lat) : null;
      const last = this.relevePoly(false).at(-1);
      if (hv && last) dimAt('dm_cur', last, hv, 0);
      if (this.releve.ceil && n >= 1) { const q = poly[0]; want.set('dm_h', { kind: 'dim', txt: 'H ' + fmtLen(this.releve.ceil), lon: Math.atan2(q.y, q.x), lat: Math.atan2(this.releve.ceil / 2 - pp.camHeight, Math.hypot(q.x, q.y)) }); }
    }
    if (this.mode === 'objet' && this.objet) {
      const sh = this.objetShape();
      if (sh?.corners) {
        dimAt('ob_w', sh.corners[0], sh.corners[1], 0);
        if (Math.abs(sh.d) > 0.01) dimAt('ob_d', sh.corners[1], sh.corners[2], 0);
        if (sh.H != null) { const q = sh.corners[2]; want.set('ob_h', { kind: 'dim', txt: 'H ' + fmtLen(sh.H), lon: Math.atan2(q.y, q.x), lat: Math.atan2(sh.H / 2 - pp.camHeight, Math.hypot(q.x, q.y)) }); }
      }
    }
    if (this.mode === 'calage') {
      const linked = new Map((pp.calib || []).map(c => [c.key, c]));
      for (const cand of calibCandidates(this.p, { withObjects: !!this.calibObjects })) {
        const ll = worldToLonLat(pp, cand.W);
        want.set('cd_' + cand.key, { kind: 'cand', cand, linked: linked.has(cand.key), ...ll });
      }
      for (const c of pp.calib || []) want.set('ob_' + c.key, { kind: 'obs', c, lon: c.lon, lat: c.lat });
    }
    if (this.mode === 'objedit') for (const hd of this.objHandles()) want.set('oh_' + hd.key, { kind: 'oh', hd, ...worldToLonLat(pp, hd.W) });
    for (const el of [...this.layer.children]) if (!want.has(el.dataset.key)) el.remove();
    for (const [key, it] of want) {
      let el = this.layer.querySelector(`[data-key="${CSS.escape(key)}"]`);
      if (!el) { el = this.makeEl(it); el.dataset.key = key; this.layer.append(el); }
      if (it.kind === 'pin' || it.kind === 'pin3d') {
        el.querySelector('.dot').style.background = pinColor(it.pin);
        el.querySelector('b').textContent = it.pin.num;
        el.querySelector('.lbl').textContent = (it.pin.title || '') + ((it.pin.attachments?.length) ? `  📷${it.pin.attachments.length}` : '');
        el.classList.toggle('sel', this.app.selPinId === it.pin.id);
      } else if (it.kind === 'hs') el.textContent = `${it.o.name} · ${it.D.toFixed(1)} m`;
      else if (it.kind === 'dim') el.textContent = it.txt;
      else if (it.kind === 'oh') el._hd = it.hd;
      else if (it.kind === 'cand') el.classList.toggle('linked', it.linked);
      const pos = this.project(it.lon, it.lat, it.kind === 'cand' ? 1.05 : 1.2);
      if (!pos) { el.style.display = 'none'; continue; }
      el.style.display = ''; el.style.left = pos.x + 'px'; el.style.top = pos.y + 'px';
    }
  }
  makeEl(it) {
    let el;
    if (it.kind === 'pin' || it.kind === 'pin3d') {
      el = document.createElement('div'); el.className = 'pin' + (it.kind === 'pin3d' ? ' p3' : '');
      el.innerHTML = `<div class="dot"><b></b></div><div class="lbl"></div>`;
      el.title = it.kind === 'pin3d' ? 'Indice posé sur la maquette 3D' : '';
      el.addEventListener('click', ev => { ev.stopPropagation(); this.app.openPin(it.kind === 'pin' ? this.pp : null, it.pin, { inPano: true }); });
    } else if (it.kind === 'hs') {
      el = document.createElement('button'); el.className = 'hotspot';
      el.addEventListener('click', ev => { ev.stopPropagation(); this.app.openPano(it.o.id); });
    } else if (it.kind === 'lm') {
      el = document.createElement('div'); el.className = 'lm-mk'; el.textContent = it.l.name;
    } else if (it.kind === 'dim') {
      el = document.createElement('div'); el.className = 'pano-dim';
    } else if (it.kind === 'oh') {
      el = document.createElement('div'); el.className = 'obj-h ' + it.hd.kind; el._hd = it.hd;
      el.title = { v: 'Sommet : glisser (Maj = vertical)', e: 'Arête : glisser (Maj = vertical)', top: 'Hauteur de l\'objet : glisser vers le haut ou le bas', base: 'Déplacer l\'objet' }[it.hd.kind];
      el.addEventListener('pointerdown', ev => this.dragHandle(ev, el, el._hd));
    } else if (it.kind === 'cand') {
      el = document.createElement('div'); el.className = 'calib-dot ' + it.cand.kind;
      el.title = it.cand.name ? 'Repère : ' + it.cand.name : (it.cand.kind === 'sol' ? 'Angle au pied du mur' : 'Angle en tête de mur');
      if (it.cand.name) el.dataset.name = it.cand.name;
      el.addEventListener('pointerdown', ev => this.dragCand(ev, el, it.cand));
    } else if (it.kind === 'obs') {
      el = document.createElement('div'); el.className = 'calib-obs';
    } else { el = document.createElement('div'); el.className = 'corner-mk'; }
    return el;
  }
  dragCand(ev, el, cand) {
    ev.preventDefault(); ev.stopPropagation();
    el.setPointerCapture(ev.pointerId);
    this._dragging = true; el.classList.add('drag');
    const r = this.layer.getBoundingClientRect();
    const mv = (e) => { el.style.left = (e.clientX - r.left) + 'px'; el.style.top = (e.clientY - r.top) + 'px'; };
    const up = (e) => {
      el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up);
      el.classList.remove('drag'); this._dragging = false;
      const moved = Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) > 4;
      if (moved) { const { lon, lat } = this.dirAt(e.clientX, e.clientY); this.setCalib(cand, lon, lat); }
    };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
  }

  // ---------------------------------------------------------------- Retouche d'un objet 3D dans la photo
  dbl(e) {
    if (!this.pp || this.mode === 'releve' || this.mode === 'calage' || this.mode === 'objet') return;
    const r = this.renderer.domElement.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = null;
    for (const v of this.p.volumes) for (const part of volParts(v)) {
      const W = part.verts.map(q => toWorld(v, q));
      for (const [a, b] of partEdges(part)) {
        const A = this.projW(W[a]), B = this.projW(W[b]); if (!A || !B) continue;
        const d = segD(mx, my, A, B); if (d < 14 && (!best || d < best.d)) best = { d, v };
      }
    }
    if (best) this.app.enterPanoObject(best.v.id);
    else if (this.mode === 'objedit') this.app.exitPanoObject();
  }
  projW(W) { const ll = worldToLonLat(this.pp, W); return this.project(ll.lon, ll.lat, 1.6); }
  objVol() { return this.p.volumes.find(v => v.id === this.objId); }
  // poignées : sommets (fusionnés par position), milieux d'arêtes, dessus, base
  objHandles() {
    const v = this.objVol(); if (!v) return [];
    const key = (W) => `${Math.round(W.x * 1000)},${Math.round(W.y * 1000)},${Math.round(W.z * 1000)}`;
    const verts = new Map(), edges = new Map();
    let maxY = -Infinity, sx = 0, sy = 0, n = 0;
    for (const part of v.parts) part.verts.forEach(q => { maxY = Math.max(maxY, q[1]); });
    for (const part of v.parts) {
      const W = part.verts.map(q => toWorld(v, q));
      W.forEach((w, i) => { const k = key(w); if (!verts.has(k)) verts.set(k, { kind: 'v', W: w, refs: [] }); verts.get(k).refs.push([part, i]); sx += w.x; sy += w.y; n++; });
      for (const [a, b] of partEdges(part)) { const k = [key(W[a]), key(W[b])].sort().join('|'); if (!edges.has(k)) edges.set(k, { kind: 'e', W: { x: (W[a].x + W[b].x) / 2, y: (W[a].y + W[b].y) / 2, z: (W[a].z + W[b].z) / 2 }, ends: [key(W[a]), key(W[b])] }); }
    }
    const out = [...verts.entries()].map(([k, h]) => ({ ...h, key: k }));
    for (const [k, e] of edges) out.push({ ...e, key: 'e' + k, refs: e.ends.flatMap(x => verts.get(x)?.refs || []) });
    const top = { kind: 'top', key: 'top', W: { x: sx / n, y: sy / n, z: v.elev + maxY }, refs: [] };
    for (const part of v.parts) part.verts.forEach((q, i) => { if (q[1] > maxY - 1e-3) top.refs.push([part, i]); });
    out.push(top, { kind: 'base', key: 'base', W: { x: v.x, y: v.y, z: v.elev }, refs: [] });
    return out;
  }
  // direction de la souris → point du plan à la hauteur z (glissement horizontal) ou hauteur sur une verticale
  planeAt(lon, lat, z) {
    const pp = this.pp, d = [Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat)];
    const dy = z - pp.camHeight; if (Math.abs(d[1]) < 1e-4 || dy / d[1] <= 0) return null;
    const t = dy / d[1], lx = d[0] * t, lz = d[2] * t, c = Math.cos(pp.yaw), s = Math.sin(pp.yaw);
    return { x: pp.x + lx * c - lz * s, y: pp.y + lx * s + lz * c };
  }
  heightAt(lat, W) { const r = Math.hypot(W.x - this.pp.x, W.y - this.pp.y); return this.pp.camHeight + r * Math.tan(lat); }
  dragHandle(ev, el, hd) {
    ev.preventDefault(); ev.stopPropagation(); el.setPointerCapture(ev.pointerId);
    const v = this.objVol(); if (!v) return;
    this.app.commit(); this._dragging = true; el.classList.add('drag');
    const orig = v.parts.map(p => p.verts.map(q => q.slice())), o = { x: v.x, y: v.y };
    const vertical = hd.kind === 'top' || ev.shiftKey;
    const mv = (e) => {
      const { lon, lat } = this.dirAt(e.clientX, e.clientY);
      v.parts.forEach((p, k) => p.verts = orig[k].map(q => q.slice()));
      if (vertical) {
        const z = this.heightAt(lat, hd.W), dz = z - hd.W.z;
        for (const [part, i] of hd.refs) part.verts[i][1] = Math.max(0, part.verts[i][1] + dz);
      } else {
        const P = this.planeAt(lon, lat, hd.W.z); if (!P) return;
        const dx = P.x - hd.W.x, dy = P.y - hd.W.y;
        if (hd.kind === 'base') { v.x = +(o.x + dx).toFixed(3); v.y = +(o.y + dy).toFixed(3); }
        else for (const [part, i] of hd.refs) {
          const k = v.parts.indexOf(part), w = toWorld({ ...v, x: o.x, y: o.y }, orig[k][i]);
          const L = toLocal({ ...v, x: o.x, y: o.y }, { x: w.x + dx, y: w.y + dy, z: w.z });
          part.verts[i] = [L[0], orig[k][i][1], L[2]];
        }
      }
      this.buildOverlay();
      const r = this.layer.getBoundingClientRect(); el.style.left = (e.clientX - r.left) + 'px'; el.style.top = (e.clientY - r.top) + 'px';
    };
    const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); this._dragging = false; el.classList.remove('drag'); this.app.changed(); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
  }

  // Caméra courante exprimée dans le repère de la maquette (pour les croquis en perspective)
  camDesc() {
    this.render();
    const pp = this.pp, el = this.renderer.domElement;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -pp.yaw).multiply(this.camera.quaternion);
    return { pos: [pp.x, pp.camHeight, pp.y], quat: q.toArray(), fov: this.camera.fov, aspect: el.width / el.height };
  }
  // Capture de la vue courante (avec épingles) pour le rapport ou un croquis
  snapshot({ pins = true } = {}) {
    this.render();
    const src = this.renderer.domElement;
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const ctx = c.getContext('2d'); ctx.drawImage(src, 0, 0);
    const k = src.width / this.w;
    const list = pins ? [...(this.pp?.pins || []).map(p => ({ pin: p, lon: p.lon, lat: p.lat })), ...(this.p.pins3d || []).map(p => ({ pin: p, ...worldToLonLat(this.pp, p.pos) }))] : [];
    for (const { pin, lon, lat } of list) {
      const p = this.project(lon, lat); if (!p) continue;
      const x = p.x * k, y = p.y * k, r = 15 * k;
      ctx.fillStyle = pinColor(pin); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3 * k;
      ctx.beginPath(); ctx.arc(x, y - r * 1.4, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - r * .6, y - r * .7); ctx.lineTo(x, y); ctx.lineTo(x + r * .6, y - r * .7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `800 ${14 * k}px "Nunito Sans", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(pin.num, x, y - r * 1.4);
      if (pin.title) {
        ctx.font = `700 ${12 * k}px "Nunito Sans", sans-serif`;
        const tw = ctx.measureText(pin.title).width;
        ctx.fillStyle = 'rgba(19,18,38,.82)'; ctx.fillRect(x - tw / 2 - 6 * k, y + 4 * k, tw + 12 * k, 20 * k);
        ctx.fillStyle = '#fff'; ctx.fillText(pin.title, x, y + 14 * k);
      }
    }
    return c.toDataURL('image/jpeg', 0.92);
  }
}

// Redresse un polygone : angles droits par rapport au premier mur
function segD(px, py, a, b) { const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1; let t = ((px - a.x) * dx + (py - a.y) * dy) / L; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - a.x - t * dx, py - a.y - t * dy); }
const fmtLen = (v) => (Math.round(v * 100) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 }) + ' m';

function orthogonalize(pts) {
  const n = pts.length;
  const a0 = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
  const lines = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const k = Math.round((ang - a0) / (Math.PI / 2));
    const sa = a0 + k * Math.PI / 2;
    lines.push({ p: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, d: { x: Math.cos(sa), y: Math.sin(sa) } });
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const L1 = lines[(i - 1 + n) % n], L2 = lines[i];
    const den = L1.d.x * L2.d.y - L1.d.y * L2.d.x;
    if (Math.abs(den) < 1e-6) { out.push(pts[i]); continue; }
    const t = ((L2.p.x - L1.p.x) * L2.d.y - (L2.p.y - L1.p.y) * L2.d.x) / den;
    out.push({ x: L1.p.x + L1.d.x * t, y: L1.p.y + L1.d.y * t });
  }
  return out;
}

// Distance horizontale le long d'un azimut jusqu'au contour (pour la hauteur sous plafond)
function rayPolyDist(lon, poly) {
  const dx = Math.cos(lon), dy = Math.sin(lon);
  let best = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ex = b.x - a.x, ey = b.y - a.y;
    const den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue;
    const t = (a.x * ey - a.y * ex) / den;
    const u = (a.x * dy - a.y * dx) / den;
    if (t > 0 && u >= -0.01 && u <= 1.01 && (!best || t < best)) best = t;
  }
  return best;
}
