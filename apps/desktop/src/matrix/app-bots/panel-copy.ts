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
  forward: string
  reload: string
  slow: string
  retry: string
  openedInBrowser: string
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
    offline: 'You’re offline. This page will reopen when you’re online.',
    forward: 'Forward',
    reload: 'Reload',
    slow: 'Still loading…',
    retry: 'Try again',
    openedInBrowser: 'Opened in browser'
  },
  vi: {
    openIn: app => `Mở trong ${app}`,
    back: 'Quay lại',
    openInBrowser: 'Mở trong trình duyệt',
    noScreens: 'Ứng dụng này chưa có màn hình nào.',
    linkLabel: 'Quay lại trò chuyện',
    linkMessage: app => `Liên kết ${app} trong trò chuyện để mở trang này.`,
    failed: 'Không mở được trang này.',
    offline: 'Bạn đang ngoại tuyến. Trang sẽ tự mở lại khi có mạng.',
    forward: 'Tiến tới',
    reload: 'Tải lại',
    slow: 'Vẫn đang tải…',
    retry: 'Thử lại',
    openedInBrowser: 'Đã mở trong trình duyệt'
  },
  ja: {
    openIn: app => `${app} で開く`,
    back: '戻る',
    openInBrowser: 'ブラウザで開く',
    noScreens: 'このアプリにはまだ画面がありません。',
    linkLabel: 'チャットに戻る',
    linkMessage: app => `チャットで ${app} を連携すると、このページを開けます。`,
    failed: 'このページを開けませんでした。',
    offline: 'オフラインです。接続が戻ると自動で開き直します。',
    forward: '進む',
    reload: '再読み込み',
    slow: '読み込み中…',
    retry: '再試行',
    openedInBrowser: 'ブラウザで開きました'
  },
  zh: {
    openIn: app => `在 ${app} 中打开`,
    back: '返回',
    openInBrowser: '在浏览器中打开',
    noScreens: '此应用还没有任何界面。',
    linkLabel: '返回聊天',
    linkMessage: app => `在聊天中关联 ${app} 即可打开此页面。`,
    failed: '无法打开此页面。',
    offline: '你已离线。联网后此页面会自动重新打开。',
    forward: '前进',
    reload: '重新加载',
    slow: '仍在加载…',
    retry: '重试',
    openedInBrowser: '已在浏览器中打开'
  },
  'zh-hant': {
    openIn: app => `在 ${app} 中開啟`,
    back: '返回',
    openInBrowser: '在瀏覽器中開啟',
    noScreens: '此應用程式還沒有任何畫面。',
    linkLabel: '返回聊天',
    linkMessage: app => `在聊天中連結 ${app} 即可開啟此頁面。`,
    failed: '無法開啟此頁面。',
    offline: '你已離線。連線後此頁面會自動重新開啟。',
    forward: '前進',
    reload: '重新載入',
    slow: '仍在載入…',
    retry: '重試',
    openedInBrowser: '已在瀏覽器中開啟'
  }
}

/**
 * The panel's standard Account and Settings sections (account-settings plan slice 1, §7). Every
 * string is generic: `app` is the catalog name, never a per-app string.
 *
 * EN and VI are locked by the copywriting owner (lane L0, slices 1 to 4 and R3); `ja`, `zh` and
 * `zh-hant` show English until translated. Three things stay distinct in every string:
 * the Atum connection, the chat permission, and the app's own sign-in (plan §2). Mutation outcomes
 * are only "done" or "couldn't confirm"; a failed read is a read state, never an outcome. Withdrawal
 * wording is neutral (R3-A3): it never says that open pages close or that messages stop.
 */
export interface ManageWords {
  /** appManage.section.account */
  sectionAccount: string
  /** appManage.section.settings */
  sectionSettings: string
  /** appManage.section.conversation (desktop, slice 4) */
  sectionConversation: string
  /** appManage.section.about (slice 2) */
  sectionAbout: string
  /** manage.row.unavailable.retry: a management row's signed launch was refused or failed (R3-A2). */
  rowUnavailable: string
  /** appManage.routeNeedsConnection: a management row's page needs the Atum connection first. */
  routeNeedsConnection: (app: string) => string
  about: {
    /** appManage.about.row */
    row: (app: string) => string
    /** appManage.about.title */
    title: string
    developer: string
    website: string
    privacy: string
    terms: string
    support: string
    /** appManage.about.opensInBrowser: accessible hint on each external link row. */
    opensInBrowser: string
  }
  /** Accessible row name: the row's label with its state, read together (§7 accessibility). */
  rowValue: (label: string, value: string) => string
  /** A home row's value while an action's outcome could not be confirmed (a state, not an action). */
  unconfirmedValue: string
  account: {
    /** appManage.account.row */
    row: string
    /** appManage.account.title */
    title: string
    /** appManage.account.explain.atumConnection */
    explainAtumConnection: (app: string) => string
    /** appManage.account.explain.appOwnSignIn */
    explainAppOwnSignIn: (app: string) => string
    /** appManage.account.manageInApp: the app's own account page (slice 3, only when received). */
    manageInApp: (app: string) => string
    state: {
      connected: string
      notConnected: string
      /** A Bot API app the person is not connected to through Atum. */
      notConnectedBotApi: string
      /** appManage.account.state.notConnectedBotApi.note: the app's own sign-in is separate. */
      notConnectedBotApiNote: (app: string) => string
      guest: string
      finishing: string
      needsAttention: string
      disconnected: string
      /** The provider's receipt of the unlink is still on its way (connection read). */
      cleanupPending: (app: string) => string
      /** The provider's receipt of the unlink could not be confirmed (connection read). */
      cleanupUnconfirmed: (app: string) => string
      loading: string
      cantCheck: string
    }
    staleNotice: string
    retry: string
    checkAgain: string
    /** appManage.account.connect: never linked, and the chat's Connect flow is reachable (slice 5). */
    connect: string
    /** appManage.account.reconnect: disconnected, and the chat's Connect flow is reachable (slice 5). */
    reconnect: string
    /** appManage.account.connectUnavailable: drawn instead of a disabled button (§4.4). */
    connectUnavailable: (app: string) => string
    /** appManage.account.connectInChat: the hand-off line beside Connect or Reconnect. */
    connectInChat: (app: string) => string
    /** Connect run from this screen (a Bot API app, whose chat has no setup card): the browser
     * sign-in, the person's own Confirm, then the link being made. */
    connecting: {
      waiting: (app: string) => string
      confirm: string
      confirmAction: string
      confirming: string
      cancel: string
      failed: string
      timedOut: string
    }
    disconnect: {
      action: string
      confirmTitle: (app: string) => string
      confirmBody: (app: string) => string
      keepsAppAccount: (app: string) => string
      guestAlsoWithdraws: (app: string) => string
      botApiStillKnown: (app: string) => string
      confirmAction: string
      done: (app: string) => string
      unknown: string
      notDone: (app: string) => string
      /** manage.disconnect.cleanup.confirmed: Atum's own sessions and this device's data, both confirmed. */
      cleanupConfirmed: (app: string) => string
      /** manage.disconnect.cleanup.pending: any cleanup the disconnect did not confirm. */
      cleanupPending: (app: string) => string
    }
  }
  settings: {
    /** appManage.settings.permissions (the row) */
    permissions: string
    /** appManage.settings.permissions.title */
    permissionsTitle: string
    /** appManage.settings.appSettings: the app's own settings page (slice 3, only when received). */
    appSettings: string
    consent: {
      label: string
      state: { allowed: string; notGiven: string; withdrawn: string; cantCheck: string }
      effect: {
        /** legacy_turn transport */
        chat: (app: string) => string
        /** bot_api transport */
        pages: (app: string) => string
        pagesMessagesStillSent: (app: string) => string
        /** guest-enabled bots */
        guest: (app: string) => string
      }
      disclosureVersion: (version: number) => string
      /** appManage.settings.consent.agreeAgain: not given or withdrawn, and the chat's consent flow is reachable. */
      agreeAgain: string
      /** appManage.settings.consent.agreeUnavailable: drawn instead of a disabled button (§4.4). */
      agreeUnavailable: (app: string) => string
      withdraw: {
        action: string
        confirmTitle: (app: string) => string
        confirmBodyChat: (app: string) => string
        confirmBodyPages: (app: string) => string
        confirmAction: string
        /** manage.permission.withdrawn.neutral */
        done: (app: string) => string
        /**
         * manage.permission.withdrawn.v2: only for a confirmed v2 launch profile once 0630 is live
         * (`withdrawnV2Shown`, R3-A3); never for an unknown or v1 profile.
         */
        doneV2: (app: string) => string
        unknown: string
        notDone: string
        /** manage.permission.cleanup.pending: this device's clean-up unconfirmed. */
        cleanupPending: (app: string) => string
      }
    }
  }
}

const manageEn: ManageWords = {
  sectionAccount: 'Account',
  sectionSettings: 'Settings',
  sectionConversation: 'Conversation',
  sectionAbout: 'About',
  rowUnavailable: 'Couldn’t open this page right now.',
  routeNeedsConnection: app => `Connect ${app} through Atum to open this page.`,
  about: {
    row: app => `About ${app}`,
    title: 'About',
    developer: 'Developer',
    website: 'Website',
    privacy: 'Privacy policy',
    terms: 'Terms',
    support: 'Support',
    opensInBrowser: 'Opens in browser'
  },
  rowValue: (label, value) => `${label}: ${value}`,
  unconfirmedValue: 'Couldn’t confirm',
  account: {
    row: 'Atum connection',
    title: 'Atum connection',
    explainAtumConnection: app => `The Atum connection links your Atum account to your account in ${app}.`,
    explainAppOwnSignIn: app =>
      `Signing in or out of ${app}, switching accounts and deleting your ${app} account happen inside ${app}. Atum doesn’t do these.`,
    manageInApp: app => `Manage account in ${app}`,
    state: {
      connected: 'Connected',
      notConnected: 'Not connected',
      notConnectedBotApi: 'Not connected through Atum',
      notConnectedBotApiNote: app => `${app} may still recognise you through its own sign-in.`,
      guest: 'Using as guest',
      finishing: 'Finishing setup',
      needsAttention: 'Needs attention',
      disconnected: 'Disconnected',
      cleanupPending: app => `Atum is still letting ${app} know about the disconnect.`,
      cleanupUnconfirmed: app => `Atum couldn’t confirm that ${app} was told about the disconnect.`,
      loading: 'Checking…',
      cantCheck: 'Can’t check right now'
    },
    staleNotice: 'This may be out of date.',
    retry: 'Try again',
    checkAgain: 'Check again',
    connect: 'Connect',
    reconnect: 'Reconnect',
    connectUnavailable: app => `You can’t connect ${app} from here right now.`,
    connectInChat: app => `Continue connecting ${app} in the chat.`,
    connecting: {
      waiting: app => `Sign in to ${app} in your browser, then come back here.`,
      confirm: 'Connect this account?',
      confirmAction: 'Confirm',
      confirming: 'Connecting…',
      cancel: 'Cancel',
      failed: 'Couldn’t connect. Try again.',
      timedOut: 'That took too long. Try again.'
    },
    disconnect: {
      action: 'Disconnect',
      confirmTitle: app => `Disconnect ${app}?`,
      confirmBody: app =>
        `Atum will end its connection to your ${app} account and start closing the sessions Atum holds for it.`,
      keepsAppAccount: app => `This doesn’t sign you out of ${app} or delete your ${app} account.`,
      guestAlsoWithdraws: app =>
        `This also withdraws ${app}’s chat permission. You can use ${app} as a guest again after you agree again.`,
      botApiStillKnown: app => `${app} may still recognise you in the chat through its own sign-in.`,
      confirmAction: 'Disconnect',
      done: app => `Atum ended its connection to ${app}.`,
      unknown: 'Atum couldn’t confirm the disconnect. Check again to see where it stands.',
      notDone: app => `Atum couldn’t confirm the disconnect, and ${app} still shows as connected. You can try again.`,
      cleanupConfirmed: app => `Atum closed its sessions for ${app}.`,
      cleanupPending: app => `Clean-up is still pending. Atum couldn’t confirm that all of its sessions for ${app} are closed.`
    }
  },
  settings: {
    permissions: 'Permissions',
    permissionsTitle: 'Permissions',
    appSettings: 'App settings',
    consent: {
      label: 'Chat permission',
      state: { allowed: 'Allowed', notGiven: 'Not given yet', withdrawn: 'Withdrawn', cantCheck: 'Can’t check right now' },
      effect: {
        chat: app => `${app} can reply to you in your chats in Atum.`,
        pages: app => `Atum can open ${app}’s pages for you.`,
        pagesMessagesStillSent: app => `Messages you send in the chat reach ${app} whether or not this is allowed.`,
        guest: app => `It also lets you use ${app} as a guest.`
      },
      disclosureVersion: version => `Agreement version ${version}`,
      agreeAgain: 'Agree again',
      agreeUnavailable: app => `You can’t allow ${app}’s chat permission from here right now.`,
      withdraw: {
        action: 'Withdraw permission',
        confirmTitle: app => `Withdraw ${app}’s chat permission?`,
        confirmBodyChat: app => `Atum will withdraw this permission. To use ${app} in your chats again, you’ll need to agree again.`,
        // Neutral in slice 1 (review R1 P2, plan R3-A3): no promise about pages until a v2 profile is known.
        confirmBodyPages: app => `Atum will withdraw this permission. Messages you send in the chat still reach ${app}.`,
        confirmAction: 'Withdraw',
        done: app => `Atum withdrew ${app}’s chat permission.`,
        doneV2: app => `Atum won’t open new pages for ${app} until you agree again.`,
        unknown: 'Atum couldn’t confirm the withdrawal. Check again to see where it stands.',
        notDone: 'Atum couldn’t confirm the withdrawal, and the permission still shows as allowed. You can try again.',
        cleanupPending: app =>
          `Clean-up on this device is still pending. Atum couldn’t confirm that its local page data for ${app} is cleared.`
      }
    }
  }
}

const manageVi: ManageWords = {
  sectionAccount: 'Tài khoản',
  sectionSettings: 'Cài đặt',
  sectionConversation: 'Cuộc trò chuyện',
  sectionAbout: 'Giới thiệu',
  rowUnavailable: 'Chưa mở được trang này lúc này.',
  routeNeedsConnection: app => `Kết nối ${app} qua Atum để mở trang này.`,
  about: {
    row: app => `Giới thiệu về ${app}`,
    title: 'Giới thiệu',
    developer: 'Nhà phát triển',
    website: 'Trang web',
    privacy: 'Chính sách quyền riêng tư',
    terms: 'Điều khoản',
    support: 'Hỗ trợ',
    opensInBrowser: 'Mở trong trình duyệt'
  },
  rowValue: (label, value) => `${label}: ${value}`,
  unconfirmedValue: 'Chưa xác nhận được',
  account: {
    row: 'Kết nối Atum',
    title: 'Kết nối Atum',
    explainAtumConnection: app => `Kết nối Atum liên kết tài khoản Atum với tài khoản của bạn trong ${app}.`,
    explainAppOwnSignIn: app =>
      `Việc đăng nhập, đăng xuất, đổi tài khoản và xóa tài khoản ${app} được thực hiện trong ${app}. Atum không làm những việc này.`,
    manageInApp: app => `Quản lý tài khoản trong ${app}`,
    state: {
      connected: 'Đã kết nối',
      notConnected: 'Chưa kết nối',
      notConnectedBotApi: 'Chưa kết nối qua Atum',
      notConnectedBotApiNote: app => `${app} vẫn có thể nhận ra bạn qua đăng nhập riêng của ${app}.`,
      guest: 'Đang dùng với tư cách khách',
      finishing: 'Đang hoàn tất thiết lập',
      needsAttention: 'Cần kiểm tra',
      disconnected: 'Đã ngắt kết nối',
      cleanupPending: app => `Atum vẫn đang báo cho ${app} biết về việc ngắt kết nối.`,
      cleanupUnconfirmed: app => `Atum chưa xác nhận được rằng ${app} đã nhận thông báo ngắt kết nối.`,
      loading: 'Đang kiểm tra…',
      cantCheck: 'Chưa kiểm tra được lúc này'
    },
    staleNotice: 'Thông tin này có thể đã cũ.',
    retry: 'Thử lại',
    checkAgain: 'Kiểm tra lại',
    connect: 'Kết nối',
    reconnect: 'Kết nối lại',
    connectUnavailable: app => `Hiện không thể kết nối ${app} từ đây.`,
    connectInChat: app => `Tiếp tục kết nối ${app} trong trò chuyện.`,
    connecting: {
      waiting: app => `Đăng nhập ${app} trên trình duyệt, rồi quay lại đây.`,
      confirm: 'Kết nối tài khoản này?',
      confirmAction: 'Xác nhận',
      confirming: 'Đang kết nối…',
      cancel: 'Hủy',
      failed: 'Chưa kết nối được. Bạn thử lại nhé.',
      timedOut: 'Đã chờ quá lâu. Bạn thử lại nhé.'
    },
    disconnect: {
      action: 'Ngắt kết nối',
      confirmTitle: app => `Ngắt kết nối ${app}?`,
      confirmBody: app =>
        `Atum sẽ kết thúc kết nối với tài khoản ${app} của bạn và bắt đầu đóng các phiên Atum đang giữ cho tài khoản đó.`,
      keepsAppAccount: app => `Việc này không đăng xuất bạn khỏi ${app} và không xóa tài khoản ${app} của bạn.`,
      guestAlsoWithdraws: app =>
        `Việc này cũng rút lại quyền trò chuyện của ${app}. Bạn có thể dùng ${app} với tư cách khách sau khi đồng ý lại.`,
      botApiStillKnown: app => `${app} vẫn có thể nhận ra bạn trong trò chuyện qua đăng nhập riêng của ${app}.`,
      confirmAction: 'Ngắt kết nối',
      done: app => `Atum đã ngắt kết nối với ${app}.`,
      unknown: 'Atum chưa xác nhận được việc ngắt kết nối. Hãy kiểm tra lại để xem tình trạng hiện tại.',
      notDone: app => `Atum chưa xác nhận được việc ngắt kết nối, và ${app} vẫn hiện là đã kết nối. Bạn có thể thử lại.`,
      cleanupConfirmed: app => `Atum đã đóng các phiên Atum giữ cho ${app}.`,
      cleanupPending: app =>
        `Việc dọn dẹp vẫn đang chờ. Atum chưa xác nhận được rằng mọi phiên Atum giữ cho ${app} đều đã đóng.`
    }
  },
  settings: {
    permissions: 'Quyền',
    permissionsTitle: 'Quyền',
    appSettings: 'Cài đặt ứng dụng',
    consent: {
      label: 'Quyền trò chuyện',
      state: { allowed: 'Đã cho phép', notGiven: 'Chưa cho phép', withdrawn: 'Đã rút lại', cantCheck: 'Chưa kiểm tra được lúc này' },
      effect: {
        chat: app => `${app} có thể trả lời bạn trong các cuộc trò chuyện trên Atum.`,
        pages: app => `Atum có thể mở các trang của ${app} cho bạn.`,
        pagesMessagesStillSent: app => `Tin nhắn bạn gửi trong trò chuyện vẫn đến ${app}, dù quyền này có được cho phép hay không.`,
        guest: app => `Quyền này cũng cho phép bạn dùng ${app} với tư cách khách.`
      },
      disclosureVersion: version => `Phiên bản thỏa thuận ${version}`,
      agreeAgain: 'Đồng ý lại',
      agreeUnavailable: app => `Hiện không thể cho phép quyền trò chuyện của ${app} từ đây.`,
      withdraw: {
        action: 'Rút lại quyền',
        confirmTitle: app => `Rút lại quyền trò chuyện của ${app}?`,
        confirmBodyChat: app => `Atum sẽ rút lại quyền này. Để dùng lại ${app} trong trò chuyện, bạn cần đồng ý lại.`,
        confirmBodyPages: app => `Atum sẽ rút lại quyền này. Tin nhắn bạn gửi trong trò chuyện vẫn đến ${app}.`,
        confirmAction: 'Rút lại',
        done: app => `Atum đã rút lại quyền trò chuyện của ${app}.`,
        doneV2: app => `Atum sẽ không mở trang mới của ${app} cho đến khi bạn đồng ý lại.`,
        unknown: 'Atum chưa xác nhận được việc rút lại quyền. Hãy kiểm tra lại để xem tình trạng hiện tại.',
        notDone: 'Atum chưa xác nhận được việc rút lại quyền, và quyền này vẫn hiện là đã cho phép. Bạn có thể thử lại.',
        cleanupPending: app =>
          `Việc dọn dẹp trên thiết bị này vẫn đang chờ. Atum chưa xác nhận được rằng dữ liệu trang cục bộ của Atum cho ${app} đã được xóa.`
      }
    }
  }
}

/** Locked VI and EN (lane L0); ja, zh and zh-hant read English until translated. */
export const manageCopy: Record<Locale, ManageWords> = {
  en: manageEn,
  vi: manageVi,
  ja: manageEn,
  zh: manageEn,
  'zh-hant': manageEn
}
