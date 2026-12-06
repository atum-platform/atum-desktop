import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { type ComposerDropTarget, useComposerFileDrop } from './composer-drop-zone'

function Pane({ target }: { target: ComposerDropTarget }) {
  const drop = useComposerFileDrop(target)

  return (
    <div data-active={drop.active ? 'yes' : 'no'} data-testid="pane" {...drop.handlers}>
      <div data-testid="child" />
    </div>
  )
}

function fileDrag(files: File[]) {
  return {
    dataTransfer: {
      types: ['Files'],
      files,
      items: files.map(file => ({ kind: 'file', type: file.type, getAsFile: () => file, webkitGetAsEntry: () => ({ isDirectory: false }) })),
      dropEffect: 'none'
    }
  }
}

afterEach(cleanup)

describe('useComposerFileDrop', () => {
  it('cancels the frame on Escape, keeps it cancelled across a nested dragenter, and swallows the trailing drop', () => {
    const attachDropped = vi.fn()
    const { getByTestId } = render(<Pane target={{ canAttach: true, attachDropped }} />)
    const pane = getByTestId('pane')
    const child = getByTestId('child')
    const notes = new File(['hello'], 'notes.txt')

    fireEvent.dragEnter(pane, fileDrag([notes]))
    expect(pane.dataset.active).toBe('yes')

    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    fireEvent(window, escape)
    expect(escape.defaultPrevented).toBe(true)
    expect(pane.dataset.active).toBe('no')

    // Crossing into a child mid-gesture never brings the cancelled frame back.
    fireEvent.dragEnter(child, fileDrag([notes]))
    fireEvent.dragLeave(pane, fileDrag([notes]))
    expect(pane.dataset.active).toBe('no')

    // The drop that ends the cancelled gesture is still kept from opening the file, but stages nothing.
    expect(fireEvent.drop(child, fileDrag([notes]))).toBe(false)
    expect(attachDropped).not.toHaveBeenCalled()

    // The next gesture is taken again.
    fireEvent.dragEnter(pane, fileDrag([notes]))
    expect(pane.dataset.active).toBe('yes')
    fireEvent.drop(pane, fileDrag([notes]))
    expect(attachDropped).toHaveBeenCalledExactlyOnceWith([notes], 0)
  })

  it('takes a gesture again after an Escape-cancelled one left the pane without dropping', () => {
    const attachDropped = vi.fn()
    const { getByTestId } = render(<Pane target={{ canAttach: true, attachDropped }} />)
    const pane = getByTestId('pane')
    const notes = new File(['hello'], 'notes.txt')

    fireEvent.dragEnter(pane, fileDrag([notes]))
    fireEvent(window, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    fireEvent.dragLeave(pane, fileDrag([notes]))
    expect(pane.dataset.active).toBe('no')

    fireEvent.dragEnter(pane, fileDrag([notes]))
    expect(pane.dataset.active).toBe('yes')
    fireEvent.drop(pane, fileDrag([notes]))
    expect(attachDropped).toHaveBeenCalledExactlyOnceWith([notes], 0)
  })

  it('leaves Escape alone while no file drag is over the pane', () => {
    render(<Pane target={{ canAttach: true, attachDropped: vi.fn() }} />)
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    fireEvent(window, escape)
    expect(escape.defaultPrevented).toBe(false)
  })
})
