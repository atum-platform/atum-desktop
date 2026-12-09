/**
 * REQ-PROVIDER-AUTO-UPDATE-01: the words for background AI plan updates — the quiet status row and
 * manual fallback inside Settings › Connections › AI plans (`section.*`, `status.*`, `action.*`,
 * `a11y.*`) and the lines folded into Atum's one rail update pill (`pill.*`).
 *
 * `en` and `vi` are the locked copy (copy-provider-auto-update-20261209), character for character;
 * `ja`, `zh` and `zh-hant` are the shipped translations with the same keys and placeholders
 * (matrix-provider-updates-copy.test.ts holds every hygiene rule). Change a line only together with
 * the copy spec it came from.
 *
 * Placeholders: `{plan}` takes only a plain product name (`ChatGPT`, `Claude`, `Antigravity`,
 * `OpenCode`); `{status}` takes another line from this table. Never versions, paths or error text.
 */
import type { DesktopLocale } from './desktop-locale'

const en = {
  'providerUpdates.section.rowTitle': 'AI plan updates',
  'providerUpdates.section.autoPolicy': 'Updates automatically when idle',
  'providerUpdates.section.tip': 'Atum updates ChatGPT, Claude, Antigravity and OpenCode quietly in the background when no assistant is using them.',
  'providerUpdates.status.upToDate': 'Up to date',
  'providerUpdates.status.checking': 'Checking for updates…',
  'providerUpdates.status.updatingInBackground': 'Updating in background…',
  'providerUpdates.status.updatingPlan': 'Updating {plan} in background…',
  'providerUpdates.status.waitingForTask': 'Waiting for current task to finish',
  'providerUpdates.status.waitingForPlanTask': 'Waiting for {plan} to finish its current task',
  'providerUpdates.status.updateAvailable': 'Update available',
  'providerUpdates.status.updateAvailableForPlan': 'Update available for {plan}',
  'providerUpdates.status.updated': 'Updated',
  'providerUpdates.status.updatedPlan': '{plan} updated',
  'providerUpdates.status.failed': 'Couldn’t update — try again',
  'providerUpdates.status.failedPlan': 'Couldn’t update {plan} — try again',
  'providerUpdates.status.offline': 'Offline — updates will resume when back online',
  'providerUpdates.action.updateNow': 'Update now',
  'providerUpdates.action.updating': 'Updating…',
  'providerUpdates.action.tryAgain': 'Try again',
  'providerUpdates.action.checkForUpdates': 'Check for updates',
  'providerUpdates.pill.updatingPlans': 'Updating AI plans in background…',
  'providerUpdates.pill.plansUpdateAvailable': 'AI plan update available',
  'providerUpdates.pill.plansNeedsAttention': 'AI plan update needs attention',
  'providerUpdates.pill.dialogIncludedNote': 'Your AI plans will also update.',
  'providerUpdates.pill.openAiPlans': 'Open AI plans',
  'providerUpdates.a11y.statusRegion': 'AI plan update status: {status}',
  'providerUpdates.a11y.planStatus': '{plan} update status: {status}',
  'providerUpdates.a11y.updateNow': 'Update AI plans now',
  'providerUpdates.a11y.updatePlanNow': 'Update {plan} now',
  'providerUpdates.a11y.retryUpdate': 'Try updating AI plans again',
  'providerUpdates.a11y.retryPlanUpdate': 'Try updating {plan} again',
  'providerUpdates.a11y.checkForUpdates': 'Check for AI plan updates',
  'providerUpdates.a11y.moreInfo': 'How automatic AI plan updates work'
} as const

const vi: MatrixProviderUpdatesTable = {
  'providerUpdates.section.rowTitle': 'Cập nhật gói AI',
  'providerUpdates.section.autoPolicy': 'Tự động cập nhật khi rảnh',
  'providerUpdates.section.tip': 'Atum tự động cập nhật ChatGPT, Claude, Antigravity và OpenCode trong nền khi không có trợ lý nào đang dùng.',
  'providerUpdates.status.upToDate': 'Đã là bản mới nhất',
  'providerUpdates.status.checking': 'Đang kiểm tra bản cập nhật…',
  'providerUpdates.status.updatingInBackground': 'Đang cập nhật trong nền…',
  'providerUpdates.status.updatingPlan': 'Đang cập nhật {plan} trong nền…',
  'providerUpdates.status.waitingForTask': 'Đang chờ tác vụ hiện tại hoàn tất',
  'providerUpdates.status.waitingForPlanTask': 'Đang chờ {plan} hoàn tất tác vụ hiện tại',
  'providerUpdates.status.updateAvailable': 'Đã có bản cập nhật',
  'providerUpdates.status.updateAvailableForPlan': 'Đã có bản cập nhật cho {plan}',
  'providerUpdates.status.updated': 'Đã cập nhật',
  'providerUpdates.status.updatedPlan': 'Đã cập nhật {plan}',
  'providerUpdates.status.failed': 'Chưa cập nhật được — hãy thử lại',
  'providerUpdates.status.failedPlan': 'Chưa cập nhật được {plan} — hãy thử lại',
  'providerUpdates.status.offline': 'Đang ngoại tuyến — sẽ cập nhật khi có mạng trở lại',
  'providerUpdates.action.updateNow': 'Cập nhật ngay',
  'providerUpdates.action.updating': 'Đang cập nhật…',
  'providerUpdates.action.tryAgain': 'Thử lại',
  'providerUpdates.action.checkForUpdates': 'Kiểm tra bản cập nhật',
  'providerUpdates.pill.updatingPlans': 'Đang cập nhật gói AI trong nền…',
  'providerUpdates.pill.plansUpdateAvailable': 'Đã có bản cập nhật gói AI',
  'providerUpdates.pill.plansNeedsAttention': 'Bản cập nhật gói AI cần bạn xử lý',
  'providerUpdates.pill.dialogIncludedNote': 'Các gói AI của bạn cũng sẽ được cập nhật.',
  'providerUpdates.pill.openAiPlans': 'Mở Gói AI',
  'providerUpdates.a11y.statusRegion': 'Trạng thái cập nhật gói AI: {status}',
  'providerUpdates.a11y.planStatus': 'Trạng thái cập nhật {plan}: {status}',
  'providerUpdates.a11y.updateNow': 'Cập nhật gói AI ngay',
  'providerUpdates.a11y.updatePlanNow': 'Cập nhật {plan} ngay',
  'providerUpdates.a11y.retryUpdate': 'Thử cập nhật lại gói AI',
  'providerUpdates.a11y.retryPlanUpdate': 'Thử cập nhật lại {plan}',
  'providerUpdates.a11y.checkForUpdates': 'Kiểm tra bản cập nhật gói AI',
  'providerUpdates.a11y.moreInfo': 'Tìm hiểu về cập nhật gói AI tự động'
}

const ja: MatrixProviderUpdatesTable = {
  'providerUpdates.section.rowTitle': 'AI プランのアップデート',
  'providerUpdates.section.autoPolicy': '待機中に自動で更新します',
  'providerUpdates.section.tip': 'アシスタントが使用していないときに、Atum がバックグラウンドで ChatGPT、Claude、Antigravity、OpenCode を静かに最新へ保ちます。',
  'providerUpdates.status.upToDate': '最新です',
  'providerUpdates.status.checking': 'アップデートを確認中…',
  'providerUpdates.status.updatingInBackground': 'バックグラウンドで更新中…',
  'providerUpdates.status.updatingPlan': '{plan} をバックグラウンドで更新中…',
  'providerUpdates.status.waitingForTask': '現在の作業の完了を待っています',
  'providerUpdates.status.waitingForPlanTask': '{plan} の現在の作業が終わるのを待っています',
  'providerUpdates.status.updateAvailable': 'アップデートがあります',
  'providerUpdates.status.updateAvailableForPlan': '{plan} のアップデートがあります',
  'providerUpdates.status.updated': '更新しました',
  'providerUpdates.status.updatedPlan': '{plan} を更新しました',
  'providerUpdates.status.failed': '更新できませんでした — もう一度お試しください',
  'providerUpdates.status.failedPlan': '{plan} を更新できませんでした — もう一度お試しください',
  'providerUpdates.status.offline': 'オフライン — オンラインに戻ると更新を再開します',
  'providerUpdates.action.updateNow': '今すぐ更新',
  'providerUpdates.action.updating': '更新中…',
  'providerUpdates.action.tryAgain': 'もう一度試す',
  'providerUpdates.action.checkForUpdates': 'アップデートを確認',
  'providerUpdates.pill.updatingPlans': 'AI プランをバックグラウンドで更新中…',
  'providerUpdates.pill.plansUpdateAvailable': 'AI プランのアップデートがあります',
  'providerUpdates.pill.plansNeedsAttention': 'AI プランのアップデートに対応が必要です',
  'providerUpdates.pill.dialogIncludedNote': 'AI プランもあわせて更新されます。',
  'providerUpdates.pill.openAiPlans': 'AI プランを開く',
  'providerUpdates.a11y.statusRegion': 'AI プランの更新状態：{status}',
  'providerUpdates.a11y.planStatus': '{plan} の更新状態：{status}',
  'providerUpdates.a11y.updateNow': 'AI プランを今すぐ更新',
  'providerUpdates.a11y.updatePlanNow': '{plan} を今すぐ更新',
  'providerUpdates.a11y.retryUpdate': 'AI プランの更新をもう一度試す',
  'providerUpdates.a11y.retryPlanUpdate': '{plan} の更新をもう一度試す',
  'providerUpdates.a11y.checkForUpdates': 'AI プランのアップデートを確認',
  'providerUpdates.a11y.moreInfo': 'AI プランの自動更新の仕組み'
}

const zh: MatrixProviderUpdatesTable = {
  'providerUpdates.section.rowTitle': 'AI 方案更新',
  'providerUpdates.section.autoPolicy': '空闲时自动更新',
  'providerUpdates.section.tip': '当没有助理在使用时，Atum 会在后台静默更新 ChatGPT、Claude、Antigravity 和 OpenCode。',
  'providerUpdates.status.upToDate': '已是最新版本',
  'providerUpdates.status.checking': '正在检查更新…',
  'providerUpdates.status.updatingInBackground': '正在后台更新…',
  'providerUpdates.status.updatingPlan': '正在后台更新 {plan}…',
  'providerUpdates.status.waitingForTask': '正在等待当前任务完成',
  'providerUpdates.status.waitingForPlanTask': '正在等待 {plan} 完成当前任务',
  'providerUpdates.status.updateAvailable': '有可用更新',
  'providerUpdates.status.updateAvailableForPlan': '{plan} 有可用更新',
  'providerUpdates.status.updated': '已更新',
  'providerUpdates.status.updatedPlan': '{plan} 已更新',
  'providerUpdates.status.failed': '未能更新 — 请重试',
  'providerUpdates.status.failedPlan': '未能更新 {plan} — 请重试',
  'providerUpdates.status.offline': '离线 — 恢复联网后将继续更新',
  'providerUpdates.action.updateNow': '立即更新',
  'providerUpdates.action.updating': '正在更新…',
  'providerUpdates.action.tryAgain': '重试',
  'providerUpdates.action.checkForUpdates': '检查更新',
  'providerUpdates.pill.updatingPlans': '正在后台更新 AI 方案…',
  'providerUpdates.pill.plansUpdateAvailable': 'AI 方案有可用更新',
  'providerUpdates.pill.plansNeedsAttention': 'AI 方案更新需要处理',
  'providerUpdates.pill.dialogIncludedNote': '你的 AI 方案也将一并更新。',
  'providerUpdates.pill.openAiPlans': '打开 AI 方案',
  'providerUpdates.a11y.statusRegion': 'AI 方案更新状态：{status}',
  'providerUpdates.a11y.planStatus': '{plan} 更新状态：{status}',
  'providerUpdates.a11y.updateNow': '立即更新 AI 方案',
  'providerUpdates.a11y.updatePlanNow': '立即更新 {plan}',
  'providerUpdates.a11y.retryUpdate': '重新尝试更新 AI 方案',
  'providerUpdates.a11y.retryPlanUpdate': '重新尝试更新 {plan}',
  'providerUpdates.a11y.checkForUpdates': '检查 AI 方案更新',
  'providerUpdates.a11y.moreInfo': '了解 AI 方案自动更新的工作方式'
}

const zhHant: MatrixProviderUpdatesTable = {
  'providerUpdates.section.rowTitle': 'AI 方案更新',
  'providerUpdates.section.autoPolicy': '閒置時自動更新',
  'providerUpdates.section.tip': '當沒有助理在使用時，Atum 會在背景靜默更新 ChatGPT、Claude、Antigravity 和 OpenCode。',
  'providerUpdates.status.upToDate': '已是最新版本',
  'providerUpdates.status.checking': '正在檢查更新…',
  'providerUpdates.status.updatingInBackground': '正在背景更新…',
  'providerUpdates.status.updatingPlan': '正在背景更新 {plan}…',
  'providerUpdates.status.waitingForTask': '正在等待目前任務完成',
  'providerUpdates.status.waitingForPlanTask': '正在等待 {plan} 完成目前任務',
  'providerUpdates.status.updateAvailable': '有可用更新',
  'providerUpdates.status.updateAvailableForPlan': '{plan} 有可用更新',
  'providerUpdates.status.updated': '已更新',
  'providerUpdates.status.updatedPlan': '{plan} 已更新',
  'providerUpdates.status.failed': '未能更新 — 請再試一次',
  'providerUpdates.status.failedPlan': '未能更新 {plan} — 請再試一次',
  'providerUpdates.status.offline': '離線 — 恢復連線後將繼續更新',
  'providerUpdates.action.updateNow': '立即更新',
  'providerUpdates.action.updating': '正在更新…',
  'providerUpdates.action.tryAgain': '重試',
  'providerUpdates.action.checkForUpdates': '檢查更新',
  'providerUpdates.pill.updatingPlans': '正在背景更新 AI 方案…',
  'providerUpdates.pill.plansUpdateAvailable': 'AI 方案有可用更新',
  'providerUpdates.pill.plansNeedsAttention': 'AI 方案更新需要處理',
  'providerUpdates.pill.dialogIncludedNote': '你的 AI 方案也將一併更新。',
  'providerUpdates.pill.openAiPlans': '開啟 AI 方案',
  'providerUpdates.a11y.statusRegion': 'AI 方案更新狀態：{status}',
  'providerUpdates.a11y.planStatus': '{plan} 更新狀態：{status}',
  'providerUpdates.a11y.updateNow': '立即更新 AI 方案',
  'providerUpdates.a11y.updatePlanNow': '立即更新 {plan}',
  'providerUpdates.a11y.retryUpdate': '重新嘗試更新 AI 方案',
  'providerUpdates.a11y.retryPlanUpdate': '重新嘗試更新 {plan}',
  'providerUpdates.a11y.checkForUpdates': '檢查 AI 方案更新',
  'providerUpdates.a11y.moreInfo': '了解 AI 方案自動更新的運作方式'
}

export type MatrixProviderUpdatesKey = keyof typeof en
export type MatrixProviderUpdatesTable = Record<MatrixProviderUpdatesKey, string>

export const MATRIX_PROVIDER_UPDATES_COPY: Record<DesktopLocale, MatrixProviderUpdatesTable> = {
  en,
  vi,
  ja,
  zh,
  'zh-hant': zhHant
}

/** The `{name}` placeholders a locked English line carries; every locale carries the same ones. */
type Placeholders<S extends string> = S extends `${string}{${infer Name}}${infer Rest}`
  ? Name | Placeholders<Rest>
  : never

export type MatrixProviderUpdatesParams<K extends MatrixProviderUpdatesKey> = Record<Placeholders<(typeof en)[K]>, string>

/** The keys whose lines carry no placeholder. */
export type MatrixProviderUpdatesPlainKey = {
  [K in MatrixProviderUpdatesKey]: [Placeholders<(typeof en)[K]>] extends [never] ? K : never
}[MatrixProviderUpdatesKey]

type ParamsArg<K extends MatrixProviderUpdatesKey> = [Placeholders<(typeof en)[K]>] extends [never]
  ? []
  : [params: MatrixProviderUpdatesParams<K>]

/** One line in the reader's language with its `{plan}` / `{status}` filled; an unknown locale reads Vietnamese. */
export function matrixProviderUpdatesText<K extends MatrixProviderUpdatesKey>(
  locale: DesktopLocale,
  key: K,
  ...[params]: ParamsArg<K>
): string {
  const table = MATRIX_PROVIDER_UPDATES_COPY[locale] ?? MATRIX_PROVIDER_UPDATES_COPY.vi
  const line = table[key]

  if (!params) {
    return line
  }

  return line.replace(/\{(\w+)\}/g, (whole, name: string) => (params as Record<string, string | undefined>)[name] ?? whole)
}
