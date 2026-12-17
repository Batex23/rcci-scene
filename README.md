# RCCI Scène

Outil web de **modélisation de scènes d'incendie** et de **rédaction de rapports RCCI** (recherche des causes et circonstances d'incendie), aux couleurs des Sapeurs-Pompiers de la Gironde.

Il fonctionne entièrement dans le navigateur : aucune installation, aucune donnée envoyée sur Internet (stockage local IndexedDB).

## Fonctions

### Plan 2D (tracé façon SketchUp)
- Murs : clic-clic ou appuyer-glisser-relâcher. Inférences en couleur : axe X (rouge), axe Y (vert), perpendiculaire / parallèle au segment précédent ou à un mur en biais (violet), extrémité, milieu, alignement avec un point existant.
- **Maj** verrouille la direction en cours ; **→** verrouille l'axe X, **←** l'axe Y.
- **Saisie des cotes** en bas à droite : tapez `3,45` puis Entrée pendant un tracé ; `4,5;3,2` pour une pièce rectangle ou un volume (`l;p;h`).
- Pièce rectangle (2 clics), pièce libre (angles droits proposés automatiquement), portes, fenêtres, cotes, étiquettes, **volumes libres**.
- Chaque outil revient en **navigation** une fois l'objet créé (Espace ou Échap à tout moment).
- **Calques** multiples (plans scannés, photos, vues aériennes, photos de drone) : nom, opacité, ordre, verrouillage, affichage au sol en 3D. Calage par **ancrages** (point du calque → position réelle) : 2 points = échelle et rotation, 3 = affine, 4 et plus = correction de perspective ; **redressement** d'un plan photographié de biais en cliquant les 4 angles d'un rectangle connu ; mise à l'échelle sur 2 points.
- **Carte des dégâts** : chaque pièce, mur ou volume reçoit un état (non atteint → détruit) pour visualiser la propagation.

### Vue 3D (façon SketchUp pour les volumes)
- Navigation SketchUp : **clic molette = orbite**, Maj + clic molette = panoramique, molette = zoom vers le curseur.
- Maquette générée automatiquement à partir du plan (ouvertures découpées dans les murs).
- Volumes manipulables directement : déplacer (G), pivoter (R), étirer (S).
- **Calage photo** : une photo est posée devant la maquette ; on règle caméra et focale jusqu'à superposer les arêtes (équivalent de « Adapter une photo »).
- Vue en coupe à 1,10 m, murs semi-transparents, vues enregistrées.
- Les épingles des photos 360° sont projetées sur la maquette.

### Modélisation 3D (façon SketchUp / Blender)
- **Palette d'outils en bas de la vue 3D** : Sélection (Espace), Ligne (L), Arc (A), Rectangle (R), Cercle (C), Pousser/tirer (P), Déplacer (M), Pivoter (Q), Échelle (S), Diviser (D), Gomme (E). Le panneau de gauche ne garde que la caméra et Annuler/Rétablir.
- **Tracer directement dans la maquette** : un premier clic au sol crée un nouvel objet ; un clic sur un objet existant le modifie. Accroches façon SketchUp : extrémité, milieu, sur l'arête, axes rouge/vert/bleu, parallèle/perpendiculaire au bord, sur la face.
- **Ligne** : une boucle fermée crée une face ; une ligne qui va d'un bord à l'autre d'une face la **coupe en deux**. Double-clic ou Entrée pour finir.
- **Rectangle / cercle / arc** : dimensions tapées au clavier pendant le tracé (« 1,2;0,6 », rayon « 0,25 », flèche de l'arc).
- **Pousser/tirer** : glisser ou clic-clic, puis taper la distance exacte ; Ctrl pour extruder une nouvelle partie.
- **Déplacer** sommets, arêtes, faces ou pièces (façon Blender) ; **Ctrl + Déplacer = copie**, puis **« *3 »** pour 3 copies à intervalle régulier ou **« /3 »** pour 3 copies réparties sur la distance.
- **Flèches du clavier (comme SketchUp)** : → bloque sur l'axe X (rouge), ← sur l'axe Y (vert), ↑ sur l'axe Z (bleu, vertical), ↓ ou la même flèche libère. Pour Ligne, Arc et Déplacer, la direction est bloquée ; pour Rectangle et Cercle, le tracé se fait dans le plan perpendiculaire (↑ = au sol, → / ← = plan vertical).
- **Diviser** une arête en n segments (« /4 » au clavier ou champ de la palette) ; **Gomme** sur une arête pour fusionner deux faces du même plan.
- **Double-clic sur un objet** : il est isolé comme un groupe SketchUp ; « Terminer l'objet » ou Échap pour sortir. + Bloc, + Cylindre, + Prisme pour composer téléviseur, meuble, poutre, véhicule…

### Retouche d'un objet dans la photo 360°
- **La palette de modélisation est aussi en bas de la vue 360°** : choisir un outil passe en « modélisation dans la photo » — la caméra se place exactement au point de prise de vue, la photo sert de fond et la maquette est translucide par-dessus. Tous les outils (ligne, rectangle, pousser/tirer, déplacer, copies…) y fonctionnent ; glisser pour regarder autour, molette pour zoomer, « Retour à la photo » pour revenir.
- **Double-clic sur les arêtes d'un objet** dans la vue 360° (photo calée) : l'objet passe en rouge avec des poignées.
- Ronds blancs = sommets, carrés = milieux d'arêtes, rond orange = hauteur, carré bleu = tout l'objet. **Maj** pendant le glissement = déplacement vertical.
- On fait coïncider l'objet avec la photo, puis Échap, double-clic dans le vide ou « Terminer ». « Modifier en 3D » ouvre l'objet dans la vue 3D.

### Photos 360°
- Points de prise de vue **placés à l'avance** sur le plan (P1, P2…), photo associée ensuite (format équirectangulaire 2:1 : Ricoh Theta, Insta360…).
- Orientation du point réglable (flèche sur le plan ou curseur), navigation d'un point à l'autre par pastilles.
- **Épingles** classées par catégorie (indices de combustion, carbonisation, fusion, électrique, sources, prélèvements…) avec commentaire, photos de détail et **croquis** dessiné sur la vue ou sur fond quadrillé.
- **Relevé de pièce depuis la photo** : on clique les angles au pied des murs ; la hauteur de l'appareil donne l'échelle (distance = h / tan(angle sous l'horizon)). Option angles droits, hauteur sous plafond mesurée sur un angle mur/plafond. La pièce et ses murs sont créés sur le plan, à leur place.
- **Superposition de la maquette** sur la photo pour contrôler le calage.
- **Calage sur la maquette** : les angles des murs (pied en cyan, tête en violet) et les **repères** (losanges jaunes posés sur le plan) apparaissent sur la photo ; on les glisse sur les vrais angles. 1 point cale l'orientation, 2 la position, 3 et plus la hauteur de l'appareil (écart affiché en degrés pour chaque point). Toutes les photos calées sur la même maquette sont de fait calées entre elles.
- **Objet 3D dessiné dans la photo** : 2 angles au pied de l'objet, un point du côté opposé, puis le sommet → le volume est créé dans la maquette, cotes affichées en direct.
- Cotes en direct pendant le relevé de pièce ; arêtes verticales des volumes superposées à la photo.
- **Photo comparée** : seconde photo au même point (avant / après déblaiement…), fondu et alignement.

### Onglet Photos
- Liste de toutes les photos de l'affaire (360°, photos d'expertise des indices, photos libres) avec **commentaire modifiable**, **localisation** et date ; recherche et filtres.
- Un clic sur une miniature ouvre la **vue 360° la plus proche, tournée vers la photo**.
- Photos libres : import par glisser-déposer, **localisation sur le plan** (position + direction), **calage sur la maquette** (on glisse les angles de la maquette sur la photo : position, orientation et focale de l'appareil sont calculées), ouverture dans la 3D au point de vue exact de la photo.
- **Annotation** de toute photo 2D (l'original est conservé).

### Croquis
- Formes **modifiables à tout moment** : sélection, déplacement, poignées, changement de couleur/épaisseur, texte modifiable sur place, suppression.
- **Croquis 3D** dans la perspective de l'image (vue 3D, photo 360° calée, photo classique calée) : ligne au sol, rectangle au sol, panneau vertical, boîte 3D, avec cotes réelles et grille au sol.
- Les croquis restent vectoriels et se reprennent plus tard.

### Indices et photos d'expertise
- **Clic** sur un indice : sa fiche avec ses photos ; **double-clic** : la photo 360° (le point Px) tournée vers l'indice.
- Indices posés **sur la photo 360°** ou **directement sur la maquette 3D** (murs, sols, volumes), numérotation commune.
- Les indices de la maquette apparaissent aussi dans chaque photo 360° calée, et inversement.
- Un clic sur un indice ouvre directement sa **fiche avec ses photos** (ou la vue 360° correspondante).
- **Photos d'expertise** jointes à chaque indice (glisser-déposer), visionneuse plein écran avec légende par photo ; légendes reprises dans les figures du rapport.

### Rapport (fenêtre séparée, 2e écran)
- Trame pré-remplie suivant la méthode scientifique de la NFPA 921 : introduction, méthodologie, informations préalables, constatations, analyse (zone d'origine, hypothèses, test), conclusion, annexes.
- Page de garde SDIS 33, résumé, sommaire, table des figures, liste des tableaux, bibliographie (ISO 690, numérotation par ordre de citation).
- **Figures numérotées automatiquement** (« Figure n – légende (Source : auteur) ») ; renvois « figure n » mis à jour seuls.
- Bibliothèque de figures alimentée par le bouton « Extraire vers le rapport » (plan, 3D, 360°, croquis) ; glisser-déposer dans le texte.
- Tableau des constatations généré depuis les épingles.
- Impression / PDF (A4, pieds de page avec référence et pagination) et export HTML autonome.

## Affaire de démonstration
Bouton « Affaire de démonstration » sur l'accueil : un feu de pavillon fictif complet est généré en quelques secondes, avec une **visite guidée** (bouton « 🎓 Visite guidée » en haut) qui mène à chaque fonction.
- Pavillon et garage, carte des dégâts, cotes, étiquettes, repères de calage, calque « plan cadastral ».
- Objets composés modifiables (canapé, téléviseur, lampadaire, table et chaises, véhicule avec ses roues…).
- 5 points de vue 360° avec **photos de synthèse** calculées à partir de la maquette (donc parfaitement calées) et une photo « avant sinistre » à comparer sur P1.
- 14 indices (dans les photos 360° et sur la maquette), dont plusieurs avec photos d'expertise (illustrations de synthèse).
- Onglet Photos : une photo calée sur la maquette, une photo localisée, une photo à localiser.
- Rapport NFPA 921 pré-rédigé avec 7 figures numérotées, renvoi et citation.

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

### Historique et travail à plusieurs
- **Journal** de toutes les modifications (qui, quoi, quand), filtrable par enquêteur.
- **Versions** automatiques (toutes les 20 min, avant chaque fusion ou restauration) et manuelles, restaurables.
- **Fusion** du fichier .rcci d'un collègue : les éléments ajoutés sont repris, la modification la plus récente l'emporte, les suppressions sont respectées.
- Page de garde du rapport renseignée avec l'enquêteur de la session, chaque champ restant modifiable.

## Vers une plateforme commune

L'architecture est prête pour des comptes enquêteurs et un partage entre services : voir [ARCHITECTURE.md](ARCHITECTURE.md).

## Pistes d'évolution
- Plusieurs niveaux (étages, combles, toiture effondrée).
- Véhicules et modèles complexes ; dessin 3D directement dans la vue 360°.
- Calage photo par points de fuite (calcul automatique de la caméra).
- Import de nuages de points / maillages de photogrammétrie (OBJ, PLY, glTF).
- Export Word / ODT du rapport.
- Export de la géométrie vers FDS.
