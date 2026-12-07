# First-run orientation (2026-11-30)

> **Retired 2026-12-08 (REQ-NEW-USER-FLOW-LEAN-01 NF-1, owner decision B1-A).** The four cards,
> their auto-open gate and Help › How Atum works have been deleted. A new account now lands straight
> in its live first chat, where the assistant's welcome and the starter chips do the orienting. See
> `docs/new-user-flow-nf1-cut-gates-1208.md`. The rest of this page is history.

Owner decision 2026-11-30: build the orientation mockup as shown, with the Store rail item and card 3
named **Discover** (vi **Khám phá**). Owner correction the same day: the Discover card shows the
specialists' real app faces (Moon's navy and orange crescent) and what each one actually does.

## What it is

Four cards over the new account's first chat, right after sign-in: **Your assistants**, **Work**,
**Discover**, **Leave your Mac on**. One small picture and one line each, progress dots, Next (Start
chatting on the last card), Skip, and ← → Enter Esc. The Atum mark and name sit above every card; on
the way out the mark flies into the assistant's avatar in the chat (a plain fade under reduced motion).

- `apps/desktop/src/app/atum/orientation-cards.tsx`: the player.
- `apps/desktop/src/app/atum/orientation-vignettes.tsx`: the four pictures, drawn from Kit tokens and the
  rail's own icons (no screenshots). People and assistants are circles, apps are squircles in
  `.ak-appicon-frame`, and the atom appears only where an assistant is at work.
- `apps/desktop/src/matrix/orientation-gate.tsx`: when it shows. Mounted in the Matrix window after the
  launch screen, per signed-in account.
- `apps/desktop/src/styles.css`: `.atum-orient*` (replaces the unused `.atum-welcome*` storyboard CSS and
  its shell-entrance delays). Light and dark through `--ak-*` tokens.
- Copy: `atum.orientation` in `src/i18n/{types,en,vi,ja,zh,zh-hant}.ts`. The `atum` namespace must be
  translated in every locale (vi-coverage test), so ja/zh/zh-hant carry it too. "Work" joins the approved
  code-switch terms (it is the product name in every locale).
- Discover card faces: `public/specialists/moon-app-icon.png` (the canonical Moon art, 192 px), and the
  existing Andy, Taylor and Ben files. Subtitles: Astrology readings, Emotional wellbeing, Investment
  research, Career guidance (vi: Luận giải chiêm tinh, Đồng hành cảm xúc, Nghiên cứu đầu tư, Định hướng
  nghề nghiệp).

## When it shows

- Once per install (the existing `hermes.desktop.atum.welcomeSeen` flag, set as it opens), for an account
  whose first run is open: `firstRunWelcome === 'open'` and `firstRunOpen`. Main writes `open` once, for
  an account it found to be new.
- Never on a Mac joining an existing account: that account's record reads `done`, and the decision is
  latched for the window, so a later change does not pop the cards over a conversation.
- It never waits. The first chat is mounted underneath, so the assistant's greeting request
  (`FirstRunGreetingSender`) already goes out as the launch hands over, which is at sign-in. No
  controller change was needed for "start the greeting at sign-in". Start chatting just reveals the
  chat, with the typing bubble if the greeting is still being written. The quiet line under the cards
  says "Your assistant is writing its hello…", then "Your assistant said hello."
- Help › **How Atum works** (vi **Cách dùng Atum**) replays it: one main→renderer IPC,
  `matrix-orientation:replay` (`shared/matrix-orientation.ts`, `window.atumMatrix.orientation.onReplay`).

## Discover rename

The rail and the Discover page title already read Discover / Khám phá. The remaining visible names of
that surface were renamed in `src/matrix/store/store-copy.ts` (all five locales): the featured shelf
label (vi Cửa hàng → Khám phá), search, loading, stale, unavailable, the no-answer purchase line and
Back to Discover. Not renamed: the Pet Store (Cửa hàng thú cưng), the company board's marketplace, and
the phone's copy (`src/matrix/mobile-copy.ts`, consumed by atum-mobile through pinned exports).

## Verification

`orientation-cards.test.tsx` and `orientation-gate.test.tsx` (behaviour: next/skip/keys, seen-once, second
Mac, replay, greeting-not-ready), plus the app-menu, i18n, design-contract and store suites.
