import { useStore } from '@nanostores/react'
import { atom, type WritableAtom } from 'nanostores'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'

import type { MatrixCompanyPeopleRolesBridge } from '../../../shared/matrix-company-people-roles'
import {
  type CompanyPeopleRolesStore,
  type CompanyPeopleRolesStoreOwner,
  type CompanyPeopleRolesStoreState,
  createCompanyPeopleRolesStore
} from '../team-space/people-roles-store'

import { peopleRolesAvailable } from './model'

/**
 * One People & roles store per window, bound to the signed-in account here and to the Team Space company on screen
 * by `useCompanyPeopleRolesScope`. Nothing outside Team Space binds a company, so nothing outside Team Space can
 * show the directory.
 */

/** The directory open for exactly this scope; any change of account, company or eviction closes it. */
export interface CompanyPeopleRolesOpen {
  readonly userId: string
  readonly deviceId: string
  readonly companyId: string
  readonly generation: number
}

interface CompanyPeopleRolesContextValue {
  readonly store: CompanyPeopleRolesStore
  readonly owner: CompanyPeopleRolesStoreOwner | null
  /** The Team Space company on screen, while a Team Space workspace is mounted; otherwise null. */
  readonly $surface: WritableAtom<string | null>
  readonly $open: WritableAtom<CompanyPeopleRolesOpen | null>
}

const CompanyPeopleRolesContext = createContext<CompanyPeopleRolesContextValue | null>(null)

/** The renderer adopts the bridge only when both methods are present. */
export function adoptCompanyPeopleRolesBridge(value: unknown): MatrixCompanyPeopleRolesBridge | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }

  const candidate = value as Partial<MatrixCompanyPeopleRolesBridge>

  return typeof candidate.read === 'function' && typeof candidate.updateDescription === 'function'
    ? (candidate as MatrixCompanyPeopleRolesBridge)
    : undefined
}

export function EnsureCompanyPeopleRolesProvider({
  bridge,
  children,
  owner
}: {
  bridge: MatrixCompanyPeopleRolesBridge | undefined
  children: ReactNode
  owner: CompanyPeopleRolesStoreOwner | null
}) {
  const existing = useContext(CompanyPeopleRolesContext)

  if (existing) {
    return <>{children}</>
  }

  return (
    <CompanyPeopleRolesProvider bridge={bridge} owner={owner}>
      {children}
    </CompanyPeopleRolesProvider>
  )
}

export function CompanyPeopleRolesProvider({
  bridge,
  children,
  owner
}: {
  bridge: MatrixCompanyPeopleRolesBridge | undefined
  children: ReactNode
  owner: CompanyPeopleRolesStoreOwner | null
}) {
  const [store] = useState(() => (bridge ? createCompanyPeopleRolesStore({ bridge }) : null))
  const [$surface] = useState(() => atom<string | null>(null))
  const [$open] = useState(() => atom<CompanyPeopleRolesOpen | null>(null))
  const userId = owner?.userId ?? null
  const deviceId = owner?.deviceId ?? null

  // Child layout effects run first: a Team Space binder may already have bound the new account. Only a store still
  // holding another account (or any account after sign-out) is wiped here.
  useLayoutEffect(() => {
    if (!store) {
      return
    }

    const current = store.getState().owner

    if (!userId || !deviceId) {
      $open.set(null)
      store.signOut()

      return
    }

    if (current && (current.userId !== userId || current.deviceId !== deviceId)) {
      $open.set(null)
      store.signOut()
    }
  }, [$open, deviceId, store, userId])

  const value = useMemo<CompanyPeopleRolesContextValue | null>(
    () => (store ? { store, owner: userId && deviceId ? { userId, deviceId } : null, $surface, $open } : null),
    [$open, $surface, deviceId, store, userId]
  )

  return <CompanyPeopleRolesContext.Provider value={value}>{children}</CompanyPeopleRolesContext.Provider>
}

export function useCompanyPeopleRolesContext(): CompanyPeopleRolesContextValue | null {
  return useContext(CompanyPeopleRolesContext)
}

/**
 * Binds the window's store to the Team Space company on screen. Called only by the Team Space workspace; its
 * unmount (Chats, Work, Drive, Store, an app, sign-out) withdraws the surface and closes any open directory.
 */
export function useCompanyPeopleRolesScope(companyId: string | undefined, authorityGeneration: number | undefined): void {
  const context = useCompanyPeopleRolesContext()
  const store = context?.store
  const userId = context?.owner?.userId
  const deviceId = context?.owner?.deviceId
  const $surface = context?.$surface
  const $open = context?.$open

  useLayoutEffect(() => {
    if (!store || !$surface || !$open) {
      return
    }

    const owner = userId && deviceId ? { userId, deviceId } : null

    store.setScope(owner, companyId ?? null, authorityGeneration ?? null)
    const state = store.getState()
    const bound = state.companyId !== null && state.companyId === (companyId ?? null) && Boolean(owner)

    $surface.set(bound ? state.companyId : null)

    // A cold store reads now; a cold failure is tried again whenever Team Space binds it again.
    if (bound && (state.status === 'idle' || state.status === 'error') && !state.loading) {
      void store.load()
    }
  }, [$open, $surface, authorityGeneration, companyId, deviceId, store, userId])

  useLayoutEffect(() => {
    if (!$surface || !$open) {
      return
    }

    return () => {
      $surface.set(null)
      $open.set(null)
    }
  }, [$open, $surface])
}

function stillOpen(open: CompanyPeopleRolesOpen | null, state: CompanyPeopleRolesStoreState, surface: string | null): boolean {
  return Boolean(
    open &&
    surface &&
    open.companyId === surface &&
    state.owner &&
    state.owner.userId === open.userId &&
    state.owner.deviceId === open.deviceId &&
    state.companyId === open.companyId &&
    state.generation === open.generation &&
    state.status !== 'denied' &&
    state.status !== 'disabled'
  )
}

export interface CompanyPeopleRolesView {
  readonly state: CompanyPeopleRolesStoreState
  readonly store: CompanyPeopleRolesStore
  /** The entry point may be drawn. */
  readonly available: boolean
  /** The directory is open for the current scope. */
  readonly open: boolean
  openDirectory(): void
  closeDirectory(): void
}

const idleAtom = atom<CompanyPeopleRolesStoreState | null>(null)
const nullAtom = atom<string | null>(null)
const nullOpenAtom = atom<CompanyPeopleRolesOpen | null>(null)

/** What the Team Space workspace needs to draw the entry point and the directory. Null with no bridge. */
export function useCompanyPeopleRoles(): CompanyPeopleRolesView | null {
  const context = useCompanyPeopleRolesContext()
  const state = useStore(context?.store.$state ?? idleAtom)
  const surface = useStore(context?.$surface ?? nullAtom)
  const open = useStore(context?.$open ?? nullOpenAtom)
  const $open = context?.$open
  const store = context?.store
  const isOpen = Boolean(state && stillOpen(open, state, surface))

  // A directory whose scope moved on is closed for good: it never reopens when a new roster arrives.
  useEffect(() => {
    if ($open && open && !isOpen) {
      $open.set(null)
    }
  }, [$open, isOpen, open])

  const openDirectory = useCallback(() => {
    if (!store || !$open) {
      return
    }

    const current = store.getState()

    if (!current.owner || !current.companyId || !peopleRolesAvailable(current, context?.$surface.get() ?? null)) {
      return
    }

    $open.set({
      userId: current.owner.userId,
      deviceId: current.owner.deviceId,
      companyId: current.companyId,
      generation: current.generation
    })
  }, [$open, context?.$surface, store])

  const closeDirectory = useCallback(() => $open?.set(null), [$open])

  if (!context || !state || !store) {
    return null
  }

  return {
    state,
    store,
    available: peopleRolesAvailable(state, surface),
    open: isOpen,
    openDirectory,
    closeDirectory
  }
}
