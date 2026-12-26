// Start screen (index.html). The cut outline is split into its strokes, and each stroke is
// drawn while the spark passes over it: the spark moves at an even speed along all strokes,
// so a stroke starts at its share of the total length.
(() => {
  // The language as ui/src/lib/i18n/i18n.svelte.ts picks it: `?lang`, the saved choice, else the
  // system's. This screen is painted before that module loads, so the rule is repeated here.
  // The languages are German and those the words below the logo are there in (`data-<code>`).
  const words = document.getElementById('splash-words');
  const known = ['de', ...Object.keys(words ? words.dataset : {})];
  let lang = new URLSearchParams(location.search).get('lang');
  if (!known.includes(lang)) {
    try {
      lang = localStorage.getItem('kerf.lang');
    } catch {
      lang = null;
    }
  }
  if (!known.includes(lang)) {
    const own = (navigator.language || '').toLowerCase().split('-')[0];
    lang = known.includes(own) ? own : 'en';
  }
  document.documentElement.lang = lang;
  if (words) words.textContent = words.dataset[lang] || words.textContent;

  // The theme as ui/src/lib/theme/theme.svelte.ts picks it: `?theme`, the saved choice, else dark.
  let theme = new URLSearchParams(location.search).get('theme');
  if (!theme) {
    try {
      theme = localStorage.getItem('kerf.theme');
    } catch {
      theme = null;
    }
  }
  if (theme === 'system') theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme || 'dark';

  const START = 0.15;
  const CUT = 1.1;
  const whole = document.getElementById('cut');
  if (whole && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const ns = 'http://www.w3.org/2000/svg';
    const strokes = (whole.getAttribute('d') || '').split(/(?=M)/).map((d) => d.trim()).filter(Boolean);
    const paths = strokes.map((d) => {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d);
      return p;
    });
    paths.forEach((p) => whole.before(p));
    const lengths = paths.map((p) => p.getTotalLength());
    const total = lengths.reduce((a, b) => a + b, 0) || 1;
    let done = 0;
    paths.forEach((p, i) => {
      const share = lengths[i] / total;
      p.setAttribute('class', 'cut seg');
      p.setAttribute('pathLength', '1');
      p.style.animation =
        `cut ${CUT * share}s linear ${START + CUT * (done / total)}s forwards, ` + 'cool 0.6s ease-out 1.25s forwards';
      done += lengths[i];
    });
    whole.remove();
  }

  // The window starts hidden (tauri.conf.json): show it once this screen is painted, so the
  // first thing on screen is the start screen, not an empty window. Rust shows the window
  // after a few seconds anyway, should this never run.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const tauri = window.__TAURI_INTERNALS__;
      if (tauri) tauri.invoke('plugin:window|show', { label: 'main' }).catch(() => {});
    }),
  );
})();
