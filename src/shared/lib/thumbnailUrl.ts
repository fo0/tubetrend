/**
 * Host allowlist for the thumbnail and avatar images the app renders.
 *
 * Every `<img src>` the app renders outside its own bundle is a video thumbnail or
 * a channel avatar the YouTube Data API returned. Those values are cached in
 * localStorage and travel through dashboard backup files, so by the time they are
 * rendered they are untrusted input: a tampered value pointing at an arbitrary
 * `https://` host turns every render into an outbound GET — a tracking beacon
 * carrying the viewer's IP and User-Agent — to a host the author of the data chose.
 * A scheme check alone (`http:` / `https:`) does not stop that; only a host check does.
 *
 * The YouTube Data API serves images from these hosts only:
 *   - video thumbnails: `i.ytimg.com` (older or signed variants: `i1.ytimg.com` …
 *     `i9.ytimg.com`)
 *   - channel avatars: `yt3.ggpht.com` / `yt3.googleusercontent.com` (also `yt4.`,
 *     and `lh3.` on older channels)
 *
 * Every one of them is a Google-operated image CDN that exposes no request log to
 * whoever uploaded the image, so a URL on them cannot act as a beacon. The match is
 * deliberately exact per label rather than a `*.googleusercontent.com` wildcard:
 * other subdomains of that zone serve user-controlled content (Apps Script, Sites).
 *
 * The web CSPs (`img-src` in nginx.conf, both occurrences, and in the Chrome
 * extension's `chrome-extension/manifest.json`) list the same three zones as a second
 * layer; keep all of them in step when a host is added.
 * CWE-200 (thumbnail beacon) / OWASP A03.
 */
const YOUTUBE_IMAGE_HOST_PATTERNS: readonly RegExp[] = [
  /^i\d?\.ytimg\.com$/,
  /^(?:yt|lh)\d\.(?:ggpht|googleusercontent)\.com$/,
];

/**
 * True only for an absolute `https:` URL on a YouTube image host (see above), without
 * credentials or an explicit port. Everything else — another host, `http:`,
 * `javascript:`, `data:`, protocol-relative or malformed values, non-strings — is
 * false. Callers decide what an absent value (`""` / `undefined`) means for them.
 */
export function isYouTubeImageUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  return YOUTUBE_IMAGE_HOST_PATTERNS.some((pattern) => pattern.test(url.hostname));
}

/**
 * True for the `thumbnailUrl` values a genuine cached entry can carry: absent, or a
 * YouTube image URL (`isYouTubeImageUrl`).
 *
 * The empty string must stay accepted — `analyzeVideoStats` (trendAnalysisService) and
 * `searchChannels` (channelService) fall back to `""` when the API returned no image,
 * so real entries contain it, and `<img src="">` is what the views already render for
 * those rows. Older entries may omit the field entirely.
 */
export function isSafeThumbnailUrl(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return true;
  return isYouTubeImageUrl(value);
}
