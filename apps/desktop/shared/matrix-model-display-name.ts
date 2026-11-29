/**
 * A model's readable name. The catalog's own display name wins; an identifier-only entry is
 * still shown as words ("gpt-5.6-luna" → "GPT-5.6 Luna") instead of a raw id. The table keeps
 * the brands whose spelling is not title case.
 */
const MODEL_WORDS: Readonly<Record<string, string>> = {
  claude: 'Claude',
  deepseek: 'DeepSeek',
  gemini: 'Gemini',
  glm: 'GLM',
  gpt: 'GPT',
  grok: 'Grok',
  kimi: 'Kimi',
  llama: 'Llama',
  minimax: 'MiniMax',
  qwen: 'Qwen'
}

/** Brands written with their version after a hyphen, as the products do ("GPT-5.6"). */
const VERSION_HYPHEN = new Set(['GPT'])

function modelWord(word: string): string {
  const known = MODEL_WORDS[word.toLocaleLowerCase()]

  if (known) {
    return known
  }

  return word.length ? word[0].toUpperCase() + word.slice(1) : word
}

/**
 * The retired moniker family (owner 2026-11-28), compared after folding case, diacritics and
 * separators: "Nguyệt Thực 1.3", "nguyet_thuc" and "NHAT-THUC" all match. No text that matches
 * may ever be shown as a model name, whichever source carried it.
 */
const RETIRED_MONIKERS = ['nguyetthuc', 'nhatthuc', 'binhminh', 'thaicuc'] as const

/** The neutral word for one of Atum's models whose plain name is not known. */
export const MATRIX_MODEL_NAME_PENDING = 'Atum'

function foldModelText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/đ/giu, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '')
}

/** True when a name or model reference carries one of the retired monikers in any spelling. */
export function isRetiredModelMoniker(text: unknown): boolean {
  if (typeof text !== 'string') {
    return false
  }

  const folded = foldModelText(text)

  return RETIRED_MONIKERS.some(moniker => folded.includes(moniker))
}

/**
 * A model's readable name, never a retired moniker: a display name that carries one is ignored
 * and the name is derived from the id; an id that is itself one of Atum's aliases (`nguyet-thuc`
 * would read "Nguyet Thuc") gives the neutral "Atum". A caller that knows the served model's plain
 * name passes it as the display name.
 */
export function matrixModelDisplayName(model: string, displayName?: string): string {
  const derived = derivedModelName(model, displayName)

  return isRetiredModelMoniker(derived) ? MATRIX_MODEL_NAME_PENDING : derived
}

function derivedModelName(model: string, displayName?: string): string {
  const named = displayName?.trim()

  // A catalog that repeats the id has no display name of its own; derive one instead.
  if (named && named !== model.trim() && !isRetiredModelMoniker(named)) {
    return named
  }

  const words = model
    .trim()
    .split(/[-_/\s]+/u)
    .filter(Boolean)
    .map(modelWord)

  const joined = words.reduce<string[]>((parts, word) => {
    const previous = parts.at(-1)

    if (previous && VERSION_HYPHEN.has(previous) && /^\d/u.test(word)) {
      parts[parts.length - 1] = `${previous}-${word}`
    } else {
      parts.push(word)
    }

    return parts
  }, [])

  return joined.join(' ') || model
}
