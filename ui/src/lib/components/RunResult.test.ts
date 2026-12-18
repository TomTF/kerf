// The result box after a job run and the empty job panel, rendered as HTML (svelte/server), in
// both languages.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import JobPanel from './JobPanel.svelte';
import RunResult from './RunResult.svelte';
import { locale } from '../i18n/i18n.svelte';
import { runOutcome } from '../job/run';
import { readProgram } from '../job/program';
import { PLATE_WITH_HOLE } from '../job/fixtures';

afterEach(() => {
  locale.lang = 'de';
});

const outcome = () =>
  runOutcome({ end: 'alarm', note: { kind: 'alarm', code: 1 }, program: readProgram(PLATE_WITH_HOLE), full: null, resumedAt: 0, line: 20, alarm: false, homed: false })!;
const props = () => ({ outcome: outcome(), onpick: () => {} });

describe('result box', () => {
  it('speaks English', () => {
    locale.lang = 'en';
    const { body } = render(RunResult, { props: props() });
    expect(body).toContain('Aborted at contour 2 of 2');
    expect(body).toContain('Limit switch triggered');
    expect(body).toContain('Not connected');
    expect(body).toContain('Resume from contour 2');
    expect(body).toContain('Pick another contour');
    expect(body).not.toMatch(/Kontur|Referenzfahrt|Nicht verbunden/);
  });

  it('speaks German', () => {
    const { body } = render(RunResult, { props: props() });
    expect(body).toContain('Abgebrochen in Kontur 2 von 2');
    expect(body).toContain('Ab Kontur 2 fortsetzen');
  });
});

describe('job panel without a job', () => {
  const panel = { onsimulate: () => {} };

  it('speaks English', () => {
    // The panel reads `?confirm` from the address (browser preview).
    vi.stubGlobal('location', { search: '' });
    locale.lang = 'en';
    const { body } = render(JobPanel, { props: panel });
    vi.unstubAllGlobals();
    // Only a calm pointer to step 2: loading is in "Ablauf", not repeated here.
    expect(body).toContain('No job loaded yet – step 2 on the left');
    expect(body).not.toContain('<button');
    expect(body).not.toMatch(/Noch kein Job|öffnen|Fusion/);
  });
});
