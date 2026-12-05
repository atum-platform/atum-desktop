import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import type { MatrixPeopleSearchResponse } from '../../shared/matrix-people-search'

import { GroupPicker, useGroupPickerDraft } from './group-picker'
import { groupPickerCopy } from './group-picker-copy'
import { rosterCreateCopy } from './roster-create-copy'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  Reflect.deleteProperty(window, 'atumMatrix')
})

const en = rosterCreateCopy('en')
const picker = groupPickerCopy('en')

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

function renderPicker(snapshot = snapshotOf(), locale: 'en' | 'vi' = 'en') {
  function Harness({ snapshot }: { snapshot: MatrixSnapshot }) {
    const draft = useGroupPickerDraft()

    return (
      <GroupPicker
        candidates={[]}
        filter={draft.filter}
        found={draft.found}
        onFilterChange={draft.setFilter}
        onFound={draft.addFound}
        onQueryChange={draft.setQuery}
        onToggle={draft.toggle}
        query={draft.query}
        selected={draft.selected}
        snapshot={snapshot}
      />
    )
  }

  const view = render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <Harness snapshot={snapshot} />
    </I18nProvider>
  )

  return {
    ...view,
    rerenderWith: (next: MatrixSnapshot) =>
      view.rerender(
        <I18nProvider configClient={null} initialLocale={locale}>
          <Harness snapshot={next} />
        </I18nProvider>
      )
  }
}

async function type(value: string, label = picker.search) {
  fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } })
  await act(async () => { await vi.advanceTimersByTimeAsync(250) })
}

describe('the group picker’s directory search', () => {
  it('lists the people the directory found', async () => {
    vi.useFakeTimers()
    installDirectory({ ok: true, value: { limited: false, results: [{ userId: '@nguyen:test', name: 'Nguyễn' }] } })
    renderPicker()

    await type('nguyen')

    expect(screen.getByText('Nguyễn')).toBeTruthy()
    expect(screen.queryByText(picker.noMatches)).toBeNull()
  })

  it('says a failed search plainly, never "No matches", and recovers on Try again', async () => {
    vi.useFakeTimers()

    const search = installDirectory(new Error('bridge gone'), {
      ok: true,
      value: { limited: false, results: [{ userId: '@nguyen:test', name: 'Nguyễn' }] }
    })

    renderPicker()

    await type('nguyen')

    expect(screen.getByText(en.searchFailed)).toBeTruthy()
    expect(screen.queryByText(picker.noMatches)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: en.retrySearch }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    expect(search).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Nguyễn')).toBeTruthy()
    expect(screen.queryByText(en.searchFailed)).toBeNull()
  })

  it.each([
    [{ ok: false as const, error: 'limit' as const, retryAfterSeconds: 30 }, en.rateLimited(30)],
    [{ ok: false as const, error: 'authentication' as const }, en.signedOut],
    [{ ok: false as const, error: 'unavailable' as const }, en.searchFailed]
  ])('reads each refusal in its own words (%#)', async (answer, said) => {
    vi.useFakeTimers()
    installDirectory(answer)
    renderPicker()

    await type('nguyen')

    expect(screen.getByText(said)).toBeTruthy()
    expect(screen.getByRole('button', { name: en.retrySearch })).toBeTruthy()
  })

  it('keeps the Find row and the directory countdown + Retry when the @name lookup also fails', async () => {
    vi.useFakeTimers()
    const search = installDirectory(
      { ok: false, error: 'limit', retryAfterSeconds: 30 },
      { ok: true, value: { limited: false, results: [{ userId: '@lan-name:test', name: 'Lan Name' }] } }
    )
    const request = vi.fn(async () => ({ ok: false as const, error: 'unavailable' as const }))
    Object.assign(window.atumMatrix!, { aliases: { request } })
    renderPicker()

    await type('@lan')
    fireEvent.click(screen.getByRole('button', { name: en.findOnAtum('lan') }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(request).toHaveBeenCalledExactlyOnceWith({ action: 'lookup', handle: 'lan' })

    // Find stays offered (so it can be asked again), with its failure scoped to it.
    expect(document.querySelector('[data-group-picker-find]')?.textContent).toContain(en.findOnAtum('lan'))
    expect(document.querySelector('[data-group-picker-find-failed="unavailable"]')?.textContent).toBe(en.searchFailed)
    // The directory's own countdown and Retry stay visible and usable.
    expect(document.querySelector('[data-matrix-people-directory-failed="limit"]')?.textContent).toContain(en.rateLimited(30))

    fireEvent.click(screen.getByRole('button', { name: en.retrySearch }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(search).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Lan Name')).toBeTruthy()
    expect(document.querySelector('[data-matrix-people-directory-failed]')).toBeNull()

    // And Find itself can be retried from its kept row.
    fireEvent.click(screen.getByRole('button', { name: en.findOnAtum('lan') }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('counts the directory and @name rate limits down to their deadlines, then keeps Retry', async () => {
    vi.useFakeTimers()
    const search = installDirectory(
      { ok: false, error: 'limit', retryAfterSeconds: 30 },
      { ok: true, value: { limited: false, results: [{ userId: '@lan-name:test', name: 'Lan Name' }] } }
    )
    const request = vi.fn(async () => ({ ok: false as const, error: 'limit' as const, retryAfterSeconds: 30 }))
    Object.assign(window.atumMatrix!, { aliases: { request } })
    const { unmount } = renderPicker()
    const directoryText = () => document.querySelector('[data-matrix-people-directory-failed="limit"] [role="status"]')?.textContent
    const findText = () => document.querySelector('[data-group-picker-find-failed="limit"]')?.textContent

    await type('@lan')
    fireEvent.click(screen.getByRole('button', { name: en.findOnAtum('lan') }))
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

  it('never picks someone from a Find that lands after the query changed', async () => {
    vi.useFakeTimers()
    installDirectory({ ok: true, value: { limited: false, results: [] } })

    const answers: Array<(value: unknown) => void> = []
    const request = vi.fn(() => new Promise(resolve => answers.push(resolve)))

    const lan = {
      ok: true as const,
      value: { kind: 'lookup' as const, handle: 'lan', state: 'assigned' as const, principalKind: 'human' as const, matrixUser: '@lan:test' }
    }

    Object.assign(window.atumMatrix!, { aliases: { request } })
    renderPicker()

    await type('@lan')
    fireEvent.click(screen.getByRole('button', { name: en.findOnAtum('lan') }))
    expect(request).toHaveBeenCalledExactlyOnceWith({ action: 'lookup', handle: 'lan' })

    await type('mai')
    await act(async () => { answers[0]!(lan); await vi.advanceTimersByTimeAsync(0) })

    expect(screen.queryByRole('list', { name: picker.selected(1) })).toBeNull()
    expect(screen.queryByRole('button', { name: picker.remove('@lan') })).toBeNull()
    expect(screen.queryByText('@lan')).toBeNull()

    // Back to the same text: Find is offered again (not stuck searching) and still picks no one.
    await type('@lan')
    const findAgain = screen.getByRole('button', { name: en.findOnAtum('lan') })

    expect(findAgain).toHaveProperty('disabled', false)
    expect(screen.queryByRole('list', { name: picker.selected(1) })).toBeNull()

    // A Find that lands while its text is still shown picks that person, as before.
    fireEvent.click(findAgain)
    await act(async () => { answers[1]!(lan); await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByRole('list', { name: picker.selected(1) })).toBeTruthy()
    expect(screen.getByRole('button', { name: picker.remove('@lan') })).toBeTruthy()
  })

  it('never picks someone from a Find whose text was changed and typed again before it landed', async () => {
    vi.useFakeTimers()
    installDirectory({ ok: true, value: { limited: false, results: [] } })

    const answers: Array<(value: unknown) => void> = []
    const request = vi.fn(() => new Promise(resolve => answers.push(resolve)))

    const lan = {
      ok: true as const,
      value: { kind: 'lookup' as const, handle: 'lan', state: 'assigned' as const, principalKind: 'human' as const, matrixUser: '@lan:test' }
    }

    Object.assign(window.atumMatrix!, { aliases: { request } })
    renderPicker()

    await type('@lan')
    fireEvent.click(screen.getByRole('button', { name: en.findOnAtum('lan') }))
    await type('mai')
    await type('@lan')

    // Back to the same text before the first lookup answered: Find is offered again, not searching.
    expect(screen.getByRole('button', { name: en.findOnAtum('lan') })).toHaveProperty('disabled', false)
    expect(screen.queryByText(en.searching)).toBeNull()

    await act(async () => { answers[0]!(lan); await vi.advanceTimersByTimeAsync(0) })

    expect(screen.queryByRole('list', { name: picker.selected(1) })).toBeNull()
    expect(screen.queryByRole('button', { name: picker.remove('@lan') })).toBeNull()
    expect(screen.getByRole('button', { name: en.findOnAtum('lan') })).toHaveProperty('disabled', false)
  })

  it('does not ask the directory again when the snapshot changes', async () => {
    vi.useFakeTimers()
    const search = installDirectory({ ok: true, value: { limited: false, results: [{ userId: '@nguyen:test', name: 'Nguyễn' }] } })
    const { rerenderWith } = renderPicker()

    await type('nguyen')
    rerenderWith(snapshotOf({ agents: [] }))
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })

    expect(search).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Nguyễn')).toBeTruthy()
  })

  it('speaks Vietnamese', async () => {
    vi.useFakeTimers()
    installDirectory({ ok: false, error: 'unavailable' })
    renderPicker(snapshotOf(), 'vi')

    await type('nguyen', groupPickerCopy('vi').search)

    expect(screen.getByText(rosterCreateCopy('vi').searchFailed)).toBeTruthy()
    expect(screen.getByRole('button', { name: rosterCreateCopy('vi').retrySearch })).toBeTruthy()
  })
})
