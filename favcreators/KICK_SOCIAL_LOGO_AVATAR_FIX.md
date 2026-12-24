# Fix: Kick social-share card persisted as a creator avatar

Date: 2026-12-24
Scope: `favcreators/src/utils/avatarGrabberV4.ts`, `favcreators/src/utils/multiAvatarFetcher.ts`, plus the live-only source ports listed below.

## Defect

Adding a Kick creator whose channel has no profile picture could persist
`https://kick.com/img/kick-social-logo-1200x630.png` (or `…-1600x840.png`) as the creator's
`avatarUrl`. That image is Kick's Open Graph / Twitter share card, not an avatar: it is the
`og:image` of a Kick channel page, so any HTML-scrape or proxy path that fell back to page
metadata could return it.

The value then round-tripped through save → load, so the card sat behind an avatar image that
never self-corrected: nothing in the app re-derives a non-empty `avatarUrl`.

## Fix (two parts, one shared gate)

1. **`isDefaultAvatar()` learns the real pattern.** `/kick-social-logo/i` added to the default
   pattern list alongside the existing Twitch / generic defaults. The function is now
   `export`ed so `validateImageUrl()` and `multiAvatarFetcher` share one definition.

2. **`fetchKickAvatar()` cannot return a default.** Both return sites (direct
   `/api/v1/channels/<user>` fetch and the proxy/JSON fallback) now pass the candidate through
   a new local `acceptAvatarUrl(strategy, raw)`, which rejects non-strings, non-`http` values
   and anything `isDefaultAvatar()` matches, and logs
   `[V4] <strategy> returned default avatar, skipping` on rejection. A rejected or `null`
   `profile_pic` returns `null` so the caller falls through to the next strategy — the same
   contract `fetchTwitchAvatar` already had. No third behaviour was invented.

3. **`validateImageUrl()`** starts with `if (isDefaultAvatar(url)) return false;`, so no
   strategy's result can be accepted as a validated avatar image while matching a default.

4. **`multiAvatarFetcher.addAvatar`** replaced its hand-rolled
   `url.includes("default-avatar") || url.includes("placeholder")` skip list with
   `isDefaultAvatar(url)` — a strict superset (adds `user-default-pictures`, `default.*profile`,
   `no-profile`, `avatar-default`, `kick-social-logo`), so nothing that was skipped before is
   now accepted.

## Live-only features ported before rebuilding

The repo checkout was behind production. Rebuilding as-is would have **regressed** live
behaviour, so the live bundle was ported first (9 items):

1. `src/utils/parseSocialUrl.ts`: YouTube `/user/` branch, Reddit, Spotify, `twitter.com`/`x.com`
   → `https://x.com/<user>`, Twitter checked before Kick/Twitch.
2. The same logic in `src/App.tsx`'s inline `parseSocialUrl`.
3. `src/types.ts`: `Platform` gains `| "reddit"`.
4. `src/App.tsx`: schemeless `tiktok.com/@x` fallback (`tiktok\.com+\/?@`).
5. `ALWAYS_LIVE_PLATFORMS` / `QUICK_ADD_NAME_PLATFORMS` consts replacing inline arrays.
6. `name:platform` parsing with `platform:name` reversal support.
7. `Couldn't parse a supported profile…` error message, guarded by
   `accounts.length === 0 || name.includes("/")`.
8. `quickAddUpdate` type gains `"warning"` + the amber warning style and `"⚠ "` prefix.
9. Guest load merges the server list with in-memory state instead of replacing it
   (`serverIds` set-difference + `clearLiveStates`), so a guest's just-added creators survive
   the first server fetch.

**One deliberate deviation.** Live's `App.tsx` inline parser has a trailing
`if ((c === "twitter.com" || c === "x.com") && d.length > 1)` branch returning
`https://twitter.com/<user>`. It is unreachable: the earlier Twitter check with `d.length < 2 →
return null` already handles both hosts, so the trailing branch can never fire and its URL is
never produced. Not ported — dead code, not behaviour.

Also fixed while porting: the repo source's onboarding modal said "for a while" while the
**committed** bundle and production both say "for a couple of days". The source had drifted
behind its own build; corrected to match production.

## Verification

### Unit test — `favcreators/scripts/test-default-avatar.mjs`

Node-only, no new dependencies (esbuild bundles the TS module into a temp dir, `fetch` stubbed).
Run from `favcreators/`: `node scripts/test-default-avatar.mjs`.
`AVATAR_GRABBER_ENTRY=<path>` points it at a different implementation.

Before the fix (HEAD source + `export` keyword only):

```
6/9 checks passed          exit 1
FAIL  kick social logo (1200x630) is a default avatar
FAIL  kick social logo (1600x840) is a default avatar
FAIL  kick social logo is never returned as an avatar
      fetchKickAvatar returned 'https://kick.com/img/kick-social-logo-1200x630.png'
```

After the fix:

```
ok   kick social logo (1200x630) is a default avatar
ok   kick social logo (1600x840) is a default avatar
ok   real kick profile picture is NOT a default avatar
ok   kick default-avatar.webp is a default avatar
ok   twitch user-default-pictures is a default avatar
ok   real twitch profile picture is NOT a default avatar
[V4] Kick-APIv1:tonyrobbins returned default avatar, skipping
ok   kick social logo is never returned as an avatar
ok   real kick profile_pic is returned
ok   null kick profile_pic yields null
9/9 checks passed          exit 0
```

### Bundle parity vs production

`npx tsc -b` → clean. `npm run build` → `docs/assets/main-CmIAOkyo.js`, 571,544 B
(live `main-DF_ZQ_dn.js` 565,358 B; previous committed bundle 562,538 B).

Literal-level comparison using the TypeScript parser (`ts.createSourceFile`, `ScriptKind.JS`,
counting `StringLiteral`, `NoSubstitutionTemplateLiteral`, `TemplateExpression` and
`RegularExpressionLiteral`), 0 parse errors on both sides:

| metric | live | new |
|---|---|---|
| distinct literals | 3,762 | 3,802 |
| total literals | 11,205 | 11,384 |
| live literals not covered | — | **12** |

The 12 remaining live-only entries are all explained:

- 6 are platform-name counts (`kick` 32→29, `twitch` 33→30, `youtube` 39→36, `tiktok` 40→39,
  `instagram` 27→26, `twitter` 8→7) — hoisting `ALWAYS_LIVE_PLATFORMS` /
  `QUICK_ADD_NAME_PLATFORMS` into consts collapses repeated inline arrays. Every live platform
  array shape is present in the new bundle with identical membership; only multiplicity differs.
- `'twitter.com'` 3→2, `'x.com'` 3→2 and `'https://twitter.com/${}${}'` 1→0 — the unreachable
  branch above.
- `'default-avatar'` 1→0 and `'placeholder'` 3→2 — the replaced substring skip list, now
  subsumed by the stricter `isDefaultAvatar` alternation (superset).
- `'/'` 103→102 — incidental; `split("/")` 35 vs 34.

Feature spot counts (`grep -o -F | wc -l`):

| token | live | new | note |
|---|---|---|---|
| `reddit.com` | 6 | **6** | ported |
| `old.reddit.com` | 2 | **2** | ported |
| `open.spotify.com` | 5 | **5** | ported |
| `https://x.com/` | 2 | **2** | ported |
| `kick-social-logo` | 0 | **1** | the fix |
| `returned default avatar, skipping` | 1 | **2** | the fix (Kick site) |
| `ttm=` | 1 | 0 | minifier renamed the local (`const y=Ht.trim(),w=/^(?:https?:\/\/)?(?:www\.)?tiktok\.com+\/?@…/`) — the code is present |

Platform pickers unchanged: `label:"Twitter"` 1/1, no `label:"Reddit"` in either bundle, no
Reddit added to any picker array.

**Verdict: deploying this bundle keeps every live-only feature.** The one observable difference
is the added Kick default-avatar rejection.

## Where the poisoned avatars live (read-only)

Persistence chain: `handleQuickAdd` → `getBestAvatar` → `grabAvatarV4` → `fetchKickAvatar` →
`ensureAvatarUrl` (fills only when empty) → `saveCreatorsToBackend` → `POST save_creators.php`.

`save_creators.php:119` upserts `user_lists (user_id, creators)` as **one JSON blob per user** —
so a poisoned value lives in `user_lists.creators[].avatarUrl` for every affected user row.
Only when `user_id === 0` does the same script also upsert the shared `creators` table
(`avatar_url`, `selected_avatar_source`, lines ~150-152), so guest-list rows can carry it too.
`get_my_creators.php:62` reads `user_lists` first and only falls back to
`creators WHERE in_guest_list = 1` (~line 206).

**Nothing re-derives a non-empty `avatarUrl`.** The periodic backfill loop (`App.tsx`
~1240-1275, every 600 s) only refetches for guests or for `dicebear.com` avatars with no
`selectedAvatarSource`. A persisted Kick logo therefore does **not** self-heal.

**A one-off backfill is required** for rows already poisoned: scan
`user_lists.creators[].avatarUrl` and `creators.avatar_url` for `/kick-social-logo/i`, clear the
value (optionally also clear `selected_avatar_source` so the next client refetch repopulates it).
`handleRefreshAvatar` (~3185) and the bulk avatar-fix path are the manual per-creator routes.
Without a backfill, existing affected creators keep showing the share card until the user
manually refreshes that avatar — new adds are fixed by this change.

## Files changed

- `src/utils/avatarGrabberV4.ts` — `isDefaultAvatar` export + `kick-social-logo` pattern,
  `acceptAvatarUrl`, both `fetchKickAvatar` return sites, `validateImageUrl` gate
- `src/utils/multiAvatarFetcher.ts` — `isDefaultAvatar` in the skip list
- `src/utils/parseSocialUrl.ts`, `src/App.tsx`, `src/types.ts` — live-only ports (above)
- `scripts/test-default-avatar.mjs` — the unit test
- `docs/assets/main-CmIAOkyo.js`, `docs/assets/main-DXEKJohF.css`, `docs/index.html` — rebuild
