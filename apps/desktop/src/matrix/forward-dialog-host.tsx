import { useStore } from '@nanostores/react'
import { useEffect, useMemo, useState } from 'react'

import { useI18n } from '@/i18n'

import type { MatrixMessage, MatrixSnapshot } from '../../shared/matrix'

import { MatrixForwardDialog } from './forward-dialog'
import { type MatrixForwardTarget, matrixForwardTargets } from './forward-targets'
import { useMatrixHandles } from './person-handles'
import { $companyChannels } from './team-space/channels-store'
import { $companyConversations, $companySelfRefs } from './team-space/conversations-store'

export function MatrixForwardDialogHost({
  onClose,
  snapshot,
  source
}: {
  onClose(): void
  snapshot: MatrixSnapshot
  source: { message: MatrixMessage; name: string; roomId: string }
}) {
  const { t } = useI18n()
  const channelRecords = useStore($companyChannels)
  const conversationRecords = useStore($companyConversations)
  const selfRefRecords = useStore($companySelfRefs)
  const [companyNames, setCompanyNames] = useState<ReadonlyMap<string, string>>(new Map())

  useEffect(() => {
    if (!window.atumMatrix.companies) { return }
    let live = true
    void window.atumMatrix.companies.request({ action: 'list' }).then(res => {
      if (live && res.ok && 'companies' in res.value) {
        setCompanyNames(new Map(res.value.companies.map(c => [c.id, c.displayName])))
      }
    }).catch(() => {})

    return () => { live = false }
  }, [source])

  const selfRefs = useMemo(
    () => new Map(Object.entries(selfRefRecords).map(([k, v]) => [k.slice(k.lastIndexOf('\n') + 1), v])),
    [selfRefRecords]
  )
  const forwardHandles = useMatrixHandles(snapshot.identity?.userId)

  const targets = useMemo(() => matrixForwardTargets({
    rooms: snapshot.rooms,
    ownerUserId: snapshot.identity?.userId,
    agents: snapshot.agents,
    apps: snapshot.apps?.apps,
    sourceRoomId: source.roomId,
    encryptedFile: Boolean(source.message.attachment && source.message.encrypted),
    defaultAssistantName: t.matrixShell.assistantName,
    companyNames,
    channelStates: Object.values(channelRecords),
    conversationStates: Object.values(conversationRecords),
    companySelfRefs: selfRefs,
    handles: forwardHandles
  }), [channelRecords, companyNames, conversationRecords, forwardHandles, selfRefs, snapshot.agents, snapshot.apps?.apps, snapshot.identity?.userId, snapshot.rooms, source, t.matrixShell.assistantName])

  const send = async (target: MatrixForwardTarget, dialogNonce: string) => {
    const eventId = await window.atumMatrix.command({
      kind: 'forward',
      roomId: source.roomId,
      eventId: source.message.id,
      toRoomId: target.room.id,
      dialogNonce
    })

    if (typeof eventId !== 'string' || !eventId.startsWith('$')) {
      throw new Error('matrix_forward_failed')
    }
  }

  const sourceRoom = snapshot.rooms.find(r => r.id === source.roomId)
  const companyId = sourceRoom?.companyChannel?.companyId ?? sourceRoom?.companyConversation?.companyId

  return (
    <MatrixForwardDialog
      key={source.message.id}
      onOpenChange={open => { if (!open) { onClose() } }}
      onSend={send}
      open
      source={source.message}
      sourceName={source.name}
      targets={targets}
      teamName={companyId ? companyNames.get(companyId) ?? sourceRoom?.name : undefined}
    />
  )
}
