/**
 * Static shell metadata the Work guest reads as `window.atumWork.shell` (REQ-WORK-CHATS-UNIFIED-SHELL-01 S1).
 * Shared by the owner preload and main, so the preload never imports main-process code.
 *
 * Chats and Atum Work paint their shell chrome from one generated Kit sheet (packages/atum-kit/dist/atum-shell.css).
 * The sheet keys its materials off `html[data-atum-vibrancy]`, which the desktop sets in index.html; the guest
 * learns the window's material here and sets the same attribute on its own root. Static data only: no channel,
 * no command. Main owns the value and hands it to the guest as one launch argument (`additionalArguments`).
 */
import shell from '../../../../../packages/atum-kit/dist/atum-shell.json'

/** The window material: the vibrancy material's name (the value of `html[data-atum-vibrancy]`), or opaque. */
export type WorkShellMaterial = 'opaque' | 'sidebar'

export interface WorkShellInfo {
  /** The Kit shell contract (`atum-shell.json` `version`); the guest's vendored sheet must carry the same one. */
  readonly version: number
  readonly material: WorkShellMaterial
}

export const WORK_SHELL_MATERIALS: readonly WorkShellMaterial[] = [shell.material.values.vibrancy, shell.material.values.opaque] as WorkShellMaterial[]

/** The one launch argument main adds to the guest's renderer. */
export const WORK_SHELL_MATERIAL_ARGUMENT = '--atum-work-shell-material='

export function workShellMaterialArgument(material: WorkShellMaterial): string {
  return `${WORK_SHELL_MATERIAL_ARGUMENT}${WORK_SHELL_MATERIALS.includes(material) ? material : shell.material.values.opaque}`
}

/** The material named on the command line; anything missing or unknown is opaque (the sheet's safe default). */
export function readWorkShellMaterial(argv: readonly string[]): WorkShellMaterial {
  const named = argv.find(arg => typeof arg === 'string' && arg.startsWith(WORK_SHELL_MATERIAL_ARGUMENT))?.slice(WORK_SHELL_MATERIAL_ARGUMENT.length)

  return WORK_SHELL_MATERIALS.find(material => material === named) ?? (shell.material.values.opaque as WorkShellMaterial)
}

/** The frozen `window.atumWork.shell` value. */
export function workShellInfo(argv: readonly string[]): WorkShellInfo {
  return Object.freeze({ version: shell.version, material: readWorkShellMaterial(argv) })
}
