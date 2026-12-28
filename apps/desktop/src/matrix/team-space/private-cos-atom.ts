import { useStore } from '@nanostores/react'
import { atom, computed, map } from 'nanostores'

import type { $companyPrivateCos, CompanyPrivateCosState } from './private-cos-store'

// Register the actual store once its chunk loads. Each hook reads the current snapshot
// on subscription, including changes made while the workspace was unmounted.
function privateCosSource(records: typeof $companyPrivateCos) {
  const bound = computed(records, states => {
    const entries: string[] = []
    for (const [key, state] of Object.entries(states)) {
      if ('binding' in state.view) {
        entries.push(`${key.split('\n')[0]}\t${state.view.binding.roomId}`)
      }
    }
    return entries.sort().join('\n')
  })
  return { records, bound }
}

const source = atom(privateCosSource(map<Record<string, CompanyPrivateCosState>>({})))

export function registerPrivateCosStore(records: typeof $companyPrivateCos) {
  source.set(privateCosSource(records))
}

export function usePrivateCosBoundRoomsKey() {
  return useStore(useStore(source).bound)
}

export function usePrivateCosRecord(key: string) {
  return useStore(useStore(source).records, { keys: [key] })[key]
}
