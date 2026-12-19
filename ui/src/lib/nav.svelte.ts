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
 * Requests between views that do not know each other, taken and cleared by MachineView:
 * - `connectionTab`: the chip menu (in the header) asks for the connection tab of Maschine;
 * - `settingsTab`: the same tab for its settings ("Ändern" beside the laser offset), no address asked;
 * - `jobTab`: the job progress in the status bar asks for the job tab of Maschine. App opens
 *   the machine view for it (and closes the preview);
 * - `noticeLeft`, `noticeRight`: set by MachineView, where (px from the view's edges) the notice
 *   line lies: under the side panel, never over "Ablauf" or the jog pad (see NoticeBar).
 * And taken by CutView:
 * - `cutHelp`: open the cut data for a cut rated in Fertig (see CutHelp); kept until the cut data
 *   are closed again.
 */
export const nav = $state({ connectionTab: false, settingsTab: false, jobTab: false, noticeLeft: 0, noticeRight: 0, cutHelp: null as CutHelp | null });
