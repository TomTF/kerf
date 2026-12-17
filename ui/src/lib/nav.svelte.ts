/**
 * Requests between views that do not know each other, taken and cleared by MachineView:
 * - `connectionTab`: the chip menu (in the header) asks for the connection tab of Maschine;
 * - `jobTab`: the job progress in the status bar asks for the job tab of Maschine. App opens
 *   the machine view for it (and closes the preview).
 */
export const nav = $state({ connectionTab: false, jobTab: false });
