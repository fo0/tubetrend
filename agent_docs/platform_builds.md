# Platform Builds & Development Notes — Detail

Offloaded from `CLAUDE.md` (2026-07-26, extended 2026-08-14) per `agent_docs/context_budget.md` ladder step 8 / 10. CLAUDE.md keeps the load-bearing development notes (the two toolchain traps under _Coding Conventions_) and a one-line stack summary; the full tech-stack table and the per-platform detail live here.

TubeTrend ships one web build (`dist/`) that every other target wraps. Nothing under `src/` is platform-specific.

## Tech stack (full table)

| Component       | Technology                         | Version   |
| --------------- | ---------------------------------- | --------- |
| Language        | TypeScript (strict)                | ~6.0.3    |
| UI Framework    | React                              | ^19.2.7   |
| Build Tool      | Vite (+ `@vitejs/plugin-react`)    | ^8.4.1    |
| Styling         | Tailwind CSS (`@tailwindcss/vite`) | ^4.3.1    |
| i18n            | i18next + react-i18next            | ^27 / ^18 |
| Icons           | Lucide React                       | ^1.89.0   |
| Runtime         | Node.js                            | 24+       |
| Package Manager | npm (lockfile v3)                  | —         |
| Formatter       | Prettier (pinned, no caret)        | 3.10.2    |
| Linter          | ESLint 10 flat config              | ^10.16    |
| Test Framework  | none (Vitest recommended)          | —         |

Distribution wrappers: Capacitor ^9 (Android / ChromeOS), a Manifest-V3 Chrome extension and a multi-stage
Docker image — all wrapping the same `dist/`. The Electron desktop target was removed on 2026-10-18 (#591).

## Commands

```bash
# Capacitor (Android APK for ChromeOS)
npm run cap:sync          # Build + sync to Android project
npm run cap:open          # Open android/ in Android Studio (no build)
npm run cap:build         # Build + sync + assemble release APK
npm run cap:build:debug   # Build + sync + assemble debug APK

# Chrome Extension
npm run build:extension   # Build to dist-extension/

# Docker
docker-compose up         # Run production image at http://localhost:8889
```

## TypeScript configuration quirks

- `moduleResolution: "bundler"` + `allowImportingTsExtensions: true` (Vite-style).
- If adding tooling that assumes Node-style resolution (older Jest, ts-node), additional config may be needed.
- `noUnusedLocals` and `noUnusedParameters` are enabled — unused variables are type errors, not warnings.
- TypeScript 6 changed defaults; `baseUrl` is deprecated and was removed from `tsconfig.json`.

## i18n details

- Full translations: `en`, `de`.
- Supported with fallback to `en`: `fr`, `es`, `it`, `pt`, `nl`, `pl`, `tr`, `ru`, `ja`, `zh`, `ko`.
- Detection order: `localStorage` → `navigator` → `htmlTag`.
- Translation namespace: `common` (single namespace).

## Docker

- Multi-stage: `node:24-alpine` (builder) → `nginx:alpine` (runner).
- Git info passed as build args (`GIT_COMMIT_HASH`, `GIT_BRANCH`).
- Published image: `ghcr.io/fo0/tubetrend:latest`.
- Port mapping: container `80` → host `8889`.

## Capacitor (Android / ChromeOS)

- **The ChromeOS target** — a native Android APK that runs on ChromeOS via ARCVM.
- **Zero changes to `src/`** — wraps the same `dist/` web build output.
- **Toolchain prerequisites** — unlike every other target, the `cap:build*` scripts need more than Node:
  **JDK 21 (Temurin)** and the **Android SDK** (`ANDROID_HOME`), because the last step is a Gradle
  build inside `android/`. `.github/workflows/android-release.yml` sets both up via
  `actions/setup-java@v5` (`java-version: "21"`) and `android-actions/setup-android@v4`; the same
  requirement applies to the `build-android` job in `release.yml`. Without them
  `npm run cap:build:debug` fails at `./gradlew`, not at the Vite build.
- **Capacitor 9 toolchain** — `@capacitor/cli` 9 declares `engines.node >=24`, so every `npx cap …`
  call (the `cap:*` scripts, `release.yml`, `android-release.yml`) needs Node 24; on Node 22 the CLI
  exits 1 before it syncs anything. `android/` follows the Capacitor 9 template: Gradle wrapper
  9.8.2, Android Gradle Plugin 9.4.1, `compileSdkVersion` 37 and `minSdkVersion` 26 (Android 8.0)
  in `android/variables.gradle`, JDK 21 unchanged. `app/build.gradle` sets `targetSdkVersion` from
  `variables.gradle` (37) explicitly instead of relying on the AGP 9 default. `MainActivity` calls
  `EdgeToEdge.enable(this)`. The release build type keeps R8 off (`minifyEnabled false`, as before
  the migration) although the Capacitor 9 template turns it on: no CI job builds the release
  variant, so enabling R8 needs its own change with `assembleRelease` and a device test. The
  wrapper pins `distributionSha256Sum`. A Capacitor major is migrated with
  `npx cap migrate`, not by bumping the three packages alone — the Gradle files, the wrapper and
  `MainActivity` change with it.
- **ChromeOS-optimized `AndroidManifest.xml`** — resizable activity, freeform window support.
- **No backup, no device transfer (#661)** — the WebView's `localStorage` holds the user's YouTube
  API key next to the favorites, so nothing of the app's data may leave the device.
  `AndroidManifest.xml` sets `android:allowBackup="false"` (Auto Backup, `adb backup`) and points
  `android:dataExtractionRules` (Android 12+) and `android:fullBackupContent` (Android 6–11) at
  `res/xml/data_extraction_rules.xml` / `res/xml/backup_rules.xml`, which exclude every storage
  domain from cloud backup **and** device-to-device transfer — on Android 12+ `allowBackup="false"`
  alone does not reliably stop a transfer. Consequence: favorites and settings do not come back
  after a reinstall or on a new device; the in-app dashboard backup (JSON export / import) is the
  way to move them. Keep the three places in step, and do not switch `allowBackup` back on.
- **Icon** — the launcher icons are the committed `mipmap-*` resources under `android/app/src/main/res/`.
- **Signing** — currently unsigned (debug key). Production Play Store distribution requires a signing keystore.

## Chrome Extension

- **Tab-based approach** — clicking the extension icon opens TubeTrend in a new Chrome tab.
- **Zero changes to `src/`** — wraps the same `dist/` output.
- **Manifest V3** — background service worker, no inline scripts (CSP-compliant).
- **CSP compliance** — the inline FOUC-prevention script is extracted to an external `theme-init.js`.
- **Explicit `content_security_policy.extension_pages`** (`chrome-extension/manifest.json`) — mirrors
  the `nginx.conf` policy the Docker target serves for the same `dist/`, minus the inline-script hash
  (the extension has no inline script). Manifest V3's implicit default only covers `script-src` /
  `object-src`; without this entry the extension page placed no limit on `connect-src` or `img-src`,
  so the outbound-request restrictions the web target enforces were simply absent here. Keep it in
  step with `nginx.conf` — a new outbound host added there but not here still builds and still
  passes every check, and only fails at runtime in the loaded extension, where nothing in CI looks.
  Verified against a real `npm run build:extension`: the patched `dist-extension/index.html` carries
  no inline script (`theme-init.js` and the Vite bundle are both `'self'`), so `script-src 'self'`
  needs no hash entry the way `nginx.conf` does.
- **Declared permissions — exactly one: `tabs`** (`chrome-extension/manifest.json`). `background.js`
  calls `chrome.tabs.query({})` to find an already-open TubeTrend tab and focus it instead of opening
  a duplicate; without the permission that query returns tab objects with no `url`, so the lookup
  silently fails and every click opens a new tab (#351). `chrome.tabs.create` / `.update` and
  `chrome.windows.update` need no permission of their own. Keep the list at one entry — the store
  review surfaces every added permission to users, and no other Chrome API is used.
- **Assembled, not hand-maintained** — `scripts/build-extension.mjs` copies `dist/` plus the three
  files in `chrome-extension/` (`manifest.json`, `background.js`, `theme-init.js`) into
  `dist-extension/` and rewrites `index.html`. A new source file there must be added to that copy list.
- **Build** — `npm run build:extension` produces `dist-extension/`.

## Content-Security-Policy per target

One policy, written once: the `Content-Security-Policy` header in `nginx.conf`.

| Target                        | Where the policy comes from                                           |
| ----------------------------- | --------------------------------------------------------------------- |
| Docker / nginx                | the response header, plus the identical `<meta>` in `dist/index.html` |
| Capacitor APK, static `dist/` | the `<meta http-equiv>` the build injects into `dist/index.html`      |
| Chrome extension              | `content_security_policy` in the manifest, plus the same `<meta>`     |
| Dev server (`npm run dev`)    | none — the React Fast Refresh preamble is an inline script            |

- **`cspMetaPlugin` (`vite.config.ts`, `apply: "build"`)** reads the header value out of
  `nginx.conf`, drops the directives a meta element cannot deliver (`frame-ancestors`,
  `report-uri`, `sandbox`) and writes the rest into the built `index.html`, directly after the
  charset declaration. The policy is not repeated in the plugin — change it in `nginx.conf` (both
  occurrences) and, for the extension, in `chrome-extension/manifest.json`.
- **The build is the hash check.** The plugin hashes every inline script of the built `index.html`
  and fails when the result is not exactly the `'sha256-…'` set in `nginx.conf`, or when the two
  `nginx.conf` occurrences differ.
- **No anti-framing outside nginx.** `frame-ancestors` only works as a header, so a static host
  that serves `dist/` without its own `X-Frame-Options` / `frame-ancestors` header can still be
  framed. The APK and the extension page are not embeddable by a web page in the first place.
- **Capacitor bridge** — by the Capacitor 9 source (`Bridge.loadWebView`, `JSInjector`) the policy
  does not reach it: the bridge is injected through `WebViewCompat.addDocumentStartJavaScript`, by
  the WebView and not as a `<script>` element of the page, and the fallback for old WebViews writes
  an inline script directly after `<head>`, ahead of the meta element, where the policy does not
  apply yet. The app imports no Capacitor plugin. Checked in headless Chromium (static server
  without headers, the fallback injection simulated, the unpacked extension): no violation on load,
  theme script runs, an injected inline script and a foreign `fetch` / image are blocked.
  **Not checked on an Android device** — no CI job or local run starts the APK.

## Build info

`vite.config.ts` injects a `__BUILD_INFO__` global with `version` (date-based `YYYYMMDD-HHMM`), `commitHash`, `branch` and `buildDate`.

<!-- Generated by claude-code-optimizer v1.100.0 -->
