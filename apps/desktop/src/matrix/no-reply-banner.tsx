import { useEffect, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'
import type { Locale } from '@/i18n'

import type { MatrixAgentServiceStatus, MatrixMessage } from '../../shared/matrix'

import { startVisibleInterval } from './visible-interval'

export const MATRIX_NO_REPLY_MS = 3 * 60_000
export const MATRIX_SERVICE_STATUS_REFRESH_MS = 30_000

const COPY: Record<Locale, { generic(n: string): string; sendAgain: string; serverDown(n: string, s: string): string }> = {
  en: { generic: n => `${n} hasn't been able to answer yet. Atum will answer as soon as it can.`, sendAgain: 'Send again', serverDown: (n, s) => `Atum's server has had a problem since ${s}. ${n} will answer when the server is back.` },
  vi: { generic: n => `${n} chưa trả lời được. Atum sẽ trả lời ngay khi có thể.`, sendAgain: 'Gửi lại', serverDown: (n, s) => `Máy chủ của Atum đang gặp sự cố từ ${s}. ${n} sẽ trả lời khi máy chủ hoạt động lại.` },
  ja: { generic: n => `${n}はまだ返答できていません。Atumは可能になり次第返答します。`, sendAgain: 'もう一度送信', serverDown: (n, s) => `Atumのサーバーで${s}から問題が発生しています。${n}はサーバーが復旧すると返答します。` },
  zh: { generic: n => `${n}暂时还无法回复。Atum会在可以回复时尽快答复。`, sendAgain: '重新发送', serverDown: (n, s) => `Atum的服务器自${s}起出现故障。服务器恢复后，${n}会回复。` },
  'zh-hant': { generic: n => `${n}暫時還無法回覆。Atum會在可以回覆時儘快答覆。`, sendAgain: '重新傳送', serverDown: (n, s) => `Atum的伺服器自${s}起發生故障。伺服器恢復後，${n}會回覆。` }
}

export function matrixAgentReplyKind(m: MatrixMessage): 'answer' | 'notice' | undefined {
  if (m.own || m.pending || m.failed || m.redacted || m.decryptionFailed) { return undefined }
  if (m.notice) { return !m.progress && (m.replyTo || m.turn) ? 'notice' : undefined }
  return m.interim ? undefined : 'answer'
}

export function matrixUnansweredOwnerMessage(messages: readonly MatrixMessage[], agentUserIds: ReadonlySet<string>, ignoredEventIds?: ReadonlySet<string>): MatrixMessage | null {
  let unanswered: MatrixMessage[] = []
  for (const m of messages) {
    if (m.own) {
      if (!m.pending && !m.failed && !m.redacted && !m.notice && !ignoredEventIds?.has(m.id)) { unanswered.push(m) }
    } else if (agentUserIds.has(m.sender)) {
      const kind = matrixAgentReplyKind(m)
      if (kind === 'answer') { unanswered = [] }
      else if (kind === 'notice') { unanswered = unanswered.filter(o => !(m.replyTo && o.id === m.replyTo) && !(m.turn && o.turn === m.turn)) }
    }
  }
  return unanswered[0] ?? null
}

const displayTime = (locale: Locale, value: number) =>
  new Intl.DateTimeFormat(locale === 'zh-hant' ? 'zh-Hant' : locale, { hour: 'numeric', minute: '2-digit' }).format(value)

export interface MatrixNoReplyBannerProps {
  agentPrincipal: string; assistantName: string; locale: Locale; message: MatrixMessage | null
  onResend?: (body: string) => void; readStatus?: () => Promise<MatrixAgentServiceStatus>; typing: boolean
}

export function MatrixNoReplyBanner({ agentPrincipal, assistantName, locale, message, onResend, readStatus, typing }: MatrixNoReplyBannerProps) {
  const deadline = message ? message.timestamp + MATRIX_NO_REPLY_MS : null
  const scope = message ? `${agentPrincipal}:${message.id}:${message.timestamp}` : ''
  const [clock, setClock] = useState(() => Date.now())
  const [resentId, setResentId] = useState<string | null>(null)
  const [reading, setReading] = useState<{ scope: string; status: MatrixAgentServiceStatus | null } | null>(null)
  const resent = message !== null && resentId === message.id

  useEffect(() => {
    setClock(Date.now())
    if (deadline === null) { return }
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, deadline - Date.now()))
    return () => window.clearTimeout(timer)
  }, [deadline, scope])

  const due = deadline !== null && clock >= deadline && !typing

  useEffect(() => {
    if (!due || !readStatus) { return }
    let live = true, running = false
    const refresh = async () => {
      if (running) { return }
      running = true
      try {
        const status = await readStatus()
        if (live && status.agentPrincipal === agentPrincipal) { setReading({ scope, status }) }
      } catch { if (live) { setReading({ scope, status: null }) } }
      finally { running = false }
    }
    void refresh()
    const stop = startVisibleInterval(() => void refresh(), MATRIX_SERVICE_STATUS_REFRESH_MS)
    return () => { live = false; stop() }
  }, [agentPrincipal, due, readStatus, scope])

  const text = useMemo(() => {
    const status = reading?.scope === scope ? reading.status : null
    return status?.state === 'server_down'
      ? COPY[locale].serverDown(assistantName, displayTime(locale, status.serverDownSince))
      : COPY[locale].generic(assistantName)
  }, [assistantName, locale, reading, scope])

  if (!due) { return null }

  return (
    <NoticeBand data-matrix-no-reply tone="notice">
      {text}
      {message && onResend && message.body.trim() !== '' && (
        <Button className="ms-2" data-matrix-no-reply-resend disabled={resent} onClick={() => { if (!resent) { setResentId(message.id); onResend(message.body) } }} size="sm" type="button"
          variant="text">
          {COPY[locale].sendAgain}
        </Button>
      )}
    </NoticeBand>
  )
}
