import { m } from '../i18n/i18n.svelte';
import type { Failure } from './backend';

/** Why it did not work, in the UI language. */
export const failureText = (f: Failure): string => m().onshape.failure[f.kind];
