import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  matrixCompanyRoute,
  parseMatrixCompanyRequest,
  parseMatrixCompanyResponse,
  requestMatrixCompany
} from './company'

const here = dirname(fileURLToPath(import.meta.url))
const fixturesRoot = resolve(here, '../../contracts/atum-company-workspace-v1.12/fixtures')

function readFixture(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(resolve(fixturesRoot, file), 'utf8')) as Record<string, unknown>
}

const grant = {
  issuer: 'https://id.test/',
  subject: 'owner',
  accessToken: 'native-only',
  refreshToken: 'native-refresh'
}

afterEach(() => vi.unstubAllGlobals())

describe('company-workspace v1.12 additive create-with-bot contract', () => {
  it('parses valid create requests with and without optional bot, and rejects bad handle or HTTPS avatar', () => {
    const withBot = readFixture('create-with-bot.request.json')
    const withoutBot = readFixture('create-without-bot.request.json')
    const badHandle = readFixture('create-bad-handle.reject.json')
    const httpsAvatar = readFixture('create-https-avatar.reject.json')

    expect(parseMatrixCompanyRequest({ action: 'create', ...withBot })).toEqual({
      action: 'create',
      ...withBot
    })
    expect(parseMatrixCompanyRequest({ action: 'create', ...withoutBot })).toEqual({
      action: 'create',
      ...withoutBot
    })
    expect(() => parseMatrixCompanyRequest({ action: 'create', ...badHandle })).toThrow('matrix_company_invalid')
    expect(() => parseMatrixCompanyRequest({ action: 'create', ...httpsAvatar })).toThrow('matrix_company_invalid')
    expect(() => parseMatrixCompanyRequest({ action: 'create', ...withBot }, 'elsewhere.example')).toThrow('matrix_company_invalid')
  })

  it('emits Atum-Company-Wire: 1.12 ONLY on POST /companies with bot, keeping 1.1 when bot is omitted or on non-create routes', () => {
    const withBot = parseMatrixCompanyRequest({ action: 'create', ...readFixture('create-with-bot.request.json') })
    const withoutBot = parseMatrixCompanyRequest({ action: 'create', ...readFixture('create-without-bot.request.json') })
    const read = parseMatrixCompanyRequest({
      action: 'read',
      companyId: 'd6e07954-be2e-42d0-bcda-7b9efe7e02ce'
    })
    const list = parseMatrixCompanyRequest({ action: 'list' })

    expect(matrixCompanyRoute(withBot)).toMatchObject({
      method: 'POST',
      path: '/companies',
      wire: '1.12'
    })
    expect(matrixCompanyRoute(withoutBot)).toMatchObject({
      method: 'POST',
      path: '/companies',
      wire: '1.1'
    })
    expect(matrixCompanyRoute(read).wire).toBe('1.1')
    expect(matrixCompanyRoute(list).wire).toBe('1.1')
  })

  it('parses create-with-bot, create-default-bot, and non-fatal handleStatus: unavailable responses cleanly, rejecting invalid handleStatus', () => {
    const withBotReq = parseMatrixCompanyRequest({ action: 'create', ...readFixture('create-with-bot.request.json') })
    const withBotRes = readFixture('create-with-bot.response.json')
    const defaultBotRes = readFixture('create-default-bot.response.json')
    const unavailableRes = readFixture('create-handle-unavailable.response.json')
    const invalidStatusRes = readFixture('create-invalid-handle-status.reject.json')

    expect(parseMatrixCompanyResponse(withBotRes, withBotReq)).toEqual(withBotRes)
    const legacy = parseMatrixCompanyRequest({ action: 'create', ...readFixture('create-without-bot.request.json') })
    expect(() => parseMatrixCompanyResponse(withBotRes, legacy)).toThrow('matrix_company_invalid')
    const { bot: _bot, ...withoutBot } = withBotRes
    expect(() => parseMatrixCompanyResponse(withoutBot, withBotReq)).toThrow('matrix_company_invalid')
    expect(parseMatrixCompanyResponse(defaultBotRes, withBotReq)).toEqual(defaultBotRes)

    const parsedUnavailable = parseMatrixCompanyResponse(unavailableRes, withBotReq)

    expect(parsedUnavailable).toEqual(unavailableRes)
    expect('bot' in parsedUnavailable && parsedUnavailable.bot.handle).toBeNull()
    expect('bot' in parsedUnavailable && parsedUnavailable.bot.handleStatus).toBe('unavailable')

    expect(() => parseMatrixCompanyResponse(invalidStatusRes, withBotReq)).toThrow('matrix_company_invalid')

    // Non-create read route must never accept the additive create-only `bot` field
    expect(() =>
      parseMatrixCompanyResponse(withBotRes, {
        action: 'read',
        companyId: 'd6e07954-be2e-42d0-bcda-7b9efe7e02ce'
      })
    ).toThrow('matrix_company_invalid')
  })

  it('sends Atum-Company-Wire: 1.12 over fetch when creating with bot and returns parsed non-fatal collision result', async () => {
    const reqFixture = readFixture('create-with-bot.request.json')
    const resFixture = readFixture('create-handle-unavailable.response.json')

    const fetcher = vi.fn<typeof globalThis.fetch>(async () =>
      new Response(JSON.stringify(resFixture), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    )
    vi.stubGlobal('fetch', fetcher)

    const input = parseMatrixCompanyRequest({ action: 'create', ...reqFixture })
    const result = await requestMatrixCompany('https://api.test/api/matrix/v1', grant, input, AbortSignal.timeout(2_000))

    expect(result).toEqual(resFixture)
    expect(fetcher).toHaveBeenCalledWith(
      'https://api.test/api/matrix/v1/companies',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer native-only',
          'Atum-Company-Wire': '1.12',
          'Content-Type': 'application/json'
        }),
        body: JSON.stringify(reqFixture)
      })
    )
  })
})
