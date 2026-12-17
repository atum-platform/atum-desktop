import { expect, it, vi } from 'vitest'

import { MANAGED_LINK_STORE_KEY, WorkManagedLinkOwner } from './managed-link'
import { memorySecretStore } from './t3-mcp-session'

function fixture() {
  const store = memorySecretStore()
  store.set(MANAGED_LINK_STORE_KEY, 'linked')
  let now = 0
  const state = { linked: false, linkableHere: true, linkRevoked: false, managedTunnelActive: false }

  const ownerFetch = vi.fn<typeof fetch>(async input => {
    if (String(input).endsWith('/link-state')) {return Response.json(state)}

    if (String(input).endsWith('/environment')) {return Response.json({ environmentId: 'env' })}
    throw new Error('unexpected request')
  })

  const relay = vi.fn<typeof fetch>(async () => new Response(null, { status: 503 }))
  const enabled = vi.fn(() => true)
  const create = () => new WorkManagedLinkOwner(relay, () => now, undefined, undefined, enabled)

  const target = {
    accountKey: 'personal', store, workOrigin: 'http://127.0.0.1:12345', ownerFetch,
    current: () => true, signal: new AbortController().signal, assertion: async () => 'fixture',
    disconnect: vi.fn(async () => {})
  }

  return { owner: create(), create, enabled, target, state, relay, advance: (ms: number) => {now += ms} }
}

it('shares one recovery attempt and capped exponential backoff across personal holders', async () => {
  const { owner, target, relay, advance } = fixture()
  const attempts = await Promise.allSettled([owner.hold('peer', target), owner.hold('mcp', target)])
  expect(attempts.filter(result => result.status === 'rejected')).toHaveLength(1)
  expect(relay).toHaveBeenCalledOnce()

  for (const [i, minutes] of [2, 4, 8, 16, 30, 30].entries()) {
    advance(minutes * 60_000 - 1)
    expect(await owner.hold('phone', target)).toBeUndefined()
    expect(relay).toHaveBeenCalledTimes(i + 1)
    advance(1)
    await expect(owner.hold('peer', target)).rejects.toThrow('work_connect_unavailable')
    expect(relay).toHaveBeenCalledTimes(i + 2)
  }

  expect(target.disconnect).not.toHaveBeenCalled()
})

it('keeps revocation durable when native teardown clears the revoked flag', async () => {
  const { owner, create, target, state, relay } = fixture()
  state.linkRevoked = true
  await owner.hold('mcp', target)
  expect(target.disconnect).toHaveBeenCalledExactlyOnceWith('revoked')
  state.linkRevoked = false
  await create().hold('peer', target)
  await create().hold('phone', target)
  expect(relay).not.toHaveBeenCalled()
})

it('keeps an owner unlink blocked until the owner links again', async () => {
  const { owner, create, target, state, relay } = fixture()
  owner.blockConnectLink(target.accountKey, target.store)
  Object.assign(state, { linked: true, managedTunnelActive: true, tunnelHostname: 'mac.example.test' })
  expect(await create().hold('mcp', target)).toBeUndefined()
  expect(await create().hold('peer', target)).toBeUndefined()
  expect(target.ownerFetch).not.toHaveBeenCalled()
  expect(target.disconnect).toHaveBeenCalledExactlyOnceWith('unlinked')
  owner.allowConnectLink(target.accountKey, target.store)
  expect((await owner.hold('mcp', target))?.mcpUrl).toBe('https://mac.example.test/mcp')
  expect(relay).not.toHaveBeenCalled()
})

it.each(['mcp', 'peer', 'phone'] as const)('does not provision for disconnected, unauthorized or publish-only %s', async consumer => {
  const { owner, enabled, target, state, relay } = fixture()
  enabled.mockReturnValue(false)
  await owner.hold(consumer, target)
  expect(target.ownerFetch).not.toHaveBeenCalled()
  enabled.mockReturnValue(true)
  state.linkableHere = false
  await owner.hold(consumer, target)
  Object.assign(state, { linked: true, linkableHere: true, managedTunnelActive: false })
  await owner.hold(consumer, target)
  expect(relay).not.toHaveBeenCalled()
  expect(owner.isHeld(target.accountKey)).toBe(false)
})
