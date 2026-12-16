# RCCI Scène

Outil web de **modélisation de scènes d'incendie** et de **rédaction de rapports RCCI** (recherche des causes et circonstances d'incendie), aux couleurs des Sapeurs-Pompiers de la Gironde.

Il fonctionne entièrement dans le navigateur : aucune installation, aucune donnée envoyée sur Internet (stockage local IndexedDB).

## Fonctions

### Plan 2D (façon Sweet Home 3D)
- Murs, pièces (murs créés automatiquement), portes, fenêtres, cotes, étiquettes.
- Saisie des longueurs au clavier pendant le tracé (`3.45` puis Entrée), Maj = angles droits, accrochage grille et extrémités.
- **Volumes libres** (meubles, objets, blocs) pour les éléments hors plan.
- **Calque photo** : plan scanné, croquis, vue aérienne… déplacé puis mis à l'échelle sur deux points de distance connue (Alt + clic).
- **Carte des dégâts** : chaque pièce, mur ou volume reçoit un état (non atteint → détruit) pour visualiser la propagation.

### Vue 3D (façon SketchUp pour les volumes)
- Maquette générée automatiquement à partir du plan (ouvertures découpées dans les murs).
- Volumes manipulables directement : déplacer (G), pivoter (R), étirer (S).
- **Calage photo** : une photo est posée devant la maquette ; on règle caméra et focale jusqu'à superposer les arêtes (équivalent de « Adapter une photo »).
- Vue en coupe à 1,10 m, murs semi-transparents, vues enregistrées.
- Les épingles des photos 360° sont projetées sur la maquette.

### Photos 360°
- Points de prise de vue **placés à l'avance** sur le plan (P1, P2…), photo associée ensuite (format équirectangulaire 2:1 : Ricoh Theta, Insta360…).
- Orientation du point réglable (flèche sur le plan ou curseur), navigation d'un point à l'autre par pastilles.
- **Épingles** classées par catégorie (indices de combustion, carbonisation, fusion, électrique, sources, prélèvements…) avec commentaire, photos de détail et **croquis** dessiné sur la vue ou sur fond quadrillé.
- **Relevé de pièce depuis la photo** : on clique les angles au pied des murs ; la hauteur de l'appareil donne l'échelle (distance = h / tan(angle sous l'horizon)). Option angles droits, hauteur sous plafond mesurée sur un angle mur/plafond. La pièce et ses murs sont créés sur le plan, à leur place.
- **Superposition de la maquette** sur la photo pour contrôler le calage.
- **Calage sur la maquette** : les angles des murs (pied en cyan, tête en violet) et les **repères** (losanges jaunes posés sur le plan) apparaissent sur la photo ; on les glisse sur les vrais angles. 1 point cale l'orientation, 2 la position, 3 et plus la hauteur de l'appareil (écart affiché en degrés pour chaque point). Toutes les photos calées sur la même maquette sont de fait calées entre elles.
- **Photo comparée** : seconde photo au même point (avant / après déblaiement…), fondu et alignement.

### Indices et photos d'expertise
- Indices posés **sur la photo 360°** ou **directement sur la maquette 3D** (murs, sols, volumes), numérotation commune.
- Les indices de la maquette apparaissent aussi dans chaque photo 360° calée, et inversement.
- **Photos d'expertise** jointes à chaque indice (glisser-déposer), visionneuse plein écran avec légende par photo ; légendes reprises dans les figures du rapport.

### Rapport (fenêtre séparée, 2e écran)
- Trame pré-remplie suivant la méthode scientifique de la NFPA 921 : introduction, méthodologie, informations préalables, constatations, analyse (zone d'origine, hypothèses, test), conclusion, annexes.
- Page de garde SDIS 33, résumé, sommaire, table des figures, liste des tableaux, bibliographie (ISO 690, numérotation par ordre de citation).
- **Figures numérotées automatiquement** (« Figure n – légende (Source : auteur) ») ; renvois « figure n » mis à jour seuls.
- Bibliothèque de figures alimentée par le bouton « Extraire vers le rapport » (plan, 3D, 360°, croquis) ; glisser-déposer dans le texte.
- Tableau des constatations généré depuis les épingles.
- Impression / PDF (A4, pieds de page avec référence et pagination) et export HTML autonome.

## Utilisation

Ouvrir `index.html` via un serveur web (GitHub Pages, ou en local `python3 -m http.server` puis http://localhost:8000).

Les affaires s'exportent en fichier `.rcci` (archive zip : projet, rapport et images) pour l'archivage ou la transmission, et se réimportent depuis l'écran d'accueil.

## Publication sur GitHub Pages

Settings → Pages → Branch `main`, dossier `/ (root)`. L'outil est alors disponible à l'adresse `https://<compte>.github.io/rcci-scene/`.

## Technique

HTML/CSS/JavaScript sans étape de compilation. Bibliothèques chargées par CDN : [three.js](https://threejs.org) 0.160 (3D, visionneuse 360°) et [JSZip](https://stuk.github.io/jszip/) 3.10 (export .rcci).

| Fichier | Rôle |
|---|---|
| `js/plan2d.js` | Éditeur de plan |
| `js/view3d.js` | Maquette 3D, volumes, calage photo |
| `js/pano.js` | Visionneuse 360°, épingles, relevé de pièce |
| `js/sketch.js` | Croquis / schémas |
| `js/rapport.js` | Rapport, numérotation, bibliographie |
| `js/model.js` | Modèle de données, migration, export .rcci |
| `js/backend.js`, `js/db.js` | Accès aux données (local aujourd'hui, plateforme demain) |

## Vers une plateforme commune

L'architecture est prête pour des comptes enquêteurs et un partage entre services : voir [ARCHITECTURE.md](ARCHITECTURE.md).

## Pistes d'évolution
- Plusieurs niveaux (étages, combles, toiture effondrée).
- Véhicules et modèles complexes ; dessin 3D directement dans la vue 360°.
- Calage photo par points de fuite (calcul automatique de la caméra).
- Import de nuages de points / maillages de photogrammétrie (OBJ, PLY, glTF).
- Export Word / ODT du rapport.
- Export de la géométrie vers FDS.
