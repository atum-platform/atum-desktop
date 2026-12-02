import { useI18n } from '@/i18n'

/** Mattermost's sidebar category words (sidebar_category_menu, sidebar_channel_menu), in Atum's five languages. */
export interface SidebarCategoriesCopy {
  categoryOptions(name: string): string
  rowOptions(name: string): string
  createCategory: string
  renameCategory: string
  deleteCategory: string
  muteCategory: string
  unmuteCategory: string
  markCategoryRead: string
  markReadConfirmTitle: string
  markReadConfirmBody(count: number): string
  markRead: string
  sort: string
  sortManual: string
  sortAlpha: string
  sortRecent: string
  show: string
  showAll: string
  showCount(count: number): string
  moveUp: string
  moveDown: string
  moveTo: string
  newCategory: string
  favorite: string
  unfavorite: string
  mute: string
  unmute: string
  nameLabel: string
  createTitle: string
  renameTitle: string
  create: string
  rename: string
  cancel: string
  deleteTitle(name: string): string
  deleteBody: string
  delete: string
  failed: string
  hiddenByLimit(count: number): string
}

const en: SidebarCategoriesCopy = {
  categoryOptions: name => `${name} category options`,
  rowOptions: name => `Options for ${name}`,
  createCategory: 'Create new category',
  renameCategory: 'Rename category',
  deleteCategory: 'Delete category',
  muteCategory: 'Mute category',
  unmuteCategory: 'Unmute category',
  markCategoryRead: 'Mark category as read',
  markReadConfirmTitle: 'Mark as read',
  markReadConfirmBody: count => `Mark ${count} conversations as read?`,
  markRead: 'Mark as read',
  sort: 'Sort',
  sortManual: 'Manually',
  sortAlpha: 'Alphabetically',
  sortRecent: 'Recent activity',
  show: 'Show',
  showAll: 'All direct messages',
  showCount: count => `${count} direct messages`,
  moveUp: 'Move category up',
  moveDown: 'Move category down',
  moveTo: 'Move to',
  newCategory: 'New category',
  favorite: 'Favorite',
  unfavorite: 'Unfavorite',
  mute: 'Mute',
  unmute: 'Unmute',
  nameLabel: 'Category name',
  createTitle: 'Create a new category',
  renameTitle: 'Rename category',
  create: 'Create',
  rename: 'Rename',
  cancel: 'Cancel',
  deleteTitle: name => `Delete ${name}?`,
  deleteBody: 'Its channels and direct messages go back to Channels and Direct messages. You stay in all of them.',
  delete: 'Delete',
  failed: 'Couldn’t change the sidebar. Try again.',
  hiddenByLimit: count => `${count} more in search`
}

const vi: SidebarCategoriesCopy = {
  categoryOptions: name => `Tùy chọn mục ${name}`,
  rowOptions: name => `Tùy chọn cho ${name}`,
  createCategory: 'Tạo mục mới',
  renameCategory: 'Đổi tên mục',
  deleteCategory: 'Xóa mục',
  muteCategory: 'Tắt tiếng mục',
  unmuteCategory: 'Bật tiếng mục',
  markCategoryRead: 'Đánh dấu cả mục là đã đọc',
  markReadConfirmTitle: 'Đánh dấu đã đọc',
  markReadConfirmBody: count => `Đánh dấu ${count} cuộc trò chuyện là đã đọc?`,
  markRead: 'Đánh dấu đã đọc',
  sort: 'Sắp xếp',
  sortManual: 'Thủ công',
  sortAlpha: 'Theo bảng chữ cái',
  sortRecent: 'Hoạt động gần đây',
  show: 'Hiển thị',
  showAll: 'Mọi tin nhắn trực tiếp',
  showCount: count => `${count} tin nhắn trực tiếp`,
  moveUp: 'Đưa mục lên',
  moveDown: 'Đưa mục xuống',
  moveTo: 'Chuyển đến',
  newCategory: 'Mục mới',
  favorite: 'Thêm vào Yêu thích',
  unfavorite: 'Bỏ khỏi Yêu thích',
  mute: 'Tắt tiếng',
  unmute: 'Bật tiếng',
  nameLabel: 'Tên mục',
  createTitle: 'Tạo mục mới',
  renameTitle: 'Đổi tên mục',
  create: 'Tạo',
  rename: 'Đổi tên',
  cancel: 'Hủy',
  deleteTitle: name => `Xóa ${name}?`,
  deleteBody: 'Các kênh và tin nhắn trực tiếp trong mục sẽ về lại Kênh và Tin nhắn trực tiếp. Bạn vẫn ở trong tất cả.',
  delete: 'Xóa',
  failed: 'Không đổi được thanh bên. Hãy thử lại.',
  hiddenByLimit: count => `Còn ${count} cuộc trò chuyện trong tìm kiếm`
}

const ja: SidebarCategoriesCopy = {
  categoryOptions: name => `${name} カテゴリーのオプション`,
  rowOptions: name => `${name} のオプション`,
  createCategory: '新しいカテゴリーを作成',
  renameCategory: 'カテゴリー名を変更',
  deleteCategory: 'カテゴリーを削除',
  muteCategory: 'カテゴリーをミュート',
  unmuteCategory: 'カテゴリーのミュートを解除',
  markCategoryRead: 'カテゴリーを既読にする',
  markReadConfirmTitle: '既読にする',
  markReadConfirmBody: count => `${count} 件の会話を既読にしますか？`,
  markRead: '既読にする',
  sort: '並べ替え',
  sortManual: '手動',
  sortAlpha: '名前順',
  sortRecent: '最近のアクティビティ',
  show: '表示',
  showAll: 'すべてのダイレクトメッセージ',
  showCount: count => `${count} 件のダイレクトメッセージ`,
  moveUp: 'カテゴリーを上へ',
  moveDown: 'カテゴリーを下へ',
  moveTo: '移動先',
  newCategory: '新しいカテゴリー',
  favorite: 'お気に入りに追加',
  unfavorite: 'お気に入りから外す',
  mute: 'ミュート',
  unmute: 'ミュート解除',
  nameLabel: 'カテゴリー名',
  createTitle: '新しいカテゴリーを作成',
  renameTitle: 'カテゴリー名を変更',
  create: '作成',
  rename: '変更',
  cancel: 'キャンセル',
  deleteTitle: name => `${name} を削除しますか？`,
  deleteBody: 'チャンネルとダイレクトメッセージは「チャンネル」と「ダイレクトメッセージ」に戻ります。参加状態は変わりません。',
  delete: '削除',
  failed: 'サイドバーを変更できませんでした。もう一度お試しください。',
  hiddenByLimit: count => `ほか ${count} 件は検索で表示`
}

const zh: SidebarCategoriesCopy = {
  categoryOptions: name => `${name} 分类选项`,
  rowOptions: name => `${name} 的选项`,
  createCategory: '新建分类',
  renameCategory: '重命名分类',
  deleteCategory: '删除分类',
  muteCategory: '将分类静音',
  unmuteCategory: '取消分类静音',
  markCategoryRead: '将分类标为已读',
  markReadConfirmTitle: '标为已读',
  markReadConfirmBody: count => `将 ${count} 个会话标为已读？`,
  markRead: '标为已读',
  sort: '排序',
  sortManual: '手动',
  sortAlpha: '按字母顺序',
  sortRecent: '最近活动',
  show: '显示',
  showAll: '全部私信',
  showCount: count => `${count} 条私信`,
  moveUp: '上移分类',
  moveDown: '下移分类',
  moveTo: '移至',
  newCategory: '新分类',
  favorite: '收藏',
  unfavorite: '取消收藏',
  mute: '静音',
  unmute: '取消静音',
  nameLabel: '分类名称',
  createTitle: '新建分类',
  renameTitle: '重命名分类',
  create: '创建',
  rename: '重命名',
  cancel: '取消',
  deleteTitle: name => `删除 ${name}？`,
  deleteBody: '其中的频道和私信会回到“频道”和“私信”。你仍在所有会话中。',
  delete: '删除',
  failed: '无法更改侧栏，请重试。',
  hiddenByLimit: count => `另有 ${count} 个可通过搜索找到`
}

const zhHant: SidebarCategoriesCopy = {
  categoryOptions: name => `${name} 分類選項`,
  rowOptions: name => `${name} 的選項`,
  createCategory: '新增分類',
  renameCategory: '重新命名分類',
  deleteCategory: '刪除分類',
  muteCategory: '將分類靜音',
  unmuteCategory: '取消分類靜音',
  markCategoryRead: '將分類標為已讀',
  markReadConfirmTitle: '標為已讀',
  markReadConfirmBody: count => `將 ${count} 個對話標為已讀？`,
  markRead: '標為已讀',
  sort: '排序',
  sortManual: '手動',
  sortAlpha: '依字母順序',
  sortRecent: '最近活動',
  show: '顯示',
  showAll: '全部私訊',
  showCount: count => `${count} 則私訊`,
  moveUp: '上移分類',
  moveDown: '下移分類',
  moveTo: '移至',
  newCategory: '新分類',
  favorite: '加入最愛',
  unfavorite: '從最愛移除',
  mute: '靜音',
  unmute: '取消靜音',
  nameLabel: '分類名稱',
  createTitle: '新增分類',
  renameTitle: '重新命名分類',
  create: '建立',
  rename: '重新命名',
  cancel: '取消',
  deleteTitle: name => `刪除 ${name}？`,
  deleteBody: '其中的頻道和私訊會回到「頻道」和「私訊」。你仍在所有對話中。',
  delete: '刪除',
  failed: '無法變更側欄，請再試一次。',
  hiddenByLimit: count => `另有 ${count} 個可透過搜尋找到`
}

export function sidebarCategoriesCopy(locale: string): SidebarCategoriesCopy {
  return ({ vi, ja, zh, 'zh-hant': zhHant } as Record<string, SidebarCategoriesCopy>)[locale.toLowerCase()] ?? en
}

export function useSidebarCategoriesCopy(): SidebarCategoriesCopy {
  return sidebarCategoriesCopy(useI18n().locale)
}
