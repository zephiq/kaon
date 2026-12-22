// Avant le premier affichage d'une page de Kaon : couleurs du dernier thème appliqué (gardées par themes.js),
// pour ne plus voir la page en sombre puis basculer quand le vrai thème arrive. Premier lancement : couleurs par défaut.
try {
  const t = JSON.parse(localStorage.getItem('kaon.theme.vars') || 'null');
  if (t) {
    const s = document.documentElement.style;
    for (const [n, v] of t.vars) s.setProperty('--' + n, v);
    s.colorScheme = t.cs;
    document.documentElement.dataset.nt = t.nt;
    if (t.motion) document.documentElement.dataset.motion = t.motion;
  }
} catch {}
