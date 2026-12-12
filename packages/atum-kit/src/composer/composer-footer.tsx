/**
 * T3 Code's composer footer row, grafted from apps/web/src/components/chat/ChatComposer.tsx
 * (pingdotgg/t3code v0.1.11, the `data-chat-composer-footer` block; vendored in t3/upstream/; MIT,
 * Copyright (c) 2026 T3 Tools Inc.): attach on the left, then the project chip, then one right-hand group
 * that holds the controls (the model chip) and the primary actions (dictation, send or stop).
 *
 * The row, group and controls classes are upstream's, verbatim. The seams:
 * - Upstream computes the props of each child from its thread state; here each slot is a node the host
 *   renders (Chats passes its Matrix "+" menu, model picker, dictation and send).
 * - Upstream measures the row and moves blocks that do not fit into an overflow menu. Chats' footer has
 *   no blocks to move (one model chip), so the row is a size container instead: the chip is the one
 *   item that shrinks, and under 15rem it drops its provider mark before it truncates its name, as
 *   upstream's compacted composer does, and gives up its minimum width so it never overflows its group onto
 *   the attach control. Nothing in the row overlaps down to a 280 px window.
 * - Feedback that belongs to a footer control (dictation's notice) is never a child of the row: the host
 *   renders it above (T3 keeps such notices in its banner dock), so text cannot push the controls out.
 * - `data-slot` names the desktop's stylesheet already keys on are kept beside upstream's data attributes.
 */
import type { ComponentPropsWithoutRef, ReactNode } from 'react'

import { cn } from './cn'

export interface ComposerFooterProps extends Omit<ComponentPropsWithoutRef<'div'>, 'children'> {
  /** The attach control ("+"), left. */
  leading?: ReactNode
  /** The project or folder chip, after the attach control (Work's project picker; Chats has none). */
  project?: ReactNode
  /** The controls before the primary actions: the model chip with its effort. */
  controls?: ReactNode
  /** Dictation, then send or stop. */
  primary?: ReactNode
}

export function ComposerFooter({ className, controls, leading, primary, project, ...props }: ComposerFooterProps) {
  return (
    <div
      {...props}
      className={cn(
        'flex min-w-0 flex-nowrap items-center overflow-visible px-2 pb-2',
        // Seam: a size container, so the chip can shed its mark at narrow widths (see above).
        '@container/composer-footer',
        '@max-[15rem]/composer-footer:[&_[data-chat-provider-model-picker-icon]]:hidden',
        // ...and gives up upstream's min-w-13, so it truncates inside its group instead of overflowing it and
        // covering the attach control (upstream moves blocks to an overflow menu before it gets this narrow).
        '@max-[15rem]/composer-footer:[&_[data-chat-provider-model-picker]]:min-w-0',
        className
      )}
      data-chat-composer-footer="true"
      data-slot="composer-footer"
    >
      {leading ? (
        <div className="me-2 flex shrink-0 items-center" data-slot="composer-leading">
          {leading}
        </div>
      ) : null}
      {project}
      <div
        className="flex min-w-0 flex-1 flex-nowrap items-center justify-end gap-2"
        data-chat-composer-actions="right"
        data-slot="composer-actions"
      >
        {controls ? (
          <div
            className="relative flex min-w-0 flex-1 items-center justify-end gap-0.5"
            data-chat-composer-controls="footer"
            data-chat-composer-footer-controls="true"
            data-slot="composer-controls"
          >
            {controls}
          </div>
        ) : null}
        {primary ? (
          <div className="flex shrink-0 items-center justify-end gap-2" data-slot="composer-primary">
            {primary}
          </div>
        ) : null}
      </div>
    </div>
  )
}
