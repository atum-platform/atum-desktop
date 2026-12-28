import { type Locale, useI18n } from '@/i18n'

export interface RosterCreateButtonCopy {
  addFriendTitle: string
  assistants: string
  filterAll: string
  filterFavourites: string
  filterLowPriority: string
  filterMenu: string
  filterUnread: string
  groups: string
  newAssistant: string
  people: string
}

const COPY: Record<Locale, RosterCreateButtonCopy> = {
  vi: {
    addFriendTitle: 'Thêm liên hệ',
    assistants: 'Trợ lý',
    filterAll: 'Tất cả',
    filterFavourites: 'Yêu thích',
    filterLowPriority: 'Ưu tiên thấp',
    filterMenu: 'Lọc',
    filterUnread: 'Chưa đọc',
    groups: 'Nhóm',
    newAssistant: 'Trợ lý mới',
    people: 'Mọi người'
  },
  en: {
    addFriendTitle: 'Add contacts',
    assistants: 'Assistants',
    filterAll: 'All',
    filterFavourites: 'Favourites',
    filterLowPriority: 'Low priority',
    filterMenu: 'Filter',
    filterUnread: 'Unread',
    groups: 'Groups',
    newAssistant: 'New assistant',
    people: 'People'
  },
  ja: {
    addFriendTitle: '連絡先を追加',
    assistants: 'アシスタント',
    filterAll: 'すべて',
    filterFavourites: 'お気に入り',
    filterLowPriority: '低優先度',
    filterMenu: 'フィルター',
    filterUnread: '未読',
    groups: 'グループ',
    newAssistant: '新しいアシスタント',
    people: '人'
  },
  zh: {
    addFriendTitle: '添加联系人',
    assistants: '助手',
    filterAll: '全部',
    filterFavourites: '收藏',
    filterLowPriority: '低优先级',
    filterMenu: '筛选',
    filterUnread: '未读',
    groups: '群组',
    newAssistant: '新建助手',
    people: '联系人'
  },
  'zh-hant': {
    addFriendTitle: '新增聯絡人',
    assistants: '助理',
    filterAll: '全部',
    filterFavourites: '我的最愛',
    filterLowPriority: '低優先順序',
    filterMenu: '篩選',
    filterUnread: '未讀',
    groups: '群組',
    newAssistant: '新增助理',
    people: '聯絡人'
  }
}

export function rosterCreateButtonCopy(locale: Locale): RosterCreateButtonCopy {
  return COPY[locale] ?? COPY.en
}

export function useRosterCreateButtonCopy(): RosterCreateButtonCopy {
  return rosterCreateButtonCopy(useI18n().locale)
}
