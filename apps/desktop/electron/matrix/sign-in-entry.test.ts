import { readFileSync } from 'node:fs'

import { describe, expect, it, vi } from 'vitest'

import * as entry from './sign-in-entry'
import { matrixEmailSignIn, matrixEmailSignInState } from './sign-in-entry'

const issuer = 'https://auth.example'

/** Atum's MAS home page as deploy/chat/signup_state.py renders its hidden marker. */
function home(login: 'on' | 'off' | null, init: ResponseInit = { status: 200 }) {
  const marker =
    login === null
      ? ''
      : `<span hidden data-atum-signup="open" data-atum-email-login="${login}" data-atum-email-signup="on"></span>`

  return vi.fn(async (_input: string, _init: RequestInit) => new Response(`<main>Atum</main>${marker}`, init))
}

describe('where the browser opens for each way in', () => {
  it('no longer probes /authorize or scrapes MAS pages: the choice is an atum_entry hint', () => {
    expect(Object.keys(entry).sort()).toEqual(['matrixEmailSignIn', 'matrixEmailSignInState'])
    const source = readFileSync(new URL('./sign-in-entry.ts', import.meta.url), 'utf8')
    expect(source).not.toMatch(/upstream\/authorize/)
    expect(source).not.toMatch(/continue_authorization_grant/)
  })
})

describe('whether the server takes email sign-in, for the sign-in window', () => {
  it("reads MAS's public home marker: on is available, off is unavailable", async () => {
    const on = home('on')
    expect(await matrixEmailSignIn({ issuer, fetch: on })).toBe('available')
    expect(on).toHaveBeenCalledOnce()
    const [url, init] = on.mock.calls[0]!
    expect(url).toBe(`${issuer}/`)
    expect(init.redirect).toBe('manual')
    expect(await matrixEmailSignIn({ issuer, fetch: home('off') })).toBe('unavailable')
  })

  it('asks the home page under an issuer path', async () => {
    const on = home('on')
    await matrixEmailSignIn({ issuer: `${issuer}/mas/`, fetch: on })
    expect(on.mock.calls[0]![0]).toBe(`${issuer}/mas/`)
  })

  it('is unknown offline, without the marker, or for anything else, so the window keeps every way', async () => {
    expect(await matrixEmailSignIn({ issuer, fetch: home(null) })).toBe('unknown')
    expect(await matrixEmailSignIn({ issuer, fetch: home('on', { status: 500 }) })).toBe('unknown')
    expect(
      await matrixEmailSignIn({
        issuer,
        fetch: vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example/' } }))
      })
    ).toBe('unknown')
    expect(
      await matrixEmailSignIn({
        issuer,
        fetch: vi.fn(async () => {
          throw new TypeError('offline')
        })
      })
    ).toBe('unknown')
    // A marker-like attribute outside MAS's span is not the marker.
    expect(
      await matrixEmailSignIn({
        issuer,
        fetch: vi.fn(async () => new Response('<div data-atum-email-login="on"></div>', { status: 200 }))
      })
    ).toBe('unknown')
  })
})

describe("main's answer about email sign-in", () => {
  it('asks once in the background, republishes the answer, and never asks again once known', async () => {
    const probe = vi.fn(async () => 'unavailable' as const)
    const onChange = vi.fn()
    const email = matrixEmailSignInState({ probe, onChange })

    expect(email.value()).toBe('unknown')
    email.want()
    email.want()
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledOnce())
    expect(email.value()).toBe('unavailable')
    email.want()
    expect(probe).toHaveBeenCalledOnce()
  })

  it('asks again only after its retry interval when the answer stayed unknown', async () => {
    let clock = 0
    const probe = vi.fn(async () => 'unknown' as const)
    const onChange = vi.fn()
    const email = matrixEmailSignInState({ probe, onChange, now: () => clock, retryMs: 1000 })

    email.want()
    expect(probe).toHaveBeenCalledOnce()
    // Let the unknown answer settle.
    await new Promise(resolve => setTimeout(resolve, 0))
    email.want()
    expect(probe).toHaveBeenCalledOnce()
    clock = 1000
    email.want()
    expect(probe).toHaveBeenCalledTimes(2)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('takes what a sign-in found out by itself', () => {
    const onChange = vi.fn()
    const email = matrixEmailSignInState({ probe: vi.fn(), onChange })

    email.learn('unavailable')
    email.learn('unavailable')
    expect(email.value()).toBe('unavailable')
    expect(onChange).toHaveBeenCalledOnce()
  })
})
