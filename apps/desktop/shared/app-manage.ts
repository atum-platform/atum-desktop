import { z } from 'zod'

import type { AppManifestRoute } from './app-view/protocol'

// atum-platform 7a6297b69 (#1196): spec/app-manage/v1 and packages/protocol/src/app-manage.ts.
export const APP_MANAGE_PROFILE = 'atum.app-manage/1'
export const APP_MANAGE_NEGOTIATION_HEADER = 'Atum-App-Manage-Profile'
const routeId = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/)
const schema = z
  .object({
    profile: z.literal(APP_MANAGE_PROFILE),
    account_route_id: routeId.optional(),
    settings_route_id: routeId.optional()
  })
  .strict()

/**
 * The app's own account and settings pages, named by role (`atum.app-manage/1`). Each id is a
 * menu route of the same validated manifest that requires a signed session and is not the chat's
 * open route. The panel draws them under Account and Settings, never among the Pages, and opens
 * them only through a signed launch (plan R3-A2).
 */
export interface AppManageRoles {
  accountRouteId?: string
  settingsRouteId?: string
}

/**
 * Optional, negotiated and never able to fail the manifest: anything outside the rule is ignored
 * as a whole (the Pages stay exactly as they were). Logs only a closed code, never raw input.
 */
export function decodeAppManage(
  value: unknown,
  routes: readonly AppManifestRoute[],
  openRouteId?: string | null,
  log?: (line: string) => void
): AppManageRoles | null {
  if (value === undefined) {
    return null
  }

  const parsed = schema.safeParse(value)

  if (parsed.success) {
    const { account_route_id: account, settings_route_id: settings } = parsed.data
    const ids = [account, settings].filter((id): id is string => id !== undefined)

    if (
      ids.length > 0 &&
      new Set(ids).size === ids.length &&
      ids.every(
        id =>
          id !== openRouteId &&
          routes.some(route => route.id === id && route.placements.includes('menu') && route.session === 'required')
      )
    ) {
      return {
        ...(account === undefined ? {} : { accountRouteId: account }),
        ...(settings === undefined ? {} : { settingsRouteId: settings })
      }
    }
  }

  log?.('app_manage ignored reason=invalid')

  return null
}

/** The route ids an app named as management roles: kept out of Pages and opened signed only. */
export function appManageRouteIds(roles: AppManageRoles | null | undefined): Set<string> {
  return new Set([roles?.accountRouteId, roles?.settingsRouteId].filter((id): id is string => Boolean(id)))
}
