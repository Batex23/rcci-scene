// Formes des objets 3D (groupes de pièces polyédriques, éditables façon SketchUp)
// Repère local d'un volume : x = largeur, y = hauteur (origine au sol), z = profondeur.
// Monde : position (v.x, v.elev, v.y), rotation -v.rot autour de la verticale.
import { uid } from './db.js';

// ------------------------------------------------------------------ Primitives
export function boxPart(w, h, d, o = [0, 0, 0], color = null) {
  const [ox, oy, oz] = o, x0 = ox - w / 2, x1 = ox + w / 2, z0 = oz - d / 2, z1 = oz + d / 2, y0 = oy, y1 = oy + h;
  return {
    id: uid('pt'), name: 'Bloc', color,
    verts: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]],
    faces: [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [3, 2, 6, 7], [0, 3, 7, 4], [1, 5, 6, 2]],
  };
}
export function cylPart(r, h, o = [0, 0, 0], n = 20, color = null) {
  const [ox, oy, oz] = o, verts = [], faces = [];
  for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; verts.push([ox + r * Math.cos(a), oy + k * h, oz + r * Math.sin(a)]); }
  faces.push([...Array(n).keys()]);
  faces.push([...Array(n).keys()].map(i => n + (n - 1 - i)));
  for (let i = 0; i < n; i++) faces.push([i, n + i, n + (i + 1) % n, (i + 1) % n]);
  return { id: uid('pt'), name: 'Cylindre', color, verts, faces };
}
export function prismPart(w, h, d, o = [0, 0, 0], color = null) {
  const [ox, oy, oz] = o, x0 = ox - w / 2, x1 = ox + w / 2, z0 = oz - d / 2, z1 = oz + d / 2;
  return {
    id: uid('pt'), name: 'Prisme', color,
    verts: [[x0, oy, z0], [x1, oy, z0], [x1, oy, z1], [x0, oy, z1], [x0, oy + h, oz], [x1, oy + h, oz]],
    faces: [[0, 1, 2, 3], [0, 4, 5, 1], [3, 2, 5, 4], [0, 3, 4], [1, 5, 2]],
  };
}
// Volume historique (bloc / cylindre simple) → pièces
export function legacyParts(v) {
  return v.kind === 'cyl' ? [cylPart(v.w / 2, v.h, [0, 0, 0], 24)] : [boxPart(v.w, v.h, v.d)];
}
export const volParts = (v) => (v.parts?.length || v.kind === 'group') ? (v.parts || []) : legacyParts(v);

// ------------------------------------------------------------------ Outils géométriques
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export function faceNormal(verts, face) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < face.length; i++) {
    const a = verts[face[i]], b = verts[face[(i + 1) % face.length]];
    nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const L = Math.hypot(nx, ny, nz) || 1; return [nx / L, ny / L, nz / L];
}
export function faceCenter(verts, face) { const c = [0, 0, 0]; face.forEach(i => { c[0] += verts[i][0]; c[1] += verts[i][1]; c[2] += verts[i][2]; }); return scale(c, 1 / face.length); }
export function faceArea(verts, face) {
  let s = [0, 0, 0]; const o = verts[face[0]];
  for (let i = 1; i < face.length - 1; i++) { const a = sub(verts[face[i]], o), b = sub(verts[face[i + 1]], o); s = add(s, [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]); }
  return len(s) / 2;
}
export function partEdges(part) {
  const set = new Map();
  for (const f of part.faces) for (let i = 0; i < f.length; i++) { const a = f[i], b = f[(i + 1) % f.length]; const k = a < b ? a + '_' + b : b + '_' + a; if (!set.has(k)) set.set(k, [Math.min(a, b), Math.max(a, b)]); }
  return [...set.values()];
}
export function bbox(parts) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) for (const v of p.verts) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[k]); mx[k] = Math.max(mx[k], v[k]); }
  return { mn, mx, size: sub(mx, mn) };
}
// local → monde (plan) : { x, y (plan), z (hauteur) }
export function toWorld(v, p) {
  const r = v.rot * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return { x: v.x + p[0] * c - p[2] * s, y: v.y + p[0] * s + p[2] * c, z: v.elev + p[1] };
}
export function toLocal(v, w) {
  const r = -v.rot * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), dx = w.x - v.x, dy = w.y - v.y;
  return [dx * c - dy * s, w.z - v.elev, dx * s + dy * c];
}
// Emprise au sol (enveloppe convexe) en coordonnées du plan
export function footprint(v) {
  const pts = [];
  for (const p of volParts(v)) for (const q of p.verts) { const w = toWorld(v, q); pts.push({ x: w.x, y: w.y }); }
  return hull(pts);
}
function hull(P) {
  const pts = P.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cr = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop(); return lo.concat(up);
}
// Met à jour largeur/profondeur/hauteur affichées d'après les pièces
export function syncDims(v) {
  if (!v.parts?.length) return;
  const b = bbox(v.parts);
  v.w = +b.size[0].toFixed(3); v.h = +b.size[1].toFixed(3); v.d = +b.size[2].toFixed(3);
}
export function scaleParts(v, kx, ky, kz) {
  for (const p of v.parts) for (const q of p.verts) { q[0] *= kx; q[1] *= ky; q[2] *= kz; }
  syncDims(v);
}

// ------------------------------------------------------------------ Opérations d'édition
// Extrusion d'une face (Ctrl + pousser/tirer) : nouvelle face + faces latérales
export function extrudeFace(part, fi) {
  const f = part.faces[fi], n = f.length, base = part.verts.length;
  f.forEach(i => part.verts.push(part.verts[i].slice()));
  const top = f.map((_, k) => base + k);
  const sides = [];
  for (let k = 0; k < n; k++) sides.push([f[k], f[(k + 1) % n], top[(k + 1) % n], top[k]]);
  part.faces[fi] = top;
  part.faces.push(...sides);
  return top;
}
// Coupe une face à quatre côtés en deux (par le milieu des deux plus longs côtés opposés)
export function splitFace(part, fi) {
  const f = part.faces[fi]; if (f.length !== 4) return false;
  const V = part.verts;
  const l01 = len(sub(V[f[1]], V[f[0]])) + len(sub(V[f[3]], V[f[2]]));
  const l12 = len(sub(V[f[2]], V[f[1]])) + len(sub(V[f[0]], V[f[3]]));
  const [a, b, c, d] = l01 >= l12 ? f : [f[1], f[2], f[3], f[0]];
  const m1 = V.push(scale(add(V[a], V[b]), .5)) - 1, m2 = V.push(scale(add(V[c], V[d]), .5)) - 1;
  // insère les milieux dans les faces voisines pour garder un solide fermé
  const insert = (p, q, m) => part.faces.forEach((g, gi) => { if (gi === fi) return; for (let k = 0; k < g.length; k++) { const u = g[k], w = g[(k + 1) % g.length]; if ((u === p && w === q) || (u === q && w === p)) { g.splice(k + 1, 0, m); return; } } });
  insert(a, b, m1); insert(c, d, m2);
  part.faces[fi] = [a, m1, m2, d];
  part.faces.push([m1, b, c, m2]);
  return true;
}
// Retire les sommets qui ne servent plus
export function cleanPart(part) {
  const used = new Set(part.faces.flat()), map = new Map(), verts = [];
  part.verts.forEach((v, i) => { if (used.has(i)) { map.set(i, verts.length); verts.push(v); } });
  part.verts = verts; part.faces = part.faces.map(f => f.map(i => map.get(i)));
}
export function clonePart(part, offset = [0, 0, 0]) {
  return { ...JSON.parse(JSON.stringify(part)), id: uid('pt'), verts: part.verts.map(q => add(q, offset)) };
}

// ------------------------------------------------------------------ Tracé (façon SketchUp)
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm3 = (a) => { const L = len(a) || 1; return [a[0] / L, a[1] / L, a[2] / L]; };
const same = (a, b) => len(sub(a, b)) < 1e-4;

// Forme plane (une seule face) dont la normale suit `n` ; pousser/tirer en fait un volume
export function flatPart(pts, n, name = 'Forme') {
  const verts = pts.map(q => q.slice()), face = verts.map((_, i) => i);
  if (dot(faceNormal(verts, face), n) < 0) face.reverse();
  return { id: uid('pt'), name, color: null, verts, faces: [face] };
}
// Insère un point sur l'arête a-b (dans toutes les faces qui la contiennent) ; renvoie l'indice du sommet
export function insertOnEdge(part, a, b, p) {
  if (same(part.verts[a], p)) return a;
  if (same(part.verts[b], p)) return b;
  const m = part.verts.push(p.slice()) - 1;
  for (const f of part.faces) for (let k = 0; k < f.length; k++) {
    const u = f[k], w = f[(k + 1) % f.length];
    if ((u === a && w === b) || (u === b && w === a)) { f.splice(k + 1, 0, m); break; }
  }
  return m;
}
// Divise une arête en n segments égaux
export function divideEdge(part, a, b, n) {
  const A = part.verts[a].slice(), B = part.verts[b].slice(); let prev = a;
  const ids = [];
  for (let k = 1; k < n; k++) { const t = k / n; ids.push(insertOnEdge(part, prev, b, [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t])); prev = ids.at(-1); }
  return ids;
}
// Coupe la face fi par une ligne (ou une polyligne) allant d'un point du bord à un autre point du bord
// ctxA / ctxB : { vertex } ou { edge:[a,b], p } ; inner : points intermédiaires (dans la face)
export function splitFaceByChain(part, fi, ctxA, ctxB, inner = []) {
  const vid = (c) => c.vertex != null ? c.vertex : insertOnEdge(part, c.edge[0], c.edge[1], c.p);
  const ia = vid(ctxA), ib = vid(ctxB);
  if (ia === ib) return false;
  const F = part.faces[fi], n = F.length;
  const i1 = F.indexOf(ia), i2 = F.indexOf(ib);
  if (i1 < 0 || i2 < 0) return false;
  const mid = inner.map(p => part.verts.push(p.slice()) - 1);
  // si les deux points sont voisins sur le contour et sans point intermédiaire, rien à couper
  if (!mid.length && (Math.abs(i1 - i2) === 1 || Math.abs(i1 - i2) === n - 1)) return false;
  const walk = (s, e) => { const out = []; let k = s; for (; ;) { out.push(F[k]); if (k === e) break; k = (k + 1) % n; } return out; };
  const f1 = walk(i1, i2).concat(mid.slice().reverse());
  const f2 = walk(i2, i1).concat(mid);
  if (f1.length < 3 || f2.length < 3) return false;
  part.faces[fi] = f1; part.faces.push(f2);
  return true;
}
// Gomme une arête entre deux faces coplanaires : les deux faces fusionnent
export function mergeFacesOnEdge(part, a, b) {
  const has = (f, u, w) => { for (let k = 0; k < f.length; k++) if (f[k] === u && f[(k + 1) % f.length] === w) return k; return -1; };
  const i1 = part.faces.findIndex(f => has(f, a, b) >= 0), i2 = part.faces.findIndex(f => has(f, b, a) >= 0);
  if (i1 < 0 || i2 < 0 || i1 === i2) return 'aucune';
  const n1 = faceNormal(part.verts, part.faces[i1]), n2 = faceNormal(part.verts, part.faces[i2]);
  if (dot(n1, n2) < 0.999) return 'non-coplanaires';
  const rot = (f, start) => f.slice(start).concat(f.slice(0, start));
  const f1 = part.faces[i1], f2 = part.faces[i2];
  const r1 = rot(f1, (has(f1, a, b) + 1) % f1.length); // commence en b, finit en a
  const r2 = rot(f2, (has(f2, b, a) + 1) % f2.length); // commence en a, finit en b
  const merged = r1.concat(r2.slice(1, -1));
  part.faces[i1] = merged; part.faces.splice(i2, 1);
  return 'ok';
}
// Arc de cercle de A à B, dont la flèche (distance du milieu de la corde au sommet de l'arc) vaut s, dans le plan de normale n
export function arcPoints(A, B, s, n, segs = 12) {
  const c = sub(B, A), L = len(c); if (L < 1e-6 || Math.abs(s) < 1e-4) return [A, B];
  const ex = scale(c, 1 / L), ey = norm3(cross(n, ex));
  const cx = L / 2, cy = (s * s - L * L / 4) / (2 * s), R = Math.hypot(cx, cy);
  const ta = Math.atan2(-cy, -cx), tb = Math.atan2(-cy, L - cx), tp = Math.atan2(s - cy, 0);
  const tw = (x) => (x % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  const d = tw(tb - ta), sweep = tw(tp - ta) < d ? d : d - 2 * Math.PI;
  const out = [];
  for (let k = 0; k <= segs; k++) { const t = ta + sweep * k / segs; const x = cx + R * Math.cos(t), y = cy + R * Math.sin(t); out.push(add(A, add(scale(ex, x), scale(ey, y)))); }
  return out;
}
