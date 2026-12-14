import { type ChangeEvent, type KeyboardEvent, useId, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import type { MatrixCompanyBotCopy } from '../../../shared/matrix-company-bot-copy'
import type { CompanyBotPresetId } from '../../../shared/matrix-company-bot-presets'
import { companyBotHomeserver, isValidCompanyBotMxcForHomeserver } from '../../../shared/matrix-company-bot-profile'
import { COMPANY_BOT_PRESET_MANIFEST, companyBotPresetAsset } from '../../assets/company-bot-presets'
import { photoCrop, photoPreviewUrl, prepareBitmapPhoto, type PreparedPhoto } from '../assistant-card/photo'

import { companyBotIdentity, rememberCompanyBotPortrait } from './company-bot-store'

/** What the owner picked for the bot's portrait, before it is uploaded to Matrix media. */
export type CompanyBotPortraitChoice =
  | { kind: 'keep' }
  | { kind: 'preset'; id: CompanyBotPresetId }
  | { kind: 'photo'; photo: PreparedPhoto; previewUrl: string }
  | { kind: 'remove' }

export const KEEP_PORTRAIT: CompanyBotPortraitChoice = { kind: 'keep' }

export function companyBotPortraitPreview(choice: CompanyBotPortraitChoice): string | undefined {
  return choice.kind === 'preset'
    ? companyBotPresetAsset(choice.id).url
    : choice.kind === 'photo'
      ? choice.previewUrl
      : undefined
}

export interface CompanyBotPortraitUpload {
  preset(id: CompanyBotPresetId): Promise<string | null>
  photo(photo: PreparedPhoto): Promise<string | null>
}

/** Raised when an upload answered with anything but a Matrix media URI (C-14a "only uploaded portraits"). */
export class CompanyBotPortraitNotMxcError extends Error {
  constructor() {
    super('matrix_company_bot_portrait_not_mxc')
  }
}

/**
 * Every portrait, preset or photo, goes the same way: bytes to Matrix media, and only the returned `mxc://`
 * URI is ever committed. `undefined` keeps the current portrait; `null` clears it.
 */
export async function uploadCompanyBotPortrait(
  accountKey: string,
  choice: CompanyBotPortraitChoice,
  upload: CompanyBotPortraitUpload
): Promise<string | null | undefined> {
  if (choice.kind === 'keep') {return undefined}

  if (choice.kind === 'remove') {return null}
  const mxc = choice.kind === 'preset' ? await upload.preset(choice.id) : await upload.photo(choice.photo)

  if (mxc === null) {throw new Error('matrix_company_bot_portrait_unavailable')}

  if (!isValidCompanyBotMxcForHomeserver(mxc, companyBotHomeserver(companyBotIdentity(accountKey)))) {
    throw new CompanyBotPortraitNotMxcError()
  }
  rememberCompanyBotPortrait(accountKey, mxc, companyBotPortraitPreview(choice)!)

  return mxc
}

export interface CompanyBotPortraitPickerProps {
  copy: MatrixCompanyBotCopy
  value: CompanyBotPortraitChoice
  onChange(choice: CompanyBotPortraitChoice): void
  disabled?: boolean
  /** The bot has a committed portrait the owner may clear. */
  removable?: boolean
}

/** The 8 preset portraits (pack 1, fixed order) beside "Choose a photo", and "Remove photo" when there is one. */
export function CompanyBotPortraitPicker({ copy, disabled = false, onChange, removable = false, value }: CompanyBotPortraitPickerProps) {
  const inputId = useId()
  const labelId = useId()
  const [preparing, setPreparing] = useState(false)
  const [failed, setFailed] = useState(false)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const presets = COMPANY_BOT_PRESET_MANIFEST.presets
  const selectedIndex = value.kind === 'preset' ? presets.findIndex(preset => preset.id === value.id) : -1

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) {return}

    setPreparing(true)
    setFailed(false)

    try {
      const bitmap = await createImageBitmap(file)
      const photo = await prepareBitmapPhoto(bitmap, photoCrop(bitmap.width, bitmap.height, { x: 0.5, y: 0.5, zoom: 1 }))
      bitmap.close()
      onChange({ kind: 'photo', photo, previewUrl: photoPreviewUrl(photo) })
    } catch {
      setFailed(true)
    } finally {
      setPreparing(false)
    }
  }

  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0

    if (!step) {return}

    event.preventDefault()
    const next = (index + step + presets.length) % presets.length
    onChange({ kind: 'preset', id: presets[next]!.id })
    buttons.current[next]?.focus()
  }

  return (
    <div className="grid gap-2" data-company-bot-portrait-picker>
      <span className="text-sm text-(--atum-ink-muted)" id={labelId}>{copy.portraitPickerLabel}</span>
      <div aria-labelledby={labelId} className="flex flex-wrap gap-2" role="radiogroup">
        {presets.map((preset, index) => {
          const checked = index === selectedIndex

          return (
            <button
              aria-checked={checked}
              aria-label={preset.label}
              className={cn(
                'atum-avatar size-11 shrink-0 overflow-hidden rounded-full outline-offset-2 transition-shadow',
                'focus-visible:outline-2 focus-visible:outline-(--atum-ink) disabled:opacity-50',
                checked ? 'shadow-[0_0_0_2px_var(--atum-ink)]' : 'shadow-(--atum-glass-edge)'
              )}
              data-company-bot-preset={preset.id}
              disabled={disabled}
              key={preset.id}
              onClick={() => onChange({ kind: 'preset', id: preset.id })}
              onKeyDown={event => move(event, index)}
              ref={node => { buttons.current[index] = node }}
              role="radio"
              style={{ backgroundColor: preset.backdrop }}
              tabIndex={checked || (selectedIndex < 0 && index === 0) ? 0 : -1}
              type="button"
            >
              <img alt="" className="size-full object-cover" draggable={false} src={preset.url} />
            </button>
          )
        })}
      </div>
      <input accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={disabled || preparing}
        id={inputId} onChange={event => void choose(event)} type="file" />
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild disabled={disabled || preparing} size="sm" variant="secondary">
          <label data-company-bot-choose-photo htmlFor={inputId}>{copy.portraitChoosePhoto}</label>
        </Button>
        {(removable || value.kind === 'photo' || value.kind === 'preset') && value.kind !== 'remove' && (
          <Button data-company-bot-remove-photo disabled={disabled || preparing} onClick={() => onChange(removable ? { kind: 'remove' } : KEEP_PORTRAIT)}
            size="sm" type="button" variant="text">
            {copy.portraitRemovePhoto}
          </Button>
        )}
      </div>
      {failed && <p className="text-sm text-destructive" role="alert">{copy.portraitUploadFailed}</p>}
    </div>
  )
}
