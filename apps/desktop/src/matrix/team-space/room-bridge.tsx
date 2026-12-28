import { atom } from 'nanostores'
import { lazy } from 'react'

import type { CompanyChannelFacts } from './use-channel-facts'

/** Mirrored from `$companyPrivateCos` once Team Space / company rooms are active; empty on personal-only boot. */
export const $companyPrivateCosBoundRoomsKey = atom('')

const loadImpl = () => import('./room-bridge-impl')

let preloaded = false

/** Warm the Team Space chunk in the background once the user has companies or opens Team Space. */
export function preloadTeamSpaceRoomBridge(): void {
  if (!preloaded) {
    preloaded = true
    void loadImpl().catch(() => { preloaded = false })
  }
}

export const NO_TEAM_SPACE_CHANNEL_FACTS: CompanyChannelFacts = {
  abilities: {
    leave: false,
    archive: false,
    restore: false,
    edit: false,
    addPeople: false,
    removeMembers: false,
    seeMembers: false
  },
  company: {
    invite: false,
    inviteAdmin: false,
    inviteDirectory: false,
    inviteEmail: false,
    inviteLink: false,
    directAdd: false,
    mailStatus: false,
    revokeInviteLink: false,
    changeRoles: false,
    transferOwnership: false,
    editPolicy: false,
    createChannel: false,
    createPrivateChannel: false,
    browseChannels: false,
    creationBlocked: 'none'
  },
  mentionRoom: false,
  attachments: true,
  archived: false,
  state: 'active'
}

export const UNKNOWN_TEAM_SPACE_CHANNEL_FACTS: CompanyChannelFacts = {
  ...NO_TEAM_SPACE_CHANNEL_FACTS,
  attachments: false,
  state: 'unknown'
}

export const LazyArchivedChannelBanner = lazy(() => loadImpl().then(m => ({ default: m.ArchivedChannelBanner })))
export const LazyChannelGlyphFor = lazy(() => loadImpl().then(m => ({ default: m.ChannelGlyphFor })))
export const LazyChannelHeaderMetaFor = lazy(() => loadImpl().then(m => ({ default: m.ChannelHeaderMetaFor })))
export const LazyChannelTitleFor = lazy(() => loadImpl().then(m => ({ default: m.ChannelTitleFor })))
export const LazyConversationFaceFor = lazy(() => loadImpl().then(m => ({ default: m.ConversationFaceFor })))
export const LazyConversationMenu = lazy(() => loadImpl().then(m => ({ default: m.ConversationMenu })))
export const LazyConversationTitleFor = lazy(() => loadImpl().then(m => ({ default: m.ConversationTitleFor })))
export const LazyMembershipLineView = lazy(() => loadImpl().then(m => ({ default: m.MembershipLineView })))
export const LazyReadOnlyConversationBanner = lazy(() => loadImpl().then(m => ({ default: m.ReadOnlyConversationBanner })))
export const LazyTeamSpaceComposerBridge = lazy(() => loadImpl().then(m => ({ default: m.TeamSpaceComposerBridge })))
export const LazyTeamSpaceConversationBridge = lazy(() => loadImpl().then(m => ({ default: m.TeamSpaceConversationBridge })))
export const LazyTeamSpaceHeaderChannelBridge = lazy(() => loadImpl().then(m => ({ default: m.TeamSpaceHeaderChannelBridge })))
export const LazyTeamSpacePrivateCosBridge = lazy(() => loadImpl().then(m => ({ default: m.TeamSpacePrivateCosBridge })))
