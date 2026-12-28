import type { Locale } from '@/i18n'

import { agentScreenPromptCopy } from './agent-screen-prompt-copy'

export function AgentScreenPromptBanner({
  assistantName,
  locale,
  onTakeControl
}: {
  assistantName: string
  locale: Locale
  onTakeControl(): void
}) {
  const copy = agentScreenPromptCopy(locale)

  return (
    <div
      className="mx-auto flex w-full max-w-(--composer-width) items-center gap-(--ak-s2) rounded-(--ak-r-lg) border border-(--ak-line) bg-(--ak-fill-quiet) px-(--ak-s3) py-(--ak-s2)"
      data-matrix-agent-screen-prompt="waiting"
      role="status"
    >
      <span aria-hidden className="ak-dot atum-screen-dot" data-waiting />
      <span className="min-w-0 flex-1 truncate [font:var(--ak-t-callout)] font-medium text-(--ak-ink)">
        {copy.agentWaiting(assistantName)}
      </span>
      <button
        className="ak-btn ak-btn--sm ak-btn--primary shrink-0"
        data-matrix-agent-screen-prompt-action
        onClick={onTakeControl}
        type="button"
      >
        {copy.takeOver}
      </button>
    </div>
  )
}
