import type { Locale } from '@/i18n'

/**
 * The app side panel's words (`panel.tsx`). They live in a copy module so the phone export can read them
 * (wave 4 phone catch-up): the iPhone's app pages draw `openIn`, `noScreens` and `failed` from the same table.
 */
export interface PanelWords {
  openIn: (app: string) => string
  back: string
  openInBrowser: string
  noScreens: string
  /** A page that lost its account link: back to the chat's connect card. */
  linkLabel: string
  linkMessage: (app: string) => string
  failed: string
  offline: string
}

export const panelCopy: Record<Locale, PanelWords> = {
  en: {
    openIn: app => `Open in ${app}`,
    back: 'Back',
    openInBrowser: 'Open in browser',
    noScreens: 'This app has no screens yet.',
    linkLabel: 'Back to chat',
    linkMessage: app => `Link ${app} in the chat to open this page.`,
    failed: 'Couldn’t open this page.',
    offline: 'You’re offline. This page will reopen when you’re online.'
  },
  vi: {
    openIn: app => `Mở trong ${app}`,
    back: 'Quay lại',
    openInBrowser: 'Mở trong trình duyệt',
    noScreens: 'Ứng dụng này chưa có màn hình nào.',
    linkLabel: 'Quay lại trò chuyện',
    linkMessage: app => `Liên kết ${app} trong trò chuyện để mở trang này.`,
    failed: 'Không mở được trang này.',
    offline: 'Bạn đang ngoại tuyến. Trang sẽ tự mở lại khi có mạng.'
  },
  ja: {
    openIn: app => `${app} で開く`,
    back: '戻る',
    openInBrowser: 'ブラウザで開く',
    noScreens: 'このアプリにはまだ画面がありません。',
    linkLabel: 'チャットに戻る',
    linkMessage: app => `チャットで ${app} を連携すると、このページを開けます。`,
    failed: 'このページを開けませんでした。',
    offline: 'オフラインです。接続が戻ると自動で開き直します。'
  },
  zh: {
    openIn: app => `在 ${app} 中打开`,
    back: '返回',
    openInBrowser: '在浏览器中打开',
    noScreens: '此应用还没有任何界面。',
    linkLabel: '返回聊天',
    linkMessage: app => `在聊天中关联 ${app} 即可打开此页面。`,
    failed: '无法打开此页面。',
    offline: '你已离线。联网后此页面会自动重新打开。'
  },
  'zh-hant': {
    openIn: app => `在 ${app} 中開啟`,
    back: '返回',
    openInBrowser: '在瀏覽器中開啟',
    noScreens: '此應用程式還沒有任何畫面。',
    linkLabel: '返回聊天',
    linkMessage: app => `在聊天中連結 ${app} 即可開啟此頁面。`,
    failed: '無法開啟此頁面。',
    offline: '你已離線。連線後此頁面會自動重新開啟。'
  }
}
