/*
 * T3 Code's short model names, taken as is: `modelShortName` from packages/provider-core/src/modelShortName.ts and
 * `resolveModelShortName` from packages/client-runtime/src/providerClients.ts (its driver families from the same
 * file's `providerClients` registry), https://github.com/pingdotgg/t3code at ed478ae0aec490af4c534626da8bae829f3bc966.
 * MIT License, Copyright (c) 2026 T3 Tools Inc. The notice is kept in
 * apps/desktop/third-party/licenses/app/t3code-LICENSE.txt.
 *
 * The chip shows the provider's mark beside the name, so the family word is dropped where the mark already says it:
 * "Claude Sonnet 5.5" beside Claude's mark reads "Sonnet 5.5", "GPT-6.1-Sol" beside ChatGPT's reads "6.1 Sol".
 * Desktop seam: the driver comes from the picker's provider id (`driverFor` in shared-agent-model-picker.tsx).
 */

const FAMILY_PREFIXES = ['Claude ', 'GPT-', 'GPT ', 'Gemini ', 'Muse ', 'Grok '] as const

// Words that describe a variant within a family rather than name a model. Off the
// family's native provider there is no icon saying which family "4 Pro" belongs to.
const VARIANT_WORDS = new Set([
  'pro',
  'flash',
  'mini',
  'max',
  'lite',
  'nano',
  'ultra',
  'plus',
  'fast',
  'turbo',
  'preview',
  'latest',
  'thinking',
  'reasoning',
  'build',
  'code',
  'image',
  'vision',
  'audio',
  'live',
  'custom',
  'tools',
  'exp',
  'experimental',
  'chat',
  'tts',
  'stt',
  'non',
  'transcribe'
])

const VERSION = /^v?\d+(?:\.\d+)*[a-z]?$/i

const VENDOR_PREFIX = /^[A-Z][\w.&\- ]{0,24}: (?=\S)/

/** `providerClients` model families per T3 driver kind. */
const MODEL_FAMILIES: Readonly<Record<string, readonly string[]>> = {
  codex: ['GPT-', 'GPT '],
  claudeAgent: ['Claude '],
  antigravity: ['Gemini ']
}

export function modelShortName(name: string, nativeFamilies: ReadonlyArray<string>): string | undefined {
  const unprefixed = name.replace(VENDOR_PREFIX, '')
  const short = withoutFamily(unprefixed, nativeFamilies) ?? (namesModel(unprefixed) ? unprefixed : name)

  return short === name ? undefined : short
}

export function resolveModelShortName(
  model: { readonly name: string; readonly shortName?: string | undefined },
  driverKind: string | null | undefined
): string | undefined {
  if (model.shortName) {return model.shortName}

  const families = driverKind ? MODEL_FAMILIES[driverKind] : undefined

  return modelShortName(model.name, families ?? [])
}

/**
 * A chip label is "name", "name · effort" or "plan · name · effort": each part is shortened on its own, and a part
 * that is not a model name ("High", "ChatGPT") comes back unchanged.
 */
export function shortChipLabel(label: string, driverKind: string | null | undefined): string {
  return label
    .split(' · ')
    .map(part => resolveModelShortName({ name: part }, driverKind) ?? part)
    .join(' · ')
}

function withoutFamily(name: string, nativeFamilies: ReadonlyArray<string>): string | undefined {
  const prefix = FAMILY_PREFIXES.find(candidate => name.startsWith(candidate))

  if (!prefix) {return undefined}

  const rest = name.slice(prefix.length).trim()
  const keep = nativeFamilies.includes(prefix) ? nonVersionWords(rest).length > 0 : namesModel(rest)

  if (!keep) {return undefined}

  return /\s/.test(rest) ? rest : rest.replaceAll('-', ' ')
}

function nonVersionWords(text: string): ReadonlyArray<string> {
  return text
    .replace(/\(.*?\)/g, ' ')
    .split(/[\s-]+/)
    .filter(word => word.length > 0 && !VERSION.test(word))
}

function namesModel(text: string): boolean {
  return nonVersionWords(text).some(word => !VARIANT_WORDS.has(word.toLowerCase()))
}
