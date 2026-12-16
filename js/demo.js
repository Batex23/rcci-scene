// Affaire de démonstration : pavillon de plain-pied (données fictives)
import { newProject } from './model.js';
import { uid } from './db.js';

export function demoProject() {
  const p = newProject('Démo – Feu de pavillon (fictif)');
  Object.assign(p.meta, { affaire: 'DEMO-0001', adresse: '12 allée des Pins', commune: 'Commune fictive (33)', dateSinistre: '2026-11-03', enqueteur: 'Enquêteur RCCI', grade: 'Officier', });
  const W = (ax, ay, bx, by, t = 0.3, damage = 0) => { const w = { id: uid('w'), a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness: t, height: 2.5, damage, color: '#F2EFE9' }; p.walls.push(w); return w; };
  const R = (name, x0, y0, x1, y1, damage) => p.rooms.push({ id: uid('r'), name, points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], damage, floor: '#D8CBB5' });
  const O = (w, type, t, extra = {}) => p.openings.push({ id: uid('o'), type, wallId: w.id, t, ...(type === 'door' ? { width: 0.83, height: 2.04, sill: 0, open: 'gauche' } : { width: 1.2, height: 1.15, sill: 0.95 }), ...extra });
  const V = (name, x, y, w, d, h, color, damage = 0, extra = {}) => p.volumes.push({ id: uid('v'), name, kind: 'box', x, y, elev: 0, w, d, h, rot: 0, color, opacity: 1, damage, ...extra });

  const sud = W(0, 0, 10, 0), est = W(10, 0, 10, 8), nord = W(10, 8, 0, 8), ouest = W(0, 8, 0, 0);
  const i1 = W(6, 0, 6, 5, 0.1, 2), i2 = W(0, 5, 10, 5, 0.1, 1), i3 = W(3.5, 5, 3.5, 8, 0.1), i4 = W(6, 5, 6, 8, 0.1);
  R('Séjour', 0, 0, 6, 5, 3); R('Cuisine', 6, 0, 10, 5, 2); R('Chambre 1', 0, 5, 3.5, 8, 1); R('Salle d\'eau', 3.5, 5, 6, 8, 1); R('Chambre 2', 6, 5, 10, 8, 1);
  O(sud, 'door', 0.42, { width: 0.9, state: 'secours' }); O(sud, 'window', 0.15, { state: 'brise' }); O(sud, 'window', 0.8);
  O(i1, 'door', 0.75); O(i2, 'door', 0.2); O(i2, 'door', 0.47); O(i2, 'door', 0.75);
  O(ouest, 'window', 0.7, { state: 'brise' }); O(est, 'window', 0.3); O(nord, 'window', 0.2); O(nord, 'window', 0.8, { width: 0.6, height: 0.6, sill: 1.5 });
  V('Canapé', 1.6, 3.8, 2.2, 0.9, 0.85, '#6B4F3A', 4); V('Table basse', 1.6, 2.6, 1.1, 0.6, 0.45, '#9C7A55', 3);
  V('Meuble TV', 1.6, 0.45, 1.8, 0.45, 0.55, '#4A3B2E', 3); V('Table', 4.3, 2.5, 1.6, 0.9, 0.75, '#9C7A55', 2);
  V('Plan de travail', 8, 0.35, 3.6, 0.6, 0.9, '#C9C2B6', 2); V('Réfrigérateur', 9.6, 4.3, 0.6, 0.65, 1.8, '#E8E8E8', 1);
  V('Lit', 1.75, 6.9, 1.4, 1.9, 0.5, '#B9B4AA', 1); V('Lit', 8, 6.9, 1.6, 2, 0.5, '#B9B4AA', 0);
  p.labels.push({ id: uid('l'), kind: 'text', x: 1.6, y: 4.6, text: 'Zone de départ présumée', size: 13, color: '#CE0019' });
  p.labels.push({ id: uid('l'), kind: 'dim', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, offset: -0.6 });
  p.photoPoints.push({ id: uid('pp'), num: 1, name: 'P1', x: 3.2, y: 2.2, camHeight: 1.6, yaw: Math.PI / 2, photoBlobId: null, pins: [] });
  p.photoPoints.push({ id: uid('pp'), num: 2, name: 'P2', x: 8, y: 2.6, camHeight: 1.6, yaw: Math.PI, photoBlobId: null, pins: [] });
  p.photoPoints.push({ id: uid('pp'), num: 3, name: 'P3', x: 5, y: -2, camHeight: 1.6, yaw: Math.PI / 2, photoBlobId: null, pins: [] });
  return p;
}
