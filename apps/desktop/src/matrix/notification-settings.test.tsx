import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import { matrixNotificationCopy } from '../../shared/matrix-notification-copy'

import { MatrixNotificationSettings } from './display-settings'
import { MatrixNotificationPolicySettings } from './notification-policy-settings'

const identity = { userId: '@alice:test', deviceId: 'ONE' }

function snapshot(
  notifications = true,
  sound = true,
  current = identity,
  state: MatrixSnapshot['state'] = 'ready',
  notificationPreviews = true
): MatrixSnapshot {
  return {
    state,
    identity: current,
    error: null,
    rooms: [],
    roomId: null,
    messages: [],
    displayPreferences: {
      appearance: { value: 'system', writable: true },
      textSize: { value: 100, writable: true },
      notifications: { value: notifications, writable: true },
      sound: { value: sound, writable: true },
      notificationPreviews: { value: notificationPreviews, writable: true }
    },
    notificationPolicy: {
      version: 1,
      accountLevel: 'mentions',
      quietHours: { enabled: false, startMinute: 1_320, endMinute: 420, timeZone: 'Asia/Ho_Chi_Minh' },
      channelOverrides: {},
      threadOverrides: {},
      writable: true
    }
  }
}

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(window, 'atumMatrix')
})

function fixture() {
  const command = vi.fn(async () => null)
  window.atumMatrix = { command } as unknown as MatrixUiBridge

  const view = (s: MatrixSnapshot) => (
    <StrictMode>
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixNotificationSettings snapshot={s} />
        <MatrixNotificationPolicySettings snapshot={s} />
      </I18nProvider>
    </StrictMode>
  )

  const rendered = render(view(snapshot()))

  return { command, update: (s: MatrixSnapshot) => rendered.rerender(view(s)) }
}

it('uses independent glass switches and sync confirmation instead of optimistic changes or localStorage', async () => {
  const f = fixture()
  const notifications = screen.getByRole('switch', { name: 'Notifications' }) as HTMLButtonElement
  const sound = screen.getByRole('switch', { name: 'Sounds' }) as HTMLButtonElement
  fireEvent.click(notifications)
  await waitFor(() =>
    expect(f.command).toHaveBeenCalledExactlyOnceWith({
      kind: 'displayPreference',
      identity,
      field: 'notifications',
      value: false
    })
  )
  expect(notifications.getAttribute('aria-checked')).toBe('true')
  expect(notifications.disabled).toBe(true)
  expect(sound.disabled).toBe(false)
  f.update(snapshot(false))
  await waitFor(() => expect(notifications.disabled).toBe(false))
  expect(notifications.getAttribute('aria-checked')).toBe('false')
  fireEvent.click(sound)
  await waitFor(() =>
    expect(f.command).toHaveBeenLastCalledWith({ kind: 'displayPreference', identity, field: 'sound', value: false })
  )
  f.update(snapshot(false, false))
  await waitFor(() => expect(sound.disabled).toBe(false))
  expect(sound.getAttribute('aria-checked')).toBe('false')
})

it('offers retry on failed save, refuses offline writes and never paints a late failure onto the next identity', async () => {
  const f = fixture()
  f.command.mockRejectedValueOnce(new Error('offline'))
  fireEvent.click(screen.getByRole('switch', { name: 'Sounds' }))
  expect(await screen.findByText('Could not save this setting. Try again.')).toBeTruthy()
  let reject!: (error: Error) => void
  f.command.mockImplementationOnce(() => new Promise((_resolve, fail) => (reject = fail)))
  fireEvent.click(screen.getByRole('switch', { name: 'Sounds' }))
  f.update(snapshot(true, true, { ...identity, userId: '@bob:test' }))
  await act(async () => reject(new Error('late')))
  expect(screen.queryByText('Could not save this setting. Try again.')).toBeNull()
  f.update(snapshot(true, true, identity, 'offline'))
  const control = screen.getByRole('switch', { name: 'Notifications' }) as HTMLButtonElement
  expect(control.disabled).toBe(true)
  fireEvent.click(control)
  expect(f.command).toHaveBeenCalledTimes(2)
})

it('saves portable quiet hours with their IANA time zone and reveals the daily window after sync', async () => {
  const f = fixture()
  const quiet = screen.getByRole('switch', { name: 'Quiet hours' })
  fireEvent.click(quiet)
  await waitFor(() => expect(f.command).toHaveBeenLastCalledWith({
    kind: 'notificationPolicy',
    identity,
    scope: 'quietHours',
    quietHours: { enabled: true, startMinute: 1_320, endMinute: 420, timeZone: 'Asia/Ho_Chi_Minh' }
  }))

  const next = snapshot()
  next.notificationPolicy!.quietHours.enabled = true
  f.update(next)
  expect(screen.getByLabelText('From')).toHaveProperty('value', '22:00')
  expect(screen.getByLabelText('Until')).toHaveProperty('value', '07:00')
  expect(screen.getByRole('combobox', { name: 'Time zone' }).textContent).toContain('Asia/Ho_Chi_Minh')
  expect(screen.getByRole('combobox', { name: 'Team space thread messages' }).textContent).toContain('Mentions & replies')
})

it('shows message previews right below Sounds, saves an opt-out after sync, and rests disabled while notifications are off', async () => {
  const f = fixture()
  const switches = screen.getAllByRole('switch').map(each => each.getAttribute('aria-label'))

  expect(switches.slice(0, 3)).toEqual(['Notifications', 'Sounds', 'Show message previews'])
  expect(screen.getByText('Show message text in banners. When off, banners only say who sent it.')).toBeTruthy()
  const previews = screen.getByRole('switch', { name: 'Show message previews' }) as HTMLButtonElement

  expect(previews.getAttribute('aria-checked')).toBe('true')
  expect(previews.disabled).toBe(false)
  fireEvent.click(previews)
  await waitFor(() => expect(f.command).toHaveBeenLastCalledWith({
    kind: 'displayPreference',
    identity,
    field: 'notificationPreviews',
    value: false
  }))
  // Never optimistic: the switch waits for the synced value.
  expect(previews.getAttribute('aria-checked')).toBe('true')
  f.update(snapshot(true, true, identity, 'ready', false))
  await waitFor(() => expect(previews.disabled).toBe(false))
  expect(previews.getAttribute('aria-checked')).toBe('false')

  // Previews only matter while banners are on.
  f.update(snapshot(false, true, identity, 'ready', true))
  await waitFor(() => expect(previews.disabled).toBe(true))
  fireEvent.click(previews)
  expect(f.command).toHaveBeenCalledTimes(1)
  expect((screen.getByRole('switch', { name: 'Sounds' }) as HTMLButtonElement).disabled).toBe(false)
})

it('defaults message previews on for an account that never chose', () => {
  const s = snapshot()
  delete s.displayPreferences!.notificationPreviews
  window.atumMatrix = { command: vi.fn(async () => null) } as unknown as MatrixUiBridge
  render(
    <I18nProvider configClient={null} initialLocale="en">
      <MatrixNotificationSettings snapshot={s} />
    </I18nProvider>
  )
  const previews = screen.getByRole('switch', { name: 'Show message previews' }) as HTMLButtonElement

  expect(previews.getAttribute('aria-checked')).toBe('true')
  // The row is drawn but cannot write a preference the account does not carry yet.
  expect(previews.disabled).toBe(true)
})

it('says quiet hours silence banners and sounds from every chat, not only Team space', () => {
  fixture()

  expect(screen.getByText('Silence banners and sounds from all chats during this daily window.')).toBeTruthy()

  for (const locale of ['en', 'vi', 'ja', 'zh', 'zh-hant'] as const) {
    const help = matrixNotificationCopy(locale).quietHoursHelp

    expect(help).not.toMatch(/Team space|Không gian nhóm|チームスペース|团队空间|團隊空間/u)
  }
})

it.each([
  ['vi', 'Hiện nội dung xem trước tin nhắn', 'Tắt biểu ngữ và âm thanh của mọi cuộc trò chuyện trong khung giờ này mỗi ngày.'],
  ['ja', 'メッセージのプレビューを表示', '毎日この時間帯は、すべてのチャットのバナーと音を停止します。'],
  ['zh', '显示消息预览', '每天在此时段关闭所有聊天的横幅和声音。'],
  ['zh-hant', '顯示訊息預覽', '每天在此時段關閉所有聊天的橫幅和聲音。']
] as const)('speaks %s throughout the notification settings, with no English left behind', (locale, previews, quiet) => {
  window.atumMatrix = { command: vi.fn(async () => null) } as unknown as MatrixUiBridge

  const { container } = render(
    <I18nProvider configClient={null} initialLocale={locale as Locale}>
      <MatrixNotificationSettings snapshot={snapshot()} />
      <MatrixNotificationPolicySettings snapshot={snapshot()} />
    </I18nProvider>
  )

  expect(screen.getByRole('switch', { name: previews })).toBeTruthy()
  expect(screen.getByText(quiet)).toBeTruthy()
  const text = container.textContent ?? ''

  for (const english of ['Notifications', 'Sounds', 'Show message previews', 'banners', 'Quiet hours', 'Team space', 'Mentions']) {
    expect(text).not.toContain(english)
  }

  if (locale !== 'vi') {
    // Japanese and Chinese screens carry no Latin words at all, save the product's name.
    expect(text.replaceAll('Atum', '')).not.toMatch(/[A-Za-z]{3,}/u)
  }
})
