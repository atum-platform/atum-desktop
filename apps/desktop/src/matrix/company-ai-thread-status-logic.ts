import type { MatrixMessage } from '../../shared/matrix'

import { companyAIAnswerProjection } from './company-ai-answer-projection'
import type { CompanyAIView } from './company-desktop-adapter'

export type CompanyAIThreadStatus = 'unfunded' | 'stopped' | 'couldnt_confirm' | 'failed'

export const COMPANY_AI_THREAD_LINES: ReadonlyMap<string, CompanyAIThreadStatus> = new Map([
  ['Company AI needs Protons.', 'unfunded'],
  ['Stopped.', 'stopped'],
  ["Company AI couldn't confirm this answer.", 'couldnt_confirm'],
  ['Company AI is unavailable.', 'failed']
])

export function companyAIThreadStatusShown(status: CompanyAIThreadStatus): boolean {
  return status !== 'couldnt_confirm'
}

export function companyAIThreadStatus(
  message: Pick<MatrixMessage, 'body' | 'redacted' | 'sender' | 'thread'>,
  view: Pick<CompanyAIView, 'agent'> | undefined
): CompanyAIThreadStatus | undefined {
  if (!view || message.redacted || !message.thread || message.sender !== view.agent.userId ||
    companyAIAnswerProjection(message)) {
    return undefined
  }

  return COMPANY_AI_THREAD_LINES.get(message.body.trim())
}

export function companyAIPrivateCosStatus(
  message: Pick<MatrixMessage, 'body' | 'redacted' | 'sender'>,
  agentUserId: string | undefined
): CompanyAIThreadStatus | undefined {
  if (!agentUserId || message.redacted || message.sender !== agentUserId || companyAIAnswerProjection(message)) {
    return undefined
  }

  return COMPANY_AI_THREAD_LINES.get(message.body.trim())
}
