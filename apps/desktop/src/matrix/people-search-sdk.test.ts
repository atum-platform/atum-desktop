import { MatrixError } from 'matrix-js-sdk'
import { describe, expect, it, vi } from 'vitest'

import { MATRIX_PEOPLE_DISCOVERY_ACCOUNT_DATA } from '../../shared/matrix-people-search'

import { readPeoplePrivacy, searchMatrixPeople, writePeoplePrivacy } from './people-search-sdk'

describe('native Synapse people search', () => {
  it('uses the native directory, deduplicates identities and supports an exact target fence', async () => {
    const searchUserDirectory = vi.fn(async () => ({ limited: true, results: [
      { user_id: '@nguyen:test', display_name: 'Nguyễn' },
      { user_id: '@nguyen:test', display_name: 'Duplicate' },
      { user_id: '@linh:test', display_name: 'Linh' }
    ] }))
    const client = { searchUserDirectory } as never
    await expect(searchMatrixPeople(client, { kind: 'peopleSearch', query: 'nguyen', limit: 20 }))
      .resolves.toEqual({ limited: true, results: [
        { userId: '@nguyen:test', name: 'Nguyễn' }, { userId: '@linh:test', name: 'Linh' }
      ] })
    await expect(searchMatrixPeople(client, { kind: 'peopleSearch', query: '@nguyen:test', limit: 20,
      exactUserId: '@nguyen:test' })).resolves.toEqual({ limited: true,
      results: [{ userId: '@nguyen:test', name: 'Nguyễn' }] })
  })

  it('defaults discovery on and persists an explicit switch value', async () => {
    // Methods that need their receiver, like the real MatrixClient: a detached call throws.
    const receiver: { getAccountDataFromServer?: unknown; setAccountDataRaw?: unknown } = {}
    const getAccountDataFromServer = vi.fn(async function (this: unknown): Promise<Record<string, unknown> | null> {
      if (this !== receiver) {throw new TypeError('detached getAccountDataFromServer')}
      return null
    })
    const setAccountDataRaw = vi.fn(async function (this: unknown) {
      if (this !== receiver) {throw new TypeError('detached setAccountDataRaw')}
      return {}
    })
    receiver.getAccountDataFromServer = getAccountDataFromServer
    receiver.setAccountDataRaw = setAccountDataRaw
    const client = receiver as never
    await expect(readPeoplePrivacy(client)).resolves.toBe(true)
    getAccountDataFromServer.mockResolvedValueOnce({ enabled: false })
    await expect(readPeoplePrivacy(client)).resolves.toBe(false)
    await expect(writePeoplePrivacy(client, false)).resolves.toBe(false)
    expect(setAccountDataRaw).toHaveBeenCalledWith(MATRIX_PEOPLE_DISCOVERY_ACCOUNT_DATA, { enabled: false })
  })

  it.each([
    [new MatrixError({ errcode: 'M_LIMIT_EXCEEDED', error: 'slow down', retry_after_ms: 30_000 }, 429),
      'matrix_people_search_limit:retry_after_ms=30000'],
    // The Retry-After header wins over the body, as the SDK reads it.
    [new MatrixError({ errcode: 'M_LIMIT_EXCEEDED', error: 'slow down' }, 429, undefined, undefined,
      new Headers({ 'Retry-After': '12' })), 'matrix_people_search_limit:retry_after_ms=12000'],
    [new MatrixError({ errcode: 'M_LIMIT_EXCEEDED', error: 'slow down' }, 429), 'matrix_people_search_limit'],
    [new MatrixError({ errcode: 'M_LIMIT_EXCEEDED', error: 'slow down', retry_after_ms: 99_999_999 }, 429),
      'matrix_people_search_limit:retry_after_ms=3600000'],
    [new MatrixError({ errcode: 'M_UNKNOWN_TOKEN', error: 'expired' }, 401), 'matrix_people_search_authentication'],
    [new MatrixError({ errcode: 'M_MISSING_TOKEN', error: 'missing' }, 401), 'matrix_people_search_authentication'],
    [new TypeError('fetch failed'), 'matrix_people_search_unavailable']
  ])('classifies a native directory failure into a closed code (%#)', async (failure, code) => {
    const client = { searchUserDirectory: vi.fn(async () => { throw failure }) } as never
    await expect(searchMatrixPeople(client, { kind: 'peopleSearch', query: 'lan', limit: 20 })).rejects.toThrow(
      new Error(code)
    )
  })
})
