import type { DesktopLocale } from './desktop-locale'

// The iPhone's voice capture words: hold the Action button to record up to 10 minutes, then Atum routes the
// transcript to the Brain Inbox, to Drive, or to one assistant. Settings › Voice capture, the Live Activity, the
// in-app recording overlay, confirmation cards, the receipts the phone posts in the Voice capture chat and the
// queued message's Stop action. Desktop has no capture of its own, so only the phone (and the cloud controller,
// for `notice`) reads these; see docs/mobile-export-wave5a-widgets-capture.md.
//
// Names that stay as they are in every locale: the Voice capture chat (one room name across the owner's
// devices), the Drive folders "Brain › 0. Inbox" and "Voice notes", the spoken filing word "Drive", Jev and
// OpenRouter. The feature and its control have a localized name (Ghi âm nhanh, クイック録音, 快速录音, 快速錄音).
// `agent` is an assistant's display name, never translated. No price, Proton or rate appears here.
export interface MatrixPhoneCaptureCopy {
  settings: {
    title: string
    statusOn: string
    statusSetup: string
    statusWaiting: (count: number) => string
    statusConfirm: (count: number) => string
    /** `agent`: the owner's first assistant, as an example; `null` when the owner has none. */
    intro: (agent: string | null) => string
  }
  setup: {
    mic: { title: string; allow: string; denied: string }
    consent: { title: string; body: string; allow: string }
    room: { title: string; create: string; done: string; unavailable: string }
    button: { title: string; body: string; other: string }
    la: { off: string }
  }
  openSettings: string
  openChat: string
  tryNow: string
  rules: {
    /** `agent`: as `settings.intro`. */
    agent: (agent: string | null) => string
    drive: string
    inbox: string
    queued: string
  }
  /** The in-progress row: "Queued for {agent}" with Stop, then "Sent to {agent}" with "Stop {agent}". */
  status: {
    queued: (agent: string) => string
    sent: (agent: string) => string
    stop: string
    stopAgent: (agent: string) => string
  }
  /** The Stop action on the assistant's queued message notification. */
  notify: { stop: string }
  aliases: { title: string; add: string; footer: string; conflict: string }
  recovered: (count: number) => string
  tooLarge: string
  shareRecording: string
  delete: string
  signedOut: string
  privacy: string
  /** The Voice capture chat, created once per account. */
  room: { name: string; topic: string }
  intent: { title: string }
  control: { name: string }
  /** The recording Live Activity (Lock Screen card and Dynamic Island). */
  la: {
    recording: string
    tapToSend: string
    tapToSendUnlock: string
    stopSend: string
    saving: string
    sent: string
    sentDetail: string
    savedOnPhone: string
    savedOnPhoneDetail: string
    tooShort: string
    micBusy: string
    failed: string
  }
  overlay: { instruction: string; limit: string }
  confirm: {
    banner: (count: number) => string
    send: (agent: string) => string
    inbox: string
    showAll: string
  }
  /** Receipts the phone posts in the Voice capture chat. `title` is the note's title from the transcript. */
  receipt: {
    inbox: (title: string) => string
    inboxHint: (title: string, agent: string) => string
    inboxJevDown: (agent: string) => string
    drive: (month: string, file: string) => string
    command: (agent: string) => string
    untranscribed: string
    agentUnavailable: (agent: string) => string
    confirm: (agent: string) => string
    failed: string
    uncertain: (agent: string) => string
    cancelled: (title: string) => string
    stopped: (agent: string) => string
  }
  /** The assistant's own messages, written by the cloud controller in the capture's locale. */
  notice: {
    queued: (excerpt: string) => string
    cancelled: string
  }
}

const copy: Record<DesktopLocale, MatrixPhoneCaptureCopy> = {
  en: {
    settings: {
      title: 'Voice capture',
      statusOn: 'On',
      statusSetup: 'Set up',
      statusWaiting: count => `${count} waiting to send`,
      statusConfirm: count => (count === 1 ? '1 needs your OK' : `${count} need your OK`),
      intro: agent =>
        agent === null
          ? 'Hold the Action button to record up to 10 minutes. Hold it again, or tap the screen, to send. Ideas go to your Brain Inbox, “Drive, …” saves to Drive, and starting with an assistant’s name asks that assistant.'
          : `Hold the Action button to record up to 10 minutes. Hold it again, or tap the screen, to send. Ideas go to your Brain Inbox, “Drive, …” saves to Drive, and “${agent}, …” asks that assistant.`
    },
    setup: {
      mic: {
        title: 'Allow the microphone',
        allow: 'Allow',
        denied: 'Microphone access is off for Atum. Turn it on in Settings › Atum.'
      },
      consent: {
        title: 'Let Atum route your recordings',
        body: 'Atum transcribes each recording on Atum’s servers. Jev, Atum’s router run through OpenRouter, reads the transcript to decide where it goes. The recording itself stays in your encrypted Voice capture chat.',
        allow: 'Allow'
      },
      room: {
        title: 'Create your Voice capture chat',
        create: 'Turn on',
        done: 'Your recordings and their results appear in this chat.',
        unavailable: 'Not available yet'
      },
      button: {
        title: 'Put it on the Action button',
        body: 'Open the Settings app › Action Button. Swipe to Controls, tap Choose a Control, then pick Atum › Voice capture.',
        other: 'No Action button? Add Voice capture to Control Center or the Lock Screen.'
      },
      la: {
        off: 'Live Activities are off for Atum, so recording can’t start from the Action button. Turn them on in Settings › Atum › Live Activities.'
      }
    },
    openSettings: 'Open Settings',
    openChat: 'Open Voice capture chat',
    tryNow: 'Try now',
    rules: {
      agent: agent =>
        agent === null
          ? 'Start with an assistant’s name to give them a task. They reply in their chat.'
          : `Start with an assistant’s name, like “${agent}, …”, to give them a task. They reply in their chat.`,
      drive: 'Start with “Drive,” to save the transcript to Drive › Voice notes.',
      inbox: 'Anything else becomes a note in Brain › 0. Inbox.',
      queued: 'Tasks wait 10 seconds before they start, so you can stop them.'
    },
    status: {
      queued: agent => `Queued for ${agent}`,
      sent: agent => `Sent to ${agent}`,
      stop: 'Stop',
      stopAgent: agent => `Stop ${agent}`
    },
    notify: { stop: 'Stop' },
    aliases: {
      title: 'Spoken names',
      add: 'Add a name',
      footer: 'Atum acts without asking only when a recording starts with an assistant’s exact name or one of these names.',
      conflict: 'Another assistant already uses this name.'
    },
    recovered: count =>
      count === 1 ? '1 recording recovered after Atum closed' : `${count} recordings recovered after Atum closed`,
    tooLarge: 'Too large to send',
    shareRecording: 'Share recording',
    delete: 'Delete',
    signedOut: 'Sign in to use voice capture.',
    privacy:
      'Recordings are end-to-end encrypted in your Voice capture chat. To route one, your iPhone shares that recording’s key with Atum’s servers for that recording only, and the key is deleted once it’s filed. Turning sharing off later can’t undo a transcript or note that already exists. Notes keep the text; the audio isn’t copied to Drive.',
    room: { name: 'Voice capture', topic: 'Your voice notes from the Action button.' },
    intent: { title: 'Voice capture' },
    control: { name: 'Voice capture' },
    la: {
      recording: 'Recording',
      tapToSend: 'Tap to stop and send',
      tapToSendUnlock: 'Tap and unlock to stop and send',
      stopSend: 'Stop and send',
      saving: 'Saving…',
      sent: 'Sent',
      sentDetail: 'Results appear in Voice capture',
      savedOnPhone: 'Saved on iPhone',
      savedOnPhoneDetail: 'Sends when you’re online',
      tooShort: 'Too short — nothing sent',
      micBusy: 'Microphone is busy',
      failed: 'Couldn’t save that recording'
    },
    overlay: { instruction: 'Tap anywhere to stop and send', limit: 'Recording · max 10:00' },
    confirm: {
      banner: count =>
        count === 1 ? '1 voice request needs your OK' : `${count} voice requests need your OK`,
      send: agent => `Send to ${agent}`,
      inbox: 'Save to Inbox',
      showAll: 'Show all'
    },
    receipt: {
      inbox: title => `Saved to Inbox · ${title}`,
      inboxHint: (title, agent) =>
        `Saved to Inbox · ${title}. This sounds like a job for ${agent}; you can send it from Voice capture.`,
      inboxJevDown: agent =>
        `Saved to Inbox. Couldn’t check it was for ${agent}; you can send it from Voice capture.`,
      drive: (month, file) => `Saved to Drive · Voice notes/${month}/${file}`,
      command: agent => `Sent to ${agent}. They’ll reply in their chat.`,
      untranscribed: 'Couldn’t transcribe this one. A note is in Inbox, and the recording stays here.',
      agentUnavailable: agent => `${agent} isn’t available, so this was saved to Inbox.`,
      confirm: agent => `Waiting for your OK to send to ${agent}.`,
      failed: 'Couldn’t file this recording. It’s still here.',
      uncertain: agent => `${agent} may have started this before it stopped. Check their chat.`,
      cancelled: title => `Cancelled. Saved to Inbox · ${title}`,
      stopped: agent => `Stopped ${agent}.`
    },
    notice: {
      queued: excerpt => `🎙 Queued: “${excerpt}” · Starts in 10 s`,
      cancelled: 'Cancelled · saved to Inbox'
    }
  },
  vi: {
    settings: {
      title: 'Ghi âm nhanh',
      statusOn: 'Đang bật',
      statusSetup: 'Thiết lập',
      statusWaiting: count => `${count} đang chờ gửi`,
      statusConfirm: count => `${count} cần bạn xác nhận`,
      intro: agent =>
        agent === null
          ? 'Nhấn giữ nút Tác vụ để ghi âm tối đa 10 phút. Nhấn giữ lần nữa hoặc chạm màn hình để gửi. Ý tưởng vào Inbox trong Brain, “Drive, …” lưu vào Drive, còn bắt đầu bằng tên một trợ lý sẽ giao việc cho trợ lý đó.'
          : `Nhấn giữ nút Tác vụ để ghi âm tối đa 10 phút. Nhấn giữ lần nữa hoặc chạm màn hình để gửi. Ý tưởng vào Inbox trong Brain, “Drive, …” lưu vào Drive, còn “${agent}, …” giao việc cho trợ lý đó.`
    },
    setup: {
      mic: {
        title: 'Cho phép micrô',
        allow: 'Cho phép',
        denied: 'Atum chưa được dùng micrô. Hãy bật trong Cài đặt › Atum.'
      },
      consent: {
        title: 'Cho phép Atum định tuyến bản ghi',
        body: 'Atum chuyển giọng nói thành chữ trên máy chủ của Atum. Jev, bộ định tuyến của Atum chạy qua OpenRouter, đọc văn bản để quyết định nơi lưu. Bản ghi âm vẫn nằm trong cuộc trò chuyện Voice capture được mã hóa của bạn.',
        allow: 'Cho phép'
      },
      room: {
        title: 'Tạo cuộc trò chuyện Voice capture',
        create: 'Bật',
        done: 'Bản ghi và kết quả sẽ hiện trong cuộc trò chuyện này.',
        unavailable: 'Chưa khả dụng'
      },
      button: {
        title: 'Gán vào nút Tác vụ',
        body: 'Mở ứng dụng Cài đặt › Nút Tác vụ. Vuốt đến Điều khiển, chạm Chọn điều khiển, rồi chọn Atum › Ghi âm nhanh.',
        other: 'Không có nút Tác vụ? Hãy thêm Ghi âm nhanh vào Trung tâm điều khiển hoặc Màn hình khóa.'
      },
      la: {
        off: 'Hoạt động trực tiếp của Atum đang tắt nên không thể ghi âm từ nút Tác vụ. Hãy bật trong Cài đặt › Atum › Hoạt động trực tiếp.'
      }
    },
    openSettings: 'Mở Cài đặt',
    openChat: 'Mở cuộc trò chuyện Voice capture',
    tryNow: 'Thử lại',
    rules: {
      agent: agent =>
        agent === null
          ? 'Bắt đầu bằng tên trợ lý để giao việc. Trợ lý sẽ trả lời trong cuộc trò chuyện riêng.'
          : `Bắt đầu bằng tên trợ lý, như “${agent}, …”, để giao việc. Trợ lý sẽ trả lời trong cuộc trò chuyện riêng.`,
      drive: 'Bắt đầu bằng “Drive,” để lưu văn bản vào Drive › Voice notes.',
      inbox: 'Mọi thứ khác thành ghi chú trong Brain › 0. Inbox.',
      queued: 'Việc được giao sẽ chờ 10 giây trước khi bắt đầu để bạn có thể dừng lại.'
    },
    status: {
      queued: agent => `Đang chờ gửi cho ${agent}`,
      sent: agent => `Đã gửi cho ${agent}`,
      stop: 'Dừng',
      stopAgent: agent => `Dừng ${agent}`
    },
    notify: { stop: 'Dừng' },
    aliases: {
      title: 'Tên gọi khi nói',
      add: 'Thêm tên',
      footer: 'Atum chỉ tự thực hiện khi bản ghi bắt đầu bằng đúng tên trợ lý hoặc một trong các tên này.',
      conflict: 'Trợ lý khác đã dùng tên này.'
    },
    recovered: count => `Đã khôi phục ${count} bản ghi sau khi Atum bị đóng`,
    tooLarge: 'Quá lớn để gửi',
    shareRecording: 'Chia sẻ bản ghi',
    delete: 'Xóa',
    signedOut: 'Đăng nhập để dùng ghi âm nhanh.',
    privacy:
      'Bản ghi được mã hóa đầu-cuối trong cuộc trò chuyện Voice capture. Để định tuyến, iPhone chia sẻ khóa của riêng bản ghi đó với máy chủ Atum, và khóa bị xóa sau khi lưu xong. Tắt chia sẻ sau đó không xóa được văn bản hay ghi chú đã tạo. Ghi chú chỉ giữ phần chữ; bản ghi âm không được sao chép vào Drive.',
    room: { name: 'Voice capture', topic: 'Ghi âm từ nút Tác vụ của bạn.' },
    intent: { title: 'Ghi âm nhanh' },
    control: { name: 'Ghi âm nhanh' },
    la: {
      recording: 'Đang ghi âm',
      tapToSend: 'Chạm để dừng và gửi',
      tapToSendUnlock: 'Chạm và mở khóa để dừng và gửi',
      stopSend: 'Dừng và gửi',
      saving: 'Đang lưu…',
      sent: 'Đã gửi',
      sentDetail: 'Kết quả hiện trong Voice capture',
      savedOnPhone: 'Đã lưu trên iPhone',
      savedOnPhoneDetail: 'Sẽ gửi khi có mạng',
      tooShort: 'Quá ngắn — chưa gửi gì',
      micBusy: 'Micrô đang được dùng',
      failed: 'Không lưu được bản ghi'
    },
    overlay: { instruction: 'Chạm vào bất kỳ đâu để dừng và gửi', limit: 'Đang ghi âm · tối đa 10:00' },
    confirm: {
      banner: count => `${count} yêu cầu bằng giọng nói cần bạn xác nhận`,
      send: agent => `Gửi cho ${agent}`,
      inbox: 'Lưu vào Inbox',
      showAll: 'Xem tất cả'
    },
    receipt: {
      inbox: title => `Đã lưu vào Inbox · ${title}`,
      inboxHint: (title, agent) =>
        `Đã lưu vào Inbox · ${title}. Có vẻ đây là việc cho ${agent}; bạn có thể gửi từ Voice capture.`,
      inboxJevDown: agent =>
        `Đã lưu vào Inbox. Chưa xác định được đây là việc cho ${agent}; bạn có thể gửi từ Voice capture.`,
      drive: (month, file) => `Đã lưu vào Drive · Voice notes/${month}/${file}`,
      command: agent => `Đã gửi cho ${agent}. Trợ lý sẽ trả lời trong cuộc trò chuyện riêng.`,
      untranscribed: 'Không chuyển được thành chữ. Đã có ghi chú trong Inbox, bản ghi vẫn ở đây.',
      agentUnavailable: agent => `${agent} hiện không khả dụng nên đã lưu vào Inbox.`,
      confirm: agent => `Đang chờ bạn xác nhận để gửi cho ${agent}.`,
      failed: 'Không lưu được bản ghi này. Bản ghi vẫn ở đây.',
      uncertain: agent =>
        `${agent} có thể đã bắt đầu việc này trước khi dừng. Hãy xem cuộc trò chuyện của trợ lý.`,
      cancelled: title => `Đã hủy. Đã lưu vào Inbox · ${title}`,
      stopped: agent => `Đã dừng ${agent}.`
    },
    notice: {
      queued: excerpt => `🎙 Đang chờ: “${excerpt}” · Bắt đầu sau 10 giây`,
      cancelled: 'Đã hủy · đã lưu vào Inbox'
    }
  },
  ja: {
    settings: {
      title: 'クイック録音',
      statusOn: 'オン',
      statusSetup: '未設定',
      statusWaiting: count => `送信待ち ${count} 件`,
      statusConfirm: count => `確認待ち ${count} 件`,
      intro: agent =>
        agent === null
          ? 'アクションボタンを長押しすると、最長10分まで録音できます。もう一度長押しするか、画面をタップすると送信します。アイデアはBrainのInboxへ、「Drive、…」はDriveに保存、アシスタントの名前から話し始めるとそのアシスタントに依頼します。'
          : `アクションボタンを長押しすると、最長10分まで録音できます。もう一度長押しするか、画面をタップすると送信します。アイデアはBrainのInboxへ、「Drive、…」はDriveに保存、「${agent}、…」はそのアシスタントに依頼します。`
    },
    setup: {
      mic: {
        title: 'マイクを許可',
        allow: '許可',
        denied: 'Atumのマイクへのアクセスがオフです。設定 › Atum でオンにしてください。'
      },
      consent: {
        title: '録音の振り分けをAtumに許可',
        body: 'Atumは各録音をAtumのサーバーで文字起こしします。OpenRouter経由で動くAtumの振り分け役Jevが、文字起こしを読んで保存先を決めます。録音そのものは、暗号化されたVoice captureチャットに残ります。',
        allow: '許可'
      },
      room: {
        title: 'Voice captureチャットを作成',
        create: 'オンにする',
        done: '録音とその結果はこのチャットに表示されます。',
        unavailable: 'まだ利用できません'
      },
      button: {
        title: 'アクションボタンに割り当てる',
        body: '設定アプリ › アクションボタン を開きます。「コントロール」までスワイプし、「コントロールを選択」をタップして、Atum › クイック録音 を選びます。',
        other: 'アクションボタンがない場合は、クイック録音をコントロールセンターかロック画面に追加してください。'
      },
      la: {
        off: 'Atumのライブアクティビティがオフのため、アクションボタンから録音を始められません。設定 › Atum › ライブアクティビティ でオンにしてください。'
      }
    },
    openSettings: '設定を開く',
    openChat: 'Voice captureチャットを開く',
    tryNow: '今すぐ試す',
    rules: {
      agent: agent =>
        agent === null
          ? 'アシスタントの名前から話し始めると、作業を依頼できます。返信はそのアシスタントのチャットに届きます。'
          : `「${agent}、…」のようにアシスタントの名前から話し始めると、作業を依頼できます。返信はそのアシスタントのチャットに届きます。`,
      drive: '「Drive、」から話し始めると、文字起こしをDrive › Voice notesに保存します。',
      inbox: 'それ以外はBrain › 0. Inboxのメモになります。',
      queued: '依頼は始まるまで10秒待つので、その間に止められます。'
    },
    status: {
      queued: agent => `${agent}への依頼を待機中`,
      sent: agent => `${agent}に送信しました`,
      stop: '停止',
      stopAgent: agent => `${agent}を停止`
    },
    notify: { stop: '停止' },
    aliases: {
      title: '呼び名',
      add: '名前を追加',
      footer: '録音がアシスタントの正確な名前か、ここにある名前で始まるときだけ、Atumは確認なしで実行します。',
      conflict: 'この名前は別のアシスタントが使っています。'
    },
    recovered: count => `Atumが終了したあと、録音を ${count} 件復元しました`,
    tooLarge: '大きすぎて送信できません',
    shareRecording: '録音を共有',
    delete: '削除',
    signedOut: 'クイック録音を使うにはログインしてください。',
    privacy:
      '録音はVoice captureチャットでエンドツーエンド暗号化されています。振り分けのため、iPhoneはその録音の鍵だけをAtumのサーバーと共有し、保存が終わると鍵は削除されます。あとから共有をオフにしても、作成済みの文字起こしやメモは消えません。メモに残るのは文字だけで、音声はDriveにコピーされません。',
    room: { name: 'Voice capture', topic: 'アクションボタンからの録音。' },
    intent: { title: 'クイック録音' },
    control: { name: 'クイック録音' },
    la: {
      recording: '録音中',
      tapToSend: 'タップで停止して送信',
      tapToSendUnlock: 'タップしてロックを解除すると停止して送信',
      stopSend: '停止して送信',
      saving: '保存中…',
      sent: '送信済み',
      sentDetail: '結果はVoice captureに表示されます',
      savedOnPhone: 'iPhoneに保存しました',
      savedOnPhoneDetail: 'オンラインになると送信します',
      tooShort: '短すぎるため送信していません',
      micBusy: 'マイクは使用中です',
      failed: '録音を保存できませんでした'
    },
    overlay: { instruction: 'どこかをタップすると停止して送信', limit: '録音中 · 最大 10:00' },
    confirm: {
      banner: count => `音声での依頼 ${count} 件が確認待ちです`,
      send: agent => `${agent}に送信`,
      inbox: 'Inboxに保存',
      showAll: 'すべて表示'
    },
    receipt: {
      inbox: title => `Inboxに保存しました · ${title}`,
      inboxHint: (title, agent) =>
        `Inboxに保存しました · ${title}。${agent}への依頼のようです。Voice captureから送信できます。`,
      inboxJevDown: agent =>
        `Inboxに保存しました。${agent}への依頼か確認できませんでした。Voice captureから送信できます。`,
      drive: (month, file) => `Driveに保存しました · Voice notes/${month}/${file}`,
      command: agent => `${agent}に送信しました。返信はそのアシスタントのチャットに届きます。`,
      untranscribed: '文字起こしできませんでした。Inboxにメモがあり、録音はここに残っています。',
      agentUnavailable: agent => `${agent}は利用できないため、Inboxに保存しました。`,
      confirm: agent => `${agent}に送信してよいか、確認を待っています。`,
      failed: 'この録音を保存できませんでした。録音はここに残っています。',
      uncertain: agent => `${agent}は停止する前にこの作業を始めた可能性があります。チャットを確認してください。`,
      cancelled: title => `キャンセルしました。Inboxに保存しました · ${title}`,
      stopped: agent => `${agent}を停止しました。`
    },
    notice: {
      queued: excerpt => `🎙 待機中：「${excerpt}」· 10秒後に開始`,
      cancelled: 'キャンセルしました · Inboxに保存しました'
    }
  },
  zh: {
    settings: {
      title: '快速录音',
      statusOn: '已开启',
      statusSetup: '待设置',
      statusWaiting: count => `${count} 条待发送`,
      statusConfirm: count => `${count} 条待你确认`,
      intro: agent =>
        agent === null
          ? '按住操作按钮即可录音，最长 10 分钟。再次按住或轻点屏幕即可发送。想法会进入 Brain 的 Inbox，“Drive，…”会保存到 Drive，以助手名字开头则会交给该助手处理。'
          : `按住操作按钮即可录音，最长 10 分钟。再次按住或轻点屏幕即可发送。想法会进入 Brain 的 Inbox，“Drive，…”会保存到 Drive，“${agent}，…”会交给该助手处理。`
    },
    setup: {
      mic: {
        title: '允许使用麦克风',
        allow: '允许',
        denied: 'Atum 的麦克风权限已关闭。请在“设置 › Atum”中开启。'
      },
      consent: {
        title: '允许 Atum 分发你的录音',
        body: 'Atum 会在 Atum 的服务器上将每条录音转成文字。Atum 的路由服务 Jev 通过 OpenRouter 运行，会读取文字稿来决定保存位置。录音本身仍保留在你已加密的 Voice capture 聊天中。',
        allow: '允许'
      },
      room: {
        title: '创建 Voice capture 聊天',
        create: '开启',
        done: '录音及其结果会显示在这个聊天中。',
        unavailable: '暂不可用'
      },
      button: {
        title: '设为操作按钮',
        body: '打开“设置”App › 操作按钮。滑动到“控制”，轻点“选择控制”，然后选择 Atum › 快速录音。',
        other: '没有操作按钮？可以将快速录音添加到控制中心或锁定屏幕。'
      },
      la: {
        off: 'Atum 的实时活动已关闭，因此无法通过操作按钮开始录音。请在“设置 › Atum › 实时活动”中开启。'
      }
    },
    openSettings: '打开设置',
    openChat: '打开 Voice capture 聊天',
    tryNow: '立即重试',
    rules: {
      agent: agent =>
        agent === null
          ? '以助手名字开头即可交代任务。助手会在自己的聊天中回复。'
          : `以助手名字开头，例如“${agent}，…”，即可交代任务。助手会在自己的聊天中回复。`,
      drive: '以“Drive，”开头，会将文字稿保存到 Drive › Voice notes。',
      inbox: '其他内容都会成为 Brain › 0. Inbox 中的笔记。',
      queued: '任务开始前会等待 10 秒，方便你随时停止。'
    },
    status: {
      queued: agent => `等待发送给 ${agent}`,
      sent: agent => `已发送给 ${agent}`,
      stop: '停止',
      stopAgent: agent => `停止 ${agent}`
    },
    notify: { stop: '停止' },
    aliases: {
      title: '称呼',
      add: '添加名字',
      footer: '只有当录音以助手的准确名字或这里的名字开头时，Atum 才会直接执行，不再询问。',
      conflict: '其他助手已在使用这个名字。'
    },
    recovered: count => `Atum 关闭后已恢复 ${count} 条录音`,
    tooLarge: '文件太大，无法发送',
    shareRecording: '分享录音',
    delete: '删除',
    signedOut: '登录后即可使用快速录音。',
    privacy:
      '录音在你的 Voice capture 聊天中端到端加密。为分发录音，iPhone 只会将这一条录音的密钥分享给 Atum 的服务器，归档完成后密钥即被删除。之后关闭分享，也无法撤销已生成的文字稿或笔记。笔记只保留文字，音频不会复制到 Drive。',
    room: { name: 'Voice capture', topic: '来自操作按钮的录音。' },
    intent: { title: '快速录音' },
    control: { name: '快速录音' },
    la: {
      recording: '正在录音',
      tapToSend: '轻点即可停止并发送',
      tapToSendUnlock: '轻点并解锁即可停止并发送',
      stopSend: '停止并发送',
      saving: '正在保存…',
      sent: '已发送',
      sentDetail: '结果会显示在 Voice capture 中',
      savedOnPhone: '已存储在 iPhone 上',
      savedOnPhoneDetail: '联网后会发送',
      tooShort: '太短，未发送',
      micBusy: '麦克风正在使用中',
      failed: '无法保存这条录音'
    },
    overlay: { instruction: '轻点任意位置即可停止并发送', limit: '正在录音 · 最长 10:00' },
    confirm: {
      banner: count => `${count} 条语音请求待你确认`,
      send: agent => `发送给 ${agent}`,
      inbox: '保存到 Inbox',
      showAll: '显示全部'
    },
    receipt: {
      inbox: title => `已保存到 Inbox · ${title}`,
      inboxHint: (title, agent) =>
        `已保存到 Inbox · ${title}。这似乎是交给 ${agent} 的任务，你可以在 Voice capture 中发送。`,
      inboxJevDown: agent => `已保存到 Inbox。无法确认这是否是给 ${agent} 的任务，你可以在 Voice capture 中发送。`,
      drive: (month, file) => `已保存到 Drive · Voice notes/${month}/${file}`,
      command: agent => `已发送给 ${agent}。助手会在自己的聊天中回复。`,
      untranscribed: '这条录音无法转成文字。Inbox 中已有一条笔记，录音仍保留在这里。',
      agentUnavailable: agent => `${agent} 目前不可用，已保存到 Inbox。`,
      confirm: agent => `正在等待你确认是否发送给 ${agent}。`,
      failed: '无法归档这条录音，录音仍保留在这里。',
      uncertain: agent => `${agent} 可能在停止前已开始处理。请查看该助手的聊天。`,
      cancelled: title => `已取消。已保存到 Inbox · ${title}`,
      stopped: agent => `已停止 ${agent}。`
    },
    notice: {
      queued: excerpt => `🎙 已排队：“${excerpt}” · 10 秒后开始`,
      cancelled: '已取消 · 已保存到 Inbox'
    }
  },
  'zh-hant': {
    settings: {
      title: '快速錄音',
      statusOn: '已開啟',
      statusSetup: '待設定',
      statusWaiting: count => `${count} 則待傳送`,
      statusConfirm: count => `${count} 則待你確認`,
      intro: agent =>
        agent === null
          ? '按住動作按鈕即可錄音，最長 10 分鐘。再次按住或輕點螢幕即可傳送。想法會進入 Brain 的 Inbox，「Drive，…」會儲存到 Drive，以助理名字開頭則會交給該助理處理。'
          : `按住動作按鈕即可錄音，最長 10 分鐘。再次按住或輕點螢幕即可傳送。想法會進入 Brain 的 Inbox，「Drive，…」會儲存到 Drive，「${agent}，…」會交給該助理處理。`
    },
    setup: {
      mic: {
        title: '允許使用麥克風',
        allow: '允許',
        denied: 'Atum 的麥克風權限已關閉。請在「設定 › Atum」中開啟。'
      },
      consent: {
        title: '允許 Atum 分派你的錄音',
        body: 'Atum 會在 Atum 的伺服器上將每則錄音轉成文字。Atum 的路由服務 Jev 透過 OpenRouter 執行，會讀取逐字稿來決定儲存位置。錄音本身仍保留在你已加密的 Voice capture 聊天中。',
        allow: '允許'
      },
      room: {
        title: '建立 Voice capture 聊天',
        create: '開啟',
        done: '錄音及其結果會顯示在這個聊天中。',
        unavailable: '暫時無法使用'
      },
      button: {
        title: '設為動作按鈕',
        body: '打開「設定」App › 動作按鈕。滑動到「控制項目」，點一下「選擇控制項目」，然後選擇 Atum › 快速錄音。',
        other: '沒有動作按鈕？可以將快速錄音加入控制中心或鎖定畫面。'
      },
      la: {
        off: 'Atum 的即時動態已關閉，因此無法透過動作按鈕開始錄音。請在「設定 › Atum › 即時動態」中開啟。'
      }
    },
    openSettings: '開啟設定',
    openChat: '開啟 Voice capture 聊天',
    tryNow: '立即重試',
    rules: {
      agent: agent =>
        agent === null
          ? '以助理名字開頭即可交辦任務。助理會在自己的聊天中回覆。'
          : `以助理名字開頭，例如「${agent}，…」，即可交辦任務。助理會在自己的聊天中回覆。`,
      drive: '以「Drive，」開頭，會將逐字稿儲存到 Drive › Voice notes。',
      inbox: '其他內容都會成為 Brain › 0. Inbox 中的筆記。',
      queued: '任務開始前會等待 10 秒，方便你隨時停止。'
    },
    status: {
      queued: agent => `等待傳送給 ${agent}`,
      sent: agent => `已傳送給 ${agent}`,
      stop: '停止',
      stopAgent: agent => `停止 ${agent}`
    },
    notify: { stop: '停止' },
    aliases: {
      title: '稱呼',
      add: '新增名字',
      footer: '只有當錄音以助理的正確名字或這裡的名字開頭時，Atum 才會直接執行，不再詢問。',
      conflict: '其他助理已在使用這個名字。'
    },
    recovered: count => `Atum 關閉後已復原 ${count} 則錄音`,
    tooLarge: '檔案太大，無法傳送',
    shareRecording: '分享錄音',
    delete: '刪除',
    signedOut: '登入後即可使用快速錄音。',
    privacy:
      '錄音在你的 Voice capture 聊天中端對端加密。為了分派錄音，iPhone 只會將這則錄音的金鑰分享給 Atum 的伺服器，歸檔完成後金鑰即被刪除。之後關閉分享，也無法撤銷已產生的逐字稿或筆記。筆記只保留文字，音訊不會複製到 Drive。',
    room: { name: 'Voice capture', topic: '來自動作按鈕的錄音。' },
    intent: { title: '快速錄音' },
    control: { name: '快速錄音' },
    la: {
      recording: '正在錄音',
      tapToSend: '輕點即可停止並傳送',
      tapToSendUnlock: '輕點並解鎖即可停止並傳送',
      stopSend: '停止並傳送',
      saving: '正在儲存…',
      sent: '已傳送',
      sentDetail: '結果會顯示在 Voice capture 中',
      savedOnPhone: '已儲存在 iPhone 上',
      savedOnPhoneDetail: '連上網路後會傳送',
      tooShort: '太短，未傳送',
      micBusy: '麥克風正在使用中',
      failed: '無法儲存這則錄音'
    },
    overlay: { instruction: '輕點任意位置即可停止並傳送', limit: '正在錄音 · 最長 10:00' },
    confirm: {
      banner: count => `${count} 則語音請求待你確認`,
      send: agent => `傳送給 ${agent}`,
      inbox: '儲存到 Inbox',
      showAll: '顯示全部'
    },
    receipt: {
      inbox: title => `已儲存到 Inbox · ${title}`,
      inboxHint: (title, agent) =>
        `已儲存到 Inbox · ${title}。這似乎是交給 ${agent} 的任務，你可以在 Voice capture 中傳送。`,
      inboxJevDown: agent => `已儲存到 Inbox。無法確認這是否是給 ${agent} 的任務，你可以在 Voice capture 中傳送。`,
      drive: (month, file) => `已儲存到 Drive · Voice notes/${month}/${file}`,
      command: agent => `已傳送給 ${agent}。助理會在自己的聊天中回覆。`,
      untranscribed: '這則錄音無法轉成文字。Inbox 中已有一則筆記，錄音仍保留在這裡。',
      agentUnavailable: agent => `${agent} 目前無法使用，已儲存到 Inbox。`,
      confirm: agent => `正在等待你確認是否傳送給 ${agent}。`,
      failed: '無法歸檔這則錄音，錄音仍保留在這裡。',
      uncertain: agent => `${agent} 可能在停止前已開始處理。請查看該助理的聊天。`,
      cancelled: title => `已取消。已儲存到 Inbox · ${title}`,
      stopped: agent => `已停止 ${agent}。`
    },
    notice: {
      queued: excerpt => `🎙 已排入：「${excerpt}」· 10 秒後開始`,
      cancelled: '已取消 · 已儲存到 Inbox'
    }
  }
}

export const matrixPhoneCaptureCopy = (locale: string): MatrixPhoneCaptureCopy =>
  copy[locale as DesktopLocale] ?? copy.vi
