import { describe, expect, it } from 'vitest'

import { DESKTOP_LOCALES } from './desktop-locale'
import { providerUpdatesLine, providerUpdatesPillState, type ProviderUpdatesSnapshot } from './matrix-provider-updates'
import {
  MATRIX_PROVIDER_UPDATES_COPY,
  type MatrixProviderUpdatesKey,
  matrixProviderUpdatesText
} from './matrix-provider-updates-copy'

const en = MATRIX_PROVIDER_UPDATES_COPY.en
const vi = MATRIX_PROVIDER_UPDATES_COPY.vi
const keys = Object.keys(en) as MatrixProviderUpdatesKey[]
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
const all = DESKTOP_LOCALES.flatMap(locale => keys.map(key => [locale, key, MATRIX_PROVIDER_UPDATES_COPY[locale][key]] as const))

/** Copy spec §2.3: internal words a person never needs to read. */
const JARGON =
  /\bRPC\b|\bCLI\b|\bdaemon\b|\bbinary\b|\bnpm\b|\bCodex\b|\bproviders?\b|\bT3\b|\bsidecar\b|\b(?:sub)?process\b|\bpackages?\b|\btokens?\b|\bOAuth\b|\brelay\b|\bsandbox\b|\bIPC\b|\bAPI\b|\bWebSocket\b/i

const RETIRED_MONIKERS =
  /\bGPT\b|\bLuna\b|\bOpus\b|\bSonnet\b|\bHaiku\b|\bGemini\b|\bDeepSeek\b|\bKimi\b|\bGLM\b|\bNeon\b|\bSol\b|\bAstra\b|\bFable\b|Nguyệt Thực|Nhật Thực|Bình Minh|Thái Cực/

/** English UI words that must not be left in a Vietnamese line (product names and `AI` in `Gói AI` stay Latin). */
const ENGLISH_UI_WORDS = new Set(
  (
    'update updates updated updating now check checking available retry try again offline online plan plans assistant ' +
    'assistants task status waiting idle background open please settings connections error failed'
  ).split(' ')
)

const LATIN_ALLOWED = new Set(['Atum', 'ChatGPT', 'Claude', 'Antigravity', 'OpenCode', 'AI'])

describe('the AI plan update copy', () => {
  it('has the 33 locked keys: 16 section/status, 4 actions, 5 pill, 8 accessible labels', () => {
    expect(keys).toHaveLength(33)
    expect(keys.filter(key => key.startsWith('providerUpdates.section.') || key.startsWith('providerUpdates.status.'))).toHaveLength(16)
    expect(keys.filter(key => key.startsWith('providerUpdates.action.'))).toHaveLength(4)
    expect(keys.filter(key => key.startsWith('providerUpdates.pill.'))).toHaveLength(5)
    expect(keys.filter(key => key.startsWith('providerUpdates.a11y.'))).toHaveLength(8)
    expect(all).toHaveLength(165)
  })

  it('gives every locale the same keys and the same placeholders, never an empty line', () => {
    for (const locale of DESKTOP_LOCALES) {
      const table = MATRIX_PROVIDER_UPDATES_COPY[locale]

      expect(Object.keys(table), locale).toEqual(keys)

      for (const key of keys) {
        expect(table[key].trim().length, `${locale}.${key}`).toBeGreaterThan(0)
        expect(placeholders(table[key]), `${locale}.${key}`).toEqual(placeholders(en[key]))
      }
    }
  })

  it('keeps the locked English and Vietnamese lines exactly', () => {
    expect(en['providerUpdates.section.tip']).toBe(
      'Atum updates ChatGPT, Claude, Antigravity and OpenCode quietly in the background when no assistant is using them.'
    )
    expect(en['providerUpdates.status.failedPlan']).toBe('Couldn’t update {plan} — try again')
    expect(en['providerUpdates.status.offline']).toBe('Offline — updates will resume when back online')
    expect(en['providerUpdates.pill.plansNeedsAttention']).toBe('AI plan update needs attention')
    expect(vi['providerUpdates.section.rowTitle']).toBe('Cập nhật gói AI')
    expect(vi['providerUpdates.status.failed']).toBe('Chưa cập nhật được — hãy thử lại')
    expect(vi['providerUpdates.pill.openAiPlans']).toBe('Mở Gói AI')
    expect(vi['providerUpdates.a11y.planStatus']).toBe('Trạng thái cập nhật {plan}: {status}')
    expect(MATRIX_PROVIDER_UPDATES_COPY['zh-hant']['providerUpdates.status.offline']).toBe('離線 — 恢復連線後將繼續更新')
  })

  it('never exclaims, in any locale', () => {
    expect(all.filter(([, , text]) => /[!！]/.test(text))).toEqual([])
  })

  it('never says “please” in English and writes curly apostrophes, em dashes and ellipses', () => {
    expect(keys.filter(key => /\bplease\b/i.test(en[key]))).toEqual([])
    expect(keys.filter(key => /['"]/.test(en[key]))).toEqual([])
    expect(all.filter(([, , text]) => /\.\.\.|\s-\s/.test(text))).toEqual([])
  })

  it('uses no internal jargon and no retired model names, in any locale', () => {
    expect(all.filter(([, , text]) => JARGON.test(text))).toEqual([])
    expect(all.filter(([, , text]) => RETIRED_MONIKERS.test(text))).toEqual([])
  })

  it('keeps the Vietnamese glossary and leaves no English UI words in Vietnamese', () => {
    const denied = /nhân viên|đào tạo|tín dụng|\bProtons\b|\bApps\b|~\/Atum|name_bot|trả lại/i

    expect(keys.filter(key => denied.test(vi[key]))).toEqual([])
    expect(vi['providerUpdates.section.tip']).toContain('trợ lý')
    expect(vi['providerUpdates.action.tryAgain']).toBe('Thử lại')

    const words = keys.flatMap(key => vi[key].replace(/\{\w+\}/g, ' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(word => [key, word] as const))

    expect(words.filter(([, word]) => ENGLISH_UI_WORDS.has(word.toLowerCase())).map(([key, word]) => `${key}: ${word}`)).toEqual([])
    // Only product names and the `AI` of `Gói AI` stay in plain ASCII Latin script.
    expect(words.filter(([, word]) => /^[A-Za-z]+$/.test(word) && !LATIN_ALLOWED.has(word) && !/^[a-z]+$/.test(word))
      .map(([key, word]) => `${key}: ${word}`)).toEqual([])
  })

  it('translates every line, never left in English', () => {
    for (const locale of DESKTOP_LOCALES.filter(each => each !== 'en')) {
      for (const key of keys) {
        expect(MATRIX_PROVIDER_UPDATES_COPY[locale][key], `${locale}.${key}`).not.toBe(en[key])
      }
    }
  })
})

describe('matrixProviderUpdatesText', () => {
  it('fills {plan} and {status}, and reads Vietnamese for an unknown locale', () => {
    expect(matrixProviderUpdatesText('en', 'providerUpdates.status.updatingPlan', { plan: 'Claude' })).toBe('Updating Claude in background…')
    expect(matrixProviderUpdatesText('en', 'providerUpdates.a11y.planStatus', { plan: 'ChatGPT', status: 'Up to date' }))
      .toBe('ChatGPT update status: Up to date')
    expect(matrixProviderUpdatesText('vi', 'providerUpdates.a11y.updatePlanNow', { plan: 'OpenCode' })).toBe('Cập nhật OpenCode ngay')
    expect(matrixProviderUpdatesText('xx' as never, 'providerUpdates.action.updateNow')).toBe('Cập nhật ngay')
  })
})

describe('providerUpdatesLine', () => {
  const snapshot = (plans: ProviderUpdatesSnapshot['plans'], extra: Partial<ProviderUpdatesSnapshot> = {}): ProviderUpdatesSnapshot =>
    ({ plans, checking: false, offline: false, ...extra })

  it('follows the §5.2 priority order and names a plan only when it alone holds the state', () => {
    expect(providerUpdatesLine(snapshot([{ plan: 'codex', state: 'up_to_date' }]), 'en'))
      .toEqual({ state: 'up_to_date', text: 'Up to date' })
    expect(providerUpdatesLine(snapshot([{ plan: 'codex', state: 'available' }, { plan: 'claude', state: 'up_to_date' }]), 'en'))
      .toEqual({ state: 'available', text: 'Update available for ChatGPT', plan: 'codex', action: 'updateNow' })
    expect(providerUpdatesLine(snapshot([{ plan: 'codex', state: 'available' }, { plan: 'claude', state: 'available' }]), 'en'))
      .toEqual({ state: 'available', text: 'Update available', action: 'updateNow' })
    expect(providerUpdatesLine(snapshot([{ plan: 'codex', state: 'failed' }, { plan: 'claude', state: 'updating' }]), 'en'))
      .toMatchObject({ state: 'updating', text: 'Updating Claude in background…' })
    expect(providerUpdatesLine(snapshot([{ plan: 'antigravity', state: 'waiting_for_turn' }, { plan: 'claude', state: 'failed' }]), 'vi'))
      .toMatchObject({ state: 'waiting_for_turn', text: 'Đang chờ Antigravity hoàn tất tác vụ hiện tại' })
    expect(providerUpdatesLine(snapshot([{ plan: 'opencode', state: 'failed' }]), 'en'))
      .toEqual({ state: 'failed', text: 'Couldn’t update OpenCode — try again', plan: 'opencode', action: 'tryAgain' })
    expect(providerUpdatesLine(snapshot([{ plan: 'codex', state: 'available' }], { offline: true }), 'en'))
      .toEqual({ state: 'offline', text: 'Offline — updates will resume when back online' })
    expect(providerUpdatesLine(snapshot([{ plan: 'codex', state: 'up_to_date' }], { checking: true }), 'en'))
      .toEqual({ state: 'checking', text: 'Checking for updates…' })
    expect(providerUpdatesLine(snapshot([{ plan: 'claude', state: 'updated' }]), 'en'))
      .toEqual({ state: 'updated', text: 'Claude updated', plan: 'claude' })
  })

  it('folds into the pill as attention › available › updating, and nothing otherwise', () => {
    expect(providerUpdatesPillState(null)).toBeNull()
    expect(providerUpdatesPillState(snapshot([{ plan: 'codex', state: 'up_to_date' }, { plan: 'claude', state: 'waiting_for_turn' }]))).toBeNull()
    expect(providerUpdatesPillState(snapshot([{ plan: 'codex', state: 'updating' }]))).toBe('updating')
    expect(providerUpdatesPillState(snapshot([{ plan: 'codex', state: 'updating' }, { plan: 'claude', state: 'available' }]))).toBe('available')
    expect(providerUpdatesPillState(snapshot([{ plan: 'codex', state: 'failed' }, { plan: 'claude', state: 'available' }]))).toBe('failed')
  })
})
