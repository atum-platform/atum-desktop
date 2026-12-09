import { describe, expect, it } from 'vitest'

import { DESKTOP_LOCALES } from './desktop-locale'
import {
  MATRIX_GOOGLE_BOUNDARY_COPY,
  matrixAttestationCopy,
  type MatrixGoogleBoundaryKey,
  matrixGoogleBoundaryText,
  matrixSyncRelativeTime
} from './matrix-google-boundary-copy'

const en = MATRIX_GOOGLE_BOUNDARY_COPY.en
const keys = Object.keys(en) as MatrixGoogleBoundaryKey[]
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
const all = DESKTOP_LOCALES.flatMap(locale =>
  keys.map(key => [locale, key, MATRIX_GOOGLE_BOUNDARY_COPY[locale][key]] as const)
)

/** Owner Decision #7 copy spec §5.3: the five lines that are a product name in every language. */
const BRAND_ONLY = new Set<MatrixGoogleBoundaryKey>([
  'googleBoundary.title',
  'googleBoundary.services.email',
  'googleBoundary.services.drive',
  'syncPill.popover.source.atumDrive',
  'syncPill.popover.source.googleDrive'
])

const JARGON = [
  'taint',
  'latch',
  'google_fence',
  'gbrain',
  'sqlite',
  'daemon',
  'relay',
  'managed-brain',
  'local-brain',
  '0604',
  '0259',
  '0290',
  '0503',
  '0538',
  '0620',
  'oauth',
  'token',
  'bisync',
  'rclone',
  'healthz',
  'swr',
  'mcp',
  'gvisor',
  'provenance',
  'notes-g',
  'gdrive',
  'status.json',
  'openrouter',
  'pkce',
  'casa',
  'sandbox',
  'quota'
]

const RETIRED_MONIKERS =
  /\bGPT\b|\bLuna\b|\bOpus\b|\bSonnet\b|\bHaiku\b|\bGemini\b|\bDeepSeek\b|\bKimi\b|\bGLM\b|\bNeon\b|\bSol\b|\bAstra\b|\bFable\b|Nguyệt Thực|Nhật Thực|Bình Minh|Thái Cực/

/** English UI words that must not be left in a Vietnamese line (product names stay in Latin script). */
const ENGLISH_UI_WORDS = new Set(
  (
    'settings connections connect connected reconnect disconnect retry refresh refreshing sync synced syncing offline ' +
    'allow cancel revoke open please file files memory status calendar data controls privacy plan plans assistant ' +
    'assistants confirm confirmed paused checking error ready skipped needs attention training model saving update ' +
    'storage folder account not now continue'
  ).split(' ')
)

describe('the Google boundary, attestation and sync pill copy', () => {
  it('has the 128 locked keys: 40 attestation, 37 Google boundary, 51 sync pill', () => {
    expect(keys).toHaveLength(128)
    expect(keys.filter(key => key.startsWith('attestation.'))).toHaveLength(40)
    expect(keys.filter(key => key.startsWith('googleBoundary.'))).toHaveLength(37)
    expect(keys.filter(key => key.startsWith('syncPill.'))).toHaveLength(51)
  })

  it('gives every locale the same keys and the same placeholders, never an empty line', () => {
    for (const locale of DESKTOP_LOCALES) {
      const table = MATRIX_GOOGLE_BOUNDARY_COPY[locale]

      expect(Object.keys(table), locale).toEqual(keys)

      for (const key of keys) {
        expect(table[key].trim().length, `${locale}.${key}`).toBeGreaterThan(0)
        expect(placeholders(table[key]), `${locale}.${key}`).toEqual(placeholders(en[key]))
      }
    }
  })

  it('keeps the locked English and Vietnamese lines exactly', () => {
    expect(en['googleBoundary.disconnectDescription']).toBe(
      'Your assistants stop accessing Gmail, Calendar and Google Drive right away, and Atum removes its searchable copy of your Google Drive files. Your files in Google, your Atum Drive, your notes and your past chats stay untouched.'
    )
    expect(MATRIX_GOOGLE_BOUNDARY_COPY.vi['attestation.dialog.checkbox']).toBe(
      'Tôi đã tắt huấn luyện mô hình trên gói {plan} đã kết nối và sẽ giữ ở trạng thái tắt khi Google còn kết nối.'
    )
    expect(MATRIX_GOOGLE_BOUNDARY_COPY.vi['syncPill.label.pausedLowDisk']).toBe('Tạm dừng — bộ nhớ sắp đầy')
    expect(MATRIX_GOOGLE_BOUNDARY_COPY['zh-hant']['googleBoundary.disconnectTitle']).toBe('要中斷 Google 連線嗎？')
  })

  it('never exclaims, in any locale', () => {
    expect(all.filter(([, , text]) => /[!！]/.test(text))).toEqual([])
  })

  it('never says “please” in English and writes curly apostrophes and quotes', () => {
    expect(keys.filter(key => /\bplease\b/i.test(en[key]))).toEqual([])
    expect(keys.filter(key => /['"]/.test(en[key]))).toEqual([])
    expect(en['attestation.dialog.settingsHint.chatgpt']).toContain('“Improve the model for everyone”')
  })

  it('uses no internal jargon and no retired model names, in any locale', () => {
    expect(all.filter(([, , text]) => JARGON.some(term => text.toLowerCase().includes(term)))).toEqual([])
    expect(all.filter(([, , text]) => RETIRED_MONIKERS.test(text))).toEqual([])
  })

  it('keeps the Vietnamese glossary and leaves no English UI words in Vietnamese', () => {
    const vi = MATRIX_GOOGLE_BOUNDARY_COPY.vi
    const denied = /nhân viên|đào tạo|tín dụng|\bProtons\b|\bApps\b|~\/Atum|name_bot|trả lại/i

    expect(keys.filter(key => denied.test(vi[key]))).toEqual([])

    const leaked = keys.flatMap(key =>
      vi[key]
        .replace(/\{\w+\}/g, ' ')
        .split(/[^\p{L}\p{N}]+/u)
        .filter(word => ENGLISH_UI_WORDS.has(word.toLowerCase()))
        .map(word => `${key}: ${word}`)
    )

    expect(leaked).toEqual([])
  })

  it('translates every line except the product names', () => {
    for (const locale of DESKTOP_LOCALES.filter(each => each !== 'en')) {
      for (const key of keys) {
        const same = MATRIX_GOOGLE_BOUNDARY_COPY[locale][key] === en[key]

        expect(same, `${locale}.${key}`).toBe(BRAND_ONLY.has(key))
      }
    }
  })
})

describe('matrixGoogleBoundaryText', () => {
  it('fills placeholders, writes numbers the locale’s way, and reads Vietnamese for an unknown locale', () => {
    expect(matrixGoogleBoundaryText('en', 'googleBoundary.connectedAs', { email: 'Lan' })).toBe('Connected as Lan')
    expect(matrixGoogleBoundaryText('en', 'syncPill.detail.conflictsMany', { count: 1200 })).toBe(
      '1,200 files have sync conflicts. Open your Atum Drive folder to review and keep the versions you want.'
    )
    expect(matrixGoogleBoundaryText('vi', 'syncPill.popover.sourceState.partial', { indexed: 9, skipped: 2 })).toBe(
      '9 sẵn sàng · bỏ qua 2'
    )
    expect(matrixGoogleBoundaryText('xx' as never, 'googleBoundary.connect')).toBe('Kết nối Google')
  })
})

describe('matrixAttestationCopy', () => {
  it('names one linked plan in every line that can, with its own settings hint', () => {
    const claude = matrixAttestationCopy('en', 'claude')

    expect(claude.bannerTitle).toBe('Confirm training is off on Claude')
    expect(claude.checkbox).toBe(
      'Model training is off on my linked Claude plan, and I’ll keep it off while Google is connected.'
    )
    expect(claude.settingsHint).toBe('In Claude, open Settings › Privacy and turn off “Help improve Claude”.')
    expect(claude.settingsLink).toBe('Open Claude privacy settings')
    expect(claude.confirm).toBe('Confirm and use Claude')
    expect(claude.confirmed('9 Dec 2026')).toBe('Model training off · confirmed 9 Dec 2026')
    expect(matrixAttestationCopy('vi', 'chatgpt').revokeConfirmTitle).toBe('Thu hồi xác nhận cho ChatGPT?')
  })

  it('uses the generic wording when no single plan is known, and leaves out plan-only lines', () => {
    const generic = matrixAttestationCopy('en')

    expect(generic.bannerTitle).toBe('Confirm training is off on your linked plan')
    expect(generic.checkbox).toBe(
      'Model training is off on my linked plan, and I’ll keep it off while Google is connected.'
    )
    expect(generic.confirm).toBe('Confirm and continue')
    expect(generic.rowTitle).toBe('Model training off')
    expect(generic.settingsHint).toBeUndefined()
    expect(generic.transferNote).toBeUndefined()
  })
})

describe('matrixSyncRelativeTime', () => {
  const now = Date.UTC(2026, 11, 9, 12)

  it.each([
    [10_000, 'just now', 'vừa xong'],
    [5 * 60_000, '5m ago', '5 phút trước'],
    [3 * 3_600_000, '3h ago', '3 giờ trước'],
    [2 * 86_400_000, '2d ago', '2 ngày trước']
  ])('says %ims ago as %s', (elapsed, english, vietnamese) => {
    expect(matrixSyncRelativeTime('en', now - elapsed, now)).toBe(english)
    expect(matrixSyncRelativeTime('vi', now - elapsed, now)).toBe(vietnamese)
  })

  it('treats a time in the future as just now', () => {
    expect(matrixSyncRelativeTime('en', now + 60_000, now)).toBe('just now')
  })
})
