import type { Locale } from '@/i18n'

export interface MatrixDriveComposerCopy {
  useRead: string
  replace: string
  createOutput: string
  selectedFiles: string
  clearSelection: string
  removeSelection: string
  taskUnavailable: string
  filesUnavailable: string
  deliveryUnknown: string
}

export const matrixDriveComposerCopy: Record<Locale, MatrixDriveComposerCopy> = {
  en: {
    useRead: 'Let assistant read',
    replace: 'Let assistant edit',
    createOutput: 'Save result here',
    selectedFiles: 'Files for this conversation',
    clearSelection: 'Clear',
    removeSelection: 'Remove',
    taskUnavailable: 'These files can’t be used in this chat yet.',
    filesUnavailable: 'Message sent; files were unavailable.',
    deliveryUnknown: 'Not sure the message was sent. Check the chat before sending again.'
  },
  vi: {
    useRead: 'Cho trợ lý đọc',
    replace: 'Cho trợ lý sửa',
    createOutput: 'Lưu kết quả vào đây',
    selectedFiles: 'Tệp cho cuộc trò chuyện này',
    clearSelection: 'Xóa hết',
    removeSelection: 'Xóa',
    taskUnavailable: 'Chưa dùng được các tệp này trong cuộc trò chuyện này.',
    filesUnavailable: 'Đã gửi tin nhắn; tệp không khả dụng.',
    deliveryUnknown: 'Chưa rõ đã gửi. Hãy kiểm tra cuộc trò chuyện.'
  },
  ja: {
    useRead: 'アシスタントに読ませる',
    replace: 'アシスタントに編集させる',
    createOutput: '結果をここに保存',
    selectedFiles: 'この会話のファイル',
    clearSelection: 'クリア',
    removeSelection: '削除',
    taskUnavailable: 'このチャットではまだこれらのファイルを使えません。',
    filesUnavailable: 'メッセージは送信されましたが、ファイルは利用できませんでした。',
    deliveryUnknown: '配信状況は不明です。会話を確認してください。'
  },
  zh: {
    useRead: '让助手读取',
    replace: '让助手编辑',
    createOutput: '将结果保存到这里',
    selectedFiles: '此对话的文件',
    clearSelection: '清除',
    removeSelection: '移除',
    taskUnavailable: '此聊天暂时无法使用这些文件。',
    filesUnavailable: '消息已发送；文件不可用。',
    deliveryUnknown: '发送状态未知。请检查对话。'
  },
  'zh-hant': {
    useRead: '讓助理讀取',
    replace: '讓助理編輯',
    createOutput: '將結果儲存到這裡',
    selectedFiles: '此對話的檔案',
    clearSelection: '清除',
    removeSelection: '移除',
    taskUnavailable: '此聊天暫時無法使用這些檔案。',
    filesUnavailable: '訊息已傳送；檔案無法使用。',
    deliveryUnknown: '傳送狀態不明。請檢查對話。'
  }
}
