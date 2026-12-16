// Visionneuse 360° (équirectangulaire) avec épingles, navigation entre points
// et « relevé de pièce » : on clique les angles au sol sur la photo, la hauteur
// de l'appareil donne l'échelle → les volumes de la pièce sont reconstruits.
import * as THREE from 'three';
import { blobURL } from './db.js';
import { dist } from './model.js';
import { pinColor } from './view3d.js';

// Direction (repère monde : x, y = haut, z = y du plan) pour une longitude/latitude de la photo
export function panoDir(lon, lat, yaw = 0) {
  const t = yaw + lon;
  return new THREE.Vector3(Math.cos(t) * Math.cos(lat), Math.sin(lat), Math.sin(t) * Math.cos(lat));
}

const VERT = `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const FRAG = `uniform sampler2D map; uniform float bright; varying vec3 vDir;
const float PI = 3.141592653589793;
void main(){ vec3 d = normalize(vDir); float lon = atan(d.z, d.x); float lat = asin(clamp(d.y,-1.0,1.0));
 vec2 uv = vec2(lon/(2.0*PI)+0.5, lat/PI+0.5); vec4 c = texture2D(map, uv); gl_FragColor = vec4(c.rgb*bright, 1.0);
 #include <colorspace_fragment>
}`;

export class Pano {
  constructor(host, pinsLayer, app) {
    this.host = host; this.layer = pinsLayer; this.app = app;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    host.append(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.01, 200);
    this.mat = new THREE.ShaderMaterial({ uniforms: { map: { value: null }, bright: { value: 1 } }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false });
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
      const url = await blobURL(pp.photoBlobId);
      const tex = await new THREE.TextureLoader().loadAsync(url);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
      tex.wrapS = THREE.RepeatWrapping;
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      this.mat.uniforms.map.value?.dispose();
      this.mat.uniforms.map.value = tex; this.texId = pp.photoBlobId;
    }
    this.buildOverlay();
    return true;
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
    el.addEventListener('wheel', e => {
      e.preventDefault();
      this.camera.fov = Math.max(20, Math.min(110, this.camera.fov * Math.exp(e.deltaY * 0.001)));
      this.camera.updateProjectionMatrix();
    }, { passive: false });
    window.addEventListener('keydown', e => {
      if (!this.active || e.target.closest('input,textarea,select,[contenteditable]')) return;
      if (e.key === 'Escape') this.app.setPanoMode('nav');
      if ((e.key === 'z' && (e.ctrlKey || e.metaKey)) && this.releve?.pts.length) { this.releve.pts.pop(); this.updateReleve(); e.stopImmediatePropagation(); e.preventDefault(); }
    }, true);
  }

  dirFromEvent(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const m = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(m, this.camera);
    const d = rc.ray.direction.clone().normalize();
    return { d, lon: Math.atan2(d.z, d.x), lat: Math.asin(d.y) };
  }

  hover(e) {
    if (this.mode === 'nav' || !this.pp) return;
    const { lat } = this.dirFromEvent(e);
    const info = document.getElementById('panoInfo');
    if (this.mode === 'releve') {
      const h = this.pp.camHeight;
      if (!this.releve?.ceilMode && lat < -0.02) info.textContent = `Distance au sol estimée : ${(h / Math.tan(-lat)).toFixed(2)} m — cliquez les angles sol/mur dans l'ordre`;
      else if (this.releve?.ceilMode) info.textContent = 'Cliquez un angle mur/plafond pour mesurer la hauteur sous plafond';
    }
  }

  click(e) {
    if (!this.pp) return;
    const { lon, lat } = this.dirFromEvent(e);
    if (this.mode === 'pin') { this.app.addPin(this.pp, lon, lat); return; }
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

  // Polygone du relevé dans le repère local (x, z horizontaux), en mètres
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
  // Conversion vers le plan (position et orientation du point de vue)
  releveToPlan() {
    const pp = this.pp, c = Math.cos(pp.yaw), s = Math.sin(pp.yaw);
    return this.relevePoly().map(q => ({ x: +(pp.x + q.x * c - q.y * s).toFixed(3), y: +(pp.y + q.x * s + q.y * c).toFixed(3) }));
  }

  updateReleve() { this.buildOverlay(); this.app.refreshPanel(); }

  buildOverlay() {
    const g = this.overlay; g.traverse(o => o.geometry?.dispose?.()); g.clear();
    if (!this.pp) return;
    const h = this.pp.camHeight;
    const line = (pts, color, opacity = 1, width = 1) => {
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false }));
      l.renderOrder = 5; g.add(l);
    };
    // maquette superposée (murs du plan ramenés dans le repère de la photo)
    if (this.showModel) {
      const pp = this.pp, c = Math.cos(-pp.yaw), s = Math.sin(-pp.yaw);
      const toL = (q) => { const dx = q.x - pp.x, dy = q.y - pp.y; return { x: dx * c - dy * s, z: dx * s + dy * c }; };
      for (const w of this.p.walls) {
        const a = toL(w.a), b = toL(w.b);
        line([new THREE.Vector3(a.x, -h, a.z), new THREE.Vector3(b.x, -h, b.z)], '#00E5FF', .9);
        line([new THREE.Vector3(a.x, w.height - h, a.z), new THREE.Vector3(b.x, w.height - h, b.z)], '#00E5FF', .6);
        line([new THREE.Vector3(a.x, -h, a.z), new THREE.Vector3(a.x, w.height - h, a.z)], '#00E5FF', .6);
      }
      for (const v of this.p.volumes) {
        const r = v.rot * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r);
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => toL({ x: v.x + (i * v.w / 2) * cs - (j * v.d / 2) * sn, y: v.y + (i * v.w / 2) * sn + (j * v.d / 2) * cs }));
        for (const yy of [v.elev, v.elev + v.h]) line([...corners, corners[0]].map(q => new THREE.Vector3(q.x, yy - h, q.z)), '#FFD400', .85);
      }
    }
    // relevé en cours : contour au sol + contour plafond + arêtes verticales
    if (this.releve?.pts.length) {
      const poly = this.relevePoly();
      const raw = this.relevePoly(false);
      const fl = poly.map(q => new THREE.Vector3(q.x, -h, q.y));
      line(poly.length >= 3 ? [...fl, fl[0]] : fl, '#FF2D3D', 1);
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

  project(lon, lat) {
    const v = new THREE.Vector3(Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat));
    const fwd = new THREE.Vector3(); this.camera.getWorldDirection(fwd);
    if (v.dot(fwd) < 0.05) return null;
    v.project(this.camera);
    if (Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) return null;
    return { x: (v.x + 1) / 2 * this.w, y: (1 - v.y) / 2 * this.h };
  }

  // Éléments HTML : épingles, points voisins, marqueurs du relevé
  updateDom() {
    const pp = this.pp; if (!pp) return;
    const want = new Map();
    for (const pin of pp.pins || []) want.set('pin_' + pin.id, { kind: 'pin', pin });
    if (this.mode !== 'releve') for (const o of this.p.photoPoints) {
      if (o.id === pp.id) continue;
      const dx = o.x - pp.x, dy = o.y - pp.y, D = Math.hypot(dx, dy);
      if (D < 0.05) continue;
      want.set('hs_' + o.id, { kind: 'hs', o, lon: Math.atan2(dy, dx) - pp.yaw, lat: -Math.atan(pp.camHeight / D), D });
    }
    (this.releve?.pts || []).forEach((q, i) => want.set('rc_' + i, { kind: 'rc', q }));
    // supprimer les éléments obsolètes
    for (const el of [...this.layer.children]) if (!want.has(el.dataset.key)) el.remove();
    for (const [key, it] of want) {
      let el = this.layer.querySelector(`[data-key="${key}"]`);
      if (!el) {
        if (it.kind === 'pin') {
          el = document.createElement('div'); el.className = 'pin';
          el.innerHTML = `<div class="dot"><b></b></div><div class="lbl"></div>`;
          el.addEventListener('click', ev => { ev.stopPropagation(); this.app.editPin(this.pp, this.pp.pins.find(x => x.id === it.pin.id)); });
        } else if (it.kind === 'hs') {
          el = document.createElement('button'); el.className = 'hotspot';
          el.addEventListener('click', ev => { ev.stopPropagation(); this.app.openPano(it.o.id); });
        } else { el = document.createElement('div'); el.className = 'corner-mk'; }
        el.dataset.key = key; this.layer.append(el);
      }
      let pos;
      if (it.kind === 'pin') {
        pos = this.project(it.pin.lon, it.pin.lat);
        el.querySelector('.dot').style.background = pinColor(it.pin);
        el.querySelector('b').textContent = it.pin.num;
        el.querySelector('.lbl').textContent = it.pin.title || '';
        el.classList.toggle('sel', this.app.selPinId === it.pin.id);
      } else if (it.kind === 'hs') {
        pos = this.project(it.lon, it.lat);
        el.textContent = `${it.o.name} · ${it.D.toFixed(1)} m`;
      } else pos = this.project(it.q.lon, it.q.lat);
      if (!pos) { el.style.display = 'none'; continue; }
      el.style.display = ''; el.style.left = pos.x + 'px'; el.style.top = pos.y + 'px';
    }
  }

  // Capture de la vue courante (avec épingles) pour le rapport ou un croquis
  snapshot({ pins = true } = {}) {
    this.render();
    const src = this.renderer.domElement;
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const ctx = c.getContext('2d'); ctx.drawImage(src, 0, 0);
    const k = src.width / this.w;
    if (pins) for (const pin of this.pp?.pins || []) {
      const p = this.project(pin.lon, pin.lat); if (!p) continue;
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
