import { useI18n } from '@/i18n'

/** Mattermost's search box beyond the operators the company copy already names: on:, exclusions, recent searches. */
export interface SearchExtrasCopy {
  on: string
  exclude: string
  wildcard: string
  recentSearches: string
  removeRecent(query: string): string
  people: string
  channels: string
}

const en: SearchExtrasCopy = {
  on: 'On a date',
  exclude: 'Leave out a word',
  wildcard: 'Words starting with',
  recentSearches: 'Recent searches',
  removeRecent: query => `Remove “${query}” from recent searches`,
  people: 'People',
  channels: 'Channels'
}

const vi: SearchExtrasCopy = {
  on: 'Vào ngày',
  exclude: 'Bỏ qua một từ',
  wildcard: 'Từ bắt đầu bằng',
  recentSearches: 'Tìm kiếm gần đây',
  removeRecent: query => `Xóa “${query}” khỏi tìm kiếm gần đây`,
  people: 'Mọi người',
  channels: 'Kênh'
}

const ja: SearchExtrasCopy = {
  on: '指定日',
  exclude: '語句を除外',
  wildcard: '前方一致',
  recentSearches: '最近の検索',
  removeRecent: query => `「${query}」を最近の検索から削除`,
  people: 'メンバー',
  channels: 'チャンネル'
}

const zh: SearchExtrasCopy = {
  on: '在某日',
  exclude: '排除某个词',
  wildcard: '以此开头的词',
  recentSearches: '最近搜索',
  removeRecent: query => `从最近搜索中移除“${query}”`,
  people: '成员',
  channels: '频道'
}

const zhHant: SearchExtrasCopy = {
  on: '在某日',
  exclude: '排除某個詞',
  wildcard: '以此開頭的詞',
  recentSearches: '最近搜尋',
  removeRecent: query => `從最近搜尋中移除「${query}」`,
  people: '成員',
  channels: '頻道'
}

export function searchExtrasCopy(locale: string): SearchExtrasCopy {
  return ({ vi, ja, zh, 'zh-hant': zhHant } as Record<string, SearchExtrasCopy>)[locale.toLowerCase()] ?? en
}

export function useSearchExtrasCopy(): SearchExtrasCopy {
  return searchExtrasCopy(useI18n().locale)
}
