import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/**
 * Regression tests for the stale LIVE indicator:
 *
 * 1. A cached live row whose lastUpdated is older than the live window
 *    (10 min) must not be shown as live by the frontend helpers used by
 *    loadCachedLiveStatus / loadRecentlyOnline / LiveSummary "Recently Active".
 * 2. The TikTok live detector / fetch_tiktok_status() must report an offline
 *    TikTok page as offline, even when the HTML contains a bare `room_id`.
 * 3. The PHP API default for get_live_cached.php is the 10-minute window.
 *
 * These run without a browser or a database (the PHP detector test uses an
 * in-process HTTP stream wrapper).
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const fcRoot = path.resolve(here, '..');

/** WSL php is available on this machine; plain `php` is the fallback elsewhere. */
function findPhpCommand(): { cmd: string; prefix: string[] } | null {
  const candidates = [
    { cmd: 'php', prefix: [] as string[], probe: ['-v'] },
    { cmd: 'wsl', prefix: ['-e', 'php'], probe: ['-v'] },
  ];
  for (const c of candidates) {
    try {
      execFileSync(c.cmd, [...c.prefix, ...c.probe], { stdio: 'ignore', timeout: 15000 });
      return { cmd: c.cmd, prefix: c.prefix };
    } catch {
      // try next
    }
  }
  return null;
}

function toPosixPath(p: string): string {
  return p.replace(/\\/g, '/');
}

test.describe('stale live indicator regressions', () => {
  test('offline cache rows older than the live window are not shown as live', async () => {
    // The app's liveFreshness module is TypeScript with import.meta.env, so it is
    // bundled to a temp ESM file first (same pattern as scripts/test-default-avatar.mjs).
    // Static import cannot work: the module must be compiled before Node can load it.
    const outfile = path.join(fcRoot, 'node_modules', '.cache', 'liveFreshness.test.mjs');
    fs.mkdirSync(path.dirname(outfile), { recursive: true });
    await build({
      entryPoints: [path.join(fcRoot, 'src', 'utils', 'liveFreshness.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile,
      logLevel: 'silent',
      define: { 'import.meta.env': '{}' },
    });
    const mod = await import(`file://${toPosixPath(outfile)}?t=${Date.now()}`);

    expect(mod.LIVE_WINDOW_MINUTES).toBe(10);
    const now = Date.parse('2026-12-25T00:40:00Z');
    const stale = '2026-12-24 23:51:26'; // 48m34s old
    const fresh = '2026-12-25 00:35:00'; // 5m old

    // loadCachedLiveStatus: stale row must be dropped
    expect(
      mod.filterFreshCachedLive(
        [
          {
            id: 'callmedaddynow-tiktok',
            name: 'Callmedaddynow',
            platforms: [{ platform: 'tiktok', username: 'callmedaddynow', isLive: true, lastUpdated: stale }],
          },
          {
            id: 'fresh-tiktok',
            name: 'Fresh',
            platforms: [{ platform: 'tiktok', username: 'fresh', isLive: true, lastUpdated: fresh }],
          },
        ],
        now,
      ),
    ).toEqual([
      {
        id: 'fresh-tiktok',
        name: 'Fresh',
        platforms: [{ platform: 'tiktok', username: 'fresh', isLive: true, lastUpdated: fresh }],
      },
    ]);

    // Recently Active: stale is_live row is normalized to offline and not counted
    const staleRows = [
      { is_live: true, last_seen_online: stale, last_checked: stale },
      { is_live: true, last_seen_online: fresh, last_checked: fresh },
      { is_live: false, last_seen_online: fresh, last_checked: fresh },
    ];
    expect(mod.isRecentlyOnlineLive(staleRows[0], now)).toBe(false);
    expect(mod.isRecentlyOnlineLive(staleRows[1], now)).toBe(true);
    expect(mod.isRecentlyOnlineLive(staleRows[2], now)).toBe(false);
    expect(mod.normalizeRecentlyOnline(staleRows, now).map((r: { is_live: boolean }) => r.is_live)).toEqual([
      false,
      true,
      false,
    ]);
    expect(
      mod.normalizeRecentlyOnline(staleRows, now).filter((r: { is_live: boolean }) => r.is_live).length,
    ).toBe(1);
  });

  test('get_live_cached.php defaults to the 10 minute live window', () => {
    for (const dir of ['docs', 'public']) {
      const file = path.join(fcRoot, dir, 'api', 'get_live_cached.php');
      const src = fs.readFileSync(file, 'utf8');
      expect(src, `${dir}/api/get_live_cached.php`).toMatch(/\$default_since_minutes\s*=\s*10;/);
      expect(src, `${dir}/api/get_live_cached.php`).not.toMatch(/intval\(\$_GET\['since_minutes'\]\)\s*:\s*60/);
    }
  });

  test('TikTok detector reports an offline page as offline and fetch_tiktok_status emits no live update', () => {
    const php = findPhpCommand();
    if (!php) {
      console.warn('No PHP interpreter found (tried php, wsl php) - skipping PHP detector test');
      return;
    }
    const scriptWinPath = path.join(fcRoot, 'scripts', 'test-live-status-freshness.php');
    const scriptPosix = `/mnt/c/${toPosixPath(scriptWinPath).replace(/^[A-Za-z]:\//, '')}`;
    const scriptArg = php.cmd === 'wsl' ? scriptPosix : scriptWinPath;

    const output = execFileSync(php.cmd, [...php.prefix, '-d', 'disable_functions=curl_init', scriptArg], {
      encoding: 'utf8',
      timeout: 60000,
    });
    console.log(output);
    const summary = output.match(/(\d+)\/(\d+) checks passed/);
    expect(summary, 'test-live-status-freshness.php prints a summary').not.toBeNull();
    expect(summary![1]).toBe(summary![2]);
    expect(Number(summary![2])).toBeGreaterThan(0);
    expect(output).not.toContain('FAIL');
    expect(output).toContain('offline SIGI_STATE user.status=4 is not live');
    expect(output).toContain('fetch_tiktok_status offline page returns is_live=false');
    expect(output).toContain('fetch_tiktok_status offline page has no "Currently live on TikTok" row');
    expect(output).toContain('D1 failed live fetch returns is_live null');
    expect(output).toContain('D1 failed live fetch returns live_checked=false');
    expect(output).toContain('D1 fetch_tiktok_status failed live fetch does not reset live row');
    expect(output).toContain('D1 fetch_tiktok_status confirmed offline resets live row');
    expect(output).toContain('is_live=1 with last_checked 125 min ago is stale');
  });

  test('fetch_tiktok_status no longer uses a bare room_id substring match', () => {
    for (const dir of ['docs', 'public']) {
      const file = path.join(fcRoot, dir, 'api', 'fetch_platform_status.php');
      const src = fs.readFileSync(file, 'utf8');
      expect(src, `${dir}/api/fetch_platform_status.php`).not.toMatch(/preg_match\('\/room_id\/i'/);
      expect(src, `${dir}/api/fetch_platform_status.php`).toContain('fc_detect_tiktok_live(');
    }
    // docs/ and public/ copies must stay identical for the touched PHP files
    for (const f of [
      'fetch_platform_status.php',
      'tiktok_live_detection.php',
      'live_status_window.php',
      'get_live_cached.php',
      'get_streamer_last_seen_public.php',
      'get_streamer_last_seen.php',
      'status_updates.php',
      'get_cached_updates.php',
      'refresh_updates.php',
      'refresh_all_creators.php',
    ]) {
      const docs = fs.readFileSync(path.join(fcRoot, 'docs', 'api', f), 'utf8').replace(/\r\n/g, '\n');
      const pub = fs.readFileSync(path.join(fcRoot, 'public', 'api', f), 'utf8').replace(/\r\n/g, '\n');
      expect(docs, `docs/api/${f} matches public/api/${f}`).toBe(pub);
    }
  });
});
