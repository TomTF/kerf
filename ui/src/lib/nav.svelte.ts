/**
 * Requests between views that do not know each other, taken and cleared by MachineView:
 * - `connectionTab`: the chip menu (in the header) asks for the connection tab of Maschine;
 * - `jobTab`: the job progress in the status bar asks for the job tab of Maschine. App opens
 *   the machine view for it (and closes the preview);
 * - `noticeLeft`, `noticeRight`: set by MachineView, where (px from the view's edges) the notice
 *   line lies: under the side panel, never over "Ablauf" or the jog pad (see NoticeBar).
 */
export const nav = $state({ connectionTab: false, jobTab: false, noticeLeft: 0, noticeRight: 0 });
