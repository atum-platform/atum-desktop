export interface AppBotRouteRequest {
  appId: string
  routeId: string
  /** A Bot API route button's start parameter; main appends it only to a validated launch URL. */
  startParam?: string
  scope: string
  serial: number
}
