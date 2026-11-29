import type { MatrixPetView } from '../../shared/matrix-pet'

/**
 * Why a chat companion is or is not drawn, as one closed code per pet read (owner 2026-11-29: "No
 * pets not showing on the macbook", and main.log had nothing to say why). The stage's own lines
 * (pet-diagnostic-log.ts) start only once a sprite reaches the window; these say what stopped it
 * before that.
 */
export type MatrixPetReadOutcome =
  | 'shown'
  | 'none_selected'
  | 'off'
  | 'asset_unavailable'
  | 'visit_unavailable'
  | 'no_sprite'
  | 'cancelled'
  | 'unavailable'
  | 'failed'

export function matrixPetReadOutcome(view: MatrixPetView | undefined, error?: unknown): MatrixPetReadOutcome {
  if (!view) {
    const code = error instanceof Error ? error.message : ''

    return code === 'matrix_pet_cancelled' ? 'cancelled' : code === 'unavailable' || code.endsWith('_unavailable') ? 'unavailable' : 'failed'
  }

  if (view.sprite) {
    return 'shown'
  }

  if (view.assetUnavailable) {
    return 'asset_unavailable'
  }

  if (view.visitUnavailable) {
    return 'visit_unavailable'
  }

  if (view.selection.pet === null) {
    return 'none_selected'
  }

  return view.selection.pet.enabled ? 'no_sprite' : 'off'
}

/** One line per agent each time its outcome changes; the same outcome again writes nothing. */
export class MatrixPetReadLog {
  private readonly last = new Map<string, MatrixPetReadOutcome>()

  constructor(private readonly write: (line: string) => void) {}

  observe(agent: string, outcome: MatrixPetReadOutcome): void {
    const label = agent.slice(0, 8)

    if (this.last.get(label) === outcome) {
      return
    }

    this.last.set(label, outcome)
    this.write(`[Matrix] pet read agent=${label} outcome=${outcome}`)
  }
}
