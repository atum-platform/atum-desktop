import type { ComponentType, SVGProps } from 'react'

import { BrandMark } from '@/components/brand-mark'
import { AtumAtom } from '@/components/brand/atum-atom'
import type { Translations } from '@/i18n/types'
import { Briefcase, Compass, Folder, Laptop, MessageCircle } from '@/lib/icons'
import { cn } from '@/lib/utils'

/**
 * The orientation's four small pictures (orientation-cards.tsx). They are drawn from Kit tokens and
 * the rail's own icons, never screenshots, so they follow the theme and the language. People and
 * assistants are circles, apps are squircles in the Kit's app-icon frame, and the atom appears only
 * where an assistant is at work.
 */

type VignetteCopy = Translations['atum']['orientation']['vignette']
type RailId = 'chats' | 'work' | 'drive' | 'discover' | 'team'
type Icon = ComponentType<SVGProps<SVGSVGElement> & { className?: string }>

const asset = (path: string) => `${import.meta.env.BASE_URL}${path}`

/** The rail as it really is: Chats, Work, Drive, Discover, then Team space below the divider. */
const RAIL: readonly { id: RailId; Icon: Icon }[] = [
  { id: 'chats', Icon: MessageCircle as Icon },
  { id: 'work', Icon: Laptop as Icon },
  { id: 'drive', Icon: Folder as Icon },
  { id: 'discover', Icon: Compass as Icon },
  { id: 'team', Icon: Briefcase as Icon }
]

/** Atum's own specialists as Discover shows them: their real app faces, in the Kit's squircle. */
export const ORIENTATION_APPS = [
  { name: 'Moon', icon: 'specialists/moon-app-icon.png', role: 'moon' },
  { name: 'Andy', icon: 'specialists/andy-avatar.svg', role: 'andy' },
  { name: 'Taylor', icon: 'specialists/taylor-avatar.svg', role: 'taylor' },
  { name: 'Ben', icon: 'specialists/ben-avatar.png', role: 'ben' }
] as const

function Rail({ current }: { current: RailId }) {
  return (
    <div aria-hidden className="atum-orient-rail">
      {RAIL.map(({ id, Icon }) => (
        <span className="contents" key={id}>
          {id === 'team' && <span className="atum-orient-rail-divider" />}
          <span className="atum-orient-rail-item" data-current={id === current || undefined}>
            <Icon className={cn('size-4', id === current && 'fill-current')} />
          </span>
        </span>
      ))}
    </div>
  )
}

function Frame({ children, current }: { children: React.ReactNode; current: RailId }) {
  return (
    <div className="atum-orient-vig">
      <Rail current={current} />
      <div className="atum-orient-vig-body">{children}</div>
    </div>
  )
}

function Monogram({ letter }: { letter: string }) {
  return <span className="ak-avatar atum-orient-avatar">{letter}</span>
}

function AtumAvatar() {
  return <BrandMark className="atum-orient-avatar rounded-full" inset />
}

function ChatsVignette({ copy }: { copy: VignetteCopy }) {
  return (
    <Frame current="chats">
      <div className="atum-orient-panel atum-orient-list">
        <div className="atum-orient-row" data-selected>
          <AtumAvatar />
          <span className="atum-orient-row-text">
            <b>Atum</b>
            <small>{copy.chatBooked}</small>
          </span>
        </div>
        <div className="atum-orient-row">
          <Monogram letter="L" />
          <span className="atum-orient-row-text">
            <b>Linh</b>
            <small>{copy.chatThanks}</small>
          </span>
        </div>
        <div className="atum-orient-row">
          <Monogram letter="K" />
          <span className="atum-orient-row-text">
            <b>Khoa</b>
            <small>{copy.chatPhotos}</small>
          </span>
        </div>
      </div>
      <div className="atum-orient-main atum-orient-chat">
        <span className="atum-orient-bubble" data-own>
          {copy.chatAsk}
        </span>
        <span className="atum-orient-bubble atum-orient-bubble-late">{copy.chatDone}</span>
      </div>
    </Frame>
  )
}

function WorkVignette({ copy }: { copy: VignetteCopy }) {
  return (
    <Frame current="work">
      <div className="atum-orient-main atum-orient-doc">
        <b>{copy.workDoc}</b>
        <i style={{ width: '92%' }} />
        <i style={{ width: '84%' }} />
        <i style={{ width: '88%' }} />
        <i className="atum-orient-doc-writing" />
        <i style={{ width: '60%' }} />
      </div>
      <div className="atum-orient-panel atum-orient-steps">
        <span className="atum-orient-working">
          <AtumAtom className="size-4" />
          <b>{copy.workWorking}</b>
        </span>
        <span data-done>{copy.workRead}</span>
        <span data-done>{copy.workDrafted}</span>
        <span>{copy.workCheck}</span>
      </div>
    </Frame>
  )
}

function DiscoverVignette({ copy }: { copy: VignetteCopy }) {
  return (
    <Frame current="discover">
      <div className="atum-orient-main atum-orient-shelf">
        <div className="atum-orient-chips">
          <span data-selected>{copy.discoverApps}</span>
          <span>{copy.discoverSkills}</span>
          <span>{copy.discoverAssistants}</span>
        </div>
        <div className="atum-orient-apps">
          {ORIENTATION_APPS.map(app => (
            <div className="atum-orient-app" data-orientation-app={app.name} key={app.name}>
              <span className="ak-appicon-frame">
                <img alt={app.name} className="ak-appicon ak-appicon--lg object-cover" src={asset(app.icon)} />
              </span>
              <b>{app.name}</b>
              <small>{copy[app.role]}</small>
              <span className="atum-orient-get">{copy.get}</span>
            </div>
          ))}
        </div>
      </div>
    </Frame>
  )
}

function MacVignette({ copy }: { copy: VignetteCopy }) {
  return (
    <div className="atum-orient-vig atum-orient-mac">
      <span className="atum-orient-clock">{copy.macClock}</span>
      <span className="atum-orient-status">
        <span className="atum-orient-chip">{copy.macPlugged}</span>
        <span className="atum-orient-chip">
          <i className="atum-orient-ok" />
          {copy.macAwake}
        </span>
      </span>
      <div aria-hidden className="atum-orient-laptop">
        <div className="atum-orient-screen">
          <span className="atum-orient-screen-rail" />
          <span className="atum-orient-screen-main">
            <AtumAtom className="size-5" />
            <small>{copy.macTask}</small>
          </span>
        </div>
        <span className="atum-orient-base" />
        <svg className="atum-orient-cable" fill="none" viewBox="0 0 40 20">
          <path d="M0 4 C 16 4, 16 16, 40 16" />
        </svg>
      </div>
    </div>
  )
}

export const ORIENTATION_CARDS = ['assistants', 'work', 'discover', 'mac'] as const
export type OrientationCardId = (typeof ORIENTATION_CARDS)[number]

const VIGNETTES: Record<OrientationCardId, ComponentType<{ copy: VignetteCopy }>> = {
  assistants: ChatsVignette,
  work: WorkVignette,
  discover: DiscoverVignette,
  mac: MacVignette
}

export function OrientationVignette({ card, copy }: { card: OrientationCardId; copy: VignetteCopy }) {
  const Vignette = VIGNETTES[card]

  return <Vignette copy={copy} />
}
