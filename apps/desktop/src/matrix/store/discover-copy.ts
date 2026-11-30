import type { DiscoverAppState, DiscoverItemState } from './discover-sections'
import type { StoreLocale } from './store-copy'

/**
 * Discover's own words (owner 2026-11-29, "A for Discover"): one line under each title, the
 * section labels that say an entry's state, and the app sheet. Five locales, changed together.
 * Everything else (shelf names, prices, Get/Open) stays in store-copy.ts.
 */
export interface DiscoverCopy {
  /** One line under each page's title. */
  lead: { home: string; apps: string; agents: string; skills: string; pets: string; purchased: string }
  /** The sidebar's last shelf, below the separator: what the person has. */
  yours: string
  seeAll: string
  /** "See all apps", for screen readers: the visible words are only "See all". */
  seeAllOf: (shelf: string) => string
  /** The shelf chips when the sidebar is folded away. */
  shelvesLabel: string
  appSection: Record<DiscoverAppState, string>
  itemSection: Record<DiscoverItemState, string>
  /** An app row's action when the app is not in the person's chats yet. */
  add: string
  /** The app sheet's primary button. */
  openChat: string
  addToAtum: string
  /** A monthly price on a button: "39,000 / mo". */
  perMonth: string
  whatItDoes: (name: string) => string
  answersInGroups: string
  answersInChat: string
  seesOnlySent: string
  usesYourAccount: (name: string) => string
  showInSidebar: string
  madeBy: string
  madeByAtum: string
  madeByPartner: string
}

const en: DiscoverCopy = {
  lead: {
    home: 'Apps, assistants and skills for your chats.',
    apps: 'Apps you chat with, right in Atum.',
    agents: 'Assistants you can hire, each with its own chat.',
    skills: 'New things your assistants can do.',
    pets: 'Companions that keep you company.',
    purchased: 'Everything you got, and how it’s going.'
  },
  yours: 'Yours',
  seeAll: 'See all',
  seeAllOf: shelf => `See all ${shelf.toLowerCase()}`,
  shelvesLabel: 'Shelves',
  appSection: {
    in_chats: 'In your chats',
    add: 'Add to Atum',
    coming_soon: 'Coming soon',
    unavailable: 'Not available right now'
  },
  itemSection: { ready: 'Ready to use', available: 'Available', coming_soon: 'Coming soon' },
  add: 'Add',
  openChat: 'Open chat',
  addToAtum: 'Add to Atum',
  perMonth: '/ mo',
  whatItDoes: name => `What ${name} does`,
  answersInGroups: 'Answers in its chat and in groups you add it to',
  answersInChat: 'Answers in its own chat',
  seesOnlySent: 'Sees only what you send it',
  usesYourAccount: name => `Works with your ${name} account`,
  showInSidebar: 'Show in sidebar',
  madeBy: 'Made by',
  madeByAtum: 'Atum',
  madeByPartner: 'Atum partner'
}

const vi: DiscoverCopy = {
  lead: {
    home: 'Ứng dụng, trợ lý và kỹ năng cho các cuộc trò chuyện của bạn.',
    apps: 'Ứng dụng bạn trò chuyện cùng, ngay trong Atum.',
    agents: 'Trợ lý bạn có thể thuê, mỗi trợ lý có cuộc trò chuyện riêng.',
    skills: 'Những việc mới trợ lý của bạn làm được.',
    pets: 'Những người bạn nhỏ luôn ở bên bạn.',
    purchased: 'Mọi thứ bạn đã nhận và tình trạng của chúng.'
  },
  yours: 'Của bạn',
  seeAll: 'Xem tất cả',
  seeAllOf: shelf => `Xem tất cả ${shelf.toLowerCase()}`,
  shelvesLabel: 'Các mục',
  appSection: {
    in_chats: 'Trong trò chuyện của bạn',
    add: 'Thêm vào Atum',
    coming_soon: 'Sắp có',
    unavailable: 'Tạm thời chưa dùng được'
  },
  itemSection: { ready: 'Sẵn sàng dùng', available: 'Có thể nhận', coming_soon: 'Sắp có' },
  add: 'Thêm',
  openChat: 'Mở trò chuyện',
  addToAtum: 'Thêm vào Atum',
  perMonth: '/ tháng',
  whatItDoes: name => `${name} làm gì`,
  answersInGroups: 'Trả lời trong cuộc trò chuyện riêng và trong nhóm bạn thêm vào',
  answersInChat: 'Trả lời trong cuộc trò chuyện riêng',
  seesOnlySent: 'Chỉ thấy những gì bạn gửi',
  usesYourAccount: name => `Dùng tài khoản ${name} của bạn`,
  showInSidebar: 'Hiện ở thanh bên',
  madeBy: 'Nhà phát triển',
  madeByAtum: 'Atum',
  madeByPartner: 'Đối tác của Atum'
}

const ja: DiscoverCopy = {
  lead: {
    home: 'チャットで使えるアプリ、アシスタント、スキル。',
    apps: 'Atum の中でそのまま話せるアプリ。',
    agents: '雇えるアシスタント。それぞれに専用のチャットがあります。',
    skills: 'アシスタントができる新しいこと。',
    pets: 'そばにいてくれる小さな仲間。',
    purchased: '入手したものと、その状況。'
  },
  yours: 'あなたのもの',
  seeAll: 'すべて表示',
  seeAllOf: shelf => `${shelf}をすべて表示`,
  shelvesLabel: '棚',
  appSection: {
    in_chats: 'チャットにある',
    add: 'Atum に追加',
    coming_soon: '近日公開',
    unavailable: '現在は利用できません'
  },
  itemSection: { ready: 'すぐ使える', available: '入手できる', coming_soon: '近日公開' },
  add: '追加',
  openChat: 'チャットを開く',
  addToAtum: 'Atum に追加',
  perMonth: '/ 月',
  whatItDoes: name => `${name} にできること`,
  answersInGroups: '専用チャットと、追加したグループで答えます',
  answersInChat: '専用チャットで答えます',
  seesOnlySent: 'あなたが送ったものだけを見ます',
  usesYourAccount: name => `あなたの ${name} アカウントと連携します`,
  showInSidebar: 'サイドバーに表示',
  madeBy: '提供元',
  madeByAtum: 'Atum',
  madeByPartner: 'Atum パートナー'
}

const zh: DiscoverCopy = {
  lead: {
    home: '可在聊天中使用的应用、助手和技能。',
    apps: '直接在 Atum 里与之聊天的应用。',
    agents: '可以雇用的助手，每位都有自己的聊天。',
    skills: '你的助手能做的新事情。',
    pets: '陪伴你的小伙伴。',
    purchased: '你获得的一切及其状态。'
  },
  yours: '你的',
  seeAll: '查看全部',
  seeAllOf: shelf => `查看全部${shelf}`,
  shelvesLabel: '货架',
  appSection: { in_chats: '在你的聊天中', add: '添加到 Atum', coming_soon: '即将推出', unavailable: '暂时无法使用' },
  itemSection: { ready: '可以使用', available: '可获取', coming_soon: '即将推出' },
  add: '添加',
  openChat: '打开聊天',
  addToAtum: '添加到 Atum',
  perMonth: '/ 月',
  whatItDoes: name => `${name} 能做什么`,
  answersInGroups: '在自己的聊天和你添加它的群组中回答',
  answersInChat: '在自己的聊天中回答',
  seesOnlySent: '只看到你发给它的内容',
  usesYourAccount: name => `使用你的 ${name} 账户`,
  showInSidebar: '在侧边栏显示',
  madeBy: '提供方',
  madeByAtum: 'Atum',
  madeByPartner: 'Atum 合作伙伴'
}

const zhHant: DiscoverCopy = {
  lead: {
    home: '可在聊天中使用的應用程式、助理和技能。',
    apps: '直接在 Atum 裡與之聊天的應用程式。',
    agents: '可以聘用的助理，每位都有自己的聊天。',
    skills: '你的助理能做的新事情。',
    pets: '陪伴你的小夥伴。',
    purchased: '你取得的一切及其狀態。'
  },
  yours: '你的',
  seeAll: '查看全部',
  seeAllOf: shelf => `查看全部${shelf}`,
  shelvesLabel: '貨架',
  appSection: { in_chats: '在你的聊天中', add: '加入 Atum', coming_soon: '即將推出', unavailable: '暫時無法使用' },
  itemSection: { ready: '可以使用', available: '可取得', coming_soon: '即將推出' },
  add: '加入',
  openChat: '打開聊天',
  addToAtum: '加入 Atum',
  perMonth: '/ 月',
  whatItDoes: name => `${name} 能做什麼`,
  answersInGroups: '在自己的聊天和你加入它的群組中回答',
  answersInChat: '在自己的聊天中回答',
  seesOnlySent: '只看到你傳給它的內容',
  usesYourAccount: name => `使用你的 ${name} 帳戶`,
  showInSidebar: '在側邊欄顯示',
  madeBy: '提供者',
  madeByAtum: 'Atum',
  madeByPartner: 'Atum 合作夥伴'
}

const copies: Record<StoreLocale, DiscoverCopy> = { en, vi, ja, zh, 'zh-hant': zhHant }

/** The window's locale ids are lower case (`zh-hant`); BCP 47 spelling (`zh-Hant`) reads the same. */
export function discoverCopy(locale: string): DiscoverCopy {
  return copies[locale.toLowerCase() as StoreLocale] ?? en
}
