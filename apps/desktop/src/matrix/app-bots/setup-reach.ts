/**
 * Where the chat's setup card can act, as pure facts (account-settings plan §4.4, slice 5).
 *
 * The chat (`app.tsx`) mounts the setup card and the card decides which step it can show; the
 * panel's Account and Permissions screens hand off to that same card and never run a flow of their
 * own. Both read the conditions from here so the panel never offers a button the card cannot
 * follow, and never hides one it can. Nothing here names an app: every branch reads a declared
 * property (`bot`, `intake_profile`, `link.mode`, `guest_enabled`, the disclosure version) or the
 * bot status read.
 */

import { appBotGuestState, type AppBotStatus } from '../../../shared/app-bot-status'
import { appBotDisclosureVersion, type AppDescriptor } from '../../../shared/app-catalog'
import { APP_INTAKE_DIRECT_PROFILE } from '../../../shared/app-intake'

type SetupApp = Pick<AppDescriptor, 'app' | 'bot' | 'has_history' | 'intake_profile' | 'link'>

/**
 * The chat mounts the setup card for an app with a bot when the room is not an ordinary Bot API
 * room, or when the app declares an intake (the direct-intake app in its own chat).
 */
export function appBotSetupMounted({
  hasBot,
  botApiRoom,
  directIntake
}: {
  hasBot: boolean
  botApiRoom: boolean
  /** The chat's direct-intake app is this app (an app declaring `intake_profile`, in its own chat). */
  directIntake: boolean
}): boolean {
  return hasBot && (!botApiRoom || directIntake)
}

/** The card's guest path: a guest-enabled bot that declares no intake. */
export function appBotSetupGuest(app: Pick<AppDescriptor, 'bot' | 'intake_profile'>): boolean {
  return app.bot?.guest_enabled === true && app.intake_profile === undefined
}

/**
 * The card can only say "update Atum", with nothing to press: an intake this Atum does not run, or
 * a disclosure it has no words for while consent at the current version is missing.
 */
export function appBotSetupUpdateOnly(app: Pick<SetupApp, 'app' | 'bot' | 'has_history' | 'intake_profile'>, consentAccepted: boolean): boolean {
  const declaredIntake = app.intake_profile !== undefined

  return (
    (declaredIntake && app.intake_profile !== APP_INTAKE_DIRECT_PROFILE) ||
    (!consentAccepted && app.bot?.disclosure_version !== appBotDisclosureVersion(app))
  )
}

/** Which of the card's two steps the person can reach in the chat right now. */
export interface AppBotSetupReach {
  /** The card offers to connect the account (directly, or after agreeing to the disclosure). */
  connect: boolean
  /** The card offers to agree to the disclosure. */
  consent: boolean
}

export const NO_SETUP_REACH: AppBotSetupReach = { connect: false, consent: false }

/**
 * What the mounted card offers for this status, step by step. Guest checks are action specific
 * (plan R3, P2 recovery): a guest-enabled card agrees only while the guest chat waits to start, and
 * offers its optional Connect only once the guest chat is ready.
 */
export function appBotSetupReach({
  app,
  status,
  mounted
}: {
  app: SetupApp
  status: AppBotStatus
  mounted: boolean
}): AppBotSetupReach {
  if (!mounted || !app.bot) {
    return NO_SETUP_REACH
  }

  const consentAccepted =
    status.consent.state === 'accepted' && status.consent.disclosure_version === appBotDisclosureVersion(app)

  if (appBotSetupUpdateOnly(app, consentAccepted)) {
    return NO_SETUP_REACH
  }

  const guest = appBotSetupGuest(app)
  const guestState = appBotGuestState(app.bot, status)

  return {
    consent: !consentAccepted && (!guest || guestState === 'start_required'),
    connect:
      app.link.mode === 'external_account' &&
      status.link.state !== 'linked' &&
      (!guest || guestState === 'ready')
  }
}
