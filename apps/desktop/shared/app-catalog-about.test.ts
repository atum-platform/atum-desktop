import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { APP_ABOUT_LINK_FIELDS, appAboutShown, parseAppAbout, parseAppCatalog } from './app-catalog'
import { appPublicUrlHost, isAppPublicUrl } from './app-public-url'

// atum-platform 7a6297b69 (#1196), spec/app-catalog/v1.2/fixtures, byte for byte.
const fixtures = resolve(__dirname, '__fixtures__/app-catalog-v1.2')
const read = (name: string) => JSON.parse(readFileSync(resolve(fixtures, name), 'utf8')) as Record<string, unknown>

describe('the shared public URL rule (AppPublicUrlSchema vectors)', () => {
  const vectors = read('public-urls.json') as { profile: string; accept: string[]; reject: string[] }

  it('is the platform vector file', () => {
    expect(vectors.profile).toBe('atum.app-public-url-vectors/1')
    expect(vectors.accept.length).toBeGreaterThan(10)
    expect(vectors.reject.length).toBeGreaterThan(40)
  })

  it.each(vectors.accept.map(value => [value.length > 80 ? `${value.slice(0, 60)}… (${value.length})` : value, value]))(
    'accepts %s',
    (_label, value) => {
      expect(isAppPublicUrl(value)).toBe(true)
      expect(appPublicUrlHost(value)).toBe(new URL(value).host)
    }
  )

  it.each(vectors.reject.map(value => [JSON.stringify(value.length > 80 ? `${value.slice(0, 60)}… (${value.length})` : value), value]))(
    'rejects %s',
    (_label, value) => {
      expect(isAppPublicUrl(value)).toBe(false)
      expect(appPublicUrlHost(value)).toBeNull()
    }
  )

  it.each([[undefined], [null], [42], [{ url: 'https://example.com/' }]])('rejects a non-string %s', value => {
    expect(isAppPublicUrl(value)).toBe(false)
  })
})

describe('About fields on the real catalog wire bytes', () => {
  it.each(['wire/desktop-catalog-about.json', 'wire/ios-catalog-about.json'])('%s: declared fields decode, absent ones stay absent', name => {
    const catalog = parseAppCatalog(read(name))
    const managed = catalog.apps.find(app => app.app === 'wiremanaged')!
    const plain = catalog.apps.find(app => app.app === 'wire-plain')!

    expect(managed).toMatchObject({
      developer_name: 'Wire Fixture Studio',
      website_url: 'https://wire-managed.example/',
      privacy_url: 'https://wire-managed.example/legal/privacy',
      terms_url: 'https://wire-managed.example/legal/terms',
      support_url: 'https://support.wire-managed.example/help'
    })

    for (const key of ['developer_name', ...APP_ABOUT_LINK_FIELDS]) {
      expect(plain).not.toHaveProperty(key)
    }

    // A description alone is enough for the section; every fixture app declares one.
    expect(appAboutShown(managed, 'en')).toBe(true)
    expect(appAboutShown(plain, 'en')).toBe(true)
    expect(appAboutShown({ ...plain, description: null }, 'en')).toBe(false)
    expect(appAboutShown({ ...plain, description: null, support_url: 'https://help.example/' }, 'en')).toBe(true)
  })

  it('shows About only when the screen would draw something in this locale (or English)', () => {
    const bare = { description: null }

    // A description only in a language that is neither the active one nor English is not shown.
    expect(appAboutShown({ ...bare, description: { fr: 'Bonjour' } }, 'vi')).toBe(false)
    expect(appAboutShown({ ...bare, description: { fr: 'Bonjour' } }, 'en')).toBe(false)
    expect(appAboutShown({ ...bare, description: { fr: 'Bonjour' } }, 'fr')).toBe(true)
    // English is the fallback the screen reads.
    expect(appAboutShown({ ...bare, description: { en: 'Hello' } }, 'vi')).toBe(true)
    // Blank text draws nothing.
    expect(appAboutShown({ ...bare, description: { vi: '  ', en: '' } }, 'vi')).toBe(false)
    expect(appAboutShown({ ...bare, developer_name: '   ' }, 'en')).toBe(false)
    // An invalid link that reached the descriptor is never drawn, so it never shows About.
    expect(appAboutShown({ ...bare, website_url: 'http://insecure.example/' }, 'en')).toBe(false)
    expect(appAboutShown({ ...bare, developer_name: 'Studio' }, 'en')).toBe(true)
  })

  it('leaves an app that declares nothing byte-for-byte the same descriptor as before', () => {
    const catalog = read('wire/desktop-catalog-about.json') as { apps: Array<Record<string, unknown>> }
    const plain = catalog.apps.find(app => app.app === 'wire-plain')!
    const stripped = { ...catalog, apps: [plain] }

    expect(parseAppCatalog(stripped).apps[0]).toEqual(parseAppCatalog({ ...catalog, apps: [{ ...plain }] }).apps[0])
    expect(Object.keys(parseAppCatalog(stripped).apps[0]!).filter(key => key.endsWith('_url') || key === 'developer_name')).toEqual([])
  })

  it('maps the signed with/without fixtures through the same About rule', () => {
    const [withAbout] = (read('signed.with-about.response.json') as { apps: Array<Record<string, unknown>> }).apps
    const [withoutAbout] = (read('signed.without-about.response.json') as { apps: Array<Record<string, unknown>> }).apps

    expect(parseAppAbout(withAbout!)).toEqual({
      developer_name: 'River Studio',
      website_url: 'https://river.example/',
      privacy_url: 'https://river.example/legal/privacy',
      terms_url: 'https://river.example/legal/terms',
      support_url: 'https://support.river.example/help'
    })
    expect(parseAppAbout(withoutAbout!)).toEqual({})
  })

  it('drops a malformed URL on its own and never fails the catalog', () => {
    const [invalid] = (read('signed.invalid-about-url.response.json') as { apps: Array<Record<string, unknown>> }).apps
    expect(parseAppAbout(invalid!)).toEqual({})

    const catalog = read('wire/desktop-catalog-about.json') as { apps: Array<Record<string, unknown>> }
    const managed = catalog.apps.find(app => app.app === 'wiremanaged')!

    const parsed = parseAppCatalog({
      ...catalog,
      apps: [
        {
          ...managed,
          terms_url: invalid!.terms_url,
          privacy_url: 'javascript:alert(1)',
          website_url: 'https://wire-managed.example/a?b=c',
          support_url: 'https://WIRE-MANAGED.example/help',
          developer_name: '   '
        }
      ]
    }).apps[0]!

    for (const key of ['developer_name', ...APP_ABOUT_LINK_FIELDS]) {
      expect(parsed).not.toHaveProperty(key)
    }

    expect(parsed.app).toBe('wiremanaged')
  })

  it('caps the developer name at 120 characters (longer is dropped, not cut)', () => {
    expect(parseAppAbout({ developer_name: 'x'.repeat(120) })).toEqual({ developer_name: 'x'.repeat(120) })
    expect(parseAppAbout({ developer_name: 'x'.repeat(121) })).toEqual({})
    expect(parseAppAbout({ developer_name: 7 })).toEqual({})
  })
})
