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

`unreadCount`, `a11yChatsUnread` and `a11yNamedUnread` say the same for one and many in every locale, so the export
gives them no plural variations (only its usual `count=0` / `count=1` exact keys, which say the same). The desktop
test renders `unreadCount` at 0, 1 and 2 in every locale.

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

Filled in by the dist branch `chore/mobile-export-wave5a` (see that branch's version of this doc).

## Checks (this branch)

| Check | Result |
|---|---|
| `npx vitest run apps/desktop/shared/matrix-phone-widget-copy.test.ts apps/desktop/shared/matrix-phone-capture-copy.test.ts` | see the dist branch's version of this doc |
