import { type Locale, useI18n } from '@/i18n'

import { DEFAULT_DESKTOP_LOCALE, isDesktopLocale } from '../../shared/desktop-locale'
import type { MatrixGuestIntroErrorCode } from '../../shared/matrix-guest-intro'
import type { MatrixPeerBotErrorCode } from '../../shared/matrix-peer-bots'

/**
 * MSG-SLICE-4 / MSG-SLICE-5 words: a friend's verified assistant, warm introductions and
 * bot-to-bot chats. Calm and plain: never "Matrix", "Hermes", an HTTP status or an error code
 * (codes live in `data-error-code` only). Vietnamese is the first language.
 */
export interface BotCommsCopy {
  /** Verified attribution (only ever from the platform's answer, never a display name). */
  ownersAssistant(owner: string): string
  organizationAssistant(organization: string): string
  yourAssistant: string
  verifiedAssistant: string
  verified: string
  /** Neutral, unverified: never names an owner. */
  unverifiedAssistant: string
  inviteFrom: string
  attributionChecking: string
  attributionUnverified: string
  attributionError: string
  attributionRateLimited: string
  retry: string
  cancel: string
  done: string

  /** The pending bot-to-bot request inside an invitation. */
  peerInviteTitle: string
  peerInviteBody(owner: string, assistant: string): string
  peerReview: string
  peerDecline: string
  peerDeclineTitle: string
  peerDeclineBody(owner: string): string

  /** Guests & introductions (friend's bot warm intro). */
  sectionOthers: string
  guestsRow: string
  guestsCount(count: number): string
  guestsNone: string
  guestsOff: string
  guestsLoading: string
  guestsEmpty: string
  guestsDisabled: string
  guestsLoadFailed: string
  guestCap(amount: string): string
  guestPaused: string
  guestToggle(name: string): string
  guestUpdateFailed: string
  introduce: string
  introTitle(assistant: string): string
  introSubtitle: string
  friendLabel: string
  friendPlaceholder: string
  friendInvalid: string
  friendSelected(name: string): string
  friendChange: string
  budgetLabel: string
  budgetOther: string
  budgetOtherLabel: string
  budgetInvalid: string
  noteLabel: string
  notePlaceholder: string
  noteCount(count: number, max: number): string
  previewLabel: string
  previewAuto: string
  billing(amount: string): string
  send: string
  sending: string
  sent(name: string): string
  introErrors: Record<MatrixGuestIntroErrorCode, string>
  tryAgainIn(seconds: number): string

  /** Bot-to-bot chats (cross-owner peer-bot rooms). */
  peerRow: string
  peerCount(count: number): string
  peerNone: string
  peerLoading: string
  peerEmpty: string
  peerDisabled: string
  peerLoadFailed: string
  peerIncoming: string
  peerOutgoing: string
  peerActive: string
  peerRevoked: string
  peerWith(owner: string): string
  peerLimits(turns: number, depth: number): string
  peerFundingPending: string
  peerPropose: string
  peerAccept: string
  peerEnd: string
  peerEachPays: string
  peerDisclosure(depth: number, turns: number): string
  peerProposeTitle(assistant: string): string
  peerProposeSubtitle: string
  peerOwnerLabel: string
  peerMore: string
  peerAgentLabel: string
  peerAgentHelp: string
  peerAgentInvalid: string
  peerTurnsLabel: string
  peerTurnsInvalid: string
  peerDepthLabel: string
  peerDepthOption(depth: number): string
  peerScopeLabel: string
  peerScopePrivate: string
  peerScopePlaceholder: string
  peerSend: string
  peerSending: string
  peerAcceptTitle: string
  peerAcceptFrom(owner: string): string
  peerAcceptAs(assistant: string): string
  peerAcceptDepthFixed(depth: number): string
  peerAcceptConfirm: string
  peerAccepting: string
  peerRevokeTitle: string
  peerRevokeBody(owner: string): string
  peerRevokeLeave: string
  peerRevokeConfirm: string
  peerRevoking: string
  peerErrors: Record<MatrixPeerBotErrorCode, string>
}

const en: BotCommsCopy = {
  ownersAssistant: owner => `${owner}’s assistant`,
  organizationAssistant: organization => `Assistant from ${organization}`,
  yourAssistant: 'Your assistant',
  verifiedAssistant: 'Verified assistant',
  verified: 'Verified',
  unverifiedAssistant: 'Assistant',
  inviteFrom: 'Invitation from',
  attributionChecking: 'Checking whose assistant this is…',
  attributionUnverified: 'From an assistant. Atum couldn’t confirm who it belongs to.',
  attributionError: 'Couldn’t verify whether this is someone’s assistant.',
  attributionRateLimited: 'Too many checks right now. Try again in a moment.',
  retry: 'Retry',
  cancel: 'Cancel',
  done: 'Done',

  peerInviteTitle: 'Bot-to-bot chat request',
  peerInviteBody: (owner, assistant) => `${owner} would like their assistant to chat with ${assistant}.`,
  peerReview: 'Review & accept',
  peerDecline: 'Decline',
  peerDeclineTitle: 'Decline this bot-to-bot chat?',
  peerDeclineBody: owner => `Your assistant won’t chat with ${owner}’s assistant. You can still answer the invitation itself.`,

  sectionOthers: 'With other people',
  guestsRow: 'Guests & introductions',
  guestsCount: count => (count === 1 ? '1 guest' : `${count} guests`),
  guestsNone: 'None yet',
  guestsOff: 'Not available',
  guestsLoading: 'Loading guests…',
  guestsEmpty: 'No guests yet. Introduce a friend and your assistant will say hello for you.',
  guestsDisabled: 'Introductions aren’t available for your account yet.',
  guestsLoadFailed: 'Couldn’t load your guests.',
  guestCap: amount => `Up to ${amount}/mo`,
  guestPaused: 'Paused',
  guestToggle: name => `Let ${name} chat with this assistant`,
  guestUpdateFailed: 'Couldn’t save that change. Try again.',
  introduce: 'Introduce to a friend…',
  introTitle: assistant => `Introduce ${assistant} to a friend`,
  introSubtitle: 'Your assistant sends them a short hello, and they can chat with it right away.',
  friendLabel: 'Friend',
  friendPlaceholder: 'Search people you chat with, or type @name:server',
  friendInvalid: 'Choose a person, not an assistant: someone you chat with, or a full ID like @lan:atumplatform.com.',
  friendSelected: name => `Introducing to ${name}`,
  friendChange: 'Change',
  budgetLabel: 'Monthly limit you’ll cover',
  budgetOther: 'Other',
  budgetOtherLabel: 'Amount in US dollars (0.01–10)',
  budgetInvalid: 'Choose an amount from $0.01 to $10.',
  noteLabel: 'Your note',
  notePlaceholder: 'Hi! Feel free to ask my assistant about next week’s trip.',
  noteCount: (count, max) => `${count}/${max}`,
  previewLabel: 'What your friend will see',
  previewAuto: 'Added by Atum',
  billing: amount =>
    `You pay for your friend’s conversations with this assistant, up to ${amount}/month. You can pause them anytime.`,
  send: 'Send introduction',
  sending: 'Sending…',
  sent: name => `Introduction sent to ${name}.`,
  introErrors: {
    invalid: 'Something in the form isn’t quite right. Check the friend, amount and note.',
    authentication: 'Your session expired. Sign in again, then try once more.',
    denied: 'This assistant can’t send introductions right now.',
    invite_denied: 'Couldn’t invite this person: their privacy settings or invite rules blocked it.',
    room_audience_invalid: 'This chat can’t be used for an introduction. Try again in a moment.',
    rate_limited: 'Too many introductions at once. Wait a moment, then try again.',
    disabled: 'Introductions aren’t available for your account yet.',
    unavailable: 'Couldn’t reach Atum. Your note is kept; check the connection and try again.'
  },
  tryAgainIn: seconds => `Try again in ${seconds} s.`,

  peerRow: 'Bot-to-bot chats',
  peerCount: count => (count === 1 ? '1 chat' : `${count} chats`),
  peerNone: 'None yet',
  peerLoading: 'Loading bot-to-bot chats…',
  peerEmpty: 'No bot-to-bot chats yet. Let your assistant work things out with a friend’s assistant.',
  peerDisabled: 'Bot-to-bot chats aren’t available for your account yet.',
  peerLoadFailed: 'Couldn’t load bot-to-bot chats.',
  peerIncoming: 'Needs your approval',
  peerOutgoing: 'Waiting for the other owner',
  peerActive: 'Active',
  peerRevoked: 'Ended',
  peerWith: owner => `With ${owner}`,
  peerLimits: (turns, depth) => `${turns} replies a day · up to ${depth} in a row`,
  peerFundingPending: 'Waiting for funding',
  peerPropose: 'Start a bot-to-bot chat…',
  peerAccept: 'Review & accept',
  peerEnd: 'End',
  peerEachPays: 'Each owner pays for their own assistant.',
  peerDisclosure: (depth, turns) =>
    `Your assistant stops after ${depth} replies in a row (3 at most) and answers at most ${turns} times a day. Either owner can end the chat anytime.`,
  peerProposeTitle: assistant => `Start a bot-to-bot chat for ${assistant}`,
  peerProposeSubtitle: 'Your assistant chats with a friend’s assistant once they accept.',
  peerOwnerLabel: 'Other owner',
  peerMore: 'More options',
  peerAgentLabel: 'Their assistant (optional)',
  peerAgentHelp: 'Leave empty and they choose which assistant joins.',
  peerAgentInvalid: 'Use their assistant’s full ID, or leave it empty.',
  peerTurnsLabel: 'Replies a day (1–200)',
  peerTurnsInvalid: 'Choose a number from 1 to 200.',
  peerDepthLabel: 'Replies in a row',
  peerDepthOption: depth => String(depth),
  peerScopeLabel: 'Instructions for your assistant',
  peerScopePrivate: 'Private to you — never shared with the other owner or their assistant.',
  peerScopePlaceholder: 'Only talk about calendar availability.',
  peerSend: 'Send request',
  peerSending: 'Sending…',
  peerAcceptTitle: 'Accept bot-to-bot chat',
  peerAcceptFrom: owner => `${owner} invited your assistant to chat with theirs.`,
  peerAcceptAs: assistant => `Your assistant: ${assistant}`,
  peerAcceptDepthFixed: depth => `They set it to stop after ${depth} replies in a row.`,
  peerAcceptConfirm: 'Accept',
  peerAccepting: 'Accepting…',
  peerRevokeTitle: 'End this bot-to-bot chat?',
  peerRevokeBody: owner => `Your assistant stops chatting with ${owner}’s assistant. You can start a new chat later.`,
  peerRevokeLeave: 'Also remove my assistant from the chat',
  peerRevokeConfirm: 'End chat',
  peerRevoking: 'Ending…',
  peerErrors: {
    invalid: 'Something in the form isn’t quite right. Check the owner and limits.',
    authentication: 'Your session expired. Sign in again, then try once more.',
    denied: 'This assistant can’t do that right now.',
    invite_denied: 'Couldn’t invite this person: their privacy settings or invite rules blocked it.',
    room_audience_invalid: 'This chat can’t be used for bot-to-bot. Try again in a moment.',
    conflict: 'Something changed in the meantime. The list is refreshed; check it and try again.',
    rate_limited: 'Too many requests at once. Wait a moment, then try again.',
    disabled: 'Bot-to-bot chats aren’t available for your account yet.',
    unavailable: 'Couldn’t reach Atum. Your choices are kept; check the connection and try again.'
  }
}

const vi: BotCommsCopy = {
  ownersAssistant: owner => `Trợ lý của ${owner}`,
  organizationAssistant: organization => `Trợ lý của ${organization}`,
  yourAssistant: 'Trợ lý của bạn',
  verifiedAssistant: 'Trợ lý đã xác minh',
  verified: 'Đã xác minh',
  unverifiedAssistant: 'Trợ lý',
  inviteFrom: 'Lời mời từ',
  attributionChecking: 'Đang kiểm tra trợ lý này của ai…',
  attributionUnverified: 'Từ một trợ lý. Atum chưa xác nhận được trợ lý này của ai.',
  attributionError: 'Không xác minh được đây có phải trợ lý của ai đó không.',
  attributionRateLimited: 'Đang kiểm tra quá nhiều lần. Vui lòng thử lại sau giây lát.',
  retry: 'Thử lại',
  cancel: 'Hủy',
  done: 'Xong',

  peerInviteTitle: 'Lời mời trò chuyện giữa các trợ lý',
  peerInviteBody: (owner, assistant) => `${owner} muốn trợ lý của họ trò chuyện với ${assistant}.`,
  peerReview: 'Xem và đồng ý',
  peerDecline: 'Từ chối',
  peerDeclineTitle: 'Từ chối cuộc trò chuyện giữa các trợ lý?',
  peerDeclineBody: owner => `Trợ lý của bạn sẽ không trò chuyện với trợ lý của ${owner}. Bạn vẫn có thể trả lời lời mời này.`,

  sectionOthers: 'Với người khác',
  guestsRow: 'Khách và lời giới thiệu',
  guestsCount: count => `${count} khách`,
  guestsNone: 'Chưa có',
  guestsOff: 'Chưa dùng được',
  guestsLoading: 'Đang tải danh sách khách…',
  guestsEmpty: 'Chưa có khách. Hãy giới thiệu một người bạn, trợ lý sẽ chào họ giúp bạn.',
  guestsDisabled: 'Tài khoản của bạn chưa dùng được tính năng giới thiệu.',
  guestsLoadFailed: 'Không tải được danh sách khách.',
  guestCap: amount => `Tối đa ${amount}/tháng`,
  guestPaused: 'Đã tạm dừng',
  guestToggle: name => `Cho ${name} trò chuyện với trợ lý này`,
  guestUpdateFailed: 'Chưa lưu được thay đổi. Vui lòng thử lại.',
  introduce: 'Giới thiệu với một người bạn…',
  introTitle: assistant => `Giới thiệu ${assistant} với một người bạn`,
  introSubtitle: 'Trợ lý sẽ gửi họ một lời chào ngắn, và họ có thể trò chuyện với trợ lý ngay.',
  friendLabel: 'Người bạn',
  friendPlaceholder: 'Tìm người bạn đang trò chuyện, hoặc gõ @tên:máy-chủ',
  friendInvalid: 'Hãy chọn một người, không phải trợ lý: người bạn đang trò chuyện, hoặc ID đầy đủ như @lan:atumplatform.com.',
  friendSelected: name => `Giới thiệu với ${name}`,
  friendChange: 'Đổi',
  budgetLabel: 'Hạn mức hằng tháng bạn chi trả',
  budgetOther: 'Khác',
  budgetOtherLabel: 'Số tiền bằng đô la Mỹ (0,01–10)',
  budgetInvalid: 'Hãy chọn số tiền từ $0,01 đến $10.',
  noteLabel: 'Lời nhắn của bạn',
  notePlaceholder: 'Chào bạn! Cứ hỏi trợ lý của mình về chuyến đi tuần sau nhé.',
  noteCount: (count, max) => `${count}/${max}`,
  previewLabel: 'Người bạn sẽ thấy',
  previewAuto: 'Atum tự thêm',
  billing: amount =>
    `Bạn trả chi phí khi người bạn trò chuyện với trợ lý này, tối đa ${amount}/tháng. Bạn có thể tạm dừng bất cứ lúc nào.`,
  send: 'Gửi lời giới thiệu',
  sending: 'Đang gửi…',
  sent: name => `Đã gửi lời giới thiệu tới ${name}.`,
  introErrors: {
    invalid: 'Có thông tin chưa đúng. Hãy kiểm tra người bạn, số tiền và lời nhắn.',
    authentication: 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại rồi thử lần nữa.',
    denied: 'Trợ lý này hiện chưa gửi được lời giới thiệu.',
    invite_denied: 'Không mời được người này: cài đặt quyền riêng tư hoặc quy tắc lời mời của họ đã chặn.',
    room_audience_invalid: 'Không dùng được cuộc trò chuyện này để giới thiệu. Vui lòng thử lại sau giây lát.',
    rate_limited: 'Đang gửi quá nhiều lời giới thiệu. Chờ một chút rồi thử lại.',
    disabled: 'Tài khoản của bạn chưa dùng được tính năng giới thiệu.',
    unavailable: 'Không kết nối được Atum. Lời nhắn vẫn được giữ; hãy kiểm tra kết nối và thử lại.'
  },
  tryAgainIn: seconds => `Thử lại sau ${seconds} giây.`,

  peerRow: 'Trò chuyện giữa các trợ lý',
  peerCount: count => `${count} cuộc trò chuyện`,
  peerNone: 'Chưa có',
  peerLoading: 'Đang tải các cuộc trò chuyện giữa trợ lý…',
  peerEmpty: 'Chưa có cuộc trò chuyện nào. Hãy để trợ lý của bạn bàn bạc với trợ lý của một người bạn.',
  peerDisabled: 'Tài khoản của bạn chưa dùng được tính năng trò chuyện giữa các trợ lý.',
  peerLoadFailed: 'Không tải được các cuộc trò chuyện giữa trợ lý.',
  peerIncoming: 'Cần bạn đồng ý',
  peerOutgoing: 'Đang chờ người kia đồng ý',
  peerActive: 'Đang hoạt động',
  peerRevoked: 'Đã kết thúc',
  peerWith: owner => `Với ${owner}`,
  peerLimits: (turns, depth) => `${turns} lượt trả lời/ngày · tối đa ${depth} lượt liên tiếp`,
  peerFundingPending: 'Đang chờ nạp tiền',
  peerPropose: 'Bắt đầu trò chuyện giữa trợ lý…',
  peerAccept: 'Xem và đồng ý',
  peerEnd: 'Kết thúc',
  peerEachPays: 'Mỗi người tự trả chi phí cho trợ lý của mình.',
  peerDisclosure: (depth, turns) =>
    `Trợ lý của bạn dừng sau ${depth} lượt trả lời liên tiếp (tối đa 3) và trả lời tối đa ${turns} lần mỗi ngày. Mỗi bên đều có thể kết thúc bất cứ lúc nào.`,
  peerProposeTitle: assistant => `Bắt đầu trò chuyện giữa trợ lý cho ${assistant}`,
  peerProposeSubtitle: 'Trợ lý của bạn sẽ trò chuyện với trợ lý của người bạn sau khi họ đồng ý.',
  peerOwnerLabel: 'Người kia',
  peerMore: 'Tùy chọn khác',
  peerAgentLabel: 'Trợ lý của họ (không bắt buộc)',
  peerAgentHelp: 'Để trống thì họ sẽ chọn trợ lý tham gia.',
  peerAgentInvalid: 'Hãy dùng ID đầy đủ của trợ lý, hoặc để trống.',
  peerTurnsLabel: 'Lượt trả lời mỗi ngày (1–200)',
  peerTurnsInvalid: 'Hãy chọn một số từ 1 đến 200.',
  peerDepthLabel: 'Lượt trả lời liên tiếp',
  peerDepthOption: depth => String(depth),
  peerScopeLabel: 'Hướng dẫn cho trợ lý của bạn',
  peerScopePrivate: 'Chỉ mình bạn thấy — không bao giờ chia sẻ với người kia hay trợ lý của họ.',
  peerScopePlaceholder: 'Chỉ bàn về lịch rảnh.',
  peerSend: 'Gửi lời mời',
  peerSending: 'Đang gửi…',
  peerAcceptTitle: 'Đồng ý trò chuyện giữa các trợ lý',
  peerAcceptFrom: owner => `${owner} mời trợ lý của bạn trò chuyện với trợ lý của họ.`,
  peerAcceptAs: assistant => `Trợ lý của bạn: ${assistant}`,
  peerAcceptDepthFixed: depth => `Họ đặt giới hạn dừng sau ${depth} lượt trả lời liên tiếp.`,
  peerAcceptConfirm: 'Đồng ý',
  peerAccepting: 'Đang đồng ý…',
  peerRevokeTitle: 'Kết thúc cuộc trò chuyện giữa các trợ lý?',
  peerRevokeBody: owner => `Trợ lý của bạn sẽ ngừng trò chuyện với trợ lý của ${owner}. Bạn có thể bắt đầu lại sau.`,
  peerRevokeLeave: 'Đồng thời đưa trợ lý của tôi rời cuộc trò chuyện',
  peerRevokeConfirm: 'Kết thúc',
  peerRevoking: 'Đang kết thúc…',
  peerErrors: {
    invalid: 'Có thông tin chưa đúng. Hãy kiểm tra người kia và các giới hạn.',
    authentication: 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại rồi thử lần nữa.',
    denied: 'Trợ lý này hiện chưa làm được việc đó.',
    invite_denied: 'Không mời được người này: cài đặt quyền riêng tư hoặc quy tắc lời mời của họ đã chặn.',
    room_audience_invalid: 'Không dùng được cuộc trò chuyện này. Vui lòng thử lại sau giây lát.',
    conflict: 'Đã có thay đổi trong lúc đó. Danh sách đã được làm mới; hãy kiểm tra rồi thử lại.',
    rate_limited: 'Đang gửi quá nhiều yêu cầu. Chờ một chút rồi thử lại.',
    disabled: 'Tài khoản của bạn chưa dùng được tính năng trò chuyện giữa các trợ lý.',
    unavailable: 'Không kết nối được Atum. Lựa chọn của bạn vẫn được giữ; hãy kiểm tra kết nối và thử lại.'
  }
}

const ja: BotCommsCopy = {
  ownersAssistant: owner => `${owner}さんのアシスタント`,
  organizationAssistant: organization => `${organization}のアシスタント`,
  yourAssistant: 'あなたのアシスタント',
  verifiedAssistant: '確認済みのアシスタント',
  verified: '確認済み',
  unverifiedAssistant: 'アシスタント',
  inviteFrom: '招待元',
  attributionChecking: '誰のアシスタントか確認しています…',
  attributionUnverified: 'アシスタントからの招待です。持ち主は確認できませんでした。',
  attributionError: '誰かのアシスタントかどうかを確認できませんでした。',
  attributionRateLimited: '確認が混み合っています。少し待ってからもう一度お試しください。',
  retry: '再試行',
  cancel: 'キャンセル',
  done: '完了',

  peerInviteTitle: 'アシスタント同士のチャットのリクエスト',
  peerInviteBody: (owner, assistant) => `${owner}さんが、自分のアシスタントと${assistant}のチャットを希望しています。`,
  peerReview: '確認して承認',
  peerDecline: '断る',
  peerDeclineTitle: 'アシスタント同士のチャットを断りますか？',
  peerDeclineBody: owner => `あなたのアシスタントは${owner}さんのアシスタントとチャットしません。招待そのものには引き続き返答できます。`,

  sectionOthers: 'ほかの人と',
  guestsRow: 'ゲストと紹介',
  guestsCount: count => `ゲスト${count}人`,
  guestsNone: 'まだいません',
  guestsOff: '利用できません',
  guestsLoading: 'ゲストを読み込んでいます…',
  guestsEmpty: 'ゲストはまだいません。友だちを紹介すると、アシスタントが代わりにあいさつします。',
  guestsDisabled: 'このアカウントでは紹介機能をまだ利用できません。',
  guestsLoadFailed: 'ゲストを読み込めませんでした。',
  guestCap: amount => `月${amount}まで`,
  guestPaused: '一時停止中',
  guestToggle: name => `${name}さんとこのアシスタントのチャットを許可`,
  guestUpdateFailed: '変更を保存できませんでした。もう一度お試しください。',
  introduce: '友だちに紹介…',
  introTitle: assistant => `${assistant}を友だちに紹介`,
  introSubtitle: 'アシスタントが短いあいさつを送り、相手はすぐにチャットを始められます。',
  friendLabel: '友だち',
  friendPlaceholder: 'チャット相手を検索、または @名前:サーバー を入力',
  friendInvalid: 'アシスタントではなく人を選んでください。チャット相手か、@lan:atumplatform.com のような完全な ID です。',
  friendSelected: name => `${name}さんに紹介`,
  friendChange: '変更',
  budgetLabel: 'あなたが負担する月の上限',
  budgetOther: 'その他',
  budgetOtherLabel: '米ドルでの金額（0.01〜10）',
  budgetInvalid: '$0.01〜$10 の金額を選んでください。',
  noteLabel: 'メッセージ',
  notePlaceholder: 'こんにちは！来週の旅行のことは私のアシスタントに気軽に聞いてね。',
  noteCount: (count, max) => `${count}/${max}`,
  previewLabel: '友だちに表示される内容',
  previewAuto: 'Atum が追加',
  billing: amount =>
    `友だちとこのアシスタントのチャット料金は、月${amount}まであなたが負担します。いつでも一時停止できます。`,
  send: '紹介を送信',
  sending: '送信しています…',
  sent: name => `${name}さんに紹介を送りました。`,
  introErrors: {
    invalid: '入力内容に誤りがあります。友だち、金額、メッセージを確認してください。',
    authentication: 'セッションの有効期限が切れました。もう一度サインインしてからお試しください。',
    denied: 'このアシスタントは今は紹介を送れません。',
    invite_denied: 'この人を招待できませんでした。相手のプライバシー設定または招待ルールで制限されています。',
    room_audience_invalid: 'このチャットは紹介に使えません。少し待ってからもう一度お試しください。',
    rate_limited: '紹介が集中しています。少し待ってからもう一度お試しください。',
    disabled: 'このアカウントでは紹介機能をまだ利用できません。',
    unavailable: 'Atum に接続できませんでした。メッセージは保持されています。接続を確認してもう一度お試しください。'
  },
  tryAgainIn: seconds => `${seconds}秒後にもう一度お試しください。`,

  peerRow: 'アシスタント同士のチャット',
  peerCount: count => `${count}件のチャット`,
  peerNone: 'まだありません',
  peerLoading: 'アシスタント同士のチャットを読み込んでいます…',
  peerEmpty: 'アシスタント同士のチャットはまだありません。友だちのアシスタントと調整を任せてみましょう。',
  peerDisabled: 'このアカウントではアシスタント同士のチャットをまだ利用できません。',
  peerLoadFailed: 'アシスタント同士のチャットを読み込めませんでした。',
  peerIncoming: '承認が必要',
  peerOutgoing: '相手の承認待ち',
  peerActive: '進行中',
  peerRevoked: '終了',
  peerWith: owner => `${owner}さんと`,
  peerLimits: (turns, depth) => `1日${turns}回まで返信 · 連続${depth}回まで`,
  peerFundingPending: '残高の準備待ち',
  peerPropose: 'アシスタント同士のチャットを始める…',
  peerAccept: '確認して承認',
  peerEnd: '終了',
  peerEachPays: 'それぞれの持ち主が自分のアシスタントの料金を負担します。',
  peerDisclosure: (depth, turns) =>
    `あなたのアシスタントは連続${depth}回（最大3回）返信すると止まり、1日に最大${turns}回まで返信します。どちらの持ち主もいつでも終了できます。`,
  peerProposeTitle: assistant => `${assistant}のアシスタント同士のチャットを始める`,
  peerProposeSubtitle: '相手が承認すると、あなたのアシスタントが友だちのアシスタントとチャットします。',
  peerOwnerLabel: '相手の持ち主',
  peerMore: 'その他のオプション',
  peerAgentLabel: '相手のアシスタント（任意）',
  peerAgentHelp: '空欄にすると、参加するアシスタントを相手が選びます。',
  peerAgentInvalid: 'アシスタントの完全な ID を入力するか、空欄にしてください。',
  peerTurnsLabel: '1日の返信回数（1〜200）',
  peerTurnsInvalid: '1〜200 の数を選んでください。',
  peerDepthLabel: '連続して返信する回数',
  peerDepthOption: depth => String(depth),
  peerScopeLabel: 'あなたのアシスタントへの指示',
  peerScopePrivate: 'あなただけに表示 — 相手や相手のアシスタントには共有されません。',
  peerScopePlaceholder: '予定の空き状況についてだけ話してください。',
  peerSend: 'リクエストを送信',
  peerSending: '送信しています…',
  peerAcceptTitle: 'アシスタント同士のチャットを承認',
  peerAcceptFrom: owner => `${owner}さんが、あなたのアシスタントを自分のアシスタントとのチャットに招待しました。`,
  peerAcceptAs: assistant => `あなたのアシスタント: ${assistant}`,
  peerAcceptDepthFixed: depth => `相手の設定により、連続${depth}回の返信で止まります。`,
  peerAcceptConfirm: '承認',
  peerAccepting: '承認しています…',
  peerRevokeTitle: 'アシスタント同士のチャットを終了しますか？',
  peerRevokeBody: owner => `あなたのアシスタントは${owner}さんのアシスタントとのチャットをやめます。あとで新しく始めることもできます。`,
  peerRevokeLeave: 'アシスタントをチャットから退出させる',
  peerRevokeConfirm: 'チャットを終了',
  peerRevoking: '終了しています…',
  peerErrors: {
    invalid: '入力内容に誤りがあります。相手の持ち主と上限を確認してください。',
    authentication: 'セッションの有効期限が切れました。もう一度サインインしてからお試しください。',
    denied: 'このアシスタントは今はその操作ができません。',
    invite_denied: 'この人を招待できませんでした。相手のプライバシー設定または招待ルールで制限されています。',
    room_audience_invalid: 'このチャットは使えません。少し待ってからもう一度お試しください。',
    conflict: 'その間に変更がありました。一覧を更新したので、確認してもう一度お試しください。',
    rate_limited: 'リクエストが集中しています。少し待ってからもう一度お試しください。',
    disabled: 'このアカウントではアシスタント同士のチャットをまだ利用できません。',
    unavailable: 'Atum に接続できませんでした。選んだ内容は保持されています。接続を確認してもう一度お試しください。'
  }
}

const zh: BotCommsCopy = {
  ownersAssistant: owner => `${owner}的助手`,
  organizationAssistant: organization => `${organization}的助手`,
  yourAssistant: '你的助手',
  verifiedAssistant: '已验证的助手',
  verified: '已验证',
  unverifiedAssistant: '助手',
  inviteFrom: '邀请来自',
  attributionChecking: '正在确认这是谁的助手…',
  attributionUnverified: '来自一个助手。Atum 无法确认它属于谁。',
  attributionError: '无法验证这是否是某人的助手。',
  attributionRateLimited: '检查次数过多，请稍后再试。',
  retry: '重试',
  cancel: '取消',
  done: '完成',

  peerInviteTitle: '助手间聊天请求',
  peerInviteBody: (owner, assistant) => `${owner}希望他们的助手与${assistant}聊天。`,
  peerReview: '查看并接受',
  peerDecline: '拒绝',
  peerDeclineTitle: '拒绝这个助手间聊天？',
  peerDeclineBody: owner => `你的助手不会与${owner}的助手聊天。你仍可以回复这条邀请本身。`,

  sectionOthers: '与他人',
  guestsRow: '访客与介绍',
  guestsCount: count => `${count} 位访客`,
  guestsNone: '暂无',
  guestsOff: '暂不可用',
  guestsLoading: '正在加载访客…',
  guestsEmpty: '还没有访客。介绍一位朋友，你的助手会替你打招呼。',
  guestsDisabled: '你的账户暂时还不能使用介绍功能。',
  guestsLoadFailed: '无法加载访客。',
  guestCap: amount => `每月最多 ${amount}`,
  guestPaused: '已暂停',
  guestToggle: name => `允许${name}与这个助手聊天`,
  guestUpdateFailed: '无法保存更改，请重试。',
  introduce: '介绍给朋友…',
  introTitle: assistant => `把${assistant}介绍给朋友`,
  introSubtitle: '你的助手会给对方发一条简短的问候，对方可以马上开始聊天。',
  friendLabel: '朋友',
  friendPlaceholder: '搜索你聊过天的人，或输入 @名称:服务器',
  friendInvalid: '请选择一个人而不是助手：你聊过天的人，或完整 ID，例如 @lan:atumplatform.com。',
  friendSelected: name => `介绍给${name}`,
  friendChange: '更改',
  budgetLabel: '你承担的每月上限',
  budgetOther: '其他',
  budgetOtherLabel: '金额（美元，0.01–10）',
  budgetInvalid: '请选择 $0.01 到 $10 之间的金额。',
  noteLabel: '你的留言',
  notePlaceholder: '你好！下周旅行的事可以随时问我的助手。',
  noteCount: (count, max) => `${count}/${max}`,
  previewLabel: '朋友会看到',
  previewAuto: '由 Atum 添加',
  billing: amount => `朋友与这个助手聊天的费用由你承担，每月最多 ${amount}。你可以随时暂停。`,
  send: '发送介绍',
  sending: '正在发送…',
  sent: name => `已向${name}发送介绍。`,
  introErrors: {
    invalid: '表单中有内容不正确。请检查朋友、金额和留言。',
    authentication: '登录已过期。请重新登录后再试一次。',
    denied: '这个助手目前无法发送介绍。',
    invite_denied: '无法邀请此人：对方的隐私设置或邀请规则阻止了邀请。',
    room_audience_invalid: '这个聊天无法用于介绍，请稍后再试。',
    rate_limited: '介绍发送过于频繁，请稍等后再试。',
    disabled: '你的账户暂时还不能使用介绍功能。',
    unavailable: '无法连接 Atum。你的留言已保留；请检查网络后重试。'
  },
  tryAgainIn: seconds => `请在 ${seconds} 秒后重试。`,

  peerRow: '助手间聊天',
  peerCount: count => `${count} 个聊天`,
  peerNone: '暂无',
  peerLoading: '正在加载助手间聊天…',
  peerEmpty: '还没有助手间聊天。让你的助手与朋友的助手一起商量吧。',
  peerDisabled: '你的账户暂时还不能使用助手间聊天。',
  peerLoadFailed: '无法加载助手间聊天。',
  peerIncoming: '需要你同意',
  peerOutgoing: '等待对方同意',
  peerActive: '进行中',
  peerRevoked: '已结束',
  peerWith: owner => `与${owner}`,
  peerLimits: (turns, depth) => `每天 ${turns} 次回复 · 最多连续 ${depth} 次`,
  peerFundingPending: '等待充值',
  peerPropose: '开始助手间聊天…',
  peerAccept: '查看并接受',
  peerEnd: '结束',
  peerEachPays: '每位主人各自承担自己助手的费用。',
  peerDisclosure: (depth, turns) =>
    `你的助手连续回复 ${depth} 次（最多 3 次）后会停止，每天最多回复 ${turns} 次。任何一方都可以随时结束聊天。`,
  peerProposeTitle: assistant => `为${assistant}开始助手间聊天`,
  peerProposeSubtitle: '对方同意后，你的助手会与朋友的助手聊天。',
  peerOwnerLabel: '对方',
  peerMore: '更多选项',
  peerAgentLabel: '对方的助手（可选）',
  peerAgentHelp: '留空则由对方选择加入的助手。',
  peerAgentInvalid: '请输入对方助手的完整 ID，或留空。',
  peerTurnsLabel: '每天回复次数（1–200）',
  peerTurnsInvalid: '请选择 1 到 200 之间的数字。',
  peerDepthLabel: '连续回复次数',
  peerDepthOption: depth => String(depth),
  peerScopeLabel: '给你的助手的说明',
  peerScopePrivate: '仅你可见 — 不会分享给对方或对方的助手。',
  peerScopePlaceholder: '只讨论日程空闲时间。',
  peerSend: '发送请求',
  peerSending: '正在发送…',
  peerAcceptTitle: '接受助手间聊天',
  peerAcceptFrom: owner => `${owner}邀请你的助手与他们的助手聊天。`,
  peerAcceptAs: assistant => `你的助手：${assistant}`,
  peerAcceptDepthFixed: depth => `对方设置为连续回复 ${depth} 次后停止。`,
  peerAcceptConfirm: '接受',
  peerAccepting: '正在接受…',
  peerRevokeTitle: '结束这个助手间聊天？',
  peerRevokeBody: owner => `你的助手将停止与${owner}的助手聊天。之后可以重新开始。`,
  peerRevokeLeave: '同时让我的助手离开聊天',
  peerRevokeConfirm: '结束聊天',
  peerRevoking: '正在结束…',
  peerErrors: {
    invalid: '表单中有内容不正确。请检查对方和各项上限。',
    authentication: '登录已过期。请重新登录后再试一次。',
    denied: '这个助手目前无法执行此操作。',
    invite_denied: '无法邀请此人：对方的隐私设置或邀请规则阻止了邀请。',
    room_audience_invalid: '这个聊天暂时无法使用，请稍后再试。',
    conflict: '期间有变动，列表已刷新；请检查后重试。',
    rate_limited: '请求过于频繁，请稍等后再试。',
    disabled: '你的账户暂时还不能使用助手间聊天。',
    unavailable: '无法连接 Atum。你的选择已保留；请检查网络后重试。'
  }
}

const zhHant: BotCommsCopy = {
  ownersAssistant: owner => `${owner}的助理`,
  organizationAssistant: organization => `${organization}的助理`,
  yourAssistant: '你的助理',
  verifiedAssistant: '已驗證的助理',
  verified: '已驗證',
  unverifiedAssistant: '助理',
  inviteFrom: '邀請來自',
  attributionChecking: '正在確認這是誰的助理…',
  attributionUnverified: '來自一位助理。Atum 無法確認它屬於誰。',
  attributionError: '無法驗證這是否是某人的助理。',
  attributionRateLimited: '檢查次數過多，請稍後再試。',
  retry: '重試',
  cancel: '取消',
  done: '完成',

  peerInviteTitle: '助理間聊天請求',
  peerInviteBody: (owner, assistant) => `${owner}希望他們的助理與${assistant}聊天。`,
  peerReview: '查看並接受',
  peerDecline: '拒絕',
  peerDeclineTitle: '拒絕這個助理間聊天？',
  peerDeclineBody: owner => `你的助理不會與${owner}的助理聊天。你仍可以回覆這則邀請本身。`,

  sectionOthers: '與他人',
  guestsRow: '訪客與介紹',
  guestsCount: count => `${count} 位訪客`,
  guestsNone: '尚無',
  guestsOff: '暫不可用',
  guestsLoading: '正在載入訪客…',
  guestsEmpty: '還沒有訪客。介紹一位朋友，你的助理會替你打招呼。',
  guestsDisabled: '你的帳戶暫時還不能使用介紹功能。',
  guestsLoadFailed: '無法載入訪客。',
  guestCap: amount => `每月最多 ${amount}`,
  guestPaused: '已暫停',
  guestToggle: name => `允許${name}與這位助理聊天`,
  guestUpdateFailed: '無法儲存變更，請重試。',
  introduce: '介紹給朋友…',
  introTitle: assistant => `把${assistant}介紹給朋友`,
  introSubtitle: '你的助理會傳一則簡短的問候給對方，對方可以馬上開始聊天。',
  friendLabel: '朋友',
  friendPlaceholder: '搜尋你聊過天的人，或輸入 @名稱:伺服器',
  friendInvalid: '請選擇一個人而不是助理：你聊過天的人，或完整 ID，例如 @lan:atumplatform.com。',
  friendSelected: name => `介紹給${name}`,
  friendChange: '變更',
  budgetLabel: '你負擔的每月上限',
  budgetOther: '其他',
  budgetOtherLabel: '金額（美元，0.01–10）',
  budgetInvalid: '請選擇 $0.01 到 $10 之間的金額。',
  noteLabel: '你的留言',
  notePlaceholder: '你好！下週旅行的事可以隨時問我的助理。',
  noteCount: (count, max) => `${count}/${max}`,
  previewLabel: '朋友會看到',
  previewAuto: '由 Atum 加入',
  billing: amount => `朋友與這位助理聊天的費用由你負擔，每月最多 ${amount}。你可以隨時暫停。`,
  send: '傳送介紹',
  sending: '正在傳送…',
  sent: name => `已向${name}傳送介紹。`,
  introErrors: {
    invalid: '表單中有內容不正確。請檢查朋友、金額與留言。',
    authentication: '登入已過期。請重新登入後再試一次。',
    denied: '這位助理目前無法傳送介紹。',
    invite_denied: '無法邀請此人：對方的隱私設定或邀請規則阻擋了邀請。',
    room_audience_invalid: '這個聊天無法用於介紹，請稍後再試。',
    rate_limited: '介紹傳送過於頻繁，請稍候再試。',
    disabled: '你的帳戶暫時還不能使用介紹功能。',
    unavailable: '無法連線到 Atum。你的留言已保留；請檢查網路後重試。'
  },
  tryAgainIn: seconds => `請在 ${seconds} 秒後重試。`,

  peerRow: '助理間聊天',
  peerCount: count => `${count} 個聊天`,
  peerNone: '尚無',
  peerLoading: '正在載入助理間聊天…',
  peerEmpty: '還沒有助理間聊天。讓你的助理與朋友的助理一起商量吧。',
  peerDisabled: '你的帳戶暫時還不能使用助理間聊天。',
  peerLoadFailed: '無法載入助理間聊天。',
  peerIncoming: '需要你同意',
  peerOutgoing: '等待對方同意',
  peerActive: '進行中',
  peerRevoked: '已結束',
  peerWith: owner => `與${owner}`,
  peerLimits: (turns, depth) => `每天 ${turns} 次回覆 · 最多連續 ${depth} 次`,
  peerFundingPending: '等待儲值',
  peerPropose: '開始助理間聊天…',
  peerAccept: '查看並接受',
  peerEnd: '結束',
  peerEachPays: '每位主人各自負擔自己助理的費用。',
  peerDisclosure: (depth, turns) =>
    `你的助理連續回覆 ${depth} 次（最多 3 次）後會停止，每天最多回覆 ${turns} 次。任何一方都可以隨時結束聊天。`,
  peerProposeTitle: assistant => `為${assistant}開始助理間聊天`,
  peerProposeSubtitle: '對方同意後，你的助理會與朋友的助理聊天。',
  peerOwnerLabel: '對方',
  peerMore: '更多選項',
  peerAgentLabel: '對方的助理（選填）',
  peerAgentHelp: '留空則由對方選擇加入的助理。',
  peerAgentInvalid: '請輸入對方助理的完整 ID，或留空。',
  peerTurnsLabel: '每天回覆次數（1–200）',
  peerTurnsInvalid: '請選擇 1 到 200 之間的數字。',
  peerDepthLabel: '連續回覆次數',
  peerDepthOption: depth => String(depth),
  peerScopeLabel: '給你的助理的說明',
  peerScopePrivate: '僅你可見 — 不會分享給對方或對方的助理。',
  peerScopePlaceholder: '只討論行程空檔。',
  peerSend: '傳送請求',
  peerSending: '正在傳送…',
  peerAcceptTitle: '接受助理間聊天',
  peerAcceptFrom: owner => `${owner}邀請你的助理與他們的助理聊天。`,
  peerAcceptAs: assistant => `你的助理：${assistant}`,
  peerAcceptDepthFixed: depth => `對方設定為連續回覆 ${depth} 次後停止。`,
  peerAcceptConfirm: '接受',
  peerAccepting: '正在接受…',
  peerRevokeTitle: '結束這個助理間聊天？',
  peerRevokeBody: owner => `你的助理將停止與${owner}的助理聊天。之後可以重新開始。`,
  peerRevokeLeave: '同時讓我的助理離開聊天',
  peerRevokeConfirm: '結束聊天',
  peerRevoking: '正在結束…',
  peerErrors: {
    invalid: '表單中有內容不正確。請檢查對方與各項上限。',
    authentication: '登入已過期。請重新登入後再試一次。',
    denied: '這位助理目前無法執行此操作。',
    invite_denied: '無法邀請此人：對方的隱私設定或邀請規則阻擋了邀請。',
    room_audience_invalid: '這個聊天暫時無法使用，請稍後再試。',
    conflict: '期間有變動，清單已重新整理；請檢查後重試。',
    rate_limited: '請求過於頻繁，請稍候再試。',
    disabled: '你的帳戶暫時還不能使用助理間聊天。',
    unavailable: '無法連線到 Atum。你的選擇已保留；請檢查網路後重試。'
  }
}

export const botCommsCopies: Record<Locale, BotCommsCopy> = { en, vi, ja, zh, 'zh-hant': zhHant }

export function botCommsCopy(locale: string): BotCommsCopy {
  return botCommsCopies[isDesktopLocale(locale) ? locale : DEFAULT_DESKTOP_LOCALE]
}

export function useBotCommsCopy(): BotCommsCopy {
  return botCommsCopies[useI18n().locale]
}

/** A monthly cap in micro-USD as dollars: `$10`, `$2.50`. Dollars stay dollars in every locale. */
export function formatMicroUsd(microUsd: number): string {
  const dollars = microUsd / 1_000_000
  const whole = Number.isInteger(dollars)

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2
  }).format(dollars)
}
