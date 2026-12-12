import { type Locale, useI18n } from '@/i18n'

import type { MatrixConnectedModelProblem, MatrixEffort } from '../../shared/matrix-models'
import type { MatrixShelfRetention } from '../../shared/matrix-shelf-models'
import type { MatrixSubscriptionFallbackWhy } from '../../shared/matrix-subscription-fallback'
import type { WorkRelayEffort } from '../../shared/matrix-work-relay'

import { taglines } from './model-picker-labels.json'

/**
 * The model picker's words. Vietnamese first: short, warm, no "reasoning", "provider" or
 * "token". The picker names whose model changes: a connected route is this assistant on this
 * Mac, Atum's own model is this conversation, and a cloud model belongs to the assistant in the
 * cloud. A connection the person made never mentions Protons. An OpenRouter shelf model is paid
 * in Protons, so its row shows its price, and only its tooltip names the unit (a million tokens).
 */
interface ModelPickerCopy {
  /** The three Atum lineup descriptors shown beneath their model names. */
  taglines: Record<'everyday' | 'hard' | 'flagship', string>
  effort: string
  /**
   * Thinking labels shared by the picker and the phone export.
   */
  efforts: Record<WorkRelayEffort, string>
  effortHelp: Record<MatrixEffort, string>
  /** Under Kỹ, for Atum's models only. */
  effortProtons: string
  connected: string
  atumProvider: string
  thisAssistant: string
  backToAtum: string
  connections: string
  connectionsHelp: string
  /** The plain menu's heading, above Atum's models. */
  answersWith: (assistant?: string) => string
  /** The plain menu's last row: sign in to a plan the person already pays for. Kept for the phone
   * export (phone-chat-keys.json); the desktop's plain menu now names ChatGPT (`useChatGpt`). */
  useSubscription: string
  /** The plain menu's last row when ChatGPT is not connected: it starts the ChatGPT sign-in. */
  useChatGpt: string
  /** D6: ChatGPT greyed in an assistant's picker. One line; its one action opens Work. */
  chatgptInWork: string
  openWork: string
  /** The composer chip's tooltip while the chosen plan cannot answer (the chip opens the picker). */
  planUnavailable: Record<'mac_offline' | 'no_mac' | 'reconnect', (plan: string) => string>
  /** The faint line under an answer a fallback model gave, and its tooltip. Never a cost. */
  fallbackAnswer: string
  /** `consent_off` stays its own reason (never `other`): the line beside it offers Allow once. */
  fallbackWhy: Record<MatrixSubscriptionFallbackWhy, (plan: string) => string>
  /** The once-per-conversation Google switch line; the model is Atum's own name, when known. */
  googleSwitched: (model?: string) => string
  /** T3's trailing row that unfolds a provider's older models, and folds them again (Neon copy, 2026-12-12). */
  showOlderModels: string
  hideOlderModels: string
  /** The model line under the thinking level, and the list it opens. */
  chooseModel: string
  modelsLoading: string
  /** One model whose name is not known yet (the chip, a row): never a built-in model name. */
  modelLoading: string
  modelsFailed: string
  modelsUnavailable: string
  modelsRetry: string
  modelsOnlyOne: string
  modelsSignedOut: string
  modelsMore: string
  /** Why a switch of a connected model did not happen; nothing changed in each case. */
  switchProblem: Record<MatrixConnectedModelProblem, string>
  /** The card's top section: Atum's own models and every starred model. */
  defaultsAndFavorites: string
  favorites: string
  modelSources: string
  /** Beside the model that answers when nothing else is chosen. */
  badgeDefault: string
  /** The account subscriptions group and its connect row (2026-10-27). */
  subscriptions: string
  connectChatGpt: string
  connectOpencode: string
  /** A cloud agent's OpenCode Go connection lapsed: the row leads back to Settings. */
  reconnectOpencode: string
  /** The group heading when ChatGPT is the one plan listing models here. */
  yourChatGpt: string
  /** A saved ChatGPT sign-in that stopped working: one line, then one Reconnect row. */
  chatgptSignedOut: string
  reconnectChatGpt: string
  /** One row when neither plan is connected: it leads to Settings › Advanced › Subscriptions. */
  useYourPlan: string
  /** The bar pinned at the card's foot: search, and the filter button's menu. */
  searchPlaceholder: string
  filter: string
  filterWith(summary: string): string
  favoritesOnly: string
  accountFilter: string
  allConnections: string
  signInAgain: string
  modelList: string
  current: string
  favorite: string
  unfavorite: string
  favoritesEmpty: string
  noMatches: string
  clearSearch: string
  noModels: string
  needsSignIn(names: string): string
  planAccount: (provider: string) => string
  /** A plan row's Macs, in its tooltip and label: each Mac that serves it, on or off (T3's machine rows). */
  machineOn: (mac: string) => string
  machineOff: (mac: string) => string
  /** A Mac whose fact carries no name. */
  aMac: string
  /** A plan model every Mac that serves it is off for: the row waits, greyed. */
  macsOff: string
  modelUnavailableOnMac: string
  useModelDefault: string
  keyAccount: string
  thisMac: string
  /** Exactly what a pick changes. */
  changesAssistant(agent: string): string
  changesConversation: string
  changesCloudAssistant: string
  /** Read only by the phone, until it reads changesCloudAssistant; then delete. */
  cloudAtumOnly: string
  /** Destination copy used as the Atum/provider rail moves between cloud and this Mac. */
  cloud: string
  /** A saved level the chosen model does not advertise. */
  effortUnsupported(level: string): string
  effortNoLevels(level: string): string
  useEffort(level: string): string
  effortReconciled(level: string): string
  effortReconcileFailed: string
  switchRefused: string
  /** An OpenRouter shelf row's price line: Protons per million tokens read / written. */
  shelfPrice(input: string, output: string): string
  /** The same price in full, in the row's tooltip. */
  shelfPriceDetail(input: string, output: string): string
  /** Beside a shelf model that costs more than Atum's own models: a label, never a confirmation. */
  shelfCostly: string
  shelfCostlyDetail: string
  /** What the provider keeps, in the tooltip. Training is never allowed. */
  shelfRetention: Record<MatrixShelfRetention, string>
}

/**
 * The thinking levels by the provider's own words, exactly as Work's picker (T3 Code) shows them: the
 * descriptor labels Codex, Claude and ACP agents send (Off, Minimal, Low, Medium, High, Extra High,
 * Max). Owner 2026-11-29: no Atum relabel ("Quick / Balanced") in either picker. They are product
 * words, not translated, as in Work; only the column heading follows the app's language.
 */
const PROVIDER_EFFORT_LABELS: ModelPickerCopy['efforts'] = {
  none: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra High',
  max: 'Max',
  ultra: 'Ultra',
  ultrathink: 'Ultrathink'
}

const THINKING_HEADING: Record<Locale, string> = {
  en: 'Thinking',
  vi: 'Mức suy nghĩ',
  ja: '思考の深さ',
  zh: '思考深度',
  'zh-hant': '思考深度'
}

/**
 * The words both pickers share: the thinking heading and levels, and Atum's line-up taglines
 * (model-picker-labels.json, which Work keeps a byte-identical copy of).
 */
function pickerLabels(locale: Locale): Pick<ModelPickerCopy, 'effort' | 'efforts' | 'taglines'> {
  return {
    effort: THINKING_HEADING[locale],
    efforts: PROVIDER_EFFORT_LABELS,
    taglines: { everyday: taglines.everyday[locale], hard: taglines.hard[locale], flagship: taglines.flagship[locale] }
  }
}

const en: ModelPickerCopy = {
  ...pickerLabels('en'),
  effortHelp: {
    low: 'Answers fast, for simple things.',
    medium: 'Right for most things.',
    high: 'Takes longer and thinks harder.'
  },
  effortProtons: 'Thinking longer uses more Protons.',
  connected: 'Your connection · no Protons used',
  atumProvider: 'Atum',
  thisAssistant: 'this assistant',
  backToAtum: 'Switch back to Atum’s AI',
  connections: 'Connections…',
  connectionsHelp: 'Use your ChatGPT or OpenCode Go plan.',
  answersWith: (assistant?: string) => (assistant ? `${assistant} answers with` : 'Answers with'),
  useSubscription: 'Use a subscription you pay for',
  useChatGpt: 'Use your ChatGPT subscription',
  chatgptInWork: 'Your plan works in Work on your Mac',
  openWork: 'Open Work',
  planUnavailable: {
    mac_offline: plan => `${plan} can’t answer: your Mac is offline`,
    no_mac: plan => `${plan} isn’t ready for your assistants yet`,
    reconnect: plan => `Reconnect ${plan} to use it`
  },
  googleSwitched: model =>
    `Switched to ${model ?? 'Atum’s model'} for this conversation because it now includes Google data`,
  fallbackAnswer: 'Answered with a fallback',
  fallbackWhy: {
    consent_off: plan => `${plan} wasn’t allowed for your assistants yet`,
    offline: plan => `${plan} was offline`,
    limit: plan => `${plan} reached its limit`,
    slow: plan => `${plan} didn’t answer in time`,
    other: plan => `${plan} was unavailable`
  },
  showOlderModels: 'Show more',
  hideOlderModels: 'Show fewer',
  chooseModel: 'Choose a model',
  modelsLoading: 'Loading models…',
  modelLoading: 'Loading model…',
  modelsFailed: 'Couldn’t load this connection’s models.',
  modelsUnavailable: 'Couldn’t reach this assistant’s connections. Check Connections and try again.',
  modelsRetry: 'Try again',
  modelsOnlyOne: 'No other models on this connection.',
  modelsSignedOut: 'This connection needs you to sign in again.',
  modelsMore: 'All models in Connections…',
  switchProblem: {
    busy: 'Your assistant is busy. Try again in a moment.',
    unavailable: 'Couldn’t choose this model for this assistant right now.',
    failed: 'Couldn’t switch the model. Please try again.'
  },
  defaultsAndFavorites: 'Defaults & favorites',
  favorites: 'Favorites',
  modelSources: 'Model families',
  badgeDefault: 'Default',
  subscriptions: 'Subscriptions',
  connectChatGpt: 'Connect ChatGPT',
  connectOpencode: 'Connect OpenCode Go',
  reconnectOpencode: 'Reconnect OpenCode Go',
  yourChatGpt: 'Your ChatGPT',
  chatgptSignedOut: 'ChatGPT needs you to sign in again.',
  reconnectChatGpt: 'Reconnect ChatGPT',
  useYourPlan: 'Use your ChatGPT or OpenCode plan',
  searchPlaceholder: 'Search models…',
  filter: 'Filter',
  filterWith: summary => `Filter: ${summary}`,
  favoritesOnly: 'Favorites only',
  accountFilter: 'Filter by connection',
  allConnections: 'All connections',
  signInAgain: 'Sign in again',
  modelList: 'Models',
  current: 'Current',
  favorite: 'Add to favorites',
  unfavorite: 'Remove from favorites',
  favoritesEmpty: 'No favorite models yet. Star one to find it here.',
  noMatches: 'No models match this search.',
  clearSearch: 'Clear search',
  noModels: 'No models are available through this assistant’s connections.',
  needsSignIn: names => `Sign in again for ${names} in Connections.`,
  planAccount: provider => `${provider} plan`,
  machineOn: mac => `${mac} is on`,
  machineOff: mac => `${mac} is off`,
  aMac: 'A Mac',
  macsOff: 'Your Macs are off',
  modelUnavailableOnMac: 'This Mac doesn’t offer this model',
  useModelDefault: 'Use model default',
  keyAccount: 'API key',
  thisMac: 'This Mac',
  changesAssistant: agent => `${agent} on this Mac`,
  changesConversation: 'This conversation only',
  changesCloudAssistant: 'This assistant',
  cloudAtumOnly: 'This assistant',
  cloud: 'Cloud',
  effortUnsupported: level => `This model doesn’t offer ${level}. Choose a level it supports.`,
  effortNoLevels: level => `This model sets its own thinking level; your saved ${level} does not apply.`,
  useEffort: level => `Use ${level}`,
  effortReconciled: level => `Thinking is now ${level} for this model.`,
  effortReconcileFailed: 'The model changed, but its thinking level could not be updated.',
  switchRefused: 'Couldn’t change the model.',
  shelfPrice: (input, output) => `${input} / ${output} Protons`,
  shelfPriceDetail: (input, output) =>
    `Per million tokens: ${input} Protons to read, ${output} Protons to write.`,
  shelfCostly: 'Costs more',
  shelfCostlyDetail: 'Uses more Protons than Atum’s own models.',
  shelfRetention: {
    zero_data_retention: 'Not stored and never used for training.',
    safety_retention: 'Never used for training; kept briefly for safety checks.',
    provider_policy: 'Never used for training.'
  }
}

const vi: ModelPickerCopy = {
  ...pickerLabels('vi'),
  effortHelp: {
    low: 'Trả lời nhanh, hợp với việc đơn giản.',
    medium: 'Hợp với hầu hết mọi việc.',
    high: 'Lâu hơn một chút, suy nghĩ kỹ hơn.'
  },
  effortProtons: 'Suy nghĩ kỹ hơn sẽ dùng nhiều Proton hơn.',
  connected: 'Kết nối của bạn · không dùng Proton',
  atumProvider: 'Atum',
  thisAssistant: 'trợ lý này',
  backToAtum: 'Quay lại AI của Atum',
  connections: 'Kết nối…',
  connectionsHelp: 'Dùng gói ChatGPT hoặc OpenCode Go của bạn.',
  answersWith: (assistant?: string) => (assistant ? `${assistant} trả lời bằng` : 'Trả lời bằng'),
  useSubscription: 'Dùng gói đăng ký bạn đang trả',
  useChatGpt: 'Dùng gói ChatGPT của bạn',
  chatgptInWork: 'Gói của bạn dùng trong Work trên máy Mac',
  openWork: 'Mở Work',
  planUnavailable: {
    mac_offline: plan => `${plan} chưa trả lời được: máy Mac của bạn đang tắt`,
    no_mac: plan => `${plan} chưa dùng được cho trợ lý của bạn`,
    reconnect: plan => `Kết nối lại ${plan} để dùng`
  },
  googleSwitched: model =>
    `Đã chuyển sang ${model ?? 'mô hình của Atum'} cho cuộc trò chuyện này vì giờ có dữ liệu Google`,
  fallbackAnswer: 'Đã trả lời bằng mô hình dự phòng',
  fallbackWhy: {
    consent_off: plan => `${plan} chưa được cho phép dùng với trợ lý`,
    offline: plan => `Lúc đó ${plan} không kết nối được`,
    limit: plan => `${plan} đã chạm giới hạn`,
    slow: plan => `${plan} không trả lời kịp`,
    other: plan => `Lúc đó ${plan} không dùng được`
  },
  showOlderModels: 'Xem thêm',
  hideOlderModels: 'Thu gọn',
  chooseModel: 'Chọn mô hình',
  modelsLoading: 'Đang tải danh sách mô hình…',
  modelLoading: 'Đang tải mô hình…',
  modelsFailed: 'Chưa tải được danh sách mô hình của kết nối này.',
  modelsUnavailable: 'Chưa kết nối được tới các kết nối của trợ lý. Bạn kiểm tra Kết nối rồi thử lại nhé.',
  modelsRetry: 'Thử lại',
  modelsOnlyOne: 'Kết nối này không có mô hình nào khác.',
  modelsSignedOut: 'Kết nối này cần bạn đăng nhập lại.',
  modelsMore: 'Xem tất cả trong Kết nối…',
  switchProblem: {
    busy: 'Trợ lý đang bận. Bạn thử lại sau chút nữa nhé.',
    unavailable: 'Chưa chọn được mô hình cho trợ lý này lúc này.',
    failed: 'Chưa đổi được mô hình. Bạn thử lại nhé.'
  },
  defaultsAndFavorites: 'Mặc định & yêu thích',
  favorites: 'Yêu thích',
  modelSources: 'Nhóm mô hình',
  badgeDefault: 'Mặc định',
  subscriptions: 'Gói đăng ký',
  connectChatGpt: 'Kết nối ChatGPT',
  connectOpencode: 'Kết nối OpenCode Go',
  reconnectOpencode: 'Kết nối lại OpenCode Go',
  yourChatGpt: 'ChatGPT của bạn',
  chatgptSignedOut: 'ChatGPT cần bạn đăng nhập lại.',
  reconnectChatGpt: 'Kết nối lại ChatGPT',
  useYourPlan: 'Dùng gói ChatGPT hoặc OpenCode của bạn',
  searchPlaceholder: 'Tìm mô hình…',
  filter: 'Lọc',
  filterWith: summary => `Lọc: ${summary}`,
  favoritesOnly: 'Chỉ yêu thích',
  accountFilter: 'Lọc theo kết nối',
  allConnections: 'Mọi kết nối',
  signInAgain: 'Đăng nhập lại',
  modelList: 'Mô hình',
  current: 'Đang dùng',
  favorite: 'Thêm vào yêu thích',
  unfavorite: 'Bỏ khỏi yêu thích',
  favoritesEmpty: 'Chưa có mô hình yêu thích. Bạn đánh dấu sao để tìm lại nhanh hơn.',
  noMatches: 'Không có mô hình nào khớp với tìm kiếm.',
  clearSearch: 'Xóa tìm kiếm',
  noModels: 'Chưa có mô hình nào dùng được qua các kết nối của trợ lý này.',
  needsSignIn: names => `Đăng nhập lại ${names} trong Kết nối.`,
  planAccount: provider => `Gói ${provider}`,
  machineOn: mac => `${mac} đang bật`,
  machineOff: mac => `${mac} đang tắt`,
  aMac: 'Một máy Mac',
  macsOff: 'Các máy Mac của bạn đang tắt',
  modelUnavailableOnMac: 'Máy Mac này không có mô hình này',
  useModelDefault: 'Dùng mức mặc định của mô hình',
  keyAccount: 'Khóa API',
  thisMac: 'Máy này',
  changesAssistant: agent => `${agent} trên máy này`,
  changesConversation: 'Chỉ cuộc trò chuyện này',
  changesCloudAssistant: 'Trợ lý này',
  cloudAtumOnly: 'Trợ lý này',
  cloud: 'Đám mây',
  effortUnsupported: level => `Mô hình này không có mức ${level}. Bạn chọn một mức mà mô hình hỗ trợ nhé.`,
  effortNoLevels: level => `Mô hình này tự đặt mức suy nghĩ; mức ${level} bạn đã lưu không áp dụng.`,
  useEffort: level => `Dùng ${level}`,
  effortReconciled: level => `Mức suy nghĩ đã đổi sang ${level} cho mô hình này.`,
  effortReconcileFailed: 'Đã đổi mô hình nhưng chưa đổi được mức suy nghĩ.',
  switchRefused: 'Chưa đổi được mô hình.',
  shelfPrice: (input, output) => `${input} / ${output} Proton`,
  shelfPriceDetail: (input, output) => `Mỗi triệu token: đọc ${input} Proton, viết ${output} Proton.`,
  shelfCostly: 'Giá cao',
  shelfCostlyDetail: 'Tốn nhiều Proton hơn các mô hình của Atum.',
  shelfRetention: {
    zero_data_retention: 'Không lưu lại và không dùng để huấn luyện.',
    safety_retention: 'Không dùng để huấn luyện; lưu ngắn hạn để kiểm tra an toàn.',
    provider_policy: 'Không dùng để huấn luyện.'
  }
}

const ja: ModelPickerCopy = {
  ...pickerLabels('ja'),
  effortHelp: {
    low: 'すばやく答えます。簡単なことに。',
    medium: 'たいていのことに合います。',
    high: '時間をかけて、よく考えます。'
  },
  effortProtons: 'じっくり考えるほど、Proton を多く使います。',
  connected: 'あなたの接続 · Proton は使いません',
  atumProvider: 'Atum',
  thisAssistant: 'このアシスタント',
  backToAtum: 'Atum の AI に戻す',
  connections: '接続…',
  connectionsHelp: 'ChatGPT または OpenCode Go のプランを使います。',
  answersWith: (assistant?: string) => (assistant ? `${assistant} が使うモデル` : '使うモデル'),
  useSubscription: '契約中のサブスクリプションを使う',
  useChatGpt: 'ChatGPT のサブスクリプションを使う',
  chatgptInWork: 'プランは Mac の Work で使えます',
  openWork: 'Work を開く',
  planUnavailable: {
    mac_offline: plan => `${plan} は使えません：Mac がオフラインです`,
    no_mac: plan => `${plan} はまだアシスタントで使えません`,
    reconnect: plan => `${plan} を再接続してください`
  },
  googleSwitched: model =>
    `Google のデータが含まれるようになったため、この会話は ${model ?? 'Atum のモデル'} に切り替えました`,
  fallbackAnswer: '代替モデルで回答しました',
  fallbackWhy: {
    consent_off: plan => `${plan} はまだアシスタントに許可されていませんでした`,
    offline: plan => `${plan} がオフラインでした`,
    limit: plan => `${plan} が上限に達しました`,
    slow: plan => `${plan} の応答が間に合いませんでした`,
    other: plan => `${plan} が使えませんでした`
  },
  showOlderModels: 'さらに表示',
  hideOlderModels: '表示を減らす',
  chooseModel: 'モデルを選ぶ',
  modelsLoading: 'モデルを読み込んでいます…',
  modelLoading: 'モデルを読み込んでいます…',
  modelsFailed: 'この接続のモデルを読み込めませんでした。',
  modelsUnavailable: 'このアシスタントの接続に届きませんでした。接続を確認してもう一度お試しください。',
  modelsRetry: 'もう一度',
  modelsOnlyOne: 'この接続にはほかのモデルがありません。',
  modelsSignedOut: 'この接続はもう一度サインインが必要です。',
  modelsMore: 'すべてのモデルは「接続」で…',
  switchProblem: {
    busy: 'アシスタントは作業中です。少ししてからもう一度お試しください。',
    unavailable: '今はこのアシスタントにこのモデルを選べませんでした。',
    failed: 'モデルを切り替えられませんでした。もう一度お試しください。'
  },
  defaultsAndFavorites: 'デフォルトとお気に入り',
  favorites: 'お気に入り',
  modelSources: 'モデルの種類',
  badgeDefault: 'デフォルト',
  subscriptions: 'サブスクリプション',
  connectChatGpt: 'ChatGPT を接続',
  connectOpencode: 'OpenCode Go を接続',
  reconnectOpencode: 'OpenCode Go を再接続',
  yourChatGpt: 'あなたの ChatGPT',
  chatgptSignedOut: 'ChatGPT にもう一度サインインしてください。',
  reconnectChatGpt: 'ChatGPT を再接続',
  useYourPlan: 'ChatGPT または OpenCode Go のプランを使う',
  searchPlaceholder: 'モデルを検索…',
  filter: 'フィルター',
  filterWith: summary => `フィルター: ${summary}`,
  favoritesOnly: 'お気に入りのみ',
  accountFilter: '接続で絞り込む',
  allConnections: 'すべての接続',
  signInAgain: 'もう一度サインイン',
  modelList: 'モデル',
  current: '使用中',
  favorite: 'お気に入りに追加',
  unfavorite: 'お気に入りから削除',
  favoritesEmpty: 'お気に入りのモデルはまだありません。星を付けるとここに表示されます。',
  noMatches: '検索に一致するモデルがありません。',
  clearSearch: '検索をクリア',
  noModels: 'このアシスタントの接続で使えるモデルがありません。',
  needsSignIn: names => `${names} にもう一度サインインしてください。`,
  planAccount: provider => `${provider} のプラン`,
  machineOn: mac => `${mac} はオン`,
  machineOff: mac => `${mac} はオフ`,
  aMac: 'Mac',
  macsOff: 'お使いの Mac はすべてオフです',
  modelUnavailableOnMac: 'この Mac ではこのモデルを使えません',
  useModelDefault: 'モデルの既定値を使う',
  keyAccount: 'API キー',
  thisMac: 'この Mac',
  changesAssistant: agent => `${agent}・この Mac`,
  changesConversation: 'この会話のみ',
  changesCloudAssistant: 'このアシスタント',
  cloudAtumOnly: 'このアシスタント',
  cloud: 'クラウド',
  effortUnsupported: level => `このモデルは「${level}」に対応していません。対応するレベルを選んでください。`,
  effortNoLevels: level => `このモデルは思考レベルを自分で決めます。保存した「${level}」は適用されません。`,
  useEffort: level => `「${level}」を使う`,
  effortReconciled: level => `このモデルの思考レベルを「${level}」に変更しました。`,
  effortReconcileFailed: 'モデルは変更されましたが、思考レベルを変更できませんでした。',
  switchRefused: 'モデルを変更できませんでした。',
  shelfPrice: (input, output) => `${input} / ${output} Proton`,
  shelfPriceDetail: (input, output) =>
    `100万トークンあたり：読み取り ${input} Proton、書き出し ${output} Proton。`,
  shelfCostly: '高価格',
  shelfCostlyDetail: 'Atum のモデルより多くの Proton を使います。',
  shelfRetention: {
    zero_data_retention: '保存されず、学習にも使われません。',
    safety_retention: '学習には使われません。安全確認のため短期間だけ保存されます。',
    provider_policy: '学習には使われません。'
  }
}

const zh: ModelPickerCopy = {
  ...pickerLabels('zh'),
  effortHelp: {
    low: '回答快，适合简单的事。',
    medium: '适合大多数事情。',
    high: '花更多时间，想得更深入。'
  },
  effortProtons: '想得越深入，用的 Proton 越多。',
  connected: '你的连接 · 不使用 Proton',
  atumProvider: 'Atum',
  thisAssistant: '此助理',
  backToAtum: '改回 Atum 的 AI',
  connections: '连接…',
  connectionsHelp: '使用你的 ChatGPT 或 OpenCode Go 方案。',
  answersWith: (assistant?: string) => (assistant ? `${assistant} 使用的模型` : '使用的模型'),
  useSubscription: '使用你已付费的订阅',
  useChatGpt: '使用你的 ChatGPT 订阅',
  chatgptInWork: '你的套餐可在 Mac 上的 Work 中使用',
  openWork: '打开 Work',
  planUnavailable: {
    mac_offline: plan => `${plan} 暂不可用：你的 Mac 已离线`,
    no_mac: plan => `${plan} 暂时还不能给助理使用`,
    reconnect: plan => `重新连接 ${plan} 后即可使用`
  },
  googleSwitched: model => `此对话现已包含 Google 数据，已切换为 ${model ?? 'Atum 的模型'}`,
  fallbackAnswer: '由备用模型回答',
  fallbackWhy: {
    consent_off: plan => `${plan} 尚未允许助理使用`,
    offline: plan => `${plan} 当时离线`,
    limit: plan => `${plan} 已达上限`,
    slow: plan => `${plan} 未能及时回答`,
    other: plan => `${plan} 当时不可用`
  },
  showOlderModels: '加载更多',
  hideOlderModels: '收起',
  chooseModel: '选择模型',
  modelsLoading: '正在加载模型…',
  modelLoading: '正在加载模型…',
  modelsFailed: '无法加载这个连接的模型。',
  modelsUnavailable: '无法连接到此助理的连接。请检查“连接”后重试。',
  modelsRetry: '重试',
  modelsOnlyOne: '这个连接没有其他模型。',
  modelsSignedOut: '这个连接需要你重新登录。',
  modelsMore: '在“连接”中查看全部…',
  switchProblem: {
    busy: '助理正在忙。请稍后再试。',
    unavailable: '目前无法为这个助理选择这个模型。',
    failed: '无法切换模型。请重试。'
  },
  defaultsAndFavorites: '默认与收藏',
  favorites: '收藏',
  modelSources: '模型系列',
  badgeDefault: '默认',
  subscriptions: '订阅',
  connectChatGpt: '连接 ChatGPT',
  connectOpencode: '连接 OpenCode Go',
  reconnectOpencode: '重新连接 OpenCode Go',
  yourChatGpt: '你的 ChatGPT',
  chatgptSignedOut: 'ChatGPT 需要你重新登录。',
  reconnectChatGpt: '重新连接 ChatGPT',
  useYourPlan: '使用你的 ChatGPT 或 OpenCode 方案',
  searchPlaceholder: '搜索模型…',
  filter: '筛选',
  filterWith: summary => `筛选：${summary}`,
  favoritesOnly: '仅看收藏',
  accountFilter: '按连接筛选',
  allConnections: '所有连接',
  signInAgain: '需要重新登录',
  modelList: '模型',
  current: '当前',
  favorite: '添加到收藏',
  unfavorite: '从收藏中移除',
  favoritesEmpty: '还没有收藏的模型。加星后可以在这里找到。',
  noMatches: '没有匹配的模型。',
  clearSearch: '清除搜索',
  noModels: '此助理的连接中没有可用模型。',
  needsSignIn: names => `请在“连接”中重新登录 ${names}。`,
  planAccount: provider => `${provider} 方案`,
  machineOn: mac => `${mac} 已开启`,
  machineOff: mac => `${mac} 已关闭`,
  aMac: '一台 Mac',
  macsOff: '你的 Mac 都已关闭',
  modelUnavailableOnMac: '这台 Mac 不提供此模型',
  useModelDefault: '使用模型默认值',
  keyAccount: 'API 密钥',
  thisMac: '这台 Mac',
  changesAssistant: agent => `${agent} · 这台 Mac`,
  changesConversation: '仅此对话',
  changesCloudAssistant: '此助理',
  cloudAtumOnly: '此助理',
  cloud: '云端',
  effortUnsupported: level => `此模型不支持“${level}”。请选择它支持的级别。`,
  effortNoLevels: level => `此模型自行决定思考级别；已保存的“${level}”不会应用。`,
  useEffort: level => `使用“${level}”`,
  effortReconciled: level => `此模型的思考级别已改为“${level}”。`,
  effortReconcileFailed: '模型已更改，但无法更新思考级别。',
  switchRefused: '无法更改模型。',
  shelfPrice: (input, output) => `${input} / ${output} Proton`,
  shelfPriceDetail: (input, output) => `每百万 token：读取 ${input} Proton，写出 ${output} Proton。`,
  shelfCostly: '价格较高',
  shelfCostlyDetail: '比 Atum 自己的模型用更多 Proton。',
  shelfRetention: {
    zero_data_retention: '不保存，也绝不用于训练。',
    safety_retention: '绝不用于训练；为安全检查短期保存。',
    provider_policy: '绝不用于训练。'
  }
}

const zhHant: ModelPickerCopy = {
  ...pickerLabels('zh-hant'),
  effortHelp: {
    low: '回答快，適合簡單的事。',
    medium: '適合大多數事情。',
    high: '花更多時間，想得更深入。'
  },
  effortProtons: '想得越深入，用的 Proton 越多。',
  connected: '你的連接 · 不使用 Proton',
  atumProvider: 'Atum',
  thisAssistant: '此助理',
  backToAtum: '改回 Atum 的 AI',
  connections: '連接…',
  connectionsHelp: '使用你的 ChatGPT 或 OpenCode Go 方案。',
  answersWith: (assistant?: string) => (assistant ? `${assistant} 使用的模型` : '使用的模型'),
  useSubscription: '使用你已付費的訂閱',
  useChatGpt: '使用你的 ChatGPT 訂閱',
  chatgptInWork: '你的方案可在 Mac 上的 Work 中使用',
  openWork: '開啟 Work',
  planUnavailable: {
    mac_offline: plan => `${plan} 暫不可用：你的 Mac 已離線`,
    no_mac: plan => `${plan} 暫時還不能給助理使用`,
    reconnect: plan => `重新連接 ${plan} 後即可使用`
  },
  googleSwitched: model => `此對話現已包含 Google 資料，已切換為 ${model ?? 'Atum 的模型'}`,
  fallbackAnswer: '由備用模型回答',
  fallbackWhy: {
    consent_off: plan => `${plan} 尚未允許助理使用`,
    offline: plan => `${plan} 當時離線`,
    limit: plan => `${plan} 已達上限`,
    slow: plan => `${plan} 未能及時回答`,
    other: plan => `${plan} 當時無法使用`
  },
  showOlderModels: '載入更多',
  hideOlderModels: '收合',
  chooseModel: '選擇模型',
  modelsLoading: '正在載入模型…',
  modelLoading: '正在載入模型…',
  modelsFailed: '無法載入這個連接的模型。',
  modelsUnavailable: '無法連接至此助理的連接。請檢查「連接」後重試。',
  modelsRetry: '重試',
  modelsOnlyOne: '這個連接沒有其他模型。',
  modelsSignedOut: '這個連接需要你重新登入。',
  modelsMore: '在「連接」中查看全部…',
  switchProblem: {
    busy: '助理正在忙。請稍後再試。',
    unavailable: '目前無法為這個助理選擇這個模型。',
    failed: '無法切換模型。請重試。'
  },
  defaultsAndFavorites: '預設與收藏',
  favorites: '收藏',
  modelSources: '模型系列',
  badgeDefault: '預設',
  subscriptions: '訂閱',
  connectChatGpt: '連接 ChatGPT',
  connectOpencode: '連接 OpenCode Go',
  reconnectOpencode: '重新連接 OpenCode Go',
  yourChatGpt: '你的 ChatGPT',
  chatgptSignedOut: 'ChatGPT 需要你重新登入。',
  reconnectChatGpt: '重新連接 ChatGPT',
  useYourPlan: '使用你的 ChatGPT 或 OpenCode 方案',
  searchPlaceholder: '搜尋模型…',
  filter: '篩選',
  filterWith: summary => `篩選：${summary}`,
  favoritesOnly: '僅看收藏',
  accountFilter: '依連接篩選',
  allConnections: '所有連接',
  signInAgain: '需要重新登入',
  modelList: '模型',
  current: '目前',
  favorite: '加入收藏',
  unfavorite: '從收藏移除',
  favoritesEmpty: '還沒有收藏的模型。加上星號後可以在這裡找到。',
  noMatches: '沒有符合的模型。',
  clearSearch: '清除搜尋',
  noModels: '此助理的連接中沒有可用模型。',
  needsSignIn: names => `請在「連接」中重新登入 ${names}。`,
  planAccount: provider => `${provider} 方案`,
  machineOn: mac => `${mac} 已開啟`,
  machineOff: mac => `${mac} 已關閉`,
  aMac: '一台 Mac',
  macsOff: '你的 Mac 都已關閉',
  modelUnavailableOnMac: '這台 Mac 不提供此模型',
  useModelDefault: '使用模型預設值',
  keyAccount: 'API 金鑰',
  thisMac: '這台 Mac',
  changesAssistant: agent => `${agent} · 這台 Mac`,
  changesConversation: '僅此對話',
  changesCloudAssistant: '此助理',
  cloudAtumOnly: '此助理',
  cloud: '雲端',
  effortUnsupported: level => `此模型不支援「${level}」。請選擇它支援的等級。`,
  effortNoLevels: level => `此模型自行決定思考等級；已儲存的「${level}」不會套用。`,
  useEffort: level => `使用「${level}」`,
  effortReconciled: level => `此模型的思考等級已改為「${level}」。`,
  effortReconcileFailed: '模型已變更，但無法更新思考等級。',
  switchRefused: '無法變更模型。',
  shelfPrice: (input, output) => `${input} / ${output} Proton`,
  shelfPriceDetail: (input, output) => `每百萬 token：讀取 ${input} Proton，寫出 ${output} Proton。`,
  shelfCostly: '價格較高',
  shelfCostlyDetail: '比 Atum 自己的模型用更多 Proton。',
  shelfRetention: {
    zero_data_retention: '不保存，也絕不用於訓練。',
    safety_retention: '絕不用於訓練；為安全檢查短期保存。',
    provider_policy: '絕不用於訓練。'
  }
}

const COPY: Record<Locale, ModelPickerCopy> = { en, vi, ja, zh, 'zh-hant': zhHant }

export function useModelPickerCopy(): ModelPickerCopy {
  return COPY[useI18n().locale]
}
