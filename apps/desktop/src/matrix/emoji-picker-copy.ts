import { useI18n } from '@/i18n'

import type { EmojiGroup } from './emoji'

export interface EmojiPickerCopy {
  moreReactions: string
  search: string
  recent: string
  groups: Record<EmojiGroup, string>
  skinTone: string
  tones: readonly [string, string, string, string, string, string]
  none: string
  loading: string
}

const en: EmojiPickerCopy = {
  moreReactions: 'More reactions',
  search: 'Search emojis',
  recent: 'Recently used',
  groups: {
    smileys: 'Smileys & emotion', people: 'People & body', nature: 'Animals & nature', food: 'Food & drink',
    travel: 'Travel & places', activities: 'Activities', objects: 'Objects', symbols: 'Symbols', flags: 'Flags'
  },
  skinTone: 'Skin tone',
  tones: ['Default skin tone', 'Light skin tone', 'Medium-light skin tone', 'Medium skin tone', 'Medium-dark skin tone', 'Dark skin tone'],
  none: 'No emoji found',
  loading: 'Loading emoji…'
}

const vi: EmojiPickerCopy = {
  moreReactions: 'Thêm biểu cảm',
  search: 'Tìm biểu tượng cảm xúc',
  recent: 'Dùng gần đây',
  groups: {
    smileys: 'Mặt cười & cảm xúc', people: 'Con người & cơ thể', nature: 'Động vật & thiên nhiên', food: 'Đồ ăn & thức uống',
    travel: 'Du lịch & địa điểm', activities: 'Hoạt động', objects: 'Đồ vật', symbols: 'Ký hiệu', flags: 'Cờ'
  },
  skinTone: 'Màu da',
  tones: ['Màu da mặc định', 'Màu da sáng', 'Màu da sáng vừa', 'Màu da trung bình', 'Màu da sẫm vừa', 'Màu da sẫm'],
  none: 'Không tìm thấy biểu tượng nào',
  loading: 'Đang tải biểu tượng…'
}

const ja: EmojiPickerCopy = {
  moreReactions: 'その他のリアクション',
  search: '絵文字を検索',
  recent: '最近使った絵文字',
  groups: {
    smileys: '顔と感情', people: '人と体', nature: '動物と自然', food: '食べ物と飲み物',
    travel: '旅行と場所', activities: 'アクティビティ', objects: 'もの', symbols: '記号', flags: '旗'
  },
  skinTone: '肌の色',
  tones: ['標準の肌の色', '明るい肌の色', 'やや明るい肌の色', '中間の肌の色', 'やや濃い肌の色', '濃い肌の色'],
  none: '絵文字が見つかりません',
  loading: '絵文字を読み込んでいます…'
}

const zh: EmojiPickerCopy = {
  moreReactions: '更多回应',
  search: '搜索表情',
  recent: '最近使用',
  groups: {
    smileys: '笑脸与情感', people: '人物与身体', nature: '动物与自然', food: '食物与饮料',
    travel: '旅行与地点', activities: '活动', objects: '物品', symbols: '符号', flags: '旗帜'
  },
  skinTone: '肤色',
  tones: ['默认肤色', '浅肤色', '中浅肤色', '中等肤色', '中深肤色', '深肤色'],
  none: '未找到表情',
  loading: '正在加载表情…'
}

const zhHant: EmojiPickerCopy = {
  moreReactions: '更多回應',
  search: '搜尋表情符號',
  recent: '最近使用',
  groups: {
    smileys: '笑臉與情緒', people: '人物與身體', nature: '動物與自然', food: '食物與飲料',
    travel: '旅遊與地點', activities: '活動', objects: '物品', symbols: '符號', flags: '旗幟'
  },
  skinTone: '膚色',
  tones: ['預設膚色', '淺膚色', '中淺膚色', '中等膚色', '中深膚色', '深膚色'],
  none: '找不到表情符號',
  loading: '正在載入表情符號…'
}

export function emojiPickerCopy(locale: string): EmojiPickerCopy {
  return ({ vi, ja, zh, 'zh-hant': zhHant } as Record<string, EmojiPickerCopy>)[locale.toLowerCase()] ?? en
}

export function useEmojiPickerCopy(): EmojiPickerCopy {
  return emojiPickerCopy(useI18n().locale)
}
