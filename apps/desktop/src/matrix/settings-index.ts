import type { MatrixSettingsDestination } from '../../shared/matrix-settings-revamp-copy'
import { WORK_SETTINGS_PAGES } from '../../shared/matrix-work'

/**
 * One Settings window (plan 2026-11-27, slice 1). The avatar opens the whole index on General; each screen's gear
 * opens that screen's own section; an assistant's face opens that assistant's controls outside Settings.
 *
 * The phone export still reads the older shared destination ids (`MATRIX_SETTINGS_DESTINATIONS`), so they stay
 * untouched there and are accepted here as aliases. Owner amendments (11-27): the version and its update live in
 * General (desktop #162), and connections, plans and integrations are App-level, never per screen.
 */
export const SETTINGS_APP_SECTIONS = [
  'general',
  'account',
  'appearance',
  'notifications',
  'connections',
  'devices',
  'privacy',
  'billing',
  'help',
  'advanced'
] as const

export const SETTINGS_SCREEN_SECTIONS = ['chat', 'work', 'teamSpace', 'drive', 'store'] as const

export type SettingsAppSection = (typeof SETTINGS_APP_SECTIONS)[number]
export type SettingsScreenSection = (typeof SETTINGS_SCREEN_SECTIONS)[number]
export type SettingsSectionId = SettingsAppSection | SettingsScreenSection

export const SETTINGS_INDEX = [
  { id: 'app', sections: SETTINGS_APP_SECTIONS },
  { id: 'screens', sections: SETTINGS_SCREEN_SECTIONS }
] as const satisfies readonly { id: string; sections: readonly SettingsSectionId[] }[]

export type SettingsIndexGroup = (typeof SETTINGS_INDEX)[number]['id']

/**
 * Every id a caller may still pass: the new sections, the shared phone-export destinations and the older pane ids
 * (`apps`, `assistant`, `cloud`, `subscriptions`). Nothing that opened Settings before stops working.
 */
export type MatrixSettingsPane =
  | SettingsSectionId
  | MatrixSettingsDestination
  | 'apps'
  | 'assistant'
  | 'cloud'
  | 'subscriptions'
  | SettingsRowRoute

/**
 * Row-precise destinations (plan slice 2, "Migration and acceptance"): a link that names the exact thing it is about lands on
 * that row, not on the top of a generic page. `recovery` opens the recovery key, `signedInDevices` the list of signed-in
 * devices (the old "devices" inside recovery), `yourMacs` the Macs on the account, and so on. The window scrolls the row into
 * view; nothing is written.
 */
export const SETTINGS_ROW_ROUTES = {
  aiPlans: { section: 'connections', row: 'plans' },
  knowledgeSources: { section: 'connections', row: 'knowledge-sources' },
  // Settings › Drive's Google Drive link (slice 3): the Google source switch and its repair live in Connections › Google.
  google: { section: 'connections', row: 'google' },
  workOnThisMac: { section: 'devices', row: 'work-on-this-mac' },
  yourMacs: { section: 'devices', row: 'your-macs' },
  macPriority: { section: 'devices', row: 'mac-priority' },
  macPermissions: { section: 'devices', row: 'mac-permissions' },
  recovery: { section: 'privacy', row: 'recovery-key' },
  signedInDevices: { section: 'privacy', row: 'signed-in-devices' },
  reporting: { section: 'privacy', row: 'reporting' },
  versions: { section: 'general', row: 'update' },
  about: { section: 'general', row: 'update' }
} as const satisfies Record<string, { section: SettingsSectionId; row: string }>

export type SettingsRowRoute = keyof typeof SETTINGS_ROW_ROUTES

/**
 * Old route → new home. A test walks this table, so a moved destination can never silently land on a section that
 * does not draw it. `assistant` (singular) keeps its runtime intent (model, repair) in Advanced; `assistants` (the
 * index) moves to Chat, where the plan puts navigation to each assistant's own card.
 */
export const SETTINGS_LEGACY_ROUTES = {
  account: 'account',
  assistants: 'chat',
  protons: 'billing',
  general: 'general',
  connections: 'connections',
  devices: 'devices',
  privacy: 'privacy',
  help: 'help',
  advanced: 'advanced',
  apps: 'connections',
  assistant: 'advanced',
  cloud: 'devices',
  subscriptions: 'connections'
} as const satisfies Record<MatrixSettingsDestination | 'apps' | 'assistant' | 'cloud' | 'subscriptions', SettingsSectionId>

const SECTIONS: readonly string[] = [...SETTINGS_APP_SECTIONS, ...SETTINGS_SCREEN_SECTIONS]

export function isSettingsSection(value: string): value is SettingsSectionId {
  return SECTIONS.includes(value)
}

/** The section a pane id opens. */
export function resolveSettingsSection(pane: MatrixSettingsPane): SettingsSectionId {
  if (pane in SETTINGS_ROW_ROUTES) {
    return SETTINGS_ROW_ROUTES[pane as SettingsRowRoute].section
  }

  if (pane in SETTINGS_LEGACY_ROUTES) {
    return SETTINGS_LEGACY_ROUTES[pane as keyof typeof SETTINGS_LEGACY_ROUTES]
  }

  return isSettingsSection(pane) ? pane : 'general'
}

/** The row a row-precise destination lands on (undefined for a whole section). */
export function settingsRowOf(pane: MatrixSettingsPane): string | undefined {
  return pane in SETTINGS_ROW_ROUTES ? SETTINGS_ROW_ROUTES[pane as SettingsRowRoute].row : undefined
}

/** Which index group draws a section (the breadcrumb's middle word). */
export function settingsGroupOf(section: SettingsSectionId): SettingsIndexGroup {
  return (SETTINGS_SCREEN_SECTIONS as readonly string[]).includes(section) ? 'screens' : 'app'
}

/** What each entrance opens. The avatar (and the app's Settings command) always start on General. */
export const SETTINGS_ENTRANCES = {
  avatar: 'general',
  chatGear: 'chat',
  workGear: 'work',
  teamSpaceGear: 'teamSpace',
  driveGear: 'drive',
  storeGear: 'store'
} as const satisfies Record<string, SettingsSectionId>

/**
 * "No setting lost": every control the old Settings drew, by the marker its component renders, and the section that
 * now draws it. The routing test mounts each section and finds each marker there. Controls that open somewhere else
 * (an assistant's card, Work's native pages, a company's settings) are listed with the link that reaches them.
 */
export const SETTINGS_INVENTORY: readonly { control: string; section: SettingsSectionId }[] = [
  // General: the version and its update (owner amendment), language, open at login.
  { control: 'update', section: 'general' },
  { control: 'language', section: 'general' },
  { control: 'login-startup', section: 'general' },
  // Account: profile, sign out, delete account.
  { control: 'profile', section: 'account' },
  { control: 'sign-out', section: 'account' },
  { control: 'delete-account', section: 'account' },
  // Appearance: system/light/dark and text size.
  { control: 'display', section: 'appearance' },
  // Notifications: delivery and sound, then what reaches you and quiet hours.
  { control: 'notifications', section: 'notifications' },
  { control: 'notification-policy', section: 'notifications' },
  // Connections: plans, home tools, Google, Apple apps on this Mac, video consent, browser import, apps, knowledge sources.
  { control: 'plans', section: 'connections' },
  { control: 'tools', section: 'connections' },
  { control: 'google', section: 'connections' },
  { control: 'apple-mac', section: 'connections' },
  { control: 'video-consent', section: 'connections' },
  { control: 'browser-import', section: 'connections' },
  { control: 'apps', section: 'connections' },
  { control: 'knowledge-sources', section: 'connections' },
  // Devices & Macs: this Mac, Work on this Mac (reachable while Work is off), your Macs (moved from Connections in slice 2),
  // keep awake, macOS permissions (mounted again in slice 2), standing grants.
  { control: 'this-mac', section: 'devices' },
  { control: 'work-on-this-mac', section: 'devices' },
  { control: 'your-macs', section: 'devices' },
  { control: 'mac-priority', section: 'devices' },
  { control: 'keep-awake', section: 'devices' },
  { control: 'mac-permissions', section: 'devices' },
  { control: 'cloud-device', section: 'devices' },
  // Privacy & security.
  { control: 'signed-in-devices', section: 'privacy' },
  { control: 'people-discovery', section: 'privacy' },
  { control: 'invite-privacy', section: 'privacy' },
  { control: 'chats-stored', section: 'privacy' },
  { control: 'memory', section: 'privacy' },
  { control: 'activity', section: 'privacy' },
  { control: 'ignored-people', section: 'privacy' },
  { control: 'recovery-key', section: 'privacy' },
  // Diagnostic consent is a privacy choice, separate from the installed build (slice 2; it was under Help).
  { control: 'reporting', section: 'privacy' },
  // Billing & Protons: the personal wallet and its history.
  { control: 'wallet', section: 'billing' },
  // Help: feedback, contact, legal.
  { control: 'feedback', section: 'help' },
  { control: 'contact', section: 'help' },
  { control: 'legal', section: 'help' },
  // Advanced: repair, technical identity, developer pages.
  { control: 'repair', section: 'advanced' },
  { control: 'domain-identity', section: 'advanced' },
  // Screens.
  { control: 'muted-chats', section: 'chat' },
  { control: 'assistants', section: 'chat' },
  { control: 'work-native', section: 'work' },
  { control: 'company-settings', section: 'teamSpace' },
  { control: 'drive-view', section: 'drive' },
  { control: 'drive-group', section: 'drive' },
  { control: 'drive-google', section: 'drive' },
  { control: 'store-purchased', section: 'store' },
  { control: 'store-billing', section: 'store' }
]

/**
 * Work's native Settings pages the Work section links to. T3 owns every one; Atum only names the page. The same list main
 * accepts (`WORK_SETTINGS_PAGES`), so a row and the name it needs ship together.
 */
export const SETTINGS_WORK_LINKS = WORK_SETTINGS_PAGES

/**
 * The old labels people may still type (plan, "Discovery"): the command palette finds the section that holds them now. A
 * label opens its section directly; nothing else is searched or changed.
 */
export const SETTINGS_SEARCH_ALIASES: Partial<Record<SettingsSectionId, { pane: MatrixSettingsPane; keywords: readonly string[] }>> = {
  general: { pane: 'versions', keywords: ['About', 'Version', 'Versions', 'Updates', 'Language'] },
  appearance: { pane: 'appearance', keywords: ['Theme', 'Dark mode', 'Light mode', 'Text size'] },
  notifications: { pane: 'notifications', keywords: ['Quiet hours', 'Sound', 'Alerts', 'Message previews'] },
  connections: { pane: 'aiPlans', keywords: ['Subscriptions', 'AI plans', 'Providers', 'Models', 'Plans', 'Google', 'Apps'] },
  devices: { pane: 'yourMacs', keywords: ['Your Macs', 'Link a Mac', 'Mac priority', 'Failover', 'Device', 'This Mac', 'Mac permissions', 'Keep awake'] },
  privacy: { pane: 'privacy', keywords: ['Recovery key', 'Reporting', 'Blocked people', 'Location', 'Invite privacy', 'Who can invite me', 'Invites'] },
  billing: { pane: 'billing', keywords: ['Protons', 'Wallet', 'Top up', 'Billing'] },
  chat: { pane: 'chat', keywords: ['Muted chats', 'Archived chats', 'Assistants'] },
  // Slice 3: the screen sections by what they hold, and Discover by its old name.
  teamSpace: { pane: 'teamSpace', keywords: ['Company settings', 'Company', 'Team'] },
  drive: { pane: 'drive', keywords: ['Drive view', 'Group by', 'Google Drive'] },
  store: { pane: 'store', keywords: ['Store', 'Purchased items', 'Purchases'] }
}
