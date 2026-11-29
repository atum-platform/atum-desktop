# Test build 0.20.55 (1129) polish (2026-11-29)

The owner's feedback on the installed test build 0.20.55 (1129), fixed on branch
`fix/test-build-1129-polish` (base `origin/main`).

## 1. The search scope lives in the roster's filter menu

Owner: "whats this plain chat - private thing? Shouldn't it be inside the filter menu? Not out raw on
the roster panel like this, ugly".

- **Cause.** The roster's message search has two scopes (plain chats, and the private chats this
  device holds). `app.tsx` drew them as a row of two pill buttons under the search field.
- **Fix.** The row is gone. `MatrixRosterFilterButton` takes `searchScope` / `onSearchScopeChange`
  and draws a second radio group, "Search in", under the filters: Plain chats, Private · This device.
  The funnel shows as active (and its name says so) while the private scope is on. The menu opens
  even when no filter has data, because the scope is always there.
- **Tests.** `roster-filter-button.test.tsx` (the scope group, its pick, the active trigger);
  `app.test.tsx` roster search (no raw row; the private search is picked from the menu).

## 2a. The branded model monikers are retired everywhere in the desktop

Owner: "Didn't we retire the nguyet thuc line of monikers?" (11-27 RETIRE-BRANDED-MODEL-NAMES: use
the models' real names).

- **Cause.** The desktop's own sources still carried the monikers, so every surface that names an
  Atum model before (or without) a server label drew one: `shared/matrix-models.ts`
  `MATRIX_MODEL_LINEUP` (the chip, the picker rows, the card's Model row, the placement view, the
  wire label), `src/lib/model-status-label.ts` (the older compact menu), `atum-managed-model-access.ts`,
  the relay line's fallback name in `relay-chrome.tsx`, the shelf "costs more than" line in
  `model-picker-copy.ts`, and the ACP adapter's `acp_adapter/model_labels.py`. A home option's wire
  label from another Mac's older build could also carry one into the picker.
- **Fix.** Real names, one table: `nguyet-thuc` → **GPT-6 Luna**, `nhat-thuc` → **GPT-6.1 Terra**,
  the announced flagship → **Sonnet 5.5**; the retired `binh-minh` alias reads GPT-6 Luna (the
  gateway serves it as Luna). The aliases stay as ids, for stored selections. The picker's Atum rows
  always use the window's own name, never another Mac's wire label. The older compact menu lists
  `binh-minh` once (as GPT-6 Luna) when `nguyet-thuc` is listed too, so it never shows two "GPT-6 Luna"
  rows. i18n never held the names (checked). The older Hermes composer's Google-protected route label
  ("Bình Minh · Gemini", `model-pill.tsx` and `model-menu-panel.tsx`) reads "Gemini". Code comments
  that named the monikers now use the real names, so the next search finds none.
- **Tests.** `shared/matrix-models.test.ts` (no lineup name, product name or wire label matches a
  retired moniker; the two real names), and the existing suites updated to the real names:
  model picker, sections, shelf, popover, preferences, card Model row, agent home, relay chrome and
  view, subscription fallback line, managed model banner, compact menu, placement view and
  participant, cloud model choice, model destinations, `tests/acp_adapter/test_atum_model_lineup.py`.
  The device-protocol contract fixtures are the server's contract and stay as they are.

## 2b. The launch holds for Work; no plan name or warning until Work's providers answer

Owner: "shouldn't we keep Work loading behind loading screen in the beginning until it's up so users
don't get this confusing kind of blip?" The test build showed the old default name for a few seconds,
then plan error marks.

- **Cause.** The installed log shows the window's readiness gate passing at 01:43:24, Work's view
  starting at 01:43:53 (its prewarm waits until the load drops, `main-work.ts` `canPrewarm`) and
  `providers-ready` at 01:44:03. Until Work's providers answer, `main-work.ts` has no native plans,
  so `relay.readPlans` answers `published: false, plans: {}`: the chip fell back to the Atum default
  name and greyed the selected plan (the red mark, "plan unavailable"). Nothing in the window knew
  Work was still starting; `providers-ready` was only logged.
- **Fix.**
  - Main: `MatrixWorkProjection.plansReady` (shared/matrix-work.ts), from a new
    `WorkSurfaceParts.plansReady()` that is true once the running server's providers were read
    (`currentNativePlans`). That first read already republishes (`planStatusChanged`).
  - Renderer: `workPlansSettled()` / `useWorkPlansSettled()` in `src/app/work/store.ts`. Only a Work
    known to be starting holds anything back (no Work, off, unavailable, or an unread projection
    settle at once), with a 60 s grace so a chip never stays blank.
  - The model chip (`model-picker.tsx` `chipUnknown`) shows a neutral pulse, no name, no mark and no
    warning until Work's plans are settled and the agent's plan read has landed; a pick in flight
    still names itself, and a failed read falls back as before. The card's cloud Model row does the
    same (`trigger({ loading: true })`).
  - The launch screen (`startup-screen.tsx`) also waits for a starting Work, at most
    `MATRIX_LAUNCH_WORK_WAIT_MS` (15 s) once the chats are ready. A reload over an open window never
    brings the launch back for Work alone.
- **Tests.** `src/app/work/store.test.ts` (`workPlansSettled`), `electron/work/surface/surface.test.ts`
  (`plansReady` and its republish), `startup-screen.test.tsx` (the hold and its cap),
  `model-picker.test.tsx` (no name, mark or warning while Work starts; the plan's name once it answers).

## 3. Every agent shows where it works

Owner: "some agents showing 'working from where' icons, some not". Raymond, Alfred and Axe showed none.

- **Cause.** `agent-place.ts` answered "unknown" (no icon) when two or more Macs that serve the
  selected plan were on, because the cloud picks one per turn and no relay receipt or turn event the
  desktop receives names the Mac (checked: `WorkRelayTurnChrome`, the relay receipt and
  `work_selection_read` carry no machine; docs/agent-place-icon-1128.md lists the server field that
  would). It was also unknown when the plan came with no Mac list.
- **Fix.** Main marks this Mac's own row in the plan's Mac list (`WorkRelayMachine.thisMac`, from
  `createOwnerRelay`'s new `thisDevice`). With several serving Macs on, the icon is this Mac when it
  is one of them; otherwise a new `macs` place, T3's generic Mac glyph with "Working on your Macs"
  ("…which are off" and dimmed when every one is off), translated into vi, ja, zh, zh-Hant. A plan
  with no Mac list is "your Macs" too. Cloud agents keep the cloud. The "Mac that served the latest
  turn" step is not built: the desktop receives no such fact today.
- **Tests.** `agent-place.test.ts` (this Mac among two; neither; all off; no Mac list; the words),
  `agent-place-icon.test.tsx` (the generic Mac and its label after the read; nothing after a failed
  read), `agent-title-place.test.tsx` (this Mac; your Macs), `relay.test.ts` (`thisMac`). The dev
  fixture (`agent-place-entry.tsx`) gained the two two-Mac assistants for the screenshots.

## 4. Pets on the MacBook

Owner: "No pets not showing on the macbook". #178 (concurrent read cancel) did not fix the installed
build.

**What this Mac shows (read-only).** This Mac is the MacBook (Mac14,2), on 0.20.55.

- `main.log` (11-23 to 11-29) has no `[Matrix] pet agent=… event=start` line at all. The stage writes
  one on every mount, and its lines pass main's closed parser (checked against
  `shared/matrix-pet-diagnostic.ts`), so the stage has not mounted here in that time.
- The window's own storage (`Partitions/matrix-ui` Local Storage) still holds pet stage positions for
  two agents (895ac081, 3e4e6736), so pets did render on this Mac before.
- `outcomes.json` holds the encrypted selection cache for all five agents. Two are longer (a pet is
  bound) and three are shorter (no pet). There is no `matrix-personal-pets` cache directory.
- The bundled sprite reader in the installed runtime decodes Gigi in 0.4 s here.
- The pet code did not change between 11-25 and the build except for #178. A gate that depends on
  this Mac's state is therefore the suspect.

**Cause (the one per-Mac gate in the pet path).** Main's pet scope (`main.ts`, `new MatrixPets`
`scope`) took the owner principal from *this Mac's executor enrollment for that agent* and refused
the read (`matrix_pet_cancelled`) unless `identity.agentPrincipal` matched the agent. The pet API
itself is portable: `account.ts` `agentPet` says "no local executor enrollment or runtime needed".
A Mac whose executor enrollment for an agent is missing, replaced or withdrawn (a cloud agent made
on another Mac, a re-enrolled default agent) therefore never got a sprite. After that rejection the
window waited for a focus or reconnect event before it read again. Live renderer state could not be
inspected: the DevTools port file is stale, and the shell has no screen-recording or accessibility
access. So this cause is the strongest one the evidence supports, not one confirmed in the live
window. The new log line below settles it on the next launch.

**Fix.**
- `matrixPetScopeOwner` (pets.ts) keeps the enrollment's owner when it is this agent's. Otherwise it
  uses the platform's principal for the signed-in person (`account.readDomain(false).principal`, the
  same `/me` source the Mac jobs and source reads use). `main.ts` reads that principal once per pet
  scope, in the background (`petOwnerPrincipal`).
- The window retries a failed pet read by itself, at 2 s, 5 s, 15 s and then every 60 s
  (`PET_READ_RETRY_MS`, `selection.ts`), instead of only at the next focus or reconnect.
- `main.log` now says why each agent's pet is or is not drawn:
  `[Matrix] pet read agent=xxxxxxxx outcome=shown|none_selected|off|asset_unavailable|visit_unavailable|no_sprite|cancelled|unavailable|failed`.
  One line is written per change (`pet-read-log.ts`).
- PETS-RETHINK (account-level pets) is a separate, later item and is not touched here.

**Tests.** `pets.test.ts` (`matrixPetScopeOwner`: the enrollment's owner, the platform owner with no
enrollment or another agent's, none while it is being read), `pet/selection.test.tsx` (two failed
reads, then the pet, with no focus event; nothing scheduled after success), `pet-read-log.test.ts`.

**Verify on the MacBook after install.** Within a few seconds of opening an agent's chat with a pet,
`grep "pet read" "~/Library/Logs/Atum Matrix Candidate/main.log"` shows `outcome=shown`, followed by
a `pet agent=… event=start` line. If the outcome is anything else, that code names the remaining
gate.

## 5. The send arrow is the default button again

Owner: "i don't like that the default send button is now the squiggly voice line - change it back".

- **Cause.** Chat parity S6 (#157) put `MatrixVoiceStart` (the waveform, styled as the round ink
  `atum-composer-send`) *in place of* `MatrixSendButton` whenever the composer was empty in a chat
  that takes voice notes.
- **Fix.** `app.tsx` always draws `MatrixSendButton`. When a voice note is possible (an empty
  composer, as before), `MatrixVoiceStart` sits beside it as a quiet ghost icon button with a tooltip,
  the same style as dictation. It is no longer the ink send circle. Recording and review are
  unchanged (`MatrixVoiceLedge`).
- **Work and the other composer.** Work's composer is the T3 guest page; the desktop does not render
  it, so there is nothing to change there. The older Hermes chat composer
  (`src/app/chat/composer/controls.tsx`) has had upstream's voice-conversation primary since the
  public snapshot. It is not the Atum chat surface, so it is left native.
- **Tests.** `app.test.tsx` voice-note test: the Send button keeps `atum-composer-send`, the voice
  note button is separate and not styled as send, and it hides while there is a draft;
  `voice-note/composer.test.tsx`.

## Screenshots

These come from the dev playground (`apps/desktop/scripts/test-build-1129-shots.mjs`) and the
place-icon fixture (`scripts/agent-place-shots.mjs`), served with `npx vite --port 5198`.

- Roster filter menu open, with "Search in" inside it and no raw row:
  [light](test-build-1129-polish/roster-filter-light.png), [dark](test-build-1129-polish/roster-filter-dark.png)
- Startup while Work is starting: the chip shows a neutral pulse, with no model name and no red mark:
  [light](test-build-1129-polish/startup-work-starting-light.png), [dark](test-build-1129-polish/startup-work-starting-dark.png)
- Once Work's providers answer, the chip shows the real model name:
  [light](test-build-1129-polish/startup-work-ready-light.png), [dark](test-build-1129-polish/startup-work-ready-dark.png)
- An icon on every agent. Six assistants: cloud; Mac mini; MacBook Air; a Mac Studio that is off;
  two Macs with this one among them (this Mac); two Macs with neither being this one (a generic Mac).
  [light](test-build-1129-polish/agent-place-light.png), [dark](test-build-1129-polish/agent-place-dark.png),
  tooltip [light](test-build-1129-polish/agent-place-tooltip-light.png), [dark](test-build-1129-polish/agent-place-tooltip-dark.png)

## Verification

| Check | Result |
| --- | --- |
| `npx vitest run src/matrix shared src/app/work src/app/shell src/lib electron/work` plus the touched electron suites | 712 files, 10,308 passed, 1 failed. The failure is `shared/setup-methods.test.ts`, which is environmental: no local Python has the gateway's deps (`dotenv`, `ruamel`), and it is untouched here |
| `tests/acp_adapter/test_atum_model_lineup.py` via `scripts/run_tests.sh` | 2 passed |
| `npm run typecheck` (boundary, renderer, consumer-browser, electron) | rc 0 |
| `npx eslint --quiet` on every changed ts/tsx file | 0 errors |
| Renderer brand gate: the three renderer Vite builds as in `build-matrix-candidate.mjs`, then `renderer-brand.mjs` | "Atum branding verified in all three desktop renderers", rc 0 |
| `python3 scripts/public_guard.py --base origin/main --head HEAD` | rc 0, PASS |

This is a public repo with free CI, so only a quick local sanity pass was run. The branch is
rebased on `origin/main` 59e8b581 (#181). The shared deps worktree got `@novnc/novnc@1.7.0` (#181's
new dependency, lock integrity checked) so that the brand build could resolve it.

## 6. Rail foot (owner, 11-29: "the avatar exactly the same size as the round buttons above it", like ChatGPT)

The account avatar is now a plain 36px circle, the same width as a destination's selected tile, with no square frame; the open account menu shows a soft ring instead. Every control in the rail's foot (the update button) becomes a visible 36px circle of the same size. Destinations above keep their tiles. Screenshots: [light](test-build-1129-polish/rail-foot-light.png), [dark](test-build-1129-polish/rail-foot-dark.png).

## 7. Rail order and the Discover name (owner, 11-29: "move Drive above Discover (Store should really be called Discover)")

The rail now reads Chats, Atum Drive, Discover, then Team space below the divider. "Store" is "Discover" everywhere on the desktop: the rail, the page title, the launcher's See all, Workplace and the unavailable message (vi Khám phá, ja 見つける, zh 发现, zh-Hant 探索). The Vietnamese glossary no longer forbids "Khám phá". Phone copy (`mobile-copy.ts`) still says Store and follows in the phone lane.
