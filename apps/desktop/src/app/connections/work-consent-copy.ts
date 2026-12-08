import { type Locale, useI18n } from '@/i18n'

import type { WorkConsentRequiredScope, WorkConsentRequiredTrigger } from '../../../shared/matrix-work-consent-ask'

/**
 * The words of the account's one Work consent (REQ-WORK-CONSENT-UX-01): the in-chat card, the
 * Allow beside a fallback line, the model picker's inline ask, the first chat's opt-in and the Settings switch. The consent is
 * persistent and account-wide (every connected plan, every Mac, routines included, until turned off): no line ever says "once".
 * Plain language for people who never think about providers: "your AI plans", never consent,
 * relay, provider or subscription jargon, never a price, never a model's internal alias. A plan's
 * name is the maker's product name in every language (ChatGPT, Claude, Antigravity, OpenCode Go).
 */
export interface WorkConsentWords {
  card: {
    title: Record<WorkConsentRequiredScope, (plan: string) => string>
    body: Record<WorkConsentRequiredScope, Record<WorkConsentRequiredTrigger, (plan: string) => string>>
    allow: string
    notNow: string
    allowing: string
    /** The calm settled line before the card leaves on its own. */
    allowed: Record<WorkConsentRequiredScope, (plan: string) => string>
    failed: string
    /** Resuming one plan was refused because the whole account's AI plans are off: said plainly, never "couldn't reach". */
    accountOff: string
    tryAgain: string
  }
  /** Beside "Answered with a fallback" when the plan was not allowed yet. */
  fallback: {
    /** Account-level allow (nothing allowed yet): every plan, Mac and routine, until turned off. */
    allow: string
    /** Said (as the button's tip) before an account-level allow. */
    allowHelp: string
    /** One paused plan only: the account's other settings stay as they are. */
    resume(plan: string): string
    allowing: string
    allowed: string
    failed: string
  }
  /** Inside the model picker, after a plan model was picked while the account's consent was missing. */
  picker: {
    problem: Record<'revoked' | 'plan_paused' | 'unavailable', (plan: string) => string>
    allowAndUse(model: string): string
    /** One paused plan only: turns that plan back on and keeps the routines setting. */
    resumeAndUse(plan: string, model: string): string
    /** Under the problem line, what the click does. */
    accountHelp: string
    resumeHelp: string
    allowing: string
    allowed(model: string): string
    failed: string
  }
  /**
   * The first chat's one-click opt-in, shown only for an untouched account with an AI plan found (platform 0616 guards the write).
   * Astra amendment #1: it says the access is persistent and account-wide, across plans and Macs, routines included.
   */
  firstRun: {
    title(plans: string | null, name: string): string
    body: string
    allow: string
    allowed: string
    /** The platform refused: the account already decided once (on another Mac, or for a plan revoked earlier). */
    configured: string
    failed: string
  }
  /** Settings › Connections › AI plans: the one switch for every plan, Mac and routine. */
  settings: {
    title: string
    line: string
    offLine: string
    chatsOnlyLine: string
    includeRoutines: string
    checking: string
    readFailed: string
    writeFailed: string
    tryAgain: string
    saving: string
    paused(plan: string): string
    resume: string
  }
}

const en: WorkConsentWords = {
  card: {
    title: {
      all: () => 'Allow your AI plans?',
      scheduled: () => 'Let routines use your AI plans too?',
      plan_paused: plan => `Use ${plan} with your assistants again?`
    },
    body: {
      all: {
        chat: plan => `Another model answered because ${plan} isn’t allowed yet. Allow it and your assistants use your AI plans on all your Macs until you turn it off.`,
        routine: plan => `A scheduled routine tried to use ${plan}. Allow it and your assistants and routines use your AI plans on all your Macs until you turn it off.`
      },
      scheduled: {
        chat: plan => `Your chats already use ${plan}. Allow it so your scheduled routines can too, until you turn it off.`,
        routine: plan => `A scheduled routine tried to use ${plan}. Allow it so your routines can use your AI plans too, until you turn it off.`
      },
      plan_paused: {
        chat: plan => `You paused ${plan}, so another model answered. Turn it back on with one click.`,
        routine: plan => `You paused ${plan}, so a scheduled routine couldn’t use it. Turn it back on with one click.`
      }
    },
    allow: 'Allow & Continue',
    notNow: 'Not now',
    allowing: 'Allowing…',
    allowed: {
      all: () => 'Allowed. Your assistants can use your AI plans now.',
      scheduled: () => 'Allowed. Your routines can use your AI plans now.',
      plan_paused: plan => `${plan} is back on.`
    },
    failed: 'Couldn’t reach Atum — try again.',
    accountOff: 'Your AI plans are turned off. Turn them on in Settings › Connections first.',
    tryAgain: 'Try again'
  },
  fallback: {
    allow: 'Allow',
    allowHelp: 'Lets your assistants use your AI plans on all your Macs, including scheduled routines.',
    resume: plan => `Turn ${plan} back on`,
    allowing: 'Allowing…',
    allowed: 'Allowed',
    failed: 'Couldn’t reach Atum — try again.'
  },
  picker: {
    problem: {
      revoked: () => 'Your AI plans are turned off for your assistants.',
      plan_paused: plan => `${plan} is paused for your assistants.`,
      unavailable: plan => `Couldn’t confirm ${plan} is allowed yet.`
    },
    allowAndUse: model => `Allow & use ${model}`,
    resumeAndUse: (plan, model) => `Turn ${plan} back on & use ${model}`,
    accountHelp: 'Turns on your AI plans for your assistants on all your Macs, including scheduled routines.',
    resumeHelp: 'Your other AI plan settings stay the same.',
    allowing: 'Allowing…',
    allowed: model => `Allowed. Your assistant uses ${model} now.`,
    failed: 'Couldn’t reach Atum — try again.'
  },
  firstRun: {
    title: (plans, name) => (plans ? `Let ${name} and your routines use ${plans}?` : `Let ${name} and your routines use your AI plans?`),
    body: 'This stays on for your whole account: every AI plan you connect, on all your Macs, scheduled routines included, until you turn it off in Settings › Connections.',
    allow: 'Allow',
    allowed: 'Allowed. Your assistants and routines can use your AI plans now.',
    configured: 'Your account already has an AI plan choice. Change it anytime in Settings › Connections.',
    failed: 'Couldn’t allow your AI plans.'
  },
  settings: {
    title: 'Let assistants use your connected AI plans',
    line: 'Across all your Macs and scheduled routines',
    offLine: 'Off. Your assistants use Atum’s models instead.',
    chatsOnlyLine: 'On for chats. Scheduled routines don’t use them yet.',
    includeRoutines: 'Include routines',
    checking: 'Checking…',
    readFailed: 'Couldn’t check your AI plan settings.',
    writeFailed: 'Couldn’t save that change. Try again.',
    tryAgain: 'Try again',
    saving: 'Saving…',
    paused: plan => `${plan} is paused`,
    resume: 'Resume'
  }
}

const vi: WorkConsentWords = {
  card: {
    title: {
      all: () => 'Cho phép dùng các gói AI của bạn?',
      scheduled: () => 'Cho tác vụ định kỳ dùng gói AI của bạn?',
      plan_paused: plan => `Dùng lại ${plan} cho trợ lý của bạn?`
    },
    body: {
      all: {
        chat: plan => `Một mô hình khác đã trả lời vì ${plan} chưa được cho phép. Cho phép để trợ lý dùng gói AI trên mọi máy Mac cho đến khi bạn tắt.`,
        routine: plan => `Một tác vụ định kỳ đã thử dùng ${plan}. Cho phép để trợ lý và tác vụ định kỳ dùng gói AI trên mọi máy Mac cho đến khi bạn tắt.`
      },
      scheduled: {
        chat: plan => `Các cuộc trò chuyện của bạn đã dùng ${plan}. Cho phép để tác vụ định kỳ cũng dùng được, cho đến khi bạn tắt.`,
        routine: plan => `Một tác vụ định kỳ đã thử dùng ${plan}. Cho phép để tác vụ định kỳ cũng dùng được gói AI của bạn, cho đến khi bạn tắt.`
      },
      plan_paused: {
        chat: plan => `Bạn đã tạm dừng ${plan} nên một mô hình khác đã trả lời. Bật lại chỉ với một lần bấm.`,
        routine: plan => `Bạn đã tạm dừng ${plan} nên tác vụ định kỳ chưa dùng được. Bật lại chỉ với một lần bấm.`
      }
    },
    allow: 'Cho phép và tiếp tục',
    notNow: 'Để sau',
    allowing: 'Đang cho phép…',
    allowed: {
      all: () => 'Đã cho phép. Trợ lý của bạn giờ dùng được các gói AI.',
      scheduled: () => 'Đã cho phép. Tác vụ định kỳ giờ dùng được các gói AI.',
      plan_paused: plan => `Đã bật lại ${plan}.`
    },
    failed: 'Chưa kết nối được với Atum — hãy thử lại.',
    accountOff: 'Các gói AI của bạn đang tắt. Hãy bật trong Cài đặt › Kết nối trước.',
    tryAgain: 'Thử lại'
  },
  fallback: {
    allow: 'Cho phép',
    allowHelp: 'Cho trợ lý dùng các gói AI trên mọi máy Mac của bạn, kể cả tác vụ định kỳ.',
    resume: plan => `Bật lại ${plan}`,
    allowing: 'Đang cho phép…',
    allowed: 'Đã cho phép',
    failed: 'Chưa kết nối được với Atum — hãy thử lại.'
  },
  picker: {
    problem: {
      revoked: () => 'Các gói AI của bạn đang tắt với trợ lý.',
      plan_paused: plan => `${plan} đang tạm dừng với trợ lý của bạn.`,
      unavailable: plan => `Chưa xác nhận được ${plan} đã được cho phép.`
    },
    allowAndUse: model => `Cho phép và dùng ${model}`,
    resumeAndUse: (plan, model) => `Bật lại ${plan} và dùng ${model}`,
    accountHelp: 'Bật các gói AI cho trợ lý trên mọi máy Mac của bạn, kể cả tác vụ định kỳ.',
    resumeHelp: 'Các cài đặt gói AI khác của bạn giữ nguyên.',
    allowing: 'Đang cho phép…',
    allowed: model => `Đã cho phép. Trợ lý của bạn giờ dùng ${model}.`,
    failed: 'Chưa kết nối được với Atum — hãy thử lại.'
  },
  firstRun: {
    title: (plans, name) => (plans ? `Cho ${name} và tác vụ định kỳ dùng ${plans} của bạn?` : `Cho ${name} và tác vụ định kỳ dùng các gói AI của bạn?`),
    body: 'Lựa chọn này áp dụng cho cả tài khoản: mọi gói AI bạn kết nối, trên tất cả máy Mac, kể cả tác vụ định kỳ, cho đến khi bạn tắt trong Cài đặt › Kết nối.',
    allow: 'Cho phép',
    allowed: 'Đã cho phép. Trợ lý và tác vụ định kỳ giờ dùng được gói AI của bạn.',
    configured: 'Tài khoản của bạn đã có lựa chọn về gói AI. Bạn có thể đổi bất cứ lúc nào trong Cài đặt › Kết nối.',
    failed: 'Chưa cho phép được các gói AI của bạn.'
  },
  settings: {
    title: 'Cho trợ lý dùng các gói AI đã kết nối',
    line: 'Trên mọi máy Mac và tác vụ định kỳ của bạn',
    offLine: 'Đang tắt. Trợ lý của bạn dùng mô hình của Atum.',
    chatsOnlyLine: 'Đang bật cho trò chuyện. Tác vụ định kỳ chưa dùng.',
    includeRoutines: 'Bật cho tác vụ định kỳ',
    checking: 'Đang kiểm tra…',
    readFailed: 'Chưa kiểm tra được cài đặt gói AI của bạn.',
    writeFailed: 'Chưa lưu được thay đổi này. Hãy thử lại.',
    tryAgain: 'Thử lại',
    saving: 'Đang lưu…',
    paused: plan => `${plan} đang tạm dừng`,
    resume: 'Bật lại'
  }
}

const ja: WorkConsentWords = {
  card: {
    title: {
      all: () => 'AI プランの利用を許可しますか？',
      scheduled: () => '定期ルーティンでも AI プランを使いますか？',
      plan_paused: plan => `アシスタントで ${plan} をまた使いますか？`
    },
    body: {
      all: {
        chat: plan => `${plan} がまだ許可されていないため、別のモデルが回答しました。許可すると、オフにするまですべての Mac でアシスタントが AI プランを使います。`,
        routine: plan => `定期ルーティンが ${plan} を使おうとしました。許可すると、オフにするまですべての Mac でアシスタントとルーティンが AI プランを使います。`
      },
      scheduled: {
        chat: plan => `チャットではすでに ${plan} を使っています。許可すると、オフにするまで定期ルーティンでも使えます。`,
        routine: plan => `定期ルーティンが ${plan} を使おうとしました。許可すると、オフにするまでルーティンでも AI プランを使えます。`
      },
      plan_paused: {
        chat: plan => `${plan} を一時停止しているため、別のモデルが回答しました。ワンクリックで再開できます。`,
        routine: plan => `${plan} を一時停止しているため、定期ルーティンで使えませんでした。ワンクリックで再開できます。`
      }
    },
    allow: '許可して続ける',
    notNow: 'あとで',
    allowing: '許可しています…',
    allowed: {
      all: () => '許可しました。アシスタントが AI プランを使えるようになりました。',
      scheduled: () => '許可しました。ルーティンが AI プランを使えるようになりました。',
      plan_paused: plan => `${plan} を再開しました。`
    },
    failed: 'Atum に接続できませんでした — もう一度お試しください。',
    accountOff: 'AI プランはオフになっています。先に設定 › 接続でオンにしてください。',
    tryAgain: 'もう一度'
  },
  fallback: {
    allow: '許可',
    allowHelp: 'すべての Mac で、定期ルーティンも含めてアシスタントが AI プランを使えるようになります。',
    resume: plan => `${plan} を再開`,
    allowing: '許可しています…',
    allowed: '許可しました',
    failed: 'Atum に接続できませんでした — もう一度お試しください。'
  },
  picker: {
    problem: {
      revoked: () => 'アシスタントによる AI プランの利用はオフです。',
      plan_paused: plan => `${plan} はアシスタント向けに一時停止中です。`,
      unavailable: plan => `${plan} が許可されているか確認できませんでした。`
    },
    allowAndUse: model => `許可して ${model} を使う`,
    resumeAndUse: (plan, model) => `${plan} を再開して ${model} を使う`,
    accountHelp: 'すべての Mac で、定期ルーティンも含めてアシスタントの AI プラン利用をオンにします。',
    resumeHelp: 'ほかの AI プランの設定はそのままです。',
    allowing: '許可しています…',
    allowed: model => `許可しました。アシスタントは ${model} を使います。`,
    failed: 'Atum に接続できませんでした — もう一度お試しください。'
  },
  firstRun: {
    title: (plans, name) => (plans ? `${name}と定期ルーティンで ${plans} を使いますか？` : `${name}と定期ルーティンで AI プランを使いますか？`),
    body: 'アカウント全体に適用されます。接続したすべての AI プランを、すべての Mac で、定期ルーティンも含めて、設定 › 接続 でオフにするまで使います。',
    allow: '許可',
    allowed: '許可しました。アシスタントとルーティンで AI プランを使えます。',
    configured: 'AI プランの設定はすでにアカウントに保存されています。設定 › 接続 でいつでも変更できます。',
    failed: 'AI プランを許可できませんでした。'
  },
  settings: {
    title: 'アシスタントが接続済みの AI プランを使う',
    line: 'すべての Mac と定期ルーティンで',
    offLine: 'オフ。アシスタントは Atum のモデルを使います。',
    chatsOnlyLine: 'チャットではオン。定期ルーティンではまだ使いません。',
    includeRoutines: 'ルーティンでも使う',
    checking: '確認しています…',
    readFailed: 'AI プランの設定を確認できませんでした。',
    writeFailed: '変更を保存できませんでした。もう一度お試しください。',
    tryAgain: 'もう一度',
    saving: '保存しています…',
    paused: plan => `${plan} は一時停止中`,
    resume: '再開'
  }
}

const zh: WorkConsentWords = {
  card: {
    title: {
      all: () => '允许使用你的 AI 方案吗？',
      scheduled: () => '让定时任务也使用你的 AI 方案吗？',
      plan_paused: plan => `让助理重新使用 ${plan} 吗？`
    },
    body: {
      all: {
        chat: plan => `由于 ${plan} 尚未获得允许，由其他模型回答了。允许后，你所有 Mac 上的助理都会使用你的 AI 方案，直到你关闭。`,
        routine: plan => `一个定时任务尝试使用 ${plan}。允许后，你所有 Mac 上的助理和定时任务都会使用你的 AI 方案，直到你关闭。`
      },
      scheduled: {
        chat: plan => `你的聊天已经在使用 ${plan}。允许后，定时任务也能使用，直到你关闭。`,
        routine: plan => `一个定时任务尝试使用 ${plan}。允许后，定时任务也能使用你的 AI 方案，直到你关闭。`
      },
      plan_paused: {
        chat: plan => `你已暂停 ${plan}，所以由其他模型回答了。点一下即可重新开启。`,
        routine: plan => `你已暂停 ${plan}，所以定时任务无法使用它。点一下即可重新开启。`
      }
    },
    allow: '允许并继续',
    notNow: '以后再说',
    allowing: '正在允许…',
    allowed: {
      all: () => '已允许。你的助理现在可以使用你的 AI 方案。',
      scheduled: () => '已允许。定时任务现在可以使用你的 AI 方案。',
      plan_paused: plan => `已重新开启 ${plan}。`
    },
    failed: '无法连接 Atum — 请重试。',
    accountOff: '你的 AI 方案已关闭。请先在设置 › 连接中开启。',
    tryAgain: '重试'
  },
  fallback: {
    allow: '允许',
    allowHelp: '让你的助理在你所有的 Mac 上使用 AI 方案，包括定时任务。',
    resume: plan => `重新开启 ${plan}`,
    allowing: '正在允许…',
    allowed: '已允许',
    failed: '无法连接 Atum — 请重试。'
  },
  picker: {
    problem: {
      revoked: () => '你的 AI 方案已对助理关闭。',
      plan_paused: plan => `${plan} 已对你的助理暂停。`,
      unavailable: plan => `尚未确认 ${plan} 是否已获允许。`
    },
    allowAndUse: model => `允许并使用 ${model}`,
    resumeAndUse: (plan, model) => `重新开启 ${plan} 并使用 ${model}`,
    accountHelp: '为助理在你所有的 Mac 上开启 AI 方案，包括定时任务。',
    resumeHelp: '你的其他 AI 方案设置保持不变。',
    allowing: '正在允许…',
    allowed: model => `已允许。你的助理现在使用 ${model}。`,
    failed: '无法连接 Atum — 请重试。'
  },
  firstRun: {
    title: (plans, name) => (plans ? `让${name}和定时任务使用你的 ${plans}？` : `让${name}和定时任务使用你的 AI 方案？`),
    body: '此设置适用于整个账户：你连接的所有 AI 方案、所有 Mac，包括定时任务，直到你在 设置 › 连接 中关闭。',
    allow: '允许',
    allowed: '已允许。你的助理和定时任务现在可以使用你的 AI 方案。',
    configured: '你的账户已有 AI 方案设置，可随时在 设置 › 连接 中更改。',
    failed: '无法允许使用你的 AI 方案。'
  },
  settings: {
    title: '让助理使用你已连接的 AI 方案',
    line: '适用于你所有的 Mac 和定时任务',
    offLine: '已关闭。你的助理会改用 Atum 的模型。',
    chatsOnlyLine: '聊天中已开启。定时任务暂未使用。',
    includeRoutines: '包括定时任务',
    checking: '正在检查…',
    readFailed: '无法检查你的 AI 方案设置。',
    writeFailed: '无法保存此更改，请重试。',
    tryAgain: '重试',
    saving: '正在保存…',
    paused: plan => `${plan} 已暂停`,
    resume: '恢复'
  }
}

const zhHant: WorkConsentWords = {
  card: {
    title: {
      all: () => '允許使用你的 AI 方案嗎？',
      scheduled: () => '讓定時任務也使用你的 AI 方案嗎？',
      plan_paused: plan => `讓助理重新使用 ${plan} 嗎？`
    },
    body: {
      all: {
        chat: plan => `由於 ${plan} 尚未獲得允許，由其他模型回答了。允許後，你所有 Mac 上的助理都會使用你的 AI 方案，直到你關閉。`,
        routine: plan => `一個定時任務嘗試使用 ${plan}。允許後，你所有 Mac 上的助理和定時任務都會使用你的 AI 方案，直到你關閉。`
      },
      scheduled: {
        chat: plan => `你的聊天已經在使用 ${plan}。允許後，定時任務也能使用，直到你關閉。`,
        routine: plan => `一個定時任務嘗試使用 ${plan}。允許後，定時任務也能使用你的 AI 方案，直到你關閉。`
      },
      plan_paused: {
        chat: plan => `你已暫停 ${plan}，所以由其他模型回答了。點一下即可重新開啟。`,
        routine: plan => `你已暫停 ${plan}，所以定時任務無法使用它。點一下即可重新開啟。`
      }
    },
    allow: '允許並繼續',
    notNow: '之後再說',
    allowing: '正在允許…',
    allowed: {
      all: () => '已允許。你的助理現在可以使用你的 AI 方案。',
      scheduled: () => '已允許。定時任務現在可以使用你的 AI 方案。',
      plan_paused: plan => `已重新開啟 ${plan}。`
    },
    failed: '無法連線 Atum — 請重試。',
    accountOff: '你的 AI 方案已關閉。請先在設定 › 連線中開啟。',
    tryAgain: '重試'
  },
  fallback: {
    allow: '允許',
    allowHelp: '讓你的助理在你所有的 Mac 上使用 AI 方案，包括定時任務。',
    resume: plan => `重新開啟 ${plan}`,
    allowing: '正在允許…',
    allowed: '已允許',
    failed: '無法連線 Atum — 請重試。'
  },
  picker: {
    problem: {
      revoked: () => '你的 AI 方案已對助理關閉。',
      plan_paused: plan => `${plan} 已對你的助理暫停。`,
      unavailable: plan => `尚未確認 ${plan} 是否已獲允許。`
    },
    allowAndUse: model => `允許並使用 ${model}`,
    resumeAndUse: (plan, model) => `重新開啟 ${plan} 並使用 ${model}`,
    accountHelp: '為助理在你所有的 Mac 上開啟 AI 方案，包括定時任務。',
    resumeHelp: '你的其他 AI 方案設定保持不變。',
    allowing: '正在允許…',
    allowed: model => `已允許。你的助理現在使用 ${model}。`,
    failed: '無法連線 Atum — 請重試。'
  },
  firstRun: {
    title: (plans, name) => (plans ? `讓${name}和定時任務使用你的 ${plans}？` : `讓${name}和定時任務使用你的 AI 方案？`),
    body: '此設定適用於整個帳戶：你連線的所有 AI 方案、所有 Mac，包括定時任務，直到你在 設定 › 連線 中關閉。',
    allow: '允許',
    allowed: '已允許。你的助理和定時任務現在可以使用你的 AI 方案。',
    configured: '你的帳戶已有 AI 方案設定，可隨時在 設定 › 連線 中變更。',
    failed: '無法允許使用你的 AI 方案。'
  },
  settings: {
    title: '讓助理使用你已連線的 AI 方案',
    line: '適用於你所有的 Mac 和定時任務',
    offLine: '已關閉。你的助理會改用 Atum 的模型。',
    chatsOnlyLine: '聊天中已開啟。定時任務暫未使用。',
    includeRoutines: '包括定時任務',
    checking: '正在檢查…',
    readFailed: '無法檢查你的 AI 方案設定。',
    writeFailed: '無法儲存此變更，請重試。',
    tryAgain: '重試',
    saving: '正在儲存…',
    paused: plan => `${plan} 已暫停`,
    resume: '恢復'
  }
}

export const WORK_CONSENT_COPY: Record<Locale, WorkConsentWords> = { en, vi, ja, zh, 'zh-hant': zhHant }

export function workConsentCopy(locale: Locale): WorkConsentWords {
  return WORK_CONSENT_COPY[locale] ?? en
}

export function useWorkConsentCopy(): WorkConsentWords {
  return workConsentCopy(useI18n().locale)
}
