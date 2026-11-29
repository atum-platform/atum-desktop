import './settings-revamp.css'

import { useEffect, useId, useRef, useState } from 'react'

import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { X } from '@/lib/icons'
import { AppViewOverlayHold } from '@/store/use-app-view-overlay'

import type { MatrixSnapshot } from '../../shared/matrix'
import type { MatrixPageId } from '../../shared/matrix-pages'

import { settingsRowOf } from './settings-index'
import {
  type MatrixSettingsPane,
  type MatrixSettingsProtons,
  normalizeMatrixSettingsPane,
  SettingsRevampBack,
  SettingsRevampCrumb,
  SettingsRevampNavigation,
  SettingsRevampPane,
  SettingsRevampTitle
} from './settings-revamp'

export type { MatrixSettingsPane, MatrixSettingsProtons } from './settings-revamp'

/**
 * The one Settings window (plan 2026-11-27). It keeps the existing overlay, focus return and always-mounted
 * provider setup lifecycle. The avatar opens General with the full index beside it; a screen's gear opens that
 * screen's section. On a narrow window General starts on the index and every other entrance on its detail.
 */
export function MatrixSettingsSheet({
  cloudOnly,
  fail,
  onClose,
  onEditProfile,
  onOpenAdvancedPage,
  onOpenTeamSpace,
  onPaneChange,
  open,
  pane,
  protons,
  snapshot
}: {
  cloudOnly?: boolean
  fail: () => void
  onClose(): void
  onEditProfile?(): void
  /** Settings › Advanced: open one of an assistant's own pages in the window (a side trip). */
  onOpenAdvancedPage?(page: MatrixPageId, agentPrincipal: string): void
  /** Settings › Team Space: bring Team Space forward (its company then opens its own settings). */
  onOpenTeamSpace?(): void
  onPaneChange(pane: MatrixSettingsPane): void
  open: boolean
  pane: MatrixSettingsPane
  /** The wallet: content for the always-present Protons destination, once its provider exists. */
  protons?: MatrixSettingsProtons
  snapshot: MatrixSnapshot
}) {
  const { t } = useI18n()
  const current = normalizeMatrixSettingsPane(pane)
  const row = settingsRowOf(pane)
  const titleId = useId()
  const sheet = useRef<HTMLElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  const identity = `${snapshot.identity?.userId ?? ''}:${snapshot.identity?.deviceId ?? ''}`
  const previousIdentity = useRef(identity)
  const [narrowDetail, setNarrowDetail] = useState(false)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) {
      return
    }

    // A direct destination (a gear, recovery, Protons, Advanced) opens its detail on a narrow
    // window. The avatar's entry starts on the full index with General selected, then uses
    // Back rather than compressing two columns.
    setNarrowDetail(current !== 'general')
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    sheet.current?.focus({ preventScroll: true })

    // A popup inside the sheet takes Escape first and marks it handled. One Escape closes
    // only this layer; it never also activates the control underneath.
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        onCloseRef.current()
      }
    }

    document.addEventListener('keydown', escape)

    return () => {
      document.removeEventListener('keydown', escape)

      const back =
        returnFocus.current?.isConnected && returnFocus.current.tabIndex >= 0
          ? returnFocus.current
          : document.querySelector<HTMLElement>('[data-matrix-rail-account]')

      back?.focus({ preventScroll: true })
      returnFocus.current = null
    }
    // Opening owns capture/restore. A pane or account update must not replace the opener.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    const previous = previousIdentity.current
    previousIdentity.current = identity

    if (open && previous !== identity) {
      // A sheet that survives an account hand-off cannot keep another account's pane or
      // draft in front. Keyed recovery/provider children clear their own sensitive state.
      onPaneChange('general')
      setNarrowDetail(false)
    }
  }, [identity, onPaneChange, open])

  // A row-precise link (recovery, signed-in devices, your Macs, AI plans…) lands on its row, not the top of the section.
  useEffect(() => {
    if (!open || !row) {
      return
    }

    const frame = requestAnimationFrame(() => {
      const marker = sheet.current?.querySelector<HTMLElement>(`[data-settings-control="${row}"]`)
      // The marker draws no box of its own (display: contents); its first child does.
      const target = marker?.firstElementChild instanceof HTMLElement ? marker.firstElementChild : marker

      target?.scrollIntoView?.({ block: 'start' })
    })

    return () => cancelAnimationFrame(frame)
  }, [open, pane, row])

  const select = (destination: Parameters<typeof onPaneChange>[0]) => {
    onPaneChange(destination)
    setNarrowDetail(true)
  }

  const back = () => {
    setNarrowDetail(false)
    requestAnimationFrame(() => {
      sheet.current
        ?.querySelector<HTMLElement>(`[data-matrix-settings-pane="${current}"]`)
        ?.focus({ preventScroll: true })
    })
  }

  return (
    <div className="atum-settings-layer fixed inset-0" data-matrix-settings hidden={!open} inert={!open || undefined}>
      {open && <AppViewOverlayHold />}
      <div aria-hidden className="atum-settings-scrim" onClick={onClose} />
      <section
        aria-labelledby={titleId}
        aria-modal="true"
        className="atum-sheet atum-settings atum-settings-revamp"
        data-narrow-detail={narrowDetail || undefined}
        data-slot="dialog-content"
        ref={sheet}
        role="dialog"
        tabIndex={-1}
      >
        <SettingsRevampNavigation current={current} onSelect={select} />
        <div className="atum-settings-detail flex min-w-0 flex-1 flex-col">
          <header className="atum-settings-header flex shrink-0 items-start gap-3 ps-6 pe-3">
            <SettingsRevampBack onClick={back} />
            <div className="atum-settings-heading min-w-0 flex-1">
              <SettingsRevampCrumb section={current} />
              <h2 className="atum-settings-title truncate [font:var(--ak-t-display)] text-(--ak-ink)" id={titleId}>
                <SettingsRevampTitle section={current} />
              </h2>
            </div>
            <Tip label={t.common.close}>
              <button aria-label={t.common.close} className="atum-icon-btn size-7" onClick={onClose} type="button">
                <X aria-hidden className="size-4" />
              </button>
            </Tip>
          </header>
          <div className="atum-settings-panes min-h-0 flex-1 overflow-y-auto px-6 pb-6">
            <SettingsRevampPane
              cloudOnly={cloudOnly}
              current={current}
              fail={fail}
              onClose={onClose}
              onEditProfile={onEditProfile}
              onOpenAdvancedPage={onOpenAdvancedPage}
              onOpenTeamSpace={onOpenTeamSpace}
              onSelect={select}
              open={open}
              protons={protons}
              row={row}
              snapshot={snapshot}
            />
          </div>
        </div>
      </section>
    </div>
  )
}
