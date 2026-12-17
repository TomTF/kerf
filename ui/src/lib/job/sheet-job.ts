/**
 * Where the loaded job came from, and whether it still matches the sheet in Schneiden.
 * Texts are German because they go straight to the operator.
 */

/** A job from the sheet remembers the sheet state it was made from (see cam/fingerprint). */
export type JobOrigin = { kind: 'sheet'; key: string } | { kind: 'file' };

/**
 * The loaded job against the sheet: `current` made from this sheet state, `stale` from an older
 * one, `file` opened from a file, `none` no job loaded.
 */
export type SheetMatch = 'none' | 'current' | 'stale' | 'file';

export function sheetMatch(origin: JobOrigin | null, sheetKey: string): SheetMatch {
  if (!origin) return 'none';
  if (origin.kind === 'file') return 'file';
  return origin.key === sheetKey ? 'current' : 'stale';
}

/** A job opened from a file (from Fusion, for example) is not replaced by the sheet without asking. */
export function replaceNeedsConfirm(origin: JobOrigin | null): boolean {
  return origin?.kind === 'file';
}

/** What happened with the loaded job before the start, for the list "Vor dem Start". */
export interface JobStamps {
  /** When the job was loaded (ms). A work zero set later belongs to this sheet. */
  loadedAt: number;
  /** The playhead reached the end of the preview once. */
  previewSeen: boolean;
  /** When the outline run finished (ms). */
  framedAt: number | null;
  /** The job was started on the machine. */
  started: boolean;
}

export interface LoadedJob {
  origin: JobOrigin | null;
  text: string;
  stamps: JobStamps;
}

/**
 * Stamps for a job that is loaded over `prev`.
 * - Once the job was started, the next one is for a new plate: everything starts fresh.
 * - The same program again keeps everything.
 * - A newer state of the same sheet keeps the load time: it is still the same plate on the
 *   table, so its zero still counts. Preview and outline start over.
 * - Anything else starts fresh.
 */
export function nextStamps(prev: LoadedJob | null, origin: JobOrigin, text: string, now: number): JobStamps {
  const fresh: JobStamps = { loadedAt: now, previewSeen: false, framedAt: null, started: false };
  if (!prev?.origin || prev.stamps.started) return fresh;
  if (prev.text === text && prev.origin.kind === origin.kind) return prev.stamps;
  if (prev.origin.kind === 'sheet' && origin.kind === 'sheet') return { ...fresh, loadedAt: prev.stamps.loadedAt };
  return fresh;
}

export interface PlanSummary {
  pierces: number;
  /** Cut length in metres, German decimal comma. */
  length: string;
  /** Estimated time as `m:ss`. */
  time: string;
}

/** Reads `(Zündungen: 7, Schnittlänge: 1234 mm, Zeit ca. 2:05)` from the head of a Kerf program. */
export function planSummary(gcode: string): PlanSummary | null {
  const m = /\(Zündungen: (\d+), Schnittlänge: ([\d.]+) mm, Zeit ca\. ([\d:]+)\)/.exec(gcode.slice(0, 2000));
  if (!m) return null;
  return { pierces: Number(m[1]), length: (Number(m[2]) / 1000).toFixed(2).replace('.', ','), time: m[3]! };
}

/** "Baustahl 3 mm · 8 Teile · ca. 2:05 min", under "Von der Tafel holen". */
export function sheetSubtitle(material: string, thickness: number, parts: number, summary: PlanSummary | null): string {
  return [
    `${material} ${String(thickness).replace('.', ',')} mm`,
    parts === 1 ? '1 Teil' : `${parts} Teile`,
    summary ? `ca. ${summary.time} min` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

export interface TakeFacts {
  /** A job runs on the machine. */
  busy: boolean;
  /** Why the sheet makes no job (no parts, clash …), see plate.blocker. */
  blocker: string | null;
  /** The planner failed. */
  planError: string | null;
  /** Planner warnings not yet confirmed. */
  needsAck: boolean;
}

/** Why the sheet cannot go to the machine now, or null. A running job is never replaced. */
export function takeReason(f: TakeFacts): string | null {
  if (f.busy) return 'An der Maschine läuft gerade ein Job';
  return f.blocker ?? f.planError ?? (f.needsAck ? 'Hinweise erst bestätigen' : null);
}
