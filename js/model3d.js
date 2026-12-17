// Outils de modélisation façon SketchUp dans la vue 3D
// Ligne (L), Arc (A), Rectangle (R), Cercle (C), Pousser/tirer (P), Déplacer (M ou G), Pivoter (Q), Échelle (S),
// Diviser une arête, Gomme (E). Inférences : extrémité, milieu, sur l'arête, sur la face, axes rouge / vert / bleu.
// Saisie au clavier : longueur, « 4;3 » (rectangle), rayon, « *5 » (5 copies), « /4 » (4 copies réparties).
import * as THREE from 'three';
import { uid } from './db.js';
import { partEdges, faceNormal, faceCenter, extrudeFace, flatPart, splitFaceByChain, divideEdge, mergeFacesOnEdge, arcPoints, clonePart, sub, add, scale, len, dot, cross, norm3, bbox } from './mesh.js';

const AXES = [{ d: [1, 0, 0], name: 'Axe rouge', color: '#D62828' }, { d: [0, 0, 1], name: 'Axe vert', color: '#2A9D3A' }, { d: [0, 1, 0], name: 'Axe bleu', color: '#1E5BD8' }];
const DRAW = ['line', 'arc', 'rect', 'circle'];
export const MODEL_TOOLS = ['select', 'line', 'arc', 'rect', 'circle', 'push', 'move', 'rotate', 'scale', 'divide', 'erase'];
const LABELS = { line: 'Longueur', arc: 'Flèche', rect: 'Dimensions', circle: 'Rayon', push: 'Distance', move: 'Distance', divide: 'Segments' };
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const fmt = (v) => (Math.round(v * 100) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 });

export class Modeler {
  constructor(view, app) {
    this.view = view; this.app = app;
    this.tool = 'select'; this.div = 2; this.d = null; this.typed = '';
    this.prev = new THREE.Group(); this.prev.renderOrder = 30; view.scene.add(this.prev);
  }
  get edit() { return this.view.edit; }
  vol() { return this.view.vol(); }
  part(id) { return this.vol()?.parts.find(p => p.id === id); }
  tip() { return document.getElementById('inf3d'); }

  // ---------------------------------------------------------------- outil courant
  setTool(t) {
    this.tool = t; this.d = null; this.lock = null; this.typed = ''; this.clearPreview();
    const V = this.view;
    V.controls.mouseButtons.LEFT = t === 'select' ? THREE.MOUSE.ROTATE : null;
    if (V.edit) {
      if (t === 'rotate' || t === 'scale') V.setEditTool('move', t === 'rotate' ? 'rotate' : 'scale');
      else { V.edit.tool = t === 'select' ? 'select' : 'model'; V.tc.detach(); V.updateHighlights(); }
    } else if ((t === 'rotate' || t === 'scale' || t === 'move') && this.app.sel?.type === 'volume') {
      V.tc.setMode(t === 'rotate' ? 'rotate' : t === 'scale' ? 'scale' : 'translate');
    }
    this.vcb(null);
    const H = {
      select: 'Sélection : clic = face / arête / sommet, double-clic = objet. Molette enfoncée = tourner, Maj + molette = se déplacer.',
      line: 'Ligne (L) : cliquez point par point (sur une face ou au sol). Flèches → ← ↑ = bloquer sur l\'axe X, Y ou Z. Couper une face : partez d\'un bord et finissez sur un autre bord. Fermer le contour crée une face. Tapez une longueur + Entrée.',
      arc: 'Arc (A) : début, fin, puis la flèche de l\'arc. D\'un bord à l\'autre d\'une face, l\'arc la découpe.',
      rect: 'Rectangle (R) : deux angles opposés, ou tapez « 1,2;0,6 » + Entrée. Flèches : ↑ = au sol, → / ← = plan vertical. Puis Pousser/tirer (P) pour lui donner du volume.',
      circle: 'Cercle (C) : le centre puis le rayon (ou tapez le rayon + Entrée).',
      push: 'Pousser / tirer (P) : cliquez une face et tirez (ou cliquez-déplacez-cliquez). Ctrl = nouvelle extrusion. Tapez la distance + Entrée.',
      move: 'Déplacer (M / G) : cliquez un sommet, une arête, une face ou une pièce, puis la destination (inférences sur les axes). Flèches = bloquer l\'axe. Ctrl = copier, puis « *5 » pour 5 copies ou « /4 » pour répartir.',
      rotate: 'Pivoter (Q) : sélectionnez puis utilisez les anneaux.', scale: 'Échelle (S) : sélectionnez puis tirez les poignées.',
      divide: 'Diviser : cliquez une arête pour la couper en segments égaux (nombre réglable, ou tapez « /5 »).',
      erase: 'Gomme (E) : cliquez l\'arête entre deux faces dans le même plan pour les fusionner.',
    };
    this.app.hint(H[t] || '');
    this.app.renderPalette?.();
  }
  isModeling() { return this.tool !== 'select'; }

  // ---------------------------------------------------------------- repères
  frame() {
    const v = this.vol();
    if (!v) return { M: new THREE.Matrix4(), Mi: new THREE.Matrix4(), R: new THREE.Matrix4() };
    const M = this.view.volMatrix(v); return { M, Mi: M.clone().invert(), R: new THREE.Matrix4().extractRotation(M) };
  }
  rayLocal(e) {
    const { Mi } = this.frame();
    this.view.ray.setFromCamera(this.view.ndc(e), this.view.camera);
    const r = this.view.ray.ray.clone(); r.applyMatrix4(Mi); r.direction.normalize();
    return r;
  }
  toScreen(p) {
    const { M } = this.frame(); const el = this.view.renderer.domElement.getBoundingClientRect();
    const w = v3(p).applyMatrix4(M), d = w.distanceTo(this.view.camera.position), s = w.project(this.view.camera);
    return { x: (s.x + 1) / 2 * el.width, y: (1 - s.y) / 2 * el.height, d, ok: s.z < 1 && s.z > -1 };
  }
  mouse(e) { const r = this.view.renderer.domElement.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  // ---------------------------------------------------------------- inférences
  infer(e, { from = null, plane = null, exclude = new Set() } = {}) {
    const v = this.vol(), parts = v?.parts || [], m = this.mouse(e), ray = this.rayLocal(e);
    // face visée (pour masquer ce qui est derrière)
    let hit = null;
    if (v) {
      const meshes = this.view.volMeshes.get(v.id)?.children.filter(o => o.isMesh) || [];
      this.view.ray.setFromCamera(this.view.ndc(e), this.view.camera);
      const h = this.view.ray.intersectObjects(meshes, false)[0];
      if (h) hit = { dist: h.distance, partId: h.object.userData.partId, face: h.object.geometry.userData.triMap[h.faceIndex], point: h.point.clone().applyMatrix4(this.frame().Mi) };
    }
    const vis = (s) => s.ok && (!hit || s.d <= hit.dist + 0.03);
    let best = null;
    for (const part of parts) part.verts.forEach((q, i) => {
      if (exclude.has(part.id + ':' + i)) return;
      const s = this.toScreen(q); if (!vis(s)) return;
      const dd = Math.hypot(s.x - m.x, s.y - m.y);
      if (dd < 10 && (!best || dd < best.dd)) best = { dd, p: q.slice(), kind: 'end', label: 'Extrémité', color: '#0E9F6E', ctx: { partId: part.id, vertex: i } };
    });
    if (best) return this.withPlane(best, plane, hit);
    for (const part of parts) for (const [a, b] of partEdges(part)) {
      if (exclude.has(part.id + ':' + a) || exclude.has(part.id + ':' + b)) continue;
      const mid = scale(add(part.verts[a], part.verts[b]), .5), s = this.toScreen(mid); if (!vis(s)) continue;
      const dd = Math.hypot(s.x - m.x, s.y - m.y);
      if (dd < 9 && (!best || dd < best.dd)) best = { dd, p: mid, kind: 'mid', label: 'Milieu', color: '#0891B2', ctx: { partId: part.id, edge: [a, b], p: mid } };
    }
    if (best) return this.withPlane(best, plane, hit);
    // directions des axes depuis le point précédent
    if (from) {
      const dirs = AXES.map(x => ({ ...x }));
      if (plane?.u) dirs.push({ d: plane.u, name: 'Parallèle au bord', color: '#B4239E' }, { d: plane.v, name: 'Perpendiculaire au bord', color: '#B4239E' });
      for (const c of dirs) {
        if (plane && Math.abs(dot(c.d, plane.n)) > 0.02) continue;
        const t = closestOnLine(ray, from, c.d); if (t == null) continue;
        const q = add(from, scale(c.d, t)), s = this.toScreen(q); if (!s.ok) continue;
        const dd = Math.hypot(s.x - m.x, s.y - m.y);
        if (dd < 10 && Math.abs(t) > 1e-3 && (!best || dd < best.dd)) best = { dd, p: q.map(r4), kind: 'axis', label: c.name, color: c.color, dir: c.d };
      }
      if (best) return this.withPlane(best, plane, hit);
    }
    // sur une arête
    for (const part of parts) for (const [a, b] of partEdges(part)) {
      const A = this.toScreen(part.verts[a]), B = this.toScreen(part.verts[b]); if (!vis(A) && !vis(B)) continue;
      const dd = segDist(m, A, B);
      if (dd < 7 && (!best || dd < best.dd)) {
        const p = closestOnSegment(ray, part.verts[a], part.verts[b]);
        best = { dd, p, kind: 'on', label: 'Sur l\'arête', color: '#D62828', ctx: { partId: part.id, edge: [a, b], p } };
      }
    }
    if (best) return this.withPlane(best, plane, hit);
    // dans le plan imposé, sur une face, ou au sol
    if (plane) { const p = rayPlane(ray, plane.o, plane.n); if (p) return { p: p.map(r4), kind: 'plane', label: plane.face != null ? 'Sur la face' : 'Au sol', color: '#1E5BD8', plane }; }
    if (hit) { const part = this.part(hit.partId), f = part.faces[hit.face]; return { p: [hit.point.x, hit.point.y, hit.point.z].map(r4), kind: 'face', label: 'Sur la face', color: '#1E5BD8', ctx: { partId: part.id, face: hit.face }, plane: facePlane(part, hit.face) }; }
    const gp = rayPlane(ray, [0, 0, 0], [0, 1, 0]);
    if (gp) return { p: gp.map(r4), kind: 'ground', label: 'Au sol', color: '#1E5BD8', plane: { n: [0, 1, 0], o: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1] } };
    return null;
  }
  withPlane(q, plane, hit) {
    delete q.dd;
    if (!q.plane) q.plane = plane || (hit ? facePlane(this.part(hit.partId), hit.face) : { n: [0, 1, 0], o: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1] });
    return q;
  }

  // ---------------------------------------------------------------- événements (renvoient true si consommés)
  down(e) {
    if (!this.isModeling() || e.button !== 0) return false;
    this.downAt = { x: e.clientX, y: e.clientY };
    if (this.tool === 'push' && !this.d) { this.pushStart(e); return true; }
    if (this.tool === 'push' && this.d?.clickMode) { this.pushEnd(); return true; }
    return true;
  }
  move(e) {
    if (!this.isModeling()) return false;
    this.lastE = e;
    if (this.tool === 'push' && this.d) { this.pushMove(e); return true; }
    const q = this.currentInfer(e);
    this.hover = q;
    if (this.d) this.updateDraft(q, e);
    this.drawPreview(q, e);
    return true;
  }
  up(e) {
    if (!this.isModeling() || e.button !== 0) return false;
    const moved = this.downAt && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 5;
    if (this.tool === 'push') { if (this.d && !this.d.clickMode) { if (moved) this.pushEnd(); else this.d.clickMode = true; } return true; }
    if (moved) return true;
    this.click(e);
    return true;
  }
  currentInfer(e) {
    const d = this.d;
    if (this.tool === 'move' && d) return this.lock ? this.lockedInfer(e, d.start) : this.infer(e, { from: d.start, exclude: d.exclude });
    if (DRAW.includes(this.tool) && d) {
      const last = d.pts?.at(-1)?.p || d.a?.p;
      if (this.lock && (this.tool === 'line' || (this.tool === 'arc' && !d.b))) return this.lockedInfer(e, last);
      return this.infer(e, { from: last, plane: d.plane });
    }
    const q = this.infer(e);
    // plan imposé par les flèches pour le premier point d'un rectangle / cercle / arc
    if (q && this.lock && ['rect', 'circle', 'arc'].includes(this.tool)) q.plane = lockPlane(this.lock, q.p);
    return q;
  }
  // Flèches du clavier (comme SketchUp) : → axe rouge (X), ← axe vert (Y), ↑ axe bleu (Z, vertical), ↓ libère.
  // Ligne / arc / déplacer : la direction est bloquée sur l'axe. Rectangle / cercle : le tracé se fait dans le plan perpendiculaire à l'axe.
  setLock(key) {
    const i = { ArrowRight: 0, ArrowLeft: 1, ArrowUp: 2 }[key];
    const next = i == null ? null : AXES[i];
    this.lock = next && this.lock !== next ? next : null;
    const d = this.d;
    if (d?.a && ['rect', 'circle'].includes(this.tool)) d.plane = this.lock ? lockPlane(this.lock, d.a.p) : d.a.plane;
    const planeTools = ['rect', 'circle'].includes(this.tool) || (this.tool === 'arc' && !d);
    const names = ['X (rouge)', 'Y (vert)', 'Z (bleu, vertical)'], planes = ['vertical (face à l\'axe X)', 'vertical (face à l\'axe Y)', 'horizontal (sol)'];
    this.app.hint(this.lock ? (planeTools ? `Tracé verrouillé dans le plan ${planes[AXES.indexOf(this.lock)]}. Même flèche ou ↓ pour libérer.` : `Direction verrouillée sur l'axe ${names[AXES.indexOf(this.lock)]}. Même flèche ou ↓ pour libérer.`) : 'Verrouillage libéré.');
    if (this.lastE) { const q = this.currentInfer(this.lastE); this.hover = q; if (this.d) this.updateDraft(q, this.lastE); this.drawPreview(q, this.lastE); }
  }
  lockedInfer(e, from) {
    const c = this.lock, t = closestOnLine(this.rayLocal(e), from, c.d);
    if (t == null) return this.infer(e, { from });
    return { p: add(from, scale(c.d, t)).map(r4), kind: 'axis', label: c.name + ' 🔒', color: c.color, dir: c.d, plane: this.d?.plane || lockPlane(c, from) };
  }

  // Premier clic hors d'un objet : on crée l'objet (groupe) à cet endroit, ou on entre dans l'objet visé
  ensureGroup(e) {
    if (this.vol()) return true;
    const V = this.view;
    const u = V.hitUser(e);
    if (u?.type === 'volume') { V.enterGroup(u.id); return true; }
    if (!DRAW.includes(this.tool)) { this.app.hint('Cliquez d\'abord sur un objet.'); return false; }
    V.ray.setFromCamera(V.ndc(e), V.camera);
    const hits = V.ray.intersectObjects(V.solids || [], true).filter(h => h.object.isMesh);
    const h = hits[0]; let P;
    if (h && Math.abs(h.face?.normal ? h.face.normal.clone().transformDirection(h.object.matrixWorld).y : 0) > 0.9) P = h.point;
    else { const t = -V.ray.ray.origin.y / V.ray.ray.direction.y; if (!(t > 0)) return false; P = V.ray.ray.origin.clone().add(V.ray.ray.direction.clone().multiplyScalar(t)); }
    this.app.commit();
    const v = { id: uid('v'), name: 'Objet ' + (this.app.p.volumes.length + 1), kind: 'group', parts: [], x: +P.x.toFixed(3), y: +P.z.toFixed(3), elev: +Math.max(0, P.y).toFixed(3), w: 0, d: 0, h: 0, rot: 0, color: '#9A8C7C', opacity: 1, damage: 0 };
    this.app.p.volumes.push(v);
    V.enterGroup(v.id, { keepTool: true });
    return true;
  }

  click(e) {
    const V = this.view, t0 = this.tool;
    if (!this.vol() && ['move', 'rotate', 'scale'].includes(t0)) {
      // hors d'un objet : on manipule l'objet entier avec la poignée
      const u = V.hitUser(e);
      if (u?.type === 'volume') { this.app.select('volume', u.id); V.tc.setMode(t0 === 'rotate' ? 'rotate' : t0 === 'scale' ? 'scale' : 'translate'); }
      else this.app.select(null);
      return;
    }
    if (this.vol() && (t0 === 'rotate' || t0 === 'scale')) { V.edit.sel = V.pick(e); V.afterEditSelect(); return; }
    if (!this.vol() && !this.ensureGroup(e)) return;
    const q = this.currentInfer(e); if (!q && this.tool !== 'divide' && this.tool !== 'erase') return;
    const t = this.tool, d = this.d;
    if (t === 'line') {
      if (!d) { this.d = { pts: [q], plane: q.plane }; return; }
      const first = d.pts[0];
      if (d.pts.length >= 3 && len(sub(q.p, first.p)) < 1e-4) return this.closeLoop();
      d.pts.push(q);
      if (d.pts.length >= 2 && this.trySplit(first, q, d.pts.slice(1, -1).map(x => x.p))) { this.d = null; this.clearPreview(); this.done(); return; }
      this.typed = ''; return;
    }
    if (t === 'rect' || t === 'circle') {
      if (!d) { this.d = { a: q, plane: q.plane }; return; }
      const pts = t === 'rect' ? this.rectPts(d.a.p, q.p, d.plane) : this.circlePts(d.a.p, len(sub(q.p, d.a.p)), d.plane);
      return this.createFlat(pts, d.plane, t === 'rect' ? 'Rectangle' : 'Cercle');
    }
    if (t === 'arc') {
      if (!d) { this.d = { a: q, plane: q.plane }; return; }
      if (!d.b) { d.b = q; return; }
      return this.finishArc(this.arcBulge(q.p));
    }
    if (t === 'move') {
      if (!d) return this.moveStart(e, q);
      return this.moveEnd();
    }
    if (t === 'divide' || t === 'erase') {
      const h = this.view.pick(e);
      if (h?.kind !== 'edge') { this.app.hint('Cliquez sur une arête.'); return; }
      const part = this.part(h.partId); this.app.commit();
      if (t === 'divide') { divideEdge(part, h.idx[0], h.idx[1], Math.max(2, this.div)); this.app.hint(`Arête divisée en ${Math.max(2, this.div)} : utilisez les nouveaux points avec la Ligne pour découper les faces.`); }
      else { const r = mergeFacesOnEdge(part, h.idx[0], h.idx[1]); if (r !== 'ok') { this.app.dropCommit(); this.app.hint(r === 'non-coplanaires' ? 'Ces deux faces ne sont pas dans le même plan : l\'arête ne peut pas être gommée.' : 'Rien à gommer ici.'); return; } }
      this.view.edit.sel = null; this.view.refreshGroup(); this.app.changed();
    }
  }

  // ---------------------------------------------------------------- tracé
  rectPts(A, B, pl) {
    const dd = sub(B, A), du = dot(dd, pl.u), dv = dot(dd, pl.v);
    return [A, add(A, scale(pl.u, du)), add(add(A, scale(pl.u, du)), scale(pl.v, dv)), add(A, scale(pl.v, dv))];
  }
  circlePts(C, r, pl, n = 24) { const out = []; for (let k = 0; k < n; k++) { const t = k / n * Math.PI * 2; out.push(add(C, add(scale(pl.u, r * Math.cos(t)), scale(pl.v, r * Math.sin(t))))); } return out; }
  arcBulge(p) { const d = this.d, A = d.a.p, B = d.b.p, ex = norm3(sub(B, A)), perp = norm3(cross(d.plane.n, ex)); return dot(sub(p, scale(add(A, B), .5)), perp); }
  createFlat(pts, plane, name) {
    if (pts.length < 3 || pts.some((q, i) => i && len(sub(q, pts[i - 1])) < 1e-4)) return;
    this.app.commit();
    const off = plane.face != null ? scale(plane.n, 0.002) : [0, 0, 0];
    const part = flatPart(pts.map(q => add(q, off)), plane.n, name);
    this.vol().parts.push(part);
    this.d = null; this.clearPreview();
    this.view.edit.sel = { partId: part.id, kind: 'face', idx: 0 };
    this.view.refreshGroup(); this.app.changed(); this.done();
    this.app.hint(`${name} créé. Pousser / tirer (P) pour lui donner du volume.`);
  }
  closeLoop() { const d = this.d; this.createFlat(d.pts.map(x => x.p), d.plane, 'Forme'); }
  finishArc(s) {
    const d = this.d, pts = arcPoints(d.a.p, d.b.p, s, d.plane.n);
    if (this.trySplit(d.a, d.b, pts.slice(1, -1))) { this.d = null; this.clearPreview(); this.done(); return; }
    this.createFlat(pts, d.plane, 'Arc');
  }
  // Découpe d'une face si le tracé va d'un bord à un autre bord de la même face
  trySplit(A, B, inner) {
    const ca = A.ctx, cb = B.ctx;
    if (!ca || !cb || ca.partId !== cb.partId || (ca.vertex == null && !ca.edge) || (cb.vertex == null && !cb.edge)) return false;
    const part = this.part(ca.partId);
    const onBorder = (f, c) => c.vertex != null ? f.includes(c.vertex) : f.some((x, k) => { const y = f[(k + 1) % f.length]; return (x === c.edge[0] && y === c.edge[1]) || (x === c.edge[1] && y === c.edge[0]); });
    const all = [A.p, B.p, ...inner];
    const fi = part.faces.findIndex(f => onBorder(f, ca) && onBorder(f, cb) && all.every(p => Math.abs(dot(sub(p, part.verts[f[0]]), faceNormal(part.verts, f))) < 2e-3));
    if (fi < 0) return false;
    this.app.commit();
    if (!splitFaceByChain(part, fi, { ...ca, p: A.p }, { ...cb, p: B.p }, inner)) { this.app.dropCommit(); return false; }
    this.view.edit.sel = { partId: part.id, kind: 'face', idx: part.faces.length - 1 };
    this.view.refreshGroup(); this.app.changed();
    this.app.hint('Face coupée en deux. Pousser / tirer (P) l\'une des deux parties pour créer du relief.');
    return true;
  }
  done() { this.typed = ''; this.vcb(null); this.lock = null; }

  // ---------------------------------------------------------------- pousser / tirer
  pushStart(e) {
    if (!this.vol() && !this.ensureGroup(e)) return;
    const h = this.view.pick(e);
    if (!h || h.kind !== 'face') { this.app.hint('Cliquez sur une face.'); return; }
    const part = this.part(h.partId); let fi = h.idx;
    this.app.commit();
    const F0 = part.faces[fi], n0 = faceNormal(part.verts, F0);
    // une face libre (forme plane) ou bordée de faces non perpendiculaires s'extrude ; sinon on la déplace (étirement)
    let extrude = e.ctrlKey || e.metaKey || e.altKey || part.faces.length === 1;
    if (!extrude) {
      const edges = F0.map((x, k) => [x, F0[(k + 1) % F0.length]]);
      for (const [a, b] of edges) {
        const adj = part.faces.find((g, gi) => gi !== fi && g.some((x, k) => { const y = g[(k + 1) % g.length]; return (x === b && y === a) || (x === a && y === b); }));
        if (!adj || Math.abs(dot(faceNormal(part.verts, adj), n0)) > 0.05) { extrude = true; break; }
      }
    }
    if (extrude) {
      if (part.faces.length === 1) { part.faces.push(F0.slice().reverse()); }
      extrudeFace(part, fi);
    }
    const idx = part.faces[fi].slice();
    const { M, R } = this.frame();
    this.d = { partId: part.id, idx, n: n0, nW: v3(n0).applyMatrix4(R).normalize(), cW: v3(faceCenter(part.verts, part.faces[fi])).applyMatrix4(M), orig: idx.map(i => part.verts[i].slice()), t0: null, delta: 0, fi };
    this.view.edit.sel = { partId: part.id, kind: 'face', idx: fi };
    this.view.controls.enabled = false;
    this.view.refreshGroup();
    this.pushMove(e);
  }
  pushMove(e) {
    const P = this.d; if (!P) return;
    this.view.ray.setFromCamera(this.view.ndc(e), this.view.camera);
    const o = this.view.ray.ray.origin, dr = this.view.ray.ray.direction, n = P.nW;
    const w0 = P.cW.clone().sub(o), b = n.dot(dr), dd = n.dot(w0), ee = dr.dot(w0), den = 1 - b * b;
    if (den < 1e-4) return;
    const t = (b * ee - dd) / den;
    if (P.t0 == null) P.t0 = t;
    this.setPush(Math.round((t - P.t0) * 100) / 100);
  }
  setPush(delta) {
    const P = this.d || this.lastPush; if (!P) return;
    const part = this.part(P.partId); if (!part) return;
    P.delta = delta;
    P.idx.forEach((i, k) => { part.verts[i] = add(P.orig[k], scale(P.n, delta)); });
    this.view.refreshGroup(); this.vcb(fmt(Math.abs(delta)));
  }
  pushEnd() { const P = this.d; this.d = null; this.view.controls.enabled = true; if (!P) return; this.lastPush = P; this.lastOp = 'push'; this.typed = ''; this.app.changed(); }

  // ---------------------------------------------------------------- déplacer / copier
  moveStart(e, q) {
    const V = this.view;
    let h = V.pick(e) || V.edit.sel;
    if (!h) { this.app.hint('Cliquez sur ce que vous voulez déplacer.'); return; }
    this.app.commit();
    let part = this.part(h.partId), copy = false, src = part.id;
    if (e.ctrlKey || e.metaKey || e.altKey) { const c = clonePart(part); this.vol().parts.push(c); part = c; h = { partId: c.id, kind: 'part' }; copy = true; }
    V.edit.sel = h;
    const idx = V.selVerts(h);
    this.d = { partId: part.id, idx, orig: part.verts.map(x => x.slice()), start: q.p, copy, src, exclude: new Set(idx.map(i => part.id + ':' + i)), delta: [0, 0, 0] };
    V.refreshGroup();
  }
  applyMove(delta) {
    const d = this.d || this.lastMove; const part = this.part(d.partId); if (!part) return;
    d.delta = delta;
    for (const i of d.idx) part.verts[i] = add(d.orig[i], delta).map(r4);
    this.view.refreshGroup(); this.vcb(fmt(len(delta)));
  }
  moveEnd() { const d = this.d; this.d = null; this.lock = null; this.clearPreview(); if (!d) return; this.lastMove = d; this.lastOp = 'move'; this.typed = ''; this.app.changed(); }
  // copies multiples (« *n ») ou réparties (« /n ») après un déplacement avec copie
  array(n, divide) {
    const d = this.lastMove; if (!d?.copy || n < 2) { this.app.hint('Faites d\'abord une copie : Déplacer avec Ctrl enfoncé, puis tapez « *5 » ou « /5 ».'); return; }
    const v = this.vol(), src = this.part(d.src), first = this.part(d.partId); if (!src || !first) return;
    this.app.commit();
    const step = divide ? scale(d.delta, 1 / n) : d.delta;
    first.verts = src.verts.map(q => add(q, step));
    for (let k = 2; k <= n; k++) { const c = clonePart(src, scale(step, k)); v.parts.push(c); }
    this.lastMove = null; this.view.refreshGroup(); this.app.changed();
    this.app.hint(divide ? `${n} copies réparties sur la distance.` : `${n} copies à intervalle régulier.`);
  }

  // ---------------------------------------------------------------- saisie au clavier
  key(e) {
    if (!this.view.active) return false;
    if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key) && this.isModeling() && ['line', 'arc', 'rect', 'circle', 'move'].includes(this.tool)) { this.setLock(e.key); return true; }
    const typing = /^[0-9.,;*/xX-]$/.test(e.key) || (e.key === 'Backspace' && this.typed);
    const can = this.d || ['push', 'move', 'divide'].includes(this.tool) && (this.lastPush || this.lastMove || this.tool === 'divide');
    if (typing && this.isModeling() && can) { this.typed = e.key === 'Backspace' ? this.typed.slice(0, -1) : this.typed + e.key; this.vcb(this.typed, true); return true; }
    if (e.key === 'Enter' && this.isModeling()) {
      if (this.typed) { this.applyTyped(); return true; }
      if (this.d?.pts) { this.d = null; this.clearPreview(); return true; }
    }
    if (e.key === 'Escape' && this.d) { this.view.controls.enabled = true; if (this.tool === 'push' || this.tool === 'move') { this.app.undo(); } this.d = null; this.clearPreview(); this.done(); return true; }
    return false;
  }
  applyTyped() {
    const raw = this.typed.trim(); this.typed = '';
    if (/^[*xX]\s*\d+$/.test(raw)) return this.array(parseInt(raw.replace(/\D/g, '')), false);
    if (/^\/\s*\d+$/.test(raw)) { const n = parseInt(raw.slice(1)); if (this.tool === 'divide') { this.div = n; this.app.renderPalette?.(); this.app.hint(`Division réglée sur ${n} segments : cliquez une arête.`); return; } return this.array(n, true); }
    const nums = raw.split(/[;]/).map(x => parseFloat(x.replace(',', '.'))).filter(x => isFinite(x));
    if (!nums.length) return;
    const d = this.d;
    if (this.tool === 'line' && d?.pts) {
      const last = d.pts.at(-1).p, cur = this.hover?.p || last, dir = norm3(sub(cur, last));
      if (len(sub(cur, last)) < 1e-6) return;
      const q = { p: add(last, scale(dir, nums[0])).map(r4), kind: 'typed', plane: d.plane };
      d.pts.push(q); this.drawPreview(this.hover); return;
    }
    if ((this.tool === 'rect' || this.tool === 'circle') && d?.a) {
      if (this.tool === 'circle') return this.createFlat(this.circlePts(d.a.p, nums[0], d.plane), d.plane, 'Cercle');
      if (nums.length < 2) { this.app.hint('Tapez deux dimensions : « 1,2;0,6 ».'); return; }
      const cur = this.hover?.p || add(d.a.p, add(d.plane.u, d.plane.v)), dd = sub(cur, d.a.p);
      const su = Math.sign(dot(dd, d.plane.u)) || 1, sv = Math.sign(dot(dd, d.plane.v)) || 1;
      return this.createFlat(this.rectPts(d.a.p, add(d.a.p, add(scale(d.plane.u, su * nums[0]), scale(d.plane.v, sv * nums[1]))), d.plane), d.plane, 'Rectangle');
    }
    if (this.tool === 'arc' && d?.b) return this.finishArc(nums[0] * (this.hover ? Math.sign(this.arcBulge(this.hover.p)) || 1 : 1));
    if (this.tool === 'push' && (this.d || this.lastPush)) {
      const P = this.d || this.lastPush; if (!this.d) this.app.commit();
      this.setPush((P.delta < 0 ? -1 : 1) * Math.abs(nums[0]));
      if (this.d) this.pushEnd(); else this.app.changed(); return;
    }
    if (this.tool === 'move' && (this.d || this.lastMove)) {
      const m = this.d || this.lastMove, dir = norm3(m.delta); if (len(m.delta) < 1e-6) return;
      if (!this.d) { this.app.commit(); }
      this.applyMove(scale(dir, nums[0])); if (this.d) this.moveEnd(); else this.app.changed(); return;
    }
    if (this.tool === 'divide') { this.div = Math.max(2, Math.round(nums[0])); this.app.renderPalette?.(); }
  }
  vcb(txt, typing = false) {
    const box = document.getElementById('vcb3d'); if (!box) return;
    const lbl = LABELS[this.tool];
    box.classList.toggle('hidden', !lbl || (txt == null && !this.d));
    box.querySelector('span').textContent = lbl || '';
    box.querySelector('input').value = txt ?? (this.tool === 'divide' ? this.div : '');
    box.classList.toggle('typing', typing);
  }

  // ---------------------------------------------------------------- aperçu
  updateDraft(q, e) {
    const d = this.d; if (!d || !q) return;
    if (this.tool === 'move') this.applyMove(sub(q.p, d.start));
    if (this.tool === 'line' && d.pts) this.vcb(this.typed || fmt(len(sub(q.p, d.pts.at(-1).p))), !!this.typed);
    if (this.tool === 'rect' && d.a) { const dd = sub(q.p, d.a.p); this.vcb(this.typed || `${fmt(Math.abs(dot(dd, d.plane.u)))};${fmt(Math.abs(dot(dd, d.plane.v)))}`, !!this.typed); }
    if (this.tool === 'circle' && d.a) this.vcb(this.typed || fmt(len(sub(q.p, d.a.p))), !!this.typed);
    if (this.tool === 'arc' && d.b) this.vcb(this.typed || fmt(Math.abs(this.arcBulge(q.p))), !!this.typed);
  }
  clearPreview() { this.prev.traverse(o => o.geometry?.dispose?.()); this.prev.clear(); const t = this.tip(); if (t) t.classList.add('hidden'); }
  drawPreview(q, e) {
    this.clearPreview();
    const { M } = this.frame();
    const W = (p) => v3(p).applyMatrix4(M);
    const line = (pts, color, dashed = false) => {
      const g = new THREE.BufferGeometry().setFromPoints(pts.map(W));
      const mat = dashed ? new THREE.LineDashedMaterial({ color, dashSize: .05, gapSize: .04, depthTest: false }) : new THREE.LineBasicMaterial({ color, depthTest: false });
      const l = new THREE.Line(g, mat); if (dashed) l.computeLineDistances(); l.renderOrder = 30; this.prev.add(l);
    };
    const d = this.d;
    if (d?.pts) { const pts = d.pts.map(x => x.p); line(pts, '#131226'); if (q) line([pts.at(-1), q.p], q.color || '#131226'); }
    if (d?.a && q) {
      if (this.tool === 'rect') { const r = this.rectPts(d.a.p, q.p, d.plane); line([...r, r[0]], '#131226'); }
      if (this.tool === 'circle') { const r = this.circlePts(d.a.p, len(sub(q.p, d.a.p)), d.plane); line([...r, r[0]], '#131226'); line([d.a.p, q.p], '#868AA0', true); }
      if (this.tool === 'arc') { if (!d.b) line([d.a.p, q.p], '#131226'); else line(arcPoints(d.a.p, d.b.p, this.arcBulge(q.p), d.plane.n), '#131226'); }
    }
    if (this.tool === 'move' && d && q) line([d.start, q.p], q.color || '#131226', true);
    if (q) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), new THREE.MeshBasicMaterial({ color: q.color || '#131226', depthTest: false }));
      m.position.copy(W(q.p)); m.renderOrder = 31; this.prev.add(m);
      const t = this.tip();
      if (t && e) { const r = this.view.renderer.domElement.getBoundingClientRect(); t.textContent = q.label || ''; t.style.left = (e.clientX - r.left + 14) + 'px'; t.style.top = (e.clientY - r.top + 14) + 'px'; t.style.borderColor = q.color || '#131226'; t.style.color = q.color || '#131226'; t.classList.toggle('hidden', !q.label); }
    }
  }
}

// ---------------------------------------------------------------- géométrie
const r4 = (x) => Math.round(x * 10000) / 10000;
function facePlane(part, fi) {
  const f = part.faces[fi], n = faceNormal(part.verts, f), o = part.verts[f[0]];
  let u = norm3(sub(part.verts[f[1]], o)); if (len(u) < 1e-6) u = [1, 0, 0];
  const v = norm3(cross(n, u));
  return { n, o, u, v, partId: part.id, face: fi };
}
function lockPlane(ax, o) {
  const n = ax.d;
  if (n[1]) return { n: [0, 1, 0], o, u: [1, 0, 0], v: [0, 0, 1] };
  if (n[0]) return { n: [1, 0, 0], o, u: [0, 0, 1], v: [0, 1, 0] };
  return { n: [0, 0, 1], o, u: [1, 0, 0], v: [0, 1, 0] };
}
function rayPlane(ray, o, n) {
  const d = [ray.direction.x, ray.direction.y, ray.direction.z], O = [ray.origin.x, ray.origin.y, ray.origin.z];
  const den = dot(d, n); if (Math.abs(den) < 1e-8) return null;
  const t = dot(sub(o, O), n) / den; if (t <= 0) return null;
  return add(O, scale(d, t));
}
function closestOnLine(ray, P, dir) {
  const d = [ray.direction.x, ray.direction.y, ray.direction.z], O = [ray.origin.x, ray.origin.y, ray.origin.z];
  const w0 = sub(P, O), a = dot(dir, dir), b = dot(dir, d), c = dot(d, d), dd = dot(dir, w0), ee = dot(d, w0), den = a * c - b * b;
  if (Math.abs(den) < 1e-9) return null;
  return (b * ee - c * dd) / den;
}
function closestOnSegment(ray, A, B) {
  const dir = sub(B, A), L = len(dir); if (L < 1e-9) return A.slice();
  let t = closestOnLine(ray, A, scale(dir, 1 / L)); if (t == null) t = 0;
  t = Math.max(0, Math.min(L, t));
  return add(A, scale(dir, t / L)).map(r4);
}
function segDist(p, a, b) { const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1; let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); }
