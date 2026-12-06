/**
 * The browser's native `m.typing` three-dot indicator. The user IDs come from the canonical SDK
 * snapshot (`MatrixSnapshot.typing`, projected by apps/desktop/shared/matrix-typing.ts: joined
 * members only, never you, never someone ignored). The label rules and English words follow
 * desktop's `formatMatrixTypingLabel` / `formatMatrixTypingNames`
 * (apps/desktop/src/matrix/typing-indicator.tsx) and chat copy (apps/desktop/src/matrix/chat-copy.ts);
 * those modules are React/i18n bound, so the few pure lines are kept here.
 */
import type { MatrixMember } from '../../../apps/desktop/shared/matrix'

const MAX_NAMED = 3
type TypingMember = Pick<MatrixMember, 'userId' | 'name'>

/** A readable name: the room member's profile name, else the Matrix ID's localpart. */
export function typingName(userId: string, members: readonly TypingMember[] = []): string {
  const name = members.find(member => member.userId === userId)?.name?.trim()
  if (name) return name
  const localpart = /^@([^:]+):/.exec(userId)?.[1]
  return localpart || userId
}

/** "Linh is typing…", "Linh and Minh are typing…", "Several people are typing…". */
export function typingLabel(names: readonly string[]): string {
  if (names.length === 0) return ''
  if (names.length === 1) return `${names[0]} is typing…`
  if (names.length <= MAX_NAMED) return `${new Intl.ListFormat('en', { type: 'conjunction' }).format(names)} are typing…`
  return 'Several people are typing…'
}

/** Compact visible names beside the dots: "Linh, Minh +2" rather than a raw overflow. */
export function typingNames(names: readonly string[]): string {
  if (names.length <= MAX_NAMED) return names.join(', ')
  const shown = MAX_NAMED - 1
  return `${names.slice(0, shown).join(', ')} +${names.length - shown}`
}

/**
 * Paints `#typing-indicator`. The element is the polite live region itself; it is cleared and
 * hidden whenever nobody is typing, no room is open, or the runtime has ended (pass `[]`).
 * The spoken label and the visible names are tracked separately: an unchanged label leaves the
 * live region alone so assistive technology does not re-announce it, while the visible names
 * (hidden from AT) still follow who is typing, for example "Linh, Minh +2" becoming "+3".
 */
export function renderTypingIndicator(element: HTMLElement, typing: readonly string[], members: readonly TypingMember[] = []) {
  const names = typing.map(userId => typingName(userId, members))
  const label = typingLabel(names)
  const shown = typingNames(names)
  if (element.dataset.label === label && element.hidden === !label) {
    const visible = element.querySelector<HTMLElement>('.typing-names')
    if (label && visible && visible.textContent !== shown) visible.textContent = shown
    return
  }
  element.dataset.label = label
  if (!label) {
    element.hidden = true
    element.removeAttribute('aria-label')
    element.replaceChildren()
    return
  }
  const dots = document.createElement('span')
  dots.className = 'typing-dots'
  dots.setAttribute('aria-hidden', 'true')
  dots.append(...[0, 1, 2].map(() => Object.assign(document.createElement('span'), { className: 'typing-dot' })))
  const visible = document.createElement('span')
  visible.className = 'typing-names'
  visible.setAttribute('aria-hidden', 'true')
  visible.textContent = shown
  const spoken = document.createElement('span')
  spoken.className = 'visually-hidden'
  spoken.textContent = label
  element.setAttribute('aria-label', label)
  element.replaceChildren(dots, visible, spoken)
  element.hidden = false
}
