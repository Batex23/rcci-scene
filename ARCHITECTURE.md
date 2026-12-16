# Architecture de RCCI Scène

## Aujourd'hui : application locale

```
index.html ── js/app.js ──┬── plan2d.js   (plan)
                          ├── view3d.js   (maquette, indices 3D)
                          ├── pano.js     (360°, calage, relevé)
                          └── sketch.js   (croquis)
rapport.html ── js/rapport.js
            │
            ▼
      js/backend.js   ← seul point d'accès aux données
            │
            ▼
      js/db.js (IndexedDB du navigateur)
```

Aucune donnée ne quitte le poste. Les affaires s'échangent en fichiers `.rcci` (zip : `projet.json`, `rapport.json`, `images/`).

## Demain : plateforme commune

L'objectif est que chaque enquêteur ait son compte, ses scènes, et qu'un service (voire plusieurs SDIS) puisse consulter les expertises réalisées. Ce qui est déjà en place pour que la bascule ne demande pas de réécriture :

| Préparé | Où | Rôle futur |
|---|---|---|
| Couche `backend` unique | `js/backend.js` | Remplacer le pilote IndexedDB par un pilote HTTP (mêmes fonctions : `listProjects`, `getProject`, `saveProject`, `getReport`, `saveReport`, `putBlob`, `getBlob`…) |
| `auth.user()`, `auth.can()` | `js/backend.js` | Profil local aujourd'hui ; compte connecté (OIDC / annuaire du SDIS) demain, droits par affaire |
| `owner`, `sharing` | chaque projet | Propriétaire, visibilité (`private` / `service`), membres avec rôle `editor` / `viewer` |
| `sync.rev`, `sync.dirty`, `sync.remoteId` | chaque projet | Synchronisation hors ligne → serveur (travail sur le terrain sans réseau) |
| Identifiants uniques partout | `uid()` | Fusion sans collision entre postes |
| Images en blobs séparés, référencées par id | `blobs` | Stockage objet (S3 / MinIO) et envoi progressif |
| `schemaVersion` + `migrate()` | `js/model.js` | Montée de version des affaires existantes |

### Pistes techniques pour la plateforme
- **Back-end** : API REST simple (ex. PocketBase, Supabase auto-hébergé, ou service interne SDIS) ; stockage des images en objet ; base PostgreSQL pour les métadonnées.
- **Comptes** : authentification via l'annuaire du SDIS (OIDC/SAML) ; rôles enquêteur, référent RCCI, lecteur.
- **Hors ligne** : l'application garde IndexedDB comme cache ; synchronisation des affaires marquées `dirty` au retour du réseau.
- **Vue d'ensemble** : carte et liste des expertises du service (adresse, date, cause retenue, enquêteur), filtres, statistiques.
- **Confidentialité** : les dossiers RCCI peuvent être couverts par le secret de l'enquête ; hébergement sur infrastructure maîtrisée, journal des accès, chiffrement au repos.

## Repères géométriques
- Plan : mètres, axe X vers la droite, axe Y vers le bas (vue de dessus).
- 3D (three.js) : `x = x du plan`, `y = hauteur`, `z = y du plan`.
- Photo 360° : longitude `lon` (0 = centre de l'image, positive vers la droite), latitude `lat` (positive vers le haut). Un point de vue a une position `(x, y)`, une hauteur d'appareil `camHeight` et une orientation `yaw` : la direction du plan correspondant à `lon` vaut `yaw + lon`.
- Calage : chaque correspondance relie un point de la maquette `W(x, y, z)` à une direction observée `(lon, lat)` ; la pose `(yaw, x, y, camHeight)` minimise l'écart angulaire (Nelder-Mead). 1 point → orientation ; 2 → + position ; 3 et plus → + hauteur.
