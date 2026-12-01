# Phone export, wave 4 catch-up: the next iPhone UI lanes (W4-C)

The iPhone's next wave of UI lanes (Work/relay, run status and Stop, persona, side panel and bell, researcher hire,
Google training-off, plan cues, Drive scope, SRCH1 search) needs desktop's words. This wave exports what desktop has
and is not yet public, from desktop's own tables, and lists what desktop lacks. Scope came from the coordinator's W4-C
brief and the phone's own gap notes (`atum-mobile-client` `docs/ports/w4-e1…e6`, `w4-turn-state.md`,
`AppPanelPages.swift`, `DrivePendingCopy.swift`, `tests/test_copy_keys_in_pin.py` `PENDING`).

Branch `feat/mobile-export-wave4-catchup`, from desktop main `a43bea60` (#213, r17 assembly; manifest `a97df692…`,
4427 keys). Not stacked on any open wave. Producer inputs are private (atum-app); this lane was scoped to the desktop
worktree, so they were not committed to atum-app. They are saved as a patch on the build volume,
`/Volumes/AtumTestFlight/w4c-wave4-catchup-producer.patch` (sha256 `3f1682b2…`), against atum-app
`chore/mobile-export-r17-assembly` `e7bb97e087b`; its own record is the patch's `wave4-phone-catchup/README.md`.

## What changes outside `dist`

| File | Change | Why |
|---|---|---|
| `apps/desktop/src/matrix/app-bots/panel-copy.ts` (new) | `PanelWords` and `panelCopy`, moved verbatim from `panel.tsx` | The export reads `*-copy.ts` modules only. The phone's app pages read `openIn`, `noScreens` and `failed` from this table. |
| `apps/desktop/src/matrix/app-bots/panel.tsx` | Imports `panelCopy` from `./panel-copy`; drops the now-unused `Locale` import | Same render, same words. |
| `apps/desktop/src/matrix/mobile-copy.ts` | `mobileScreensCopy.cloud.stopTargetUnavailable` (new); `connections.aiPlans` (new); `connections.dataAndTools` refreshed to desktop's current words | `app.tsx:4174` and `app/connections/copy.ts:60-61` are outside what the export reads, so they are copied exactly with the source named (the README's rule, as in waves 4j and 4n). |

Desktop's rendered UI is unchanged.

## Keys per item

41 added, 1 refreshed, 0 removed. Every key is in en, vi, ja, zh and zh-Hant. Values are desktop's, read from its
tables; where desktop has English and Vietnamese only (the copied `app.tsx` tooltip and `connections` mirror), ja, zh
and zh-Hant repeat the English, as desktop shows them.

| Item | Keys | Desktop source (table / where it renders) |
|---|---|---|
| Work/relay (plan rows, consent, relay state) | 1 added (`connections.aiPlans`), 1 refreshed (`connections.dataAndTools`) | `src/app/connections/copy.ts:60-61`, `connections-section.tsx:195,337`. Relay (`mobileScreensCopy.relay.*`, 44 keys) and plan rows/consent (`connections.*`) were already public (waves 4c, 4j); see held back. |
| Run status codes | 11 | `shared/matrix-agent-status-copy.ts` (`matrixAgentStatusCopy` status lines by code, `checkingLine`:231), `shared/matrix-status-line-copy.ts` (`matrixProgressCopy.done`, `matrixVideoConsentWaitCopy`:101). Tool activity, heartbeat, approval wait and `stopped` were already public. |
| Stop wording (incl. scheduled Stop) | 1 | `src/matrix/app.tsx:4174` (disabled Stop's tooltip when no exact turn or scheduled run is known). Stop, Stopping…, refused and the scheduled "Stopped." band were already public (E5). |
| Persona messages | 5 | `src/matrix/assistant-card/copy.ts:340-344`, rendered by `about-section.tsx` (`editorTitle`:181). `personaConflict`/`longPersona` were already public (E4). |
| Side panel and the bell | 3 + 4 | `app-bots/panel-copy.ts` (rendered `panel.tsx:53`); `shared/matrix-agent-desk-copy.ts:159` `moreRoutines` (rendered `agent-desk.tsx:863`). The bell (`attention-copy`) and the rest of the desk were already public (E3). |
| Researcher hire | 1 | `src/matrix/roster-create-copy.ts:76` `makeYourOwn`, rendered `agent-roster.tsx:646`. The other hire keys were already public (E1). |
| Google training-off confirmation | 0 | All card and Settings-row keys (`chatgpt-training-copy.COPY.*`) were already public (E2). Only `connectedThisMac` is unexported, and it is Mac-only. |
| Plan cues | 7 | `src/matrix/model-picker-copy.ts`; rendered `model-picker.tsx:1104` (`macsOff`), `:1239` (`chatgptSignedOut`), `model-picker-list.tsx:207` (`machineOn`/`machineOff`/`aMac`), `model-picker-filter.tsx:49,73` (`modelSources`, `signInAgain`). |
| Drive scope | 8 | `src/matrix/drive-copy.ts:175-` (`search`, `searchEmpty`, `viewMode`, `listView`, `gridView`, `preview.*`), rendered `drive.tsx:278,1279,1492`. `searchScope.*` was already public. These are the eight `DrivePendingCopy.swift` keys desktop has. |
| SRCH1 search | 0 | Every desktop equivalent is already public; mapping below. |

### Values

#### Run status codes (shared/matrix-agent-status-copy.ts, matrix-status-line-copy.ts): the agent status lines desktop draws by status code, the progress Done line and the video consent wait

| Key | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|
| `shared.matrix-agent-status-copy.checkingLine` | I got cut off partway. Let me check how far I got… | Mình bị ngắt giữa chừng, để mình xem lại đã làm tới đâu… | 途中で中断されました。どこまで進んだか確認します… | 中途被打断了，我来看看做到哪一步了… | 中途被打斷了，我來看看做到哪一步了… |
| `shared.matrix-agent-status-copy.matrixAgentStatusCopy.accessFinal` | I won’t answer in this chat until the account is reopened. | Mình tạm thời chưa trả lời được trong cuộc trò chuyện này cho đến khi tài khoản được mở lại. | アカウントが再開されるまで、このチャットには返信しません。 | 在账户重新开通前，我不会在这个聊天中回复。 | 在帳號重新開通前，我不會在這個聊天中回覆。 |
| `shared.matrix-agent-status-copy.matrixAgentStatusCopy.accessRemedy` | Message the Atum team to extend it. | Nhắn đội ngũ Atum để được gia hạn hoặc mở lại nhé. | 延長するには Atum チームにご連絡ください。 | 请联系 Atum 团队延长。 | 請聯絡 Atum 團隊延長。 |
| `shared.matrix-agent-status-copy.matrixAgentStatusCopy.attachmentUnreadable` | I couldn’t open that attachment. It may be too large, the upload didn’t finish, or there were too many files at once. Try again with up to two files of 20 MB each. | Mình chưa mở được tệp đính kèm này. Có thể tệp quá lớn, lần tải lên chưa xong, hoặc có quá nhiều tệp trong một lượt. Bạn thử lại với tối đa hai tệp, mỗi tệp không quá 20 MB nhé. | この添付ファイルを開けませんでした。ファイルが大きすぎるか、アップロードが完了していないか、一度に多すぎる可能性があります。20 MB 以下のファイルを 2 件まででもう一度お試しください。 | 没能打开这个附件。文件可能太大、上传没有完成，或者一次放了太多文件。请用不超过 20 MB 的文件、最多两个再试一次。 | 沒能開啟這個附件。檔案可能太大、上傳沒有完成，或者一次放了太多檔案。請用不超過 20 MB 的檔案、最多兩個再試一次。 |
| `shared.matrix-agent-status-copy.matrixAgentStatusCopy.dailyCap` | I’ve reached today’s usage limit, so I can’t answer this one right now. I’ll pick it up again tomorrow, or you can raise the limit from the assistant card. | Hôm nay mình đã chạm hạn mức sử dụng nên chưa trả lời tiếp được. Mai mình sẽ trả lời tiếp, hoặc bạn mở thẻ trợ lý để nâng hạn mức nhé. | 今日の利用上限に達したため、今回は返信できません。明日また続きを返信します。上限はアシスタントカードから引き上げられます。 | 今天的用量已达上限，这次无法继续回复。明天我会接着回复，你也可以在助手卡片中提高上限。 | 今天的用量已達上限，這次無法繼續回覆。明天我會接著回覆，你也可以在助手卡片中提高上限。 |
| `shared.matrix-agent-status-copy.matrixAgentStatusCopy.dailyCapWarning` | I’m close to today’s usage limit. I’ll keep going as usual; this is just a heads-up. | Hôm nay mình đã dùng gần hết hạn mức. Mình vẫn chạy bình thường, chỉ báo bạn biết thôi. | 今日の利用上限に近づいています。いつもどおり続けます。これはお知らせだけです。 | 今天的用量已接近上限。我会照常继续，这只是提醒。 | 今天的用量已接近上限。我會照常繼續，這只是提醒。 |
| `shared.matrix-agent-status-copy.matrixAgentStatusCopy.reminderMissed` | I missed this reminder because I couldn’t run then. Would you like me to do it now? | Mình bị lỡ nhắc hẹn này vì lúc đó chưa phản hồi được. Bạn có muốn mình làm ngay bây giờ không? | その時に実行できなかったため、このリマインダーの時刻を過ぎました。今すぐ実行しますか？ | 当时无法运行，所以错过了这条提醒。需要我现在处理吗？ | 當時無法執行，所以錯過了這則提醒。需要我現在處理嗎？ |
| `shared.matrix-agent-status-copy.matrixAgentStatusCopy.stuck` | Something is preventing me from answering right now. Your message is still saved, and I’ll answer when this is fixed. If it takes too long, message the Atum team. | Mình đang gặp chút trục trặc nên chưa trả lời được. Tin nhắn của bạn vẫn còn đây, mình sẽ trả lời ngay khi khắc phục xong. Nếu chờ lâu quá, bạn nhắn đội ngũ Atum nhé. | 問題が発生しているため、今は返信できません。メッセージは保持され、修復後に返信します。長引く場合は Atum チームにご連絡ください。 | 目前出现故障，我暂时无法回复。你的消息仍会保留，修复后我会回复。如果等待太久，请联系 Atum 团队。 | 目前發生故障，我暫時無法回覆。你的訊息仍會保留，修復後我會回覆。如果等候太久，請聯絡 Atum 團隊。 |
| `shared.matrix-agent-status-copy.matrixAgentStatusCopy.turnLimit` | I used the full limit for one answer. Send “continue” and I’ll pick up where I stopped. | Câu trả lời này hơi dài nên mình tạm dừng ở đây. Nhắn “tiếp tục” để mình viết tiếp nhé. | 1 回の回答で使える上限に達しました。「続けて」と送ると、止まったところから再開します。 | 这次回答已用完单次限额。发送“继续”，我会从中断处接着处理。 | 這次回答已用完單次限額。傳送「繼續」，我會從中斷處接著處理。 |
| `shared.matrix-status-line-copy.matrixProgressCopy.done` | Done. | Đã xong. | 完了しました。 | 已完成。 | 已完成。 |
| `shared.matrix-status-line-copy.matrixVideoConsentWaitCopy` | Waiting for you to allow video… | Đang chờ bạn cho phép tạo video… | 動画の作成の許可を待っています… | 正在等待你允许生成视频… | 正在等待你允許生成影片… |

#### Stop (app.tsx inline, copied into mobileScreensCopy.cloud): the disabled Stop control when no exact turn or scheduled run can be named

| Key | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|
| `src.matrix.mobile-copy.mobileScreensCopy.cloud.stopTargetUnavailable` | Stop target unavailable | Chưa xác định được lượt cần dừng | Stop target unavailable | Stop target unavailable | Stop target unavailable |

#### Work plan rows (app/connections/copy.ts, copied into mobileScreensCopy.connections): Settings › Connections first heading

| Key | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|
| `src.matrix.mobile-copy.mobileScreensCopy.connections.aiPlans` | AI plans | Gói AI | AI plans | AI plans | AI plans |

#### Persona (assistant-card/copy.ts, about-section.tsx): the About section and its editor

| Key | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|
| `src.matrix.assistant-card.copy.assistantCardCopies.sectionAbout` | About | Giới thiệu | 紹介 | 简介 | 簡介 |
| `src.matrix.assistant-card.copy.assistantCardCopies.aboutEdit` | Edit | Sửa | 編集 | 编辑 | 編輯 |
| `src.matrix.assistant-card.copy.assistantCardCopies.aboutEmpty` | Not set yet. | Chưa có. | まだ設定されていません。 | 还没有设置。 | 還沒有設定。 |
| `src.matrix.assistant-card.copy.assistantCardCopies.editorTitle` | About %1$@ | Về %1$@ | %1$@について | 关于 %1$@ | 關於 %1$@ |
| `src.matrix.assistant-card.copy.assistantCardCopies.editorWhat` | What %1$@ helps with | %1$@ giúp bạn việc gì | %1$@が手伝うこと | %1$@ 帮你做什么 | %1$@ 幫你做什麼 |

#### Side panel (app-bots/panel-copy.ts, moved out of panel.tsx): the app page words the phone draws

| Key | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|
| `src.matrix.app-bots.panel-copy.panelCopy.openIn` | Open in %1$@ | Mở trong %1$@ | %1$@ で開く | 在 %1$@ 中打开 | 在 %1$@ 中開啟 |
| `src.matrix.app-bots.panel-copy.panelCopy.noScreens` | This app has no screens yet. | Ứng dụng này chưa có màn hình nào. | このアプリにはまだ画面がありません。 | 此应用还没有任何界面。 | 此應用程式還沒有任何畫面。 |
| `src.matrix.app-bots.panel-copy.panelCopy.failed` | Couldn’t open this page. | Không mở được trang này. | このページを開けませんでした。 | 无法打开此页面。 | 無法開啟此頁面。 |

#### Side panel desk (shared/matrix-agent-desk-copy.ts, agent-desk.tsx): more routines than the desk lists

| Key | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|
| `shared.matrix-agent-desk-copy.matrixAgentDeskCopy.moreRoutines` | %#@n@ | +thêm %1$lld việc | +ほか %1$lld 件 | +%1$lld 项 | +%1$lld 項 |
| `shared.matrix-agent-desk-copy.matrixAgentDeskCopy.moreRoutines.n=0` | More routines available | Còn việc định kỳ khác | ほかにも定期タスクがあります | 还有更多例行任务 | 還有更多例行任務 |
| `shared.matrix-agent-desk-copy.matrixAgentDeskCopy.moreRoutines.n=1` | +1 more | +thêm 1 việc | +ほか 1 件 | +1 项 | +1 項 |
| `shared.matrix-agent-desk-copy.matrixAgentDeskCopy.moreRoutines.n=null` | More routines available | Còn việc định kỳ khác | ほかにも定期タスクがあります | 还有更多例行任务 | 還有更多例行任務 |

#### Researcher hire (roster-create-copy.ts, agent-roster.tsx): the new-assistant sheet’s Make your own

| Key | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|
| `src.matrix.roster-create-copy.copies.makeYourOwn` | Make your own | Tự tạo trợ lý | 自分で作る | 自己创建 | 自己建立 |

#### Plan cues (model-picker-copy.ts, model-picker.tsx / -list / -filter): the plan sign-in and Mac cues in the picker

| Key | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|
| `src.matrix.model-picker-copy.COPY.chatgptSignedOut` | ChatGPT needs you to sign in again. | ChatGPT cần bạn đăng nhập lại. | ChatGPT にもう一度サインインしてください。 | ChatGPT 需要你重新登录。 | ChatGPT 需要你重新登入。 |
| `src.matrix.model-picker-copy.COPY.signInAgain` | Sign in again | Đăng nhập lại | もう一度サインイン | 需要重新登录 | 需要重新登入 |
| `src.matrix.model-picker-copy.COPY.macsOff` | Your Macs are off | Các máy Mac của bạn đang tắt | お使いの Mac はすべてオフです | 你的 Mac 都已关闭 | 你的 Mac 都已關閉 |
| `src.matrix.model-picker-copy.COPY.machineOn` | %1$@ is on | %1$@ đang bật | %1$@ はオン | %1$@ 已开启 | %1$@ 已開啟 |
| `src.matrix.model-picker-copy.COPY.machineOff` | %1$@ is off | %1$@ đang tắt | %1$@ はオフ | %1$@ 已关闭 | %1$@ 已關閉 |
| `src.matrix.model-picker-copy.COPY.aMac` | A Mac | Một máy Mac | Mac | 一台 Mac | 一台 Mac |
| `src.matrix.model-picker-copy.COPY.modelSources` | Model families | Nhóm mô hình | モデルの種類 | 模型系列 | 模型系列 |

#### Drive scope (drive-copy.ts, drive.tsx): search field and empty result, view modes and the file preview states

| Key | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|
| `src.matrix.drive-copy.matrixDriveCopy.search` | Search Drive | Tìm trong Drive | Drive を検索 | 搜索 Drive | 搜尋 Drive |
| `src.matrix.drive-copy.matrixDriveCopy.searchEmpty` | No files match this search. | Không có tệp nào khớp với tìm kiếm này. | この検索に一致するファイルはありません。 | 没有与此搜索匹配的文件。 | 沒有符合此搜尋的檔案。 |
| `src.matrix.drive-copy.matrixDriveCopy.viewMode` | View | Kiểu xem | 表示 | 视图 | 顯示方式 |
| `src.matrix.drive-copy.matrixDriveCopy.listView` | List | Danh sách | リスト | 列表 | 列表 |
| `src.matrix.drive-copy.matrixDriveCopy.gridView` | Icons | Biểu tượng | アイコン | 图标 | 圖像 |
| `src.matrix.drive-copy.matrixDriveCopy.preview.loading` | Opening preview… | Đang mở bản xem trước… | プレビューを開いています… | 正在打开预览… | 正在開啟預覽… |
| `src.matrix.drive-copy.matrixDriveCopy.preview.error` | Couldn’t open this preview. | Không mở được bản xem trước. | プレビューを開けませんでした。 | 无法打开此预览。 | 無法開啟此預覽。 |
| `src.matrix.drive-copy.matrixDriveCopy.preview.unavailable` | A preview isn’t available for this file. | Tệp này không có bản xem trước. | このファイルのプレビューはありません。 | 此文件没有可用预览。 | 此檔案沒有可用的預覽。 |

#### REFRESH Work plan rows: Settings › Connections last heading now reads desktop’s Apps & data (vi Ứng dụng và dữ liệu)

| Key | en | vi | ja | zh | zh-Hant |
|---|---|---|---|---|---|
| `src.matrix.mobile-copy.mobileScreensCopy.connections.dataAndTools` | Apps & data | Ứng dụng và dữ liệu | Apps & data | Apps & data | Apps & data |

### SRCH1 (Chats search): reuse, nothing new

| Phone need | Exported key (all five locales) | Desktop |
|---|---|---|
| Tab **Chats** | `desktop.atum.roster.title` (Chats / Trò chuyện) | `i18n/en.ts:783` |
| Tab **Assistants** | `desktop.atum.roster.assistants` | `i18n/en.ts:794`, `roster-conversations.tsx:1077` |
| Tab **Apps** | `desktop.atum.roster.apps` | `i18n/en.ts:780` |
| Tab **Messages** | `desktop.atum.roster.messages` | `i18n/en.ts:788` |
| **Favourites** row | `src.matrix.roster-create-copy.copies.filterFavourites` | `roster-filter-button.tsx:64` |
| **See all** | `src.matrix.person-info-copy.copy.seeAll` | `person-info-copy.ts:21` |
| **Recents** row | no exact desktop equivalent (gap). Nearest: `src.matrix.group-picker-copy.copies.recent` (Recent chats) or `src.matrix.thread-copy.copy.recent` (Recent) | — |

Desktop's Chats search has no combined favourites/recents row and no tab strip: categories are the filter menu
(`roster-filter-button.tsx`) and messages are a results section. The tab labels above are desktop's own roster words.

## Held back (desktop has them, Mac-only or not drawn)

- Relay: `greyed.unavailable` / `chipGreyed.unavailable` ("Connect this Mac to Atum Work"), `approvalUnavailable`
  ("…in Work"), `openWork`, `fix.connect` (= `connections.connect`, already public).
- Work (`app/work/copy.ts`): every line names this Mac or the Work screen (`view.off`, `settings.*`).
- `matrixAgentDeskCopy.onThisMac`, `chatgpt-training-copy.COPY.connectedThisMac` ("used through this Mac").
- `matrixAgentDeskCopy.refresh`: defined, not drawn by the desk.
- `panelCopy.back`, `openInBrowser`, `linkLabel`, `linkMessage`, `offline`: the phone doesn't draw them yet. They are
  readable now and can be promoted with no desktop change.
- `model-picker-copy.COPY.needsSignIn`: an earlier wave lists it as desktop-only (`desktopOnlyModelPickerKeys`).
- `FIRST_RUN_CONNECTIONS_COPY.groups.plans` (AI plans, five locales): wave 4i pins the exported first-run set. The
  Settings heading is `connections.aiPlans`.

## Gaps (desktop lacks the copy)

| Wanted | Why not | Next |
|---|---|---|
| Persona "can't be edited here" (E4) | Desktop has no such line. `routineReadOnly` (View only) is the routines'. | Desktop writes one in `assistant-card/copy.ts`. |
| Hire "set up, chat still getting ready" (E1, proposed `roster-create-copy.hireSettingUp`) | Desktop's sheet shows Done at once. | Phone keeps `launch-copy.gettingReady`. |
| Drive "Searches this folder, not its subfolders" (`mobilePhoneCopy.drive.searchFolderOnly`) | Phone-only behaviour; desktop's folder scope searches subfolders. | A phone-only `mobilePhoneCopy` line needs owner-approved words in five locales. |
| SRCH1 **Recents** row | No desktop equivalent (see SRCH1 table). | Reuse `group-picker-copy.copies.recent`, or desktop adds one. |
| Stop tooltip ja/zh/zh-Hant | `app.tsx:4174` is an inline en/vi ternary. | Desktop moves it into a five-locale table. |
| Connections headings ja/zh/zh-Hant | `app/connections/copy.ts` is en/vi. `aiPlans` and `dataAndTools` repeat English there, as desktop shows. | Desktop writes the three locales. (`FIRST_RUN_CONNECTIONS_COPY.groups.plans` already has them.) |
| Relay ja/zh/zh-Hant | `app/work/relay-copy.ts` is en/vi. | Unchanged from wave 4j. |

## Producer: first-run greeting retired

Desktop main `8513c0d0` ("unified first run … no canned greeting") deleted `src/matrix/starter-copy.ts` and the first-run
`greeting`. The r17 producer failed on main (`Phone export keys missing from copy sources`). This wave's producer moves
`shared.matrix-first-run-copy.copies.greeting`, `greeting.firstName=null` and `starter-copy.copy.{body,retry,title}` to
the `deprecated` ledger with that reason, and drops the two greeting keys from `phone-chat-keys.json`. **The public
catalog keeps all five** (the splice never removes on its own), because the phone still reads the greeting
(`ios/App/Onboarding/FirstRunCards.swift`). The phone should drop them before a later wave removes them.
`copy-inventory.json` loses the `starter-copy.ts` row and gains `app-bots/panel-copy.ts` and `store/discover-copy.ts`.

## Export

- Catalog 4427 → **4468**: 41 added, 1 refreshed, 0 removed. `copy-contract.json` gains 41 parameter entries (string
  arguments: `editorTitle`, `editorWhat`, `panelCopy.openIn`, `machineOn`, `machineOff`; number: `moreRoutines` with
  its `n=0`/`n=1`/`n=null` branches).
- Unchanged: `phone-copy-map.json`, glyphs, tokens, pets. 50 manifest members, all hashes match. The retired moniker
  occurs 0 times in the catalog. No added or refreshed value names a paid/bonus split, VND, ₫ or a rate.

### For the phone repin

- **Manifest SHA-256: `193b3c38c7f31af0b7084141215c2d67b23ebb3ea36d813a372bc4036fcb644d`** (was `a97df692…`).
- `Localizable.xcstrings`: `b9d5748b845bedaf9e9fee44a992e89966e5bad7739b149b6c2a05875d976ca9`
- `copy-contract.json`: `f59aa96d4569ae502731d241a3a53c163dd2d1dd6db3855143f696a64ddcfd55`
- `copy-inventory.json`: `f1dfc3d89d0ff71b8797854b3585fa0a8682d2315fa2217f89b20183723ea4fd`
- `phone-copy-map.json`: `291f16ba278615663348a55f14a1df86b7fde5981807898fa3d4c89b88c31c32` (unchanged)
- Phone changes at repin: swap `AppPanelCopy` keys from `src.matrix.app-bots.panel.panelCopy.*` to
  `src.matrix.app-bots.panel-copy.panelCopy.*` and drop `AppPanelPendingCopy`; drop the eight Drive entries from
  `DrivePendingCopy.desktop`; read `roster-create-copy.copies.makeYourOwn` in `AssistantNewSheet.swift`; remove the
  matching `PENDING` entries in `tests/test_copy_keys_in_pin.py`. `connections.dataAndTools` now reads Apps & data /
  Ứng dụng và dữ liệu.
- Merge order: any wave that lands first changes the same four generated files; re-run this spec's splice on the new
  main (don't hand-merge) and record the new manifest.

## Producer run (reproduction)

1. Scratch root: `git archive` of this branch's `apps/desktop`, `packages/atum-kit`, `packages/model-client`, root
   `package.json` and `eslint.config.shared.mjs`, plus atum-app `chore/mobile-export-r17-assembly` `e7bb97e087b`'s
   `packages/mobile-design-exports` without `dist`, with the producer patch applied.
2. `node_modules` borrowed by symlink from an installed desktop checkout (typescript 6.0.3, esbuild 0.28.2, vitest
   4.1.12; Node 22.23.1). Nothing installed. The eleven usual throwaway `circle` glyph aliases (CalendarCheck, Camera,
   Checks, CircleArrowDown, Forward, LayoutGallery, LayoutGroups, Paperclip, PenNib, PuzzlePiece, UserPlus) for the
   run only; `glyphs.json` is not spliced.
3. `node scripts/export.mjs` 0; `--check` 0; `node --test --test-concurrency=1 test/*.test.mjs` 63/63.
4. `node wave4-phone-catchup/splice.mjs <root> <dist> wave4-phone-catchup/spec.json` printed
   `{"added":41,"refreshed":1,"removed":0,"resources":0,"strings":4468,"members":50}`. Two trial copies and this dist are
   byte-identical. The six-key Add contacts drift set still holds.

## Checks

| Check | Where | Result |
|---|---|---|
| producer `export.mjs`, `--check` | scratch root | 0, 0 |
| producer tests, serial | scratch root | 63/63 |
| splice, two trials + real | this dist | identical; 50/50 manifest hashes match |
| phone importer `validate` (`atum-mobile-client` `scripts/import-design-exports`, main `cf8f9489`) | this dist (tracked `README.md` excluded, as before) | 0, 51 files |
| Vitest `mobile-copy`, `vietnamese-copy-guard`, `app-bots/panel` (`--maxWorkers=1`) | scratch copy of this tree | 59/59 |
| Vitest `src/matrix/app-bots` | scratch copy | 133/133 tests; 3 files (`bot-api*`, `bot-photo`) can't load `../../../../../packages/bot-api-v1`, which is outside this repository. Not touched. |
| ESLint on the three touched TS files | scratch copy | 0 problems |
| `tsc -p apps/desktop --noEmit` | scratch copy | 23 errors, all `Cannot find module` (sibling packages outside this repo or the borrowed `node_modules`) in untouched files; none in touched files. Hosted CI runs the real typecheck. |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | this branch | 0, PASS: 1 new commit; raw paths/modes, ancestry, identifiers, secrets (gitleaks, no leaks) and metadata |
