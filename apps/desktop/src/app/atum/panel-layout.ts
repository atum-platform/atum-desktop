/**
 * The standard panel layout's right card (REQ-UNIFIED-PANEL-LAYOUT-01; styles.css, "Standard panel layout").
 *
 * Chats is the reference: a left card, the main card and, when open, a separate right card 8 px from the main
 * card. A right panel drawn inside a screen's main column (Drive's folder info, Discover's purchases, Team
 * space's overview, thread, pins, search, members, task, wallet and brief) spreads `ATUM_RIGHT_CARD` on its
 * root and leaves width, edge, radius and ground to the stylesheet. The main card then stops one card width
 * plus the gap short of the window, so the frame shows between the two cards.
 */
export const ATUM_RIGHT_CARD = { 'data-atum-right-card': '' } as const

/**
 * A container that lays a right card over its content (absolute), and so must give up the card's width while
 * one is its direct child. Without it the content would run under the gap between the cards.
 */
export const ATUM_RIGHT_HOST = { 'data-atum-right-host': '' } as const

/** Padding for a container that holds an open right card over its content and pads itself. */
export const ATUM_RIGHT_CARD_RESERVE = 'pe-(--atum-right-reserve-w)'

/** The same reserve for an absolutely placed layer beside an open right card (the composer dock, a drop frame). */
export const ATUM_RIGHT_CARD_RESERVE_END = 'end-(--atum-right-reserve-w)'
