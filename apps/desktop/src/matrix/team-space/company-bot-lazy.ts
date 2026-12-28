import { useEffect, useState } from 'react'

import { useI18n } from '@/i18n'

import type * as CompanyBotStore from './company-bot-store'

type CompanyBotStoreModule = typeof CompanyBotStore
let loadedModule: CompanyBotStoreModule | null = null
let loadingModule: Promise<CompanyBotStoreModule | null> | null = null
const listeners = new Set<() => void>()

function ensureCompanyBotStoreLoaded(): void {
  if (loadedModule || loadingModule) {
    return
  }

  loadingModule = import('./company-bot-store')
    .then(module => {
      loadedModule = module

      for (const listener of listeners) {
        listener()
      }

      return module
    })
    .catch(() => null)
    .finally(() => {
      loadingModule = null
    })
}

function useLoadedCompanyBotModule(needed: boolean): CompanyBotStoreModule | null {
  const [mod, setMod] = useState<CompanyBotStoreModule | null>(() => loadedModule)

  useEffect(() => {
    if (!needed) {
      return
    }

    if (loadedModule) {
      if (mod !== loadedModule) {
        setMod(loadedModule)
      }

      return
    }

    const notify = () => setMod(loadedModule)
    listeners.add(notify)
    ensureCompanyBotStoreLoaded()

    return () => {
      listeners.delete(notify)
    }
  }, [mod, needed])

  return mod ?? loadedModule
}

/** Lazy counterpart of `useCompanyBotName`: personal chat (`companyId === undefined`) never loads `company-bot-store.ts`. */
export function useLazyCompanyBotName(accountKey: string, companyId: string | undefined): string {
  const { locale } = useI18n()
  const mod = useLoadedCompanyBotModule(Boolean(companyId))
  const [, bump] = useState(0)

  useEffect(() => {
    if (!mod || !companyId) {
      return
    }

    void mod.loadCompanyBotProfile(accountKey, companyId)

    return mod.subscribeCompanyBotNameStores(() => bump(v => v + 1))
  }, [accountKey, companyId, mod])

  if (!companyId || !mod) {
    return ''
  }

  const key = `${accountKey}\n${companyId}`
  const row = mod.$companyBots.get()[key]
  const name = row?.profile?.displayName.trim()

  return name || mod.companyBotFallbackNameFor(accountKey, companyId, locale)
}

/** Lazy counterpart of `useCompanyBotLabel`. */
export function useLazyCompanyBotLabel(accountKey: string, companyId: string | undefined, served: string | undefined): string {
  const { locale } = useI18n()
  const mod = useLoadedCompanyBotModule(Boolean(companyId))
  const [, bump] = useState(0)

  useEffect(() => {
    if (!mod || !companyId) {
      return
    }

    void mod.loadCompanyBotProfile(accountKey, companyId)

    return mod.subscribeCompanyBotNameStores(() => bump(v => v + 1))
  }, [accountKey, companyId, mod])

  if (!companyId) {
    return served?.trim() || ''
  }

  if (!mod) {
    return served?.trim() || ''
  }

  const key = `${accountKey}\n${companyId}`
  const row = mod.$companyBots.get()[key]
  const fallback = mod.companyBotFallbackNameFor(accountKey, companyId, locale)
  const name = row?.profile?.displayName.trim() || fallback

  return row?.profile ? name : served?.trim() || name
}
