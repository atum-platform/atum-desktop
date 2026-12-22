import { randomBytes, randomUUID } from 'node:crypto'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { BrowserWindow, type IpcMain, type IpcMainInvokeEvent, net, session } from 'electron'

import type { DesktopLocale } from '../../shared/desktop-locale'
import type { MatrixIdentity, MatrixSdkCommand } from '../../shared/matrix'
import type {
  MatrixApprovalView,
  MatrixRecoveryKey,
  MatrixVerification
} from '../../shared/matrix-security'
import {
  MATRIX_SECURITY_SHEET_URL,
  type MatrixSecuritySheetOpenResult,
  type MatrixSecuritySheetView,
  parseMatrixSecuritySheetActionRequest,
  parseMatrixSecuritySheetIntent,
  sameSecuritySheetOwner,
  MATRIX_SECURITY_SHEET_CHANNELS as sheetChannel
} from '../../shared/matrix-security-sheet'

import { requireMatrixCaller } from './ipc-policy'

/** Strict CSP for the isolated local security sheet: zero network, zero remote assets, zero frames. */
export function matrixSecuritySheetCsp(): string {
  return "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'none'; font-src 'none'; media-src 'none'; connect-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'"
}

/** Allowed asset paths under `atum-matrix://security-sheet/...`. */
const ALLOWED_SHEET_ASSETS = new Set(['matrix-security-sheet.html', 'matrix-security-sheet.js'])

const KEY_OPERATION_TTL_MS = 120_000
const INTERACTIVE_OPERATION_TTL_MS = 10 * 60_000

export interface MatrixSecuritySheetPorts {
  assetsDir: string
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  parentWindow(): BrowserWindow | null
  currentOwner(): MatrixIdentity | null
  isClosing(): boolean
  isReady(): boolean
  locale(): DesktopLocale
  /** Read kept recovery key from main's vault (never passed to normal UI). */
  keptRecoveryKey(owner: MatrixIdentity): { key: string; custody?: 'device' } | undefined
  /** Mark kept recovery key written down in vault & account store. */
  markRecoveryWritten(owner: MatrixIdentity): void
  /** Dispatch a privileged security command directly to the live human SDK host. */
  sdkCommand(owner: MatrixIdentity, command: MatrixSdkCommand, timeoutMs?: number): Promise<unknown>
  /** Live verification view from the human SDK (excluding enrollment-bound native SAS). */
  liveVerification(owner: MatrixIdentity): { verification: MatrixVerification; peerLabel: string } | undefined
  /** Live approval view from `deviceApproval` (full numbers/choices for the sheet only). */
  approvalBinding?(): string | undefined
  liveApproval(owner: MatrixIdentity): MatrixApprovalView | undefined
  /** Whether the kept key is stale (changed from another device). */
  isKeyStale(owner: MatrixIdentity): boolean
  /** Device approval operations owned by main. */
  approval: {
    accept(): Promise<void>
    pick(index: 0 | 1 | 2 | null): Promise<string | undefined>
    confirm(): Promise<void>
    decline(): Promise<string | undefined>
    signOutDevice(): Promise<void>
    retry(): Promise<void>
    dismiss(): void
  }
  onStateChanged(): void
  /** Optional custom BrowserWindow constructor for tests. */
  createWindow?: (options: Electron.BrowserWindowConstructorOptions) => BrowserWindow
  /** Optional clock for deterministic expiry tests. */
  now?: () => number
}

interface ActiveSheetSession {
  token: string
  operationId: string
  owner: MatrixIdentity
  kind: MatrixSecuritySheetView['kind']
  expiresAt: number
  window: BrowserWindow
  partition: string
  mainFrame: unknown
  /** Transient key state kept in main memory only for this bound sheet session. */
  revealedKey?: string
  shownAt?: number
  created?: { id: string; key: string; shownAt: number }
  approvalBinding?: string
  verificationId?: string
  pending: boolean
  done: boolean
  error?: string
  expiryTimer?: ReturnType<typeof setTimeout>
}

/**
 * Main-owned controller for the isolated local security sheet (C4B-1 §3.1).
 *
 * All secret-bearing interactions (`recoveryReveal`, write-down, `recoveryCreateKey`,
 * `recoverySetUp`, `recoveryDiscard`, `recoveryRestore`, SAS verification compare/respond,
 * and device approval numbers/choices) execute strictly inside this dedicated ephemeral modal
 * BrowserWindow, bound to its exact current main frame, owner, device, operation, token, and
 * expiry. Normal UI receives only open/cancel intent and safe status.
 */
export class MatrixSecuritySheetController {
  private active: ActiveSheetSession | null = null
  private registered = false
  private readonly now: () => number

  constructor(private readonly ports: MatrixSecuritySheetPorts) {
    this.now = ports.now ?? (() => Date.now())
  }

  registerIpc(): void {
    if (this.registered) {
      return
    }

    this.registered = true

    this.ports.ipcMain.handle(sheetChannel.read, event => {
      const current = this.requireBoundSheet(event)

      return this.buildView(current)
    })

    this.ports.ipcMain.handle(sheetChannel.action, async (event, rawRequest: unknown) => {
      const parsed = parseMatrixSecuritySheetActionRequest(rawRequest)
      const current = this.requireBoundSheet(event, parsed.token, parsed.operationId)

      return this.handleAction(current, parsed.action)
    })

    this.ports.ipcMain.handle(sheetChannel.close, (event, raw?: { token?: unknown; operationId?: unknown }) => {
      if (typeof raw?.token !== 'string' || typeof raw.operationId !== 'string') {
        throw new Error('matrix_ipc_denied')
      }
      const current = this.requireBoundSheet(
        event,
        typeof raw?.token === 'string' ? raw.token : undefined,
        typeof raw?.operationId === 'string' ? raw.operationId : undefined
      )

      this.destroySession(current, 'dismissed')

      return null
    })
  }

  dispose(): void {
    this.cancel('disposed')

    if (this.registered) {
      this.registered = false
      this.ports.ipcMain.removeHandler(sheetChannel.read)
      this.ports.ipcMain.removeHandler(sheetChannel.action)
      this.ports.ipcMain.removeHandler(sheetChannel.close)
    }
  }

  isOpen(): boolean {
    return Boolean(this.active)
  }

  /** A queued write must still belong to this operation even if the same owner reopens the sheet. */
  currentOperation(owner: MatrixIdentity): string | undefined {
    const current = this.active

    return current && this.now() < current.expiresAt && sameSecuritySheetOwner(current.owner, owner) &&
      sameSecuritySheetOwner(this.ports.currentOwner(), owner) ? current.operationId : undefined
  }

  /** Called by main whenever SDK security/approval/owner state changes. */
  sync(): void {
    const current = this.active

    if (!current) {
      return
    }

    const owner = this.ports.currentOwner()

    if (this.ports.isClosing() || !sameSecuritySheetOwner(owner, current.owner) || this.now() >= current.expiresAt) {
      this.destroySession(current, 'stale')

      return
    }

    const view = this.buildView(current)

    if (!view) {
      this.destroySession(current, 'ended')

      return
    }

    if (current.kind === 'verification' || current.kind === 'approval') {
      this.pushView(current, view)
    }
  }

  /** Immediately destroys and clears any active security sheet (cancel, owner change, sign-out, quit). */
  cancel(reason = 'cancelled'): void {
    if (this.active) {
      this.destroySession(this.active, reason)
    }
  }

  /** Opens (or re-focuses) the isolated modal security sheet for one explicit user-requested intent. */
  async open(rawIntent: unknown): Promise<MatrixSecuritySheetOpenResult> {
    const intent = parseMatrixSecuritySheetIntent(rawIntent)
    const owner = this.ports.currentOwner()

    if (this.ports.isClosing() || !owner) {
      return { status: 'unavailable', code: 'matrix_not_ready' }
    }

    // Validate preconditions before opening the window.
    let revealedKey: string | undefined
    let shownAt: number | undefined
    let verificationId: string | undefined
    let ttlMs = INTERACTIVE_OPERATION_TTL_MS

    if (intent.kind === 'recoveryWriteDown' || intent.kind === 'recoveryShow') {
      const kept = this.ports.keptRecoveryKey(owner)

      if (!kept) {
        return { status: 'unavailable', code: 'matrix_recovery_unavailable' }
      }

      revealedKey = kept.key
      shownAt = this.now()
      ttlMs = KEY_OPERATION_TTL_MS
    } else if (intent.kind === 'recoveryCreate') {
      if (!this.ports.isReady()) {
        return { status: 'unavailable', code: 'matrix_not_ready' }
      }

      ttlMs = KEY_OPERATION_TTL_MS
    } else if (intent.kind === 'recoveryRestore') {
      if (!this.ports.isReady()) {
        return { status: 'unavailable', code: 'matrix_not_ready' }
      }
    } else if (intent.kind === 'verification') {
      const live = this.ports.liveVerification(owner)

      if (!live || (intent.id && live.verification.id !== intent.id)) {
        return { status: 'unavailable', code: 'matrix_verification_unavailable' }
      }

      verificationId = live.verification.id
    } else if (intent.kind === 'approval') {
      const approval = this.ports.liveApproval(owner)

      if (!approval) {
        return { status: 'unavailable', code: 'matrix_approval_unavailable' }
      }
    }

    // Replace any existing sheet session cleanly before opening a new one.
    if (this.active) {
      this.destroySession(this.active, 'replaced')
    }

    const token = randomBytes(24).toString('hex')
    const operationId = randomUUID()
    const partition = `atum-security-sheet-${randomBytes(16).toString('hex')}`
    const parent = this.ports.parentWindow()
    if (!parent || parent.isDestroyed()) {
      return { status: 'unavailable', code: 'matrix_security_sheet_closed' }
    }
    const createWindow = this.ports.createWindow ?? (options => new BrowserWindow(options))

    const window = createWindow({
      width: 480,
      height: 520,
      minWidth: 420,
      minHeight: 400,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      show: false,
      title: 'Atum Security',
      parent, modal: true,
      webPreferences: {
        preload: path.join(this.ports.assetsDir, 'matrix-security-sheet-preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        devTools: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        navigateOnDragDrop: false,
        spellcheck: false,
        partition
      }
    })

    const expiresAt = this.now() + ttlMs
    const activeSession: ActiveSheetSession = {
      token,
      operationId,
      owner: { userId: owner.userId, deviceId: owner.deviceId },
      kind: intent.kind,
      expiresAt,
      window,
      partition,
      mainFrame: null,
      revealedKey,
      shownAt,
      verificationId,
      approvalBinding: intent.kind === 'approval' ? this.ports.approvalBinding?.() : undefined,
      pending: false,
      done: false
    }

    this.active = activeSession
    this.armExpiry(activeSession, ttlMs)

    try {
      await this.lockSheetWindow(activeSession)
      await window.loadURL(MATRIX_SECURITY_SHEET_URL)

      if (this.active !== activeSession || window.isDestroyed()) {
        return { status: 'unavailable', code: 'matrix_security_sheet_closed' }
      }

      // Bind strictly to the committed main frame after load.
      activeSession.mainFrame = window.webContents.mainFrame

      if (window.webContents.mainFrame.url !== MATRIX_SECURITY_SHEET_URL) {
        this.destroySession(activeSession, 'url_mismatch')

        return { status: 'unavailable', code: 'matrix_security_sheet_denied' }
      }

      if (intent.kind === 'recoveryCreate') {
        await this.createRecoveryKeyInSheet(activeSession)
      }

      if (this.active !== activeSession || window.isDestroyed()) {
        return { status: 'unavailable', code: 'matrix_security_sheet_closed' }
      }

      const view = this.buildView(activeSession)
      if (!view || !sameSecuritySheetOwner(this.ports.currentOwner(), owner) || this.now() >= activeSession.expiresAt) {
        this.destroySession(activeSession, 'stale')
        return { status: 'unavailable', code: 'matrix_security_sheet_closed' }
      }
      this.pushView(activeSession, view)

      window.show()
      window.focus()

      return { status: 'opened', operationId }
    } catch {
      this.destroySession(activeSession, 'load_failed')

      return { status: 'unavailable', code: 'matrix_security_sheet_failed' }
    }
  }

  private armExpiry(current: ActiveSheetSession, ttlMs: number): void {
    clearTimeout(current.expiryTimer)
    current.expiryTimer = setTimeout(() => {
      if (this.active === current) {
        this.destroySession(current, 'expired')
      }
    }, Math.max(1, ttlMs))
    current.expiryTimer.unref?.()
  }

  private async lockSheetWindow(current: ActiveSheetSession): Promise<void> {
    const { window, partition } = current
    const contents = window.webContents
    const sheetSession = session.fromPartition(partition)

    sheetSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    sheetSession.setPermissionCheckHandler(() => false)
    sheetSession.on('will-download', event => event.preventDefault())
    sheetSession.webRequest.onBeforeRequest((details, callback) => {
      try {
        const parsed = new URL(details.url)
        const relative = decodeURIComponent(parsed.pathname).replace(/^\//, '')
        const allowed =
          parsed.protocol === 'atum-matrix:' &&
          parsed.host === 'security-sheet' &&
          ALLOWED_SHEET_ASSETS.has(relative)

        callback({ cancel: !allowed })
      } catch {
        callback({ cancel: true })
      }
    })

    if (!(await sheetSession.protocol.isProtocolHandled('atum-matrix'))) {
      sheetSession.protocol.handle('atum-matrix', async request => {
        const parsed = new URL(request.url)

        if (parsed.host !== 'security-sheet' || !['GET', 'HEAD'].includes(request.method)) {
          return new Response(null, { status: 403 })
        }

        const relative = decodeURIComponent(parsed.pathname).replace(/^\//, '')

        if (!ALLOWED_SHEET_ASSETS.has(relative)) {
          return new Response(null, { status: 404 })
        }

        const target = path.resolve(this.ports.assetsDir, relative)

        if (!target.startsWith(`${path.resolve(this.ports.assetsDir)}${path.sep}`)) {
          return new Response(null, { status: 404 })
        }

        const response = await net.fetch(pathToFileURL(target).href)
        const headers = new Headers(response.headers)
        headers.set('Content-Security-Policy', matrixSecuritySheetCsp())
        headers.set('X-Content-Type-Options', 'nosniff')

        return new Response(response.body, { status: response.status, headers })
      })
    }

    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', event => event.preventDefault())
    contents.on('will-redirect', event => event.preventDefault())
    contents.on('will-attach-webview', event => event.preventDefault())
    let initialNavigation = true
    contents.on('did-start-navigation', details => {
      if (!details.isMainFrame) {return}
      if (!initialNavigation || details.url !== MATRIX_SECURITY_SHEET_URL) {
        this.destroySession(current, 'reloaded')
      }
      initialNavigation = false
    })
    contents.on('did-navigate', (_event, targetUrl) => {
      if (targetUrl !== MATRIX_SECURITY_SHEET_URL) {
        this.destroySession(current, 'unexpected_navigation')
      } else if (current.mainFrame !== null && contents.mainFrame !== current.mainFrame) {
        // Reloading the sheet creates a new frame: destroy and clear immediately (§3.1).
        this.destroySession(current, 'reloaded')
      }
    })
    contents.on('did-navigate-in-page', (_event, targetUrl) => {
      if (targetUrl !== MATRIX_SECURITY_SHEET_URL) {
        this.destroySession(current, 'unexpected_in_page_navigation')
      }
    })
    contents.on('did-fail-load', () => this.destroySession(current, 'load_failed'))
    contents.on('render-process-gone', () => this.destroySession(current, 'renderer_gone'))
    contents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault()
        this.destroySession(current, 'escape')
      }
    })
    window.on('closed', () => {
      if (this.active === current) {
        this.destroySession(current, 'closed')
      }
    })
  }

  private requireBoundSheet(
    event: IpcMainInvokeEvent,
    token?: string,
    operationId?: string
  ): ActiveSheetSession {
    const current = this.active

    if (!current || current.window.isDestroyed()) {
      throw new Error('matrix_ipc_denied')
    }

    requireMatrixCaller(event, current.window.webContents, MATRIX_SECURITY_SHEET_URL)

    if (current.mainFrame !== null && event.senderFrame !== current.mainFrame) {
      this.destroySession(current, 'frame_mismatch')
      throw new Error('matrix_ipc_denied')
    }

    if (this.ports.isClosing() || !sameSecuritySheetOwner(this.ports.currentOwner(), current.owner)) {
      this.destroySession(current, 'owner_changed')
      throw new Error('matrix_security_sheet_stale')
    }

    if (this.now() >= current.expiresAt) {
      this.destroySession(current, 'expired')
      throw new Error('matrix_security_sheet_expired')
    }

    if (token !== undefined && token !== current.token) {
      throw new Error('matrix_ipc_denied')
    }

    if (operationId !== undefined && operationId !== current.operationId) {
      throw new Error('matrix_security_sheet_stale')
    }

    if (!this.buildView(current)) {
      this.destroySession(current, 'stale')
      throw new Error('matrix_security_sheet_stale')
    }

    return current
  }

  private buildView(current: ActiveSheetSession): MatrixSecuritySheetView | null {
    const base = {
      version: 1 as const,
      token: current.token,
      operationId: current.operationId,
      expiresAt: current.expiresAt,
      locale: this.ports.locale(),
      pending: current.pending,
      ...(current.error ? { error: current.error } : {})
    }

    switch (current.kind) {
      case 'recoveryWriteDown':
      case 'recoveryShow':
        if (!current.revealedKey || current.revealedKey !== this.ports.keptRecoveryKey(current.owner)?.key) {
          return null
        }

        return {
          ...base,
          kind: current.kind,
          key: current.revealedKey,
          shownAt: current.shownAt ?? this.now()
        }
      case 'recoveryCreate':
        return {
          ...base,
          kind: 'recoveryCreate',
          ...(current.created ? { created: current.created } : {}),
          ...(current.done ? { done: true } : {})
        }
      case 'recoveryRestore':
        return {
          ...base,
          kind: 'recoveryRestore',
          ...(this.ports.isKeyStale(current.owner) ? { keyStale: true as const } : {}),
          ...(current.done ? { done: true } : {})
        }
      case 'verification': {
        const live = this.ports.liveVerification(current.owner)

        if (!live || (current.verificationId && live.verification.id !== current.verificationId)) {
          return null
        }

        return {
          ...base,
          kind: 'verification',
          verification: live.verification,
          peerLabel: live.peerLabel
        }
      }
      case 'approval': {
        const approval = this.ports.liveApproval(current.owner)

        if (!approval || this.ports.approvalBinding?.() !== current.approvalBinding) {
          return null
        }

        return {
          ...base,
          kind: 'approval',
          approval
        }
      }
    }
  }

  private pushView(current: ActiveSheetSession, view: MatrixSecuritySheetView | null): void {
    if (this.active !== current || current.window.isDestroyed()) {
      return
    }

    try {
      current.window.webContents.send(sheetChannel.changed, view)
    } catch {
      // Window may be tearing down.
    }
  }

  private async createRecoveryKeyInSheet(current: ActiveSheetSession): Promise<void> {
    current.pending = true
    current.error = undefined

    try {
      const made = (await this.ports.sdkCommand(current.owner, { kind: 'recoveryCreateKey' }, 60_000)) as MatrixRecoveryKey

      if (this.active !== current || !made?.id || !made?.key) {
        void this.ports.sdkCommand(current.owner, { kind: 'recoveryDiscard' }, 15_000).catch(() => {})

        return
      }

      const shownAt = this.now()
      current.created = { id: made.id, key: made.key, shownAt }
      current.expiresAt = shownAt + KEY_OPERATION_TTL_MS
      this.armExpiry(current, KEY_OPERATION_TTL_MS)
    } catch {
      if (this.active === current) {
        current.error = 'matrix_recovery_create_failed'
      }
    } finally {
      if (this.active === current) {
        current.pending = false
      }
    }
  }

  private async handleAction(
    current: ActiveSheetSession,
    action: ReturnType<typeof parseMatrixSecuritySheetActionRequest>['action']
  ): Promise<MatrixSecuritySheetView | null> {
    if (current.pending) {
      throw new Error('matrix_security_sheet_busy')
    }

    current.pending = true
    current.error = undefined
    this.pushView(current, this.buildView(current))

    try {
      switch (action.kind) {
        case 'recoveryWritten': {
          if (current.kind !== 'recoveryWriteDown') {
            throw new Error('matrix_security_sheet_invalid')
          }

          this.ports.markRecoveryWritten(current.owner)
          this.ports.onStateChanged()
          this.destroySession(current, 'completed')

          return null
        }

        case 'recoveryCreateKey': {
          if (current.kind !== 'recoveryCreate') {
            throw new Error('matrix_security_sheet_invalid')
          }

          current.pending = false
          await this.createRecoveryKeyInSheet(current)

          const next = this.buildView(current)
          this.pushView(current, next)

          return next
        }

        case 'recoverySetUp': {
          if (current.kind !== 'recoveryCreate' || !current.created || current.created.id !== action.id) {
            throw new Error('matrix_security_sheet_invalid')
          }

          const id = current.created.id
          current.created = undefined
          await this.ports.sdkCommand(current.owner, { kind: 'recoverySetUp', id }, 60_000)

          if (this.active === current) {
            current.done = true
            this.ports.onStateChanged()
            this.destroySession(current, 'completed')
          }

          return null
        }

        case 'recoveryDiscard': {
          if (current.kind !== 'recoveryCreate') {
            throw new Error('matrix_security_sheet_invalid')
          }

          current.created = undefined
          await this.ports.sdkCommand(current.owner, { kind: 'recoveryDiscard' }, 15_000).catch(() => {})
          this.destroySession(current, 'discarded')

          return null
        }

        case 'recoveryRestore': {
          if (current.kind !== 'recoveryRestore') {
            throw new Error('matrix_security_sheet_invalid')
          }

          const normalized = action.key.replace(/\s+/g, ' ').trim()
          await this.ports.sdkCommand(current.owner, { kind: 'recoveryRestore', key: normalized }, 60_000)

          if (this.active === current) {
            current.done = true
            this.ports.onStateChanged()
            this.destroySession(current, 'completed')
          }

          return null
        }

        case 'verificationRespond': {
          if (current.kind !== 'verification') {
            throw new Error('matrix_security_sheet_invalid')
          }

          const live = this.ports.liveVerification(current.owner)

          if (!live || current.verificationId !== action.id || live.verification.id !== action.id) {
            throw new Error('matrix_verification_stale')
          }

          await this.ports.sdkCommand(
            current.owner,
            { kind: 'verificationRespond', id: action.id, action: action.action },
            30_000
          )

          if (action.action === 'cancel' || action.action === 'mismatch') {
            this.destroySession(current, 'completed')

            return null
          }

          break
        }

        case 'switchToRestore': {
          if (current.kind !== 'approval') {
            throw new Error('matrix_security_sheet_invalid')
          }

          current.kind = 'recoveryRestore'
          current.expiresAt = this.now() + INTERACTIVE_OPERATION_TTL_MS
          this.armExpiry(current, INTERACTIVE_OPERATION_TTL_MS)
          break
        }

        case 'approvalAccept':
          if (current.kind !== 'approval') {
            throw new Error('matrix_security_sheet_invalid')
          }

          await this.ports.approval.accept()
          break

        case 'approvalPick':
          if (current.kind !== 'approval') {
            throw new Error('matrix_security_sheet_invalid')
          }

          await this.ports.approval.pick(action.index)
          break

        case 'approvalConfirm':
          if (current.kind !== 'approval') {
            throw new Error('matrix_security_sheet_invalid')
          }

          await this.ports.approval.confirm()
          break

        case 'approvalDecline':
          if (current.kind !== 'approval') {
            throw new Error('matrix_security_sheet_invalid')
          }

          await this.ports.approval.decline()
          break

        case 'approvalSignOut':
          if (current.kind !== 'approval') {
            throw new Error('matrix_security_sheet_invalid')
          }

          await this.ports.approval.signOutDevice()
          break

        case 'approvalRetry':
          if (current.kind !== 'approval') {
            throw new Error('matrix_security_sheet_invalid')
          }

          await this.ports.approval.retry()
          break

        case 'approvalDismiss':
          if (current.kind !== 'approval') {
            throw new Error('matrix_security_sheet_invalid')
          }

          this.ports.approval.dismiss()
          this.destroySession(current, 'dismissed')

          return null
      }

      if (this.active !== current) {
        return null
      }

      current.pending = false
      const view = this.buildView(current)
      this.pushView(current, view)

      return view
    } catch (error) {
      if (this.active === current) {
        current.pending = false
        current.error =
          error instanceof Error && /^matrix_[a-z0-9_]{1,64}$/.test(error.message)
            ? error.message
            : 'matrix_operation_failed'
        const view = this.buildView(current)
        this.pushView(current, view)

        return view
      }

      return null
    }
  }

  private destroySession(current: ActiveSheetSession, _reason: string): void {
    clearTimeout(current.expiryTimer)
    current.expiryTimer = undefined

    const hadUnconfirmedCreate = current.kind === 'recoveryCreate' && Boolean(current.created)
    const owner = current.owner

    // Zero/drop transient secrets immediately.
    current.revealedKey = undefined
    current.created = undefined
    current.mainFrame = null

    if (this.active === current) {
      this.active = null
    }

    if (hadUnconfirmedCreate && !this.ports.isClosing() && sameSecuritySheetOwner(this.ports.currentOwner(), owner)) {
      void this.ports.sdkCommand(owner, { kind: 'recoveryDiscard' }, 15_000).catch(() => {})
    }

    if (!current.window.isDestroyed()) {
      try {
        current.window.destroy()
      } catch {
        // Already destroyed.
      }
    }

    // Clear ephemeral partition storage/cache asynchronously without blocking teardown.
    try {
      const sheetSession = session.fromPartition(current.partition)
      void sheetSession.clearStorageData().catch(() => {})
      void sheetSession.clearCache().catch(() => {})
    } catch {
      // Ephemeral session already gone.
    }
  }
}
