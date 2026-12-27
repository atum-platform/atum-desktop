import { useStore } from '@nanostores/react'
import { lazy, Suspense, useEffect } from 'react'

import type { MatrixSnapshot } from '../../../shared/matrix'

import { $assistantCard, closeAssistantCard } from './store'

export { $assistantCard, $assistantNameOverrides, closeAssistantCard, openAssistantCard, settleAssistantNames, withAssistantNames } from './store'

const LazyAssistantCardModal = lazy(() =>
  import('./assistant-card-modal').then(module => ({ default: module.AssistantCardModal }))
)

/**
 * The one card, wherever it was opened from (a roster row's menu, ⌘I, the chat header, an
 * app's "Info"). It follows the snapshot: an assistant that is deleted or leaves the roster
 * takes its card with it.
 */
export function AssistantCardHost({
  compact,
  inPanel,
  openChat,
  snapshot
}: {
  compact: boolean
  /** The assistant's card opens as the panel beside its chat instead (the window routes it there). */
  inPanel?(principal: string): boolean
  /** The roster's own way to open (or start) an assistant's chat. */
  openChat?: ((fresh?: boolean, agentId?: string, roomId?: string) => Promise<void>) | null
  snapshot: MatrixSnapshot
}) {
  const target = useStore($assistantCard)

  const agent =
    target?.kind === 'agent' ? snapshot.agents?.find(each => each.principal === target.principal) : undefined

  const app = target?.kind === 'app' ? snapshot.apps?.apps.find(each => each.app_id === target.appId) : undefined
  const missing = Boolean(target) && !agent && !app

  // Its assistant is gone (deleted, signed out): the card goes too.
  useEffect(() => {
    if (missing) {
      closeAssistantCard()
    }
  }, [missing])

  if (!target || (agent && inPanel?.(agent.principal)) || (!agent && !app)) {
    return null
  }

  return (
    <Suspense fallback={null}>
      <LazyAssistantCardModal agent={agent} app={app} compact={compact} openChat={openChat} snapshot={snapshot} target={target} />
    </Suspense>
  )
}
