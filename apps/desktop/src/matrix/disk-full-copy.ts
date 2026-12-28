import type { Locale } from '@/i18n'

export interface DiskFullCopy {
  diskFullHelp: string
  diskFullTitle: string
  diskFullBody: string
  openStorage: string
}

export const diskFullCopy: Record<Locale, DiskFullCopy> = {
  en: {
    diskFullHelp: 'This Mac’s disk is full. Free up some space and Atum reconnects on its own.',
    diskFullTitle: "This Mac's disk is full",
    diskFullBody: 'Free up space and Atum reconnects on its own.',
    openStorage: 'Open Storage settings'
  },
  vi: {
    diskFullHelp: 'Ổ đĩa của máy Mac này đã đầy. Hãy giải phóng bớt dung lượng, Atum sẽ tự kết nối lại.',
    diskFullTitle: 'Ổ đĩa của máy Mac này đã đầy',
    diskFullBody: 'Giải phóng dung lượng và Atum sẽ tự kết nối lại.',
    openStorage: 'Mở Quản lý dung lượng'
  },
  ja: {
    diskFullHelp: 'この Mac のディスクがいっぱいです。空き容量を増やすと、Atum が自動で再接続します。',
    diskFullTitle: 'この Mac のディスクがいっぱいです',
    diskFullBody: '空き容量を増やすと、Atum が自動的に再接続します。',
    openStorage: 'ストレージ設定を開く'
  },
  zh: {
    diskFullHelp: '这台 Mac 的磁盘已满。请释放一些空间，Atum 会自动重新连接。',
    diskFullTitle: '这台 Mac 的磁盘已满',
    diskFullBody: '腾出空间后，Atum 会自动重新连接。',
    openStorage: '打开存储空间设置'
  },
  'zh-hant': {
    diskFullHelp: '這台 Mac 的磁碟已滿。請釋出一些空間，Atum 會自動重新連線。',
    diskFullTitle: '這台 Mac 的磁碟已滿',
    diskFullBody: '騰出空間後，Atum 會自動重新連線。',
    openStorage: '打開儲存空間設定'
  }
}
