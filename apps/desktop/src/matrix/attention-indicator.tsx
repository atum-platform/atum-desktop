import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'

import { type Locale, useI18n } from '@/i18n'

import type { MatrixSnapshot } from '../../shared/matrix'
import type { MatrixApprovalView } from '../../shared/matrix-security'

import { type MatrixAttentionItem, matrixAttentionItems, useMatrixAttentionNow } from './agent-attention'
import { type AttentionCopy, useAttentionCopy } from './attention-copy'
import { matrixNewSignInLabel } from './new-sign-in-notice'
import { useOptionalMatrixSnapshotStore, useOptionalStore } from './snapshot-atoms'

const LazyAttentionIndicatorPanel = lazy(() =>
  import('./attention-indicator-panel').then(module => ({ default: module.AttentionIndicatorPanel }))
)

function useSnapshotWithLiveListening(snapshot: MatrixSnapshot): MatrixSnapshot {
  const snapshotStore = useOptionalMatrixSnapshotStore(snapshot.identity)
  const listening = useOptionalStore(snapshotStore?.$listening, snapshot.hermesListening)

  return useMemo(
    () => (listening === snapshot.hermesListening ? snapshot : { ...snapshot, hermesListening: listening }),
    [listening, snapshot]
  )
}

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

interface SectionProps {
  agentName(principal: string): string
  /** Opens the place an item's action lives (all but the detailed ones). */
  onOpen(item: MatrixAttentionItem): void
  /** The section's own action is done: the account face closes. */
  onDone?(): void
  snapshot: MatrixSnapshot
}

export function MatrixAttentionSection(props: SectionProps) {
  // Account changes reset the window's dismissal state as well as its persisted scope.
  return <AttentionSection key={props.snapshot.identity?.userId ?? ''} {...props} />
}

/** What waits for the person right now, for the account face's red dot and label. */
export function useMatrixAttentionSummary(snapshot: MatrixSnapshot, agentName: (principal: string) => string) {
  const liveSnapshot = useSnapshotWithLiveListening(snapshot)
  const { locale } = useI18n()
  const copy = useAttentionCopy()
  const now = useMatrixAttentionNow(liveSnapshot)
  const items = liveSnapshot.identity ? matrixAttentionItems(liveSnapshot, now) : []
  const single = items.length === 1 ? items[0]! : undefined

  return {
    count: items.length,
    /** The face's marker, as the bell had it: the one item's kind, or `count` for several. */
    marker: items.length ? (single ? single.kind : 'count') : undefined,
    label: items.length
      ? `${copy.a11yPrefix} ${single ? itemLabel(single, copy, agentName, locale) : copy.count(items.length)}`
      : undefined
  }
}

/** The polite announcement of a new item, kept mounted while the account face is closed. */
export function MatrixAttentionAnnouncer({
  agentName,
  snapshot
}: Pick<SectionProps, 'agentName' | 'snapshot'>) {
  const liveSnapshot = useSnapshotWithLiveListening(snapshot)
  const { locale } = useI18n()
  const copy = useAttentionCopy()
  const now = useMatrixAttentionNow(liveSnapshot)
  const items = liveSnapshot.identity ? matrixAttentionItems(liveSnapshot, now) : []
  const keys = items.map(itemKey).join('|')
  const seen = useRef<Set<string> | null>(null)
  const [announcement, setAnnouncement] = useState('')

  // A new item is announced once, politely; the account face is not a live region itself.
  useEffect(() => {
    const current = new Set(keys ? keys.split('|') : [])
    const previous = seen.current
    seen.current = current

    if (!previous) {
      return
    }

    const added = items.find(item => !previous.has(itemKey(item)))

    if (added) {
      setAnnouncement(`${copy.a11yPrefix} ${itemLabel(added, copy, agentName, locale)}`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `keys` is the items' identity.
  }, [keys])

  return (
    <span aria-live="polite" className="sr-only" data-matrix-attention-live>
      {announcement}
    </span>
  )
}

function AttentionSection({ agentName, onDone, onOpen, snapshot }: SectionProps) {
  const liveSnapshot = useSnapshotWithLiveListening(snapshot)
  const now = useMatrixAttentionNow(liveSnapshot)
  const ownerId = liveSnapshot.identity?.userId ?? ''
  const items = matrixAttentionItems(liveSnapshot, now)

  if (!items.length) {
    return null
  }

  return (
    <Suspense fallback={null}>
      <LazyAttentionIndicatorPanel
        agentName={agentName}
        items={items}
        onDone={onDone}
        onOpen={onOpen}
        ownerId={ownerId}
        snapshot={snapshot}
      />
    </Suspense>
  )
}

const LIVE_APPROVAL = new Set(['asked', 'waiting', 'compare', 'unlocking'])
/** A live request remains in the indicator after this; it no longer interrupts on focus. */
const AUTO_OPEN_MS = 5 * 60_000

/**
 * Whether another device's request to be approved shows its sheet (owner decision D1): always
 * from the indicator; by itself when this window comes to the front during the first five minutes
 * of a live state. A request that ends unseen is cleared, never left behind.
 */
export function useMatrixApprovalSheet(approval: MatrixApprovalView | undefined): {
  open: boolean
  show(): void
} {
  const asking = approval?.role === 'approve'
  const live = asking && LIVE_APPROVAL.has(approval.state)
  const [shown, setShown] = useState(false)

  // A new request starts its own sheet.
  useEffect(() => {
    if (!asking) {
      setShown(false)
    }
  }, [asking])

  useEffect(() => {
    if (!live || shown) {
      return
    }

    const fresh = () => Date.now() - (approval?.since ?? 0) < AUTO_OPEN_MS

    const tryOpen = () => {
      if (fresh() && document.hasFocus()) {
        setShown(true)
      }
    }

    tryOpen()
    window.addEventListener('focus', tryOpen)

    return () => window.removeEventListener('focus', tryOpen)
  }, [live, shown, approval?.since])

  // Ended before the person looked (timed out, cancelled elsewhere): nothing left to say.
  useEffect(() => {
    if (asking && !live && !shown) {
      void window.atumMatrix?.securitySheet?.cancel().catch(() => {})
    }
  }, [asking, live, shown])

  return { open: Boolean(asking && shown), show: () => setShown(true) }
}
