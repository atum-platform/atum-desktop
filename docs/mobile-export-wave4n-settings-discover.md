# Phone export, wave 4n: Settings, Discover and Connections (#190)

Desktop #190 (`222288e6`, train 1129b) changes what the phone has to say. Store is now Discover. Settings
becomes one window with App and Screens groups (slices 1 and 2). Your Macs moves to Devices & Macs. The
roster's search scope moves into the filter menu. An assistant can show that it works on several Macs. The
train itself changed nothing under `packages/mobile-design-exports`. This wave gives the phone those words, from
desktop's own locale tables. The scope comes from the parity report `parity-190-20261129.md`, section "Desktop
export wave" (lane W4-C14).

Branch `feat/mobile-export-wave4n-settings-discover`, from `9255eb67`. That commit is wave 4m's branch
(`feat/mobile-export-wave4m-agent-screen`, desktop PR #192) with main `222288e6` merged in, so this wave is
**stacked on 4m**. Producer inputs are on atum-app `chore/mobile-export-wave4n-keys`, which starts from wave 4m's
`46193b5c4e`. The record is in `wave4n/README.md` there.

**Waves 4l, 4m and 4n touch the same four generated files**: `Localizable.xcstrings`, `copy-contract.json`,
`copy-inventory.json` and `manifest.json`. Their keys are disjoint. Whichever wave merges later re-runs its splice
on the new main with its own unchanged `spec.json`. It doesn't hand-merge those files. Its manifest SHA-256 then
changes, and its doc records the new value. If 4m merges first, this branch already contains it. If 4l merges
before 4n, re-run 4n's splice on that main. This doc leaves `docs/ports/mobile-export-wave4-copy.md` alone.

## What changes outside `dist`

Three phone-only tables change. Desktop never renders them, and the export reads them.

| File | Change | Why |
|---|---|---|
| `apps/desktop/src/matrix/mobile-device-copy.ts` | `uiStore`, `storeTitle`: Discover, Khám phá, 見つける, 发现, 探索 | The phone's tab, Store page title and Settings row read `uiStore`. Desktop's i18n says Discover since 2ca2b07d. |
| `apps/desktop/src/matrix/mobile-device-copy.trace.json` | `effectiveSource` en/vi for those two, plus a `copyDispositions` note | The producer test requires the trace to match the table. `approvedSource` keeps the Gate 1 wording. |
| `apps/desktop/src/matrix/mobile-copy.ts` | `mobileScreensCopy.store.title` follows store-copy `title`. New `mobileScreensCopy.search` block. | `store.title` is documented as a verbatim copy of `store/store-copy.ts`. The search scope words live in `roster-message-results.tsx`, which the export can't read, so they're copied exactly with the source named. That's the README's rule for unreadable tables. |

Desktop's Settings UI TypeScript is untouched, including `settings-index-copy.ts`.

## Keys by group

Every key is in en, vi, ja, zh and zh-Hant, taken from desktop's tables. None falls back to English. The phone
reads `Localizable.xcstrings`, with Vietnamese as the development language.

### Discover: 3 added, 7 refreshed

| Key | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|
| `desktop.matrixShell.discover` (added) | Discover | Khám phá | 見つける | 发现 | 探索 |
| `desktop.matrixShell.discoverUnavailable` (added) | Discover isn’t available right now | Khám phá hiện chưa mở được | 「見つける」は現在利用できません | “发现”暂时不可用 | 「探索」目前無法使用 |
| `src.matrix.workplace-copy.workplaceCopy.store` (added, Workplace entry) | Discover | Khám phá | 見つける | 发现 | 探索 |
| `src.matrix.mobile-device-copy.mobileDeviceCopy.uiStore` (refreshed) | Discover | Khám phá | 見つける | 发现 | 探索 |
| `src.matrix.mobile-device-copy.mobileDeviceCopy.storeTitle` (refreshed) | Discover | Khám phá | 見つける | 发现 | 探索 |
| `src.matrix.mobile-copy.mobileScreensCopy.store.title` (refreshed) | Discover | Khám phá | 見つける | 发现 | 探索 |
| `desktop.atum.discover.title` (refreshed) | Discover | Khám phá | 見つける | 发现 | 探索 |
| `desktop.atum.nav.discover` (refreshed) | Discover | Khám phá | 見つける | 发现 | 探索 |
| `src.matrix.workbench-copy.copy.seeAll` (refreshed) | Discover | Khám phá | 見つける | 发现 | 探索 |
| `desktop.atum.discover.shelvesAria` (refreshed, en only) | Discover shelves | Các gian hàng | ストアの棚 | 商店货架 | 商店貨架 |

StoreKit, App Store, purchase and Protons wording is unchanged. `uiPurchased` and `storePurchasedTitle` stay as
they are. The four `desktop.*`/workbench refreshes are forced: the splice's staleness guard requires every public
key to say what desktop says.

### Settings: 16 added (`src.matrix.settings-index-copy.copies.*`)

| Leaf | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|
| `groups.screens` | Screens | Màn hình | 画面 | 页面 | 頁面 |
| `sections.devices` | Devices & Macs | Thiết bị & Mac | デバイスと Mac | 设备与 Mac | 裝置與 Mac |
| `sections.billing` | Billing & Protons | Thanh toán & Proton | 支払いと Proton | 账单与 Proton | 帳單與 Proton |
| `sections.teamSpace` | Team Space | Không gian nhóm | チームスペース | 团队空间 | 團隊空間 |
| `sections.chat` | Chat | Trò chuyện | チャット | 聊天 | 聊天 |
| `sections.work` | Work | Work | Work | Work | Work |
| `appLanguage` | App language | Ngôn ngữ ứng dụng | アプリの言語 | 应用语言 | 應用程式語言 |
| `mutedChats` | Muted chats | Cuộc trò chuyện đã tắt tiếng | ミュート中のチャット | 已静音的聊天 | 已靜音的聊天 |
| `noMutedChats` | No muted chats | Không có cuộc trò chuyện nào bị tắt tiếng | ミュート中のチャットはありません | 没有已静音的聊天 | 沒有已靜音的聊天 |
| `notificationPreferences` | Notification preferences | Tùy chọn thông báo | 通知の設定 | 通知偏好 | 通知偏好 |
| `noTeamSpace` | No team space yet | Chưa có không gian nhóm | チームスペースはまだありません | 还没有团队空间 | 還沒有團隊空間 |
| `openTeamSpace` | Open Team Space | Mở Không gian nhóm | チームスペースを開く | 打开团队空间 | 開啟團隊空間 |
| `purchased` | Purchased items | Mục đã mua | 購入済み | 已购项目 | 已購項目 |
| `reporting` | Reporting | Báo cáo | レポート | 报告 | 報告 |
| `manageInSettings` | Manage in Settings | Quản lý trong Cài đặt | 設定で管理 | 在设置中管理 | 在設定中管理 |
| `companySections.workspace` | Workspace | Không gian làm việc | ワークスペース | 工作区 | 工作區 |

**Reused, not duplicated.** Each of these existing public keys says exactly what `settings-index-copy` says in
all five locales.

| Settings word | Reused key |
|---|---|
| Settings | `desktop.atum.settings.title` |
| App (group) | `desktop.atum.appView.title` |
| General, Account, Appearance, Notifications | `desktop.atum.settings.{general,account,appearance,notifications}` |
| Connections, Privacy & security, Help, Advanced | `shared.matrix-settings-revamp-copy.copies.destinations.{connections,privacy,help,advanced}` |
| Drive | `src.matrix.drive-copy.matrixDriveCopy.title` |
| Language | `desktop.atum.account.language` |
| Assistants | `desktop.atum.roster.assistants` |
| Company settings | `shared.matrix-team-space-copy.copy.companySettings` |
| People, AI, Billing (company tabs) | `src.matrix.team-space.revamp-copy.copy.{people,ai,billing}` |
| Share usage data | `shared.matrix-settings-revamp-copy.phoneSettingsCopy.shareUsageData` |
| Finish in your browser | `src.app.connections.first-run-copy.FIRST_RUN_CONNECTIONS_COPY.finishInBrowser` |

Some section words get their own key instead of reuse. `teamSpace` is capitalized "Team Space" in Settings,
where the public key says "Team space". `companySections.workspace` is vi "Không gian làm việc", where the
public key says "Không gian". `chat` and `work` would otherwise borrow a back-button label and a board tab. The
Discover section uses the Discover keys above, not `sections.store` (see the follow-ups).

**Held back.** These are Mac-only and have no phone destination: `onThisMac`, `permissions`, `macPermissions`,
`workOff`, `workOffHelp`, `workAbsent`, `moreWork`, `moreWorkHelp`, `workPreferences` and `workPages.*`.

### Connections and Your Macs: 43 added (`shared.matrix-knowledge-sources-copy.matrixKnowledgeSourcesCopy.*`)

Desktop titles Connections' third block with this table's `title`, "What Atum can read". No visible "Knowledge
sources" label exists. Devices & Macs › Your Macs uses `macs.*` (`mac-reach-rows.tsx`). Only account-level rows
and rows about another Mac are exported.

- **Section** (7): `title` (What Atum can read), `sectionHelp`, `unavailable`, `retry`, `readFailed`, `failed`,
  `serviceUpdateRequired`.
- **Source status** (9): `status.notConnected`, `needsMac`, `unavailable`, `macsOffline`, `heldOff`, and four
  that take the Mac's name (`%1$@`): `macOffline`, `updateMac`, `needsFullDiskOn`, `heldOffTip`.
- **Your Macs** (13): `macs.title` (Your Macs), `tip`, `ready`, `needsPermission`, `needsFullDisk(%1$@ sources)`,
  `allowThere`, `offline`, `lastSeen(%1$@ relative time)`, `older`, `updateThere`, `notConnected`,
  `notConnectedWord`, `tryAgain`.
- **Sources** (14): `names.*` and `descriptions.*` for google, folders, messages, browser, location, teamSpaces and
  unknown.

The test pins all 43 in five locales. `copy-contract.json` gives the six formatters one non-null string argument
each. Held back, because each describes this Mac: `sectionTip`, `macs.thisMac`, `status.needsPermission` ("in
System Settings"), `status.needsFullDiskHere`, `status.thisMacDisconnected`, `details.*`, `notice.*` and
`folderAccess.*`.

### Search scope and place: 5 added

| Key | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|
| `src.matrix.mobile-copy.mobileScreensCopy.search.searchIn` | Search in | Tìm trong | 検索対象 | 搜索范围 | 搜尋範圍 |
| `src.matrix.mobile-copy.mobileScreensCopy.search.plain` | Plain chats | Trò chuyện thường | 通常のチャット | 普通聊天 | 一般聊天 |
| `src.matrix.mobile-copy.mobileScreensCopy.search.device` | Private · This device | Riêng tư · Thiết bị này | プライベート · この端末 | 私密 · 此设备 | 私密 · 此裝置 |
| `src.matrix.agent-place-copy.COPY.macs` | Working on your Macs | Đang làm việc trên các máy Mac của bạn | お使いの Mac で作業中 | 正在你的 Mac 上工作 | 正在你的 Mac 上工作 |
| `src.matrix.agent-place-copy.COPY.macsOff` | Works on your Macs, which are off | Làm việc trên các máy Mac của bạn, các máy đang tắt | お使いの Mac で作業（現在オフ） | 在你的 Mac 上工作（已关闭） | 在你的 Mac 上工作（已關閉） |

The funnel's name reuses `src.matrix.roster-create-copy.copies.filterMenu` (Filter). Desktop builds its
accessible label in `roster-filter-button.tsx` like this: `filterMenu`, then `": "`, then the selected category
and, when private scope is on, `search.device`, joined with `", "`. The separators are literal in every locale.
Compose the phone's funnel label the same way.

### Model picker: 1 added

`src.matrix.model-picker-copy.COPY.shelfCostlyDetail`: Uses more Protons than GPT-6.1 Terra. / Tốn nhiều Proton
hơn GPT-6.1 Terra. / GPT-6.1 Terra より多くの Proton を使います。 / 比 GPT-6.1 Terra 用更多 Proton。 (zh and zh-Hant
are the same). Desktop renders it (`model-picker.tsx:196`). It names a real model, with no retired moniker. It
contains no Proton paid/bonus split and no VND rate.

## Gaps (not exported)

| Wanted | Why not | Next |
|---|---|---|
| **AI plans**, **Apps & data** (Connections headings) | `src/app/connections/copy.ts` has en and vi only (`Gói AI`, `Ứng dụng và dữ liệu`). ja, zh and zh-Hant read English. | Desktop writes the three locales. A later wave then exports them, or refreshes `mobileScreensCopy.connections.subscriptions`/`dataAndTools`. Those older keys stay public unchanged, with their existing ja/zh/zh-Hant English. |
| **Knowledge sources** label | Desktop renders none. The block is titled "What Atum can read". | Exported `title` instead. |
| Localized Settings search aliases | `SETTINGS_SEARCH_ALIASES` in `settings-index.ts` holds English keywords only, and it isn't a locale table. | The phone can match its own localized section names. Desktop would need per-locale aliases first. |
| **Record voice note**, **Discard voice note**, **Send voice note** | `voice-note/composer.tsx` hard-codes English `aria-label`/tooltips, with no translations. | Desktop moves them into a five-locale copy table first. |
| **Loading model…** | Desktop doesn't ship it. The unsettled chip pulses without a label (a3b27bb8). | None needed. `COPY.modelsLoading` (Loading models…) is already public. |
| **Show all models** / **Show fewer models** | Not on merged desktop. They belong to open #186, which W4-AF follows. | Export when #186 lands. |
| Phone **Work unavailable** state | Desktop's only Work-absent words are Mac-specific ("Work isn’t on this Mac"). | Desktop writes a device-neutral line, or the phone hides the Work row. |
| Device-local Drive caption | Desktop Settings › Drive has none. | None. |

## Desktop follow-ups (not fixed in this lane)

- `settings-index-copy.ts:60`: `sections.store` still says Store, Cửa hàng, ストア, 商店 and 商店. Desktop's own
  Settings index shows the stale label. The phone uses the Discover keys above, and `sections.store` is held
  back until desktop renames it.
- `desktop.atum.discover.shelvesAria`: only English became "Discover shelves". vi Các gian hàng, ja ストアの棚,
  zh 商店货架 and zh-Hant 商店貨架 still read as the Store's. They're exported as desktop has them.
- `store/store-copy.ts` vi `discover: 'Cửa hàng'` (Discover in the other locales). `mobileScreensCopy.store.discover`
  mirrors it.
- Still says Store: `workplace-copy` `backToStore` and `intro`, which aren't exported. `app-copy`
  `matrixAppCopy.discover` (Browse apps in the Store) is public and unchanged.
- `src/app/connections/copy.ts`: ja, zh and zh-Hant are missing.
- `voice-note/composer.tsx`: its labels aren't localized.

## Export

- Catalog 4249 → 4317: 68 added, 7 refreshed, 0 removed. `copy-contract.json` gains 68 parameter entries, six of
  them with one string argument. There are no exact-value selectors.
- Inventory: one new row, `apps/desktop/src/matrix/settings-index-copy.ts` (`copies`).
- Unchanged: glyphs (247 aliases), the copy map (`phone-copy-map.json`) and `atum-kit-tokens.json`.
  `schemaVersion` 1, 44 members, all hashes match. The retired monikers occur 0 times in the catalog.

### For the phone repin

- **Manifest SHA-256: `6500037e03667da6a8ae08ab9376736cf1d3682b57b4eb03796c85f5354444de`**. For comparison,
  main `222288e6` is `ce15ade70cddafe5fea8f98d75088802d5f8940393022602f88cb7c3e0698a37` and wave 4m's base
  `9255eb67` is `9b3ba2e3845c12fd03d7708d6c9c13a0f42a6b7b8813983a264869e3d5a2d7a2`. If 4l merges first, this
  value changes on the re-splice.
- `Localizable.xcstrings`: `7b7e7c37e069b73fd92120f0050d510f1d0d1122cb0ed57d49d67beb442e33d0`
- `copy-contract.json`: `a91c8a481c41f3f2e71311cef53fbd3579a117635c754579d7c0ee928bdeb988`
- `copy-inventory.json`: `9775474e35f3e722eef9599d9dc4a768722747ecbc6d8b9cd5607cdc9e121c15`
- `glyphs.json`: `3f97e2f47462e215ffc6573ece5df0ff51c765142c36e7add999e9a6177b0702` (unchanged)
- `phone-copy-map.json`: `291f16ba278615663348a55f14a1df86b7fde5981807898fa3d4c89b88c31c32` (unchanged)
- `atum-kit-tokens.json`: `71aaba3863620a2e758cad6e6981fd5fa164691679e25c768f0b983f9f6edc50` (unchanged)
- No rekeys or removals. The phone gains 68 keys and sees 7 changed values: its tab, Store title and Settings row
  read Discover through `uiStore`. Pin this branch's merge commit on main.

## Producer run (reproduction)

1. Build a scratch root from this branch's `apps/desktop` and `packages/atum-kit`. They're `9255eb67` plus the
   three table edits above. Add atum-app `chore/mobile-export-wave4n-keys`'s `packages/mobile-design-exports`,
   without `dist`.
2. Install dependencies at desktop's lockfile versions: typescript 6.0.3, esbuild 0.28.1, @phosphor-icons/core
   2.1.1, zod 4.6.6, nanostores 1.3.0, @nanostores/react 1.1.0 and react 19.2.7 (Node 22.23.1). This run reused
   wave 4m's already-installed scratch `node_modules` through a symlink. No `npm install` ran.
3. Producer input changes, committed on the producer branch:
   - `phone-export-keys.json`: +68 keys.
   - `test/phone-export-keys.test.mjs`: the wave 4n test. Wave 4i's `matrixShell` hold-back and wave 4k's place
     exclusivity now admit wave 4n's keys.
   - `wave4n/spec.json` (68 added, 7 refreshed, none removed) and `wave4n/README.md`.

   For this run only, the scratch copy's `glyph-map.json` gave throwaway `circle` entries to the same eleven
   still-unmapped aliases as waves 4k and 4m. #190 adds no alias.
4. `node scripts/export.mjs` exited 0, and `--check` exited 0. `node --test --test-concurrency=1 test/*.test.mjs`
   passed 52/52.
5. `node wave4/splice4.mjs <root> <this dist> wave4n/spec.json` printed
   `{"added":68,"refreshed":7,"removed":0,"strings":4317}`. The staleness guard was clean. No glyph splice. A trial
   run into a copy came out byte-identical.

## Checks

| Check | Where | Exit / result |
|---|---|---|
| `node scripts/export.mjs` | producer, scratch root | 0 |
| `node scripts/export.mjs --check` | producer, scratch root | 0 |
| `node --test --test-concurrency=1 test/*.test.mjs` | producer | 0, 52/52 (wave 4n test included) |
| `node --test test/*.test.mjs` (default concurrency) | producer | not run. Serial only, after 4m's swap timeout. |
| `node wave4/splice4.mjs … wave4n/spec.json` | this dist | 0, `{"added":68,"refreshed":7,"removed":0,"strings":4317}`, staleness guard clean |
| splice trial into a copy, `diff -r` | scratch | 0, byte-identical |
| manifest hashes (44 members) | this dist | all match |
| `node packages/atum-kit/scripts/build.mjs --check` | scratch root (this tree's atum-kit) | 0 |
| phone importer `validate` (`atum-mobile-client` `scripts/import-design-exports`, main `ab2a7aa6`, and the local checkout `ba875638`) | scratch | 0 for each, 45 files accepted |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | this branch | 0. PASS on `4107d75c` (4 new commits): raw paths and modes, ancestry, identifiers, secrets (gitleaks, no leaks) and metadata. The renderer branding gate is a Vitest suite, so it runs with the CI checks below. |
| desktop `npm run typecheck`, `npm run lint`, focused Vitest | this worktree | **not run**. They run in hosted CI. |

**Desktop npm checks run in hosted CI.** `npm install` isn't run on this host. It timed out at 60 minutes in
wave 4m, and the host is short on disk and swap. Unlike 4m, this wave edits TypeScript: string literals in
`mobile-copy.ts` and `mobile-device-copy.ts`, plus one new `search` object in all five `mobileScreensCopy`
locales. Before merge, CI must pass `apps/desktop` `npm run typecheck`, `npm run lint`, and the Vitest files that
read these tables. Those are `src/matrix/mobile-copy.test.ts` (same key paths in every locale, no empty
sentence) and `src/matrix/vietnamese-copy-guard.test.tsx` (vi glossary). #190 already dropped its
"Khám phá → Cửa hàng" rule.
