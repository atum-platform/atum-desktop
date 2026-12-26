import { expect, it } from 'vitest'

import { parseAccountPreferences } from './atum-account-preferences'

it('checks the original assistant keys before projecting pet preferences', () => {
  const entry = { pet: { ref: null, enabled: false, scale: 1 } }
  const snapshot = { schema_version: 1, assistants: { '00000000-0000-4000-8000-af16785cab34': entry } }
  expect(parseAccountPreferences(snapshot)).toEqual(snapshot)
  expect(() => parseAccountPreferences({ ...snapshot, assistants: { ['__proto__']: entry } }))
    .toThrow('invalid_account_preferences')
})
