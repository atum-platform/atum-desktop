import type { ReactNode } from 'react'

import { Star } from '@/lib/icons'

import { useModelPickerCopy } from './model-picker-copy'
import { ProviderMark } from './model-picker-provider-mark'
import type { PickerProviderTabState } from './model-picker-provider-state'

/** The card's actions; the picker runs each one on an existing bridge. Absent: that button is not drawn. */
export interface ProviderStateActions {
  signIn: () => void
  turnOnWork: () => void
  reconnect: () => void
  retry: () => void
  clearSearch: () => void
  openWork?: () => void
  openConnections?: () => void
}

interface Action {
  label: string
  run: () => void
}

interface Shown {
  title?: string
  body?: string
  busy?: boolean
  primary?: Action
  secondary?: Action
}

function shownState(
  state: Exclude<PickerProviderTabState, { kind: 'rows' }>,
  words: ReturnType<typeof useModelPickerCopy>['providerState'],
  actions: ProviderStateActions
): Shown {
  switch (state.kind) {
    case 'no_matches':
      return { title: words.noMatchesTitle, primary: { label: words.clearSearchCta, run: actions.clearSearch } }

    case 'favorites_empty':
      return { body: words.favoritesEmptyBody }

    case 'loading':
      return { body: words.loadingModels(state.providerLabel), busy: true }

    case 'work_starting':
      return { title: words.workStartingTitle, body: words.workStartingBody(state.providerLabel), busy: true }

    case 'work_off':
      return {
        title: words.workOffTitle,
        body: words.workOffBody(state.providerLabel),
        primary: { label: words.workOffCta, run: actions.turnOnWork }
      }

    case 'work_offline':
      return {
        title: words.workOfflineTitle(state.providerLabel),
        body: words.workOfflineBody(state.providerLabel),
        primary: { label: words.workOfflineCta, run: actions.reconnect },
        ...(actions.openWork ? { secondary: { label: words.openWorkCta, run: actions.openWork } } : {})
      }

    case 'not_signed_in':
      return {
        title: words.notSignedInTitle(state.providerLabel),
        body: words.notSignedInBody(state.providerLabel),
        primary: { label: words.notSignedInCta(state.providerLabel), run: actions.signIn }
      }

    case 'needs_sign_in':
      return {
        title: words.needsSignInTitle(state.providerLabel),
        body: words.needsSignInBody(state.providerLabel),
        primary: { label: words.needsSignInCta(state.providerLabel), run: actions.signIn }
      }

    case 'no_models_connected':
      return {
        title: words.noModelsConnectedTitle(state.providerLabel),
        body: words.noModelsConnectedBody(state.providerLabel),
        primary: { label: words.noModelsConnectedCta(state.providerLabel), run: actions.signIn },
        secondary: { label: words.retryCta, run: actions.retry }
      }

    case 'error':
      return {
        title: words.errorTitle(state.providerLabel),
        body: words.errorBody,
        primary: { label: words.retryCta, run: actions.retry },
        ...(actions.openConnections
          ? { secondary: { label: words.openConnectionsCta, run: actions.openConnections } }
          : {})
      }
  }
}

function mark(state: Exclude<PickerProviderTabState, { kind: 'rows' }>): ReactNode {
  if (state.kind === 'favorites_empty') {
    return <Star aria-hidden className="size-5 text-(--ak-ink-3)" />
  }

  return 'providerId' in state ? (
    <ProviderMark provider={{ id: state.providerId, label: state.providerLabel }} size="md" />
  ) : null
}

/**
 * The picker's middle pane when the viewed tab has no model to list: the provider's mark, what is wrong in one line, and
 * the one action that fixes it (T3 Code's provider notice, in Atum's state layout).
 */
export function ModelPickerProviderStateCard({
  state,
  actions,
  pending = false
}: {
  state: Exclude<PickerProviderTabState, { kind: 'rows' }>
  actions: ProviderStateActions
  /** The card's own action is running. */
  pending?: boolean
}) {
  const shown = shownState(state, useModelPickerCopy().providerState, actions)
  const icon = mark(state)

  return (
    <div className="ak-state my-auto shrink-0 px-(--ak-s2) py-(--ak-s4)" data-matrix-model-provider-state={state.kind}>
      {icon && <span className="mb-(--ak-s2)">{icon}</span>}
      <div className="flex flex-col items-center gap-1.5" role="status">
        {shown.title && <div className="ak-state-title text-balance">{shown.title}</div>}
        {shown.body && <div className="ak-state-body text-balance">{shown.body}</div>}
      </div>
      {shown.busy && <span aria-hidden className="ak-spinner mt-(--ak-s2)" />}
      {(shown.primary || shown.secondary) && (
        <div className="flex flex-wrap items-center justify-center gap-x-(--ak-s2)">
          {shown.primary && (
            <button
              className="ak-btn ak-btn--sm ak-btn--primary"
              data-matrix-model-state-action
              disabled={pending}
              onClick={shown.primary.run}
              type="button"
            >
              {shown.primary.label}
            </button>
          )}
          {shown.secondary && (
            <button
              className="ak-btn ak-btn--sm ak-btn--plain"
              data-matrix-model-state-secondary
              disabled={pending}
              onClick={shown.secondary.run}
              type="button"
            >
              {shown.secondary.label}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
