import { type Locale, useI18n } from '@/i18n'

/**
 * Invite-accepted banner subset extracted from `contacts-discovery-reach-copy.ts` so eager chat
 * boot does not load the full 96 KiB Contacts Discovery & Reach copy table.
 */
export interface ContactsInviteNoticeCopy {
  inviteAcceptDisclosureBody: string
  inviteAcceptDisclosureReachNote: string
  inviteAcceptPostBanner: string
  inviteAcceptPostOpenContactAction: string
  inviteAcceptAutoConnectSkippedNotice: string
  inviteAcceptBookFullNotice: string
  keepAlreadyKeptNotice: string
  suggestionsDismissAction: string
}

const INVITE_NOTICE_COPY: Record<Locale, ContactsInviteNoticeCopy> = {
  en: {
    inviteAcceptDisclosureBody:
      'Accepting adds you and %1$@ to each other’s Personal Contacts—never to a company or Team Space. Either of you can remove or block the other anytime.',
    inviteAcceptDisclosureReachNote:
      'Contacts added from invitations can’t message your assistant unless you choose Keep.',
    inviteAcceptPostBanner:
      '%1$@ was added to your Personal Contacts from this invitation. You can keep, edit, or remove them anytime.',
    inviteAcceptPostOpenContactAction: 'View contact',
    inviteAcceptAutoConnectSkippedNotice:
      'Invitation accepted. You can still save %1$@ to your Personal Contacts anytime.',
    inviteAcceptBookFullNotice:
      'Invitation accepted. Your Personal Contacts list is full (500 contacts), so this person wasn’t added automatically.',
    keepAlreadyKeptNotice: 'Already saved in your Personal Contacts.',
    suggestionsDismissAction: 'Dismiss'
  },
  vi: {
    inviteAcceptDisclosureBody:
      'Khi chấp nhận, bạn và %1$@ sẽ được thêm vào Danh bạ cá nhân của nhau, không bao giờ vào công ty hay Không gian nhóm. Mỗi người đều có thể xóa hoặc chặn bất cứ lúc nào.',
    inviteAcceptDisclosureReachNote:
      'Liên hệ được thêm từ lời mời sẽ không thể nhắn tin cho trợ lý của bạn trừ khi bạn chọn Giữ lại.',
    inviteAcceptPostBanner:
      '%1$@ đã được thêm vào Danh bạ cá nhân của bạn từ lời mời này. Bạn có thể giữ lại, chỉnh sửa hoặc xóa bất cứ lúc nào.',
    inviteAcceptPostOpenContactAction: 'Xem liên hệ',
    inviteAcceptAutoConnectSkippedNotice:
      'Đã chấp nhận lời mời. Bạn vẫn có thể lưu %1$@ vào Danh bạ cá nhân bất cứ lúc nào.',
    inviteAcceptBookFullNotice:
      'Đã chấp nhận lời mời. Danh bạ cá nhân của bạn đã đầy (500 liên hệ) nên người này chưa được tự động thêm.',
    keepAlreadyKeptNotice: 'Đã được lưu trong Danh bạ cá nhân của bạn.',
    suggestionsDismissAction: 'Bỏ qua'
  },
  ja: {
    inviteAcceptDisclosureBody:
      '承認すると、あなたと %1$@ がお互いの個人の連絡先に追加されます。会社やチームスペースには追加されません。どちらもいつでも削除やブロックができます。',
    inviteAcceptDisclosureReachNote:
      '招待から追加された連絡先は、あなたが「残す」を選ぶまでアシスタントにメッセージを送れません。',
    inviteAcceptPostBanner:
      'この招待により %1$@ が個人の連絡先に追加されました。いつでも残す・編集・削除ができます。',
    inviteAcceptPostOpenContactAction: '連絡先を表示',
    inviteAcceptAutoConnectSkippedNotice:
      '招待を承認しました。%1$@ はいつでも手動で個人の連絡先に保存できます。',
    inviteAcceptBookFullNotice:
      '招待を承認しました。個人の連絡先が上限（500件）に達しているため、自動では追加されませんでした。',
    keepAlreadyKeptNotice: 'すでに個人の連絡先に保存されています。',
    suggestionsDismissAction: '非表示'
  },
  zh: {
    inviteAcceptDisclosureBody:
      '接受后，你和 %1$@ 会互相添加到各自的个人联系人中，绝不会加入公司或团队空间。双方随时都可以移除或屏蔽对方。',
    inviteAcceptDisclosureReachNote:
      '通过邀请添加的联系人无法给你的助手发消息，除非你选择“保留”。',
    inviteAcceptPostBanner:
      '已通过此邀请将 %1$@ 添加到你的个人联系人。你随时可以保留、编辑或移除对方。',
    inviteAcceptPostOpenContactAction: '查看联系人',
    inviteAcceptAutoConnectSkippedNotice:
      '已接受邀请。你随时可以手动将 %1$@ 保存到个人联系人。',
    inviteAcceptBookFullNotice:
      '已接受邀请。你的个人联系人已达 500 位上限，因此未自动添加对方。',
    keepAlreadyKeptNotice: '已保存在你的个人联系人中。',
    suggestionsDismissAction: '忽略'
  },
  'zh-hant': {
    inviteAcceptDisclosureBody:
      '接受後，你與 %1$@ 會互相新增到各自的個人聯絡人中，絕不會加入公司或團隊空間。雙方隨時都可以移除或封鎖對方。',
    inviteAcceptDisclosureReachNote:
      '透過邀請新增的聯絡人無法傳訊息給你的助理，除非你選擇「保留」。',
    inviteAcceptPostBanner:
      '已透過此邀請將 %1$@ 新增到你的個人聯絡人。你隨時可以保留、編輯或移除對方。',
    inviteAcceptPostOpenContactAction: '檢視聯絡人',
    inviteAcceptAutoConnectSkippedNotice:
      '已接受邀請。你隨時可以手動將 %1$@ 儲存到個人聯絡人。',
    inviteAcceptBookFullNotice:
      '已接受邀請。你的個人聯絡人已達 500 位上限，因此未自動新增對方。',
    keepAlreadyKeptNotice: '已儲存在你的個人聯絡人中。',
    suggestionsDismissAction: '略過'
  }
}

export function useContactsInviteNoticeCopy(): ContactsInviteNoticeCopy {
  const { locale } = useI18n()

  return INVITE_NOTICE_COPY[locale]
}

export function formatInviteNoticeCopy(template: string, ...args: ReadonlyArray<string | number>): string {
  return template.replace(/%(\d)\$(?:@|lld)/gu, (token, index: string) => {
    const value = args[Number(index) - 1]

    return value === undefined ? token : String(value)
  })
}
