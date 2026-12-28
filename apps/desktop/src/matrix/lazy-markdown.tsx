import { type ComponentType, useEffect, useState } from 'react'

import type { MarkdownTextContentProps } from '@/components/assistant-ui/markdown-surface'
import { cn } from '@/lib/utils'

type MarkdownContentComponent = ComponentType<MarkdownTextContentProps>

let loaded: MarkdownContentComponent | null = null
let loading: Promise<MarkdownContentComponent> | null = null

export function preloadMarkdownSurface(): Promise<MarkdownContentComponent> {
  if (loaded) {
    return Promise.resolve(loaded)
  }

  if (!loading) {
    loading = import('@/components/assistant-ui/markdown-surface')
      .then(module => {
        loaded = module.MarkdownContent

        return loaded
      })
      .catch(error => {
        loading = null
        throw error
      })
  }

  return loading
}

/**
 * Zero-flash cached loader for MarkdownContent. Once preloaded (triggered on MatrixApp mount),
 * renders MarkdownContent synchronously with no Suspense boundary or chat-switch flash.
 */
export function LazyMarkdownContent(props: MarkdownTextContentProps) {
  const [Component, setComponent] = useState<MarkdownContentComponent | null>(() => loaded)

  useEffect(() => {
    if (Component) {
      return
    }

    let live = true

    void preloadMarkdownSurface()
      .then(resolved => {
        if (live) {
          setComponent(() => resolved)
        }
      })
      .catch(() => {})

    return () => {
      live = false
    }
  }, [Component])

  const Resolved = Component ?? loaded

  if (Resolved) {
    return <Resolved {...props} />
  }

  return (
    <div
      {...props.containerProps}
      className={cn(
        'aui-md prose w-full max-w-none overflow-hidden whitespace-pre-wrap break-words text-[length:var(--conversation-text-font-size)] leading-(--dt-line-height) text-foreground',
        props.containerClassName
      )}
    >
      {props.text}
    </div>
  )
}
