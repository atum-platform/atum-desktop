import { createHash, sign as cryptoSign, generateKeyPairSync } from 'node:crypto'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { type DeviceSigner, keyId } from '../../matrix/device/device-key'
import { WorkManagedLinkOwner } from '../sidecar/managed-link'
import { WorkT3McpPublication } from '../sidecar/t3-mcp'
import { memorySecretStore } from '../sidecar/t3-mcp-session'

import { WorkPhoneScopeHub } from './admission'
import {
  buildAndSignHostStatement,
  type DoorLocalIdentity,
  type HostStatementBindingSnapshot,
  type HostStatementLifecycleReason,
  WorkPhoneHostStatementController
} from './host-statement'
import {
  environmentKeyIdFromPem,
  normalizeEnvironmentPublicKeyPem,
  verifyWorkPhoneDeviceSignature,
  verifyWorkPhoneEnvironmentSignature,
  WORK_PHONE_LIMITS,
  workPhoneSignedBytes
} from './protocol'

const DEVICE_ID = '11111111-1111-4111-8111-1111111111aa'
const OWNER_ID = '22222222-2222-4222-8222-2222222222aa'
const ENV_ID = '33333333-3333-4333-8333-3333333333aa'
const PHONE_ID = '44444444-4444-4444-8444-4444444444aa'

function createCryptoFixtures() {
  const macId = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const macAp = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const envPair = generateKeyPairSync('ed25519')

  const macIdDer = macId.publicKey.export({ type: 'spki', format: 'der' })
  const macApDer = macAp.publicKey.export({ type: 'spki', format: 'der' })

  const envPem = normalizeEnvironmentPublicKeyPem(
    envPair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  )

  const envKid = environmentKeyIdFromPem(envPem)

  const keys = {
    identity: { kid: keyId(macIdDer), spki: macIdDer.toString('base64url') },
    approval: { kid: keyId(macApDer), spki: macApDer.toString('base64url') }
  }

  const signer: DeviceSigner = {
    publicKeys: async () => keys,
    signIdentity: async bytes => ({
      kid: keys.identity.kid,
      sig: cryptoSign('sha256', Buffer.from(bytes), {
        key: macId.privateKey,
        dsaEncoding: 'ieee-p1363'
      }).toString('base64url')
    }),
    signEnrollment: async () => {
      throw new Error('unused')
    },
    approve: async () => {
      throw new Error('unused')
    }
  }

  const countersign = async (_child: unknown, digestSha256Hex: string): Promise<string> =>
    cryptoSign(null, Buffer.from(digestSha256Hex, 'hex'), envPair.privateKey).toString('base64url')

  const identity: DoorLocalIdentity = {
    environmentId: ENV_ID,
    environmentKeyPem: envPem,
    environmentKeyId: envKid
  }

  return { signer, keys, envPem, envKid, identity, countersign }
}

function activeBinding(overrides: Partial<HostStatementBindingSnapshot> = {}): HostStatementBindingSnapshot {
  return {
    accountKey: 'acct-a',
    accountGeneration: 1,
    owner: OWNER_ID,
    deviceServiceId: DEVICE_ID,
    enrollmentEpoch: 3,
    routeEpoch: 7,
    verifiedChild: {
      id: 'child-1',
      origin: 'http://127.0.0.1:41234',
      connectorToken: 'connector-fixture-bearer'
    },
    enrollmentActive: true,
    managed: false,
    ...overrides
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('§7.1 HostStatement issuance, signatures, renewal & lifecycle clearing', () => {
  it('issues HostStatement only when bound, verified child, active enrollment, and unmanaged, with both signatures verifying', async () => {
    const fx = createCryptoFixtures()
    let nowMs = 1_797_140_000_000

    // Refused when unbound, child absent, enrollment inactive, or managed=true.
    for (const invalid of [
      undefined,
      activeBinding({ verifiedChild: undefined }),
      activeBinding({ enrollmentActive: false }),
      activeBinding({ managed: true })
    ]) {
      const result = await buildAndSignHostStatement({
        getBinding: () => invalid,
        readIdentity: async () => fx.identity,
        readEndpoint: async () => 'https://mac-a.work-tunnel.atum.test',
        countersign: fx.countersign,
        signer: fx.signer,
        grants: () => [],
        classGen: () => 12,
        now: () => nowMs,
        signal: new AbortController().signal
      })

      expect(result).toBeUndefined()
    }

    // Valid issuance: verifies both Mac ES256 P1363 and Ed25519 environmentSig over SHA-256(signedBytes).
    const signed = await buildAndSignHostStatement({
      getBinding: () => activeBinding(),
      readIdentity: async () => fx.identity,
      readEndpoint: async () => 'https://mac-a.work-tunnel.atum.test',
      countersign: fx.countersign,
      signer: fx.signer,
      grants: () => [{ phoneId: PHONE_ID, phoneEpoch: 1, purpose: 'read', generation: 4 }],
      classGen: () => 12,
      now: () => nowMs,
      signal: new AbortController().signal
    })

    expect(signed).toBeDefined()
    expect(signed!.ttlMs).toBe(WORK_PHONE_LIMITS.hostStatementTtlMs)
    expect(signed!.statement.expiresAt - signed!.statement.issuedAt).toBe(15 * 60_000)
    expect(signed!.statement.managed).toBe(false)

    const bytes = workPhoneSignedBytes('HostStatement', signed!.statement)
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(signed!.signedBytesSha256)
    expect(verifyWorkPhoneDeviceSignature(fx.keys.identity.spki, bytes, signed!.signature)).toBe(true)
    expect(verifyWorkPhoneEnvironmentSignature(fx.envPem, bytes, signed!.environmentSig)).toBe(true)

    // Tampered environment countersignature is rejected before returning.
    await expect(
      buildAndSignHostStatement({
        getBinding: () => activeBinding(),
        readIdentity: async () => fx.identity,
        readEndpoint: async () => 'https://mac-a.work-tunnel.atum.test',
        countersign: async () => Buffer.alloc(64, 1).toString('base64url'),
        signer: fx.signer,
        grants: () => [],
        classGen: () => 12,
        now: () => nowMs,
        signal: new AbortController().signal
      })
    ).rejects.toThrow('host_statement_environment_signature_invalid')

    nowMs += 1_000
  })

  it('re-checks account and epoch AFTER async reads and discards the statement if binding changed mid-flight', async () => {
    const fx = createCryptoFixtures()
    let binding: HostStatementBindingSnapshot = activeBinding()

    const result = await buildAndSignHostStatement({
      getBinding: () => binding,
      readIdentity: async () => {
        // Epoch rotates mid-flight during loopback identity read.
        binding = activeBinding({ enrollmentEpoch: 4 })

        return fx.identity
      },
      readEndpoint: async () => 'https://mac-a.work-tunnel.atum.test',
      countersign: fx.countersign,
      signer: fx.signer,
      grants: () => [],
      classGen: () => 12,
      signal: new AbortController().signal
    })

    expect(result).toBeUndefined()
  })

  it('reads existing tunnel endpoint on a normal start without link setup, renews every 5 minutes and on changes, and stays OFF by default', async () => {
    vi.useFakeTimers()
    const fx = createCryptoFixtures()
    let nowMs = 1_797_140_000_000
    let classGen = 12
    const calls: Array<{ op: string; body: Record<string, unknown> }> = []
    const linkOwner = new WorkManagedLinkOwner()

    // Normal start with already-linked host reads GET /api/connect/link-state without link setup.
    const ownerFetch = vi.fn(async (input: string | URL) => {
      const url = String(input)
      expect(url).toBe('http://127.0.0.1:41234/api/connect/link-state')

      return new Response(
        JSON.stringify({ linked: true, linkRevoked: false, tunnelHostname: 'mac-a.work-tunnel.atum.test' }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    })

    // Default OFF controller does nothing.
    const defaultOff = new WorkPhoneHostStatementController({
      getBinding: () => activeBinding(),
      signer: fx.signer,
      readIdentity: async () => fx.identity,
      readEndpoint: (child, signal) =>
        linkOwner.readExistingTunnelOrigin({ origin: child.origin, ownerFetch: ownerFetch as typeof fetch, current: () => true, signal }),
      countersign: fx.countersign,
      grants: () => [],
      classGen: () => classGen,
      callPlatform: async (op, body) => {
        calls.push({ op, body })
      }
    })

    expect(await defaultOff.start()).toBeUndefined()
    expect(calls).toHaveLength(0)

    // Enabled controller publishes on start, renews at 5 minutes, and renews on change trigger.
    const controller = new WorkPhoneHostStatementController({
      isEnabled: () => true,
      getBinding: () => activeBinding(),
      signer: fx.signer,
      readIdentity: async () => fx.identity,
      readEndpoint: (child, signal) =>
        linkOwner.readExistingTunnelOrigin({ origin: child.origin, ownerFetch: ownerFetch as typeof fetch, current: () => true, signal }),
      countersign: fx.countersign,
      grants: () => [{ phoneId: PHONE_ID, phoneEpoch: 1, purpose: 'read', generation: 4 }],
      classGen: () => classGen,
      callPlatform: async (op, body) => {
        calls.push({ op, body })
      },
      now: () => nowMs
    })

    const initial = await controller.start()
    expect(initial?.statement.endpoint).toBe('https://mac-a.work-tunnel.atum.test')
    expect(calls.filter(c => c.op === 'work_phone_host_set')).toHaveLength(1)

    // Advance 5 minutes -> periodic renewal fires.
    nowMs += WORK_PHONE_LIMITS.hostStatementRenewMs
    await vi.advanceTimersByTimeAsync(WORK_PHONE_LIMITS.hostStatementRenewMs)
    expect(calls.filter(c => c.op === 'work_phone_host_set')).toHaveLength(2)

    // Change trigger -> immediate renewal.
    classGen = 13
    nowMs += 1_000
    await controller.notifyChanged('classification')
    expect(calls.filter(c => c.op === 'work_phone_host_set')).toHaveLength(3)
    expect(controller.current()?.statement.classGen).toBe(13)

    await controller.clearForLifecycle('teardown')
  })

  it('clears locally and bumps scope synchronously BEFORE any slow remote clear on every §7.1 lifecycle event', async () => {
    const reasons: readonly HostStatementLifecycleReason[] = [
      'sign_out',
      'account_switch',
      'work_off',
      'teardown',
      'unlink',
      'device_revoke'
    ]

    for (const reason of reasons) {
      const fx = createCryptoFixtures()
      const scopeHub = new WorkPhoneScopeHub()
      const immediateClears: HostStatementLifecycleReason[] = []
      let releaseRemoteClear!: () => void

      const remoteClearBlocked = new Promise<void>(resolve => {
        releaseRemoteClear = resolve
      })

      const remoteOps: string[] = []

      const controller = new WorkPhoneHostStatementController({
        isEnabled: () => true,
        getBinding: () => activeBinding(),
        signer: fx.signer,
        readIdentity: async () => fx.identity,
        readEndpoint: async () => 'https://mac-a.work-tunnel.atum.test',
        countersign: fx.countersign,
        grants: () => [{ phoneId: PHONE_ID, phoneEpoch: 1, purpose: 'read', generation: 4 }],
        classGen: () => 12,
        onImmediateClear: why => immediateClears.push(why),
        onStateChanged: why => {
          scopeHub.bump(why)
        },
        callPlatform: async op => {
          remoteOps.push(op)

          if (op === 'work_phone_host_clear') {
            await remoteClearBlocked
          }
        }
      })

      await controller.start()
      expect(controller.current()).toBeDefined()
      const scopeBeforeClear = scopeHub.generation()

      // Start lifecycle clear; do NOT await remoteClearBlocked yet.
      const clearing = controller.clearForLifecycle(reason)

      // Synchronously before the slow remote clear finishes:
      // statement is already cleared, immediate hook ran, and scope hub already bumped!
      expect(controller.current(), reason).toBeUndefined()
      expect(immediateClears, reason).toEqual([reason])
      expect(scopeHub.generation(), reason).toBeGreaterThan(scopeBeforeClear)

      releaseRemoteClear()
      await clearing
      expect(remoteOps).toContain('work_phone_host_clear')
    }
  })

  it('serializes overlapping HostStatement renewals so an earlier host_set never clears a newer statement', async () => {
    const fx = createCryptoFixtures()
    let classGen = 12
    let platformStatement: { classGen: number } | undefined
    const platformOps: string[] = []
    let releaseFirstSet!: () => void
    const firstSetGate = new Promise<void>(resolve => {
      releaseFirstSet = resolve
    })
    let firstSetEntered!: () => void
    const firstSetInFlight = new Promise<void>(resolve => {
      firstSetEntered = resolve
    })

    const controller = new WorkPhoneHostStatementController({
      isEnabled: () => true,
      getBinding: () => activeBinding(),
      signer: fx.signer,
      readIdentity: async () => fx.identity,
      readEndpoint: async () => 'https://mac-a.work-tunnel.atum.test',
      countersign: fx.countersign,
      grants: () => [{ phoneId: PHONE_ID, phoneEpoch: 1, purpose: 'read', generation: 4 }],
      classGen: () => classGen,
      callPlatform: async (op, body) => {
        if (op === 'work_phone_host_set') {
          const stmt = body.statement as { classGen: number }
          platformOps.push(`set:${stmt.classGen}`)

          if (stmt.classGen === 12) {
            firstSetEntered()
            await firstSetGate
          }

          platformStatement = { classGen: stmt.classGen }
        } else {
          platformOps.push('clear')
          platformStatement = undefined
        }
      }
    })

    // Start v1 (classGen 12) and wait until its host_set is in flight.
    const firstPublish = controller.start()
    await firstSetInFlight

    // Trigger v2 (classGen 13) while v1's host_set is still in flight.
    classGen = 13
    const secondPublish = controller.notifyChanged('classification')

    // Let v1 settle; serialized queue ensures v2 runs strictly after v1 with zero host_clear.
    releaseFirstSet()
    const [res1, res2] = await Promise.all([firstPublish, secondPublish])

    expect(res1).toBeUndefined()
    expect(res2?.statement.classGen).toBe(13)
    expect(controller.current()?.statement.classGen).toBe(13)
    expect(platformStatement).toEqual({ classGen: 13 })
    expect(platformOps).toEqual(['set:12', 'set:13'])

    // Now test clearForLifecycle while another host_set is in flight: Platform clear runs strictly AFTER set.
    let releaseThirdSet!: () => void
    const thirdSetGate = new Promise<void>(resolve => {
      releaseThirdSet = resolve
    })
    let thirdSetEntered!: () => void
    const thirdSetInFlight = new Promise<void>(resolve => {
      thirdSetEntered = resolve
    })
    let thirdActive = true

    const clearOps: string[] = []
    let clearPlatformState: { classGen: number } | undefined

    const controller2 = new WorkPhoneHostStatementController({
      isEnabled: () => true,
      getBinding: () => (thirdActive ? activeBinding() : undefined),
      signer: fx.signer,
      readIdentity: async () => fx.identity,
      readEndpoint: async () => 'https://mac-a.work-tunnel.atum.test',
      countersign: fx.countersign,
      grants: () => [],
      classGen: () => 20,
      callPlatform: async (op, body) => {
        if (op === 'work_phone_host_set') {
          const stmt = body.statement as { classGen: number }
          clearOps.push(`set:${stmt.classGen}`)
          thirdSetEntered()
          await thirdSetGate
          clearPlatformState = { classGen: stmt.classGen }
        } else {
          clearOps.push('clear')
          clearPlatformState = undefined
        }
      }
    })

    const pub3 = controller2.start()
    await thirdSetInFlight

    thirdActive = false
    const clearing = controller2.clearForLifecycle('sign_out', { deviceServiceId: DEVICE_ID })
    expect(controller2.current()).toBeUndefined()

    releaseThirdSet()
    await Promise.all([pub3, clearing])

    expect(clearOps).toEqual(['set:20', 'clear'])
    expect(clearPlatformState).toBeUndefined()
    expect(controller2.current()).toBeUndefined()
  })
})

describe('§7.1 factored managed-link ownership (MCP + Phone)', () => {
  it('keeps the managed link held while either MCP publication or phone access needs it, releasing only when neither does', async () => {
    const store = memorySecretStore()
    const linkOwner = new WorkManagedLinkOwner(fetch, () => 1_797_140_000_000)
    const onNoHolders = vi.fn()

    const linkedFetch = (async () =>
      new Response(
        JSON.stringify({ linked: true, linkRevoked: false, managedTunnelActive: true, tunnelHostname: 'mac-a.work-tunnel.atum.test' }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )) as typeof fetch

    const baseTarget = {
      accountKey: 'acct-a',
      store,
      workOrigin: 'http://127.0.0.1:41234',
      ownerFetch: linkedFetch,
      assertion: async () => 'unused-already-linked',
      current: () => true,
      signal: new AbortController().signal
    }

    // 1. Both MCP and phone hold the link.
    const mcpEndpoint = await linkOwner.hold('mcp', baseTarget)
    const phoneEndpoint = await linkOwner.hold('phone', baseTarget)
    expect(mcpEndpoint?.mcpUrl).toBe('https://mac-a.work-tunnel.atum.test/mcp')
    expect(phoneEndpoint?.tunnelOrigin).toBe('https://mac-a.work-tunnel.atum.test')
    expect(linkOwner.holders('acct-a')).toEqual(['mcp', 'phone'])

    // 2. MCP turns off -> link stays held by phone, onNoHolders NOT called.
    const releasedAfterMcp = await linkOwner.release('mcp', { accountKey: 'acct-a', onNoHolders })
    expect(releasedAfterMcp).toBe(false)
    expect(linkOwner.isHeld('acct-a')).toBe(true)
    expect(linkOwner.holders('acct-a')).toEqual(['phone'])
    expect(onNoHolders).not.toHaveBeenCalled()

    // 3. Phone turns off -> neither consumer holds link, onNoHolders CALLED.
    const releasedAfterPhone = await linkOwner.release('phone', { accountKey: 'acct-a', onNoHolders })
    expect(releasedAfterPhone).toBe(true)
    expect(linkOwner.isHeld('acct-a')).toBe(false)
    expect(onNoHolders).toHaveBeenCalledTimes(1)

    // 4. Phone alone holds link with MCP off -> releasing phone releases link.
    await linkOwner.hold('phone', baseTarget)
    expect(linkOwner.holders('acct-a')).toEqual(['phone'])
    expect(await linkOwner.release('phone', { accountKey: 'acct-a', onNoHolders })).toBe(true)
    expect(onNoHolders).toHaveBeenCalledTimes(2)

    // 5. WorkT3McpPublication shares the injected WorkManagedLinkOwner and releases only 'mcp' on clear.
    await linkOwner.hold('phone', baseTarget)
    await linkOwner.hold('mcp', baseTarget)
    const mcpPub = new WorkT3McpPublication(fetch, () => 1_797_140_000_000, linkOwner)
    await mcpPub.clear({
      accountKey: 'acct-a',
      store,
      auth: {
        sessionIds: async () => [],
        revokeSession: async () => undefined
      }
    })
    // Phone still holds the link even after MCP withdrew!
    expect(linkOwner.holders('acct-a')).toEqual(['phone'])
  })

  it('defers final cleanup while phone acquisition is pending, cancels it if phone succeeds, and runs it if phone fails or MCP withdraws alone', async () => {
    const store = memorySecretStore()
    const defaultNoHolders = vi.fn()
    const linkOwner = new WorkManagedLinkOwner(fetch, () => 1_797_140_000_000, defaultNoHolders)
    const mcpPub = new WorkT3McpPublication(fetch, () => 1_797_140_000_000, linkOwner)

    const immediateLinkedFetch = (async () =>
      new Response(
        JSON.stringify({
          linked: true,
          linkRevoked: false,
          managedTunnelActive: true,
          tunnelHostname: 'mac-a.work-tunnel.atum.test'
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )) as typeof fetch

    const baseTarget = {
      accountKey: 'acct-a',
      store,
      workOrigin: 'http://127.0.0.1:41234',
      ownerFetch: immediateLinkedFetch,
      assertion: async () => 'unused-already-linked',
      current: () => true,
      signal: new AbortController().signal
    }

    // Scenario A: MCP holds link; phone starts hold() and awaits link-state; MCP withdraws with cleanup callback.
    await linkOwner.hold('mcp', baseTarget)

    let resolvePhoneFetch!: (res: Response) => void
    const blockedPhoneFetch = vi.fn(
      () =>
        new Promise<Response>(resolve => {
          resolvePhoneFetch = resolve
        })
    ) as unknown as typeof fetch

    const phoneHoldPromise = linkOwner.hold('phone', { ...baseTarget, ownerFetch: blockedPhoneFetch })
    expect(linkOwner.isPending('acct-a', 'phone')).toBe(true)

    const mcpCleanup = vi.fn()
    await mcpPub.clear(
      {
        accountKey: 'acct-a',
        store,
        auth: { sessionIds: async () => [], revokeSession: async () => undefined }
      },
      { onNoLinkHolders: mcpCleanup }
    )

    // Cleanup MUST NOT run while phone acquisition is pending!
    expect(mcpCleanup).not.toHaveBeenCalled()
    expect(defaultNoHolders).not.toHaveBeenCalled()

    // Phone acquisition succeeds -> becomes sole holder, deferred MCP cleanup is cancelled.
    resolvePhoneFetch(
      new Response(
        JSON.stringify({
          linked: true,
          linkRevoked: false,
          managedTunnelActive: true,
          tunnelHostname: 'mac-a.work-tunnel.atum.test'
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )
    const phoneEndpoint = await phoneHoldPromise
    expect(phoneEndpoint?.tunnelOrigin).toBe('https://mac-a.work-tunnel.atum.test')
    expect(linkOwner.holders('acct-a')).toEqual(['phone'])
    expect(mcpCleanup).not.toHaveBeenCalled()

    // Releasing phone now triggers owner-level default cleanup once.
    expect(await linkOwner.release('phone', { accountKey: 'acct-a' })).toBe(true)
    expect(defaultNoHolders).toHaveBeenCalledTimes(1)
    expect(defaultNoHolders).toHaveBeenCalledWith('acct-a')

    // Scenario B: MCP holds link; phone starts hold(); MCP withdraws (deferred); phone acquisition fails -> deferred cleanup runs!
    await linkOwner.hold('mcp', baseTarget)

    let rejectPhoneFetch!: (error: Error) => void
    const failingPhoneFetch = vi.fn(
      () =>
        new Promise<Response>((_resolve, reject) => {
          rejectPhoneFetch = reject
        })
    ) as unknown as typeof fetch

    const failingPhoneHold = linkOwner.hold('phone', { ...baseTarget, ownerFetch: failingPhoneFetch })
    const deferredCleanup = vi.fn()
    await mcpPub.clear(
      {
        accountKey: 'acct-a',
        store,
        auth: { sessionIds: async () => [], revokeSession: async () => undefined }
      },
      { onNoLinkHolders: deferredCleanup }
    )
    expect(deferredCleanup).not.toHaveBeenCalled()

    rejectPhoneFetch(new Error('link_state_failed'))
    await expect(failingPhoneHold).rejects.toThrow('link_state_failed')
    expect(linkOwner.isHeld('acct-a')).toBe(false)
    expect(deferredCleanup).toHaveBeenCalledTimes(1)

    // Scenario C: MCP alone holds link and withdraws with no per-call callback -> owner default cleanup runs.
    await linkOwner.hold('mcp', baseTarget)
    await mcpPub.clear({
      accountKey: 'acct-a',
      store,
      auth: { sessionIds: async () => [], revokeSession: async () => undefined }
    })
    expect(linkOwner.isHeld('acct-a')).toBe(false)
    expect(defaultNoHolders).toHaveBeenCalledTimes(2)

    // Scenario D: releaseAll() during in-flight phone hold() prevents phone from becoming a holder on late resolution.
    let resolveLatePhone!: (res: Response) => void
    const latePhoneFetch = vi.fn(
      () =>
        new Promise<Response>(resolve => {
          resolveLatePhone = resolve
        })
    ) as unknown as typeof fetch

    const lateHold = linkOwner.hold('phone', { ...baseTarget, ownerFetch: latePhoneFetch })
    const releaseAllCleanup = vi.fn()
    await linkOwner.releaseAll('acct-a', releaseAllCleanup)
    expect(releaseAllCleanup).toHaveBeenCalledTimes(1)

    resolveLatePhone(
      new Response(
        JSON.stringify({
          linked: true,
          linkRevoked: false,
          managedTunnelActive: true,
          tunnelHostname: 'mac-a.work-tunnel.atum.test'
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )
    expect(await lateHold).toBeUndefined()
    expect(linkOwner.isHeld('acct-a')).toBe(false)
  })

  it('never lets a stale hold() returning no URL erase a newer phone hold after release() or releaseAll()', async () => {
    const store = memorySecretStore()
    store.set('t3-mcp-desktop-link', 'linked')
    const defaultNoHolders = vi.fn()
    const linkOwner = new WorkManagedLinkOwner(fetch, () => 1_797_140_000_000, defaultNoHolders)
    const mcpPub = new WorkT3McpPublication(fetch, () => 1_797_140_000_000, linkOwner)

    const linkedFetch = (async () =>
      new Response(
        JSON.stringify({
          linked: true,
          linkRevoked: false,
          managedTunnelActive: true,
          tunnelHostname: 'mac-a.work-tunnel.atum.test'
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )) as typeof fetch

    const unlinkedResponse = () =>
      new Response(
        JSON.stringify({
          linked: false,
          linkRevoked: false,
          managedTunnelActive: false,
          tunnelHostname: null
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )

    const baseTarget = {
      accountKey: 'acct-a',
      store,
      workOrigin: 'http://127.0.0.1:41234',
      ownerFetch: linkedFetch,
      assertion: async () => 'unused-already-linked',
      current: () => true,
      signal: new AbortController().signal
    }

    // Path 1: stale phone hold -> release('phone') -> newer phone hold succeeds -> stale hold returns no URL.
    let resolveStale1!: (res: Response) => void
    const staleFetch1 = vi.fn(
      () =>
        new Promise<Response>(resolve => {
          resolveStale1 = resolve
        })
    ) as unknown as typeof fetch

    const staleHold1 = linkOwner.hold('phone', { ...baseTarget, ownerFetch: staleFetch1 })
    await linkOwner.release('phone', { accountKey: 'acct-a' })
    defaultNoHolders.mockClear()

    // MCP + fresh phone both hold the link now.
    await linkOwner.hold('mcp', baseTarget)
    const freshPhone1 = await linkOwner.hold('phone', baseTarget)
    expect(freshPhone1?.tunnelOrigin).toBe('https://mac-a.work-tunnel.atum.test')
    expect(linkOwner.holders('acct-a')).toEqual(['mcp', 'phone'])

    // Stale hold resolves unlinked -> MUST NOT remove the newer phone hold!
    resolveStale1(unlinkedResponse())
    expect(await staleHold1).toBeUndefined()
    expect(linkOwner.holders('acct-a')).toEqual(['mcp', 'phone'])

    // MCP withdraws -> final cleanup MUST NOT run while newer phone hold is active!
    const mcpCleanup1 = vi.fn()
    await mcpPub.clear(
      {
        accountKey: 'acct-a',
        store,
        auth: { sessionIds: async () => [], revokeSession: async () => undefined }
      },
      { onNoLinkHolders: mcpCleanup1 }
    )
    expect(linkOwner.holders('acct-a')).toEqual(['phone'])
    expect(mcpCleanup1).not.toHaveBeenCalled()
    expect(defaultNoHolders).not.toHaveBeenCalled()

    // Path 2: stale phone hold -> releaseAll() -> newer phone hold succeeds -> stale hold returns no URL.
    let resolveStale2!: (res: Response) => void
    const staleFetch2 = vi.fn(
      () =>
        new Promise<Response>(resolve => {
          resolveStale2 = resolve
        })
    ) as unknown as typeof fetch

    const staleHold2 = linkOwner.hold('phone', { ...baseTarget, ownerFetch: staleFetch2 })
    await linkOwner.releaseAll('acct-a')
    defaultNoHolders.mockClear()

    await linkOwner.hold('mcp', baseTarget)
    const freshPhone2 = await linkOwner.hold('phone', baseTarget)
    expect(freshPhone2?.tunnelOrigin).toBe('https://mac-a.work-tunnel.atum.test')
    expect(linkOwner.holders('acct-a')).toEqual(['mcp', 'phone'])

    resolveStale2(unlinkedResponse())
    expect(await staleHold2).toBeUndefined()
    expect(linkOwner.holders('acct-a')).toEqual(['mcp', 'phone'])

    const mcpCleanup2 = vi.fn()
    await mcpPub.clear(
      {
        accountKey: 'acct-a',
        store,
        auth: { sessionIds: async () => [], revokeSession: async () => undefined }
      },
      { onNoLinkHolders: mcpCleanup2 }
    )
    expect(linkOwner.holders('acct-a')).toEqual(['phone'])
    expect(mcpCleanup2).not.toHaveBeenCalled()
    expect(defaultNoHolders).not.toHaveBeenCalled()
  })
})
