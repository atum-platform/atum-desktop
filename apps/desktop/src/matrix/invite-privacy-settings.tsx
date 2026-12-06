import { useEffect, useRef, useState } from 'react'

import { NoticeBand } from '@/components/ui/error-state'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { type Locale, useI18n } from '@/i18n'

import type { MatrixSnapshot } from '../../shared/matrix'
import {
  isMatrixInvitePrivacyMode,
  MATRIX_INVITE_PRIVACY_MODES,
  type MatrixInvitePrivacyMode
} from '../../shared/matrix-invite-privacy'

import { SettingsRow, SettingsSection } from './settings-row'

export interface InvitePrivacyCopy {
  title: string
  placeholder: string
  modes: Record<MatrixInvitePrivacyMode, { label: string; help: string }>
  saving: string
  failed: string
  /** Synapse's invite guard fails closed on a malformed record: nobody can invite until it is repaired. */
  invalid: string
}

export const invitePrivacyCopy: Record<Locale, InvitePrivacyCopy> = {
  en: {
    title: 'Who can invite you',
    placeholder: 'Choose who can invite you',
    modes: {
      everyone: { label: 'Everyone', help: 'Anyone on Atum can invite you to a chat.' },
      contacts_only: { label: 'People I already chat with', help: 'Only people you already share a chat with can invite you.' },
      friend_bots_off: { label: 'People only (no friends’ assistants)', help: 'People can invite you, but their assistants can’t.' }
    },
    saving: 'Saving…',
    failed: 'Couldn’t update who can invite you. Try again.',
    invalid: 'Your invite setting couldn’t be read, so nobody can invite you right now. Choose who can invite you to fix it.'
  },
  vi: {
    title: 'Ai có thể mời bạn',
    placeholder: 'Chọn ai có thể mời bạn',
    modes: {
      everyone: { label: 'Mọi người', help: 'Bất kỳ ai trên Atum cũng có thể mời bạn vào cuộc trò chuyện.' },
      contacts_only: { label: 'Người tôi đã trò chuyện cùng', help: 'Chỉ những người đã có chung cuộc trò chuyện với bạn mới mời được bạn.' },
      friend_bots_off: { label: 'Chỉ người thật (không gồm trợ lý của bạn bè)', help: 'Mọi người có thể mời bạn, nhưng trợ lý của họ thì không.' }
    },
    saving: 'Đang lưu…',
    failed: 'Không cập nhật được ai có thể mời bạn. Hãy thử lại.',
    invalid: 'Không đọc được cài đặt lời mời của bạn, nên hiện chưa ai mời được bạn. Hãy chọn ai có thể mời bạn để sửa.'
  },
  ja: {
    title: 'あなたを招待できる人',
    placeholder: '招待できる人を選択',
    modes: {
      everyone: { label: 'すべての人', help: 'Atum のだれでも、あなたをチャットに招待できます。' },
      contacts_only: { label: 'すでにチャットしている人', help: 'すでにチャットを共有している人だけが、あなたを招待できます。' },
      friend_bots_off: { label: '人のみ（友だちのアシスタントを除く）', help: '人はあなたを招待できますが、その人のアシスタントは招待できません。' }
    },
    saving: '保存しています…',
    failed: '招待できる人を更新できませんでした。もう一度お試しください。',
    invalid: '招待の設定を読み取れないため、いまはだれもあなたを招待できません。招待できる人を選んで修正してください。'
  },
  zh: {
    title: '谁可以邀请你',
    placeholder: '选择谁可以邀请你',
    modes: {
      everyone: { label: '所有人', help: 'Atum 上的任何人都可以邀请你加入聊天。' },
      contacts_only: { label: '已经和我聊过天的人', help: '只有已经和你在同一聊天中的人可以邀请你。' },
      friend_bots_off: { label: '仅限真人（不含好友的助理）', help: '其他人可以邀请你，但他们的助理不能。' }
    },
    saving: '正在保存…',
    failed: '无法更新谁可以邀请你，请重试。',
    invalid: '无法读取你的邀请设置，因此目前没有人能邀请你。请选择谁可以邀请你来修复。'
  },
  'zh-hant': {
    title: '誰可以邀請你',
    placeholder: '選擇誰可以邀請你',
    modes: {
      everyone: { label: '所有人', help: 'Atum 上的任何人都可以邀請你加入聊天。' },
      contacts_only: { label: '已經和我聊過天的人', help: '只有已經和你在同一聊天室中的人可以邀請你。' },
      friend_bots_off: { label: '僅限真人（不含好友的助理）', help: '其他人可以邀請你，但他們的助理不行。' }
    },
    saving: '正在儲存…',
    failed: '無法更新誰可以邀請你，請再試一次。',
    invalid: '無法讀取你的邀請設定，因此目前沒有人能邀請你。請選擇誰可以邀請你來修復。'
  }
}

/** How long an acknowledged save waits for sync to echo the confirmed mode before the pending view is dropped. */
const ECHO_MS = 10_000

/**
 * Settings › Privacy: who may invite this account (`io.atum.privacy.invites`, read by Synapse's
 * invite guard). The SDK writes and confirms against the server; this control shows the pending
 * choice until the snapshot echoes it. A malformed server record is never shown as "Everyone":
 * Synapse refuses every invite then, so the picker is empty and asks for a choice to repair it.
 * Mount once per identity (keyed by the caller) so a late save never paints the next account.
 */
export function InvitePrivacySetting({ snapshot }: { snapshot: MatrixSnapshot }) {
  const { locale } = useI18n()
  const copy = invitePrivacyCopy[locale] ?? invitePrivacyCopy.en
  const projection = snapshot.invitePrivacy
  const [pending, setPending] = useState<{ mode: MatrixInvitePrivacyMode; acknowledged: boolean } | null>(null)
  const [failed, setFailed] = useState(false)
  const live = useRef(true)

  useEffect(() => {
    live.current = true

    return () => {
      live.current = false
    }
  }, [])

  const echoed = Boolean(pending?.acknowledged && projection && !projection.invalid && projection.mode === pending.mode)

  useEffect(() => {
    if (echoed) {
      setPending(null)

      return
    }

    if (!pending?.acknowledged) {
      return
    }

    const timer = setTimeout(() => setPending(null), ECHO_MS)

    return () => clearTimeout(timer)
  }, [echoed, pending])

  if (!snapshot.identity) {
    return null
  }

  const identity = snapshot.identity
  const invalid = projection?.invalid === true
  const disabled = !projection?.writable || snapshot.state !== 'ready' || Boolean(pending)
  const value = pending?.mode ?? (projection && !invalid ? projection.mode : '')
  const saving = Boolean(pending && !pending.acknowledged)

  const change = (next: string) => {
    if (disabled || !isMatrixInvitePrivacyMode(next) || (!invalid && next === projection?.mode)) {
      return
    }

    setFailed(false)
    setPending({ mode: next, acknowledged: false })
    void window.atumMatrix.command({ kind: 'setInvitePrivacy', identity, mode: next }).then(
      () => {
        if (live.current) {
          setPending({ mode: next, acknowledged: true })
        }
      },
      () => {
        if (live.current) {
          setPending(null)
          setFailed(true)
        }
      }
    )
  }

  const help = saving
    ? copy.saving
    : invalid && !pending
      ? undefined
      : value
        ? copy.modes[value].help
        : undefined

  return (
    <SettingsSection data-matrix-invite-privacy={invalid ? 'invalid' : (value || 'loading')}>
      <SettingsRow
        control={
          <Select disabled={disabled} onValueChange={change} value={value}>
            <SelectTrigger aria-busy={projection && !saving ? undefined : true} aria-label={copy.title} className="min-w-56">
              <SelectValue placeholder={copy.placeholder} />
            </SelectTrigger>
            <SelectContent>
              {MATRIX_INVITE_PRIVACY_MODES.map(mode => (
                <SelectItem key={mode} value={mode}>{copy.modes[mode].label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
        help={help}
        title={copy.title}
      />
      {invalid && !pending && !failed && (
        <NoticeBand role="alert" tone="failure">
          {copy.invalid}
        </NoticeBand>
      )}
      {failed && (
        <NoticeBand role="alert" tone="failure">
          {invalid ? `${copy.failed} ${copy.invalid}` : copy.failed}
        </NoticeBand>
      )}
    </SettingsSection>
  )
}
