import { Plus } from '@/lib/icons-core'

import { useRosterCreateButtonCopy } from './roster-create-button-copy'
import { RosterFootButton } from './roster-foot-button'

/** The way to grow the assistants list: the last row of the roster's Assistants section (owner,
 * 2026-11-27), quiet, in the rows' own language. A circle "+" sits where an avatar would, so it
 * reads as an action, never as an assistant with nobody in it. */
export function NewAssistantButton({ disabled, onClick }: { disabled?: boolean; onClick(): void }) {
  const copy = useRosterCreateButtonCopy()

  return (
    <RosterFootButton
      data-atum-create-agent
      disabled={disabled}
      foot="data-atum-agents-foot"
      icon={<Plus className="size-3.5" strokeWidth={1.8} />}
      label={copy.newAssistant}
      onClick={onClick}
    />
  )
}
