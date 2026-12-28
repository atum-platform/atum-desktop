import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  DEFAULT_FORWARD_GRANT_TTL_MS,
  FORWARD_GRANT_AGENT,
  FORWARD_GRANT_AUDIENCE,
  FORWARD_GRANT_GENERATION,
  FORWARD_GRANT_ROTATION_GRACE_MS,
  ForwardGrantsStore
} from './forward-grants'
import { memorySecretStore } from './t3-mcp-session'

const START = 1_750_000_000_000
const DAY = 86_400_000
const ACCOUNT_KEY = 'a'.repeat(64)

describe('ForwardGrantsStore', () => {
  const roots: string[] = []

  const makeRoot = () => {
    const dir = mkdtempSync(join(tmpdir(), 'forward-grants-'))
    roots.push(dir)

    return dir
  }

  afterEach(() => {
    for (const root of roots.splice(0)) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('rotates signatures on close and never re-signs tampered rows on restart', () => {
    const options = { root: makeRoot(), accountKey: ACCOUNT_KEY, custody: memorySecretStore() }
    const first = new ForwardGrantsStore(options)
    const controller = new AbortController()
    first.bindPolicy('first', controller.signal, () => true)
    const grant = first.registerClient('fixture')
    const policy = () => JSON.parse(readFileSync(`${first.filePath}.policy`, 'utf8'))
    const active = policy()
    controller.abort()
    expect(policy().body.revoked).toBe(true)
    expect(policy().body.stamp).not.toBe(active.body.stamp)

    const second = new ForwardGrantsStore(options)
    expect(second.grants()).toEqual([grant])
    second.bindPolicy('second', new AbortController().signal, () => true)
    expect(policy().hmac).not.toBe(active.hmac)
    writeFileSync(first.filePath, JSON.stringify([{ ...grant, clientId: 'forged' }]))
    expect(new ForwardGrantsStore(options).grants()).toEqual([])
  })

  it('creates mode-0600 non-symlink files atomically and keeps localMacId and consentRevision stable across reload', () => {
    const root = makeRoot()
    let now = START
    const first = new ForwardGrantsStore({ root, accountKey: ACCOUNT_KEY, now: () => now })

    expect(first.filePath).toBe(join(root, 'work', 'native-forward.json'))
    expect(first.localMacId.length).toBeGreaterThan(0)
    expect(first.consentRevision).toBe(1)
    expect(first.grants()).toEqual([])

    const fileStat = lstatSync(first.filePath)
    const stateStat = lstatSync(join(root, 'work', 'native-forward-state.json'))
    const workStat = lstatSync(join(root, 'work'))
    expect(fileStat.isSymbolicLink()).toBe(false)
    expect(fileStat.isFile()).toBe(true)
    expect(stateStat.isSymbolicLink()).toBe(false)
    expect(stateStat.isFile()).toBe(true)

    if (process.platform !== 'win32') {
      expect(fileStat.mode & 0o777).toBe(0o600)
      expect(stateStat.mode & 0o777).toBe(0o600)
      expect(workStat.mode & 0o777).toBe(0o700)
    }

    const grant = first.registerClient('client-one')
    expect(grant).toEqual({
      clientId: 'client-one',
      binding: {
        owner: ACCOUNT_KEY,
        agent: FORWARD_GRANT_AGENT,
        generation: FORWARD_GRANT_GENERATION,
        mac: first.localMacId,
        consent_revision: 1
      },
      actor: ACCOUNT_KEY,
      audience: FORWARD_GRANT_AUDIENCE,
      expiresAt: START + DEFAULT_FORWARD_GRANT_TTL_MS,
      enabled: true
    })
    expect(JSON.parse(readFileSync(first.filePath, 'utf8'))).toEqual([grant])
    expect(() => lstatSync(`${first.filePath}.next`)).toThrow()

    now += 60_000
    const reloaded = new ForwardGrantsStore({ root, accountKey: ACCOUNT_KEY, now: () => now })
    expect(reloaded.localMacId).toBe(first.localMacId)
    expect(reloaded.consentRevision).toBe(1)
    expect(reloaded.grants()).toEqual([grant])
    expect(reloaded.hasActiveGrant('client-one')).toBe(true)
  })

  it('refuses symlinks and loose-permission files without reading or modifying symlink targets', () => {
    const root = makeRoot()
    const workDir = join(root, 'work')
    mkdirSync(workDir, { recursive: true, mode: 0o700 })

    const outsideGrants = join(root, 'outside-grants.json')
    const outsideState = join(root, 'outside-state.json')
    const outsideNext = join(root, 'outside-next.json')

    const forgedPayload = JSON.stringify([{
      clientId: 'forged-client',
      binding: {
        owner: ACCOUNT_KEY,
        agent: FORWARD_GRANT_AGENT,
        generation: FORWARD_GRANT_GENERATION,
        mac: 'forged-mac',
        consent_revision: 99
      },
      actor: ACCOUNT_KEY,
      audience: FORWARD_GRANT_AUDIENCE,
      expiresAt: START + 30 * DAY,
      enabled: true
    }])

    const forgedState = JSON.stringify({ version: 1, localMacId: 'forged-mac', consentRevision: 99 })

    writeFileSync(outsideGrants, forgedPayload)
    writeFileSync(outsideState, forgedState)
    writeFileSync(outsideNext, 'untouched-next')

    const grantsPath = join(workDir, 'native-forward.json')
    const statePath = join(workDir, 'native-forward-state.json')
    symlinkSync(outsideGrants, grantsPath)
    symlinkSync(outsideState, statePath)
    symlinkSync(outsideNext, `${grantsPath}.next`)

    const store = new ForwardGrantsStore({ root, accountKey: ACCOUNT_KEY, now: () => START })
    expect(store.localMacId).not.toBe('forged-mac')
    expect(store.consentRevision).toBe(1)
    expect(store.grants()).toEqual([])
    expect(store.hasActiveGrant('forged-client')).toBe(false)

    // Symlinks are replaced atomically with regular mode-0600 files; targets remain untouched.
    expect(lstatSync(grantsPath).isSymbolicLink()).toBe(false)
    expect(lstatSync(statePath).isSymbolicLink()).toBe(false)
    expect(readFileSync(outsideGrants, 'utf8')).toBe(forgedPayload)
    expect(readFileSync(outsideState, 'utf8')).toBe(forgedState)
    expect(readFileSync(outsideNext, 'utf8')).toBe('untouched-next')

    if (process.platform !== 'win32') {
      expect(lstatSync(grantsPath).mode & 0o777).toBe(0o600)
      expect(lstatSync(statePath).mode & 0o777).toBe(0o600)

      // Loose-permission files on disk are also refused on load and replaced with 0600.
      writeFileSync(grantsPath, JSON.stringify([{
        clientId: 'loose-client',
        binding: {
          owner: ACCOUNT_KEY,
          agent: FORWARD_GRANT_AGENT,
          generation: FORWARD_GRANT_GENERATION,
          mac: store.localMacId,
          consent_revision: store.consentRevision
        },
        actor: ACCOUNT_KEY,
        audience: FORWARD_GRANT_AUDIENCE,
        expiresAt: START + 30 * DAY,
        enabled: true
      }]))
      chmodSync(grantsPath, 0o644)

      const reloaded = new ForwardGrantsStore({ root, accountKey: ACCOUNT_KEY, now: () => START })
      expect(reloaded.grants()).toEqual([])
      expect(lstatSync(grantsPath).mode & 0o777).toBe(0o600)
    }

    // A symlinked `work/` directory itself is strictly refused.
    const symlinkRoot = makeRoot()
    const realTargetDir = join(symlinkRoot, 'real-work')
    mkdirSync(realTargetDir, { recursive: true })
    symlinkSync(realTargetDir, join(symlinkRoot, 'work'))
    expect(() => new ForwardGrantsStore({ root: symlinkRoot, accountKey: ACCOUNT_KEY })).toThrow('forward_grants_symlink_refused')
  })

  it('never duplicates clientId, updates expiry without changing consent fingerprint fields, and prunes cleanly', () => {
    const root = makeRoot()
    const store = new ForwardGrantsStore({ root, accountKey: ACCOUNT_KEY, now: () => START })

    const first = store.registerClient('client-a', { expiresAt: START + 10 * DAY })
    const duplicate = store.registerClient('client-a', { expiresAt: START + 20 * DAY })
    expect(store.grants()).toHaveLength(1)
    expect(store.grants()[0]).toEqual(duplicate)
    expect(duplicate.binding).toEqual(first.binding)

    const updated = store.updateExpiry('client-a', START + 30 * DAY)
    expect(updated).toEqual({
      ...duplicate,
      expiresAt: START + 30 * DAY
    })
    expect(updated?.binding).toEqual(first.binding)
    expect(updated?.actor).toBe(first.actor)
    expect(updated?.audience).toBe(first.audience)
    expect(updated?.enabled).toBe(true)

    // Zero-downtime rotation: both old and new grants coexist, then commit prunes the superseded one without bumping revision.
    store.registerClient('client-b', { expiresAt: START + 35 * DAY })
    expect(store.grants().map(g => g.clientId)).toEqual(['client-a', 'client-b'])

    store.keepOnly(['client-b'])
    expect(store.grants().map(g => g.clientId)).toEqual(['client-b'])
    expect(store.consentRevision).toBe(1)

    // Failed pending mint removal preserves the committed grant.
    store.registerClient('client-failed', { expiresAt: START + 40 * DAY })
    expect(store.remove('client-failed')).toBe(true)
    expect(store.remove('client-missing')).toBe(false)
    expect(store.grants().map(g => g.clientId)).toEqual(['client-b'])
    expect(store.consentRevision).toBe(1)
  })

  it('clears grants, bumps consentRevision, and rewrites mode-0600 file immediately on revokeAll', () => {
    const root = makeRoot()
    const store = new ForwardGrantsStore({ root, accountKey: ACCOUNT_KEY, now: () => START })
    store.registerClient('client-live')
    expect(store.hasActiveGrant('client-live')).toBe(true)

    const nextRevision = store.revokeAll()
    expect(nextRevision).toBe(2)
    expect(store.consentRevision).toBe(2)
    expect(store.grants()).toEqual([])
    expect(store.hasActiveGrant('client-live')).toBe(false)
    expect(JSON.parse(readFileSync(store.filePath, 'utf8'))).toEqual([])

    if (process.platform !== 'win32') {
      expect(lstatSync(store.filePath).mode & 0o777).toBe(0o600)
    }

    const reloaded = new ForwardGrantsStore({ root, accountKey: ACCOUNT_KEY, now: () => START })
    expect(reloaded.localMacId).toBe(store.localMacId)
    expect(reloaded.consentRevision).toBe(2)
    expect(reloaded.grants()).toEqual([])

    const nextGrant = reloaded.registerClient('client-reconsented')
    expect(nextGrant.binding.consent_revision).toBe(2)
    expect(nextGrant.binding.mac).toBe(store.localMacId)
  })

  it('normalizes canonical lowercase agent UUIDs into allowedAgents live without bumping consentRevision, and rolls back map mutations on write failure', () => {
    const root = makeRoot()
    const store = new ForwardGrantsStore({ root, accountKey: ACCOUNT_KEY, now: () => START })
    const agentOneId = '00000000-0000-4000-8000-a00000000002'
    const agentTwoId = '00000000-0000-4000-8000-a00000000001'

    store.registerClient('client-live')
    store.setAllowedAgents([agentOneId.toUpperCase(), 'not-a-uuid', '../escape', agentTwoId, agentOneId])

    expect(store.consentRevision).toBe(1)
    expect(store.allowedAgents).toEqual([agentTwoId, agentOneId])
    expect(store.grants()[0]?.allowedAgents).toEqual([agentTwoId, agentOneId])
    expect(JSON.parse(readFileSync(store.filePath, 'utf8'))).toEqual([
      expect.objectContaining({
        clientId: 'client-live',
        allowedAgents: [agentTwoId, agentOneId]
      })
    ])

    // Reloading preserves allowedAgents and attaches them to newly registered clients without bumping consentRevision.
    const reloaded = new ForwardGrantsStore({ root, accountKey: ACCOUNT_KEY, now: () => START })
    expect(reloaded.consentRevision).toBe(1)
    expect(reloaded.allowedAgents).toEqual([agentTwoId, agentOneId])
    const second = reloaded.registerClient('client-second')
    expect(second.allowedAgents).toEqual([agentTwoId, agentOneId])

    // P2: if writing the snapshot throws, registerClient rolls back the in-memory map cleanly.
    const workDir = join(root, 'work')
    if (process.platform !== 'win32') {
      chmodSync(workDir, 0o500)
      try {
        expect(() => reloaded.registerClient('client-unwritable')).toThrow()
        expect(reloaded.hasActiveGrant('client-unwritable')).toBe(false)
        expect(reloaded.grants().map(g => g.clientId)).toEqual(['client-live', 'client-second'])
      } finally {
        chmodSync(workDir, 0o700)
      }
    }
  })

  it('retains rotated client grants for a bounded grace window, prunes on expiry, and still revokes all immediately on revokeAll', () => {
    const root = makeRoot()
    let now = START
    const store = new ForwardGrantsStore({ root, accountKey: ACCOUNT_KEY, now: () => now })

    store.registerClient('client-old', { expiresAt: START + 10 * DAY })
    store.registerClient('client-new', { expiresAt: START + 30 * DAY })
    store.registerClient('client-unrelated', { expiresAt: START + 30 * DAY })

    // Routine rotation keeps client-new at full expiry, bounds client-old to min(existing, now + grace), and drops unrelated.
    const graceUntil = now + FORWARD_GRANT_ROTATION_GRACE_MS
    store.keepOnly(['client-new'], new Map([['client-old', now + DAY]]))
    now += 1_000
    store.keepOnly(['client-new'], new Map([['client-old', now + FORWARD_GRANT_ROTATION_GRACE_MS]]))

    expect(store.grants().map(g => ({ clientId: g.clientId, expiresAt: g.expiresAt }))).toEqual([
      { clientId: 'client-old', expiresAt: graceUntil },
      { clientId: 'client-new', expiresAt: START + 30 * DAY }
    ])
    expect(store.hasActiveGrant('client-old')).toBe(true)
    expect(store.hasActiveGrant('client-new')).toBe(true)
    expect(store.hasActiveGrant('client-unrelated')).toBe(false)
    expect(store.consentRevision).toBe(1)

    // Never extends an already-shorter expiry beyond existing.expiresAt.
    store.registerClient('client-short', { expiresAt: now + 60_000 })
    store.keepOnly(['client-new'], new Map([['client-short', now + FORWARD_GRANT_ROTATION_GRACE_MS]]))
    expect(store.grants().find(g => g.clientId === 'client-short')?.expiresAt).toBe(now + 60_000)

    // Explicit revokeAll clears BOTH active and grace grants immediately and bumps consentRevision.
    const nextRevision = store.revokeAll()
    expect(nextRevision).toBe(2)
    expect(store.grants()).toEqual([])
    expect(store.hasActiveGrant('client-short')).toBe(false)
    expect(store.hasActiveGrant('client-new')).toBe(false)
    expect(JSON.parse(readFileSync(store.filePath, 'utf8'))).toEqual([])

    // After grace window expires, pruneExpired removes expired grace grants from disk without bumping consentRevision.
    store.registerClient('client-v2', { expiresAt: now + 30 * DAY })
    store.registerClient('client-v3', { expiresAt: now + 30 * DAY })
    store.keepOnly(['client-v3'], new Map([['client-v2', now + FORWARD_GRANT_ROTATION_GRACE_MS]]))
    expect(store.grants().map(g => g.clientId)).toEqual(['client-v2', 'client-v3'])

    now += FORWARD_GRANT_ROTATION_GRACE_MS
    expect(store.hasActiveGrant('client-v2')).toBe(false)
    expect(store.pruneExpired()).toBe(1)
    expect(store.grants().map(g => g.clientId)).toEqual(['client-v3'])
    expect(JSON.parse(readFileSync(store.filePath, 'utf8')).map((g: { clientId: string }) => g.clientId)).toEqual(['client-v3'])
    expect(store.consentRevision).toBe(2)
  })
})
