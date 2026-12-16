// Couche d'accès aux données — point unique entre l'application et le stockage.
//
// Aujourd'hui : pilote « local » (IndexedDB du navigateur, aucun compte).
// Demain : un pilote « distant » (API du SDIS / plateforme commune) implémentera
// exactement les mêmes fonctions, avec authentification par compte enquêteur.
// Le reste de l'application ne parle qu'à cet objet : rien d'autre à réécrire.
// Voir ARCHITECTURE.md.
import { db, uid, putBlob as localPutBlob, getBlob as localGetBlob, blobURL as localBlobURL } from './db.js';

export const CONFIG = {
  backend: 'local',        // 'local' | 'remote' (à venir)
  apiUrl: null,            // ex. 'https://rcci.sdis33.fr/api' pour la future plateforme
  schemaVersion: 2,
};

// ------------------------------------------------------------------ Identité
// En local : un profil enregistré sur ce poste. En mode plateforme : le compte connecté.
const PROFILE_KEY = 'rcci.profile';
export const auth = {
  mode: CONFIG.backend,
  user() {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null'); } catch { }
    if (!p) { p = { id: uid('u'), name: '', grade: '', service: 'SDIS 33', local: true }; try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch { } }
    return p;
  },
  saveProfile(p) { try { localStorage.setItem(PROFILE_KEY, JSON.stringify({ ...auth.user(), ...p })); } catch { } },
  async signIn() { throw new Error('Connexion disponible avec la future plateforme commune.'); },
  async signOut() { },
  can(action, project) {
    // Règles prévues pour la plateforme : propriétaire = tout ; membres = lecture/écriture selon rôle.
    if (CONFIG.backend === 'local') return true;
    const me = auth.user().id;
    if (project?.owner?.id === me) return true;
    const m = project?.sharing?.members?.find(x => x.id === me);
    return action === 'read' ? !!m || project?.sharing?.visibility === 'service' : m?.role === 'editor';
  },
};

// ------------------------------------------------------------------ Données
export const backend = {
  async listProjects() {
    const all = await db.all('projects');
    return all.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  },
  getProject: (id) => db.get('projects', id),
  async saveProject(p) {
    p.updatedAt = new Date().toISOString();
    p.sync = { ...(p.sync || {}), rev: (p.sync?.rev || 0) + 1, dirty: true };
    await db.put('projects', JSON.parse(JSON.stringify(p)));
  },
  deleteProject: (id) => db.del('projects', id),
  getReport: (projectId) => db.get('reports', projectId),
  async saveReport(r) { r.updatedAt = new Date().toISOString(); await db.put('reports', r); },
  deleteReport: (projectId) => db.del('reports', projectId),
  putBlob: (blob, id) => localPutBlob(blob, id),
  getBlob: (id) => localGetBlob(id),
  blobURL: (id) => localBlobURL(id),
  deleteBlob: (id) => db.del('blobs', id),
};
