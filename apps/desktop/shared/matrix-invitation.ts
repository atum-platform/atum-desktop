import type { MatrixSnapshot } from './matrix'
import { isQueryEligibleAgentMxid } from './matrix-agent-attribution'

type MatrixInviterFacts = Pick<
  MatrixSnapshot,
  'identity' | 'assistant' | 'agents' | 'apps' | 'appParticipants' | 'officialAccounts' | 'founder'
>

function serverName(userId: string): string {
  const colon = userId.indexOf(':')

  return colon > 0 ? userId.slice(colon + 1) : ''
}

/** The person's own assistants and app bots, by the exact ids main enrolled or the signed catalog names. */
function ownAgentOrAppBot(facts: MatrixInviterFacts, userId: string): boolean {
  return (
    facts.assistant?.userId === userId ||
    Boolean(facts.agents?.some(agent => agent.userId === userId)) ||
    Boolean(facts.apps?.apps.some(app => app.bot?.user_id === userId)) ||
    Boolean(facts.appParticipants?.some(app => app.userId === userId))
  )
}

/** "From an assistant" only for a known agent or app bot on this account's own homeserver. A name
 * alone, or a federated look-alike such as `@agent-x:evil.org`, never earns the badge. */
export function matrixAssistantInviter(facts: MatrixInviterFacts, userId: string | undefined): boolean {
  const domain = facts.identity ? serverName(facts.identity.userId) : ''

  return Boolean(userId && domain && serverName(userId) === domain && ownAgentOrAppBot(facts, userId))
}

/**
 * Candidate assistant check strictly for deciding whether to query `/agents/attribution`:
 * true for own/catalog bots OR same-homeserver `@agent-<20hex>:<domain>` MXIDs.
 * Never used by itself to display an owner name or verified attribution badge.
 */
export function matrixCandidateAssistantInviter(facts: MatrixInviterFacts, userId: string | undefined): boolean {
  const domain = facts.identity ? serverName(facts.identity.userId) : ''

  return Boolean(
    userId &&
      domain &&
      ((serverName(userId) === domain && ownAgentOrAppBot(facts, userId)) ||
        isQueryEligibleAgentMxid(userId, domain))
  )
}

/** Decline & block never targets the person, their own assistants, an app's bot or an account Atum
 * marks: ignoring those would silently break their chats (assistant-room.ts adopts nothing from an
 * ignored creator). While the official-accounts directory has not loaded (absent), fail closed so
 * official accounts and the founder cannot be blocked; plain Decline stays available for every invitation. */
export function matrixBlockableInviter(facts: MatrixInviterFacts, userId: string | undefined): boolean {
  return Boolean(
    userId &&
      facts.identity &&
      Array.isArray(facts.officialAccounts) &&
      userId !== facts.identity.userId &&
      !ownAgentOrAppBot(facts, userId) &&
      facts.founder?.userId !== userId &&
      !facts.officialAccounts.some(account => account.userId === userId)
  )
}
