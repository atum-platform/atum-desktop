/**
 * Locked 5-locale copy module (`en`, `vi`, `ja`, `zh`, `zh-hant`) for the
 * canonical owner-managed company bot (`REQ-TEAMSPACE-SLACK-UX-NAMED-BOT-01`).
 *
 * Reconciled against frozen contracts:
 * - `atum.company-bot-profile/1`
 * - `atum.company-workspace/1.12`
 *
 * Every Team Space surface consumes this table directly; retired role labels
 * and internal product codenames are prohibited across every locale.
 */

export const MATRIX_COMPANY_BOT_COPY_LOCALES = ['en', 'vi', 'ja', 'zh', 'zh-hant'] as const
export type MatrixCompanyBotCopyLocale = (typeof MATRIX_COMPANY_BOT_COPY_LOCALES)[number]

export interface MatrixCompanyBotCopy {
  /* C-01 / C-01b: computed default name when unnamed */
  defaultBotName: (company: string) => string
  defaultBotNameFallback: string

  /* C-02 & C-14c: workspace creation Step 2 */
  createStepTitle: string
  createStepHelper: (company: string) => string
  createNameLabel: string
  createNamePlaceholder: string
  createHandleLabel: string
  createHandlePlaceholder: string
  createHandleHelper: string
  createHandleUnavailableNotice: (handle: string) => string

  /* C-03 & C-04: bot DM composer & channel mention */
  composerPlaceholder: (bot: string) => string
  askBot: (bot: string) => string

  /* C-05, C-06, C-07: bot DM intro card */
  dmIntroRole: (company: string) => string
  dmIntroPrompt: (bot: string) => string
  dmIntroVisibility: (bot: string) => string
  dmIntroOpenBoard: string

  /* C-08: existing-owner naming nudge card */
  nudgeTitle: string
  nudgeBody: string
  nudgeAction: string
  nudgeDismiss: string

  /* C-09: row & agent state lines */
  stateSettingUp: (bot: string) => string
  statePaused: (bot: string) => string
  stateUnfunded: (bot: string) => string
  stateAttention: (bot: string) => string
  stateNotProvisioned: (bot: string) => string

  /* C-11: leave-company notice */
  leaveCompanyNotice: (company: string, bot: string) => string

  /* C-12: workspace theme settings */
  themeSection: string
  themeFromLogo: string
  themeReset: string
  themeNeutralFallback: string

  /* C-13: #general welcome body template (<= 240 chars with 40-char bot + 120-char company) */
  generalWelcome: (bot: string, company: string) => string

  /* C-14a: preset portrait picker & upload */
  portraitPickerLabel: string
  portraitChoosePhoto: string
  portraitRemovePhoto: string
  portraitUploadFailed: string
  portraitHttpsRejected: string

  /* C-14b & owner-only editor controls */
  modelLabel: string
  modelManagedByAtum: string
  ownerOnlyEditNotice: string
  ownerOnlyReadOnlyBadge: string
  instructionsLabel: string
  instructionsPlaceholder: string
  instructionsOwnerOnlyHint: string
  saveAction: string
  savingAction: string
  savedNotice: string

  /* v1 handle check, pending hold, assignment & C-14d 30-day cooldown */
  handleChecking: string
  handleAvailable: (handle: string) => string
  handleUnavailable: (handle: string) => string
  handleReserved: (handle: string) => string
  handleInvalid: string
  handleSuffixRequired: string
  handlePendingNotice: (handle: string) => string
  handleAssignedNotice: (handle: string) => string
  handleRenameCooldown: (bot: string, days: number) => string

  /* v1 CAS revision conflict & operational errors */
  revisionConflictTitle: string
  revisionConflictBody: string
  revisionConflictRetry: string
  nameReservedError: string
  deniedError: string
  unavailableError: string
  rateLimitedError: string

  /* C-14e: generic push fallback */
  legacyWelcomePush: (bot: string) => string
}

const formatHandle = (handle: string): string => (handle.startsWith('@') ? handle : `@${handle}`)

const COPY: Readonly<Record<MatrixCompanyBotCopyLocale, MatrixCompanyBotCopy>> = {
  en: {
    defaultBotName: company => `${company} Assistant`,
    defaultBotNameFallback: 'Assistant',

    createStepTitle: 'Name your company bot',
    createStepHelper: company =>
      `Everyone in ${company} will see this name and portrait. You can change it anytime in settings.`,
    createNameLabel: 'Bot name',
    createNamePlaceholder: 'e.g. Evelyn',
    createHandleLabel: 'Handle (optional)',
    createHandlePlaceholder: '@evelyn_bot',
    createHandleHelper: 'Must end with _bot so teammates can recognize and mention it.',
    createHandleUnavailableNotice: handle =>
      `Your workspace is ready, but ${formatHandle(handle)} wasn't available. You can pick another handle in bot settings.`,

    composerPlaceholder: bot => `Message ${bot}`,
    askBot: bot => `Ask ${bot}`,

    dmIntroRole: company => `${company}'s assistant`,
    dmIntroPrompt: bot => `Ask ${bot} about work, tasks, or anything on your company board.`,
    dmIntroVisibility: bot =>
      `Only you can see this chat. Your workspace owner sets ${bot}'s name and instructions.`,
    dmIntroOpenBoard: 'Open company board',

    nudgeTitle: 'Give your company bot a name',
    nudgeBody: 'Pick a name, @handle, and portrait so your team recognizes it across channels.',
    nudgeAction: 'Customize bot',
    nudgeDismiss: 'Not now',

    stateSettingUp: bot => `${bot} is setting up…`,
    statePaused: bot => `${bot} is paused`,
    stateUnfunded: bot => `${bot} needs workspace funding to reply`,
    stateAttention: bot => `${bot} needs attention`,
    stateNotProvisioned: bot => `${bot} isn't ready yet`,

    leaveCompanyNotice: (company, bot) =>
      `You'll lose access to ${company}'s channels, board, and chats with ${bot}.`,

    themeSection: 'Workspace color',
    themeFromLogo: 'From your logo',
    themeReset: 'Reset to Atum default',
    themeNeutralFallback: 'Upload a colorful logo to generate a workspace accent.',

    generalWelcome: (bot, company) =>
      `Hi, I'm ${bot}. Tell me what ${company} does and how I can help your team.`,

    portraitPickerLabel: 'Choose a portrait',
    portraitChoosePhoto: 'Choose a photo',
    portraitRemovePhoto: 'Remove photo',
    portraitUploadFailed: 'Could not upload that portrait. Please try again.',
    portraitHttpsRejected: 'Only uploaded workspace portraits can be used for your company bot.',

    modelLabel: 'Model',
    modelManagedByAtum: 'Managed by Atum',
    ownerOnlyEditNotice: 'Only the workspace owner can edit the company bot.',
    ownerOnlyReadOnlyBadge: 'Owner managed',
    instructionsLabel: 'Instructions',
    instructionsPlaceholder: 'Describe how your company bot should help your team…',
    instructionsOwnerOnlyHint: 'Instructions are visible only to the workspace owner.',
    saveAction: 'Save changes',
    savingAction: 'Saving…',
    savedNotice: 'Bot profile saved.',

    handleChecking: 'Checking availability…',
    handleAvailable: handle => `${formatHandle(handle)} is available.`,
    handleUnavailable: handle => `${formatHandle(handle)} is already taken.`,
    handleReserved: handle => `${formatHandle(handle)} is reserved and cannot be used.`,
    handleInvalid: 'Use letters, numbers, or underscores, ending with _bot.',
    handleSuffixRequired: 'Company bot handles must end with _bot.',
    handlePendingNotice: handle => `${formatHandle(handle)} is reserved for this workspace and activates once setup finishes.`,
    handleAssignedNotice: handle => `Handle updated to ${formatHandle(handle)}.`,
    handleRenameCooldown: (bot, days) =>
      days === 1
        ? `You can change ${bot}'s handle again in 1 day.`
        : `You can change ${bot}'s handle again in ${days} days.`,

    revisionConflictTitle: 'Someone already updated this bot',
    revisionConflictBody: 'Your view is out of date. Reload the latest profile before saving again.',
    revisionConflictRetry: 'Reload and retry',
    nameReservedError: 'That name is reserved. Choose a different name.',
    deniedError: 'Only the workspace owner can update this company bot.',
    unavailableError: 'Could not reach Atum right now. Please try again.',
    rateLimitedError: 'Too many requests. Please wait a moment and try again.',

    legacyWelcomePush: bot => `${bot} sent you a message`
  },
  vi: {
    defaultBotName: company => `Trợ lý ${company}`,
    defaultBotNameFallback: 'Trợ lý',

    createStepTitle: 'Đặt tên cho bot công ty',
    createStepHelper: company =>
      `Mọi người trong ${company} sẽ thấy tên và ảnh đại diện này. Bạn có thể đổi bất cứ lúc nào trong cài đặt.`,
    createNameLabel: 'Tên bot',
    createNamePlaceholder: 'vd: Evelyn',
    createHandleLabel: 'Handle (không bắt buộc)',
    createHandlePlaceholder: '@evelyn_bot',
    createHandleHelper: 'Phải kết thúc bằng _bot để đồng đội dễ nhận ra và nhắc đến.',
    createHandleUnavailableNotice: handle =>
      `Không gian làm việc đã sẵn sàng, nhưng ${formatHandle(handle)} không khả dụng. Bạn có thể chọn handle khác trong cài đặt bot.`,

    composerPlaceholder: bot => `Nhắn cho ${bot}`,
    askBot: bot => `Hỏi ${bot}`,

    dmIntroRole: company => `Trợ lý của ${company}`,
    dmIntroPrompt: bot => `Hỏi ${bot} về công việc, đầu việc, hoặc mọi thứ trên bảng công ty.`,
    dmIntroVisibility: bot =>
      `Chỉ mình bạn thấy cuộc trò chuyện này. Chủ không gian làm việc quản lý tên và hướng dẫn của ${bot}.`,
    dmIntroOpenBoard: 'Mở bảng công ty',

    nudgeTitle: 'Đặt tên cho bot công ty của bạn',
    nudgeBody: 'Chọn tên, @handle và ảnh đại diện để cả nhóm dễ nhận ra trong các kênh.',
    nudgeAction: 'Tùy chỉnh bot',
    nudgeDismiss: 'Để sau',

    stateSettingUp: bot => `Đang thiết lập ${bot}…`,
    statePaused: bot => `${bot} đang tạm dừng`,
    stateUnfunded: bot => `${bot} cần ngân sách không gian làm việc để trả lời`,
    stateAttention: bot => `${bot} cần kiểm tra`,
    stateNotProvisioned: bot => `${bot} chưa sẵn sàng`,

    leaveCompanyNotice: (company, bot) =>
      `Bạn sẽ mất quyền truy cập các kênh, bảng công ty và đoạn chat với ${bot} của ${company}.`,

    themeSection: 'Màu không gian làm việc',
    themeFromLogo: 'Theo logo công ty',
    themeReset: 'Đặt lại mặc định Atum',
    themeNeutralFallback: 'Tải lên logo có màu sắc để tạo màu nhấn cho không gian làm việc.',

    generalWelcome: (bot, company) =>
      `Chào bạn, mình là ${bot}. Hãy chia sẻ về ${company} và cách mình có thể hỗ trợ nhóm.`,

    portraitPickerLabel: 'Chọn ảnh đại diện',
    portraitChoosePhoto: 'Chọn ảnh',
    portraitRemovePhoto: 'Xóa ảnh',
    portraitUploadFailed: 'Không thể tải ảnh đại diện lên. Vui lòng thử lại.',
    portraitHttpsRejected: 'Chỉ ảnh đại diện tải lên trong không gian làm việc mới dùng được cho bot công ty.',

    modelLabel: 'Mô hình',
    modelManagedByAtum: 'Do Atum quản lý',
    ownerOnlyEditNotice: 'Chỉ chủ không gian làm việc mới có thể chỉnh sửa bot công ty.',
    ownerOnlyReadOnlyBadge: 'Chủ sở hữu quản lý',
    instructionsLabel: 'Hướng dẫn',
    instructionsPlaceholder: 'Mô tả cách bot công ty nên hỗ trợ nhóm của bạn…',
    instructionsOwnerOnlyHint: 'Chỉ chủ không gian làm việc mới xem được phần hướng dẫn.',
    saveAction: 'Lưu thay đổi',
    savingAction: 'Đang lưu…',
    savedNotice: 'Đã lưu hồ sơ bot.',

    handleChecking: 'Đang kiểm tra khả dụng…',
    handleAvailable: handle => `${formatHandle(handle)} khả dụng.`,
    handleUnavailable: handle => `${formatHandle(handle)} đã có người dùng.`,
    handleReserved: handle => `${formatHandle(handle)} thuộc danh sách bảo lưu và không thể dùng.`,
    handleInvalid: 'Chỉ dùng chữ cái, số hoặc dấu gạch dưới và kết thúc bằng _bot.',
    handleSuffixRequired: 'Handle của bot công ty phải kết thúc bằng _bot.',
    handlePendingNotice: handle =>
      `${formatHandle(handle)} đã được giữ cho không gian làm việc này và sẽ kích hoạt sau khi thiết lập xong.`,
    handleAssignedNotice: handle => `Đã cập nhật handle thành ${formatHandle(handle)}.`,
    handleRenameCooldown: (bot, days) =>
      `Bạn có thể đổi handle của ${bot} sau ${days} ngày nữa.`,

    revisionConflictTitle: 'Hồ sơ bot vừa được cập nhật',
    revisionConflictBody: 'Dữ liệu hiện tại đã cũ. Hãy tải lại phiên bản mới nhất trước khi lưu.',
    revisionConflictRetry: 'Tải lại và thử lại',
    nameReservedError: 'Tên này đã được bảo lưu. Vui lòng chọn tên khác.',
    deniedError: 'Chỉ chủ không gian làm việc mới có thể cập nhật bot công ty.',
    unavailableError: 'Tạm thời không kết nối được Atum. Vui lòng thử lại.',
    rateLimitedError: 'Quá nhiều yêu cầu. Vui lòng chờ một lát rồi thử lại.',

    legacyWelcomePush: bot => `${bot} đã gửi cho bạn một tin nhắn`
  },
  ja: {
    defaultBotName: company => `${company} アシスタント`,
    defaultBotNameFallback: 'アシスタント',

    createStepTitle: '会社ボットの名前を設定',
    createStepHelper: company =>
      `この名前とポートレートは${company}の全員に表示されます。設定からいつでも変更できます。`,
    createNameLabel: 'ボット名',
    createNamePlaceholder: '例: Evelyn',
    createHandleLabel: 'ハンドル（任意）',
    createHandlePlaceholder: '@evelyn_bot',
    createHandleHelper: 'チームが識別してメンションできるよう、末尾は _bot にする必要があります。',
    createHandleUnavailableNotice: handle =>
      `ワークスペースの準備は完了しましたが、${formatHandle(handle)} は使用できませんでした。ボット設定から別のハンドルを選べます。`,

    composerPlaceholder: bot => `${bot} にメッセージを送信`,
    askBot: bot => `${bot} に質問`,

    dmIntroRole: company => `${company} のアシスタント`,
    dmIntroPrompt: bot => `業務やタスク、会社ボードについて ${bot} に質問できます。`,
    dmIntroVisibility: bot =>
      `このチャットはあなたにだけ表示されます。${bot} の名前と指示はワークスペースのオーナーが管理します。`,
    dmIntroOpenBoard: '会社ボードを開く',

    nudgeTitle: '会社ボットに名前をつけましょう',
    nudgeBody: 'チャンネルでチームがすぐに見分けられるよう、名前・@ハンドル・ポートレートを設定してください。',
    nudgeAction: 'ボットをカスタマイズ',
    nudgeDismiss: 'あとで',

    stateSettingUp: bot => `${bot} をセットアップ中…`,
    statePaused: bot => `${bot} は一時停止中です`,
    stateUnfunded: bot => `${bot} が返信するにはワークスペースの残高が必要です`,
    stateAttention: bot => `${bot} の確認が必要です`,
    stateNotProvisioned: bot => `${bot} はまだ準備できていません`,

    leaveCompanyNotice: (company, bot) =>
      `${company} のチャンネル、会社ボード、および ${bot} とのチャットにアクセスできなくなります。`,

    themeSection: 'ワークスペースカラー',
    themeFromLogo: 'ロゴから生成',
    themeReset: 'Atum のデフォルトに戻す',
    themeNeutralFallback: 'アクセントカラーを生成するにはカラフルなロゴをアップロードしてください。',

    generalWelcome: (bot, company) =>
      `こんにちは、${bot}です。${company}の事業内容や、チームのお手伝いできることを教えてください。`,

    portraitPickerLabel: 'ポートレートを選択',
    portraitChoosePhoto: '写真を選択',
    portraitRemovePhoto: '写真を削除',
    portraitUploadFailed: 'ポートレートをアップロードできませんでした。もう一度お試しください。',
    portraitHttpsRejected: '会社ボットにはワークスペースにアップロードしたポートレートのみ使用できます。',

    modelLabel: 'モデル',
    modelManagedByAtum: 'Atum が管理',
    ownerOnlyEditNotice: '会社ボットを編集できるのはワークスペースのオーナーのみです。',
    ownerOnlyReadOnlyBadge: 'オーナー管理',
    instructionsLabel: '指示',
    instructionsPlaceholder: '会社ボットがチームをどのように支援するか記入してください…',
    instructionsOwnerOnlyHint: '指示はワークスペースのオーナーのみ閲覧できます。',
    saveAction: '変更を保存',
    savingAction: '保存中…',
    savedNotice: 'ボットのプロフィールを保存しました。',

    handleChecking: '利用可否を確認中…',
    handleAvailable: handle => `${formatHandle(handle)} は利用できます。`,
    handleUnavailable: handle => `${formatHandle(handle)} はすでに使用されています。`,
    handleReserved: handle => `${formatHandle(handle)} は予約されているため使用できません。`,
    handleInvalid: '英数字とアンダースコアを使用し、末尾を _bot にしてください。',
    handleSuffixRequired: '会社ボットのハンドルは _bot で終わる必要があります。',
    handlePendingNotice: handle =>
      `${formatHandle(handle)} はこのワークスペース用に確保されており、セットアップ完了後に有効になります。`,
    handleAssignedNotice: handle => `ハンドルを ${formatHandle(handle)} に更新しました。`,
    handleRenameCooldown: (bot, days) =>
      `${bot} のハンドルはあと ${days} 日後に再度変更できます。`,

    revisionConflictTitle: 'ボットが別の場所で更新されました',
    revisionConflictBody: '表示中の情報が古くなっています。最新のプロフィールを読み込んでから保存してください。',
    revisionConflictRetry: '再読み込みして再試行',
    nameReservedError: 'この名前は予約されています。別の名前を選んでください。',
    deniedError: 'この会社ボットを更新できるのはワークスペースのオーナーのみです。',
    unavailableError: '現在 Atum に接続できません。しばらくしてからもう一度お試しください。',
    rateLimitedError: 'リクエストが多すぎます。少し待ってからもう一度お試しください。',

    legacyWelcomePush: bot => `${bot} からメッセージが届きました`
  },
  zh: {
    defaultBotName: company => `${company} 助手`,
    defaultBotNameFallback: '助手',

    createStepTitle: '为公司机器人命名',
    createStepHelper: company =>
      `${company} 中的所有人都会看到此名称和头像。你可以随时在设置中更改。`,
    createNameLabel: '机器人名称',
    createNamePlaceholder: '例如：Evelyn',
    createHandleLabel: '用户名（可选）',
    createHandlePlaceholder: '@evelyn_bot',
    createHandleHelper: '必须以 _bot 结尾，方便团队成员识别和提及。',
    createHandleUnavailableNotice: handle =>
      `工作区已就绪，但 ${formatHandle(handle)} 不可用。你可以在机器人设置中选择其他用户名。`,

    composerPlaceholder: bot => `给 ${bot} 发消息`,
    askBot: bot => `问 ${bot}`,

    dmIntroRole: company => `${company} 的助手`,
    dmIntroPrompt: bot => `向 ${bot} 询问工作、任务或公司看板上的任何事项。`,
    dmIntroVisibility: bot =>
      `只有你能看到此对话。工作区所有者负责设置 ${bot} 的名称和指令。`,
    dmIntroOpenBoard: '打开公司看板',

    nudgeTitle: '为你的公司机器人起个名字',
    nudgeBody: '设置名称、@用户名和头像，让团队在各个频道中一眼认出它。',
    nudgeAction: '自定义机器人',
    nudgeDismiss: '以后再说',

    stateSettingUp: bot => `正在设置 ${bot}…`,
    statePaused: bot => `${bot} 已暂停`,
    stateUnfunded: bot => `${bot} 需要工作区余额才能回复`,
    stateAttention: bot => `${bot} 需要处理`,
    stateNotProvisioned: bot => `${bot} 尚未就绪`,

    leaveCompanyNotice: (company, bot) =>
      `你将失去访问 ${company} 的频道、公司看板以及与 ${bot} 聊天的权限。`,

    themeSection: '工作区配色',
    themeFromLogo: '取自公司徽标',
    themeReset: '恢复 Atum 默认',
    themeNeutralFallback: '上传彩色徽标即可生成工作区主题强调色。',

    generalWelcome: (bot, company) =>
      `你好，我是${bot}。请告诉我${company}的业务内容，以及我如何协助团队。`,

    portraitPickerLabel: '选择头像',
    portraitChoosePhoto: '选择照片',
    portraitRemovePhoto: '移除照片',
    portraitUploadFailed: '无法上传头像，请重试。',
    portraitHttpsRejected: '公司机器人仅支持使用上传至工作区的头像。',

    modelLabel: '模型',
    modelManagedByAtum: '由 Atum 托管',
    ownerOnlyEditNotice: '只有工作区所有者可以编辑公司机器人。',
    ownerOnlyReadOnlyBadge: '所有者管理',
    instructionsLabel: '指令',
    instructionsPlaceholder: '说明公司机器人应如何协助你的团队…',
    instructionsOwnerOnlyHint: '指令仅对工作区所有者可见。',
    saveAction: '保存更改',
    savingAction: '正在保存…',
    savedNotice: '机器人资料已保存。',

    handleChecking: '正在检查可用性…',
    handleAvailable: handle => `${formatHandle(handle)} 可以使用。`,
    handleUnavailable: handle => `${formatHandle(handle)} 已被占用。`,
    handleReserved: handle => `${formatHandle(handle)} 为保留名称，无法使用。`,
    handleInvalid: '请使用字母、数字或下划线，并以 _bot 结尾。',
    handleSuffixRequired: '公司机器人的用户名必须以 _bot 结尾。',
    handlePendingNotice: handle =>
      `${formatHandle(handle)} 已为该工作区保留，将在设置完成后自动生效。`,
    handleAssignedNotice: handle => `用户名已更新为 ${formatHandle(handle)}。`,
    handleRenameCooldown: (bot, days) =>
      `${days} 天后可以再次更改 ${bot} 的用户名。`,

    revisionConflictTitle: '机器人资料已被更新',
    revisionConflictBody: '当前页面内容已过期，请先重新加载最新资料后再保存。',
    revisionConflictRetry: '重新加载并重试',
    nameReservedError: '该名称为保留名称，请换一个名称。',
    deniedError: '只有工作区所有者可以更新此公司机器人。',
    unavailableError: '暂时无法连接 Atum，请稍后再试。',
    rateLimitedError: '请求过于频繁，请稍后再试。',

    legacyWelcomePush: bot => `${bot} 给你发来一条消息`
  },
  'zh-hant': {
    defaultBotName: company => `${company} 助理`,
    defaultBotNameFallback: '助理',

    createStepTitle: '為公司機器人命名',
    createStepHelper: company =>
      `${company} 中的所有人都會看到此名稱與頭像。你可以隨時在設定中變更。`,
    createNameLabel: '機器人名稱',
    createNamePlaceholder: '例如：Evelyn',
    createHandleLabel: '使用者名稱（選填）',
    createHandlePlaceholder: '@evelyn_bot',
    createHandleHelper: '必須以 _bot 結尾，方便團隊成員辨識與提及。',
    createHandleUnavailableNotice: handle =>
      `工作區已就緒，但 ${formatHandle(handle)} 無法使用。你可以在機器人設定中選擇其他使用者名稱。`,

    composerPlaceholder: bot => `傳訊息給 ${bot}`,
    askBot: bot => `詢問 ${bot}`,

    dmIntroRole: company => `${company} 的助理`,
    dmIntroPrompt: bot => `向 ${bot} 詢問工作、任務或公司看板上的任何事項。`,
    dmIntroVisibility: bot =>
      `只有你能看到這段對話。工作區擁有者負責設定 ${bot} 的名稱與指示。`,
    dmIntroOpenBoard: '開啟公司看板',

    nudgeTitle: '為你的公司機器人取個名字',
    nudgeBody: '選擇名稱、@使用者名稱與頭像，讓團隊在各個頻道中一眼認出它。',
    nudgeAction: '自訂機器人',
    nudgeDismiss: '稍後再說',

    stateSettingUp: bot => `正在設定 ${bot}…`,
    statePaused: bot => `${bot} 已暫停`,
    stateUnfunded: bot => `${bot} 需要工作區餘額才能回覆`,
    stateAttention: bot => `${bot} 需要處理`,
    stateNotProvisioned: bot => `${bot} 尚未就緒`,

    leaveCompanyNotice: (company, bot) =>
      `你將失去存取 ${company} 的頻道、公司看板以及與 ${bot} 聊天的權限。`,

    themeSection: '工作區配色',
    themeFromLogo: '取自公司標誌',
    themeReset: '重設為 Atum 預設',
    themeNeutralFallback: '上傳彩色標誌即可產生工作區主題強調色。',

    generalWelcome: (bot, company) =>
      `你好，我是${bot}。請告訴我${company}的業務內容，以及我如何協助團隊。`,

    portraitPickerLabel: '選擇頭像',
    portraitChoosePhoto: '選擇照片',
    portraitRemovePhoto: '移除照片',
    portraitUploadFailed: '無法上傳頭像，請再試一次。',
    portraitHttpsRejected: '公司機器人僅支援使用上傳至工作區的頭像。',

    modelLabel: '模型',
    modelManagedByAtum: '由 Atum 代管',
    ownerOnlyEditNotice: '只有工作區擁有者可以編輯公司機器人。',
    ownerOnlyReadOnlyBadge: '擁有者管理',
    instructionsLabel: '指示',
    instructionsPlaceholder: '說明公司機器人應如何協助你的團隊…',
    instructionsOwnerOnlyHint: '指示僅供工作區擁有者檢視。',
    saveAction: '儲存變更',
    savingAction: '正在儲存…',
    savedNotice: '已儲存機器人資料。',

    handleChecking: '正在檢查可用性…',
    handleAvailable: handle => `${formatHandle(handle)} 可以使用。`,
    handleUnavailable: handle => `${formatHandle(handle)} 已被使用。`,
    handleReserved: handle => `${formatHandle(handle)} 為保留名稱，無法使用。`,
    handleInvalid: '請使用英文字母、數字或底線，並以 _bot 結尾。',
    handleSuffixRequired: '公司機器人的使用者名稱必須以 _bot 結尾。',
    handlePendingNotice: handle =>
      `${formatHandle(handle)} 已為此工作區保留，設定完成後會自動啟用。`,
    handleAssignedNotice: handle => `使用者名稱已更新為 ${formatHandle(handle)}。`,
    handleRenameCooldown: (bot, days) =>
      `${days} 天後可以再次變更 ${bot} 的使用者名稱。`,

    revisionConflictTitle: '機器人資料剛剛已更新',
    revisionConflictBody: '你目前的檢視已過期，請先重新載入最新資料再儲存。',
    revisionConflictRetry: '重新載入並重試',
    nameReservedError: '此名稱為保留名稱，請改用其他名稱。',
    deniedError: '只有工作區擁有者可以更新此公司機器人。',
    unavailableError: '暫時無法連線至 Atum，請稍後再試。',
    rateLimitedError: '要求次數過多，請稍候再試。',

    legacyWelcomePush: bot => `${bot} 傳給你一則訊息`
  }
}

export function matrixCompanyBotCopy(locale: string): MatrixCompanyBotCopy {
  return Object.hasOwn(COPY, locale) ? COPY[locale as MatrixCompanyBotCopyLocale]! : COPY.en
}
