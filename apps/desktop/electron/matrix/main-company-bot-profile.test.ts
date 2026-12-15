import { describe, expect, it, vi } from 'vitest'

import type { MatrixCompanyAvatarPhoto } from '../../shared/matrix-company'
import { COMPANY_BOT_PRESET_IDS } from '../../shared/matrix-company-bot-presets'

import { readCompanyBotPresetPhoto } from './company-bot-presets'
import {
  handleMatrixCompanyBotAvatarFileUpload,
  handleMatrixCompanyBotHandleCheck,
  handleMatrixCompanyBotHandleSet,
  handleMatrixCompanyBotPresetAvatarUpload,
  handleMatrixCompanyBotProfileRead,
  handleMatrixCompanyBotProfileUpdate
} from './main-company-bot-profile'

const UI_URL = 'https://ui.atum.test/matrix.html'
const COMPANY_ID = 'd6e07954-be2e-42d0-bcda-7b9efe7e02ce'
const REQUEST_ID = '11111111-1111-4111-8111-1111111111aa'
const IDENTITY = { userId: '@owner:atumplatform.com', deviceId: 'DEV1' }
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])

function makeCaller() {
  const mainFrame = { url: UI_URL }
  const ui = { mainFrame }
  const event = { sender: ui, senderFrame: mainFrame }

  return { event, ui, uiUrl: UI_URL }
}

describe('main-company-bot-profile IPC handlers and preset byte reader', () => {
  it('reads all 8 bundled optimized preset portraits deterministically (<= 80 KiB JPEG each)', () => {
    for (const presetId of COMPANY_BOT_PRESET_IDS) {
      const photo = readCompanyBotPresetPhoto(presetId)

      expect(photo.type, presetId).toBe('image/jpeg')
      expect(photo.bytes.byteLength, presetId).toBeGreaterThan(1024)
      expect(photo.bytes.byteLength, presetId).toBeLessThanOrEqual(80 * 1024)
      expect([...photo.bytes.slice(0, 3)], presetId).toEqual([0xff, 0xd8, 0xff])
    }
  })

  it('uploads a preset portrait to Matrix media and returns canonical mxc:// only', async () => {
    const caller = makeCaller()
    const uploadAvatar = vi.fn(async (_photo: MatrixCompanyAvatarPhoto) => 'mxc://atumplatform.com/PresetUploaded01')

    const res = await handleMatrixCompanyBotPresetAvatarUpload(
      { kind: 'company-bot-preset-avatar-upload', companyId: COMPANY_ID, presetId: 'preset-01-evelyn', identity: IDENTITY },
      {
        ...caller,
        enabled: true,
        closing: false,
        available: () => true,
        currentIdentity: () => IDENTITY,
        readPresetPhoto: readCompanyBotPresetPhoto,
        uploadAvatar
      }
    )

    expect(res).toEqual({ outcome: 'ok', avatarMxc: 'mxc://atumplatform.com/PresetUploaded01' })
    expect(uploadAvatar).toHaveBeenCalledTimes(1)
    expect(uploadAvatar.mock.calls[0]![0]).toMatchObject({ type: 'image/jpeg' })
  })

  it('rejects HTTPS or foreign-homeserver avatar URIs returned from upload or sent in profile update', async () => {
    const caller = makeCaller()

    // Upload returning HTTPS URL is refused
    const badUpload = await handleMatrixCompanyBotAvatarFileUpload(
      {
        kind: 'company-bot-avatar-file-upload',
        companyId: COMPANY_ID,
        photo: { type: 'image/jpeg', bytes: JPEG_BYTES },
        identity: IDENTITY
      },
      {
        ...caller,
        enabled: true,
        closing: false,
        available: () => true,
        currentIdentity: () => IDENTITY,
        uploadAvatar: async () => 'https://cdn.example/not-mxc.jpg'
      }
    )

    expect(badUpload).toEqual({ outcome: 'unavailable' })

    // Upload returning foreign-homeserver MXC is refused
    const foreignUpload = await handleMatrixCompanyBotAvatarFileUpload(
      {
        kind: 'company-bot-avatar-file-upload',
        companyId: COMPANY_ID,
        photo: { type: 'image/jpeg', bytes: JPEG_BYTES },
        identity: IDENTITY
      },
      {
        ...caller,
        enabled: true,
        closing: false,
        available: () => true,
        currentIdentity: () => IDENTITY,
        uploadAvatar: async () => 'mxc://evil.example/media1'
      }
    )

    expect(foreignUpload).toEqual({ outcome: 'unavailable' })

    // Profile update with HTTPS avatarMxc is rejected at IPC policy boundary
    const updateSpy = vi.fn()
    const badUpdate = await handleMatrixCompanyBotProfileUpdate(
      {
        kind: 'company-bot-profile-update',
        input: {
          companyId: COMPANY_ID,
          requestId: REQUEST_ID,
          expectedProfileRevision: 1,
          avatarMxc: 'https://storage.example/avatar.png'
        },
        identity: IDENTITY
      },
      {
        ...caller,
        enabled: true,
        closing: false,
        available: () => true,
        currentIdentity: () => IDENTITY,
        update: updateSpy
      }
    )

    expect(badUpdate).toEqual({ outcome: 'invalid' })
    expect(updateSpy).not.toHaveBeenCalled()
  })

  it('discards a late answer on account switch even when the caller omitted its optional identity', async () => {
    let active = IDENTITY
    const result = await handleMatrixCompanyBotHandleCheck(
      { kind: 'company-bot-handle-check', companyId: COMPANY_ID, handle: 'evelyn_bot' },
      {
        ...makeCaller(), enabled: true, closing: false, available: () => true, currentIdentity: () => active,
        check: async () => {
          active = { ...IDENTITY, deviceId: 'OTHER' }

          return { outcome: 'ok', check: { schemaVersion: 1, handle: 'evelyn_bot', available: true, code: null } }
        }
      }
    )
    expect(result).toEqual({ outcome: 'unavailable' })
  })

  it('enforces caller verification, identity fence, and closed IPC validation across read/check/set', async () => {
    const caller = makeCaller()

    await expect(
      handleMatrixCompanyBotProfileRead(
        { kind: 'company-bot-profile-read', companyId: COMPANY_ID },
        {
          event: { sender: {}, senderFrame: {} },
          ui: caller.ui,
          uiUrl: UI_URL,
          enabled: true,
          closing: false,
          available: () => true,
          currentIdentity: () => IDENTITY,
          read: vi.fn()
        }
      )
    ).rejects.toThrow('matrix_ipc_denied')

    // Identity mismatch returns unauthenticated without calling backend
    const checkSpy = vi.fn()
    const mismatch = await handleMatrixCompanyBotHandleCheck(
      {
        kind: 'company-bot-handle-check',
        companyId: COMPANY_ID,
        handle: '@evelyn_bot',
        identity: { userId: '@other:atumplatform.com', deviceId: 'DEV2' }
      },
      {
        ...caller,
        enabled: true,
        closing: false,
        available: () => true,
        currentIdentity: () => IDENTITY,
        check: checkSpy
      }
    )

    expect(mismatch).toEqual({ outcome: 'unauthenticated' })
    expect(checkSpy).not.toHaveBeenCalled()

    // Invalid handle without _bot suffix rejected at IPC boundary
    const setSpy = vi.fn()
    const badSet = await handleMatrixCompanyBotHandleSet(
      {
        kind: 'company-bot-handle-set',
        input: { companyId: COMPANY_ID, requestId: REQUEST_ID, handle: 'evelyn' },
        identity: IDENTITY
      },
      {
        ...caller,
        enabled: true,
        closing: false,
        available: () => true,
        currentIdentity: () => IDENTITY,
        set: setSpy
      }
    )

    expect(badSet).toEqual({ outcome: 'invalid' })
    expect(setSpy).not.toHaveBeenCalled()
  })
})
