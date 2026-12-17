// Trame du rapport RCCI (NFPA 921) : partagée par la fenêtre rapport et l'affaire de démonstration
import { uid } from './db.js';

export const NFPA = 'ref_nfpa921';
export function reportTemplate(projectId) {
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

