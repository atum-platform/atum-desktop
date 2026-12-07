/**
 * Guest → host Settings calls on `window.atumWork` (REQ-SETTINGS-STREAMLINE-01). Shared by the owner preload and the host, so
 * the preload never imports main-process code.
 */

/** S1: Work's own gear asks for a section of Atum's Settings (a closed list, `WORK_HOST_SETTINGS_TARGETS`). */
export const WORK_OPEN_HOST_SETTINGS_CHANNEL = 'atum:work:open-host-settings'

/** S2: the guest's Settings dialog finished an intentional close and its router resolved on the close's own target. */
export const WORK_SETTINGS_CLOSED_CHANNEL = 'atum:work:settings-closed'
