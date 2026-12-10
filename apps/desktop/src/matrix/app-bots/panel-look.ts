import type { AppDescriptor } from '../../../shared/app-catalog'
import type { LookPackGround } from '../../../shared/look-pack'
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
  accent: string | null
  style: LookCssProperties
}

export function resolveAppPanelLook(
  app: Pick<AppDescriptor, 'look'>,
  appearance: 'light' | 'dark'
): ResolvedAppPanelLook {
  const pack = app.look ?? null
  const panel = pack?.panel
  // One ground for the whole panel: the declared panel background; a pack that declares only
  // v1.2 chrome paints that instead. Each comes with its own ramps, never a ramp from the other.
  const grounds = panel?.background ?? panel?.chrome ?? null
  const ramps = panel?.background ? panel.derived : panel?.chrome_derived
  const ground = grounds?.[appearance] ?? grounds?.light ?? null
  const derived = appearance === 'dark' && grounds?.dark ? ramps?.dark : ramps?.light
  const accent = pack?.accent
    ? appearance === 'dark'
      ? (pack.accent.dark ?? pack.accent.light)
      : pack.accent.light
    : null
  const style: LookCssProperties = ground ? groundStyle(ground, derived) : {}

  const pageBase =
    panel?.page_base?.[appearance] ?? panel?.page_base?.light ?? (ground?.tone === 'light' ? ground.base : null)

  if (pageBase) {
    style['--app-panel-page-base'] = pageBase
  }

  const pageTone = pageBase ? hexTone(pageBase) : undefined

  if (accent) {
    style['--look-accent'] = accent
  }

  return {
    ground,
    tone: ground?.tone,
    ...(pageTone ? { pageTone } : {}),
    ...(pageBase && /^#[0-9a-f]{6}$/i.test(pageBase) ? { pageBase } : {}),
    accent,
    style
  }
}

/** A page ground is light when black ink out-contrasts white on it (ties go to black), the
 * same WCAG rule as the chips' accent ink (look/contrast.ts). */
function hexTone(hex: string): 'light' | 'dark' {
  return inkOnFill(hex) === LOOK_BLACK ? 'light' : 'dark'
}
