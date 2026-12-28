import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { type Locale, useI18n } from '@/i18n'
import { ChevronRight } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { MatrixSnapshot } from '../../shared/matrix'
import { matrixLocalDay } from '../../shared/matrix-device-trust'

import type { MatrixAttentionItem } from './agent-attention'
import { type AttentionCopy, useAttentionCopy } from './attention-copy'
import { matrixDeviceLastSeen } from './device-last-seen'
import { runMatrixReadinessAction } from './launch-actions'
import { useLaunchCopy } from './launch-copy'
import { MatrixNewSignInDetail, matrixNewSignInLabel } from './new-sign-in-notice'
import { MatrixOwnerDeviceRepairNotice } from './owner-device-repair-notice'
import { matrixSecurityCopy } from './security-copy'

const DEVICE_PUT_OFF_KEY = 'io.atum.attention.devicePutOff'

function devicesPutOff(ownerId: string): Record<string, string> {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(`${DEVICE_PUT_OFF_KEY}:${ownerId}`) ?? '{}')

    return value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
        )
      : {}
  } catch {
    return {}
  }
}

const DETAILED = new Set<MatrixAttentionItem['kind']>([
  'device_damaged',
  'new_sign_in',
  'device_unverified'
])

function itemKey(item: MatrixAttentionItem): string {
  return item.principal
    ? `${item.kind}:${item.principal}`
    : item.device
      ? `${item.kind}:${item.device.deviceId}`
      : item.newSignIn
        ? `${item.kind}:${item.newSignIn.deviceId}`
        : item.kind
}

function itemLabel(
  item: MatrixAttentionItem,
  copy: AttentionCopy,
  agentName: (principal: string) => string,
  locale: Locale
) {
  if (item.kind === 'new_sign_in') {
    return item.newSignIn ? matrixNewSignInLabel(item.newSignIn, locale) : ''
  }

  return item.kind === 'agent'
    ? copy.agent(agentName(item.principal ?? ''))
    : item.kind === 'plan_sign_in'
      ? copy.planSignIn(agentName(item.principal ?? ''))
      : item.kind === 'device_unverified'
        ? copy.device(item.device?.name)
        : copy.items[item.kind]
}

function Dot({ tone }: { tone: MatrixAttentionItem['tone'] }) {
  return (
    <span
      aria-hidden
      className={cn('size-2 shrink-0 rounded-full', tone === 'danger' ? 'bg-(--atum-danger)' : 'bg-(--atum-warn)')}
    />
  )
}

function Detail({
  headed,
  item,
  onOpen,
  onPutOff,
  snapshot
}: {
  headed?: boolean
  item: MatrixAttentionItem
  onOpen(item: MatrixAttentionItem): void
  onPutOff(deviceId: string): void
  snapshot: MatrixSnapshot
}) {
  const { locale } = useI18n()
  const copy = useAttentionCopy()
  const words = useLaunchCopy()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  const bridge = window.atumMatrix

  if (item.kind === 'new_sign_in' && item.newSignIn) {
    return (
      <MatrixNewSignInDetail
        headed={headed}
        locale={locale}
        onDismiss={deviceId => bridge.dismissNewSignIn(deviceId)}
        onSignOut={deviceId => bridge.endDeviceSession(deviceId)}
        view={item.newSignIn}
      />
    )
  }

  if (item.kind === 'device_unverified' && item.device) {
    const device = item.device

    return (
      <div className="flex flex-col gap-2 p-1.5 text-(length:--atum-t-ui)" data-matrix-attention-detail={item.kind}>
        <p className="text-(--atum-ink-muted)">{copy.deviceHelp}</p>
        <p className="text-(--atum-ink-muted)">
          {matrixSecurityCopy(locale).seen(matrixDeviceLastSeen(device.lastSeenAt, locale))}
        </p>
        <p className="text-(--atum-ink-muted)">{copy.deviceCompareHelp}</p>
        {failed && <p role="alert">{copy.deviceManageFailed}</p>}
        <span className="flex flex-wrap gap-2">
          <Button disabled={pending} onClick={() => onOpen(item)} size="sm" variant="secondary">
            {copy.deviceVerify}
          </Button>
          <Button
            disabled={pending}
            onClick={() => {
              setPending(true)
              setFailed(false)
              void Promise.resolve()
                .then(() => bridge.endDeviceSession(device.deviceId))
                .catch(() => setFailed(true))
                .finally(() => setPending(false))
            }}
            size="sm"
            variant="text"
          >
            {copy.deviceNotMe}
          </Button>
          <Button onClick={() => onPutOff(device.deviceId)} size="sm" variant="text">
            {copy.notNow}
          </Button>
        </span>
      </div>
    )
  }

  if (item.kind === 'device_damaged') {
    return (
      <div className="flex flex-col gap-2 p-1.5 text-(length:--atum-t-ui)" data-matrix-attention-detail={item.kind}>
        {snapshot.deviceDamaged || snapshot.ownerDeviceRepair ? (
          <MatrixOwnerDeviceRepairNotice snapshot={snapshot} />
        ) : (
          <>
            <p>
              <span className="font-medium text-(--atum-ink)">{words.deviceDamagedTitle}</span>{' '}
              <span className="text-(--atum-ink-muted)">{words.deviceDamagedHelp}</span>
            </p>
            <span>
              <Button
                disabled={pending}
                onClick={() => {
                  setPending(true)
                  void runMatrixReadinessAction('sign_in_again', snapshot)
                    .catch(() => {})
                    .finally(() => setPending(false))
                }}
                size="sm"
                variant="secondary"
              >
                {words.signInAgain}
              </Button>
            </span>
          </>
        )}
      </div>
    )
  }

  return null
}

export interface AttentionIndicatorPanelProps {
  agentName(principal: string): string
  items: readonly MatrixAttentionItem[]
  onDone?(): void
  onOpen(item: MatrixAttentionItem): void
  ownerId: string
  snapshot: MatrixSnapshot
}

export function AttentionIndicatorPanel({
  agentName,
  items,
  onDone,
  onOpen,
  ownerId,
  snapshot
}: AttentionIndicatorPanelProps) {
  const { locale } = useI18n()
  const copy = useAttentionCopy()
  const [putOff, setPutOff] = useState(() => devicesPutOff(ownerId))

  const putDeviceOff = (deviceId: string) => {
    const today = matrixLocalDay(Date.now())

    const next = {
      ...Object.fromEntries(Object.entries(putOff).filter(([, day]) => day === today)),
      [deviceId]: today
    }

    try {
      window.localStorage.setItem(`${DEVICE_PUT_OFF_KEY}:${ownerId}`, JSON.stringify(next))
    } catch {
      // Storage off: put off for this window only.
    }

    setPutOff(next)
    onDone?.()
  }

  const openItem = (item: MatrixAttentionItem) => {
    onDone?.()
    onOpen(item)
  }

  return (
    <section
      aria-label={copy.notifications}
      className="mx-1 mb-1 rounded-lg bg-(--atum-sunk) p-1"
      data-matrix-attention-list
      onKeyDown={event => {
        if (event.key !== 'Escape') {
          event.stopPropagation()
        }
      }}
    >
      <ul className="flex flex-col gap-0.5">
        {items.map(item => (
          <li data-matrix-attention-row={item.kind} key={itemKey(item)}>
            {DETAILED.has(item.kind) ? (
              <div className="flex flex-col">
                <span className="flex items-center gap-2 px-1.5 pt-1.5 text-(length:--atum-t-ui) font-medium">
                  <Dot tone={item.tone} />
                  {itemLabel(item, copy, agentName, locale)}
                </span>
                <Detail headed item={item} onOpen={openItem} onPutOff={putDeviceOff} snapshot={snapshot} />
              </div>
            ) : (
              <button
                className="flex h-8 w-full items-center gap-2 rounded-md px-1.5 text-left text-(length:--atum-t-ui) hover:bg-(--atum-hover) focus-visible:bg-(--atum-hover)"
                data-matrix-attention-item={item.kind}
                onClick={() => openItem(item)}
                type="button"
              >
                <Dot tone={item.tone} />
                <span className="min-w-0 flex-1 truncate">{itemLabel(item, copy, agentName, locale)}</span>
                <ChevronRight aria-hidden className="size-3.5 text-(--atum-ink-faint)" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
