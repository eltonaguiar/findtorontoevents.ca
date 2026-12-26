/**
 * Freshness rules for live indicators.
 *
 * A livestream can end without any server push, so cached `is_live = 1` rows
 * outlive the stream. A cached live state is only trusted for
 * LIVE_WINDOW_MINUTES since its last check; anything older is treated as
 * offline until a fresh check says otherwise.
 */

export const LIVE_WINDOW_MINUTES = 10;
export const LIVE_WINDOW_MS = LIVE_WINDOW_MINUTES * 60 * 1000;

/** Small allowance for clock skew between the browser and the API server. */
const CLOCK_SKEW_MS = 60 * 1000;

export interface CachedLivePlatform {
  platform: string;
  username?: string;
  isLive?: boolean;
  startedAt?: string;
  /** MySQL DATETIME from get_live_cached.php (server time) */
  lastUpdated?: string;
  [key: string]: unknown;
}

export interface CachedLiveCreator {
  id: string;
  name?: string;
  avatarUrl?: string;
  isLive?: boolean;
  platforms?: CachedLivePlatform[];
  [key: string]: unknown;
}

export interface StreamerLastSeenRow {
  is_live: boolean;
  last_seen_online?: string | null;
  last_checked?: string | null;
}

/**
 * Parse a server timestamp. MySQL DATETIME strings ("YYYY-MM-DD HH:MM:SS") are
 * written in server time (UTC in production) and have no zone suffix; browsers
 * would otherwise parse them as local time.
 */
export function parseServerTimestamp(value?: string | null): number | null {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed) || /GMT|UTC/i.test(trimmed);
  const normalized = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?/.test(trimmed) && !hasZone
    ? trimmed.replace(" ", "T") + "Z"
    : trimmed;
  const ts = Date.parse(normalized);
  return Number.isNaN(ts) ? null : ts;
}

/** True when a server timestamp is no older than `windowMs` (and not far in the future). */
export function isTimestampFresh(
  value?: string | null,
  nowMs: number = Date.now(),
  windowMs: number = LIVE_WINDOW_MS
): boolean {
  const ts = parseServerTimestamp(value);
  if (ts === null) return false;
  const age = nowMs - ts;
  return age >= -CLOCK_SKEW_MS && age <= windowMs;
}

/**
 * Keep only cached live rows whose `lastUpdated` is inside the live window.
 * Creators with no fresh live platform are dropped; stale platforms are removed.
 */
export function filterFreshCachedLive(
  liveNow: CachedLiveCreator[] | null | undefined,
  nowMs: number = Date.now(),
  windowMs: number = LIVE_WINDOW_MS
): CachedLiveCreator[] {
  if (!Array.isArray(liveNow)) return [];
  const result: CachedLiveCreator[] = [];
  for (const creator of liveNow) {
    if (!creator || !Array.isArray(creator.platforms)) continue;
    const freshPlatforms = creator.platforms.filter((platform) => {
      if (!platform || platform.isLive !== true) return false;
      return isTimestampFresh(platform.lastUpdated, nowMs, windowMs);
    });
    if (freshPlatforms.length > 0) {
      result.push({ ...creator, platforms: freshPlatforms });
    }
  }
  return result;
}

/**
 * A streamer is only "live now" when the row says is_live and its most recent
 * check timestamp (last_checked or last_seen_online) is inside the live window.
 */
export function isRecentlyOnlineLive(
  streamer: StreamerLastSeenRow | null | undefined,
  nowMs: number = Date.now(),
  windowMs: number = LIVE_WINDOW_MS
): boolean {
  if (!streamer || !streamer.is_live) return false;
  const timestamps = [streamer.last_checked, streamer.last_seen_online]
    .map((value) => parseServerTimestamp(value))
    .filter((ts): ts is number => ts !== null);
  if (timestamps.length === 0) return false;
  // Every provided timestamp must be inside the live window.
  return timestamps.every((ts) => {
    const age = nowMs - ts;
    return age >= -CLOCK_SKEW_MS && age <= windowMs;
  });
}

/**
 * Normalize recently-active rows so stale `is_live` flags are reported as offline.
 */
export function normalizeRecentlyOnline<T extends StreamerLastSeenRow>(
  streamers: T[] | null | undefined,
  nowMs: number = Date.now(),
  windowMs: number = LIVE_WINDOW_MS
): T[] {
  if (!Array.isArray(streamers)) return [];
  return streamers.map((streamer) => ({
    ...streamer,
    is_live: isRecentlyOnlineLive(streamer, nowMs, windowMs),
  }));
}
