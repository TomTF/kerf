/**
 * The test hole for the laser offset (Design-Konzept 11.9, E6 to E6c): a short flow in the left
 * column like "Ausrichten". Step 1 picks a free spot with the crosshair, step 2 cuts the hole
 * after the question of rule 7, step 3 moves the crosshair onto its middle and shows the old and
 * the new offset. The rules (where a hole may go, what it measures) are in probe-hole.ts; this
 * store keeps the flow and does the machine moves.
 */
import { isTauri } from './backend';
import { plate } from './cam/plate.svelte';
import { holeSetup } from './hole-setup.svelte';
import { locale, m } from './i18n/i18n.svelte';
import { JOB_PREAMBLE, job } from './job/job.svelte';
import { zeroState } from './job/preflight';
import { sendableLines } from './job/program';
import { machine } from './machine.svelte';
import { notice, undoAction } from './notice.svelte';
import { phase } from './phase-state.svelte';
import {
  clearance,
  expectedTorch,
  holeArea,
  holeReach,
  holeDiameter,
  measureHole,
  sheetPolygon,
  spotProblem,
  torchAt,
  type Measured,
  type SpotProblem,
} from './probe-hole';
import { probeHoleProgram } from './probe-hole-gcode';
import { moveToLines, type Pt } from './sheet-shape';
import { sheetForm } from './sheet-form.svelte';
import { setup } from './setup-state.svelte';

/** The flow. `target`: the torch target of the hole (machine X/Y), `dia` its diameter (mm). */
export type ProbeFlow =
  | { step: 'spot' }
  | { step: 'confirm'; target: Pt; dia: number }
  | { step: 'cutting'; target: Pt; dia: number; moving: boolean }
  /** `moved`: the hole is cut, the stop came on the way of the crosshair. */
  | { step: 'failed'; moved?: boolean }
  | { step: 'mid'; target: Pt; dia: number; at: number }
  | { step: 'result'; target: Pt; dia: number; at: number; measured: Measured; asked: boolean };

/** The torch stands on its target within this (mm) when the hole is cut. */
const ON_TARGET = 0.5;

class ProbeHole {
  /** Tests and the browser preview may run the flow against the simulator. */
  simOk = false;
  /** The flow and the machine it was opened on (session and homing); another machine closes it. */
  #flow = $state<{ f: ProbeFlow; key: string | null } | null>(null);
  /** The tick of the question: "Unter dem Brenner liegt freies Blech, kein Teil". */
  ticked = $state(false);

  #key() {
    return `${machine.session}:${machine.homedAt ?? ''}`;
  }
  get flow(): ProbeFlow | null {
    const o = this.#flow;
    if (!o) return null;
    if (o.key !== null && (machine.link !== 'connected' || o.key !== this.#key())) return null;
    return o.f;
  }
  set flow(f: ProbeFlow | null) {
    this.#flow = f ? { f, key: this.#key() } : null;
  }

  /** The offset was checked with a test hole before. */
  checked = $derived(sheetForm.laserMeta.checkedAt !== null);
  /** The sheet has its corner (or its taken shape) and the Z zero: a hole can be placed on it. */
  sheetSet = $derived.by(() => {
    if (holeSetup.active || (sheetForm.free && !sheetForm.taken)) return false;
    const z = zeroState(setup.zeroFacts);
    return z.xyOk && z.zOk;
  });
  /** Why the test hole cannot be started or go on now; null when it can. */
  block = $derived.by((): string | null => {
    const t = m().machine.probeHole.block;
    if (machine.targetKind === 'simulator' && !this.simOk) return t.simulator;
    if (phase.interruption) return t.interrupted;
    // Machine mm only equal sheet mm for an unrotated job that is the sheet itself (lockedForJob).
    if (job.rotation !== 0 || (job.program && job.origin?.kind !== 'sheet')) return t.noMap;
    const move = sheetForm.moveBlock;
    if (move) return move;
    if (holeSetup.active) return t.part;
    if (!this.sheetSet) return t.noSheet;
    if (!plate.cut) return t.noCut;
    return null;
  });

  /** Where the crosshair stands and the torch target under it (machine X/Y); null without a position. */
  crosshair = $derived(sheetForm.here);
  target = $derived<Pt | null>(this.crosshair ? torchAt(this.crosshair, sheetForm.laser) : null);
  /** Why the torch target is no place for the hole; null when it is one. */
  problem = $derived.by((): SpotProblem | 'noPosition' | null => {
    const wco = machine.status?.wco;
    const target = this.target;
    if (!target || !wco) return 'noPosition';
    const parts = job.program ? job.program.contours.map((c) => c.bbox) : [...plate.boxes.values()];
    return spotProblem({
      target,
      zero: [wco.x, wco.y],
      laser: sheetForm.laser,
      sheet: sheetPolygon(plate.sheet),
      parts,
      locked: plate.used,
      clear: clearance(this.checked),
      dia: holeDiameter(plate.thickness),
      leadIn: plate.options.leadIn,
    });
  });
  /** The words for `problem`. */
  problemText = $derived.by((): string | null => {
    const t = m().machine.probeHole.problem;
    const c = this.clear;
    switch (this.problem) {
      case null:
        return null;
      case 'noPosition':
        return t.noPosition;
      case 'edge':
      case 'part':
      case 'locked':
        return t[this.problem](c);
      default:
        return t[this.problem];
    }
  });
  /** Why "Loch hier" is locked; null when it can be tapped. */
  holeBlock = $derived(this.block ?? this.problemText);
  /** Why "Loch schneiden" is locked; null when it can be tapped. */
  cutBlock = $derived(this.block ?? this.problemText ?? (this.ticked ? null : m().machine.probeHole.confirm.needTick));
  /** Why "Mitte hier" is locked: the position is read at standstill. */
  midBlock = $derived(this.block ?? (machine.status?.state.kind === 'idle' ? null : m().machine.form.stillMoving));

  /** "Prüfen": opens the flow at step 1. */
  open() {
    if (this.block) return;
    this.ticked = false;
    this.flow = { step: 'spot' };
  }

  cancel() {
    this.flow = null;
  }

  /** "Loch hier": on to the question; nothing is cut yet. */
  holeHere() {
    const target = this.target;
    if (this.flow?.step !== 'spot' || this.holeBlock || !target) return;
    this.ticked = false;
    this.flow = { step: 'confirm', target, dia: holeDiameter(plate.thickness) };
  }

  /** Back from the question to the spot. */
  back() {
    if (this.flow?.step === 'confirm') this.flow = { step: 'spot' };
  }

  /** "Nochmal" and "Neu messen": a new hole at another spot. */
  again() {
    this.ticked = false;
    this.flow = { step: 'spot' };
  }

  /** The torch still stands where the hole was chosen. */
  #onTarget(target: Pt): boolean {
    const p = machine.status?.mpos;
    return !!p && Math.hypot(p.x - target[0], p.y - target[1]) <= ON_TARGET;
  }

  /**
   * "Loch schneiden": the hole is cut where the torch stands (probe, pierce, cut, no travel to the
   * spot), its area is locked on the sheet, then the crosshair goes to where the middle should be.
   * A stop leaves a hole that does not count.
   */
  async cut() {
    const f = this.flow;
    const wco = machine.status?.wco;
    const cut = plate.cut;
    if (f?.step !== 'confirm' || this.cutBlock || !wco || !cut) return;
    if (!this.#onTarget(f.target)) {
      notice.show(m().machine.probeHole.confirm.moved, null, 'warn');
      this.flow = { step: 'spot' };
      return;
    }
    const centre: Pt = [f.target[0] - wco.x, f.target[1] - wco.y];
    const lines = [JOB_PREAMBLE, ...sendableLines(probeHoleProgram({ centre, dia: f.dia, cut, options: plate.options }))];
    if (job.busy) {
      notice.show(m().jobRun.refuse.jobRuns, null, 'warn');
      return;
    }
    this.flow = { step: 'cutting', target: f.target, dia: f.dia, moving: false };
    const why = await job.sequence(lines, () => m().machine.probeHole.cutting);
    const at = Date.now();
    // Whatever came of it, the metal there is cut: nothing new goes close.
    plate.lockProbe(holeArea(centre, f.dia, plate.room.gap), at);
    if (why) {
      this.flow = { step: 'failed' };
      notice.show(`${m().machine.probeHole.notice.cutStopped}: ${why}`, null, 'warn');
      return;
    }
    this.flow = { step: 'cutting', target: f.target, dia: f.dia, moving: true };
    const stuck = await job.sequence(moveToLines(expectedTorch(f.target, sheetForm.laser)), () => m().machine.probeHole.moving);
    if (stuck) {
      this.flow = { step: 'failed', moved: true };
      notice.show(`${m().machine.probeHole.notice.cutStopped}: ${stuck}`, null, 'warn');
      return;
    }
    this.flow = { step: 'mid', target: f.target, dia: f.dia, at };
  }

  /** "Mitte hier": the torch position now gives the new offset. */
  midHere() {
    const f = this.flow;
    const p = machine.status?.mpos;
    if (f?.step !== 'mid' || this.midBlock || !p) return;
    const measured = measureHole(f.target, [p.x, p.y], sheetForm.laser);
    this.flow = { ...f, step: 'result', measured, asked: measured.verdict !== 'far' };
  }

  /** The answer to "Steht es auf dem Probeloch?": yes goes on, no moves the crosshair again. */
  answerFar(yes: boolean) {
    const f = this.flow;
    if (f?.step !== 'result') return;
    this.flow = yes ? { ...f, asked: true } : { step: 'mid', target: f.target, dia: f.dia, at: f.at };
  }

  /**
   * "Übernehmen" (or "Fertig" when the offset stands): the offset counts at once, with its sheet
   * thickness and the day, and "Rückgängig" in the notice. What was measured with the old one
   * (free shape, reference) asks to be set again by itself (sheetForm.setLaser).
   */
  apply() {
    const f = this.flow;
    if (f?.step !== 'result' || !f.asked) return;
    const t = m().machine.probeHole.notice;
    const before = { ...sheetForm.laser };
    const meta = { ...sheetForm.laserMeta };
    const now = Date.now();
    const keep = f.measured.verdict === 'same';
    const next = keep ? before : f.measured.next;
    sheetForm.setLaser(next.x, next.y, { at: keep ? meta.at : now, checkedAt: now, thickness: plate.thickness });
    this.flow = null;
    notice.show(keep ? t.same : t.changed, keep ? null : undoAction(() => sheetForm.setLaser(before.x, before.y, meta)));
  }

  /** "Neu messen" is `again`; "Verwerfen": the offset stays, the flow ends. */
  discard() {
    this.flow = null;
  }

  /** The step of the flow, 1 to 3, for its title; 0 while closed. */
  stepNo = $derived.by(() => {
    switch (this.flow?.step) {
      case 'spot':
        return 1;
      case 'confirm':
      case 'cutting':
      case 'failed':
        return 2;
      case 'mid':
      case 'result':
        return 3;
      default:
        return 0;
    }
  });

  /** The distance wanted from the target to an edge, part or locked area (mm): free metal plus the cut's reach. */
  clear = $derived(clearance(this.checked) + this.#reach);
  /** The same once the offset is checked: what the next hole will ask for. */
  clearChecked = $derived(clearance(true) + this.#reach);
  get #reach() {
    return holeReach(holeDiameter(plate.thickness), plate.options.leadIn);
  }

  /**
   * Browser preview only (screenshots, App.svelte): the flow at a step, as against the simulator.
   * `result` shows a hole 0.8 mm to the right and 0.3 mm to the back of what the offset says.
   */
  preview(step: 'spot' | 'confirm' | 'cutting' | 'failed' | 'mid' | 'result' | 'far') {
    if (isTauri) return;
    this.simOk = true;
    const target: Pt = this.target ?? [600, 600];
    const dia = holeDiameter(plate.thickness);
    const at = Date.now() - 60_000;
    this.ticked = false;
    if (step === 'spot') this.flow = { step: 'spot' };
    if (step === 'confirm') this.flow = { step: 'confirm', target, dia };
    if (step === 'cutting') this.flow = { step: 'cutting', target, dia, moving: false };
    if (step === 'failed') this.flow = { step: 'failed' };
    if (step === 'mid') this.flow = { step: 'mid', target, dia, at };
    if (step === 'result' || step === 'far') {
      const torch = expectedTorch(target, sheetForm.laser);
      const off: Pt = step === 'far' ? [torch[0] + 14, torch[1]] : [torch[0] + 0.8, torch[1] + 0.3];
      this.flow = { step: 'result', target, dia, at, measured: measureHole(target, off, sheetForm.laser), asked: step !== 'far' };
    }
  }
}

export const probeHole = new ProbeHole();

/** "02.12." for a day in the UI language ("02/12" in English). */
export function dayText(at: number): string {
  return new Date(at).toLocaleDateString(locale.lang === 'de' ? 'de-AT' : 'en-GB', { day: '2-digit', month: '2-digit' });
}
