# Rail account menu polish

REQ-RAIL-AVATAR-POPOVER-POLISH-01. Owner, 2026-12-07 13:36 ICT: the popover from
the side rail's avatar "looks kind of ugly and off … should be consistent with the
rest of the app design".

Surface: `MatrixRailAccount` in `apps/desktop/src/matrix/rail-account.tsx`. It is
the Radix dropdown at the rail's foot, holding the identity, Set status, Settings,
Use on phone, Protons and Top up, Send feedback, and Sign out.

## What was wrong

Every Radix menu in the shell wears the T3 overlay recipe in `styles.css`
("T3 overlays", vendored from T3 Code v0.1.11, MIT). The account menu still
carried an older private styling layer. The T3 rules are unlayered and more
specific, so they overrode part of that layer. The result was a half-and-half
menu. Computed values from the Matrix playground, light theme, before the fix:

| Part | Before | Other menus |
| --- | --- | --- |
| Menu radius / padding | 8px (its `rounded-xl` lost) / 6px | 8px / 4px |
| Rows | 32px tall, 10px inset (`px-2.5 py-1.5`) | 28px, 8px |
| Name in the header | 13px / 600, *smaller* than the 14px rows | n/a |
| Header face | 36px circle, 14px initials | Kit `ak-avatar`, 28px / 12px |
| Top up pill | 14px / 600, 28px tall, 4px radius: a grey block | n/a |
| Hovered row | Fill **plus** a 3px focus ring | (same ring in every menu) |

- The private glass rule `.atum-account-menu` (radius 0.875rem, glass-strong,
  sheet shadow) never won against the T3 rule. It was dead code.
- `.atum-account-topup` was less specific than the T3 row rule. The pill's
  radius, height, size and highlight were all replaced.
- Hover ring: Radix focuses the hovered row and makes it the tab stop
  (`tabindex=0`). In Chromium that row matches `:focus-visible`, so the shell's
  keyboard-focus rule drew its 3px ring around the row's highlight fill. This
  happened in every shell menu. T3's own rows are `outline-none`.

## What changed

- `rail-account.tsx`: the menu keeps only its width (`w-64`, or `w-80` with the
  attention list) and drops `atum-account-menu rounded-xl p-1.5`. The rows drop
  the private `ITEM` class and use the stock `DropdownMenuItem`, as CompanyMenu
  does. The identity header uses the Kit's 28px avatar circle, the name at the
  rows' 14px / medium, and the handle at 12px in the T3 muted colour, on the
  rows' 8px inset (`data-matrix-account-identity`). The separators use the
  default margin.
- `styles.css`: deleted `.atum-account-menu`. The top-up pill rule moved after
  the T3 row rule and is scoped `body:has(.atum-shell) …` so it wins: 12px /
  500, 22px tall, fully round, `--app-theme-secondary`, inked
  (`--app-theme-accent`) when highlighted. Shell menu rows (dropdown and context
  items, sub-triggers, checkbox and radio items) now set `outline: none` on
  `:focus-visible`. The highlight fill, which Radix also sets on keyboard focus,
  is the focus cue, as in T3 and in macOS menus.

Every action, role, aria label, `data-matrix-*` hook and string is unchanged.

## Verification

- `npm --prefix apps/desktop run typecheck`: pass.
- eslint on the changed TS files: clean.
- vitest: `account-slots` and `design-contract` pass (739 tests), including a
  new geometry test and new CSS contract checks. The wider rail and menu set
  (61 files, 2058 tests) passes, as do `styles.focus` and `components/ui`
  (71 tests).
- Playwright against the Vite playground (`scenario=chat`), light and dark:
  computed values after the fix are menu 8px / 4px, rows 28px / 14px / 8px
  inset, name 14px / 500, face 28px, pill 22px / 12px / round. A hovered or
  keyboard-focused row shows the fill and no outline.

State: BUILT-NOT-LIVE. It ships with the next desktop release after merge.
