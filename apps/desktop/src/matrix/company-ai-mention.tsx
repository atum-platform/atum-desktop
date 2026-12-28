import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { useI18n } from '@/i18n'

import { matrixCompanyBoardCopy } from '../../shared/matrix-company-board-copy'

import {
  type CompanyAIMentionMatch,
  companyAIMentionMatch,
  companyAIMentionUserIds,
  insertCompanyAIMention
} from './company-ai-mention-guard'
import type { CompanyAIView } from './company-desktop-adapter'

export {
  type CompanyAIMentionMatch,
  companyAIMentionMatch,
  companyAIMentionUserIds,
  insertCompanyAIMention
}

export function CompanyAIMentionMenu({ onPick, view }: { onPick(): void; view: CompanyAIView }) {
  const { locale } = useI18n()
  const copy = matrixCompanyBoardCopy(locale)

  return (
    <div aria-label={copy.mentionChief} className="px-1 pt-1" data-company-ai-mention role="listbox">
      <button
        aria-selected="true"
        className="flex w-full items-center gap-2 rounded-(--atum-r-row) px-2 py-1.5 text-start hover:bg-(--atum-row-hover) focus-visible:bg-(--atum-row-hover)"
        onClick={onPick}
        onMouseDown={event => event.preventDefault()}
        role="option"
        type="button"
      >
        <AtumAssistantAvatar
          className="size-6 text-[0.5625rem] leading-none"
          id={view.agent.principal}
          name={view.agent.displayName}
        />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-(--atum-ink)">{copy.chiefOfStaff}</span>
          <span className="block text-xs text-(--atum-ink-muted)">{copy.mentionHint}</span>
        </span>
      </button>
    </div>
  )
}
