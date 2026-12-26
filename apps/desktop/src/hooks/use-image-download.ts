import { useCallback, useEffect, useRef, useState } from 'react'

import { useI18n } from '@/i18n'
import { notify, notifyError } from '@/store/notifications'

const IMAGE_DOWNLOAD_TIMEOUT_MS = 30_000

export function imageFilename(src?: string): string {
  if (!src) {
    return 'image'
  }

  try {
    return new URL(src, window.location.href).pathname.split('/').filter(Boolean).pop() || 'image'
  } catch {
    return src.split(/[\\/]/).filter(Boolean).pop() || 'image'
  }
}

function isMissingIpcHandler(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''

  return message.includes("No handler registered for 'hermes:saveImageFromUrl'")
}

async function startBrowserDownload(src: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(IMAGE_DOWNLOAD_TIMEOUT_MS)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  const response = await fetch(src, { signal: combined })

  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw new Error(`Could not fetch image: ${response.status}`)
  }

  const blobUrl = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = blobUrl
  link.download = imageFilename(src)
  link.rel = 'noopener noreferrer'
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000)
}

/** Save an image to disk via the desktop IPC bridge, falling back to a browser
 *  download when the handler is unavailable (older shell / web preview). */
export function useImageDownload(src?: string) {
  const { t } = useI18n()
  const copy = t.desktop
  const [saving, setSaving] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => () => {
    abortRef.current?.abort()
    abortRef.current = null
  }, [])

  const download = useCallback(async () => {
    if (!src || saving) {
      return
    }

    const controller = new AbortController()
    abortRef.current = controller
    setSaving(true)

    try {
      if (window.hermesDesktop?.saveImageFromUrl) {
        if (await window.hermesDesktop.saveImageFromUrl(src)) {
          notify({ kind: 'success', title: copy.imageSaved, message: imageFilename(src) })
        }

        return
      }

      await startBrowserDownload(src, controller.signal)
    } catch (error) {
      if (controller.signal.aborted) {
        return
      }

      if (isMissingIpcHandler(error)) {
        try {
          await startBrowserDownload(src, controller.signal)
          notify({ kind: 'info', title: copy.downloadStarted, message: copy.restartToUseSaveImage })
        } catch (fallbackError) {
          if (!controller.signal.aborted) {
            notifyError(fallbackError, copy.restartToSaveImages)
          }
        }

        return
      }

      notifyError(error, copy.imageDownloadFailed)
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }

      setSaving(false)
    }
  }, [copy, saving, src])

  return { download, saving }
}
