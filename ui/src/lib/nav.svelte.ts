import type { CutRating } from './finish';

/**
 * A cut rated other than "Gut" in Fertig: Schneiden opens the cut data of the material the job
 * was made with (`entry`, null for a file from elsewhere) and names what was seen. The help with
 * a suggestion per answer reads `rating` from here.
 */
export interface CutHelp {
  rating: Exclude<CutRating, 'good'>;
  entry: { torch: string; cartridge?: string; material: string; thickness: number } | null;
}

/**
 * Requests between views that do not know each other. App opens the view for each; taken and cleared
 * by SettingsView:
 * - `settings`: open Einstellungen, taken by SettingsView: `address` from the chip menu (the machine
 *   connection on the controller), `laser` from "Ändern" beside the laser offset, `plasma` or `axes`
 *   after the first start (what is left to enter), `assist` from "Schlüssel prüfen", `interfaces` from the places in Zeichnen, with `interface` the one to open there (`new`: a new server), `backup` when something is wrong with it;
 * By MachineView:
 * - `jobTab`: the job progress in the status bar asks for the job tab of Maschine. App opens
 *   the machine view for it (and closes the preview);
 * And taken by CutView:
 * - `cutHelp`: open the cut data for a cut rated in Fertig (see CutHelp); kept until the cut data
 *   are closed again.
 * By App alone:
 * - `sketch`: something waits in Zeichnen (a proposal for the sketch, parts from Onshape): open it.
 * - `past`: back to the history in Bibliothek, from a part changed in Zeichnen.
 */
export const nav = $state({ settings: null as 'address' | 'laser' | 'plasma' | 'axes' | 'assist' | 'interfaces' | 'backup' | null, interface: null as string | null, jobTab: false, cutHelp: null as CutHelp | null, sketch: false, past: false });
