import { useEffect, useState } from 'react'

import type { MatrixChatCopy } from './chat-copy'
import { matrixChatBasicFailureCopy, type MatrixChatFailure } from './chat-error-codes'

type Formatter = (failure: MatrixChatFailure, copy: MatrixChatCopy, locale: string, subject?: string) => string

let cachedFormatter: Formatter | null = null
let pendingFormatter: Promise<Formatter> | null = null

function loadFormatter(): Promise<Formatter> {
  if (cachedFormatter) {
    return Promise.resolve(cachedFormatter)
  }

  if (!pendingFormatter) {
    pendingFormatter = import('./chat-error').then(module => {
      cachedFormatter = module.matrixChatFailureCopy

      return module.matrixChatFailureCopy
    })
  }

  return pendingFormatter
}

/**
 * Resolves a failure sentence synchronously for standard chat/app-bot errors, and lazily loads
 * `chat-error.ts` (which holds rare device-isolation / founder / archive / message-link copy tables)
 * only when one of those rare errors actually surfaces.
 */
export function useMatrixChatFailureText(
  failure: MatrixChatFailure | undefined,
  copy: MatrixChatCopy,
  locale: string,
  subject?: string
): string | undefined {
  const basic = failure ? matrixChatBasicFailureCopy(failure, copy, locale, subject) : undefined
  const [formatter, setFormatter] = useState<Formatter | null>(() => cachedFormatter)

  useEffect(() => {
    if (!failure || basic !== null || formatter) {
      return
    }

    let live = true
    void loadFormatter().then(loaded => {
      if (live) {
        setFormatter(() => loaded)
      }
    })

    return () => {
      live = false
    }
  }, [basic, failure, formatter])

  if (!failure) {
    return undefined
  }

  if (basic !== null && basic !== undefined) {
    return basic
  }

  return formatter ? formatter(failure, copy, locale, subject) : copy.errorGeneric
}
