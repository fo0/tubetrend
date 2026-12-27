# API Reference

TubeTrend communicates exclusively with the YouTube Data API v3. All calls go through `src/features/youtube/services/youtubeApiClient.ts`.

## YouTube Data API v3

### Endpoints

| Endpoint        | Method | API Cost  | Description                                                                       |
| --------------- | ------ | --------- | --------------------------------------------------------------------------------- |
| `search`        | GET    | 100 units | Search videos by keyword or channel, supports pagination via `pageToken`          |
| `videos`        | GET    | 1 unit    | Fetch video details (statistics, snippet, contentDetails) by video ID             |
| `channels`      | GET    | 1 unit    | Resolve channel ID from handle/URL/name, and read the uploads playlist ID         |
| `playlistItems` | GET    | 1 unit    | Walk a channel's uploads playlist — the 1-unit alternative to a 100-unit `search` |

Costs are declared once in `API_COSTS` (`src/shared/constants/config.ts`); `quotaService.getCost()` is typed as
`keyof typeof API_COSTS`, so adding an endpoint there is what makes it billable.

**Why `playlistItems` matters for quota:** `channelService.ts` resolves a channel (`search` and/or `channels`),
reads its uploads-playlist ID, then pages through that playlist with `playlistItems` (`maxResults: 50`, capped at
`MAX_PAGES = 100`). Each additional page costs **1** unit; paging with `search` would cost **100**. Keep new
channel-listing code on this path — swapping in a paginated `search` silently multiplies quota burn by 100×.

### Authentication

- **API Key**: User-provided via modal dialog in the UI; `verifyApiKey()` checks it with one `videos?part=id`
  lookup (1 unit) before it is stored — unknown or rejected keys keep the dialog open, an unreachable API
  offers "Save anyway"
- **Storage**: `localStorage` key `yt_api_key`
- **Daily quota limit**: 10,000 units (free tier)
- **Quota reset**: Daily at midnight Pacific Time

### Error Handling

- `YouTubeApiError` class in `youtubeApiClient.ts` wraps API errors
- Quota and key errors are recognized by YouTube's error message, not by the HTTP status: one with `quota` marks the
  quota as exhausted, one with `api key not valid` reports an invalid key
- HTTP 500/502/503/504 and a request that got no answer while online are repeated **once** after 1 s
  (`fetchWithRetry`); 5xx answers are not billed, so the repeat costs no quota. Offline and aborts are never
  retried
- All errors are caught and displayed to the user via UI components

### Quota Tracking

- `quotaService.ts` tracks usage client-side
- Per-endpoint cost accounting
- History entries with timestamp, endpoint, cost, and call context
- `quota-updated` event emitted after each API call via event bus

## Client-Side Storage (localStorage)

New storage code goes through `safeRead` / `safeWrite` in `src/shared/lib/storage.ts`; the older direct `localStorage` calls are listed in `agent_docs/key-patterns.md → Type-Safe Storage Adapter`.

### YouTube API Keys

| Key                        | Purpose                                              | Used by               |
| -------------------------- | ---------------------------------------------------- | --------------------- |
| `yt_api_key`               | YouTube API key                                      | `youtubeApiClient.ts` |
| `yt_channel_cache_v2`      | Channel ID <-> name resolution cache (TTL: 24 hours) | `channelService.ts`   |
| `yt_autocomplete_cache_v2` | Autocomplete suggestions cache (TTL: 5 min)          | `channelService.ts`   |

### Favorites & Dashboard

| Key                                  | Purpose                                       | Used by                      |
| ------------------------------------ | --------------------------------------------- | ---------------------------- |
| `tt.favorites.v1`                    | Favorites list (channels + keywords)          | `favoritesService.ts`        |
| `tt.favorites.cache.v1`              | Cached video data per favorite (TTL: 2 hours) | `favoritesService.ts`        |
| `tt.dashboard.sort.v1`               | Dashboard sort field                          | `useDashboard.ts`            |
| `tt.dashboard.sortOrder.v1`          | Dashboard sort order (asc/desc)               | `useDashboard.ts`            |
| `tt.dashboard.hiddenHighlights.v1`   | Hidden highlight video IDs                    | `hiddenHighlightsService.ts` |
| `tt.dashboard.collapsedFavorites.v1` | Favorite IDs with a collapsed video grid      | `FavoriteRow.tsx`            |

### Search & Preferences

| Key                    | Purpose                                     | Used by               |
| ---------------------- | ------------------------------------------- | --------------------- |
| `tt.search.timeframe`  | Search timeframe preference                 | `InputSection.tsx`    |
| `tt.search.maxResults` | Search max results preference               | `InputSection.tsx`    |
| `tt.search.query`      | Last search input text (restored on reload) | `InputSection.tsx`    |
| `tt.search.history`    | Search input history                        | `InputSection.tsx`    |
| `tt.lang.explicit`     | Explicit language selection                 | `i18n/config.ts` ⚠    |
| `tt.theme`             | Theme preference (light/dark/system)        | `ThemeProvider.tsx` ⚠ |
| `tt.activePage`        | Active page (dashboard/analyser)            | `App.tsx`             |
| `yt_quota_tracking`    | API quota usage tracking & history          | `quotaService.ts`     |

### Analyser

| Key                         | Purpose                                      | Used by              |
| --------------------------- | -------------------------------------------- | -------------------- |
| `tt.analyser.sortMode`      | Analyser result sort mode                    | `AnalyserPage.tsx`   |
| `tt.analyser.topN`          | Analyser top-N result count                  | `AnalyserPage.tsx`   |
| `tt.analyser.tableSort.v1`  | Result-table column sort (field + direction) | `VideoListTable.tsx` |
| `tt.analyser.lastResult.v1` | Cached last analyser result (TTL: 24 hours)  | `useSearch.ts`       |

> The tables above mirror `STORAGE_KEYS` in `src/shared/constants/config.ts` — that constant is the
> single source of truth. Adding a key there means adding a row here; a stale list here is what made
> the old `.junie/` guidelines drift (see `MEMORY.md`).

### ⚠ Keys whose literal is repeated outside `STORAGE_KEYS`

`STORAGE_KEYS` is the source of truth, but two of its values also exist as **hand-written string
literals** elsewhere. Nothing imports across those boundaries and there is no test suite to pin them,
so renaming the constant alone leaves the copies pointing at the old key — a silent behaviour
regression, not a build error (`typecheck` and `build` both stay green). Change every site listed
here in the same commit.

| Key                | Canonical declaration                                  | Duplicate literal                                                                               | Why it cannot import                                                                                                                                       |
| ------------------ | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tt.theme`         | `STORAGE_KEYS.THEME` (`shared/constants/config.ts`)    | `index.html` (inline FOUC script) and `chrome-extension/theme-init.js` (same script, extracted) | Both run **before** the React bundle loads, so they cannot import a module. Breaking them re-introduces the dark/light FOUC flash.                         |
| `tt.lang.explicit` | `STORAGE_KEYS.LANGUAGE` (`shared/constants/config.ts`) | `LANG_STORAGE_KEY` in `src/i18n/config.ts` (own `export const`, same literal)                   | Could import, but does not — `i18n/config.ts` is the i18next bootstrap and keeps its detector key local. Drift silently resets the user's language choice. |

`chrome-extension/theme-init.js` re-implements the `index.html` script as an external file
(Manifest-V3 CSP, see `agent_docs/platform_builds.md → Chrome Extension`): the logic is identical, the
text is not, so a change to the logic of one must be mirrored in the other. Every other key in the
tables above is read only through `STORAGE_KEYS`.

#### A third site moves with the `index.html` script: the CSP hash

`nginx.conf` pins that inline block by its sha256 in `script-src` instead of allowing
`'unsafe-inline'` — **twice**: once in the `server` block and once again in `location /assets/`,
because an `add_header` in a child block replaces the parent's headers. The hash covers the exact
text between `<script>` and `</script>`, which Vite copies verbatim into `dist/index.html`, so any
edit to that block — a reformat or a changed comment included — invalidates both entries.
`typecheck` and `lint` stay green, but `npm run build` fails: `cspMetaPlugin` in `vite.config.ts`
hashes the inline scripts of the built `index.html`, compares them with the `'sha256-…'` entries
`nginx.conf` pins and stops with the hash to paste in. Update both lines in the same commit; the
same value by hand:

```bash
node -e "const f=require('fs'),c=require('crypto');const b=f.readFileSync('dist/index.html','utf8').match(/<script>([\s\S]*?)<\/script>/)[1];console.log('sha256-'+c.createHash('sha256').update(b,'utf8').digest('base64'))"
```

Every target built from `dist/` carries that hash: the build copies the `nginx.conf` policy into
`dist/index.html` as a `<meta http-equiv="Content-Security-Policy">` (minus `frame-ancestors`,
which a meta element cannot deliver), so the Capacitor APK and a plain static hosting of `dist/`
enforce it without nginx. `scripts/build-extension.mjs` replaces the inline block with
`theme-init.js` for the Chrome Extension, where the hash entry is simply unused. Only the dev
server gets no policy — the plugin runs on `build` alone. Detail:
`agent_docs/platform_builds.md → Content-Security-Policy per target`.

<!-- Generated by claude-code-optimizer v1.48.0 -->
