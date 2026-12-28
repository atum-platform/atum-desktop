import { useStore } from '@nanostores/react'
import { map } from 'nanostores'
import { useEffect } from 'react'

import { useI18n } from '@/i18n'

import type { MatrixIdentity } from '../../../shared/matrix'
import { type MatrixCompanyBotCopy, matrixCompanyBotCopy } from '../../../shared/matrix-company-bot-copy'
import type {
  CompanyBotProfileErrorOutcome,
  CompanyBotProfileView,
  MatrixCompanyBotProfileBridge
} from '../../../shared/matrix-company-bot-profile'

import { onTeamSpaceAccountChange } from './account-change'
import { $companyAdminAccess } from './admin-revocation-atom'
import { $companyDirectories } from './directory-store'
import { teamSpaceKey } from './keys'

/**
 * The canonical owner-managed company bot (`atum.company-bot-profile/1`), as this account last read it.
 * One row per account and company (`teamSpaceKey`): an answer for another account is never shown, and a
 * read started before an account switch lands under its own key, so it can never paint the new account.
 */
export type CompanyBotRow =
  | { status: 'loading'; profile?: CompanyBotProfileView }
  | { status: 'ready'; profile: CompanyBotProfileView }
  | { status: 'error'; outcome: CompanyBotProfileErrorOutcome; profile?: CompanyBotProfileView }

export const $companyBots = map<Record<string, CompanyBotRow>>({})

/** Portraits this window uploaded itself: their bytes are already local, so they paint before Matrix serves them. */
const localPortraits = new Map<string, string>()
const reads = new Map<string, Promise<void>>()
let generation = 0
let activeAccount: string | null | undefined

export function bindCompanyBotAccount(accountKey: string | null): void {
  if (accountKey === activeAccount) {return}
  clearCompanyBots()
  activeAccount = accountKey
}

onTeamSpaceAccountChange(bindCompanyBotAccount)

export function companyBotBridge(): MatrixCompanyBotProfileBridge | undefined {
  return typeof window === 'undefined' ? undefined : window.atumMatrix?.companyBotProfile
}

/**
 * The Matrix identity behind a Team Space account key (`userId:deviceId`). Device IDs carry no colon, so the
 * last one splits them; main refuses an answer for any other signed-in identity.
 */
export function companyBotIdentity(accountKey: string): MatrixIdentity | undefined {
  const split = accountKey.lastIndexOf(':')

  if (accountKey === 'signed-out' || split <= 0 || split === accountKey.length - 1) {return undefined}

  return { userId: accountKey.slice(0, split), deviceId: accountKey.slice(split + 1) } as MatrixIdentity
}

export function rememberCompanyBotPortrait(accountKey: string, avatarMxc: string, localUrl: string): void {
  if (activeAccount !== undefined && activeAccount !== accountKey) {return}
  localPortraits.set(teamSpaceKey(accountKey, avatarMxc), localUrl)
}

export function companyBotLocalPortrait(accountKey: string, avatarMxc: string | null | undefined): string | undefined {
  return avatarMxc ? localPortraits.get(teamSpaceKey(accountKey, avatarMxc)) : undefined
}

function visibleProfile(key: string, profile: CompanyBotProfileView): CompanyBotProfileView {
  const admin = $companyAdminAccess.get()[key]
  const role = admin?.role

  if (profile.canEdit && (admin?.lost || (role && role !== 'owner'))) {
    const { definition: _private, ...member } = profile

    return { ...member, canEdit: false }
  }

  return profile
}

/** A write's answer is the new canonical view: every surface for this account and company repaints from it. */
export function putCompanyBotProfile(accountKey: string, profile: CompanyBotProfileView): void {
  const key = teamSpaceKey(accountKey, profile.companyId)
  if (activeAccount !== undefined && activeAccount !== accountKey) {return}
  const previous = $companyBots.get()[key]?.profile

  if (profile.canEdit && previous && (!previous.canEdit || profile.profileRevision < previous.profileRevision)) {return}
  reads.delete(key)
  $companyBots.setKey(key, { status: 'ready', profile: visibleProfile(key, profile) })
}

/** Reads the profile once per account and company; `force` re-reads (retry, conflict reload, after a handle write). */
export function loadCompanyBotProfile(
  accountKey: string,
  companyId: string,
  options: { force?: boolean; revalidate?: boolean; bridge?: MatrixCompanyBotProfileBridge } = {}
): Promise<void> {
  const key = teamSpaceKey(accountKey, companyId)
  const bridge = options.bridge ?? companyBotBridge()

  const identity = companyBotIdentity(accountKey)

  if (!bridge || !identity || (activeAccount !== undefined && accountKey !== activeAccount)) {return Promise.resolve()}

  const inFlight = reads.get(key)

  if (inFlight && !options.force) {return inFlight}

  const current = options.revalidate ? undefined : $companyBots.get()[key]

  if (current?.status === 'ready' && !options.force) {return Promise.resolve()}

  const fence = generation
  $companyBots.setKey(key, { status: 'loading', ...(current?.profile ? { profile: current.profile } : {}) })

  const read = bridge.readCompanyBotProfile(companyId, identity)
    .catch(() => ({ outcome: 'unavailable' as const }))
    .then(result => {
      if (fence !== generation || reads.get(key) !== read) {return}
      const previous = $companyBots.get()[key]?.profile
      if (result.outcome === 'ok' && result.profile.companyId === companyId && previous &&
        result.profile.profileRevision < previous.profileRevision && result.profile.canEdit === previous.canEdit) {
        $companyBots.setKey(key, { status: 'ready', profile: previous })

        return
      }
      const transient = result.outcome === 'unavailable' || result.outcome === 'rate_limited'

      $companyBots.setKey(key, result.outcome === 'ok' && result.profile.companyId === companyId
        ? { status: 'ready', profile: visibleProfile(key, result.profile) }
        : {
            status: 'error',
            outcome: result.outcome === 'ok' ? 'invalid' : result.outcome,
            ...(transient && previous ? { profile: previous } : {})
          })
    })
    .finally(() => {
      if (reads.get(key) === read) {reads.delete(key)}
    })

  reads.set(key, read)

  return read
}

/** Drops every row (sign-out, tests) and fences reads still in flight. */
export function clearCompanyBots(): void {
  activeAccount = undefined
  generation += 1
  reads.clear()
  localPortraits.clear()
  $companyBots.set({})
}

export interface CompanyBotIdentityView {
  /** The effective name members see: the canonical profile's, else the company default, else the plain fallback. */
  name: string
  localPortrait: string | undefined
  handle: string | null
  handlePending: boolean
  avatarMxc: string | null
  agentUserId: string | null
  row: CompanyBotRow | undefined
  copy: MatrixCompanyBotCopy
  companyName: string | undefined
}

/** C-01 / C-01b: the company default, kept only when it fits the bot name rule, else the plain fallback. */
export function companyBotFallbackName(copy: MatrixCompanyBotCopy, companyName: string | undefined): string {
  const name = companyName?.trim()
  const candidate = name ? copy.defaultBotName(name) : ''

  return candidate && [...candidate].length <= 40 ? candidate : copy.defaultBotNameFallback
}

export function companyNameFor(accountKey: string, companyId: string | undefined): string | undefined {
  if (!companyId) {return undefined}

  return $companyDirectories.get()[accountKey]?.companies.find(company => company.id === companyId)?.displayName
}

export function companyBotFallbackNameFor(
  accountKey: string,
  companyId: string | undefined,
  locale: Parameters<typeof matrixCompanyBotCopy>[0]
): string {
  return companyBotFallbackName(matrixCompanyBotCopy(locale), companyNameFor(accountKey, companyId))
}

export function subscribeCompanyBotNameStores(listener: () => void): () => void {
  const unsubBots = $companyBots.listen(listener)
  const unsubDirs = $companyDirectories.listen(listener)
  const unsubAdmin = $companyAdminAccess.listen(listener)

  return () => {
    unsubBots()
    unsubDirs()
    unsubAdmin()
  }
}

/**
 * The company bot as every Team Space surface names it: sidebar row, DM header, composer, intro card,
 * settings. Reads the canonical profile on first use; while it loads (or fails) the company default stands in.
 */
export function useCompanyBot(accountKey: string, companyId: string | undefined): CompanyBotIdentityView {
  const { locale } = useI18n()
  const copy = matrixCompanyBotCopy(locale)
  const key = companyId ? teamSpaceKey(accountKey, companyId) : ''
  const cached = useStore($companyBots, { keys: [key] })[key]
  const admin = useStore($companyAdminAccess, { keys: [key] })[key]
  const role = admin?.role
  const lost = Boolean(admin?.lost)
  const revoked = Boolean(cached?.profile?.canEdit && (lost || (role && role !== 'owner')))
  const row = revoked ? undefined : cached
  const directories = useStore($companyDirectories, { keys: [accountKey] })

  const companyName = companyId
    ? directories[accountKey]?.companies.find(company => company.id === companyId)?.displayName
    : undefined

  useEffect(() => {
    if (!companyId) {return}

    if (revoked) {
      reads.delete(key)
      $companyBots.setKey(key, { status: 'error', outcome: 'denied' })
    }
    if (!lost) {void loadCompanyBotProfile(accountKey, companyId)}
  }, [accountKey, companyId, key, lost, revoked])

  const profile = row?.profile

  return {
    localPortrait: companyBotLocalPortrait(accountKey, profile?.avatarMxc),
    name: profile?.displayName.trim() || companyBotFallbackName(copy, companyName),
    handle: profile && profile.handleState !== 'unset' ? profile.handle : null,
    handlePending: profile?.handleState === 'pending',
    avatarMxc: profile?.avatarMxc ?? null,
    agentUserId: profile?.agentUserId ?? null,
    row,
    copy,
    companyName
  }
}

/** The named bot's display name alone, for labels and the composer prompt. */
export function useCompanyBotName(accountKey: string, companyId: string | undefined): string {
  return useCompanyBot(accountKey, companyId).name
}

/**
 * The bot's name where another platform view also names it (the channel's AI status): the canonical profile
 * wins once it has answered, then that view's name, then the company default.
 */
export function useCompanyBotLabel(accountKey: string, companyId: string | undefined, served: string | undefined): string {
  const bot = useCompanyBot(accountKey, companyId)

  return bot.row?.profile ? bot.name : served?.trim() || bot.name
}

/** One operational outcome in the reader's language (C-14 / v1 errors). */
export function companyBotErrorText(copy: MatrixCompanyBotCopy, outcome: CompanyBotProfileErrorOutcome | 'portrait'): string {
  switch (outcome) {
    case 'denied':
      return copy.deniedError

    case 'name_reserved':
      return copy.nameReservedError

    case 'rate_limited':
      return copy.rateLimitedError

    case 'revision_conflict':

    case 'conflict':
      return copy.revisionConflictBody

    case 'portrait':
      return copy.portraitUploadFailed

    default:
      return copy.unavailableError
  }
}
