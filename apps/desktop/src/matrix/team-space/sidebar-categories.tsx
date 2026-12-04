import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { NoticeBand } from '@/components/ui/error-state'
import { Input } from '@/components/ui/input'
import { Tip } from '@/components/ui/tooltip'
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BellOff,
  Check,
  FolderPlus,
  MailOpened,
  MoreHorizontal,
  Pencil,
  Star,
  Trash2
} from '@/lib/icons'

import type { MatrixCommand, MatrixRoom } from '../../../shared/matrix'
import {
  applyTeamSpaceSidebarChange,
  TEAM_SPACE_CATEGORY_NAME_MAX,
  TEAM_SPACE_DM_LIMITS,
  type TeamSpaceCategory,
  type TeamSpaceCategorySorting,
  teamSpaceCategoryUnread,
  teamSpaceMoveMute,
  type TeamSpaceSidebarChange,
  type TeamSpaceSidebarEntry,
  teamSpaceSidebarFor,
  teamSpaceSidebarLayout,
  type TeamSpaceSidebarSectionLayout,
  type TeamSpaceSidebarSnapshot
} from '../../../shared/matrix-team-space-sidebar'
import { companyRoomBadge } from '../company-chrome'
import { focusDialogField, MatrixDialogHeader } from '../dialog-header'
import { TeamSpaceSidebarSection } from '../team-space-sidebar'
import { runMatrixCommand } from '../text-document-actions'

import { type SidebarCategoriesCopy, useSidebarCategoriesCopy } from './sidebar-categories-copy'
import { type CompanyChannelView, type CompanyConversationView, conversationTitle, isDefaultChannel } from './views'

/** One row the categories can file: a ready channel or conversation, and the view it was made from. */
export interface TeamSpaceCategoryEntry<V = unknown> extends TeamSpaceSidebarEntry {
  view: V
}

/** The section chrome a default section (Channels, Direct messages) takes from its category. */
export interface TeamSpaceSectionChrome {
  menu: ReactNode
  open: boolean
  onOpenChange(open: boolean): void
  muted: boolean
  onDropRoom(roomId: string): void
  /** The ready rooms this section draws, in order (collapse and "Show" already applied). */
  shown: readonly string[]
  /** Ready rooms filed in another category, never drawn here. */
  elsewhere: ReadonlySet<string>
}

/** The per-row chrome: its options, and dragging it elsewhere. */
export interface TeamSpaceRowChrome {
  menu: ReactNode
  dragRoomId: string
  onDropRoom(roomId: string): void
}

export function teamSpaceCategoryTitle(category: TeamSpaceCategory, names: { favorites: string; channels: string; directMessages: string }): string {
  return category.kind === 'custom' ? category.name ?? '' : category.kind === 'favorites' ? names.favorites
    : category.kind === 'channels' ? names.channels : names.directMessages
}

type Dialogs =
  | { kind: 'create'; roomIds: string[]; unmute: string[]; unfavourite: string[] }
  | { kind: 'rename'; category: TeamSpaceCategory }
  | { kind: 'delete'; category: TeamSpaceCategory }
  | { kind: 'read'; roomIds: string[] }

function newCategoryId(): string {
  return globalThis.crypto.randomUUID()
}

function CategoryNameDialog({ copy, initial, onClose, onSubmit, title, submitLabel }: {
  copy: SidebarCategoriesCopy
  initial: string
  onClose(): void
  onSubmit(name: string): Promise<void>
  submitLabel: string
  title: string
}) {
  const [name, setName] = useState(initial)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const empty = !name.trim()

  const save = () => {
    if (empty || pending) {return}
    setPending(true)
    setFailed(false)
    void onSubmit(name).then(onClose, () => setFailed(true)).finally(() => setPending(false))
  }

  return (
    <Dialog onOpenChange={value => !value && !pending && onClose()} open>
      <DialogContent aria-describedby={undefined} className="atum-sheet max-w-sm" data-team-space-category-dialog
        onOpenAutoFocus={focusDialogField} showCloseButton={false}>
        <MatrixDialogHeader title={title} />
        <form id="team-space-category-name" onSubmit={event => {
          event.preventDefault()
          save()
        }}>
          <Input aria-label={copy.nameLabel} className="atum-input" disabled={pending} maxLength={TEAM_SPACE_CATEGORY_NAME_MAX}
            onChange={event => setName(event.target.value)} onFocus={event => event.currentTarget.select()} value={name} />
        </form>
        {failed && <NoticeBand className="mt-3" role="alert" tone="failure">{copy.failed}</NoticeBand>}
        <DialogFooter>
          <Button disabled={pending} onClick={onClose} type="button" variant="ghost">{copy.cancel}</Button>
          <Button disabled={pending || empty} form="team-space-category-name" type="submit">{submitLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function OptionsTrigger({ label }: { label: string }) {
  return (
    <Tip label={label}>
      <DropdownMenuTrigger asChild>
        <button aria-label={label} className="ak-iconbtn ak-iconbtn--sm" type="button">
          <MoreHorizontal aria-hidden className="ak-icon ak-icon--sm" />
        </button>
      </DropdownMenuTrigger>
    </Tip>
  )
}

export interface UseTeamSpaceCategoriesOptions<V> {
  companyId: string
  snapshot?: TeamSpaceSidebarSnapshot
  entries: readonly TeamSpaceCategoryEntry<V>[]
  rooms: readonly MatrixRoom[]
  activeRoomId?: string | null
  locale: string
  names: { favorites: string; channels: string; directMessages: string }
  /** Tests and fixtures swap the native command path. */
  run?: (command: MatrixCommand) => Promise<unknown>
  /**
   * The sidebar's text filter. It narrows what is drawn only: category actions (Mute category, Mark category as
   * read, moves) always act on the category's full admitted membership, as Mattermost's do.
   */
  filter?: (entry: TeamSpaceCategoryEntry<V>) => boolean
}

/**
 * Mattermost's custom sidebar categories over the account-data record: the layout, the category and
 * row menus, drag targets, and the dialogs they open. Every change goes to the SDK as one change, which
 * applies it to the record the server holds now.
 */
export function useTeamSpaceCategories<V>({ activeRoomId, companyId, entries, filter, locale, names, rooms, run = runMatrixCommand,
  snapshot }: UseTeamSpaceCategoriesOptions<V>) {
  const copy = useSidebarCategoriesCopy()
  const stored = teamSpaceSidebarFor(snapshot, companyId)
  // A change shows at once; the synced record replaces it when it arrives (or the failure undoes it).
  const [pending, setPending] = useState<{ companyId: string; base: number; changes: TeamSpaceSidebarChange[] }>()
  const record = useMemo(() => pending && pending.companyId === companyId && pending.base === stored.revision
    ? pending.changes.reduce((value, change) => applyTeamSpaceSidebarChange(value, change, value.updated_at), stored)
    : stored, [companyId, pending, stored])
  const [dialog, setDialog] = useState<Dialogs>()
  const [failed, setFailed] = useState(false)
  const companyRef = useRef(companyId)
  companyRef.current = companyId
  const layout = useMemo(() => teamSpaceSidebarLayout(record, entries, { locale, activeRoomId }), [activeRoomId, entries, locale, record])
  const roomsById = useMemo(() => new Map(rooms.map(room => [room.id, room])), [rooms])
  const writable = snapshot?.writable !== false

  const change = useCallback(async (next: TeamSpaceSidebarChange) => {
    const forCompany = companyRef.current
    setFailed(false)
    setPending(current => ({
      companyId: forCompany,
      base: stored.revision,
      changes: current && current.companyId === forCompany && current.base === stored.revision ? [...current.changes, next] : [next]
    }))

    try {
      await run({ kind: 'teamSpaceSidebar', companyId: forCompany, change: next })
    } catch (error) {
      setPending(undefined)
      setFailed(true)
      throw error
    }
  }, [run, stored.revision])

  // Every room write is attempted even when one fails (a partial failure is not left half-applied silently): the
  // failures are reported together afterwards, and the synced record and room state stay the source of truth.
  const commands = useCallback(async (list: MatrixCommand[]) => {
    const failures: unknown[] = []

    for (const command of list) {
      try {
        await run(command)
      } catch (error) {
        failures.push(error)
      }
    }

    if (failures.length) {throw failures[0]}
  }, [run])

  const sectionOf = (roomId: string) => layout.find(section => section.entries.some(entry => entry.roomId === roomId))

  /** File rooms in a category, with Favorites and mute following as in Mattermost. */
  const move = useCallback(async (roomIds: string[], categoryId: string, before?: string) => {
    const destination = record.categories.find(category => category.id === categoryId)

    if (!destination) {return}

    const ordered = layout.find(section => section.category.id === categoryId)?.entries.map(entry => entry.roomId)
    const mutes = teamSpaceMoveMute(record, layout, roomIds, categoryId)
    await change({ kind: 'move', roomIds, categoryId, ...(before ? { before, ordered } : {}) })
    await commands([
      ...roomIds.flatMap(roomId => {
        const favourite = Boolean(roomsById.get(roomId)?.favourite)

        return favourite !== (destination.kind === 'favorites') ? [{ kind: 'favourite' as const, roomId, favourite: !favourite }] : []
      }),
      ...[...mutes].filter(([roomId, muted]) => Boolean(roomsById.get(roomId)?.muted) !== muted)
        .map(([roomId, muted]) => ({ kind: 'mute' as const, roomId, muted }))
    ])
  }, [change, commands, layout, record, roomsById])

  const guarded = (action: () => Promise<void>) => () => void action().catch(() => setFailed(true))

  const sorting = (category: TeamSpaceCategory) => {
    const options: [TeamSpaceCategorySorting, string][] = category.kind === 'direct_messages'
      ? [['alpha', copy.sortAlpha], ['recent', copy.sortRecent]]
      : [['alpha', copy.sortAlpha], ['recent', copy.sortRecent], ['manual', copy.sortManual]]

    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>{copy.sort}</DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          <DropdownMenuRadioGroup onValueChange={value =>
            void change({ kind: 'sort', categoryId: category.id, sorting: value as TeamSpaceCategorySorting }).catch(() => {})}
          value={category.sorting}>
            {options.map(([value, label]) => <DropdownMenuRadioItem key={value} value={value}>{label}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    )
  }

  const categoryMenu = (shownSection: TeamSpaceSidebarSectionLayout<TeamSpaceCategoryEntry<V>>) => {
    // The whole category, never just what the sidebar filter left on screen.
    const section = layout.find(value => value.category.id === shownSection.category.id) ?? shownSection
    const { category } = section
    const title = teamSpaceCategoryTitle(category, names)
    const unread = teamSpaceCategoryUnread(section)
    const index = record.categories.findIndex(value => value.id === category.id)

    if (!writable) {return null}

    return (
      <DropdownMenu>
        <OptionsTrigger label={copy.categoryOptions(title)} />
        <DropdownMenuContent align="start" className="min-w-56" data-team-space-category-menu>
          {category.kind !== 'direct_messages' && (
            <DropdownMenuItem onSelect={guarded(async () => {
              const muted = !category.muted
              await change({ kind: 'mute', categoryId: category.id, muted })
              await commands(section.entries.filter(entry => Boolean(roomsById.get(entry.roomId)?.muted) !== muted)
                .map(entry => ({ kind: 'mute' as const, roomId: entry.roomId, muted })))
            })}>
              {category.muted ? <Bell aria-hidden /> : <BellOff aria-hidden />}
              {category.muted ? copy.unmuteCategory : copy.muteCategory}
            </DropdownMenuItem>
          )}
          {unread.length > 0 && (
            <DropdownMenuItem onSelect={() => {
              // Mattermost asks first when more than one conversation would be read.
              if (unread.length > 1) {setDialog({ kind: 'read', roomIds: unread })}
              else {guarded(() => commands([{ kind: 'companyMarkRead', companyId, roomIds: unread }]))()}
            }}>
              <MailOpened aria-hidden />{copy.markCategoryRead}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          {sorting(category)}
          {category.kind === 'direct_messages' && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>{copy.show}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup onValueChange={value =>
                  void change({ kind: 'dmLimit', limit: Number(value) as (typeof TEAM_SPACE_DM_LIMITS)[number] }).catch(() => {})}
                value={String(record.dm_limit)}>
                  {TEAM_SPACE_DM_LIMITS.map(limit => (
                    <DropdownMenuRadioItem key={limit} value={String(limit)}>
                      {limit === 0 ? copy.showAll : copy.showCount(limit)}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          <DropdownMenuSeparator />
          {index > 0 && (
            <DropdownMenuItem onSelect={guarded(() => change({ kind: 'reorder', categoryId: category.id, direction: -1 }))}>
              <ArrowUp aria-hidden />{copy.moveUp}
            </DropdownMenuItem>
          )}
          {index < record.categories.length - 1 && (
            <DropdownMenuItem onSelect={guarded(() => change({ kind: 'reorder', categoryId: category.id, direction: 1 }))}>
              <ArrowDown aria-hidden />{copy.moveDown}
            </DropdownMenuItem>
          )}
          {category.kind === 'custom' && (
            <DropdownMenuItem onSelect={() => setDialog({ kind: 'rename', category })}>
              <Pencil aria-hidden />{copy.renameCategory}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => setDialog({ kind: 'create', roomIds: [], unmute: [], unfavourite: [] })}>
            <FolderPlus aria-hidden />{copy.createCategory}
          </DropdownMenuItem>
          {category.kind === 'custom' && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setDialog({ kind: 'delete', category })} variant="destructive">
                <Trash2 aria-hidden />{copy.deleteCategory}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  const rowMenu = (entry: TeamSpaceCategoryEntry<V>): ReactNode => {
    if (!writable) {return null}

    const room = roomsById.get(entry.roomId)
    const current = sectionOf(entry.roomId)?.category
    const targets = record.categories.filter(category =>
      category.kind === 'favorites' || category.kind === 'custom' ||
      category.kind === (entry.kind === 'channel' ? 'channels' : 'direct_messages'))

    return (
      <DropdownMenu>
        <OptionsTrigger label={copy.rowOptions(entry.title)} />
        <DropdownMenuContent align="start" className="min-w-52" data-team-space-row-options>
          {entry.unread && (
            <DropdownMenuItem onSelect={guarded(() => commands([{ kind: 'companyMarkRead', companyId, roomIds: [entry.roomId] }]))}>
              <MailOpened aria-hidden />{copy.markRead}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={guarded(() => {
            const favourites = record.categories.find(category => category.kind === 'favorites')!
            const home = record.categories.find(category => category.kind === (entry.kind === 'channel' ? 'channels' : 'direct_messages'))!

            return move([entry.roomId], room?.favourite ? home.id : favourites.id)
          })}>
            <Star aria-hidden />{room?.favourite ? copy.unfavorite : copy.favorite}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={guarded(() => commands([{ kind: 'mute', roomId: entry.roomId, muted: !room?.muted }]))}>
            {room?.muted ? <Bell aria-hidden /> : <BellOff aria-hidden />}
            {room?.muted ? copy.unmute : copy.mute}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{copy.moveTo}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-48" data-team-space-move-to>
              {targets.map(category => (
                <DropdownMenuItem disabled={category.id === current?.id} key={category.id}
                  onSelect={guarded(() => move([entry.roomId], category.id))}>
                  <span aria-hidden className="inline-grid w-4 place-items-center">{category.id === current?.id && <Check />}</span>
                  {teamSpaceCategoryTitle(category, names)}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setDialog({
                kind: 'create',
                roomIds: [entry.roomId],
                unmute: current?.muted && room?.muted ? [entry.roomId] : [],
                unfavourite: room?.favourite ? [entry.roomId] : []
              })}>
                <FolderPlus aria-hidden />{copy.newCategory}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  const sectionChrome = (section: TeamSpaceSidebarSectionLayout<TeamSpaceCategoryEntry<V>>): TeamSpaceSectionChrome => ({
    menu: categoryMenu(section),
    open: !section.category.collapsed,
    onOpenChange: open => void change({ kind: 'collapse', categoryId: section.category.id, collapsed: !open }).catch(() => {}),
    muted: section.category.muted,
    onDropRoom: roomId => void move([roomId], section.category.id).catch(() => setFailed(true)),
    shown: section.visible.map(entry => entry.roomId),
    elsewhere: new Set(layout.filter(other => other !== section).flatMap(other => other.entries.map(entry => entry.roomId)))
  })

  const rowChrome = (entry: TeamSpaceCategoryEntry<V>): TeamSpaceRowChrome => ({
    menu: rowMenu(entry),
    dragRoomId: entry.roomId,
    onDropRoom: roomId => {
      const section = sectionOf(entry.roomId)

      if (!section || roomId === entry.roomId) {return}
      const dragged = entries.find(value => value.roomId === roomId)

      // A channel never lands among Direct messages, nor a conversation among Channels.
      if (dragged && ((section.category.kind === 'channels' && dragged.kind !== 'channel') ||
        (section.category.kind === 'direct_messages' && dragged.kind !== 'conversation'))) {return}

      void move([roomId], section.category.id, entry.roomId).catch(() => setFailed(true))
    }
  })

  const rowFor = (roomId: string): TeamSpaceRowChrome | undefined => {
    const entry = entries.find(value => value.roomId === roomId)

    return entry ? rowChrome(entry) : undefined
  }

  const dialogs = (
    <>
      {dialog?.kind === 'create' && (
        <CategoryNameDialog copy={copy} initial="" onClose={() => setDialog(undefined)} onSubmit={async name => {
          await change({ kind: 'create', id: newCategoryId(), name, ...(dialog.roomIds.length ? { roomIds: dialog.roomIds } : {}) })
          await commands([
            ...dialog.unfavourite.map(roomId => ({ kind: 'favourite' as const, roomId, favourite: false })),
            ...dialog.unmute.map(roomId => ({ kind: 'mute' as const, roomId, muted: false }))
          ])
        }} submitLabel={copy.create} title={copy.createTitle} />
      )}
      {dialog?.kind === 'rename' && (
        <CategoryNameDialog copy={copy} initial={dialog.category.name ?? ''} onClose={() => setDialog(undefined)}
          onSubmit={name => change({ kind: 'rename', categoryId: dialog.category.id, name })}
          submitLabel={copy.rename} title={copy.renameTitle} />
      )}
      <ConfirmDialog confirmLabel={copy.delete} description={copy.deleteBody} destructive dismissOnConfirm
        onClose={() => setDialog(undefined)}
        onConfirm={() => dialog?.kind === 'delete' ? change({ kind: 'delete', categoryId: dialog.category.id }) : undefined}
        open={dialog?.kind === 'delete'}
        title={dialog?.kind === 'delete' ? copy.deleteTitle(dialog.category.name ?? '') : ''} />
      <ConfirmDialog confirmLabel={copy.markRead} description={dialog?.kind === 'read' ? copy.markReadConfirmBody(dialog.roomIds.length) : undefined}
        dismissOnConfirm onClose={() => setDialog(undefined)}
        // Confirmed against the sidebar as it is now: a room that left the admitted list while the dialog was open is
        // not asked for (main checks its own directory reads again in any case).
        onConfirm={() => dialog?.kind === 'read' ? commands([{ kind: 'companyMarkRead', companyId,
          roomIds: dialog.roomIds.filter(roomId => entries.some(entry => entry.roomId === roomId)) }]) : undefined}
        open={dialog?.kind === 'read'} title={copy.markReadConfirmTitle} />
      {failed && (
        <p className="px-2 py-1 text-xs text-destructive" data-team-space-categories-error role="alert">{copy.failed}</p>
      )}
    </>
  )

  // Drawn exactly as before: the same layout over the filtered rows (limits and collapse apply to what matched).
  const shownLayout = useMemo(() => filter
    ? teamSpaceSidebarLayout(record, entries.filter(filter), { locale, activeRoomId })
    : layout, [activeRoomId, entries, filter, layout, locale, record])

  return { record, layout: shownLayout, sectionChrome, rowChrome, rowFor, dialogs }
}

/** A Favorites or custom category: its rows, whichever kind each one is. */
export function TeamSpaceCategorySection<V>({ chrome, renderRow, section, title }: {
  chrome: TeamSpaceSectionChrome
  renderRow(entry: TeamSpaceCategoryEntry<V>): ReactNode
  section: TeamSpaceSidebarSectionLayout<TeamSpaceCategoryEntry<V>>
  title: string
}) {
  return (
    <div data-team-space-category={section.category.kind} data-team-space-category-id={section.category.id}
      {...(section.category.kind === 'favorites' ? { 'data-matrix-company-favorites': '' } : {})}>
      <TeamSpaceSidebarSection keepContent menu={chrome.menu} muted={chrome.muted} onDropRoom={chrome.onDropRoom}
        onOpenChange={chrome.onOpenChange} open={chrome.open} title={title}>
        {section.visible.map(renderRow)}
      </TeamSpaceSidebarSection>
    </div>
  )
}

export type TeamSpaceCategoryView =
  | { type: 'channel'; view: CompanyChannelView }
  | { type: 'conversation'; view: CompanyConversationView }

/** The rows categories can file: ready, live channels and visible conversations, with what sorting reads. */
export function teamSpaceCategoryEntries({ channels, conversations, defaultChannelName, rooms, selfMemberRef, someone }: {
  channels: readonly CompanyChannelView[]
  conversations: readonly CompanyConversationView[]
  defaultChannelName: string
  rooms: readonly MatrixRoom[]
  selfMemberRef?: string
  someone: string
}): TeamSpaceCategoryEntry<TeamSpaceCategoryView>[] {
  const byId = new Map(rooms.map(room => [room.id, room]))
  const facts = (roomId: string) => {
    const room = byId.get(roomId)

    return { favourite: Boolean(room?.favourite), lastActiveAt: room?.lastActiveAt ?? 0, unread: companyRoomBadge(room) !== null }
  }

  // Only what the current Shell directories admit is ever a row. A group DM converted moments ago may
  // still be named by both directories; the channel directory wins, so the room is one row.
  const channelRooms = new Set(channels.map(view => view.room.roomId))

  return [
    ...channels.flatMap(view => view.room.state === 'ready' && view.state !== 'archived' && view.admission?.state !== 'invited'
      ? [{ roomId: view.room.roomId, kind: 'channel' as const, title: isDefaultChannel(view) ? defaultChannelName : view.displayName,
          pinnedFirst: isDefaultChannel(view), ...facts(view.room.roomId), view: { type: 'channel' as const, view } }]
      : []),
    ...conversations.flatMap(view => view.room.state === 'ready' && !view.hidden && !channelRooms.has(view.room.roomId)
      ? [{ roomId: view.room.roomId, kind: 'conversation' as const, title: conversationTitle(view, selfMemberRef, someone),
          ...facts(view.room.roomId), view: { type: 'conversation' as const, view } }]
      : [])
  ]
}
