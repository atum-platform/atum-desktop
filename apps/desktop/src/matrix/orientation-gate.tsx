import { useEffect, useRef, useState } from 'react'

import { AtumOrientationCards } from '@/app/atum/orientation-cards'
import { atumWelcomeShouldPlay, markAtumWelcomeSeen } from '@/app/atum/startup-ownership'

import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'

type GateSnapshot = Pick<MatrixSnapshot, 'identity' | 'firstRunOpen' | 'firstRunWelcome' | 'firstRunGreetingReplyId'>

/**
 * Pure: whether this signed-in window should open on the orientation, once the account's record has
 * answered. `true` for a new account whose first run is open (main writes `open` once, for an account
 * it found to be new), `false` for an existing account (a second Mac joining it sees `done`), and
 * `null` while the record is still being read, so the decision waits instead of guessing.
 */
export function matrixOrientationDecision(snapshot: GateSnapshot): boolean | null {
  if (!snapshot.identity) {
    return null
  }

  if (snapshot.firstRunWelcome === 'done' || snapshot.firstRunWelcome === 'dismissed') {
    return false
  }

  return snapshot.firstRunWelcome === 'open' && snapshot.firstRunOpen === true ? true : null
}

/**
 * The orientation's place in the window: once per install, over a new account's first chat as soon
 * as the launch hands over (the chat is mounted underneath, so the assistant's first message is
 * already being written), and again whenever Help › How Atum works asks. Mount it per signed-in
 * account, after the launch screen.
 */
export function MatrixOrientationGate({
  bridge = window.atumMatrix,
  onOpenChange,
  settled,
  snapshot
}: {
  bridge?: Pick<MatrixUiBridge, 'orientation'>
  /** Notifies the window while the orientation modal covers the shell underneath. */
  onOpenChange?: (open: boolean) => void
  /** Main's first snapshot has arrived. */
  settled: boolean
  snapshot: GateSnapshot
}) {
  const [open, setOpen] = useState(false)
  const [handoff, setHandoff] = useState(false)
  const [replaying, setReplaying] = useState(false)
  const decided = useRef(false)
  const decision = matrixOrientationDecision(snapshot)

  useEffect(() => {
    if (!settled || decided.current || decision === null) {
      return
    }

    decided.current = true

    if (decision && atumWelcomeShouldPlay()) {
      // Seen once it shows: quitting halfway does not bring it back (Help replays it).
      markAtumWelcomeSeen()
      setReplaying(false)
      setHandoff(false)
      setOpen(true)
    }
  }, [decision, settled])

  useEffect(() => bridge?.orientation?.onReplay(() => {
    setReplaying(true)
    setHandoff(false)
    setOpen(true)
  }), [bridge])

  useEffect(() => {
    onOpenChange?.(open && !handoff)

    return () => onOpenChange?.(false)
  }, [handoff, onOpenChange, open])

  return open ? (
    <AtumOrientationCards
      greetingReady={Boolean(snapshot.firstRunGreetingReplyId)}
      onComplete={() => {
        setOpen(false)
        setHandoff(false)
        setReplaying(false)
      }}
      onHandoff={() => {
        setHandoff(true)
        onOpenChange?.(false)
      }}
      showGreetingStatus={!replaying && snapshot.firstRunWelcome === 'open'}
    />
  ) : null
}
