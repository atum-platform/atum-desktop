import { lazy, Suspense, useState } from 'react'

import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'
import { type Locale, useI18n } from '@/i18n'

import { diskFullCopy } from './disk-full-copy'
import type { OwnerDeviceRepairSnapshot } from './owner-device-repair-notice'

const LazyMatrixOwnerDeviceRepairNotice = lazy(() =>
  import('./owner-device-repair-notice').then(module => ({ default: module.MatrixOwnerDeviceRepairNotice }))
)

interface DeviceHealthCopy {
  diskFullTitle: string
  diskFullBody: string
  openStorage: string
  accessRepairBody: string
  accessRepairAction: string
  accessRepairBusy: string
  accessRepairFailed: string
}

const copies: Record<Locale, DeviceHealthCopy> = {
  en: {
    ...diskFullCopy.en,
    accessRepairBody: 'This Mac’s access needs repair. Cloud chat keeps working.',
    accessRepairAction: 'Repair this Mac',
    accessRepairBusy: 'Repairing…',
    accessRepairFailed: 'Repair didn’t finish. Try again.'
  },
  vi: {
    ...diskFullCopy.vi,
    accessRepairBody: 'Quyền truy cập của máy Mac này cần được sửa. Trò chuyện trên đám mây vẫn hoạt động.',
    accessRepairAction: 'Sửa máy Mac này',
    accessRepairBusy: 'Đang sửa…',
    accessRepairFailed: 'Chưa sửa xong. Hãy thử lại.'
  },
  ja: {
    ...diskFullCopy.ja,
    accessRepairBody: 'この Mac のアクセスを修復する必要があります。クラウドのチャットは引き続き使えます。',
    accessRepairAction: 'この Mac を修復',
    accessRepairBusy: '修復中…',
    accessRepairFailed: '修復が完了しませんでした。もう一度お試しください。'
  },
  zh: {
    ...diskFullCopy.zh,
    accessRepairBody: '这台 Mac 的访问需要修复。云端聊天仍可正常使用。',
    accessRepairAction: '修复这台 Mac',
    accessRepairBusy: '正在修复…',
    accessRepairFailed: '修复未完成，请重试。'
  },
  'zh-hant': {
    ...diskFullCopy['zh-hant'],
    accessRepairBody: '這台 Mac 的存取需要修復。雲端聊天仍可正常使用。',
    accessRepairAction: '修復這台 Mac',
    accessRepairBusy: '正在修復…',
    accessRepairFailed: '修復未完成，請重試。'
  }
}

export function matrixDeviceHealthCopy(locale: Locale): DeviceHealthCopy {
  return copies[locale]
}

/** Preserve user-visible identity, state and recovery behavior across connection changes. */
export function MatrixDeviceHealthNotice({ snapshot }: { snapshot: OwnerDeviceRepairSnapshot & { deviceAccessRepair?: boolean } }) {
  const words = copies[useI18n().locale]
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const repair = () => {
    setBusy(true)
    setFailed(false)
    void Promise.resolve(window.atumMatrix?.repairDeviceAccess?.())
      .catch(() => setFailed(true))
      .finally(() => setBusy(false))
  }

  return (
    <>
      {Boolean(snapshot.deviceDamaged || snapshot.ownerDeviceRepair) && (
        <Suspense fallback={null}>
          <LazyMatrixOwnerDeviceRepairNotice snapshot={snapshot} />
        </Suspense>
      )}
      {snapshot.deviceAccessRepair && (
        <NoticeBand role="status" tone="notice">
          <div className="flex flex-col gap-1.5" data-matrix-device-access-repair>
            <p>{words.accessRepairBody}</p>
            {failed && <p role="alert">{words.accessRepairFailed}</p>}
            <span className="flex flex-wrap gap-2">
              <Button aria-busy={busy || undefined} disabled={busy} onClick={repair} size="sm" variant="secondary">
                {busy ? words.accessRepairBusy : words.accessRepairAction}
              </Button>
            </span>
          </div>
        </NoticeBand>
      )}
    </>
  )
}
