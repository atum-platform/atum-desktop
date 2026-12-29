import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import { type WorkOwnerMac, workRelayPriorityFailure, type WorkRelayPriorityResult } from '../../../shared/matrix-work-priority'

import { macPriorityCopy } from './mac-priority-copy'
import { MacPrioritySection } from './mac-priority-section'

const [air, studio, office, gone] = [1, 2, 3, 4].map(n => `69000000-0000-4000-8000-00000000000${n}`)
const en = macPriorityCopy('en')

const macs: WorkOwnerMac[] = [
  { id: air, name: "Owner's MacBook Air", thisMac: true, liveness: 'online' },
  { id: studio, name: 'Mac Studio', thisMac: false, liveness: 'sleeping' },
  { id: office, name: 'Office Mac', thisMac: false, liveness: 'offline', companyOnly: true }
]

afterEach(cleanup)

function setup(order: string[] = [air, studio], options: { macs?: WorkOwnerMac[]; locale?: Locale } = {}) {
  let held = { revision: order.length ? 3 : 0, deviceOrder: order }

  const bridge = {
    readRelayPriority: vi.fn(async (): Promise<WorkRelayPriorityResult> => ({ ok: true, ...held })),
    setRelayPriority: vi.fn(async (revision: number, next: readonly string[]): Promise<WorkRelayPriorityResult> => {
      held = { revision: revision + 1, deviceOrder: [...next] }

      return { ok: true, ...held }
    }),
    readOwnerMacs: vi.fn(async () => ({ ok: true as const, macs: options.macs ?? macs }))
  }

  const draw = (scope: string) => (
    <I18nProvider configClient={null} initialLocale={options.locale ?? 'en'}>
      <MacPrioritySection bridge={bridge} key={scope} />
    </I18nProvider>
  )

  const view = render(draw('a'))
  const section = () => view.container.querySelector<HTMLElement>('[data-mac-priority]')!

  const ranks = () => [...view.container.querySelectorAll<HTMLElement>('[data-mac-priority-mac]')]
    .map(row => [row.dataset.macPriorityMac, row.dataset.macPriorityRank])

  return { bridge, draw, ranks, section, view, press: (name: string) => fireEvent.click(screen.getByRole('button', { name })) }
}

describe('Settings › Devices & Macs › Mac priority', () => {
  it('says it is loading, then lists the order with what is known about each Mac', async () => {
    const { ranks, section, view } = setup()
    expect(section().textContent).toContain(en.loading)
    await screen.findByText('MacBook Air')
    expect(section().dataset.macPriority).toBe('ordered')
    expect(ranks()).toEqual([[air, '1'], [studio, '2'], [office, undefined]])
    const text = (id: string) => view.container.querySelector(`[data-mac-priority-mac="${id}"]`)!.textContent
    expect(text(air)).toBe(`#1MacBook Air${en.this_mac}${en.online}`)
    expect(text(studio)).toBe(`#2Mac Studio${en.asleep}`)
    expect(text(office)).toBe(`Office Mac${en.company_only}${en.offline}`)
    expect(section().textContent).not.toContain(en.partial_note)
    // A company Mac is not offered a place it would never use.
    expect(screen.queryByRole('button', { name: 'Move Office Mac up' })).toBeNull()
  })

  it('explains automatic fallback only when there is another personal Mac to try', async () => {
    const { section, ranks } = setup([air], { macs: [...macs].reverse() })
    await screen.findByText('Mac Studio')

    expect(section().dataset.macPriority).toBe('partial')
    expect(section().textContent).toContain(en.partial_note)
    expect(ranks()).toEqual([[air, '1'], [studio, undefined], [office, undefined]])
  })

  it('reorders from the keyboard-reachable buttons, keeps focus on the moved Mac, and only says it was saved', async () => {
    const { bridge, press, ranks, section } = setup()
    await screen.findByText('Mac Studio')
    expect(screen.getByRole('button', { name: 'Move MacBook Air up' }).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByRole('button', { name: 'Move Mac Studio down' }).getAttribute('aria-disabled')).toBe('true')
    press('Move MacBook Air up')
    expect(bridge.setRelayPriority).not.toHaveBeenCalled()

    press('Move Mac Studio up')
    expect(ranks().slice(0, 2)).toEqual([[studio, '1'], [air, '2']])
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Move Mac Studio up')
    expect(section().textContent).toContain(en.saving)
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(en.saved_pending_sync))
    expect(bridge.setRelayPriority).toHaveBeenCalledExactlyOnceWith(3, [studio, air])
  })

  it('goes from Automatic to an order and back', async () => {
    const { bridge, press, ranks, section } = setup([])
    await screen.findByText(en.automatic)
    expect(section().dataset.macPriority).toBe('automatic')
    expect(section().textContent).toContain(en.automatic_description)
    expect(screen.queryByRole('button', { name: en.reset_to_automatic })).toBeNull()
    expect(section().textContent).not.toContain(en.partial_note)

    press('Move Mac Studio up')
    await waitFor(() => expect(bridge.setRelayPriority).toHaveBeenCalledWith(0, [studio]))
    await screen.findByText(en.saved_pending_sync)
    expect(ranks()[0]).toEqual([studio, '1'])
    press(en.reset_to_automatic)
    await waitFor(() => expect(bridge.setRelayPriority).toHaveBeenLastCalledWith(1, []))
    await waitFor(() => expect(section().dataset.macPriority).toBe('automatic'))
  })

  it('loads the newer order after a conflict and waits for the owner', async () => {
    const { bridge, press, ranks } = setup()
    await screen.findByText('Mac Studio')
    bridge.setRelayPriority.mockResolvedValueOnce(workRelayPriorityFailure(409))
    bridge.readRelayPriority.mockResolvedValueOnce({ ok: true, revision: 8, deviceOrder: [studio] })
    press('Remove Mac Studio from priority list')
    expect((await screen.findByRole('alert')).textContent).toBe(en.conflict_409)
    expect(ranks().filter(([, rank]) => rank)).toEqual([[studio, '1']])
    expect(bridge.setRelayPriority).toHaveBeenCalledTimes(1)
  })

  it('says a refused save left the order unchanged', async () => {
    const { bridge, press, ranks } = setup()
    await screen.findByText('Mac Studio')
    bridge.setRelayPriority.mockResolvedValueOnce(workRelayPriorityFailure(403))
    press('Move Mac Studio up')
    expect((await screen.findByRole('alert')).textContent).toBe(en.error_write)
    expect(ranks().slice(0, 2)).toEqual([[air, '1'], [studio, '2']])
  })

  it('shows denied and error as themselves, with a retry only where one can help', async () => {
    const denied = setup()
    cleanup()
    denied.bridge.readRelayPriority.mockResolvedValueOnce(workRelayPriorityFailure(403))
    const first = render(denied.draw('b'))
    await screen.findByText(en.denied)
    expect(screen.queryByRole('button')).toBeNull()
    expect(first.container.textContent).not.toContain(en.automatic_description)
    cleanup()

    denied.bridge.readRelayPriority.mockResolvedValueOnce(workRelayPriorityFailure(503))
    render(denied.draw('c'))
    expect((await screen.findByRole('alert')).textContent).toContain(en.error_read)
    fireEvent.click(screen.getByRole('button', { name: en.retry }))
    await screen.findByText('Mac Studio')
  })

  it('says there are no Macs only when the device list says so', async () => {
    const { section } = setup([], { macs: [] })
    await screen.findByText(en.empty_title)
    expect(section().textContent).toContain(en.empty_body)
    expect(section().textContent).not.toContain(en.automatic_description)
  })

  it('takes nothing about a Mac from a missing fact, and lets a saved one that is gone be removed', async () => {
    const { bridge, press, section } = setup([office, gone], {
      macs: [{ id: office, name: 'Office Mac', thisMac: false, companyOnly: true }, { id: studio, thisMac: false }]
    })

    await screen.findByText('Office Mac')
    expect(section().textContent).toContain(en.company_only_hint)
    expect(screen.queryByRole('button', { name: /Move Office Mac/u })).toBeNull()
    expect(screen.getByRole('button', { name: 'Remove Office Mac from priority list' })).toBeTruthy()
    expect(section().textContent!.split(en.company_only_hint)).toHaveLength(2)
    expect(section().textContent!.split(en.status_unknown)).toHaveLength(4)
    expect(section().textContent).not.toMatch(/69000000/u)
    press('Remove Mac 3 from priority list')
    await waitFor(() => expect(bridge.setRelayPriority).toHaveBeenCalledWith(3, [office]))
  })

  it('starts over for another account', async () => {
    const { bridge, draw, section, view } = setup()
    await screen.findByText('Mac Studio')
    bridge.readRelayPriority.mockReturnValueOnce(new Promise(() => undefined))
    view.rerender(draw('b'))
    expect(section().dataset.macPriority).toBe('loading')
    expect(section().textContent).not.toContain('Mac Studio')
  })

  it('reads in Vietnamese', async () => {
    const vi = macPriorityCopy('vi')
    const { section } = setup([studio], { locale: 'vi' })
    await screen.findByText('Mac Studio')
    expect(section().textContent).toContain(vi.section_title)
    expect(section().textContent).toContain(vi.help_line)
    expect(screen.getByRole('button', { name: 'Đưa MacBook Air lên' })).toBeTruthy()
  })
})

it('is not drawn on a main without the saved order', () => {
  const { container } = render(<I18nProvider configClient={null} initialLocale="en"><MacPrioritySection bridge={undefined} /></I18nProvider>)
  expect(container.textContent).toBe('')
})
