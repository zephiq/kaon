# Règles visuelles de Kaon

Objectif : un outil calme, précis, lisible. Rien de décoratif qui ne serve pas à comprendre ou à choisir.

- **Une base** : chaque page charge `boot.js`, puis `ui.css`, puis sa propre feuille. Pas de jeton ni de bouton redéfini ailleurs. La fenêtre du navigateur (`chrome.css`) ne peut pas charger `ui.css` : elle reprend les mêmes noms de jetons.
- **Couleurs** : seulement les jetons (`--bg`, `--s1` à `--s4`, `--line`, `--text`, `--muted`, `--accent`…). 20 thèmes, clairs et sombres, avec un accent libre : aucune couleur en dur, sauf sur une vidéo.
- **Accent** : état actif, focus et une action principale par écran. Texte posé dessus : `--accent-ink`. Mot ou icône de cette couleur : `--accent-text` (lisible sur les 20 thèmes), jamais `--accent2`. Jamais d'accent en texte long. Pastilles proposées : `KAON_ACCENTS` (themes.js), une seule liste.
- **Élément actif** : `--k-raised` dans la fenêtre (onglet, espace) ; survol plus faible que l'actif, jamais l'inverse.
- **Surfaces** : fond `--bg`, groupe `--s1`, contrôle `--s2`, survol `--s3`, appui `--s4`. Jamais de carte dans une carte : une liste groupée (`.group` + `.item`) avec des traits fins.
- **Texte** : titres de page 28, de section 20 ou 15 ; libellé 13 ; description 12 en `--muted`. Rien sous 11. Graisses 400, 500, 600.
- **Mesures** : multiples de 4. Contrôles de 32 px de haut. Cibles de clic : 28 px au moins.
- **Icônes** : dans les pages, trait de 1,75 px, 24×24, bouts ronds, `currentColor`. Dans la barre du navigateur (`icons/`), dessinées et affichées en 16×16, trait de 1,25 px, posées sur la grille, `context-fill`. Pas d'emoji. Icône seule : `aria-label` et `title`.
- **Mots** : un réglage montré à plusieurs endroits garde le même nom, écrit une seule fois dans `KAON_LABELS` (`themes.js`) ; le nom dit ce que c'est, le bouton dit ce qu'il fait (« Exporter », pas « OK »). Phrases courtes, sans jargon, « vous ». Apostrophe droite dans le code comme ailleurs.
- **États** : survol, focus clavier visible, désactivé, vide, chargement, erreur : tous dessinés.
- **Mouvement** : pour montrer un changement, jamais pour décorer, et sans bloquer la souris ni le clavier. Trois durées, mêmes valeurs dans `ui.css` et `chrome.css` : `--t-fast` 100 ms (survol), `--t-med` 180 ms (entrée, déplacement, courbe `--ease`), `--t-out` 120 ms (sortie, `--ease-leave`). Opacité et `transform` d'abord. Un choix qui change de place glisse avec `KaonTheme.slide`, depuis la place visible lue par `KaonTheme.place` (un geste interrompu ne saute pas). Entre un thème sombre et un clair, le changement est net : un fondu croiserait texte et fond. Changer un réglage ne redessine pas les contrôles : le focus y reste. En « Discrètes », des fondus de 80 ms, sans déplacement ; un voile se ferme avec `closeLayer`. Le réglage Animations et `prefers-reduced-motion` passent avant : demander `KaonTheme.motion`. Seule exception de durée : le décor de la bienvenue (520 ms).
- **Vérifier** : `python tests/shots.py <dossier>` photographie toutes les pages sans fenêtre (`KAON_THEME=aube` pour un thème clair).
