import { useStore } from '@nanostores/react'
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from 'react'

import { $work } from '@/app/work/store'
import { useI18n } from '@/i18n'
import { ArrowDown, ArrowUp, X } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { executionDeviceRealName } from '@/matrix/execution-device-name'
import { executionMachinesCopy } from '@/matrix/execution-machines-copy'
import { SettingsRow, SettingsSection } from '@/matrix/settings-row'

import { WORK_RELAY_PRIORITY_MAX, type WorkOwnerMac } from '../../../shared/matrix-work-priority'

import { fillMacCopy, macPriorityCopy, type MacPriorityWords } from './mac-priority-copy'
import {
  createMacPriorityStore,
  type MacPriorityBridge,
  macPriorityBridge,
  type MacPriorityEdit,
  type MacPriorityReady
} from './mac-priority-store'

const BADGE = 'shrink-0 rounded-full bg-(--atum-hover) px-1.5 py-0.5 text-[10px] leading-none text-(--atum-ink-muted)'

const LIVENESS = { online: 'online', sleeping: 'asleep', offline: 'offline' } as const

const NOTES = {
  saving: 'saving',
  saved: 'saved_pending_sync',
  conflict: 'conflict_409',
  write_failed: 'error_write',
  read_failed: 'error_read'
} as const

/** `aria-disabled` rather than `disabled`: a keyboard user keeps their place while a save runs or a Mac reaches the top. */
function RowAction({ action, blocked, children, label, onAct }: {
  action: 'up' | 'down' | 'remove'
  blocked: boolean
  children: ReactNode
  label: string
  onAct: () => void
}) {
  return (
    <button
      aria-disabled={blocked || undefined}
      aria-label={label}
      className={cn('ak-btn ak-btn--sm ak-btn--plain', blocked && 'opacity-40')}
      data-mac-priority-action={action}
      onClick={() => {
        if (!blocked) {onAct()}
      }}
      title={label}
      type="button"
    >
      {children}
    </button>
  )
}

interface Row extends WorkOwnerMac {
  label: string
  rank?: number
}

/** The saved order first, then the rest of the owner's Macs. A saved id that is no longer listed stays, unnamed, so it can be removed. */
function macRows({ macs, order }: MacPriorityReady, ordinalName: (ordinal: number) => string): Row[] {
  const known = [...macs, ...order.filter(id => !macs.some(mac => mac.id === id)).map(id => ({ id, thisMac: false }))]

  const rows = known.map((mac: WorkOwnerMac, index): Row => {
    const rank = order.indexOf(mac.id) + 1

    return {
      ...mac,
      label: (mac.name && executionDeviceRealName({ displayName: mac.name })) || ordinalName(index + 1),
      ...(rank ? { rank } : {})
    }
  })

  return [
    ...rows.filter(row => row.rank).sort((a, b) => a.rank! - b.rank!),
    ...rows.filter(row => !row.rank && !row.companyOnly),
    ...rows.filter(row => !row.rank && row.companyOnly)
  ]
}

function MacRow({ busy, copy, full, last, onEdit, row }: {
  busy: boolean
  copy: MacPriorityWords
  full: boolean
  last: boolean
  onEdit: (edit: MacPriorityEdit) => void
  row: Row
}) {
  const { companyOnly, id, label, liveness, rank, thisMac } = row
  const name = (template: string) => fillMacCopy(template, { macName: label })

  return (
    <SettingsRow
      control={
        <>
          {/* A company Mac is skipped for personal chats, so there is nothing to gain by placing one. */}
          {!companyOnly && (
            <RowAction
              action="up"
              blocked={busy || rank === 1 || (!rank && full)}
              label={name(copy.move_up_a11y)}
              onAct={() => onEdit({ kind: 'up', id })}
            >
              <ArrowUp aria-hidden className="size-4" />
            </RowAction>
          )}
          {rank && !companyOnly && (
            <RowAction
              action="down"
              blocked={busy || last}
              label={name(copy.move_down_a11y)}
              onAct={() => onEdit({ kind: 'down', id })}
            >
              <ArrowDown aria-hidden className="size-4" />
            </RowAction>
          )}
          {rank && (
            <RowAction
              action="remove"
              blocked={busy}
              label={name(copy.remove_a11y)}
              onAct={() => onEdit({ kind: 'remove', id })}
            >
              <X aria-hidden className="size-4" />
            </RowAction>
          )}
        </>
      }
      data-mac-priority-mac={id}
      data-mac-priority-rank={rank}
      help={
        <>
          {liveness ? copy[LIVENESS[liveness]] : copy.status_unknown}
          {companyOnly && rank && <span className="block">{copy.company_only_hint}</span>}
        </>
      }
      role="listitem"
      title={
        <>
          {rank && <span className="shrink-0 text-(--atum-ink-muted)">{fillMacCopy(copy.rank_label, { rank })}</span>}
          <span className="min-w-0 truncate">{label}</span>
          {thisMac && <span className={BADGE}>{copy.this_mac}</span>}
          {companyOnly && <span className={BADGE}>{copy.company_only}</span>}
        </>
      }
    />
  )
}

/** Settings › Devices & Macs: the order assistants try the owner's Macs in. Not drawn on an older main. */
export function MacPrioritySection({ bridge = macPriorityBridge(window.atumMatrix?.work) }: { bridge?: MacPriorityBridge }) {
  return bridge ? <MacPriority bridge={bridge} /> : null
}

function MacPriority({ bridge }: { bridge: MacPriorityBridge }) {
  const { locale } = useI18n()
  const copy = macPriorityCopy(locale)
  const { edit, load, $state } = useMemo(() => createMacPriorityStore(bridge), [bridge])
  const state = useStore($state)
  const planStatusRevision = useStore($work)?.planStatusRevision
  const card = useRef<HTMLDivElement>(null)
  const moved = useRef<{ id: string; action: string }>(undefined)

  useEffect(() => {
    const refresh = () => void load()

    refresh()
    window.addEventListener('focus', refresh)

    return () => window.removeEventListener('focus', refresh)
  }, [load, planStatusRevision])

  const order = state.status === 'ready' ? state.order : undefined

  // Reordering moves the row in the page, which can drop focus from the button that was just used.
  useLayoutEffect(() => {
    const target = moved.current

    if (!target) {return}
    const row = card.current?.querySelector(`[data-mac-priority-mac="${target.id}"]`)

    const button = (row ?? card.current)?.querySelector<HTMLElement>(`[data-mac-priority-action="${target.action}"]`)

    ;(button ?? row?.querySelector<HTMLElement>('button') ?? card.current)?.focus()
    moved.current = undefined
  }, [order])

  const retry = (
    <button className="ak-btn ak-btn--sm ak-btn--plain" onClick={() => void load()} type="button">{copy.retry}</button>
  )

  if (state.status !== 'ready') {
    return (
      <SettingsSection data-mac-priority={state.status} help={copy.help_line} title={copy.section_title}>
        <SettingsRow
          className="atum-settings-row-quiet"
          control={state.status === 'error' ? retry : undefined}
          role={state.status === 'error' ? 'alert' : 'status'}
          title={state.status === 'loading' ? copy.loading : state.status === 'denied' ? copy.denied : copy.error_read}
        />
      </SettingsSection>
    )
  }

  const rows = macRows(state, executionMachinesCopy(locale).mac)
  const automatic = state.order.length === 0
  const busy = state.note === 'saving'
  const failed = state.note === 'conflict' || state.note === 'write_failed' || state.note === 'read_failed'
  const firstUnplaced = rows.findIndex(row => !row.rank && !row.companyOnly)

  const change = (next: MacPriorityEdit) => {
    moved.current = next.kind === 'reset' ? { id: '', action: 'up' } : { id: next.id, action: next.kind }
    void edit(next)
  }

  return (
    <SettingsSection
      action={!automatic && (
        <button
          aria-disabled={busy || undefined}
          className={cn('ak-btn ak-btn--sm ak-btn--plain', busy && 'opacity-40')}
          data-mac-priority-reset
          onClick={() => {
            if (!busy) {change({ kind: 'reset' })}
          }}
          type="button"
        >
          {copy.reset_to_automatic}
        </button>
      )}
      data-mac-priority={rows.length === 0 ? 'empty' : automatic ? 'automatic' : firstUnplaced > 0 ? 'partial' : 'ordered'}
      help={copy.help_line}
      title={copy.section_title}
    >
      {rows.length === 0 ? (
        <SettingsRow className="atum-settings-row-quiet" help={copy.empty_body} title={copy.empty_title} />
      ) : (
        <>
          {automatic && (
            <SettingsRow data-mac-priority-automatic help={copy.automatic_description} title={copy.automatic} />
          )}
          <div ref={card} role="list" tabIndex={-1}>
            {rows.flatMap((row, index) => [
              ...(index === firstUnplaced && index > 0
                ? [
                    <p className="atum-settings-row-help px-3.5 py-2" data-mac-priority-partial key="partial" role="listitem">
                      {copy.partial_note}
                    </p>
                  ]
                : []),
              <MacRow
                busy={busy}
                copy={copy}
                full={state.order.length >= WORK_RELAY_PRIORITY_MAX}
                key={row.id}
                last={row.rank === state.order.length}
                onEdit={change}
                row={row}
              />
            ])}
          </div>
        </>
      )}
      <div
        aria-live={failed ? 'assertive' : 'polite'}
        className={cn('flex items-center gap-2', state.note && 'px-3.5 py-2')}
        data-mac-priority-note={state.note}
        role={failed ? 'alert' : 'status'}
      >
        {state.note && <span className="atum-settings-row-help mt-0 flex-1">{copy[NOTES[state.note]]}</span>}
        {state.note === 'read_failed' && retry}
      </div>
    </SettingsSection>
  )
}
