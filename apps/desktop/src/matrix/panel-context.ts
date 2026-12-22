import { atom } from 'nanostores'

import type { AppPanelContextIntent } from '../../shared/app-panel-context'

/**
 * The page open beside the visible chat, as the composer may name it. It carries a label and three
 * opaque strings: the address and the record stay in main, which alone decides what is sent.
 */
export interface MatrixPanelContext extends AppPanelContextIntent {
  label: string
  /** The account, device and room it belongs to (`matrixWorkbenchScope`). */
  scope: string
}

export const $panelContext = atom<MatrixPanelContext | null>(null)

export function setPanelContext(next: MatrixPanelContext | null): void {
  $panelContext.set(next)
}

/**
 * Unsent drafts whose person said not to include the page. Kept outside the composer, which unmounts
 * with its room, and by draft rather than by page: another page or another item never undoes it.
 */
export const $panelContextDismissed = atom<ReadonlySet<string>>(new Set())

export function panelContextDraft(userId: string | undefined, roomId: string): string {
  return `${userId ?? ''}\u0000${roomId}`
}

export function dismissPanelContext(draft: string): void {
  $panelContextDismissed.set(new Set([...$panelContextDismissed.get(), draft]))
}

/** The draft is gone (sent): the next one starts with the pill again. */
export function forgetPanelContextDismissal(draft: string): void {
  if ($panelContextDismissed.get().has(draft)) {
    $panelContextDismissed.set(new Set([...$panelContextDismissed.get()].filter(each => each !== draft)))
  }
}

/** The pill to show, or nothing. What is not shown is never sent. */
export function shownPanelContext(input: {
  context: MatrixPanelContext | null
  dismissed: ReadonlySet<string>
  draft: string
  scope: string
  appId: string | undefined
  /** The box would send an ordinary, new, top-level text message to this app's own chat. */
  ordinary: boolean
}): MatrixPanelContext | null {
  const { appId, context, dismissed, draft, ordinary, scope } = input

  return context && ordinary && context.scope === scope && context.appId === appId && !dismissed.has(draft) ? context : null
}

export function panelContextIntent(context: MatrixPanelContext): AppPanelContextIntent {
  return { appId: context.appId, viewId: context.viewId, revision: context.revision }
}

/** Locked copy (plan §4.1). Other locales read English. */
const COPY = {
  en: { viewing: (label: string) => `Viewing: ${label}`, dismiss: "Don't include this page" },
  vi: { viewing: (label: string) => `Đang xem: ${label}`, dismiss: 'Không gửi kèm trang này' }
} as const

export function panelContextCopy(locale: string | undefined) {
  return COPY[locale === 'vi' ? 'vi' : 'en']
}
