import type { Locale } from '@/i18n'

/**
 * Tiny synchronous subset of `rich-content-copy.ts` needed while staging/preparing media in the
 * composer, so eager startup stays free of `rich-content-copy.ts` and `bot-api-copy.ts`.
 */
export const COMPOSER_MEDIA_COPY: Record<Locale, { preparingMedia: string; mediaUnreadable: string }> = {
  en: {
    preparingMedia: 'Preparing to send…',
    mediaUnreadable: 'This photo or video could not be read. Choose another file.'
  },
  vi: {
    preparingMedia: 'Đang chuẩn bị gửi…',
    mediaUnreadable: 'Không đọc được ảnh hoặc video này. Hãy chọn tệp khác.'
  },
  ja: {
    preparingMedia: '送信の準備中…',
    mediaUnreadable: 'この写真または動画を読み込めませんでした。別のファイルを選んでください。'
  },
  zh: {
    preparingMedia: '正在准备发送…',
    mediaUnreadable: '无法读取此照片或视频，请选择其他文件。'
  },
  'zh-hant': {
    preparingMedia: '正在準備傳送…',
    mediaUnreadable: '無法讀取此照片或影片，請選擇其他檔案。'
  }
}
