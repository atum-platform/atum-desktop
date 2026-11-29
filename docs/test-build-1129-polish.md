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
