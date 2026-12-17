// Rapport RCCI : fenêtre séparée synchronisée avec la scène
import { uid, blobURL, getBlob, channel } from './db.js';
import { catById, migrate, pinList } from './model.js';
import { backend, auth } from './backend.js';
import { h, toast, modal, prompt, confirmBox, download, debounce } from './ui.js';

const $ = (s) => document.querySelector(s);
const projectId = new URLSearchParams(location.search).get('p');
let P = null;      // projet (lecture seule ici)
let R = null;      // rapport
let lastRange = null, lastBody = null, libTab = 'fig';

// ------------------------------------------------------------------ Trame
const NFPA = 'ref_nfpa921';
function template() {
  const S = (title, level, hint, html = '') => ({ id: uid('s'), title, level, hint, html });
  return {
    projectId, updatedAt: new Date().toISOString(),
    cover: { kind: 'Rapport d\'investigation', title: 'Recherche des causes et circonstances d\'incendie', diffusion: 'Diffusion restreinte', photoBlobId: null },
    abstract: '', keywords: '',
    sections: [
      S('Introduction', 1, ''),
      S('Cadre de la mission', 2, 'Autorité requérante, date et heure de la sollicitation, nature de la demande (réquisition, demande du COS, de l\'OPJ…).'),
      S('Objet et limites de l\'investigation', 2, 'Questions posées, périmètre examiné, contraintes rencontrées (accès, sécurité, état de la scène, délais).'),
      S('Intervenants et personnes présentes', 2, 'Enquêteurs, OPJ, experts, propriétaire, assureur… avec leur qualité.'),
      S('Méthodologie', 1, ''),
      S('Démarche scientifique', 2, '', `<p>L'investigation suit la méthode scientifique préconisée par la NFPA 921 <span class="cite" contenteditable="false" data-ref="${NFPA}">[1]</span> : reconnaissance du besoin, définition du problème, collecte des données, analyse des données, élaboration d'hypothèses, test des hypothèses par raisonnement déductif, puis sélection de l'hypothèse finale. Une hypothèse n'est retenue que si elle résiste à l'ensemble des données recueillies ; à défaut, la cause est déclarée indéterminée.</p><p>Les constatations sont menées de l'extérieur vers l'intérieur et des zones les moins endommagées vers les plus endommagées, afin de remonter la propagation du feu jusqu'à sa zone d'origine.</p>`),
      S('Moyens et outils employés', 2, '', `<p>La scène a été documentée par photographies (dont des prises de vue sphériques à 360°), mesures et relevés. Une restitution en plan et en trois dimensions des locaux a été réalisée avec l'outil RCCI Scène ; les constatations y sont repérées par des épingles numérotées et rattachées à chaque point de prise de vue.</p>`),
      S('Recueil des informations préalables', 1, ''),
      S('Chronologie de l\'alerte et de l\'intervention', 2, 'Heure d\'appel, premiers engins sur les lieux, situation à l\'arrivée (SITAC), actions des secours (ventilation, dégarnissages, attaques).'),
      S('Témoignages', 2, 'Occupants, voisins, premiers témoins, intervenants. Préciser la source et le moment de chaque déclaration.'),
      S('Conditions météorologiques', 2, 'Température, vent (direction, force), hygrométrie, précipitations (source : station Météo-France la plus proche).'),
      S('Description du bâtiment et de son environnement', 2, 'Type de construction, matériaux, compartimentage, énergies (électricité, gaz, bois), installations et équipements présents.'),
      S('Constatations', 1, ''),
      S('Examen extérieur', 2, 'Abords, façades, toiture, ouvrants, traces d\'effraction, compteur et coffret électriques.'),
      S('Examen intérieur', 2, 'Pièce par pièce, du moins endommagé au plus endommagé. Insérez les vues 360° et les épingles correspondantes.'),
      S('Indices de combustion et de propagation', 2, 'Indices en V et cônes, lignes de démarcation, carbonisation (profondeur), calcination, fusion de matériaux et températures associées, effets de ventilation.'),
      S('Examen des sources d\'énergie et des équipements', 2, 'Tableau électrique, circuits, appareils, perles et arcs électriques, appareils de chauffage, sources de flamme.'),
      S('Prélèvements et scellés', 2, 'Nature, localisation (épingle n°…), conditionnement, destinataire.'),
      S('Analyse', 1, ''),
      S('Détermination de la zone d\'origine', 2, 'Raisonnement à partir des indices, de la propagation et des témoignages. Renvoyer aux figures.'),
      S('Point d\'origine', 2, ''),
      S('Hypothèses de cause', 2, 'Pour chaque hypothèse : source d\'inflammation, premier combustible, circonstances ayant permis leur mise en contact.'),
      S('Test des hypothèses', 2, 'Confronter chaque hypothèse à l\'ensemble des données (compatibilités, incompatibilités). Indiquer les hypothèses écartées et pourquoi.'),
      S('Conclusion', 1, 'Zone et point d\'origine retenus, cause retenue et classification (accidentelle, naturelle, intentionnelle ou indéterminée), niveau de certitude.'),
      S('Annexes', 1, ''),
      S('Inventaire des constatations', 2, 'Utilisez « Tableau des constatations » pour insérer automatiquement la liste des épingles.'),
      S('Planches photographiques', 2, 'Glissez ici les figures complémentaires.'),
    ],
    refs: [
      { id: NFPA, text: 'NATIONAL FIRE PROTECTION ASSOCIATION. NFPA 921 : Guide for Fire and Explosion Investigations. Édition 2011. Quincy (MA) : NFPA, 2011.' },
      { id: uid('ref'), text: 'LENTINI, John J. Scientific Protocols for Fire Investigation. 2e éd. Boca Raton : CRC Press, 2012.' },
      { id: uid('ref'), text: 'DEHAAN, John D. et ICOVE, David J. Kirk\'s Fire Investigation. 7e éd. Upper Saddle River (NJ) : Pearson, 2012.' },
      { id: uid('ref'), text: 'ICOVE, David J., DEHAAN, John D. et HAYNES, Gerald A. Forensic Fire Scene Reconstruction. 3e éd. Upper Saddle River (NJ) : Pearson, 2013.' },
    ],
  };
}

// ------------------------------------------------------------------ Chargement
async function load() {
  if (!projectId) { document.body.innerHTML = '<p style="padding:40px">Ouvrez le rapport depuis la fenêtre de modélisation.</p>'; return; }
  P = migrate(await backend.getProject(projectId));
  if (!P) { document.body.innerHTML = '<p style="padding:40px">Affaire introuvable dans ce navigateur.</p>'; return; }
  R = await backend.getReport(projectId);
  if (!R) { R = template(); await backend.saveReport(R); }
  document.title = 'Rapport – ' + P.name;
  $('#affaireLbl').textContent = P.name;
  renderFmtBar(); renderDoc(); renderLib();
}
const reloadProject = async () => { P = migrate(await backend.getProject(projectId)); renderCoverMeta(); renderLib(); };

// ------------------------------------------------------------------ Document
function renderDoc() {
  const doc = $('#doc'); doc.innerHTML = '';
  doc.append(coverEl());
  doc.append(h('section', { class: 'front' },
    h('h2', {}, 'Résumé'),
    h('div', { class: 'abstract' }, h('div', { class: 'sec-body', 'data-k': 'abstract', contenteditable: 'true', 'data-hint': 'Synthèse en quelques lignes : circonstances, zone d\'origine, cause retenue.', html: R.abstract || '' })),
    h('p', { class: 'kw' }, h('b', {}, 'Mots-clés : '), h('span', { class: 'sec-body', 'data-k': 'keywords', contenteditable: 'true', 'data-hint': 'feu d\'habitation ; séjour ; …', style: { display: 'inline-block', minWidth: '50mm' }, html: R.keywords || '' })),
    h('h2', { style: { marginTop: '8mm' } }, 'Sommaire'), h('div', { class: 'toc', id: 'toc' }),
    h('h2', { style: { marginTop: '8mm' } }, 'Table des figures'), h('div', { class: 'lof', id: 'lof' }),
    h('h2', { style: { marginTop: '8mm' }, id: 'lotH' }, 'Liste des tableaux'), h('div', { class: 'lof', id: 'lot' })));
  for (const s of R.sections) doc.append(sectionEl(s));
  doc.append(h('section', { class: 'backmatter biblio', id: 'biblio' }, h('h2', { style: { marginTop: '10mm' } }, 'Références bibliographiques'), h('ol', { id: 'biblioList' })));
  hydrate(doc); renumber(); renderOutline();
}

function coverEl() {
  const c = R.cover;
  const ed = (k, cls) => { const e = h('div', { class: cls, contenteditable: 'true', html: c[k] || '' }); e.addEventListener('input', () => { c[k] = e.innerHTML; save(); }); return e; };
  const img = c.photoBlobId ? h('img', { class: 'cover-img', 'data-blob': c.photoBlobId, title: 'Cliquer pour changer', onclick: chooseCover }) : h('div', { class: 'cover-img-ph no-print', onclick: chooseCover }, 'Cliquer pour choisir une figure de couverture');
  return h('section', { class: 'cover', id: 'cover' },
    ed('diffusion', 'diff'),
    h('img', { class: 'logo-c', src: 'assets/logo-sdis33.png', alt: 'Sapeurs-Pompiers de la Gironde' }),
    ed('kind', 'kind'), h('h1', {}, ed('title', '')),
    h('div', { class: 'addr', id: 'coverAddr' }), img, h('dl', { id: 'coverMeta' }));
}
// Page de garde : valeurs tirées de la fiche affaire et du profil de l'enquêteur connecté,
// toutes modifiables directement (la saisie manuelle prend le pas ; vider un champ rétablit la valeur automatique)
function renderCoverMeta() {
  const m = P.meta || {}, me = auth.user();
  R.cover.fields ||= {};
  const F = R.cover.fields;
  const fd = (d) => d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const auto = {
    addr: [P.name, [m.adresse, m.commune].filter(Boolean).join(' – ')].filter(Boolean).map(esc).join('<br>'),
    ref: esc(m.affaire) || '—', dateSinistre: fd(m.dateSinistre), dateConstat: fd(m.dateConstat),
    enqueteur: esc([me.grade || m.grade, me.name || m.enqueteur].filter(Boolean).join(' ')) || '—',
    service: esc(m.service || me.service) || '—', dateRapport: fd(new Date()),
  };
  const edit = (k, tag, cls) => {
    const el = h(tag, { contenteditable: 'true', class: 'cv-edit' + (F[k] ? ' manual' : '') + (cls ? ' ' + cls : ''), title: 'Cliquer pour modifier — vider le champ pour revenir à la valeur automatique', html: F[k] || auto[k] });
    el.addEventListener('input', () => { const v = el.innerHTML.trim(); F[k] = v && v !== auto[k] ? v : ''; el.classList.toggle('manual', !!F[k]); save(); });
    el.addEventListener('blur', () => { if (!el.textContent.trim()) { F[k] = ''; el.innerHTML = auto[k]; el.classList.remove('manual'); save(); } });
    return el;
  };
  const ad = $('#coverAddr'); if (ad) ad.replaceChildren(edit('addr', 'div'));
  const dl = $('#coverMeta'); if (!dl) return; dl.innerHTML = '';
  [['Référence', 'ref'], ['Date du sinistre', 'dateSinistre'], ['Date des constatations', 'dateConstat'], ['Enquêteur', 'enqueteur'], ['Service', 'service'], ['Date du rapport', 'dateRapport']]
    .forEach(([k, key]) => dl.append(h('dt', {}, k), edit(key, 'dd')));
}
async function chooseCover() {
  const figs = P.figures; if (!figs.length) return toast('Aucune figure disponible : extrayez d\'abord une vue depuis la scène.');
  const grid = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: '8px' } });
  const r = modal({ title: 'Figure de couverture', large: true, body: grid, actions: [{ label: 'Sans photo', value: 'none' }, { label: 'Annuler', value: null }] });
  for (const f of figs) grid.append(h('img', { src: await blobURL(f.blobId), style: { width: '100%', height: '120px', objectFit: 'cover', cursor: 'pointer', borderRadius: '4px' }, onclick: () => { R.cover.photoBlobId = f.blobId; document.querySelector('.modal-back')?.remove(); save(); renderDoc(); } }));
  if ((await r) === 'none') { R.cover.photoBlobId = null; save(); renderDoc(); }
}

function sectionEl(s) {
  const tag = 'h' + s.level;
  const title = h(tag, { class: 'sec-title' + (s.level === 1 ? ' newpage' : ''), id: 'sec_' + s.id }, h('span', { class: 'num', contenteditable: 'false' }), h('span', { class: 'tt', contenteditable: 'true' }, s.title));
  title.querySelector('.tt').addEventListener('input', (e) => { s.title = e.target.textContent; save(); renumberSoon(); });
  title.querySelector('.tt').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); body.focus(); } });
  const body = h('div', { class: 'sec-body', contenteditable: 'true', 'data-id': s.id, 'data-hint': s.hint || 'Rédigez ici…', html: s.html || '' });
  return h('div', { class: 'sec', 'data-id': s.id }, title, body);
}

async function hydrate(root) {
  for (const img of root.querySelectorAll('img[data-blob]')) if (!img.getAttribute('src')) img.src = await blobURL(img.dataset.blob) || '';
  renderCoverMeta();
}

// ------------------------------------------------------------------ Numérotation automatique
function renumber() {
  const doc = $('#doc');
  // titres 1 / 1.1 / 1.1.1
  const c = [0, 0, 0];
  const toc = $('#toc'); toc.innerHTML = '';
  R.sections.forEach(s => {
    const lv = s.level; c[lv - 1]++; for (let i = lv; i < 3; i++) c[i] = 0;
    s._num = c.slice(0, lv).join('.');
    const el = doc.querySelector('#sec_' + s.id + ' .num'); if (el) el.textContent = s._num + (lv === 1 ? '.' : '');
    toc.append(h('div', { class: 't l' + lv }, h('span', { class: 'n' }, s._num), h('a', { href: '#sec_' + s.id }, s.title)));
  });
  toc.append(h('div', { class: 't l1' }, h('span', { class: 'n' }), h('a', { href: '#biblio' }, 'Références bibliographiques')));
  // figures
  const figNum = new Map(); const lof = $('#lof'); lof.innerHTML = '';
  doc.querySelectorAll('figure.fig').forEach((f, i) => {
    const n = i + 1; figNum.set(f.dataset.fid, n);
    f.querySelector('.fig-num').textContent = 'Figure ' + n;
    lof.append(h('div', { class: 't' }, h('b', {}, 'Figure ' + n + ' –'), h('span', {}, f.querySelector('.fig-cap')?.textContent || '')));
  });
  if (!figNum.size) lof.append(h('p', { class: 'hint' }, 'Aucune figure pour l\'instant.'));
  // tableaux
  const lot = $('#lot'); lot.innerHTML = ''; let tn = 0;
  doc.querySelectorAll('.tab-cap').forEach(t => { tn++; t.querySelector('.tab-num').textContent = 'Tableau ' + tn; lot.append(h('div', { class: 't' }, h('b', {}, 'Tableau ' + tn + ' –'), h('span', {}, t.querySelector('.tab-tx')?.textContent || ''))); });
  $('#lotH').style.display = lot.style.display = tn ? '' : 'none';
  // renvois
  doc.querySelectorAll('.xref').forEach(x => {
    const n = figNum.get(x.dataset.ref);
    x.textContent = n ? (x.dataset.cap === '1' ? 'Figure ' : 'figure ') + n : 'figure ??';
    x.classList.toggle('broken', !n);
  });
  // citations (ordre de première apparition)
  const order = [];
  doc.querySelectorAll('.cite').forEach(ci => { if (!order.includes(ci.dataset.ref)) order.push(ci.dataset.ref); });
  doc.querySelectorAll('.cite').forEach(ci => { const n = order.indexOf(ci.dataset.ref) + 1; ci.textContent = R.refs.find(r => r.id === ci.dataset.ref) ? `[${n}]` : '[?]'; });
  const bl = $('#biblioList'); bl.innerHTML = '';
  const refsSorted = [...order.map(id => R.refs.find(r => r.id === id)).filter(Boolean), ...R.refs.filter(r => !order.includes(r.id))];
  refsSorted.forEach(r => { const n = order.indexOf(r.id) + 1; bl.append(h('li', { class: n ? '' : 'uncited' }, h('span', { class: 'n' }, n ? `[${n}]` : '–'), h('span', {}, r.text))); });
  R._citeOrder = order;
  updateFoot();
}
const renumberSoon = debounce(() => { renumber(); renderOutline(); renderLibSoft(); }, 250);

function updateFoot() {
  let st = document.getElementById('pageStyle');
  if (!st) { st = document.createElement('style'); st.id = 'pageStyle'; document.head.append(st); }
  const txt = ('Sapeurs-Pompiers de la Gironde – RCCI – ' + (P.meta?.affaire || P.name)).replace(/["\\]/g, '');
  st.textContent = `@page { @bottom-left { content: "${txt}"; } } @page :first { @bottom-left { content: none; } }`;
}

// ------------------------------------------------------------------ Sauvegarde
function serialize() {
  const doc = $('#doc');
  for (const s of R.sections) {
    const b = doc.querySelector(`.sec-body[data-id="${s.id}"]`); if (!b) continue;
    s.html = cleanHTML(b);
  }
  const a = doc.querySelector('[data-k="abstract"]'); if (a) R.abstract = cleanHTML(a);
  const k = doc.querySelector('[data-k="keywords"]'); if (k) R.keywords = k.innerHTML;
}
function cleanHTML(el) {
  const c = el.cloneNode(true);
  c.querySelectorAll('img[data-blob]').forEach(i => i.removeAttribute('src'));
  c.querySelectorAll('.focus').forEach(i => i.classList.remove('focus'));
  return c.innerHTML.trim() === '<br>' ? '' : c.innerHTML;
}
const save = debounce(async () => {
  serialize(); R.updatedAt = new Date().toISOString();
  const copy = JSON.parse(JSON.stringify(R)); delete copy._citeOrder;
  copy.sections.forEach(s => delete s._num);
  await backend.saveReport(copy);
  $('#saveState').textContent = 'Enregistré ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}, 700);

// ------------------------------------------------------------------ Insertion
document.addEventListener('selectionchange', () => {
  const s = getSelection(); if (!s.rangeCount) return;
  const n = s.anchorNode; const body = (n?.nodeType === 1 ? n : n?.parentElement)?.closest?.('.sec-body');
  if (body && $('#doc').contains(body)) { lastRange = s.getRangeAt(0).cloneRange(); lastBody = body; }
});
function targetBody() {
  if (lastBody && document.contains(lastBody)) return lastBody;
  return $('#doc').querySelector('.sec-body[data-id]');
}
function insertBlock(node) {
  const body = targetBody(); if (!body) return;
  let ref = null;
  if (lastRange && body.contains(lastRange.startContainer)) {
    ref = lastRange.startContainer; if (ref === body) ref = body.childNodes[lastRange.startOffset - 1] || null;
    while (ref && ref.parentNode !== body) ref = ref.parentNode;
  }
  if (ref) ref.after(node); else if (lastRange && body.contains(lastRange.startContainer)) body.prepend(node); else body.append(node);
  const p = h('p', {}, h('br'));
  if (!node.nextSibling || node.nextSibling.nodeName === 'FIGURE') node.after(p);
  // replacer le curseur après le bloc
  const r = document.createRange(); r.setStart(node.nextSibling, 0); r.collapse(true);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); lastRange = r.cloneRange(); lastBody = body;
  hydrate(node); renumber(); renderOutline(); save(); renderLibSoft();
  node.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
function insertInline(node) {
  const body = targetBody();
  if (!lastRange || !body?.contains(lastRange.startContainer)) { toast('Placez d\'abord le curseur dans le texte'); return; }
  const r = lastRange; r.deleteContents(); r.insertNode(node);
  const sp = document.createTextNode('\u00A0'); node.after(sp);
  const nr = document.createRange(); nr.setStartAfter(sp); nr.collapse(true);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(nr); lastRange = nr.cloneRange();
  renumber(); save();
}
function figureEl(f) {
  return h('figure', { class: 'fig', contenteditable: 'false', 'data-fid': uid('fi'), 'data-fig': f.id },
    h('img', { 'data-blob': f.blobId, alt: f.caption }),
    h('figcaption', {}, h('span', { class: 'fig-num' }, 'Figure'), ' – ', h('span', { class: 'fig-cap', contenteditable: 'true' }, f.caption), ' ', h('span', { class: 'fig-src' }, '(' + (f.source || 'Source : auteur') + ')')),
    h('div', { class: 'fig-tools no-print' },
      ['50', '75', '100'].map(w => h('button', { class: 'btn small', 'data-act': 'w' + w }, w + ' %')),
      h('button', { class: 'btn small', 'data-act': 'up' }, '↑'), h('button', { class: 'btn small', 'data-act': 'down' }, '↓'),
      h('button', { class: 'btn small danger', 'data-act': 'del' }, '✕')));
}
const insertFigure = (f) => insertBlock(figureEl(f));

async function insertXref() {
  const figs = [...$('#doc').querySelectorAll('figure.fig')];
  if (!figs.length) return toast('Aucune figure insérée dans le rapport');
  const list = h('div', { class: 'list' }, figs.map((f, i) => h('button', { class: 'btn', style: { justifyContent: 'flex-start', width: '100%', marginBottom: '4px', whiteSpace: 'normal', textAlign: 'left' }, onclick: () => { document.querySelector('.modal-back')?.remove(); insertInline(h('span', { class: 'xref', contenteditable: 'false', 'data-ref': f.dataset.fid }, 'figure ' + (i + 1))); } }, `Figure ${i + 1} – ${f.querySelector('.fig-cap').textContent}`)));
  modal({ title: 'Renvoi vers une figure', body: list });
}
async function insertCite(refId) {
  if (refId) return insertInline(h('span', { class: 'cite', contenteditable: 'false', 'data-ref': refId }, '[?]'));
  const list = h('div', {}, R.refs.map(r => h('button', { class: 'btn', style: { width: '100%', marginBottom: '4px', whiteSpace: 'normal', textAlign: 'left' }, onclick: () => { document.querySelector('.modal-back')?.remove(); insertCite(r.id); } }, r.text)));
  modal({ title: 'Citer une référence', body: list });
}
async function insertTable(rows, cols, caption, data) {
  const t = h('table', {}, h('thead', {}, h('tr', {}, Array.from({ length: cols }, (_, j) => h('th', {}, data?.[0]?.[j] ?? 'Colonne ' + (j + 1))))),
    h('tbody', {}, Array.from({ length: rows }, (_, i) => h('tr', {}, Array.from({ length: cols }, (_, j) => h('td', {}, data?.[i + 1]?.[j] ?? ' '))))));
  const cap = h('div', { class: 'tab-cap' }, h('span', { class: 'tab-num', contenteditable: 'false' }, 'Tableau'), ' – ', h('span', { class: 'tab-tx' }, caption || 'Titre du tableau'));
  const wrap = h('div', { class: 'tab-wrap' }, cap, t);
  insertBlock(wrap);
}
function pinsTable() {
  const rows = [['N°', 'Localisation', 'Catégorie', 'Constatation', 'Commentaire', 'Photos']];
  for (const { pin, where } of pinList(P)) rows.push([String(pin.num), where, catById(pin.category).label.split(' (')[0], pin.title, pin.text || '', String(pin.attachments?.length || 0)]);
  if (rows.length === 1) return toast('Aucune épingle dans la scène');
  insertTable(rows.length - 1, 6, 'Inventaire des indices et constatations (photos 360° et maquette)', rows);
}

// clics dans le document (outils de figure, renvois)
$('#doc').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) {
    const fig = b.closest('figure'); const a = b.dataset.act;
    if (a.startsWith('w')) { fig.classList.remove('w50', 'w75'); if (a !== 'w100') fig.classList.add(a); }
    if (a === 'up' && fig.previousElementSibling) fig.previousElementSibling.before(fig);
    if (a === 'down' && fig.nextElementSibling) fig.nextElementSibling.after(fig);
    if (a === 'del') fig.remove();
    renumber(); save(); renderLibSoft(); return;
  }
  const x = e.target.closest('.xref');
  if (x) { const f = $('#doc').querySelector(`figure[data-fid="${x.dataset.ref}"]`); if (f) { f.scrollIntoView({ block: 'center', behavior: 'smooth' }); f.classList.add('focus'); setTimeout(() => f.classList.remove('focus'), 1500); } }
});
$('#doc').addEventListener('input', () => { save(); renumberSoon(); });
$('#doc').addEventListener('paste', (e) => {
  const t = e.clipboardData.getData('text/plain'); if (!t) return;
  e.preventDefault(); document.execCommand('insertText', false, t);
});
$('#doc').addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/rcci-fig')) e.preventDefault(); });
$('#doc').addEventListener('drop', (e) => {
  const id = e.dataTransfer.getData('text/rcci-fig'); if (!id) return;
  e.preventDefault();
  const body = e.target.closest('.sec-body[data-id]'); if (!body) return toast('Déposez la figure dans une section');
  const r = document.caretRangeFromPoint?.(e.clientX, e.clientY);
  lastBody = body; lastRange = r && body.contains(r.startContainer) ? r : null;
  const f = P.figures.find(x => x.id === id); if (f) insertFigure(f);
});

// ------------------------------------------------------------------ Barre de mise en forme
function renderFmtBar() {
  const bar = $('#fmtBar'); bar.innerHTML = '';
  const ex = (cmd, val) => () => { document.execCommand(cmd, false, val); save(); };
  const B = (label, fn, title) => h('button', { class: 'btn ghost', title: title || label, onmousedown: (e) => e.preventDefault(), onclick: fn }, label);
  const style = h('select', { title: 'Style de paragraphe', onmousedown: () => {}, onchange: (e) => { restore(); document.execCommand('formatBlock', false, e.target.value); e.target.value = 'p'; save(); } },
    h('option', { value: 'p' }, 'Paragraphe'), h('option', { value: 'h4' }, 'Intertitre'), h('option', { value: 'blockquote' }, 'Citation / déclaration'));
  bar.append(style, h('span', { class: 'div' }),
    B('G', ex('bold'), 'Gras'), B('I', ex('italic'), 'Italique'), B('S', ex('underline'), 'Souligné'),
    B('• Liste', ex('insertUnorderedList')), B('1. Liste', ex('insertOrderedList')), h('span', { class: 'div' }),
    B('🖼 Figure', () => { libTab = 'fig'; renderLib(); }, 'Choisir une figure dans la bibliothèque (à droite)'),
    B('↪ Renvoi figure', insertXref, 'Insère « figure n » qui se met à jour automatiquement'),
    B('[n] Citer', () => insertCite(), 'Citation bibliographique numérotée'),
    B('▦ Tableau', async () => { const r = await prompt('Tableau', [{ key: 'r', label: 'Lignes', type: 'number', value: 3 }, { key: 'c', label: 'Colonnes', type: 'number', value: 3 }, { key: 't', label: 'Titre', value: '' }]); if (r) insertTable(Math.max(1, r.r | 0), Math.max(1, r.c | 0), r.t); }),
    B('▤ Tableau des constatations', pinsTable, 'Liste automatique des épingles de la scène'),
    B('⤓ Saut de page', () => insertBlock(h('div', { class: 'pagebreak', contenteditable: 'false' }))), h('span', { class: 'div' }),
    B('↶', ex('undo'), 'Annuler'), B('↷', ex('redo'), 'Rétablir'));
}
function restore() { if (lastRange) { const s = getSelection(); s.removeAllRanges(); s.addRange(lastRange); } }

// ------------------------------------------------------------------ Plan du rapport (sommaire latéral)
function renderOutline() {
  const ol = $('#outline'); ol.innerHTML = '';
  ol.append(h('h4', {}, 'Plan du rapport'));
  R.sections.forEach((s, i) => {
    const op = (label, title, fn) => h('button', { title, onclick: (e) => { e.stopPropagation(); fn(); } }, label);
    const isEmpty = !s.html && R.sections[i + 1]?.level <= s.level || (!s.html && !R.sections[i + 1]);
    ol.append(h('div', { class: `ol-item l${s.level}` + (isEmpty ? ' empty' : ''), onclick: () => document.getElementById('sec_' + s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
      h('span', { class: 'nb' }, s._num), h('span', { class: 'tx', title: s.title }, s.title),
      h('span', { class: 'ops' },
        op('↑', 'Monter', () => move(i, -1)), op('↓', 'Descendre', () => move(i, 1)),
        op('←', 'Remonter d\'un niveau', () => { s.level = Math.max(1, s.level - 1); rerender(); }),
        op('→', 'Descendre d\'un niveau', () => { s.level = Math.min(3, s.level + 1); rerender(); }),
        op('+', 'Ajouter une section après', () => { R.sections.splice(i + 1, 0, { id: uid('s'), title: 'Nouvelle section', level: s.level, hint: '', html: '' }); rerender(); }),
        op('✕', 'Supprimer', async () => { if (await confirmBox('Supprimer la section', `Supprimer « ${s.title} » et son contenu ?`, 'Supprimer')) { R.sections.splice(i, 1); rerender(); } }))));
  });
  ol.append(h('div', { style: { padding: '8px 6px' } }, h('button', { class: 'btn small', onclick: () => { R.sections.push({ id: uid('s'), title: 'Nouveau chapitre', level: 1, hint: '', html: '' }); rerender(); } }, '+ Chapitre')),
    h('p', { class: 'hint', style: { padding: '0 6px' } }, 'Le point jaune signale une section encore vide. Les numéros de chapitres, figures, tableaux et citations se mettent à jour seuls.'));
}
function move(i, d) { const j = i + d; if (j < 0 || j >= R.sections.length) return; [R.sections[i], R.sections[j]] = [R.sections[j], R.sections[i]]; rerender(); }
function rerender() { serialize(); renderDoc(); save(); }

// ------------------------------------------------------------------ Bibliothèque (droite)
async function renderLib() {
  const lib = $('#lib'); const st = lib.scrollTop; lib.innerHTML = '';
  const tab = (id, label) => h('button', { class: libTab === id ? 'on' : '', onclick: () => { libTab = id; renderLib(); } }, label);
  lib.append(h('div', { class: 'tabs2' }, tab('fig', 'Figures'), tab('pins', 'Indices'), tab('ref', 'Bibliographie')));
  const body = h('div', { class: 'lib-body' }); lib.append(body);
  if (libTab === 'fig') {
    const used = new Map();
    $('#doc').querySelectorAll('figure.fig').forEach((f, i) => { if (!used.has(f.dataset.fig)) used.set(f.dataset.fig, i + 1); });
    body.append(h('p', { class: 'hint' }, 'Glissez une figure dans le texte, ou placez le curseur puis « Insérer ». Les figures proviennent de « Extraire vers le rapport » dans la scène.'));
    if (!P.figures.length) body.append(h('p', {}, h('b', {}, 'Aucune figure pour l\'instant.')));
    for (const f of [...P.figures].reverse()) {
      const img = h('img', { src: await blobURL(f.blobId), draggable: 'true', alt: '' });
      img.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/rcci-fig', f.id); e.dataTransfer.effectAllowed = 'copy'; });
      body.append(h('div', { class: 'figcard' }, img,
        h('div', { class: 'c' }, f.caption, used.has(f.id) ? h('div', { class: 'used' }, '✓ Insérée (Figure ' + used.get(f.id) + ')') : null),
        h('div', { class: 'b' }, h('button', { class: 'btn small primary', onclick: () => insertFigure(f) }, 'Insérer'),
          h('button', { class: 'btn small', onclick: async () => window.open(URL.createObjectURL(await getBlob(f.blobId))) }, 'Agrandir'))));
    }
  } else if (libTab === 'pins') {
    body.append(h('p', { class: 'hint' }, '« Voir » affiche l\'indice dans la fenêtre de la scène. « Figures » y génère les vues correspondantes, qui arrivent ici.'));
    let n = 0;
    for (const { pin, pp, where } of pinList(P)) {
      n++;
      const thumbs = h('div', { class: 'mini-thumbs' });
      for (const a of (pin.attachments || []).slice(0, 4)) blobURL(a).then(u => thumbs.append(h('img', { src: u, alt: '', title: pin.photoInfo?.[a]?.caption || '' })));
      body.append(h('div', { class: 'refitem' },
        h('b', {}, `n° ${pin.num} – ${pin.title}`), h('div', { class: 'hint' }, where + ' · ' + catById(pin.category).label), pin.text ? h('div', {}, pin.text) : null, thumbs,
        h('div', { class: 'b' },
          h('button', { class: 'btn small', onclick: () => channel.postMessage({ type: 'focusPin', projectId, ppId: pp?.id || null, pinId: pin.id }) }, 'Voir'),
          h('button', { class: 'btn small', onclick: () => { channel.postMessage({ type: 'pinToReport', projectId, ppId: pp?.id || null, pinId: pin.id }); toast('Demande envoyée à la scène…'); } }, 'Figures'),
          h('button', { class: 'btn small primary', onclick: () => insertBlock(h('p', {}, h('b', {}, `Indice n° ${pin.num} (${where}) – ${pin.title} : `), pin.text || '')) }, 'Insérer le texte'))));
    }
    if (!n) body.append(h('p', {}, h('b', {}, 'Aucune épingle dans la scène.')));
  } else {
    body.append(h('p', { class: 'hint' }, 'Références au format ISO 690. Numérotation [n] par ordre de première citation. Les références non citées apparaissent à la fin, grisées à l\'écran.'));
    for (const r of R.refs) body.append(h('div', { class: 'refitem' }, r.text, h('div', { class: 'b' },
      h('button', { class: 'btn small primary', onclick: () => insertCite(r.id) }, 'Citer'),
      h('button', { class: 'btn small', onclick: async () => { const x = await prompt('Référence', [{ key: 't', label: 'Référence (NOM, Prénom. Titre. Éd. Lieu : Éditeur, année.)', type: 'textarea', value: r.text }]); if (x) { r.text = x.t; renumber(); save(); renderLib(); } } }, 'Modifier'),
      h('button', { class: 'btn small danger', onclick: () => { R.refs = R.refs.filter(z => z !== r); renumber(); save(); renderLib(); } }, '✕'))));
    body.append(h('button', { class: 'btn small', onclick: async () => { const x = await prompt('Nouvelle référence', [{ key: 't', label: 'Référence', type: 'textarea', value: '' }]); if (x?.t) { R.refs.push({ id: uid('ref'), text: x.t }); renumber(); save(); renderLib(); } } }, '+ Ajouter une référence'));
  }
  lib.scrollTop = st;
}
const renderLibSoft = debounce(renderLib, 300);

// ------------------------------------------------------------------ Export
$('#btnPrint').onclick = () => { serialize(); renumber(); window.print(); };
$('#btnScene').onclick = () => { const w = window.open('index.html?p=' + projectId, 'scene_' + projectId); if (w) w.focus(); else location.href = 'index.html?p=' + projectId; };
$('#btnHtml').onclick = async () => {
  toast('Préparation de l\'export…');
  serialize(); renumber();
  const clone = $('#doc').cloneNode(true);
  clone.querySelectorAll('.fig-tools,.no-print,.cover-img-ph').forEach(e => e.remove());
  clone.querySelectorAll('[contenteditable]').forEach(e => e.removeAttribute('contenteditable'));
  const toData = (b) => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
  for (const img of clone.querySelectorAll('img')) {
    if (img.dataset.blob) { const b = await getBlob(img.dataset.blob); if (b) img.src = await toData(b); }
    else if (img.getAttribute('src')?.startsWith('assets/')) img.src = await toData(await (await fetch(img.getAttribute('src'))).blob());
  }
  const css = (await Promise.all(['css/theme.css', 'css/rapport.css'].map(u => fetch(u).then(r => r.text())))).join('\n');
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${P.name} – Rapport RCCI</title><style>${css}\nbody{display:block;height:auto;overflow:auto;padding:20px 0}${document.getElementById('pageStyle')?.textContent || ''}</style></head><body>${clone.outerHTML}</body></html>`;
  download(new Blob([html], { type: 'text/html' }), (P.name || 'rapport').replace(/[^\w\- ]+/g, '').replace(/\s+/g, '_') + '_rapport.html');
};

// ------------------------------------------------------------------ Synchronisation avec la scène
channel.addEventListener('message', (e) => {
  const d = e.data; if (!d || (d.projectId !== projectId && d.id !== projectId)) return;
  if (d.type === 'figure' || d.type === 'project') { reloadProject(); if (d.type === 'figure' && d.figureId) toast('Nouvelle figure disponible'); }
});
window.addEventListener('beforeunload', () => { serialize(); });

load();
