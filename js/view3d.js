// Vue 3D : maquette générée depuis le plan + objets 3D éditables façon SketchUp
// Double-clic sur un objet = l'isoler (comme un groupe SketchUp) pour retravailler faces, arêtes, sommets.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { DAMAGE, dist } from './model.js';
import { panoDir, VERT, FRAG, loadTex } from './pano.js';
import { Modeler } from './model3d.js';
import { volParts, legacyParts, partEdges, faceNormal, faceCenter, faceArea, extrudeFace, splitFace, syncDims, scaleParts, boxPart, cylPart, prismPart, clonePart, bbox, len, sub } from './mesh.js';

const SEL = '#CE0019', HOV = '#FF8A00';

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

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#8a8f9e', 1.0));
    const sun = new THREE.DirectionalLight('#ffffff', 1.6);
    sun.position.set(12, 20, 8); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, near: 1, far: 80 });
    this.sun = sun; this.scene.add(sun);

    this.grid = new THREE.GridHelper(60, 60, '#C8CBD8', '#DFE1EA');
    this.grid.position.y = -0.005; this.scene.add(this.grid);
    this.group = new THREE.Group(); this.scene.add(this.group);
    this.hl = new THREE.Group(); this.scene.add(this.hl);
    this.pivot = new THREE.Object3D(); this.scene.add(this.pivot);

    this.tc = new TransformControls(this.camera, this.renderer.domElement);
    this.tc.setSize(0.9);
    this.tc.addEventListener('dragging-changed', e => {
      this.controls.enabled = !e.value;
      if (this.edit) { if (e.value) this.editTransformStart(); else this.editTransformEnd(); return; }
      if (e.value) this.app.commit(); else this.applyTransform(true);
    });
    this.tc.addEventListener('objectChange', () => { if (this.edit) this.editTransformMove(); else this.applyTransform(false); });
    this.scene.add(this.tc);

    this.opts = { wallOpacity: 1, showPins: true, cutHeight: null };
    this.mode = 'edit';
    this.edit = null; // { volId, tool, sel, hover }
    this.ray = new THREE.Raycaster();
    this.mod = new Modeler(this, app);
    this._bind();
    new ResizeObserver(() => this.resize()).observe(host);
    this.dirty = true;
    const loop = () => {
      requestAnimationFrame(loop); if (!this.active) return; this.controls.update();
      if (this.photo) { const off = this.controls.target.clone().sub(this.camera.position); this.camera.position.copy(this.photo.P); this.controls.target.copy(this.photo.P).add(off); this.camera.lookAt(this.controls.target); }
      this.renderer.render(this.scene, this.camera);
    };
    this.renderer.domElement.addEventListener('wheel', e => { if (!this.photo) return; e.preventDefault(); e.stopImmediatePropagation(); this.setFov(Math.max(15, Math.min(110, this.camera.fov * Math.exp(e.deltaY * 0.001)))); }, { passive: false, capture: true });
    loop();
  }
  get p() { return this.app.p; }
  resize() {
    const r = this.host.getBoundingClientRect(); if (!r.width) return;
    this.renderer.setSize(r.width, r.height);
    this.camera.aspect = r.width / r.height; this.camera.updateProjectionMatrix();
  }
  setActive(a) { this.active = a; if (a) { this.resize(); if (this.dirty) this.rebuild(); } }

  ndc(e) { const r = this.renderer.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }

  _bind() {
    const el = this.renderer.domElement;
    let downAt = null;
    el.addEventListener('pointerdown', e => {
      downAt = { x: e.clientX, y: e.clientY, gizmo: !!this.tc.object && this.tc.axis != null };
      if (!downAt.gizmo && this.mod.down(e)) return;
    });
    el.addEventListener('pointermove', e => {
      if (!this.tc.dragging && this.mod.move(e)) return;
      if (this.edit && !this.tc.dragging) { const h = this.pick(e); const k = JSON.stringify(h); if (k !== this._hk) { this._hk = k; this.edit.hover = h; this.updateHighlights(); } }
    });
    el.addEventListener('pointerup', e => {
      if (!downAt?.gizmo && this.mod.up(e)) return;
      if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4) return;
      if (this.tc.dragging || e.button !== 0 || downAt.gizmo) return;
      this.ray.setFromCamera(this.ndc(e), this.camera); this.ray.far = 500;
      if (this.edit) { this.edit.sel = this.pick(e); this.afterEditSelect(); return; }
      if (this.mode === 'pin') {
        const hit = this.ray.intersectObjects(this.solids || [], true).find(x => x.object.isMesh);
        if (hit) { let o = hit.object; while (o && !o.userData?.type && o.parent) o = o.parent; hit.target = o?.userData || {}; }
        if (!hit) { this.app.hint('Cliquez sur un mur, un sol ou un volume pour y poser l\'indice.'); return; }
        const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
        this.app.addPin3D({ x: +hit.point.x.toFixed(3), y: +hit.point.z.toFixed(3), z: +hit.point.y.toFixed(3) }, { x: n.x, y: n.z, z: n.y }, hit.target);
        return;
      }
      const u = this.hitUser(e);
      if (!u) { this.app.select(null); return; }
      if (u.type === 'photo') { this.app.select('photo', u.id); this.app.openPano(u.id); return; }
      if (u.type === 'pin') { const pp = this.p.photoPoints.find(x => x.id === u.ppId); const pin = pp?.pins.find(x => x.id === u.id); if (pin) this.app.pinClick(pp, pin); return; }
      if (u.type === 'pin3d') { const pin = this.p.pins3d.find(x => x.id === u.id); if (pin) this.app.pinClick(null, pin); return; }
      if (u.type === 'shot') { this.app.openPhotoItem({ kind: 'libre', ph: this.p.photos.find(x => x.id === u.id) }); return; }
      this.app.select(u.type, u.id);
    });
    el.addEventListener('dblclick', e => {
      if (this.mod.isModeling()) { if (this.mod.d?.pts) { this.mod.d = null; this.mod.clearPreview(); } return; }
      this.ray.setFromCamera(this.ndc(e), this.camera);
      if (this.edit) {
        const h = this.pick(e);
        if (!h) { this.exitGroup(); return; }
        this.edit.sel = { partId: h.partId, kind: 'part' }; this.afterEditSelect(); return;
      }
      const vols = [...(this.volMeshes?.values() || [])];
      const hit = this.ray.intersectObjects(vols, true).find(x => x.object.isMesh);
      let o = hit?.object; while (o && o.userData?.type !== 'volume' && o.parent) o = o.parent;
      if (o?.userData?.type === 'volume') this.enterGroup(o.userData.id);
    });
    window.addEventListener('keydown', e => {
      if (!this.active || e.target.closest('input,textarea,select,[contenteditable]') || document.querySelector('.modal-back')) return;
      if (this.mod.key(e)) { e.preventDefault(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const K = { ' ': 'select', l: 'line', a: 'arc', r: 'rect', c: 'circle', p: 'push', m: 'move', g: 'move', q: 'rotate', s: 'scale', e: 'erase', d: 'divide' }[e.key.toLowerCase()];
      if (K) { this.mod.setTool(K); e.preventDefault(); return; }
      if (e.key === 'Escape') { if (this.edit) { if (this.edit.sel) { this.edit.sel = null; this.afterEditSelect(); } else this.exitGroup(); } else this.mod.setTool('select'); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { if (this.edit) this.deleteSelection(); else if (this.app.sel) this.app.deleteSel(); e.preventDefault(); }
    });
  }
  hitUser(e) {
    this.ray.setFromCamera(this.ndc(e), this.camera); this.ray.far = 500;
    const hits = this.ray.intersectObjects(this.group.children, true);
    for (const h of hits) { let o = h.object; while (o && !o.userData?.type && o.parent && o.parent !== this.group) o = o.parent; if (o?.userData?.type && (h.object.isMesh || h.object.isSprite)) return o.userData; }
    return null;
  }

  mat(color, opacity = 1, side = THREE.FrontSide) {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, transparent: opacity < 1, opacity, side, depthWrite: opacity >= 1, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  }

  // ---------------------------------------------------------------- Construction de la scène
  buildVolume(v, { ghost = false, editing = false } = {}) {
    const sel = this.app.sel;
    const obj = new THREE.Group();
    obj.position.set(v.x, v.elev, v.y); obj.rotation.y = -v.rot * Math.PI / 180;
    obj.userData = { type: 'volume', id: v.id };
    const isSel = sel?.id === v.id && !editing;
    for (const part of volParts(v)) {
      const col = v.damage ? DAMAGE[v.damage].color : (part.color || v.color);
      const geo = partGeometry(part);
      const m = new THREE.Mesh(geo, this.mat(col, ghost ? 0.12 : (v.opacity ?? 1), THREE.DoubleSide));
      m.castShadow = !ghost; m.receiveShadow = !ghost;
      if (editing) m.userData = { type: 'part', volId: v.id, partId: part.id };
      obj.add(m);
      const ep = []; for (const [a, b] of partEdges(part)) ep.push(...part.verts[a], ...part.verts[b]);
      const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3));
      obj.add(new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: isSel ? SEL : '#131226', transparent: true, opacity: ghost ? .08 : isSel || editing ? 1 : .45 })));
    }
    return obj;
  }

  rebuild() {
    this.dirty = false;
    const g = this.group, p = this.p; if (!p) return;
    if (!this.edit) this.tc.detach();
    g.traverse(o => { o.geometry?.dispose?.(); });
    g.clear();
    const sel = this.app.sel, E = this.edit;
    const ghost = !!E;

    for (const L of p.layers || []) {
      if (!L.show3d || L.visible === false) continue;
      const r = this.app.plan.rectified(L); if (!r) continue;
      const tex = new THREE.CanvasTexture(r.canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      const geo = new THREE.PlaneGeometry(r.w, r.h); geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: (L.opacity ?? 0.8) * (ghost ? .3 : 1), depthWrite: false, side: THREE.DoubleSide }));
      m.position.set(r.minX + (L.off?.x || 0) + r.w / 2, 0.006, r.minY + (L.off?.y || 0) + r.h / 2); m.renderOrder = 1;
      g.add(m);
    }
    for (const r of p.rooms) {
      const shape = new THREE.Shape(r.points.map(q => new THREE.Vector2(q.x, q.y)));
      const geo = new THREE.ShapeGeometry(shape); geo.rotateX(Math.PI / 2);
      const col = r.damage ? DAMAGE[r.damage].color : (r.floor || '#D8CBB5');
      const m = new THREE.Mesh(geo, this.mat(sel?.id === r.id ? '#F3C6CC' : col, ghost ? .25 : 1, THREE.DoubleSide));
      m.position.y = 0.002; m.receiveShadow = true; m.userData = { type: 'room', id: r.id };
      g.add(m);
    }
    for (const w of p.walls) {
      const L = dist(w.a, w.b); if (L < 1e-3) continue;
      const H = this.opts.cutHeight ? Math.min(w.height, this.opts.cutHeight) : w.height;
      const T = w.thickness;
      const ang = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
      const ops = p.openings.filter(o => o.wallId === w.id).map(o => ({ ...o, s0: o.t * L - o.width / 2, s1: o.t * L + o.width / 2 })).sort((a, b) => a.s0 - b.s0);
      const pieces = [];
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
      const material = this.mat(sel?.id === w.id ? SEL : col, ghost ? 0.1 : this.opts.wallOpacity);
      const wg = new THREE.Group();
      wg.position.set(w.a.x, 0, w.a.y); wg.rotation.y = -ang;
      for (const [s0, s1, y0, y1] of pieces) {
        if (s1 - s0 < 1e-3 || y1 - y0 < 1e-3) continue;
        const m = new THREE.Mesh(new THREE.BoxGeometry(s1 - s0, y1 - y0, T), material);
        m.position.set((s0 + s1) / 2, (y0 + y1) / 2, 0);
        m.castShadow = !ghost; m.receiveShadow = true; m.userData = { type: 'wall', id: w.id };
        wg.add(m);
      }
      if (!ghost) for (const o of ops) {
        const fm = new THREE.Mesh(new THREE.BoxGeometry(o.width, o.height, 0.04), this.mat(sel?.id === o.id ? SEL : (o.type === 'door' ? '#7A5C3E' : '#9FC3D8'), o.type === 'door' ? 0.55 : 0.35));
        fm.position.set(o.t * L, o.sill + o.height / 2, 0); fm.userData = { type: 'opening', id: o.id };
        wg.add(fm);
      }
      g.add(wg);
    }
    this.volMeshes = new Map();
    for (const v of p.volumes) {
      const editing = E?.volId === v.id;
      const obj = this.buildVolume(v, { ghost: ghost && !editing, editing });
      g.add(obj); this.volMeshes.set(v.id, obj);
    }
    const solids = g.children.slice();
    this.solids = solids;
    g.updateMatrixWorld(true);
    if (!ghost && !this.noMarkers && !this.photo) this.buildMarkers(solids);
    g.updateMatrixWorld(true);
    if (this.photo) this.photoLook3D();
    if (E) this.updateHighlights();
    else if (sel?.type === 'volume' && this.volMeshes.has(sel.id)) this.tc.attach(this.volMeshes.get(sel.id));
  }
  buildMarkers(solids) {
    const g = this.group, p = this.p, sel = this.app.sel;
    if (this.opts.showPins) for (const pin of p.pins3d || []) {
      const pos = new THREE.Vector3(pin.pos.x, pin.pos.z, pin.pos.y);
      const nrm = new THREE.Vector3(pin.normal?.x || 0, pin.normal?.z || 1, pin.normal?.y || 0).normalize();
      const head = pos.clone().add(nrm.clone().multiplyScalar(0.28));
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([pos, head]), new THREE.LineBasicMaterial({ color: pinColor(pin) })));
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshBasicMaterial({ color: pinColor(pin) }));
      dot.position.copy(pos); g.add(dot);
      const mk = makeLabel(String(pin.num), pinColor(pin), true, sel?.id === pin.id || this.app.selPinId === pin.id);
      mk.position.copy(head); mk.userData = { type: 'pin3d', id: pin.id };
      g.add(mk);
    }
    for (const l of p.landmarks || []) {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.07), new THREE.MeshBasicMaterial({ color: '#E6A200' }));
      m.position.set(l.x, l.z, l.y); m.userData = { type: 'landmark', id: l.id }; g.add(m);
      const lb = makeLabel(l.name, '#9A6B00'); lb.position.set(l.x, l.z + 0.2, l.y); lb.scale.multiplyScalar(0.7); g.add(lb);
    }
    // photos classiques calées : petite pyramide de prise de vue
    for (const ph of p.photos || []) {
      if (!ph.cam) continue;
      const cam = camFromDesc(ph.cam);
      const s = 0.35, t = Math.tan(cam.fov * Math.PI / 360) * s, a = t * cam.aspect;
      const pts = [[0, 0, 0], [-a, -t, -s], [0, 0, 0], [a, -t, -s], [0, 0, 0], [a, t, -s], [0, 0, 0], [-a, t, -s], [-a, -t, -s], [a, -t, -s], [a, -t, -s], [a, t, -s], [a, t, -s], [-a, t, -s], [-a, t, -s], [-a, -t, -s]].map(q => new THREE.Vector3(...q).applyQuaternion(cam.quaternion).add(cam.position));
      const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#16769F' }));
      g.add(lines);
      const lb = makeLabel('📷', '#16769F'); lb.position.copy(cam.position); lb.scale.multiplyScalar(0.6); lb.userData = { type: 'shot', id: ph.id }; g.add(lb);
    }
    for (const pp of p.photoPoints) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 14), new THREE.MeshStandardMaterial({ color: sel?.id === pp.id ? SEL : (pp.photoBlobId ? '#021F5F' : '#868AA0'), emissive: '#021F5F', emissiveIntensity: .2 }));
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
  }

  applyTransform(final) {
    const obj = this.tc.object; if (!obj) return;
    const v = this.p.volumes.find(x => x.id === obj.userData.id); if (!v) return;
    const sc = obj.scale;
    v.x = +obj.position.x.toFixed(3); v.y = +obj.position.z.toFixed(3);
    v.elev = +obj.position.y.toFixed(3);
    v.rot = +(-obj.rotation.y * 180 / Math.PI).toFixed(1);
    if (final) {
      if (Math.abs(sc.x - 1) > 1e-6 || Math.abs(sc.y - 1) > 1e-6 || Math.abs(sc.z - 1) > 1e-6) {
        if (!v.parts?.length) { v.parts = legacyParts(v); v.kind = 'group'; }
        scaleParts(v, sc.x, sc.y, sc.z);
      }
      if (v.elev < 0 && v.elev > -0.03) v.elev = 0;
      this.app.changed();
    } else this.app.refreshPanelSoft?.();
  }

  // ---------------------------------------------------------------- Édition d'un objet isolé (groupe)
  vol() { return this.p.volumes.find(v => v.id === this.edit?.volId); }
  part(id) { return this.vol()?.parts.find(p => p.id === id); }
  enterGroup(volId, { keepTool = false } = {}) {
    const v = this.p.volumes.find(x => x.id === volId); if (!v) return;
    if (!v.parts?.length && v.kind !== 'group') { this.app.commit(); v.parts = legacyParts(v); v.kind = 'group'; }
    v.parts ||= [];
    this.edit = { volId, tool: 'select', sel: null, hover: null };
    if (!keepTool) this.mod.setTool('select'); else this.mod.setTool(this.mod.tool);
    this.tc.detach(); this.lastPush = null; this.typed = '';
    this.app.sel = { type: 'volume', id: volId };
    this.rebuild(); this.app.onGroupChange?.();
  }
  exitGroup() {
    const v = this.vol();
    if (v && !v.parts?.length) this.p.volumes = this.p.volumes.filter(x => x !== v);
    else if (v) syncDims(v);
    this.mod.d = null; this.mod.clearPreview(); this.mod.setTool('select');
    this.edit = null; this.tc.detach(); this.hl.clear(); this.lastPush = null; this.showVcb(null);
    this.app.changed(); this.app.onGroupChange?.();
  }
  setEditTool(tool, tcMode) {
    if (!this.edit) return;
    this.edit.tool = tool; this.lastPush = null; this.typed = ''; this.showVcb(null);
    if (tcMode) this.tc.setMode(tcMode);
    this.afterEditSelect();
  }
  // Repère d'un objet : matrices local ↔ monde
  volMatrix(v = this.vol()) { const o = new THREE.Object3D(); o.position.set(v.x, v.elev, v.y); o.rotation.y = -v.rot * Math.PI / 180; o.updateMatrixWorld(); return o.matrixWorld.clone(); }

  // Sommet > arête > face, au plus près du curseur et visible
  pick(e) {
    const v = this.vol(); if (!v) return null;
    const M = this.volMatrix(v), r = this.renderer.domElement.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    this.ray.setFromCamera(this.ndc(e), this.camera); this.ray.far = 500;
    const meshes = this.volMeshes.get(v.id)?.children.filter(o => o.isMesh) || [];
    const hit = this.ray.intersectObjects(meshes, false)[0];
    const hitD = hit ? hit.distance : Infinity;
    const toS = (q) => { const w = new THREE.Vector3(...q).applyMatrix4(M); const d = w.distanceTo(this.camera.position); const s = w.project(this.camera); return { x: (s.x + 1) / 2 * r.width, y: (1 - s.y) / 2 * r.height, d, ok: s.z < 1 }; };
    let best = null;
    for (const part of v.parts) {
      const S = part.verts.map(toS);
      S.forEach((s, i) => { if (!s.ok || s.d > hitD + 0.05) return; const dd = Math.hypot(s.x - mx, s.y - my); if (dd < 9 && (!best || dd < best.dd)) best = { partId: part.id, kind: 'vertex', idx: i, dd }; });
    }
    if (best) return strip(best);
    for (const part of v.parts) {
      const S = part.verts.map(toS);
      for (const [a, b] of partEdges(part)) {
        const A = S[a], B = S[b]; if (!A.ok || !B.ok) continue;
        if (Math.min(A.d, B.d) > hitD + 0.05) continue;
        const dd = segDist(mx, my, A, B);
        if (dd < 6 && (!best || dd < best.dd)) best = { partId: part.id, kind: 'edge', idx: [a, b], dd };
      }
    }
    if (best) return strip(best);
    if (hit) { const tri = hit.faceIndex; const fi = hit.object.geometry.userData.triMap[tri]; return { partId: hit.object.userData.partId, kind: 'face', idx: fi }; }
    return null;
  }
  selVerts(s = this.edit?.sel) {
    if (!s) return [];
    const part = this.part(s.partId); if (!part) return [];
    if (s.kind === 'vertex') return [s.idx];
    if (s.kind === 'edge') return s.idx.slice();
    if (s.kind === 'face') return part.faces[s.idx].slice();
    return part.verts.map((_, i) => i);
  }
  afterEditSelect() {
    const E = this.edit; if (!E) return;
    this.tc.detach();
    if (E.sel && E.tool === 'move') {
      const v = this.vol(), part = this.part(E.sel.partId), M = this.volMatrix(v);
      const idx = this.selVerts();
      const c = new THREE.Vector3(); idx.forEach(i => c.add(new THREE.Vector3(...part.verts[i]))); c.multiplyScalar(1 / idx.length).applyMatrix4(M);
      this.pivot.position.copy(c); this.pivot.rotation.set(0, -v.rot * Math.PI / 180, 0); this.pivot.scale.set(1, 1, 1); this.pivot.updateMatrixWorld();
      this.tc.attach(this.pivot);
    }
    this.updateHighlights(); this.app.refreshPanel();
  }
  updateHighlights() {
    const hl = this.hl; hl.traverse(o => o.geometry?.dispose?.()); hl.clear();
    const E = this.edit; if (!E) return;
    const v = this.vol(); if (!v) return;
    const M = this.volMatrix(v);
    const draw = (s, color, strong) => {
      if (!s) return;
      const part = this.part(s.partId); if (!part) return;
      const W = (i) => new THREE.Vector3(...part.verts[i]).applyMatrix4(M);
      if (s.kind === 'vertex') { const m = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshBasicMaterial({ color, depthTest: false })); m.position.copy(W(s.idx)); m.renderOrder = 20; hl.add(m); }
      else if (s.kind === 'edge') { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([W(s.idx[0]), W(s.idx[1])]), new THREE.LineBasicMaterial({ color, depthTest: false, linewidth: 3 })); l.renderOrder = 20; hl.add(l); [s.idx[0], s.idx[1]].forEach(i => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 6), new THREE.MeshBasicMaterial({ color, depthTest: false })); m.position.copy(W(i)); m.renderOrder = 20; hl.add(m); }); }
      else if (s.kind === 'face') {
        const f = part.faces[s.idx], pts = []; for (let k = 1; k < f.length - 1; k++) pts.push(W(f[0]), W(f[k]), W(f[k + 1]));
        const m = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints(pts), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: strong ? .45 : .25, side: THREE.DoubleSide, depthTest: false })); m.renderOrder = 19; hl.add(m);
        const loop = f.map(W); loop.push(loop[0]);
        const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(loop), new THREE.LineBasicMaterial({ color, depthTest: false })); l.renderOrder = 20; hl.add(l);
      } else {
        const ep = []; for (const [a, b] of partEdges(part)) ep.push(W(a), W(b));
        const l = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ep), new THREE.LineBasicMaterial({ color, depthTest: false })); l.renderOrder = 20; hl.add(l);
      }
    };
    if (E.hover && JSON.stringify(E.hover) !== JSON.stringify(E.sel)) draw(E.hover, HOV, false);
    draw(E.sel, SEL, true);
    // contour de l'objet isolé
    if (!v.parts.length) return;
    const b = bbox(v.parts), box = new THREE.Box3(new THREE.Vector3(...b.mn), new THREE.Vector3(...b.mx));
    const helper = new THREE.Box3Helper(box, 0x16769F); helper.applyMatrix4(M); helper.material.transparent = true; helper.material.opacity = .5; hl.add(helper);
  }
  refreshGroup() {
    const v = this.vol(); if (!v) return;
    const old = this.volMeshes.get(v.id); if (old) { old.traverse(o => o.geometry?.dispose?.()); this.group.remove(old); }
    const obj = this.buildVolume(v, { editing: true }); this.group.add(obj); this.volMeshes.set(v.id, obj); obj.updateMatrixWorld(true);
    this.updateHighlights();
  }

  // Pousser / tirer une face (Ctrl = extruder une nouvelle partie)
  pushStart(e) {
    const h = this.pick(e);
    if (!h || h.kind !== 'face') return;
    const v = this.vol(), part = this.part(h.partId);
    this.app.commit();
    let face = h.idx;
    if (e.ctrlKey || e.metaKey || e.altKey) extrudeFace(part, face);
    const idx = part.faces[face].slice();
    const nL = faceNormal(part.verts, part.faces[face]);
    const M = this.volMatrix(v), R = new THREE.Matrix4().extractRotation(M);
    const nW = new THREE.Vector3(...nL).applyMatrix4(R).normalize();
    const cW = new THREE.Vector3(...faceCenter(part.verts, part.faces[face])).applyMatrix4(M);
    this.push = { partId: part.id, idx, nL, nW, cW, orig: idx.map(i => part.verts[i].slice()), t0: null, delta: 0 };
    this.controls.enabled = false;
    this.edit.sel = { partId: part.id, kind: 'face', idx: face };
    this.refreshGroup();
    this.pushMove(e);
  }
  pushMove(e) {
    const P = this.push; if (!P) return;
    this.ray.setFromCamera(this.ndc(e), this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction, n = P.nW;
    const w0 = P.cW.clone().sub(o), b = n.dot(d), dd = n.dot(w0), ee = d.dot(w0), den = 1 - b * b;
    if (den < 1e-4) return;
    const t = (b * ee - dd) / den;
    if (P.t0 == null) P.t0 = t;
    let delta = t - P.t0;
    delta = Math.round(delta * 100) / 100;
    this.setPushDelta(delta);
  }
  setPushDelta(delta) {
    const P = this.push || this.lastPush; if (!P) return;
    const part = this.part(P.partId); if (!part) return;
    P.delta = delta;
    P.idx.forEach((i, k) => { part.verts[i] = [P.orig[k][0] + P.nL[0] * delta, P.orig[k][1] + P.nL[1] * delta, P.orig[k][2] + P.nL[2] * delta]; });
    this.refreshGroup();
    this.showVcb(fmt(Math.abs(delta)));
    this.app.hint(`Pousser / tirer : ${fmt(delta)} m — tapez une distance puis Entrée pour la fixer.`);
  }
  pushEnd() {
    const P = this.push; this.push = null; this.controls.enabled = true;
    if (!P) return;
    this.lastPush = P; this.typed = '';
    this.app.changed(); this.updateHighlights();
  }
  applyTypedPush() {
    const val = parseFloat((this.typed || '').replace(',', '.')); this.typed = '';
    if (!isFinite(val) || !this.lastPush) return;
    this.app.commit();
    const sign = this.lastPush.delta < 0 ? -1 : 1;
    this.setPushDelta(sign * Math.abs(val));
    this.app.changed();
  }
  showVcb(txt, typing = false) {
    const box = document.getElementById('vcb3d'); if (!box) return;
    box.classList.toggle('hidden', txt == null);
    if (txt == null) return;
    box.querySelector('input').value = txt; box.classList.toggle('typing', typing);
  }

  // Déplacer / pivoter / mettre à l'échelle la sélection avec la poignée
  editTransformStart() {
    this.app.commit();
    const part = this.part(this.edit.sel?.partId); if (!part) return;
    this.pivot.updateMatrixWorld();
    this.tStart = { inv: this.pivot.matrixWorld.clone().invert(), idx: this.selVerts(), orig: part.verts.map(q => q.slice()) };
  }
  editTransformMove() {
    const T = this.tStart; if (!T) return;
    const v = this.vol(), part = this.part(this.edit.sel.partId), M = this.volMatrix(v), Mi = M.clone().invert();
    this.pivot.updateMatrixWorld();
    const D = this.pivot.matrixWorld.clone().multiply(T.inv);
    for (const i of T.idx) { const w = new THREE.Vector3(...T.orig[i]).applyMatrix4(M).applyMatrix4(D).applyMatrix4(Mi); part.verts[i] = [r3(w.x), r3(w.y), r3(w.z)]; }
    this.refreshGroup();
  }
  editTransformEnd() { this.tStart = null; this.app.changed(); this.afterEditSelect(); }

  // Ajout / suppression de pièces
  addPart(kind) {
    const v = this.vol(); if (!v) return;
    this.app.commit();
    const b = bbox(v.parts);
    const at = this.edit.sel ? (() => { const part = this.part(this.edit.sel.partId); const idx = this.selVerts(); const c = [0, 0, 0]; idx.forEach(i => { c[0] += part.verts[i][0]; c[1] += part.verts[i][1]; c[2] += part.verts[i][2]; }); return [c[0] / idx.length, b.mx[1], c[2] / idx.length]; })() : [(b.mn[0] + b.mx[0]) / 2, b.mx[1], (b.mn[2] + b.mx[2]) / 2];
    const s = Math.max(0.2, Math.min(0.5, Math.min(b.size[0], b.size[2]) / 2));
    const part = kind === 'cyl' ? cylPart(s / 2, s, at) : kind === 'prism' ? prismPart(s, s / 2, s, at) : boxPart(s, s, s, at);
    v.parts.push(part);
    this.edit.sel = { partId: part.id, kind: 'part' };
    this.setEditTool('move', 'translate');
    this.refreshGroup(); this.app.changed();
  }
  duplicatePart() {
    const v = this.vol(), part = this.part(this.edit?.sel?.partId); if (!part) return;
    this.app.commit();
    const b = bbox([part]);
    const c = clonePart(part, [b.size[0] + 0.05, 0, 0]); v.parts.push(c);
    this.edit.sel = { partId: c.id, kind: 'part' }; this.setEditTool('move', 'translate');
    this.refreshGroup(); this.app.changed();
  }
  deleteSelection() {
    const v = this.vol(), s = this.edit?.sel; if (!s) return;
    if (v.parts.length <= 1) { this.app.hint('Un objet doit garder au moins une pièce.'); return; }
    this.app.commit();
    v.parts = v.parts.filter(p => p.id !== s.partId);
    this.edit.sel = null; this.tc.detach(); this.refreshGroup(); this.app.changed();
  }
  splitSelectedFace() {
    const s = this.edit?.sel; if (s?.kind !== 'face') return;
    const part = this.part(s.partId); this.app.commit();
    if (!splitFace(part, s.idx)) { this.app.hint('Seules les faces à 4 côtés peuvent être coupées en deux.'); return; }
    this.refreshGroup(); this.app.changed();
  }
  selectionInfo() {
    const s = this.edit?.sel; if (!s) return null;
    const part = this.part(s.partId); if (!part) return null;
    if (s.kind === 'edge') return { label: 'Arête', value: fmt(len(sub(part.verts[s.idx[1]], part.verts[s.idx[0]]))) + ' m' };
    if (s.kind === 'face') return { label: 'Face', value: fmt(faceArea(part.verts, part.faces[s.idx])) + ' m²' };
    if (s.kind === 'vertex') { const q = part.verts[s.idx]; return { label: 'Sommet', value: `hauteur ${fmt(q[1])} m` }; }
    const b = bbox([part]); return { label: 'Pièce « ' + (part.name || 'pièce') + ' »', value: `${fmt(b.size[0])} × ${fmt(b.size[2])} × ${fmt(b.size[1])} m` };
  }

  // ---------------------------------------------------------------- Caméra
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
  focusVolume(v) {
    const obj = this.volMeshes?.get(v.id); if (!obj) return;
    const box = new THREE.Box3().setFromObject(obj), c = box.getCenter(new THREE.Vector3()), s = Math.max(0.8, box.getSize(new THREE.Vector3()).length());
    this.controls.target.copy(c); this.camera.position.copy(c).add(new THREE.Vector3(0.45, 1.5, 0.75).normalize().multiplyScalar(s * 1.8)); this.controls.update();
  }
  topView() {
    const box = new THREE.Box3().setFromObject(this.group); if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    this.controls.target.copy(c);
    this.camera.position.set(c.x, Math.max(s.x, s.z) * 1.3 + 2, c.z + 0.001);
  }
  // ---------------------------------------------------------------- Modélisation dans la photo 360°
  // La caméra est placée au point de prise de vue, la photo sert de fond : on modélise « par-dessus » la photo.
  async enterPhoto(pp, look) {
    if (this.photo) this.exitPhoto({ keepView: true });
    const P = new THREE.Vector3(pp.x, pp.camHeight ?? 1.6, pp.y);
    const mat = new THREE.ShaderMaterial({ uniforms: { map: { value: null }, map2: { value: null }, mixv: { value: 0 }, off2: { value: 0 }, bright: { value: 1 } }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(100, 96, 64), mat);
    sphere.position.copy(P); sphere.rotation.y = -pp.yaw; sphere.renderOrder = -10; sphere.frustumCulled = false;
    sphere.raycast = () => {};
    this.photo = { pp, P, sphere, saved: this.getView(), bg: this.scene.background };
    this.scene.add(sphere); this.scene.background = new THREE.Color('#15171c'); this.grid.visible = false;
    Object.assign(this.controls, { enableZoom: false, enablePan: false, enableDamping: false, rotateSpeed: -0.35 });
    this.camera.fov = look?.fov || 75; this.camera.updateProjectionMatrix();
    const d = panoDir(look?.lon || 0, look?.lat || 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), -pp.yaw);
    this.camera.position.copy(P); this.controls.target.copy(P).add(d.multiplyScalar(0.05)); this.camera.lookAt(this.controls.target);
    this.rebuild();
    const tex = await loadTex(this.renderer, pp.photoBlobId);
    if (this.photo?.sphere === sphere) mat.uniforms.map.value = tex; else tex.dispose();
  }
  photoLook() {
    const d = this.controls.target.clone().sub(this.camera.position).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.photo?.pp.yaw || 0);
    return { lon: Math.atan2(d.z, d.x), lat: Math.asin(Math.max(-1, Math.min(1, d.y))), fov: this.camera.fov };
  }
  exitPhoto({ keepView = false } = {}) {
    const ph = this.photo; if (!ph) return;
    this.scene.remove(ph.sphere); ph.sphere.geometry.dispose(); ph.sphere.material.uniforms.map.value?.dispose(); ph.sphere.material.dispose();
    this.scene.background = ph.bg; this.grid.visible = true;
    Object.assign(this.controls, { enableZoom: true, enablePan: true, enableDamping: true, rotateSpeed: 1 });
    this.photo = null;
    if (!keepView) this.setView(ph.saved);
    this.rebuild();
  }
  // maquette translucide pour laisser voir la photo
  photoLook3D() {
    const E = this.edit, P = this.photo.P;
    // le repère du point de vue lui-même boucherait l'image
    for (const o of this.group.children) {
      const near = Math.hypot(o.position.x - P.x, o.position.z - P.z) < 0.8;
      if (near && (o.userData?.type === 'photo' || o.isSprite || (o.isMesh && !o.userData?.type))) o.visible = false;
    }
    this.group.traverse(o => {
      if (!o.material || o === this.photo?.sphere) return;
      const t = o.userData?.type, ms = Array.isArray(o.material) ? o.material : [o.material];
      if (o.isMesh && (t === 'room' || (o.material.map && o.parent === this.group))) { o.visible = false; return; }
      const inEdit = E && o.userData?.volId === E.volId;
      for (const m of ms) {
        if (o.isMesh) { m.transparent = true; m.depthWrite = false; m.opacity = Math.min(m.opacity ?? 1, inEdit ? 0.45 : t === 'wall' || t === 'opening' ? 0.12 : 0.3); }
        else if (o.isLineSegments) { m.transparent = true; m.opacity = Math.max(m.opacity, inEdit ? 1 : 0.7); }
        m.needsUpdate = true;
      }
      if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; }
    });
  }
  getView() { return { pos: this.camera.position.toArray(), target: this.controls.target.toArray(), fov: this.camera.fov }; }
  setView(v) {
    this.camera.position.fromArray(v.pos); this.controls.target.fromArray(v.target);
    this.camera.fov = v.fov || 50; this.camera.updateProjectionMatrix(); this.controls.update();
  }
  setFov(f) { this.camera.fov = f; this.camera.updateProjectionMatrix(); }
  // Se placer exactement à l'endroit d'une photo calée (la photo étant affichée « contenue » dans la vue)
  setViewFromCam(desc) {
    const c = camFromDesc(desc);
    const viewAspect = this.camera.aspect;
    let fov = desc.fov;
    if (viewAspect < desc.aspect) fov = 2 * Math.atan(Math.tan(desc.fov * Math.PI / 360) * desc.aspect / viewAspect) * 180 / Math.PI;
    this.camera.position.copy(c.position); this.camera.quaternion.copy(c.quaternion); this.camera.fov = fov; this.camera.updateProjectionMatrix();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion);
    this.controls.target.copy(c.position).add(dir.multiplyScalar(3)); this.controls.update();
    this.camera.quaternion.copy(c.quaternion);
  }
  // Description de la caméra courante (pour les croquis en perspective)
  camDesc() {
    const el = this.renderer.domElement;
    return { pos: this.camera.position.toArray(), quat: this.camera.quaternion.toArray(), fov: this.camera.fov, aspect: el.width / el.height };
  }

  snapshot(overlayImg, overlayOpacity) {
    this.tc.visible = false; this.hl.visible = false;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    const src = this.renderer.domElement;
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(src, 0, 0);
    if (overlayImg) {
      const r = Math.min(c.width / overlayImg.naturalWidth, c.height / overlayImg.naturalHeight);
      const w = overlayImg.naturalWidth * r, h = overlayImg.naturalHeight * r;
      ctx.globalAlpha = overlayOpacity; ctx.drawImage(overlayImg, (c.width - w) / 2, (c.height - h) / 2, w, h); ctx.globalAlpha = 1;
    }
    this.tc.visible = true; this.hl.visible = true;
    return c.toDataURL('image/png');
  }
}

// ---------------------------------------------------------------- utilitaires
export function partGeometry(part) {
  const pos = [], triMap = [];
  part.faces.forEach((f, fi) => { for (let k = 1; k < f.length - 1; k++) { pos.push(...part.verts[f[0]], ...part.verts[f[k]], ...part.verts[f[k + 1]]); triMap.push(fi); } });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals(); geo.userData.triMap = triMap;
  return geo;
}
export function camFromDesc(d) {
  const c = new THREE.PerspectiveCamera(d.fov, d.aspect, 0.02, 500);
  c.position.fromArray(d.pos); c.quaternion.fromArray(d.quat); c.updateMatrixWorld(); c.updateProjectionMatrix();
  return c;
}
function segDist(px, py, a, b) { const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1; let t = ((px - a.x) * dx + (py - a.y) * dy) / L; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - a.x - t * dx, py - a.y - t * dy); }
function strip(b) { const { dd, ...r } = b; return r; }
const r3 = (x) => Math.round(x * 1000) / 1000;
const fmt = (v) => (Math.round(v * 100) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 });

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
