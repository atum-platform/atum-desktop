import { createHash } from 'node:crypto'

import { type MatrixClient, MatrixError, Method } from 'matrix-js-sdk'
import { describe, expect, it, vi } from 'vitest'

import {
  MATRIX_VOICE_TRANSCRIPTION_NAMES,
  MATRIX_VOICE_TRANSCRIPTION_PROFILE,
  matrixVoiceTranscriptionProvider
} from '../../../shared/matrix-rich-content'

import { matrixVoiceConsent } from './consent'

// Synthetic ids only. No homeserver is reached: the client below is a fake.
const owner = '@owner:test'
const assistant = '@agent:test'

/** The consent account-data path for one assistant and provider, computed independently of consent.ts. */
function grantPath(forAssistant: string, provider: string) {
  const digest = createHash('sha256').update(JSON.stringify([forAssistant, provider]), 'utf8').digest('hex')

  return `/user/${encodeURIComponent(owner)}/account_data/io.atum.voice_transcription_consent.${digest}`
}

function fakeClient(profile: Record<string, unknown>, grants: Record<string, unknown> = {}) {
  const stored = new Map(Object.entries(grants))

  const authedRequest = vi.fn(async (method: Method, path: string, _query?: unknown, body?: unknown) => {
    if (method === Method.Put) {
      stored.set(path, body)

      return {}
    }

    if (!stored.has(path)) {
      throw new MatrixError({ errcode: 'M_NOT_FOUND' })
    }

    return stored.get(path)
  })

  const client = {
    doesServerSupportExtendedProfiles: vi.fn(async () => true),
    getExtendedProfile: vi.fn(async () => profile),
    getSafeUserId: () => owner,
    http: { authedRequest }
  } as unknown as MatrixClient

  return { authedRequest, client, stored }
}

const openrouterProfile = { [MATRIX_VOICE_TRANSCRIPTION_PROFILE]: 'openrouter' }

describe('voice transcription providers', () => {
  it('knows OpenRouter by its own id and name', () => {
    expect(matrixVoiceTranscriptionProvider('openrouter')).toBe('openrouter')
    expect(MATRIX_VOICE_TRANSCRIPTION_NAMES.openrouter).toBe('OpenRouter')
  })

  it.each([
    'future_unknown', 'OpenRouter', 'open_router', 'openrouter ', '', '__proto__', 'toString', 'hasOwnProperty',
    undefined, null, 7, {}, ['openrouter']
  ])('keeps an unfamiliar provider %j unavailable', value => {
    expect(matrixVoiceTranscriptionProvider(value)).toBeUndefined()
  })
})

describe('voice transcription consent for OpenRouter', () => {
  it('asks for OpenRouter even when the same assistant already has other providers allowed', async () => {
    const others = Object.fromEntries(
      ['openai', 'local', 'groq', 'nous'].map(provider => [grantPath(assistant, provider), { allowed: true }])
    )

    // An OpenRouter grant for a different assistant doesn't count either.
    const f = fakeClient(openrouterProfile, { ...others, [grantPath('@other:test', 'openrouter')]: { allowed: true } })

    await expect(matrixVoiceConsent(f.client, assistant)).resolves.toEqual({
      kind: 'transcriptionRequired', provider: 'openrouter'
    })
    expect(f.authedRequest.mock.calls.map(([method, path]) => [method, path]))
      .toEqual([[Method.Get, grantPath(assistant, 'openrouter')]])
  })

  it('asks again when the stored OpenRouter grant is not an explicit allow', async () => {
    for (const grant of [{ allowed: false }, { allowed: 'true' }, {}]) {
      const f = fakeClient(openrouterProfile, { [grantPath(assistant, 'openrouter')]: grant })

      await expect(matrixVoiceConsent(f.client, assistant)).resolves.toEqual({
        kind: 'transcriptionRequired', provider: 'openrouter'
      })
      expect(f.authedRequest.mock.calls.filter(([method]) => method === Method.Put)).toHaveLength(0)
    }
  })

  it('writes only the [assistant, "openrouter"] grant when OpenRouter is confirmed', async () => {
    const openai = { [grantPath(assistant, 'openai')]: { allowed: true } }
    const f = fakeClient(openrouterProfile, openai)

    await expect(matrixVoiceConsent(f.client, assistant, 'openrouter')).resolves.toEqual({
      kind: 'transcriptionAllowed', provider: 'openrouter'
    })
    expect(f.authedRequest.mock.calls).toEqual([
      [Method.Put, grantPath(assistant, 'openrouter'), undefined, { allowed: true }]
    ])
    expect(Object.fromEntries(f.stored)).toEqual({
      ...openai,
      [grantPath(assistant, 'openrouter')]: { allowed: true }
    })

    // The written grant then satisfies the next unconfirmed send for this assistant only.
    await expect(matrixVoiceConsent(f.client, assistant)).resolves.toEqual({
      kind: 'transcriptionAllowed', provider: 'openrouter'
    })
    await expect(matrixVoiceConsent(f.client, '@other:test')).resolves.toEqual({
      kind: 'transcriptionRequired', provider: 'openrouter'
    })
  })

  it.each(['openai', 'local', 'groq'] as const)(
    'refuses a %s confirmation while the assistant advertises OpenRouter, without touching account data',
    async confirmed => {
      const f = fakeClient(openrouterProfile)

      await expect(matrixVoiceConsent(f.client, assistant, confirmed)).resolves.toEqual({
        kind: 'transcriptionRequired', provider: 'openrouter'
      })
      expect(f.authedRequest).not.toHaveBeenCalled()
      expect(f.stored.size).toBe(0)
    }
  )

  it('still treats a future provider as unavailable, with no account data read or written', async () => {
    for (const confirmed of [undefined, 'openrouter', 'openai'] as const) {
      const f = fakeClient(
        { [MATRIX_VOICE_TRANSCRIPTION_PROFILE]: 'future_unknown' },
        { [grantPath(assistant, 'future_unknown')]: { allowed: true } }
      )

      await expect(matrixVoiceConsent(f.client, assistant, confirmed)).resolves.toEqual({
        kind: 'transcriptionUnavailable'
      })
      expect(f.authedRequest).not.toHaveBeenCalled()
    }
  })
})
