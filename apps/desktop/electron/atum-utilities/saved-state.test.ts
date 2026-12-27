import { expect, it } from 'vitest'

import { decodeUtilities } from './saved-state'

it('discards retired iCloud fields without blocking another service’s legacy migration', () => {
  const google = { refreshToken: 'fixture', label: 'mail', clientId: 'fixture', scopes: ['email'] }
  const { value, migrated } = decodeUtilities(JSON.stringify({
    email: { provider: 'google', google, state: 'connected' },
    calendar: { provider: 'icloud', state: 'disconnected', google: null }
  }))
  expect(migrated).toBe(true)
  expect(value.accounts[0]?.credentials['email-calendar']).toEqual(google)
  expect(value.sources.map(source => source.kind)).toEqual(['email'])
  expect(decodeUtilities(JSON.stringify(value)).value).toEqual(value)
})
