import type { AppDescriptor } from '../../../shared/app-catalog'
import { APP_VIEW_FALLBACK_GROUND } from '../../../shared/app-view/ipc'
import { isPanelAppearanceMode, type LookPackGround, type LookPackPublished } from '../../../shared/look-pack'
import { inkOnFill, LOOK_BLACK } from '../look/contrast'
import { groundStyle, type LookCssProperties } from '../look/resolve-look'

/** Panel art is independent of chat art (look-pack v1.1). Missing panel data uses Kit. */
export interface ResolvedAppPanelLook {
  ground: LookPackGround | null
  tone?: LookPackGround['tone']
  /** Kit theme for an open page's host: follows the page base, not the ground (a dark ground may sit over a paper page). */
  pageTone?: 'light' | 'dark'
  /** The declared page base (`#rrggbb`) an open page's native view paints before its first document. */
  pageBase?: string
  /**
   * Declared appearance only: the opaque ground Atum's own states in an open page (loading,
   * offline, errors) sit on: the page base when its tone matches, else Atum's ground for the
   * appearance. Never painted over the web content itself.
   */
  hostGround?: string
  accent: string | null
  /**
   * Set only when the pack declares `panel_appearance` (look-pack v1.3) for this page or app: the
   * Kit theme Atum's own chrome around it takes. Absent means the legacy look decided everything.
   */
  appearance?: 'light' | 'dark'
  /** Which declaration decided `appearance`. */
  appearanceSource?: 'page' | 'app'
  /** No usable ground and the declared appearance is not the window's: Atum paints its own card. */
  backing?: true
  style: LookCssProperties
}

export interface AppPanelLookContext {
  /** The page the panel launched (never a URL match), or null on the app's home. */
  routeId?: string | null
  /** The workspace read's descriptor look; consulted only while the catalog has never spoken. */
  workspaceLook?: LookPackPublished | null
}

/**
 * The look whose `panel_appearance` applies. The catalog's verified look (in the snapshot, held by
 * main per account and replaced whole on every catalog read) is authoritative whenever it speaks,
 * including `null` for a look that was removed or failed: a menu read made before a pack change,
 * or still in flight across one, can never put an older appearance back. Only a catalog that has
 * never carried a look (catalog v1) defers to the workspace descriptor already fetched for the menu.
 */
export function panelAppearanceLook(
  catalog: LookPackPublished | null | undefined,
  workspace: LookPackPublished | null | undefined
): LookPackPublished | null {
  return catalog !== undefined ? catalog : (workspace ?? null)
}

/** Exact effective route id, then a valid default, else nothing (the legacy look). */
export function declaredPanelAppearance(
  look: LookPackPublished | null,
  routeId: string | null
): { mode: 'light' | 'dark' | 'automatic'; source: 'page' | 'app' } | null {
  const declared = look?.panel_appearance
  const routes = declared?.routes
  const page = routeId && routes && Object.hasOwn(routes, routeId) ? routes[routeId] : undefined

  if (isPanelAppearanceMode(page)) {
    return { mode: page, source: 'page' }
  }

  return isPanelAppearanceMode(declared?.default) ? { mode: declared.default, source: 'app' } : null
}

export function resolveAppPanelLook(
  app: Pick<AppDescriptor, 'look'>,
  outer: 'light' | 'dark',
  context: AppPanelLookContext = {}
): ResolvedAppPanelLook {
  const pack = app.look ?? null
  const panel = pack?.panel
  const declared = declaredPanelAppearance(panelAppearanceLook(app.look, context.workspaceLook), context.routeId ?? null)
  // `automatic` follows the outer Atum appearance, even under an app fixed to light or dark.
  const appearance = declared ? (declared.mode === 'automatic' ? outer : declared.mode) : outer
  // One ground for the whole panel: the declared panel background; a pack that declares only
  // v1.2 chrome paints that instead. Each comes with its own ramps, never a ramp from the other.
  const grounds = panel?.background ?? panel?.chrome ?? null
  const ramps = panel?.background ? panel.derived : panel?.chrome_derived
  const selected = grounds?.[appearance] ?? grounds?.light ?? null
  // A declared appearance never sits on a ground of the other tone: Atum's own card replaces it.
  const ground = declared && selected && selected.tone !== appearance ? null : selected
  const derived = appearance === 'dark' && grounds?.dark ? ramps?.dark : ramps?.light

  const accent = pack?.accent
    ? appearance === 'dark'
      ? (pack.accent.dark ?? pack.accent.light)
      : pack.accent.light
    : null

  const style: LookCssProperties = ground ? groundStyle(ground, derived) : {}

  const declaredBase =
    panel?.page_base?.[appearance] ?? panel?.page_base?.light ?? (ground?.tone === 'light' ? ground.base : null)

  const validBase = declaredBase && HEX6.test(declaredBase) ? declaredBase : null

  // Declared: the web page keeps its valid base for its first paint, whatever its tone. With none,
  // under a window of the other tone, Atum's own ground for the appearance paints it instead.
  const pageBase = !declared ? declaredBase : (validBase ?? (appearance !== outer ? APP_VIEW_FALLBACK_GROUND[appearance] : null))
  // Atum's states over the page read in the appearance's ink, so they sit on a ground of its tone.
  const hostGround = !declared || !pageBase ? null : hexTone(pageBase) === appearance ? pageBase : APP_VIEW_FALLBACK_GROUND[appearance]

  if (pageBase) {
    style['--app-panel-page-base'] = pageBase
  }

  if (hostGround) {
    style['--app-panel-host-ground'] = hostGround
  }

  const pageTone = declared ? appearance : pageBase ? hexTone(pageBase) : undefined

  if (accent) {
    style['--look-accent'] = accent
  }

  return {
    ground,
    tone: ground?.tone,
    ...(pageTone ? { pageTone } : {}),
    ...(pageBase && HEX6.test(pageBase) ? { pageBase } : {}),
    ...(hostGround ? { hostGround } : {}),
    accent,
    ...(declared ? { appearance, appearanceSource: declared.source } : {}),
    ...(declared && !ground && appearance !== outer ? { backing: true as const } : {}),
    style
  }
}

const HEX6 = /^#[0-9a-f]{6}$/i

/** A page ground is light when black ink out-contrasts white on it (ties go to black), the
 * same WCAG rule as the chips' accent ink (look/contrast.ts). */
function hexTone(hex: string): 'light' | 'dark' {
  return inkOnFill(hex) === LOOK_BLACK ? 'light' : 'dark'
}
