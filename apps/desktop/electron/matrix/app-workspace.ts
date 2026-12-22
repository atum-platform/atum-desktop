import {
  appBotDisclosureVersion,
  type AppCatalog,
  type AppDescriptor,
  appLocalizedCopy,
  parseAppCatalog,
  parseAppDescriptor
} from '../../shared/app-catalog'
import { type MatrixAppHistoryPage, parseMatrixAppHistoryPage } from '../../shared/app-history'
import { decodeAppManage } from '../../shared/app-manage'
import { decodeAppPanel } from '../../shared/app-panel'
import { decodeAppPanelContextGrant } from '../../shared/app-panel-context'
import {
  APP_LAUNCH_V2_PROFILE,
  type AppManifestResponse,
  AppSurfaceError,
  parseAppLaunchIssue,
  parseAppManifestResponse,
  parseBotPanelStatus
} from '../../shared/app-view/protocol'
import { decodeAppStarterChips } from '../../shared/bot-api-chips'
import type { DesktopLocale } from '../../shared/desktop-locale'
import { decodeLookGallery, type LookPackPublished } from '../../shared/look-pack'
import type { MatrixAppMenu, MatrixAppWorkspace } from '../../shared/matrix'
import { appBotOpenRefusal } from '../../shared/matrix-app-bot-failure'
import type { MatrixAppConnection, MatrixAppDisconnectResult, MatrixAppNotSent, MatrixAppWithdrawResult } from '../../shared/matrix-apps'
import type { AppViewController } from '../app-view/controller'

import type { MatrixAccount } from './account'
import type { AppAuthSheetRequest } from './app-auth-sheet'
import { appBotConsentStands } from './app-bots/authority'
import { type AppConnectionBeginOptions, connectionFrom, createAppConnection } from './app-connection'
import { appIcon, type AppIconCache } from './app-icon'
import { appCatalogLogLine, appCatalogPartialLogLine } from './app-link-log'
import type { MatrixLookAssets } from './look-asset'

/**
 * Gaps between background re-reads of a catalog that could not be read. One failed read at launch
 * (the platform answers 503 for the whole list when any one app is momentarily unavailable) used to
 * leave Moon's and Andy's rows, "+" menu and panel dead until the next restart; the last gap repeats.
 */
const CATALOG_RETRY_MS = [5_000, 15_000, 30_000, 60_000, 120_000] as const

/**
 * The catalog is read when the person signs in and after a link changes. A window that stays
 * open for days (the owner's ran three) never saw an app published since, nor a bot that came
 * back, until the next restart. `revalidate` looks again when the window returns to the front,
 * and at most this often: the read is charged to the same hourly bucket as every other app read.
 */
const REVALIDATE_MS = 5 * 60_000

/**
 * Every app read is charged to a per-principal hourly bucket shared by the catalog, manifests,
 * bot status and launches. Renderer snapshot emissions re-ask for the same menu object many
 * times a minute, so one manifest answer serves the "+" menu and the panel for this long, and
 * concurrent asks share a single Shell read.
 */
const WORKSPACE_TTL_MS = 5 * 60_000
const RATE_LIMIT_FALLBACK_MS = 30_000
const RATE_LIMIT_MAX_WAIT_MS = 10 * 60_000

type Scope = { accountKey: string; generation: number }

const same = (a: Scope | null, b: Scope | null) =>
  Boolean(a && b && a.accountKey === b.accountKey && a.generation === b.generation)

/**
 * The last good catalog with one look's answer laid over it. A look can add and update; it
 * can never withdraw. The platform answers 200 with the apps it could read and leaves out one it
 * could not (`matrix-app-workspace.ts`: "one momentarily unreadable app must not blank the whole
 * roster"), and `atum.app-catalog/1` has no tombstone and no completeness marker, so an app the
 * answer leaves out is only unheard from: it stays as last read. The one exception is an app whose
 * slug the answer gives to another id, which is a replacement; it is dropped, and `refresh`
 * withdraws it as it would at sign-in. Previous order is kept; new apps follow in answer order.
 */
function lookedCatalog(
  previous: readonly AppDescriptor[],
  answer: readonly AppDescriptor[]
): { apps: AppDescriptor[]; kept: AppDescriptor[] } {
  const byId = new Map(answer.map(app => [app.app_id, app]))
  const slugs = new Set(answer.map(app => app.app))
  const known = new Set(previous.map(app => app.app_id))
  const kept: AppDescriptor[] = []

  const apps = previous.flatMap(app => {
    const updated = byId.get(app.app_id)

    if (updated) {
      return [updated]
    }

    if (slugs.has(app.app)) {
      return []
    }

    kept.push(app)

    return [app]
  })

  return { apps: [...apps, ...answer.filter(app => !known.has(app.app_id))], kept }
}

const NOT_SENT: MatrixAppNotSent = Object.freeze({ outcome: 'not_sent' })

function errorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
}

/** Always attempt every independent withdrawal, but never conceal a failure. */
async function drainWithdrawals(operations: Array<Promise<unknown> | undefined>) {
  const results = await Promise.allSettled(operations)
  const failed = results.find(result => result.status === 'rejected')

  if (failed?.status === 'rejected') {
    throw failed.reason
  }
}

/** Composition of existing authorities, not another registry/session engine. */
export function createMatrixApps(deps: {
  account: Pick<MatrixAccount, 'readDomain' | 'appScope' | 'appRequest'> &
    Partial<Pick<MatrixAccount, 'lookGalleryRequest'>>
  views: () => AppViewController
  resource: string
  openExternal(url: string): Promise<void>
  /** Production app authentication sheet. Tests/older composition may retain openExternal. */
  openAuthorize?(request: AppAuthSheetRequest): Promise<{ close(): void }>
  locale?(): DesktopLocale
  changed(): void
  catalogChanged(ids: string[]): Promise<unknown>
  stopParticipants?(slug?: string): Promise<void>
  withdrawParticipant?(slug: string): Promise<void>
  reconcileParticipants?(apps: AppDescriptor[], active: () => boolean): Promise<void>
  /** Closed-code main.log lines for the app-link flow (app-link-log.ts). */
  log?(line: string): void
  /** Icons each account fetched once, so later launches show them with no network. */
  iconCache?: { forAccount(accountKey: string): AppIconCache | null }
  /** Separate 64 MiB digest cache and privileged protocol source for look assets. */
  lookAssets?: Pick<MatrixLookAssets, 'adopt' | 'prefetchFull' | 'reset'>
  /** The sign-in browser came back to Atum. */
  returned?(): void
  /** Runs `run` once after `ms`; the returned function cancels it. Without it, a failed catalog read is not retried. */
  schedule?(run: () => void, ms: number): () => void
  /**
   * A fresh read of this account's bot status for an app (atum.app-bot-status/1). The setup
   * card's link confirms by itself only while it shows consent; without it the card's flow
   * never confirms by itself.
   */
  botStatus?(slug: string): Promise<unknown>
  /**
   * Withdraw this account's chat consent for an app (`DELETE …/bot/consent`). `current` is checked
   * again right before the request leaves this Mac; when it no longer holds the request throws
   * `app_surface_cancelled` unsent.
   */
  botRevoke?(slug: string, current: () => boolean): Promise<unknown>
}) {
  let scope: Scope | null = null
  let revision = 0
  let status: MatrixAppWorkspace['state'] = 'loading'
  let apps: AppDescriptor[] = []
  let gallery: LookPackPublished[] = []
  let refreshing = false
  // Settles when the refresh now running finishes, so a post-mutation read can wait it out.
  let refreshDone: Promise<void> | undefined
  // Counts refreshes as they start: a post-mutation read joins only one that started after it.
  let refreshStarts = 0
  let connection: ReturnType<typeof createAppConnection> | undefined
  let resetPending: Promise<void> | undefined
  const icons = new Map<string, string | null>()
  const botIcons = new Map<string, string | null>()
  const appRevisions = new Map<string, number>()
  // An unknown unlink result must not let an old linked catalog undo the
  // person's withdrawal. Only a fresh, explicitly confirmed connection can
  // release this account-local fence; it is not provider account deletion.
  const withdrawn = new Set<string>()
  const confirmed = new Set<string>()
  let cancelRetry: (() => void) | undefined
  let retries = 0
  let botRetries = 0
  let lastCatalogLog = ''
  // When `revalidate` last looked, and how many catalogs `refresh` had adopted by then: a look
  // that another adoption overtook while it read is out of date and is dropped.
  let lastLook = 0
  let adoptions = 0
  let lastPartialLog = ''

  // Keyed by (slug, app id, app version): a new version must never be answered from an old read.
  const workspaceCache = new Map<
    string,
    { at: number; value: { app: AppDescriptor; surface: AppManifestResponse } }
  >()

  const workspaceReads = new Map<string, Promise<{ app: AppDescriptor; surface: AppManifestResponse }>>()
  const botStatusReads = new Map<string, Promise<unknown>>()
  /** The bucket is shared, so the platform's wait applies to every app read this account makes. */
  let readsLimitedUntil = 0

  function clearRetry() {
    cancelRetry?.()
    cancelRetry = undefined
  }

  // A healthy catalog can still report a temporary bot outage. Share one timer for the
  // whole roster and use quiet reads so failures leave other apps and guests alone.
  // After one pass through the delays, normal focus checks and manual Retry still work.
  function scheduleBotRecovery() {
    if (!apps.some(app => app.bot?.state === 'unavailable')) {
      botRetries = 0

      return
    }

    const delay = CATALOG_RETRY_MS[botRetries]

    if (!deps.schedule || cancelRetry || delay === undefined || status !== 'ready' || !active()) {
      return
    }

    const ticket = revision
    cancelRetry = deps.schedule(() => {
      cancelRetry = undefined

      if (ticket !== revision || !active() || refreshing) {
        return
      }

      botRetries++
      void revalidate(true).finally(() => {
        if (ticket === revision && !refreshing) {
          scheduleBotRecovery()
        }
      }).catch(() => {})
    }, Math.max(delay, readsLimitedUntil - Date.now()))
  }

  /** The delay a background re-read was set for, or null when none is (no scheduler, or already pending). */
  function scheduleRetry(): number | null {
    const scheduledFor = deps.account.appScope()

    if (!deps.schedule || cancelRetry || !scheduledFor) {
      return null
    }

    const delay = CATALOG_RETRY_MS[Math.min(retries, CATALOG_RETRY_MS.length - 1)]!
    retries++

    cancelRetry = deps.schedule(() => {
      cancelRetry = undefined

      // The account may have signed out or switched while this waited; reading then would
      // reach a domain this retry was never meant for. The next sign-in reads once itself.
      if (!same(scheduledFor, deps.account.appScope())) {
        return
      }

      void refresh(false, true).catch(() => {})
    }, delay)

    return delay
  }

  /** One line per change of outcome, so a steady outage is a line, not a flood. */
  function logCatalog(result: Parameters<typeof appCatalogLogLine>[0]) {
    const line = appCatalogLogLine(result)
    const key = line.replace(/retry=\S+/u, '')

    if (key !== lastCatalogLog) {
      lastCatalogLog = key
      deps.log?.(line)
    }
  }

  function bumpAppSurfaceAuthority(slug: string) {
    appRevisions.set(slug, (appRevisions.get(slug) ?? 0) + 1)

    for (const key of workspaceCache.keys()) {
      if (key.startsWith(`${slug}\u0000`)) {
        workspaceCache.delete(key)
      }
    }
  }

  function invalidateApp(slug: string) {
    bumpAppSurfaceAuthority(slug)
    connection?.cancel(slug)
    confirmed.delete(slug)
  }

  function requireCurrentApp(slug: string, ticket: number) {
    if (withdrawn.has(slug)) {
      throw new AppSurfaceError('unlinked')
    }

    if ((appRevisions.get(slug) ?? 0) !== ticket) {
      throw new AppSurfaceError('app_version_incompatible')
    }
  }

  /**
   * Durable local withdrawal (erasing the app's browser partition, revoking this Mac's executor
   * enrollment) begins only once the request passes its last binding check at dispatch, so a
   * `not_sent` leaves nothing durable behind (review R2, P1-5). `send` receives the check the
   * account runs right before the request leaves this Mac (`appRequest`/`appBotRequest` `current`):
   * it holds while the dialog's binding holds, and starts the cleanup when it does. A request that
   * settles without reaching that check, other than by a refusal (the grant read failed: the
   * server may be unreachable), still gets its cleanup while the binding holds, since local
   * closure must not depend on the server. A refusal gets none. Each cleanup acts on the owner
   * captured at entry: the participant step runs only while that owner is still this account's.
   */
  async function withdrawAtDispatch<T>(
    owner: Scope,
    current: (() => boolean) | undefined,
    send: (atDispatch: () => boolean) => Promise<T>,
    refused: (settled: PromiseSettledResult<T>) => boolean,
    cleanup: Array<(owner: Scope) => Promise<unknown> | undefined>
  ): Promise<{ sent: PromiseSettledResult<T>; local: PromiseSettledResult<unknown>[] | null }> {
    let local: Promise<PromiseSettledResult<unknown>[]> | undefined
    const start = () => (local ??= Promise.allSettled(cleanup.map(step => Promise.resolve(owner).then(step))))

    const atDispatch = () => {
      const holds = current?.() !== false

      if (holds) {
        void start()
      }

      return holds
    }

    const [sent] = await Promise.allSettled([send(atDispatch)])

    if (!local && !refused(sent) && current?.() !== false) {
      void start()
    }

    return { sent, local: local ? await local : null }
  }

  /** This Mac's participant for an app, withdrawn only while `owner` is still this account's. */
  const withdrawOwnParticipant = (slug: string) => (owner: Scope) =>
    active() && owner === scope ? deps.withdrawParticipant?.(slug) : Promise.reject(new AppSurfaceError('account_unavailable'))

  async function request(...args: Parameters<MatrixAccount['appRequest']>) {
    const owner = scope

    try {
      return await deps.account.appRequest(...args)
    } catch (error) {
      if (owner === scope && error instanceof AppSurfaceError && error.code === 'account_unavailable') {
        await reset()
        // An expired app grant empties the catalog while the person is still signed in. Nothing
        // else reads it again (the host sync does so once per sign-in), so Moon's and Andy's chats
        // used to open as plain rooms until a restart: read it again in the background.
        logCatalog({ ok: false, error, retryInMs: scheduleRetry() })
      }

      throw error
    } finally {
      if (owner === scope && !same(scope, deps.account.appScope())) {
        await reset()
      }
    }
  }

  async function loadIcons(catalog: AppDescriptor[], ticket: number) {
    // Optional presentation never delays the catalog/connection path. Bound
    // parallel requests, retained assets and account-late completions. Four
    // workers, so one icon retrying on a slow link never holds up the rest.
    const wanted = () => active() && ticket === revision && apps === catalog
    const owner = scope
    const cache = owner && deps.iconCache ? deps.iconCache.forAccount(owner.accountKey) : null
    const options = { cache, wanted }
    let next = 0

    async function worker() {
      while (next < catalog.length && wanted()) {
        const app = catalog[next++]!

        const [image, botImage] = await Promise.all([
          appIcon(app.icon, deps.resource, options),
          appIcon(app.bot?.avatar ?? null, deps.resource, options)
        ])

        if (wanted()) {
          icons.set(app.app_id, image)
          botIcons.set(app.app_id, botImage)
          deps.changed()
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(4, catalog.length) }, worker))
  }

  const appLooks = () => apps.flatMap(app => (app.look ? [app.look] : []))

  function adoptLooks() {
    if (!scope || !active()) {
      return
    }

    const packs = appLooks()
    deps.lookAssets?.adopt(scope.accountKey, [...packs, ...gallery])
    deps.lookAssets?.prefetchFull(packs)
  }

  async function loadGallery(owner: Scope, ticket: number) {
    if (!deps.account.lookGalleryRequest) {
      return
    }

    try {
      const raw = await deps.account.lookGalleryRequest()
      const next = raw === null ? null : decodeLookGallery(raw)

      // A missing endpoint is an older L1, not an empty gallery. A malformed or transient
      // answer likewise cannot erase the last good account-scoped projection.
      if (!next || !active() || !same(owner, scope) || ticket !== revision) {
        return
      }

      gallery = next
      adoptLooks()
      deps.changed()
    } catch {
      // App packs and the current chat keep working while the optional gallery is absent.
    }
  }

  const active = () => same(scope, deps.account.appScope()) && !resetPending

  function readKey(slug: string, appId: string, appVersionId: string) {
    return `${slug}\u0000${appId}\u0000${appVersionId}`
  }

  /** Fail fast while the platform asked us to wait, before spending another bucket entry. */
  function refuseWhileLimited() {
    const wait = readsLimitedUntil - Date.now()

    if (wait > 0) {
      throw new AppSurfaceError('rate_limited', 429, wait)
    }
  }

  function noteReadFailure(error: unknown) {
    if (!(error instanceof AppSurfaceError) || error.code !== 'rate_limited') {
      return
    }

    const asked = error.retryAfterMs

    const wait =
      asked === null || !Number.isFinite(asked)
        ? RATE_LIMIT_FALLBACK_MS
        : Math.min(RATE_LIMIT_MAX_WAIT_MS, Math.max(1_000, asked))

    readsLimitedUntil = Math.max(readsLimitedUntil, Date.now() + wait)
  }

  function requireApp(slug: string) {
    if (!active() || status !== 'ready') {
      throw new AppSurfaceError('account_unavailable')
    }

    const app = apps.find(value => value.app === slug && value.availability === 'available')

    if (!app) {
      throw new AppSurfaceError('app_unavailable')
    }

    return app
  }

  async function workspace(slug: string): Promise<{ app: AppDescriptor; surface: AppManifestResponse }> {
    const expected = requireApp(slug)
    const appTicket = appRevisions.get(slug) ?? 0
    requireCurrentApp(slug, appTicket)

    if (!expected.has_surface) {
      throw new AppSurfaceError('app_unavailable')
    }

    const key = readKey(slug, expected.app_id, expected.app_version_id)
    const cached = workspaceCache.get(key)

    // A link, unlink or availability change keeps the version id, so the catalog's current binding must still match.
    if (
      cached &&
      cached.value.app.app_id === expected.app_id &&
      cached.value.app.link.state === expected.link.state &&
      cached.value.app.link.mode === expected.link.mode &&
      cached.value.app.availability === expected.availability &&
      cached.value.app.verified === expected.verified &&
      Date.now() - cached.at < WORKSPACE_TTL_MS
    ) {
      return cached.value
    }

    const joined = workspaceReads.get(key)

    if (joined) {
      return joined
    }

    refuseWhileLimited()

    const owner = scope
    const ticket = revision

    const read = (async () => {
      try {
        const raw = (await request({ app: slug, action: 'manifest' })) as Record<string, unknown>

        if (!active() || !same(owner, scope) || ticket !== revision) {
          throw new AppSurfaceError('account_unavailable')
        }

        requireCurrentApp(slug, appTicket)

        if (raw?.profile !== 'atum.app-workspace/1') {
          throw new AppSurfaceError('app_unavailable')
        }

        const app = parseAppDescriptor(raw.descriptor)
        const surface = parseAppManifestResponse(raw)
        const manifest = surface.manifest

        if (
          app.app_id !== expected.app_id ||
          app.app !== slug ||
          app.app_version_id !== expected.app_version_id ||
          manifest.app.id !== app.app_id ||
          manifest.app.slug !== app.app ||
          manifest.app.app_version_id !== app.app_version_id ||
          manifest.app.verified !== app.verified ||
          manifest.app.availability !== app.availability ||
          manifest.link.mode !== app.link.mode ||
          manifest.link.state !== app.link.state ||
          !app.has_surface
        ) {
          throw new AppSurfaceError('app_version_incompatible')
        }

        // The sibling has no independent version: it belongs only to this validated response.
        surface.panel = decodeAppPanel(raw.app_panel, manifest.routes, app.bot?.open_route_id, deps.log)
        // Negotiated `atum.app-manage/1` roles: optional, and never able to fail the manifest or its pages.
        surface.manage = decodeAppManage(raw.app_manage, manifest.routes, app.bot?.open_route_id, deps.log)
        // Negotiated `atum.chat-chips/1` starter chips: optional, and never able to fail the manifest.
        surface.starterChips = decodeAppStarterChips(
          (raw.manifest as Record<string, unknown> | undefined)?.starter_chips,
          manifest.routes
        )
        // Negotiated `atum.panel-context/1`: a grant for this app version's own pages, its bot's DM only.
        surface.panelContext =
          surface.panel && app.bot?.transport_mode === 'bot_api'
            ? decodeAppPanelContextGrant(
                raw.panel_context,
                {
                  appId: app.app_id,
                  appVersionId: app.app_version_id,
                  routes: manifest.routes,
                  pageRouteIds: surface.panel.pages.map(page => page.routeId),
                  launchPath: manifest.launch?.path ?? null,
                  excludedRouteIds: [
                    app.bot.open_route_id,
                    app.bot.purchase_route_id,
                    surface.manage?.accountRouteId,
                    surface.manage?.settingsRouteId
                  ]
                },
                deps.log
              )
            : null
        const value = { app, surface }

        if (active() && same(owner, scope) && ticket === revision) {
          workspaceCache.set(key, { at: Date.now(), value })
        }

        return value
      } catch (error) {
        noteReadFailure(error)

        throw error
      }
    })()

    workspaceReads.set(key, read)

    try {
      return await read
    } finally {
      // A reset may already have started this account's next read under the same key.
      if (workspaceReads.get(key) === read) {
        workspaceReads.delete(key)
      }
    }
  }

  /**
   * The panel-context grant still standing for this app, read from the last workspace answer and
   * never from the network. It ends with that answer (five minutes), and at once when the account,
   * the link, the app version or this Mac's consent changes.
   */
  function panelContext(slug: string): { surface: AppManifestResponse; app: AppDescriptor; expiresAt: number } | null {
    const app = active() && status === 'ready' && !withdrawn.has(slug)
      ? apps.find(value => value.app === slug && value.availability === 'available')
      : undefined

    const cached = app && workspaceCache.get(readKey(slug, app.app_id, app.app_version_id))

    if (
      !cached?.value.surface.panelContext ||
      app?.bot?.transport_mode !== 'bot_api' ||
      cached.value.app.bot?.user_id !== app.bot.user_id ||
      cached.value.app.link.state !== app.link.state ||
      cached.value.app.link.mode !== app.link.mode
    ) {
      return null
    }

    const expiresAt = cached.at + WORKSPACE_TTL_MS

    return Date.now() < expiresAt ? { surface: cached.value.surface, app, expiresAt } : null
  }

  /** One read per bot while callers wait, and no Shell call at all during a rate-limit wait. */
  function readBotStatus(slug: string): Promise<unknown> {
    const joined = botStatusReads.get(slug)

    if (joined) {
      return joined
    }

    if (!deps.botStatus) {
      throw new AppSurfaceError('app_unavailable')
    }

    refuseWhileLimited()

    const read = (async () => {
      try {
        return await deps.botStatus!(slug)
      } catch (error) {
        noteReadFailure(error)

        throw error
      } finally {
        if (botStatusReads.get(slug) === read) {
          botStatusReads.delete(slug)
        }
      }
    })()

    botStatusReads.set(slug, read)

    return read
  }

  async function reset() {
    // Even a caller joining existing cleanup invalidates an in-flight refresh.
    revision++
    clearRetry()
    retries = 0
    botRetries = 0
    // Another account (or a fresh sign-in) starts with its own reads, cache and wait.
    workspaceCache.clear()
    workspaceReads.clear()
    botStatusReads.clear()
    readsLimitedUntil = 0

    if (resetPending) {
      return resetPending
    }

    connection?.dispose()
    connection = undefined
    status = 'unavailable'
    icons.clear()
    botIcons.clear()
    appRevisions.clear()
    withdrawn.clear()
    confirmed.clear()
    gallery = []
    deps.lookAssets?.reset()
    deps.changed()
    const outgoing = scope
    resetPending = (async () => {
      try {
        await drainWithdrawals([deps.stopParticipants?.(), outgoing ? deps.views().revokeAccount(outgoing) : undefined])
      } finally {
        scope = null
        apps = []
      }
    })()

    try {
      await resetPending
    } finally {
      resetPending = undefined
    }
  }

  /**
   * `looked` is a catalog `revalidate` has just read for the account already in `scope`, at
   * generation `ticket`: it is adopted as read, by the same steps as a fresh read, instead of
   * being read a second time.
   */
  async function refresh(
    interactive = false,
    background = false,
    looked?: { catalog: AppCatalog; ticket: number }
  ) {
    if (refreshing) {
      return
    }

    if (interactive && status === 'ready') {
      refuseWhileLimited()
    }

    refreshing = true
    refreshStarts++
    let finished!: () => void
    refreshDone = new Promise<void>(resolve => {
      finished = resolve
    })
    const started = revision

    // A background re-read of an unreadable catalog stays "unavailable" until it has an answer,
    // rather than flashing the apps pages to "loading" every few seconds.
    // Publishing loading unmounts the guest. Only an already-read, same-account
    // catalog with every non-look field unchanged can keep the current view.
    // Catalog v2 also projects the light look accent onto the descriptor.
    const withoutLook = (app: AppDescriptor) => ({ ...app, look: undefined, accent: undefined })
    const lookOnly = looked && status === 'ready' && same(scope, deps.account.appScope()) &&
      JSON.stringify(looked.catalog.apps.map(withoutLook)) === JSON.stringify(apps.map(withoutLook))

    if (!lookOnly && (!background || status !== 'unavailable')) {
      status = 'loading'
      deps.changed()
    }

    clearRetry()

    try {
      if (!looked) {
        await deps.account.readDomain(interactive)
      }

      if (revision !== started) {
        return
      }

      const current = deps.account.appScope()

      if (!current) {
        throw new Error('matrix_app_unavailable')
      }

      if (!looked && !same(scope, current)) {
        const resetRevision = revision + 1
        await reset()

        if (revision !== resetRevision || !same(current, deps.account.appScope())) {
          return
        }

        scope = current
        status = 'loading'
        const captured = scope
        connection = createAppConnection({
          resource: deps.resource,
          active: () => same(captured, deps.account.appScope()) && same(captured, scope) && !resetPending,
          changed: deps.changed,
          openExternal: deps.openExternal,
          ...(deps.openAuthorize
            ? {
                openAuthorize: async ({ slug, url, onClosed }) => {
                  const owner = scope
                  const ticket = revision
                  const appTicket = appRevisions.get(slug) ?? 0
                  const { app, surface } = await workspace(slug)

                  if (!owner || !active() || ticket !== revision) {
                    throw new AppSurfaceError('account_unavailable')
                  }

                  requireCurrentApp(slug, appTicket)
                  let iconDataUrl = icons.get(app.app_id) ?? null

                  if (!iconDataUrl) {
                    const cache = deps.iconCache?.forAccount(owner.accountKey) ?? null
                    iconDataUrl = await appIcon(app.icon, deps.resource, {
                      cache,
                      wanted: () => active() && owner === scope && ticket === revision
                    })
                  }

                  if (!active() || owner !== scope || ticket !== revision) {
                    throw new AppSurfaceError('account_unavailable')
                  }

                  requireCurrentApp(slug, appTicket)

                  return deps.openAuthorize!({
                    app: slug,
                    appName: app.bot?.display_name ?? appLocalizedCopy(app.name, deps.locale?.() ?? 'vi', slug),
                    approvedOrigins: [
                      surface.web_origin,
                      ...surface.network_origins
                        .filter(entry => entry.kinds.includes('connect'))
                        .map(entry => entry.origin)
                    ],
                    authorizeUrl: url,
                    iconDataUrl,
                    locale: deps.locale?.() ?? 'vi',
                    onClosed
                  })
                }
              }
            : {}),
          request: (slug, action, body, options) =>
            options
              ? request({ app: slug, action }, body as Record<string, unknown> | undefined, options)
              : request({ app: slug, action }, body as Record<string, unknown> | undefined),
          // What a tapped confirm requires of the app (requireApp), minus the transient
          // catalog-loading state: an attempt is cancelled outright when its app changes.
          confirmable: slug => active() && apps.some(app => app.app === slug && app.availability === 'available'),
          confirmed: slug => void settleAutoConfirmed(captured, slug),
          // (g) at the return: consent to the disclosure this Atum shows, on a fresh platform
          // read. The catalog cannot answer it: main does not refresh it after a consent, and
          // a revoke on another device leaves it stale.
          ...(deps.botStatus
            ? {
                consented: async (slug: string) => {
                  const app = apps.find(candidate => candidate.app === slug)

                  if (!active() || !app) {
                    return null
                  }

                  const disclosureVersion = appBotDisclosureVersion(app)

                  return appBotConsentStands(await readBotStatus(slug), disclosureVersion)
                    ? { disclosureVersion }
                    : null
                }
              }
            : {}),
          ...(deps.log ? { log: deps.log } : {}),
          ...(deps.returned ? { returned: deps.returned } : {})
        })
      }

      // A catalog already read must belong to the account the workspace is bound to.
      if (looked && !same(scope, current)) {
        throw new Error('matrix_app_cancelled')
      }

      const ticket = looked ? looked.ticket : revision
      const catalog = looked ? looked.catalog : parseAppCatalog(await request({}))

      if (!active() || ticket !== revision) {
        throw new Error('matrix_app_cancelled')
      }

      for (const previous of apps) {
        const next = catalog.apps.find(app => app.app_id === previous.app_id)

        if (
          !next ||
          next.app !== previous.app ||
          next.app_version_id !== previous.app_version_id ||
          (previous.link.state === 'linked' && next.link.state !== 'linked')
        ) {
          invalidateApp(previous.app)
          await drainWithdrawals([
            deps.withdrawParticipant?.(previous.app),
            deps.views().revokeApp({ ...scope!, app: previous.app })
          ])
        } else if (next.availability !== 'available') {
          invalidateApp(previous.app)
          await drainWithdrawals([
            deps.stopParticipants?.(previous.app),
            deps.views().revokeApp({ ...scope!, app: previous.app })
          ])
        } else if (
          (previous.has_surface && !next.has_surface) ||
          (previous.bot?.consent === 'accepted' && next.bot?.consent !== 'accepted')
        ) {
          // Revoked consent or withdrawn web surface drops the old view and partition
          // while leaving the chat transcript intact.
          invalidateApp(previous.app)
          await drainWithdrawals([deps.views().revokeApp({ ...scope!, app: previous.app })])
        } else if (previous.link.state !== next.link.state || previous.link.mode !== next.link.mode) {
          // Any link state or binding mode transition changes which authority backs the
          // web surface. Drop the old view/partition without clearing a pending `confirmed`
          // readiness handoff so no old view or history survives across a binding change.
          bumpAppSurfaceAuthority(previous.app)
          await drainWithdrawals([deps.views().revokeApp({ ...scope!, app: previous.app })])
        }
      }

      if (!active() || ticket !== revision) {
        throw new Error('matrix_app_cancelled')
      }

      apps = catalog.apps
      adoptions++
      // A catalog read just now is a look: the window coming forward next does not read it again.
      lastLook = Date.now()
      icons.clear()
      botIcons.clear()
      status = 'ready'
      retries = 0

      if (!looked) {
        botRetries = 0
      }

      logCatalog({ ok: true, apps })
      await deps.catalogChanged(apps.map(app => app.app_id))

      if (!active() || ticket !== revision) {
        return
      }

      const participants = apps.filter(app => !withdrawn.has(app.app))
      const participantTickets = participants.map(app => appRevisions.get(app.app) ?? 0)
      await deps.reconcileParticipants?.(
        participants,
        () =>
          active() &&
          ticket === revision &&
          participants.every(
            (app, index) => !withdrawn.has(app.app) && participantTickets[index] === (appRevisions.get(app.app) ?? 0)
          )
      )
      adoptLooks()

      if (scope && !lookOnly) {
        void loadGallery(scope, ticket)
      }

      void loadIcons(apps, ticket)
      scheduleBotRecovery()
    } catch (error) {
      status = 'unavailable'

      try {
        await deps.stopParticipants?.()
      } finally {
        // A failed catalog is not an empty catalog, nor evidence of no preference.
        if (!same(scope, deps.account.appScope())) {
          await reset()
        }

        // Still this account's catalog to read: try again in the background.
        logCatalog({ ok: false, error, retryInMs: scheduleRetry() })
      }
    } finally {
      refreshing = false
      finished()
      deps.changed()
    }
  }

  /**
   * A read that must reflect a mutation that just committed (account-settings plan R3-B3). A
   * refresh already running may have read before the mutation, and `refresh` returns at once while
   * busy, so: wait out any refresh that started before this call, then run a fresh one, or join
   * one that started after the call (its read already follows the mutation). It resolves only
   * once a catalog read begun after the mutation has been adopted or has failed.
   */
  async function refreshAfterMutation() {
    const after = refreshStarts

    while (refreshing && refreshDone) {
      const running = refreshDone

      if (refreshStarts > after) {
        await running

        return
      }

      await running
    }

    await refresh()
  }

  /**
   * Look at the catalog again, quietly, while the one on screen is ready: an app published since
   * sign-in, a bot that came back, or a link another device changed. The answer is laid over the
   * last good catalog (`lookedCatalog`): it adds and updates, and an app it leaves out stays as last
   * read, so a partial answer can never revoke what it does not mention. Nothing is shown unless the
   * result differs; then it is adopted by the steps `refresh` takes. A look that fails (offline, rate
   * limit, a catalog this Atum cannot read) changes nothing: the apps on screen and the ones running
   * stay as they were. Focus checks are spaced by `REVALIDATE_MS`. Only the bounded recovery
   * timer can look sooner, and both paths respect the platform's wait.
   */
  async function revalidate(recoveringBot = false) {
    // The account changes only through `reset`, which moves `revision`: the ticket outlives nothing.
    const ticket = revision

    const coolingDown = !recoveringBot && Date.now() - lastLook < REVALIDATE_MS

    if (!scope || refreshing || status !== 'ready' || !active() || coolingDown) {
      return
    }

    try {
      refuseWhileLimited()
    } catch {
      return
    }

    lastLook = Date.now()
    const adopted = adoptions
    let catalog: AppCatalog

    try {
      await deps.account.readDomain(false)

      if (ticket !== revision || !active() || refreshing || adopted !== adoptions) {
        return
      }

      catalog = parseAppCatalog(await deps.account.appRequest({}))
    } catch (error) {
      if (ticket === revision && active()) {
        noteReadFailure(error)
      }

      return
    }

    // A refresh that started meanwhile has left `status` 'loading', and one that finished has moved
    // `adoptions`: either way a newer read than this look is in charge.
    if (!active() || status !== 'ready' || ticket !== revision || adopted !== adoptions) {
      return
    }

    const looked = catalog.omissionsAuthoritative
      ? { apps: catalog.apps, kept: [] }
      : lookedCatalog(apps, catalog.apps)

    const kept = looked.kept.map(app => app.app).join(',')

    // One line per change of what an answer left out; an answer that leaves nothing out clears it.
    if (kept !== lastPartialLog) {
      lastPartialLog = kept

      if (kept) {
        deps.log?.(appCatalogPartialLogLine(looked.kept))
      }
    }

    if (JSON.stringify(looked.apps) === JSON.stringify(apps)) {
      return
    }

    await refresh(false, true, { catalog: { ...catalog, apps: looked.apps }, ticket })
  }

  /**
   * After a native confirm or a read: release a withdrawal only on a fresh confirmed, ready
   * link; close what the link no longer allows; refresh the descriptor the roster reads.
   */
  async function settle(
    app: AppDescriptor,
    helper: NonNullable<typeof connection>,
    owner: Scope | null,
    appTicket: number,
    nativeConfirmation: boolean
  ) {
    const state = helper.snapshot()[app.app]
    const current = state?.phase === 'idle' ? state.connection : undefined

    if (!active() || owner !== scope || helper !== connection || appTicket !== (appRevisions.get(app.app) ?? 0)) {
      return
    }

    if (nativeConfirmation && current?.state === 'linked') {
      confirmed.add(app.app)
    }

    let reconnected = false

    if (
      confirmed.has(app.app) &&
      current?.available &&
      current.state === 'linked' &&
      current.readiness === 'ready'
    ) {
      reconnected = withdrawn.delete(app.app)
      confirmed.delete(app.app)
    }

    if (active() && current && (!current.available || (current.connectionRequired && current.state !== 'linked'))) {
      invalidateApp(app.app)
      await drainWithdrawals([
        current.connectionRequired && current.state !== 'linked'
          ? deps.withdrawParticipant?.(app.app)
          : deps.stopParticipants?.(app.app),
        deps.views().revokeApp({ ...scope!, app: app.app })
      ])
    }

    // A signed provider receipt can change readiness after confirmation.
    // Revoke any view from the previous binding on confirmation/reconnect and
    // refresh the authoritative descriptor before offering chat enrollment;
    // the connection panel alone must not leave the roster on its old link.
    if (active() && current?.available && (current.state !== app.link.state || nativeConfirmation || reconnected)) {
      if (nativeConfirmation || reconnected) {
        bumpAppSurfaceAuthority(app.app)
        await drainWithdrawals([deps.views().revokeApp({ ...scope!, app: app.app })])
      }

      if (active()) {
        await refresh()
      }
    }
  }

  /** The setup card's flow confirmed itself (app-connection.ts): settle as a tapped confirm does. */
  async function settleAutoConfirmed(owner: Scope, slug: string) {
    const helper = connection
    const app = apps.find(value => value.app === slug)

    if (!helper || !app || owner !== scope || !active()) {
      return
    }

    try {
      await settle(app, helper, owner, appRevisions.get(slug) ?? 0, true)
    } catch {
      // A failed withdrawal drain or refresh is retried by the next read or refresh.
    }

    deps.changed()
  }

  return {
    refresh,
    revalidate,
    reset,
    invalidateAppSurface(slug: string) {
      if (active()) {
        bumpAppSurfaceAuthority(slug)
      }
    },
    knownAppIds: () => apps.map(app => app.app),
    participant(appId: string): AppDescriptor {
      const app = apps.find(value => value.app_id === appId)

      if (
        !active() ||
        status !== 'ready' ||
        !app ||
        app.availability !== 'available' ||
        withdrawn.has(app.app) ||
        app.link.state !== 'linked' ||
        // The room context admits the per-person app participant this Mac hosts. An official
        // bot carries its own group profile in its bot row (atum-app-bots v1 §6.2), independent
        // of the operator-set `apps.room_context_profile`: main's bot paths check the bot itself.
        (!app.bot && app.matrix_room_context !== 'addressed_only')
      ) {
        throw new Error('matrix_app_unavailable')
      }

      return structuredClone(app)
    },
    /** Opening setup grants no provider link or consent and starts no app turn. The refusal
     * names the reason the person can act on (shared/matrix-app-bot-failure.ts). */
    botChat(appId: string): AppDescriptor {
      const app = apps.find(value => value.app_id === appId)

      if (!active() || status !== 'ready' || !app || app.availability !== 'available' || !app.bot) {
        throw new Error('matrix_app_bot_unavailable')
      }

      const refusal = appBotOpenRefusal(app.bot)

      if (refusal) {
        throw new Error(refusal)
      }

      return structuredClone(app)
    },
    account: () => (active() ? scope : null),
    snapshot(): MatrixAppWorkspace {
      // Retain the last confirmed descriptors for explicit withdrawal during a
      // catalog outage. They cannot authorize menu/launch while not ready.
      return {
        state: status,
        apps: active()
          ? apps.map(app => ({
              ...app,
              icon: icons.get(app.app_id) ? { ...app.icon!, url: icons.get(app.app_id)! } : null,
              // Remote catalog URLs remain in main. The renderer receives only
              // digest-checked raster bytes, or an empty presentation URL.
              bot: app.bot
                ? {
                    ...app.bot,
                    avatar: { ...app.bot.avatar, url: botIcons.get(app.app_id) ?? '' }
                  }
                : app.bot
            }))
          : [],
        connections: connection?.snapshot() ?? {},
        ...(gallery.length ? { gallery } : {})
      }
    },
    /**
     * The setup card's status read shares the same per-principal bucket as the manifest. One
     * read serves callers already waiting, and a rate-limited wait is honoured before it spends
     * another entry; the card keeps retrying on its own schedule afterwards.
     */
    async botStatus(appId: string): Promise<unknown> {
      const app = apps.find(value => value.app_id === appId)

      if (!active() || !app?.bot) {
        throw new Error('matrix_app_bot_unavailable')
      }

      return readBotStatus(app.app)
    },
    async menu(appId: string): Promise<MatrixAppMenu> {
      const app = apps.find(value => value.app_id === appId)

      if (!app) {
        throw new Error('matrix_app_unavailable')
      }

      const result = await workspace(app.app)

      return {
        app: result.app,
        ...(result.surface.panel ?? {}),
        ...(result.surface.manage ? { manage: { ...result.surface.manage } } : {}),
        ...(result.surface.manifest.launch?.profile === APP_LAUNCH_V2_PROFILE ? { launchV2: true } : {}),
        ...(result.surface.starterChips ? { starterChips: structuredClone(result.surface.starterChips) } : {}),
        routes: result.surface.manifest.routes
          .filter(route => route.placements.includes('menu'))
          .map(({ id, label, icon, session }) => ({ id, label, icon, session })),
        actions: result.surface.manifest.routes
          .filter(route => route.placements.includes('composer'))
          .map(({ id, label, icon, session }) => ({ id, label, icon, session }))
      }
    },
    async history(appId: string, cursor: string | null = null): Promise<MatrixAppHistoryPage> {
      const app = apps.find(value => value.app_id === appId)

      if (
        !app ||
        !active() ||
        status !== 'ready' ||
        !app.has_history ||
        app.link.state !== 'linked' ||
        !app.bot ||
        app.bot.consent !== 'accepted' ||
        app.bot.disclosure_version !== appBotDisclosureVersion(app)
      ) {
        throw new Error('matrix_app_unavailable')
      }

      const ticket = revision
      const appTicket = appRevisions.get(app.app) ?? 0
      const result = await workspace(app.app)
      requireCurrentApp(app.app, appTicket)

      const raw = await request(
        { app: app.app, action: 'history' },
        { app_version_id: result.app.app_version_id, cursor, limit: 20 }
      )

      if (!active() || ticket !== revision) {
        throw new AppSurfaceError('account_unavailable')
      }

      requireCurrentApp(app.app, appTicket)

      return parseMatrixAppHistoryPage(raw, app.app_id, app.app_version_id)
    },
    surfaces: {
      panelContext,
      async panelLink(slug: string, begin: boolean) {
        const ticket = revision
        const appTicket = appRevisions.get(slug) ?? 0
        const { surface } = await workspace(slug)

        if (!active() || ticket !== revision) {throw new AppSurfaceError('account_unavailable')}
        requireCurrentApp(slug, appTicket)

        if (surface.manifest.launch?.profile !== 'atum.app-launch/2') {throw new AppSurfaceError('app_unavailable')}
        const raw = await request({ app: slug, action: 'panel-link' }, begin ? {} : undefined)

        if (!active() || ticket !== revision) {throw new AppSurfaceError('account_unavailable')}
        requireCurrentApp(slug, appTicket)

        return parseBotPanelStatus(raw)
      },
      manifest: async (slug: string) => {
        const { surface } = await workspace(slug)

        return {
          ...surface,
          manifest: {
            ...surface.manifest,
            routes: surface.manifest.routes.filter(route => route.placements.includes('menu') || route.placements.includes('composer'))
          }
        }
      },
      async launch(slug: string, routeId: string) {
        const ticket = revision
        const appTicket = appRevisions.get(slug) ?? 0
        const { surface } = await workspace(slug)

        if (!active() || ticket !== revision) {
          throw new AppSurfaceError('account_unavailable')
        }

        requireCurrentApp(slug, appTicket)
        const route = surface.manifest.routes.find(item => item.id === routeId && (item.placements.includes('menu') || item.placements.includes('composer')))

        if (!route || route.session !== 'required' || !surface.manifest.launch) {
          throw new AppSurfaceError('route_unknown')
        }

        const raw = await request(
          { app: slug, action: 'launch' },
          { app_version_id: surface.manifest.app.app_version_id, route_id: routeId }
        )

        if (!active() || ticket !== revision) {
          throw new AppSurfaceError('account_unavailable')
        }

        requireCurrentApp(slug, appTicket)

        return parseAppLaunchIssue(raw, { webOrigin: surface.web_origin, launchPath: surface.manifest.launch.path })
      }
    },
    /**
     * The Atum connection as the platform reads it now, for display only (review R1 P1-1): the
     * connection GET through the strict decoder, and nothing else. Unlike `connection('read')` it
     * settles nothing, closes no page and leaves the helper's flow alone.
     */
    async connectionStatus(appId: string): Promise<MatrixAppConnection> {
      const app = apps.find(value => value.app_id === appId)

      if (!app || !active() || app.link.mode !== 'external_account') {
        throw new AppSurfaceError('app_unavailable')
      }

      const ticket = revision
      const raw = await request({ app: app.app, action: 'connection' })

      if (!active() || ticket !== revision) {
        throw new AppSurfaceError('account_unavailable')
      }

      const parsed = connectionFrom(raw)

      if (!parsed) {
        throw new AppSurfaceError('app_unavailable')
      }

      return parsed
    },
    /**
     * Withdraw the chat consent, then reconcile in main (review R1 P1-4): the view partition is
     * cleared once the revoke passes its last binding check at dispatch (review R2, P1-5), joined
     * status reads are dropped once it settles, and the catalog is read again by a refresh that
     * begins after it, which this awaits. `current` is the management dialog's binding: checked
     * before any side effect and again at dispatch, and a mismatch answers `not_sent` with nothing
     * sent and nothing cleared.
     *
     * With a binding (the panel) the answer keeps the consent and this Mac's clean-up as separate
     * facts (`MatrixAppWithdrawResult`, review R2): a withdrawn consent with a failed partition
     * clear is not plain success. Without one (global Settings) a clean-up failure is thrown, as
     * the handler before the panel did.
     */
    async revokeBot(appId: string, current?: () => boolean): Promise<unknown> {
      const app = apps.find(value => value.app_id === appId)

      if (!app?.bot || !deps.botRevoke || !active() || !scope) {
        throw new AppSurfaceError('app_unavailable')
      }

      if (current?.() === false) {
        return NOT_SENT
      }

      const owner = scope
      const revoke = deps.botRevoke
      // The setup card's flow confirms by itself only while consent stands: end any flow open.
      connection?.cancel(app.app)
      confirmed.delete(app.app)

      const { sent: result, local } = await withdrawAtDispatch(
        owner,
        current,
        atDispatch => revoke(app.app, atDispatch),
        settled => settled.status === 'rejected' && errorCode(settled.reason) === 'app_surface_cancelled',
        [bound => deps.views().revokeApp({ ...bound, app: app.app })]
      )

      // A status read that began before the revoke must not answer a read after it.
      botStatusReads.delete(app.app)

      if (result.status === 'rejected' && errorCode(result.reason) === 'app_surface_cancelled') {
        return NOT_SENT
      }

      await refreshAfterMutation()
      deps.changed()

      const failed = (local ?? []).find(step => step.status === 'rejected')

      if (result.status === 'rejected') {
        // Review R3: the revoke may have committed with its answer lost while this Mac's clean-up
        // ran and failed. A bound caller still learns the clean-up fact; the consent stays unknown
        // until the status read the panel makes next.
        if (current && local) {
          const unknown: MatrixAppWithdrawResult = { status: null, localCleanup: failed ? 'unconfirmed' : 'complete' }

          return unknown
        }

        throw result.reason
      }

      if (!current) {
        if (failed?.status === 'rejected') {
          throw failed.reason
        }

        return result.value
      }

      const answer: MatrixAppWithdrawResult = {
        status: result.value,
        localCleanup: local && !failed ? 'complete' : 'unconfirmed'
      }

      return answer
    },
    async connection(
      appId: string,
      action: 'read' | 'begin' | 'confirm' | 'cancel' | 'disconnect',
      options?: AppConnectionBeginOptions & { current?: () => boolean }
    ): Promise<MatrixAppDisconnectResult | MatrixAppNotSent | undefined> {
      const app = apps.find(value => value.app_id === appId)

      if (!app || !connection || !active()) {
        throw new Error('matrix_app_unavailable')
      }

      if (options?.panelFlowId && (
        !options.current?.() ||
        (action !== 'begin' && connection.snapshot()[app.app]?.panelFlowId !== options.panelFlowId)
      )) {
        return NOT_SENT
      }

      if (action === 'begin' || action === 'confirm') {
        requireApp(app.app)
      }

      if (action === 'disconnect') {
        // The management dialog's binding (review R1 P1-5): refused before any side effect.
        if (options?.current?.() === false) {
          return NOT_SENT
        }

        if (!scope) {
          throw new AppSurfaceError('account_unavailable')
        }

        const owner = scope
        const helper = connection
        // Reversible closure only: new opens are refused and authority is bumped, so pages reopen
        // on demand if the unlink is never sent. Nothing durable happens before dispatch.
        withdrawn.add(app.app)
        invalidateApp(app.app)

        // Local closure starts once the unlink has passed its last binding check at dispatch
        // (review R2, P1-5), and is still attempted when the server cannot be reached; a failed
        // personal-session drain must not prevent canonical unlink. Each result is kept on its
        // own: local cleanup and the unlink are separate facts.
        const { sent: unlink, local } = await withdrawAtDispatch(
          owner,
          options?.current,
          atDispatch => helper.disconnect(app.app, { current: atDispatch }),
          settled => settled.status === 'fulfilled' && (settled.value === 'not_sent' || settled.value === null),
          [bound => deps.views().revokeApp({ ...bound, app: app.app }), withdrawOwnParticipant(app.app)]
        )

        // Review R3: with no clean-up started, the request never passed its dispatch check (the
        // grant read failed while the binding had changed), so nothing left this Mac even though the
        // helper reports an unknown answer. That is a not_sent too.
        const unsent = unlink.status === 'fulfilled' && (unlink.value === 'not_sent' || (local === null && unlink.value !== null))

        if (unsent) {
          // The binding changed in the moment before dispatch: the link stands and nothing durable
          // ran, so this Mac does not keep it withdrawn. Pages it closed reopen on demand; the
          // catalog is read again.
          withdrawn.delete(app.app)
          await refreshAfterMutation()
          deps.changed()

          return NOT_SENT
        }

        // A guest-enabled disconnect also withdraws consent: no older status read may answer now.
        botStatusReads.delete(app.app)

        // Both projections are read again in every outcome (plan 4.2 step 4).
        await refreshAfterMutation()
        deps.changed()

        if (!active() || owner !== scope || unlink.status !== 'fulfilled' || !unlink.value) {
          // The account changed or a newer operation took over: no outcome belongs to this caller.
          throw new AppSurfaceError('account_unavailable')
        }

        const server = unlink.value as Exclude<typeof unlink.value, 'not_sent' | null>
        const observed = server.connection

        return {
          unlink: server.unlink,
          receipt: !observed ? 'unknown' : observed.state === 'unlinked' ? (observed.cleanup ?? 'unconfirmed') : 'not_applicable',
          proxyCleanup: server.proxyCleanup,
          localCleanup: local && local.every(step => step.status === 'fulfilled') ? 'complete' : 'unconfirmed',
          connection: observed
        }
      } else if (action === 'read' || action === 'confirm') {
        const helper = connection
        const owner = scope
        const appTicket = appRevisions.get(app.app) ?? 0
        const nativeConfirmation = action === 'confirm' && helper.snapshot()[app.app]?.phase === 'confirm'
        await helper[action](app.app)

        if (action === 'confirm' && nativeConfirmation) {
          // The next permission read must not join one started before the link changed.
          botStatusReads.delete(app.app)
        }

        if (!active() || owner !== scope || helper !== connection || appTicket !== (appRevisions.get(app.app) ?? 0)) {
          return
        }

        await settle(app, helper, owner, appTicket, nativeConfirmation)
      } else {
        if (action === 'begin' || action === 'cancel') {
          confirmed.delete(app.app)
        }

        if (action === 'begin') {
          await connection.begin(app.app, options)
        } else {
          await connection[action](app.app)
        }
      }

      deps.changed()
    }
  }
}
