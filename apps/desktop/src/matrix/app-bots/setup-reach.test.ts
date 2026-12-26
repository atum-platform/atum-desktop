import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import type { AppBotStatus } from '../../../shared/app-bot-status'
import type { AppDescriptor } from '../../../shared/app-catalog'
import { APP_INTAKE_DIRECT_PROFILE } from '../../../shared/app-intake'

import {
  appBotIntakeTarget,
  appBotSetupGuest,
  appBotSetupMounted,
  appBotSetupReach,
  appBotSetupUpdateOnly,
  NO_SETUP_REACH,
  parseAppBotIntakeSetup
} from './setup-reach'

// Account-settings plan §4.4 (slice 5). Every app here is unheard of: the reach is read from its
// declarations and the bot status only.

const bot = {
  v: 1 as const, user_id: '@app-x:test', handle: 'x', display_name: 'X',
  avatar: { url: 'data:image/png;base64,aA==', sha256: 'a'.repeat(64) }, device_generation: 1,
  device: null, state: 'active' as const, groups: false, consent: 'accepted' as const, disclosure_version: 1,
  open_route_id: 'chat', open_shared_memory: false, purchase_route_id: 'buy'
}

type SetupApp = Pick<AppDescriptor, 'app' | 'bot' | 'has_history' | 'intake_profile' | 'link'>

const app = (more: { link?: AppDescriptor['link']; bot?: Partial<AppDescriptor['bot']> | null; intake?: string } = {}): SetupApp => ({
  app: 'zz-any-app',
  has_history: false,
  link: more.link ?? { mode: 'external_account', state: 'never_linked' },
  bot: more.bot === null ? null : { ...bot, ...more.bot },
  ...(more.intake === undefined ? {} : { intake_profile: more.intake })
})

const status = (
  consent: AppBotStatus['consent']['state'],
  link: AppBotStatus['link']['state'] = 'never_linked',
  more: { version?: number; guest?: AppBotStatus['guest'] } = {}
): AppBotStatus => ({
  profile: 'atum.app-bot-status/1',
  consent: { state: consent, disclosure_version: more.version ?? 1 },
  link: { state: link, ready: link === 'linked', available: true },
  ...(more.guest ? { guest: more.guest } : {})
})

describe('the chat mounts its setup card (app.tsx, §4.4)', () => {
  it('for an app with a bot outside an ordinary Bot API room, or for the direct-intake app', () => {
    expect(appBotSetupMounted({ hasBot: true, botApiRoom: false, directIntake: false })).toBe(true)
    expect(appBotSetupMounted({ hasBot: true, botApiRoom: true, directIntake: false })).toBe(false)
    expect(appBotSetupMounted({ hasBot: true, botApiRoom: true, directIntake: true })).toBe(true)
    expect(appBotSetupMounted({ hasBot: false, botApiRoom: false, directIntake: false })).toBe(false)
    expect(appBotSetupMounted({ hasBot: false, botApiRoom: true, directIntake: true })).toBe(false)
  })

  it('is the one predicate the chat and the panel both read (kept in lockstep)', () => {
    const chat = readFileSync(resolve(__dirname, '../app.tsx'), 'utf8')
    const panel = readFileSync(resolve(__dirname, 'panel.tsx'), 'utf8')
    const card = readFileSync(resolve(__dirname, 'setup-card.tsx'), 'utf8')

    expect(chat).toContain("const LazyAppBotSetupCard = lazy(() => import('./app-bots/setup-card').then(m => ({ default: m.AppBotSetupCard })))")
    expect(chat).toMatch(/appBotSetupMounted\(\{[^}]*botApiRoom[^}]*\}\) && \(\s*<Suspense fallback=\{null\}>\s*<LazyAppBotSetupCard/u)
    expect(panel).toContain('appBotSetupMounted({')
    // The card's own guest path and update-only screen read the same helpers the panel does.
    expect(card).toContain('const guestEnabled = appBotSetupGuest(app)')
    expect(card).toContain('if (appBotSetupUpdateOnly(app, consentAccepted))')
  })
})

describe('what the mounted card offers', () => {
  it('offers nothing when the card is not mounted or the app has no bot', () => {
    expect(appBotSetupReach({ app: app(), status: status('required'), mounted: false })).toEqual(NO_SETUP_REACH)
    expect(appBotSetupReach({ app: app({ bot: null }), status: status('required'), mounted: true })).toEqual(NO_SETUP_REACH)
  })

  it('agrees and connects for a linked-only app that has not agreed yet (Start chat agrees, then connects)', () => {
    expect(appBotSetupReach({ app: app(), status: status('required'), mounted: true })).toEqual({ connect: true, consent: true })
    expect(appBotSetupReach({ app: app(), status: status('revoked', 'unlinked'), mounted: true })).toEqual({
      connect: true,
      consent: true
    })
  })

  it('connects, without asking again, once the current disclosure is accepted', () => {
    expect(appBotSetupReach({ app: app(), status: status('accepted', 'unlinked'), mounted: true })).toEqual({
      connect: true,
      consent: false
    })
  })

  it('never connects an app whose link is already made, or that declares no connection', () => {
    expect(appBotSetupReach({ app: app(), status: status('accepted', 'linked'), mounted: true }).connect).toBe(false)
    expect(
      appBotSetupReach({ app: app({ link: { mode: 'none', state: 'never_linked' } }), status: status('required'), mounted: true })
    ).toEqual({ connect: false, consent: true })
  })

  it('offers nothing where the card can only ask to update Atum', () => {
    // A disclosure this Atum has no words for, while the current one is not accepted.
    const newer = app({ bot: { disclosure_version: 7 } })
    expect(appBotSetupUpdateOnly(newer, false)).toBe(true)
    expect(appBotSetupReach({ app: newer, status: status('required', 'never_linked', { version: 7 }), mounted: true })).toEqual(
      NO_SETUP_REACH
    )
    // Consent at the version this Atum shows still stands in the card: it goes on to Connect.
    expect(appBotSetupReach({ app: newer, status: status('accepted', 'never_linked', { version: 1 }), mounted: true })).toEqual({
      connect: true,
      consent: false
    })

    // An intake profile this Atum does not run.
    const unknownIntake = app({ intake: 'atum.app-intake-other/9' })
    expect(appBotSetupUpdateOnly(unknownIntake, true)).toBe(true)
    expect(appBotSetupReach({ app: unknownIntake, status: status('required'), mounted: true })).toEqual(NO_SETUP_REACH)
  })

  it('runs the direct intake profile only with its setup read, and connects only where it says connect (R1 P1-2)', () => {
    const direct = app({ intake: APP_INTAKE_DIRECT_PROFILE })
    expect(appBotSetupUpdateOnly(direct, false)).toBe(false)
    // The card waits on both reads together: without the setup answer it shows nothing.
    expect(appBotSetupReach({ app: direct, status: status('required'), mounted: true })).toEqual(NO_SETUP_REACH)
    expect(appBotSetupReach({ app: direct, status: status('required'), mounted: true, directSetup: null })).toEqual(NO_SETUP_REACH)
    expect(
      appBotSetupReach({ app: direct, status: status('required'), mounted: true, directSetup: { state: 'connect' } })
    ).toEqual({ connect: true, consent: true })
    expect(
      appBotSetupReach({ app: direct, status: status('revoked'), mounted: true, directSetup: { state: 'waiting' } })
    ).toEqual({ connect: false, consent: true })
    expect(
      appBotSetupReach({ app: direct, status: status('accepted'), mounted: true, directSetup: { state: 'waiting' } })
    ).toEqual(NO_SETUP_REACH)
    expect(
      appBotSetupReach({ app: direct, status: status('accepted'), mounted: true, directSetup: { state: 'connect' } })
    ).toEqual({ connect: true, consent: false })
    // A setup read never changes what a card without direct intake offers.
    expect(appBotSetupReach({ app: app(), status: status('accepted', 'unlinked'), mounted: true, directSetup: { state: 'waiting' } })).toEqual({
      connect: true,
      consent: false
    })
  })

  it('reads the direct setup at the card’s own scoped target', () => {
    const snapshot = { identity: { userId: '@owner:test', deviceId: 'OWNER' }, roomId: '!dm:test' }
    expect(appBotIntakeTarget({ app_version_id: 'v1', intake_profile: APP_INTAKE_DIRECT_PROFILE }, 'vi', snapshot)).toEqual({
      appVersionId: 'v1', profile: APP_INTAKE_DIRECT_PROFILE, locale: 'vi',
      owner: { userId: '@owner:test', deviceId: 'OWNER' }, roomId: '!dm:test'
    })
    expect(appBotIntakeTarget({ app_version_id: 'v1' }, 'en', { identity: null, roomId: null })).toEqual({
      appVersionId: 'v1', profile: null, locale: 'en'
    })
    expect(parseAppBotIntakeSetup({ state: 'connect' })).toEqual({ state: 'connect' })
    expect(parseAppBotIntakeSetup({ state: 'ready', linkKey: 'k' })).toEqual({ state: 'ready', linkKey: 'k' })
    expect(parseAppBotIntakeSetup({ state: 'ready' })).toBeNull()
    expect(parseAppBotIntakeSetup({ state: 'done' })).toBeNull()
    expect(parseAppBotIntakeSetup(undefined)).toBeNull()
  })

  it('checks a guest-enabled card per action: agree while the guest chat waits, connect once it is ready', () => {
    const guest = app({ bot: { guest_enabled: true } })
    expect(appBotSetupGuest(guest)).toBe(true)
    // A declared intake takes the guest path away, as in the card.
    expect(appBotSetupGuest(app({ bot: { guest_enabled: true }, intake: APP_INTAKE_DIRECT_PROFILE }))).toBe(false)

    expect(
      appBotSetupReach({
        app: guest,
        status: status('required', 'never_linked', { guest: { enabled: true, state: 'start_required' } }),
        mounted: true
      })
    ).toEqual({ connect: false, consent: true })

    expect(
      appBotSetupReach({
        app: guest,
        status: status('accepted', 'unlinked', { guest: { enabled: true, state: 'ready' } }),
        mounted: true
      })
    ).toEqual({ connect: true, consent: false })

    // The guest projection cannot be trusted: the card only checks again, so nothing is offered.
    expect(
      appBotSetupReach({
        app: guest,
        status: status('revoked', 'never_linked', { guest: { enabled: true, state: 'unavailable' } }),
        mounted: true
      })
    ).toEqual(NO_SETUP_REACH)
    // An older platform with no guest projection is honestly unavailable too.
    expect(appBotSetupReach({ app: guest, status: status('required'), mounted: true })).toEqual(NO_SETUP_REACH)
  })
})
