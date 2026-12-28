import type { AppDescriptor } from '../../../shared/app-catalog'
import { appChatCopy } from '../../../shared/matrix-app-chat-copy'

import { appLocalizedCopy } from './catalog-helpers'

export type AppBotOutcomeState = 'none' | 'pending' | 'answered' | 'undeliverable' | 'notice'
export interface AppBotOutcome {
  profile: 'atum.app-bot-outcome/1'
  state: AppBotOutcomeState
  code: string | null
  action:
    | { kind: 'open_setup' | 'open_app_route' | 'open_bot_dm' | 'connect_account'; app: string; route_id?: string }
    | { kind: 'retry_later' | 'wait' | 'acknowledge_unknown' }
    | null
  locale: string
}
export interface AppBotOutcomeBot { app: string; guest: boolean }

type AppBotLocale = 'en' | 'vi' | 'ja' | 'zh' | 'zh-hant'

const outcomeCopy: Record<AppBotLocale, Record<string, (app: string) => string>> = {
  en: {
    joined: a => `${a} is here. Mention @${a} or reply to ${a} to ask. ${a} uses only that message and one message you choose to quote; each question counts against the asker's own ${a} messages.`,
    now_group: a => `This is now a group. ${a} answers only when mentioned or replied to, and uses no one’s personal details or memory here.`,
    needs_intake: a => `${a} needs a few details from you before answering. Open ${a} to add them.`,
    needs_setup: a => `${a} didn't answer because you haven't set it up. Agree to its terms and start using it; only you can see this.`,
    guest_limit_reached: a => `You've reached the guest message limit for ${a}. Connect your ${a} account to keep chatting.`,
    quota_unavailable: a => `${a} can't check your guest messages right now. This is a temporary problem on our side; please try again in a few minutes.`,
    link_pending: a => `${a} is finishing your account connection. Please send again in a minute.`,
    allowance_exhausted: a => `You've used all your messages with ${a}. Pay in ${a}, then send again.`,
    busy: a => `${a} is still answering your previous message. Please send again in a few seconds.`,
    rate_limited: () => 'You are sending messages quickly. Please wait a few minutes and send again.',
    app_unavailable: a => `${a} is temporarily unavailable. Please try again in a few minutes.`,
    app_timeout: a => `${a} took longer than usual, so the answer could not be posted. If a message was used, contact support@atumplatform.com.`,
    outcome_unknown: a => `${a} may have received this message, but its answer didn't make it back here. The message may have been counted, and Atum is checking. If no answer reaches you, email support@atumplatform.com.`,
    missed_while_offline: a => `${a} was away when you sent this. Please send it again.`,
    sent_before_link: a => `${a} is now connected to your account. This message was sent before that, so please send it again.`,
    unsupported_content: a => `${a} can only read text messages for now.`,
    message_too_long: a => `That message is too long for ${a}. Please split it and send it again.`,
    cannot_read: a => `${a} couldn't read this message. Please update Atum and send it again.`,
    unverified_sender: a => `${a} only answers messages from a Mac verified on your account. Verify this Mac in Atum Settings.`,
    andy_group_declined: a => `${a} only chats one-on-one for now. You can message ${a} here.`,
    groups_unavailable: a => `${a} only chats one-on-one. Open a private chat with ${a}.`,
    andy_leaving: a => `${a} only chats one-on-one, so ${a} is leaving this chat. You can message ${a} privately anytime.`,
    direct_only_leaving: a => `${a} only chats one-on-one, so ${a} is leaving this chat. You can message ${a} privately anytime.`,
    undeliverable: a => `${a} answered, but the answer could not be posted in the group.`,
    no_turn: a => `${a} hasn't answered this message. Make sure Atum is up to date, then try again in a few minutes.`
  },
  vi: {
    joined: a => `${a} đã vào nhóm. Nhắc @${a} hoặc trả lời tin của ${a} để hỏi. ${a} chỉ dùng tin nhắn đó và một tin bạn chọn trích dẫn; mỗi câu hỏi tính vào lượt ${a} của chính người hỏi.`,
    now_group: a => `Đây giờ là nhóm. ${a} chỉ trả lời khi được nhắc hoặc khi bạn trả lời tin của ${a}, và không dùng thông tin cá nhân hay ký ức của ai ở đây.`,
    needs_intake: a => `${a} cần thêm vài thông tin của bạn trước khi trả lời. Hãy mở ${a} để điền.`,
    needs_setup: a => `${a} chưa trả lời vì bạn chưa bắt đầu. Hãy đồng ý điều khoản và bắt đầu dùng ${a}; chỉ bạn thấy thông báo này.`,
    guest_limit_reached: a => `Bạn đã dùng hết lượt nhắn khách với ${a}. Hãy kết nối tài khoản ${a} để tiếp tục trò chuyện.`,
    quota_unavailable: a => `${a} chưa kiểm tra được lượt nhắn khách lúc này. Đây là sự cố tạm thời từ phía chúng tôi; bạn thử lại sau ít phút nhé.`,
    link_pending: a => `${a} đang hoàn tất kết nối tài khoản của bạn. Bạn gửi lại sau một phút nhé.`,
    allowance_exhausted: a => `Bạn đã dùng hết lượt nhắn với ${a}. Hãy thanh toán trong ${a}, rồi gửi lại.`,
    busy: a => `${a} vẫn đang trả lời tin trước của bạn. Bạn gửi lại sau ít giây nhé.`,
    rate_limited: () => 'Bạn đang nhắn hơi nhanh. Bạn đợi vài phút rồi gửi lại nhé.',
    app_unavailable: a => `${a} đang tạm gián đoạn. Bạn thử lại sau ít phút nhé.`,
    app_timeout: a => `${a} trả lời lâu hơn bình thường nên chưa gửi được câu trả lời. Nếu lượt nhắn đã bị trừ mà không có câu trả lời, hãy liên hệ support@atumplatform.com.`,
    outcome_unknown: a => `${a} có thể đã nhận tin này nhưng câu trả lời không về được đây. Lượt nhắn có thể đã được tính và Atum đang kiểm tra lại. Nếu bạn không nhận được câu trả lời, hãy báo support@atumplatform.com.`,
    missed_while_offline: a => `Xin lỗi, ${a} tạm vắng lúc bạn nhắn. Bạn gửi lại tin nhắn nhé.`,
    sent_before_link: a => `${a} đã kết nối với tài khoản của bạn. Tin này được gửi trước khi kết nối, bạn gửi lại nhé.`,
    unsupported_content: a => `${a} hiện chỉ đọc được tin nhắn chữ.`,
    message_too_long: a => `Tin nhắn dài quá để ${a} đọc. Bạn chia nhỏ rồi gửi lại nhé.`,
    cannot_read: a => `${a} chưa đọc được tin nhắn này. Bạn cập nhật Atum rồi gửi lại nhé.`,
    unverified_sender: a => `${a} chỉ trả lời tin nhắn từ máy đã được xác minh trong tài khoản của bạn. Hãy xác minh máy này trong Cài đặt Atum.`,
    andy_group_declined: a => `${a} chỉ trò chuyện riêng nên chưa thể vào nhóm. Bạn cứ nhắn cho ${a} ở đây nhé.`,
    groups_unavailable: a => `${a} chỉ trò chuyện riêng. Hãy mở chat riêng với ${a}.`,
    andy_leaving: a => `${a} chỉ trò chuyện riêng nên sẽ rời cuộc trò chuyện này. Bạn có thể nhắn riêng cho ${a} bất cứ lúc nào.`,
    direct_only_leaving: a => `${a} chỉ trò chuyện riêng nên sẽ rời cuộc trò chuyện này. Bạn có thể nhắn riêng cho ${a} bất cứ lúc nào.`,
    undeliverable: a => `${a} đã trả lời nhưng chưa gửi được câu trả lời vào nhóm.`,
    no_turn: a => `${a} chưa trả lời tin này. Hãy kiểm tra Atum đã được cập nhật, rồi thử lại sau ít phút.`
  },
  ja: {
    joined: a => `${a} が参加しました。@${a}へのメンションまたは${a}への返信で質問できます。${a} はそのメッセージと、あなたが選んだ引用1件だけを使います。`,
    now_group: a => `このチャットはグループになりました。${a} はメンションまたは ${a} への返信にだけ答え、ここでは誰の個人情報や記憶も使いません。`,
    needs_intake: a => `${a} が回答するには、いくつか情報の入力が必要です。${a} を開いて入力してください。`,
    needs_setup: a => `${a} はまだ回答していません。利用条件に同意して開始してください。これはあなただけに表示されます。`,
    guest_limit_reached: a => `${a} のゲストメッセージ上限に達しました。${a} アカウントを接続すると続けられます。`,
    quota_unavailable: a => `${a} は現在ゲストメッセージを確認できません。こちら側の一時的な問題です。数分後にもう一度お試しください。`,
    link_pending: a => `${a} はアカウント接続を完了しています。1分後にもう一度送信してください。`,
    allowance_exhausted: a => `${a}のメッセージを使い切りました。${a}で支払ってからもう一度送信してください。`,
    busy: a => `${a} は前のメッセージに回答中です。少し待ってからもう一度送信してください。`,
    rate_limited: () => '送信が速すぎます。数分待ってからもう一度送信してください。',
    app_unavailable: a => `${a} は一時的に利用できません。数分後にもう一度お試しください。`,
    app_timeout: a => `${a} の回答に時間がかかり、グループに投稿できませんでした。`,
    outcome_unknown: a => `${a} がこのメッセージを受け取った可能性がありますが、回答がここに届きませんでした。メッセージ数に数えられた可能性があり、Atum が確認しています。回答が届かない場合は support@atumplatform.com までご連絡ください。`,
    missed_while_offline: a => `${a} はメッセージ送信時に不在でした。もう一度送信してください。`,
    sent_before_link: a => `${a} は現在アカウントに接続されています。このメッセージは接続前に送られました。`,
    unsupported_content: a => `${a} は現在テキストメッセージだけを読めます。`,
    message_too_long: a => `このメッセージは${a}が読むには長すぎます。分けて送信してください。`,
    cannot_read: a => `${a} はこのメッセージを読めませんでした。Atumを更新してもう一度送信してください。`,
    unverified_sender: a => `${a} はアカウントで確認済みのMacからのメッセージだけに回答します。Atum設定でこのMacを確認してください。`,
    andy_group_declined: a => `${a} は1対1のチャットのみ対応しています。ここで ${a} にメッセージできます。`,
    groups_unavailable: a => `${a} は1対1のチャットのみ対応しています。プライベートチャットを開いてください。`,
    andy_leaving: a => `${a} は1対1のチャットのみ対応しているため、このチャットを退出します。いつでも ${a} に個別でメッセージできます。`,
    direct_only_leaving: a => `${a} は1対1のチャットのみ対応しているため、このチャットを退出します。いつでも ${a} に個別でメッセージできます。`,
    undeliverable: a => `${a} は回答しましたが、グループに投稿できませんでした。`,
    no_turn: a => `${a} はこのメッセージにまだ返信していません。Atumを更新してから後でもう一度お試しください。`
  },
  zh: {
    joined: a => `${a} 已加入群组。提及 @${a} 或回复 ${a} 即可提问。${a} 只使用该消息和您选择引用的一条消息。`,
    now_group: a => `这里现在是群组。${a} 只会在被提及或收到回复时回答，并且不会使用任何人的个人资料或记忆。`,
    needs_intake: a => `${a} 需要你先提供一些信息才能回答。请打开 ${a} 填写。`,
    needs_setup: a => `${a} 尚未回答，因为您还没有开始。请同意条款并开始使用；只有您能看到此消息。`,
    guest_limit_reached: a => `您已达到 ${a} 的访客消息上限。请连接您的 ${a} 账户以继续聊天。`,
    quota_unavailable: a => `${a} 目前无法检查访客消息。这是我们这边的临时问题；请几分钟后再试。`,
    link_pending: a => `${a} 正在完成账户连接。请一分钟后再发送。`,
    allowance_exhausted: a => `您已用完 ${a} 的消息额度。请在 ${a} 中付费后再发送。`,
    busy: a => `${a} 仍在回复您之前的消息。请稍后再发送。`,
    rate_limited: () => '您发送得太快了。请等待几分钟后再发送。',
    app_unavailable: a => `${a} 暂时不可用。请稍后再试。`,
    app_timeout: a => `${a} 回复时间过长，无法发布到群组。`,
    outcome_unknown: a => `${a} 可能已收到这条消息，但回答没有送达这里。这条消息可能已被计入，Atum 正在核查。若始终没有收到回答，请联系 support@atumplatform.com。`,
    missed_while_offline: a => `${a} 在您发送时离线。请再发送一次。`,
    sent_before_link: a => `${a} 现已连接到您的账户。这条消息在连接前发送。`,
    unsupported_content: a => `${a} 目前只能读取文字消息。`,
    message_too_long: a => `这条消息太长，${a} 无法读取。请拆分后再发送。`,
    cannot_read: a => `${a} 无法读取这条消息。请更新 Atum 后再发送。`,
    unverified_sender: a => `${a} 只会回复来自您账户已验证 Mac 的消息。请在 Atum 设置中验证此 Mac。`,
    andy_group_declined: a => `${a} 目前仅支持一对一聊天。你可以在这里私信 ${a}。`,
    groups_unavailable: a => `${a} 仅支持一对一聊天。请打开私聊。`,
    andy_leaving: a => `${a} 仅支持一对一聊天，因此将离开这个聊天。你可以随时私信 ${a}。`,
    direct_only_leaving: a => `${a} 仅支持一对一聊天，因此将离开这个聊天。你可以随时私信 ${a}。`,
    undeliverable: a => `${a} 已回答，但无法发布到群组。`,
    no_turn: a => `${a} 尚未回复这条消息。请确认 Atum 已更新后稍后再试。`
  },
  'zh-hant': {
    joined: a => `${a} 已加入群組。提及 @${a} 或回覆 ${a} 即可提問。${a} 只使用該訊息和您選擇引用的一則訊息。`,
    now_group: a => `這裡現在是群組。${a} 只會在被提及或收到回覆時回答，並且不會使用任何人的個人資料或記憶。`,
    needs_intake: a => `${a} 需要你先提供一些資料才能回答。請開啟 ${a} 填寫。`,
    needs_setup: a => `${a} 尚未回答，因為您還沒有開始。請同意條款並開始使用；只有您能看到此訊息。`,
    guest_limit_reached: a => `您已達到 ${a} 的訪客訊息上限。請連結您的 ${a} 帳戶以繼續聊天。`,
    quota_unavailable: a => `${a} 目前無法檢查訪客訊息。這是我們這邊的暫時問題；請幾分鐘後再試。`,
    link_pending: a => `${a} 正在完成帳戶連結。請一分鐘後再傳送。`,
    allowance_exhausted: a => `您已用完 ${a} 的訊息額度。請在 ${a} 中付費後再傳送。`,
    busy: a => `${a} 仍在回覆您之前的訊息。請稍後再傳送。`,
    rate_limited: () => '您傳送得太快了。請等待幾分鐘後再傳送。',
    app_unavailable: a => `${a} 暫時無法使用。請稍後再試。`,
    app_timeout: a => `${a} 回覆時間過長，無法發佈到群組。`,
    outcome_unknown: a => `${a} 可能已收到這則訊息，但回答沒有送達這裡。這則訊息可能已被計入，Atum 正在核查。若一直沒有收到回答，請聯絡 support@atumplatform.com。`,
    missed_while_offline: a => `${a} 在您傳送時離線。請再傳送一次。`,
    sent_before_link: a => `${a} 現已連結到您的帳戶。這則訊息在連結前傳送。`,
    unsupported_content: a => `${a} 目前只能讀取文字訊息。`,
    message_too_long: a => `這則訊息太長，${a} 無法讀取。請拆分後再傳送。`,
    cannot_read: a => `${a} 無法讀取這則訊息。請更新 Atum 後再傳送。`,
    unverified_sender: a => `${a} 只會回覆來自您帳戶已驗證 Mac 的訊息。請在 Atum 設定中驗證此 Mac。`,
    andy_group_declined: a => `${a} 目前只支援一對一聊天。你可以在這裡私訊 ${a}。`,
    groups_unavailable: a => `${a} 只支援一對一聊天。請開啟私人聊天。`,
    andy_leaving: a => `${a} 只支援一對一聊天，因此將離開這個聊天。你可以隨時私訊 ${a}。`,
    direct_only_leaving: a => `${a} 只支援一對一聊天，因此將離開這個聊天。你可以隨時私訊 ${a}。`,
    undeliverable: a => `${a} 已回答，但無法發佈到群組。`,
    no_turn: a => `${a} 尚未回覆這則訊息。請確認 Atum 已更新後稍後再試。`
  }
}

const appNameOf = (app: string) =>
  /^[a-z][a-z0-9_-]*$/u.test(app) ? app.replace(/(^|[_-])([a-z])/gu, (_m, gap: string, ch: string) => `${gap ? ' ' : ''}${ch.toUpperCase()}`) : app

export function appBotOutcomeText(locale: string | undefined, code: string | null, app?: string, descriptor?: Pick<AppDescriptor, 'app' | 'bot' | 'name'>): string {
  const lang: AppBotLocale = locale === 'vi' || locale === 'ja' || locale === 'zh' || locale === 'zh-hant' ? locale : 'en'
  const name = descriptor?.bot?.display_name?.trim() || appLocalizedCopy(descriptor?.name ?? null, lang).trim() || appNameOf(descriptor?.app?.trim() || app?.trim() || '') || appChatCopy(lang).botFallbackName
  const copy = outcomeCopy[lang]
  return code && Object.hasOwn(copy, code) ? copy[code]!(name) : copy.no_turn!(name)
}

const ROUTE_ID = /^[a-z][a-z0-9_-]{0,63}$/u
const GUEST_ACTION_BY_CODE: Record<string, string> = { guest_limit_reached: 'connect_account', quota_unavailable: 'retry_later', busy: 'wait', outcome_unknown: 'acknowledge_unknown' }

export function parseAppBotOutcome(value: unknown, bot: AppBotOutcomeBot): AppBotOutcome {
  const raw = value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  const action = raw?.action !== null && typeof raw?.action === 'object' && !Array.isArray(raw.action) ? raw.action as Record<string, unknown> : null
  const appAction = Boolean(action && ['open_setup', 'open_bot_dm', 'open_app_route', 'connect_account'].includes(String(action.kind)) && action.app === bot.app && (action.kind !== 'open_app_route' || (typeof action.route_id === 'string' && ROUTE_ID.test(action.route_id))))
  const noAppAction = Boolean(action && ['retry_later', 'wait', 'acknowledge_unknown'].includes(String(action.kind)) && (action.app === undefined || action.app === bot.app))
  const guestValid = !action || (action.kind !== 'connect_account' && !noAppAction) || (action.kind === GUEST_ACTION_BY_CODE[String(raw?.code)] && (action.kind !== 'connect_account' || (bot.guest && action.app === bot.app)))
  if (raw?.profile !== 'atum.app-bot-outcome/1' || !['none', 'pending', 'answered', 'undeliverable', 'notice'].includes(String(raw.state)) ||
    (raw.code !== null && typeof raw.code !== 'string') || (raw.locale !== 'vi' && raw.locale !== 'en') || (raw.action !== null && (!(appAction || noAppAction) || !guestValid))) {
    throw new Error('app_bot_outcome_invalid')
  }
  return {
    profile: raw.profile, state: raw.state as AppBotOutcomeState, code: raw.code, locale: raw.locale,
    action: action
      ? appAction
        ? { kind: action.kind as 'open_setup' | 'open_app_route' | 'open_bot_dm' | 'connect_account', app: bot.app, ...(action.kind === 'open_app_route' ? { route_id: action.route_id as string } : {}) }
        : { kind: action.kind as 'retry_later' | 'wait' | 'acknowledge_unknown' }
      : null
  }
}

export const appBotOutcomeUnreadableLine = (error: unknown) => {
  const text = error instanceof Error ? error.message : ''
  return `[Matrix] app bot outcome unreadable code=${/^[a-z][a-z_]{0,63}$/u.test(text) ? text : 'failed'}`
}

export const APP_BOT_OUTCOME_DELAYS = [2_000, 3_000, 5_000, 10_000, 20_000, 40_000, 50_000] as const

export async function pollAppBotOutcome(
  read: () => Promise<AppBotOutcome>, wait: (ms: number) => Promise<void>, onUpdate: (o: AppBotOutcome) => void,
  now: () => number = () => performance.now(), onError?: (error: unknown) => void
): Promise<AppBotOutcome> {
  let outcome: AppBotOutcome = { profile: 'atum.app-bot-outcome/1', state: 'none', code: null, action: null, locale: 'en' }
  const startedAt = now()
  let pollAt = 0
  for (const delay of APP_BOT_OUTCOME_DELAYS) {
    pollAt += delay
    await wait(Math.max(0, startedAt + pollAt - now()))
    try { outcome = await read() } catch (err) { onError?.(err); continue }
    onUpdate(outcome)
    if (outcome.state === 'answered' || outcome.state === 'undeliverable' || outcome.state === 'notice') { return outcome }
  }
  return { ...outcome, state: 'notice', code: 'no_turn' }
}
