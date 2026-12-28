import type { ReactNode } from 'react'

import { AlertCircle, AlertTriangle, type IconComponent, Info, Zap } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { type AlertType, extractAlert } from './detect'

export { type AlertType, extractAlert }

interface AlertStyle {
  accent: string
  icon: IconComponent
  label: string
}

// GitHub's five alert kinds, mapped to our icon set + a tinted accent.
const ALERT_STYLES: Record<AlertType, AlertStyle> = {
  caution: { accent: 'text-rose-600 dark:text-rose-400', icon: AlertTriangle, label: 'Caution' },
  important: { accent: 'text-violet-600 dark:text-violet-400', icon: AlertCircle, label: 'Important' },
  note: { accent: 'text-blue-600 dark:text-blue-400', icon: Info, label: 'Note' },
  tip: { accent: 'text-emerald-600 dark:text-emerald-400', icon: Zap, label: 'Tip' },
  warning: { accent: 'text-amber-600 dark:text-amber-400', icon: AlertTriangle, label: 'Warning' }
}

export function MarkdownAlert({ children, type }: { children: ReactNode; type: AlertType }) {
  const style = ALERT_STYLES[type]
  const Icon = style.icon

  return (
    <div
      className="my-2 rounded-lg border border-border bg-muted/25 px-3 py-2 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"
      data-slot="aui_markdown-alert"
    >
      <div className={cn('mb-1 flex items-center gap-1.5 text-[0.8125rem] font-semibold', style.accent)}>
        <Icon className="size-4 shrink-0" />
        {style.label}
      </div>
      {children}
    </div>
  )
}
