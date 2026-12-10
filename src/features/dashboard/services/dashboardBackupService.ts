import { safeRead, safeReadRecord } from "@/src/shared/lib/storage";
import { STORAGE_KEYS } from "@/src/shared/constants";
import { isSafeThumbnailUrl } from "@/src/shared/lib/thumbnailUrl";
import type { DashboardSortMode, SortOrder } from "@/src/shared/types";
import type { FavoriteCacheEntry, FavoriteConfig } from "@/src/features/favorites/types";

const BACKUP_VERSION = 1;

export interface DashboardSettings {
  readonly sortMode: DashboardSortMode;
  readonly sortOrder: SortOrder;
}

export interface DashboardBackupPayload {
  readonly version: number;
  readonly createdAt: number;
  readonly data: {
    readonly favorites: FavoriteConfig[];
    readonly favoritesCache: Record<string, FavoriteCacheEntry>;
    /**
     * Optional on the way *in* only: `createBackup` always writes it, but a
     * hand-edited or foreign file need not carry it, and `parse` drops the
     * field rather than inventing a sort order the file never stated.
     */
    readonly dashboard?: DashboardSettings;
  };
}

export type ParseResult =
  { ok: true; payload: DashboardBackupPayload } | { ok: false; payload?: never };

/** True only for absolute http(s) URLs — the schemes an <a href> may safely navigate to. */
function isHttpUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * A backup file is untrusted input the user picked from disk — the only externally
 * supplied input this client-only app accepts at all, which makes it the boundary
 * that actually matters (the localStorage boundaries in favoritesService.getCache
 * and useSearch guard the same shape, but anyone who can write localStorage already
 * owns the origin).
 *
 * Two sinks, both fed straight from the cached videos:
 *   - `<a href={video.url}>` (HighlightVideoCard, VideoCard, VideoListTable) — without
 *     the `url` guard a crafted file smuggles a `javascript:` URL into the dashboard and
 *     runs script in the app origin the moment the user clicks a highlight, which is the
 *     origin whose localStorage holds the YouTube API key.
 *   - `<img src={video.thumbnailUrl}>` (same three components) — an unvalidated value
 *     here does not execute script, but it does make every dashboard render fire an
 *     outbound GET to a host the author of the backup file chose: a beacon confirming
 *     the import, with the victim's IP and User-Agent, from inside the app origin.
 *     `isSafeThumbnailUrl` (shared/lib/thumbnailUrl) admits only YouTube image hosts;
 *     the CSP (nginx header, build-time <meta> on every other target) is a second
 *     layer only.
 *
 * Genuine exports only ever contain `https://www.youtube.com/watch?v=<id>` for `url`
 * (built in trendAnalysisService) and a YouTube image thumbnail or `""`. A bad `url`
 * refuses the file whole: a link that cannot be navigated safely has no usable
 * remainder. A thumbnail off the allowlist is blanked to `""` instead (see
 * `withSafeThumbnails`) — the state a thumbnail-less video already renders in — so a
 * genuine backup is never refused over an image host. The favorites-cache read
 * boundary (favoritesService.getCache) applies the same thumbnail guard again.
 * CWE-79 (url sink) / CWE-200 (thumbnail beacon) / OWASP A03.
 */
function hasOnlySafeVideoUrls(favoritesCache: Record<string, unknown>): boolean {
  for (const entry of Object.values(favoritesCache)) {
    const videos = (entry as { videos?: unknown } | null | undefined)?.videos;
    if (videos === undefined || videos === null) continue;
    if (!Array.isArray(videos)) return false;
    for (const video of videos) {
      const candidate = video as { url?: unknown } | null | undefined;
      if (!isHttpUrl(candidate?.url)) return false;
    }
  }
  return true;
}

/**
 * Copy of `favoritesCache` with every video thumbnail that fails `isSafeThumbnailUrl`
 * blanked to `""`. Runs after `hasOnlySafeVideoUrls`, so every `videos` value is an
 * array of objects or absent. Entries without a `videos` array are passed through as-is.
 */
function withSafeThumbnails(favoritesCache: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(favoritesCache)) {
    const videos = (entry as { videos?: unknown } | null | undefined)?.videos;
    if (!Array.isArray(videos)) {
      result[key] = entry;
      continue;
    }
    const safeVideos = videos.map((video: { thumbnailUrl?: unknown }) =>
      isSafeThumbnailUrl(video.thumbnailUrl) ? video : { ...video, thumbnailUrl: "" },
    );
    result[key] = { ...(entry as object), videos: safeVideos };
  }
  return result;
}

/**
 * Read the dashboard settings out of a parsed backup, or `null` when the file
 * carries none that make sense.
 *
 * The backup is untrusted on-disk input like the rest of the file, and these
 * two values are written straight back into localStorage and into the sort
 * comparator, so they are checked against their literal unions instead of being
 * trusted from the `as` cast — the same treatment `coerceTimeFrame` /
 * `coerceSearchType` give the persisted favorite configs. An absent or
 * unrecognised pair yields `null`, which the caller reads as "this file says
 * nothing about sorting", leaving the current preference untouched.
 */
function readDashboardSettings(value: unknown): DashboardSettings | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.sortMode !== "alpha" && v.sortMode !== "velocity") return null;
  if (v.sortOrder !== "asc" && v.sortOrder !== "desc") return null;
  return { sortMode: v.sortMode, sortOrder: v.sortOrder };
}

export const dashboardBackupService = {
  createBackup(options: {
    dashboardSortMode: DashboardSortMode;
    dashboardSortOrder: SortOrder;
  }): DashboardBackupPayload {
    // Exported raw, the store could produce a file this module's own `parse()`
    // refuses: it requires `favorites` to be an array and `favoritesCache` to be
    // a plain object, and a corrupt stored value (`null`, `{}` for the list)
    // was copied through unchecked. Such a value is exported as the empty value
    // the app already reads it as, instead of making the whole file unrestorable.
    const storedFavorites = safeRead<unknown>(STORAGE_KEYS.FAVORITES, []);
    const favorites = Array.isArray(storedFavorites) ? (storedFavorites as FavoriteConfig[]) : [];
    const favoritesCache = safeReadRecord<FavoriteCacheEntry>(STORAGE_KEYS.FAVORITES_CACHE);

    return {
      version: BACKUP_VERSION,
      createdAt: Date.now(),
      data: {
        favorites,
        favoritesCache,
        dashboard: {
          sortMode: options.dashboardSortMode,
          sortOrder: options.dashboardSortOrder,
        },
      },
    };
  },

  stringify(payload: DashboardBackupPayload): string {
    return JSON.stringify(payload, null, 2);
  },

  parse(json: string): ParseResult {
    try {
      const parsed = JSON.parse(json);

      if (
        typeof parsed !== "object" ||
        parsed === null ||
        typeof parsed.version !== "number" ||
        typeof parsed.data !== "object"
      ) {
        return { ok: false };
      }

      if (!Array.isArray(parsed.data.favorites)) {
        return { ok: false };
      }

      // favoritesCache must be a plain object (Record<string, FavoriteCacheEntry>).
      // Without this guard, importing a malformed backup writes `"undefined"` to
      // localStorage via JSON.stringify(undefined) and corrupts the cache on next read.
      if (
        typeof parsed.data.favoritesCache !== "object" ||
        parsed.data.favoritesCache === null ||
        Array.isArray(parsed.data.favoritesCache)
      ) {
        return { ok: false };
      }

      if (!hasOnlySafeVideoUrls(parsed.data.favoritesCache as Record<string, unknown>)) {
        return { ok: false };
      }

      // Normalize the settings half of the file at the boundary, so no consumer
      // has to re-check what came off disk: the field is either a validated pair
      // or `undefined`, and never the raw value the file carried.
      const dashboard = readDashboardSettings(parsed.data.dashboard);

      return {
        ok: true,
        payload: {
          ...(parsed as DashboardBackupPayload),
          data: {
            ...(parsed as DashboardBackupPayload).data,
            favoritesCache: withSafeThumbnails(
              parsed.data.favoritesCache as Record<string, unknown>,
            ) as DashboardBackupPayload["data"]["favoritesCache"],
            dashboard: dashboard ?? undefined,
          },
        },
      };
    } catch {
      return { ok: false };
    }
  },
};
