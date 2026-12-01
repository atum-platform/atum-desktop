# Phone export, wave 5a: iPhone widgets and Action button voice capture (1.0.1)

The iPhone's 1.0.1 release adds two widgets (Chats, Chat), the Ask Atum control and Action button voice capture
(record up to 10 minutes; Atum routes the transcript to the Brain Inbox, to Drive or to one assistant). Desktop has
none of these surfaces, so their words live in two **phone-only** copy modules, siblings of
`apps/desktop/shared/matrix-phone-trust-copy.ts`. The plan is private: atum-mobile `docs/plans/widgets.md` §2.9,
`docs/plans/action-button-voice.md` §5 and `docs/plans/widgets-voice-lanes.md` §2 K0 (r3, 1 Dec 2026).

Pipeline (wave 4m's process): this branch adds the desktop source → atum-app producer branch
`chore/mobile-export-wave5a-keys` promotes the keys → desktop branch `chore/mobile-export-wave5a` splices the
generated entries into `packages/mobile-design-exports/dist`. The phone imports that dist later, at the desktop merge
SHA (client assembly, `scripts/import-design-exports <SHA>`). Export `zh` maps to native `zh-Hans` in the phone's
generated tables.

Desktop's rendered UI is unchanged: nothing on desktop imports these modules.

## Sources

| Module | Export keys | Read by |
|---|---|---|
| `apps/desktop/shared/matrix-phone-widget-copy.ts` | `shared.matrix-phone-widget-copy.copy.*` | iPhone widget extension and app (`WidgetLocalizable.xcstrings`) |
| `apps/desktop/shared/matrix-phone-capture-copy.ts` | `shared.matrix-phone-capture-copy.copy.*` | iPhone app, intents and Live Activity (`CaptureLocalizable.xcstrings` for `intent.*`, `control.*`, `la.*`, `notify.*`); the cloud controller copies `notice.*` verbatim (atum-app `packages/cloud-controller/src/capture/notice-copy.ts`) |

**Reused, not duplicated** (widgets §2.9; already exported, the producer test re-pins them):
`desktop.atum.roster.title` (Chats), `src.matrix.roster-create-copy.copies.filterUnread` (Unread),
`desktop.atum.roster.signIn` (Sign in), `desktop.atum.account.signedOut` (Signed out),
`desktop.atum.roster.assistant` (Atum), `desktop.dm.noMessages` (No messages yet).

## Widget words (`shared.matrix-phone-widget-copy.copy.`)

| Key | Args | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|---|
| `chatsDescription` | — | See unread chats and open one with a tap. | Xem các cuộc trò chuyện chưa đọc và mở bằng một chạm. | 未読のチャットを確認して、タップで開けます。 | 查看未读聊天，轻点即可打开。 | 查看未讀聊天，輕點即可開啟。 |
| `chatDisplayName` | — | Chat | Trò chuyện | チャット | 聊天 | 聊天 |
| `chatDescription` | — | Keep one chat or assistant a tap away. | Giữ một cuộc trò chuyện hoặc trợ lý trong tầm một chạm. | よく使うチャットやアシスタントをワンタップで。 | 一键直达常用的聊天或助手。 | 一鍵直達常用的聊天或助理。 |
| `chooseChat` | — | Choose a chat | Chọn cuộc trò chuyện | チャットを選択 | 选择聊天 | 選擇聊天 |
| `allCaughtUp` | — | All caught up | Đã đọc hết | すべて既読 | 已全部读完 | 已全部讀完 |
| `updatedAt` | time (string) | Updated {time} | Cập nhật {time} | {time}に更新 | {time} 更新 | {time} 更新 |
| `unreadCount` | count (number) | {count} unread | {count} chưa đọc | 未読 {count} 件 | {count} 条未读 | {count} 則未讀 |
| `askAtum` | — | Ask Atum | Hỏi Atum | Atumに聞く | 问 Atum | 問 Atum |
| `a11yChatsUnread` | count | Chats, {count} unread | Trò chuyện, {count} chưa đọc | チャット、未読 {count} 件 | 聊天，{count} 条未读 | 聊天，{count} 則未讀 |
| `a11yChatUnread` | — | Chat, unread | Trò chuyện, có tin chưa đọc | チャット、未読あり | 聊天，有未读 | 聊天，有未讀 |
| `a11yNamedUnread` | name, count | {name}, {count} unread | {name}, {count} chưa đọc | {name}、未読 {count} 件 | {name}，{count} 条未读 | {name}，{count} 則未讀 |

`unreadCount`, `a11yChatsUnread` and `a11yNamedUnread` say the same for one and many in every locale, so the source
has no plural branch (plan finding 8). The producer still emits its standard shape for any count formatter: an
English `%#@count@` substitution whose `one` reads "1 unread", plus the `count=0` / `count=1` exact keys. Every value
says the same wording. Desktop's test and the producer's wave 5a test render `unreadCount` at 0, 1 and 2 in every
locale.

## Capture words (`shared.matrix-phone-capture-copy.copy.`)

en and vi are the plan's (§5), with the corrections below; ja, zh and zh-Hant are new and **need Astra's review**.
The full five-locale table is the module itself; the producer test pins every value to it.

Arguments: `agent`, `title`, `month`, `file`, `excerpt` are strings (display names and note titles are never
translated); `count` is a number. `settings.intro` and `rules.agent` take `agent: string | null`.

## Copy decisions (K0, 1 Dec 2026)

1. **The control's name in the setup steps.** The plan's vi `setup.button.body` / `setup.button.other` told the
   reader to pick "Atum › Voice capture", but the Settings app shows the control by its localized name
   (`control.name`, vi "Ghi âm nhanh"). Every locale now names the control as `control.name` says; a test checks it.
2. **English plurals.** `settings.statusConfirm`, `recovered` and `confirm.banner` read correctly at 1 ("1 needs your
   OK", "1 recording recovered…", "1 voice request needs your OK"); the export makes them plural variations.
   `settings.statusWaiting` reads the same at 1 and needs none.
3. **No assistant yet.** `settings.intro` and `rules.agent` take a nullable example name; with none, the sentence
   leaves the name out instead of printing a blank.
4. **New widget key `a11yNamedUnread(name, count)`**: the Home Screen tile label "{name}, {n} unread" that
   widgets §2.6 specifies and §2.9 did not list.
5. **Typography.** Typographic apostrophes and quotes (’ “ ”), as desktop's copy modules use.
6. **Names kept in every locale:** the "Voice capture" chat (one room name across the owner's devices, as the plan's
   vi already has), the Drive folders "Brain › 0. Inbox" and "Voice notes", the spoken filing word "Drive", Jev and
   OpenRouter. The feature and control have localized names: Ghi âm nhanh, クイック録音, 快速录音, 快速錄音.
7. **Status subtitle "Set up"** is a state, not a button: ja 未設定, zh 待设置, zh-Hant 待設定.

No string shows message text, a price, Protons or a rate; no string asks for an OK because the phone was locked
(owner decision O-1). Tests assert all three.

## Open copy questions (for Astra)

- ja/zh/zh-Hant iOS Settings labels in `setup.button.body` ("Controls", "Choose a Control"): written as
  コントロール / コントロールを選択, 控制 / 选择控制, 控制項目 / 選擇控制項目. Check them against iOS 26 in each
  language.
- zh `setup.consent.body` calls Jev "Atum 的路由服务" (router service); zh-Hant the same.

## Export

Branch `chore/mobile-export-wave5a`, stacked on `feat/phone-widget-capture-copy` (from main `1675822c`, which carries
the wave 4 catch-up, manifest `193b3c38…`). Producer inputs: atum-app `chore/mobile-export-wave5a-keys` from
`505701f4880`; the record is `wave5a/README.md` there.

- Catalog **4468 → 4573** (+105 added, 0 refreshed, 0 removed): 17 widget keys and 88 capture keys, counting the
  producer's `=0` / `=1` / `=null` variant keys. `copy-contract.json` gains 105 parameter entries.
- Inventory: two new rows, `apps/desktop/shared/matrix-phone-capture-copy.ts` and `matrix-phone-widget-copy.ts`
  (`copy`).
- Glyphs, copy map, `atum-kit-tokens.json` and every non-copy resource unchanged. 50 manifest members, all hashes
  match.

### For the phone import (client assembly)

- **Manifest SHA-256: `33f6fba3b84ea59ed83fdf9f6168204b59acee0caaaf85b4b3c630a7780ddd70`** (was `193b3c38…`).
  If another wave merges first, re-run the splice on the new main with this unchanged `spec.json`; the value changes
  and this doc records the new one. Never hand-merge the dist files.
- `Localizable.xcstrings`: `cff90a785b4185451631a1b7f9ad9eac9d4c89e14f21e249534d1ab38589dc04`
- `copy-contract.json`: `40b479e44b4d56e4b9c9bf62d8428108e9d60f68549c7f7113c2b641c0798ab2`
- `copy-inventory.json`: `7acfa04ecebadb2e711623fccee65c27ec5257a8ccd98b41cc13274152c602a2`
- `phone-copy-map.json`: `291f16ba278615663348a55f14a1df86b7fde5981807898fa3d4c89b88c31c32` (unchanged)
- `glyphs.json`: `3f97e2f47462e215ffc6573ece5df0ff51c765142c36e7add999e9a6177b0702` (unchanged)
- Rekeys and removals: none. The revision to pin is this branch's **merge commit on main** (full 40 characters):
  `scripts/import-design-exports <SHA>`. Export `zh` → native `zh-Hans` in the generated extension tables.

## Producer run (reproduction)

1. Scratch root: `git archive 1675822c apps/desktop packages/atum-kit packages/model-client package.json
   eslint.config.shared.mjs`, plus the two new modules, plus atum-app `chore/mobile-export-wave5a-keys`'s
   `packages/mobile-design-exports` without `dist`; `node_modules` borrowed by symlink from an installed desktop
   checkout (typescript 6.0.3, esbuild, zod, nanostores, react, vitest 4.1.12; Node 22.23.1); the eleven usual
   throwaway `circle` glyph aliases (this run only; `glyphs.json` in the dist is unchanged).
2. **Reconcile first.** On desktop main alone the producer reproduces the public dist except the six Add contacts
   keys desktop #195 changed (the catch-up's known drift set). The plan named `wave4/splice4.mjs`, which allows no
   drift and so cannot run; this wave uses the catch-up's drift-aware splice (`wave5a/splice.mjs`, header changed
   only) and keeps that drift as it is.
3. `node scripts/export.mjs` 0, `--check` 0, `node --test --test-concurrency=1 test/*.test.mjs` (counts below).
4. `node wave5a/splice.mjs <root> <dist> wave5a/spec.json` printed
   `{"added":105,"refreshed":0,"removed":0,"resources":0,"strings":4573,"members":50}`; a trial into a copy was
   byte-identical (`diff -r`).

## Checks

| Check | Where | Result |
|---|---|---|
| `vitest run --project electron` on `shared/matrix-phone-widget-copy.test.ts`, `matrix-phone-capture-copy.test.ts`, `matrix-phone-trust-copy.test.ts` | this worktree | 3 files, 9 tests passed |
| `tsc --noEmit --strict` on the two modules and their tests | this worktree | 0 |
| `node scripts/export.mjs` / `--check` | producer scratch root | 0 / 0 |
| producer `node --test --test-concurrency=1 test/*.test.mjs` | producer scratch root | 0, 64/64 (63 plus the wave 5a test) |
| splice trial, `diff -r` | scratch | byte-identical |
| manifest hashes (50 members) | this dist | all match |
| phone importer `validate()` (atum-mobile-client `scripts/import-design-exports`) on the archived dist | scratch | 0, 51 files accepted |
| desktop `npm run typecheck`, `npm run lint`, full Vitest; `public_guard.py` | — | **not run here** (no install on this host; the volume is swap-bound). Run on the PR. |

The brand-copy scan (`src/i18n/brand-copy.test.ts`) reads a hand-kept module list; like
`matrix-phone-trust-copy`, the two phone-only modules aren't on it. Neither contains a retired product name.
