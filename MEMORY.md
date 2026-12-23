# Memory

Session-spanning project knowledge. **Read at session start, update during work.**

## Architecture Decisions

- **A due review needs no request (decided with optimizer v1.104.3, 2026-12-23)** — a full review runs before a push that runs CI, in orchestrator mode once per milestone over the combined diff; any further review only on request. The `done` skill never starts one. Rule: `agent_docs/review_process.md → Core Rules` 1.

- **Commit style is Conventional Commits** — `type(scope): description`, per CLAUDE.md → Git Conventions and all of the git history. Do not reintroduce CONTRIBUTING.md's old prose style (`Add feature X`). (2026-08-02)

- **GitNexus is retired (owner decision, removed 2026-09-23 with optimizer v1.49.0)** — its skills, its policy doc under `agent_docs/` (offloaded from CLAUDE.md on 2026-07-26), the commit-time guard hook and the `AGENTS.md` policy mirror are gone; `AGENTS.md` is a pointer to CLAUDE.md. Do not re-add a GitNexus policy, skill or hook. The `.gitnexus` ignore entries left in `.dockerignore`, `.prettierignore` and `eslint.config.js` are inert; removing them is a quality-config edit for the owner. `.gitignore` no longer lists `.gitnexus/` — a leftover local index is deleted, never committed. (2026-09-23)

- **`.junie/` is removed and gitignored (owner decision)** — the JetBrains Junie guidelines had drifted (documented localStorage keys `tt.theme.explicit` / `tt.quota.tracking`, while `src/shared/constants/config.ts` defines `tt.theme` / `yt_quota_tracking`). Agent guidance lives in CLAUDE.md + `agent_docs/` only. Do not reintroduce `.junie/` or reference it in docs. (2026-08-02)

- **Electron desktop target removed (owner decision, 2026-10-18, #591, ADR-0002)** — `electron/`, both `electron-builder*.json`, the Chromebook `.deb`, the `electron:*` / `build:win` / `build:chromebook` scripts and `scripts/generate-icon.mjs` + `build/icon.png` are gone; `electron-release.yml` became `release.yml` (extension zip + Android APK + GitHub Release on every push to `main`). ChromeOS is served by the Capacitor APK. Do not reintroduce Electron or electron-builder.

- **Android backup is off (owner decision, 2026-12-10, #661)** — `allowBackup="false"` plus `data_extraction_rules.xml` / `backup_rules.xml` that exclude every storage domain, because the WebView's `localStorage` holds the user's YouTube API key. Favorites are not restored after a reinstall or device change; the in-app JSON backup is the way. Do not switch it back on. Detail: `agent_docs/platform_builds.md → Capacitor`.

- **Allowlist = one `mcp__<server>__*` glob per spelling (owner decision)** — 16 redundant per-tool entries were pruned from `.claude/settings.json`; only the three Claude-Code-Remote globs and `mcp__github__(un)subscribe_pr_activity` remain (the latter two only because no `mcp__github__*` glob exists). Self-heal by _appending_ a missing glob. Do not re-add per-tool entries a glob already matches, and never write a `deny`/`ask` block. Full rule: `agent_docs/mcp_catalog.md → Allowlist shape`. (2026-08-02)

## Gotchas & Pitfalls

- **Tailwind v4 migration (2026-02)** — Tailwind CSS was migrated from v3 (PostCSS plugin + tailwind.config.js) to v4 (@tailwindcss/vite plugin). Both `tailwind.config.js` and the empty `postcss.config.js` were deleted (postcss devDependency removed in PR #142). Dark mode now uses `@custom-variant dark` in CSS instead of `darkMode: 'class'` in config. (updated 2026-05-24)

- **Lucide React 1.x breaking change** — Lucide React migrated from 0.x to 1.x. Some brand icons (YouTube, GitHub) were removed in v0.577+ and replaced with custom SVG components. Check for removed icons when updating. (2026-04-03)

- **Vite 8 + Rolldown migration (2026-04)** — Vite 8 replaces Rollup with Rolldown. `rollupOptions` still works via compatibility layer but is deprecated; `vite.config.ts` no longer sets it since the Electron target was removed (2026-10-18). Build time dropped from ~7s to ~1s. (2026-04-06)

- **`brace-expansion` override must be per-major, never a flat `^5` (2026-08-11)** — v5 is ESM-only and dropped the CommonJS default export, which `minimatch@3` (`require("brace-expansion")`) needs. A global `"brace-expansion": "^5"` override therefore crashes every tool carrying an old minimatch: ESLint died with `TypeError: expand is not a function`. The override is now keyed per major (`brace-expansion@1` → `^1.1.12`, `@2` → `^2.0.2`, `@3` → `^3.0.1`, `@4` → `^4.0.1`), which stays above the CVE-2025-5889 ReDoS fix in every branch without changing any package's API. Do not collapse it back to a single range. (2026-08-11)

- **ESLint suppressions need a reason, and `exhaustive-deps` is not always right (2026-08-11)** — this codebase leans on cache-buster dependencies (`cacheTick`, `hiddenTick`, `i18n.resolvedLanguage`, refresh tokens): counters listed in a dep array but never read in the body, because the memo/effect reads `localStorage` imperatively. `exhaustive-deps` calls those "unnecessary" — removing them freezes stale data on screen. Every such site carries an `// eslint-disable-next-line react-hooks/exhaustive-deps` with the reason above it. Never strip one without checking what the imperative read is. (2026-08-11)

- **`InputSection.handleFocus` reopens a dropdown on _any_ focus, programmatic ones included (2026-08-24)** — the input's `onFocus` opens the history list (empty input) or the channel suggestions (≥2 chars), so a bare `searchInputRef.current.focus()` immediately reopens the dropdown the caller just closed. `refocusSearchInput()` exists for that: it raises `suppressFocusOpenRef` around the `.focus()` call, which `handleFocus` checks first. Native `focus()` dispatches `focusin` synchronously, so the flag is still up when React's handler runs. Never call `.focus()` on that input directly.

- **Capacitor 9 needs Node 24 and a migrated `android/` (2026-12-09)** — `@capacitor/cli` 9 has `engines.node >=24` (`npx cap` exits 1 on Node 22), which is why Node 24 is pinned in every workflow, the Dockerfile and `engines`. The package bump alone is not the migration: `npx cap migrate` also rewrites the Gradle files, the wrapper (Gradle 9.8.2, AGP 9.4.1), SDK 37 / minSdk 26 and `MainActivity` (edge-to-edge). No PR check builds the APK — only `release.yml` on `main` and the dispatch-only `android-release.yml` run `./gradlew`. Detail: `agent_docs/platform_builds.md → Capacitor`.

- **The web CSP has one source, and the build checks its hash (2026-12-10, #661)** — `cspMetaPlugin` in `vite.config.ts` copies the `nginx.conf` policy (minus `frame-ancestors`) into `dist/index.html` as a `<meta http-equiv>`, so the APK, the extension and static hosting enforce it too. `npm run build` fails when the inline script in `index.html` no longer hashes to the `'sha256-…'` pinned in `nginx.conf`, or when the two `nginx.conf` occurrences differ — the error prints the hash to paste. Do not copy the policy into the plugin. Never checked on an Android device. Detail: `agent_docs/platform_builds.md → Content-Security-Policy per target`.

- **TypeScript 6 defaults changed (2026-04)** — TS 6 changes many defaults (types=[], esModuleInterop=true, noUncheckedSideEffectImports=true). Our tsconfig explicitly sets most values so impact was minimal. `baseUrl` is deprecated in TS 6 — removed it since paths already use `"./"` prefixes. (2026-04-06)

## Working Context

## Failed Approaches

## External Dependencies

- **YouTube Data API v3 quota** — Free tier is 10,000 units/day. Search costs 100 units, videos/channels cost 1. Quota resets at midnight Pacific Time. The app tracks usage client-side in localStorage. (2026-04-03)

## User Preferences

## Archive

- `agent_docs/memory_archive/2026-12.md` — the superseded "review is on-demand only" decision of 2026-08-02 (archived 2026-12-23)
