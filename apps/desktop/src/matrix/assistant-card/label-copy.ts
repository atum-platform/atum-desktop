import { type Locale, useI18n } from '@/i18n'

import type { AssistantNameProblem } from '../../../shared/matrix-assistant-name'

type RefusedKind = 'hidden' | 'mark' | 'emoji' | 'letter' | 'symbol'

function refusedKind(char?: string): RefusedKind {
  if (!char) {
    return 'hidden'
  }

  if (char.startsWith('\u25CC')) {
    return 'mark'
  }

  if (/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3]/u.test(char)) {
    return 'emoji'
  }

  return /^[\p{L}\p{N}]/u.test(char) ? 'letter' : 'symbol'
}

/**
 * Eager micro-copy subset of `assistant-card/copy.ts` for roster context menus, chat header,
 * and agent name validation. `assistant-card/copy.ts` remains untouched for mobile export parity.
 */
export interface AssistantCardLabelCopy {
  menuEdit: string
  menuRename: string
  menuInfo: string
  sheetLabel(name: string): string
  nameField: string
  nameHelper: string
  problems: Record<AssistantNameProblem, (name: string, char?: string) => string>
}

export const ASSISTANT_CARD_LABEL_COPY: Record<Locale, AssistantCardLabelCopy> = {
  en: {
    menuEdit: 'Edit assistant…',
    menuRename: 'Rename…',
    menuInfo: 'Info',
    sheetLabel: name => `${name} info`,
    nameField: 'Display name',
    nameHelper: 'The name people see in chats.',
    problems: {
      empty: () => 'Give it a name.',
      tooLong: () => 'Names can be up to 40 characters.',
      invalidChars: (_, char) =>
        ({
          hidden: 'This name has a hidden character, or one that can’t be used. Type it again.',
          mark: `The accent “${char}” isn’t on a letter. Type it again.`,
          emoji: `“${char}” spells a letter or a number, so it can’t be in a name.`,
          letter: `“${char}” is from another alphabet. Names use Latin or Vietnamese letters, Chinese, Japanese, Korean, numbers, emoji and ' - . & ,`,
          symbol: `Names can’t use “${char}”. Use letters, numbers, emoji and ' - . & ,`
        })[refusedKind(char)],
      mixedScripts: () => 'A name can’t mix Japanese kana with Korean Hangul.',
      noLetters: () => 'A name needs at least one letter or number.',
      checkMark: () => 'A name can’t include a check mark.',
      reserved: () => 'This name belongs to an Atum assistant.',
      duplicate: name => `You already have an assistant named ${name}.`
    }
  },
  vi: {
    menuEdit: 'Chỉnh sửa trợ lý…',
    menuRename: 'Đổi tên…',
    menuInfo: 'Thông tin',
    sheetLabel: name => `Thông tin ${name}`,
    nameField: 'Tên hiển thị',
    nameHelper: 'Tên mọi người thấy trong cuộc trò chuyện.',
    problems: {
      empty: () => 'Hãy đặt một cái tên.',
      tooLong: () => 'Tên dài tối đa 40 ký tự.',
      invalidChars: (_, char) =>
        ({
          hidden: 'Tên có ký tự ẩn hoặc không dùng được. Hãy gõ lại.',
          mark: `Dấu “${char}” không nằm trên chữ nào. Hãy gõ lại.`,
          emoji: `“${char}” là chữ hoặc số trong khung, nên không dùng được trong tên.`,
          letter: `“${char}” thuộc bảng chữ khác. Tên dùng chữ Latinh hoặc tiếng Việt, chữ Trung, Nhật, Hàn, chữ số, emoji và ' - . & ,`,
          symbol: `Tên không dùng được “${char}”. Hãy dùng chữ cái, chữ số, emoji và ' - . & ,`
        })[refusedKind(char)],
      mixedScripts: () => 'Tên không thể vừa có chữ kana Nhật vừa có chữ Hàn.',
      noLetters: () => 'Tên cần có ít nhất một chữ cái hoặc chữ số.',
      checkMark: () => 'Tên không được có dấu tích.',
      reserved: () => 'Tên này dành cho trợ lý của Atum.',
      duplicate: name => `Bạn đã có trợ lý tên ${name}.`
    }
  },
  ja: {
    menuEdit: 'アシスタントを編集…',
    menuRename: '名前を変更…',
    menuInfo: '情報',
    sheetLabel: name => `${name}の情報`,
    nameField: '表示名',
    nameHelper: '会話でみんなに表示される名前です。',
    problems: {
      empty: () => '名前を付けてください。',
      tooLong: () => '名前は40文字までです。',
      invalidChars: (_, char) =>
        ({
          hidden: '名前に見えない文字か、使えない文字が含まれています。入力し直してください。',
          mark: `「${char}」の記号が文字に付いていません。入力し直してください。`,
          emoji: `「${char}」は文字や数字を表す絵文字なので、名前に使えません。`,
          letter: `「${char}」は別の文字体系の文字です。名前に使えるのはラテン文字（ベトナム語を含む）、漢字、かな、ハングル、数字、絵文字と ' - . & , です。`,
          symbol: `「${char}」は名前に使えません。文字、数字、絵文字と ' - . & , を使ってください。`
        })[refusedKind(char)],
      mixedScripts: () => '名前にかなとハングルを一緒に使うことはできません。',
      noLetters: () => '名前には文字か数字を1つ以上入れてください。',
      checkMark: () => '名前にチェックマークは使えません。',
      reserved: () => 'この名前はAtumのアシスタント用です。',
      duplicate: name => `${name}という名前のアシスタントがすでにいます。`
    }
  },
  zh: {
    menuEdit: '编辑助手…',
    menuRename: '重命名…',
    menuInfo: '信息',
    sheetLabel: name => `${name} 的信息`,
    nameField: '显示名称',
    nameHelper: '大家在对话中看到的名字。',
    problems: {
      empty: () => '请起个名字。',
      tooLong: () => '名字最多 40 个字。',
      invalidChars: (_, char) =>
        ({
          hidden: '名字里有看不见或不能使用的字符。请重新输入。',
          mark: `符号“${char}”没有加在字母上。请重新输入。`,
          emoji: `“${char}”代表字母或数字，不能用在名字里。`,
          letter: `“${char}”来自其他字母体系。名字可以用拉丁字母（含越南语）、汉字、日文假名、韩文、数字、表情符号和 ' - . & ,`,
          symbol: `名字里不能用“${char}”。请用字母、数字、表情符号和 ' - . & ,`
        })[refusedKind(char)],
      mixedScripts: () => '名字不能同时使用日文假名和韩文。',
      noLetters: () => '名字至少要有一个字母或数字。',
      checkMark: () => '名字里不能有勾号。',
      reserved: () => '这个名字属于 Atum 的助手。',
      duplicate: name => `你已经有一个叫 ${name} 的助手。`
    }
  },
  'zh-hant': {
    menuEdit: '編輯助理…',
    menuRename: '重新命名…',
    menuInfo: '資訊',
    sheetLabel: name => `${name} 的資訊`,
    nameField: '顯示名稱',
    nameHelper: '大家在對話中看到的名字。',
    problems: {
      empty: () => '請取個名字。',
      tooLong: () => '名字最多 40 個字。',
      invalidChars: (_, char) =>
        ({
          hidden: '名字裡有看不見或不能使用的字元。請重新輸入。',
          mark: `符號「${char}」沒有加在字母上。請重新輸入。`,
          emoji: `「${char}」代表字母或數字，不能用在名字裡。`,
          letter: `「${char}」來自其他字母系統。名字可以用拉丁字母（含越南語）、漢字、日文假名、韓文、數字、表情符號和 ' - . & ,`,
          symbol: `名字裡不能用「${char}」。請用字母、數字、表情符號和 ' - . & ,`
        })[refusedKind(char)],
      mixedScripts: () => '名字不能同時使用日文假名和韓文。',
      noLetters: () => '名字至少要有一個字母或數字。',
      checkMark: () => '名字裡不能有勾號。',
      reserved: () => '這個名字屬於 Atum 的助理。',
      duplicate: name => `你已經有一個叫 ${name} 的助理。`
    }
  }
}

export function useAssistantCardLabelCopy(): AssistantCardLabelCopy {
  const { locale } = useI18n()

  return ASSISTANT_CARD_LABEL_COPY[locale]
}
