import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useReducer, useRef } from 'react'

import type { MatrixCompanyBridge } from '../../../shared/matrix-company'
import {
  type CompanyTheme,
  CompanyThemeResponseSchema,
  type CompanyThemeSwatch
} from '../../../shared/matrix-company-team-space'

import { onTeamSpaceAccountChange } from './account-change'
import { teamSpaceKey } from './keys'
import { requestTeamSpace } from './request'

/**
 * Slice T (T-D): the company's logo-derived workspace accent. The renderer only extracts bounded
 * OKLCH seeds from the logo; the Shell derives and stores the `#RRGGBB` tokens, and they are set
 * on the Team Space root only, never on `document.documentElement`.
 */

const SIDE = 64
const BINS = 24

/** sRGB bytes to OKLCH (Ottosson's OKLab, as in the vendored MIT T3 `themePalette.ts:612`). */
export function rgbToOklch(r: number, g: number, b: number): CompanyThemeSwatch {
  const linear = (v: number) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  const [lr, lg, lb] = [linear(r), linear(g), linear(b)]
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s

  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(a, bb),
    h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 }
}

const bounded = (value: number, max: number) => Math.round(Math.min(max, Math.max(0, value)) * 1000) / 1000

/**
 * Ranked swatches (at most 4) from a 64×64 RGBA buffer: translucent, near-white, near-black and
 * grey pixels are dropped; fewer than 3 % of the opaque pixels left means no distinct color (`[]`).
 */
export function extractLogoSwatches(rgba: ArrayLike<number>): CompanyThemeSwatch[] {
  const bins = Array.from({ length: BINS }, () => ({ w: 0, l: 0, c: 0, x: 0, y: 0 }))
  let opaque = 0
  let kept = 0

  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) {continue}
    opaque++
    const { l, c, h } = rgbToOklch(rgba[i], rgba[i + 1], rgba[i + 2])

    if (l > 0.93 || l < 0.15 || c < 0.04) {continue}
    kept++
    const w = c * (1 - Math.abs(l - 0.6))
    const bin = bins[Math.floor(h / (360 / BINS)) % BINS]
    const radians = (h * Math.PI) / 180
    bin.w += w
    bin.l += w * l
    bin.c += w * c
    bin.x += w * Math.cos(radians)
    bin.y += w * Math.sin(radians)
  }

  if (!opaque || kept < opaque * 0.03) {return []}

  return bins.filter(bin => bin.w > 0).sort((a, b) => b.w - a.w).slice(0, 4).map(bin => ({
    l: bounded(bin.l / bin.w, 1),
    c: bounded(bin.c / bin.w, 0.4),
    h: bounded(((Math.atan2(bin.y, bin.x) * 180) / Math.PI + 360) % 360, 360)
  }))
}

/** The logo the renderer already shows (an authenticated data/blob URL), downsampled on a canvas. */
export async function logoSwatches(url: string): Promise<CompanyThemeSwatch[]> {
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIDE
  const context = canvas.getContext('2d', { willReadFrequently: true })

  if (!context) {throw new Error('matrix_company_theme_canvas')}
  context.drawImage(image, 0, 0, SIDE, SIDE)

  return extractLogoSwatches(context.getImageData(0, 0, SIDE, SIDE).data)
}

/** Derived tokens as Team Space root variables for the current appearance; neutral and off set nothing. */
export function workspaceThemeStyle(theme: CompanyTheme | undefined, dark: boolean): CSSProperties | undefined {
  if (theme?.state !== 'derived') {return undefined}
  const t = theme.tokens[dark ? 'dark' : 'light']

  return {
    '--atum-accent': t.accent, '--dt-primary': t.accent,
    '--atum-on-accent': t.onAccent, '--dt-primary-foreground': t.onAccent,
    '--atum-team-accent-text': t.accentText,
    '--atum-row-selected': t.accentSoft,
    '--ak-focus': t.focusRing, '--dt-ring': t.focusRing,
    '--atum-roster-bg': t.sidebarWash
  } as CSSProperties
}

/* One account's themes at a time: an account switch drops every entry before anything renders from it. */
let themes = new Map<string, CompanyTheme>()
let themeAccount: string | null | undefined

export function bindWorkspaceThemeAccount(accountKey: string | null) {
  if (themeAccount !== accountKey) {
    // A new map also retires in-flight work if the same account signs back in.
    themes = new Map()
    themeAccount = accountKey
  }
}

onTeamSpaceAccountChange(bindWorkspaceThemeAccount)

export type WorkspaceThemeOutcome = 'saved' | 'forbidden' | 'conflict' | 'failed'
export type WorkspaceThemeWrite = { action: 'reset' } | { action: 'set'; swatches: CompanyThemeSwatch[]; selection: number }

export interface WorkspaceThemeControl {
  /** Undefined until read, and on an older server (404) or any unreadable answer: neutral. */
  theme?: CompanyTheme
  refresh(): Promise<void>
  write(input: WorkspaceThemeWrite): Promise<WorkspaceThemeOutcome>
}

/**
 * The selected company's theme. Every answer is stored under the (account, company) it was asked
 * for and the view reads only the current key, so a late answer for A never paints B or Personal.
 */
export function useWorkspaceTheme(bridge: MatrixCompanyBridge, accountKey: string, companyId?: string): WorkspaceThemeControl {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  bindWorkspaceThemeAccount(accountKey)
  const session = themes
  const key = companyId ? teamSpaceKey(accountKey, companyId) : undefined
  const active = useRef<string | undefined>(undefined)
  const read = useRef<symbol | undefined>(undefined)

  useLayoutEffect(() => {
    active.current = key

    return () => {
      active.current = undefined
      read.current = undefined
    }
  }, [key])

  const store = useCallback((value: unknown, ok: boolean) => {
    if (!key || session !== themes) {return}
    const parsed = ok ? CompanyThemeResponseSchema.safeParse(value) : undefined

    if (parsed?.success && parsed.data.companyId === companyId) {
      const prior = session.get(key)
      const next = parsed.data.theme

      if (prior && (prior.avatarRevision > next.avatarRevision || prior.themeRevision > next.themeRevision)) {return}
      session.set(key, next)
    } else {session.delete(key)}

    rerender()
  }, [companyId, key, session])

  const refresh = useCallback(async () => {
    if (!companyId || !key || session !== themes || active.current !== key) {return}
    const previous = session.get(key)
    const attempt = Symbol()
    read.current = attempt
    const result = await requestTeamSpace(bridge, { action: 'workspace-theme', companyId })

    // A delayed refusal must not erase a write. A newer avatar revision can still supersede it.
    if (attempt === read.current && (result.ok || previous === session.get(key))) {
      store(result.ok && result.value, result.ok)
    }
  }, [bridge, companyId, key, session, store])

  useEffect(() => { void refresh() }, [refresh])

  const theme = key ? session.get(key) : undefined

  const write = useCallback(async (input: WorkspaceThemeWrite): Promise<WorkspaceThemeOutcome> => {
    // The renderer may have switched accounts or companies while the logo decoded.
    if (!companyId || !theme || session !== themes || active.current !== key) {return 'failed'}

    const result = await requestTeamSpace(bridge, { action: 'workspace-theme-write', companyId, input: {
      ...input, requestId: globalThis.crypto.randomUUID(),
      expectedAvatarRevision: theme.avatarRevision, expectedThemeRevision: theme.themeRevision } })

    if (session !== themes) {return 'failed'}

    if (result.ok) {
      store(result.value, true)

      return 'saved'
    }

    // A lost answer may have committed. Read the current revisions without replaying the write.
    if (result.error === 'conflict' || result.error === 'unavailable') {void refresh()}

    return result.error === 'denied' ? 'forbidden' : result.error === 'conflict' ? 'conflict' : 'failed'
  }, [bridge, companyId, key, refresh, session, store, theme])

  return { theme, refresh, write }
}
