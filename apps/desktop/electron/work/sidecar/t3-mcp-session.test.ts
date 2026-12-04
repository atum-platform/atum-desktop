import { expect, it, vi } from 'vitest'

import { issueT3McpSession } from './t3-mcp-session'

it('preserves AbortError when aborted while streaming a pre-token JSON body', async () => {
  const controller = new AbortController()
  const calls: string[] = []
  let registerSignal: AbortSignal | undefined
  let readingJson!: () => void
  const jsonStarted = new Promise<void>(resolve => { readingJson = resolve })

  const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input)
    calls.push(url)
    registerSignal = init?.signal ?? undefined

    return {
      ok: true,
      json: () => {
        readingJson()

        return new Promise((_resolve, reject) => {
          registerSignal?.addEventListener('abort', () => reject(new TypeError('body stream interrupted')), { once: true })
        })
      }
    } as unknown as Response
  })

  const issuing = issueT3McpSession({
    origin: 'http://127.0.0.1:4321',
    registrationEndpoint: 'https://mac.example.test/oauth/mcp/register',
    ownerFetch: vi.fn<typeof fetch>(),
    name: 'Atum Work',
    access: 'full-access',
    fetch: mockFetch,
    signal: controller.signal
  })

  await jsonStarted
  controller.abort()

  await expect(issuing).rejects.toMatchObject({ name: 'AbortError' })
  expect(calls).toEqual(['https://mac.example.test/oauth/mcp/register'])
  expect(calls.some(url => url.endsWith('/oauth/mcp/token'))).toBe(false)
})
