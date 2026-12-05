import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import type { MatrixAliasBridge } from '../../shared/matrix-aliases'
import type { MatrixPeopleSearchResponse } from '../../shared/matrix-people-search'

import { PersonSearch } from './person-search'
import { rosterCreateCopy } from './roster-create-copy'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  Reflect.deleteProperty(window, 'atumMatrix')
})

const en = rosterCreateCopy('en')
const vi_ = rosterCreateCopy('vi')

const snapshotOf = (extra: Partial<MatrixSnapshot> = {}) =>
  ({ identity: { userId: '@me:test', deviceId: 'DEVICE' }, rooms: [], agents: [], ...extra }) as unknown as MatrixSnapshot

function installDirectory(...answers: Array<MatrixPeopleSearchResponse | Error>) {
  const queue = [...answers]

  const search = vi.fn(async () => {
    const answer = queue.length > 1 ? queue.shift()! : queue[0]!

    if (answer instanceof Error) {
      throw answer
    }

    return answer
  })

  window.atumMatrix = { people: { search, privacy: vi.fn(), setPrivacy: vi.fn() } } as unknown as MatrixUiBridge

  return search
}

function renderSearch({
  aliases,
  children,
  locale = 'en',
  snapshot = snapshotOf()
}: {
  aliases?: MatrixAliasBridge
  children?: React.ReactNode
  locale?: 'en' | 'vi'
  snapshot?: MatrixSnapshot
} = {}) {
  function Harness({ snapshot }: { snapshot: MatrixSnapshot }) {
    const [query, setQuery] = useState('')

    return (
      <PersonSearch
        bridge={aliases}
        label="Find people"
        offer={() => ({ label: 'Message', onSelect: () => {} })}
        onQueryChange={setQuery}
        placeholder="Find people"
        query={query}
        snapshot={snapshot}
      >
        {children}
      </PersonSearch>
    )
  }

  const view = render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <Harness snapshot={snapshot} />
    </I18nProvider>
  )

  const rerenderWith = (next: MatrixSnapshot) =>
    view.rerender(
      <I18nProvider configClient={null} initialLocale={locale}>
        <Harness snapshot={next} />
      </I18nProvider>
    )

  return { ...view, rerenderWith }
}

async function type(value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Find people' }), { target: { value } })
  await act(async () => { await vi.advanceTimersByTimeAsync(250) })
}

describe('shared people search', () => {
  it('waits for two characters, debounces, and shows native directory people', async () => {
    vi.useFakeTimers()

    const search = vi.fn(async () => ({ ok: true as const, value: {
      limited: false, results: [{ userId: '@nguyen:test', name: 'Nguyễn' }]
    } }))

    window.atumMatrix = { people: { search, privacy: vi.fn(), setPrivacy: vi.fn() } } as unknown as MatrixUiBridge
    const snapshot = { identity: { userId: '@me:test', deviceId: 'DEVICE' }, rooms: [], agents: [] } as unknown as MatrixSnapshot

    function Harness() {
      const [query, setQuery] = useState('')

      return <PersonSearch label="Find people" offer={() => ({ note: 'Available' })}
        onQueryChange={setQuery} placeholder="Find people" query={query} snapshot={snapshot} />
    }

    render(<I18nProvider configClient={null} initialLocale="en"><Harness /></I18nProvider>)
    const field = screen.getByRole('textbox', { name: 'Find people' })
    fireEvent.change(field, { target: { value: 'n' } })
    await act(async () => { vi.advanceTimersByTime(300) })
    expect(search).not.toHaveBeenCalled()
    fireEvent.change(field, { target: { value: 'nguyen' } })
    await act(async () => { vi.advanceTimersByTime(249) })
    expect(search).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(search).toHaveBeenCalledWith({ query: 'nguyen', limit: 20 })
    expect(screen.getByText('Nguyễn')).toBeTruthy()
  })
})

describe('a directory search that fails', () => {
  it.each([
    ['refused as unavailable', { ok: false as const, error: 'unavailable' as const }],
    ['rejected by the bridge', new Error('bridge gone')]
  ])('says so when %s, keeps the known people, and recovers on Try again', async (_, failure) => {
    vi.useFakeTimers()
    const search = installDirectory(failure, { ok: true, value: { limited: false, results: [{ userId: '@nguyen:test', name: 'Nguyễn' }] } })
    renderSearch({ children: <p>Known Linh</p> })

    await type('nguyen')

    const notice = screen.getByText(en.searchFailed)
    expect(notice.closest('[data-tone]')?.getAttribute('data-tone')).toBe('failure')
    expect(screen.getByText('Known Linh')).toBeTruthy()
    expect(screen.getByRole('button', { name: en.find })).toBeTruthy()
    expect(screen.queryByText('Nguyễn')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: en.retrySearch }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    expect(search).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Nguyễn')).toBeTruthy()
    expect(screen.queryByText(en.searchFailed)).toBeNull()
    expect(screen.queryByRole('button', { name: en.retrySearch })).toBeNull()
  })

  it('reads a rate limit as a notice with when to try again', async () => {
    vi.useFakeTimers()
    installDirectory({ ok: false, error: 'limit', retryAfterSeconds: 30 })
    renderSearch()

    await type('nguyen')

    const notice = screen.getByText(en.rateLimited(30))
    expect(notice.closest('[data-tone]')?.getAttribute('data-tone')).toBe('notice')
    expect(screen.getByRole('button', { name: en.retrySearch })).toBeTruthy()
  })

  it('reads a rate limit with no wait as "in a moment"', async () => {
    vi.useFakeTimers()
    installDirectory({ ok: false, error: 'limit' })
    renderSearch()

    await type('nguyen')

    expect(screen.getByText(en.rateLimitedSoon)).toBeTruthy()
  })

  it('asks to sign in again when the session ended', async () => {
    vi.useFakeTimers()
    installDirectory({ ok: false, error: 'authentication' })
    renderSearch()

    await type('nguyen')

    expect(screen.getByText(en.signedOut)).toBeTruthy()
  })

  it('speaks Vietnamese', async () => {
    vi.useFakeTimers()
    installDirectory({ ok: false, error: 'unavailable' })
    renderSearch({ locale: 'vi' })

    await type('nguyen')

    expect(screen.getByText(vi_.searchFailed)).toBeTruthy()
    expect(screen.getByRole('button', { name: vi_.retrySearch })).toBeTruthy()
  })
})

describe('Find and the directory, side by side', () => {
  const aliases = (): MatrixAliasBridge => ({
    pending: vi.fn(),
    request: vi.fn(async () => ({
      ok: true as const,
      value: { kind: 'lookup' as const, handle: 'lan', state: 'assigned' as const, principalKind: 'human' as const, matrixUser: '@lan:test' }
    }))
  })

  it('drops a Find that lands after the query changed, and can Find that text again', async () => {
    vi.useFakeTimers()
    installDirectory({ ok: true, value: { limited: false, results: [] } })

    const answers: Array<(value: unknown) => void> = []
    const bridge = { pending: vi.fn(), request: vi.fn(() => new Promise(resolve => answers.push(resolve))) } as unknown as MatrixAliasBridge

    const lan = {
      ok: true as const,
      value: { kind: 'lookup' as const, handle: 'lan', state: 'assigned' as const, principalKind: 'human' as const, matrixUser: '@lan:test' }
    }

    renderSearch({ aliases: bridge })

    await type('@lan')
    fireEvent.click(screen.getByRole('button', { name: en.find }))
    await type('mai')
    await act(async () => { answers[0]!(lan); await vi.advanceTimersByTimeAsync(0) })

    expect(screen.queryByText('@lan')).toBeNull()

    await type('@lan')
    expect(screen.queryByText(en.searching)).toBeNull()
    expect(screen.queryByText('@lan')).toBeNull()

    const find = screen.getByRole('button', { name: en.find })

    expect(find).toHaveProperty('disabled', false)
    fireEvent.click(find)
    await act(async () => { answers[1]!(lan); await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('@lan')).toBeTruthy()
  })

  it('drops a Find whose text was changed and typed again before it landed', async () => {
    vi.useFakeTimers()
    installDirectory({ ok: true, value: { limited: false, results: [] } })

    const answers: Array<(value: unknown) => void> = []
    const bridge = { pending: vi.fn(), request: vi.fn(() => new Promise(resolve => answers.push(resolve))) } as unknown as MatrixAliasBridge

    const lan = {
      ok: true as const,
      value: { kind: 'lookup' as const, handle: 'lan', state: 'assigned' as const, principalKind: 'human' as const, matrixUser: '@lan:test' }
    }

    renderSearch({ aliases: bridge })

    await type('@lan')
    fireEvent.click(screen.getByRole('button', { name: en.find }))
    await type('mai')
    await type('@lan')

    expect(screen.getByRole('button', { name: en.find })).toHaveProperty('disabled', false)
    expect(screen.queryByText(en.searching)).toBeNull()

    await act(async () => { answers[0]!(lan); await vi.advanceTimersByTimeAsync(0) })

    expect(screen.queryByText('@lan')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Message' })).toBeNull()
  })

  it('drops an exact-email Find whose text was changed and typed again before it landed', async () => {
    vi.useFakeTimers()

    const answers: Array<(value: MatrixPeopleSearchResponse) => void> = []
    const search = vi.fn(() => new Promise<MatrixPeopleSearchResponse>(resolve => answers.push(resolve)))

    window.atumMatrix = { people: { search, privacy: vi.fn(), setPrivacy: vi.fn() } } as unknown as MatrixUiBridge
    renderSearch({ aliases: aliases() })

    const box = screen.getByRole('textbox', { name: 'Find people' })

    fireEvent.change(box, { target: { value: 'hello@example.com' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(400) })
    expect(search).toHaveBeenCalledWith({ query: 'hello@example.com', limit: 1 })

    fireEvent.change(box, { target: { value: 'mai' } })
    fireEvent.change(box, { target: { value: 'hello@example.com' } })
    // Inside the new debounce window, the first lookup answers late.
    await act(async () => {
      answers[0]!({ ok: true, value: { limited: false, results: [{ userId: '@lan:test', name: 'Lan' }] } })
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(screen.queryByText('Lan')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Message' })).toBeNull()
  })

  it('keeps an explicit Find answer through a snapshot update, without asking the directory again', async () => {
    vi.useFakeTimers()
    const search = installDirectory({ ok: true, value: { limited: false, results: [] } })
    const bridge = aliases()
    const { rerenderWith } = renderSearch({ aliases: bridge })

    await type('@lan')
    expect(search).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: en.find }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(bridge.request).toHaveBeenCalledExactlyOnceWith({ action: 'lookup', handle: 'lan' })
    expect(document.querySelector('[data-matrix-person-found]')?.textContent).toContain('@lan')

    rerenderWith(snapshotOf({ rooms: [] }))
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })

    expect(document.querySelector('[data-matrix-person-found]')?.textContent).toContain('@lan')
    expect(search).toHaveBeenCalledTimes(1)
  })

  it('keeps an explicit Find answer beside a directory failure', async () => {
    vi.useFakeTimers()
    installDirectory({ ok: false, error: 'unavailable' })
    const bridge = aliases()
    renderSearch({ aliases: bridge })

    await type('@lan')
    fireEvent.click(screen.getByRole('button', { name: en.find }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    expect(document.querySelector('[data-matrix-person-found]')?.textContent).toContain('@lan')
    expect(screen.getByText(en.searchFailed)).toBeTruthy()
  })

  it('keeps the directory countdown and Retry when Find also fails', async () => {
    vi.useFakeTimers()
    const search = installDirectory(
      { ok: false, error: 'limit', retryAfterSeconds: 30 },
      { ok: true, value: { limited: false, results: [{ userId: '@lan-name:test', name: 'Lan Name' }] } }
    )
    const bridge = { request: vi.fn(async () => ({ ok: false as const, error: 'unavailable' as const })) } as unknown as MatrixAliasBridge
    renderSearch({ aliases: bridge })

    await type('@lan')
    fireEvent.click(screen.getByRole('button', { name: en.find }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    // Find's own failure, scoped to Find.
    expect(document.querySelector('[data-matrix-person-find-failed="unavailable"]')?.textContent).toBe(en.searchFailed)
    // The directory's countdown and Retry stay, apart from Find's.
    const notice = document.querySelector('[data-matrix-people-directory-failed="limit"]')
    expect(notice?.textContent).toContain(en.rateLimited(30))
    fireEvent.click(screen.getByRole('button', { name: en.retrySearch }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    expect(search).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Lan Name')).toBeTruthy()
    expect(document.querySelector('[data-matrix-people-directory-failed]')).toBeNull()
    expect(document.querySelector('[data-matrix-person-find-failed]')).toBeTruthy()
  })

  it('counts the directory and Find rate limits down to their deadlines, then keeps Retry', async () => {
    vi.useFakeTimers()
    const search = installDirectory(
      { ok: false, error: 'limit', retryAfterSeconds: 30 },
      { ok: true, value: { limited: false, results: [{ userId: '@lan-name:test', name: 'Lan Name' }] } }
    )
    const bridge = {
      request: vi.fn(async () => ({ ok: false as const, error: 'limit' as const, retryAfterSeconds: 30 }))
    } as unknown as MatrixAliasBridge
    const { unmount } = renderSearch({ aliases: bridge })
    const directoryText = () => document.querySelector('[data-matrix-people-directory-failed="limit"] [role="status"]')?.textContent
    const findText = () => document.querySelector('[data-matrix-person-find-failed="limit"]')?.textContent

    await type('@lan')
    fireEvent.click(screen.getByRole('button', { name: en.find }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(directoryText()).toBe(en.rateLimited(30))
    expect(findText()).toBe(en.rateLimited(30))

    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(directoryText()).toBe(en.rateLimited(20))
    expect(findText()).toBe(en.rateLimited(20))

    await act(async () => { await vi.advanceTimersByTimeAsync(21_000) })
    expect(directoryText()).toBe(en.rateLimitOver)
    expect(findText()).toBe(en.rateLimitOver)
    expect(vi.getTimerCount()).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: en.retrySearch }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(search).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Lan Name')).toBeTruthy()
    unmount()
  })

  it('counts an exact-email Find rate limit down from the server delay, then says search is open', async () => {
    vi.useFakeTimers()
    const search = installDirectory({ ok: false, error: 'limit', retryAfterSeconds: 30 })
    const { unmount } = renderSearch({ aliases: aliases() })
    const findText = () => document.querySelector('[data-matrix-person-find-failed="limit"]')?.textContent

    fireEvent.change(screen.getByRole('textbox', { name: 'Find people' }), { target: { value: 'hello@example.com' } })
    // The email lookup runs by itself once typing settles (400 ms).
    await act(async () => { await vi.advanceTimersByTimeAsync(400) })
    expect(search).toHaveBeenCalledWith({ query: 'hello@example.com', limit: 1 })
    expect(findText()).toBe(en.rateLimited(30))

    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(findText()).toBe(en.rateLimited(20))

    await act(async () => { await vi.advanceTimersByTimeAsync(21_000) })
    expect(findText()).toBe(en.rateLimitOver)
    expect(vi.getTimerCount()).toBe(0)
    unmount()
  })

  it('restarts the countdown when a retry is rate limited again', async () => {
    vi.useFakeTimers()
    installDirectory({ ok: false, error: 'limit', retryAfterSeconds: 30 })
    renderSearch()
    const directoryText = () => document.querySelector('[data-matrix-people-directory-failed="limit"] [role="status"]')?.textContent

    await type('nguyen')
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
    expect(directoryText()).toBe(en.rateLimited(15))

    fireEvent.click(screen.getByRole('button', { name: en.retrySearch }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(directoryText()).toBe(en.rateLimited(30))
  })

  it('re-filters directory people when the snapshot learns someone, without a second request', async () => {
    vi.useFakeTimers()
    const search = installDirectory({ ok: true, value: { limited: false, results: [{ userId: '@nguyen:test', name: 'Nguyễn' }] } })
    const { rerenderWith } = renderSearch()

    await type('nguyen')
    expect(screen.getByText('Nguyễn')).toBeTruthy()

    rerenderWith(snapshotOf({
      rooms: [{
        id: '!dm:test',
        name: 'Nguyễn DM',
        membership: 'join',
        encrypted: true,
        direct: true,
        lastActiveAt: 1,
        participants: [{ userId: '@me:test', membership: 'join' }, { userId: '@nguyen:test', membership: 'join' }]
      }]
    } as Partial<MatrixSnapshot>))
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })

    expect(document.querySelector('[data-matrix-person-directory]')).toBeNull()
    expect(search).toHaveBeenCalledTimes(1)
  })
})
