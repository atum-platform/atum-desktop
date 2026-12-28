import { useEffect, useRef, useState } from 'react'

import { type Locale, useI18n } from '@/i18n'

import type { MatrixSnapshot } from '../../shared/matrix'
import {
  type MatrixDisplayPreferenceChange,
  matrixDisplayPreferenceChange
} from '../../shared/matrix-display-preferences'

export const displaySettingNotices: Record<
  Locale,
  { failed: string; waiting: string; readonly: string; unavailable: string; retry: string }
> = {
  en: {
    failed: 'Could not save this setting. Try again.',
    waiting: 'Waiting for your setting to sync.',
    readonly: 'This setting needs a newer Atum version.',
    unavailable: 'Can’t load these settings right now.',
    retry: 'Try again'
  },
  vi: {
    failed: 'Chưa lưu được thiết lập. Hãy thử lại.',
    waiting: 'Đang chờ đồng bộ thiết lập của bạn.',
    readonly: 'Thiết lập này cần phiên bản Atum mới hơn.',
    unavailable: 'Chưa tải được các cài đặt này.',
    retry: 'Thử lại'
  },
  ja: {
    failed: '設定を保存できませんでした。もう一度お試しください。',
    waiting: '設定の同期を待っています。',
    readonly: 'この設定には新しい Atum が必要です。',
    unavailable: 'いまはこれらの設定を読み込めません。',
    retry: 'もう一度試す'
  },
  zh: {
    failed: '无法保存此设置，请重试。',
    waiting: '正在等待设置同步。',
    readonly: '此设置需要更新版本的 Atum。',
    unavailable: '暂时无法加载这些设置。',
    retry: '重试'
  },
  'zh-hant': {
    failed: '無法儲存此設定，請重試。',
    waiting: '正在等待設定同步。',
    readonly: '此設定需要更新版本的 Atum。',
    unavailable: '暫時無法載入這些設定。',
    retry: '再試一次'
  }
}

interface Pending {
  change: MatrixDisplayPreferenceChange
  acknowledged: boolean
}

/** Mounted for one identity: a late save must never paint the next account. */
export function useMatrixDisplaySetting(snapshot: MatrixSnapshot, field: MatrixDisplayPreferenceChange['field']) {
  const identity = snapshot.identity
  const { locale } = useI18n()
  const copy = displaySettingNotices[locale]
  const projection = snapshot.displayPreferences?.[field]
  const [pending, setPending] = useState<Pending | null>(null)
  const [notice, setNotice] = useState<'failed' | 'waiting' | null>(null)
  const generation = useRef(0)
  const writing = useRef(false)

  useEffect(() => {
    const mounted = ++generation.current

    return () => {
      generation.current = mounted + 1
    }
  }, [])
  useEffect(() => {
    if (!pending?.acknowledged) {
      return
    }

    if (projection?.value === pending.change.value) {
      setPending(null)
      setNotice(null)

      return
    }

    const timer = setTimeout(() => {
      setPending(null)
      setNotice('waiting')
    }, 10_000)

    return () => clearTimeout(timer)
  }, [pending, projection?.value])

  const change = async (value: unknown) => {
    if (!identity || writing.current || pending || !projection?.writable || snapshot.state !== 'ready') {
      return false
    }

    let next: MatrixDisplayPreferenceChange

    try {
      next = matrixDisplayPreferenceChange(field, value)
    } catch {
      setNotice('failed')

      return false
    }

    if (next.value === projection.value) {
      return false
    }

    writing.current = true
    const started = generation.current
    setNotice(null)
    setPending({ change: next, acknowledged: false })

    try {
      await window.atumMatrix.command({ kind: 'displayPreference', identity, ...next })

      if (generation.current === started) {
        setPending({ change: next, acknowledged: true })

        return true
      }
    } catch {
      if (generation.current === started) {
        setPending(null)
        setNotice('failed')
      }
    } finally {
      writing.current = false
    }

    return false
  }

  const disabled = snapshot.state !== 'ready' || !projection?.writable || Boolean(pending)
  const readonly = snapshot.state === 'ready' && projection && !projection.writable

  return { change, copy, disabled, notice, readonly }
}
