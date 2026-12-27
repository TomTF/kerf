import { mount, unmount } from 'svelte';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';
import './lib/theme/themes.css';
import './lib/theme/tokens.css';
import { isTauri } from './lib/in-app';
import { guardReload } from './lib/reload-guard';
import { hydrate } from './lib/store/kept';

// In the app a reload would forget a running job; the browser preview keeps it for development.
if (isTauri) guardReload(window);

const target = document.getElementById('app');
if (!target) throw new Error('index.html has no #app');
// The stores read what is kept while they load: the files have to be there first.
await hydrate();
await import('./lib/theme/theme.svelte');
const { default: App } = await import('./App.svelte');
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

// A hot reload of this module must not mount a second app next to the first.
import.meta.hot?.dispose(() => void unmount(app));

export default app;
