import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'

import { $firstRunAsk, recordFirstRunConnectedGates } from '@/app/connections/first-run-controller'

import type { MatrixUiBridge } from '../../shared/matrix'
import type { MatrixAgentSourceGate, MatrixAgentSourcesView } from '../../shared/matrix-agent-sources'
import type { MatrixBrowserImportBridge } from '../../shared/matrix-browser-import'
import {
  matrixFolderAccessChoices,
  matrixFolderAccessSelection,
  type MatrixFolderAccessView
} from '../../shared/matrix-folder-access'
import {
  firstRunGoogleConnected,
  type MatrixGoogleConnectionBridge,
  type MatrixGoogleConnectionResult,
  type MatrixGoogleConnectionStatus
} from '../../shared/matrix-google-connections'
import type { MatrixGoogleAssistantAccess } from '../../shared/matrix-google-tools'
import type { MatrixPermissionsSnapshot } from '../../shared/matrix-permissions'

import { type MatrixKnowledgeSourceKind, type MatrixKnowledgeSourceRow, projectMatrixKnowledgeSourceRows } from './knowledge-source-projection'

export type FirstRunSourcesBridge = Pick<
  MatrixUiBridge,
  'agentSources' | 'firstRun' | 'folderAccess' | 'googleConnections' | 'ownerLocation' | 'permissions'
>

/** A row of the one Connections list: Connect, a spinner, Connected (Ready when it was already on), or Skipped. */
export type FirstRunRowState = 'connect' | 'connecting' | 'connected' | 'ready' | 'skipped' | 'settings' | 'restart'

/** Why an unconnected row is back on Connect, or a recent Google mismatch notice beside a connected row. */
export type FirstRunRowNote = 'notAllowed' | 'unavailable' | 'fullDisk' | 'googleMismatch' | 'googleReconnect'

export interface FirstRunSourceRow {
  key: string
  gate: MatrixAgentSourceGate
  kind: MatrixKnowledgeSourceKind
  label?: string
  description?: string
  iconDataUrl?: string
  /** The folders a Connect opens (standard kinds or an added folder's own name). */
  folders?: { kind: string; name?: string }[]
  state: FirstRunRowState
  note?: FirstRunRowNote
  /** Where the source works today (from the descriptor), for the automatic pass. */
  status?: MatrixKnowledgeSourceRow['status']
}

/** What this Mac already granted, for the automatic pass. */
export interface FirstRunAutoFacts {
  /** Every folder the account shares is already allowed by macOS (no prompt left). */
  foldersGranted: boolean
  fullDisk: boolean
  googleConnected: boolean
}

/**
 * Pure: may this row connect with no action from the person (owner 2026-11-28: "everything tried automatically first")?
 * Only when macOS or the browser would ask nothing: folders, Messages and Google once already granted; location (city only) and
 * Atum's own chats always; another source when it already works. Never the browser import: it moves sign-ins off this Mac behind
 * Touch ID, so it stays the person's own choice in the list.
 */
export function firstRunAutoConnectable(row: Pick<FirstRunSourceRow, 'kind' | 'status' | 'state'>, facts: FirstRunAutoFacts): boolean {
  if (row.state !== 'connect') {
    return false
  }

  switch (row.kind) {
    case 'folders':
      return facts.foldersGranted

    case 'messages':
      return facts.fullDisk

    case 'google':
      return facts.googleConnected

    case 'browser':
      return false

    case 'location':

    case 'teamSpaces':
      return true

    default:
      return row.status === 'ready'
  }
}

type Step = 'working' | 'done' | 'denied' | 'unavailable' | 'googleMismatch' | 'googleReconnect' | 'settings' | 'restart'

function googleAttentionStep(
  status: MatrixGoogleConnectionStatus | null | undefined
): 'googleMismatch' | 'googleReconnect' | undefined {
  if (status?.accountNotice === 'google_account_mismatch') {
    return 'googleMismatch'
  }

  if (status?.accountState === 'attention') {
    return 'googleReconnect'
  }

  return undefined
}

const ACCOUNT_KINDS: ReadonlySet<MatrixKnowledgeSourceKind> = new Set(['google'])

export function isFirstRunAccountRow(row: Pick<FirstRunSourceRow, 'kind'>): boolean {
  return ACCOUNT_KINDS.has(row.kind)
}

function fullDiskGranted(snapshot: MatrixPermissionsSnapshot | null | undefined): boolean {
  return snapshot?.platform === 'macos' && snapshot.permissions.fullDisk === 'granted'
}

function fullDiskAskable(snapshot: MatrixPermissionsSnapshot | null | undefined): boolean {
  return (
    snapshot?.platform === 'macos' &&
    snapshot.permissions.fullDisk !== 'restricted' &&
    snapshot.permissions.fullDisk !== 'unknown'
  )
}

interface FirstRunFullDiskAttempt {
  gate: MatrixAgentSourceGate
  open(): Promise<void>
  dispose(): void
}

/** The hosted flow returns the pre-consent projection once the browser opens. */
async function connectFirstRunGoogle(
  bridge: MatrixGoogleConnectionBridge,
  signal: AbortSignal,
  currentAccount: () => boolean
) {
  let left = false
  let returned!: () => void
  const focused = new Promise<void>(resolve => { returned = resolve })
  const blur = () => { left = true }
  const focus = () => { if (left) {returned()} }
  // Listen before requesting the browser. The owner can return while the native open is still resolving.
  window.addEventListener('blur', blur)
  window.addEventListener('focus', focus)
  signal.addEventListener('abort', returned, { once: true })

  try {
    const opened = await bridge.connect('google')

    if (
      opened.status?.accountState !== 'disconnected' ||
      opened.status?.accountNotice === 'google_account_mismatch' ||
      signal.aborted ||
      !currentAccount()
    ) {
      return opened
    }

    await focused

    return !signal.aborted && currentAccount() ? await bridge.status() : opened
  } finally {
    window.removeEventListener('blur', blur)
    window.removeEventListener('focus', focus)
    signal.removeEventListener('abort', returned)
  }
}

// Returning to Atum can precede the hosted token exchange. The Connect button
// comes back immediately while these bounded status reads confirm a late grant.
const GOOGLE_RETURN_RECHECK_DELAYS_MS = [250, 1_000, 4_000, 9_750]
const GOOGLE_RETURN_RECHECK_WINDOW_MS = 16_000

export async function recheckHostedGoogleStatus(
  bridge: MatrixGoogleConnectionBridge,
  current: () => boolean
): Promise<MatrixGoogleConnectionResult | undefined> {
  const expires = Date.now() + GOOGLE_RETURN_RECHECK_WINDOW_MS
  const waiting = () => current() && Date.now() < expires

  for (const delayMs of GOOGLE_RETURN_RECHECK_DELAYS_MS) {
    if (!waiting()) {return}
    await new Promise<void>(resolve => setTimeout(resolve, delayMs))
    if (!waiting()) {return}

    const result = await Promise.resolve(bridge.status()).catch(() => undefined)
    if (!waiting()) {return}
    if (firstRunGoogleConnected(result?.status) || googleAttentionStep(result?.status) !== undefined) {return result}
    if (result?.error && result.error !== 'network') {return}
  }
}

/**
 * The source rows of the one first-run Connections list (Google, then This Mac), from the same descriptor projection Settings
 * uses. Each row has its own Connect; macOS asks only from the row that needs it, one prompt at a time:
 * - folders: one prompt per default-ticked folder, in turn (which folders, and Add folder, live in Settings › Connections);
 * - Google: the account's own sign-in in the browser, once;
 * - Messages: Full Disk Access in System Settings, then the row finishes on its own (or asks for a restart);
 * - Browser: the import; Location: the city switch (on by default).
 *
 * The first source that connects admits first learning (`firstRun.start`), once, while the first run is offered. "Skip the rest"
 * marks every open row skipped and, if nothing was connected, declines first learning as "Not now" did.
 */
export function useFirstRunSources({
  bridge,
  browserImport,
  currentAccount,
  googleAssistant,
  learningOffered,
  locale,
  roomId
}: {
  bridge?: FirstRunSourcesBridge
  browserImport?: MatrixBrowserImportBridge
  currentAccount(): boolean
  googleAssistant?: MatrixGoogleAssistantAccess
  /** The first run still waits on the person's yes (snapshot.firstRun === 'offer'). */
  learningOffered: boolean
  locale: string
  roomId?: string
}) {
  const live = useRef(true)
  const learningStarted = useRef(false)
  const initiallyOn = useRef<Set<string> | null>(null)
  /** Sources connected while this list is up, the automatic pass included (it does not admit learning by itself). */
  const connectedHere = useRef(0)
  const fullDiskAttempt = useRef<FirstRunFullDiskAttempt | null>(null)
  const googleAttempt = useRef<AbortController | null>(null)
  const googleRecheck = useRef<AbortController | null>(null)
  const googleConsentGate = useRef<MatrixAgentSourceGate | null>(null)
  const googleReadVersion = useRef(0)
  const { connectedGates } = useStore($firstRunAsk)
  const [folderSettled, setFolderSettled] = useState(false)
  const [view, setView] = useState<MatrixAgentSourcesView | null>(null)
  const [readFailed, setReadFailed] = useState(false)
  const [failed, setFailed] = useState(false)
  const [folderView, setFolderView] = useState<MatrixFolderAccessView | null>(null)
  const [steps, setSteps] = useState<Partial<Record<string, Step>>>({})
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set())
  const [hostedGoogleReady, setHostedGoogleReady] = useState(false)
  const [googleMismatchNotice, setGoogleMismatchNotice] = useState(false)

  const recordGoogleNotice = useCallback((status: MatrixGoogleConnectionStatus | null | undefined) => {
    if (!live.current || !status) {
      return
    }

    setGoogleMismatchNotice(status.accountNotice === 'google_account_mismatch')
  }, [])

  const step = useCallback((gate: string, next: Step | undefined) => {
    if (live.current) {
      setSteps(current => ({ ...current, [gate]: next }))
    }
  }, [])

  const read = useCallback(async () => {
    setReadFailed(false)

    try {
      const next = await bridge!.agentSources!.read()

      if (!live.current) {
        return
      }

      const connectedInSession = new Set($firstRunAsk.get().connectedGates)
      initiallyOn.current ??= new Set(
        Object.entries(next.gates)
          .filter(([gate, on]) => on && !connectedInSession.has(gate))
          .map(([gate]) => gate)
      )
      setView(next)
    } catch {
      if (live.current) {
        setReadFailed(true)
      }
    }
  }, [bridge])

  useEffect(() => {
    live.current = true

    if (bridge?.agentSources) {
      void read()
    }

    void (bridge?.folderAccess?.read() ?? Promise.resolve(null)).then(
      next => {
        if (live.current && next?.platform === 'macos') {
          setFolderView(next)
        }
      },
      () => undefined
    ).finally(() => {
      if (live.current) {
        setFolderSettled(true)
      }
    })

    return () => {
      live.current = false
      googleAttempt.current?.abort()
      googleAttempt.current = null
      googleRecheck.current?.abort()
      googleRecheck.current = null
      fullDiskAttempt.current?.dispose()
    }
  }, [bridge?.agentSources, bridge?.folderAccess, read])

  useEffect(() => {
    if (!readFailed || !bridge?.agentSources) {return}
    const retry = () => { void read() }
    window.addEventListener('focus', retry)
    return () => window.removeEventListener('focus', retry)
  }, [bridge?.agentSources, read, readFailed])

  const projected = useMemo(() => (view ? projectMatrixKnowledgeSourceRows(view) : []), [view])
  const googleRow = projected.find(row => row.kind === 'google' && !row.disabled)
  const localGoogleReady = googleAssistant?.state === 'ready'
  const googleReady = localGoogleReady || hostedGoogleReady
  const checkHostedGoogle = Boolean(googleRow) && googleRow?.status !== 'ready' && !localGoogleReady
  const googleSkipped = Boolean(googleRow && skipped.has(googleRow.gate))

  const startLearning = useCallback(async () => {
    if (!currentAccount() || learningStarted.current || !learningOffered || !bridge?.firstRun) {
      return
    }

    learningStarted.current = true

    try {
      // Location starts on for a new account (no macOS prompt); admitting learning also turns on its city.
      if (bridge.ownerLocation && projected.some(row => row.kind === 'location' && row.checked)) {
        await bridge.ownerLocation.setEnabled(true).catch(() => undefined)
      }

      if (!currentAccount()) {return}
      if (bridge.firstRun.start) {
        await bridge.firstRun.start({ locale, ending: 'done', ...(roomId ? { roomId } : {}) })
      } else {
        await bridge.firstRun.allow({ locale, ...(roomId ? { roomId } : {}) })
      }
    } catch {
      learningStarted.current = false

      if (live.current) {
        setFailed(true)
      }
    }
  }, [bridge?.firstRun, bridge?.ownerLocation, currentAccount, learningOffered, locale, projected, roomId])

  /** `admit: false` (the automatic pass) connects without starting first learning: that would close the welcome before it arrives. */
  const setGate = useCallback(async (gate: MatrixAgentSourceGate, admit = true) => {
    if (!currentAccount() || !bridge?.agentSources) {
      return false
    }

    try {
      const next = await bridge.agentSources.set(gate, true)
      if (!currentAccount()) {return false}

      if (live.current) {
        setView(next)
      }

      connectedHere.current += 1
      recordFirstRunConnectedGates([gate])
      step(gate, 'done')

      if (admit) {
        await startLearning()
      }

      return true
    } catch {
      step(gate, 'unavailable')

      return false
    }
  }, [bridge?.agentSources, currentAccount, startLearning, step])

  const enableHostedGoogle = useCallback(async (gate: MatrixAgentSourceGate, current: () => boolean) => {
    if (current() && await setGate(gate) && current()) {
      googleConsentGate.current = null
      setHostedGoogleReady(true)
    }
  }, [setGate])

  const recheckGoogle = useCallback((
    google: MatrixGoogleConnectionBridge,
    gate: MatrixAgentSourceGate,
    confirmed?: MatrixGoogleConnectionResult
  ) => {
    if (googleRecheck.current) {return}

    const recheck = new AbortController()
    googleRecheck.current = recheck
    const current = () => live.current && currentAccount() && !recheck.signal.aborted

    void (confirmed ? Promise.resolve(confirmed) : recheckHostedGoogleStatus(google, current)).then(async result => {
      if (!current()) {
        return
      }

      recordGoogleNotice(result?.status)

      if (firstRunGoogleConnected(result?.status)) {
        await enableHostedGoogle(gate, current)

        return
      }

      const attention = googleAttentionStep(result?.status)

      if (attention) {
        googleConsentGate.current = null
        step(gate, attention)
      }
    }).finally(() => {
      if (googleRecheck.current === recheck) {googleRecheck.current = null}
    })
  }, [currentAccount, enableHostedGoogle, recordGoogleNotice, step])

  const reconcileHostedGoogle = useEffectEvent((google: MatrixGoogleConnectionBridge, result?: MatrixGoogleConnectionResult) => {
    const gate = googleConsentGate.current
    const targetGate = gate ?? googleRow?.gate

    recordGoogleNotice(result?.status)

    if (result && firstRunGoogleConnected(result.status)) {
      if (gate) {
        recheckGoogle(google, gate, result)
      } else {
        setHostedGoogleReady(true)
      }

      return
    }

    const attention = googleAttentionStep(result?.status)

    if (attention) {
      googleConsentGate.current = null

      if (targetGate) {
        step(targetGate, attention)
      }
    } else if (gate && result?.status?.accountState === 'disconnected') {
      recheckGoogle(google, gate)
    }
  })

  useEffect(() => {
    const google = bridge?.googleConnections
    if (!checkHostedGoogle || !google || googleSkipped || (hostedGoogleReady && !googleMismatchNotice)) {return}
    let liveEffect = true

    const refresh = async () => {
      if (googleAttempt.current || googleRecheck.current || !currentAccount()) {return}
      const version = ++googleReadVersion.current
      const current = () => liveEffect && version === googleReadVersion.current && currentAccount()
      const result = await Promise.resolve(google.status()).catch(() => undefined)
      if (current()) {reconcileHostedGoogle(google, result)}
    }
    const focus = () => void refresh()

    if (!hostedGoogleReady) {
      focus()
    }

    window.addEventListener('focus', focus)

    return () => {
      liveEffect = false
      window.removeEventListener('focus', focus)
    }
  }, [bridge?.googleConnections, checkHostedGoogle, currentAccount, googleMismatchNotice, googleSkipped, hostedGoogleReady])

  const connectFullDisk = useCallback(async (gate: MatrixAgentSourceGate) => {
    const permissions = bridge?.permissions
    if (!permissions || fullDiskAttempt.current) {return}

    let settle!: () => void
    const answered = new Promise<void>(resolve => {settle = resolve})
    let unwatch: (() => void) | undefined
    let left = false
    let returned = false
    let opened = false
    let opening = false
    let reading = false
    const current = () => live.current && currentAccount() && fullDiskAttempt.current === attempt

    const detach = () => {
      fullDiskAttempt.current = null
      window.removeEventListener('blur', blur)
      window.removeEventListener('focus', focus)
      unwatch?.()
    }

    const takePermission = (snapshot: MatrixPermissionsSnapshot) => {
      if (!current()) {return}
      if (fullDiskGranted(snapshot)) {
        // Claim this attempt before starting the asynchronous source write.
        detach()
        step(gate, 'working')
        void setGate(gate).finally(settle)
      } else if (!fullDiskAskable(snapshot)) {
        step(gate, 'unavailable')
        attempt.dispose()
      }
    }

    const readOnReturn = () => {
      if (reading || !current()) {return}
      reading = true
      void permissions.status().then(snapshot => {
        takePermission(snapshot)
        if (!current()) {return}
        if (snapshot.permissions.fullDisk === 'not-granted') {step(gate, 'restart')}
        settle()
      }, () => {
        if (!current()) {return}
        setFailed(true)
        settle()
      }).finally(() => {reading = false})
    }

    const blur = () => {left = true}
    const focus = () => {
      if (!left || !current()) {return}
      left = false
      returned = true
      if (opened) {readOnReturn()}
    }

    const attempt: FirstRunFullDiskAttempt = {
      gate,
      async open() {
        if (opening) {return}
        opening = true
        try {
          left = false
          returned = false
          opened = false
          await permissions.openSettings('fullDisk')
          if (!current()) {return}
          opened = true
          step(gate, 'settings')
          if (returned) {readOnReturn()}
        } finally {
          opening = false
        }
      },
      dispose() {
        detach()
        settle()
      }
    }

    fullDiskAttempt.current = attempt
    window.addEventListener('blur', blur)
    window.addEventListener('focus', focus)
    try {
      unwatch = permissions.watch?.(takePermission)
      if (current()) {
        await Promise.race([attempt.open(), answered])
      } else {
        unwatch?.()
      }
      await answered
    } catch (error) {
      if (current()) {
        attempt.dispose()
        throw error
      }
    }
  }, [bridge?.permissions, currentAccount, setGate, step])

  const connect = useCallback(async (gate: MatrixAgentSourceGate) => {
    const row = projected.find(item => item.gate === gate)

    if (!currentAccount() || !row || !bridge?.agentSources || steps[gate] === 'working' || (row.kind === 'google' && googleAttempt.current)) {
      return
    }

    setFailed(false)
    setSkipped(current => {
      const next = new Set(current)
      next.delete(gate)

      return next
    })
    step(gate, 'working')

    try {
      if (row.kind === 'folders' && folderView && bridge.folderAccess) {
        // Every folder choice is saved; macOS asks once for each default-ticked folder, one prompt after another.
        const next = await bridge.folderAccess.apply(matrixFolderAccessChoices(folderView, matrixFolderAccessSelection(folderView)))
        if (!currentAccount()) {return}

        if (live.current) {
          setFolderView(next)
        }

        if (!next.folders.some(folder => folder.shared && folder.mac !== 'denied')) {
          step(gate, 'denied')

          return
        }
      }

      if (row.kind === 'google' && row.status !== 'ready' && !googleReady) {
        const google = bridge.googleConnections
        googleRecheck.current?.abort()
        googleRecheck.current = null
        const attempt = new AbortController()
        googleAttempt.current = attempt
        googleConsentGate.current = gate
        googleReadVersion.current++
        const current = () => live.current && currentAccount() && !attempt.signal.aborted

        try {
          const signal = AbortSignal.any([attempt.signal, AbortSignal.timeout(180_000)])
          const result = google ? await connectFirstRunGoogle(google, signal, currentAccount) : undefined
          if (!current()) {return}

          recordGoogleNotice(result?.status)

          if (firstRunGoogleConnected(result?.status)) {
            await enableHostedGoogle(gate, current)
          } else {
            const attention = googleAttentionStep(result?.status)

            if (attention) {
              googleConsentGate.current = null
              step(gate, attention)
            } else if (google && result?.status?.accountState === 'disconnected') {
              step(gate, undefined)
              if (!signal.aborted) {recheckGoogle(google, gate)}
            } else {
              googleConsentGate.current = null
              step(gate, result?.error === 'cancelled' || result?.error === 'denied' ? 'denied' : 'unavailable')
            }
          }
        } catch (error) {
          if (current()) {throw error}
        } finally {
          if (googleAttempt.current === attempt) {googleAttempt.current = null}
        }

        return
      }

      if (row.kind === 'browser') {
        await browserImport?.run().catch(() => undefined)
        if (!currentAccount()) {return}
      }

      if (row.kind === 'location' && bridge.ownerLocation) {
        await bridge.ownerLocation.setEnabled(true).catch(() => undefined)
        if (!currentAccount()) {return}
      }

      if (row.kind === 'messages') {
        const permission = (await bridge.permissions?.status().catch(() => null)) ?? null

        if (!currentAccount()) {return}
        if (!fullDiskGranted(permission)) {
          if (fullDiskAskable(permission) && bridge.permissions) {
            await connectFullDisk(gate)
          } else {
            step(gate, 'unavailable')
          }

          return
        }
      }

      await setGate(gate)
    } catch {
      step(gate, undefined)

      if (live.current) {
        setFailed(true)
      }
    }
  }, [bridge, browserImport, connectFullDisk, currentAccount, enableHostedGoogle, folderView, googleReady, projected, recheckGoogle, recordGoogleNotice, setGate, step, steps])

  const openFullDiskSettings = useCallback(async () => {
    const attempt = fullDiskAttempt.current
    if (!attempt) {return}

    try {
      await attempt.open()
    } catch {
      if (live.current && currentAccount() && fullDiskAttempt.current === attempt) {setFailed(true)}
    }
  }, [currentAccount])

  const relaunch = useCallback(async () => {
    try {
      await bridge?.permissions?.relaunch?.()
    } catch {
      setFailed(true)
    }
  }, [bridge?.permissions])

  const rows = useMemo<FirstRunSourceRow[]>(() => {
    const folders = folderView?.folders
      .filter(folder => folder.shared)
      .map(folder => ({ kind: folder.kind, ...(folder.name ? { name: folder.name } : {}) }))

    return projected
      // Rows with nothing to offer on this account are hidden, not shown as dead switches.
      .filter(row => !row.disabled)
      .map(row => {
        const gate = row.gate as MatrixAgentSourceGate
        const current = steps[gate]

        // Google’s default sharing choice can be on before the account has an actual grant.
        const state: FirstRunRowState = row.checked && (row.kind !== 'google' || row.status === 'ready' || googleReady)
          ? initiallyOn.current?.has(gate) && !connectedGates.includes(gate) && current !== 'done'
            ? 'ready'
            : 'connected'
          : current === 'working'
            ? 'connecting'
            : current === 'settings'
              ? 'settings'
              : current === 'restart'
                ? 'restart'
                : skipped.has(gate)
                  ? 'skipped'
                  : 'connect'

        const note: FirstRunRowNote | undefined =
          state !== 'connect'
            ? row.kind === 'google' && googleMismatchNotice
              ? 'googleMismatch'
              : undefined
            : current === 'denied'
              ? 'notAllowed'
              : current === 'unavailable'
                ? 'unavailable'
                : current === 'googleMismatch'
                  ? 'googleMismatch'
                  : current === 'googleReconnect'
                    ? 'googleReconnect'
                    : undefined

        return {
          key: row.key,
          gate,
          kind: row.kind,
          ...(row.presentation?.label ? { label: row.presentation.label } : {}),
          ...(row.presentation?.description ? { description: row.presentation.description } : {}),
          ...(row.presentation?.iconDataUrl ? { iconDataUrl: row.presentation.iconDataUrl } : {}),
          ...(row.kind === 'folders' && folders?.length ? { folders } : {}),
          ...(row.kind === 'messages' && (state === 'settings' || state === 'restart') ? { note: 'fullDisk' as const } : {}),
          ...(note ? { note } : {}),
          status: row.status,
          state
        }
      })
  }, [connectedGates, folderView, googleMismatchNotice, googleReady, projected, skipped, steps])

  /** Admits first learning on what is connected here (the automatic pass waits for the person's answer to the ask). */
  const admitLearning = useCallback(async () => {
    if (connectedHere.current > 0 || $firstRunAsk.get().connectedGates.length > 0) {
      await startLearning()
    }
  }, [startLearning])

  /**
   * Marks every open row skipped. First learning then starts on whatever is connected; with nothing connected it is declined
   * ("Not now").
   */
  const skipRest = useCallback(async () => {
    const googleGate = googleConsentGate.current
    googleConsentGate.current = null
    googleReadVersion.current++
    googleAttempt.current?.abort()
    googleAttempt.current = null
    googleRecheck.current?.abort()
    googleRecheck.current = null
    const nextSkipped = new Set(rows.filter(row => row.state === 'connect').map(row => row.gate))
    if (googleGate && rows.some(row => row.gate === googleGate && row.state === 'connecting')) {
      nextSkipped.add(googleGate)
      step(googleGate, undefined)
    }
    const pending = fullDiskAttempt.current
    if (pending) {
      nextSkipped.add(pending.gate)
      step(pending.gate, undefined)
      pending.dispose()
    }
    setSkipped(nextSkipped)

    if (connectedHere.current > 0 || $firstRunAsk.get().connectedGates.length > 0) {
      await startLearning()

      return
    }

    if (!learningStarted.current && learningOffered && bridge?.firstRun) {
      learningStarted.current = true

      try {
        await bridge.firstRun.decline()
      } catch {
        learningStarted.current = false

        if (live.current) {
          setFailed(true)
        }
      }
    }
  }, [bridge?.firstRun, learningOffered, rows, startLearning, step])

  /**
   * The automatic pass: connects every open row that needs no action from the person (`firstRunAutoConnectable`), without
   * admitting first learning. The assistant's welcome then names what it found; the person's answer to the ask admits learning.
   */
  const autoConnect = useCallback(async (onlyGoogle: boolean) => {
    if (!bridge?.agentSources) {
      return
    }

    const candidates = onlyGoogle ? rows.filter(row => row.kind === 'google' && !row.note) : rows
    const permission = candidates.some(row => row.kind === 'messages' && row.state === 'connect')
      ? await bridge.permissions?.status().catch(() => null)
      : null
    const shared = folderView?.folders.filter(folder => folder.shared) ?? []

    const facts: FirstRunAutoFacts = {
      foldersGranted: shared.length > 0 && shared.every(folder => folder.mac === 'granted'),
      fullDisk: fullDiskGranted(permission),
      googleConnected: googleReady
    }

    const gates = candidates.filter(row => firstRunAutoConnectable(row, facts)).map(row => row.gate)
    if (!live.current || !currentAccount() || !gates.length) {return}

    if (bridge.agentSources.enable && gates.length > 1) {
      try {
        const next = await bridge.agentSources.enable(gates)
        if (!currentAccount()) {return}
        const enabled = gates.filter(gate => next.gates[gate])
        recordFirstRunConnectedGates(enabled)
        if (!live.current) {return}
        setView(next)
        for (const gate of gates) {
          if (next.gates[gate]) {connectedHere.current++}
          step(gate, next.gates[gate] ? 'done' : 'unavailable')
        }
      } catch {
        for (const gate of gates) {step(gate, 'unavailable')}
      }
      return
    }

    for (const gate of gates) {
      if (live.current) {await setGate(gate, false)}
    }
  }, [bridge?.agentSources, bridge?.permissions, currentAccount, folderView, googleReady, rows, setGate, step])

  return {
    rows,
    /** The rows and this Mac's folder facts are read: the automatic pass can decide. */
    settled: (!bridge?.agentSources || Boolean(view)) && (!bridge?.folderAccess || folderSettled),
    failed,
    /** The source read failed (it retries on focus): nothing is known to ask about yet. */
    unreadable: readFailed,
    /** A different Google account recently tried to connect and was refused (shown alongside ready or connect). */
    googleMismatchNotice,
    isGoogleReady: () => live.current && googleReady,
    connect,
    autoConnect,
    admitLearning,
    openFullDiskSettings,
    relaunch,
    skipRest
  }
}
