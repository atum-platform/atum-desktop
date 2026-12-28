import * as z from 'zod/v4-mini'

import {
  MATRIX_LINK_PREVIEW_IMAGE_MAX,
  type MatrixLinkPreview,
  matrixLinkPreviewHost,
  matrixPreviewableLinkUrl
} from './matrix-link-preview-helpers'

export {
  MATRIX_LINK_PREVIEW_IMAGE_MAX,
  MATRIX_LINK_PREVIEW_IPC,
  MATRIX_LINK_PREVIEW_URL_MAX,
  matrixBotLinkPreviewUrl,
  matrixFirstPreviewLink,
  type MatrixLinkPreview,
  type MatrixLinkPreviewBridge,
  matrixLinkPreviewDay,
  matrixLinkPreviewHost,
  matrixLinkPreviewKey
} from './matrix-link-preview-helpers'

const TITLE_MAX = 300
const DESCRIPTION_MAX = 600
const SITE_MAX = 100

/** Visible text only: no control characters, whitespace collapsed, bounded. */
function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  // eslint-disable-next-line no-control-regex
  const clean = value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/gu, ' ').trim()

  if (!clean) {
    return undefined
  }

  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean
}

const openGraphSchema = z.object({
  'og:image': z.optional(z.unknown()),
  'og:site_name': z.optional(z.unknown()),
  'og:title': z.optional(z.unknown()),
  'og:description': z.optional(z.unknown())
})

const previewResultSchema = z.object({
  url: z.string(),
  siteName: z.optional(z.unknown()),
  title: z.optional(z.unknown()),
  description: z.optional(z.unknown()),
  image: z.catch(z.optional(z.string()), undefined)
})

const mxcSchema = z.string().check(z.regex(/^mxc:\/\/[^/\s?#]+\/[^/\s?#]+$/u))

/** The page's picture as the server stored it (`og:image`, an `mxc://` URI), or null. */
export function matrixLinkPreviewImageMxc(og: unknown): string | null {
  const parsed = openGraphSchema.safeParse(og)

  if (!parsed.success) {
    return null
  }

  const mxc = mxcSchema.safeParse(parsed.data['og:image'])

  return mxc.success ? mxc.data : null
}

/**
 * A card from the server's Open Graph answer. Null when there is nothing a card can say: neither a
 * title nor a picture (a bare host line is not worth the space).
 */
export function matrixLinkPreviewFromOpenGraph(
  url: string,
  og: unknown,
  image?: string | null
): MatrixLinkPreview | null {
  const parsed = openGraphSchema.safeParse(og)
  const record = parsed.success ? parsed.data : {}
  const host = matrixLinkPreviewHost(url)
  const siteName = text(record['og:site_name'], SITE_MAX)
  const title = text(record['og:title'], TITLE_MAX)
  const description = text(record['og:description'], DESCRIPTION_MAX)
  const picture = typeof image === 'string' && validImage(image) ? image : undefined

  if (!host || (!title && !picture)) {
    return null
  }

  return {
    url,
    host,
    ...(siteName && siteName.toLowerCase() !== host.toLowerCase() ? { siteName } : {}),
    ...(title ? { title } : {}),
    ...(description && description !== title ? { description } : {}),
    ...(picture ? { image: picture } : {})
  }
}

function validImage(value: string): boolean {
  return /^data:image\/(?:png|jpeg|webp|gif);base64,/u.test(value) && value.length <= MATRIX_LINK_PREVIEW_IMAGE_MAX
}

/** Native's check of what its SDK answered, before the window sees it. */
export function matrixLinkPreviewResult(value: unknown): MatrixLinkPreview | null {
  const parsed = previewResultSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  const url = matrixPreviewableLinkUrl(parsed.data.url)

  if (!url || url !== parsed.data.url) {
    return null
  }

  return matrixLinkPreviewFromOpenGraph(
    url,
    {
      'og:site_name': parsed.data.siteName,
      'og:title': parsed.data.title,
      'og:description': parsed.data.description
    },
    parsed.data.image ?? null
  )
}
