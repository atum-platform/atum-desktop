import type {
  WaveAApprovalKind,
  WaveAApprovalState,
  WaveADisplayProperty,
  WaveADocKind,
  WaveALens,
  WaveAReadPriority,
  WaveASort,
  WaveAStateGroup,
  WaveAStatus,
  WaveAViewScope
} from '../../../../shared/matrix-team-space-board-wave-a'

/**
 * Words for the Teamspace board (Wave A). Short by rule: labels and one-line notices, never explainer
 * paragraphs. Model and bot names stay plain (GPT-6 Luna, Gemini 4 Neon) and are never translated.
 */
export interface WaveABoardCopy {
  lenses: Record<WaveALens, string>
  lensesLabel: string
  layoutLabel: string
  board: string
  list: string
  groupBy: string
  groupByStatus: string
  groupByPriority: string
  sort: string
  sorts: Record<WaveASort, string>
  filters: string
  clearFilters: string
  anyPriority: string
  anyProject: string
  anyChannel: string
  label: string
  labelPlaceholder: string
  project: string
  channel: string
  display: string
  displayProperties: Record<WaveADisplayProperty, string>
  groups: Record<WaveAStateGroup, string>
  priorities: Record<WaveAReadPriority, string>
  statuses: Record<WaveAStatus, string>
  priority: string
  status: string
  owners: string
  due: string
  labels: string
  executor: string
  ball: string
  balls: Record<string, string>
  you: string
  bot: string
  unassigned: string
  loadMore: (remaining: number) => string
  emptyGroup: string
  emptyLens: Record<WaveALens, string>
  noMatches: string
  loading: string
  unavailable: string
  retry: string
  refresh: string
  total: (count: number) => string
  jumpToKey: string
  jumpPlaceholder: string
  keyNotFound: string
  views: string
  savedViews: string
  noSavedViews: string
  viewScopes: Record<WaveAViewScope, string>
  saveView: string
  saveViewAs: string
  viewName: string
  viewScope: string
  updateView: string
  deleteView: string
  applyView: string
  viewChanged: string
  viewLimit: string
  save: string
  cancel: string
  close: string
  taskDetails: string
  properties: string
  snooze: string
  snoozeTomorrow: string
  snoozeNextWeek: string
  unsnooze: string
  snoozedUntil: (when: string) => string
  cancelTask: string
  restoreTask: string
  duplicateOf: string
  parent: string
  children: string
  setByKey: string
  clear: string
  relations: string
  blocks: string
  blockedBy: string
  addBlocks: string
  addBlockedBy: string
  remove: string
  documents: string
  noDocuments: string
  docPath: string
  docPathHint: string
  docKinds: Record<WaveADocKind, string>
  docKind: string
  addTask: string
  taskTitle: string
  createTask: string
  linkDoc: string
  unlinkDoc: string
  showBacklinks: string
  backlinksFor: (path: string) => string
  noBacklinks: string
  delegation: string
  delegate: string
  chooseBot: string
  chooseCategory: string
  noBots: string
  assign: string
  assigned: string
  needsApproval: string
  requestApproval: string
  approvalSummary: string
  approvals: string
  noApprovals: string
  approvalKinds: Record<WaveAApprovalKind, string>
  approvalStates: Record<WaveAApprovalState, string>
  payload: string
  payloadDigest: string
  payloadHidden: string
  expiresIn: (time: string) => string
  expired: string
  approve: string
  reject: string
  requiredTier: Record<'owner_admin' | 'leadership', string>
  conflict: string
  approvalExpired: string
  reloadTask: string
  denied: string
  invalid: string
  limit: string
  missing: string
  /** The Shell refused this person the board (403): nothing it showed stays on screen. */
  boardDenied: string
  /** The open task was deleted or is no longer visible to this person. */
  taskGone: string
  chooseOwners: string
  clearDue: string
  /** A company bot the roster has no name for. */
  unnamedBot: string
  addLabel: string
  removeLabel: (label: string) => string
  openTask: (key: string) => string
  collapseGroup: (group: string) => string
  expandGroup: (group: string) => string
  keyboardHint: string
}

const en: WaveABoardCopy = {
  lenses: { board: 'Board', triage: 'Triage', needs_me: 'Needs me', running: 'Running', waiting: 'Waiting' },
  lensesLabel: 'Board lenses',
  layoutLabel: 'Layout',
  board: 'Board',
  list: 'List',
  groupBy: 'Group by',
  groupByStatus: 'Status',
  groupByPriority: 'Priority',
  sort: 'Sort',
  sorts: { rank: 'Manual', due: 'Due date', priority: 'Priority', updated: 'Last updated' },
  filters: 'Filters',
  clearFilters: 'Clear filters',
  anyPriority: 'Any priority',
  anyProject: 'Any project',
  anyChannel: 'Any channel',
  label: 'Label',
  labelPlaceholder: 'Label name',
  project: 'Project',
  channel: 'Channel',
  display: 'Display',
  displayProperties: {
    short_key: 'Key', status: 'Status', priority: 'Priority', owners: 'Owners', due: 'Due date',
    labels: 'Labels', executor: 'Bot', ball: 'Next up'
  },
  groups: { triage: 'Triage', backlog: 'To do', started: 'In progress', blocked: 'Blocked', completed: 'Done', cancelled: 'Cancelled' },
  priorities: { none: 'No priority', low: 'Low', normal: 'Normal', medium: 'Medium', high: 'High', urgent: 'Urgent' },
  statuses: { suggested: 'Suggested', to_do: 'To do', in_progress: 'In progress', blocked: 'Blocked', done: 'Done', cancelled: 'Cancelled' },
  priority: 'Priority',
  status: 'Status',
  owners: 'Owners',
  due: 'Due',
  labels: 'Labels',
  executor: 'Bot',
  ball: 'Next up',
  balls: {
    triage: 'Triage', needs_action: 'Needs action', review_needed: 'Review', approval_needed: 'Approval',
    bot_running: 'Running', waiting_funding: 'Funding', blocked_dependency: 'Blocked', done: 'Done', cancelled: 'Cancelled'
  },
  you: 'You',
  bot: 'Bot',
  unassigned: 'Unassigned',
  loadMore: remaining => `Show ${remaining} more`,
  emptyGroup: 'Nothing here',
  emptyLens: {
    board: 'No tasks yet',
    triage: 'Triage is clear',
    needs_me: 'Nothing needs you right now',
    running: 'No bots are running tasks',
    waiting: 'Nothing is waiting'
  },
  noMatches: 'No tasks match these filters',
  loading: 'Loading board…',
  unavailable: 'The board isn’t available right now.',
  retry: 'Try again',
  refresh: 'Refresh',
  total: count => `${count} ${count === 1 ? 'task' : 'tasks'}`,
  jumpToKey: 'Go to task',
  jumpPlaceholder: 'TSK-12',
  keyNotFound: 'No task with that key',
  views: 'Views',
  savedViews: 'Saved views',
  noSavedViews: 'No saved views yet',
  viewScopes: { personal: 'Just me', channel: 'Channel', company: 'Company' },
  saveView: 'Save view',
  saveViewAs: 'Save current view…',
  viewName: 'View name',
  viewScope: 'Who sees it',
  updateView: 'Update with current',
  deleteView: 'Delete view',
  applyView: 'Apply',
  viewChanged: 'This view changed elsewhere. Views were reloaded.',
  viewLimit: 'You’ve reached the saved view limit.',
  save: 'Save',
  cancel: 'Cancel',
  close: 'Close',
  taskDetails: 'Task details',
  properties: 'Properties',
  snooze: 'Snooze',
  snoozeTomorrow: 'Until tomorrow',
  snoozeNextWeek: 'Until next week',
  unsnooze: 'Unsnooze',
  snoozedUntil: when => `Snoozed until ${when}`,
  cancelTask: 'Cancel task',
  restoreTask: 'Restore to To do',
  duplicateOf: 'Duplicate of',
  parent: 'Parent',
  children: 'Sub-tasks',
  setByKey: 'Task key',
  clear: 'Clear',
  relations: 'Relations',
  blocks: 'Blocks',
  blockedBy: 'Blocked by',
  addBlocks: 'Add a task this blocks',
  addBlockedBy: 'Add a blocking task',
  remove: 'Remove',
  documents: 'Linked documents',
  noDocuments: 'No linked documents',
  docPath: 'Document path',
  docPathHint: '/Shared/…',
  docKinds: { source: 'Source', artifact: 'Artifact', reference: 'Reference' },
  docKind: 'Link type',
  addTask: 'Add task',
  taskTitle: 'Task title',
  createTask: 'Create',
  linkDoc: 'Link',
  unlinkDoc: 'Unlink',
  showBacklinks: 'Linked tasks',
  backlinksFor: path => `Tasks linking ${path}`,
  noBacklinks: 'No other tasks link this document',
  delegation: 'Delegation',
  delegate: 'Delegate to a bot',
  chooseBot: 'Bot',
  chooseCategory: 'Work type',
  noBots: 'No bots can take this task',
  assign: 'Assign',
  assigned: 'Assigned',
  needsApproval: 'This needs approval before the bot can run it.',
  requestApproval: 'Request approval',
  approvalSummary: 'What should the bot do?',
  approvals: 'Approvals',
  noApprovals: 'No approvals on this revision',
  approvalKinds: {
    workspace_tools: 'Workspace tools', shared_publish: 'Shared publish', spend_override: 'Spend override', external_send: 'External send'
  },
  approvalStates: { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', expired: 'Expired', consumed: 'Used' },
  payload: 'Exact payload',
  payloadDigest: 'SHA-256',
  payloadHidden: 'Only reviewers can see the payload',
  expiresIn: time => `Expires in ${time}`,
  expired: 'Expired',
  approve: 'Approve',
  reject: 'Reject',
  requiredTier: { owner_admin: 'Owner or admin', leadership: 'Channel lead or admin' },
  conflict: 'This task changed since you opened it.',
  approvalExpired: 'This approval expired or the task changed. Request a new one.',
  reloadTask: 'Reload task',
  denied: 'You can’t make this change.',
  invalid: 'That change wasn’t accepted.',
  limit: 'Too many changes at once. Try again shortly.',
  missing: 'That task or document isn’t available.',
  boardDenied: 'You don’t have access to this board.',
  taskGone: 'This task was deleted or is no longer shared with you.',
  chooseOwners: 'Choose owners',
  clearDue: 'Clear due date',
  unnamedBot: 'Company bot',
  addLabel: 'Add label',
  removeLabel: label => `Remove label ${label}`,
  openTask: key => `Open ${key}`,
  collapseGroup: group => `Collapse ${group}`,
  expandGroup: group => `Expand ${group}`,
  keyboardHint: 'J/K to move · Enter to open · Esc to close'
}

const vi: WaveABoardCopy = {
  ...en,
  lenses: { board: 'Bảng', triage: 'Phân loại', needs_me: 'Cần tôi', running: 'Đang chạy', waiting: 'Đang chờ' },
  lensesLabel: 'Góc nhìn bảng',
  layoutLabel: 'Bố cục',
  board: 'Bảng',
  list: 'Danh sách',
  groupBy: 'Nhóm theo',
  groupByStatus: 'Trạng thái',
  groupByPriority: 'Mức ưu tiên',
  sort: 'Sắp xếp',
  sorts: { rank: 'Thủ công', due: 'Hạn chót', priority: 'Mức ưu tiên', updated: 'Cập nhật gần nhất' },
  filters: 'Bộ lọc',
  clearFilters: 'Xóa bộ lọc',
  anyPriority: 'Mọi mức ưu tiên',
  anyProject: 'Mọi dự án',
  anyChannel: 'Mọi kênh',
  label: 'Nhãn',
  labelPlaceholder: 'Tên nhãn',
  project: 'Dự án',
  channel: 'Kênh',
  display: 'Hiển thị',
  displayProperties: {
    short_key: 'Mã', status: 'Trạng thái', priority: 'Ưu tiên', owners: 'Người phụ trách', due: 'Hạn chót',
    labels: 'Nhãn', executor: 'Bot', ball: 'Tiếp theo'
  },
  groups: { triage: 'Phân loại', backlog: 'Cần làm', started: 'Đang làm', blocked: 'Bị chặn', completed: 'Xong', cancelled: 'Đã hủy' },
  priorities: { none: 'Không ưu tiên', low: 'Thấp', normal: 'Bình thường', medium: 'Trung bình', high: 'Cao', urgent: 'Khẩn cấp' },
  statuses: { suggested: 'Đề xuất', to_do: 'Cần làm', in_progress: 'Đang làm', blocked: 'Bị chặn', done: 'Xong', cancelled: 'Đã hủy' },
  priority: 'Mức ưu tiên',
  status: 'Trạng thái',
  owners: 'Người phụ trách',
  due: 'Hạn',
  labels: 'Nhãn',
  executor: 'Bot',
  ball: 'Tiếp theo',
  balls: {
    triage: 'Phân loại', needs_action: 'Cần xử lý', review_needed: 'Cần duyệt', approval_needed: 'Chờ phê duyệt',
    bot_running: 'Đang chạy', waiting_funding: 'Chờ ngân sách', blocked_dependency: 'Bị chặn', done: 'Xong', cancelled: 'Đã hủy'
  },
  you: 'Bạn',
  unassigned: 'Chưa giao',
  loadMore: remaining => `Xem thêm ${remaining}`,
  emptyGroup: 'Trống',
  emptyLens: {
    board: 'Chưa có công việc',
    triage: 'Không còn gì cần phân loại',
    needs_me: 'Hiện không có gì cần bạn',
    running: 'Không có bot nào đang chạy',
    waiting: 'Không có gì đang chờ'
  },
  noMatches: 'Không có công việc khớp bộ lọc',
  loading: 'Đang tải bảng…',
  unavailable: 'Bảng hiện chưa sẵn sàng.',
  retry: 'Thử lại',
  refresh: 'Làm mới',
  total: count => `${count} công việc`,
  jumpToKey: 'Đi tới công việc',
  keyNotFound: 'Không có công việc với mã này',
  views: 'Chế độ xem',
  savedViews: 'Chế độ xem đã lưu',
  noSavedViews: 'Chưa có chế độ xem nào',
  viewScopes: { personal: 'Chỉ mình tôi', channel: 'Kênh', company: 'Công ty' },
  saveView: 'Lưu chế độ xem',
  saveViewAs: 'Lưu chế độ xem hiện tại…',
  viewName: 'Tên chế độ xem',
  viewScope: 'Ai được xem',
  updateView: 'Cập nhật theo hiện tại',
  deleteView: 'Xóa chế độ xem',
  applyView: 'Áp dụng',
  viewChanged: 'Chế độ xem đã thay đổi ở nơi khác. Đã tải lại.',
  viewLimit: 'Bạn đã đạt giới hạn số chế độ xem.',
  save: 'Lưu',
  cancel: 'Hủy',
  close: 'Đóng',
  taskDetails: 'Chi tiết công việc',
  properties: 'Thuộc tính',
  snooze: 'Tạm ẩn',
  snoozeTomorrow: 'Đến ngày mai',
  snoozeNextWeek: 'Đến tuần sau',
  unsnooze: 'Bỏ tạm ẩn',
  snoozedUntil: when => `Tạm ẩn đến ${when}`,
  cancelTask: 'Hủy công việc',
  restoreTask: 'Khôi phục về Cần làm',
  duplicateOf: 'Trùng với',
  parent: 'Công việc cha',
  children: 'Công việc con',
  setByKey: 'Mã công việc',
  clear: 'Xóa',
  relations: 'Liên kết',
  blocks: 'Đang chặn',
  blockedBy: 'Bị chặn bởi',
  addBlocks: 'Thêm công việc bị chặn',
  addBlockedBy: 'Thêm công việc chặn',
  remove: 'Gỡ',
  documents: 'Tài liệu liên kết',
  noDocuments: 'Chưa có tài liệu liên kết',
  docPath: 'Đường dẫn tài liệu',
  docKinds: { source: 'Nguồn', artifact: 'Sản phẩm', reference: 'Tham khảo' },
  docKind: 'Loại liên kết',
  addTask: 'Thêm công việc',
  taskTitle: 'Tên công việc',
  createTask: 'Tạo',
  linkDoc: 'Liên kết',
  unlinkDoc: 'Bỏ liên kết',
  showBacklinks: 'Công việc liên kết',
  backlinksFor: path => `Công việc liên kết ${path}`,
  noBacklinks: 'Không có công việc khác liên kết tài liệu này',
  delegation: 'Giao việc',
  delegate: 'Giao cho bot',
  chooseCategory: 'Loại việc',
  noBots: 'Không có bot nào nhận được việc này',
  assign: 'Giao',
  assigned: 'Đã giao',
  needsApproval: 'Việc này cần phê duyệt trước khi bot chạy.',
  requestApproval: 'Yêu cầu phê duyệt',
  approvalSummary: 'Bot sẽ làm gì?',
  approvals: 'Phê duyệt',
  noApprovals: 'Chưa có phê duyệt cho phiên bản này',
  approvalKinds: {
    workspace_tools: 'Công cụ workspace', shared_publish: 'Đăng chung', spend_override: 'Vượt hạn mức chi', external_send: 'Gửi ra ngoài'
  },
  approvalStates: { pending: 'Đang chờ', approved: 'Đã duyệt', rejected: 'Đã từ chối', expired: 'Hết hạn', consumed: 'Đã dùng' },
  payload: 'Nội dung chính xác',
  payloadHidden: 'Chỉ người duyệt mới thấy nội dung',
  expiresIn: time => `Hết hạn sau ${time}`,
  expired: 'Hết hạn',
  approve: 'Phê duyệt',
  reject: 'Từ chối',
  requiredTier: { owner_admin: 'Chủ sở hữu hoặc quản trị', leadership: 'Trưởng kênh hoặc quản trị' },
  conflict: 'Công việc đã thay đổi từ khi bạn mở.',
  approvalExpired: 'Phê duyệt đã hết hạn hoặc công việc đã đổi. Hãy yêu cầu lại.',
  reloadTask: 'Tải lại công việc',
  denied: 'Bạn không thể thực hiện thay đổi này.',
  invalid: 'Thay đổi không được chấp nhận.',
  limit: 'Quá nhiều thay đổi cùng lúc. Thử lại sau.',
  missing: 'Công việc hoặc tài liệu không khả dụng.',
  boardDenied: 'Bạn không có quyền xem bảng này.',
  taskGone: 'Công việc này đã bị xóa hoặc không còn được chia sẻ với bạn.',
  chooseOwners: 'Chọn người phụ trách',
  clearDue: 'Xóa hạn',
  unnamedBot: 'Bot của công ty',
  addLabel: 'Thêm nhãn',
  removeLabel: label => `Gỡ nhãn ${label}`,
  openTask: key => `Mở ${key}`,
  collapseGroup: group => `Thu gọn ${group}`,
  expandGroup: group => `Mở rộng ${group}`,
  keyboardHint: 'J/K để di chuyển · Enter để mở · Esc để đóng'
}

const ja: WaveABoardCopy = {
  ...en,
  lenses: { board: 'ボード', triage: 'トリアージ', needs_me: '自分の対応', running: '実行中', waiting: '待機中' },
  lensesLabel: 'ボードのレンズ',
  layoutLabel: 'レイアウト',
  board: 'ボード',
  list: 'リスト',
  groupBy: 'グループ',
  groupByStatus: 'ステータス',
  groupByPriority: '優先度',
  sort: '並べ替え',
  sorts: { rank: '手動', due: '期限', priority: '優先度', updated: '最終更新' },
  filters: 'フィルター',
  clearFilters: 'フィルターをクリア',
  anyPriority: 'すべての優先度',
  anyProject: 'すべてのプロジェクト',
  anyChannel: 'すべてのチャンネル',
  label: 'ラベル',
  labelPlaceholder: 'ラベル名',
  project: 'プロジェクト',
  channel: 'チャンネル',
  display: '表示',
  displayProperties: {
    short_key: 'キー', status: 'ステータス', priority: '優先度', owners: '担当者', due: '期限',
    labels: 'ラベル', executor: 'ボット', ball: '次の担当'
  },
  groups: { triage: 'トリアージ', backlog: '未着手', started: '進行中', blocked: 'ブロック中', completed: '完了', cancelled: 'キャンセル' },
  priorities: { none: '優先度なし', low: '低', normal: '通常', medium: '中', high: '高', urgent: '緊急' },
  statuses: { suggested: '提案', to_do: '未着手', in_progress: '進行中', blocked: 'ブロック中', done: '完了', cancelled: 'キャンセル' },
  priority: '優先度',
  status: 'ステータス',
  owners: '担当者',
  due: '期限',
  labels: 'ラベル',
  executor: 'ボット',
  ball: '次の担当',
  balls: {
    triage: 'トリアージ', needs_action: '要対応', review_needed: 'レビュー', approval_needed: '承認待ち',
    bot_running: '実行中', waiting_funding: '予算待ち', blocked_dependency: 'ブロック中', done: '完了', cancelled: 'キャンセル'
  },
  you: 'あなた',
  bot: 'ボット',
  unassigned: '未割り当て',
  loadMore: remaining => `さらに ${remaining} 件`,
  emptyGroup: 'なし',
  emptyLens: {
    board: 'タスクはまだありません',
    triage: 'トリアージは完了しています',
    needs_me: '今あなたの対応が必要なものはありません',
    running: '実行中のボットはありません',
    waiting: '待機中のものはありません'
  },
  noMatches: '条件に合うタスクはありません',
  loading: 'ボードを読み込み中…',
  unavailable: 'ボードは現在利用できません。',
  retry: '再試行',
  refresh: '更新',
  total: count => `${count} 件のタスク`,
  jumpToKey: 'タスクへ移動',
  keyNotFound: 'そのキーのタスクはありません',
  views: 'ビュー',
  savedViews: '保存したビュー',
  noSavedViews: '保存したビューはまだありません',
  viewScopes: { personal: '自分のみ', channel: 'チャンネル', company: '会社' },
  saveView: 'ビューを保存',
  saveViewAs: '現在のビューを保存…',
  viewName: 'ビュー名',
  viewScope: '公開範囲',
  updateView: '現在の設定で更新',
  deleteView: 'ビューを削除',
  applyView: '適用',
  viewChanged: 'このビューは別の場所で変更されました。再読み込みしました。',
  viewLimit: '保存できるビューの上限に達しました。',
  save: '保存',
  cancel: 'キャンセル',
  close: '閉じる',
  taskDetails: 'タスクの詳細',
  properties: 'プロパティ',
  snooze: 'スヌーズ',
  snoozeTomorrow: '明日まで',
  snoozeNextWeek: '来週まで',
  unsnooze: 'スヌーズ解除',
  snoozedUntil: when => `${when} までスヌーズ`,
  cancelTask: 'タスクをキャンセル',
  restoreTask: '未着手に戻す',
  duplicateOf: '重複元',
  parent: '親タスク',
  children: 'サブタスク',
  setByKey: 'タスクキー',
  clear: 'クリア',
  relations: '関連',
  blocks: 'ブロックしている',
  blockedBy: 'ブロックされている',
  addBlocks: 'ブロックするタスクを追加',
  addBlockedBy: 'ブロック元タスクを追加',
  remove: '削除',
  documents: 'リンクされたドキュメント',
  noDocuments: 'リンクされたドキュメントはありません',
  docPath: 'ドキュメントのパス',
  docKinds: { source: 'ソース', artifact: '成果物', reference: '参考' },
  docKind: 'リンクの種類',
  addTask: 'タスクを追加',
  taskTitle: 'タスク名',
  createTask: '作成',
  linkDoc: 'リンク',
  unlinkDoc: 'リンク解除',
  showBacklinks: 'リンク中のタスク',
  backlinksFor: path => `${path} をリンクしているタスク`,
  noBacklinks: '他にこのドキュメントをリンクしているタスクはありません',
  delegation: '委任',
  delegate: 'ボットに委任',
  chooseBot: 'ボット',
  chooseCategory: '作業の種類',
  noBots: 'このタスクを担当できるボットはありません',
  assign: '割り当て',
  assigned: '割り当て済み',
  needsApproval: 'ボットが実行する前に承認が必要です。',
  requestApproval: '承認を依頼',
  approvalSummary: 'ボットに何をさせますか？',
  approvals: '承認',
  noApprovals: 'このリビジョンの承認はありません',
  approvalKinds: {
    workspace_tools: 'ワークスペースツール', shared_publish: '共有公開', spend_override: '支出上限の超過', external_send: '外部送信'
  },
  approvalStates: { pending: '保留中', approved: '承認済み', rejected: '却下', expired: '期限切れ', consumed: '使用済み' },
  payload: '正確なペイロード',
  payloadHidden: 'ペイロードはレビュー担当者のみ閲覧できます',
  expiresIn: time => `残り ${time}`,
  expired: '期限切れ',
  approve: '承認',
  reject: '却下',
  requiredTier: { owner_admin: 'オーナーまたは管理者', leadership: 'チャンネルリーダーまたは管理者' },
  conflict: '開いた後にこのタスクが変更されました。',
  approvalExpired: '承認の期限が切れたか、タスクが変更されました。再度依頼してください。',
  reloadTask: 'タスクを再読み込み',
  denied: 'この変更は行えません。',
  invalid: 'この変更は受け付けられませんでした。',
  limit: '変更が多すぎます。少し待って再試行してください。',
  missing: 'タスクまたはドキュメントを利用できません。',
  boardDenied: 'このボードを表示する権限がありません。',
  taskGone: 'このタスクは削除されたか、共有されなくなりました。',
  chooseOwners: '担当者を選択',
  clearDue: '期限をクリア',
  unnamedBot: '会社のボット',
  addLabel: 'ラベルを追加',
  removeLabel: label => `ラベル ${label} を削除`,
  openTask: key => `${key} を開く`,
  collapseGroup: group => `${group} を折りたたむ`,
  expandGroup: group => `${group} を展開`,
  keyboardHint: 'J/K で移動 · Enter で開く · Esc で閉じる'
}

const zh: WaveABoardCopy = {
  ...en,
  lenses: { board: '看板', triage: '分诊', needs_me: '待我处理', running: '运行中', waiting: '等待中' },
  lensesLabel: '看板视角',
  layoutLabel: '布局',
  board: '看板',
  list: '列表',
  groupBy: '分组',
  groupByStatus: '状态',
  groupByPriority: '优先级',
  sort: '排序',
  sorts: { rank: '手动', due: '截止日期', priority: '优先级', updated: '最近更新' },
  filters: '筛选',
  clearFilters: '清除筛选',
  anyPriority: '任意优先级',
  anyProject: '任意项目',
  anyChannel: '任意频道',
  label: '标签',
  labelPlaceholder: '标签名称',
  project: '项目',
  channel: '频道',
  display: '显示',
  displayProperties: {
    short_key: '编号', status: '状态', priority: '优先级', owners: '负责人', due: '截止日期',
    labels: '标签', executor: '机器人', ball: '下一步'
  },
  groups: { triage: '分诊', backlog: '待办', started: '进行中', blocked: '受阻', completed: '已完成', cancelled: '已取消' },
  priorities: { none: '无优先级', low: '低', normal: '普通', medium: '中', high: '高', urgent: '紧急' },
  statuses: { suggested: '建议', to_do: '待办', in_progress: '进行中', blocked: '受阻', done: '已完成', cancelled: '已取消' },
  priority: '优先级',
  status: '状态',
  owners: '负责人',
  due: '截止',
  labels: '标签',
  executor: '机器人',
  ball: '下一步',
  balls: {
    triage: '分诊', needs_action: '需处理', review_needed: '待审阅', approval_needed: '待审批',
    bot_running: '运行中', waiting_funding: '待拨款', blocked_dependency: '受阻', done: '已完成', cancelled: '已取消'
  },
  you: '你',
  bot: '机器人',
  unassigned: '未分配',
  loadMore: remaining => `再显示 ${remaining} 项`,
  emptyGroup: '暂无',
  emptyLens: {
    board: '还没有任务',
    triage: '没有待分诊的任务',
    needs_me: '目前没有需要你处理的事项',
    running: '没有正在运行任务的机器人',
    waiting: '没有等待中的事项'
  },
  noMatches: '没有符合筛选条件的任务',
  loading: '正在加载看板…',
  unavailable: '看板暂时不可用。',
  retry: '重试',
  refresh: '刷新',
  total: count => `${count} 个任务`,
  jumpToKey: '跳转到任务',
  keyNotFound: '没有该编号的任务',
  views: '视图',
  savedViews: '已保存的视图',
  noSavedViews: '还没有已保存的视图',
  viewScopes: { personal: '仅自己', channel: '频道', company: '公司' },
  saveView: '保存视图',
  saveViewAs: '保存当前视图…',
  viewName: '视图名称',
  viewScope: '可见范围',
  updateView: '用当前设置更新',
  deleteView: '删除视图',
  applyView: '应用',
  viewChanged: '该视图已在别处更改，已重新加载。',
  viewLimit: '已达到可保存视图的上限。',
  save: '保存',
  cancel: '取消',
  close: '关闭',
  taskDetails: '任务详情',
  properties: '属性',
  snooze: '暂缓',
  snoozeTomorrow: '到明天',
  snoozeNextWeek: '到下周',
  unsnooze: '取消暂缓',
  snoozedUntil: when => `暂缓至 ${when}`,
  cancelTask: '取消任务',
  restoreTask: '恢复为待办',
  duplicateOf: '重复于',
  parent: '父任务',
  children: '子任务',
  setByKey: '任务编号',
  clear: '清除',
  relations: '关联',
  blocks: '阻塞',
  blockedBy: '被阻塞于',
  addBlocks: '添加被阻塞的任务',
  addBlockedBy: '添加阻塞任务',
  remove: '移除',
  documents: '关联文档',
  noDocuments: '没有关联文档',
  docPath: '文档路径',
  docKinds: { source: '来源', artifact: '产出', reference: '参考' },
  docKind: '关联类型',
  addTask: '添加任务',
  taskTitle: '任务标题',
  createTask: '创建',
  linkDoc: '关联',
  unlinkDoc: '取消关联',
  showBacklinks: '关联的任务',
  backlinksFor: path => `关联 ${path} 的任务`,
  noBacklinks: '没有其他任务关联此文档',
  delegation: '委派',
  delegate: '委派给机器人',
  chooseBot: '机器人',
  chooseCategory: '工作类型',
  noBots: '没有可承接此任务的机器人',
  assign: '分配',
  assigned: '已分配',
  needsApproval: '机器人运行前需要审批。',
  requestApproval: '申请审批',
  approvalSummary: '机器人要做什么？',
  approvals: '审批',
  noApprovals: '此版本没有审批',
  approvalKinds: {
    workspace_tools: '工作区工具', shared_publish: '共享发布', spend_override: '超额支出', external_send: '对外发送'
  },
  approvalStates: { pending: '待审批', approved: '已批准', rejected: '已拒绝', expired: '已过期', consumed: '已使用' },
  payload: '确切内容',
  payloadHidden: '仅审批人可查看内容',
  expiresIn: time => `${time} 后过期`,
  expired: '已过期',
  approve: '批准',
  reject: '拒绝',
  requiredTier: { owner_admin: '所有者或管理员', leadership: '频道负责人或管理员' },
  conflict: '你打开后此任务已被更改。',
  approvalExpired: '审批已过期或任务已更改，请重新申请。',
  reloadTask: '重新加载任务',
  denied: '你无法进行此更改。',
  invalid: '此更改未被接受。',
  limit: '更改过于频繁，请稍后重试。',
  missing: '该任务或文档不可用。',
  boardDenied: '你无权查看此看板。',
  taskGone: '此任务已被删除或不再与你共享。',
  chooseOwners: '选择负责人',
  clearDue: '清除截止日期',
  unnamedBot: '公司机器人',
  addLabel: '添加标签',
  removeLabel: label => `移除标签 ${label}`,
  openTask: key => `打开 ${key}`,
  collapseGroup: group => `折叠 ${group}`,
  expandGroup: group => `展开 ${group}`,
  keyboardHint: 'J/K 移动 · Enter 打开 · Esc 关闭'
}

const zhHant: WaveABoardCopy = {
  ...zh,
  lenses: { board: '看板', triage: '分流', needs_me: '待我處理', running: '執行中', waiting: '等待中' },
  lensesLabel: '看板視角',
  layoutLabel: '版面',
  list: '清單',
  groupBy: '分組',
  groupByStatus: '狀態',
  groupByPriority: '優先順序',
  sort: '排序',
  sorts: { rank: '手動', due: '截止日期', priority: '優先順序', updated: '最近更新' },
  filters: '篩選',
  clearFilters: '清除篩選',
  anyPriority: '任何優先順序',
  anyProject: '任何專案',
  anyChannel: '任何頻道',
  label: '標籤',
  labelPlaceholder: '標籤名稱',
  project: '專案',
  channel: '頻道',
  display: '顯示',
  displayProperties: {
    short_key: '編號', status: '狀態', priority: '優先順序', owners: '負責人', due: '截止日期',
    labels: '標籤', executor: '機器人', ball: '下一步'
  },
  groups: { triage: '分流', backlog: '待辦', started: '進行中', blocked: '受阻', completed: '已完成', cancelled: '已取消' },
  priorities: { none: '無優先順序', low: '低', normal: '一般', medium: '中', high: '高', urgent: '緊急' },
  statuses: { suggested: '建議', to_do: '待辦', in_progress: '進行中', blocked: '受阻', done: '已完成', cancelled: '已取消' },
  priority: '優先順序',
  status: '狀態',
  owners: '負責人',
  labels: '標籤',
  executor: '機器人',
  balls: {
    triage: '分流', needs_action: '需處理', review_needed: '待審閱', approval_needed: '待核准',
    bot_running: '執行中', waiting_funding: '待撥款', blocked_dependency: '受阻', done: '已完成', cancelled: '已取消'
  },
  bot: '機器人',
  unassigned: '未指派',
  loadMore: remaining => `再顯示 ${remaining} 項`,
  emptyLens: {
    board: '還沒有任務',
    triage: '沒有待分流的任務',
    needs_me: '目前沒有需要你處理的事項',
    running: '沒有正在執行任務的機器人',
    waiting: '沒有等待中的事項'
  },
  noMatches: '沒有符合篩選條件的任務',
  loading: '正在載入看板…',
  unavailable: '看板暫時無法使用。',
  retry: '重試',
  refresh: '重新整理',
  total: count => `${count} 個任務`,
  jumpToKey: '前往任務',
  keyNotFound: '沒有此編號的任務',
  views: '檢視',
  savedViews: '已儲存的檢視',
  noSavedViews: '還沒有已儲存的檢視',
  viewScopes: { personal: '僅自己', channel: '頻道', company: '公司' },
  saveView: '儲存檢視',
  saveViewAs: '儲存目前檢視…',
  viewName: '檢視名稱',
  viewScope: '可見範圍',
  updateView: '以目前設定更新',
  deleteView: '刪除檢視',
  applyView: '套用',
  viewChanged: '此檢視已在別處變更，已重新載入。',
  viewLimit: '已達可儲存檢視的上限。',
  save: '儲存',
  close: '關閉',
  taskDetails: '任務詳情',
  properties: '屬性',
  snooze: '延後',
  snoozeTomorrow: '到明天',
  snoozeNextWeek: '到下週',
  unsnooze: '取消延後',
  snoozedUntil: when => `延後至 ${when}`,
  restoreTask: '還原為待辦',
  duplicateOf: '重複於',
  parent: '父任務',
  children: '子任務',
  setByKey: '任務編號',
  relations: '關聯',
  blocks: '阻擋',
  blockedBy: '被阻擋於',
  addBlocks: '新增被阻擋的任務',
  addBlockedBy: '新增阻擋任務',
  documents: '關聯文件',
  noDocuments: '沒有關聯文件',
  docPath: '文件路徑',
  docKinds: { source: '來源', artifact: '產出', reference: '參考' },
  docKind: '關聯類型',
  addTask: '新增任務',
  taskTitle: '任務標題',
  createTask: '建立',
  linkDoc: '關聯',
  unlinkDoc: '取消關聯',
  showBacklinks: '關聯的任務',
  backlinksFor: path => `關聯 ${path} 的任務`,
  noBacklinks: '沒有其他任務關聯此文件',
  delegation: '委派',
  delegate: '委派給機器人',
  chooseBot: '機器人',
  chooseCategory: '工作類型',
  noBots: '沒有可承接此任務的機器人',
  assign: '指派',
  assigned: '已指派',
  needsApproval: '機器人執行前需要核准。',
  requestApproval: '申請核准',
  approvalSummary: '機器人要做什麼？',
  approvals: '核准',
  noApprovals: '此版本沒有核准',
  approvalKinds: {
    workspace_tools: '工作區工具', shared_publish: '共享發布', spend_override: '超額支出', external_send: '對外傳送'
  },
  approvalStates: { pending: '待核准', approved: '已核准', rejected: '已拒絕', expired: '已過期', consumed: '已使用' },
  payload: '確切內容',
  payloadHidden: '僅核准者可檢視內容',
  expiresIn: time => `${time} 後過期`,
  expired: '已過期',
  approve: '核准',
  reject: '拒絕',
  requiredTier: { owner_admin: '擁有者或管理員', leadership: '頻道負責人或管理員' },
  conflict: '你開啟後此任務已被變更。',
  approvalExpired: '核准已過期或任務已變更，請重新申請。',
  reloadTask: '重新載入任務',
  denied: '你無法進行此變更。',
  invalid: '此變更未被接受。',
  limit: '變更過於頻繁，請稍後重試。',
  missing: '該任務或文件無法使用。',
  boardDenied: '你無權查看此看板。',
  taskGone: '此任務已被刪除或不再與你共用。',
  chooseOwners: '選擇負責人',
  clearDue: '清除截止日期',
  unnamedBot: '公司機器人',
  addLabel: '新增標籤',
  removeLabel: label => `移除標籤 ${label}`,
  openTask: key => `開啟 ${key}`,
  collapseGroup: group => `收合 ${group}`,
  expandGroup: group => `展開 ${group}`,
  keyboardHint: 'J/K 移動 · Enter 開啟 · Esc 關閉'
}

const copy: Record<string, WaveABoardCopy> = { en, vi, ja, zh, 'zh-hant': zhHant }

export function waveABoardCopy(locale: string): WaveABoardCopy {
  return Object.hasOwn(copy, locale) ? copy[locale]! : en
}

/** For tests: every locale defines every key (a spread fallback never hides a missing translation silently). */
export const WAVE_A_BOARD_LOCALES = Object.keys(copy)
