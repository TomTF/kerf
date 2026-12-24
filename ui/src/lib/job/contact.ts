import type { Contact, Pins } from '../backend/types';
import { BACK_TO_CONTACT } from './program';

/**
 * Ohmic sensing: which contact stopped a probe, the shield of the torch or the switch of the
 * floating head. The app decides this in Rust (crates/kerf-fluidnc/src/probe.rs says why it looks
 * twice); this is the same for the simulator in the browser, and what the UI needs to know about
 * the lines of a job.
 */

/** A probe after which Kerf can tell the contact: the way back follows it. */
export const isProbe = (lines: readonly string[], i: number): boolean => !!lines[i]?.trim().startsWith('G38.2 ') && lines[i + 1]?.trim() === BACK_TO_CONTACT;

const setsHeight = (line: string | undefined): boolean => !!line?.trim().startsWith('G10 L20 P1 Z');

/** The contact by the inputs pressed on the sheet and back at the contact; null when they do not tell. */
export function contact(pressed: Pins, back: Pins): Contact | null {
  if (back.probe) return 'float';
  return pressed.toolsetter || back.toolsetter ? 'ohmic' : null;
}

/** The line that sets the height after a probe; a file is written for the switch. */
export const heightLine = (line: string, by: Contact): string => (by === 'ohmic' && setsHeight(line) ? 'G10 L20 P1 Z0' : line);

/**
 * The first line (0-based) of a program that probes in a way of its own: its height is set for one
 * contact, and Kerf does not know which. -1 when there is none.
 */
export const foreignProbe = (lines: readonly string[]): number =>
  lines.findIndex((l, i) => /(^|[^\d.])G38\.\d/i.test(l.replace(/\([^)]*\)|;.*$/g, '')) && !(isProbe(lines, i) && setsHeight(lines[i + 2])));
