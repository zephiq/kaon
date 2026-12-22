# Règles visuelles de Kaon

Objectif : un outil calme, précis, lisible. Rien de décoratif qui ne serve pas à comprendre ou à choisir.

- **Une base** : chaque page charge `boot.js`, puis `ui.css`, puis sa propre feuille. Pas de jeton ni de bouton redéfini ailleurs. La fenêtre du navigateur (`chrome.css`) ne peut pas charger `ui.css` : elle reprend les mêmes noms de jetons.
- **Couleurs** : seulement les jetons (`--bg`, `--s1` à `--s4`, `--line`, `--text`, `--muted`, `--accent`…). 20 thèmes, clairs et sombres, avec un accent libre : aucune couleur en dur, sauf sur une vidéo.
- **Accent** : état actif, focus et une action principale par écran. Texte posé dessus : `--accent-ink`. Jamais d'accent en texte long.
- **Surfaces** : fond `--bg`, groupe `--s1`, contrôle `--s2`, survol `--s3`, appui `--s4`. Jamais de carte dans une carte : une liste groupée (`.group` + `.item`) avec des traits fins.
- **Texte** : titres de page 28, de section 20 ou 15 ; libellé 13 ; description 12 en `--muted`. Rien sous 11. Graisses 400, 500, 600.
- **Mesures** : multiples de 4. Contrôles de 32 px de haut. Cibles de clic : 28 px au moins.
- **Icônes** : trait de 1,75 px, 24×24, bouts ronds, `currentColor`. Pas d'emoji. Icône seule : `aria-label` et `title`.
- **Mots** : le nom dit ce que c'est, le bouton dit ce qu'il fait (« Exporter », pas « OK »). Phrases courtes, sans jargon, « vous ». Apostrophe droite dans le code comme ailleurs.
- **États** : survol, focus clavier visible, désactivé, vide, chargement, erreur : tous dessinés.
- **Mouvement** : 120 à 200 ms, pour montrer un changement ; coupé avec `prefers-reduced-motion`.
- **Vérifier** : `python tests/shots.py <dossier>` photographie toutes les pages sans fenêtre (`KAON_THEME=aube` pour un thème clair).
