import { matrixApprovalCopy } from '../../shared/matrix-approval-copy'
import type { MatrixApprovalNumbers } from '../../shared/matrix-security'
import type {
  MatrixSecuritySheetAction,
  MatrixSecuritySheetBridge,
  MatrixSecuritySheetView
} from '../../shared/matrix-security-sheet'

declare global {
  interface Window {
    atumSecuritySheet?: MatrixSecuritySheetBridge
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string>,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)

  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      node.setAttribute(key, value)
    }
  }

  if (text !== undefined) {
    node.textContent = text
  }

  return node
}

function formatNumbers(numbers: MatrixApprovalNumbers): string {
  return numbers.map(value => String(value).padStart(4, '0')).join(' · ')
}

function formatRemaining(expiresAt: number): string {
  const left = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1_000))

  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
}

export function mountSecuritySheet(): void {
  const root = document.getElementById('root')
  const bridge = window.atumSecuritySheet

  if (!root || !bridge) {
    return
  }

  let currentView: MatrixSecuritySheetView | null = null
  let checked = false
  let restoreInput = ''
  let countdownTimer: ReturnType<typeof setInterval> | undefined
  let countdownVisibilityHandler: (() => void) | undefined

  const pauseCountdown = () => {
    if (countdownTimer !== undefined) {
      clearInterval(countdownTimer)
      countdownTimer = undefined
    }
  }

  const clearCountdown = () => {
    pauseCountdown()

    if (countdownVisibilityHandler) {
      document.removeEventListener('visibilitychange', countdownVisibilityHandler)
      countdownVisibilityHandler = undefined
    }
  }

  const startCountdown = (element: HTMLElement, expiresAt: number) => {
    clearCountdown()

    const tick = (): boolean => {
      const remaining = expiresAt - Date.now()
      element.textContent = `Hidden in ${formatRemaining(expiresAt)}`

      if (remaining <= 0) {
        clearCountdown()

        return false
      }

      return true
    }

    const arm = () => {
      if (!document.hidden && countdownTimer === undefined) {
        countdownTimer = setInterval(tick, 1_000)
      }
    }

    if (!tick()) {
      return
    }

    countdownVisibilityHandler = () => {
      if (document.hidden) {
        pauseCountdown()

        return
      }

      if (tick()) {
        arm()
      }
    }

    document.addEventListener('visibilitychange', countdownVisibilityHandler)
    arm()
  }

  window.addEventListener('beforeunload', clearCountdown, { once: true })

  const dispatch = (action: MatrixSecuritySheetAction) => {
    if (!currentView) {
      return
    }

    const request = {
      version: 1 as const,
      token: currentView.token,
      operationId: currentView.operationId,
      action
    }

    void bridge
      .action(request)
      .then(next => {
        if (next) {
          render(next)
        }
      })
      .catch(() => {})
  }

  const close = () => {
    void bridge.close(currentView?.token, currentView?.operationId).catch(() => {})
  }

  const render = (view: MatrixSecuritySheetView | null) => {
    if (currentView && JSON.stringify(view) === JSON.stringify(currentView)) {return}
    currentView = view
    clearCountdown()
    root.replaceChildren()

    if (!view) {
      root.append(el('p', { role: 'status' }, 'Security sheet closed.'))

      return
    }

    const locale = view.locale === 'vi' || view.locale === 'ja' || view.locale === 'zh' || view.locale === 'zh-hant'
      ? view.locale
      : 'en'
    const approvalCopy = matrixApprovalCopy(locale)

    root.setAttribute('data-security-sheet-kind', view.kind)
    root.setAttribute('data-security-sheet-op', view.operationId)

    if (view.kind === 'recoveryWriteDown' || view.kind === 'recoveryShow') {
      root.append(el('h1', undefined, view.kind === 'recoveryWriteDown' ? 'Write down your recovery key' : 'Recovery key'))
      const countdown = el('span', { class: 'countdown', 'data-sheet-countdown': '' }, `Hidden in ${formatRemaining(view.expiresAt)}`)
      root.append(countdown)
      startCountdown(countdown, view.expiresAt)

      const keyArea = el('textarea', {
        'aria-label': 'Recovery key',
        autocomplete: 'off',
        readonly: '',
        rows: '3',
        spellcheck: 'false',
        'data-sheet-recovery-key': ''
      })
      keyArea.value = view.key
      root.append(keyArea)

      const actions = el('div', { class: 'actions' })
      const copyBtn = el('button', { class: 'secondary', type: 'button' }, 'Copy')
      copyBtn.onclick = () => {
        void navigator.clipboard?.writeText(view.key).catch(() => {})
      }
      actions.append(copyBtn)

      if (view.kind === 'recoveryWriteDown') {
        const label = el('label', { class: 'check' })
        const box = el('input', { type: 'checkbox', 'data-sheet-written-check': '' })
        box.checked = checked
        label.append(box, document.createTextNode("I've written it down"))
        root.append(label)

        const doneBtn = el('button', { class: 'primary', type: 'button', 'data-sheet-written-confirm': '' }, 'Done')
        doneBtn.disabled = view.pending || !checked
        box.onchange = () => {
          checked = box.checked
          doneBtn.disabled = view.pending || !checked
        }
        doneBtn.onclick = () => dispatch({ kind: 'recoveryWritten' })
        actions.append(doneBtn)

        const cancelBtn = el('button', { class: 'text', type: 'button', 'data-sheet-cancel': '' }, 'Cancel')
        cancelBtn.disabled = view.pending
        cancelBtn.onclick = close
        actions.append(cancelBtn)
      } else {
        const doneBtn = el('button', { class: 'primary', type: 'button', 'data-sheet-close': '' }, 'Done')
        doneBtn.onclick = close
        actions.append(doneBtn)
      }

      root.append(actions)
    } else if (view.kind === 'recoveryCreate') {
      root.append(el('h1', undefined, 'Set up recovery key'))

      if (view.created) {
        const countdown = el('span', { class: 'countdown', 'data-sheet-countdown': '' }, `Hidden in ${formatRemaining(view.expiresAt)}`)
        root.append(countdown)
        startCountdown(countdown, view.expiresAt)

        const keyArea = el('textarea', {
          'aria-label': 'Recovery key',
          autocomplete: 'off',
          readonly: '',
          rows: '3',
          spellcheck: 'false',
          'data-sheet-recovery-key': ''
        })
        keyArea.value = view.created.key
        root.append(keyArea)

        const label = el('label', { class: 'check' })
        const box = el('input', { type: 'checkbox', 'data-sheet-saved-check': '' })
        box.checked = checked
        label.append(box, document.createTextNode("I've saved this recovery key"))
        root.append(label)

        const actions = el('div', { class: 'actions' })
        const setupBtn = el('button', { class: 'primary', type: 'button', 'data-sheet-setup-confirm': '' }, 'Turn on recovery')
        setupBtn.disabled = view.pending || !checked
        box.onchange = () => {
          checked = box.checked
          setupBtn.disabled = view.pending || !checked
        }
        setupBtn.onclick = () => dispatch({ kind: 'recoverySetUp', id: view.created!.id })

        const cancelBtn = el('button', { class: 'text', type: 'button', 'data-sheet-cancel': '' }, 'Cancel')
        cancelBtn.disabled = view.pending
        cancelBtn.onclick = () => dispatch({ kind: 'recoveryDiscard' })
        actions.append(setupBtn, cancelBtn)
        root.append(actions)
      } else {
        root.append(el('p', { role: 'status' }, view.pending ? 'Generating recovery key…' : 'Ready to create recovery key.'))
        const actions = el('div', { class: 'actions' })
        const retryBtn = el('button', { class: 'primary', type: 'button' }, 'Create key')
        retryBtn.disabled = view.pending
        retryBtn.onclick = () => dispatch({ kind: 'recoveryCreateKey' })
        const cancelBtn = el('button', { class: 'text', type: 'button', 'data-sheet-cancel': '' }, 'Cancel')
        cancelBtn.onclick = close
        actions.append(retryBtn, cancelBtn)
        root.append(actions)
      }
    } else if (view.kind === 'recoveryRestore') {
      root.append(el('h1', undefined, 'Unlock with recovery key'))

      if (view.keyStale) {
        root.append(el('p', { role: 'status', 'data-sheet-key-stale': '' }, approvalCopy.keyStale))
      }

      const form = el('form')
      const input = el('input', {
        'aria-label': 'Recovery key',
        autocomplete: 'off',
        placeholder: 'Recovery key',
        type: 'password',
        'data-sheet-restore-input': ''
      })
      input.value = restoreInput
      input.disabled = view.pending
      const submitBtn = el('button', { class: 'primary', type: 'submit', 'data-sheet-restore-submit': '' }, 'Unlock')
      submitBtn.disabled = view.pending || !restoreInput.trim()

      input.oninput = () => {
        restoreInput = input.value
        submitBtn.disabled = view.pending || !restoreInput.trim()
      }

      form.onsubmit = event => {
        event.preventDefault()
        const value = restoreInput.replace(/\s+/g, ' ').trim()

        if (!value) {
          return
        }

        restoreInput = ''
        input.value = ''
        dispatch({ kind: 'recoveryRestore', key: value })
      }

      const actions = el('div', { class: 'actions' })
      const cancelBtn = el('button', { class: 'text', type: 'button', 'data-sheet-cancel': '' }, 'Cancel')
      cancelBtn.disabled = view.pending
      cancelBtn.onclick = close
      actions.append(submitBtn, cancelBtn)
      form.append(input, actions)
      root.append(form)
    } else if (view.kind === 'verification') {
      const req = view.verification
      root.append(el('h1', undefined, 'Device verification'))
      root.append(el('p', undefined, view.peerLabel))

      if (req.state === 'compare') {
        if (req.emoji?.length === 7) {
          const list = el('ol', { class: 'emoji-list', 'data-sheet-sas-emoji': '' })

          for (const [symbol, description] of req.emoji) {
            const li = el('li', { class: 'emoji-item' })
            li.append(el('span', { class: 'emoji-symbol', 'aria-hidden': 'true' }, symbol), el('span', undefined, description))
            list.append(li)
          }

          root.append(list)
        }

        if (req.decimals?.length === 3) {
          root.append(el('div', { class: 'sas-code', 'data-sheet-sas-decimals': '' }, req.decimals.join(' · ')))
        }
      } else {
        root.append(
          el(
            'p',
            { role: 'status' },
            req.state === 'done' ? 'Verified' : req.state === 'cancelled' ? 'Verification cancelled' : 'Waiting…'
          )
        )
      }

      const actions = el('div', { class: 'actions' })

      if (req.incoming && req.state === 'requested') {
        const acceptBtn = el('button', { class: 'primary', type: 'button', 'data-sheet-verify-accept': '' }, 'Accept')
        acceptBtn.disabled = view.pending
        acceptBtn.onclick = () => dispatch({ kind: 'verificationRespond', id: req.id, action: 'accept' })
        actions.append(acceptBtn)
      }

      if (req.state === 'ready') {
        const startBtn = el('button', { class: 'primary', type: 'button', 'data-sheet-verify-start': '' }, 'Start')
        startBtn.disabled = view.pending
        startBtn.onclick = () => dispatch({ kind: 'verificationRespond', id: req.id, action: 'start' })
        actions.append(startBtn)
      }

      if (req.state === 'compare') {
        const hasSet = req.decimals?.length === 3 || req.emoji?.length === 7
        const confirmBtn = el('button', { class: 'primary', type: 'button', 'data-sheet-verify-confirm': '' }, 'They match')
        confirmBtn.disabled = view.pending || !hasSet
        confirmBtn.onclick = () => dispatch({ kind: 'verificationRespond', id: req.id, action: 'confirm' })

        const mismatchBtn = el('button', { class: 'secondary', type: 'button', 'data-sheet-verify-mismatch': '' }, 'They do not match')
        mismatchBtn.disabled = view.pending
        mismatchBtn.onclick = () => dispatch({ kind: 'verificationRespond', id: req.id, action: 'mismatch' })
        actions.append(confirmBtn, mismatchBtn)
      }

      if (req.state !== 'done' && req.state !== 'cancelled') {
        const cancelBtn = el('button', { class: 'text', type: 'button', 'data-sheet-cancel': '' }, 'Cancel')
        cancelBtn.disabled = view.pending
        cancelBtn.onclick = () => dispatch({ kind: 'verificationRespond', id: req.id, action: 'cancel' })
        actions.append(cancelBtn)
      } else {
        const closeBtn = el('button', { class: 'primary', type: 'button', 'data-sheet-close': '' }, 'Close')
        closeBtn.onclick = close
        actions.append(closeBtn)
      }

      root.append(actions)
    } else if (view.kind === 'approval') {
      const approval = view.approval
      const deviceName = approval.deviceName ?? (approval.role === 'approve' ? approvalCopy.newDevice : approvalCopy.otherDevice)
      root.append(el('h1', undefined, approval.role === 'approve' ? approvalCopy.approveTitle : 'Approve this device'))
      root.append(el('p', undefined, deviceName))

      if (approval.role === 'request') {
        if (approval.state === 'compare' && approval.numbers) {
          root.append(el('p', undefined, approvalCopy.requestCompare(deviceName)))
          root.append(el('div', { class: 'sas-code', 'data-sheet-approval-numbers': '' }, formatNumbers(approval.numbers)))
        } else {
          root.append(el('p', { role: 'status' }, approval.state === 'done' ? approvalCopy.done : approvalCopy.requestWaiting(deviceName)))
        }

        const actions = el('div', { class: 'actions' })

        if (approval.state === 'compare' && approval.confirm) {
          const confirmBtn = el('button', { class: 'primary', type: 'button', 'data-sheet-approval-confirm': '' }, approvalCopy.picked)
          confirmBtn.disabled = view.pending
          confirmBtn.onclick = () => dispatch({ kind: 'approvalConfirm' })
          actions.append(confirmBtn)
        }

        if (['mismatch', 'declined', 'timeout', 'failed'].includes(approval.state)) {
          const retryBtn = el('button', { class: 'primary', type: 'button', 'data-sheet-approval-retry': '' }, approvalCopy.tryAgain)
          retryBtn.disabled = view.pending
          retryBtn.onclick = () => dispatch({ kind: 'approvalRetry' })
          actions.append(retryBtn)
        }

        const useKeyBtn = el('button', { class: 'secondary', type: 'button', 'data-sheet-switch-restore': '' }, approvalCopy.useKey)
        useKeyBtn.disabled = view.pending
        useKeyBtn.onclick = () => dispatch({ kind: 'switchToRestore' })

        const closeBtn = el('button', { class: 'text', type: 'button', 'data-sheet-cancel': '' }, approvalCopy.close)
        closeBtn.onclick = close
        actions.append(useKeyBtn, closeBtn)
        root.append(actions)
      } else {
        if (approval.state === 'asked') {
          root.append(el('p', undefined, approvalCopy.approveAsk))
        } else if (approval.state === 'compare' && approval.choices) {
          root.append(el('p', undefined, approvalCopy.approveBody))
          const choicesEl = el('div', { class: 'choices', role: 'group' })

          approval.choices.forEach((row, index) => {
            const btn = el(
              'button',
              {
                class: 'choice',
                type: 'button',
                'data-sheet-approval-choice': String(index),
                'aria-label': row.map(value => String(value).padStart(4, '0')).join(', ')
              },
              formatNumbers(row)
            )
            btn.disabled = view.pending
            btn.onclick = () => dispatch({ kind: 'approvalPick', index: index as 0 | 1 | 2 })
            choicesEl.append(btn)
          })

          const noneBtn = el('button', { class: 'text', type: 'button', 'data-sheet-approval-none': '' }, approvalCopy.none)
          noneBtn.disabled = view.pending
          noneBtn.onclick = () => dispatch({ kind: 'approvalPick', index: null })
          choicesEl.append(noneBtn)
          root.append(choicesEl)
        } else if (approval.state === 'compare' && approval.picked) {
          root.append(el('p', { role: 'status' }, approvalCopy.approveTapThere(approval.deviceName)))
        } else if (approval.state === 'done') {
          root.append(el('p', { role: 'status' }, approvalCopy.approved(deviceName)))
        } else if (approval.state === 'mismatch') {
          root.append(el('p', { role: 'status' }, approvalCopy.approveMismatch))
        } else if (approval.state === 'declined') {
          root.append(el('p', { role: 'status' }, approvalCopy.approveDeclined))
        } else if (approval.state === 'timeout') {
          root.append(el('p', { role: 'status' }, approvalCopy.timeout))
        } else if (approval.state === 'failed') {
          root.append(
            el(
              'p',
              { role: 'status' },
              approval.failure === 'there'
                ? approvalCopy.approveUnfinished(approval.deviceName)
                : approvalCopy.approveFailed(approval.deviceName)
            )
          )
        } else {
          root.append(el('p', { role: 'status' }, approvalCopy.approveWaiting))
        }

        const actions = el('div', { class: 'actions' })
        const live = ['asked', 'waiting', 'compare', 'unlocking'].includes(approval.state)

        if (live) {
          if (approval.state === 'asked') {
            const acceptBtn = el('button', { class: 'primary', type: 'button', 'data-sheet-approval-accept': '' }, approvalCopy.itsMe)
            acceptBtn.disabled = view.pending
            acceptBtn.onclick = () => dispatch({ kind: 'approvalAccept' })
            actions.append(acceptBtn)
          }

          const declineBtn = el('button', { class: 'text', type: 'button', 'data-sheet-approval-decline': '' }, approvalCopy.notMe)
          declineBtn.disabled = view.pending
          declineBtn.onclick = () => dispatch({ kind: 'approvalDecline' })
          actions.append(declineBtn)
        } else {
          if (approval.state === 'declined' || approval.state === 'mismatch') {
            const signOutBtn = el('button', { class: 'secondary', type: 'button', 'data-sheet-approval-signout': '' }, approvalCopy.signThatOut)
            signOutBtn.disabled = view.pending
            signOutBtn.onclick = () => dispatch({ kind: 'approvalSignOut' })
            actions.append(signOutBtn)
          }

          if (approval.state === 'timeout') {
            const retryBtn = el('button', { class: 'primary', type: 'button', 'data-sheet-approval-retry': '' }, approvalCopy.tryAgain)
            retryBtn.disabled = view.pending
            retryBtn.onclick = () => dispatch({ kind: 'approvalRetry' })
            actions.append(retryBtn)
          }

          const dismissBtn = el('button', { class: 'primary', type: 'button', 'data-sheet-approval-dismiss': '' }, approvalCopy.close)
          dismissBtn.disabled = view.pending
          dismissBtn.onclick = () => dispatch({ kind: 'approvalDismiss' })
          actions.append(dismissBtn)
        }

        root.append(actions)
      }
    }

    if (view.error) {
      root.append(el('p', { class: 'error', role: 'alert', 'data-sheet-error': view.error }, view.error))
    }
  }

  bridge.subscribe(view => render(view))
  void bridge.read().then(view => render(view)).catch(() => render(null))
}

mountSecuritySheet()
