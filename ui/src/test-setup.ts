// Runs before every test file: the tests assert the German texts, whatever the system language.
// A German system language as well, for tests that load the modules afresh (vi.resetModules):
// their new copy of i18n.svelte.ts starts from it.
import { locale } from './lib/i18n/i18n.svelte';

Object.defineProperty(globalThis.navigator, 'language', { value: 'de-AT', configurable: true });
locale.lang = 'de';
