import { useEffect, useMemo, useState } from 'react'

import type { MatrixBotApiMessage } from '../../../shared/matrix'
import { openClickedLink } from '../in-app-links'
import { matrixPlainDocument } from '../rich-text/limits'
import { resolveBotApiLink, safeBotApiLink } from '../rich-text/links'
import { getLoadedParseMatrixHtml, loadParseMatrixHtml, type ParseMatrixHtmlFn } from '../rich-text/load-matrix-html'
import { MatrixRichTextView } from '../rich-text/matrix-rich-text'

import { safeBotApiButtonUrl } from './bot-api-helpers'

export { safeBotApiLink }

/** A link in an app's message text: Atum's own browser, like every link in a chat (in-app-links.ts). */
function openLink(url: string): void {
  void openClickedLink(url).catch(() => {})
}

/** An app's URL button is an app action (its sign-in, its checkout): the person's own browser, where their passwords and
 * passkeys are, and where the app's flow already returns from. */
export function openBotApiButtonLink(url: string): void {
  void window.atumMatrix?.openLink(url).catch(() => {})
}

/** Telegram-style URL buttons, preserving the app's declared rows. The strict metadata parser
 * admits only bounded HTTPS URLs; this component checks again before creating an action. */
export function MatrixBotApiKeyboard({
  keyboard,
  onOpenLink = openBotApiButtonLink
}: {
  keyboard: MatrixBotApiMessage['keyboard']
  onOpenLink?: (url: string) => void
}) {
  if (
    !keyboard?.length ||
    keyboard.length > 8 ||
    keyboard.some(
      row =>
        row.length < 1 ||
        row.length > 4 ||
        row.some(
          button =>
            button.kind !== 'url' ||
            button.label.length < 1 ||
            button.label.length > 64 ||
            safeBotApiButtonUrl(button.url) === undefined
        )
    )
  ) {
    return null
  }

  return (
    <div className="mt-2 flex max-w-[26rem] flex-col gap-1.5" data-matrix-bot-api-keyboard>
      {keyboard.map((row, rowIndex) => (
        <div
          className="grid gap-1.5"
          data-matrix-bot-api-keyboard-row={rowIndex}
          key={rowIndex}
          style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}
        >
          {row.map((button, buttonIndex) => (
            <button
              className="ak-btn ak-btn--plain ak-btn--sm min-w-0 w-full h-auto min-h-(--ak-h-sm) break-words text-center whitespace-normal"
              data-matrix-bot-api-button
              key={`${buttonIndex}:${button.label}:${button.url}`}
              onClick={() => onOpenLink(button.url)}
              type="button"
            >
              {button.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}

/**
 * Bot API text: the platform's Matrix HTML (v1.1 §5, and the wider `html_full` subset of v1.4
 * A1) through the typed renderer shared with people's messages (rich-text/matrix-html.ts), with
 * per-element degradation; `formatted_body` never reaches `innerHTML`, and only an http(s) or
 * mailto link reaches main's second validation boundary. Without formatting, or when it is out
 * of bounds or shows nothing, the plain body shows with its bare web links made links.
 */
export function MatrixBotApiText({
  body,
  formattedBody,
  onOpenLink = openLink
}: {
  body: string
  formattedBody?: string
  onOpenLink?: (url: string) => void
}) {
  const [parseHtml, setParseHtml] = useState<ParseMatrixHtmlFn | null>(() => getLoadedParseMatrixHtml())

  useEffect(() => {
    if (!formattedBody || parseHtml) {
      return
    }

    let active = true

    void loadParseMatrixHtml()
      .then(fn => {
        if (active) {
          setParseHtml(() => fn)
        }
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [formattedBody, parseHtml])

  const document = useMemo(
    () =>
      (formattedBody && parseHtml ? parseHtml(formattedBody, { mode: 'bot', resolveLink: resolveBotApiLink }) : null) ??
      matrixPlainDocument(body, resolveBotApiLink),
    [body, formattedBody, parseHtml]
  )

  return (
    <MatrixRichTextView
      className="break-words"
      document={document}
      key={formattedBody ?? body}
      mode="bot"
      onOpenLink={onOpenLink}
    />
  )
}
