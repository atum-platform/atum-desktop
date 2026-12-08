/**
 * The frozen `io.atum.bot_api/1` Matrix metadata identifiers and shapes this client reads.
 * The normative source is `@atum/protocol/bot-api`; this file keeps only what the desktop
 * reader and the SDK's bot-message send path use. The additive `atum.bot-api/1.2` rich block
 * lives beside it in `bot-api-rich.ts`.
 */
export const BOT_API_PROTOCOL = 'atum.bot-api/1.1' as const
export const BOT_API_MATRIX_METADATA = 'io.atum.bot_api/1' as const

export type BotApiPhotoMimeType = 'image/jpeg' | 'image/png' | 'image/webp'

export interface BotApiMatrixPhotoMetadata {
  file_ref: string
  width: number
  height: number
  mime_type: BotApiPhotoMimeType
  caption?: string
}

/** Exact v1.1 Matrix presentation metadata. URL buttons live only in formatted_body. */
export interface BotApiMatrixMetadata {
  version: typeof BOT_API_MATRIX_METADATA
  bot_id: string
  public_message_id: number
  photo?: BotApiMatrixPhotoMetadata
  fallback_text?: string
}
