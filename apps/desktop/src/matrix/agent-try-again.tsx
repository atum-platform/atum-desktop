import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'

import type { MatrixAgentView } from '../../shared/matrix'

import { useChatCopy } from './chat-copy'
import { useLaunchCopy } from './launch-copy'
import { type MatrixReadinessAction, matrixReadinessCopy } from './readiness-copy'

const agentRetryKind = (
  agent: MatrixAgentView,
  readinessAction: MatrixReadinessAction | undefined
): 'reconnect' | 'retry' | undefined =>
  agent.setup === 'failed' || agent.setup === 'action_required'
    ? 'retry'
    : readinessAction === 'reconnect' || readinessAction === 'retry'
      ? readinessAction
      : undefined

export function AgentTryAgain({ agent, fail }: { agent: MatrixAgentView; fail(cause?: unknown): void }) {
  const { locale, t } = useI18n()
  const chat = useChatCopy()
  const words = useLaunchCopy()
  const [pending, setPending] = useState(false)
  const readiness = agent.readiness
    ? matrixReadinessCopy(agent.readiness, undefined, { ...t.matrixShell, ...words }, t.atum.startup.opening, locale)
    : undefined
  const kind = agentRetryKind(agent, readiness?.action)

  if (!kind) {
    return null
  }

  const reconnect = kind === 'reconnect'

  return (
    <Tip label={readiness?.title ?? t.matrixShell.agentUnavailable}>
      <Button
        className="me-1 shrink-0"
        data-matrix-agent-retry={reconnect ? 'reconnect' : 'retry'}
        disabled={pending}
        onClick={() => {
          setPending(true)
          const req = reconnect
            ? (window.atumMatrix.reconnectAgent?.(agent.principal) ?? window.atumMatrix.retryReadiness())
            : agent.isDefault && (agent.setup === 'failed' || agent.setup === 'action_required')
              ? window.atumMatrix.setupAssistant()
              : window.atumMatrix.retryReadiness()
          void req.catch(fail).finally(() => setPending(false))
        }}
        size="sm"
        variant="text"
      >
        {reconnect ? words.reconnect : chat.agentTryAgain}
      </Button>
    </Tip>
  )
}
