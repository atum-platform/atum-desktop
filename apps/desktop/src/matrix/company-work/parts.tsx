import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import type { CompanyWorkStateText } from './model'

/** One Atum Kit card: the same glass edge and radius as the Team Space invitation banners. */
export function WorkCard({ children, className, ...rest }: { children: ReactNode; className?: string } & Record<`data-${string}`, unknown>) {
  return (
    <section className={cn('grid gap-2 rounded-(--atum-r-card) bg-(--atum-card) p-4 shadow-(--atum-glass-edge)', className)} {...rest}>
      {children}
    </section>
  )
}

/** A full-pane state (empty, refused, offline): a headline, one quiet line and at most one action. */
export function WorkState({
  action,
  state,
  ...rest
}: { action?: { label: string; onSelect: () => void }; state: CompanyWorkStateText } & Record<`data-${string}`, unknown>) {
  return (
    <div className="grid min-h-48 place-items-center px-4 text-center" role="status" {...rest}>
      <div className="flex max-w-md flex-col items-center gap-1.5">
        <div className="ak-state-title">{state.title}</div>
        {state.body && <div className="ak-state-body">{state.body}</div>}
        {state.note && <div className="ak-state-body">{state.note}</div>}
        {action && (
          <Button className="mt-2" onClick={action.onSelect} size="sm" variant="secondary">
            {action.label}
          </Button>
        )}
      </div>
    </div>
  )
}

export function WorkNotice({ children, tone = 'status' }: { children: ReactNode; tone?: 'alert' | 'status' }) {
  return (
    <p className={cn('text-sm', tone === 'alert' ? 'text-destructive' : 'text-(--atum-ink-muted)')} role={tone}>
      {children}
    </p>
  )
}
