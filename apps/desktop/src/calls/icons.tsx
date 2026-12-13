import type { SVGProps } from 'react'

/**
 * The call glyphs Atum Kit's Phosphor set does not carry yet (handset, video camera, screen share),
 * drawn to sit beside Phosphor Light: 24-unit box, 1.5 stroke, round joins, `currentColor`.
 * Microphone, camera, lock and the rest come from `@/lib/icons`.
 */
type CallIconProps = SVGProps<SVGSVGElement>

function Glyph({ children, ...props }: CallIconProps) {
  return (
    <svg
      aria-hidden
      fill="none"
      focusable="false"
      height="1em"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.5}
      viewBox="0 0 24 24"
      width="1em"
      {...props}
    >
      {children}
    </svg>
  )
}

const HANDSET =
  'M8.9 4.6 7.5 3.2a1.6 1.6 0 0 0-2.3 0L3.9 4.5c-.9.9-1.1 2.3-.5 3.4a26 26 0 0 0 12.7 12.7c1.1.6 2.5.4 3.4-.5l1.3-1.3a1.6 1.6 0 0 0 0-2.3l-1.4-1.4a1.6 1.6 0 0 0-2.3 0l-.9.9a12.6 12.6 0 0 1-6.3-6.3l.9-.9a1.6 1.6 0 0 0 .1-2.2Z'

export function PhoneIcon(props: CallIconProps) {
  return (
    <Glyph {...props}>
      <path d={HANDSET} />
    </Glyph>
  )
}

/** The handset turned down: end a call, decline a ring. */
export function PhoneDownIcon(props: CallIconProps) {
  return (
    <Glyph {...props}>
      <path d="M3.2 14.6a1.6 1.6 0 0 1-.4-1.7c.3-.8.9-1.5 1.7-1.9a16 16 0 0 1 14.9 0c.8.4 1.4 1.1 1.7 1.9a1.6 1.6 0 0 1-.4 1.7l-1.2 1.2a1.6 1.6 0 0 1-2 .2l-1.7-1.1a1.6 1.6 0 0 1-.7-1.3v-1.3a12 12 0 0 0-6.2 0v1.3c0 .5-.3 1-.7 1.3l-1.7 1.1a1.6 1.6 0 0 1-2-.2Z" />
    </Glyph>
  )
}

export function VideoIcon(props: CallIconProps) {
  return (
    <Glyph {...props}>
      <rect height="12" rx="2.5" width="13" x="2.5" y="6" />
      <path d="m15.5 10.2 4.6-2.7c.6-.3 1.4.1 1.4.8v7.4c0 .7-.8 1.1-1.4.8l-4.6-2.7" />
    </Glyph>
  )
}

export function VideoOffIcon(props: CallIconProps) {
  return (
    <Glyph {...props}>
      <path d="M15.5 13.5V8.5A2.5 2.5 0 0 0 13 6H8.2M4.3 6.3A2.5 2.5 0 0 0 2.5 8.5v7A2.5 2.5 0 0 0 5 18h8a2.5 2.5 0 0 0 1.8-.8" />
      <path d="m15.5 10.2 4.6-2.7c.6-.3 1.4.1 1.4.8v7.4c0 .7-.8 1.1-1.4.8l-4.6-2.7" />
      <path d="m3 3 18 18" />
    </Glyph>
  )
}

export function ScreenShareIcon(props: CallIconProps) {
  return (
    <Glyph {...props}>
      <rect height="13" rx="2" width="19" x="2.5" y="4" />
      <path d="M8.5 20.5h7M12 14.5v-6m-2.5 2.5L12 8.5l2.5 2.5" />
    </Glyph>
  )
}
