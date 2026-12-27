# Refactoring Guidelines

Refactoring does NOT happen automatically. Only when:

- Explicit user request
- Repeated code smells across multiple files in review
- Feature implementation is significantly hindered by code structure
- A change needs room in a file that is past its length (_Growth_)

## Growth

Owner's rule: a file past `Max file length` (CLAUDE.md → _Coding Conventions_, or the file it points at), or one the change would push past it, takes no new code. Where the repo names two numbers, the lower one counts.

- **New behavior goes into a file of its own**; the old one gets only the lines that wire it in. Where a repo rule names one file as the only home of such code, a module beside it that it re-exports belongs to that home.
- **It has to sit inside?** Then a cohesive part of at least the same size moves out first, unchanged and as its own commit.
- **Not growth:** a fix in the code that is there, the wiring, a rename. **Exempt:** generated files, lockfiles, data, schema and translation tables, append-only migration lists, and a file the repo exempts by name and reason; a list of oversized files or split candidates exempts nothing.
- **Test files, and test modules inside a source file,** follow `agent_docs/review_process.md → Test execution constraints` instead: a case for a unit the file already covers goes in at any length, a new unit gets its own file.

## Principles

1. **No over-engineering** — Only refactor what provides measurable benefit
2. **AI-optimized structure** — Code is primarily maintained by AI agents:
   - Explicit > implicit (easier for AI to parse)
   - Focused files — the split threshold is the one in CLAUDE.md _Coding Conventions_ (`Max file length`); override per-project when justified, never in the change that needs the room
   - Descriptive names > clever abstractions
   - An existing pattern is a precedent only where it keeps this repo's documented rules and the owner's latest request — copy none that breaks them
   - Inline comments for non-obvious decisions (AI has no project history context)
3. **Follow framework idioms** — the project's stack already has an answer; a custom abstraction has to beat it on this repo's terms
4. **Incremental** — Small chunks; in orchestrator mode each passes its scoped checks and each milestone the full review cycle (orca contract 13)
5. **Extract, don't abstract** — Prefer extracting into focused files over building abstract base classes
6. **Verify** — Every refactoring step must pass its checks before the next one begins: the blast radius per chunk, the full chain per milestone (orca contract 13)

## Known Refactoring Targets

Current line counts: `find src -name '*.ts*' | xargs wc -l | sort -rn`. The five file splits below are tracked in issue #512 (`FavoriteRow.tsx` in #126), the missing test coverage in #463.

- **`InputSection.tsx`** — the second-largest file in `src/`, after `FavoriteRow.tsx`. Search form, autocomplete, search history, timeframe/max-results controls and their `localStorage` persistence in one component. Split candidates: a `useSearchHistory()` hook and a separate autocomplete dropdown component.
- **`FavoriteRow.tsx`** — the largest file in `src/`. God component handling data fetching, caching, UI menus, state management and event handling, with 6 interdependent `useEffect` hooks plus refs for synchronization. Should be split into sub-components (`FavoriteRowHeader`, `FavoriteRowMenus`, `FavoriteRowVideos`) and a custom `useFavoriteRowData()` hook that absorbs the effect chain.
- **`ApiQuotaIndicator.tsx`** — quota badge, history panel and time-window selection in one file. The window/aggregation math is pure and extractable into a service, which would also make it the first easily testable target here.
- **`AnalyserPage.tsx`** — page shell plus sort/topN state, export handlers and clipboard handling. Extract the export + copy-all actions.
- **`channelService.ts`** — crossed the 500-line bar in #486. Its two near-identical cache layers (channel cache and autocomplete cache) are folded into one generic TTL-cache helper both instantiate, `ttlCache.ts` (#633), which also makes the cache behavior testable without a network stub; the persisted entry shapes are unchanged. Still over the bar. Five exports have to survive any split: `searchChannels`, `findChannelInfo`, `getVideosFromChannel` plus the two pure helpers `getChannelQueryType` and `extractChannelIdentifier`.
- **No test coverage** — no test framework is configured. Critical services (`favoritesService`, `trendAnalysisService`, `quotaService`, `eventBus`, `storage`) would benefit from unit tests; priority order in `agent_docs/testing.md`.

### Resolved — do not re-open

These were listed as targets in earlier revisions and are fixed in the code. Re-adding them wastes a review cycle.

- ~~**Duplicate event listener patterns**~~ — every `EventMap` key now goes through `eventBus.on()` / `useEventBus()`. The remaining raw `window.addEventListener` calls are native events (`storage`, `scroll`, `resize`, `mousemove`). Closed as BACKLOG #11 (2026-05-23).
- ~~**Hard-coded German strings in API client**~~ — `youtubeApiClient.ts` carries no German strings; user-facing text is i18n-keyed.
- ~~**Magic numbers in trend analysis**~~ — `trendAnalysisService.ts` declares named constants (`VELOCITY_WEIGHT`, `ENGAGEMENT_WEIGHT`, `VELOCITY_EXTREME_VPH`, …) at module top.
- ~~**Module-level API key state**~~ — `localStorage` is now the single source of truth; the module-level mirror is gone (see the comment above `setApiKey`).
- ~~**`DashboardPage.tsx` (~932 lines)**~~ — split in #471 into six components under `src/features/dashboard/components/` and four hooks under `src/features/dashboard/hooks/` (`useDashboardFilters`, `useHighlightsCopyAll`, `useUndoHiddenHighlight`, `useQuickJumpFocus`). The page is the composition root.

<!-- Generated by claude-code-optimizer v1.111.0 -->
