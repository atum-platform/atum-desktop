import { Button } from '@/components/ui/button'
import { Robot, RosetteCheck } from '@/lib/icons-core'
import { cn } from '@/lib/utils'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { isQueryEligibleAgentMxid, matrixAgentServerName, type MatrixVerifiedAgentAttribution } from '../../shared/matrix-agent-attribution'
import { matrixAssistantInviter } from '../../shared/matrix-invitation'

import { type MatrixAgentAttributionEntry, useMatrixAgentAttribution } from './agent-attribution-store'
import { type BotCommsBadgeCopy, useBotCommsBadgeCopy } from './bot-comms-badge-copy'
import { directPartner } from './people'

/**
 * MSG-SLICE-4 verified attribution, drawn. An owner's name only ever comes from the platform's
 * attribution answer for that exact assistant ID (S1): never a Matrix display name, a room name
 * or the ID's shape. A failed check is said as a failure with Retry, never as "unverified" (S3).
 */

/** "Alice's assistant", "Assistant from Acme", or "Your assistant" for one of the owner's own. */
export function verifiedAssistantLabel(
  copy: BotCommsBadgeCopy,
  data: MatrixVerifiedAgentAttribution,
  ownUserId?: string
): string {
  if (data.ownerMxid && ownUserId && data.ownerMxid === ownUserId) {
    return copy.yourAssistant
  }

  const owner = data.ownerDisplayName.trim()

  if (!owner) {
    return copy.verifiedAssistant
  }

  return data.ownerKind === 'organization' ? copy.organizationAssistant(owner) : copy.ownersAssistant(owner)
}

/** Whether this ID is an assistant on the owner's own server that the platform could vouch for. */
export function attributionEligible(snapshot: Pick<MatrixSnapshot, 'identity'>, userId: string | undefined): boolean {
  const own = snapshot.identity?.userId

  return Boolean(own && userId && isQueryEligibleAgentMxid(userId, matrixAgentServerName(own)))
}

export type RequestAttribution =
  | { kind: 'verified'; label: string }
  | { kind: 'assistant'; label: string }
  | { kind: 'unverified'; label: string }

/**
 * What a Requests row says about who sent it: a verified owner first; then the owner's own or a
 * catalog assistant ("From an assistant"); then a neutral "Assistant" for an assistant on this
 * server the platform did not vouch for. A person, a check in flight or a failed check: nothing.
 */
export function requestAttributionFor(
  snapshot: Parameters<typeof matrixAssistantInviter>[0],
  inviterId: string | undefined,
  entry: MatrixAgentAttributionEntry | undefined,
  copy: BotCommsBadgeCopy,
  assistantRequest: string
): RequestAttribution | undefined {
  if (!inviterId) {
    return undefined
  }

  if (entry?.status === 'verified') {
    return { kind: 'verified', label: verifiedAssistantLabel(copy, entry.data, snapshot.identity?.userId) }
  }

  if (matrixAssistantInviter(snapshot, inviterId)) {
    return { kind: 'assistant', label: assistantRequest }
  }

  if (entry?.status === 'unverified' && attributionEligible(snapshot, inviterId)) {
    return { kind: 'unverified', label: copy.unverifiedAssistant }
  }

  return undefined
}

/** The calm verified pill: a rosette and "Alice's assistant". */
export function VerifiedAssistantPill({
  className,
  label,
  prefix
}: {
  className?: string
  label: string
  /** "Verified · " before the label, where the context does not already say it. */
  prefix?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full min-w-0 shrink-0 items-center gap-1 rounded-full bg-(--atum-accent)/10 px-1.5 text-(length:--atum-t-label) leading-(--atum-lh-label) font-medium text-(--atum-accent)',
        className
      )}
      data-verified-assistant="true"
    >
      <RosetteCheck aria-hidden className="size-3 shrink-0" />
      <span className="min-w-0 truncate">{prefix ? `${prefix} · ${label}` : label}</span>
    </span>
  )
}

/** The neutral pill for an assistant nobody vouched for: never an owner's name. */
export function UnverifiedAssistantPill({ label }: { label: string }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-(--atum-sunk) px-1.5 text-(length:--atum-t-label) leading-(--atum-lh-label) font-medium text-(--atum-ink-muted)"
      data-verified-assistant="false"
    >
      <Robot aria-hidden className="size-3 shrink-0" />
      {label}
    </span>
  )
}

/**
 * The Safe Invite Preview's inviter card: who sent the invitation (name, exact ID, selectable)
 * and, for an assistant on this server, what the platform says about whose it is. A failed check
 * is a quiet band with Retry; the invitation's own buttons are never held back by it.
 */
export function InviteAttributionCard({
  room,
  snapshot
}: {
  room: Pick<MatrixRoom, 'inviterId' | 'inviterName'>
  snapshot: MatrixSnapshot
}) {
  const copy = useBotCommsBadgeCopy()
  const inviterId = room.inviterId
  const eligible = attributionEligible(snapshot, inviterId)
  const attribution = useMatrixAgentAttribution(snapshot, eligible ? [inviterId] : [])
  const entry = eligible ? attribution.get(inviterId) : undefined

  if (!inviterId) {
    return null
  }

  const name = room.inviterName?.trim()

  return (
    <div className="rounded-lg bg-(--atum-sunk) px-3 py-2" data-invite-attribution={entry?.status ?? 'none'} data-invite-preview>
      <p className="text-(length:--atum-t-caption) text-(--atum-ink-muted)">{copy.inviteFrom}</p>
      {name && name !== inviterId && (
        <p className="truncate text-(length:--atum-t-control) font-medium text-(--atum-ink)" data-invite-inviter-name>
          {name}
        </p>
      )}
      <p className="font-mono text-(length:--atum-t-caption) break-all text-(--atum-ink-muted) select-text" data-invite-inviter-id>
        {inviterId}
      </p>
      {entry?.status === 'verified' && (
        <div className="mt-1.5 space-y-0.5">
          <VerifiedAssistantPill
            label={verifiedAssistantLabel(copy, entry.data, snapshot.identity?.userId)}
            prefix={copy.verified}
          />
          {entry.data.ownerMxid && (
            <p className="font-mono text-(length:--atum-t-caption) text-(--atum-ink-faint) select-text" data-invite-owner-id>
              {entry.data.ownerMxid}
            </p>
          )}
        </div>
      )}
      {entry?.status === 'unverified' && (
        <p className="mt-1.5 flex items-center gap-1.5 text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-invite-unverified>
          <UnverifiedAssistantPill label={copy.unverifiedAssistant} />
          <span>{copy.attributionUnverified}</span>
        </p>
      )}
      {entry?.status === 'loading' && (
        <p className="mt-1.5 text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-invite-checking role="status">
          {copy.attributionChecking}
        </p>
      )}
      {entry?.status === 'error' && (
        <div
          className="notice-band mt-1.5 flex items-center gap-2"
          data-error-code={entry.code}
          data-invite-attribution-error
          data-tone="notice"
          role="alert"
        >
          <span className="min-w-0 flex-1">
            {entry.code === 'rate_limited' ? copy.attributionRateLimited : copy.attributionError}
          </span>
          <Button onClick={() => attribution.retry(inviterId)} size="inline" type="button" variant="textStrong">
            {copy.retry}
          </Button>
        </div>
      )}
    </div>
  )
}

/**
 * A direct chat with a friend's assistant says whose it is in the header, once the platform
 * vouches for it. Nothing while unverified, checking or failed: the name alone stays.
 */
export function MatrixDirectAssistantAttribution({ room, snapshot }: { room: MatrixRoom; snapshot: MatrixSnapshot }) {
  const copy = useBotCommsBadgeCopy()
  const own = snapshot.identity?.userId
  const partner = own && room.membership === 'join' && !room.assistant ? directPartner(room, own) : undefined
  const eligible = attributionEligible(snapshot, partner)
  const attribution = useMatrixAgentAttribution(snapshot, eligible ? [partner] : [])
  const entry = eligible ? attribution.get(partner) : undefined

  if (entry?.status !== 'verified') {
    return null
  }

  return (
    <span className="flex min-w-0 shrink items-center [-webkit-app-region:no-drag]" data-matrix-header-verified-assistant>
      <VerifiedAssistantPill label={verifiedAssistantLabel(copy, entry.data, own)} />
    </span>
  )
}
