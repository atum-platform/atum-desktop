import '@xterm/xterm/css/xterm.css'

import { useEffect, useRef, useState } from 'react'

import { useI18n } from '@/i18n'

import type { MatrixAgentView } from '../../../shared/matrix'
import { matrixAgentAnswersInCloud } from '../../../shared/matrix-agent-actions'
import type { ComputerStage, ComputerTarget, MatrixAgentComputerBridge } from '../../../shared/matrix-agent-computer'
import { computerCopy } from '../../../shared/matrix-agent-computer-copy'

import { MatrixAgentScreenPane, type MatrixAgentScreenPaneProps } from './pane'
import { AGENT_SCREEN_STATUS_POLL_MS, agentScreenStatusBackoff } from './use-status'

type Props = Omit<MatrixAgentScreenPaneProps, 'transport'> & {
  agent: MatrixAgentView
  bridge?: MatrixAgentComputerBridge
  /** Open directly on the cloud browser when the agent's browser is active. */
  preferBrowser?: boolean
  /** Bumped when an explicit chat action requests the Browser subview. */
  browserFocusRequest?: number
  transport?: MatrixAgentScreenPaneProps['transport']
  target?: ComputerTarget
}

export function MatrixAgentComputerPane({
  agent,
  bridge,
  browserFocusRequest,
  preferBrowser = false,
  transport,
  target,
  ...screen
}: Props) {
  const { locale } = useI18n()
  const copy = computerCopy[locale]
  const [browser, setBrowser] = useState(() => !bridge || (Boolean(transport) && preferBrowser))
  const handledBrowserFocus = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!browserFocusRequest || browserFocusRequest === handledBrowserFocus.current) {return}
    handledBrowserFocus.current = browserFocusRequest
    if (transport) {setBrowser(true)}
  }, [browserFocusRequest, transport])

  const showBrowser = Boolean(transport && browser)
  const cloud = matrixAgentAnswersInCloud(agent)

  return <div className="atum-screen" data-matrix-agent-computer>
    {bridge && transport && <div className="atum-screen-bar">
      <button aria-pressed={!showBrowser} className="ak-btn ak-btn--plain ak-btn--sm"
        onClick={() => setBrowser(false)} type="button">{copy.terminal}</button>
      <button aria-pressed={showBrowser} className="ak-btn ak-btn--plain ak-btn--sm"
        onClick={() => setBrowser(true)} type="button">{copy.browser}</button>
    </div>}
    {bridge && <div className={showBrowser ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>
      {target ? <ComputerTerminal bridge={bridge}
        key={JSON.stringify([target.eventId, target.threadId, agent.userId, agent.answering, agent.macRole])}
        target={target} /> :
        <p className="atum-screen-line" role="status">{cloud ? copy.unavailable : copy.unsupported}</p>}
    </div>}
    {transport && <div className={showBrowser ? 'min-h-0 flex-1' : 'hidden'}>
      <MatrixAgentScreenPane {...screen} active={screen.active && showBrowser} transport={transport} />
    </div>}
  </div>
}

function ComputerTerminal({ bridge, target }: { bridge: MatrixAgentComputerBridge; target: ComputerTarget }) {
  const { locale } = useI18n()
  const copy = computerCopy[locale]
  const [stage, setStage] = useState<ComputerStage>({ state: 'waiting' })
  const [attempt, setAttempt] = useState(0)
  const [canRetry, setCanRetry] = useState(false)
  const { roomId, threadId, eventId, agentPrincipal } = target

  useEffect(() => {
    const id = crypto.randomUUID()
    let alive = true
    let version = 0

    const read = (clear = false) => {
      if (!alive) {return}
      const revision = ++version

      if (clear) {setStage({ state: 'unavailable' })}
      void bridge.read(id).then(value => {
        if (alive && revision === version) {setStage(value)}
      }, () => {
        if (alive && revision === version) {setStage({ state: 'disconnected' })}
      })
    }

    const unsubscribe = bridge.subscribe(id, read)
    void bridge.watch(id, { roomId, threadId, eventId, agentPrincipal }).then(ok => {
      if (!alive) {return}

      if (ok) {read()} else {setStage({ state: 'unavailable' })}
    }, () => {
      if (alive) {setStage({ state: 'disconnected' })}
    })

    return () => {
      alive = false
      unsubscribe()
      bridge.close(id)
    }
  }, [agentPrincipal, attempt, bridge, eventId, roomId, threadId])

  useEffect(() => {
    if (stage.state !== 'disconnected') {return}

    const delay = attempt === 0 ? AGENT_SCREEN_STATUS_POLL_MS :
      agentScreenStatusBackoff(AGENT_SCREEN_STATUS_POLL_MS * 2 ** (attempt - 1))

    const timer = setTimeout(() => setCanRetry(true), delay)

    return () => clearTimeout(timer)
  }, [attempt, stage.state])

  if (stage.state === 'disconnected') {
    return <div className="atum-screen atum-screen--state">
      <p className="atum-screen-line" role="status">{copy.unavailable}</p>
      <button className="ak-btn ak-btn--plain ak-btn--sm" disabled={!canRetry} onClick={() => {
        setStage({ state: 'waiting' })
        setCanRetry(false)
        setAttempt(value => value + 1)
      }} type="button">{copy.reconnect}</button>
    </div>
  }

  if (!('command' in stage)) {
    return <div className="atum-screen atum-screen--state"><p className="atum-screen-line" role="status">{copy[stage.state]}</p></div>
  }

  return <>
    <pre className="max-h-1/3 shrink-0 overflow-auto border-b border-(--ak-line) p-3 text-xs whitespace-pre-wrap break-all"
      data-computer-command>{stage.command}</pre>
    {stage.state === 'running' ? <p className="atum-screen-line" role="status">{copy.running}</p> : <>
      <ComputerOutput output={stage.output} />
      <p className="atum-screen-line" role="status">
        {stage.exitCode !== null && <span>{copy.exitCode.replace('{code}', String(stage.exitCode))}</span>}
        {stage.truncated && <span className="ms-2">{copy.truncated}</span>}
      </p>
    </>}
  </>
}

/** Standalone, view-only xterm. No registration in the background-task reader map. */
function ComputerOutput({ output }: { output: string }) {
  const host = useRef<HTMLDivElement>(null)
  const { locale } = useI18n()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const node = host.current

    if (!node) {return}
    let alive = true
    let dispose: (() => void) | undefined
    void Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')]).then(([{ Terminal }, { FitAddon }]) => {
      if (!alive) {return}

      const term = new Terminal({ disableStdin: true, convertEol: true, cursorBlink: false, scrollback: 65536,
        fontFamily: "'JetBrains Mono', 'SF Mono', Menlo, monospace", fontSize: 11 })

      const fit = new FitAddon()

      const refit = () => {
        if (node.clientHeight && node.clientWidth) {fit.fit()}
      }

      const observer = new ResizeObserver(refit)

      dispose = () => {
        observer.disconnect()
        term.dispose()
      }

      term.loadAddon(fit)
      term.open(node)
      observer.observe(node)
      refit()
      term.write(output)
    }).catch(() => {
      if (alive) {setFailed(true)}
    })

    return () => {
      alive = false
      dispose?.()
    }
  }, [output])

  return <div className="min-h-0 flex-1 p-2" data-computer-output ref={host}>
    {failed && computerCopy[locale].unavailable}
  </div>
}
