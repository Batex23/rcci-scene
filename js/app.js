import { uid, putBlob, blobURL, downscaleImage, dataURLtoBlob, channel } from './db.js';
import { newProject, listProjects, saveProject, loadProject, deleteProject, exportProject, importProject, migrate, nextPinNum, allPins, DAMAGE, PIN_CATS, catById, dist, fmtM, fmtM2, polygonArea } from './model.js';
import { auth, CONFIG } from './backend.js';
import { track, saveVersion, listVersions, mergeProjects, colLabel } from './history.js';
import { readRcci } from './model.js';
import { anchorErrors, apply as hApply } from './geom.js';
import { h, toast, modal, prompt, confirmBox, pickFile, download, debounce } from './ui.js';
import { Plan2D } from './plan2d.js';
import { View3D, pinColor } from './view3d.js';
import { Pano } from './pano.js';
import { openSketch } from './sketch.js';
import { PhotosView } from './photos.js';
import { calibratePhoto } from './photocal.js';
import { worldToLonLat } from './pano.js';
import { syncDims, scaleParts, legacyParts, bbox } from './mesh.js';
import { demoProject, buildDemoMedia } from './demo.js';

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
  rect: '<rect x="4" y="6" width="16" height="12"/><path d="M4 6l3-2M20 6l-3-2" opacity=".0"/>',
  layer: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  push: '<rect x="5" y="12" width="14" height="8"/><path d="M12 3v7M9 6l3-3 3 3"/>',
  line: '<path d="M4 20L20 4"/><circle cx="4" cy="20" r="1.6"/><circle cx="20" cy="4" r="1.6"/>',
  arc: '<path d="M4 18C4 9 20 9 20 18"/><circle cx="4" cy="18" r="1.6"/><circle cx="20" cy="18" r="1.6"/>',
  circle: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="1.2"/>',
  erase: '<path d="M8 20h12M5 15l8-8 6 6-6 6H9z"/><path d="M9 11l6 6"/>',
  divide: '<path d="M3 12h18"/><circle cx="9" cy="12" r="1.8"/><circle cx="15" cy="12" r="1.8"/><path d="M3 9v6M21 9v6"/>',
  prism: '<path d="M4 18h16L12 5z"/><path d="M12 5v13"/>',
  exit: '<path d="M14 4h5v16h-5"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
  objet: '<path d="M4 18l8 3 8-3V9l-8-3-8 3z"/><path d="M4 9l8 3 8-3M12 12v9"/><circle cx="19" cy="4" r="2"/>',
};

class App {
  constructor() {
    this.p = null; this.sel = null; this.view = 'plan'; this.ppId = null; this.selPinId = null;
    this.undoStack = []; this.redoStack = [];
    this.plan = new Plan2D($('#planCanvas'), this);
    this.v3 = new View3D($('#threeHost'), this);
    this.pano = new Pano($('#panoHost'), $('#panoPins'), this);
    this.photosView = new PhotosView($('#view-photos'), this);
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
    this.activeLayerId = p.layers.at(-1)?.id || null;
    this._savedState = JSON.stringify(p); this.lastVersionAt = Date.now();
    await this.plan.loadLayers();
    this.setView('plan');
    setTimeout(() => this.plan.fit(), 30);
    this.v3.dirty = true;
    $('#btnTour').classList.toggle('hidden', !p.demo);
  }
  // ------------------------------------------------------------------ Affaire de démonstration + visite guidée
  async createDemo() {
    const p = demoProject(); await saveProject(p); await this.open(p);
    const ov = h('div', { class: 'demo-wait' }, h('div', {}, h('b', {}, 'Préparation de l\'affaire de démonstration'), h('span', {}, 'Génération des photos 360° de synthèse…')));
    document.body.append(ov);
    try { await buildDemoMedia(this, (t) => { ov.querySelector('span').textContent = t; }); }
    catch (e) { console.error(e); toast('Une partie des images de démonstration n\'a pas pu être générée.'); }
    ov.remove();
    await this.plan.loadLayers(); this.v3.dirty = true; this.plan.fit(); this.refreshPanel();
    this.demoTour();
  }
  demoTour() {
    const p = this.p, vol = (n) => p.volumes.find(v => v.name.startsWith(n)), ppn = (n) => p.photoPoints.find(x => x.name === n);
    const pinT = (t) => [...p.photoPoints.flatMap(pp => pp.pins.map(pin => ({ pp, pin }))), ...p.pins3d.map(pin => ({ pp: null, pin }))].find(x => x.pin.title.startsWith(t));
    const go3d = () => { this.setView('3d'); if (this.v3.dirty) this.v3.rebuild(); };
    const steps = [
      ['Plan 2D et carte des dégâts', 'Murs, pièces, ouvertures, cotes et étiquettes. Les couleurs des pièces suivent les niveaux de dégâts. Le plan cadastral est un calque (onglet Calques). Outil Murs : clic, Maj pour bloquer l\'axe, longueur tapée au clavier.', () => { this.setView('plan'); this.plan.fit(); }],
      ['Maquette 3D', 'Générée automatiquement à partir du plan. Molette enfoncée = tourner, Maj + molette = se déplacer, molette = zoom.', () => { go3d(); this.v3.frame(); }],
      ['Objet composé : le véhicule', 'Double-clic sur un objet pour l\'isoler (comme un groupe SketchUp) : caisse, habitacle et 4 roues sont des pièces modifiables.', () => { go3d(); const v = vol('Véhicule'); this.v3.enterGroup(v.id); this.v3.focusVolume(v); }],
      ['Modéliser avec la palette du bas', 'Rectangle (R) : cliquez au sol, tapez « 1,2;0,6 » puis Entrée, puis Pousser/tirer (P) et tapez la hauteur. Flèches → ← ↑ : bloquer l\'axe X, Y ou Z (ou le plan du rectangle).', () => { go3d(); if (this.v3.edit) this.v3.exitGroup(); this.v3.camera.position.set(-1, 6, 12); this.v3.controls.target.set(-2, 0, 4); this.v3.mod.setTool('rect'); this.renderToolbar(); }],
      ['Photo 360° et indices', 'Indices épinglés dans la photo (P1, séjour). Clic sur une pastille = ses photos d\'expertise ; double-clic sur un indice de la maquette = la 360° la plus proche.', () => { const x = pinT('Indice en V'); this.openPano(x.pp.id, x.pin.id); }],
      ['Avant / après sinistre', 'Le point P1 possède une photo « avant sinistre » : faites glisser le curseur « Comparer » dans le panneau de droite.', () => { const pp = ppn('P1'); pp.compare.mix = 0.5; this.openPano(pp.id); setTimeout(() => this.pano.applyCompare(), 600); }],
      ['Modéliser par-dessus la photo', 'Tous les outils de la palette fonctionnent sur la photo 360° : la caméra est placée au point de prise de vue. « Retour à la photo » pour revenir.', async () => { const pp = ppn('P1'); await this.openPano(pp.id); setTimeout(() => this.startPhotoModel('select'), 700); }],
      ['Ajuster un objet sur la photo', 'Double-clic sur les arêtes d\'un objet dans la vue 360° : poignées de sommets, d\'arêtes, de hauteur et de position.', async () => { const pp = ppn('P1'); await this.openPano(pp.id); setTimeout(() => { const v = vol('Canapé'), ll = worldToLonLat(pp, { x: v.x, y: v.y, z: 0.5 }); this.pano.lookAt(ll.lon, ll.lat); this.enterPanoObject(v.id); }, 700); }],
      ['Photos d\'expertise d\'un indice', 'Visionneuse avec légendes, annotation et envoi au rapport.', () => { const x = pinT('Multiprise'); this.pinViewer(x.pp, x.pin); }],
      ['Onglet Photos', 'Toutes les photos de l\'affaire avec commentaire et localisation. « IMG_0425 » n\'est pas localisée : à placer sur le plan.', () => this.setView('photos')],
      ['Photo calée sur la maquette', 'La photo « IMG_0412 » est calée : la vue 3D reprend exactement son point de vue.', () => { const ph = p.photos.find(x => x.cam); if (ph) this.viewPhotoIn3D(ph); }],
      ['Historique et travail à plusieurs', 'Journal des modifications, versions, fusion d\'un fichier .rcci envoyé par un collègue.', () => this.showHistory()],
      ['Rapport', 'Rapport NFPA 921 pré-rédigé dans une fenêtre séparée : figures numérotées, renvois, bibliographie, impression PDF.', () => this.openReport()],
    ];
    const list = h('ol', { class: 'tour' }, steps.map(([t, d, fn], i) => h('li', {}, h('div', {}, h('b', {}, t), h('p', {}, d)),
      h('button', { class: 'btn small primary', onclick: async () => { document.querySelector('.modal-back')?.remove(); await fn(); toast(`${i + 1}. ${t}`, 2500); } }, 'Montrer'))));
    modal({ title: 'Visite guidée de la démonstration', large: true, body: h('div', {}, h('p', { class: 'hint' }, 'Affaire entièrement fictive ; les photos sont des images de synthèse générées à partir de la maquette. Cliquez « Montrer » pour aller à chaque fonction. Le bouton « Visite guidée » en haut rouvre cette liste.'), list), actions: [{ label: 'Fermer', class: 'primary', value: null }] });
  }
  async _save() {
    if (!this.p) return;
    $('#saveState').textContent = 'Enregistrement…';
    try { track(this._savedState ? JSON.parse(this._savedState) : null, this.p); } catch (e) { console.warn(e); }
    this.p.sync = { ...(this.p.sync || {}), lastBy: auth.user().name || '' };
    this._savedState = JSON.stringify(this.p);
    await saveProject(this.p);
    if (Date.now() - this.lastVersionAt > 20 * 60e3) { this.lastVersionAt = Date.now(); saveVersion(this.p, 'Sauvegarde automatique'); }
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
    $('#btnDemo').onclick = () => this.createDemo();
    $('#btnTour').onclick = () => this.demoTour();
    $('#btnImport').onclick = async () => {
      const f = await pickFile('.rcci,.zip'); if (!f) return;
      try { const p = await importProject(f); toast('Affaire importée'); this.open(p); } catch (e) { console.error(e); toast('Fichier illisible'); }
    };
    $('#projName').addEventListener('change', e => { this.p.name = e.target.value || 'Sans titre'; document.title = this.p.name + ' – RCCI Scène'; this.save(); });
    $('#btnExport').onclick = async () => { toast('Préparation de l\'export…'); download(await exportProject(this.p), safeName(this.p.name) + '.rcci'); };
    $('#btnReport').onclick = () => this.openReport();
    $('#btnMeta').onclick = () => this.editMeta();
    $('#btnHist').onclick = () => this.showHistory();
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

  // ------------------------------------------------------------------ Historique et travail à plusieurs
  async showHistory(tab = 'journal') {
    await this._save();
    const p = this.p;
    const body = h('div', { class: 'hist' });
    const tabs = h('div', { class: 'tabs2' });
    const pane = h('div', { class: 'hist-pane' });
    const verbs = { add: 'a ajouté', mod: 'a modifié', del: 'a supprimé', merge: 'a fusionné', restore: 'a restauré' };
    const render = async (t) => {
      tab = t;
      tabs.innerHTML = '';
      [['journal', 'Journal'], ['versions', 'Versions'], ['collab', 'Travail à plusieurs']].forEach(([k, l]) => tabs.append(h('button', { class: k === tab ? 'on' : '', onclick: () => render(k) }, l)));
      pane.innerHTML = '';
      if (t === 'journal') {
        const authors = [...new Set((p.journal || []).map(e => e.by))];
        const filt = h('select', {}, h('option', { value: '' }, 'Tous les enquêteurs'), authors.map(a => h('option', { value: a }, a)));
        const list = h('div', { class: 'journal' });
        const fill = () => {
          list.innerHTML = '';
          let day = '';
          const items = [...(p.journal || [])].reverse().filter(e => !filt.value || e.by === filt.value).slice(0, 400);
          if (!items.length) list.append(h('p', { class: 'hint' }, 'Aucune modification enregistrée pour l\'instant.'));
          for (const e of items) {
            const d = new Date(e.at), dl = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
            if (dl !== day) { day = dl; list.append(h('div', { class: 'j-day' }, dl)); }
            list.append(h('div', { class: 'j-row ' + e.action }, h('span', { class: 'j-t' }, d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })), h('span', { class: 'j-by' }, e.by),
              h('span', {}, `${verbs[e.action] || e.action} ${e.action === 'merge' ? '' : colLabel(e.col).toLowerCase()} `, e.label ? h('b', {}, e.label) : null)));
          }
        };
        filt.onchange = fill; fill();
        pane.append(h('div', { class: 'row2', style: { marginBottom: '8px' } }, h('label', { class: 'field' }, h('span', {}, 'Filtrer'), filt), h('p', { class: 'hint', style: { alignSelf: 'end' } }, `${(p.journal || []).length} entrée(s). Le journal voyage avec le fichier .rcci.`)), list);
      } else if (t === 'versions') {
        const vs = await listVersions(p.id);
        const list = h('div', { class: 'list' });
        if (!vs.length) list.append(h('p', { class: 'hint' }, 'Aucune version enregistrée. Une version est créée automatiquement toutes les 20 minutes de travail, avant chaque fusion et avant chaque restauration.'));
        for (const v of vs) list.append(h('div', { class: 'li' },
          h('span', { class: 't' }, h('b', {}, new Date(v.at).toLocaleString('fr-FR')), ' · ', v.reason, h('br'), h('span', { class: 's' }, `${v.by} · ${v.data.walls.length} murs, ${v.data.volumes.length} volumes, ${(v.data.photoPoints || []).reduce((n, x) => n + (x.pins?.length || 0), 0) + (v.data.pins3d?.length || 0)} indices`)),
          h('button', { class: 'btn small', onclick: async () => {
            if (!(await confirmBox('Restaurer la version', `Revenir à l'état du ${new Date(v.at).toLocaleString('fr-FR')} ? L'état actuel est conservé comme version.`, 'Restaurer'))) return;
            await saveVersion(p, 'Avant restauration');
            const data = JSON.parse(JSON.stringify(v.data));
            data.journal = [...(p.journal || []), { at: new Date().toISOString(), by: auth.user().name || 'Enquêteur', action: 'restore', col: 'projet', id: v.id, label: 'version du ' + new Date(v.at).toLocaleString('fr-FR') }];
            this.commit(); this.p = migrate(data); this._savedState = JSON.stringify(this.p);
            document.querySelector('.modal-back')?.remove();
            await this.plan.loadLayers(); this.changed(); toast('Version restaurée');
          } }, 'Restaurer')));
        pane.append(h('div', { class: 'btns', style: { marginBottom: '10px' } }, h('button', { class: 'btn small primary', onclick: async () => {
          const r = await prompt('Nouvelle version', [{ key: 'n', label: 'Nom de la version', value: 'Fin des constatations' }]); if (!r) return;
          await saveVersion(p, r.n || 'Version'); toast('Version enregistrée'); render('versions');
        } }, '+ Enregistrer une version maintenant')), list);
      } else {
        const authors = new Map();
        for (const e of p.journal || []) { const a = authors.get(e.by) || { n: 0, last: e.at }; a.n++; a.last = e.at; authors.set(e.by, a); }
        pane.append(
          h('p', {}, 'Plusieurs enquêteurs peuvent travailler sur la même affaire : chacun l\'enrichit sur son poste, l\'exporte en .rcci, et un collègue fusionne ce fichier dans sa propre copie. Chaque objet garde l\'auteur et l\'heure de sa dernière modification : en cas de conflit, la modification la plus récente l\'emporte, et une version est enregistrée avant chaque fusion.'),
          h('div', { class: 'btns', style: { margin: '10px 0 14px' } },
            h('button', { class: 'btn primary', onclick: () => { document.querySelector('.modal-back')?.remove(); this.mergeFile(); } }, '⇄ Fusionner le travail d\'un collègue (.rcci)'),
            h('button', { class: 'btn', onclick: async () => { download(await exportProject(p), safeName(p.name) + '_' + safeName(auth.user().name || 'enqueteur') + '.rcci'); } }, '⤓ Exporter ma version pour un collègue')),
          h('h4', { style: { margin: '6px 0' } }, 'Enquêteurs ayant travaillé sur l\'affaire'),
          h('div', { class: 'list' }, [...authors].map(([n, a]) => h('div', { class: 'li' }, h('span', { class: 'prof-av sm' }, (n || '?').slice(0, 1).toUpperCase()), h('span', { class: 't' }, n), h('span', { class: 's' }, `${a.n} modif. · dernière le ${new Date(a.last).toLocaleDateString('fr-FR')}`)))),
          h('p', { class: 'hint', style: { marginTop: '12px' } }, 'Le travail simultané en temps réel (chacun voit les modifications des autres en direct) arrivera avec la plateforme commune du SDIS : l\'affaire est déjà structurée pour ça.'));
      }
    };
    body.append(tabs, pane);
    await render(tab);
    modal({ title: 'Historique de l\'affaire', body, large: true });
  }
  async mergeFile() {
    const f = await pickFile('.rcci,.zip'); if (!f) return;
    let remote;
    try { remote = (await readRcci(f)).p; } catch (e) { console.error(e); toast('Fichier illisible'); return; }
    if (remote.id !== this.p.id && !(await confirmBox('Affaire différente', `Ce fichier concerne « ${remote.name} », pas « ${this.p.name} ». Fusionner quand même ses éléments dans l'affaire ouverte ?`, 'Fusionner'))) return;
    await this._save();
    await saveVersion(this.p, 'Avant fusion de « ' + (remote.sync?.lastBy || remote.owner?.name || f.name) + ' »');
    this.commit();
    const { project, added, updated } = mergeProjects(this.p, remote);
    project.id = this.p.id; project.name = this.p.name;
    this.p = migrate(project); this._savedState = JSON.stringify(this.p);
    await this.plan.loadLayers();
    this.changed();
    toast(`Fusion terminée : ${added} élément(s) ajouté(s), ${updated} mis à jour.`, 4500);
  }

  // ------------------------------------------------------------------ Indices : clic = fiche, double-clic = photo 360°
  pinClick(pp, pin) {
    clearTimeout(this._pinT);
    if (this._pinLast === pin.id && Date.now() - this._pinAt < 350) { this._pinLast = null; this.open360ForPin(pp, pin); return; }
    this._pinLast = pin.id; this._pinAt = Date.now();
    this._pinT = setTimeout(() => { this._pinLast = null; this.openPin(pp, pin); }, 320);
  }
  // point 360° le plus pertinent pour voir un endroit de la maquette
  bestPointFor(W) {
    let best = null;
    for (const pp of this.p.photoPoints) {
      if (!pp.photoBlobId) continue;
      const d = Math.hypot(pp.x - W.x, pp.y - W.y) * (pp.calib?.length ? 0.8 : 1);
      if (!best || d < best.d) best = { pp, d };
    }
    return best?.pp || null;
  }
  async open360ForPin(pp, pin) {
    if (pp) return this.openPano(pp.id, pin.id);
    const target = this.bestPointFor(pin.pos);
    if (!target) { toast('Aucune photo 360° dans l\'affaire : la fiche de l\'indice s\'ouvre.'); return this.openPin(null, pin); }
    this.selPinId = pin.id;
    await this.openPano(target.id);
    const ll = worldToLonLat(target, pin.pos); this.pano.lookAt(ll.lon, ll.lat);
  }

  // ------------------------------------------------------------------ Photos
  async openPhotoItem(it) {
    if (!it) return;
    if (it.kind === '360') return this.openPano(it.pp.id);
    if (it.kind === 'expertise') return this.open360ForPin(it.pp, it.pin);
    const ph = it.ph; if (!ph) return;
    if (ph.is360 && !ph.cam) return this.photoToPoint(ph);
    let W = null;
    if (ph.cam) { const [x, y, z, w] = ph.cam.quat; const fx = -(2 * (x * z + w * y)), fy = -2 * (y * z - w * x), fz = -(1 - 2 * (x * x + y * y)); W = { x: ph.cam.pos[0] + fx * 2.5, y: ph.cam.pos[2] + fz * 2.5, z: Math.max(0, ph.cam.pos[1] + fy * 2.5) }; }
    else if (ph.x != null) W = { x: ph.x + Math.cos(ph.yaw || 0) * 2, y: ph.y + Math.sin(ph.yaw || 0) * 2, z: 1 };
    const target = W && this.bestPointFor(W);
    if (target) { await this.openPano(target.id); const ll = worldToLonLat(target, W); this.pano.lookAt(ll.lon, ll.lat); toast(`Vue 360° ${target.name}, tournée vers la photo « ${ph.name} ».`); return; }
    if (ph.cam) return this.viewPhotoIn3D(ph);
    this.openGallery([ph.annot?.blobId || ph.blobId], { [ph.annot?.blobId || ph.blobId]: { caption: ph.caption, name: ph.name, date: ph.date } }, 0, ph.name);
    if (ph.x == null) toast('Localisez la photo sur le plan (onglet Photos) pour l\'ouvrir dans la vue 360° la plus proche.', 4500);
  }
  async annotatePhoto(it) {
    const holder = it.kind === 'expertise' ? it.info : it.ph;
    const orig = it.origId || it.ph?.blobId;
    const prev = holder.annot;
    const camera = it.ph?.cam ? it.ph.cam : null;
    const res = await openSketch({ title: 'Annoter – ' + (it.name || holder.name || 'photo'), background: await blobURL(orig), shapes: prev?.shapes || [], camera });
    if (!res) return;
    this.commit();
    holder.annot = { blobId: await putBlob(res.blob), shapes: res.shapes };
    this.changed(); if (this.view === 'photos') this.photosView.render();
    toast('Annotation enregistrée (la photo d\'origine est conservée).');
  }
  locatePhoto(ph) { this.locPhotoId = ph.id; this.setView('plan'); this.plan.setTool('photoloc'); this.renderToolbar(); }
  async calibratePhotoItem(ph) {
    if (!this.p.walls.length && !this.p.volumes.length && !this.p.landmarks.length) return toast('Il faut d\'abord une maquette (murs, objets ou repères) pour caler la photo.');
    const was = this.view; if (was !== '3d') { this.setView('3d'); await new Promise(r => setTimeout(r, 300)); }
    this.commit();
    const ok = await calibratePhoto(this, ph);
    if (ok) { this.changed(); this.viewPhotoIn3D(ph); } else { this.dropCommit(); if (was === 'photos') this.setView('photos'); }
  }
  async viewPhotoIn3D(ph) {
    if (this.view !== '3d') this.setView('3d');
    this.v3.setViewFromCam(ph.cam);
    await this.matchPhoto({ photoBlobId: ph.annot?.blobId || ph.blobId, opacity: 0.6 });
    this.hint(`Vue depuis la photo « ${ph.name} ». Réglez la transparence dans le panneau ; « Croquis 3D » pour dessiner dans sa perspective.`);
  }
  photoToPoint(ph) {
    this.commit();
    const num = Math.max(0, ...this.p.photoPoints.map(x => x.num)) + 1;
    const c = ph.x != null ? { x: ph.x, y: ph.y } : this.plan.toW(this.plan.w / 2, this.plan.h / 2);
    const pp = { id: uid('pp'), num, name: 'P' + num, x: c.x, y: c.y, camHeight: this.p.settings.camHeight, yaw: ph.yaw || 0, photoBlobId: ph.blobId, photoDate: ph.date, comment: ph.caption, pins: [], calib: [] };
    this.p.photoPoints.push(pp); this.p.photos = this.p.photos.filter(x => x !== ph);
    this.ppId = pp.id; this.changed(); this.openPano(pp.id);
    toast(`Photo 360° placée comme point ${pp.name}. Déplacez-le sur le plan puis calez-le sur la maquette.`, 4500);
  }
  async photoToReport(it) {
    const blobId = it.kind === '360' ? null : (it.info?.annot?.blobId || it.ph?.annot?.blobId || it.origId || it.blobId);
    if (it.kind === '360') { await this.openPano(it.pp.id); return this.extract(); }
    await this.addFigure(null, it.get() || it.name, 'photo', { photo: it.key }, blobId);
    toast('Photo ajoutée aux figures du rapport.');
  }

  // ------------------------------------------------------------------ Objet 3D isolé
  onGroupChange() {
    this.renderToolbar(); this.refreshPanel();
    if (this.v3.edit) this.hint('Objet isolé : outils dans la palette du bas (L ligne, A arc, R rectangle, C cercle, P pousser/tirer, M déplacer, Q pivoter, S échelle, E gomme). Échap ou double-clic dans le vide pour sortir.');
    else this.hint('Double-cliquez un objet pour l\'isoler et retravailler sa forme.');
  }
  groupPanel() {
    const v = this.v3.vol(); const sec = h('section', {});
    if (!v) return sec;
    const E = this.v3.edit, info = this.v3.selectionInfo(), part = E.sel ? this.v3.part(E.sel.partId) : null;
    sec.append(h('h3', {}, 'Objet « ' + v.name + ' »'),
      this.txt('Nom de l\'objet', v, 'name'),
      h('p', { class: 'hint' }, 'Objet isolé, comme un groupe SketchUp : seules ses pièces sont modifiables, le reste de la scène est estompé.'),
      info ? h('div', { class: 'sel-info' }, h('b', {}, info.label), ' : ', info.value) : h('p', { class: 'hint' }, 'Rien de sélectionné.'));
    if (part) {
      const col = h('input', { type: 'color', value: part.color || v.color || '#8C7B6B', style: { height: '30px', padding: '2px' } });
      col.onchange = () => { this.commit(); part.color = col.value; this.v3.refreshGroup(); this.changed(); };
      const pn = h('input', { value: part.name || '' }); pn.onchange = () => { this.commit(); part.name = pn.value; this.changed(); };
      sec.append(h('div', { class: 'row2' }, h('label', { class: 'field' }, h('span', {}, 'Nom de la pièce'), pn), h('label', { class: 'field' }, h('span', {}, 'Couleur'), col)),
        h('div', { class: 'btns' },
          E.sel.kind === 'face' ? h('button', { class: 'btn small', onclick: () => this.v3.splitSelectedFace() }, '✂ Couper la face en deux') : null,
          E.sel.kind === 'face' ? h('button', { class: 'btn small', onclick: () => this.v3.setEditTool('push') }, '⇕ Pousser / tirer') : null,
          h('button', { class: 'btn small', onclick: () => { E.sel = { partId: part.id, kind: 'part' }; this.v3.afterEditSelect(); } }, 'Sélectionner la pièce'),
          h('button', { class: 'btn small', onclick: () => this.v3.duplicatePart() }, 'Dupliquer la pièce'),
          h('button', { class: 'btn small danger', onclick: () => this.v3.deleteSelection() }, 'Supprimer la pièce')));
    }
    const list = h('div', { class: 'list' });
    v.parts.forEach((pt, i) => list.append(h('div', { class: 'li' + (E.sel?.partId === pt.id ? ' sel' : ''), onclick: () => { E.sel = { partId: pt.id, kind: 'part' }; this.v3.afterEditSelect(); } },
      h('i', { class: 'sw', style: { background: pt.color || v.color } }), h('span', { class: 't' }, pt.name || 'Pièce ' + (i + 1)), h('span', { class: 's' }, pt.faces.length + ' faces'))));
    sec.append(h('h4', { style: { margin: '12px 0 6px' } }, 'Pièces de l\'objet'), list,
      h('div', { class: 'btns', style: { marginTop: '8px' } }, h('button', { class: 'btn small', onclick: () => this.v3.addPart('box') }, '+ Bloc'), h('button', { class: 'btn small', onclick: () => this.v3.addPart('cyl') }, '+ Cylindre'), h('button', { class: 'btn small', onclick: () => this.v3.addPart('prism') }, '+ Prisme')),
      h('div', { class: 'hint', style: { marginTop: '10px' } }, 'Les outils de modélisation sont dans la palette en bas de la vue. Tapez une valeur au clavier pendant un outil pour la fixer (longueur, « 1,2;0,6 », « *5 », « /4 »).'),
      h('div', { class: 'btns', style: { marginTop: '10px' } }, h('button', { class: 'btn primary small', onclick: () => this.v3.exitGroup() }, 'Terminer l\'objet')));
    return sec;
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
      { key: 'enqueteur', label: 'Enquêteur RCCI', value: m.enqueteur || auth.user().name || '' }, { key: 'grade', label: 'Grade / fonction', value: m.grade || auth.user().grade || '' },
      { key: 'service', label: 'Service', value: m.service },
      { key: 'north', label: 'Orientation du nord (° depuis le haut du plan)', type: 'number', value: this.p.north || 0 }]);
    if (!r) return;
    this.p.north = r.north || 0; delete r.north;
    Object.assign(m, r); this.changed();
  }

  // ------------------------------------------------------------------ Vues
  isActive(v) { return this.view === v && $('#home').classList.contains('hidden'); }
  setView(v) {
    let look = null;
    if (this.photoModel) { look = this.v3.photoLook(); this.photoModel = false; if (this.v3.edit) this.v3.exitGroup(); this.v3.exitPhoto(); }
    this.view = v;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === v));
    ['plan', '3d', 'pano', 'photos'].forEach(k => $('#view-' + k).classList.toggle('hidden', k !== v));
    $('#btnExtract').classList.toggle('hidden', v === 'photos');
    this.v3.setActive(v === '3d'); this.pano.setActive(v === 'pano');
    if (v === 'plan') { this.plan.resize(); this.plan.setTool(this.plan.tool); }
    if (v === '3d') { if (this.v3.dirty) this.v3.rebuild(); if (!this._framed) { this.v3.frame(); this._framed = true; } this.hint('Molette enfoncée = tourner, Maj + molette = se déplacer, molette = zoom. Palette du bas : dessiner (L, A, R, C) puis pousser/tirer (P). Double-clic sur un objet pour le modifier.'); }
    if (v === 'pano') { if (look) { this.pano.lon = look.lon; this.pano.lat = look.lat; this.pano.camera.fov = look.fov; this.pano.camera.updateProjectionMatrix(); } this.loadPano(); }
    if (v === 'photos') { this.photosView.render(); this.hint('Toutes les photos de l\'affaire. Cliquez une miniature pour ouvrir la vue 360° correspondante.'); }
    if (v !== '3d' && this.v3.edit) this.v3.exitGroup();
    this.renderToolbar(); this.refreshPanel();
  }
  // Modélisation par-dessus la photo 360° : la vue 3D prend le point de vue et la photo de la vue 360°
  async startPhotoModel(tool) {
    const pp = this.pano.pp;
    if (!pp?.photoBlobId) { toast('Associez d\'abord une photo 360° à ce point de vue.'); return; }
    const look = { lon: this.pano.lon, lat: this.pano.lat, fov: this.pano.camera.fov };
    this.setPanoMode('nav');
    this.setView('3d'); this._framed = true;
    this.photoModel = true;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === 'pano'));
    await this.v3.enterPhoto(pp, look);
    this.v3.mode = 'edit'; this.v3.mod.setTool(tool);
    this.renderToolbar(); this.refreshPanel();
    toast('Modélisation dans la photo ' + pp.name + ' : glisser pour regarder, double-clic sur un objet pour le modifier.', 3500);
  }
  exitPhotoModel() { this.setView('pano'); }
  hint(t) { $('#statusHint').textContent = t; $('#statusHint').title = t; }

  // Palette de modélisation en bas de la vue 3D (raccourcis SketchUp)
  renderPalette() {
    const pal = $('#palette3d'); if (!pal) return;
    const inPano = this.view === 'pano';
    pal.classList.toggle('hidden', !(this.view === '3d' || inPano) || !this.p);
    if (this.view !== '3d' && !inPano) return;
    const host = $(inPano ? '#view-pano' : '#view-3d'); if (pal.parentElement !== host) host.append(pal);
    const T = inPano ? 'select' : this.v3.mod.tool, E = inPano ? null : this.v3.edit;
    const pick = (id) => {
      if (inPano) { if (id === 'select') this.setPanoMode('nav'); else this.startPhotoModel(id); return; }
      this.v3.mode = 'edit'; this.v3.mod.setTool(id); this.renderToolbar();
    };
    const b = (id, icon, label, key) => h('button', { class: 'pal-btn' + (T === id ? ' on' : ''), title: `${label} (${key})`, onclick: () => pick(id), html: `<svg viewBox="0 0 24 24">${ICON[icon]}</svg><span>${label}</span><kbd>${key}</kbd>` });
    const div = h('input', { type: 'number', min: 2, max: 50, value: this.v3.mod.div, title: 'Nombre de segments', class: 'pal-num', onchange: (e) => { this.v3.mod.div = Math.max(2, parseInt(e.target.value) || 2); } });
    const grp = (...x) => h('div', { class: 'pal-grp' }, ...x);
    pal.replaceChildren(...[
      grp(b('select', 'select', 'Sélection', 'Espace')),
      grp(b('line', 'line', 'Ligne', 'L'), b('arc', 'arc', 'Arc', 'A'), b('rect', 'rect', 'Rectangle', 'R'), b('circle', 'circle', 'Cercle', 'C')),
      grp(b('push', 'push', 'Pousser / tirer', 'P'), b('move', 'move', 'Déplacer', 'M'), b('rotate', 'rotate', 'Pivoter', 'Q'), b('scale', 'scale', 'Échelle', 'S')),
      grp(h('div', { class: 'pal-div' }, b('divide', 'divide', 'Diviser', 'D'), div), b('erase', 'erase', 'Gomme', 'E')),
      E ? grp(h('button', { class: 'pal-btn', title: 'Ajouter un bloc', onclick: () => this.v3.addPart('box'), html: `<svg viewBox="0 0 24 24">${ICON.box}</svg><span>+ Bloc</span>` }),
        h('button', { class: 'pal-btn', title: 'Ajouter un cylindre', onclick: () => this.v3.addPart('cyl'), html: `<svg viewBox="0 0 24 24">${ICON.cyl}</svg><span>+ Cylindre</span>` }),
        h('button', { class: 'pal-btn', title: 'Ajouter un prisme', onclick: () => this.v3.addPart('prism'), html: `<svg viewBox="0 0 24 24">${ICON.prism}</svg><span>+ Prisme</span>` })) : null,
      E ? grp(h('button', { class: 'pal-btn done', onclick: () => this.v3.exitGroup(), html: `<svg viewBox="0 0 24 24">${ICON.exit}</svg><span>Terminer l'objet</span><kbd>Échap</kbd>` })) : null].filter(Boolean));
  }

  renderToolbar() {
    this.renderPalette();
    const tb = $('#toolbar'); tb.innerHTML = '';
    const btn = (id, label, onClick, active) => h('button', { class: 'tool' + (active ? ' active' : ''), title: label, onclick: onClick, html: `<svg viewBox="0 0 24 24">${ICON[id]}</svg><span>${label}</span>` });
    const sep = (t) => [h('div', { class: 'tool-sep' }), t ? h('div', { class: 'tool-lbl' }, t) : null].filter(Boolean);
    if (this.view === 'plan') {
      const T = this.plan.tool, set = (t) => () => { this.plan.setTool(t); this.renderToolbar(); };
      tb.append(btn('select', 'Navigation', set('select'), T === 'select'), ...sep('Construire'),
        btn('wall', 'Murs', set('wall'), T === 'wall'), btn('rect', 'Pièce rectangle', set('rect'), T === 'rect'), btn('room', 'Pièce libre', set('room'), T === 'room'),
        btn('door', 'Porte', set('door'), T === 'door'), btn('window', 'Fenêtre', set('window'), T === 'window'),
        btn('volume', 'Volume libre', set('volume'), T === 'volume'), ...sep('Enquête'),
        btn('photo', 'Point 360°', set('photo'), T === 'photo'), btn('landmark', 'Repère de calage', set('landmark'), T === 'landmark'),
        btn('label', 'Étiquette', set('label'), T === 'label'), btn('dim', 'Cote', set('dim'), T === 'dim'),
        btn('layer', 'Calques', () => { if (!this.p.layers.length) this.addLayer(); else { this.activeLayerId ||= this.p.layers.at(-1).id; this.plan.setLayerMode('move'); this.renderToolbar(); this.refreshPanel(); } }, T === 'layer'),
        ...sep(), btn('fit', 'Recadrer', () => this.plan.fit()), btn('undo', 'Annuler', () => this.undo()), btn('redo', 'Rétablir', () => this.redo()));
    } else if (this.view === 'photos') {
      tb.append(btn('photo', 'Importer', () => this.photosView.importFiles()), ...sep(), btn('undo', 'Annuler', () => this.undo()), btn('redo', 'Rétablir', () => this.redo()));
    } else if (this.view === '3d' && this.photoModel) {
      tb.append(btn('nav', 'Retour à la photo', () => this.exitPhotoModel()), ...sep(),
        btn('undo', 'Annuler', () => this.undo()), btn('redo', 'Rétablir', () => this.redo()),
        ...(this.v3.edit ? [...sep(), btn('exit', 'Fermer l\'objet', () => this.v3.exitGroup())] : []));
    } else if (this.view === '3d' && this.v3.edit) {
      tb.append(btn('fit', 'Recadrer', () => this.v3.focusVolume(this.v3.vol())), btn('top', 'Dessus', () => this.v3.topView()), ...sep(),
        btn('undo', 'Annuler', () => this.undo()), btn('redo', 'Rétablir', () => this.redo()), ...sep(),
        btn('exit', 'Fermer l\'objet', () => this.v3.exitGroup()));
    } else if (this.view === '3d') {
      const M = this.v3.mode;
      tb.append(btn('pin3d', 'Indice sur la maquette', () => { this.v3.mode = M === 'pin' ? 'edit' : 'pin'; this.v3.mod.setTool('select'); this.select(null); this.hint(this.v3.mode === 'pin' ? 'Cliquez sur un mur, un sol ou un volume pour y poser un indice (avec photos d\'expertise).' : ''); this.renderToolbar(); }, M === 'pin'), ...sep('Ajouter'),
        btn('box', 'Bloc', () => this.addVolume('box')), btn('cyl', 'Cylindre', () => this.addVolume('cyl')), ...sep('Caméra'),
        btn('fit', 'Recadrer', () => this.v3.frame()), btn('top', 'Dessus', () => this.v3.topView()),
        btn('calib', 'Calage photo', () => this.matchPhoto()), btn('sketch', 'Croquis 3D', () => this.sketch3D()), ...sep(),
        btn('undo', 'Annuler', () => this.undo()), btn('redo', 'Rétablir', () => this.redo()));
    } else {
      const M = this.pano.mode;
      tb.append(btn('nav', 'Naviguer', () => this.setPanoMode('nav'), M === 'nav'), btn('pin', 'Épingler', () => this.setPanoMode('pin'), M === 'pin'),
        btn('releve', 'Relever la pièce', () => this.setPanoMode('releve'), M === 'releve'),
        btn('calage', 'Caler sur la maquette', () => this.setPanoMode('calage'), M === 'calage'),
        btn('objet', 'Objet 3D', () => this.setPanoMode('objet'), M === 'objet'), ...sep(),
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

  onPlanTool() { if (this.view === 'plan' && this.p) this.renderToolbar(); }

  // ------------------------------------------------------------------ Calques
  async addLayer() {
    const fs = await pickFile('image/*', true); if (!fs?.length) return;
    this.commit();
    const c = this.plan.toW(this.plan.w / 2, this.plan.h / 2);
    for (const f of fs) {
      const blob = await downscaleImage(f, 4096, 0.9);
      const id = await putBlob(blob);
      const bmp = await createImageBitmap(blob);
      const k = 20 / bmp.width; // 20 m de large par défaut, à caler ensuite
      const L = { id: uid('ly'), name: (f.name || 'Calque').replace(/\.[^.]+$/, ''), kind: 'photo', blobId: id, opacity: 0.6, visible: true, locked: false, show3d: false,
        H: [k, 0, c.x - 10, 0, k, c.y - bmp.height * k / 2, 0, 0, 1], off: { x: 0, y: 0 }, anchors: [] };
      this.p.layers.push(L); this.activeLayerId = L.id;
    }
    await this.plan.loadLayers();
    this.plan.setLayerMode('move'); this.renderToolbar(); this.changed();
    toast('Calque ajouté : glissez-le, ou calez-le par points dans le panneau de droite.');
  }
  activeLayer() { return this.p.layers.find(l => l.id === this.activeLayerId) || null; }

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
    this.pano.objet = null; this.pano.hoverDir = null; $('#panoInfo').textContent = '';
    if (m !== 'objedit' && this.pano.objId) { const v = this.p.volumes.find(x => x.id === this.pano.objId); if (v) syncDims(v); this.pano.objId = null; }
    if (m === 'objet') { this.pano.showModel = true; if (!this.currentPP()?.calib?.length) toast('Conseil : calez d\'abord la photo sur la maquette pour que l\'objet tombe au bon endroit.', 4500); }
    this.pano.buildOverlay();
    const hints = {
      nav: 'Glisser pour regarder autour, molette pour zoomer.',
      pin: 'Cliquez dans la photo pour poser un indice (constatation, prélèvement…).',
      releve: 'Relevé : cliquez dans l\'ordre chaque angle au pied des murs (sol/mur), en faisant le tour de la pièce. Ctrl+Z = annuler le dernier point.',
      objet: 'Objet 3D : cliquez 2 angles au pied de l\'objet (un côté), puis un point du côté opposé, puis son sommet. Le volume est créé dans la maquette.',
      calage: 'Calage : glissez les points de la maquette (cyan = pied de mur, violet = tête de mur, jaune = repère) sur le même angle dans la photo. 1 point = orientation, 2 = position, 3 et plus = hauteur.',
    };
    this.hint(hints[m]); this.renderToolbar(); this.refreshPanel();
  }
  enterPanoObject(volId) {
    const v = this.p.volumes.find(x => x.id === volId); if (!v) return;
    if (!v.parts?.length && v.kind !== 'group') { this.commit(); v.parts = legacyParts(v); v.kind = 'group'; this.changed(); }
    this.pano.objId = volId; this.pano.mode = 'objedit'; this.pano.buildOverlay();
    this.hint(`Retouche de « ${v.name} » dans la photo : glissez les sommets (blancs), arêtes (carrés), la hauteur (rond orange) ou l'objet entier (carré bleu). Maj = déplacement vertical. Double-clic dans le vide ou Échap pour terminer.`);
    this.renderToolbar(); this.refreshPanel();
  }
  exitPanoObject() { const v = this.p.volumes.find(x => x.id === this.pano.objId); if (v) syncDims(v); this.pano.objId = null; this.setPanoMode('nav'); this.changed(); }
  createVolumeFromPano(c, H) {
    const [A, B, C] = c;
    const w = dist(A, B), d = dist(B, C);
    if (w < 0.03 || d < 0.03) { toast('Objet trop petit.'); return; }
    this.commit();
    const cx = (c[0].x + c[1].x + c[2].x + c[3].x) / 4, cy = (c[0].y + c[1].y + c[2].y + c[3].y) / 4;
    const v = { id: uid('v'), name: 'Objet ' + (this.p.volumes.length + 1), kind: 'box', x: +cx.toFixed(3), y: +cy.toFixed(3), elev: 0, w: +w.toFixed(2), d: +d.toFixed(2), h: +(H || 0.9).toFixed(2), rot: +(Math.atan2(B.y - A.y, B.x - A.x) * 180 / Math.PI).toFixed(1), color: '#8C7B6B', opacity: 1, damage: 0, fromPano: this.ppId };
    this.p.volumes.push(v); this.sel = { type: 'volume', id: v.id };
    this.changed(); this.setPanoMode('nav');
    toast(`« ${v.name} » créé (${v.w} × ${v.d} × ${v.h} m). Ajustez-le si besoin dans le plan ou la 3D.`, 4000);
  }
  newPin(extra) {
    const num = nextPinNum(this.p);
    return { id: uid('pin'), num, title: 'Indice ' + num, category: 'obs', text: '', attachments: [], photoInfo: {}, sketchBlobId: null, createdAt: new Date().toISOString(), author: auth.user().name || '', ...extra };
  }
  addPin(pp, lon, lat) {
    this.commit();
    const pin = this.newPin({ lon, lat });
    pp.pins.push(pin); this.selPinId = pin.id; this.changed();
    this.setPanoMode('nav');
    this.editPin(pp, pin, true);
  }
  // Clic sur un indice : ses photos s'ouvrent directement (photo d'expertise, sinon la vue 360°)
  openPin(pp, pin, { inPano = false } = {}) {
    this.selPinId = pin.id;
    if (pin.attachments?.length) return this.pinViewer(pp, pin);
    if (pp && !inPano) return this.openPano(pp.id, pin.id);
    return this.editPin(pp, pin);
  }
  async pinViewer(pp, pin) {
    const ids = pin.attachments || [], info = pin.photoInfo || {};
    let i = 0;
    const img = h('img', { class: 'gal-img', alt: '' }), cap = h('div', { class: 'pv-cap' }), count = h('b', {});
    const thumbs = h('div', { class: 'pv-thumbs' });
    const show = async () => {
      img.src = await blobURL(info[ids[i]]?.annot?.blobId || ids[i]); cap.textContent = (info[ids[i]]?.caption || '') + (info[ids[i]]?.annot ? '  (annotée)' : '');
      count.textContent = `${i + 1} / ${ids.length}`;
      thumbs.querySelectorAll('img').forEach((t, k) => t.classList.toggle('on', k === i));
    };
    for (const [k, id] of ids.entries()) thumbs.append(h('img', { src: await blobURL(id), alt: '', onclick: () => { i = k; show(); } }));
    const go = (d) => { i = (i + d + ids.length) % ids.length; show(); };
    const key = (e) => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); };
    document.addEventListener('keydown', key);
    const cat = catById(pin.category);
    const body = h('div', { class: 'pin-viewer' },
      h('div', {}, h('div', { class: 'gal-stage' }, ids.length > 1 ? h('button', { class: 'gal-nav l', onclick: () => go(-1), 'aria-label': 'Précédente' }, '‹') : null, img, ids.length > 1 ? h('button', { class: 'gal-nav r', onclick: () => go(1), 'aria-label': 'Suivante' }, '›') : null),
        h('div', { class: 'gal-bar' }, count, cap), thumbs),
      h('aside', { class: 'pv-info' },
        h('span', { class: 'tag', style: { background: pinColor(pin), color: '#fff' } }, cat.label.split(' (')[0]),
        h('h4', {}, /^indice\s*\d*$/i.test(pin.title.trim()) ? `Indice ${pin.num}` : `Indice ${pin.num} – ${pin.title}`),
        pin.text ? h('p', {}, pin.text) : h('p', { class: 'hint' }, 'Pas de commentaire.'),
        h('p', { class: 'hint' }, this.pinWhere(pp, pin)),
        pin.author ? h('p', { class: 'hint' }, 'Saisi par ' + pin.author + (pin.createdAt ? ' le ' + new Date(pin.createdAt).toLocaleDateString('fr-FR') : '')) : null));
    await show();
    const actions = [{ label: '✎ Annoter cette photo', value: 'annot' }, { label: 'Modifier', value: 'edit' }];
    if (pp && this.view !== 'pano') actions.push({ label: 'Voir dans la photo 360°', value: '360' });
    if (!pp) actions.push({ label: 'Voir sur la maquette', value: '3d' });
    actions.push({ label: 'Envoyer au rapport', class: 'bleu', value: 'report' }, { label: 'Fermer', class: 'primary', value: null });
    const r = await modal({ title: `Indice ${pin.num}`, body, large: true, actions });
    document.removeEventListener('keydown', key);
    if (r === 'annot') { const id = ids[i]; await this.annotatePhoto({ kind: 'expertise', pin, pp, info: (pin.photoInfo[id] ||= {}), origId: id }); return this.pinViewer(pp, pin); }
    if (r === 'edit') this.editPin(pp, pin);
    if (r === '360') this.openPano(pp.id, pin.id);
    if (r === '3d') { this.setView('3d'); this.v3.focusPin(pin); this.v3.rebuild(); }
    if (r === 'report') this.pinToReport(pp, pin);
  }
  addPin3D(pos, normal, target) {
    this.commit();
    const pin = this.newPin({ pos, normal, on: target?.type || null, onId: target?.id || null });
    this.p.pins3d.push(pin); this.selPinId = pin.id; this.changed();
    this.v3.mode = 'edit'; this.renderToolbar();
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
    let sketchData = pin.sketch || null;
    const doSketch = async (mode) => {
      let bgd = null, camera = null, shapes = [];
      if (mode === 'view') {
        if (pp) { this.pano.lookAt(pin.lon, pin.lat); bgd = this.pano.snapshot({ pins: true }); camera = this.pano.camDesc(); }
        else { const was = this.v3.active; this.v3.setActive(true); this.v3.focusPin(pin); bgd = this.v3.snapshot(); camera = this.v3.camDesc(); this.v3.setActive(was); }
      }
      if (mode === 'edit') {
        if (sketchData) { bgd = sketchData.bgBlobId ? await blobURL(sketchData.bgBlobId) : null; shapes = sketchData.shapes || []; camera = sketchData.camera || null; }
        else if (sketchId) bgd = await blobURL(sketchId);
      }
      const res = await openSketch({ title: `Croquis – indice ${pin.num}`, background: bgd, shapes, camera });
      if (!res) return;
      sketchId = await putBlob(res.blob);
      const bgBlobId = mode === 'edit' ? sketchData?.bgBlobId || null : bgd ? await putBlob(dataURLtoBlob(bgd)) : null;
      sketchData = { bgBlobId, shapes: res.shapes, camera };
      renderThumbs();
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
        h('button', { class: 'btn small', onclick: () => doSketch('edit') }, '✎ Reprendre le croquis'))),
      h('p', { class: 'hint' }, this.pinWhere(pp, pin)));
    const apply = () => { pin.title = title.value; pin.category = cat.value; pin.text = text.value; pin.attachments = att; pin.photoInfo = info; pin.sketchBlobId = sketchId; pin.sketch = sketchId ? sketchData : null; };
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
    let sk = null;
    if (r === 'sketch') {
      const camera = kind === '3d' ? this.v3.camDesc() : kind === '360' ? this.pano.camDesc() : null;
      const res = await openSketch({ title: 'Annoter la figure', background: data, camera }); if (!res) return;
      blob = res.blob; sk = { bgBlobId: await putBlob(dataURLtoBlob(data)), shapes: res.shapes, camera };
    }
    const f = await this.addFigure(blob, caption.value, kind, { view: kind === '3d' ? this.v3.getView() : null });
    f.source = source.value; if (sk) f.sketch = sk; this._save();
    toast('Figure ajoutée à la bibliothèque du rapport');
  }

  async sketchOnView() {
    const pp = this.currentPP(); if (!pp?.photoBlobId) return toast('Aucune photo affichée');
    const bgd = this.pano.snapshot({ pins: true }), camera = this.pano.camDesc();
    const res = await openSketch({ title: 'Croquis sur la vue ' + pp.name, background: bgd, camera });
    if (!res) return;
    const r = await prompt('Légende', [{ key: 'c', label: 'Légende de la figure', value: 'Annotation de la vue 360° ' + pp.name }]);
    const f = await this.addFigure(res.blob, r?.c || 'Croquis', 'croquis', { ppId: pp.id });
    f.sketch = { bgBlobId: await putBlob(dataURLtoBlob(bgd)), shapes: res.shapes, camera }; this._save();
    toast('Croquis ajouté à la bibliothèque du rapport');
  }
  async sketch3D() {
    const bgd = this.v3.snapshot(this.match ? $('#matchOverlay') : null, this.match?.opacity), camera = this.v3.camDesc();
    const res = await openSketch({ title: 'Croquis 3D sur la vue', background: bgd, camera });
    if (!res) return;
    const r = await prompt('Légende', [{ key: 'c', label: 'Légende de la figure', value: 'Croquis sur la restitution 3D' }]);
    const f = await this.addFigure(res.blob, r?.c || 'Croquis 3D', 'croquis', { view: this.v3.getView() });
    f.sketch = { bgBlobId: await putBlob(dataURLtoBlob(bgd)), shapes: res.shapes, camera }; this._save();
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
    else if (this.view === 'photos') frag.append(...this.photosView.panel());
    else if (this.view === '3d' && this.v3.edit) frag.append(this.groupPanel());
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
        o.parts?.length ? h('p', { class: 'hint' }, `Objet composé de ${o.parts.length} pièce(s).`) : this.sel_('Forme', o, 'kind', [{ v: 'box', label: 'Bloc' }, { v: 'cyl', label: 'Cylindre' }]),
        h('div', { class: 'btns', style: { marginBottom: '8px' } }, h('button', { class: 'btn small primary', onclick: () => { if (this.view !== '3d') this.setView('3d'); this.v3.enterGroup(o.id); this.v3.focusVolume(o); } }, '✎ Modifier la forme (double-clic en 3D)')),
        h('div', { class: 'row3' }, ...['w', 'd', 'h'].map((k, i) => this.num(['Largeur', 'Profondeur', 'Hauteur'][i], o, k, { after: o.parts?.length ? (v) => { const cur = bbox(o.parts).size[{ w: 0, h: 1, d: 2 }[k]] || 1; const f = v / cur; scaleParts(o, k === 'w' ? f : 1, k === 'h' ? f : 1, k === 'd' ? f : 1); } : null }))),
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
    out.push(this.layersPanel());
    out.push(h('section', {}, h('h3', {}, 'Paramètres'),
      h('div', { class: 'row2' }, this.num('Hauteur murs', s, 'wallHeight', { unit: 'm' }), this.num('Épaisseur murs', s, 'wallThickness', { unit: 'm' })),
      h('div', { class: 'row2' }, this.num('Pas de grille', s, 'grid', { unit: 'm' }), this.num('Hauteur appareil 360', s, 'camHeight', { unit: 'm' })),
      h('label', { style: { display: 'flex', gap: '6px', alignItems: 'center', fontSize: '13px' } },
        h('input', { type: 'checkbox', checked: s.createWallsWithRoom, onchange: e => { s.createWallsWithRoom = e.target.checked; this.save(); } }), 'Créer les murs avec les pièces')));
    out.push(this.legend());
    out.push(this.photoList());
    return out;
  }
  layersPanel() {
    const p = this.p, sec = h('section', {}, h('h3', {}, 'Calques ', h('span', { class: 'tag' }, p.layers.length)));
    if (!p.layers.length) {
      sec.append(h('p', { class: 'hint' }, 'Plan scanné, croquis, photo de plan, vue aérienne, orthophoto ou photo de drone : importez-les puis calez-les sur la maquette.'),
        h('button', { class: 'btn small primary', onclick: () => this.addLayer() }, '+ Ajouter un calque'));
      return sec;
    }
    const list = h('div', { class: 'list' });
    [...p.layers].reverse().forEach(L => {
      const name = h('input', { class: 'ly-name', value: L.name, title: 'Renommer' });
      name.onchange = () => { this.commit(); L.name = name.value || 'Calque'; this.changed(); };
      name.onclick = (e) => e.stopPropagation();
      list.append(h('div', { class: 'li ly' + (L.id === this.activeLayerId ? ' sel' : ''), onclick: () => { this.activeLayerId = L.id; this.plan.setLayerMode(this.plan.layerMode || 'move'); this.renderToolbar(); this.refreshPanel(); } },
        h('button', { class: 'btn ghost small ly-eye', title: L.visible === false ? 'Afficher' : 'Masquer', onclick: (e) => { e.stopPropagation(); L.visible = L.visible === false; this.changed(); } }, L.visible === false ? '◌' : '●'),
        name,
        h('button', { class: 'btn ghost small', title: L.locked ? 'Déverrouiller' : 'Verrouiller (empêche de le déplacer)', onclick: (e) => { e.stopPropagation(); L.locked = !L.locked; this.changed(); } }, L.locked ? '🔒' : '🔓')));
    });
    sec.append(list);
    const L = this.activeLayer();
    if (L) {
      const op = h('input', { type: 'range', min: 0.05, max: 1, step: 0.05, value: L.opacity ?? 0.6 });
      op.oninput = () => { L.opacity = +op.value; this.plan.draw(); }; op.onchange = () => { this.v3.dirty = true; this.save(); };
      const idx = p.layers.indexOf(L);
      const mode = this.plan.tool === 'layer' ? this.plan.layerMode : null;
      const mb = (m, label, title) => h('button', { class: 'btn small' + (mode === m ? ' primary' : ''), title, onclick: () => { this.plan.setLayerMode(m); this.renderToolbar(); this.refreshPanel(); } }, label);
      const A = L.anchors || [];
      const errs = A.length >= 2 ? anchorErrors(L.H, A) : [];
      const kinds = ['', 'déplacement', 'échelle + rotation', 'affine', 'perspective'];
      const det = h('div', { class: 'ly-detail' },
        h('label', { class: 'field' }, h('span', {}, 'Opacité'), op),
        h('label', { style: { display: 'flex', gap: '6px', fontSize: '13px', marginBottom: '8px' } }, h('input', { type: 'checkbox', checked: !!L.show3d, onchange: (e) => { L.show3d = e.target.checked; this.changed(); } }), 'Afficher au sol dans la vue 3D'),
        h('div', { class: 'field' }, h('span', {}, 'Caler le calque'),
          h('div', { class: 'btns' }, mb('move', '✥ Déplacer', 'Glisser le calque'), mb('anchor', '⌖ Ancrer par points', 'Point du calque → position réelle sur le plan'), mb('rectify', '▱ Redresser', 'Cliquer les 4 angles d\'un rectangle connu'), mb('scale', '↔ Échelle', 'Deux points et leur distance réelle'))),
        mode === 'anchor' ? h('p', { class: 'hint' }, 'Cliquez un point reconnaissable sur le calque (angle du bâtiment, regard, poteau…), puis sa position réelle sur le plan (angle de mur, repère). 2 points : échelle et rotation ; 3 : déformation ; 4 et plus : correction de perspective (photo de drone oblique).') : null,
        mode === 'rectify' ? h('p', { class: 'hint' }, 'Cliquez dans l\'ordre les 4 angles d\'un rectangle connu sur le calque (contour du bâtiment, pièce, dalle…), puis indiquez ses dimensions réelles : le plan est remis d\'aplomb.') : null,
        mode === 'scale' ? h('p', { class: 'hint' }, 'Cliquez deux points du calque dont vous connaissez la distance réelle (cote du plan, longueur de façade…).') : null,
        A.length ? h('div', { class: 'list' }, A.map((a, i) => h('div', { class: 'li' },
          h('span', { class: 'n', style: { background: errs[i] == null ? 'var(--jaune)' : errs[i] < 0.05 ? 'var(--vert)' : errs[i] < 0.2 ? 'var(--jaune)' : 'var(--rouge)' } }, i + 1),
          h('span', { class: 't' }, errs[i] != null ? `écart ${(errs[i] * 100).toFixed(0)} cm` : 'ancrage'),
          h('button', { class: 'btn ghost small', title: 'Retirer', onclick: () => { this.commit(); L.anchors.splice(i, 1); this.plan.solveLayer(L); } }, '✕')))) : null,
        A.length ? h('p', { class: 'hint' }, `${A.length} ancrage(s) · transformation : ${kinds[Math.min(4, A.length)]}`) : null,
        h('div', { class: 'btns' },
          h('button', { class: 'btn small', disabled: idx >= p.layers.length - 1, onclick: () => { this.commit(); p.layers.splice(idx, 1); p.layers.splice(idx + 1, 0, L); this.changed(); } }, '↑ Monter'),
          h('button', { class: 'btn small', disabled: idx <= 0, onclick: () => { this.commit(); p.layers.splice(idx, 1); p.layers.splice(idx - 1, 0, L); this.changed(); } }, '↓ Descendre'),
          A.length ? h('button', { class: 'btn small', onclick: () => { this.commit(); L.anchors = []; this.changed(); } }, 'Effacer les ancrages') : null,
          h('button', { class: 'btn small danger', onclick: async () => { if (!(await confirmBox('Supprimer le calque', `Supprimer « ${L.name} » ?`, 'Supprimer'))) return; this.commit(); p.layers = p.layers.filter(x => x !== L); this.activeLayerId = p.layers.at(-1)?.id || null; if (this.plan.tool === 'layer' && !p.layers.length) this.plan.setTool('select'); this.changed(); } }, 'Supprimer')));
      sec.append(det);
    }
    sec.append(h('div', { class: 'btns', style: { marginTop: '8px' } }, h('button', { class: 'btn small', onclick: () => this.addLayer() }, '+ Ajouter un calque')));
    return sec;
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
    for (const { pin, pp } of items) list.append(h('div', { class: 'li' + (this.selPinId === pin.id ? ' sel' : ''), onclick: () => { this.selPinId = pin.id; if (pp) this.pano.lookAt(pin.lon, pin.lat); else if (this.view === '3d') this.v3.focusPin(pin); this.refreshPanel(); if (!pp) this.v3.rebuild(); }, ondblclick: () => this.open360ForPin(pp, pin) },
      h('span', { class: 'n', style: { background: pinColor(pin) } }, pin.num), h('span', { class: 't' }, pin.title),
      pin.attachments?.length ? h('button', { class: 'btn ghost small', title: 'Voir les photos d\'expertise', onclick: (e) => { e.stopPropagation(); this.pinViewer(pp, pin); } }, '📷 ' + pin.attachments.length) : null,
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
      h('label', { style: { display: 'flex', gap: '6px', fontSize: '13px', margin: '0 0 8px' } }, h('input', { type: 'checkbox', checked: !!this.pano.calibObjects, onchange: e => { this.pano.calibObjects = e.target.checked; } }), 'Proposer aussi les angles des objets 3D'),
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
    if (this.pano.mode === 'objedit') { const v = this.p.volumes.find(x => x.id === this.pano.objId); if (v) out.push(h('section', {}, h('h3', {}, 'Objet « ' + v.name + ' »'),
      h('p', { class: 'hint' }, 'Faites coïncider l\'objet avec la photo : sommets (ronds blancs), milieux d\'arêtes (carrés), hauteur (rond orange), déplacement de tout l\'objet (carré bleu). Maj enfoncée = déplacement vertical. La photo doit être calée sur la maquette.'),
      h('div', { class: 'row3' }, this.num('Largeur', v, 'w', { after: (x) => { const cur = bbox(v.parts).size[0] || 1; scaleParts(v, x / cur, 1, 1); } }), this.num('Profondeur', v, 'd', { after: (x) => { const cur = bbox(v.parts).size[2] || 1; scaleParts(v, 1, 1, x / cur); } }), this.num('Hauteur', v, 'h', { after: (x) => { const cur = bbox(v.parts).size[1] || 1; scaleParts(v, 1, x / cur, 1); } })),
      this.num('Rotation', v, 'rot', { step: 1, unit: '°' }),
      h('div', { class: 'btns' }, h('button', { class: 'btn small primary', onclick: () => this.exitPanoObject() }, 'Terminer'), h('button', { class: 'btn small', onclick: () => { this.exitPanoObject(); this.setView('3d'); this.v3.enterGroup(v.id); this.v3.focusVolume(v); } }, 'Modifier en 3D')))); }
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
        const res = await openSketch({ title: 'Schéma libre' }); if (!res) return;
        const r = await prompt('Légende', [{ key: 'c', label: 'Légende de la figure', value: 'Schéma de principe' }]);
        const f = await this.addFigure(res.blob, r?.c || 'Schéma', 'croquis'); f.sketch = { bgBlobId: null, shapes: res.shapes, camera: null }; this._save();
      } }, '✎ Schéma libre'), h('button', { class: 'btn small primary', onclick: () => this.openReport() }, 'Ouvrir le rapport ↗')));
  }
  async editFigure(f) {
    const cap = h('textarea', { rows: 2 }, f.caption), src = h('input', { value: f.source || '' });
    const r = await modal({ title: 'Figure', body: h('div', {}, h('img', { src: await blobURL(f.blobId), style: { width: '100%', borderRadius: '6px', marginBottom: '10px' } }), h('label', { class: 'field' }, h('span', {}, 'Légende'), cap), h('label', { class: 'field' }, h('span', {}, 'Source'), src)),
      actions: [{ label: 'Supprimer', class: 'danger', value: 'del' }, { label: f.sketch ? '✎ Reprendre le croquis' : '✎ Annoter', value: 'sketch' }, { label: 'Annuler', value: null }, { label: 'Enregistrer', class: 'primary', value: 'ok' }] });
    if (r === 'sketch') {
      const sk = f.sketch || { bgBlobId: f.blobId, shapes: [], camera: null };
      const res = await openSketch({ title: 'Croquis – ' + f.caption.slice(0, 40), background: sk.bgBlobId ? await blobURL(sk.bgBlobId) : null, shapes: sk.shapes, camera: sk.camera });
      if (!res) return;
      f.blobId = await putBlob(res.blob); f.sketch = { ...sk, shapes: res.shapes };
      await this._save(); this.refreshPanel(); channel.postMessage({ type: 'figure', projectId: this.p.id }); return;
    }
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
