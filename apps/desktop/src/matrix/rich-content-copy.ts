import { type Locale, useI18n } from '@/i18n'

import { botApiCopy } from './app-bots/bot-api-copy'

/** Polls, shared places, photos and videos in a chat: the composer's "+" items, the dialog that makes them,
 * and the rows that show them. Five locales, changed together. Photo words reuse the bot-api
 * photo view's (`bot-api-copy.ts`) so one photo reads the same wherever it is shown. */
const en = {
  createPoll: 'Create poll',
  shareLocation: 'Share a place',
  pollDescription: 'Add a question and at least two options.',
  locationDescription: 'Enter the latitude and longitude of the place you want to share.',
  question: 'Question',
  coordinates: 'Latitude, longitude',
  option: (position: number) => `Option ${position}`,
  addOption: 'Add option',
  hideResults: 'Hide results until the poll closes',
  sendFailed: 'Could not send. Try again.',
  send: 'Send',
  openLocation: 'Open location',
  place: (coordinates: string) => `Location: ${coordinates}`,
  mapOpenFailed: 'Could not open the map.',
  pollLoadFailed: 'Could not load poll.',
  pollUpdateFailed: 'Could not update poll. Try again.',
  votes: (count: number) => (count === 1 ? '1 vote' : `${count} votes`),
  pollClosed: 'Poll closed',
  pollResultsWhenClosed: 'Results appear when closed',
  endPoll: 'End poll',
  tryAgain: 'Try again',
  openPhoto: botApiCopy('en').openPhoto,
  photoUnavailable: botApiCopy('en').photoUnavailable,
  playVideo: 'Play video',
  videoUnavailable: 'Video unavailable',
  mediaRetry: 'Try again',
  previewUnavailable: 'Preview unavailable',
  loadingMedia: 'Loading…',
  preparingMedia: 'Preparing to send…',
  mediaUnreadable: 'This photo or video could not be read. Choose another file.'
}

export type RichContentCopy = typeof en

const vi: RichContentCopy = {
  createPoll: 'Tạo bình chọn',
  shareLocation: 'Chia sẻ địa điểm',
  pollDescription: 'Thêm một câu hỏi và ít nhất hai lựa chọn.',
  locationDescription: 'Nhập vĩ độ và kinh độ của địa điểm bạn muốn chia sẻ.',
  question: 'Câu hỏi',
  coordinates: 'Vĩ độ, kinh độ',
  option: position => `Lựa chọn ${position}`,
  addOption: 'Thêm lựa chọn',
  hideResults: 'Ẩn kết quả cho đến khi bình chọn kết thúc',
  sendFailed: 'Chưa gửi được. Hãy thử lại.',
  send: 'Gửi',
  openLocation: 'Mở địa điểm',
  place: coordinates => `Vị trí: ${coordinates}`,
  mapOpenFailed: 'Chưa mở được bản đồ.',
  pollLoadFailed: 'Chưa tải được bình chọn.',
  pollUpdateFailed: 'Chưa cập nhật được bình chọn. Hãy thử lại.',
  votes: count => `${count} lượt chọn`,
  pollClosed: 'Bình chọn đã kết thúc',
  pollResultsWhenClosed: 'Kết quả hiện khi bình chọn kết thúc',
  endPoll: 'Kết thúc bình chọn',
  tryAgain: 'Thử lại',
  openPhoto: botApiCopy('vi').openPhoto,
  photoUnavailable: botApiCopy('vi').photoUnavailable,
  playVideo: 'Phát video',
  videoUnavailable: 'Không tải được video',
  mediaRetry: 'Thử lại',
  previewUnavailable: 'Không tải được bản xem trước',
  loadingMedia: 'Đang tải…',
  preparingMedia: 'Đang chuẩn bị gửi…',
  mediaUnreadable: 'Không đọc được ảnh hoặc video này. Hãy chọn tệp khác.'
}

const ja: RichContentCopy = {
  createPoll: 'アンケートを作成',
  shareLocation: '場所を共有',
  pollDescription: '質問と 2 つ以上の選択肢を追加してください。',
  locationDescription: '共有したい場所の緯度と経度を入力してください。',
  question: '質問',
  coordinates: '緯度、経度',
  option: position => `選択肢 ${position}`,
  addOption: '選択肢を追加',
  hideResults: 'アンケートが終了するまで結果を表示しない',
  sendFailed: '送信できませんでした。もう一度お試しください。',
  send: '送信',
  openLocation: '場所を開く',
  place: coordinates => `位置情報: ${coordinates}`,
  mapOpenFailed: '地図を開けませんでした。',
  pollLoadFailed: 'アンケートを読み込めませんでした。',
  pollUpdateFailed: 'アンケートを更新できませんでした。もう一度お試しください。',
  votes: count => `${count} 票`,
  pollClosed: 'アンケートは終了しました',
  pollResultsWhenClosed: '結果は終了後に表示されます',
  endPoll: 'アンケートを終了',
  tryAgain: 'もう一度試す',
  openPhoto: botApiCopy('ja').openPhoto,
  photoUnavailable: botApiCopy('ja').photoUnavailable,
  playVideo: '動画を再生',
  videoUnavailable: '動画を表示できません',
  mediaRetry: 'もう一度試す',
  previewUnavailable: 'プレビューを表示できません',
  loadingMedia: '読み込み中…',
  preparingMedia: '送信の準備中…',
  mediaUnreadable: 'この写真または動画を読み込めませんでした。別のファイルを選んでください。'
}

const zh: RichContentCopy = {
  createPoll: '创建投票',
  shareLocation: '分享位置',
  pollDescription: '添加一个问题和至少两个选项。',
  locationDescription: '输入要分享的地点的纬度和经度。',
  question: '问题',
  coordinates: '纬度，经度',
  option: position => `选项 ${position}`,
  addOption: '添加选项',
  hideResults: '投票结束前隐藏结果',
  sendFailed: '发送失败，请重试。',
  send: '发送',
  openLocation: '打开位置',
  place: coordinates => `位置：${coordinates}`,
  mapOpenFailed: '无法打开地图。',
  pollLoadFailed: '无法加载投票。',
  pollUpdateFailed: '无法更新投票，请重试。',
  votes: count => `${count} 票`,
  pollClosed: '投票已结束',
  pollResultsWhenClosed: '投票结束后显示结果',
  endPoll: '结束投票',
  tryAgain: '重试',
  openPhoto: botApiCopy('zh').openPhoto,
  photoUnavailable: botApiCopy('zh').photoUnavailable,
  playVideo: '播放视频',
  videoUnavailable: '视频不可用',
  mediaRetry: '重试',
  previewUnavailable: '预览不可用',
  loadingMedia: '正在加载…',
  preparingMedia: '正在准备发送…',
  mediaUnreadable: '无法读取此照片或视频，请选择其他文件。'
}

const zhHant: RichContentCopy = {
  createPoll: '建立投票',
  shareLocation: '分享位置',
  pollDescription: '新增一個問題和至少兩個選項。',
  locationDescription: '輸入要分享的地點的緯度和經度。',
  question: '問題',
  coordinates: '緯度，經度',
  option: position => `選項 ${position}`,
  addOption: '新增選項',
  hideResults: '投票結束前隱藏結果',
  sendFailed: '傳送失敗，請再試一次。',
  send: '傳送',
  openLocation: '開啟位置',
  place: coordinates => `位置：${coordinates}`,
  mapOpenFailed: '無法開啟地圖。',
  pollLoadFailed: '無法載入投票。',
  pollUpdateFailed: '無法更新投票，請再試一次。',
  votes: count => `${count} 票`,
  pollClosed: '投票已結束',
  pollResultsWhenClosed: '投票結束後顯示結果',
  endPoll: '結束投票',
  tryAgain: '再試一次',
  openPhoto: botApiCopy('zh-hant').openPhoto,
  photoUnavailable: botApiCopy('zh-hant').photoUnavailable,
  playVideo: '播放影片',
  videoUnavailable: '影片無法使用',
  mediaRetry: '再試一次',
  previewUnavailable: '預覽無法使用',
  loadingMedia: '載入中…',
  preparingMedia: '正在準備傳送…',
  mediaUnreadable: '無法讀取此照片或影片，請選擇其他檔案。'
}

const copies: Record<Locale, RichContentCopy> = { en, vi, ja, zh, 'zh-hant': zhHant }

export function richContentCopy(locale: Locale): RichContentCopy {
  return copies[locale] ?? en
}

export function useRichContentCopy(): RichContentCopy {
  return richContentCopy(useI18n().locale)
}
