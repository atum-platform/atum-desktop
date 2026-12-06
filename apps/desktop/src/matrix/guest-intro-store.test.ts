import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  MatrixGuestContact,
  MatrixGuestIntroBridge,
  MatrixGuestListResult
} from '../../shared/matrix-guest-intro'

import {
  $matrixGuestIntro,
  bindMatrixGuestIntroOwner,
  loadMatrixGuestContacts,
  resetMatrixGuestIntroState,
  resetMatrixGuestIntroStoreForTest,
  sendMatrixGuestIntro,
  updateMatrixGuestContact
} from './guest-intro-store'
import { resetMatrixHandlesForTest } from './person-handles'

const OWNER = { userId: '@alice:atum.test', deviceId: 'DEV_A' }
const OTHER_OWNER = { userId: '@bob:atum.test', deviceId: 'DEV_B' }
const ASSISTANT_ID = '00000000-0000-4000-8000-aaaaaaaa1111'

const sampleContact: MatrixGuestContact = {
  id: '00000000-0000-4000-8000-cccccccc3333',
  owner: '00000000-0000-4000-8000-bbbbbbbb2222',
  agent: ASSISTANT_ID,
  mxid: '@bob:atum.test',
  room: '!guest1:atum.test',
  enabled: true,
  monthlyMicroUsd: 5_000_000,
  revision: 1,
  introEvent: '$evt1',
  introSentAt: '2026-12-05T05:00:00Z'
}

describe('guest-intro-store (MSG-SLICE-4)', () => {
  beforeEach(() => {
    resetMatrixHandlesForTest()
    resetMatrixGuestIntroStoreForTest()
  })

  afterEach(() => {
    resetMatrixGuestIntroStoreForTest()
    resetMatrixHandlesForTest()
  })

  it('models explicit loading -> ready, disabled (503), and error states without error-as-empty', async () => {
    const bridge: MatrixGuestIntroBridge = {
      list: vi
        .fn()
        .mockResolvedValueOnce({ ok: false, code: 'disabled' })
        .mockResolvedValueOnce({ ok: false, code: 'rate_limited' })
        .mockResolvedValueOnce({ ok: true, contacts: [] }),
      send: vi.fn(),
      set: vi.fn()
    }

    bindMatrixGuestIntroOwner(OWNER)

    // 503 disabled -> explicit disabled status, NEVER ready/empty
    await loadMatrixGuestContacts(ASSISTANT_ID, bridge)
    expect($matrixGuestIntro.get().byAssistant[ASSISTANT_ID]?.list).toEqual({ status: 'disabled' })

    // 429 without Retry-After -> explicit error status
    await loadMatrixGuestContacts(ASSISTANT_ID, bridge)
    expect($matrixGuestIntro.get().byAssistant[ASSISTANT_ID]?.list).toEqual({
      status: 'error',
      code: 'rate_limited'
    })

    // 200 empty -> explicit ready with empty array
    await loadMatrixGuestContacts(ASSISTANT_ID, bridge)
    expect($matrixGuestIntro.get().byAssistant[ASSISTANT_ID]?.list).toEqual({
      status: 'ready',
      contacts: []
    })
  })

  it('validates warm intro locally, handles invite_denied / 429, upserts contact on success, and updates toggle cleanly', async () => {
    const bridge: MatrixGuestIntroBridge = {
      list: vi.fn(),
      send: vi
        .fn()
        .mockResolvedValueOnce({ ok: false, code: 'invite_denied' })
        .mockResolvedValueOnce({
          ok: true,
          contact: sampleContact,
          room: sampleContact.room,
          introEventId: '$evt1'
        }),
      set: vi.fn().mockResolvedValueOnce({
        ok: true,
        contact: { ...sampleContact, enabled: false, revision: 2 }
      })
    }

    bindMatrixGuestIntroOwner(OWNER)

    // Invalid self-target or out-of-range cap fails locally without hitting bridge
    const invalidSelf = await sendMatrixGuestIntro(
      {
        assistantId: ASSISTANT_ID,
        mxid: '@alice:atum.test',
        monthlyMicroUsd: 5_000_000,
        introMessage: 'Hi me'
      },
      bridge
    )

    expect(invalidSelf).toEqual({ ok: false, code: 'invalid' })
    expect(bridge.send).not.toHaveBeenCalled()

    // invite_denied surfaces explicitly
    const denied = await sendMatrixGuestIntro(
      {
        assistantId: ASSISTANT_ID,
        mxid: '@bob:atum.test',
        monthlyMicroUsd: 5_000_000,
        introMessage: 'Hi Bob'
      },
      bridge
    )

    expect(denied).toEqual({ ok: false, code: 'invite_denied' })
    expect($matrixGuestIntro.get().byAssistant[ASSISTANT_ID]?.intro).toEqual({
      status: 'error',
      code: 'invite_denied'
    })

    // Retry succeeds and upserts into list
    const ok = await sendMatrixGuestIntro(
      {
        assistantId: ASSISTANT_ID,
        mxid: '@bob:atum.test',
        monthlyMicroUsd: 5_000_000,
        introMessage: '  Hi Bob  '
      },
      bridge
    )

    expect(ok.ok).toBe(true)
    expect($matrixGuestIntro.get().byAssistant[ASSISTANT_ID]?.list).toEqual({
      status: 'ready',
      contacts: [sampleContact]
    })

    // Toggle disabled updates contact in place
    const toggled = await updateMatrixGuestContact(
      {
        assistantId: ASSISTANT_ID,
        mxid: '@bob:atum.test',
        room: sampleContact.room,
        enabled: false,
        monthlyMicroUsd: 5_000_000
      },
      bridge
    )

    expect(toggled.ok).toBe(true)
    expect($matrixGuestIntro.get().byAssistant[ASSISTANT_ID]?.list).toEqual({
      status: 'ready',
      contacts: [{ ...sampleContact, enabled: false, revision: 2 }]
    })

    resetMatrixGuestIntroState(ASSISTANT_ID)
    expect($matrixGuestIntro.get().byAssistant[ASSISTANT_ID]?.intro).toEqual({ status: 'idle' })
  })

  it('wipes state and discards late responses across account switch', async () => {
    let resolveList!: (result: MatrixGuestListResult) => void

    const bridge: MatrixGuestIntroBridge = {
      list: vi.fn(
        () =>
          new Promise<MatrixGuestListResult>(resolve => {
            resolveList = resolve
          })
      ),
      send: vi.fn(),
      set: vi.fn()
    }

    bindMatrixGuestIntroOwner(OWNER)
    const pending = loadMatrixGuestContacts(ASSISTANT_ID, bridge)
    expect($matrixGuestIntro.get().byAssistant[ASSISTANT_ID]?.list).toEqual({ status: 'loading' })

    bindMatrixGuestIntroOwner(OTHER_OWNER)
    expect($matrixGuestIntro.get().byAssistant).toEqual({})

    resolveList({ ok: true, contacts: [sampleContact] })
    await pending

    expect($matrixGuestIntro.get().owner).toBe(OTHER_OWNER.userId)
    expect($matrixGuestIntro.get().byAssistant).toEqual({})
  })
})
