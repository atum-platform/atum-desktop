import { atom } from 'nanostores'

/**
 * The title bar's hide-left-panel button for Team Space, as Chat's hides its roster. Window-wide,
 * not per company: switching companies keeps the panel as the person left it.
 */
export const $teamSpaceSidebarHidden = atom(false)

export function toggleTeamSpaceSidebar(): void {
  $teamSpaceSidebarHidden.set(!$teamSpaceSidebarHidden.get())
}
