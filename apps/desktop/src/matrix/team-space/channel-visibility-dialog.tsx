import { useEffect, useState } from 'react'

import { ConfirmDialog } from '@/components/ui/confirm-dialog'

import type { MatrixCompanyBridge } from '../../../shared/matrix-company'

import { useTeamSpaceCopy } from './copy'
import { type MutationOutcome, outcomeText, type TeamSpaceMutate } from './outcome'
import { requestTeamSpace } from './request'
import { type CompanyChannelView, isDefaultChannel } from './views'

interface FreshChannel {
  generation: number
  visibility: 'public' | 'private'
  /** The Shell said publishing exposes earlier messages (`Atum-Channel-Publish-Exposes-Prior-History`). */
  warns: boolean
}

const UNAVAILABLE: Extract<MutationOutcome, { ok: false }> = { ok: false, error: 'unavailable', uncertain: false }

/**
 * Convert a channel to private or public (Team Space authority Wave 1, `POST H/set-visibility`). The same room,
 * its timeline, files and members stay. The channel is read fresh first: its generation goes with the change, and
 * publishing a private channel is offered only where the Shell advertises the history warning, which is shown and
 * confirmed before anything is sent (company members who join later can read what was said while it was private).
 */
export function ChannelVisibilityDialog({
  allowed,
  bridge,
  channel,
  companyId,
  mutate,
  onChanged,
  onClose
}: {
  /** The viewer may make this change now (creator or admin to private, admin to public). */
  allowed: boolean
  bridge: MatrixCompanyBridge
  channel: CompanyChannelView
  companyId: string
  mutate: TeamSpaceMutate
  onChanged(): void
  onClose(): void
}) {
  const { company, team } = useTeamSpaceCopy()
  const [fresh, setFresh] = useState<FreshChannel | null>()
  const target = channel.visibility === 'public' ? 'private' : 'public'
  const name = isDefaultChannel(channel) ? company.defaultChannelName : channel.displayName

  useEffect(() => {
    let live = true

    void requestTeamSpace(bridge, { action: 'read-admitted-channel', companyId, channelId: channel.id }).then(result => {
      if (!live) {return}
      setFresh(result.ok
        ? {
            generation: result.value.channel.channelGeneration,
            visibility: result.value.channel.visibility,
            warns: result.value.publishExposesPriorHistory === true
          }
        : null)
    })

    return () => {
      live = false
    }
  }, [bridge, channel.id, companyId])

  // Publishing needs the Shell's own warning; without it this Shell does not offer the change.
  const blocked = !allowed
    ? team.noLongerAllowed
    : fresh === null || (fresh && target === 'public' && !fresh.warns)
      ? outcomeText(UNAVAILABLE, team, company)
      : fresh && fresh.visibility === target
        ? team.noLongerAllowed
        : undefined

  const confirm = async () => {
    if (!fresh) {
      throw new Error(outcomeText(UNAVAILABLE, team, company))
    }

    const outcome = await mutate({
      action: 'channel-set-visibility',
      companyId,
      channelId: channel.id,
      requestId: globalThis.crypto.randomUUID(),
      visibility: target,
      expectedChannelGeneration: fresh.generation
    })

    if (!outcome) {
      return
    }

    if (outcome.ok) {
      onChanged()

      return
    }

    // An unclear outcome stays with the workspace's Retry (the same request); a refusal is said here.
    if (!outcome.uncertain) {
      throw new Error(outcomeText(outcome, team, company))
    }
  }

  return (
    <ConfirmDialog
      blockedReason={blocked}
      cancelLabel={company.cancel}
      confirmLabel={target === 'private' ? team.channelMakePrivateConfirm : team.channelMakePublicConfirm}
      description={
        <span className="grid gap-2" data-matrix-channel-visibility={target}>
          <span>{target === 'private' ? team.channelMakePrivateBody : team.channelMakePublicBody}</span>
          {target === 'public' && <strong data-matrix-channel-publish-history>{team.channelMakePublicHistory}</strong>}
        </span>
      }
      onClose={onClose}
      onConfirm={confirm}
      open
      title={`${target === 'private' ? team.channelMakePrivate : team.channelMakePublic}: ${name}`}
    />
  )
}
