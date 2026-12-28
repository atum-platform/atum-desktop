import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { $betaFeatures } from '@/store/beta-features'

import {
  type ComposerPlusAvailability,
  type ComposerPlusKind,
  composerPlusKinds,
  ComposerPlusMenu
} from './composer-plus'
import { MatrixComposerForm, MatrixComposerInput, MatrixComposerProvider } from './composer-runtime'
import { richContentCopy } from './rich-content-copy'

// A beta account sees every entry; the public state has its own block below.
beforeEach(() => $betaFeatures.set({ profile: 'plus-test', granted: true }))
afterEach(() => {
  cleanup()
  $betaFeatures.set({ profile: null, granted: false })
})

const ALL: ComposerPlusAvailability = { photos: true, files: true, routines: true, skills: true }

function openMenu(trigger = screen.getByRole('button', { name: 'More actions' })) {
  // Radix's dropdown trigger opens on pointerdown, so fire the full mouse sequence.
  fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' })
  fireEvent.pointerUp(trigger, { button: 0, pointerType: 'mouse' })
  fireEvent.click(trigger)

  return trigger
}

function renderMenu(availability: ComposerPlusAvailability = ALL, onAction = vi.fn()) {
  const view = render(<ComposerPlusMenu availability={availability} onAction={onAction} />)

  return { ...view, onAction }
}

describe('composerPlusKinds', () => {
  it('lists the four entries in the owner order, and only the ones that apply', () => {
    expect(composerPlusKinds(ALL)).toEqual(['photos', 'files', 'routines', 'skills'])
    expect(composerPlusKinds({ photos: true, files: true, routines: false, skills: false })).toEqual([
      'photos',
      'files'
    ])
    expect(composerPlusKinds({ photos: false, files: false, routines: true, skills: false })).toEqual(['routines'])
    expect(composerPlusKinds({ photos: false, files: false, routines: false, skills: false })).toEqual([])
  })
})

describe('the composer plus menu', () => {
  it('never submits the current draft when opening attachments, composing or inserting a newline', async () => {
    const submit = vi.fn()
    render(
      <MatrixComposerProvider initialText="unfinished" onSubmit={submit}>
        <MatrixComposerForm>
          <MatrixComposerInput />
          <ComposerPlusMenu availability={ALL} onAction={vi.fn()} />
        </MatrixComposerForm>
      </MatrixComposerProvider>
    )
    const input = screen.getByRole('textbox') as HTMLTextAreaElement
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    openMenu()
    expect(submit).not.toHaveBeenCalled()
    expect(input.value).toBe('unfinished')
    fireEvent.keyDown(await screen.findByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(submit).toHaveBeenCalledExactlyOnceWith('unfinished')
  })

  it('opens a short menu with the four entries, each with its own icon', async () => {
    renderMenu()
    openMenu()

    const items = within(await screen.findByRole('menu')).getAllByRole('menuitem')

    expect(items.map(item => item.textContent)).toEqual([
      'Photos and videos',
      'Files',
      'Set up a routine',
      'Add a skill'
    ])
    expect(items.every(item => item.querySelector('svg'))).toBe(true)
  })

  it.each([
    ['Photos and videos', 'photos'],
    ['Files', 'files'],
    ['Set up a routine', 'routines'],
    ['Add a skill', 'skills']
  ] satisfies [string, ComposerPlusKind][])('runs %s', async (label, kind) => {
    const { onAction } = renderMenu()
    openMenu()

    const item = within(await screen.findByRole('menu')).getByRole('menuitem', { name: label })
    fireEvent.pointerDown(item)
    fireEvent.pointerUp(item)
    fireEvent.click(item)

    expect(onAction).toHaveBeenCalledExactlyOnceWith(kind)
  })

  it('opens from the keyboard, moves with the arrow keys, and runs the focused entry on Enter', async () => {
    const { onAction } = renderMenu()
    const trigger = screen.getByRole('button', { name: 'More actions' })

    trigger.focus()
    fireEvent.keyDown(trigger, { key: 'Enter' })

    const menu = await screen.findByRole('menu')
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    fireEvent.keyDown(window.document.activeElement ?? menu, { key: 'Enter' })

    await waitFor(() => expect(onAction).toHaveBeenCalledOnce())
    expect(['photos', 'files', 'routines', 'skills']).toContain(onAction.mock.calls[0]![0])
  })

  it('closes on Escape without running anything', async () => {
    const { onAction } = renderMenu()
    openMenu()

    const menu = await screen.findByRole('menu')
    fireEvent.keyDown(menu, { key: 'Escape' })

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(onAction).not.toHaveBeenCalled()
  })

  it('hides the entries the chat does not have', async () => {
    renderMenu({ photos: true, files: true, routines: false, skills: true })
    openMenu()

    const labels = within(await screen.findByRole('menu'))
      .getAllByRole('menuitem')
      .map(item => item.textContent)

    expect(labels).toEqual(['Photos and videos', 'Files', 'Add a skill'])
  })

  it('is a plus, never a paperclip, and stays drawn when the chat takes no files, greying Files with the reason', async () => {
    const onAction = vi.fn()
    render(
      <ComposerPlusMenu
        attachUnavailable="Skinexa can only read text messages for now."
        availability={{ photos: false, files: false, routines: false, skills: false }}
        onAction={onAction}
      />
    )

    const trigger = screen.getByRole('button', { name: 'More actions' })
    expect(trigger.hasAttribute('data-composer-plus')).toBe(true)
    expect(trigger.hasAttribute('data-attach-closed')).toBe(true)
    // Phosphor's plus path, not the paperclip's.
    expect(trigger.querySelector('svg path')?.getAttribute('d')).toMatch(/^M222,128/)
    openMenu(trigger)

    const menu = await screen.findByRole('menu')
    const files = within(menu).getByRole('menuitem', { name: 'Files' })
    expect(files.getAttribute('aria-disabled')).toBe('true')
    expect(files.hasAttribute('data-composer-plus-attach-closed')).toBe(true)
    const reason = window.document.getElementById(files.getAttribute('aria-describedby')!)
    expect(reason?.textContent).toBe('Skinexa can only read text messages for now.')
    expect(menu.querySelector('[data-composer-plus-hint]')).toBeNull()

    fireEvent.click(files)
    expect(onAction).not.toHaveBeenCalled()
    fireEvent.keyDown(menu, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  it('keeps Photos open and greys only Files, with its reason, where the chat takes photos but no files', async () => {
    const onAction = vi.fn()
    render(
      <ComposerPlusMenu
        attachUnavailable="Moon can read text and photos, but not files yet."
        availability={{ photos: true, files: false, routines: false, skills: false }}
        onAction={onAction}
      />
    )

    const trigger = screen.getByRole('button', { name: 'More actions' })
    expect(trigger.hasAttribute('data-attach-closed')).toBe(false)
    openMenu(trigger)

    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Photos and videos', 'Files'])
    const files = within(menu).getByRole('menuitem', { name: 'Files' })
    expect(files.getAttribute('aria-disabled')).toBe('true')
    expect(files.hasAttribute('data-composer-plus-attach-closed')).toBe(true)
    expect(window.document.getElementById(files.getAttribute('aria-describedby')!)?.textContent)
      .toBe('Moon can read text and photos, but not files yet.')
    expect(menu.querySelector('[data-composer-plus-hint]')).toBeNull()

    fireEvent.click(files)
    expect(onAction).not.toHaveBeenCalled()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Photos and videos' }))
    expect(onAction).toHaveBeenCalledWith('photos')
  })

  it('leads with the app’s declared screens, then attach and the assistant’s entries', async () => {
    const open = vi.fn()
    const onAction = vi.fn()
    render(
      <ComposerPlusMenu
        appActions={[
          { id: 'readings', label: 'Readings', icon: <svg aria-hidden />, onSelect: open },
          { id: 'later', label: 'Later', icon: <svg aria-hidden />, disabled: true, onSelect: open }
        ]}
        availability={{ photos: true, files: true, routines: true, skills: false }}
        onAction={onAction}
      />
    )
    openMenu()

    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map(item => item.textContent)).toEqual([
      'Readings', 'Later', 'Photos and videos', 'Files', 'Set up a routine'
    ])
    expect(within(menu).getByRole('menuitem', { name: 'Later' }).getAttribute('aria-disabled')).toBe('true')
    expect(menu.querySelector('[data-composer-plus-hint]')?.textContent).toBe('You can also drop or paste files here')

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Readings' }))
    expect(open).toHaveBeenCalledOnce()
    expect(onAction).not.toHaveBeenCalled()
  })

  it('greys the whole plus where the box is closed', () => {
    render(<ComposerPlusMenu availability={ALL} disabled onAction={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'More actions' }).hasAttribute('disabled')).toBe(true)
  })
})

describe('polls and places', () => {
  it.each(['en', 'vi'] as const)('offers them in %s when the chat has them, and runs each', async locale => {
    const copy = richContentCopy(locale)
    const onAction = vi.fn()
    render(
      <I18nProvider configClient={null} initialLocale={locale}>
        <ComposerPlusMenu
          availability={{ photos: false, files: false, poll: true, location: true, routines: false, skills: false }}
          onAction={onAction}
        />
      </I18nProvider>
    )
    openMenu(screen.getByRole('button'))

    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map(item => item.textContent)).toEqual([copy.createPoll, copy.shareLocation])

    const place = within(menu).getByRole('menuitem', { name: copy.shareLocation })
    fireEvent.pointerDown(place)
    fireEvent.pointerUp(place)
    fireEvent.click(place)
    expect(onAction).toHaveBeenCalledExactlyOnceWith('location')
  })

  it('keeps the English words for English and none of them in Vietnamese', () => {
    expect([richContentCopy('en').createPoll, richContentCopy('en').shareLocation]).toEqual(['Create poll', 'Share a place'])
    expect([richContentCopy('vi').createPoll, richContentCopy('vi').shareLocation]).toEqual(['Tạo bình chọn', 'Chia sẻ địa điểm'])
  })
})

describe('without beta features', () => {
  beforeEach(() => $betaFeatures.set({ profile: 'plus-test', granted: false }))

  it('shows "Add a skill" greyed out as Coming soon, and choosing it runs nothing', async () => {
    const { onAction } = renderMenu()
    openMenu()

    const menu = await screen.findByRole('menu')
    const skill = within(menu).getByRole('menuitem', { name: /Add a skill/ })

    expect(skill.textContent).toBe('Add a skillComing soon')
    expect(skill.getAttribute('aria-disabled')).toBe('true')
    expect(skill.hasAttribute('data-composer-plus-coming-soon')).toBe(true)

    fireEvent.pointerDown(skill)
    fireEvent.pointerUp(skill)
    fireEvent.click(skill)
    expect(onAction).not.toHaveBeenCalled()

    // Everything else in the menu still works.
    const routine = within(menu).getByRole('menuitem', { name: 'Set up a routine' })
    expect(routine.hasAttribute('aria-disabled')).toBe(false)
    fireEvent.click(routine)
    expect(onAction).toHaveBeenCalledExactlyOnceWith('routines')
  })
})
