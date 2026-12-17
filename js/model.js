import { db, uid, getBlob, putBlob } from './db.js';
import { backend, auth, CONFIG } from './backend.js';

// Niveaux de dommages (code couleur de la « carte des dégâts »)
export const DAMAGE = [
  { v: 0, label: 'Non atteint', color: '#E9E6DF' },
  { v: 1, label: 'Dépôts de suie / fumées', color: '#B9B4AA' },
  { v: 2, label: 'Noirci, chaleur', color: '#E6A200' },
  { v: 3, label: 'Carbonisé / calciné', color: '#C32831' },
  { v: 4, label: 'Détruit / consumé', color: '#451115' },
];

// Catégories d'épingles : indices et constatations (vocabulaire NFPA 921, chap. 6 « Fire Patterns »)
export const PIN_CATS = [
  { id: 'obs', label: 'Constatation', color: '#021F5F' },
  { id: 'pattern', label: 'Indice de combustion (V, cône, démarcation…)', color: '#CE0019' },
  { id: 'carbo', label: 'Profondeur de carbonisation', color: '#70151C' },
  { id: 'calcination', label: 'Calcination (plâtre, enduits)', color: '#A74B52' },
  { id: 'fusion', label: 'Fusion de matériaux (T° atteinte)', color: '#E6A200' },
  { id: 'arc', label: 'Électrique (perles, arc, fusibles)', color: '#16769F' },
  { id: 'source', label: 'Source d\'inflammation potentielle', color: '#E94A31' },
  { id: 'combustible', label: 'Premier combustible potentiel', color: '#655417' },
  { id: 'ventilation', label: 'Ventilation / ouvrants', color: '#4D915E' },
  { id: 'secours', label: 'Action des secours (lance, dégarnissage)', color: '#515AA4' },
  { id: 'prelevement', label: 'Prélèvement / scellé', color: '#944292' },
  { id: 'victime', label: 'Victime / trace humaine', color: '#131226' },
];
export const catById = (id) => PIN_CATS.find(c => c.id === id) || PIN_CATS[0];

export function newProject(name = 'Nouvelle affaire') {
  const now = new Date().toISOString();
  const me = auth.user();
  return migrate({
    id: uid('p'), schemaVersion: CONFIG.schemaVersion, name, createdAt: now, updatedAt: now,
    // Préparation plateforme commune : propriétaire, partage, synchronisation
    owner: { id: me.id, name: me.name || '' },
    sharing: { visibility: 'private', members: [] },   // 'private' | 'service' ; members: [{id, name, role:'editor'|'viewer'}]
    sync: { rev: 0, remoteId: null, dirty: true },
    meta: { affaire: '', adresse: '', commune: '', dateSinistre: '', dateConstat: now.slice(0, 10), enqueteur: me.name || '', grade: me.grade || '', service: 'SDIS 33 – Recherche des causes et circonstances d\'incendie' },
    settings: { wallHeight: 2.5, wallThickness: 0.2, grid: 0.1, camHeight: 1.6, createWallsWithRoom: true },
    walls: [], openings: [], rooms: [], volumes: [], labels: [], photoPoints: [], figures: [], views: [],
    pins3d: [], landmarks: [], layers: [], journal: [], tomb: {}, photos: [],
    background: null,
    north: 0,
  });
}

// Mise à niveau des affaires créées avec une version antérieure
export function migrate(p) {
  if (!p) return p;
  p.pins3d ||= []; p.landmarks ||= []; p.views ||= []; p.figures ||= []; p.layers ||= []; p.journal ||= []; p.tomb ||= {}; p.photos ||= [];
  // ancien calque unique → liste de calques
  if (p.background?.blobId) {
    const bg = p.background, r = (bg.rot || 0) * Math.PI / 180, s = bg.scale || 0.01;
    p.layers.unshift({ id: uid('ly'), name: 'Calque photo', kind: 'plan', blobId: bg.blobId, opacity: bg.opacity ?? 0.5, visible: bg.visible !== false, locked: false, show3d: false,
      H: [s * Math.cos(r), -s * Math.sin(r), bg.x || 0, s * Math.sin(r), s * Math.cos(r), bg.y || 0, 0, 0, 1], off: { x: 0, y: 0 }, anchors: [] });
  }
  p.background = null;
  p.sharing ||= { visibility: 'private', members: [] };
  p.sync ||= { rev: 0, remoteId: null, dirty: true };
  p.owner ||= { id: auth.user().id, name: auth.user().name || '' };
  for (const pp of p.photoPoints || []) { pp.pins ||= []; pp.calib ||= []; pp.tilt ||= { x: 0, z: 0 }; }
  for (const pin of allPins(p)) pin.photoInfo ||= {};
  p.schemaVersion = CONFIG.schemaVersion;
  return p;
}

// Toutes les épingles (photos 360° et maquette) avec leur contexte
export function allPins(p) {
  const out = [];
  for (const pp of p.photoPoints || []) for (const pin of pp.pins || []) { out.push(pin); }
  for (const pin of p.pins3d || []) out.push(pin);
  return out;
}
export function pinList(p) {
  const out = [];
  for (const pp of p.photoPoints || []) for (const pin of pp.pins || []) out.push({ pin, pp, where: pp.name });
  for (const pin of p.pins3d || []) out.push({ pin, pp: null, where: 'Maquette 3D' });
  return out.sort((a, b) => a.pin.num - b.pin.num);
}
export const nextPinNum = (p) => Math.max(0, ...allPins(p).map(x => x.num || 0)) + 1;

export const listProjects = () => backend.listProjects();
export const saveProject = (p) => backend.saveProject(p);
export const loadProject = async (id) => migrate(await backend.getProject(id));
export async function deleteProject(id) {
  const p = await backend.getProject(id);
  if (p) for (const b of collectBlobIds(p)) await backend.deleteBlob(b);
  const r = await backend.getReport(id);
  if (r) for (const b of collectReportBlobIds(r)) await backend.deleteBlob(b);
  await backend.deleteProject(id);
  await backend.deleteReport(id);
}

export function collectBlobIds(p) {
  const ids = new Set();
  if (p.background?.blobId) ids.add(p.background.blobId);
  for (const l of p.layers || []) if (l.blobId) ids.add(l.blobId);
  for (const pp of p.photoPoints) {
    if (pp.photoBlobId) ids.add(pp.photoBlobId);
    if (pp.compare?.blobId) ids.add(pp.compare.blobId);
  }
  for (const pin of allPins(p)) {
    (pin.attachments || []).forEach(a => ids.add(a));
    if (pin.sketchBlobId) ids.add(pin.sketchBlobId);
  }
  for (const f of p.figures) { if (f.blobId) ids.add(f.blobId); if (f.sketch?.bgBlobId) ids.add(f.sketch.bgBlobId); }
  for (const pin of allPins(p)) { if (pin.sketch?.bgBlobId) ids.add(pin.sketch.bgBlobId); for (const i of Object.values(pin.photoInfo || {})) if (i?.annot?.blobId) ids.add(i.annot.blobId); }
  for (const ph of p.photos || []) { if (ph.blobId) ids.add(ph.blobId); if (ph.annot?.blobId) ids.add(ph.annot.blobId); }
  for (const v of p.views || []) if (v.photoBlobId) ids.add(v.photoBlobId);
  return [...ids];
}
function collectReportBlobIds(r) {
  const ids = new Set();
  const re = /data-blob="([^"]+)"/g;
  for (const s of r.sections || []) { let m; while ((m = re.exec(s.html || ''))) ids.add(m[1]); }
  if (r.cover?.photoBlobId) ids.add(r.cover.photoBlobId);
  return [...ids];
}

// --- Export / import d'une affaire complète (.rcci = zip) ------------------
export async function exportProject(p) {
  const zip = new JSZip();
  const report = await backend.getReport(p.id);
  zip.file('projet.json', JSON.stringify(p, null, 1));
  if (report) zip.file('rapport.json', JSON.stringify(report, null, 1));
  const ids = new Set([...collectBlobIds(p), ...(report ? collectReportBlobIds(report) : [])]);
  for (const id of ids) {
    const b = await getBlob(id);
    if (b) zip.file('images/' + id + '.' + (b.type.split('/')[1] || 'bin').replace('jpeg', 'jpg'), b);
  }
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}

// Lecture d'un fichier .rcci : enregistre les images, renvoie le projet et le rapport sans les sauvegarder
export async function readRcci(file) {
  const zip = await JSZip.loadAsync(file);
  const p = JSON.parse(await zip.file('projet.json').async('string'));
  const rf = zip.file('rapport.json');
  const report = rf ? JSON.parse(await rf.async('string')) : null;
  const files = [];
  zip.folder('images').forEach((path, f) => files.push([path, f]));
  for (const [path, f] of files) {
    const id = path.replace(/\.[^.]+$/, ''), ext = path.split('.').pop();
    const type = ext === 'png' ? 'image/png' : ext === 'jpg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'application/octet-stream';
    await putBlob(new Blob([await f.async('arraybuffer')], { type }), id);
  }
  return { p: migrate(p), report };
}

export async function importProject(file) {
  const zip = await JSZip.loadAsync(file);
  const p = JSON.parse(await zip.file('projet.json').async('string'));
  const rf = zip.file('rapport.json');
  const report = rf ? JSON.parse(await rf.async('string')) : null;
  // nouvel identifiant pour éviter d'écraser une affaire existante
  const existing = await backend.getProject(p.id);
  if (existing) { p.id = uid('p'); p.name += ' (copie)'; if (report) report.projectId = p.id; }
  const imgs = zip.folder('images');
  const files = [];
  imgs.forEach((path, f) => files.push([path, f]));
  for (const [path, f] of files) {
    const id = path.replace(/\.[^.]+$/, '');
    const ext = path.split('.').pop();
    const type = ext === 'png' ? 'image/png' : ext === 'jpg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'application/octet-stream';
    const blob = new Blob([await f.async('arraybuffer')], { type });
    await putBlob(blob, id);
  }
  await backend.saveProject(migrate(p));
  if (report) await backend.saveReport(report);
  return p;
}

// --- Géométrie utilitaire ----------------------------------------------------
export const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
export function projectOnSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L2 = dx * dx + dy * dy || 1e-9;
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
  t = Math.max(0, Math.min(1, t));
  const q = { x: a.x + t * dx, y: a.y + t * dy };
  return { t, q, d: dist(p, q) };
}
export function polygonArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a.x * b.y - b.x * a.y; }
  return s / 2;
}
export function pointInPolygon(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
export function centroid(pts) {
  let x = 0, y = 0; pts.forEach(p => { x += p.x; y += p.y; });
  return { x: x / pts.length, y: y / pts.length };
}
export const fmtM = (v) => (Math.round(v * 100) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 }) + ' m';
export const fmtM2 = (v) => (Math.round(v * 10) / 10).toLocaleString('fr-FR') + ' m²';
