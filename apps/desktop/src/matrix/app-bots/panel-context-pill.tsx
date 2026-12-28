import './chat-chips.css'

import { X } from '@/lib/icons-core'

import { type MatrixPanelContext, panelContextCopy } from '../panel-context'

/** One quiet line above the box: the page this message will name, and the way to leave it out. */
export function MatrixPanelContextPill({
  context,
  locale,
  onDismiss
}: {
  context: MatrixPanelContext
  locale: string | undefined
  onDismiss: () => void
}) {
  const copy = panelContextCopy(locale)

  return (
    <div className="atum-chat-chips" data-matrix-panel-context>
      <span className="atum-chat-chip atum-chat-chip--context" data-dismissible data-tone="subtle">
        <span className="atum-chat-chip__main">
          <span className="atum-chat-chip__label" title={copy.viewing(context.label)}>
            {copy.viewing(context.label)}
          </span>
        </span>
        <button aria-label={copy.dismiss} className="atum-chat-chip__dismiss" onClick={onDismiss} title={copy.dismiss} type="button">
          <X aria-hidden />
        </button>
      </span>
    </div>
  )
}
