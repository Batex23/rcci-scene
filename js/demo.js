// Affaire de démonstration complète (données entièrement fictives) :
// pavillon + garage, carte des dégâts, objets 3D composés, points 360° avec photos de synthèse calées,
// photo « avant sinistre », indices avec photos d'expertise, photo calée sur la maquette, calque cadastral,
// figures et rapport pré-rédigé. Les images sont générées dans le navigateur (aucune photo réelle).
import * as THREE from 'three';
import { newProject, DAMAGE } from './model.js';
import { uid, putBlob } from './db.js';
import { boxPart, cylPart, syncDims } from './mesh.js';
import { worldToLonLat, calibCandidates } from './pano.js';
import { backend } from './backend.js';
import { reportTemplate, NFPA } from './reporttpl.js';

const AUTHOR = 'Enquêteur RCCI (démo)';
const DATE = '2026-11-03T09:30:00.000Z';

export function demoProject() {
  const p = newProject('Démo – Feu de pavillon (fictif)');
  p.demo = true;
  Object.assign(p.meta, { affaire: 'DEMO-2026-0001', adresse: '12 allée des Pins', commune: 'Commune fictive (33)', dateSinistre: '2026-11-02', dateConstat: '2026-11-03', enqueteur: AUTHOR, grade: 'Officier' });
  const W = (ax, ay, bx, by, t = 0.3, damage = 0) => { const w = { id: uid('w'), a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness: t, height: 2.5, damage, color: '#F2EFE9' }; p.walls.push(w); return w; };
  const R = (name, x0, y0, x1, y1, damage) => p.rooms.push({ id: uid('r'), name, points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], damage, floor: '#D8CBB5' });
  const O = (w, type, t, extra = {}) => p.openings.push({ id: uid('o'), type, wallId: w.id, t, ...(type === 'door' ? { width: 0.83, height: 2.04, sill: 0, open: 'gauche' } : { width: 1.2, height: 1.15, sill: 0.95 }), ...extra });
  const V = (name, x, y, w, d, h, color, damage = 0, extra = {}) => { const v = { id: uid('v'), name, kind: 'box', x, y, elev: 0, w, d, h, rot: 0, color, opacity: 1, damage, ...extra }; p.volumes.push(v); return v; };
  const G = (name, x, y, parts, color, damage = 0, extra = {}) => { const v = { id: uid('v'), name, kind: 'group', parts, x, y, elev: 0, w: 0, d: 0, h: 0, rot: 0, color, opacity: 1, damage, ...extra }; syncDims(v); p.volumes.push(v); return v; };
  const named = (part, name) => (part.name = name, part);

  // --- Bâti : pavillon 10 × 8 m + garage accolé 4 × 5 m
  const sud = W(0, 0, 10, 0, 0.3, 1), est = W(10, 0, 10, 8), nord = W(10, 8, 0, 8), ouest = W(0, 8, 0, 0, 0.3, 1);
  const g1 = W(10, 0, 14, 0), g2 = W(14, 0, 14, 5), g3 = W(14, 5, 10, 5);
  const i1 = W(6, 0, 6, 5, 0.1, 2), i2 = W(0, 5, 10, 5, 0.1, 3), i3 = W(3.5, 5, 3.5, 8, 0.1, 1), i4 = W(6, 5, 6, 8, 0.1);
  R('Séjour', 0, 0, 6, 5, 3); R('Cuisine', 6, 0, 10, 5, 2); R('Chambre 1', 0, 5, 3.5, 8, 1); R('Salle d\'eau', 3.5, 5, 6, 8, 1); R('Chambre 2', 6, 5, 10, 8, 1); R('Garage', 10, 0, 14, 5, 1);
  O(sud, 'door', 0.42, { width: 0.9, state: 'secours' }); O(sud, 'window', 0.15, { state: 'brise' }); O(sud, 'window', 0.8);
  O(i1, 'door', 0.75); O(i2, 'door', 0.2); O(i2, 'door', 0.47); O(i2, 'door', 0.75);
  O(ouest, 'window', 0.7, { state: 'brise' }); O(nord, 'window', 0.2); O(nord, 'window', 0.8, { width: 0.6, height: 0.6, sill: 1.5 });
  O(est, 'door', 0.3); O(g1, 'door', 0.5, { width: 2.4, height: 2.1 });

  // --- Mobilier (objets composés de plusieurs pièces, modifiables par double-clic)
  const canape = G('Canapé', 1.6, 3.8, [named(boxPart(2.2, 0.42, 0.9, [0, 0, 0]), 'Assise'), named(boxPart(2.2, 0.45, 0.22, [0, 0.42, 0.34]), 'Dossier'), named(boxPart(0.2, 0.22, 0.9, [-1.0, 0.42, 0]), 'Accoudoir G'), named(boxPart(0.2, 0.22, 0.9, [1.0, 0.42, 0]), 'Accoudoir D')], '#6B4F3A', 4);
  V('Table basse', 1.6, 2.6, 1.1, 0.6, 0.45, '#9C7A55', 3);
  V('Meuble TV', 1.6, 0.45, 1.8, 0.45, 0.55, '#4A3B2E', 3);
  G('Téléviseur', 1.6, 0.45, [named(boxPart(0.3, 0.06, 0.22, [0, 0, 0]), 'Pied'), named(boxPart(0.06, 0.12, 0.04, [0, 0.06, 0]), 'Colonne'), named(boxPart(1.22, 0.72, 0.05, [0, 0.16, 0]), 'Écran')], '#1d1d22', 3, { elev: 0.55 });
  const multi = V('Multiprise (bloc 4 prises)', 2.9, 4.72, 0.32, 0.06, 0.05, '#EDEDED', 3);
  G('Lampadaire', 0.4, 4.55, [named(cylPart(0.14, 0.03, [0, 0, 0], 16), 'Socle'), named(cylPart(0.015, 1.5, [0, 0.03, 0], 8), 'Tige'), named(cylPart(0.2, 0.28, [0, 1.45, 0], 16), 'Abat-jour')], '#2b2b2b', 3);
  G('Table et chaises', 4.3, 2.5, [named(boxPart(1.6, 0.04, 0.9, [0, 0.71, 0]), 'Plateau'), ...[[-0.72, -0.38], [0.72, -0.38], [-0.72, 0.38], [0.72, 0.38]].map(([x, z], i) => named(boxPart(0.06, 0.71, 0.06, [x, 0, z]), 'Pied ' + (i + 1))), named(boxPart(0.42, 0.45, 0.42, [-0.4, 0, -0.75]), 'Chaise 1'), named(boxPart(0.42, 0.45, 0.42, [0.4, 0, 0.75]), 'Chaise 2')], '#9C7A55', 2);
  V('Plan de travail', 8, 0.35, 3.6, 0.6, 0.9, '#C9C2B6', 2);
  V('Plaques de cuisson', 8.6, 0.35, 0.6, 0.5, 0.03, '#111111', 2, { elev: 0.9 });
  V('Réfrigérateur', 9.6, 4.3, 0.6, 0.65, 1.8, '#E8E8E8', 1);
  V('Lit', 1.75, 6.9, 1.4, 1.9, 0.5, '#B9B4AA', 1); V('Armoire', 0.35, 5.9, 0.6, 1.2, 2.0, '#8B6F4E', 1);
  V('Lit', 8, 6.9, 1.6, 2, 0.5, '#B9B4AA', 0);
  // véhicule dans le garage : caisse, habitacle et 4 roues (cylindres couchés)
  const wheel = (cx, cz) => { const c = cylPart(0.32, 0.22, [0, 0, 0], 18); c.verts = c.verts.map(([a, b, d]) => [cx + b - 0.11, 0.32 + a, cz + d]); c.faces = c.faces.map(f => f.slice().reverse()); c.name = 'Roue'; c.color = '#1b1b1b'; return c; };
  G('Véhicule (citadine)', 12, 2.6, [named(boxPart(1.75, 0.7, 4.0, [0, 0.3, 0]), 'Caisse'), named(boxPart(1.6, 0.55, 2.1, [0, 1.0, -0.2]), 'Habitacle'), wheel(-0.85, 1.3), wheel(0.85, 1.3), wheel(-0.85, -1.3), wheel(0.85, -1.3)], '#B22A2A', 1);
  const tableau = V('Tableau électrique', 13.8, 4.2, 0.5, 0.15, 0.65, '#D9D9D9', 0, { elev: 1.3 });
  V('Établi', 13.55, 1.4, 0.6, 1.8, 0.9, '#7E6B52', 0);

  // --- Annotations du plan
  p.labels.push({ id: uid('l'), kind: 'text', x: 2.3, y: 4.55, text: 'Zone d\'origine présumée', size: 13, color: '#CE0019' });
  p.labels.push({ id: uid('l'), kind: 'text', x: 12, y: 4.4, text: 'Tableau électrique', size: 11 });
  p.labels.push({ id: uid('l'), kind: 'dim', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, offset: -0.6 });
  p.labels.push({ id: uid('l'), kind: 'dim', a: { x: 10, y: 0 }, b: { x: 14, y: 0 }, offset: -0.6 });
  p.labels.push({ id: uid('l'), kind: 'dim', a: { x: 0, y: 0 }, b: { x: 0, y: 8 }, offset: 0.6 });
  p.labels.push({ id: uid('l'), kind: 'dim', a: { x: 2.9, y: 4.72 }, b: { x: 2.9, y: 5 }, offset: 0.4 });
  p.landmarks.push({ id: uid('lm'), name: 'Haut chambranle porte séjour', x: 4.2, y: 0, z: 2.04 }, { id: uid('lm'), name: 'Prise murale séjour', x: 2.9, y: 4.95, z: 0.3 });

  // --- Points de vue 360° (les photos de synthèse sont générées à l'ouverture)
  const PP = (num, name, x, y, yaw, label) => { const pp = { id: uid('pp'), num, name, label, x, y, camHeight: 1.6, yaw, photoBlobId: null, pins: [], calib: [] }; p.photoPoints.push(pp); return pp; };
  const P1 = PP(1, 'P1', 3.2, 2.2, Math.PI / 2, 'Séjour'), P2 = PP(2, 'P2', 8, 2.6, Math.PI, 'Cuisine'), P3 = PP(3, 'P3', 5, -2.6, -Math.PI / 2, 'Extérieur, façade sud');
  const P4 = PP(4, 'P4', 11.6, 0.9, Math.PI / 2, 'Garage'), P5 = PP(5, 'P5', 1.9, 6.0, 0, 'Chambre 1');

  // --- Indices (numérotation continue) épinglés dans les photos 360° et sur la maquette
  let num = 0;
  const pin = (cat, title, text, extra = {}) => ({ id: uid('pin'), num: ++num, title, category: cat, text, attachments: [], photoInfo: {}, sketchBlobId: null, createdAt: DATE, author: AUTHOR, ...extra });
  const at = (pp, W, ...a) => { const ll = worldToLonLat(pp, W); const pn = pin(...a, { lon: ll.lon, lat: ll.lat }); pp.pins.push(pn); return pn; };
  at(P3, { x: 1.5, y: 0, z: 2.3 }, 'pattern', 'Panache de suie au-dessus de la baie du séjour', 'Dépôt de suie en forme de panache au-dessus de la baie vitrée (vitrage éclaté). Sortie des fumées chaudes : la baie a joué le rôle d\'exutoire.');
  at(P3, { x: 4.2, y: 0, z: 1.0 }, 'secours', 'Porte d\'entrée ouverte par les secours', 'Effraction de la porte d\'entrée par les sapeurs-pompiers (déclaration du chef d\'agrès). Traces d\'outils à ne pas confondre avec une effraction antérieure.');
  at(P1, { x: 1.2, y: 4.95, z: 1.4 }, 'pattern', 'Indice en V sur le mur nord du séjour', 'Indice en V dont la pointe se situe au droit de l\'angle arrière droit du canapé, à environ 0,30 m du sol. Le plâtre est calciné dans la partie haute du V.');
  const pMulti = at(P1, { x: 2.9, y: 4.72, z: 0.05 }, 'arc', 'Multiprise – perles d\'arc électrique', 'Bloc multiprise fondu derrière le canapé. Deux perles de fusion localisées sur les conducteurs du cordon d\'alimentation (arc électrique). Cordon replié sous le pied du canapé.');
  at(P1, { x: 0.05, y: 2.4, z: 1.3 }, 'ventilation', 'Fenêtre ouest brisée', 'Vitrage éclaté par effet thermique (fissures ondulées, absence de point d\'impact). Apport d\'air dans la phase de développement.');
  at(P1, { x: 6, y: 1.6, z: 1.6 }, 'obs', 'Ligne de démarcation des fumées à 1,60 m', 'Ligne horizontale nette des dépôts de fumée sur la cloison séjour / cuisine, à 1,60 m du sol : hauteur de la couche de fumées chaudes.');
  at(P2, { x: 8.6, y: 0.35, z: 0.95 }, 'source', 'Plaques de cuisson à l\'arrêt (hypothèse écartée)', 'Commandes en position arrêt, aucun récipient, dommages limités au rayonnement depuis le séjour. Source écartée.');
  at(P2, { x: 9.6, y: 4.0, z: 1.2 }, 'obs', 'Réfrigérateur : dépôts de suie, pas de dégât interne', 'Dépôts de suie sur la face avant uniquement. Compresseur intact.');
  const pTab = at(P4, { x: 13.8, y: 4.2, z: 1.6 }, 'arc', 'Tableau électrique : disjoncteur « séjour » déclenché', 'Disjoncteur divisionnaire 16 A du circuit prises du séjour en position déclenchée ; les autres circuits sont enclenchés. Le circuit était donc sous tension au moment du sinistre.');
  at(P5, { x: 1.75, y: 5.05, z: 2.2 }, 'obs', 'Chambre 1 : fumées sous la porte', 'Dépôts de suie en partie haute et sous l\'imposte de la porte : propagation des fumées depuis le séjour, porte fermée.');
  // indices posés sur la maquette 3D
  const p3 = (cat, title, text, pos, normal, on, extra = {}) => { const pn = pin(cat, title, text, { pos, normal, on: on?.kind ? 'volume' : on ? 'wall' : null, onId: on?.id || null, ...extra }); p.pins3d.push(pn); return pn; };
  const pCarbo = p3('carbo', 'Profondeur de carbonisation 18 mm', 'Mesure à la jauge sur la traverse arrière du canapé : 18 mm côté multiprise, 6 mm côté opposé. Gradient décroissant depuis l\'angle arrière droit.', { x: 2.5, y: 4.25, z: 0.6 }, { x: 0, y: 1, z: 0 }, canape);
  p3('prelevement', 'Prélèvement – scellé n° 1', 'Débris de la multiprise et 50 cm de cordon avec les perles de fusion. Conditionné en sac kraft, remis à l\'OPJ.', { x: 2.9, y: 4.72, z: 0.06 }, { x: 0, y: 0, z: 1 }, multi);
  p3('calcination', 'Calcination du plâtre en partie haute', 'Plâtre calciné sur 4 cm en partie haute du mur nord, au-dessus de l\'angle du canapé.', { x: 2.2, y: 4.95, z: 2.3 }, { x: 0, y: -1, z: 0 }, i2);
  p3('fusion', 'Fusion de l\'abat-jour et du luminaire', 'Abat-jour en polymère fondu ; tige métallique intacte. Température atteinte supérieure à 250 °C environ à 1,5 m.', { x: 0.4, y: 4.55, z: 1.6 }, { x: 0, y: 1, z: 0 });

  // --- Vues enregistrées de la maquette
  p.views.push({ id: uid('vw'), name: 'Vue d\'ensemble', pos: [9, 12, 14], target: [6, 0, 3], fov: 50 }, { id: uid('vw'), name: 'Zone d\'origine', pos: [4.6, 2.2, 1.6], target: [2.4, 0.4, 4.4], fov: 50 });
  p.settings.camHeight = 1.6;
  p._demo = { P1: P1.id, P3: P3.id, P4: P4.id, multi: pMulti.id, tab: pTab.id, carbo: pCarbo.id, canape: canape.id, tableau: tableau.id };
  return p;
}

// ----------------------------------------------------------------------------- médias de la démo
const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
const toBlob = (c, type = 'image/jpeg', q = 0.88) => new Promise(r => c.toBlob(r, type, q));

// Photos d'expertise « dessinées » (illustrations de synthèse, clairement signalées comme telles)
function expertPhoto(kind, n) {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d');
  const grad = g.createRadialGradient(600, 420, 80, 600, 450, 800); grad.addColorStop(0, kind === 'tableau' || kind === 'facade' ? '#8c8a86' : '#4a403a'); grad.addColorStop(1, '#16120f');
  g.fillStyle = grad; g.fillRect(0, 0, 1200, 900);
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${rnd() < .5 ? '0,0,0' : '110,95,80'},${rnd() * .35})`; g.fillRect(rnd() * 1200, rnd() * 900, 2 + rnd() * 5, 2 + rnd() * 5); }
  const wire = (pts, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); };
  const bead = (x, y, r) => { const b = g.createRadialGradient(x - r / 3, y - r / 3, 1, x, y, r); b.addColorStop(0, '#ffd9a8'); b.addColorStop(.5, '#c4702e'); b.addColorStop(1, '#4b2410'); g.fillStyle = b; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  if (kind === 'multiprise') {
    g.fillStyle = '#2a2622'; g.beginPath(); g.moveTo(250, 380); g.bezierCurveTo(420, 300, 820, 330, 950, 400); g.bezierCurveTo(990, 520, 880, 560, 700, 560); g.bezierCurveTo(500, 590, 280, 560, 240, 480); g.fill();
    g.fillStyle = '#0d0b0a'; for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(360 + k * 150, 450, 40, 32, 0, 0, 7); g.fill(); }
    wire([[950, 450], [1040, 470], [1120, 520], [1200, 540]], '#b5652a', 9); wire([[950, 470], [1030, 500], [1100, 560]], '#9a5222', 9);
    bead(1100, 560, 16); bead(1062, 488, 12);
  } else if (kind === 'perles') {
    wire([[0, 520], [300, 500], [620, 470]], '#b86a2c', 18); wire([[0, 600], [280, 590], [560, 560]], '#a85d25', 18);
    bead(632, 468, 34); bead(572, 560, 26); g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(0, 540, 1200, 8);
  } else if (kind === 'carbo') {
    g.fillStyle = '#231a14'; g.fillRect(80, 300, 1040, 300);
    g.strokeStyle = '#0a0705'; g.lineWidth = 5; for (let y = 320; y < 600; y += 46) for (let x = 90 + (y % 92 ? 30 : 0); x < 1110; x += 70) g.strokeRect(x, y, 62, 40);
    g.fillStyle = '#c9c9c9'; g.fillRect(560, 120, 10, 330); g.fillStyle = '#e6e6e6'; g.fillRect(520, 100, 90, 30); g.fillStyle = '#111'; g.font = 'bold 22px sans-serif'; g.fillText('18 mm', 530, 123);
  } else if (kind === 'tableau') {
    g.fillStyle = '#e8e6e0'; g.fillRect(200, 140, 800, 600); g.fillStyle = '#cfcac0'; g.fillRect(230, 300, 740, 150); g.fillRect(230, 500, 740, 150);
    for (let r = 0; r < 2; r++) for (let k = 0; k < 9; k++) { const x = 250 + k * 80, y = 310 + r * 200, off = r === 0 && k === 4; g.fillStyle = '#f7f7f4'; g.fillRect(x, y, 64, 130); g.fillStyle = off ? '#1f1f1f' : '#3a6fb6'; g.fillRect(x + 22, off ? y + 75 : y + 25, 20, 32); g.fillStyle = '#333'; g.font = '14px sans-serif'; g.fillText(['16A', '20A', '10A', '16A', '16A', '32A', '20A', '16A', '10A'][k], x + 16, y + 122); }
    g.strokeStyle = '#CE0019'; g.lineWidth = 6; g.strokeRect(560, 296, 88, 158);
    g.fillStyle = '#CE0019'; g.font = 'bold 26px sans-serif'; g.fillText('Prises séjour', 520, 280);
  } else if (kind === 'facade') {
    g.fillStyle = '#e9e4da'; g.fillRect(0, 0, 1200, 900); const s = g.createLinearGradient(0, 640, 0, 60); s.addColorStop(0, 'rgba(20,16,14,.95)'); s.addColorStop(1, 'rgba(20,16,14,0)');
    g.fillStyle = s; g.beginPath(); g.moveTo(380, 640); g.bezierCurveTo(300, 380, 420, 160, 600, 60); g.bezierCurveTo(780, 160, 900, 380, 820, 640); g.fill();
    g.fillStyle = '#0b0b0c'; g.fillRect(380, 560, 440, 340); g.strokeStyle = '#6b6b6b'; g.lineWidth = 12; g.strokeRect(380, 560, 440, 340);
  }
  // témoin métrique, chevalet numéroté, mention « image de synthèse »
  g.fillStyle = '#f4d000'; g.fillRect(60, 800, 400, 34); for (let k = 0; k <= 10; k++) { g.fillStyle = '#111'; g.fillRect(60 + k * 40, 800, 3, k % 5 ? 14 : 24); }
  g.fillStyle = '#111'; g.font = 'bold 18px sans-serif'; g.fillText('10 cm', 420, 828);
  g.fillStyle = '#f4d000'; g.beginPath(); g.moveTo(1060, 150); g.lineTo(1130, 150); g.lineTo(1095, 60); g.fill(); g.fillStyle = '#111'; g.font = 'bold 40px sans-serif'; g.fillText(String(n), 1082, 140);
  g.fillStyle = 'rgba(255,255,255,.75)'; g.font = '16px sans-serif'; g.fillText('Image de synthèse – affaire de démonstration', 760, 880);
  return toBlob(c);
}

// Rendu d'une photo 360° équirectangulaire depuis la maquette (photo de synthèse parfaitement calée)
async function render360(V, pp, scene, { sky }) {
  const r = V.renderer, crt = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType });
  const cc = new THREE.CubeCamera(0.05, 300, crt); cc.position.set(pp.x, pp.camHeight, pp.y); scene.add(cc);
  const bg = scene.background; scene.background = new THREE.Color(sky);
  cc.update(r, scene); scene.background = bg; scene.remove(cc);
  const mat = new THREE.ShaderMaterial({
    uniforms: { cube: { value: crt.texture }, yaw: { value: pp.yaw } }, depthTest: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform samplerCube cube; uniform float yaw; varying vec2 vUv; const float PI = 3.141592653589793;
      void main(){ float lon = (vUv.x - 0.5) * 2.0 * PI, lat = (vUv.y - 0.5) * PI; vec3 d = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
        float c = cos(yaw), s = sin(yaw); gl_FragColor = textureCube(cube, vec3(d.x * c - d.z * s, d.y, d.x * s + d.z * c));
        #include <colorspace_fragment>
      }` });
  const sc = new THREE.Scene(); sc.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  const pr = r.getPixelRatio(), size = r.getSize(new THREE.Vector2());
  r.setPixelRatio(1); r.setSize(2048, 1024, false); r.render(sc, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
  const blob = await toBlob(r.domElement);
  r.setPixelRatio(pr); r.setSize(size.x, size.y, false);
  crt.dispose(); mat.dispose();
  return blob;
}
// Vue perspective (photo « normale ») rendue depuis la maquette ; renvoie l'image et la caméra exacte (photo calée)
async function renderShot(V, scene, eye, target, fov = 60) {
  const r = V.renderer, cam = new THREE.PerspectiveCamera(fov, 4 / 3, 0.05, 300);
  cam.position.set(...eye); cam.lookAt(new THREE.Vector3(...target)); cam.updateMatrixWorld();
  const pr = r.getPixelRatio(), size = r.getSize(new THREE.Vector2());
  r.setPixelRatio(1); r.setSize(1200, 900, false); r.render(scene, cam);
  const blob = await toBlob(r.domElement);
  r.setPixelRatio(pr); r.setSize(size.x, size.y, false);
  return { blob, cam: { pos: cam.position.toArray(), quat: cam.quaternion.toArray(), fov, aspect: 4 / 3 } };
}
// Plafonds (suie selon les dégâts) et sol extérieur, le temps des rendus
function extras(p, before) {
  const g = new THREE.Group();
  for (const r of p.rooms) {
    const shape = new THREE.Shape(r.points.map(q => new THREE.Vector2(q.x, q.y))), geo = new THREE.ShapeGeometry(shape); geo.rotateX(Math.PI / 2);
    const col = before ? '#F4F2EE' : ['#EEEBE6', '#9d958c', '#4d4540', '#221d1a', '#141110'][r.damage || 0];
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col, roughness: 1, side: THREE.DoubleSide })); m.position.y = 2.5; g.add(m);
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#7d8a63', roughness: 1 }));
  ground.position.set(7, -0.01, 4); ground.receiveShadow = true; g.add(ground);
  const drive = new THREE.Mesh(new THREE.PlaneGeometry(4, 8).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#9b9790', roughness: 1 })); drive.position.set(12, -0.005, -4); g.add(drive);
  g.add(new THREE.AmbientLight('#ffffff', 0.55));
  return g;
}
function calibFor(p, pp) {
  const C = calibCandidates(p).map(c => ({ c, ll: worldToLonLat(pp, c.W) })).filter(o => o.ll.d > 1 && o.ll.d < 7 && Math.abs(o.ll.lat) < 1.1);
  C.sort((a, b) => a.ll.d - b.ll.d);
  const out = []; for (const o of C) { if (out.some(x => Math.abs(x.lon - o.ll.lon) < 0.35)) continue; out.push({ key: o.c.key, W: { ...o.c.W }, lon: o.ll.lon, lat: o.ll.lat, name: o.c.name || null }); if (out.length >= 4) break; }
  return out;
}
const figHTML = (f, w = 100, fid = uid('fi')) => `<figure class="fig" contenteditable="false" data-fid="${fid}" data-fig="${f.id}" style="width:${w}%"><img data-blob="${f.blobId}" alt=""><figcaption><span class="fig-num">Figure</span> – <span class="fig-cap" contenteditable="true">${f.caption}</span> <span class="fig-src">(${f.source})</span></figcaption><div class="fig-tools no-print">${['50', '75', '100'].map(x => `<button class="btn small" data-act="w${x}">${x} %</button>`).join('')}<button class="btn small" data-act="up">↑</button><button class="btn small" data-act="down">↓</button><button class="btn small danger" data-act="del">✕</button></div></figure>`;

// Génère toutes les images de la démo dans le navigateur, puis enregistre l'affaire et son rapport
export async function buildDemoMedia(app, progress = () => {}) {
  const p = app.p, V = app.v3, D = p._demo || {};
  const fig = (blobId, caption, kind, ref = {}) => { const f = { id: uid('f'), blobId, caption, source: 'Source : auteur (image de synthèse)', kind, ref, createdAt: DATE }; p.figures.push(f); return f; };
  const allPins = [...p.photoPoints.flatMap(pp => pp.pins), ...p.pins3d], byId = (id) => allPins.find(x => x.id === id);
  const attach = async (pin, kind, caption) => { const id = await putBlob(await expertPhoto(kind, pin.num)); pin.attachments.push(id); pin.photoInfo[id] = { caption }; return id; };

  progress('Photos d\'expertise…');
  await attach(byId(D.multi), 'multiprise', 'Multiprise fondue en place, avant prélèvement');
  await attach(byId(D.multi), 'perles', 'Perles de fusion sur le cordon d\'alimentation');
  await attach(byId(D.tab), 'tableau', 'Disjoncteur « prises séjour » en position déclenchée');
  await attach(byId(D.carbo), 'carbo', 'Mesure de la profondeur de carbonisation à la jauge');
  await attach(p.photoPoints[2].pins[0], 'facade', 'Panache de suie au-dessus de la baie');

  // rendus depuis la maquette : sans repères, avec plafonds et sol
  const saved = { noMarkers: V.noMarkers, grid: V.grid.visible };
  V.noMarkers = true; V.grid.visible = false; V.tc.visible = false; V.hl.visible = false;
  const shoot = async (before, fn) => {
    // rendu « photo » : teintes réelles noircies selon les dégâts (au lieu des couleurs de la carte des dégâts)
    const dmg = [...p.walls, ...p.rooms, ...p.volumes].map(o => [o, o.damage, o.color, o.floor]);
    const soot = (hex, d) => { const k = before ? 0 : [0, .3, .55, .8, .9][d || 0], c = new THREE.Color(hex || '#cccccc').lerp(new THREE.Color('#1a1512'), k); return '#' + c.getHexString(); };
    dmg.forEach(([o, d]) => { if (o.points) o.floor = soot(o.floor, d); else o.color = soot(o.color, d); o.damage = 0; });
    V.rebuild(); const ex = extras(p, before); V.scene.add(ex);
    try { return await fn(); } finally { V.scene.remove(ex); ex.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); dmg.forEach(([o, d, c, f]) => { o.damage = d; o.color = c; if (o.points) o.floor = f; }); }
  };
  await shoot(false, async () => {
    for (const [i, pp] of p.photoPoints.entries()) {
      progress(`Photo 360° de synthèse ${i + 1}/${p.photoPoints.length}…`);
      pp.photoBlobId = await putBlob(await render360(V, pp, V.scene, { sky: '#a9c6e4' }));
      pp.fileName = `${pp.name}_synthese.jpg`; pp.calib = calibFor(p, pp);
    }
  });
  progress('Photo « avant sinistre »…');
  const P1 = p.photoPoints.find(x => x.id === D.P1);
  await shoot(true, async () => { P1.compare = { blobId: await putBlob(await render360(V, P1, V.scene, { sky: '#a9c6e4' })), label: 'Avant sinistre (annonce immobilière)', mix: 0, offset: 0 }; });

  progress('Photos libres et figures…');
  let s1, s2, s3, s4;
  await shoot(false, async () => {
    s1 = await renderShot(V, V.scene, [4.4, 1.55, 0.6], [2.3, 0.6, 4.4], 62);          // vue vers la zone d'origine (photo calée)
    s2 = await renderShot(V, V.scene, [12.2, 1.6, -1.2], [12, 0.8, 2.6], 60);           // garage
    s3 = await renderShot(V, V.scene, [16, 14, 16], [6, 0, 3], 45);                     // vue d'ensemble
    s4 = await renderShot(V, V.scene, [7, 22, 4.01], [7, 0, 4], 40);                    // dessus : carte des dégâts
  });
  const ph1 = { id: uid('ph'), blobId: await putBlob(s1.blob), name: 'IMG_0412 – séjour vers le canapé', date: DATE, caption: 'Vue depuis l\'entrée vers la zone d\'origine. Photo calée sur la maquette.', x: s1.cam.pos[0], y: s1.cam.pos[2], yaw: null, cam: s1.cam, calib: [], is360: false };
  const ph2 = { id: uid('ph'), blobId: await putBlob(s2.blob), name: 'IMG_0420 – garage', date: DATE, caption: 'Garage : véhicule peu atteint, tableau électrique au fond à droite.', x: s2.cam.pos[0], y: s2.cam.pos[2], yaw: null, cam: null, calib: [], is360: false };
  const ph3 = { id: uid('ph'), blobId: await putBlob(await expertPhoto('tableau', 9)), name: 'IMG_0425 – tableau (détail)', date: DATE, caption: 'Détail du tableau électrique (non localisée : à placer sur le plan).', x: null, y: null, yaw: null, cam: null, calib: [], is360: false };
  p.photos.push(ph1, ph2, ph3);

  const fOverview = fig(await putBlob(s3.blob), 'Vue d\'ensemble de la maquette du pavillon et du garage', '3d');
  const fDamage = fig(await putBlob(s4.blob), 'Carte des dégâts (vue de dessus) : du non atteint (clair) au détruit (brun foncé)', '3d');
  const fOrigin = fig(ph1.blobId, 'Zone d\'origine vue depuis l\'entrée du séjour (photo calée sur la maquette)', 'photo');
  const multi = byId(D.multi), tab = byId(D.tab), carbo = byId(D.carbo);
  const fMulti = fig(multi.attachments[0], 'Multiprise fondue derrière le canapé – indice n° ' + multi.num, 'photo', { pinId: multi.id });
  const fBeads = fig(multi.attachments[1], 'Perles de fusion sur le cordon de la multiprise – indice n° ' + multi.num, 'photo', { pinId: multi.id });
  const fTab = fig(tab.attachments[0], 'Disjoncteur du circuit « prises séjour » déclenché – indice n° ' + tab.num, 'photo', { pinId: tab.id });
  const fCarbo = fig(carbo.attachments[0], 'Profondeur de carbonisation mesurée sur la traverse du canapé – indice n° ' + carbo.num, 'photo', { pinId: carbo.id });

  // calque « plan cadastral » sous le plan
  const cv = document.createElement('canvas'); cv.width = 1100; cv.height = 900; const g = cv.getContext('2d');
  g.fillStyle = '#fbf8ef'; g.fillRect(0, 0, 1100, 900); g.strokeStyle = '#c18a3a'; g.lineWidth = 3; g.strokeRect(100, 120, 900, 700);
  g.setLineDash([12, 8]); g.beginPath(); g.moveTo(100, 470); g.lineTo(0, 470); g.moveTo(1000, 470); g.lineTo(1100, 470); g.stroke(); g.setLineDash([]);
  g.fillStyle = 'rgba(193,138,58,.25)'; g.fillRect(250, 250, 500, 400); g.fillRect(750, 250, 200, 250);
  g.fillStyle = '#7a5520'; g.font = 'bold 34px serif'; g.fillText('Parcelle AB 123 (fictive)', 320, 200); g.font = '24px serif'; g.fillText('Allée des Pins', 440, 880);
  const lb = await putBlob(await toBlob(cv, 'image/png'));
  const s = 0.02; // 1 px = 2 cm ; le bâti (250,250) px ↔ (0,0) m
  p.layers.push({ id: uid('ly'), name: 'Plan cadastral (fictif)', kind: 'plan', blobId: lb, opacity: 0.55, visible: true, locked: true, show3d: false, H: [s, 0, -5, 0, s, -5, 0, 0, 1], off: { x: 0, y: 0 }, anchors: [] });

  V.noMarkers = saved.noMarkers; V.grid.visible = saved.grid; V.tc.visible = true; V.hl.visible = true; V.dirty = true;
  delete p._demo;
  await app._save();

  // rapport pré-rédigé
  progress('Rapport…');
  const R = reportTemplate(p.id);
  R.cover.photoBlobId = fOverview.blobId;
  R.cover.fields = { affaire: p.meta.affaire, adresse: `${p.meta.adresse}, ${p.meta.commune}`, enqueteur: AUTHOR };
  R.abstract = 'Feu d\'habitation survenu de nuit dans le séjour d\'un pavillon de plain-pied. Les indices de combustion et de propagation convergent vers l\'angle arrière droit du canapé, où se trouvait une multiprise alimentée. Des perles d\'arc électrique sur son cordon et le déclenchement du seul disjoncteur du circuit concerné conduisent à retenir une cause accidentelle d\'origine électrique (affaire fictive de démonstration).';
  R.keywords = 'feu d\'habitation ; multiprise ; arc électrique ; NFPA 921 ; démonstration';
  const ovFid = uid('fi');
  const set = (title, html) => { const sec = R.sections.find(x => x.title === title); if (sec) sec.html = html; };
  set('Cadre de la mission', '<p>Sollicitation du COS le 2 novembre 2026 à 23 h 40 pour un feu de pavillon éteint, à la demande de l\'OPJ de permanence. Constatations réalisées le 3 novembre 2026 de 9 h à 12 h. <em>Affaire entièrement fictive, créée pour la démonstration de l\'outil.</em></p>');
  set('Chronologie de l\'alerte et de l\'intervention', '<p>Appel du voisin à 22 h 58 (fumées sortant de la baie du séjour). Arrivée du FPT à 23 h 09 : séjour embrasé, fumées dans tout le pavillon. Ouverture de la porte d\'entrée par effraction, attaque à la lance depuis l\'entrée, feu éteint à 23 h 25.</p>');
  set('Description du bâtiment et de son environnement', `<p>Pavillon de plain-pied de 10 × 8 m en maçonnerie, avec garage accolé de 4 × 5 m. Le plan et la maquette 3D ont été restitués à partir des relevés et des photos 360° (<span class="xref" contenteditable="false" data-ref="${ovFid}">figure 1</span>).</p>${figHTML(fOverview, 75, ovFid)}`);
  set('Examen extérieur', '<p>La façade sud présente un panache de suie au-dessus de la baie du séjour, dont le vitrage a éclaté. La porte d\'entrée a été ouverte par les secours. Les autres façades sont seulement noircies au droit des ouvrants.</p>');
  set('Examen intérieur', `<p>Les dommages croissent depuis les chambres (dépôts de suie) vers le séjour, où les dégâts sont maximaux autour du canapé (carte des dégâts).</p>${figHTML(fDamage, 75)}${figHTML(fOrigin, 75)}`);
  set('Indices de combustion et de propagation', `<p>Un indice en V sur le mur nord du séjour a sa pointe au droit de l\'angle arrière droit du canapé. La profondeur de carbonisation de la traverse du canapé décroît depuis cet angle (18 mm contre 6 mm). La ligne de démarcation des fumées se situe à 1,60 m.</p>${figHTML(fCarbo, 50)}`);
  set('Examen des sources d\'énergie et des équipements', `<p>Une multiprise alimentée se trouvait derrière le canapé, son cordon replié sous le pied. Deux perles de fusion sont présentes sur les conducteurs. Au tableau, seul le disjoncteur du circuit « prises séjour » est déclenché. Les plaques de cuisson étaient à l\'arrêt.</p>${figHTML(fMulti, 50)}${figHTML(fBeads, 50)}${figHTML(fTab, 50)}`);
  set('Prélèvements et scellés', '<p>Scellé n° 1 : débris de la multiprise et 50 cm de cordon portant les perles de fusion, remis à l\'OPJ.</p>');
  set('Détermination de la zone d\'origine', '<p>La convergence de l\'indice en V, du gradient de carbonisation, de la calcination du plâtre et de la carte des dégâts désigne l\'angle arrière droit du canapé comme zone d\'origine.</p>');
  set('Hypothèses de cause', `<p>H1 – défaillance électrique de la multiprise ou de son cordon écrasé ; H2 – feu de cuisson propagé au séjour ; H3 – acte volontaire.</p><p>H2 est écartée (plaques à l\'arrêt, dommages limités en cuisine). H3 n\'est étayée par aucun indice (pas de foyer multiple, pas d\'effraction antérieure). H1 est compatible avec l\'ensemble des données, conformément à la démarche de la NFPA 921 <span class="cite" contenteditable="false" data-ref="${NFPA}">[1]</span>.</p>`);
  set('Conclusion', '<p>Zone d\'origine : angle arrière droit du canapé du séjour. Cause retenue : accidentelle, d\'origine électrique (échauffement puis arc sur le cordon écrasé de la multiprise). Niveau de certitude : probable. <em>Conclusion fictive de démonstration.</em></p>');
  await backend.saveReport(R);
  progress('');
}

export { DAMAGE };
