import { type Locale, useI18n } from '@/i18n'

import type { MatrixSubscriptionFallbackWhy } from '../../shared/matrix-subscription-fallback'

/**
 * Eager micro-copy subset of `model-picker-copy.ts` for chat fallback/switch lines and launch
 * notices. `model-picker-copy.ts` remains untouched so mobile copy-inventory exports stay exact.
 */
export interface ModelPickerStatusCopy {
  backToAtum: string
  useYourPlan: string
  fallbackAnswer: string
  fallbackWhy: Record<MatrixSubscriptionFallbackWhy, (plan: string) => string>
  googleSwitched: (model?: string) => string
}

export const MODEL_PICKER_STATUS_COPY: Record<Locale, ModelPickerStatusCopy> = {
  en: {
    backToAtum: 'Switch back to Atum’s AI',
    useYourPlan: 'Use your ChatGPT or OpenCode plan',
    fallbackAnswer: 'Answered with a fallback',
    fallbackWhy: {
      consent_off: plan => `${plan} wasn’t allowed for your assistants yet`,
      offline: plan => `${plan} was offline`,
      limit: plan => `${plan} reached its limit`,
      slow: plan => `${plan} didn’t answer in time`,
      other: plan => `${plan} was unavailable`
    },
    googleSwitched: model =>
      `Switched to ${model ?? 'Atum’s model'} for this conversation because it now includes Google data`
  },
  vi: {
    backToAtum: 'Quay lại AI của Atum',
    useYourPlan: 'Dùng gói ChatGPT hoặc OpenCode của bạn',
    fallbackAnswer: 'Đã trả lời bằng mô hình dự phòng',
    fallbackWhy: {
      consent_off: plan => `${plan} chưa được cho phép dùng với trợ lý`,
      offline: plan => `Lúc đó ${plan} không kết nối được`,
      limit: plan => `${plan} đã chạm giới hạn`,
      slow: plan => `${plan} không trả lời kịp`,
      other: plan => `Lúc đó ${plan} không dùng được`
    },
    googleSwitched: model =>
      `Đã chuyển sang ${model ?? 'mô hình của Atum'} cho cuộc trò chuyện này vì giờ có dữ liệu Google`
  },
  ja: {
    backToAtum: 'Atum の AI に戻す',
    useYourPlan: 'ChatGPT または OpenCode Go のプランを使う',
    fallbackAnswer: '代替モデルで回答しました',
    fallbackWhy: {
      consent_off: plan => `${plan} はまだアシスタントに許可されていませんでした`,
      offline: plan => `${plan} がオフラインでした`,
      limit: plan => `${plan} が上限に達しました`,
      slow: plan => `${plan} の応答が間に合いませんでした`,
      other: plan => `${plan} が使えませんでした`
    },
    googleSwitched: model =>
      `Google のデータが含まれるようになったため、この会話は ${model ?? 'Atum のモデル'} に切り替えました`
  },
  zh: {
    backToAtum: '改回 Atum 的 AI',
    useYourPlan: '使用你的 ChatGPT 或 OpenCode 方案',
    fallbackAnswer: '由备用模型回答',
    fallbackWhy: {
      consent_off: plan => `${plan} 尚未允许助理使用`,
      offline: plan => `${plan} 当时离线`,
      limit: plan => `${plan} 已达上限`,
      slow: plan => `${plan} 未能及时回答`,
      other: plan => `${plan} 当时不可用`
    },
    googleSwitched: model => `此对话现已包含 Google 数据，已切换为 ${model ?? 'Atum 的模型'}`
  },
  'zh-hant': {
    backToAtum: '改回 Atum 的 AI',
    useYourPlan: '使用你的 ChatGPT 或 OpenCode 方案',
    fallbackAnswer: '由備用模型回答',
    fallbackWhy: {
      consent_off: plan => `${plan} 尚未允許助理使用`,
      offline: plan => `${plan} 當時離線`,
      limit: plan => `${plan} 已達上限`,
      slow: plan => `${plan} 未能及時回答`,
      other: plan => `${plan} 當時無法使用`
    },
    googleSwitched: model => `此對話現已包含 Google 資料，已切換為 ${model ?? 'Atum 的模型'}`
  }
}

export function useModelPickerStatusCopy(): ModelPickerStatusCopy {
  const { locale } = useI18n()

  return MODEL_PICKER_STATUS_COPY[locale]
}
