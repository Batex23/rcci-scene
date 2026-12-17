// Onglet « Photos » : toutes les photos de la scène (360°, photos d'expertise, photos libres / calées)
import { h, toast, confirmBox, pickFile } from './ui.js';
import { blobURL, putBlob, uid, downscaleImage } from './db.js';
import { pinList, catById } from './model.js';

const KINDS = { '360': 'Photo 360°', expertise: 'Photo d\'expertise', libre: 'Photo' };

export class PhotosView {
  constructor(host, app) { this.host = host; this.app = app; this.filter = 'all'; this.q = ''; this.selKey = null; }
  get p() { return this.app.p; }

  items() {
    const p = this.p, out = [];
    for (const pp of p.photoPoints) {
      if (pp.photoBlobId) out.push({ key: 'pp_' + pp.id, kind: '360', blobId: pp.photoBlobId, name: pp.name, date: pp.photoDate || null, pp,
        get: () => pp.comment || '', set: (v) => { pp.comment = v; },
        loc: `Point ${pp.name} · x ${pp.x.toFixed(2)} m, y ${pp.y.toFixed(2)} m` + (pp.calib?.length ? ' · calée' : '') });
      if (pp.compare?.blobId) out.push({ key: 'cmp_' + pp.id, kind: '360', blobId: pp.compare.blobId, name: `${pp.name} – ${pp.compare.label || 'comparée'}`, pp, compare: true,
        get: () => pp.compare.comment || '', set: (v) => { pp.compare.comment = v; }, loc: `Point ${pp.name} (photo comparée)` });
    }
    for (const { pin, pp, where } of pinList(p)) for (const a of pin.attachments || []) {
      const info = (pin.photoInfo ||= {})[a] ||= {};
      out.push({ key: 'att_' + a, kind: 'expertise', blobId: info.annot?.blobId || a, origId: a, name: info.name || `Indice ${pin.num}`, date: info.date, pin, pp, info,
        get: () => info.caption || '', set: (v) => { info.caption = v; },
        loc: `Indice ${pin.num} – ${pin.title} · ${where}` });
    }
    for (const ph of p.photos || []) out.push({ key: 'ph_' + ph.id, kind: 'libre', blobId: ph.annot?.blobId || ph.blobId, origId: ph.blobId, name: ph.name || 'Photo', date: ph.date, ph,
      get: () => ph.caption || '', set: (v) => { ph.caption = v; },
      loc: ph.cam ? `Calée sur la maquette · x ${ph.cam.pos[0].toFixed(2)} m, y ${ph.cam.pos[2].toFixed(2)} m` : ph.x != null ? `x ${ph.x.toFixed(2)} m, y ${ph.y.toFixed(2)} m` : 'Non localisée' });
    return out;
  }
  selected() { return this.items().find(i => i.key === this.selKey) || null; }

  async render() {
    const host = this.host, all = this.items();
    const list = all.filter(i => (this.filter === 'all' || i.kind === this.filter) && (!this.q || (i.name + ' ' + i.get() + ' ' + i.loc).toLowerCase().includes(this.q.toLowerCase())));
    const chip = (id, label) => h('button', { class: 'chip' + (this.filter === id ? ' on' : ''), onclick: () => { this.filter = id; this.render(); } }, label + ' ', h('span', {}, id === 'all' ? all.length : all.filter(i => i.kind === id).length));
    const search = h('input', { class: 'ph-search', placeholder: 'Rechercher (nom, commentaire, lieu)…', value: this.q });
    search.oninput = () => { this.q = search.value; clearTimeout(this._t); this._t = setTimeout(() => this.render().then(() => { const s = host.querySelector('.ph-search'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }), 250); };
    const table = h('table', { class: 'ph-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Photo'), h('th', {}, 'Nom'), h('th', {}, 'Commentaire'), h('th', {}, 'Localisation'), h('th', {}, 'Date'))));
    const tb = h('tbody');
    for (const it of list) {
      const thumb = h('img', { alt: '', loading: 'lazy', title: it.kind === '360' ? 'Ouvrir la vue 360°' : 'Ouvrir la vue 360° à cet endroit' });
      blobURL(it.blobId).then(u => thumb.src = u);
      const com = h('input', { class: 'ph-com', value: it.get(), placeholder: 'Ajouter un commentaire…' });
      com.onchange = () => { this.app.commit(); it.set(com.value); this.app.changed(); };
      const row = h('tr', { class: it.key === this.selKey ? 'sel' : '', onclick: () => { this.selKey = it.key; host.querySelectorAll('tr.sel').forEach(r => r.classList.remove('sel')); row.classList.add('sel'); this.app.refreshPanel(); } },
        h('td', { class: 'ph-th', onclick: (e) => { e.stopPropagation(); this.selKey = it.key; this.app.openPhotoItem(it); } }, thumb, h('span', { class: 'ph-kind k' + it.kind }, it.kind === '360' ? '360°' : it.kind === 'expertise' ? 'Indice' : it.ph?.cam ? 'Calée' : 'Photo')),
        h('td', {}, h('b', {}, it.name), it.info?.annot || it.ph?.annot ? h('span', { class: 'tag', style: { marginLeft: '6px' } }, 'annotée') : null),
        h('td', {}, com),
        h('td', { class: 'ph-loc' }, it.loc),
        h('td', { class: 'ph-date' }, it.date ? new Date(it.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—'));
      tb.append(row);
    }
    table.append(tb);
    const drop = h('div', { class: 'ph-wrap' },
      h('div', { class: 'ph-head' },
        h('div', { class: 'chips' }, chip('all', 'Toutes'), chip('360', '360°'), chip('expertise', 'Indices'), chip('libre', 'Photos libres')),
        search,
        h('button', { class: 'btn primary small', onclick: () => this.importFiles() }, '+ Importer des photos')),
      list.length ? h('div', { class: 'scroll' }, table) : h('div', { class: 'empty', style: { position: 'static', padding: '60px' } }, h('h3', {}, 'Aucune photo'), h('p', {}, 'Importez vos photos de scène (glisser-déposer possible ici), associez des photos 360° aux points de vue, ou ajoutez des photos d\'expertise aux indices.')),
      h('p', { class: 'hint', style: { padding: '8px 14px' } }, 'Cliquer sur une miniature ouvre la vue 360° la plus proche, tournée vers la photo. Les commentaires sont modifiables directement dans le tableau.'));
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); this.importFiles([...e.dataTransfer.files]); });
    host.replaceChildren(drop);
  }

  async importFiles(files) {
    files ||= await pickFile('image/*', true);
    files = (files || []).filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    this.app.commit();
    for (const f of files) {
      const bmp = await createImageBitmap(f);
      const is360 = Math.abs(bmp.width / bmp.height - 2) < 0.03 && bmp.width >= 3000;
      const blobId = await putBlob(await downscaleImage(f, is360 ? 8192 : 3000, 0.9));
      (this.p.photos ||= []).push({ id: uid('ph'), blobId, name: f.name.replace(/\.[^.]+$/, ''), date: f.lastModified ? new Date(f.lastModified).toISOString() : null, caption: '', x: null, y: null, yaw: null, cam: null, calib: [], is360 });
    }
    this.app.changed();
    toast(`${files.length} photo(s) importée(s). Localisez-les sur le plan ou calez-les sur la maquette depuis le panneau de droite.`, 4500);
    this.render();
  }

  // Panneau de droite : détail de la photo sélectionnée
  panel() {
    const it = this.selected(), app = this.app;
    if (!it) return [h('section', {}, h('h3', {}, 'Photos'), h('p', { class: 'hint' }, 'Sélectionnez une ligne pour voir la photo, la commenter, la localiser, l\'annoter ou la caler sur la maquette.'))];
    const img = h('img', { class: 'ph-preview', alt: '' }); blobURL(it.blobId).then(u => img.src = u);
    const com = h('textarea', { rows: 3 }, it.get());
    com.onchange = () => { app.commit(); it.set(com.value); app.changed(); this.render(); };
    const btns = [];
    btns.push(h('button', { class: 'btn small primary', onclick: () => app.openPhotoItem(it) }, it.kind === '360' ? 'Ouvrir la vue 360°' : 'Voir dans la vue 360°'));
    if (it.kind !== '360') btns.push(h('button', { class: 'btn small', onclick: () => app.annotatePhoto(it) }, '✎ Annoter / croquis'));
    if (it.kind !== '360' && it.info?.annot || it.ph?.annot) btns.push(h('button', { class: 'btn small', onclick: () => { app.commit(); if (it.info) delete it.info.annot; if (it.ph) delete it.ph.annot; app.changed(); this.render(); } }, 'Revenir à l\'original'));
    if (it.kind === 'libre') {
      btns.push(h('button', { class: 'btn small', onclick: () => app.locatePhoto(it.ph) }, it.ph.x != null ? 'Déplacer sur le plan' : 'Localiser sur le plan'));
      if (!it.ph.is360) btns.push(h('button', { class: 'btn small', onclick: () => app.calibratePhotoItem(it.ph) }, it.ph.cam ? 'Reprendre le calage' : '⌖ Caler sur la maquette'));
      if (it.ph.cam) btns.push(h('button', { class: 'btn small', onclick: () => app.viewPhotoIn3D(it.ph) }, 'Voir dans la 3D'));
      if (it.ph.is360) btns.push(h('button', { class: 'btn small', onclick: () => app.photoToPoint(it.ph) }, 'Utiliser comme point 360°'));
    }
    if (it.kind === 'expertise') btns.push(h('button', { class: 'btn small', onclick: () => app.pinViewer(it.pp, it.pin) }, `Fiche de l'indice ${it.pin.num}`));
    btns.push(h('button', { class: 'btn small bleu', onclick: () => app.photoToReport(it) }, 'Envoyer au rapport'));
    if (it.kind === 'libre') btns.push(h('button', { class: 'btn small danger', onclick: async () => { if (!(await confirmBox('Supprimer la photo', `Retirer « ${it.name} » de l'affaire ?`, 'Supprimer'))) return; app.commit(); app.p.photos = app.p.photos.filter(x => x !== it.ph); this.selKey = null; app.changed(); this.render(); } }, 'Supprimer'));
    return [h('section', {}, h('h3', {}, it.name), img,
      h('p', { class: 'hint' }, KINDS[it.kind] + (it.pin ? ` · ${catById(it.pin.category).label.split(' (')[0]}` : '')),
      h('label', { class: 'field' }, h('span', {}, 'Commentaire'), com),
      h('div', { class: 'field' }, h('span', {}, 'Localisation'), h('div', {}, it.loc)),
      h('div', { class: 'btns' }, btns))];
  }
}
