/**
 * Mac priority copy. English and Vietnamese are the locked C0 strings of REQ-MULTIMAC-T3-FAILOVER-01, word for word.
 * No other language has approved copy yet, so those read the English.
 */
const COPY = {
  en: {
    section_title: 'Mac priority',
    help_line: 'Assistants try your Macs in this order when using your AI plan. Changes apply after the next sync, starting with your next turn.',
    loading: 'Loading Mac priority…',
    empty_title: 'No Macs linked yet',
    empty_body: 'Install Atum and sign in on a Mac to set the order your assistants try.',
    automatic: 'Automatic',
    automatic_description: 'Atum chooses the best available Mac automatically.',
    reset_to_automatic: 'Reset to Automatic',
    exclusive_pin_banner: 'This assistant is pinned to {macName} and ignores this priority order until you switch it back to Automatic.',
    exclusive_pin_banner_unnamed: 'This assistant is pinned to one Mac and ignores this priority order until you switch it back to Automatic.',
    partial_note: 'Macs not listed above are tried last in automatic order.',
    saving: 'Saving…',
    saved_pending_sync: 'Saved · Applies on next sync and next turn',
    conflict_409: 'Mac priority was changed on another device. The latest order has been loaded — review it before saving again.',
    error_read: 'Couldn’t load your Mac priority right now. Try again.',
    error_write: 'Couldn’t save your Mac priority. Your previous order is unchanged — try again.',
    denied: 'Mac priority isn’t available for this account right now.',
    retry: 'Try again',
    rank_label: '#{rank}',
    online: 'Online',
    asleep: 'Asleep',
    offline: 'Offline',
    company_only: 'Company only',
    company_only_hint: 'Managed for company use — skipped for personal chats. You can remove it from this list.',
    status_unknown: 'Status unknown',
    this_mac: 'This Mac',
    move_up_a11y: 'Move {macName} up',
    move_down_a11y: 'Move {macName} down',
    remove_a11y: 'Remove {macName} from priority list'
  },
  vi: {
    section_title: 'Thứ tự ưu tiên máy Mac',
    help_line: 'Trợ lý sẽ thử các máy Mac của bạn theo thứ tự này khi dùng gói AI. Thay đổi có hiệu lực sau lần đồng bộ tiếp theo, bắt đầu từ lượt hỏi kế tiếp.',
    loading: 'Đang tải thứ tự máy Mac…',
    empty_title: 'Chưa liên kết máy Mac nào',
    empty_body: 'Cài Atum và đăng nhập trên máy Mac để đặt thứ tự ưu tiên cho trợ lý.',
    automatic: 'Tự động',
    automatic_description: 'Atum tự chọn máy Mac khả dụng phù hợp nhất.',
    reset_to_automatic: 'Đặt lại Tự động',
    exclusive_pin_banner: 'Trợ lý này đang ghim cố định vào {macName} và bỏ qua thứ tự ưu tiên này cho đến khi bạn chuyển lại sang Tự động.',
    exclusive_pin_banner_unnamed: 'Trợ lý này đang ghim cố định vào một máy Mac và bỏ qua thứ tự ưu tiên này cho đến khi bạn chuyển lại sang Tự động.',
    partial_note: 'Các máy Mac không nằm trong danh sách trên sẽ được thử sau cùng theo thứ tự tự động.',
    saving: 'Đang lưu…',
    saved_pending_sync: 'Đã lưu · Áp dụng từ lần đồng bộ và lượt tiếp theo',
    conflict_409: 'Thứ tự máy Mac vừa được thay đổi trên thiết bị khác. Thứ tự mới nhất đã được tải lại — hãy kiểm tra trước khi lưu.',
    error_read: 'Hiện chưa tải được thứ tự ưu tiên máy Mac. Hãy thử lại.',
    error_write: 'Chưa lưu được thứ tự máy Mac. Thứ tự trước đó vẫn giữ nguyên — hãy thử lại.',
    denied: 'Thứ tự ưu tiên máy Mac hiện chưa khả dụng cho tài khoản này.',
    retry: 'Thử lại',
    rank_label: '#{rank}',
    online: 'Trực tuyến',
    asleep: 'Đang ngủ',
    offline: 'Ngoại tuyến',
    company_only: 'Chỉ dùng cho công ty',
    company_only_hint: 'Máy này dành cho công ty nên được bỏ qua trong trò chuyện cá nhân. Bạn có thể gỡ khỏi danh sách.',
    status_unknown: 'Chưa rõ trạng thái',
    this_mac: 'Máy Mac này',
    move_up_a11y: 'Đưa {macName} lên',
    move_down_a11y: 'Đưa {macName} xuống',
    remove_a11y: 'Gỡ {macName} khỏi danh sách ưu tiên'
  }
} as const

export type MacPriorityWords = Record<keyof (typeof COPY)['en'], string>

export function macPriorityCopy(locale: string): MacPriorityWords {
  return locale === 'vi' ? COPY.vi : COPY.en
}

/** Fills `{macName}` and `{rank}`. A name is inserted as it is, never read as a pattern. */
export function fillMacCopy(template: string, values: { macName?: string; rank?: number }): string {
  return template.replace(/\{(macName|rank)\}/gu, (whole, key: 'macName' | 'rank') => String(values[key] ?? whole))
}
