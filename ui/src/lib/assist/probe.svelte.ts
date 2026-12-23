/** "Jetzt testen": the chosen model draws the sample parts, one after the other. */
import { locale } from '../i18n/i18n.svelte';
import { assistBackend, failureOf, type Failure } from './backend';
import { askPlan } from './describe.svelte';
import { passes, SAMPLES } from './samples';
import { assist } from './settings.svelte';

class Probe {
  /** The sample being drawn, from 1; 0 when none runs. */
  at = $state(0);
  /** Descriptions drawn wrong in the last run, in the language it ran in. */
  wrong = $state<string[]>([]);
  failure = $state<Failure | null>(null);
  /** Whose result this is: provider and model. */
  whose = $state('');
  #run = 0;

  async start() {
    const p = assist.provider;
    const model = p && assist.model(p);
    if (!p || !model || this.at) return;
    const run = ++this.#run;
    // Switched off or another model chosen: the result would belong to nothing.
    const still = () => run === this.#run && assist.usable && assist.provider === p && assist.model(p)?.id === model.id;
    const lang = locale.lang;
    this.whose = `${p}|${model.id}`;
    this.failure = null;
    this.wrong = [];
    let right = 0;
    try {
      for (const [i, s] of SAMPLES.entries()) {
        this.at = i + 1;
        let ok = false;
        try {
          const { answer } = await askPlan({ text: (s.text[lang] ?? s.text.en), turns: [] }, 1, still);
          ok = passes(s, answer);
        } catch (e) {
          const f = failureOf(e);
          // An answer that broke off or was refused is a wrong one; anything else ends the test.
          if (f.kind !== 'unfinished' && f.kind !== 'refused' && f.kind !== 'timeout') throw f;
        }
        if (!still()) return;
        if (ok) right++;
        else this.wrong.push((s.text[lang] ?? s.text.en));
      }
      assist.setScore(p, model, { right, of: SAMPLES.length, at: Date.now() });
    } catch (e) {
      if (still()) this.failure = failureOf(e);
    } finally {
      if (run === this.#run) this.at = 0;
    }
  }

  stop() {
    this.#run++;
    this.at = 0;
    void assistBackend?.cancel().catch(() => {});
  }
}

export const probe = new Probe();
