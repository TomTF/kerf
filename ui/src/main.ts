import { mount } from 'svelte';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';
import './lib/theme/tokens.css';
import App from './App.svelte';
import { isTauri } from './lib/backend';
import { guardReload } from './lib/reload-guard';

// In the app a reload would forget a running job; the browser preview keeps it for development.
if (isTauri) guardReload(window);

const target = document.getElementById('app');
if (!target) throw new Error('#app fehlt in index.html');
const app = mount(App, { target });

/** The start screen (index.html) plays its cut once, then fades out. `?splash` keeps it (review). */
const SPLASH_MS = 1700;
const splash = document.getElementById('splash');
if (splash && !new URLSearchParams(location.search).has('splash')) {
  setTimeout(
    () => {
      splash.classList.add('gone');
      setTimeout(() => splash.remove(), 400);
    },
    Math.max(0, SPLASH_MS - performance.now()),
  );
}

export default app;
