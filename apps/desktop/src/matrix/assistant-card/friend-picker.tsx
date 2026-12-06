import { useId, useMemo, useState } from 'react'

import { Input } from '@/components/ui/input'
import { Check } from '@/lib/icons'

import type { MatrixSnapshot } from '../../../shared/matrix'
import { knownPeople, matchesName } from '../people'

const SUGGESTIONS_MAX = 5

/**
 * Picks one person (never an assistant) for an introduction or a bot-to-bot request: the people
 * the owner already chats with one-on-one, found by name, or a full `@name:server` typed in.
 * Purely local: no directory reads of its own. `value` is the chosen Matrix ID, or '' while none.
 */
export function FriendPicker({
  disabled = false,
  invalid,
  label,
  onChange,
  placeholder,
  snapshot,
  validate,
  value
}: {
  disabled?: boolean
  /** Shown under the field when the owner tried to go on without a valid person. */
  invalid?: string
  label: string
  onChange(userId: string): void
  placeholder: string
  snapshot: MatrixSnapshot
  /** Which Matrix IDs may be chosen (a person; not the owner, not an assistant). */
  validate(userId: string): boolean
  value: string
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  const people = useMemo(() => knownPeople(snapshot).filter(person => validate(person.userId)), [snapshot, validate])
  const chosen = value ? people.find(person => person.userId === value) : undefined
  const trimmed = query.trim()

  const suggestions =
    trimmed && !value
      ? people
          .filter(person => matchesName(person.name, trimmed, person.handle) || person.userId.includes(trimmed))
          .slice(0, SUGGESTIONS_MAX)
      : []

  return (
    <div className="space-y-1" data-friend-picker>
      <label className="block text-(length:--atum-t-caption) text-(--atum-ink-muted)" htmlFor={id}>
        {label}
      </label>
      <Input
        aria-describedby={invalid ? `${id}-invalid` : undefined}
        aria-invalid={invalid ? true : undefined}
        autoComplete="off"
        data-friend-picker-input
        disabled={disabled}
        id={id}
        onChange={event => {
          const next = event.target.value
          const candidate = next.trim()
          setQuery(next)
          onChange(validate(candidate) ? candidate : '')
        }}
        placeholder={placeholder}
        spellCheck={false}
        value={query}
      />
      {chosen && (
        <p
          className="flex items-center gap-1.5 text-(length:--atum-t-caption) text-(--atum-ink-muted)"
          data-friend-picker-chosen={chosen.userId}
        >
          <Check aria-hidden className="size-3.5" />
          <span className="min-w-0 truncate">
            {chosen.name} · <span className="font-mono select-text">{chosen.userId}</span>
          </span>
        </p>
      )}
      {suggestions.length > 0 && (
        <ul className="divide-y divide-(--atum-line) rounded-md border border-(--atum-line)" data-friend-picker-suggestions>
          {suggestions.map(person => (
            <li key={person.userId}>
              <button
                className="flex w-full min-w-0 items-center gap-2 px-2.5 py-1.5 text-start hover:bg-(--atum-hover)"
                data-friend-picker-option={person.userId}
                disabled={disabled}
                onClick={() => {
                  setQuery(person.name)
                  onChange(person.userId)
                }}
                type="button"
              >
                <span className="min-w-0 flex-1 truncate text-(length:--atum-t-control) text-(--atum-ink)">
                  {person.name}
                </span>
                <span className="shrink-0 truncate font-mono text-(length:--atum-t-caption) text-(--atum-ink-muted)">
                  {person.userId}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {invalid && (
        <p className="text-(length:--atum-t-caption) text-(--atum-danger)" data-friend-picker-invalid id={`${id}-invalid`} role="alert">
          {invalid}
        </p>
      )}
    </div>
  )
}

/** What to call a person in a list: their direct chat's name when known, else their Matrix ID. */
export function friendName(snapshot: MatrixSnapshot, userId: string): string {
  return knownPeople(snapshot).find(person => person.userId === userId)?.name ?? userId
}
