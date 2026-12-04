import { type ReactNode, useId } from 'react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tip } from '@/components/ui/tooltip'
import { Compass, Hash, Lock, Plus } from '@/lib/icons'

import type { MatrixRoom } from '../../../shared/matrix'
import { useChatCopy } from '../chat-copy'
import { companyRoomBadge } from '../company-chrome'
import { RosterBadge } from '../roster-badge'
import { roomTypingUsers } from '../roster-working'
import { TeamSpaceSidebarRow, TeamSpaceSidebarSection } from '../team-space-sidebar'
import { RosterTypingIndicator } from '../typing-indicator'

import type { CompanyAbilities } from './abilities'
import { useTeamSpaceCopy } from './copy'
import { teamSpaceRevampCopy } from './revamp-copy'
import type { TeamSpaceRowChrome, TeamSpaceSectionChrome } from './sidebar-categories'
import { type CompanyChannelView, isDefaultChannel, sortChannels } from './views'

export interface ChannelSectionsProps {
  views: readonly CompanyChannelView[]
  rooms: readonly MatrixRoom[]
  activeRoomId?: string | null
  showingOverview: boolean
  /** A channel is being opened: no second open starts. */
  openingRoomId?: string
  abilities: CompanyAbilities
  onOpen(view: CompanyChannelView): void
  onAcceptInvitation(view: CompanyChannelView): void
  onCreate(): void
  onBrowse(): void
  query?: string
  /** Optional workspace-owned content above the channel rows. */
  top?: ReactNode
  /** Loading and failure lines sit under the rows. */
  bottom?: ReactNode
  /**
   * The person's sidebar categories (Mattermost's custom categories): the Channels section takes its
   * menu, collapse, order and drop target from its category, and Favorites are drawn by the caller.
   */
  categorized?: {
    section: TeamSpaceSectionChrome
    row(roomId: string): TeamSpaceRowChrome | undefined
  }
}

export interface ChannelSidebarRowProps {
  view: CompanyChannelView
  room?: MatrixRoom
  label: string
  selected: boolean
  onOpen(view: CompanyChannelView): void
  chrome?: TeamSpaceRowChrome
}

/** One channel in the sidebar: # or a lock, its name, and its badge (Slack's channel row). */
export function ChannelSidebarRow({ chrome, label, onOpen, room, selected, view }: ChannelSidebarRowProps) {
  const { company, team } = useTeamSpaceCopy()
  const chat = useChatCopy()
  const typingId = useId()
  const ready = view.room.state === 'ready'
  const badge = ready ? companyRoomBadge(room) : null
  const typingUsers = ready ? roomTypingUsers(room) : []
  const state = view.state === 'archived' ? 'archived' : view.room.state
  const Icon = view.visibility === 'private' ? Lock : Hash
  const typingIndicator =
    state === 'ready' && typingUsers.length > 0 ? (
      <RosterTypingIndicator id={typingId} label={typingUsers.length === 1 ? chat.typingOne(company.someone) : chat.typingMany} />
    ) : undefined

  const trailing =
    state !== 'ready'
      ? company.channelState(state)
      : typingIndicator && badge
        ? (
            <span className="inline-flex items-center gap-1.5">
              {typingIndicator}
              <RosterBadge badge={badge} />
            </span>
          )
        : typingIndicator ?? (badge ? <RosterBadge badge={badge} /> : undefined)

  return (
    <div data-channel-visibility={view.visibility} data-matrix-company-channel-row>
      <TeamSpaceSidebarRow
        ariaLabel={ready ? (view.visibility === 'private' ? `${company.openChannel(label)} · ${team.privateChannel}` : company.openChannel(label)) : undefined}
        describedBy={typingIndicator ? typingId : undefined}
        disabled={!ready}
        dragRoomId={ready && view.state !== 'archived' ? chrome?.dragRoomId : undefined}
        icon={<Icon />}
        label={label}
        menu={ready && view.state !== 'archived' ? chrome?.menu : undefined}
        muted={Boolean(ready && room?.muted)}
        onDropRoom={chrome?.onDropRoom}
        onSelect={() => onOpen(view)}
        selected={selected}
        trailing={trailing}
        unread={badge !== null}
      />
    </div>
  )
}

/**
 * The channel sidebar of a company with channel admission: Favorites (the person's own Matrix
 * `m.favourite` tags, so they follow the account), Channels with a lock on private ones, pending
 * channel invitations, and Archived, collapsed. Before C2 the workspace draws the one flat list of
 * the 1.1 client instead.
 */
export function ChannelSections({
  abilities,
  activeRoomId,
  bottom,
  categorized,
  onAcceptInvitation,
  onBrowse,
  onCreate,
  onOpen,
  query = '',
  rooms,
  showingOverview,
  top,
  views
}: ChannelSectionsProps) {
  const { company, locale, team } = useTeamSpaceCopy()
  const roomsById = new Map(rooms.map(room => [room.id, room]))
  const roomOf = (view: CompanyChannelView) => (view.room.state === 'ready' ? roomsById.get(view.room.roomId) : undefined)
  const sorted = sortChannels(views, locale)
  const invited = sorted.filter(view => view.admission?.state === 'invited')
  const archived = sorted.filter(view => view.state === 'archived' && view.admission?.state !== 'invited')
  const live = sorted.filter(view => view.state !== 'archived' && view.admission?.state !== 'invited')

  const matched = live.filter(view => {
    const needle = query.trim().toLocaleLowerCase(locale)

    return !needle || (isDefaultChannel(view) ? company.defaultChannelName : view.displayName).toLocaleLowerCase(locale).includes(needle)
  })

  const roomIdOf = (view: CompanyChannelView) => view.room.state === 'ready' ? view.room.roomId : undefined
  const shownAt = new Map(categorized?.section.shown.map((roomId, index) => [roomId, index]))
  const favorites = categorized ? [] : matched.filter(view => roomOf(view)?.favourite)
  const channels = categorized
    ? [
        // Ready channels in the category's order; one still being set up waits at the end, open only.
        ...matched.filter(view => shownAt.has(roomIdOf(view) ?? '')).sort((left, right) =>
          shownAt.get(roomIdOf(left)!)! - shownAt.get(roomIdOf(right)!)!),
        ...(categorized.section.open ? matched.filter(view => !roomIdOf(view)) : [])
      ]
    : matched.filter(view => !roomOf(view)?.favourite)

  const row = (view: CompanyChannelView) => {
    const label = isDefaultChannel(view) ? company.defaultChannelName : view.displayName
    const roomId = roomIdOf(view)

    return (
      <ChannelSidebarRow chrome={roomId ? categorized?.row(roomId) : undefined} key={view.id} label={label} onOpen={onOpen}
        room={roomOf(view)} selected={Boolean(roomId && roomId === activeRoomId && !showingOverview)} view={view} />
    )
  }

  const canAdd = abilities.createChannel || abilities.browseChannels

  // The section-header action offers channel creation and discovery without adding a fake row.
  const addMenu = (trigger: ReactNode) => (
    <DropdownMenu>
      {trigger}
      <DropdownMenuContent align="start" className="min-w-48">
        {abilities.createChannel && (
          <DropdownMenuItem onSelect={onCreate}>
            <Plus aria-hidden />
            {team.createChannelItem}
          </DropdownMenuItem>
        )}
        {abilities.browseChannels && (
          <DropdownMenuItem onSelect={onBrowse}>
            <Compass aria-hidden />
            {team.browseChannelsItem}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <>
      {favorites.length > 0 && (
        <div data-matrix-company-favorites>
          <TeamSpaceSidebarSection title={team.favorites}>{favorites.map(row)}</TeamSpaceSidebarSection>
        </div>
      )}
      <div data-matrix-company-channels>
        <TeamSpaceSidebarSection
          action={canAdd ? addMenu(
            <Tip label={team.addChannels}>
              <DropdownMenuTrigger asChild>
                <button
                  aria-label={team.addChannels}
                  className="ak-iconbtn ak-iconbtn--sm"
                  data-matrix-company-add-channels
                  type="button"
                >
                  <Plus aria-hidden className="ak-icon ak-icon--sm" />
                </button>
              </DropdownMenuTrigger>
            </Tip>
          ) : undefined}
          keepContent={Boolean(categorized)}
          menu={categorized?.section.menu}
          muted={categorized?.section.muted}
          onDropRoom={categorized?.section.onDropRoom}
          onOpenChange={categorized?.section.onOpenChange}
          open={categorized?.section.open}
          title={company.channels}
        >
          {top}
          {(!categorized || live.length === 0 || (query.trim() !== '' && matched.length === 0)) && channels.length === 0 && favorites.length === 0 && invited.length === 0 && archived.length === 0 && (
            <p className="px-2 py-1 text-sm text-(--atum-ink-muted)">
              {query.trim() && live.length > 0 ? teamSpaceRevampCopy(locale).noMatches : company.noChannels}
            </p>
          )}
          {channels.map(row)}
          {bottom}
        </TeamSpaceSidebarSection>
      </div>
      {invited.length > 0 && (
        <div data-matrix-company-channel-invitations>
          <TeamSpaceSidebarSection title={team.channelInvitations}>
            {invited.map(view => (
              <div className="flex items-center justify-between gap-2 px-2 py-1" key={view.id}>
                <span className="truncate text-sm text-(--atum-ink)">{team.channelInvitationRow(view.displayName)}</span>
                <Button onClick={() => onAcceptInvitation(view)} size="sm" variant="secondary">
                  {team.joinChannel}
                </Button>
              </div>
            ))}
          </TeamSpaceSidebarSection>
        </div>
      )}
      {archived.length > 0 && (
        <div data-matrix-company-archived>
          <TeamSpaceSidebarSection defaultOpen={false} title={team.archivedSection}>
            {archived.map(row)}
          </TeamSpaceSidebarSection>
        </div>
      )}
    </>
  )
}
