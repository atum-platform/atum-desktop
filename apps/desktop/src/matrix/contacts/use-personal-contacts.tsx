import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import type { PersonalContact } from '../../../shared/matrix-contacts'

import type { PersonalContactsState, PersonalContactsStore } from './store'

/**
 * One Personal Contacts store per window, bound to the signed-in Matrix account `(userId, deviceId)`.
 *
 * The provider sits above the identity-keyed account view, so an account switch or sign-out rebinds
 * the same store at once (`bindAccount(next)` / `bindAccount(null)`): the previous account's book is
 * dropped synchronously and its late answers are fenced by the store's generation.
 *
 * Fail-closed: every Contacts entry point reads `available`, which is true only once this account's
 * book has answered authoritatively and the feature is not switched off (`404` → `disabled`). Before
 * that, during a failed first load, and while the platform flag is OFF, there is nothing to click.
 */

interface DeniedLatch {
  generation: number
  sawRefresh: boolean
  refreshStartContacts: readonly PersonalContact[] | null
}

interface PersonalContactsContextValue {
  store: PersonalContactsStore
  userId: string
  deviceId: string
  deniedGeneration: number | null
}

const PersonalContactsContext = createContext<PersonalContactsContextValue | null>(null)

/** How long a window focus waits before asking an unconfirmed (failed or switched-off) book again. */
export const PERSONAL_CONTACTS_RECHECK_MS = 60_000

export function PersonalContactsProvider({
  children,
  identity,
  store: provided
}: {
  children: ReactNode
  identity: { userId: string; deviceId: string } | null | undefined
  /** Tests hand in a store over a fake bridge; the window makes its own lazily post-mount. */
  store?: PersonalContactsStore
}) {
  const [store, setStore] = useState<PersonalContactsStore | null>(() => provided ?? null)
  const userId = identity?.userId ?? ''
  const deviceId = identity?.deviceId ?? ''
  const [deniedLatch, setDeniedLatch] = useState<DeniedLatch | null>(null)
  const deniedLatchRef = useRef<DeniedLatch | null>(null)

  useEffect(() => {
    if (store || !userId || !deviceId) {
      return
    }

    let cancelled = false

    void import('./store').then(({ createPersonalContactsStore }) => {
      if (!cancelled) {
        setStore(current => current ?? createPersonalContactsStore())
      }
    })

    return () => {
      cancelled = true
    }
  }, [deviceId, store, userId])

  useLayoutEffect(() => {
    if (!store) {
      return
    }

    const sync = (next: PersonalContactsState) => {
      const prev = deniedLatchRef.current
      let updated: DeniedLatch | null = prev

      if (next.lastError?.code === 'denied') {
        updated = { generation: next.generation, sawRefresh: false, refreshStartContacts: null }
      } else if (prev !== null) {
        if (prev.generation !== next.generation) {
          updated = null
        } else if (next.refreshing) {
          updated = { generation: prev.generation, sawRefresh: true, refreshStartContacts: next.contacts }
        } else if (prev.sawRefresh) {
          const appliedAuthoritativeList =
            next.status === 'ready' &&
            next.hasAuthoritativeList &&
            !next.stale &&
            next.lastError === null &&
            next.contacts !== prev.refreshStartContacts

          updated = appliedAuthoritativeList
            ? null
            : { generation: prev.generation, sawRefresh: false, refreshStartContacts: null }
        }
      }

      if (
        updated?.generation !== prev?.generation ||
        updated?.sawRefresh !== prev?.sawRefresh ||
        updated?.refreshStartContacts !== prev?.refreshStartContacts
      ) {
        deniedLatchRef.current = updated
        setDeniedLatch(updated)
      }
    }

    sync(store.getState())

    return store.$state.listen(sync)
  }, [store])

  // Bound in the commit itself, before any child effect can read or write the book.
  useLayoutEffect(() => {
    if (!store) {
      return
    }

    if (!userId || !deviceId) {
      store.bindAccount(null)

      return
    }

    store.bindAccount({ userId, deviceId })
    void store.load()

    return () => {
      store.bindAccount(null)
    }
  }, [deviceId, store, userId])

  // A book that never answered (unreachable, denied, or the flag still OFF) is asked again when the
  // window comes back, at most once a minute; a confirmed book refreshes only on request.
  useEffect(() => {
    if (!store || !userId || !deviceId || typeof window === 'undefined') {
      return
    }

    let last = Date.now()

    const recheck = () => {
      const state = store.getState()

      if (personalContactsAvailable(state, userId, deviceId, deniedLatchRef.current?.generation ?? null)) {
        return
      }

      if (Date.now() - last < PERSONAL_CONTACTS_RECHECK_MS) {
        return
      }

      last = Date.now()
      void store.load()
    }

    window.addEventListener('focus', recheck)

    return () => window.removeEventListener('focus', recheck)
  }, [deviceId, store, userId])

  const deniedGeneration = deniedLatch?.generation ?? null
  const value = useMemo(
    () => (store ? { store, userId, deviceId, deniedGeneration } : null),
    [deniedGeneration, deviceId, store, userId]
  )

  return <PersonalContactsContext.Provider value={value}>{children}</PersonalContactsContext.Provider>
}

export interface PersonalContactsView {
  store: PersonalContactsStore
  state: PersonalContactsState
  /** Contacts may be offered: this account's book answered and the feature is on. */
  available: boolean
}

const NO_STORE = atom<PersonalContactsState | null>(null)

/** The window's Personal Contacts, or `null` outside a provider (no entry point is ever shown). */
export function usePersonalContacts(): PersonalContactsView | null {
  const context = useContext(PersonalContactsContext)
  const state = useStore(context ? context.store.$state : NO_STORE)

  if (!context || !state) {
    return null
  }

  return {
    store: context.store,
    state,
    available: personalContactsAvailable(state, context.userId, context.deviceId, context.deniedGeneration)
  }
}

/** Whether a state belongs to this account, confirms the feature is on, and is not denied. */
export function personalContactsAvailable(
  state: PersonalContactsState,
  userId: string,
  deviceId: string,
  deniedGeneration: number | null = null
): boolean {
  return (
    Boolean(userId) &&
    state.owner === userId &&
    state.deviceId === deviceId &&
    state.status !== 'disabled' &&
    state.hasAuthoritativeList &&
    state.lastError?.code !== 'denied' &&
    deniedGeneration !== state.generation
  )
}
