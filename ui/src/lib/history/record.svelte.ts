/**
 * Writes the history: an entry begins with the first arc of a job run, so an outline run, a test
 * hole or a job that never cut leaves none, and gets its end when the run ends.
 */
import { untrack } from 'svelte';
import { contourBox } from '../cam/layout';
import { hashText, stableText } from '../cam/fingerprint';
import { plate } from '../cam/plate.svelte';
import type { PlannedJob } from '../cam/types';
import { finish } from '../finish-state.svelte';
import { jobCut, tableEntry } from '../finish';
import { job } from '../job/job.svelte';
import { arcPoints, type Program } from '../job/program';
import { openContour } from '../job/run';
import { onSheetTaken } from '../job/take-sheet';
import { profiles } from '../profile/profile.svelte';
import { profileName } from '../profile/words';
import { filePicture, finished, kindOf, type Owner, type PastJob, type PastShape } from './entry';
import { history } from './history.svelte';

/** What lay on the sheet when the job was made from it. */
interface Sheet {
  key: string;
  owners: Owner[];
  shapes: PastShape[];
  parts: PastJob['parts'];
  sheet: PastJob['sheet'];
  holes: PastJob['holes'];
}

function look(p: PlannedJob): Sheet {
  const owners = p.toolpaths.map((t) => ({ part: t.part, outer: t.kind === 'outer' }));
  const { w, h, outline } = plate.sheet;
  const sheet = { w, h, ...(outline ? { outline: $state.snapshot(outline) as [number, number][] } : {}) };
  const base = { key: plate.fingerprint, owners, sheet };
  if (plate.holes) return { ...base, shapes: [], parts: [], holes: $state.snapshot(plate.holes) as PastJob['holes'] };
  const shapes: PastShape[] = [];
  const at = new Map<string, number>();
  const parts = ($state.snapshot(plate.parts) as typeof plate.parts).map((q) => {
    const k = `${q.name}|${q.src ?? ''}|${stableText(q.template)}`;
    let s = at.get(k);
    if (s === undefined) {
      s = shapes.length;
      at.set(k, s);
      const source = plate.sourceOf(q);
      shapes.push({ name: q.name, template: q.template, ...(source ? { source } : {}) });
    }
    return { s, x: q.x, y: q.y, rot: q.rot, done: false };
  });
  return { ...base, shapes, parts, holes: null };
}

let taken: Sheet | null = null;

/** The sheet the loaded job was made from; after a restart Schneiden still has it. */
function sheetOf(key: string): Sheet | null {
  if (taken?.key === key) return taken;
  const p = plate.planned;
  return plate.fingerprint === key && p && !('error' in p) ? (taken = look(p)) : null;
}

const whole = () => job.fullProgram ?? job.program;
const wholeText = () => job.full?.text ?? job.text;

function pictureOf(p: Program) {
  const lines: [number, number][][] = [];
  let last = -1;
  for (const mv of p.moves) {
    if (mv.contour < 0) continue;
    if (mv.contour !== last) lines.push([[mv.from[0], mv.from[1]]]);
    last = mv.contour;
    for (const [x, y] of mv.arc ? arcPoints(mv.from, mv.to, mv.arc) : [mv.to]) lines.at(-1)!.push([x, y]);
  }
  const box = p.contours.length ? contourBox({ verts: lines.flat().map(([x, y]) => ({ x, y, b: 0 })) }) : null;
  return filePicture(lines, box);
}

/** The run under way: its entry, the contours cut before it (a rest job), and when it began. */
let run: { id: string; before: number; began: number; ms: number | null; owners: Owner[] } | null = null;

/** The parts in Schneiden are the ones being cut; a run in the simulator never hides a real one. */
function mark(j: PastJob) {
  if (plate.fingerprint !== j.key || kindOf(j) !== 'sheet') return;
  const old = history.get(plate.cutJob);
  if (!j.sim || !old || old.sim) plate.setCutJob(j.id);
}

function begin() {
  const p = whole();
  const o = job.origin;
  if (!p || !o) return;
  const s = o.kind === 'sheet' ? sheetOf(o.key) : null;
  // Made from a sheet nobody knows any more: like a file, by what it cuts.
  const key = o.kind === 'sheet' ? o.key : hashText(wholeText());
  const sim = job.ranOn?.kind === 'simulator';
  const at = finish.startedAt ?? Date.now();
  const before = Math.max(0, job.resumedAt - 1);
  const last = history.jobs.find((j) => j.key === key && j.sim === sim);
  if (before && last && (last.end === 'stopped' || last.end === 'unseen')) {
    run = { id: last.id, before, began: at, ms: last.ms, owners: s?.owners ?? [] };
    history.now = last.id;
    history.put({ ...last, end: 'running', cutTo: Math.max(last.cutTo, before) });
    mark(last);
    return;
  }
  const c = jobCut(wholeText());
  const e = c && tableEntry(plate.table, c);
  const id = history.newId(at);
  run = { id, before, began: at, ms: before ? null : 0, owners: s?.owners ?? [] };
  history.now = id;
  const entry: PastJob = {
    id,
    key,
    at,
    ms: null,
    sim,
    name: (s?.holes?.name ?? job.name ?? '').replace(/\.nc$/i, (x) => (o.kind === 'sheet' ? '' : x)),
    machine: profileName(profiles.active),
    cut: c && { material: e?.material ?? c.material, thickness: c.thickness, torch: e?.torch ?? c.torch, cartridge: e?.cartridge ?? c.cartridge, feed: c.feed },
    contours: p.contours.length,
    cutTo: before,
    end: 'running',
    rating: null,
    runs: 1,
    shapes: s?.shapes ?? [],
    parts: s?.parts ?? [],
    sheet: s?.sheet ?? null,
    holes: s?.holes ?? null,
    file: s ? null : { ...pictureOf(p), kept: false },
  };
  history.put(entry);
  mark(entry);
  if (!s) history.keepText(id, wholeText());
}

function end(kind: 'done' | 'stopped', open: number) {
  const r = run!;
  run = null;
  const j = history.get(r.id);
  if (!j) return;
  const cutTo = kind === 'done' ? j.contours : Math.max(j.cutTo, r.before + open);
  const out = finished(r.owners, cutTo);
  // `kind: done` with nothing known of the contours: all of it was cut.
  const begun = new Set(r.owners.slice(0, cutTo + 1).map((o) => o.part));
  const parts = j.parts.map(({ begun: _, ...p }, i) => {
    const done = kind === 'done' || out.has(i);
    return { ...p, done, ...(!done && begun.has(i) ? { begun: true } : {}) };
  });
  const ms = r.ms === null ? null : r.ms + Math.max(0, (job.stamps.doneAt ?? Date.now()) - r.began);
  const now: PastJob = { ...j, end: kind, cutTo, parts, ms };
  // The same job right after the last one: it is counted there.
  const before = history.jobs.filter((x) => x.sim === j.sim && x.id !== j.id && x.at <= j.at)[0];
  if (kind === 'done' && !r.before && before?.key === j.key && before.end === 'done') {
    history.now = before.id;
    history.put({ ...before, at: now.at, ms: now.ms, runs: before.runs + 1, rating: null });
    mark(before);
    history.drop(j);
    return;
  }
  history.put(now);
}

/** The effects that follow the job; from App, once. */
export function recordJobs() {
  void history.load();
  onSheetTaken((p) => (taken = look(p)));
  /** Started, and nothing cut yet. */
  let started = false;
  job.onJobStart(() => {
    // One whose end never came.
    if (run) history.change(run.id, { end: 'unseen' });
    run = null;
    history.now = null;
    started = true;
  });
  $effect(() => {
    const first = job.program?.contours[0]?.firstLine;
    if (job.kind !== 'job' || job.adopted || first === undefined || job.currentLine < first || !history.ready) return;
    if (!started) return;
    started = false;
    untrack(begin);
  });
  $effect(() => {
    const o = job.outcome;
    if (!history.ready || !o || !run || started) return;
    untrack(() => end(o.kind === 'done' ? 'done' : 'stopped', openContour(job.program!, job.currentLine)));
  });
  $effect(() => {
    const r = finish.rating;
    if (r) untrack(() => history.rate(r));
  });
}
