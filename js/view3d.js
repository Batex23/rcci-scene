// Vue 3D : génération automatique à partir du plan + volumes libres manipulables
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { DAMAGE, dist } from './model.js';
import { panoDir } from './pano.js';

export class View3D {
  constructor(host, app) {
    this.host = host; this.app = app;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.append(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#E9ECF3');
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 500);
    this.camera.position.set(8, 10, 14);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.12;
    this.controls.screenSpacePanning = true;
    // comme SketchUp : molette enfoncée = orbite, Maj + molette enfoncée = panoramique, molette = zoom vers le curseur
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN };
    this.controls.zoomToCursor = true;
    this.renderer.domElement.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });

    const hemi = new THREE.HemisphereLight('#ffffff', '#8a8f9e', 1.0);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight('#ffffff', 1.6);
    sun.position.set(12, 20, 8); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, near: 1, far: 80 });
    this.sun = sun; this.scene.add(sun);

    this.grid = new THREE.GridHelper(60, 60, '#C8CBD8', '#DFE1EA');
    this.grid.position.y = -0.005; this.scene.add(this.grid);
    this.group = new THREE.Group(); this.scene.add(this.group);

    this.tc = new TransformControls(this.camera, this.renderer.domElement);
    this.tc.setSize(0.9);
    this.tc.addEventListener('dragging-changed', e => {
      this.controls.enabled = !e.value;
      if (e.value) this.app.commit(); else this.applyTransform(true);
    });
    this.tc.addEventListener('objectChange', () => this.applyTransform(false));
    this.scene.add(this.tc);

    this.opts = { wallOpacity: 1, showPins: true, cutHeight: null };
    this.mode = 'edit';
    this.ray = new THREE.Raycaster();
    this._bind();
    new ResizeObserver(() => this.resize()).observe(host);
    this.dirty = true;
    const loop = () => { requestAnimationFrame(loop); if (!this.active) return; this.controls.update(); this.renderer.render(this.scene, this.camera); };
    loop();
  }
  get p() { return this.app.p; }
  resize() {
    const r = this.host.getBoundingClientRect(); if (!r.width) return;
    this.renderer.setSize(r.width, r.height);
    this.camera.aspect = r.width / r.height; this.camera.updateProjectionMatrix();
  }
  setActive(a) { this.active = a; if (a) { this.resize(); if (this.dirty) this.rebuild(); } }

  _bind() {
    const el = this.renderer.domElement;
    let downAt = null;
    el.addEventListener('pointerdown', e => { downAt = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointerup', e => {
      if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4) return;
      if (this.tc.dragging) return;
      const r = el.getBoundingClientRect();
      const m = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.ray.setFromCamera(m, this.camera);
      this.ray.far = 500;
      if (this.mode === 'pin') {
        const hit = this.ray.intersectObjects(this.solids || [], true).find(x => x.object.isMesh);
        if (hit) { let o = hit.object; while (o && !o.userData?.type && o.parent) o = o.parent; hit.target = o?.userData || {}; }
        if (!hit) { this.app.hint('Cliquez sur un mur, un sol ou un volume pour y poser l\'indice.'); return; }
        const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
        this.app.addPin3D({ x: +hit.point.x.toFixed(3), y: +hit.point.z.toFixed(3), z: +hit.point.y.toFixed(3) }, { x: n.x, y: n.z, z: n.y }, hit.target);
        return;
      }
      const hits = this.ray.intersectObjects(this.group.children, true).filter(h => h.object.userData.type);
      const h = hits[0];
      if (!h) { this.app.select(null); return; }
      const u = h.object.userData;
      if (u.type === 'photo' && e.detail >= 1) { this.app.select('photo', u.id); if (e.altKey || e.ctrlKey) return; this.app.openPano(u.id); return; }
      if (u.type === 'pin') { const pp = this.p.photoPoints.find(x => x.id === u.ppId); const pin = pp?.pins.find(x => x.id === u.id); if (pin) this.app.openPin(pp, pin); return; }
      if (u.type === 'pin3d') { const pin = this.p.pins3d.find(x => x.id === u.id); if (pin) this.app.openPin(null, pin); return; }
      this.app.select(u.type, u.id);
    });
    window.addEventListener('keydown', e => {
      if (!this.active || e.target.closest('input,textarea,select,[contenteditable]')) return;
      if (e.key === 'g' || e.key === 'G') this.tc.setMode('translate');
      if (e.key === 'r' || e.key === 'R') this.tc.setMode('rotate');
      if (e.key === 's' || e.key === 'S') this.tc.setMode('scale');
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.app.sel) { this.app.deleteSel(); e.preventDefault(); }
    });
  }

  mat(color, opacity = 1, side = THREE.FrontSide) {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, transparent: opacity < 1, opacity, side, depthWrite: opacity >= 1 });
  }

  rebuild() {
    this.dirty = false;
    const g = this.group, p = this.p; if (!p) return;
    this.tc.detach();
    g.traverse(o => { o.geometry?.dispose?.(); });
    g.clear();
    const sel = this.app.sel;
    const selColor = '#CE0019';

    // calques posés au sol (plan, orthophoto drone…)
    for (const L of p.layers || []) {
      if (!L.show3d || L.visible === false) continue;
      const r = this.app.plan.rectified(L); if (!r) continue;
      const tex = new THREE.CanvasTexture(r.canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      const geo = new THREE.PlaneGeometry(r.w, r.h); geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: L.opacity ?? 0.8, depthWrite: false, side: THREE.DoubleSide }));
      m.position.set(r.minX + (L.off?.x || 0) + r.w / 2, 0.006, r.minY + (L.off?.y || 0) + r.h / 2); m.renderOrder = 1;
      g.add(m);
    }
    // sols
    for (const r of p.rooms) {
      const shape = new THREE.Shape(r.points.map(q => new THREE.Vector2(q.x, q.y)));
      const geo = new THREE.ShapeGeometry(shape); geo.rotateX(Math.PI / 2);
      const col = r.damage ? DAMAGE[r.damage].color : (r.floor || '#D8CBB5');
      const m = new THREE.Mesh(geo, this.mat(sel?.id === r.id ? '#F3C6CC' : col, 1, THREE.DoubleSide));
      m.position.y = 0.002; m.receiveShadow = true; m.userData = { type: 'room', id: r.id };
      g.add(m);
    }
    // murs avec ouvertures
    for (const w of p.walls) {
      const L = dist(w.a, w.b); if (L < 1e-3) continue;
      const H = this.opts.cutHeight ? Math.min(w.height, this.opts.cutHeight) : w.height;
      const T = w.thickness;
      const ang = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
      const ops = p.openings.filter(o => o.wallId === w.id).map(o => ({ ...o, s0: o.t * L - o.width / 2, s1: o.t * L + o.width / 2 })).sort((a, b) => a.s0 - b.s0);
      const pieces = []; // [s0, s1, y0, y1]
      let cur = -T / 2;
      for (const o of ops) {
        const s0 = Math.max(cur, o.s0), s1 = Math.min(L + T / 2, o.s1);
        if (s0 > cur) pieces.push([cur, s0, 0, H]);
        if (o.sill > 0) pieces.push([s0, s1, 0, Math.min(H, o.sill)]);
        if (o.sill + o.height < H) pieces.push([s0, s1, o.sill + o.height, H]);
        cur = Math.max(cur, s1);
      }
      if (cur < L + T / 2) pieces.push([cur, L + T / 2, 0, H]);
      const col = w.damage ? DAMAGE[w.damage].color : (w.color || '#F2EFE9');
      const material = this.mat(sel?.id === w.id ? selColor : col, this.opts.wallOpacity);
      const wg = new THREE.Group();
      wg.position.set(w.a.x, 0, w.a.y); wg.rotation.y = -ang;
      for (const [s0, s1, y0, y1] of pieces) {
        if (s1 - s0 < 1e-3 || y1 - y0 < 1e-3) continue;
        const m = new THREE.Mesh(new THREE.BoxGeometry(s1 - s0, y1 - y0, T), material);
        m.position.set((s0 + s1) / 2, (y0 + y1) / 2, 0);
        m.castShadow = true; m.receiveShadow = true; m.userData = { type: 'wall', id: w.id };
        wg.add(m);
      }
      // menuiseries (cadres légers)
      for (const o of ops) {
        const fm = new THREE.Mesh(new THREE.BoxGeometry(o.width, o.height, 0.04), this.mat(sel?.id === o.id ? selColor : (o.type === 'door' ? '#7A5C3E' : '#9FC3D8'), o.type === 'door' ? 0.55 : 0.35));
        fm.position.set(o.t * L, o.sill + o.height / 2, 0); fm.userData = { type: 'opening', id: o.id };
        wg.add(fm);
      }
      g.add(wg);
    }
    // volumes libres
    this.volMeshes = new Map();
    for (const v of p.volumes) {
      const geo = v.kind === 'cyl' ? new THREE.CylinderGeometry(v.w / 2, v.w / 2, v.h, 32) : new THREE.BoxGeometry(v.w, v.h, v.d);
      const col = v.damage ? DAMAGE[v.damage].color : v.color;
      const m = new THREE.Mesh(geo, this.mat(col, v.opacity ?? 1));
      m.position.set(v.x, v.elev + v.h / 2, v.y); m.rotation.y = -v.rot * Math.PI / 180;
      m.castShadow = true; m.receiveShadow = true; m.userData = { type: 'volume', id: v.id };
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), new THREE.LineBasicMaterial({ color: sel?.id === v.id ? selColor : '#131226', transparent: true, opacity: sel?.id === v.id ? 1 : .35 }));
      m.add(edges);
      g.add(m); this.volMeshes.set(v.id, m);
    }
    // points de vue + épingles projetées sur la maquette
    const solids = g.children.slice();
    this.solids = solids;
    // indices posés sur la maquette
    if (this.opts.showPins) for (const pin of p.pins3d || []) {
      const pos = new THREE.Vector3(pin.pos.x, pin.pos.z, pin.pos.y);
      const nrm = new THREE.Vector3(pin.normal?.x || 0, pin.normal?.z || 1, pin.normal?.y || 0).normalize();
      const head = pos.clone().add(nrm.clone().multiplyScalar(0.28));
      const stem = new THREE.Line(new THREE.BufferGeometry().setFromPoints([pos, head]), new THREE.LineBasicMaterial({ color: pinColor(pin) }));
      g.add(stem);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshBasicMaterial({ color: pinColor(pin) }));
      dot.position.copy(pos); g.add(dot);
      const mk = makeLabel(String(pin.num), pinColor(pin), true, sel?.id === pin.id || this.app.selPinId === pin.id);
      mk.position.copy(head); mk.userData = { type: 'pin3d', id: pin.id };
      g.add(mk);
    }
    // repères de calage
    for (const l of p.landmarks || []) {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.07), new THREE.MeshBasicMaterial({ color: '#E6A200' }));
      m.position.set(l.x, l.z, l.y); m.userData = { type: 'landmark', id: l.id }; g.add(m);
      const lb = makeLabel(l.name, '#9A6B00'); lb.position.set(l.x, l.z + 0.2, l.y); lb.scale.multiplyScalar(0.7); g.add(lb);
    }
    for (const pp of p.photoPoints) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 14), new THREE.MeshStandardMaterial({ color: sel?.id === pp.id ? selColor : (pp.photoBlobId ? '#021F5F' : '#868AA0'), emissive: '#021F5F', emissiveIntensity: .2 }));
      s.position.set(pp.x, pp.camHeight, pp.y); s.userData = { type: 'photo', id: pp.id };
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, pp.camHeight), new THREE.MeshBasicMaterial({ color: '#021F5F' }));
      stick.position.set(pp.x, pp.camHeight / 2, pp.y); g.add(stick);
      const lbl = makeLabel(pp.name, '#021F5F'); lbl.position.set(pp.x, pp.camHeight + 0.35, pp.y); g.add(lbl);
      g.add(s);
      if (this.opts.showPins) for (const pin of pp.pins || []) {
        const d = panoDir(pin.lon, pin.lat, pp.yaw);
        const origin = new THREE.Vector3(pp.x, pp.camHeight, pp.y);
        this.ray.set(origin, d); this.ray.far = 50;
        const hit = this.ray.intersectObjects(solids, true).find(x => x.object.isMesh);
        const pos = hit ? hit.point : origin.clone().add(d.multiplyScalar(1.5));
        const mk = makeLabel(String(pin.num), pinColor(pin), true);
        mk.position.copy(pos); mk.userData = { type: 'pin', id: pin.id, ppId: pp.id };
        g.add(mk);
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([origin, pos]), new THREE.LineDashedMaterial({ color: pinColor(pin), dashSize: .1, gapSize: .08, transparent: true, opacity: .5 }));
        line.computeLineDistances(); g.add(line);
      }
    }
    if (sel?.type === 'volume' && this.volMeshes.has(sel.id)) this.tc.attach(this.volMeshes.get(sel.id));
  }

  applyTransform(final) {
    const obj = this.tc.object; if (!obj) return;
    const v = this.p.volumes.find(x => x.id === obj.userData.id); if (!v) return;
    const sc = obj.scale;
    const w = v.w * sc.x, h = v.h * sc.y, d = v.kind === 'cyl' ? w : v.d * sc.z;
    v.x = +obj.position.x.toFixed(3); v.y = +obj.position.z.toFixed(3);
    v.elev = +(obj.position.y - h / 2).toFixed(3);
    v.rot = +(-obj.rotation.y * 180 / Math.PI).toFixed(1);
    if (final) {
      v.w = +w.toFixed(3); v.h = +h.toFixed(3); v.d = +d.toFixed(3);
      if (v.elev < 0 && v.elev > -0.03) v.elev = 0;
      this.app.changed();
    } else this.app.refreshPanelSoft?.();
  }

  frame() {
    const box = new THREE.Box3().setFromObject(this.group);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()).length();
    this.controls.target.copy(c);
    this.camera.position.copy(c).add(new THREE.Vector3(0.6, 0.8, 1).normalize().multiplyScalar(s * 0.9));
    this.camera.updateProjectionMatrix();
  }
  focusPin(pin) {
    const p = new THREE.Vector3(pin.pos.x, pin.pos.z, pin.pos.y);
    const n = new THREE.Vector3(pin.normal?.x || 0, pin.normal?.z || 0, pin.normal?.y || 0);
    if (n.lengthSq() < 1e-6 || Math.abs(n.y) > 0.9) n.set(0.6, 0, 0.8);
    n.y = 0; n.normalize();
    this.controls.target.copy(p);
    this.camera.position.copy(p).add(n.multiplyScalar(2.4)).add(new THREE.Vector3(0, 1.1, 0));
    this.controls.update();
  }
  topView() {
    const box = new THREE.Box3().setFromObject(this.group); if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    this.controls.target.copy(c);
    this.camera.position.set(c.x, Math.max(s.x, s.z) * 1.3 + 2, c.z + 0.001);
  }
  getView() {
    return { pos: this.camera.position.toArray(), target: this.controls.target.toArray(), fov: this.camera.fov };
  }
  setView(v) {
    this.camera.position.fromArray(v.pos); this.controls.target.fromArray(v.target);
    this.camera.fov = v.fov || 50; this.camera.updateProjectionMatrix(); this.controls.update();
  }
  setFov(f) { this.camera.fov = f; this.camera.updateProjectionMatrix(); }

  snapshot(overlayImg, overlayOpacity) {
    this.tc.visible = false;
    this.renderer.render(this.scene, this.camera);
    const src = this.renderer.domElement;
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const ctx = c.getContext('2d');
    if (overlayImg) {
      // photo de calage sous la maquette
      const r = Math.min(c.width / overlayImg.naturalWidth, c.height / overlayImg.naturalHeight);
      const w = overlayImg.naturalWidth * r, h = overlayImg.naturalHeight * r;
      ctx.drawImage(src, 0, 0);
      ctx.globalAlpha = overlayOpacity; ctx.drawImage(overlayImg, (c.width - w) / 2, (c.height - h) / 2, w, h); ctx.globalAlpha = 1;
    } else ctx.drawImage(src, 0, 0);
    this.tc.visible = true;
    return c.toDataURL('image/png');
  }
}

export function pinColor(pin) {
  const map = { obs: '#021F5F', pattern: '#CE0019', carbo: '#70151C', calcination: '#A74B52', fusion: '#E6A200', arc: '#16769F', source: '#E94A31', combustible: '#655417', ventilation: '#4D915E', secours: '#515AA4', prelevement: '#944292', victime: '#131226' };
  return map[pin.category] || '#021F5F';
}

function makeLabel(text, color, round = false, ring = false) {
  const c = document.createElement('canvas'); const s = 128;
  c.width = s; c.height = s / (round ? 1 : 2);
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  if (round) { ctx.beginPath(); ctx.arc(s / 2, s / 2, s / 2 - 8, 0, 7); ctx.fill(); ctx.lineWidth = ring ? 12 : 8; ctx.strokeStyle = ring ? '#FFD400' : '#fff'; ctx.stroke(); }
  else { ctx.beginPath(); ctx.roundRect(4, 4, s - 8, s / 2 - 8, 14); ctx.fill(); }
  ctx.fillStyle = '#fff'; ctx.font = `800 ${round ? 60 : 40}px "Nunito Sans", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, s / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set(round ? 0.3 : 0.5, round ? 0.3 : 0.25, 1); sp.renderOrder = 10;
  return sp;
}
