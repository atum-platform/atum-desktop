export const APP_INTAKE_DIRECT_PROFILE = 'atum.app-intake-direct/1'
export const APP_INTAKE_NEGOTIATION_HEADER = 'Atum-App-Intake-Profile'

export type AppBotIntakeSetupState = 'connect' | 'waiting' | 'ready'

export type AppBotIntakeSetup =
  | { state: 'connect' | 'waiting' }
  | { state: 'ready'; linkKey: string }

export interface AppBotIntakeTarget {
  appVersionId: string
  profile: string | null
  locale: string
  roomId?: string
  linkKey?: string
  owner?: { userId: string; deviceId: string }
}
