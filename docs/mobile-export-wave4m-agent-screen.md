# Phone export, wave 4m: the agent's Screen (#181)

Desktop #181 (`59e8b581`) adds the agent's **Screen**, a side panel tab beside the agent's own tab. There
the owner watches the agent's own browser in the cloud, takes over for a sign-in, a code or a CAPTCHA, and
hands back, or hands back and continues. This wave gives the phone the Screen's words, so its Screen page
(plan "Agent browser the owner can watch and take over", step S5) says the same. It also records the
states and wiring a phone UI lane needs to port it as rendered.

Branch `feat/mobile-export-wave4m-agent-screen`, from desktop main `59e8b581`, which already carries
wave 4k (#185) and #181. Producer inputs are on atum-app `chore/mobile-export-wave4m-keys`, which starts
from wave 4k's `8bc04fd3`. The record is in `wave4m/README.md` there.

Desktop sources: `apps/desktop/shared/matrix-agent-screen-copy.ts` (the words),
`src/matrix/agent-screen/pane.tsx` (the page), `connection.ts` (the state reducer), `use-status.ts`
(discovery and polling), `native-running.ts` (was `auto-open.ts`), `src/matrix/workbench.tsx` (the tab), `electron/matrix/main.ts`
(the "carry on" send) and `apps/desktop/docs/agent-browser-screen-1128.md` (the controller contract).
Fixtures: `src/matrix/playground/screen-fixtures.ts` (`?screen=1|slow`). Shots:
`apps/desktop/scripts/agent-screen-shots.mjs`.

**Independent of wave 4l.** Wave 4l (chat parity copy, `feat/mobile-export-wave4l-chat-parity`) runs in
parallel. The two waves add disjoint keys, and neither refreshes or removes any key. Only the generated
dist files overlap (`Localizable.xcstrings`, `copy-contract.json`, `copy-inventory.json`, `manifest.json`).
Whichever merges second re-runs its splice on the new main with its own unchanged `spec.json`. It must not
hand-merge those files. Its manifest SHA-256 then changes, and its doc records the new value. This doc
leaves `docs/ports/mobile-export-wave4-copy.md` alone, so the two waves don't both edit it.

## States

The page shows one chip, at most one action, and one line under the screen (`pane.tsx`):

| State | When | Chip | Actions | Line |
|---|---|---|---|---|
| **Owner only** | status refused for this owner (`owner_only`) | none | none | `ownerOnly` (title) |
| **Unavailable** | the controller is temporarily unavailable | none | none | `unavailable` (title) |
| **Idle** | status read, `running: false` | none | none | `idle(name)` |
| **Watching** | the agent drives, this window watches | `agentUsing(name)` | `takeOver`, `reconnect` | `watchLine(name)` |
| **In control** | this window holds the lease | `youControl` | `handBackContinue` if there is an ask to continue, else `handBack`; `reconnect` | `controlLine(name)` |
| **Handing back** | the release is on its way to the server | `handingBack` | the hand back button, disabled | `controlLine(name)` |
| **Elsewhere** | control is held by another window or left open from before | `elsewhere` | `handBackForce` (tooltip `handBackForceHint`), `takeOver` | `handBackForceHint` |
| **Moved** | another window took control, this one went back to watching | as watching | as watching | `controlMoved` |
| **Connecting** | the stream is attaching, or the first status hasn't arrived | as above | as above | overlay `connecting` with a spinner |
| **Stream lost** | the stream failed | as above | overlay button `reconnect` | overlay title `streamLost` (or `controlMoved` when the problem is `control_moved`) |

A hand back that failed after the release (`handbackRetry`) keeps the page in control. It shows
`handBackContinue` so the owner can retry without losing the ask.

**Hand back and continue.** It is one explicit action (owner D2). Desktop releases control first. Only
when the server confirms the release (`released: true`) does main send one visible message in the owner's
chat with the agent: `continueMessage` ("Done, carry on."), in the owner's display language. A force
release, closing the tab, eviction and reconnect never write a message. On the phone, send
`continueMessage` once, through the chat's own send path, only after the confirmed release. Reuse the same
transaction on retry.

**Name.** `agentUsing`, `watchLine`, `controlLine` and `idle` take one argument: the agent's display name,
as shown in the chat. It is never translated.

## Copy

All 20 keys are under `shared.matrix-agent-screen-copy.copy.`. Desktop writes them in all five export
locales, and none falls back to English. The phone reads `Localizable.xcstrings` (development language vi).

| Key | Args | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|---|
| `tab` | none | Screen | Màn hình | 画面 | 屏幕 | 螢幕 |
| `agentUsing` | `%1$@` agent name | %1$@ is using the screen | %1$@ đang dùng màn hình | %1$@が画面を使っています | %1$@正在使用屏幕 | %1$@正在使用螢幕 |
| `youControl` | none | You're in control | Bạn đang điều khiển | 操作中です | 由你操作 | 由你操作 |
| `handingBack` | none | Handing back… | Đang trả lại… | 戻しています… | 正在交还… | 正在交還… |
| `elsewhere` | none | In control in another window | Đang điều khiển ở cửa sổ khác | 別のウィンドウで操作中 | 正在另一个窗口中操作 | 正在另一個視窗中操作 |
| `takeOver` | none | Take over | Điều khiển | 操作する | 接管 | 接管 |
| `handBack` | none | Hand back | Trả lại | 戻す | 交还 | 交還 |
| `handBackContinue` | none | Hand back and continue | Trả lại và tiếp tục | 戻して続ける | 交还并继续 | 交還並繼續 |
| `handBackForce` | none | Hand back (force) | Trả lại (buộc) | 戻す（強制） | 交还（强制） | 交還（強制） |
| `handBackForceHint` | none | Ends control that was left open | Kết thúc phiên điều khiển còn bỏ ngỏ | 開いたままの操作を終わらせます | 结束之前未关闭的操作 | 結束之前未關閉的操作 |
| `reconnect` | none | Reconnect | Kết nối lại | 再接続 | 重新连接 | 重新連線 |
| `watchLine` | `%1$@` agent name | %1$@'s browser in the cloud. Take over to sign in or type a code. | Trình duyệt của %1$@ trên đám mây. Bấm Điều khiển để đăng nhập hoặc nhập mã. | クラウド上の%1$@のブラウザです。サインインやコード入力は「操作する」から。 | %1$@在云端的浏览器。接管后可登录或输入验证码。 | %1$@在雲端的瀏覽器。接管後可登入或輸入驗證碼。 |
| `controlLine` | `%1$@` agent name | %1$@ waits while you're in control. | %1$@ chờ trong lúc bạn điều khiển. | 操作中は%1$@が待っています。 | 你操作时，%1$@会等待。 | 你操作時，%1$@會等待。 |
| `connecting` | none | Connecting to the screen… | Đang kết nối màn hình… | 画面に接続しています… | 正在连接屏幕… | 正在連線螢幕… |
| `idle` | `%1$@` agent name | %1$@'s screen opens here when it starts using the browser. | Màn hình của %1$@ sẽ hiện ở đây khi bắt đầu dùng trình duyệt. | %1$@がブラウザを使い始めると、ここに画面が表示されます。 | %1$@开始使用浏览器后，屏幕会显示在这里。 | %1$@開始使用瀏覽器後，螢幕會顯示在這裡。 |
| `streamLost` | none | The screen stopped updating. | Màn hình đã ngừng cập nhật. | 画面の更新が止まりました。 | 屏幕已停止更新。 | 螢幕已停止更新。 |
| `controlMoved` | none | Control moved to another window. | Quyền điều khiển đã chuyển sang cửa sổ khác. | 操作は別のウィンドウに移りました。 | 操作已转到另一个窗口。 | 操作已轉到另一個視窗。 |
| `unavailable` | none | The screen isn't available right now. | Màn hình hiện chưa dùng được. | 画面は今は使えません。 | 屏幕暂时无法使用。 | 螢幕暫時無法使用。 |
| `ownerOnly` | none | Only the owner can see this screen. | Chỉ chủ sở hữu mới xem được màn hình này. | この画面はオーナーだけが見られます。 | 只有所有者才能查看此屏幕。 | 只有擁有者才能查看此螢幕。 |
| `continueMessage` | none | Done, carry on. | Xong rồi, bạn làm tiếp nhé. | 終わりました。続けてください。 | 好了，请继续。 | 好了，請繼續。 |

`copy-contract.json` gives `agentUsing`, `watchLine`, `controlLine` and `idle` one non-null string argument
each, and the other sixteen none. None has exact-value selectors.

**Reused, not duplicated.** The Screen's other words are already public, and the phone already pins them:

- **Watch** (the agent desk's button that opens the Screen): `shared.matrix-agent-desk-copy.matrixAgentDeskCopy.watch`.
- **Back to chat** (the side panel's way back): `src.matrix.workbench-copy.copy.backToChat` and its
  accessibility label `src.matrix.workbench-copy.copy.backToChatLabel`.

## Look picker (W4-AH)

The chat look picker (look packs) needs these keys. **All eight are already exported**, and the phone
already pins them, so this wave adds none. The producer's staleness guard and the wave 4m test confirm that
each one still says what desktop `59e8b581` says in all five locales.

| Key | en | Status |
|---|---|---|
| `src.matrix.chat-copy.copies.background` | Background | already exported |
| `src.matrix.chat-copy.copies.backgroundDefault` | Default | already exported |
| `src.matrix.chat-copy.copies.backgroundAtum` | Atum | already exported |
| `src.matrix.chat-copy.copies.backgroundApps` | From apps | already exported |
| `src.matrix.chat-copy.copies.backgroundPrivate` | Only you see this background, on your devices. | already exported |
| `src.matrix.chat-copy.copies.backgroundSaveFailed` | Couldn’t save. Try again. | already exported |
| `src.matrix.chat-copy.copies.conversationOptions` | Conversation options | already exported |
| `desktop.common.close` (`common.close`) | Close | already exported |

## Accessibility

- The chip is a live status (`role="status"`). Its dot is hidden. On the phone, post the chip's text as a
  status change (`AccessibilityNotification.Announcement` or `.updatesFrequently`), and hide the dot.
- Reconnect is an icon button named by `reconnect`, which is also its tooltip.
- Hand back (force) has the tooltip `handBackForceHint`. On the phone, make that its `accessibilityHint`.
- The connecting overlay is a status, and the stream-lost overlay is an alert (`role="alert"`). The
  owner-only, unavailable and idle states are statuses.

## Placement and refresh

- **Tab.** The Screen is a side panel tab titled `tab`, with Phosphor `monitor` at 14 px (`size-3.5`,
  hidden from VoiceOver). The phone's nearest SF Symbol is `desktopcomputer`, the one `glyphs.json` already
  gives lucide `Monitor`. This wave adds no glyph. It sits beside the agent's own tab, in cloud and relay mode alike (owner
  D4). It shows only in the owner's private chat with that agent, and only once the controller returns a
  valid status for that owner and agent. Without a bridge, the tab and Watch stay hidden.
- **Opening.** Watch opens the tab, and nothing else does: since 2026-12-07 (REQ-BOT-SCREEN-ON-DEMAND-01)
  desktop no longer opens it on a run's first browser step, at any width. Open the Screen only from Watch.
- **Polling.** Desktop probes status when an eligible chat opens, then polls while the agent works. Polls
  are at least 12 seconds apart, with exponential backoff while the controller is unavailable. Discovery
  stops on an owner refusal.

## Export

- Catalog 4229 → 4249 (+20 added, 0 refreshed, 0 removed). `copy-contract.json` gains 20 parameter entries.
- Inventory: one new row, `apps/desktop/shared/matrix-agent-screen-copy.ts` (`copy`).
- Glyphs unchanged (247 aliases). Copy map unchanged.
- `atum-kit-tokens.json` unchanged (`71aaba38…`). `schemaVersion` 1, 44 members, and all hashes match.

### For the phone repin

- **Manifest SHA-256: `9b3ba2e3845c12fd03d7708d6c9c13a0f42a6b7b8813983a264869e3d5a2d7a2`** (main, after
  #185 and #181, is `ce15ade70cddafe5fea8f98d75088802d5f8940393022602f88cb7c3e0698a37`). If wave 4l
  merges first, this value changes on the re-splice (see above).
- `Localizable.xcstrings`: `8a2f33dbac0517af349b739e47a1d249d13ca407d952b5b26006630c747dbe4b`
- `copy-contract.json`: `184b0326f61fd89fc3c53c419e711d0ea812af152339d403b3a8ef91a10a2cba`
- `copy-inventory.json`: `4d4ef0d9681d605dab19bcf079587440df91076b35824692202a39e390ab59ec`
- `glyphs.json`: `3f97e2f47462e215ffc6573ece5df0ff51c765142c36e7add999e9a6177b0702` (unchanged)
- Rekeys and removals: none. The phone gains 20 keys. The revision to pin is this branch's merge commit on
  main.

## Producer run (reproduction)

1. Scratch root: `git archive 59e8b581 apps/desktop packages/atum-kit`, plus atum-app
   `chore/mobile-export-wave4m-keys`'s `packages/mobile-design-exports` (without `dist`).
2. Run dependencies, at desktop's lockfile versions: typescript 6.0.3, esbuild 0.28.1,
   @phosphor-icons/core 2.1.1, zod 4.6.6, nanostores 1.3.0, @nanostores/react 1.1.0 and react 19.2.7
   (Node 22.23.1).
3. Producer input changes (committed on the producer branch):
   - `phone-export-keys.json`: +20 keys, `shared.matrix-agent-screen-copy.copy.*`.
   - `test/phone-export-keys.test.mjs`: a wave 4m test. It pins the twenty keys in all five locales
     against desktop's source, along with their argument kinds and the inventory row. It fails if any other
     `matrix-agent-screen-copy` key is exported. It also checks that the reused Watch and back-to-chat keys,
     and the eight look picker keys, are still promoted and current.
   - `wave4m/spec.json` (20 added, no refresh, no removal) and `wave4m/README.md`.

   For this run only, the scratch copy's `glyph-map.json` gave the same eleven still-unmapped aliases as
   wave 4k (CalendarCheck, Camera, Checks, CircleArrowDown, Forward, LayoutGallery, LayoutGroups,
   Paperclip, PenNib, PuzzlePiece, UserPlus) throwaway `circle` entries. #181 adds no new alias.
4. `node scripts/export.mjs` 0, `node scripts/export.mjs --check` 0, `node --test --test-concurrency=1
   test/*.test.mjs` 51/51 (50 plus the new wave 4m test). The default parallel run timed out once in
   `export.test.mjs`, on its 5 s vm limit, while the host was swapping. Run serially, it passed.
5. `node wave4/splice4.mjs <root> <this dist> wave4m/spec.json` printed
   `{"added":20,"refreshed":0,"removed":0,"strings":4249}`. Its staleness guard passed, so every entry the
   public catalog shares with the producer is unchanged by #181. No glyph splice. A trial run into a copy
   came out byte-identical to this dist.

## Checks

| Check | Where | Exit / result |
|---|---|---|
| `node scripts/export.mjs` | producer, scratch root | 0 |
| `node scripts/export.mjs --check` | producer, scratch root | 0 |
| `node --test test/*.test.mjs` (default concurrency) | producer | 1: test 21 timed out on its 5 s vm limit while the host swapped |
| `node --test --test-concurrency=1 test/*.test.mjs` | producer | 0, 51/51 (wave 4m test included) |
| `node wave4/splice4.mjs … wave4m/spec.json` | this dist | 0, `{"added":20,"refreshed":0,"removed":0,"strings":4249}`, staleness guard clean |
| splice trial into a copy, `diff -r` | scratch | 0, byte-identical |
| manifest hashes (44 members) | this dist | all match |
| `node packages/atum-kit/scripts/build.mjs --check` | scratch root (this tree's atum-kit) | 0 |
| phone importer `validate` (`atum-mobile-client` `scripts/import-design-exports`) on this dist | scratch | 0, 45 files accepted |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | this branch | 0. It passes raw paths and modes, ancestry, identifiers, secrets (gitleaks, no leaks) and metadata on `e74c5fbd`. The renderer branding gate is a Vitest suite, so it falls under the blocker below. |
| desktop `npm run typecheck`, `npm run lint`, focused Vitest | this worktree | **not run**. See below. |

**Desktop npm checks are blocked on this host.** `npm install --ignore-scripts --no-audit --no-fund
--prefer-offline` in this worktree on `/Volumes/AtumTestFlight` hit the 60-minute limit and was stopped,
with no `vitest`, `tsc` or `eslint` installed. The host has 8 GB of RAM, swap was full, and the volume
was saturated. A full `git worktree add` of this repo took about 30 minutes there. This change touches no
TypeScript: only `packages/mobile-design-exports/dist` (generated JSON) and this doc. Desktop's own copy
tests (`mobile-copy`, `vietnamese-copy-guard`, `brand-copy`, `matrix-agent-screen-copy`) read the source
tables, which this branch doesn't change from main. The coordinator should run `npm ci --ignore-scripts`,
then `apps/desktop` `npm run typecheck`, `npm run lint` and those Vitest files, on a host with headroom or in
CI, before merge.
