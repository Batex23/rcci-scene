import { uid, putBlob, blobURL, downscaleImage, dataURLtoBlob, channel } from './db.js';
import { newProject, listProjects, saveProject, loadProject, deleteProject, exportProject, importProject, migrate, nextPinNum, allPins, DAMAGE, PIN_CATS, catById, dist, fmtM, fmtM2, polygonArea } from './model.js';
import { auth, CONFIG } from './backend.js';
import { h, toast, modal, prompt, confirmBox, pickFile, download, debounce } from './ui.js';
import { Plan2D } from './plan2d.js';
import { View3D, pinColor } from './view3d.js';
import { Pano } from './pano.js';
import { openSketch } from './sketch.js';
import { demoProject } from './demo.js';

const $ = (s) => document.querySelector(s);
const ICON = {
  select: '<path d="M5 3l14 8-6 1.5L10 19z"/>',
  wall: '<path d="M3 17h18M3 7h18M3 7v10M21 7v10M9 7v10M15 7v10"/>',
  room: '<path d="M4 4h16v16H4z"/><path d="M4 12h7v8"/>',
  door: '<path d="M4 20h16M6 20V4h9v16"/><circle cx="12.5" cy="12" r=".8"/>',
  window: '<rect x="4" y="5" width="16" height="14"/><path d="M12 5v14M4 12h16"/>',
  volume: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
  photo: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c3 3 3 13 0 16M12 4c-3 3-3 13 0 16"/>',
  label: '<path d="M4 7V5h16v2M12 5v14M9 19h6"/>',
  dim: '<path d="M3 12h18M3 8v8M21 8v8M6 10l-3 2 3 2M18 10l3 2-3 2"/>',
  calib: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M7 15l3-4 3 3 2-2 3 3"/><circle cx="16" cy="9" r="1.5"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 000 12h3"/>',
  move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  rotate: '<path d="M20 12a8 8 0 11-3-6.2"/><path d="M20 4v5h-5"/>',
  scale: '<path d="M4 20l16-16M14 4h6v6M10 20H4v-6"/>',
  box: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
  cyl: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/>',
  top: '<rect x="4" y="4" width="16" height="16"/><path d="M12 8v8M8 12h8"/>',
  nav: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  pin: '<path d="M12 21s-6-5.7-6-11a6 6 0 0112 0c0 5.3-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>',
  releve: '<path d="M3 18l5-11 8 2 5 9z"/><circle cx="3" cy="18" r="1.3"/><circle cx="8" cy="7" r="1.3"/><circle cx="16" cy="9" r="1.3"/><circle cx="21" cy="18" r="1.3"/>',
  sketch: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
  landmark: '<path d="M12 3l6 9-6 9-6-9z"/><path d="M12 9v6"/>',
  calage: '<circle cx="12" cy="12" r="8"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/><circle cx="12" cy="12" r="1.5"/>',
  pin3d: '<path d="M12 14V4"/><circle cx="12" cy="4" r="2"/><path d="M4 16l8 4 8-4-8-4z"/>',
};

class App {
  constructor() {
    this.p = null; this.sel = null; this.view = 'plan'; this.ppId = null; this.selPinId = null;
    this.undoStack = []; this.redoStack = [];
    this.plan = new Plan2D($('#planCanvas'), this);
    this.v3 = new View3D($('#threeHost'), this);
    this.pano = new Pano($('#panoHost'), $('#panoPins'), this);
    this.save = debounce(() => this._save(), 600);
    this._bindChrome();
  }

  // ------------------------------------------------------------------ Affaires
  async start() {
    const id = new URLSearchParams(location.search).get('p');
    const p = id ? await loadProject(id) : null;
    if (p) this.open(p); else this.showHome();
  }
  async showHome() {
    $('#home').classList.remove('hidden');
    const list = await listProjects();
    this.renderProfile();
    const box = $('#projList'); box.innerHTML = '';
    if (!list.length) box.append(h('p', { class: 'hint' }, 'Aucune affaire pour l\'instant. Créez-en une ou ouvrez l\'affaire de démonstration.'));
    for (const p of list) {
      box.append(h('div', { class: 'proj-card', onclick: () => this.open(p) },
        h('b', {}, p.name),
        h('span', { class: 's' }, [p.meta?.adresse, p.meta?.commune].filter(Boolean).join(', ') || 'Adresse non renseignée'),
        h('span', { class: 's' }, `${p.photoPoints.length} point(s) 360° · ${allPins(p).length} indice(s) · ${p.figures.length} figure(s)`),
        h('span', { class: 's' }, 'Modifiée le ' + new Date(p.updatedAt).toLocaleString('fr-FR')),
        h('div', { class: 'row' },
          h('button', { class: 'btn small', onclick: async (e) => { e.stopPropagation(); download(await exportProject(p), safeName(p.name) + '.rcci'); } }, '⤓ Exporter'),
          h('button', { class: 'btn small danger', onclick: async (e) => { e.stopPropagation(); if (await confirmBox('Supprimer l\'affaire', `Supprimer définitivement « ${p.name} » et toutes ses photos de ce navigateur ?`, 'Supprimer')) { await deleteProject(p.id); this.showHome(); } } }, 'Supprimer'))));
    }
  }
  renderProfile() {
    const me = auth.user();
    const box = $('#profile'); box.innerHTML = '';
    box.append(h('div', { class: 'prof-av' }, (me.name || '?').trim().slice(0, 1).toUpperCase()),
      h('div', { class: 'prof-t' }, h('b', {}, me.name || 'Profil enquêteur non renseigné'), h('span', {}, [me.grade, me.service].filter(Boolean).join(' · ') + ' · données sur ce poste')),
      h('button', { class: 'btn small', onclick: async () => {
        const r = await prompt('Profil enquêteur', [{ key: 'name', label: 'Nom et prénom', value: me.name }, { key: 'grade', label: 'Grade / fonction', value: me.grade }, { key: 'service', label: 'Service', value: me.service }]);
        if (r) { auth.saveProfile(r); this.renderProfile(); }
      } }, 'Modifier'),
      h('button', { class: 'btn small', disabled: true, title: 'Prévu avec la plateforme commune' }, 'Se connecter (bientôt)'));
  }
  async open(p) {
    p = migrate(p);
    this.p = p; this.sel = null; this.undoStack = []; this.redoStack = [];
    this.ppId = p.photoPoints[0]?.id || null;
    history.replaceState(null, '', '?p=' + p.id);
    $('#home').classList.add('hidden');
    $('#projName').value = p.name;
    document.title = p.name + ' – RCCI Scène';
    await this.plan.loadBg();
    this.setView('plan');
    setTimeout(() => this.plan.fit(), 30);
    this.v3.dirty = true;
  }
  async _save() {
    if (!this.p) return;
    $('#saveState').textContent = 'Enregistrement…';
    await saveProject(this.p);
    $('#saveState').textContent = 'Enregistré ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    channel.postMessage({ type: 'project', id: this.p.id });
  }

  _bindChrome() {
    $('#btnHome').onclick = () => this.showHome();
    $('#btnNew').onclick = async () => {
      const r = await prompt('Nouvelle affaire', [
        { key: 'name', label: 'Intitulé', value: 'Feu d\'habitation – ' },
        { key: 'adresse', label: 'Adresse', value: '' }, { key: 'commune', label: 'Commune', value: '' },
        { key: 'dateSinistre', label: 'Date du sinistre', type: 'date', value: '' }]);
      if (!r) return;
      const p = newProject(r.name || 'Nouvelle affaire');
      Object.assign(p.meta, { adresse: r.adresse, commune: r.commune, dateSinistre: r.dateSinistre });
      await saveProject(p); this.open(p);
    };
    $('#btnDemo').onclick = async () => { const p = demoProject(); await saveProject(p); this.open(p); };
    $('#btnImport').onclick = async () => {
      const f = await pickFile('.rcci,.zip'); if (!f) return;
      try { const p = await importProject(f); toast('Affaire importée'); this.open(p); } catch (e) { console.error(e); toast('Fichier illisible'); }
    };
    $('#projName').addEventListener('change', e => { this.p.name = e.target.value || 'Sans titre'; document.title = this.p.name + ' – RCCI Scène'; this.save(); });
    $('#btnExport').onclick = async () => { toast('Préparation de l\'export…'); download(await exportProject(this.p), safeName(this.p.name) + '.rcci'); };
    $('#btnReport').onclick = () => this.openReport();
    $('#btnMeta').onclick = () => this.editMeta();
    $('#btnExtract').onclick = () => this.extract();
    document.querySelectorAll('.tab').forEach(t => t.onclick = () => this.setView(t.dataset.view));
    window.addEventListener('keydown', e => {
      if (e.target.closest('input,textarea,select,[contenteditable]') || !this.p) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { this.undo(); e.preventDefault(); }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { this.redo(); e.preventDefault(); }
    });
    channel.addEventListener('message', (e) => {
      const d = e.data;
      if (d?.projectId === this.p?.id && !d.ppId && (d.type === 'focusPin' || d.type === 'pinToReport')) {
        const pin = this.p.pins3d.find(x => x.id === d.pinId); if (!pin) return;
        if (d.type === 'focusPin') { this.selPinId = pin.id; this.setView('3d'); this.v3.focusPin(pin); this.v3.rebuild(); window.focus(); }
        else this.pinToReport(null, pin);
        return;
      }
      if (e.data?.type === 'focusPin' && e.data.projectId === this.p?.id) { this.openPano(e.data.ppId, e.data.pinId); window.focus(); }
      if (e.data?.type === 'pinToReport' && e.data.projectId === this.p?.id) {
        (async () => {
          await this.openPano(e.data.ppId, e.data.pinId);
          await new Promise(r => setTimeout(r, 400));
          const pp = this.currentPP(), pin = pp?.pins.find(x => x.id === e.data.pinId);
          if (pin) await this.pinToReport(pp, pin);
        })();
      }
    });
  }

  openReport() {
    this._save();
    const w = window.open('rapport.html?p=' + this.p.id, 'rapport_' + this.p.id, 'width=1180,height=900');
    if (!w) setTimeout(() => { location.href = 'rapport.html?p=' + this.p.id; }, 300);
  }

  async editMeta() {
    const m = this.p.meta;
    const r = await prompt('Fiche affaire', [
      { key: 'affaire', label: 'N° d\'intervention / référence', value: m.affaire },
      { key: 'adresse', label: 'Adresse', value: m.adresse }, { key: 'commune', label: 'Commune', value: m.commune },
      { key: 'dateSinistre', label: 'Date du sinistre', type: 'date', value: m.dateSinistre },
      { key: 'dateConstat', label: 'Date des constatations', type: 'date', value: m.dateConstat },
      { key: 'enqueteur', label: 'Enquêteur RCCI', value: m.enqueteur }, { key: 'grade', label: 'Grade / fonction', value: m.grade },
      { key: 'service', label: 'Service', value: m.service },
      { key: 'north', label: 'Orientation du nord (° depuis le haut du plan)', type: 'number', value: this.p.north || 0 }]);
    if (!r) return;
    this.p.north = r.north || 0; delete r.north;
    Object.assign(m, r); this.changed();
  }

  // ------------------------------------------------------------------ Vues
  isActive(v) { return this.view === v && $('#home').classList.contains('hidden'); }
  setView(v) {
    this.view = v;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === v));
    ['plan', '3d', 'pano'].forEach(k => $('#view-' + k).classList.toggle('hidden', k !== v));
    this.v3.setActive(v === '3d'); this.pano.setActive(v === 'pano');
    if (v === 'plan') { this.plan.resize(); this.plan.setTool(this.plan.tool); }
    if (v === '3d') { if (this.v3.dirty) this.v3.rebuild(); if (!this._framed) { this.v3.frame(); this._framed = true; } this.hint('Clic gauche = tourner, clic droit = déplacer, molette = zoom. Cliquez un volume pour le manipuler (G déplacer, R pivoter, S étirer).'); }
    if (v === 'pano') this.loadPano();
    this.renderToolbar(); this.refreshPanel();
  }
  hint(t) { $('#statusHint').textContent = t; $('#statusHint').title = t; }

  renderToolbar() {
    const tb = $('#toolbar'); tb.innerHTML = '';
    const btn = (id, label, onClick, active) => h('button', { class: 'tool' + (active ? ' active' : ''), title: label, onclick: onClick, html: `<svg viewBox="0 0 24 24">${ICON[id]}</svg><span>${label}</span>` });
    const sep = (t) => [h('div', { class: 'tool-sep' }), t ? h('div', { class: 'tool-lbl' }, t) : null].filter(Boolean);
    if (this.view === 'plan') {
      const T = this.plan.tool, set = (t) => () => { this.plan.setTool(t); this.renderToolbar(); };
      tb.append(btn('select', 'Sélection', set('select'), T === 'select'), ...sep('Construire'),
        btn('wall', 'Murs', set('wall'), T === 'wall'), btn('room', 'Pièce', set('room'), T === 'room'),
        btn('door', 'Porte', set('door'), T === 'door'), btn('window', 'Fenêtre', set('window'), T === 'window'),
        btn('volume', 'Volume libre', set('volume'), T === 'volume'), ...sep('Enquête'),
        btn('photo', 'Point 360°', set('photo'), T === 'photo'), btn('label', 'Étiquette', set('label'), T === 'label'),
        btn('dim', 'Cote', set('dim'), T === 'dim'), btn('landmark', 'Repère de calage', set('landmark'), T === 'landmark'), btn('calib', 'Calque photo', () => { if (!this.p.background) this.importBackground(); else set('calib')(); }, T === 'calib'),
        ...sep(), btn('fit', 'Recadrer', () => this.plan.fit()), btn('undo', 'Annuler', () => this.undo()), btn('redo', 'Rétablir', () => this.redo()));
    } else if (this.view === '3d') {
      const M = this.v3.mode === 'pin' ? 'pin' : this.v3.tc.mode;
      const tm = (m) => () => { this.v3.mode = 'edit'; this.v3.tc.setMode(m); this.hint('Cliquez un volume pour le manipuler (G déplacer, R pivoter, S étirer).'); this.renderToolbar(); };
      tb.append(btn('move', 'Déplacer (G)', tm('translate'), M === 'translate'),
        btn('rotate', 'Pivoter (R)', tm('rotate'), M === 'rotate'),
        btn('scale', 'Étirer (S)', tm('scale'), M === 'scale'), ...sep('Enquête'),
        btn('pin3d', 'Indice sur la maquette', () => { this.v3.mode = 'pin'; this.select(null); this.hint('Cliquez sur un mur, un sol ou un volume pour y poser un indice (avec photos d\'expertise).'); this.renderToolbar(); }, M === 'pin'), ...sep('Ajouter'),
        btn('box', 'Bloc', () => this.addVolume('box')), btn('cyl', 'Cylindre', () => this.addVolume('cyl')), ...sep('Caméra'),
        btn('fit', 'Recadrer', () => this.v3.frame()), btn('top', 'Dessus', () => this.v3.topView()),
        btn('calib', 'Calage photo', () => this.matchPhoto()), ...sep(),
        btn('undo', 'Annuler', () => this.undo()), btn('redo', 'Rétablir', () => this.redo()));
    } else {
      const M = this.pano.mode;
      tb.append(btn('nav', 'Naviguer', () => this.setPanoMode('nav'), M === 'nav'), btn('pin', 'Épingler', () => this.setPanoMode('pin'), M === 'pin'),
        btn('releve', 'Relever la pièce', () => this.setPanoMode('releve'), M === 'releve'),
        btn('calage', 'Caler sur la maquette', () => this.setPanoMode('calage'), M === 'calage'), ...sep(),
        btn('sketch', 'Croquis sur la vue', () => this.sketchOnView()), btn('fit', 'Horizon', () => { this.pano.lat = 0; this.pano.camera.fov = 75; this.pano.camera.updateProjectionMatrix(); }),
        ...sep(), btn('undo', 'Annuler', () => this.undo()), btn('redo', 'Rétablir', () => this.redo()));
    }
  }

  // ------------------------------------------------------------------ Modèle
  commit() { this.undoStack.push(JSON.stringify(this.p)); if (this.undoStack.length > 80) this.undoStack.shift(); this.redoStack = []; }
  dropCommit() { this.undoStack.pop(); }
  undo() { if (!this.undoStack.length) return; this.redoStack.push(JSON.stringify(this.p)); this._restore(this.undoStack.pop()); }
  redo() { if (!this.redoStack.length) return; this.undoStack.push(JSON.stringify(this.p)); this._restore(this.redoStack.pop()); }
  _restore(json) { this.p = JSON.parse(json); this.sel = null; this.changed(); if (this.view === 'pano') this.loadPano(); }

  changed() {
    this.save();
    this.plan.draw();
    this.v3.dirty = true; if (this.view === '3d') this.v3.rebuild();
    if (this.view === 'pano') { this.pano.pp = this.currentPP(); this.pano.buildOverlay(); }
    this.refreshPanel();
  }
  select(type, id) {
    this.sel = type ? { type, id } : null;
    this.plan.draw();
    if (this.view === '3d') this.v3.rebuild(); else this.v3.dirty = true;
    this.refreshPanel();
  }
  getSel() {
    const s = this.sel; if (!s) return null;
    const map = { wall: 'walls', room: 'rooms', opening: 'openings', volume: 'volumes', photo: 'photoPoints', label: 'labels', landmark: 'landmarks' };
    return this.p[map[s.type]]?.find(o => o.id === s.id) || null;
  }
  deleteSel() {
    const s = this.sel; if (!s) return;
    this.commit();
    const map = { wall: 'walls', room: 'rooms', opening: 'openings', volume: 'volumes', photo: 'photoPoints', label: 'labels', landmark: 'landmarks' };
    this.p[map[s.type]] = this.p[map[s.type]].filter(o => o.id !== s.id);
    if (s.type === 'wall') this.p.openings = this.p.openings.filter(o => o.wallId !== s.id);
    if (s.type === 'photo' && this.ppId === s.id) this.ppId = this.p.photoPoints[0]?.id || null;
    this.sel = null; this.changed();
  }
  addVolume(kind) {
    this.commit();
    const t = this.v3.controls.target;
    const v = { id: uid('v'), name: (kind === 'cyl' ? 'Cylindre ' : 'Bloc ') + (this.p.volumes.length + 1), kind, x: +t.x.toFixed(2), y: +t.z.toFixed(2), elev: 0, w: kind === 'cyl' ? 0.6 : 1, d: kind === 'cyl' ? 0.6 : 1, h: 1, rot: 0, color: '#8C7B6B', opacity: 1, damage: 0 };
    this.p.volumes.push(v); this.select('volume', v.id); this.changed();
  }

  async importBackground() {
    const f = await pickFile('image/*'); if (!f) return;
    this.commit();
    const blob = await downscaleImage(f, 4096);
    const id = await putBlob(blob);
    const img = await createImageBitmap(blob);
    // largeur par défaut : 20 m (à calibrer ensuite)
    this.p.background = { blobId: id, x: 0, y: 0, scale: 20 / img.width, rot: 0, opacity: 0.5, visible: true };
    await this.plan.loadBg();
    this.plan.setTool('calib'); this.renderToolbar(); this.changed();
    toast('Calque importé : Alt + clic sur deux points de distance connue pour le mettre à l\'échelle');
  }

  // ------------------------------------------------------------------ 3D : calage photo
  async matchPhoto(existing) {
    const ov = $('#matchOverlay');
    if (existing) { ov.src = await blobURL(existing.photoBlobId); ov.classList.remove('hidden'); this.match = { blobId: existing.photoBlobId, opacity: existing.opacity ?? .5 }; ov.style.opacity = this.match.opacity; this.refreshPanel(); return; }
    const f = await pickFile('image/*'); if (!f) return;
    const blob = await downscaleImage(f, 3000);
    const id = await putBlob(blob);
    ov.src = await blobURL(id); ov.classList.remove('hidden'); ov.style.opacity = .5;
    this.match = { blobId: id, opacity: .5 };
    this.hint('Calage : orientez la caméra et réglez la focale jusqu\'à superposer la maquette à la photo, puis tracez/ajustez les volumes.');
    this.refreshPanel();
  }
  closeMatch() { $('#matchOverlay').classList.add('hidden'); this.match = null; this.refreshPanel(); }

  // ------------------------------------------------------------------ 360°
  currentPP() { return this.p.photoPoints.find(x => x.id === this.ppId) || null; }
  async openPano(ppId, pinId) {
    this.ppId = ppId; this.selPinId = pinId || null;
    if (this.view !== 'pano') this.setView('pano'); else await this.loadPano();
    if (pinId) { const pin = this.currentPP()?.pins.find(x => x.id === pinId); if (pin) this.pano.lookAt(pin.lon, pin.lat); }
  }
  async loadPano() {
    const pp = this.currentPP();
    const empty = $('#panoEmpty');
    if (!pp || !pp.photoBlobId) {
      empty.classList.remove('hidden'); empty.innerHTML = '';
      empty.append(h('h3', {}, pp ? `${pp.name} : aucune photo 360° associée` : 'Aucun point de prise de vue'),
        h('p', {}, pp ? 'Associez une photo équirectangulaire (format 2:1, ex. Ricoh Theta, Insta360) à ce point.' : 'Placez d\'abord un point 360° sur le plan (outil « Point 360° »), puis associez-lui une photo.'),
        pp ? h('button', { class: 'btn primary', onclick: () => this.loadPhoto360(pp) }, 'Associer une photo 360°') : h('button', { class: 'btn primary', onclick: () => { this.setView('plan'); this.plan.setTool('photo'); this.renderToolbar(); } }, 'Placer un point sur le plan'));
      this.pano.pp = pp; this.pano.layer.innerHTML = '';
      this.refreshPanel(); return;
    }
    empty.classList.add('hidden');
    await this.pano.load(pp);
    this.hint(this.pano.mode === 'pin' ? 'Cliquez dans la photo pour poser une épingle.' : 'Glisser pour regarder autour, molette pour zoomer. Les pastilles bleues mènent aux autres points de vue.');
    this.refreshPanel();
  }
  async loadPhoto360(pp) {
    const f = await pickFile('image/*'); if (!f) return;
    toast('Import de la photo…');
    const bmp = await createImageBitmap(f);
    if (Math.abs(bmp.width / bmp.height - 2) > 0.05) toast('Attention : la photo n\'est pas au format 2:1 (équirectangulaire).', 4000);
    const blob = await downscaleImage(f, 8192, 0.9);
    this.commit();
    pp.photoBlobId = await putBlob(blob);
    if (/R00|IMG|PXL|VID/i.test(pp.name) === false && f.name) pp.fileName = f.name;
    this.changed(); await this.loadPano();
  }
  setPanoMode(m) {
    this.pano.mode = m;
    if (m !== 'releve') this.pano.releve = null;
    else { this.pano.releve = { pts: [], ceil: null, ceilMode: false, ortho: true }; this.pano.camera.fov = 90; this.pano.camera.updateProjectionMatrix(); this.pano.lat = -0.35; }
    if (m === 'calage') { this.pano.camera.fov = 90; this.pano.camera.updateProjectionMatrix(); }
    this.pano.buildOverlay();
    const hints = {
      nav: 'Glisser pour regarder autour, molette pour zoomer.',
      pin: 'Cliquez dans la photo pour poser un indice (constatation, prélèvement…).',
      releve: 'Relevé : cliquez dans l\'ordre chaque angle au pied des murs (sol/mur), en faisant le tour de la pièce. Ctrl+Z = annuler le dernier point.',
      calage: 'Calage : glissez les points de la maquette (cyan = pied de mur, violet = tête de mur, jaune = repère) sur le même angle dans la photo. 1 point = orientation, 2 = position, 3 et plus = hauteur.',
    };
    this.hint(hints[m]); this.renderToolbar(); this.refreshPanel();
  }
  newPin(extra) {
    const num = nextPinNum(this.p);
    return { id: uid('pin'), num, title: 'Indice ' + num, category: 'obs', text: '', attachments: [], photoInfo: {}, sketchBlobId: null, createdAt: new Date().toISOString(), author: auth.user().name || '', ...extra };
  }
  addPin(pp, lon, lat) {
    this.commit();
    const pin = this.newPin({ lon, lat });
    pp.pins.push(pin); this.selPinId = pin.id; this.changed();
    this.editPin(pp, pin, true);
  }
  addPin3D(pos, normal, target) {
    this.commit();
    const pin = this.newPin({ pos, normal, on: target?.type || null, onId: target?.id || null });
    this.p.pins3d.push(pin); this.selPinId = pin.id; this.changed();
    this.editPin(null, pin, true);
  }
  pinWhere(pp, pin) {
    if (pp) return `${pp.name} · azimut ${Math.round((((pin.lon + pp.yaw) * 180 / Math.PI) % 360 + 360) % 360)}° · site ${(pin.lat * 180 / Math.PI).toFixed(0)}°`;
    const names = { wall: 'mur', room: 'sol', volume: 'volume', opening: 'menuiserie' };
    const vol = pin.on === 'volume' ? this.p.volumes.find(v => v.id === pin.onId)?.name : null;
    return `Maquette 3D · sur ${vol ? '« ' + vol + ' »' : (names[pin.on] || 'la maquette')} · x ${pin.pos.x.toFixed(2)} m, y ${pin.pos.y.toFixed(2)} m, hauteur ${pin.pos.z.toFixed(2)} m`;
  }

  // Visionneuse de photos d'expertise (légendes modifiables)
  async openGallery(ids, info, start = 0, title = 'Photos d\'expertise') {
    if (!ids.length) return;
    let i = start;
    const img = h('img', { class: 'gal-img', alt: '' });
    const cap = h('input', { placeholder: 'Légende de la photo (ex. perle de fusion sur conducteur, vue rapprochée)' });
    const meta = h('div', { class: 'hint' });
    const count = h('b', {});
    const show = async () => {
      const id = ids[i]; info[id] ||= {};
      img.src = await blobURL(id); cap.value = info[id].caption || '';
      meta.textContent = [info[id].name, info[id].date ? 'prise le ' + new Date(info[id].date).toLocaleString('fr-FR') : ''].filter(Boolean).join(' · ');
      count.textContent = `${i + 1} / ${ids.length}`;
    };
    cap.oninput = () => { info[ids[i]] ||= {}; info[ids[i]].caption = cap.value; };
    const go = (d) => { i = (i + d + ids.length) % ids.length; show(); };
    const key = (e) => { if (e.target === cap) return; if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); };
    document.addEventListener('keydown', key);
    const body = h('div', { class: 'gallery' },
      h('div', { class: 'gal-stage' }, h('button', { class: 'gal-nav l', onclick: () => go(-1), 'aria-label': 'Précédente' }, '‹'), img, h('button', { class: 'gal-nav r', onclick: () => go(1), 'aria-label': 'Suivante' }, '›')),
      h('div', { class: 'gal-bar' }, count, h('label', { class: 'field', style: { flex: 1, margin: 0 } }, cap)), meta);
    await show();
    await modal({ title, body, large: true, actions: [{ label: 'Fermer', class: 'primary', value: true }] });
    document.removeEventListener('keydown', key);
  }

  async editPin(pp, pin, isNew = false) {
    this.selPinId = pin.id; this.refreshPanel();
    const title = h('input', { value: pin.title });
    const cat = h('select', {}, PIN_CATS.map(c => h('option', { value: c.id, selected: c.id === pin.category }, c.label)));
    const text = h('textarea', { rows: 4, placeholder: 'Description de la constatation, mesures, interprétation…' }, pin.text || '');
    const thumbs = h('div', { class: 'thumbs' });
    const sketchBox = h('div', { class: 'thumbs' });
    const att = [...(pin.attachments || [])]; let sketchId = pin.sketchBlobId;
    const info = JSON.parse(JSON.stringify(pin.photoInfo || {}));
    const renderThumbs = async () => {
      thumbs.innerHTML = '';
      for (const [k, id] of att.entries()) {
        const u = await blobURL(id);
        thumbs.append(h('div', { class: 'th' },
          h('img', { src: u, title: 'Agrandir', onclick: () => this.openGallery(att, info, k, `Indice ${pin.num} – photos d'expertise`).then(renderThumbs) }),
          h('span', { class: 'cap' }, info[id]?.caption || ''),
          h('button', { class: 'x', title: 'Retirer', onclick: () => { att.splice(att.indexOf(id), 1); renderThumbs(); } }, '✕')));
      }
      if (!att.length) thumbs.append(h('div', { class: 'drop-hint' }, 'Glissez ici vos photos d\'expertise (macro, détails, mesures…)'));
      sketchBox.innerHTML = '';
      if (sketchId) { const u = await blobURL(sketchId); sketchBox.append(h('div', { class: 'th' }, h('img', { src: u, onclick: () => this.openGallery([sketchId], {}, 0, 'Croquis') }), h('button', { class: 'x', onclick: () => { sketchId = null; renderThumbs(); } }, '✕'))); }
    };
    const addFiles = async (fs) => {
      for (const f of fs || []) {
        if (!f.type.startsWith('image/')) continue;
        const id = await putBlob(await downscaleImage(f, 2400, 0.88));
        att.push(id); info[id] = { name: f.name, date: f.lastModified ? new Date(f.lastModified).toISOString() : null, caption: '' };
      }
      renderThumbs();
    };
    renderThumbs();
    const doSketch = async (mode) => {
      let bgd = null;
      if (mode === 'view') {
        if (pp) { this.pano.lookAt(pin.lon, pin.lat); bgd = this.pano.snapshot({ pins: true }); }
        else { this.v3.focusPin(pin); bgd = this.v3.snapshot(); }
      }
      if (mode === 'edit' && sketchId) bgd = await blobURL(sketchId);
      const b = await openSketch({ title: `Croquis – indice ${pin.num}`, background: bgd });
      if (b) { sketchId = await putBlob(b); renderThumbs(); }
    };
    const photosField = h('div', { class: 'field dropzone' }, h('span', {}, 'Photos d\'expertise'), thumbs,
      h('div', {}, h('button', { class: 'btn small', onclick: async () => addFiles(await pickFile('image/*', true)) }, '+ Ajouter des photos')));
    photosField.addEventListener('dragover', e => { e.preventDefault(); photosField.classList.add('over'); });
    photosField.addEventListener('dragleave', () => photosField.classList.remove('over'));
    photosField.addEventListener('drop', e => { e.preventDefault(); photosField.classList.remove('over'); addFiles([...e.dataTransfer.files]); });
    const body = h('div', {},
      h('div', { class: 'row2' }, h('label', { class: 'field' }, h('span', {}, 'Titre'), title), h('label', { class: 'field' }, h('span', {}, 'Catégorie'), cat)),
      h('label', { class: 'field' }, h('span', {}, 'Commentaire'), text),
      photosField,
      h('div', { class: 'field' }, h('span', {}, 'Croquis / schéma'), sketchBox, h('div', { class: 'btns', style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
        h('button', { class: 'btn small', onclick: () => doSketch('view') }, pp ? '✎ Dessiner sur la vue 360°' : '✎ Dessiner sur la vue 3D'),
        h('button', { class: 'btn small', onclick: () => doSketch('blank') }, '✎ Schéma sur fond quadrillé'),
        sketchId ? h('button', { class: 'btn small', onclick: () => doSketch('edit') }, '✎ Reprendre le croquis') : null)),
      h('p', { class: 'hint' }, this.pinWhere(pp, pin)));
    const apply = () => { pin.title = title.value; pin.category = cat.value; pin.text = text.value; pin.attachments = att; pin.photoInfo = info; pin.sketchBlobId = sketchId; };
    const r = await modal({
      title: `Indice ${pin.num}` + (pp ? '' : ' · maquette 3D'), body, actions: [
        { label: 'Supprimer', class: 'danger', value: 'delete' },
        { label: 'Envoyer au rapport', class: 'bleu', value: 'report' },
        { label: 'Enregistrer', class: 'primary', value: 'ok' }]
    });
    if (r === 'delete') {
      this.commit();
      if (pp) pp.pins = pp.pins.filter(x => x.id !== pin.id); else this.p.pins3d = this.p.pins3d.filter(x => x.id !== pin.id);
      this.changed(); return;
    }
    this.commit(); apply(); this.changed();
    if (r === 'report') await this.pinToReport(pp, pin);
  }

  async pinToReport(pp, pin) {
    const where = pp ? `point de vue ${pp.name}` : 'maquette 3D';
    const base = `${pin.title} (${catById(pin.category).label.split(' (')[0].toLowerCase()}) – ${where}, indice n° ${pin.num}`;
    const figs = [];
    if (pp) {
      this.pano.lookAt(pin.lon, pin.lat);
      const prevFov = this.pano.camera.fov; this.pano.camera.fov = 70; this.pano.camera.updateProjectionMatrix();
      const shot = this.pano.snapshot({ pins: true });
      this.pano.camera.fov = prevFov; this.pano.camera.updateProjectionMatrix();
      figs.push(await this.addFigure(dataURLtoBlob(shot), 'Vue 360° : ' + base, '360', { ppId: pp.id, pinId: pin.id, text: pin.text }));
    } else {
      const wasActive = this.v3.active; this.v3.setActive(true);
      if (this.v3.dirty) this.v3.rebuild();
      const saved = this.v3.getView(); this.v3.focusPin(pin);
      const shot = this.v3.snapshot();
      this.v3.setView(saved); this.v3.setActive(wasActive);
      figs.push(await this.addFigure(dataURLtoBlob(shot), 'Vue 3D : ' + base, '3d', { pinId: pin.id, text: pin.text }));
    }
    if (pin.sketchBlobId) figs.push(await this.addFigure(null, 'Croquis : ' + base, 'croquis', { ppId: pp?.id, pinId: pin.id }, pin.sketchBlobId));
    for (const [i, a] of (pin.attachments || []).entries()) {
      const c = pin.photoInfo?.[a]?.caption;
      figs.push(await this.addFigure(null, (c ? c + ' – ' : `Photo d'expertise ${i + 1} : `) + base, 'photo', { ppId: pp?.id, pinId: pin.id }, a));
    }
    toast(`${figs.length} figure(s) envoyée(s) au rapport`);
  }

  async addFigure(blob, caption, kind, ref = {}, existingBlobId = null) {
    const blobId = existingBlobId || await putBlob(blob);
    const f = { id: uid('f'), blobId, caption, source: 'Source : auteur', kind, ref, createdAt: new Date().toISOString() };
    this.p.figures.push(f); await this._save(); this.refreshPanel();
    channel.postMessage({ type: 'figure', projectId: this.p.id, figureId: f.id });
    return f;
  }

  async extract() {
    let data, kind, def;
    if (this.view === 'plan') { data = this.plan.snapshot(2); kind = 'plan'; def = 'Plan de situation des locaux'; }
    else if (this.view === '3d') { data = this.v3.snapshot(this.match ? $('#matchOverlay') : null, this.match?.opacity); kind = '3d'; def = 'Restitution 3D de la scène'; }
    else { if (!this.currentPP()?.photoBlobId) return toast('Aucune photo 360° affichée'); data = this.pano.snapshot({ pins: true }); kind = '360'; def = `Vue 360° depuis le point ${this.currentPP().name}`; }
    const caption = h('input', { value: def }), source = h('input', { value: 'Source : auteur' });
    const r = await modal({
      title: 'Extraire vers le rapport', large: false,
      body: h('div', {}, h('img', { src: data, style: { width: '100%', borderRadius: '6px', border: '1px solid var(--line)', marginBottom: '10px' } }),
        h('label', { class: 'field' }, h('span', {}, 'Légende de la figure'), caption),
        h('label', { class: 'field' }, h('span', {}, 'Source'), source),
        h('p', { class: 'hint' }, 'La figure est numérotée automatiquement dans le rapport (Figure 1, 2…) selon sa position.')),
      actions: [{ label: 'Annuler', value: null }, { label: 'Dessiner dessus d\'abord', value: 'sketch' }, { label: 'Ajouter au rapport', class: 'primary', value: 'ok' }]
    });
    if (!r) return;
    let blob = dataURLtoBlob(data);
    if (r === 'sketch') { const b = await openSketch({ title: 'Annoter la figure', background: data }); if (!b) return; blob = b; }
    const f = await this.addFigure(blob, caption.value, kind, { view: kind === '3d' ? this.v3.getView() : null });
    f.source = source.value; this._save();
    toast('Figure ajoutée à la bibliothèque du rapport');
  }

  async sketchOnView() {
    const pp = this.currentPP(); if (!pp?.photoBlobId) return toast('Aucune photo affichée');
    const b = await openSketch({ title: 'Croquis sur la vue ' + pp.name, background: this.pano.snapshot({ pins: true }) });
    if (!b) return;
    const r = await prompt('Légende', [{ key: 'c', label: 'Légende de la figure', value: 'Annotation de la vue 360° ' + pp.name }]);
    await this.addFigure(b, r?.c || 'Croquis', 'croquis', { ppId: pp.id });
    toast('Croquis ajouté à la bibliothèque du rapport');
  }

  // ------------------------------------------------------------------ Panneau
  refreshPanelSoft = debounce(() => this.refreshPanel(), 120);
  async refreshPanel() {
    if (!this.p) return;
    const panel = $('#panel');
    const token = (this._panelToken = (this._panelToken || 0) + 1);
    const frag = document.createDocumentFragment();
    if (this.view === 'pano') frag.append(...this.panoPanel());
    else {
      const o = this.getSel();
      if (o) frag.append(this.propsPanel(o));
      if (this.view === 'plan') frag.append(...this.planPanel());
      else frag.append(...this.panel3d());
    }
    const figs = await this.figuresPanel();
    if (token !== this._panelToken) return; // un rafraîchissement plus récent a eu lieu
    frag.append(figs);
    const scroll = panel.scrollTop;
    panel.replaceChildren(frag);
    panel.scrollTop = scroll;
  }

  num(label, obj, key, { step = 0.01, min, max, unit = '', after, scale = 1 } = {}) {
    const i = h('input', { type: 'number', step, min, max, value: +(obj[key] * scale).toFixed(3) });
    i.addEventListener('change', () => { const v = parseFloat(i.value); if (isNaN(v)) return; this.commit(); obj[key] = v / scale; after?.(v); this.changed(); });
    return h('label', { class: 'field' }, h('span', {}, label + (unit ? ` (${unit})` : '')), i);
  }
  txt(label, obj, key) {
    const i = h('input', { value: obj[key] || '' });
    i.addEventListener('change', () => { this.commit(); obj[key] = i.value; this.changed(); });
    return h('label', { class: 'field' }, h('span', {}, label), i);
  }
  sel_(label, obj, key, options) {
    const s = h('select', {}, options.map(o => h('option', { value: o.v, selected: String(o.v) === String(obj[key]) }, o.label)));
    s.addEventListener('change', () => { this.commit(); obj[key] = isNaN(+s.value) ? s.value : +s.value; this.changed(); });
    return h('label', { class: 'field' }, h('span', {}, label), s);
  }
  color(label, obj, key) {
    const i = h('input', { type: 'color', value: obj[key] || '#888888', style: { height: '32px', padding: '2px' } });
    i.addEventListener('change', () => { this.commit(); obj[key] = i.value; this.changed(); });
    return h('label', { class: 'field' }, h('span', {}, label), i);
  }
  damage(obj) { return this.sel_('État / dommages', obj, 'damage', DAMAGE.map(d => ({ v: d.v, label: d.label }))); }

  propsPanel(o) {
    const s = this.sel.type;
    const sec = h('section', {});
    const del = h('button', { class: 'btn small danger', onclick: () => this.deleteSel() }, 'Supprimer');
    const titles = { wall: 'Mur', room: 'Pièce', opening: o.type === 'door' ? 'Porte' : 'Fenêtre', volume: 'Volume libre', photo: 'Point de vue 360°', label: o.kind === 'dim' ? 'Cote' : 'Étiquette', landmark: 'Repère de calage' };
    sec.append(h('h3', {}, titles[s]));
    if (s === 'wall') {
      const L = dist(o.a, o.b);
      sec.append(this.num('Longueur', { L }, 'L', { unit: 'm', after: (v) => { const k = v / L; o.b = { x: o.a.x + (o.b.x - o.a.x) * k, y: o.a.y + (o.b.y - o.a.y) * k }; } }),
        h('div', { class: 'row2' }, this.num('Épaisseur', o, 'thickness', { unit: 'm' }), this.num('Hauteur', o, 'height', { unit: 'm' })),
        this.damage(o), this.color('Couleur', o, 'color'));
    } else if (s === 'room') {
      sec.append(this.txt('Nom', o, 'name'), h('p', { class: 'hint' }, 'Surface : ' + fmtM2(Math.abs(polygonArea(o.points)))), this.damage(o), this.color('Sol', o, 'floor'));
    } else if (s === 'opening') {
      sec.append(this.sel_('Type', o, 'type', [{ v: 'door', label: 'Porte' }, { v: 'window', label: 'Fenêtre' }]),
        h('div', { class: 'row3' }, this.num('Largeur', o, 'width'), this.num('Hauteur', o, 'height'), this.num('Allège', o, 'sill')),
        o.type === 'door' ? this.sel_('Ouverture', o, 'open', [{ v: 'gauche', label: 'Côté gauche' }, { v: 'droite', label: 'Côté droit' }]) : null,
        this.sel_('État lors du sinistre', o, 'state', [{ v: '', label: 'Non renseigné' }, { v: 'ouvert', label: 'Ouvert' }, { v: 'ferme', label: 'Fermé' }, { v: 'brise', label: 'Bris de vitrage' }, { v: 'force', label: 'Forcé / effraction' }, { v: 'secours', label: 'Ouvert par les secours' }]));
    } else if (s === 'volume') {
      sec.append(this.txt('Nom', o, 'name'),
        this.sel_('Forme', o, 'kind', [{ v: 'box', label: 'Bloc' }, { v: 'cyl', label: 'Cylindre' }]),
        h('div', { class: 'row3' }, this.num('Largeur', o, 'w'), this.num('Profondeur', o, 'd'), this.num('Hauteur', o, 'h')),
        h('div', { class: 'row3' }, this.num('X', o, 'x'), this.num('Y', o, 'y'), this.num('Altitude', o, 'elev')),
        this.num('Rotation', o, 'rot', { step: 1, unit: '°' }),
        h('div', { class: 'row2' }, this.color('Couleur', o, 'color'), this.num('Opacité', o, 'opacity', { step: 0.1, min: 0.1, max: 1 })),
        this.damage(o),
        h('div', { class: 'btns' }, h('button', { class: 'btn small', onclick: () => { this.commit(); const c = { ...JSON.parse(JSON.stringify(o)), id: uid('v'), name: o.name + ' (copie)', x: o.x + 0.3, y: o.y + 0.3 }; this.p.volumes.push(c); this.select('volume', c.id); this.changed(); } }, 'Dupliquer')));
    } else if (s === 'photo') {
      sec.append(this.txt('Nom', o, 'name'),
        h('div', { class: 'row2' }, this.num('Hauteur appareil', o, 'camHeight', { unit: 'm' }), this.num('Orientation', o, 'yaw', { unit: '°', step: 1, scale: 180 / Math.PI })),
        h('div', { class: 'btns' },
          h('button', { class: 'btn small primary', onclick: () => this.openPano(o.id) }, 'Ouvrir en 360°'),
          h('button', { class: 'btn small', onclick: () => this.loadPhoto360(o) }, o.photoBlobId ? 'Remplacer la photo' : 'Associer une photo')),
        h('p', { class: 'hint' }, 'L\'orientation se règle aussi en tirant la flèche rouge sur le plan (Maj = pas de 15°).'));
    } else if (s === 'landmark') {
      sec.append(this.txt('Nom', o, 'name'), h('div', { class: 'row3' }, this.num('X', o, 'x'), this.num('Y', o, 'y'), this.num('Hauteur', o, 'z')),
        h('p', { class: 'hint' }, 'Point remarquable facile à retrouver sur chaque photo 360° (angle de chambranle, pied de poteau, prise, interrupteur…). Il sert à caler les photos entre elles via la maquette.'));
    } else if (s === 'label') {
      if (o.kind === 'dim') sec.append(this.num('Décalage', o, 'offset', { unit: 'm' }), h('p', { class: 'hint' }, 'Longueur : ' + fmtM(dist(o.a, o.b))));
      else sec.append(this.txt('Texte', o, 'text'), h('div', { class: 'row2' }, this.num('Taille', o, 'size', { step: 1 }), this.color('Couleur', o, 'color')));
    }
    sec.append(h('div', { class: 'btns', style: { marginTop: '6px' } }, del));
    return sec;
  }

  planPanel() {
    const p = this.p, s = p.settings, out = [];
    const bg = p.background;
    const bgSec = h('section', {}, h('h3', {}, 'Calque photo / plan'));
    if (!bg) bgSec.append(h('p', { class: 'hint' }, 'Importez un plan scanné, un croquis, une vue aérienne (Géoportail) ou une photo zénithale pour la décalquer.'), h('button', { class: 'btn small', onclick: () => this.importBackground() }, 'Importer une image'));
    else {
      const op = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: bg.opacity });
      op.oninput = () => { bg.opacity = +op.value; this.plan.draw(); }; op.onchange = () => this.save();
      bgSec.append(h('label', { class: 'field' }, h('span', {}, 'Opacité'), op),
        this.num('Rotation', bg, 'rot', { step: 0.5, unit: '°' }),
        h('div', { class: 'btns' },
          h('button', { class: 'btn small primary', onclick: () => { this.plan.setTool('calib'); this.renderToolbar(); } }, 'Caler / mettre à l\'échelle'),
          h('button', { class: 'btn small', onclick: () => { bg.visible = bg.visible === false; this.changed(); } }, bg.visible === false ? 'Afficher' : 'Masquer'),
          h('button', { class: 'btn small danger', onclick: () => { this.commit(); p.background = null; this.plan.loadBg(); this.changed(); } }, 'Retirer')),
        h('p', { class: 'hint' }, 'Outil « Calque photo » : glisser pour déplacer ; Alt + clic sur deux points de distance connue pour l\'échelle.'));
    }
    out.push(bgSec);
    out.push(h('section', {}, h('h3', {}, 'Paramètres'),
      h('div', { class: 'row2' }, this.num('Hauteur murs', s, 'wallHeight', { unit: 'm' }), this.num('Épaisseur murs', s, 'wallThickness', { unit: 'm' })),
      h('div', { class: 'row2' }, this.num('Pas de grille', s, 'grid', { unit: 'm' }), this.num('Hauteur appareil 360', s, 'camHeight', { unit: 'm' })),
      h('label', { style: { display: 'flex', gap: '6px', alignItems: 'center', fontSize: '13px' } },
        h('input', { type: 'checkbox', checked: s.createWallsWithRoom, onchange: e => { s.createWallsWithRoom = e.target.checked; this.save(); } }), 'Créer les murs avec les pièces')));
    out.push(this.legend());
    out.push(this.photoList());
    return out;
  }
  legend() {
    return h('section', {}, h('h3', {}, 'Carte des dégâts'),
      h('div', { class: 'legend' }, DAMAGE.map(d => h('div', {}, h('i', { style: { background: d.color } }), d.label))),
      h('p', { class: 'hint' }, 'Attribuez un état aux pièces, murs et volumes pour visualiser la propagation (du moins au plus endommagé).'));
  }
  photoList() {
    const list = h('div', { class: 'list' });
    for (const pp of this.p.photoPoints) list.append(h('div', { class: 'li' + (this.sel?.id === pp.id ? ' sel' : ''), onclick: () => this.select('photo', pp.id), ondblclick: () => this.openPano(pp.id) },
      h('span', { class: 'n' }, pp.name), h('span', { class: 't' }, pp.photoBlobId ? 'Photo associée' : 'Sans photo'), h('span', { class: 's' }, (pp.pins?.length || 0) + ' ép.')));
    if (!this.p.photoPoints.length) list.append(h('p', { class: 'hint' }, 'Aucun point. Outil « Point 360° » pour en placer (vous pouvez les prévoir avant d\'avoir les photos).'));
    return h('section', {}, h('h3', {}, 'Points de vue 360°'), list);
  }

  panel3d() {
    const o = this.v3.opts, out = [];
    const op = h('input', { type: 'range', min: 0.15, max: 1, step: 0.05, value: o.wallOpacity });
    op.onchange = () => { o.wallOpacity = +op.value; this.v3.rebuild(); };
    const cut = h('input', { type: 'checkbox', checked: !!o.cutHeight, onchange: e => { o.cutHeight = e.target.checked ? 1.1 : null; this.v3.rebuild(); } });
    const pins = h('input', { type: 'checkbox', checked: o.showPins, onchange: e => { o.showPins = e.target.checked; this.v3.rebuild(); } });
    const fov = h('input', { type: 'range', min: 15, max: 100, step: 1, value: this.v3.camera.fov });
    fov.oninput = () => this.v3.setFov(+fov.value);
    out.push(h('section', {}, h('h3', {}, 'Affichage'),
      h('label', { class: 'field' }, h('span', {}, 'Opacité des murs'), op),
      h('label', { style: { display: 'flex', gap: '6px', fontSize: '13px', marginBottom: '6px' } }, cut, 'Murs coupés à 1,10 m (vue en coupe)'),
      h('label', { style: { display: 'flex', gap: '6px', fontSize: '13px', marginBottom: '6px' } }, pins, 'Épingles projetées sur la maquette'),
      h('label', { class: 'field' }, h('span', {}, 'Focale (champ de vision °)'), fov)));
    // calage photo
    const m = this.match;
    const cal = h('section', {}, h('h3', {}, 'Calage photo'));
    if (!m) cal.append(h('p', { class: 'hint' }, 'Comme « Adapter une photo » de SketchUp : la photo est posée devant la maquette ; orientez la caméra et réglez la focale jusqu\'à faire coïncider les arêtes, puis tracez ou ajustez les volumes.'), h('button', { class: 'btn small', onclick: () => this.matchPhoto() }, 'Choisir une photo'));
    else {
      const mo = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: m.opacity });
      mo.oninput = () => { m.opacity = +mo.value; $('#matchOverlay').style.opacity = m.opacity; };
      cal.append(h('label', { class: 'field' }, h('span', {}, 'Transparence de la photo'), mo), h('div', { class: 'btns' }, h('button', { class: 'btn small', onclick: () => this.closeMatch() }, 'Retirer la photo')));
    }
    out.push(cal);
    // vues enregistrées
    const views = h('div', { class: 'list' });
    for (const v of this.p.views || []) views.append(h('div', { class: 'li', onclick: () => { this.v3.setView(v); if (v.photoBlobId) this.matchPhoto(v); else if (this.match) this.closeMatch(); } },
      h('span', { class: 't' }, v.name), v.photoBlobId ? h('span', { class: 'tag' }, 'photo') : null,
      h('button', { class: 'btn ghost small', onclick: (e) => { e.stopPropagation(); this.commit(); this.p.views = this.p.views.filter(x => x !== v); this.changed(); } }, '✕')));
    out.push(h('section', {}, h('h3', {}, 'Vues enregistrées'), views,
      h('div', { class: 'btns', style: { marginTop: '6px' } }, h('button', { class: 'btn small', onclick: async () => {
        const r = await prompt('Enregistrer la vue', [{ key: 'n', label: 'Nom', value: 'Vue ' + ((this.p.views?.length || 0) + 1) }]); if (!r) return;
        this.commit(); (this.p.views ||= []).push({ id: uid('vw'), name: r.n, ...this.v3.getView(), photoBlobId: this.match?.blobId || null, opacity: this.match?.opacity }); this.changed();
      } }, '+ Enregistrer la vue actuelle'))));
    out.push(this.pinsSection(this.p.pins3d.map(pin => ({ pin, pp: null })), 'Indices sur la maquette', 'Outil « Indice sur la maquette » puis clic sur un mur, un sol ou un volume.'));
    out.push(this.legend());
    return out;
  }
  pinsSection(items, title, empty) {
    const list = h('div', { class: 'list' });
    for (const { pin, pp } of items) list.append(h('div', { class: 'li' + (this.selPinId === pin.id ? ' sel' : ''), onclick: () => { this.selPinId = pin.id; if (pp) this.pano.lookAt(pin.lon, pin.lat); else if (this.view === '3d') this.v3.focusPin(pin); this.refreshPanel(); if (!pp) this.v3.rebuild(); }, ondblclick: () => this.editPin(pp, pin) },
      h('span', { class: 'n', style: { background: pinColor(pin) } }, pin.num), h('span', { class: 't' }, pin.title),
      pin.attachments?.length ? h('span', { class: 's', title: 'Photos d\'expertise' }, '📷 ' + pin.attachments.length) : null,
      h('button', { class: 'btn ghost small', title: 'Modifier', onclick: (e) => { e.stopPropagation(); this.editPin(pp, pin); } }, '✎')));
    if (!items.length) list.append(h('p', { class: 'hint' }, empty));
    return h('section', {}, h('h3', {}, title + ' ', h('span', { class: 'tag' }, items.length)), list);
  }

  calagePanel(pp) {
    const res = this.pano.calibResiduals();
    const list = h('div', { class: 'list' });
    for (const c of res) list.append(h('div', { class: 'li' },
      h('span', { class: 'n', style: { background: c.err < 1 ? 'var(--vert)' : c.err < 3 ? 'var(--jaune)' : 'var(--rouge)' } }, c.err.toFixed(1) + '°'),
      h('span', { class: 't' }, c.name ? 'Repère ' + c.name : (c.W.z ? 'Tête de mur' : 'Pied de mur') + ` (${c.W.x.toFixed(2)} ; ${c.W.y.toFixed(2)})`),
      h('button', { class: 'btn ghost small', title: 'Retirer', onclick: () => { this.commit(); pp.calib = pp.calib.filter(x => x.key !== c.key); this.pano.applyCalib(); } }, '✕')));
    const n = res.length;
    const state = n === 0 ? 'Aucun point d\'appui.' : n === 1 ? 'Orientation calée. Ajoutez un 2e point pour la position.' : n === 2 ? 'Orientation et position calées. Un 3e point calcule aussi la hauteur de l\'appareil.' : 'Orientation, position et hauteur calées.';
    const mean = n ? res.reduce((a, c) => a + c.err, 0) / n : 0;
    const lock = h('input', { type: 'checkbox', checked: !!pp.lockHeight, onchange: e => { pp.lockHeight = e.target.checked; this.pano.applyCalib(); } });
    const cands = this.p.walls.length + (this.p.landmarks?.length || 0);
    return h('section', {}, h('h3', {}, 'Calage sur la maquette'),
      cands ? h('p', { class: 'hint' }, 'Glissez un point de la maquette sur le même angle dans la photo : cyan = pied de mur, violet = tête de mur, losange jaune = repère. Le contour cyan doit ensuite épouser les murs de la photo.')
        : h('p', { class: 'hint' }, 'Il faut d\'abord une maquette : relevez la pièce depuis une première photo, tracez les murs sur le plan ou posez des repères.'),
      h('p', {}, h('b', {}, state), n ? h('span', { class: 'hint' }, ` Écart moyen ${mean.toFixed(1)}°.`) : null),
      list,
      h('label', { style: { display: 'flex', gap: '6px', fontSize: '13px', margin: '8px 0' } }, lock, 'Hauteur de l\'appareil mesurée (ne pas la recalculer)'),
      h('div', { class: 'btns' },
        n ? h('button', { class: 'btn small danger', onclick: () => { this.commit(); pp.calib = []; this.changed(); this.pano.buildOverlay(); } }, 'Effacer les points') : null,
        h('button', { class: 'btn small primary', onclick: () => this.setPanoMode('nav') }, 'Terminer')));
  }

  comparePanel(pp) {
    const c = pp.compare;
    const sec = h('section', {}, h('h3', {}, 'Photo comparée'));
    if (!c?.blobId) {
      sec.append(h('p', { class: 'hint' }, 'Deuxième photo 360° prise au même endroit (avant / après déblaiement, jour / nuit, autre date…) à superposer en fondu.'),
        h('button', { class: 'btn small', onclick: () => this.loadCompare(pp) }, 'Ajouter une photo à comparer'));
      return sec;
    }
    const mix = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: c.mix ?? 0.5 });
    mix.oninput = () => { c.mix = +mix.value; this.pano.applyCompare(); };
    mix.onchange = () => this.save();
    const off = h('input', { type: 'range', min: -180, max: 180, step: 0.25, value: c.offset || 0 });
    const offV = h('b', {}, (c.offset || 0).toFixed(1) + '°');
    off.oninput = () => { c.offset = +off.value; offV.textContent = c.offset.toFixed(1) + '°'; this.pano.applyCompare(); };
    off.onchange = () => this.save();
    sec.append(this.txtLive('Libellé', c, 'label'),
      h('label', { class: 'field' }, h('span', {}, 'Fondu : ' + (pp.name) + ' ↔ ' + (c.label || 'comparée')), mix),
      h('label', { class: 'field' }, h('span', {}, 'Alignement horizontal : '), off, offV),
      h('p', { class: 'hint' }, 'Mettez le fondu à mi-course et faites glisser l\'alignement jusqu\'à ce que les arêtes des deux photos se superposent.'),
      h('div', { class: 'btns' },
        h('button', { class: 'btn small', onclick: () => { c.mix = (c.mix ?? 0) > 0.5 ? 0 : 1; this.pano.applyCompare(); this.refreshPanel(); } }, 'Basculer'),
        h('button', { class: 'btn small', onclick: () => this.loadCompare(pp) }, 'Remplacer'),
        h('button', { class: 'btn small danger', onclick: () => { this.commit(); pp.compare = null; this.pano.applyCompare(); this.changed(); } }, 'Retirer')));
    return sec;
  }
  async loadCompare(pp) {
    const f = await pickFile('image/*'); if (!f) return;
    toast('Import de la photo…');
    const blob = await downscaleImage(f, 8192, 0.9);
    this.commit();
    pp.compare = { blobId: await putBlob(blob), label: pp.compare?.label || 'Après déblaiement', mix: 0.5, offset: pp.compare?.offset || 0 };
    this.changed(); await this.pano.loadCompare();
  }

  panoPanel() {
    const out = [], pp = this.currentPP();
    const sel = h('select', {}, this.p.photoPoints.map(x => h('option', { value: x.id, selected: x.id === this.ppId }, `${x.name}${x.photoBlobId ? '' : ' (sans photo)'}`)));
    sel.onchange = () => this.openPano(sel.value);
    const s = h('section', {}, h('h3', {}, 'Point de vue'), this.p.photoPoints.length ? h('label', { class: 'field' }, h('span', {}, 'Point affiché'), sel) : h('p', { class: 'hint' }, 'Aucun point de vue.'));
    if (pp) {
      const yaw = h('input', { type: 'range', min: -180, max: 180, step: 0.5, value: (pp.yaw * 180 / Math.PI).toFixed(1) });
      const yawV = h('b', {}, (pp.yaw * 180 / Math.PI).toFixed(1) + '°');
      yaw.onpointerdown = () => this.commit();
      yaw.oninput = () => { pp.yaw = +yaw.value * Math.PI / 180; yawV.textContent = (+yaw.value).toFixed(1) + '°'; this.pano.buildOverlay(); this.plan.draw(); this.v3.dirty = true; };
      yaw.onchange = () => this.save();
      const ch = h('input', { type: 'number', step: 0.01, value: pp.camHeight });
      ch.onchange = () => { this.commit(); pp.camHeight = parseFloat(ch.value) || 1.6; this.pano.buildOverlay(); this.changed(); };
      const model = h('input', { type: 'checkbox', checked: this.pano.showModel, onchange: e => { this.pano.showModel = e.target.checked; this.pano.buildOverlay(); } });
      const nCal = pp.calib?.length || 0;
      s.append(this.txtLive('Nom', pp, 'name'),
        h('label', { class: 'field' }, h('span', {}, 'Hauteur de l\'appareil (m)'), ch),
        h('label', { class: 'field' }, h('span', {}, 'Orientation sur le plan : '), yaw, yawV),
        h('label', { style: { display: 'flex', gap: '6px', fontSize: '13px', marginBottom: '8px' } }, model, 'Superposer la maquette'),
        this.pano.mode !== 'calage' ? h('p', { class: 'hint' }, nCal ? `Photo calée sur ${nCal} point(s) d'appui. ` : 'Photo non calée. ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); this.setPanoMode('calage'); } }, nCal ? 'Reprendre le calage' : 'Caler sur la maquette')) : '',
        h('div', { class: 'btns' }, h('button', { class: 'btn small', onclick: () => this.loadPhoto360(pp) }, pp.photoBlobId ? 'Remplacer la photo' : 'Associer une photo'),
          h('button', { class: 'btn small', onclick: () => { this.select('photo', pp.id); this.setView('plan'); } }, 'Voir sur le plan')),
        h('p', { class: 'hint' }, 'Mesurez la hauteur de l\'objectif au sol lors de la prise de vue : elle sert d\'échelle au relevé.'));
    }
    out.push(s);
    if (this.pano.mode === 'calage' && pp?.photoBlobId) out.push(this.calagePanel(pp));
    if (this.pano.mode === 'releve' && pp) {
      const st = this.pano.releveStats(), rl = this.pano.releve;
      const sec = h('section', {}, h('h3', {}, 'Relevé de la pièce'),
        h('p', { class: 'hint' }, '1. Cliquez chaque angle au pied des murs, dans l\'ordre, en tournant autour de vous. 2. Mesurez la hauteur sous plafond. 3. Validez : la pièce et ses murs sont créés sur le plan, à l\'emplacement du point de vue.'),
        h('p', {}, h('b', {}, `${rl?.pts.length || 0} angle(s) relevé(s)`)));
      if (st) {
        sec.append(h('p', { class: 'hint' }, `Surface ≈ ${fmtM2(st.area)} · périmètre ≈ ${fmtM(st.per)}`), h('div', { class: 'hint' }, 'Murs : ' + st.edges.map(e => e.toFixed(2)).join(' / ') + ' m'));
        const ceil = h('input', { type: 'number', step: 0.01, value: rl.ceil ? rl.ceil.toFixed(2) : '' , placeholder: 'ex. 2.50' });
        ceil.onchange = () => { rl.ceil = parseFloat(ceil.value) || null; this.pano.buildOverlay(); };
        sec.append(h('label', { style: { display: 'flex', gap: '6px', fontSize: '13px', margin: '8px 0' } },
          h('input', { type: 'checkbox', checked: rl.ortho, onchange: e => { rl.ortho = e.target.checked; this.pano.updateReleve(); } }), 'Forcer les angles droits'),
          h('label', { class: 'field' }, h('span', {}, 'Hauteur sous plafond (m)'), ceil),
          h('div', { class: 'btns' },
            h('button', { class: 'btn small', onclick: () => { rl.ceilMode = true; this.hint('Cliquez un angle entre un mur et le plafond.'); } }, 'Mesurer sur la photo'),
            h('button', { class: 'btn small', onclick: () => { rl.pts.pop(); this.pano.updateReleve(); } }, 'Retirer le dernier point'),
            h('button', { class: 'btn small primary', onclick: () => this.validateReleve() }, 'Créer la pièce')));
      } else if (rl?.pts.length) sec.append(h('button', { class: 'btn small', onclick: () => { rl.pts.pop(); this.pano.updateReleve(); } }, 'Retirer le dernier point'));
      out.push(sec);
    }
    // indices
    if (pp) {
      out.push(this.pinsSection(pp.pins.map(pin => ({ pin, pp })), 'Indices de cette photo', 'Outil « Épingler » puis clic dans la photo.'));
      if (this.p.pins3d.length) out.push(this.pinsSection(this.p.pins3d.map(pin => ({ pin, pp: null })), 'Indices de la maquette', ''));
      if (pp.photoBlobId) out.push(this.comparePanel(pp));
    }
    return out;
  }
  txtLive(label, obj, key) { const i = h('input', { value: obj[key] || '' }); i.onchange = () => { this.commit(); obj[key] = i.value; this.changed(); }; return h('label', { class: 'field' }, h('span', {}, label), i); }

  validateReleve() {
    const pts = this.pano.releveToPlan(); if (pts.length < 3) return;
    const H = this.pano.releve.ceil || this.p.settings.wallHeight;
    this.commit();
    const room = { id: uid('r'), name: 'Pièce relevée ' + this.currentPP().name, points: pts, damage: 0, floor: '#D8CBB5', fromPano: this.ppId };
    this.p.rooms.push(room);
    pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; this.p.walls.push({ id: uid('w'), a: { ...a }, b: { ...b }, thickness: this.p.settings.wallThickness, height: +H.toFixed(2), damage: 0, color: '#F2EFE9' }); });
    this.pano.showModel = true;
    this.setPanoMode('nav'); this.changed();
    toast('Pièce créée sur le plan et en 3D. Les murs sont superposés à la photo pour contrôle.');
  }

  async figuresPanel() {
    const list = h('div', { class: 'list' });
    for (const f of [...this.p.figures].reverse()) {
      const u = await blobURL(f.blobId);
      list.append(h('div', { class: 'li', title: f.caption, onclick: () => this.editFigure(f) }, h('img', { src: u, alt: '' }), h('span', { class: 't' }, f.caption)));
    }
    if (!this.p.figures.length) list.append(h('p', { class: 'hint' }, 'Utilisez « Extraire vers le rapport » pour capturer une vue (plan, 3D, 360°). Les figures apparaissent ici et dans la fenêtre du rapport.'));
    return h('section', {}, h('h3', {}, 'Figures pour le rapport ', h('span', { class: 'tag' }, this.p.figures.length)), list,
      h('div', { class: 'btns', style: { marginTop: '8px' } }, h('button', { class: 'btn small', onclick: async () => {
        const b = await openSketch({ title: 'Schéma libre' }); if (!b) return;
        const r = await prompt('Légende', [{ key: 'c', label: 'Légende de la figure', value: 'Schéma de principe' }]);
        this.addFigure(b, r?.c || 'Schéma', 'croquis');
      } }, '✎ Schéma libre'), h('button', { class: 'btn small primary', onclick: () => this.openReport() }, 'Ouvrir le rapport ↗')));
  }
  async editFigure(f) {
    const cap = h('textarea', { rows: 2 }, f.caption), src = h('input', { value: f.source || '' });
    const r = await modal({ title: 'Figure', body: h('div', {}, h('img', { src: await blobURL(f.blobId), style: { width: '100%', borderRadius: '6px', marginBottom: '10px' } }), h('label', { class: 'field' }, h('span', {}, 'Légende'), cap), h('label', { class: 'field' }, h('span', {}, 'Source'), src)),
      actions: [{ label: 'Supprimer', class: 'danger', value: 'del' }, { label: 'Annuler', value: null }, { label: 'Enregistrer', class: 'primary', value: 'ok' }] });
    if (r === 'del') { this.p.figures = this.p.figures.filter(x => x !== f); }
    else if (r === 'ok') { f.caption = cap.value; f.source = src.value; }
    else return;
    await this._save(); this.refreshPanel();
    channel.postMessage({ type: 'figure', projectId: this.p.id });
  }
}

function safeName(s) { return (s || 'affaire').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60); }

const app = new App();
window.rcci = app;
app.start();
