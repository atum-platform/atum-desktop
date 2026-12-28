import { teamSpaceSlashSuggestions } from './slash-commands'
import { slashCommandsCopy } from './slash-commands-copy'

export function TeamSpaceSlashMenu({
  draftText,
  locale,
  onPick
}: {
  draftText: string
  locale: string
  onPick(command: string): void
}) {
  const suggestions = teamSpaceSlashSuggestions(draftText)

  if (suggestions.length === 0) {
    return null
  }

  const copy = slashCommandsCopy(locale)

  return (
    <div aria-label={copy.label} className="px-1 pt-1" data-team-space-slash-menu role="listbox">
      {suggestions.map(name => (
        <button
          aria-selected={false}
          className="flex w-full items-baseline gap-2 rounded-(--atum-r-control) px-2 py-1.5 text-start hover:bg-(--atum-hover)"
          key={name}
          onMouseDown={e => {
            e.preventDefault()
            onPick(`/${name} `)
          }}
          role="option"
          type="button"
        >
          <span className="text-sm font-medium text-(--atum-ink)">/{name}</span>
          {copy.args[name] && <span className="text-xs text-(--atum-ink-muted)">{copy.args[name]}</span>}
          <span className="min-w-0 truncate text-xs text-(--atum-ink-muted)">{copy.hint[name]}</span>
        </button>
      ))}
    </div>
  )
}
