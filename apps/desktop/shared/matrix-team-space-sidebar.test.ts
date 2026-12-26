import { describe, expect, it } from 'vitest'

import {
  applyTeamSpaceSidebarChange,
  defaultTeamSpaceSidebar,
  parseTeamSpaceSidebarRecord,
  teamSpaceCategoryUnread,
  teamSpaceMoveMute,
  type TeamSpaceSidebarEntry,
  teamSpaceSidebarLayout,
  type TeamSpaceSidebarRecord
} from './matrix-team-space-sidebar'

const COMPANY = '00000000-0000-4000-8000-0000000000a1'

function entry(roomId: string, title: string, extra: Partial<TeamSpaceSidebarEntry> = {}): TeamSpaceSidebarEntry {
  return { roomId, kind: 'channel', title, favourite: false, lastActiveAt: 0, unread: false, ...extra }
}

const general = entry('!general:test', 'general', { pinnedFirst: true, lastActiveAt: 1 })
const design = entry('!design:test', 'design', { lastActiveAt: 30 })
const launch = entry('!launch:test', 'launch', { lastActiveAt: 20 })
const alice = entry('!alice:test', 'Alice', { kind: 'conversation', lastActiveAt: 50 })
const bob = entry('!bob:test', 'Bob', { kind: 'conversation', lastActiveAt: 10 })

const titles = (value: TeamSpaceSidebarRecord, entries: TeamSpaceSidebarEntry[], activeRoomId?: string) =>
  teamSpaceSidebarLayout(value, entries, { locale: 'en', activeRoomId }).map(section => [
    section.category.name ?? section.category.kind,
    section.visible.map(item => item.title)
  ])

describe('Team Space sidebar categories', () => {
  it('uses the first visible section for duplicate room IDs when moving a muted room', () => {
    const value = applyTeamSpaceSidebarChange(defaultTeamSpaceSidebar(COMPANY), { kind: 'mute', categoryId: 'favorites', muted: true }, 1)
    const layout = teamSpaceSidebarLayout(value, [{ ...design, favourite: true }, design], { locale: 'en' })

    expect(teamSpaceMoveMute(value, layout, [design.roomId], 'channels').get(design.roomId)).toBe(false)
  })

  it('starts as Mattermost does: Favorites, Channels A–Z with #general first, Direct Messages newest first', () => {
    const value = defaultTeamSpaceSidebar(COMPANY)

    expect(titles(value, [launch, bob, general, design, alice])).toEqual([
      ['favorites', []],
      ['channels', ['general', 'design', 'launch']],
      ['direct_messages', ['Alice', 'Bob']]
    ])
  })

  it('puts a new category on top, files channels and DMs in it, and deleting it sends them home without leaving anything', () => {
    let value = defaultTeamSpaceSidebar(COMPANY)
    value = applyTeamSpaceSidebarChange(value, { kind: 'create', id: 'c1', name: '  🚀  Launch\nroom ', roomIds: ['!launch:test', '!bob:test'] }, 5)

    expect(value.revision).toBe(1)
    expect(titles(value, [general, design, launch, alice, bob])).toEqual([
      ['🚀 Launch room', ['Bob', 'launch']],
      ['favorites', []],
      ['channels', ['general', 'design']],
      ['direct_messages', ['Alice']]
    ])

    value = applyTeamSpaceSidebarChange(value, { kind: 'delete', categoryId: 'c1' }, 6)

    expect(titles(value, [general, design, launch, alice, bob])).toEqual([
      ['favorites', []],
      ['channels', ['general', 'design', 'launch']],
      ['direct_messages', ['Alice', 'Bob']]
    ])
  })

  it('never deletes, renames or mutes what Mattermost keeps fixed', () => {
    const value = defaultTeamSpaceSidebar(COMPANY)

    expect(applyTeamSpaceSidebarChange(value, { kind: 'delete', categoryId: 'channels' }, 1)).toBe(value)
    expect(applyTeamSpaceSidebarChange(value, { kind: 'rename', categoryId: 'favorites', name: 'Mine' }, 1)).toBe(value)
    expect(applyTeamSpaceSidebarChange(value, { kind: 'mute', categoryId: 'direct_messages', muted: true }, 1)).toBe(value)
    expect(applyTeamSpaceSidebarChange(value, { kind: 'sort', categoryId: 'direct_messages', sorting: 'manual' }, 1)).toBe(value)
  })

  it('a room lives in one category: moving it again takes it out of the first', () => {
    let value = defaultTeamSpaceSidebar(COMPANY)
    value = applyTeamSpaceSidebarChange(value, { kind: 'create', id: 'a', name: 'A', roomIds: ['!design:test'] }, 1)
    value = applyTeamSpaceSidebarChange(value, { kind: 'create', id: 'b', name: 'B' }, 2)
    value = applyTeamSpaceSidebarChange(value, { kind: 'move', roomIds: ['!design:test'], categoryId: 'b' }, 3)

    expect(value.categories.find(category => category.id === 'a')!.room_ids).toEqual([])
    expect(value.categories.find(category => category.id === 'b')!.room_ids).toEqual(['!design:test'])
    expect(parseTeamSpaceSidebarRecord(value)).toEqual(value)
  })

  it('a favourite always shows in Favorites, wherever it was filed', () => {
    let value = defaultTeamSpaceSidebar(COMPANY)
    value = applyTeamSpaceSidebarChange(value, { kind: 'create', id: 'a', name: 'A', roomIds: ['!design:test'] }, 1)

    expect(titles(value, [{ ...design, favourite: true }, alice])[1]).toEqual(['favorites', ['design']])
  })

  it('sorts each category its own way, and a drop in front of a row turns it to Manually', () => {
    let value = defaultTeamSpaceSidebar(COMPANY)
    value = applyTeamSpaceSidebarChange(value, { kind: 'sort', categoryId: 'channels', sorting: 'recent' }, 1)

    expect(titles(value, [general, design, launch])[1]).toEqual(['channels', ['design', 'launch', 'general']])

    value = applyTeamSpaceSidebarChange(value, {
      kind: 'move', roomIds: ['!general:test'], categoryId: 'channels', before: '!launch:test',
      ordered: ['!design:test', '!launch:test', '!general:test']
    }, 2)

    expect(value.categories[1]!.sorting).toBe('manual')
    expect(titles(value, [general, design, launch])[1]).toEqual(['channels', ['design', 'general', 'launch']])
  })

  it('manual order shows a room it has not placed yet first', () => {
    let value = defaultTeamSpaceSidebar(COMPANY)
    value = applyTeamSpaceSidebarChange(value, { kind: 'move', roomIds: ['!launch:test', '!design:test'], categoryId: 'channels' }, 1)
    value = applyTeamSpaceSidebarChange(value, { kind: 'sort', categoryId: 'channels', sorting: 'manual' }, 2)

    expect(titles(value, [general, design, launch])[1]).toEqual(['channels', ['general', 'launch', 'design']])
  })

  it('a collapsed category keeps unread rows and the open one; Show limits Direct Messages the same way', () => {
    let value = defaultTeamSpaceSidebar(COMPANY)
    value = applyTeamSpaceSidebarChange(value, { kind: 'collapse', categoryId: 'channels', collapsed: true }, 1)
    value = applyTeamSpaceSidebarChange(value, { kind: 'dmLimit', limit: 10 }, 2)

    const people = Array.from({ length: 12 }, (_, index) =>
      entry(`!p${index}:test`, `P${index}`, { kind: 'conversation', lastActiveAt: 100 - index, unread: index === 11 }))

    const layout = teamSpaceSidebarLayout(value, [general, { ...design, unread: true }, launch, ...people],
      { locale: 'en', activeRoomId: '!launch:test' })

    expect(layout[1]!.visible.map(item => item.title)).toEqual(['design', 'launch'])
    expect(layout[2]!.visible.map(item => item.title)).toEqual([...people.slice(0, 10), people[11]!].map(item => item.title))
    expect(layout[2]!.overLimit).toBe(1)
    expect(teamSpaceCategoryUnread(layout[1]!)).toEqual(['!design:test'])
  })

  it('mute follows the category a room moves into, and lifts when it leaves a muted one', () => {
    let value = defaultTeamSpaceSidebar(COMPANY)
    value = applyTeamSpaceSidebarChange(value, { kind: 'create', id: 'quiet', name: 'Quiet', roomIds: ['!launch:test'] }, 1)
    value = applyTeamSpaceSidebarChange(value, { kind: 'mute', categoryId: 'quiet', muted: true }, 2)
    const layout = teamSpaceSidebarLayout(value, [general, launch], { locale: 'en' })

    expect([...teamSpaceMoveMute(value, layout, ['!general:test'], 'quiet')]).toEqual([['!general:test', true]])
    expect([...teamSpaceMoveMute(value, layout, ['!launch:test'], 'channels')]).toEqual([['!launch:test', false]])
    expect([...teamSpaceMoveMute(value, layout, ['!launch:test'], 'quiet')]).toEqual([])
  })

  it('reorders categories one step at a time', () => {
    let value = defaultTeamSpaceSidebar(COMPANY)
    value = applyTeamSpaceSidebarChange(value, { kind: 'reorder', categoryId: 'direct_messages', direction: -1 }, 1)

    expect(value.categories.map(category => category.id)).toEqual(['favorites', 'direct_messages', 'channels'])
    expect(applyTeamSpaceSidebarChange(value, { kind: 'reorder', categoryId: 'favorites', direction: -1 }, 2)).toBe(value)
  })

  it('refuses a malformed record whole', () => {
    const value = applyTeamSpaceSidebarChange(defaultTeamSpaceSidebar(COMPANY), { kind: 'create', id: 'a', name: 'A', roomIds: ['!x:test'] }, 1)
    const custom = value.categories[0]!

    expect(parseTeamSpaceSidebarRecord(value)).toEqual(value)
    expect(parseTeamSpaceSidebarRecord({ ...value, version: 2 })).toBeNull()
    expect(parseTeamSpaceSidebarRecord({ ...value, dm_limit: 7 })).toBeNull()
    expect(parseTeamSpaceSidebarRecord({ ...value, categories: value.categories.slice(1, 3) })).toBeNull()
    expect(parseTeamSpaceSidebarRecord({ ...value, categories: [custom, { ...custom, id: 'b' }, ...value.categories.slice(1)] })).toBeNull()
    expect(parseTeamSpaceSidebarRecord({ ...value, categories: [{ ...custom, room_ids: ['not a room'] }, ...value.categories.slice(1)] })).toBeNull()
    expect(parseTeamSpaceSidebarRecord({ ...value, categories: [{ ...custom, name: 'line\nbreak' }, ...value.categories.slice(1)] })).toBeNull()
  })
})
