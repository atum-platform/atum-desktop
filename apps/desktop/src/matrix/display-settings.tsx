import { AtumSegmented } from '@/components/ui/atum-segmented'
import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'
import { Switch } from '@/components/ui/switch'
import { type Locale, useI18n } from '@/i18n'

import type { MatrixSnapshot } from '../../shared/matrix'
import type { MatrixTextSize } from '../../shared/matrix-display-preferences'

import { displaySettingNotices as notices, useMatrixDisplaySetting } from './display-setting-hook'
import { SettingsRow } from './settings-row'

export { useMatrixDisplaySetting }

/** Three sizes, three words: a segmented choice rather than a slider for three stops. */
const textSizes: Record<Locale, Record<MatrixTextSize, string>> = {
  en: { 90: 'Small', 100: 'Default', 110: 'Large' },
  vi: { 90: 'Nhỏ', 100: 'Mặc định', 110: 'Lớn' },
  ja: { 90: '小', 100: '標準', 110: '大' },
  zh: { 90: '小', 100: '默认', 110: '大' },
  'zh-hant': { 90: '小', 100: '預設', 110: '大' }
}

/**
 * The account's display settings have not arrived (or the account is not connected yet):
 * one plain line and a way to try again, never controls that look on but do nothing.
 */
function SettingsUnavailable() {
  const { locale } = useI18n()
  const copy = notices[locale]

  return (
    <SettingsRow
      className="atum-settings-row-quiet"
      control={
        <Button onClick={() => void window.atumMatrix.retry().catch(() => {})} size="sm" variant="secondary">
          {copy.retry}
        </Button>
      }
      data-matrix-settings-unavailable
      role="status"
      title={copy.unavailable}
    />
  )
}

function DisplaySetting({ snapshot, field }: { snapshot: MatrixSnapshot; field: 'appearance' | 'textSize' }) {
  const { locale, t } = useI18n()
  const { change, copy, disabled, notice, readonly } = useMatrixDisplaySetting(snapshot, field)
  const label = t.atum.settings[field === 'appearance' ? 'appearance' : 'textSize']

  return (
    <div className="atum-settings-item">
      <SettingsRow
        control={
          field === 'appearance' ? (
            <AtumSegmented
              disabled={disabled}
              label={t.atum.settings.appearance}
              onChange={value => void change(value)}
              options={(['system', 'light', 'dark'] as const).map(id => ({
                id,
                label: t.settings.modeOptions[id].label
              }))}
              value={snapshot.displayPreferences?.appearance.value ?? 'system'}
            />
          ) : (
            <AtumSegmented
              disabled={disabled}
              label={t.atum.settings.textSize}
              onChange={value => void change(Number(value))}
              options={([90, 100, 110] as const).map(size => ({ id: String(size), label: textSizes[locale][size] }))}
              value={String(snapshot.displayPreferences?.textSize.value ?? 100)}
            />
          )
        }
        title={label}
      />
      {(notice || readonly) && (
        <NoticeBand role="status" tone="notice">
          {notice ? copy[notice] : copy.readonly}
        </NoticeBand>
      )}
    </div>
  )
}

type SwitchField = 'notifications' | 'sound' | 'notificationPreviews'

const switchLabels: Record<Locale, Record<SwitchField, string>> = {
  en: {
    notifications: 'Notifications',
    sound: 'Sounds',
    notificationPreviews: 'Show message previews'
  },
  vi: {
    notifications: 'Thông báo',
    sound: 'Âm thanh',
    notificationPreviews: 'Hiện nội dung xem trước tin nhắn'
  },
  ja: {
    notifications: '通知',
    sound: 'サウンド',
    notificationPreviews: 'メッセージのプレビューを表示'
  },
  zh: { notifications: '通知', sound: '声音', notificationPreviews: '显示消息预览' },
  'zh-hant': { notifications: '通知', sound: '聲音', notificationPreviews: '顯示訊息預覽' }
}

const switchHelp: Record<Locale, Partial<Record<SwitchField, string>>> = {
  en: {
    notifications: 'Messages, and when Atum finishes something or needs you',
    notificationPreviews: 'Show message text in banners. When off, banners only say who sent it.'
  },
  vi: {
    notifications: 'Tin nhắn, và khi Atum hoàn tất việc gì đó hoặc cần bạn',
    notificationPreviews: 'Hiện nội dung tin nhắn trên biểu ngữ. Khi tắt, biểu ngữ chỉ cho biết ai đã gửi.'
  },
  ja: {
    notifications: 'メッセージと、Atum が作業を終えたときやあなたを必要とするとき',
    notificationPreviews: 'バナーにメッセージの本文を表示します。オフにすると、送信者だけが表示されます。'
  },
  zh: {
    notifications: '消息，以及 Atum 完成任务或需要你时',
    notificationPreviews: '在横幅中显示消息内容。关闭后，横幅只显示发送者。'
  },
  'zh-hant': {
    notifications: '訊息，以及 Atum 完成工作或需要你時',
    notificationPreviews: '在橫幅中顯示訊息內容。關閉後，橫幅只顯示傳送者。'
  }
}

/** Notifications, sound, message previews and the composer's model choice start on (lineup, 2026-10-17). */
const SWITCH_DEFAULT: Record<SwitchField, boolean> = { notifications: true, sound: true, notificationPreviews: true }

function SwitchSetting({ snapshot, field, blocked = false }: { snapshot: MatrixSnapshot; field: SwitchField; blocked?: boolean }) {
  const { locale } = useI18n()
  const label = switchLabels[locale][field]
  const setting = useMatrixDisplaySetting(snapshot, field)
  const { change, copy, notice, readonly } = setting
  const disabled = setting.disabled || blocked

  return (
    <div className="atum-settings-item">
      <SettingsRow
        control={
          <Switch
            aria-label={label}
            checked={snapshot.displayPreferences?.[field]?.value ?? SWITCH_DEFAULT[field]}
            disabled={disabled}
            onCheckedChange={value => void change(value)}
          />
        }
        help={switchHelp[locale][field]}
        title={label}
      />
      {(notice || readonly) && (
        <NoticeBand role="status" tone="notice">
          {notice ? copy[notice] : copy.readonly}
        </NoticeBand>
      )}
    </div>
  )
}

/**
 * Settings › Notifications: delivery, sound and message previews, rows of the section's card.
 * Previews only matter while banners are on, so that switch rests disabled when Notifications is off.
 */
export function MatrixNotificationSettings({ snapshot }: { snapshot: MatrixSnapshot }) {
  if (!snapshot.identity) {
    return null
  }

  if (!snapshot.displayPreferences?.notifications) {
    return <SettingsUnavailable />
  }

  return (
    <>
      {(['notifications', 'sound', 'notificationPreviews'] as const).map(field => (
        <SwitchSetting
          blocked={field === 'notificationPreviews' && snapshot.displayPreferences?.notifications?.value === false}
          field={field}
          key={`${snapshot.identity!.userId}:${snapshot.identity!.deviceId}:${field}`}
          snapshot={snapshot}
        />
      ))}
    </>
  )
}

/** Settings › General › Look: appearance and text size. */
export function MatrixDisplaySettings({ snapshot }: { snapshot: MatrixSnapshot }) {
  if (!snapshot.identity) {
    return null
  }

  if (!snapshot.displayPreferences) {
    return <SettingsUnavailable />
  }

  const scope = `${snapshot.identity.userId}:${snapshot.identity.deviceId}`

  return (
    <>
      {(['appearance', 'textSize'] as const).map(field => (
        <DisplaySetting field={field} key={`${scope}:${field}`} snapshot={snapshot} />
      ))}
    </>
  )
}
