import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  COMPANY_BOT_PRESET_COUNT,
  COMPANY_BOT_PRESET_DESCRIPTORS,
  COMPANY_BOT_PRESET_IDS,
  defaultCompanyBotPreset,
  defaultCompanyBotPresetIndex,
  isCompanyBotPresetId
} from './matrix-company-bot-presets'
import {
  companyBotMxcServerName,
  decodeCompanyBotDefinitionReadResponse,
  decodeCompanyBotErrorResponse,
  decodeCompanyBotHandleCheckResponse,
  decodeCompanyBotHandleWriteResponse,
  decodeCompanyBotProfileView,
  decodeCompanyBotReconcileResponse,
  decodeCompanyWorkspaceCreateBotResult,
  isValidCompanyBotHandle,
  isValidCompanyBotHandleInput,
  isValidCompanyBotMxc,
  isValidCompanyBotMxcForHomeserver,
  normalizeCompanyBotHandleInput,
  parseCompanyBotDefinitionReadRequest,
  parseCompanyBotHandleWriteRequest,
  parseCompanyBotProfileWriteRequest,
  parseCompanyBotReconcileRequest,
  parseCompanyWorkspaceCreateBotInput,
  parseMatrixCompanyBotHandleSetInput,
  parseMatrixCompanyBotProfileUpdateInput
} from './matrix-company-bot-profile'

const here = dirname(fileURLToPath(import.meta.url))
const botProfilePackRoot = resolve(here, '../contracts/atum-company-bot-profile-v1')
const workspace112PackRoot = resolve(here, '../contracts/atum-company-workspace-v1.12')

function readJson(root: string, rel: string): unknown {
  return JSON.parse(readFileSync(resolve(root, rel), 'utf8'))
}

function readPin(root: string): string {
  return readFileSync(resolve(root, 'PINNED-SHA256'), 'utf8').trim()
}

describe('company-bot-profile/v1 frozen contract fixtures', () => {
  it('pins the exact frozen SHA-256 digest', () => {
    expect(readPin(botProfilePackRoot)).toBe('c623843a4940d195981519477677b7134a14176a0015e0ee1c1ffeed4ac66146')
  })

  it('validates every fixture listed in contracts/atum-company-bot-profile-v1/contract.json', () => {
    const contract = readJson(botProfilePackRoot, 'contract.json') as {
      fixtures: Array<{ file: string; message: string; expect: 'accept' | 'reject' }>
    }

    expect(contract.fixtures).toHaveLength(17)

    for (const entry of contract.fixtures) {
      const payload = readJson(botProfilePackRoot, entry.file)
      let decoded: unknown

      switch (entry.message) {
        case 'profile.view.response':
          decoded = decodeCompanyBotProfileView(payload)
          break
        case 'profile.write.request':
          decoded = parseCompanyBotProfileWriteRequest(payload)
          break
        case 'handle.write.request':
          decoded = parseCompanyBotHandleWriteRequest(payload)
          break
        case 'handle.write.response':
          decoded = decodeCompanyBotHandleWriteResponse(payload)
          break
        case 'handle.check.response':
          decoded = decodeCompanyBotHandleCheckResponse(payload)
          break
        case 'definition.read.request':
          decoded = parseCompanyBotDefinitionReadRequest(payload)
          break
        case 'definition.read.response':
          decoded = decodeCompanyBotDefinitionReadResponse(payload)
          break
        case 'reconcile.request':
          decoded = parseCompanyBotReconcileRequest(payload)
          break
        case 'reconcile.response':
          decoded = decodeCompanyBotReconcileResponse(payload)
          break
        case 'error.response':
          decoded = decodeCompanyBotErrorResponse(payload)
          break
        default:
          throw new Error(`Unhandled fixture message: ${entry.message}`)
      }

      if (entry.expect === 'accept') {
        expect(decoded, `${entry.file} should be accepted`).toEqual(payload)
      } else {
        expect(decoded, `${entry.file} should be rejected`).toBeNull()
      }
    }
  })

  it('never exposes owner definition on non-owner profile views', () => {
    const owner = decodeCompanyBotProfileView(readJson(botProfilePackRoot, 'fixtures/profile-view-owner.response.json'))
    const member = decodeCompanyBotProfileView(readJson(botProfilePackRoot, 'fixtures/profile-view-member.response.json'))
    const leaked = decodeCompanyBotProfileView(
      readJson(botProfilePackRoot, 'fixtures/profile-view-member-leaks-definition.reject.json')
    )

    expect(owner?.canEdit).toBe(true)
    expect(owner && owner.canEdit ? owner.definition.soul : null).toContain('Vietnamese')
    expect(member?.canEdit).toBe(false)
    expect(member && 'definition' in member).toBe(false)
    expect(leaked).toBeNull()
  })

  it('enforces mxc:// URIs on the workspace homeserver and rejects HTTPS/HTTP/data/file URLs', () => {
    expect(isValidCompanyBotMxc('mxc://atumplatform.com/EvelynPortrait01')).toBe(true)
    expect(isValidCompanyBotMxc('mxc://matrix.example.org:8448/media_123-abc')).toBe(true)
    expect(companyBotMxcServerName('mxc://atumplatform.com/EvelynPortrait01')).toBe('atumplatform.com')

    for (const bad of [
      'https://storage.example/avatar.png',
      'http://localhost/avatar.png',
      'data:image/jpeg;base64,/9j/4AAQ',
      'file:///tmp/avatar.jpg',
      'mxc://atumplatform.com/has space',
      'mxc://atumplatform.com/nested/path',
      'mxc:///missing-host',
      ''
    ]) {
      expect(isValidCompanyBotMxc(bad), bad).toBe(false)
    }

    expect(isValidCompanyBotMxcForHomeserver('mxc://atumplatform.com/EvelynPortrait01', 'atumplatform.com')).toBe(true)
    expect(isValidCompanyBotMxcForHomeserver('mxc://ATUMPLATFORM.COM/EvelynPortrait01', 'atumplatform.com')).toBe(true)
    expect(isValidCompanyBotMxcForHomeserver('mxc://other.example/EvelynPortrait01', 'atumplatform.com')).toBe(false)

    const companyId = 'd6e07954-be2e-42d0-bcda-7b9efe7e02ce'
    const requestId = '11111111-1111-4111-8111-1111111111aa'

    expect(
      parseMatrixCompanyBotProfileUpdateInput(
        {
          companyId,
          requestId,
          expectedProfileRevision: 2,
          avatarMxc: 'https://evil.example/avatar.jpg'
        },
        'atumplatform.com'
      )
    ).toBeNull()

    expect(
      parseMatrixCompanyBotProfileUpdateInput(
        {
          companyId,
          requestId,
          expectedProfileRevision: 2,
          avatarMxc: 'mxc://other.example/EvelynPortrait01'
        },
        'atumplatform.com'
      )
    ).toBeNull()

    expect(
      parseMatrixCompanyBotProfileUpdateInput(
        {
          companyId,
          requestId,
          expectedProfileRevision: 2,
          avatarMxc: null
        },
        'atumplatform.com'
      )
    ).toEqual({
      companyId,
      requestId,
      expectedProfileRevision: 2,
      avatarMxc: null
    })
  })

  it('validates @*_bot handle rules and rejects missing suffix or spoofed fields', () => {
    expect(isValidCompanyBotHandle('evelyn_bot')).toBe(true)
    expect(isValidCompanyBotHandle('a_bot')).toBe(true)
    expect(isValidCompanyBotHandle('evelyn')).toBe(false)
    expect(isValidCompanyBotHandle('Evelyn_bot')).toBe(false)

    expect(isValidCompanyBotHandleInput('@Evelyn_BOT')).toBe(true)
    expect(normalizeCompanyBotHandleInput('@Evelyn_BOT')).toBe('evelyn_bot')
    expect(normalizeCompanyBotHandleInput('evelyn')).toBeNull()

    const companyId = 'd6e07954-be2e-42d0-bcda-7b9efe7e02ce'
    const requestId = '11111111-1111-4111-8111-1111111111aa'

    expect(parseMatrixCompanyBotHandleSetInput({ companyId, requestId, handle: '@evelyn_bot' })).toEqual({
      companyId,
      requestId,
      handle: '@evelyn_bot'
    })
    expect(parseMatrixCompanyBotHandleSetInput({ companyId, requestId, handle: 'evelyn' })).toBeNull()
    expect(
      parseMatrixCompanyBotHandleSetInput({ companyId, requestId, handle: '@evelyn_bot', actor: requestId })
    ).toBeNull()
  })
})

describe('company-workspace/v1.12 frozen contract fixtures', () => {
  it('pins the exact frozen SHA-256 digest', () => {
    expect(readPin(workspace112PackRoot)).toBe('e97510afccb147fb837c6452a2d22533f2f677e34f9b2f9bb52d3601e4f6480a')
  })

  it('validates every bot create input/result fixture in contracts/atum-company-workspace-v1.12', () => {
    const withBotReq = readJson(workspace112PackRoot, 'fixtures/create-with-bot.request.json') as { bot: unknown }
    const badHandleReq = readJson(workspace112PackRoot, 'fixtures/create-bad-handle.reject.json') as { bot: unknown }
    const httpsAvatarReq = readJson(workspace112PackRoot, 'fixtures/create-https-avatar.reject.json') as { bot: unknown }

    expect(parseCompanyWorkspaceCreateBotInput(withBotReq.bot)).toEqual(withBotReq.bot)
    expect(parseCompanyWorkspaceCreateBotInput(badHandleReq.bot)).toBeNull()
    expect(parseCompanyWorkspaceCreateBotInput(httpsAvatarReq.bot)).toBeNull()

    const withBotRes = readJson(workspace112PackRoot, 'fixtures/create-with-bot.response.json') as { bot: unknown }
    const defaultBotRes = readJson(workspace112PackRoot, 'fixtures/create-default-bot.response.json') as { bot: unknown }
    const handleUnavailableRes = readJson(workspace112PackRoot, 'fixtures/create-handle-unavailable.response.json') as {
      bot: unknown
    }
    const invalidStatusRes = readJson(workspace112PackRoot, 'fixtures/create-invalid-handle-status.reject.json') as {
      bot: unknown
    }

    expect(decodeCompanyWorkspaceCreateBotResult(withBotRes.bot)).toEqual(withBotRes.bot)
    expect(decodeCompanyWorkspaceCreateBotResult(defaultBotRes.bot)).toEqual(defaultBotRes.bot)
    expect(decodeCompanyWorkspaceCreateBotResult(handleUnavailableRes.bot)).toEqual({
      displayName: 'Evelyn',
      isNamed: true,
      handle: null,
      handleStatus: 'unavailable',
      avatarMxc: null,
      profileRevision: 1
    })
    expect(decodeCompanyWorkspaceCreateBotResult(invalidStatusRes.bot)).toBeNull()
  })
})

describe('company bot preset descriptors and deterministic default index', () => {
  it('exposes exactly 8 ordered presets and deterministic companyId -> preset golden vectors', () => {
    expect(COMPANY_BOT_PRESET_DESCRIPTORS).toHaveLength(COMPANY_BOT_PRESET_COUNT)
    expect(COMPANY_BOT_PRESET_IDS).toHaveLength(COMPANY_BOT_PRESET_COUNT)

    COMPANY_BOT_PRESET_DESCRIPTORS.forEach((entry, idx) => {
      expect(entry.index).toBe(idx)
      expect(isCompanyBotPresetId(entry.id)).toBe(true)
      expect(entry.width).toBe(512)
      expect(entry.height).toBe(512)
      expect(entry.mimeType).toBe('image/jpeg')
    })

    expect(isCompanyBotPresetId('preset-99-unknown')).toBe(false)
    expect(isCompanyBotPresetId('../etc/passwd')).toBe(false)

    // Golden vectors: parseInt(companyId[0..8], 16) % 8
    expect(defaultCompanyBotPresetIndex('00000000-0000-4000-8000-0000000000aa')).toBe(0)
    expect(defaultCompanyBotPresetIndex('00000001-0000-4000-8000-0000000000aa')).toBe(1)
    expect(defaultCompanyBotPresetIndex('00000007-0000-4000-8000-0000000000aa')).toBe(7)
    expect(defaultCompanyBotPresetIndex('00000008-0000-4000-8000-0000000000aa')).toBe(0)
    // 0xd6e07954 = 3605035348; 3605035348 % 8 = 4 (Claire)
    expect(defaultCompanyBotPresetIndex('d6e07954-be2e-42d0-bcda-7b9efe7e02ce')).toBe(4)
    expect(defaultCompanyBotPreset('d6e07954-be2e-42d0-bcda-7b9efe7e02ce').id).toBe('preset-05-claire')
    expect(defaultCompanyBotPresetIndex('not-a-uuid')).toBe(0)
  })
})
