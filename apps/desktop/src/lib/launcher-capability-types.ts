import type { SkillInfo } from '@/types/hermes'

import type { LauncherOperation, LauncherOperationReadiness, LauncherSupportSnapshot } from '../../shared/hermes-skills'
import type { NativeAppEntry } from '../../shared/skills-launcher'

export type { LauncherOperation, LauncherOperationReadiness, LauncherSupportSnapshot } from '../../shared/hermes-skills'

export type AtumPrice = { kind: 'free' } | { kind: 'unavailable' } | { kind: 'protons'; amount: number }

export interface AtumStoreOffer {
  id: string
  version: number
  priceProtons: number
}

export interface AtumStoreSkillEntry {
  cloudProtected?: boolean
  trainedAssistantIds?: readonly string[]
  id: string
  identifier: string
  name: Record<string, string>
  after: Record<string, string>
  description: Record<string, string>
  tryPrompt: Record<string, string>
  needs: readonly string[]
  glyph: string
  accent: string
  featured: boolean
  order: number
  offer: AtumStoreOffer | null
  owned: boolean
  price: AtumPrice
}

export type LauncherTileStatus =
  | 'ready'
  | 'checking'
  | 'unavailable'
  | 'included'
  | 'disabled'
  | 'needs-setup'
  | 'acquire'
  | 'unsupported'
  | 'ambiguous'
export interface LauncherCapabilityTile {
  id: string
  label: string
  description: string
  app: NativeAppEntry
  skill: SkillInfo | null
  skillName: string | null
  status: LauncherTileStatus
  storeEntry: AtumStoreSkillEntry | null
  operations: Partial<Record<LauncherOperation, LauncherOperationReadiness>>
}

export interface LauncherCapabilityState {
  scopeKey: string | null
  profile: string | null
  skills: SkillInfo[]
  support: LauncherSupportSnapshot | null
  loading: boolean
  error: string | null
  busySkill: string | null
}
