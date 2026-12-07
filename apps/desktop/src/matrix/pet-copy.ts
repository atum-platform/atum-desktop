import type { Locale } from '@/i18n'

import type { MatrixPetHatchProgress } from '../../shared/matrix-pet'

export const petCopy: Record<
  Locale,
  {
    title: string
    actions: string
    chatWith(name: string): string
    wave: string
    sit: string
    lounge: string
    change: string
    hide: string
    settings: string
    chatInput(name: string): string
    send: string
    thinking(name: string): string
    busy(name: string): string
    noProtons: string
    topUp: string
    missingPet: string
    closeChat: string
    /** The empty pet chat's one muted line. */
    listening(name: string): string
    /** Under a message the pet did not get. */
    notSent: string
    /** Sends a message that did not go through again. */
    tryAgain: string
    size: string
    conflict: string
    store: string
    acquire: string
    priceChanged: string
    refused: string
    recovering: string
    create: string
    describe: string
    choosePhoto: string
    photoChosen: string
    /** Under the photo control: what the photo is used for, and that it is not kept. */
    photoHint: string
    generate: string
    hatch: string
    draftFailed: string
    limit: string
    roundsLeft: (count: number) => string
    noRounds: (resetAt: string) => string
    cancel: string
    hatchPhase: Record<MatrixPetHatchProgress['phase'], string>
    protons: string
    hatchPrice: string
    hatchCredit: string
    recoveryQuarantined: string
    discardRecovery: string
    retryRecovery: string
  }
> = {
  en: {
    actions: 'Actions',
    chatWith: name => `Chat with ${name}`,
    wave: 'Wave',
    sit: 'Sit',
    lounge: 'Lounge',
    change: 'Change companion',
    hide: 'Hide',
    settings: 'Settings',
    chatInput: name => `Say hi to ${name}`,
    send: 'Send',
    thinking: name => `${name} is thinking…`,
    busy: name => `${name} is dozing. Try again in a moment.`,
    noProtons: 'Out of Protons.',
    topUp: 'Top up',
    missingPet: 'This pet isn’t here anymore.',
    closeChat: 'Close',
    listening: name => `${name} is listening.`,
    notSent: 'Not sent.',
    tryAgain: 'Try again',
    title: 'Companion',
    size: 'Size',
    conflict: 'The saved settings changed. Refresh before choosing again.',
    store: 'Pet Store',
    acquire: 'Adopt',
    priceChanged: 'The price changed. Review the current offer before adopting.',
    refused: 'This purchase is not available for this account.',
    recovering: 'Recovering your pet purchase…',
    create: 'Create a pet',
    describe: 'Describe your pet',
    choosePhoto: 'Use a photo of your pet',
    photoChosen: 'Photo selected',
    photoHint:
      'Atum copies your pet’s colours and markings from the photo. The photo goes only to Atum’s AI to draw the drafts. Atum doesn’t keep it, and it isn’t part of your pet.',
    generate: 'Generate drafts',
    hatch: 'Hatch selected draft',
    draftFailed: 'Pet drafts could not be generated. Try again.',
    limit: 'No hatch credit is available right now.',
    roundsLeft: count => (count === 1 ? '1 free design left today' : `${count} free designs left today`),
    noRounds: resetAt =>
      `Free pet designs are unavailable right now. Daily designs reset at ${resetAt}. You have not been charged.`,
    cancel: 'Cancel',
    hatchPhase: {
      designing: 'Designing your pet…',
      rendering_previews: 'Drawing previews…',
      ready: 'Drafts ready',
      rendering: 'Drawing your pet…',
      validating: 'Checking your pet…',
      publishing: 'Saving your pet…',
      failed: 'Could not finish your pet'
    },
    protons: 'Protons',
    hatchPrice: 'Hatch price',
    hatchCredit: 'Hatch credit ready',
    recoveryQuarantined: 'Your saved pet recovery needs attention. Your companion choice is unchanged.',
    discardRecovery: 'Discard saved draft',
    retryRecovery: 'Resume pet recovery'
  },
  vi: {
    actions: 'Hành động',
    chatWith: name => `Trò chuyện với ${name}`,
    wave: 'Vẫy tay',
    sit: 'Ngồi',
    lounge: 'Nằm nghỉ',
    change: 'Đổi thú cưng',
    hide: 'Ẩn',
    settings: 'Cài đặt',
    chatInput: name => `Chào ${name} nhé`,
    send: 'Gửi',
    thinking: name => `${name} đang nghĩ…`,
    busy: name => `${name} đang ngủ gật. Thử lại sau nhé.`,
    noProtons: 'Hết Proton rồi.',
    topUp: 'Nạp Proton',
    missingPet: 'Thú cưng này không còn ở đây nữa.',
    closeChat: 'Đóng',
    listening: name => `${name} đang lắng nghe.`,
    notSent: 'Chưa gửi được.',
    tryAgain: 'Thử lại',
    title: 'Thú cưng',
    size: 'Kích thước',
    conflict: 'Cài đặt đã thay đổi. Hãy làm mới trước khi chọn lại.',
    store: 'Cửa hàng thú cưng',
    acquire: 'Nhận nuôi',
    priceChanged: 'Giá đã thay đổi. Hãy xem lại ưu đãi hiện tại trước khi nhận nuôi.',
    refused: 'Không thể mua cho tài khoản này.',
    recovering: 'Đang khôi phục giao dịch thú cưng…',
    create: 'Tạo thú cưng',
    describe: 'Mô tả thú cưng',
    choosePhoto: 'Dùng ảnh thú cưng của bạn',
    photoChosen: 'Đã chọn ảnh',
    photoHint:
      'Atum lấy màu lông và hoa văn của bé từ ảnh. Ảnh chỉ được gửi tới AI của Atum để vẽ bản nháp. Atum không giữ ảnh, và ảnh không nằm trong thú cưng của bạn.',
    generate: 'Tạo bản nháp',
    hatch: 'Ấp bản đã chọn',
    draftFailed: 'Không tạo được bản nháp thú cưng. Hãy thử lại.',
    limit: 'Hiện chưa có lượt ấp nào.',
    roundsLeft: count => `Còn ${count} lượt thiết kế miễn phí hôm nay`,
    noRounds: resetAt =>
      `Hiện chưa thể thiết kế thú cưng miễn phí. Lượt thiết kế mỗi ngày được làm mới lúc ${resetAt}. Bạn chưa bị trừ Proton nào.`,
    cancel: 'Hủy',
    hatchPhase: {
      designing: 'Đang thiết kế thú cưng…',
      rendering_previews: 'Đang vẽ bản xem trước…',
      ready: 'Bản nháp đã sẵn sàng',
      rendering: 'Đang vẽ thú cưng…',
      validating: 'Đang kiểm tra thú cưng…',
      publishing: 'Đang lưu thú cưng…',
      failed: 'Chưa hoàn thành được thú cưng'
    },
    protons: 'Proton',
    hatchPrice: 'Giá ấp',
    hatchCredit: 'Đã có lượt ấp',
    recoveryQuarantined: 'Bản khôi phục thú cưng đã lưu cần được chú ý. Lựa chọn thú cưng của bạn không thay đổi.',
    discardRecovery: 'Bỏ bản nháp đã lưu',
    retryRecovery: 'Tiếp tục khôi phục thú cưng'
  },
  ja: {
    actions: 'アクション',
    chatWith: name => `${name}とチャット`,
    wave: '手を振る',
    sit: '座る',
    lounge: 'くつろぐ',
    change: 'ペットを変更',
    hide: '非表示',
    settings: '設定',
    chatInput: name => `${name}に話しかけてみて`,
    send: '送信',
    thinking: name => `${name}が考え中…`,
    busy: name => `${name}はうとうとしています。少ししてからもう一度。`,
    noProtons: 'Proton が足りません。',
    topUp: 'チャージ',
    missingPet: 'このペットはもういません。',
    closeChat: '閉じる',
    listening: name => `${name}が聞いています。`,
    notSent: '送信できませんでした。',
    tryAgain: 'もう一度',
    title: 'ペット',
    size: 'サイズ',
    conflict: '保存済みの設定が変更されました。更新してから選択してください。',
    store: 'ペットストア',
    acquire: '迎える',
    priceChanged: '価格が変わりました。迎える前に現在のオファーを確認してください。',
    refused: 'このアカウントでは購入できません。',
    recovering: 'ペットの購入を復元中です…',
    create: 'ペットを作る',
    describe: 'ペットを説明',
    choosePhoto: 'ペットの写真を使う',
    photoChosen: '写真を選択しました',
    photoHint:
      'Atum は写真からペットの毛色と模様を写し取ります。写真は下書きを描くために Atum の AI に送られるだけです。Atum は写真を保存せず、ペットにも含まれません。',
    generate: '下書きを作る',
    hatch: '選んだ下書きを孵化',
    draftFailed: 'ペットの下書きを作成できませんでした。もう一度試してください。',
    limit: '現在利用できる孵化クレジットはありません。',
    roundsLeft: count => `本日の無料デザインは残り${count}回`,
    noRounds: resetAt =>
      `現在、無料のペットデザインは利用できません。1日の回数は${resetAt}にリセットされます。料金は発生していません。`,
    cancel: 'キャンセル',
    hatchPhase: {
      designing: 'ペットをデザイン中…',
      rendering_previews: 'プレビューを描画中…',
      ready: '下書きの準備ができました',
      rendering: 'ペットを描画中…',
      validating: 'ペットを確認中…',
      publishing: 'ペットを保存中…',
      failed: 'ペットを完成できませんでした'
    },
    protons: 'Proton',
    hatchPrice: '孵化価格',
    hatchCredit: '孵化クレジットを利用できます',
    recoveryQuarantined: '保存済みのペット復元には対応が必要です。現在の選択は変わりません。',
    discardRecovery: '保存済みの下書きを破棄',
    retryRecovery: 'ペットの復元を再開'
  },
  zh: {
    actions: '操作',
    chatWith: name => `与 ${name}聊天`,
    wave: '挥手',
    sit: '坐下',
    lounge: '休息',
    change: '更换宠物',
    hide: '隐藏',
    settings: '设置',
    chatInput: name => `跟${name}打个招呼`,
    send: '发送',
    thinking: name => `${name}正在想…`,
    busy: name => `${name}在打盹，稍后再试。`,
    noProtons: 'Proton 不足。',
    topUp: '充值',
    missingPet: '这只宠物已经不在了。',
    closeChat: '关闭',
    listening: name => `${name}在听呢。`,
    notSent: '未发送。',
    tryAgain: '重试',
    title: '宠物',
    size: '大小',
    conflict: '已保存的设置有变化，请刷新后重新选择。',
    store: '宠物商店',
    acquire: '领养',
    priceChanged: '价格已变更。领养前请查看当前报价。',
    refused: '此账户无法购买。',
    recovering: '正在恢复宠物购买…',
    create: '创建宠物',
    describe: '描述宠物',
    choosePhoto: '使用你的宠物照片',
    photoChosen: '已选择照片',
    photoHint:
      'Atum 会照着照片里宠物的毛色和花纹来画。照片只会发送给 Atum 的 AI 用来画草稿。Atum 不会保存照片，照片也不会成为你宠物的一部分。',
    generate: '生成草稿',
    hatch: '孵化所选草稿',
    draftFailed: '无法生成宠物草稿，请重试。',
    limit: '目前没有可用孵化额度。',
    roundsLeft: count => `今天还剩 ${count} 次免费设计`,
    noRounds: resetAt => `暂时无法免费设计宠物。每日次数将在 ${resetAt} 重置。未产生任何费用。`,
    cancel: '取消',
    hatchPhase: {
      designing: '正在设计宠物…',
      rendering_previews: '正在绘制预览…',
      ready: '草稿已就绪',
      rendering: '正在绘制宠物…',
      validating: '正在检查宠物…',
      publishing: '正在保存宠物…',
      failed: '未能完成宠物'
    },
    protons: 'Proton',
    hatchPrice: '孵化价格',
    hatchCredit: '孵化额度已就绪',
    recoveryQuarantined: '已保存的宠物恢复需要处理。当前宠物选择不会改变。',
    discardRecovery: '丢弃已保存的草稿',
    retryRecovery: '继续恢复宠物'
  },
  'zh-hant': {
    actions: '操作',
    chatWith: name => `與 ${name}聊天`,
    wave: '揮手',
    sit: '坐下',
    lounge: '休息',
    change: '更換寵物',
    hide: '隱藏',
    settings: '設定',
    chatInput: name => `跟${name}打個招呼`,
    send: '傳送',
    thinking: name => `${name}正在想…`,
    busy: name => `${name}在打盹，稍後再試。`,
    noProtons: 'Proton 不足。',
    topUp: '儲值',
    missingPet: '這隻寵物已經不在了。',
    closeChat: '關閉',
    listening: name => `${name}在聽呢。`,
    notSent: '未傳送。',
    tryAgain: '重試',
    title: '寵物',
    size: '大小',
    conflict: '已儲存的設定有變更，請重新整理後再選擇。',
    store: '寵物商店',
    acquire: '領養',
    priceChanged: '價格已變更。領養前請查看目前的方案。',
    refused: '此帳戶無法購買。',
    recovering: '正在復原寵物購買…',
    create: '建立寵物',
    describe: '描述寵物',
    choosePhoto: '使用你的寵物照片',
    photoChosen: '已選擇照片',
    photoHint:
      'Atum 會照著照片裡寵物的毛色和花紋來畫。照片只會傳送給 Atum 的 AI 用來畫草稿。Atum 不會儲存照片，照片也不會成為你寵物的一部分。',
    generate: '產生草稿',
    hatch: '孵化選取草稿',
    draftFailed: '無法產生寵物草稿，請再試一次。',
    limit: '目前沒有可用的孵化額度。',
    roundsLeft: count => `今天還剩 ${count} 次免費設計`,
    noRounds: resetAt => `暫時無法免費設計寵物。每日次數將於 ${resetAt} 重設。未產生任何費用。`,
    cancel: '取消',
    hatchPhase: {
      designing: '正在設計寵物…',
      rendering_previews: '正在繪製預覽…',
      ready: '草稿已就緒',
      rendering: '正在繪製寵物…',
      validating: '正在檢查寵物…',
      publishing: '正在儲存寵物…',
      failed: '未能完成寵物'
    },
    protons: 'Proton',
    hatchPrice: '孵化價格',
    hatchCredit: '孵化額度已就緒',
    recoveryQuarantined: '已儲存的寵物復原需要處理。目前的寵物選擇不會變更。',
    discardRecovery: '捨棄已儲存的草稿',
    retryRecovery: '繼續復原寵物'
  }
}
