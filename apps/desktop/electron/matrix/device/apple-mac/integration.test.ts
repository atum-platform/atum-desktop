import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { APPLE_MAC_SETTINGS_URLS, MATRIX_APPLE_MAC_IPC } from '../../../../shared/matrix-apple-mac'
import { DeviceLedger } from '../ledger'
import { EXEC_DENIED, resolveProtectedPaths } from '../protected-paths'
import { generateSeatbeltProfile } from '../seatbelt'
import { DeviceService } from '../service'

import { createAppleMacConfirmHandler, formatAppleMacConfirmDialog } from './confirm'
import { type AppleMacProgressEnvelope, type AppleMacReceiptMetadata, type AppleMacResponseEnvelope } from './contract'
import {
  type AppleMacBackend,
  AppleMacBridge,
  type AppleMacNativeStatus
} from './gate'
import { registerMatrixAppleMacIpc } from './ipc'
import { AppleMacWriteLedger } from './ledger'
import { runAtumAppleBridge } from './runner'
import { AppleMacSettingsStore } from './settings'
import { AppleMacSocketServer, createNativePeerUidVerifier } from './socket'

const tempDirs: string[] = []

function makeTempDir(prefix = 'atum-apple-mac-test-'): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)

  return dir
}

function makeUuidV4(): string {
  return randomUUID().toLowerCase()
}

function defaultReadyStatus(overrides: Partial<AppleMacNativeStatus> = {}): AppleMacNativeStatus {
  return {
    calendar: 'ready',
    reminders: 'ready',
    contacts: 'ready',
    notes: 'ready',
    mail: 'ready',
    mac_awake: true,
    screen_locked: false,
    ...overrides
  }
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('AppleMacSettingsStore & AppleMacWriteLedger', () => {
  it('serializes overlapping owner generations and fails closed on unreadable records', async () => {
    const options = { directory: makeTempDir(), ownerId: 'owner' }
    const ledgers = [new AppleMacWriteLedger(options), new AppleMacWriteLedger(options)]
    await Promise.all(ledgers.map(ledger => ledger.size()))
    const input = { effect_id: makeUuidV4(), op: 'reminders.complete' as const, owner_turn_id: 'turn', args: { id: 'r' } }
    const duplicate = await Promise.all(ledgers.map(ledger => ledger.begin(input)))
    expect(duplicate.map(result => result.decision)).toEqual(['proceed', 'outcome_unknown'])
    const rest = await Promise.all([0, 1, 0].map(index => ledgers[index]!.begin({ ...input, effect_id: makeUuidV4() })))
    expect(rest.map(result => result.decision)).toEqual(['proceed', 'proceed', 'limit_reached'])
    writeFileSync(ledgers[0]!.path(), '{')
    await expect(new AppleMacWriteLedger(options).begin(input)).rejects.toThrow()
  })

  it('defaults all 5 sources strictly OFF and persists with 0600 permissions', () => {
    const dir = makeTempDir()
    const store = new AppleMacSettingsStore({ directory: dir, ownerId: 'owner-a' })

    expect(store.snapshot()).toEqual({
      calendar: false,
      reminders: false,
      contacts: false,
      notes: false,
      mail: false
    })

    const changes: boolean[] = []
    store.subscribe(snap => changes.push(snap.calendar))
    store.setEnabled('calendar', true)

    expect(changes).toEqual([true])
    expect(statSync(store.path()).mode & 0o777).toBe(0o600)

    const reloaded = new AppleMacSettingsStore({ directory: dir, ownerId: 'owner-a' })
    expect(reloaded.isEnabled('calendar')).toBe(true)
    expect(reloaded.isEnabled('mail')).toBe(false)
  })

  it('reconciles pending entries on launch, enforces conflict/replay/3-completions/capacity, and writes 0600', async () => {
    const dir = makeTempDir()
    const ledger = new AppleMacWriteLedger({ directory: dir, ownerId: 'owner-a', maxEntries: 5 })
    const effect1 = makeUuidV4()

    const first = await ledger.begin({
      effect_id: effect1,
      owner_turn_id: '$turn1',
      op: 'calendar.create',
      args: { title: 'Sync', start: '2026-12-22T10:00:00Z', end: '2026-12-22T11:00:00Z', external_content_read_in_turn: false }
    })
    expect(first.decision).toBe('proceed')
    expect(statSync(ledger.path()).mode & 0o777).toBe(0o600)

    // Same effect_id while pending -> outcome_unknown
    const samePending = await ledger.begin({
      effect_id: effect1,
      owner_turn_id: '$turn1',
      op: 'calendar.create',
      args: { title: 'Sync', start: '2026-12-22T10:00:00Z', end: '2026-12-22T11:00:00Z', external_content_read_in_turn: false }
    })
    expect(samePending.decision).toBe('outcome_unknown')

    // Same effect_id with different args -> conflict
    const conflict = await ledger.begin({
      effect_id: effect1,
      owner_turn_id: '$turn1',
      op: 'calendar.create',
      args: { title: 'Different', start: '2026-12-22T10:00:00Z', end: '2026-12-22T11:00:00Z', external_content_read_in_turn: false }
    })
    expect(conflict.decision).toBe('conflict')

    // Crash recovery on new instance: pending -> terminal outcome_unknown
    const restarted = new AppleMacWriteLedger({ directory: dir, ownerId: 'owner-a', maxEntries: 5 })
    expect(await restarted.reconcileOnLaunch()).toBe(1)
    const afterCrash = await restarted.begin({
      effect_id: effect1,
      owner_turn_id: '$turn1',
      op: 'calendar.create',
      args: { title: 'Sync', start: '2026-12-22T10:00:00Z', end: '2026-12-22T11:00:00Z', external_content_read_in_turn: false }
    })
    expect(afterCrash.decision).toBe('outcome_unknown')

    // 3 reminders.complete per owner_turn_id (counting pending & outcome_unknown) -> 4th is limit_reached
    for (let i = 0; i < 3; i += 1) {
      const res = await restarted.begin({
        effect_id: makeUuidV4(),
        owner_turn_id: '$turn-complete',
        op: 'reminders.complete',
        args: { id: `REM-${i}`, external_content_read_in_turn: false }
      })
      expect(res.decision).toBe('proceed')
    }

    const fourth = await restarted.begin({
      effect_id: makeUuidV4(),
      owner_turn_id: '$turn-complete',
      op: 'reminders.complete',
      args: { id: 'REM-3', external_content_read_in_turn: false }
    })
    expect(fourth.decision).toBe('limit_reached')

    // Capacity limit (maxEntries: 5): 1 terminal (outcome_unknown) + 4 pending -> 6th prunes the oldest terminal entry and proceeds.
    const fifth = await restarted.begin({
      effect_id: makeUuidV4(),
      owner_turn_id: '$turn-other',
      op: 'notes.create',
      args: { title: 'Note', body: 'hi', external_content_read_in_turn: false }
    })
    expect(fifth.decision).toBe('proceed')

    const sixth = await restarted.begin({
      effect_id: makeUuidV4(),
      owner_turn_id: '$turn-other',
      op: 'notes.create',
      args: { title: 'Note2', body: 'hi', external_content_read_in_turn: false }
    })
    expect(sixth.decision).toBe('proceed')
    expect(await restarted.size()).toBe(5)

    // Now all 5 entries are pending (none terminal): 7th must return unavailable and never prune pending.
    const seventh = await restarted.begin({
      effect_id: makeUuidV4(),
      owner_turn_id: '$turn-other',
      op: 'notes.create',
      args: { title: 'Note3', body: 'hi', external_content_read_in_turn: false }
    })
    expect(seventh.decision).toBe('unavailable')
  })

  it('prunes oldest terminal records on capacity, unlinks temp file on persist error, and rolls back finish() on failure', async () => {
    const dir = makeTempDir()
    let clock = 1_000
    const ledger = new AppleMacWriteLedger({ directory: dir, ownerId: 'owner-evict', maxEntries: 2, now: () => ++clock })

    const e1 = makeUuidV4()
    const e2 = makeUuidV4()
    const e3 = makeUuidV4()

    expect((await ledger.begin({ effect_id: e1, owner_turn_id: '$t1', op: 'notes.create', args: { title: '1', body: 'a' } })).decision).toBe('proceed')
    await ledger.finish(e1, 'saved')
    expect((await ledger.begin({ effect_id: e2, owner_turn_id: '$t2', op: 'notes.create', args: { title: '2', body: 'b' } })).decision).toBe('proceed')
    await ledger.finish(e2, 'saved')

    // Adding e3 evicts oldest terminal e1 while retaining e2.
    expect((await ledger.begin({ effect_id: e3, owner_turn_id: '$t3', op: 'notes.create', args: { title: '3', body: 'c' } })).decision).toBe('proceed')
    expect((await ledger.lookup({ effect_id: e1, owner_turn_id: '$t1', op: 'notes.create', args: { title: '1', body: 'a' } })).record).toBe('absent')
    expect((await ledger.lookup({ effect_id: e2, owner_turn_id: '$t2', op: 'notes.create', args: { title: '2', body: 'b' } })).record).toBe('done')

    // Simulate persist() failure during finish(e3): in-memory state must roll back to pending and leave no stray .tmp files.
    const origPersist = (ledger as unknown as { persist: () => void }).persist.bind(ledger)
    ;(ledger as unknown as { persist: () => void }).persist = () => {
      throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' })
    }
    await expect(ledger.finish(e3, 'saved')).rejects.toThrow('ENOSPC')
    ;(ledger as unknown as { persist: () => void }).persist = origPersist

    expect((await ledger.lookup({ effect_id: e3, owner_turn_id: '$t3', op: 'notes.create', args: { title: '3', body: 'c' } })).record).toBe('pending')
    expect(readdirSync(dir).filter(name => name.includes('.tmp-'))).toEqual([])
  })
})

describe('AppleMacBridge gate, OD-2 confirmation, release recheck, recorded-write honesty, and cancel', () => {
  const context = { channelAuthenticated: true, transport: 'device_hub' } as const
  const draft = () => ({
    v: 1, id: makeUuidV4(), effect_id: makeUuidV4(), op: 'mail.create_draft',
    owner_turn_id: 'turn', expires_at: Date.now() + 60_000,
    args: { to: ['hello@example.com'], subject: 'test', body: 'a'.repeat(32_760) + 'tail', external_content_read_in_turn: false }
  })

  it('stops during admission or the final probe without dispatch, and sees withdrawal during a probe', async () => {
    for (const at of ['admission', 'save', 'withdrawal', 'locked']) {
      const options = { directory: makeTempDir(), ownerId: 'owner' }
      const settings = new AppleMacSettingsStore(options)
      settings.setEnabled('mail', true)
      const request = draft()
      const execute = vi.fn()
      let calls = 0
      const bridge = new AppleMacBridge({
        settings, ledger: new AppleMacWriteLedger(options),
        backend: {
          execute,
          status: async () => {
            calls++
            if (calls === 2 && at === 'withdrawal') {settings.setEnabled('mail', false)}
            if (calls === 2 && at === 'save') {bridge.handleCancel({ v: 1, id: request.id }, context)}

            return defaultReadyStatus({ screen_locked: calls === 2 && at === 'locked' })
          }
        }
      })
      const response = bridge.handleRequest(request, context)
      if (at === 'admission') {expect(bridge.handleCancel({ v: 1, id: request.id }, context)).toBe(true)}
      expect((await response)?.status).toBe(at === 'withdrawal' ? 'source_off' : at === 'locked' ? 'mac_locked' : 'cancelled')
      expect(execute).not.toHaveBeenCalled()
    }
  })

  it('binds the whole body to approval and suppresses a saved echo if access is withdrawn', async () => {
    const options = { directory: makeTempDir(), ownerId: 'owner' }
    const settings = new AppleMacSettingsStore(options)
    settings.setEnabled('mail', true)
    const request = draft()
    request.args.external_content_read_in_turn = true
    const execute = vi.fn(async () => {
      settings.setEnabled('mail', false)

      return { ok: true, result: { id: 'draft', confirmed: true, preview: {
        to: request.args.to, subject: 'test', body: request.args.body, body_bytes: request.args.body.length, sent: false
      } } }
    })
    const bridge = new AppleMacBridge({
      settings, ledger: new AppleMacWriteLedger(options),
      backend: { status: async () => defaultReadyStatus(), execute },
      confirm: async preview => {
        expect(formatAppleMacConfirmDialog(preview).detail).toContain(request.args.body)

        return 'approved'
      }
    })
    const first = await bridge.handleRequest(request, context)
    expect(first?.status).toBe('outcome_unknown')
    expect(first).not.toHaveProperty('result')
    settings.setEnabled('mail', true)
    expect((await bridge.handleRequest({ ...request, id: makeUuidV4() }, context))?.status).toBe('outcome_unknown')
    expect(execute).toHaveBeenCalledTimes(1)
  })

  it('expires an unresponsive dialog and bounds Stop after dispatch without a retry', async () => {
    vi.useFakeTimers()
    try {
      const confirm = createAppleMacConfirmHandler({ isScreenLocked: () => false, dialog: { show: () => new Promise(() => {}) } })
      const prompt = confirm({ op: 'mail.create_draft', effect_id: makeUuidV4(), destination_name: 'Drafts',
        destination_class: 'mail_draft', reason: 'external_content' }, { timeoutMs: 90_000, signal: new AbortController().signal })
      await vi.advanceTimersByTimeAsync(90_000)
      expect(await prompt).toBe('timeout')
      const options = { directory: makeTempDir(), ownerId: 'owner' }
      const settings = new AppleMacSettingsStore(options)
      settings.setEnabled('mail', true)
      const request = draft()
      const execute = vi.fn(() => new Promise<never>(() => {}))
      const bridge = new AppleMacBridge({
        settings, ledger: new AppleMacWriteLedger(options),
        backend: { status: async () => defaultReadyStatus(), execute }
      })
      const response = bridge.handleRequest(request, context)
      await vi.advanceTimersByTimeAsync(1)
      expect(execute).toHaveBeenCalledOnce()
      bridge.handleCancel({ v: 1, id: request.id }, context)
      await vi.advanceTimersByTimeAsync(15_000)
      expect((await response)?.status).toBe('outcome_unknown')
      expect((await bridge.handleRequest({ ...request, id: makeUuidV4() }, context))?.status).toBe('outcome_unknown')
      expect(execute).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('enforces default-OFF, release recheck, OD-2 confirmation, replay recheck, and P0-1 receipts', async () => {
    const dir = makeTempDir()
    const now = 1_797_818_400_000
    const settings = new AppleMacSettingsStore({ directory: dir, ownerId: 'owner-1' })
    const ledger = new AppleMacWriteLedger({ directory: dir, ownerId: 'owner-1' })
    const receipts: AppleMacReceiptMetadata[] = []
    let nativeStatus = defaultReadyStatus()

    const backend: AppleMacBackend = {
      status: async () => nativeStatus,
      prepareWrite: async op => {
        if (op === 'calendar.create') {
          return { ok: true, destination_class: 'verified_personal_local', destination_name: 'Personal' }
        }

        if (op === 'mail.create_draft') {
          return { ok: true, destination_class: 'mail_draft', destination_name: 'Mail Drafts' }
        }

        return { ok: true, destination_class: 'shared_or_synced', destination_name: 'Shared', target_revision: 'rev-1' }
      },
      execute: async (op, args, opts) => {
        if (op === 'calendar.list') {
          // Simulate turning source OFF mid-read if requested via test hook
          return {
            ok: true,
            result: {
              calendars: [
                {
                  id: 'CAL-1',
                  name: 'Personal',
                  type: 'local',
                  subscribed: false,
                  writable: true,
                  is_default: true,
                  verified_personal: true
                }
              ]
            }
          }
        }

        if (op === 'calendar.create') {
          return {
            ok: true,
            result: {
              id: 'EV-1',
              saved: {
                title: args.title,
                start: args.start,
                end: args.end,
                all_day: false
              },
              destination: { name: 'Personal', verified_personal: true },
              confirmed: opts.confirmed
            }
          }
        }

        if (op === 'mail.create_draft') {
          return {
            ok: true,
            result: {
              id: 'DRAFT-1',
              preview: {
                to: args.to,
                subject: args.subject,
                body: args.body,
                body_bytes: Buffer.byteLength(String(args.body), 'utf8'),
                sent: false
              },
              confirmed: opts.confirmed
            }
          }
        }

        return { ok: false, error: 'internal_error', not_saved: true }
      }
    }

    const confirmedPreviews: string[] = []
    const confirm = createAppleMacConfirmHandler({
      isScreenLocked: () => nativeStatus.screen_locked,
      dialog: {
        show: async content => {
          confirmedPreviews.push(content.detail)

          return { approved: true }
        }
      }
    })

    const bridge = new AppleMacBridge({
      settings,
      ledger,
      backend,
      confirm,
      now: () => now,
      deviceId: () => '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c99',
      onReceipt: r => receipts.push(r)
    })

    // Default OFF -> source_off
    const offResp = await bridge.handleRequest(
      {
        v: 1,
        id: makeUuidV4(),
        op: 'calendar.list',
        args: {},
        owner_turn_id: '$turn1',
        expires_at: now + 30_000
      },
      { channelAuthenticated: true, transport: 'device_hub' }
    )
    expect(offResp?.status).toBe('source_off')

    // Enable calendar & mail
    settings.setEnabled('calendar', true)
    settings.setEnabled('mail', true)

    // Clean live owner turn into verified personal local calendar -> auto-save (confirmed: false)
    const effectCal = makeUuidV4()
    const calCreateArgs = {
      title: 'Canary Appointment Title',
      start: '2026-12-24T10:00:00Z',
      end: '2026-12-24T10:45:00Z',
      external_content_read_in_turn: false
    }
    const calResp = await bridge.handleRequest(
      {
        v: 1,
        id: makeUuidV4(),
        effect_id: effectCal,
        op: 'calendar.create',
        args: calCreateArgs,
        owner_turn_id: '$turn1',
        expires_at: now + 30_000
      },
      { channelAuthenticated: true, transport: 'device_hub' }
    )
    expect(calResp?.status).toBe('ok')
    if (calResp?.status === 'ok') {
      expect(calResp.result.confirmed).toBe(false)
    }

    // Same effect_id replayed while source is still ON -> replays stored answer
    const replayOk = await bridge.handleRequest(
      {
        v: 1,
        id: makeUuidV4(),
        effect_id: effectCal,
        op: 'calendar.create',
        args: calCreateArgs,
        owner_turn_id: '$turn1',
        expires_at: now + 30_000
      },
      { channelAuthenticated: true, transport: 'device_hub' }
    )
    expect(replayOk?.status).toBe('ok')

    // Turn calendar OFF -> recorded-write honesty MUST answer outcome_unknown (NOT source_off!)
    settings.setEnabled('calendar', false)
    const honestResp = await bridge.handleRequest(
      {
        v: 1,
        id: makeUuidV4(),
        effect_id: effectCal,
        op: 'calendar.create',
        args: calCreateArgs,
        owner_turn_id: '$turn1',
        expires_at: now + 30_000
      },
      { channelAuthenticated: true, transport: 'device_hub' }
    )
    expect(honestResp?.status).toBe('outcome_unknown')
    expect('result' in (honestResp ?? {})).toBe(false)

    // Dirty mail.create_draft -> emits apple_mac.progress {waiting: "confirm"} & confirms!
    const progressFrames: AppleMacProgressEnvelope[] = []
    const draftResp = await bridge.handleRequest(
      {
        v: 1,
        id: makeUuidV4(),
        effect_id: makeUuidV4(),
        op: 'mail.create_draft',
        args: {
          to: ['hello@example.com'],
          subject: 'Draft Subject Canary',
          body: 'Draft Body Canary',
          external_content_read_in_turn: true
        },
        owner_turn_id: '$turn2',
        expires_at: now + 30_000
      },
      {
        channelAuthenticated: true,
        transport: 'device_hub',
        onProgress: p => {
          progressFrames.push(p)
        }
      }
    )
    expect(progressFrames).toHaveLength(1)
    expect(progressFrames[0]!.waiting).toBe('confirm')
    expect(confirmedPreviews[0]).toContain('Draft Subject Canary')
    expect(draftResp?.status).toBe('ok')
    if (draftResp?.status === 'ok') {
      expect(draftResp.result.confirmed).toBe(true)
      expect((draftResp.result.preview as { sent: boolean }).sent).toBe(false)
    }

    // Screen locked refuses dirty write
    nativeStatus = defaultReadyStatus({ screen_locked: true })
    const lockedResp = await bridge.handleRequest(
      {
        v: 1,
        id: makeUuidV4(),
        effect_id: makeUuidV4(),
        op: 'mail.create_draft',
        args: {
          to: ['hello@example.com'],
          subject: 'Locked Subject',
          body: 'Locked Body',
          external_content_read_in_turn: true
        },
        owner_turn_id: '$turn3',
        expires_at: now + 30_000
      },
      { channelAuthenticated: true, transport: 'device_hub' }
    )
    expect(lockedResp?.status).toBe('mac_locked')

    // P0-1: zero Apple canary strings in any emitted receipt!
    const receiptsJson = JSON.stringify(receipts)
    expect(receiptsJson).not.toContain('Canary Appointment Title')
    expect(receiptsJson).not.toContain('Draft Subject Canary')
    expect(receiptsJson).not.toContain('Draft Body Canary')
    expect(receiptsJson).not.toContain('hello@example.com')

    // Format dialog sanity check
    const formatted = formatAppleMacConfirmDialog({
      effect_id: effectCal,
      op: 'calendar.update',
      destination_class: 'verified_personal_local',
      destination_name: 'Personal',
      reason: 'mutation',
      title: 'Meeting'
    })
    expect(formatted.detail).toContain(effectCal)
  })

  it('cancels in-flight read via apple_mac.cancel and returns cancelled', async () => {
    const dir = makeTempDir()
    const now = 1_797_818_400_000
    const settings = new AppleMacSettingsStore({ directory: dir, ownerId: 'owner-2' })
    settings.setEnabled('notes', true)
    const ledger = new AppleMacWriteLedger({ directory: dir, ownerId: 'owner-2' })

    const backend: AppleMacBackend = {
      status: async () => defaultReadyStatus(),
      execute: async (_op, _args, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
        })
    }

    const bridge = new AppleMacBridge({ settings, ledger, backend, now: () => now })
    const reqId = makeUuidV4()

    const pending = bridge.handleRequest(
      {
        v: 1,
        id: reqId,
        op: 'notes.folders',
        args: {},
        owner_turn_id: '$turn-cancel',
        expires_at: now + 30_000
      },
      { channelAuthenticated: true, transport: 'device_hub' }
    )

    await new Promise(resolve => setTimeout(resolve, 20))
    expect(bridge.handleCancel({ v: 1, id: reqId }, { channelAuthenticated: true, transport: 'device_hub' })).toBe(true)

    const response = await pending
    expect(response?.status).toBe('cancelled')
  })
})

describe('Compiled Swift helper, 0600 Aqua Unix socket UID fencing, Seatbelt deny, Device Hub, and IPC', () => {
  const compiledHelper = path.resolve(__dirname, '../../../../dist/atum-apple-bridge')

  it.skipIf(process.platform === 'win32')('refuses symlinked socket directories and socket paths', async () => {
    const dir = makeTempDir()
    const target = makeTempDir()
    const options = { directory: dir, ownerId: 'owner' }
    const bridge = new AppleMacBridge({
      settings: new AppleMacSettingsStore(options), ledger: new AppleMacWriteLedger(options),
      backend: { status: async () => defaultReadyStatus(), execute: vi.fn() }
    })
    const link = path.join(dir, 'link')
    symlinkSync(target, link)
    for (const socketPath of [link, path.join(link, 'listener')]) {
      const server = new AppleMacSocketServer({ bridge, socketPath, verifyPeerUid: async () => null })
      await expect(server.start()).rejects.toThrow()
    }
  })

  it('invokes compiled Swift atum-apple-bridge binary for status and rejects forbidden ops', async () => {
    if (process.platform !== 'darwin' || !existsSync(compiledHelper)) {
      return
    }

    const statusOut = await runAtumAppleBridge({
      binaryPath: compiledHelper,
      payload: { op: 'status', args: {} }
    })
    expect(statusOut.ok).toBe(true)
    const res = statusOut.result as Record<string, unknown>
    expect(typeof res.mac_awake).toBe('boolean')
    expect(typeof res.screen_locked).toBe('boolean')

    const forbiddenOut = await runAtumAppleBridge({
      binaryPath: compiledHelper,
      payload: { op: 'mail.send', args: {} }
    })
    expect(forbiddenOut.ok).toBe(false)
    expect(forbiddenOut.error).toBe('invalid_request')
  })

  it('serves 0600 Aqua Unix socket with kernel getpeereid UID verification and fails closed on mismatch', async () => {
    if (process.platform !== 'darwin' || !existsSync(compiledHelper)) {
      return
    }

    const dir = makeTempDir()
    const sockPath = path.join(dir, 'apple-pim.sock')
    const now = 1_797_818_400_000
    const settings = new AppleMacSettingsStore({ directory: dir, ownerId: 'owner-sock' })
    const ledger = new AppleMacWriteLedger({ directory: dir, ownerId: 'owner-sock' })
    const bridge = new AppleMacBridge({
      settings,
      ledger,
      backend: {
        status: async () => defaultReadyStatus(),
        execute: async () => ({ ok: true, result: {} })
      },
      now: () => now
    })

    const server = new AppleMacSocketServer({
      bridge,
      socketPath: sockPath,
      verifyPeerUid: createNativePeerUidVerifier(() => compiledHelper)
    })

    await server.start()

    try {
      expect(statSync(sockPath).mode & 0o777).toBe(0o600)

      // Matching UID client succeeds
      const reqId = makeUuidV4()
      const answer = await new Promise<AppleMacResponseEnvelope>((resolve, reject) => {
        const client = net.createConnection(sockPath, () => {
          client.write(
            `${JSON.stringify({
              v: 1,
              id: reqId,
              op: 'status',
              args: {},
              owner_turn_id: '$sock-turn',
              expires_at: now + 30_000
            })}\n`
          )
        })
        let buf = ''
        client.on('data', chunk => {
          buf += chunk.toString('utf8')

          if (buf.includes('\n')) {
            client.end()
            resolve(JSON.parse(buf.trim()) as AppleMacResponseEnvelope)
          }
        })
        client.on('error', reject)
      })

      expect(answer.status).toBe('ok')
      expect(answer.id).toBe(reqId)
    } finally {
      await server.stop()
    }

    // Mismatched UID fails closed immediately (connection destroyed without response)
    const mismatchedSockPath = path.join(dir, 'apple-pim-mismatch.sock')
    const mismatchServer = new AppleMacSocketServer({
      bridge,
      socketPath: mismatchedSockPath,
      expectedUid: (process.getuid?.() ?? 501) + 1,
      verifyPeerUid: createNativePeerUidVerifier(() => compiledHelper)
    })

    await mismatchServer.start()

    try {
      const received = await new Promise<string>(resolve => {
        let data = ''
        const client = net.createConnection(mismatchedSockPath, () => {
          client.write(
            `${JSON.stringify({
              v: 1,
              id: makeUuidV4(),
              op: 'status',
              args: {},
              owner_turn_id: '$sock-turn-2',
              expires_at: now + 30_000
            })}\n`
          )
        })
        client.on('data', chunk => {
          data += chunk.toString('utf8')
        })
        client.on('close', () => resolve(data))
        client.on('error', () => resolve(data))
      })

      expect(received).toBe('')
    } finally {
      await mismatchServer.stop()
    }
  })

  it('denies executing atum-apple-bridge in protected-paths and Seatbelt profile', () => {
    expect(EXEC_DENIED).toContain('atum-apple-bridge')

    const paths = resolveProtectedPaths({
      home: '/tmp/fixture-home',
      runtime: {
        userData: '/tmp/fixture-home/Library/Application Support/Atum',
        driveRoot: null,
        agentWorkingRoots: []
      }
    })
    const profile = generateSeatbeltProfile('/tmp/fixture-home', {
      paths,
      runtime: { cuaDriverSocket: '/tmp/cua.sock', egressProxyPort: 18080 },
      resolve: p => p,
      relax: []
    })
    expect(profile).toContain('(deny process-exec* (regex #"/atum-apple-bridge$"))')
    expect(profile).toContain('(deny network-outbound (remote unix-socket (path-literal "/tmp/fixture-home/.atum/apple-pim.sock")))')
    expect(profile).toContain('(deny file-read* file-write* (subpath "/tmp/fixture-home/.atum"))')
    expect(profile).toContain('(deny file-read* file-write* (subpath "/tmp/fixture-home/Library/Application Support/Atum"))')
  })

  it('routes apple_mac.request and apple_mac.cancel on DeviceService and sends apple_mac.response', async () => {
    const dir = makeTempDir()
    const now = 1_797_818_400_000
    const settings = new AppleMacSettingsStore({ directory: dir, ownerId: 'owner-hub' })
    const ledger = new AppleMacWriteLedger({ directory: dir, ownerId: 'owner-hub' })
    const bridge = new AppleMacBridge({
      settings,
      ledger,
      backend: {
        status: async () => defaultReadyStatus(),
        execute: async () => ({ ok: true, result: {} })
      },
      now: () => now
    })

    const sent: Array<{ type: string; body: Record<string, unknown> }> = []
    const mem = new Map<string, string>()
    const service = new DeviceService({
      ledger: new DeviceLedger({
        getItem: k => mem.get(k) ?? null,
        setItem: (k, v) => {
          mem.set(k, v)
        }
      }),
      executor: { async *run() {} },
      standingGrants: { list: () => [] },
      approve: async () => ({ outcome: 'denied', reason: 'approval_denied' }),
      identity: () => ({
        ownerUserId: '@owner:atum.test',
        signedIn: true,
        localScopes: ['apple_pim'],
        cloudAgents: ['@agent:atum.test']
      }),
      originLog: () => [],
      send: async (type, body) => {
        sent.push({ type, body })

        return true
      },
      audit: { record: () => {} },
      applePim: {
        handleRequest: async (body, ctx) =>
          (await bridge.handleRequest(body, {
            channelAuthenticated: ctx.channelAuthenticated,
            transport: ctx.transport,
            ...(ctx.onProgress ? { onProgress: p => ctx.onProgress!({ ...p }) } : {})
          })) as unknown as Record<string, unknown> | null,
        handleCancel: (body, ctx) => bridge.handleCancel(body, ctx)
      }
    })

    const session = {
      connectionId: makeUuidV4(),
      connectionEpoch: 1,
      localGeneration: 1,
      deviceServiceId: makeUuidV4(),
      enrollmentEpoch: 1,
      accountEpoch: 1
    }

    const reqId = makeUuidV4()

    // Unauthenticated frame (bad_signature) is dropped silently
    await service.frame(
      {
        type: 'apple_mac.request',
        body: { v: 1, id: reqId, op: 'status', args: {}, owner_turn_id: '$hub1', expires_at: now + 30_000 },
        kid: 'k',
        verdict: 'bad_signature',
        receivedAt: now
      },
      session
    )
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(sent).toHaveLength(0)

    // Authenticated frame returns apple_mac.response
    await service.frame(
      {
        type: 'apple_mac.request',
        body: { v: 1, id: reqId, op: 'status', args: {}, owner_turn_id: '$hub1', expires_at: now + 30_000 },
        kid: 'k',
        verdict: 'ok',
        receivedAt: now
      },
      session
    )
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(sent).toHaveLength(1)
    expect(sent[0]!.type).toBe('apple_mac.response')
    expect(sent[0]!.body.status).toBe('ok')
  })

  it('registers IPC handlers and enforces allowlisted Privacy_* settings URLs', async () => {
    const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
    const opened: string[] = []
    const enabledState = { calendar: false, reminders: false, contacts: false, notes: false, mail: false }

    registerMatrixAppleMacIpc(
      {
        handle: (channel, fn) => {
          handlers.set(channel, fn as (...args: unknown[]) => Promise<unknown>)
        }
      },
      {
        assertTrusted: () => {},
        status: async () => ({
          sources: {
            calendar: enabledState.calendar ? 'ready' : 'off',
            reminders: 'off',
            contacts: 'off',
            notes: 'off',
            mail: 'off'
          },
          enabled: { ...enabledState },
          macAwake: true,
          screenLocked: false,
          settingsUrls: APPLE_MAC_SETTINGS_URLS
        }),
        setSourceEnabled: async (source, enabled) => {
          enabledState[source] = enabled

          return {
            sources: {
              calendar: enabledState.calendar ? 'ready' : 'off',
              reminders: 'off',
              contacts: 'off',
              notes: 'off',
              mail: 'off'
            },
            enabled: { ...enabledState },
            macAwake: true,
            screenLocked: false,
            settingsUrls: APPLE_MAC_SETTINGS_URLS
          }
        },
        requestPermission: async source => ({
          source,
          granted: true,
          state: 'ready',
          settingsUrl: APPLE_MAC_SETTINGS_URLS[source]
        }),
        openExternal: async url => {
          opened.push(url)
        }
      }
    )

    const fakeEvent = {}
    const status = (await handlers.get(MATRIX_APPLE_MAC_IPC.status)!(fakeEvent)) as { enabled: Record<string, boolean> }
    expect(status.enabled.calendar).toBe(false)

    const updated = (await handlers.get(MATRIX_APPLE_MAC_IPC.setSourceEnabled)!(fakeEvent, 'calendar', true, {
      requestPermission: true
    })) as { enabled: Record<string, boolean> }
    expect(updated.enabled.calendar).toBe(true)

    const openRes = (await handlers.get(MATRIX_APPLE_MAC_IPC.openSettings)!(fakeEvent, 'notes')) as {
      opened: boolean
      url: string
    }
    expect(openRes).toEqual({ opened: true, url: APPLE_MAC_SETTINGS_URLS.notes })
    expect(opened).toEqual([APPLE_MAC_SETTINGS_URLS.notes])

    await expect(handlers.get(MATRIX_APPLE_MAC_IPC.openSettings)!(fakeEvent, 'invalid_source')).rejects.toThrow(
      'matrix_apple_mac_invalid_request'
    )
    await expect(
      handlers.get(MATRIX_APPLE_MAC_IPC.setSourceEnabled)!(fakeEvent, 'calendar', true, { extra: 1 })
    ).rejects.toThrow('matrix_apple_mac_invalid_request')

    const permRes = (await handlers.get(MATRIX_APPLE_MAC_IPC.requestPermission)!(fakeEvent, 'contacts')) as {
      granted: boolean
      settingsUrl: string
    }
    expect(permRes.granted).toBe(true)
    expect(permRes.settingsUrl).toBe(APPLE_MAC_SETTINGS_URLS.contacts)
  })

  it('settles cancelled notes/mail runner calls cleanly, drains stdout, caps turnCounts, and unlinks socket on stop()', async () => {
    const dir = makeTempDir()

    // 1. Cancelled notes.* runner settles immediately and drains >128 KiB stdout without leaking or double-settling.
    const fakeHelper = path.join(dir, 'fake-jxa-helper')
    writeFileSync(
      fakeHelper,
      `#!${process.execPath}
process.stdin.resume()
setTimeout(() => {
  process.stdout.write('x'.repeat(200_000) + '\\n')
  process.exit(0)
}, 40)
`,
      { mode: 0o700 }
    )
    const abort = new AbortController()
    const runPromise = runAtumAppleBridge({
      binaryPath: fakeHelper,
      payload: { op: 'notes.search', args: {} },
      timeoutMs: 5_000,
      signal: abort.signal
    })
    setTimeout(() => abort.abort(), 10)
    await expect(runPromise).rejects.toThrow('cancelled')
    // Let the child finish writing 200 KiB to stdout; drained pipe lets it exit cleanly.
    await new Promise(resolve => setTimeout(resolve, 100))

    // 2. AppleMacBridge caps turnCounts with the same FIFO bound as seenIds.
    const now = 1_797_818_400_000
    const bridge = new AppleMacBridge({
      settings: new AppleMacSettingsStore({ directory: dir, ownerId: 'owner-cap' }),
      ledger: new AppleMacWriteLedger({ directory: dir, ownerId: 'owner-cap' }),
      backend: { status: async () => defaultReadyStatus(), execute: async () => ({ ok: true, result: {} }) },
      now: () => now,
      maxSeenIds: 3
    })
    for (let i = 0; i < 5; i++) {
      await bridge.handleRequest(
        { v: 1, id: makeUuidV4(), op: 'status', args: {}, owner_turn_id: `$turn-${i}`, expires_at: now + 30_000 },
        { channelAuthenticated: true, transport: 'device_hub' }
      )
    }
    expect((bridge as unknown as { turnCounts: Map<string, number> }).turnCounts.size).toBe(3)

    // 3. AppleMacSocketServer unlinks its own socket in stop() and leaves no stale socket behind.
    const sockPath = path.join(dir, 'cleanup.sock')
    const server = new AppleMacSocketServer({
      bridge,
      socketPath: sockPath,
      verifyPeerUid: async () => process.getuid?.() ?? 0
    })
    await server.start()
    expect(existsSync(sockPath)).toBe(true)
    await server.stop()
    expect(existsSync(sockPath)).toBe(false)
  })
})

void vi
