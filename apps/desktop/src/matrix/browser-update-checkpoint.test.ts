import { expect, it } from 'vitest'

import { saveBrowserUpdate, takeBrowserUpdate } from './browser-update-checkpoint'

it('reopens the selected public page once for the same owner and room', async () => {
  const scope = '@owner:test\u0000device\u0000!room:test'
  const record = { urls: ['https://example.com/docs', 'https://example.org/'], selected: 1, open: true }
  saveBrowserUpdate(localStorage, scope, record)
  await expect(takeBrowserUpdate(localStorage, scope + 'changed')).resolves.toBeUndefined()
  await expect(takeBrowserUpdate(localStorage, scope)).resolves.toEqual(record)
  await expect(takeBrowserUpdate(localStorage, scope)).resolves.toBeUndefined()
})

it('leaves a cancelled restore for the active mount and consumes it exactly once', async () => {
  const record = { urls: ['https://example.org/'], selected: 0, open: true }
  saveBrowserUpdate(localStorage, 'scope', record)
  const first = new AbortController()
  const pending = takeBrowserUpdate(localStorage, 'scope', first.signal)
  first.abort()
  const active = takeBrowserUpdate(localStorage, 'scope')
  await expect(pending).resolves.toBeUndefined()
  await expect(active).resolves.toEqual(record)
  await expect(takeBrowserUpdate(localStorage, 'scope')).resolves.toBeUndefined()
})

it.each(['http://example.com/', 'https://localhost/', 'https://example.com/?query=secret', 'https://example.com/#token=value'])(
  'does not reopen an unsafe stored destination (%s)', async url => {
    saveBrowserUpdate(localStorage, 'scope', { urls: [url], selected: 0, open: true })
    await expect(takeBrowserUpdate(localStorage, 'scope')).resolves.toBeUndefined()
  }
)
