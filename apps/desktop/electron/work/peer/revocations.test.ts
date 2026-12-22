import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PEER_REVOKE_PATH, type PeerRevocation, PeerRevocations, peerRevocationSender } from './revocations'

const self = { owner: randomUUID(), deviceServiceId: randomUUID(), enrollmentEpoch: 9, routeEpoch: 3 }
const other = { deviceServiceId: randomUUID(), enrollmentEpoch: 4 }
const third = { deviceServiceId: randomUUID(), enrollmentEpoch: 1 }

let dir: string
let now: number

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'peer-revocations-'))
  now = 1_800_000_000_000
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** Each open is a restart: the journal is read again from disk. */
const open = () => new PeerRevocations(join(dir, 'peer-revocations.json'), () => now)
const said = (journal: PeerRevocations) => journal.owed().map(({ callerDeviceId, keep, reason }) => ({ callerDeviceId, keep, reason }))

describe('durable peer revocations', () => {
  it('pushes a confirmed restriction even on a partial read, without ending an unseen Mac', () => {
    open().observeSelf(self)
    open().observeDirectory(self, [other, third], true)
    open().observeDirectory(self, [{ ...other, companyRestricted: true }], false)
    expect(said(open())).toEqual([{ callerDeviceId: other.deviceServiceId, keep: null, reason: 'company_restricted' }])
  })

  it('ends a Mac that was removed or enrolled again, even while the app was closed, and nobody else', () => {
    open().observeSelf(self)
    open().observeDirectory(self, [other, third], true)
    expect(open().owed()).toEqual([])

    open().observeDirectory(self, [{ ...other, enrollmentEpoch: 5 }], true)
    expect(said(open())).toEqual([
      { callerDeviceId: other.deviceServiceId, keep: { callerEnrollmentEpoch: 5 }, reason: 'epoch_changed' },
      { callerDeviceId: third.deviceServiceId, keep: null, reason: 'device_removed' }
    ])
    expect(open().owed().every(entry => entry.owner === self.owner && entry.targetDeviceId === self.deviceServiceId &&
      entry.issuedBefore === now)).toBe(true)

    // The same directory again owes nothing more.
    open().observeDirectory(self, [{ ...other, enrollmentEpoch: 5 }], true)
    expect(open().owed()).toHaveLength(2)
  })

  it('does not take an unreadable row for a removed Mac', () => {
    open().observeDirectory(self, [other, third], true)
    open().observeDirectory(self, [other], false)
    expect(open().owed()).toEqual([])
    open().observeDirectory(self, [other], true)
    expect(said(open())).toEqual([{ callerDeviceId: third.deviceServiceId, keep: null, reason: 'device_removed' }])
  })

  it('ends sessions of an older enrollment or route of this Mac and keeps those of the current one', () => {
    open().observeSelf(self)
    open().observeSelf(self)
    expect(open().owed()).toEqual([])
    open().observeSelf({ ...self, routeEpoch: 4 })
    expect(said(open())).toEqual([{
      callerDeviceId: null, keep: { targetEnrollmentEpoch: 9, targetRouteEpoch: 4 }, reason: 'route_changed'
    }])

    const replacement = { ...self, deviceServiceId: randomUUID(), enrollmentEpoch: 1, routeEpoch: 1 }
    open().observeSelf(replacement)
    expect(open().owed().at(-1)).toMatchObject({ targetDeviceId: self.deviceServiceId, keep: null, reason: 'device_removed' })
  })

  it('answers for a binding that ended here even when Work was never told, and not for a later one', () => {
    const binding = {
      owner: self.owner, callerKind: 'desktop' as const, callerDeviceId: other.deviceServiceId, callerEnrollmentEpoch: 4,
      targetDeviceId: self.deviceServiceId, targetEnrollmentEpoch: 9, targetRouteEpoch: 3,
      targetEnvironmentId: randomUUID(), assertionId: randomUUID(), expiresAt: now + 60_000
    }

    open().observeSelf(self)
    open().observeDirectory(self, [other, third], true)
    expect(open().endedReason(binding)).toBeUndefined()

    open().observeDirectory(self, [{ ...other, enrollmentEpoch: 5 }, third], true)
    expect(open().endedReason(binding)).toBe('epoch_changed')
    expect(open().endedReason({ ...binding, callerEnrollmentEpoch: 5 })).toBeUndefined()
    expect(open().endedReason({ ...binding, callerDeviceId: third.deviceServiceId })).toBeUndefined()

    open().revokeAll('signed_out')
    expect(open().endedReason({ ...binding, callerDeviceId: third.deviceServiceId })).toBe('signed_out')
    expect(open().endedReason({ ...binding, owner: randomUUID() })).toBeUndefined()
    // Paired again after signing back in.
    expect(open().endedReason({ ...binding, expiresAt: now + 90_001 })).toBeUndefined()
  })

  it('drops an entry once no session it names can still be alive', () => {
    open().revoke(self, 'device_removed', other.deviceServiceId)
    now += 32 * 86_400_000
    open().revoke(self, 'device_removed', third.deviceServiceId)
    expect(open().owed().map(entry => entry.callerDeviceId)).toEqual([third.deviceServiceId])
  })

  it('lets a full revocation replace the narrower ones it covers', () => {
    const journal = open()
    journal.revokeAll('signed_out')
    expect(journal.owed()).toEqual([])
    journal.observeSelf(self)
    journal.observeDirectory(self, [other], true)
    journal.observeDirectory(self, [], true)
    now += 1
    journal.revokeAll('signed_out')
    expect(open().owed()).toEqual([expect.objectContaining({ callerDeviceId: null, keep: null, reason: 'signed_out', issuedBefore: now })])
  })

  it('stays bounded without forgetting anyone', () => {
    const journal = open()

    for (let n = 0; n < 70; n++) {journal.revoke(self, 'device_removed', randomUUID())}
    expect(journal.owed().length).toBeLessThanOrEqual(64)
    expect(journal.owed().some(entry => entry.callerDeviceId === null)).toBe(true)
  })

  it('keeps each one owed until Work confirms it, across failures and restarts', async () => {
    const journal = open()
    journal.observeSelf(self)
    journal.observeDirectory(self, [other, third], true)
    journal.observeDirectory(self, [], true)
    const sent: PeerRevocation[] = []

    const send = vi.fn(async (entry: PeerRevocation) => {
      sent.push(entry)

      return sent.length === 1
    })

    expect(await Promise.all([journal.flush(send), journal.flush(send)])).toEqual([false, false])
    expect(send).toHaveBeenCalledTimes(2)
    expect(open().owed()).toEqual([sent[1]])
    send.mockRejectedValueOnce(new Error('stopped'))
    expect(await open().flush(send)).toBe(false)
    send.mockResolvedValue(true)
    expect(await open().flush(send)).toBe(true)
    expect(open().owed()).toEqual([])
  })

  it('ends every peer when what it owed can no longer be read', () => {
    writeFileSync(join(dir, 'peer-revocations.json'), '{"version":1,"owed":[{}]}')
    open().observeSelf(self)
    expect(said(open())).toEqual([{ callerDeviceId: null, keep: null, reason: 'session_revoked' }])
  })

  it('never brings back a Work home that is gone', () => {
    const journal = open()
    journal.observeSelf(self)
    rmSync(dir, { recursive: true })
    journal.revokeAll('signed_out')
    expect(existsSync(dir)).toBe(false)
  })

  it('tells Work over loopback with the connector secret and takes only 204 as done', async () => {
    const journal = open()
    journal.observeSelf(self)
    journal.revokeAll('host_withdrawn')
    const request = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }))
    const send = peerRevocationSender('http://127.0.0.1:43210', 'secret', request)

    expect(await send(journal.owed()[0])).toBe(true)
    expect(request).toHaveBeenCalledWith(new URL('http://127.0.0.1:43210' + PEER_REVOKE_PATH), expect.objectContaining({
      method: 'POST', redirect: 'error', headers: { authorization: 'Bearer secret', 'content-type': 'application/json' }
    }))
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({ version: 1, ...journal.owed()[0] })

    for (const status of [200, 401, 404, 405, 503]) {
      request.mockResolvedValueOnce(new Response(null, { status }))
      expect(await send(journal.owed()[0])).toBe(false)
    }
  })
})
