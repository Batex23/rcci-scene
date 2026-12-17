// Historique et travail à plusieurs
// - journal : qui a ajouté / modifié / supprimé quoi, et quand (enregistré dans l'affaire)
// - horodatage de chaque objet (_mod) et pierres tombales (tomb) → fusion de fichiers .rcci entre enquêteurs
// - versions : instantanés complets de l'affaire, restaurables
import { db, uid } from './db.js';
import { auth } from './backend.js';

const COLS = { walls: 'Mur', openings: 'Ouverture', rooms: 'Pièce', volumes: 'Volume', labels: 'Annotation', photoPoints: 'Point 360°', pins3d: 'Indice 3D', landmarks: 'Repère', figures: 'Figure', layers: 'Calque', views: 'Vue', photos: 'Photo' };
const label = (col, o) => o?.name || o?.title || o?.caption?.slice(0, 50) || o?.text?.slice?.(0, 40) || (o?.type === 'door' ? 'porte' : o?.type === 'window' ? 'fenêtre' : '');

// Liste à plat des objets suivis : clé → { col, obj }
function index(p) {
  const m = new Map();
  for (const col of Object.keys(COLS)) for (const o of p[col] || []) m.set(o.id, { col, o });
  for (const pp of p.photoPoints || []) for (const pin of pp.pins || []) m.set(pin.id, { col: 'pins', o: pin, parent: pp.id });
  return m;
}
const strip = (o) => { const { _mod, ...rest } = o; return JSON.stringify(col2(rest)); };
function col2(o) { if (o && o.pins) { const { pins, ...r } = o; return r; } return o; } // un point 360 ne change pas quand on modifie ses épingles

// Compare l'état enregistré précédent et l'état courant ; horodate et journalise
export function track(prev, p) {
  const me = auth.user(); const by = me.name || 'Enquêteur'; const at = new Date().toISOString();
  p.journal ||= []; p.tomb ||= {};
  const A = prev ? index(prev) : new Map(), B = index(p);
  const entries = [];
  for (const [id, { col, o }] of B) {
    const a = A.get(id);
    if (!a) { o._mod = { by, at, uid: me.id }; if (prev) entries.push({ at, by, action: 'add', col, id, label: label(col, o) }); }
    else if (strip(a.o) !== strip(o)) { o._mod = { by, at, uid: me.id }; entries.push({ at, by, action: 'mod', col, id, label: label(col, o) }); }
  }
  for (const [id, { col, o }] of A) if (!B.has(id)) { p.tomb[id] = at; entries.push({ at, by, action: 'del', col, id, label: label(col, o) }); }
  // regroupe les modifications successives d'un même objet (glisser = une seule ligne)
  for (const e of entries) {
    const last = p.journal.at(-1);
    if (last && last.id === e.id && last.action === e.action && last.by === e.by && (Date.parse(e.at) - Date.parse(last.at)) < 120000) { last.at = e.at; last.label = e.label; continue; }
    if (last && last.id === e.id && last.action === 'add' && e.action === 'mod' && last.by === e.by && (Date.parse(e.at) - Date.parse(last.at)) < 120000) { last.label = e.label; continue; }
    p.journal.push(e);
  }
  if (p.journal.length > 1500) p.journal.splice(0, p.journal.length - 1500);
  return entries.length;
}
export const colLabel = (col) => col === 'pins' ? 'Indice 360°' : COLS[col] || col;

// ------------------------------------------------------------------ Versions
export async function saveVersion(p, reason = 'Version') {
  const v = { id: uid('ver'), projectId: p.id, at: new Date().toISOString(), by: auth.user().name || 'Enquêteur', reason, data: JSON.parse(JSON.stringify(p)) };
  await db.put('versions', v);
  // conserve les 40 dernières versions de l'affaire
  const all = (await listVersions(p.id));
  for (const old of all.slice(40)) await db.del('versions', old.id);
  return v;
}
export async function listVersions(projectId) {
  const all = await db.all('versions');
  return all.filter(v => v.projectId === projectId).sort((a, b) => b.at.localeCompare(a.at));
}

// ------------------------------------------------------------------ Fusion de deux fichiers d'une même affaire
const newer = (a, b) => (b?._mod?.at || '') > (a?._mod?.at || '');
function mergeList(la = [], lb = [], tomb, children) {
  const out = new Map(la.map(o => [o.id, o]));
  let added = 0, updated = 0;
  for (const o of lb) {
    const mine = out.get(o.id);
    if (!mine) { if (tomb[o.id] && tomb[o.id] > (o._mod?.at || '')) continue; out.set(o.id, o); added++; }
    else {
      const win = newer(mine, o) ? o : mine;
      const merged = { ...win };
      if (children) merged[children] = mergeList(mine[children], o[children], tomb).list;
      if (win === o) updated++;
      out.set(o.id, merged);
    }
  }
  for (const [id, o] of out) if (tomb[id] && tomb[id] > (o._mod?.at || '')) out.delete(id);
  return { list: [...out.values()], added, updated };
}
export function mergeProjects(local, remote) {
  const tomb = { ...(remote.tomb || {}), ...(local.tomb || {}) };
  for (const [k, v] of Object.entries(remote.tomb || {})) if (!tomb[k] || v > tomb[k]) tomb[k] = v;
  const res = JSON.parse(JSON.stringify(local));
  let added = 0, updated = 0;
  for (const col of Object.keys(COLS)) {
    const r = mergeList(local[col], remote[col], tomb, col === 'photoPoints' ? 'pins' : null);
    res[col] = r.list; added += r.added; updated += r.updated;
  }
  // nouvelles épingles du collègue sur des points existants
  for (const pp of res.photoPoints) {
    const rp = remote.photoPoints?.find(x => x.id === pp.id), lp = local.photoPoints?.find(x => x.id === pp.id);
    if (rp && lp) { const r = mergeList(lp.pins, rp.pins, tomb); pp.pins = r.list; added += r.added; updated += r.updated; }
  }
  res.tomb = tomb;
  const seen = new Set(); res.journal = [...(local.journal || []), ...(remote.journal || [])]
    .filter(e => { const k = e.at + e.by + e.id + e.action; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.at.localeCompare(b.at));
  const me = auth.user();
  res.journal.push({ at: new Date().toISOString(), by: me.name || 'Enquêteur', action: 'merge', col: 'projet', id: remote.id, label: `fusion du travail de ${remote.sync?.lastBy || remote.owner?.name || 'un collègue'} (${added} ajout(s), ${updated} mise(s) à jour)` });
  const members = new Map((res.sharing?.members || []).map(m => [m.id, m]));
  for (const m of [remote.owner, ...(remote.sharing?.members || [])]) if (m?.id && m.id !== res.owner?.id && !members.has(m.id)) members.set(m.id, { id: m.id, name: m.name, role: 'editor' });
  res.sharing = { ...(res.sharing || {}), members: [...members.values()] };
  return { project: res, added, updated };
}
