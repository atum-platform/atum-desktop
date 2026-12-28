import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { AudioLines } from '@/lib/icons'

import { MatrixFailedSend, MatrixMessageContextMenu, MatrixMessageMenu, MatrixMessageMore } from './message-actions'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'atumMatrix')
})

const menu = (props: Partial<Parameters<typeof MatrixMessageMenu>[0]> = {}) => (
  <I18nProvider configClient={null} initialLocale="en">
    <MatrixMessageMenu kind="answer" label="Message actions" text="The answer" {...props} />
  </I18nProvider>
)

describe('answer menu', () => {
  it('copies the stable Team space link separately from the message text', async () => {
    const writeText = vi.fn(async () => {})
    window.atumMatrix = { clipboard: { writeText } } as never
    render(menu({ link: 'atum://message/v1/opaque' }))

    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy link' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith('atum://message/v1/opaque'))
  })

  it('offers the caller-owned Save or Unsave action and disables it while the account write is pending', async () => {
    const onSelect = vi.fn()

    const { rerender } = render(menu({
      saved: { active: false, busy: false, label: 'Save message', onSelect }
    }))

    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Save message' }))
    expect(onSelect).toHaveBeenCalledOnce()

    rerender(menu({
      saved: { active: true, busy: true, label: 'Remove from Saved', onSelect }
    }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    expect((await screen.findByRole('menuitem', { name: 'Remove from Saved' })).hasAttribute('data-disabled')).toBe(true)
  })

  it('offers Copy, Read aloud and Retry, and only the ones that exist', async () => {
    const onSelect = vi.fn()
    const onRetry = vi.fn()

    const { rerender } = render(
      menu({
        onRetry,
        readAloud: { Icon: AudioLines, busy: false, label: 'Read aloud', onSelect, preparing: false }
      })
    )

    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    expect(await screen.findByRole('menuitem', { name: 'Copy' })).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Read aloud' }))
    expect(onSelect).toHaveBeenCalledOnce()

    rerender(menu({ retryDisabled: true, onRetry }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    expect(await screen.findByRole('menuitem', { name: 'Retry' })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: 'Read aloud' })).toBeNull()
    expect(screen.getByRole('menuitem', { name: 'Retry' }).hasAttribute('data-disabled')).toBe(true)
  })

  it('disables Read aloud while another message is playing', async () => {
    render(
      menu({
        readAloud: { Icon: AudioLines, busy: true, label: 'Read aloud', onSelect: vi.fn(), preparing: false }
      })
    )
    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    expect((await screen.findByRole('menuitem', { name: 'Read aloud' })).hasAttribute('data-disabled')).toBe(true)
  })

  it('shows only the authorized shared pin action and switches it to unpin for a pinned message', async () => {
    const onPin = vi.fn()
    const { rerender } = render(menu())

    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    await screen.findByRole('menu')
    expect(screen.queryByRole('menuitem', { name: 'Pin message' })).toBeNull()

    rerender(menu({ onPin }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Pin message' }))
    expect(onPin).toHaveBeenCalledOnce()

    rerender(menu({ onPin, pinned: true }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    expect(await screen.findByRole('menuitem', { name: 'Unpin message' })).toBeTruthy()
  })
})

describe('mark as unread', () => {
  it("offers Mattermost's Mark as unread only where the caller supplies it", async () => {
    const onMarkUnread = vi.fn()
    const { rerender } = render(menu({ kind: 'report', onMarkUnread }))

    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark as unread' }))
    expect(onMarkUnread).toHaveBeenCalledOnce()

    rerender(menu({ kind: 'report' }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    await screen.findByRole('menu')
    expect(screen.queryByRole('menuitem', { name: 'Mark as unread' })).toBeNull()
  })
})

describe('report menu', () => {
  it('reports a message with the person’s optional reason, from one short dialog', async () => {
    const onReport = vi.fn(async (_reason?: string) => {})
    render(menu({ kind: 'report', onReport }))

    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Report' }))
    const first = await screen.findByRole('dialog', { name: 'Report this message?' })
    fireEvent.change(within(first).getByRole('textbox'), { target: { value: 'discarded reason' } })
    fireEvent.click(within(first).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(onReport).not.toHaveBeenCalled()

    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Report' }))
    const dialog = await screen.findByRole('dialog', { name: 'Report this message?' })
    expect((within(dialog).getByRole('textbox') as HTMLTextAreaElement).value).toBe('')
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Reason (optional)' }), {
      target: { value: 'threats' }
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Report' }))
    await waitFor(() => expect(onReport).toHaveBeenCalledExactlyOnceWith('threats'))
  })
})

describe('the "…" beside a message', () => {
  it('is one bare icon button, always there: no hover-only bar, no box, no other buttons', () => {
    const { container } = render(
      <MatrixMessageMore align="center">{menu({ onForward: vi.fn(), onReply: vi.fn(), onThread: vi.fn() })}</MatrixMessageMore>
    )

    const slot = container.querySelector<HTMLElement>('[data-matrix-message-more]')!

    expect(slot.dataset.matrixMessageMore).toBe('center')
    expect(container.querySelector('[data-matrix-message-toolbar]')).toBeNull()

    for (const hidden of ['opacity-0', 'pointer-events-none', 'border', 'shadow-md']) {
      expect(slot.classList.contains(hidden)).toBe(false)
    }

    // Reply, Forward and Reply in thread live in the menu, not beside the bubble.
    expect(within(slot).getAllByRole('button')).toHaveLength(1)
    expect(within(slot).getByRole('button', { name: 'Message actions' }).classList.contains('atum-icon-btn')).toBe(true)
  })

  it('draws nothing when the message has no options', () => {
    const { container } = render(<MatrixMessageMore align="start">{undefined}</MatrixMessageMore>)

    expect(container.querySelector('[data-matrix-message-more]')).toBeNull()
  })
})

describe('reply from the message options', () => {
  it.each(['dropdown', 'context'])('keeps composer focus when the %s menu finishes closing', async surface => {
    const compose = vi.fn()
    render(
      <>
        <MatrixMessageContextMenu>
          <div>{menu({ onEdit: compose, onReply: compose, onThread: compose })}</div>
        </MatrixMessageContextMenu>
        <textarea />
      </>
    )
    const composer = screen.getByRole('textbox')
    const trigger = screen.getByRole('button', { name: 'Message actions' })

    for (const name of ['Reply', 'Reply in thread', 'Edit']) {
      act(() => trigger.focus())
      fireEvent.keyDown(trigger, surface === 'context' ? { key: 'F10', shiftKey: true } : { key: 'Enter' })
      fireEvent.keyDown(await screen.findByRole('menuitem', { name }), { key: 'Enter' })
      expect(compose).toHaveBeenCalledOnce()
      compose.mockClear()
      // The composer's frame can run before Radix's deferred focus restoration.
      await act(async () => {
        composer.focus()
        await new Promise(resolve => setTimeout(resolve, 0))
      })
      expect(document.activeElement === composer).toBe(true)
    }
  })

  it('offers Reply and Reply in thread near the top of the "…", before Copy and Forward', async () => {
    const onReply = vi.fn()
    const onThread = vi.fn()
    render(menu({ kind: 'report', onForward: vi.fn(), onReply, onThread }))

    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    const dropdown = await screen.findByRole('menu')
    const names = within(dropdown).getAllByRole('menuitem').map(item => item.textContent)
    expect(names.slice(0, 4)).toEqual(['Reply', 'Reply in thread', 'Copy', 'Forward'])

    fireEvent.click(within(dropdown).getByRole('menuitem', { name: 'Reply' }))
    expect(onReply).toHaveBeenCalledOnce()

    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Reply in thread' }))
    expect(onThread).toHaveBeenCalledOnce()
  })

  it('offers the same Reply and Reply in thread at the pointer on a right-click', async () => {
    const onReply = vi.fn()
    const onThread = vi.fn()
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixMessageContextMenu>
          <div>
            <p>Lunch?</p>
            <MatrixMessageMore align="center">
              <MatrixMessageMenu kind="report" label="Message actions" onReply={onReply} onThread={onThread} text="Lunch?" />
            </MatrixMessageMore>
          </div>
        </MatrixMessageContextMenu>
      </I18nProvider>
    )

    fireEvent.contextMenu(screen.getByText('Lunch?'), { clientX: 10, clientY: 10 })
    const context = await screen.findByRole('menu')
    expect(context.hasAttribute('data-matrix-message-context-menu')).toBe(true)
    fireEvent.click(within(context).getByRole('menuitem', { name: 'Reply' }))
    expect(onReply).toHaveBeenCalledOnce()

    fireEvent.contextMenu(screen.getByText('Lunch?'), { clientX: 10, clientY: 10 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Reply in thread' }))
    expect(onThread).toHaveBeenCalledOnce()
  })

  it('shows a "…" for a message whose only option is Reply', () => {
    render(menu({ onReply: vi.fn(), text: '' }))

    expect(screen.getByRole('button', { name: 'Message actions' })).toBeTruthy()
  })
})

describe('message options at the pointer', () => {
  const message = (props: Partial<Parameters<typeof MatrixMessageMenu>[0]> = {}) => (
    <I18nProvider configClient={null} initialLocale="en">
      <MatrixMessageContextMenu>
        <div data-testid="message">
          <p>The answer</p>
          <a href="https://example.org">a link</a>
          <MatrixMessageMore align="start">
            <MatrixMessageMenu kind="answer" label="Message actions" text="The answer" {...props} />
          </MatrixMessageMore>
        </div>
      </MatrixMessageContextMenu>
    </I18nProvider>
  )

  // Radix places the menu's wrapper with a translate from the anchor it was given.
  const menuOffset = async () => {
    const content = await screen.findByRole('menu')
    const wrapper = content.closest<HTMLElement>('[data-radix-popper-content-wrapper]')!

    await waitFor(() => expect(wrapper.style.transform).toMatch(/translate\(/u))

    const [, x, y] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/u.exec(wrapper.style.transform)!

    return { x: Number(x), y: Number(y) }
  }

  it('opens the same options where the message was right-clicked, not at the "…"', async () => {
    render(message({ onRetry: vi.fn() }))

    expect(fireEvent.contextMenu(screen.getByText('The answer'), { button: 2, clientX: 140, clientY: 260 })).toBe(false)
    const menu = await screen.findByRole('menu')
    expect(menu.hasAttribute('data-matrix-message-context-menu')).toBe(true)
    expect(within(menu).getByRole('menuitem', { name: 'Copy' })).toBeTruthy()
    expect(within(menu).getByRole('menuitem', { name: 'Retry' })).toBeTruthy()

    const { x, y } = await menuOffset()
    // At the pointer (Radix sets it a couple of pixels to the side), never at the toolbar's corner.
    expect(Math.abs(x - 140)).toBeLessThanOrEqual(4)
    expect(Math.abs(y - 260)).toBeLessThanOrEqual(4)
  })

  it('keeps the "…" opening its own menu, anchored to itself', async () => {
    render(message())

    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    const menu = await screen.findByRole('menu')
    expect(menu.hasAttribute('data-matrix-message-context-menu')).toBe(false)
    expect(within(menu).getByRole('menuitem', { name: 'Copy' })).toBeTruthy()
  })

  it('opens the options from the keyboard (Shift+F10) on the focused message', async () => {
    render(message())

    const more = screen.getByRole('button', { name: 'Message actions' })
    more.focus()
    fireEvent.keyDown(more, { key: 'F10', shiftKey: true })
    const menu = await screen.findByRole('menu')
    expect(menu.hasAttribute('data-matrix-message-context-menu')).toBe(true)
  })

  it('leaves a link its own browser menu', () => {
    render(message())

    expect(fireEvent.contextMenu(screen.getByText('a link'))).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('forwards with the forward arrow, from the "…" and from the right-click menu', async () => {
    const onForward = vi.fn()
    render(message({ onForward }))

    expect(screen.queryByRole('button', { name: 'Forward' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })
    const fromMore = await screen.findByRole('menuitem', { name: 'Forward' })
    expect(fromMore.querySelector('svg')!.classList.contains('atum-icon-share-fat')).toBe(true)
    fireEvent.click(fromMore)
    expect(onForward).toHaveBeenCalledOnce()

    fireEvent.contextMenu(screen.getByText('The answer'), { clientX: 10, clientY: 10 })
    const item = await screen.findByRole('menuitem', { name: 'Forward' })
    expect(item.querySelector('svg')!.classList.contains('atum-icon-share-fat')).toBe(true)
    fireEvent.click(item)
    expect(onForward).toHaveBeenCalledTimes(2)
  })
})

describe('reactions inside the message options', () => {
  const reactions = [
    { key: '👍', count: 2, own: false, senders: ['@a:test', '@b:test'] },
    { key: '❤️', count: 1, own: true, senders: ['@you:test'] }
  ]

  const openDropdown = () => {
    fireEvent.keyDown(screen.getByRole('button', { name: 'Message actions' }), { key: 'Enter' })

    return screen.findByRole('menu')
  }

  it('reacts from the "…" menu, each quick reaction toggling yours', async () => {
    const onReact = vi.fn()
    render(menu({ react: { reactions: [...reactions], onReact } }))

    const dropdown = await openDropdown()
    const row = within(dropdown).getByRole('group', { name: 'React' })
    expect(row.querySelectorAll('[role=menuitemcheckbox]')).toHaveLength(6)

    const mine = within(row).getByRole('menuitemcheckbox', { name: 'React with ❤️' })
    expect(mine.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(mine)
    expect(onReact).toHaveBeenCalledExactlyOnceWith('❤️', false)

    expect(screen.queryByRole('menu')).toBeNull()
    const reopened = await openDropdown()
    fireEvent.click(within(reopened).getByRole('menuitemcheckbox', { name: 'React with 😂' }))
    expect(onReact).toHaveBeenCalledTimes(2)
    expect(onReact).toHaveBeenLastCalledWith('😂', true)
  })

  it('reacts from the right-click menu with the same row, above Copy', async () => {
    const onReact = vi.fn()
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixMessageContextMenu>
          <div data-testid="message">
            <p>The answer</p>
            <MatrixMessageMore align="start">
              <MatrixMessageMenu
                kind="answer"
                label="Message actions"
                react={{ reactions: [...reactions], onReact }}
                text="The answer"
              />
            </MatrixMessageMore>
          </div>
        </MatrixMessageContextMenu>
      </I18nProvider>
    )

    expect(fireEvent.contextMenu(screen.getByText('The answer'), { button: 2, clientX: 140, clientY: 260 })).toBe(false)
    const context = await screen.findByRole('menu')
    expect(context.hasAttribute('data-matrix-message-context-menu')).toBe(true)

    const row = within(context).getByRole('group', { name: 'React' })
    expect(
      row.compareDocumentPosition(within(context).getByRole('menuitem', { name: 'Copy' })) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    fireEvent.click(within(row).getByRole('menuitemcheckbox', { name: 'React with 👍' }))
    expect(onReact).toHaveBeenCalledExactlyOnceWith('👍', true)
  })

  it.each([['dropdown', 'Enter'], ['dropdown', ' '], ['context', 'Enter'], ['context', ' ']] as const)('traverses reactions and toggles once in the %s menu with %s', async (surface, key) => {
    const onReact = vi.fn()
    const content = menu({ react: { reactions, onReact } })
    render(surface === 'context' ? <MatrixMessageContextMenu><div>{content}</div></MatrixMessageContextMenu> : content)
    const trigger = screen.getByRole('button', { name: 'Message actions' })
    trigger.focus()
    fireEvent.keyDown(trigger, surface === 'context' ? { key: 'F10', shiftKey: true } : { key: 'Enter' })
    const opened = await screen.findByRole('menu')
    const items = within(opened).getAllByRole('menuitemcheckbox')
    await waitFor(() => expect(window.document.activeElement).toBe(items[0]))
    expect(fireEvent.keyDown(items[0]!, { key: 'Tab' })).toBe(false)
    for (const item of items.slice(1)) {
      fireEvent.keyDown(window.document.activeElement!, { key: 'ArrowDown' })
      await waitFor(() => expect(window.document.activeElement).toBe(item))
    }
    for (const item of items.slice(0, -1).reverse()) {
      fireEvent.keyDown(window.document.activeElement!, { key: 'ArrowUp' })
      await waitFor(() => expect(window.document.activeElement).toBe(item))
    }
    fireEvent.keyDown(items[0]!, { key: 'ArrowDown' })
    await waitFor(() => expect(window.document.activeElement).toBe(items[1]))
    fireEvent.keyDown(items[1]!, { key })
    expect(onReact).toHaveBeenCalledExactlyOnceWith('❤️', false)
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  it('updates the checked reaction from the caller projection without sending another toggle', async () => {
    const onReact = vi.fn()
    const view = render(menu({ react: { reactions, onReact } }))
    await openDropdown()
    expect(screen.getByRole('menuitemcheckbox', { name: 'React with ❤️' }).getAttribute('aria-checked')).toBe('true')
    view.rerender(menu({ react: { reactions: reactions.map(reaction => ({ ...reaction, own: false })), onReact } }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'React with ❤️' }).getAttribute('aria-checked')).toBe('false')
    expect(onReact).not.toHaveBeenCalled()
  })

  it.each(['dropdown', 'context'])('hands focus from the %s menu to the full picker and back', async surface => {
    // Radix measures the picker's anchor; jsdom has no layout.
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    const onReact = vi.fn()
    render(<MatrixMessageContextMenu><div>{menu({ react: { reactions, onReact } })}</div></MatrixMessageContextMenu>)
    const trigger = screen.getByRole('button', { name: 'Message actions' })

    if (surface === 'context') {
      fireEvent.contextMenu(trigger, { button: 2, clientX: 10, clientY: 10 })
    } else {
      await openDropdown()
    }
    fireEvent.click(await screen.findByRole('menuitem', { name: 'More reactions' }))
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    const search = await screen.findByRole('textbox', { name: 'Search emojis' })
    expect(search.closest('[data-matrix-reaction-picker]')).toBeTruthy()
    expect(document.activeElement === search).toBe(true)

    fireEvent.change(search, { target: { value: 'red heart' } })
    fireEvent.click(await screen.findByRole('button', { name: 'red heart' }))
    // Already yours: choosing it again takes it back.
    expect(onReact).toHaveBeenCalledExactlyOnceWith('❤️', false)
    await waitFor(() => expect(window.document.querySelector('[data-matrix-reaction-picker]')).toBeNull())
    await waitFor(() => expect(document.activeElement === trigger).toBe(true))
  })

  it('shows no reaction row when the message cannot take one', async () => {
    render(menu())

    const dropdown = await openDropdown()
    expect(within(dropdown).queryByRole('group', { name: 'React' })).toBeNull()
  })
})

describe('MatrixFailedSend', () => {
  it('shows immediate pending feedback and deduplicates rapid double-clicks on Try now', async () => {
    let finish!: () => void
    const onRetry = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))

    const view = render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixFailedSend failed onRetry={onRetry} />
      </I18nProvider>
    )

    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Try now' })
    fireEvent.click(button)
    fireEvent.click(button)

    expect(onRetry).toHaveBeenCalledOnce()
    expect(button.disabled).toBe(true)
    expect(screen.getByText('Sending')).toBeTruthy()

    finish()
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixFailedSend failed={false} onRetry={onRetry} />
      </I18nProvider>
    )
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Try now' })).toBeNull())
  })

  it('re-enables Try now and displays the failure reason if retry rejects, then clears on success', async () => {
    const diagnostic = vi.fn()
    window.atumMatrix = { windowFailureDiagnostic: diagnostic } as never
    const onRetry = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('matrix_send_connection_failed'))
      .mockResolvedValueOnce(undefined)

    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixFailedSend failed onRetry={onRetry} />
      </I18nProvider>
    )

    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Try now' })
    fireEvent.click(button)

    expect(
      await screen.findByText('Couldn’t reach the messaging service. Check your connection and try again.')
    ).toBeTruthy()
    expect(button.disabled).toBe(false)
    expect(diagnostic).toHaveBeenCalledWith({
      source: 'chat.send',
      code: 'matrix_send_connection_failed',
      retryable: true
    })

    fireEvent.click(button)
    await waitFor(() => expect(onRetry).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByText('Not sent')).toBeTruthy())
  })
})
