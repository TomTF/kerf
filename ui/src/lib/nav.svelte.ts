/**
 * Requests between views that do not know each other. The chip menu (in the header) asks for the
 * connection tab of Maschine; MachineView takes the request and clears it.
 */
export const nav = $state({ connectionTab: false });
