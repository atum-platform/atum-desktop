import { describe, expect, it, vi } from 'vitest'

import { sendDriveShareEvent } from './drive-share-send'

const GRANT = '91000000-0000-4000-8000-f00000000001'
const TXN = 'atum-ds-91000000-0000-4000-8000-0000000000a1'

const content = {
  msgtype: 'm.text' as const,
  body: 'Shared a Drive item with you in Atum.' as const,
  'io.atum.drive_share': { v: 1 as const, grant_id: GRANT, kind: 'file' as const }
}

function fixture(members: string[]) {
  const sendEvent = vi.fn(async () => ({ event_id: '$sent' }))

  const room = {
    roomId: '!dm:atum.test',
    getMembers: () => members.map(userId => ({ userId, membership: 'join' })),
    maySendMessage: () => true,
    getEventForTxnId: () => undefined
  }

  const client = { getUserId: () => '@a:atum.test', getRoom: () => room, sendEvent }

  return { client: client as never, room: room as never, sendEvent }
}

describe('sending the share event', () => {
  it('sends exactly the prepared content under its transaction ID', async () => {
    const { client, room, sendEvent } = fixture(['@a:atum.test', '@b:atum.test'])

    await expect(sendDriveShareEvent(client, room, { content, matrixTransactionId: TXN })).resolves.toBe('$sent')
    expect(sendEvent).toHaveBeenCalledWith('!dm:atum.test', 'm.room.message', content, TXN)
  })

  it('refuses a group, a changed event or another transaction ID', async () => {
    const group = fixture(['@a:atum.test', '@b:atum.test', '@c:atum.test'])
    const dm = fixture(['@a:atum.test', '@b:atum.test'])

    await expect(sendDriveShareEvent(group.client, group.room, { content, matrixTransactionId: TXN })).rejects.toThrow()
    await expect(sendDriveShareEvent(dm.client, dm.room, {
      content: { ...content, body: 'Q4 budget.pdf' } as never, matrixTransactionId: TXN
    })).rejects.toThrow()
    await expect(sendDriveShareEvent(dm.client, dm.room, { content, matrixTransactionId: 'atum-fw-x' })).rejects.toThrow()
    expect(dm.sendEvent).not.toHaveBeenCalled()
  })
})
