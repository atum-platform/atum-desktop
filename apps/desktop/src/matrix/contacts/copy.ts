import { type Locale, useI18n } from '@/i18n'

/**
 * Personal Contacts (`atum.contacts/1`, `REQ-CONTACT-MANAGEMENT-01`) words, in all five desktop
 * locales. Every string is the locked Neon copy (`copy-contacts-v1-20261213`, 2026-12-13) verbatim
 * and NFC-normalized; nothing here is improvised. The mobile design export reads this table as
 * `src.matrix.contacts.copy.copies.*` (see `docs/personal-contacts-slice2-ui-1213.md`).
 *
 * `count` keeps the Desktop `{count}` placeholder exactly as locked; `formatContactsCount` fills it.
 * `relationshipPreset` words only prefill the free-text relationship field: they are not an enum.
 */
export interface PersonalContactsCopy {
  title: string
  searchPlaceholder: string
  addAction: string
  saveAction: string
  savedBadge: string
  editAction: string
  removeAction: string
  messageAction: string
  openCardAction: string
  cancelAction: string
  doneAction: string
  retryAction: string
  refreshAction: string
  count: string
  countOne: string
  privateHint: string
  aliasLabel: string
  aliasPlaceholder: string
  relationshipLabel: string
  relationshipPlaceholder: string
  relationshipHelper: string
  noteLabel: string
  notePlaceholder: string
  clearFieldAction: string
  findPersonTitle: string
  findPersonPlaceholder: string
  findPersonHint: string
  alreadySavedNotice: string
  emptyTitle: string
  emptyBody: string
  searchEmptyTitle: string
  searchEmptyBody: string
  loading: string
  staleBanner: string
  loadFailedTitle: string
  loadFailedBody: string
  subjectUnavailableBadge: string
  subjectUnavailableDetail: string
  removeConfirmTitle: string
  removeConfirmBody: string
  errorAliasTooLong: string
  errorRelationshipTooLong: string
  errorNoteTooLong: string
  errorInvalidCharacters: string
  errorNoChanges: string
  errorSubjectUnavailable: string
  errorLimitReached: string
  errorConflictUpdated: string
  errorConflictRemoved: string
  errorRateLimited: string
  errorUnavailable: string
  errorReauth: string
  chatInfoSectionTitle: string
  chatInfoSavePrompt: string
  chatInfoEditPrompt: string
  relationshipPreset: {
    friend: string
    family: string
    colleague: string
    partner: string
    client: string
    advisor: string
  }
}

/** The suggestion chips, in the locked order. */
export const PERSONAL_CONTACT_RELATIONSHIP_PRESETS = ['friend', 'family', 'colleague', 'partner', 'client', 'advisor'] as const

export type PersonalContactRelationshipPreset = (typeof PERSONAL_CONTACT_RELATIONSHIP_PRESETS)[number]

const copies: Record<Locale, PersonalContactsCopy> = {
  en: {
    title: 'Contacts',
    searchPlaceholder: 'Search contacts',
    addAction: 'Add contact',
    saveAction: 'Save contact',
    savedBadge: 'Saved',
    editAction: 'Edit',
    removeAction: 'Remove contact',
    messageAction: 'Message',
    openCardAction: 'View contact',
    cancelAction: 'Cancel',
    doneAction: 'Save',
    retryAction: 'Try again',
    refreshAction: 'Refresh',
    count: '{count} contacts',
    countOne: '1 contact',
    privateHint: 'Only you can see your saved contacts, relationships, and notes.',
    aliasLabel: 'Name',
    aliasPlaceholder: 'How you call this person',
    relationshipLabel: 'Relationship',
    relationshipPlaceholder: 'e.g. Friend, Co-founder, Mom',
    relationshipHelper: 'Who this person is to you, in your own words.',
    noteLabel: 'Private note',
    notePlaceholder: 'Add a note only you can see',
    clearFieldAction: 'Clear',
    findPersonTitle: 'Add contact',
    findPersonPlaceholder: 'Name, @handle, or email',
    findPersonHint: 'Find someone on Atum to save them to your personal contacts.',
    alreadySavedNotice: 'Already in your contacts.',
    emptyTitle: 'No saved contacts yet',
    emptyBody: 'Save people you talk to with a relationship and private note so you can find them quickly.',
    searchEmptyTitle: 'No matching contacts',
    searchEmptyBody: 'Try another name, @handle, or relationship.',
    loading: 'Loading contacts…',
    staleBanner: 'Showing saved contacts from earlier. Couldn’t refresh right now.',
    loadFailedTitle: 'Couldn’t load contacts',
    loadFailedBody: 'Check your connection and try again.',
    subjectUnavailableBadge: 'Account unavailable',
    subjectUnavailableDetail: 'This account is currently unavailable. You can still edit or remove this contact.',
    removeConfirmTitle: 'Remove this contact?',
    removeConfirmBody: 'Their saved name, relationship, and private note will be removed from your contacts. Your chats will not be affected.',
    errorAliasTooLong: 'Name must be 120 characters or fewer.',
    errorRelationshipTooLong: 'Relationship must be 64 characters or fewer.',
    errorNoteTooLong: 'Note must be 1,000 characters or fewer.',
    errorInvalidCharacters: 'Remove unsupported special or formatting characters and try again.',
    errorNoChanges: 'Make a change before saving.',
    errorSubjectUnavailable: 'This person can’t be added to your contacts right now.',
    errorLimitReached: 'You’ve reached the limit of 500 saved contacts. Remove one to add another.',
    errorConflictUpdated: 'This contact was updated on another device. We loaded the latest version.',
    errorConflictRemoved: 'This contact was removed on another device.',
    errorRateLimited: 'Too many changes right now. Please wait a moment and try again.',
    errorUnavailable: 'Couldn’t reach Contacts right now. Please try again.',
    errorReauth: 'Sign in again to update your contacts.',
    chatInfoSectionTitle: 'Personal contact',
    chatInfoSavePrompt: 'Save to Contacts',
    chatInfoEditPrompt: 'Edit contact details',
    relationshipPreset: {
      friend: 'Friend',
      family: 'Family',
      colleague: 'Colleague',
      partner: 'Partner',
      client: 'Client',
      advisor: 'Advisor'
    }
  },
  vi: {
    title: 'Danh bạ',
    searchPlaceholder: 'Tìm trong danh bạ',
    addAction: 'Thêm liên hệ',
    saveAction: 'Lưu liên hệ',
    savedBadge: 'Đã lưu',
    editAction: 'Chỉnh sửa',
    removeAction: 'Xóa liên hệ',
    messageAction: 'Nhắn tin',
    openCardAction: 'Xem liên hệ',
    cancelAction: 'Hủy',
    doneAction: 'Lưu',
    retryAction: 'Thử lại',
    refreshAction: 'Làm mới',
    count: '{count} liên hệ',
    countOne: '1 liên hệ',
    privateHint: 'Chỉ mình bạn nhìn thấy danh bạ, mối quan hệ và ghi chú đã lưu.',
    aliasLabel: 'Tên gợi nhớ',
    aliasPlaceholder: 'Cách bạn gọi người này',
    relationshipLabel: 'Mối quan hệ',
    relationshipPlaceholder: 'VD: Bạn thân, Đồng sáng lập, Mẹ',
    relationshipHelper: 'Người này là gì với bạn, theo cách gọi của riêng bạn.',
    noteLabel: 'Ghi chú riêng',
    notePlaceholder: 'Thêm ghi chú chỉ mình bạn thấy',
    clearFieldAction: 'Xóa',
    findPersonTitle: 'Thêm liên hệ',
    findPersonPlaceholder: 'Tên, @handle hoặc email',
    findPersonHint: 'Tìm người trên Atum để lưu vào danh bạ cá nhân của bạn.',
    alreadySavedNotice: 'Người này đã có trong danh bạ của bạn.',
    emptyTitle: 'Chưa có liên hệ nào',
    emptyBody: 'Lưu những người bạn hay trò chuyện cùng mối quan hệ và ghi chú riêng để tìm lại nhanh hơn.',
    searchEmptyTitle: 'Không tìm thấy liên hệ phù hợp',
    searchEmptyBody: 'Hãy thử tên, @handle hoặc mối quan hệ khác.',
    loading: 'Đang tải danh bạ…',
    staleBanner: 'Đang hiển thị danh bạ đã tải trước đó. Hiện chưa thể làm mới.',
    loadFailedTitle: 'Không thể tải danh bạ',
    loadFailedBody: 'Hãy kiểm tra kết nối rồi thử lại.',
    subjectUnavailableBadge: 'Tài khoản không khả dụng',
    subjectUnavailableDetail: 'Tài khoản này hiện không khả dụng. Bạn vẫn có thể chỉnh sửa hoặc xóa liên hệ này.',
    removeConfirmTitle: 'Xóa liên hệ này?',
    removeConfirmBody: 'Tên gợi nhớ, mối quan hệ và ghi chú riêng của họ sẽ bị xóa khỏi danh bạ. Các cuộc trò chuyện của bạn sẽ không bị ảnh hưởng.',
    errorAliasTooLong: 'Tên gợi nhớ tối đa 120 ký tự.',
    errorRelationshipTooLong: 'Mối quan hệ tối đa 64 ký tự.',
    errorNoteTooLong: 'Ghi chú tối đa 1.000 ký tự.',
    errorInvalidCharacters: 'Hãy xóa các ký tự đặc biệt hoặc định dạng không được hỗ trợ rồi thử lại.',
    errorNoChanges: 'Hãy thay đổi thông tin trước khi lưu.',
    errorSubjectUnavailable: 'Hiện không thể thêm người này vào danh bạ của bạn.',
    errorLimitReached: 'Bạn đã đạt giới hạn 500 liên hệ đã lưu. Hãy xóa bớt một liên hệ để thêm mới.',
    errorConflictUpdated: 'Liên hệ này vừa được cập nhật trên thiết bị khác. Chúng tôi đã tải bản mới nhất.',
    errorConflictRemoved: 'Liên hệ này đã bị xóa trên thiết bị khác.',
    errorRateLimited: 'Bạn vừa thực hiện quá nhiều thay đổi. Vui lòng đợi một chút rồi thử lại.',
    errorUnavailable: 'Hiện không thể kết nối tới Danh bạ. Vui lòng thử lại.',
    errorReauth: 'Hãy đăng nhập lại để cập nhật danh bạ của bạn.',
    chatInfoSectionTitle: 'Liên hệ cá nhân',
    chatInfoSavePrompt: 'Lưu vào Danh bạ',
    chatInfoEditPrompt: 'Sửa thông tin liên hệ',
    relationshipPreset: {
      friend: 'Bạn bè',
      family: 'Gia đình',
      colleague: 'Đồng nghiệp',
      partner: 'Đối tác',
      client: 'Khách hàng',
      advisor: 'Cố vấn'
    }
  },
  ja: {
    title: '連絡先',
    searchPlaceholder: '連絡先を検索',
    addAction: '連絡先を追加',
    saveAction: '連絡先に保存',
    savedBadge: '保存済み',
    editAction: '編集',
    removeAction: '連絡先を削除',
    messageAction: 'メッセージ',
    openCardAction: '連絡先を表示',
    cancelAction: 'キャンセル',
    doneAction: '保存',
    retryAction: '再試行',
    refreshAction: '更新',
    count: '{count}件の連絡先',
    countOne: '1件の連絡先',
    privateHint: '保存した連絡先、関係性、メモはあなたにのみ表示されます。',
    aliasLabel: '名前',
    aliasPlaceholder: 'この人の呼び方',
    relationshipLabel: '関係',
    relationshipPlaceholder: '例：友人、共同創業者、母',
    relationshipHelper: 'あなたにとってどのような関係か、自由に入力できます。',
    noteLabel: 'プライベートメモ',
    notePlaceholder: '自分だけが見られるメモを追加',
    clearFieldAction: 'クリア',
    findPersonTitle: '連絡先を追加',
    findPersonPlaceholder: '名前、@ハンドル、またはメール',
    findPersonHint: 'Atum上の相手を見つけて個人の連絡先に保存します。',
    alreadySavedNotice: 'すでに連絡先に保存されています。',
    emptyTitle: '連絡先はまだありません',
    emptyBody: 'よくやり取りする相手に関係性やメモを添えて保存すると、すぐに見つけられます。',
    searchEmptyTitle: '一致する連絡先がありません',
    searchEmptyBody: '別の名前、@ハンドル、または関係性をお試しください。',
    loading: '連絡先を読み込み中…',
    staleBanner: '以前読み込んだ連絡先を表示しています。現在更新できません。',
    loadFailedTitle: '連絡先を読み込めませんでした',
    loadFailedBody: '接続を確認してもう一度お試しください。',
    subjectUnavailableBadge: 'アカウント利用不可',
    subjectUnavailableDetail: 'このアカウントは現在利用できません。この連絡先の編集や削除は引き続き行えます。',
    removeConfirmTitle: 'この連絡先を削除しますか？',
    removeConfirmBody: '保存した名前、関係性、プライベートメモが連絡先から削除されます。チャットには影響しません。',
    errorAliasTooLong: '名前は120文字以内で入力してください。',
    errorRelationshipTooLong: '関係は64文字以内で入力してください。',
    errorNoteTooLong: 'メモは1,000文字以内で入力してください。',
    errorInvalidCharacters: 'サポートされていない特殊文字や書式文字を削除してやり直してください。',
    errorNoChanges: '保存する前に内容を変更してください。',
    errorSubjectUnavailable: '現在この相手を連絡先に追加できません。',
    errorLimitReached: '保存できる連絡先の上限（500件）に達しました。追加するには1件削除してください。',
    errorConflictUpdated: 'この連絡先は別のデバイスで更新されました。最新の内容を読み込みました。',
    errorConflictRemoved: 'この連絡先は別のデバイスで削除されました。',
    errorRateLimited: '短時間に操作が多すぎます。少し待ってからもう一度お試しください。',
    errorUnavailable: '現在連絡先に接続できません。もう一度お試しください。',
    errorReauth: '連絡先を更新するには再度サインインしてください。',
    chatInfoSectionTitle: '個人の連絡先',
    chatInfoSavePrompt: '連絡先に保存',
    chatInfoEditPrompt: '連絡先を編集',
    relationshipPreset: {
      friend: '友人',
      family: '家族',
      colleague: '同僚',
      partner: 'パートナー',
      client: 'クライアント',
      advisor: 'アドバイザー'
    }
  },
  zh: {
    title: '联系人',
    searchPlaceholder: '搜索联系人',
    addAction: '添加联系人',
    saveAction: '保存联系人',
    savedBadge: '已保存',
    editAction: '编辑',
    removeAction: '移除联系人',
    messageAction: '发消息',
    openCardAction: '查看联系人',
    cancelAction: '取消',
    doneAction: '保存',
    retryAction: '重试',
    refreshAction: '刷新',
    count: '{count} 位联系人',
    countOne: '1 位联系人',
    privateHint: '只有你能看到自己保存的联系人、关系和备注。',
    aliasLabel: '称呼',
    aliasPlaceholder: '你怎么称呼对方',
    relationshipLabel: '关系',
    relationshipPlaceholder: '例如：朋友、联合创始人、妈妈',
    relationshipHelper: '用你自己的话说明对方与你的关系。',
    noteLabel: '私人备注',
    notePlaceholder: '添加仅自己可见的备注',
    clearFieldAction: '清除',
    findPersonTitle: '添加联系人',
    findPersonPlaceholder: '姓名、@用户名或邮箱',
    findPersonHint: '在 Atum 上查找对方并保存到个人联系人。',
    alreadySavedNotice: '已在你的联系人中。',
    emptyTitle: '还没有保存的联系人',
    emptyBody: '保存常联系的人并记录关系和私人备注，方便随时查找。',
    searchEmptyTitle: '没有匹配的联系人',
    searchEmptyBody: '试试其他称呼、@用户名或关系。',
    loading: '正在加载联系人…',
    staleBanner: '当前显示的是之前加载的联系人，暂时无法刷新。',
    loadFailedTitle: '无法加载联系人',
    loadFailedBody: '请检查网络后重试。',
    subjectUnavailableBadge: '账号不可用',
    subjectUnavailableDetail: '该账号当前不可用。你仍可以编辑或移除此联系人。',
    removeConfirmTitle: '移除此联系人？',
    removeConfirmBody: '已保存的称呼、关系和私人备注将从联系人中移除，不会影响你们的聊天记录。',
    errorAliasTooLong: '称呼不能超过 120 个字符。',
    errorRelationshipTooLong: '关系不能超过 64 个字符。',
    errorNoteTooLong: '备注不能超过 1,000 个字符。',
    errorInvalidCharacters: '请删除不支持的特殊字符或格式字符后重试。',
    errorNoChanges: '请先修改内容再保存。',
    errorSubjectUnavailable: '暂时无法将对方添加到你的联系人。',
    errorLimitReached: '已达到 500 位联系人的上限，请先移除一位后再添加。',
    errorConflictUpdated: '该联系人已在其他设备上更新，已为你加载最新版本。',
    errorConflictRemoved: '该联系人已在其他设备上被移除。',
    errorRateLimited: '操作过于频繁，请稍后再试。',
    errorUnavailable: '暂时无法连接联系人服务，请重试。',
    errorReauth: '请重新登录以更新你的联系人。',
    chatInfoSectionTitle: '个人联系人',
    chatInfoSavePrompt: '保存到联系人',
    chatInfoEditPrompt: '编辑联系人信息',
    relationshipPreset: {
      friend: '朋友',
      family: '家人',
      colleague: '同事',
      partner: '合作伙伴',
      client: '客户',
      advisor: '顾问'
    }
  },
  'zh-hant': {
    title: '聯絡人',
    searchPlaceholder: '搜尋聯絡人',
    addAction: '新增聯絡人',
    saveAction: '儲存聯絡人',
    savedBadge: '已儲存',
    editAction: '編輯',
    removeAction: '移除聯絡人',
    messageAction: '傳訊息',
    openCardAction: '檢視聯絡人',
    cancelAction: '取消',
    doneAction: '儲存',
    retryAction: '重試',
    refreshAction: '重新整理',
    count: '{count} 位聯絡人',
    countOne: '1 位聯絡人',
    privateHint: '只有你能看到自己儲存的聯絡人、關係和備註。',
    aliasLabel: '稱呼',
    aliasPlaceholder: '你怎麼稱呼對方',
    relationshipLabel: '關係',
    relationshipPlaceholder: '例如：朋友、共同創辦人、媽媽',
    relationshipHelper: '用你自己的話說明對方與你的關係。',
    noteLabel: '私人備註',
    notePlaceholder: '新增僅自己可見的備註',
    clearFieldAction: '清除',
    findPersonTitle: '新增聯絡人',
    findPersonPlaceholder: '姓名、@帳號或電子郵件',
    findPersonHint: '在 Atum 上尋找對方並儲存到個人聯絡人。',
    alreadySavedNotice: '已在你的聯絡人中。',
    emptyTitle: '尚未儲存聯絡人',
    emptyBody: '儲存常聯絡的人並記錄關係與私人備註，方便隨時查找。',
    searchEmptyTitle: '沒有相符的聯絡人',
    searchEmptyBody: '試試其他稱呼、@帳號或關係。',
    loading: '正在載入聯絡人…',
    staleBanner: '目前顯示的是先前載入的聯絡人，暫時無法重新整理。',
    loadFailedTitle: '無法載入聯絡人',
    loadFailedBody: '請檢查網路後再試一次。',
    subjectUnavailableBadge: '帳號無法使用',
    subjectUnavailableDetail: '此帳號目前無法使用。你仍可以編輯或移除此聯絡人。',
    removeConfirmTitle: '移除此聯絡人？',
    removeConfirmBody: '已儲存的稱呼、關係與私人備註將從聯絡人中移除，不會影響你們的聊天記錄。',
    errorAliasTooLong: '稱呼不能超過 120 個字元。',
    errorRelationshipTooLong: '關係不能超過 64 個字元。',
    errorNoteTooLong: '備註不能超過 1,000 個字元。',
    errorInvalidCharacters: '請刪除不支援的特殊字元或格式字元後再試一次。',
    errorNoChanges: '請先修改內容再儲存。',
    errorSubjectUnavailable: '暫時無法將對方新增到你的聯絡人。',
    errorLimitReached: '已達到 500 位聯絡人的上限，請先移除一位後再新增。',
    errorConflictUpdated: '此聯絡人已在其他裝置上更新，已為你載入最新版本。',
    errorConflictRemoved: '此聯絡人已在其他裝置上被移除。',
    errorRateLimited: '操作過於頻繁，請稍後再試。',
    errorUnavailable: '暫時無法連線至聯絡人服務，請重試。',
    errorReauth: '請重新登入以更新你的聯絡人。',
    chatInfoSectionTitle: '個人聯絡人',
    chatInfoSavePrompt: '儲存到聯絡人',
    chatInfoEditPrompt: '編輯聯絡人資訊',
    relationshipPreset: {
      friend: '朋友',
      family: '家人',
      colleague: '同事',
      partner: '合作夥伴',
      client: '客戶',
      advisor: '顧問'
    }
  }
}

/** The locales this table carries, for tests and the export. */
export const PERSONAL_CONTACTS_COPY_LOCALES = Object.keys(copies) as Locale[]

export function personalContactsCopy(locale: string): PersonalContactsCopy {
  return copies[locale as Locale] ?? copies.en
}

export function usePersonalContactsCopy(): PersonalContactsCopy {
  const { locale } = useI18n()

  return personalContactsCopy(locale)
}

/** "{count} contacts", or the locked one-contact form. */
export function formatContactsCount(copy: PersonalContactsCopy, count: number): string {
  return count === 1 ? copy.countOne : copy.count.replace('{count}', String(count))
}
