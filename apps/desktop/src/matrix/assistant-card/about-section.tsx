import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { ChevronRight } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { matrixAssistantAboutSummary } from '../../../shared/matrix-assistant-about'
import type { ParsedPersona } from '../../../shared/matrix-assistant-persona'

import { useAssistantCardCopy } from './copy'

export interface PersonaChange {
  field: 'who' | 'what' | 'instructions'
  before: string
  after: string
}

type EditorFocus = 'main' | 'who'

/**
 * About (agent card revamp 2026-11-28): what the assistant helps with as three lines of plain text,
 * and its personality as a row. Edit, or the row, opens the editor sheet with the persona's fields;
 * the raw text (Markdown, paths, a hand-written persona's sections) only ever appears there. Each
 * field saves when the person is done with it, as before, and offers Undo on the card.
 */
export function AboutSection({
  disabled,
  failed,
  longPersona,
  name,
  note,
  onSave,
  persona,
  rejected
}: {
  disabled: boolean
  /** The card's info could not be read: its retry row stands in for the summary. */
  failed?: ReactNode
  /** The saved persona exceeds what the agent loads: said under the field, in the editor. */
  longPersona: boolean
  name: string
  /** The saved / failed line for the field that saved last. */
  note?: { field: PersonaChange['field']; node: ReactNode }
  onSave(change: PersonaChange): void
  persona: ParsedPersona
  rejected?: { field?: PersonaChange['field'] }
}) {
  const copy = useAssistantCardCopy()
  const [editing, setEditing] = useState<EditorFocus>()
  const summary = useMemo(() => matrixAssistantAboutSummary(persona), [persona])
  const who = persona.who.trim()

  return (
    <section className="atum-card-section" data-assistant-card-section="about">
      <div className="atum-settings-section-head">
        <h3 className="ak-section atum-settings-section-title">{copy.sectionAbout}</h3>
        {!failed && (
          <span className="atum-settings-section-action">
            <Button
              className="font-semibold text-(--atum-ink)"
              data-assistant-card-about-edit
              disabled={disabled}
              onClick={() => setEditing('main')}
              size="inline"
              type="button"
              variant="text"
            >
              {copy.aboutEdit}
            </Button>
          </span>
        )}
      </div>
      {failed ?? (
        <div className="ak-group atum-settings-group" data-assistant-card-persona={persona.kind}>
          <p className="atum-card-about" data-assistant-card-about data-empty={summary ? undefined : true}>
            {summary || copy.aboutEmpty}
          </p>
          {note && note.field !== 'who' && !editing && <div className="atum-card-row-note">{note.node}</div>}
          <button
            aria-label={`${copy.personality}, ${who || copy.personalityEmpty}`}
            className="atum-settings-row atum-settings-link"
            data-assistant-card-personality
            disabled={disabled}
            onClick={() => setEditing('who')}
            type="button"
          >
            <span className="atum-settings-row-title min-w-0 flex-1">{copy.personality}</span>
            <span className="atum-card-row-value" data-empty={who ? undefined : true}>
              {who || copy.personalityEmpty}
            </span>
            <ChevronRight aria-hidden className="atum-settings-chevron" />
          </button>
          {note?.field === 'who' && !editing && <div className="atum-card-row-note">{note.node}</div>}
        </div>
      )}
      {editing && (
        <AboutEditor
          focus={editing}
          longPersona={longPersona}
          name={name}
          note={note}
          onClose={() => setEditing(undefined)}
          onSave={onSave}
          persona={persona}
          rejected={rejected}
        />
      )}
    </section>
  )
}

/**
 * The About editor: a tall sheet titled "About {name}" with what it helps with (or, for a hand-written
 * persona, its whole Instructions) and its personality. Long text reads like a document, as ChatGPT's
 * custom instructions and Claude's project instructions do: the sheet takes most of the window (all of it
 * when the window is narrow), both fields grow to their whole text in the app's own type, Markdown kept as
 * typed, and the body scrolls between a fixed title and a fixed footer. The rules are the card's: leaving a
 * field or ⌘Return saves; Esc in a field puts back what was saved (the next Esc closes the sheet); closing,
 * by Done or otherwise, keeps what was typed.
 */
function AboutEditor({
  focus,
  longPersona,
  name,
  note,
  onClose,
  onSave,
  persona,
  rejected
}: {
  focus: EditorFocus
  longPersona: boolean
  name: string
  note?: { field: PersonaChange['field']; node: ReactNode }
  onClose(): void
  onSave(change: PersonaChange): void
  persona: ParsedPersona
  rejected?: { field?: PersonaChange['field'] }
}) {
  const copy = useAssistantCardCopy()
  const custom = persona.kind === 'custom'
  const mainField = custom ? 'instructions' : 'what'

  return (
    <Dialog onOpenChange={open => !open && onClose()} open>
      <DialogContent
        className={cn(
          'z-[150] flex h-[min(88vh,64rem)] max-h-none max-w-2xl flex-col gap-0 overflow-hidden',
          // A narrow window: the whole window, as a panel (its square corners are in styles.css).
          'max-sm:inset-0 max-sm:h-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0'
        )}
        data-assistant-card-about-editor={persona.kind}
        onEscapeKeyDown={event => {
          // Esc steps back one level: a field first (it puts back what was saved), then the sheet.
          if ((event.target as HTMLElement | null)?.closest('[data-assistant-card-field], [data-assistant-card-personality-field]')) {
            event.preventDefault()
          }
        }}
        onOpenAutoFocus={event => {
          // The field it was opened for. Edit opens on what it helps with at its top, as a document opens;
          // the Personality row opens on the personality, scrolled into view, ready to add to.
          const target = (event.currentTarget as HTMLElement | null)?.querySelector<HTMLTextAreaElement>(
            focus === 'who' ? '[data-assistant-card-personality-field]' : '[data-assistant-card-field]'
          )

          if (target) {
            event.preventDefault()
            target.focus({ preventScroll: true })
            const at = focus === 'who' ? target.value.length : 0
            target.setSelectionRange(at, at)

            if (focus === 'who') {
              target.scrollIntoView?.({ block: 'nearest' })
            }
          }
        }}
        overlayClassName="z-[140]"
        showCloseButton={false}
      >
        <DialogTitle className="shrink-0 pb-4">{copy.editorTitle(name)}</DialogTitle>
        <div
          // The inline inset keeps a focused field's edge from being clipped by the scroller.
          className="-mx-1 flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-1 pb-5"
          data-assistant-card-about-body
        >
          <EditorField
            fill
            label={custom ? copy.instructions : copy.editorWhat(name)}
            note={
              <>
                {note?.field === mainField && note.node}
                {longPersona && (
                  <p className="atum-settings-section-foot" role="status">
                    {copy.longPersona}
                  </p>
                )}
              </>
            }
            onSave={(before, after) => onSave({ field: mainField, before, after })}
            placeholder={copy.purposePlaceholder}
            rejected={rejected?.field === mainField ? rejected : undefined}
            value={custom ? persona.instructions : persona.what}
          />
          <EditorField
            label={copy.personality}
            note={note?.field === 'who' ? note.node : undefined}
            onSave={(before, after) => onSave({ field: 'who', before, after })}
            placeholder={copy.personalityPlaceholder}
            rejected={rejected?.field === 'who' ? rejected : undefined}
            singleLine
            value={persona.who}
          />
        </div>
        <div className="atum-card-about-foot flex shrink-0 items-center justify-between gap-4 pt-4">
          <p className="atum-settings-section-foot">{copy.footnote}</p>
          <Button data-assistant-card-about-done onClick={onClose} type="button">
            {copy.done}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * One field of the editor. It grows to its whole text (the sheet's body scrolls, never the field), so
 * nothing is hidden inside a small box. It saves once per visit — on leaving it or on ⌘Return (Return
 * alone for the personality, one paragraph) — so one edit is one write and one Undo, never a write per
 * pause in typing. Esc puts back what was saved and leaves the field without saving. Closing the editor
 * with the field still holding typing keeps it.
 */
function EditorField({
  fill,
  label,
  note,
  onSave,
  placeholder,
  rejected,
  singleLine,
  value
}: {
  /** Take the sheet's free height when the text is short (what it helps with / Instructions). */
  fill?: boolean
  label: string
  note?: ReactNode
  onSave(before: string, after: string): void
  placeholder?: string
  rejected?: object
  singleLine?: boolean
  value: string
}) {
  const id = useId()
  const [draft, setDraft] = useState(value)
  const focused = useRef(false)
  // Typed in this visit and not saved yet: only then does a newer saved value wait.
  const touched = useRef(false)
  const committed = useRef(value)
  // Esc reverts; the blur that follows must not save what was reverted.
  const cancelled = useRef(false)
  const latest = useRef({ draft, onSave })

  latest.current = { draft, onSave }

  // A newer saved value (another device, an Undo, the save of an edit made just before the editor was
  // reopened) shows unless the person has typed since. Focus alone is not typing: the editor opens with
  // a field focused, and holding back the save that is still arriving would show the old text.
  useEffect(() => {
    if (!focused.current || !touched.current) {
      committed.current = value
      setDraft(value)
    }
  }, [value])

  useEffect(() => {
    if (rejected && (!focused.current || !touched.current)) {
      committed.current = value
      setDraft(value)
    }
  }, [rejected, value])

  // The editor closed (Done, a click outside, the card closing) while the field held typing.
  useEffect(
    () => () => {
      const pending = latest.current
      const before = committed.current

      if (pending.draft.trim() !== before.trim()) {
        committed.current = pending.draft
        pending.onSave(before, pending.draft)
      }
    },
    []
  )

  const commit = (text: string) => {
    const before = committed.current
    touched.current = false

    if (text.trim() !== before.trim()) {
      committed.current = text
      onSave(before, text)
    }
  }

  return (
    <div className={cn('flex flex-col gap-1.5', fill ? 'flex-[1_0_auto]' : 'shrink-0')}>
      <label className="atum-card-field-label" htmlFor={id}>
        {label}
      </label>
      <textarea
        className={cn(
          'atum-input atum-card-field field-sizing-content',
          fill ? 'min-h-[min(18rem,40vh)] flex-[1_0_auto]' : 'min-h-[6.5rem]'
        )}
        data-assistant-card-field={singleLine ? undefined : label}
        data-assistant-card-personality-field={singleLine ? true : undefined}
        id={id}
        onBlur={() => {
          focused.current = false

          if (cancelled.current) {
            cancelled.current = false

            return
          }

          commit(draft)
        }}
        onChange={event => {
          touched.current = true
          setDraft(singleLine ? event.target.value.replace(/[\r\n]+/g, ' ') : event.target.value)
        }}
        onFocus={() => {
          focused.current = true
          cancelled.current = false
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) {
            return
          }

          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey || (singleLine && !event.shiftKey))) {
            event.preventDefault()
            commit(draft)
          } else if (event.key === 'Escape') {
            // One step back: the field, never the sheet.
            event.stopPropagation()
            cancelled.current = true
            touched.current = false
            committed.current = value
            setDraft(value)
            latest.current = { draft: value, onSave }
            event.currentTarget.blur()
          }
        }}
        placeholder={placeholder}
        rows={singleLine ? 4 : 12}
        value={draft}
      />
      {note}
    </div>
  )
}
