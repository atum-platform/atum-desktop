import { type FormEvent, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

import { matrixGeoPoint } from '../../shared/matrix-rich-content'

import { useRichContentCopy } from './rich-content-copy'
import { runMatrixCommand } from './text-document-actions'

export function MatrixRichContentDialog({ kind, roomId, close, sent }: {
  kind: 'poll' | 'location'
  roomId: string
  close(): void
  sent?(): void
}) {
  const copy = useRichContentCopy()
  const [input, setInput] = useState('')
  const [options, setOptions] = useState(['', ''])
  const [undisclosed, setUndisclosed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const poll = kind === 'poll'
  const point = matrixGeoPoint(input)
  const answers = options.map(option => option.trim()).filter(Boolean)

  const canSend = poll
    ? Boolean(input.trim()) && answers.length >= 2 && new Set(answers).size === answers.length
    : Boolean(point)

  const submit = async (event: FormEvent) => {
    event.preventDefault()

    if (!canSend || busy) {
      return
    }

    setBusy(true)
    setFailed(false)

    try {
      await runMatrixCommand(poll
        ? { kind: 'pollCreate', roomId, question: input.trim(), options: answers, undisclosed }
        : { kind: 'locationSend', roomId, geoUri: point! })
      close()
      sent?.()
    } catch {
      setBusy(false)
      setFailed(true)
    }
  }

  return (
    <Dialog onOpenChange={open => { if (!open && !busy) {close()} }} open>
      <DialogContent showCloseButton={!busy}>
        <DialogTitle>{poll ? copy.createPoll : copy.shareLocation}</DialogTitle>
        <DialogDescription className={poll ? 'sr-only' : undefined}>
          {poll ? copy.pollDescription : copy.locationDescription}
        </DialogDescription>
        <form className="grid gap-3" onSubmit={event => void submit(event)}>
          <Input
            aria-label={poll ? copy.question : copy.coordinates}
            disabled={busy}
            maxLength={poll ? 500 : 128}
            onChange={event => setInput(event.currentTarget.value)}
            placeholder={poll ? copy.question : copy.coordinates}
            value={input}
          />
          {poll && (
            <>
              {options.map((option, index) => (
                <Input
                  aria-label={copy.option(index + 1)}
                  disabled={busy}
                  key={index}
                  maxLength={240}
                  onChange={event => {
                    const value = event.currentTarget.value
                    setOptions(previous => previous.map((entry, i) => index === i ? value : entry))
                  }}
                  placeholder={copy.option(index + 1)}
                  value={option}
                />
              ))}
              <Button
                className="justify-self-start"
                disabled={busy || options.length === 20}
                onClick={() => setOptions(previous => [...previous, ''])}
                size="sm"
                type="button"
                variant="text"
              >
                {copy.addOption}
              </Button>
              <label className="flex items-center gap-2 text-sm">
                <input checked={undisclosed} disabled={busy} onChange={event => setUndisclosed(event.currentTarget.checked)} type="checkbox" />
                {copy.hideResults}
              </label>
            </>
          )}
          {failed && <span className="text-sm" role="status">{copy.sendFailed}</span>}
          <Button className="justify-self-end" disabled={!canSend || busy} type="submit">{copy.send}</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
