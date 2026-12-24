#!/usr/bin/env node
/**
 * Unit test for the avatar default-art guard (no browser, no network).
 *
 * Run: node scripts/test-default-avatar.mjs
 *
 * The app's avatar code is TypeScript and imports `import.meta.env`, so it is
 * bundled with esbuild into a temp ESM file first, then imported here.
 */
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// AVATAR_GRABBER_ENTRY lets this suite run against a different copy of the source
// (used to demonstrate the failure before the guard existed).
const srcEntry = process.env.AVATAR_GRABBER_ENTRY
  ? path.resolve(process.env.AVATAR_GRABBER_ENTRY)
  : path.join(here, "..", "src", "utils", "avatarGrabberV4.ts");

// Real URLs observed in the wild (checked 2026-12-24).
const KICK_SOCIAL_LOGO = "https://kick.com/img/kick-social-logo-1200x630.png";
const KICK_SOCIAL_LOGO_WIDE = "https://kick.com/img/kick-social-logo-1600x840.png";
const KICK_REAL_AVATAR =
  "https://files.kick.com/images/user/676/profile_image/conversion/931b4e8f-5445-427c-bd82-b473530390cc-fullsize.webp";
const KICK_DEFAULT_AVATAR = "https://kick.com/img/default-profile-pictures/default-avatar-5.webp";
const TWITCH_REAL_AVATAR =
  "https://static-cdn.jtvnw.net/jtv_user_pictures/xqc-profile_image-9298dca608632101-300x300.jpeg";
const TWITCH_DEFAULT_AVATAR =
  "https://static-cdn.jtvnw.net/user-default-pictures-uv/ebe4cd89-b4f4-4cd9-adac-2f30151b4209-profile_image-300x300.png";

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log(`  ok   ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err: String(err.message ?? err) });
    console.log(`  FAIL ${name}\n       ${err.message ?? err}`);
  }
}

async function withBundledModule(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), "favc-avatar-"));
  const outfile = path.join(dir, "avatarGrabberV4.mjs");
  try {
    await build({
      entryPoints: [srcEntry],
      bundle: true,
      platform: "node",
      format: "esm",
      outfile,
      logLevel: "silent",
      define: { "import.meta.env": "{}" },
    });
    return await fn(await import(pathToFileURL(outfile).href));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Stub global fetch: every Kick API URL answers with `profilePic`. */
function stubFetch(profilePic) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = typeof input === "string" ? input : String(input?.url ?? input);
    if (url.includes("kick.com/api/")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return { user: { profile_pic: profilePic } };
        },
        async text() {
          return JSON.stringify({ user: { profile_pic: profilePic } });
        },
      };
    }
    return { ok: false, status: 404, async json() { return {}; }, async text() { return ""; } };
  };
  return () => {
    globalThis.fetch = original;
  };
}

await withBundledModule(async (mod) => {
  const { isDefaultAvatar, fetchKickAvatar } = mod;
  assert.equal(typeof isDefaultAvatar, "function", "isDefaultAvatar must be exported");

  console.log("isDefaultAvatar()");
  check("kick social logo (1200x630) is a default avatar", () =>
    assert.equal(isDefaultAvatar(KICK_SOCIAL_LOGO), true));
  check("kick social logo (1600x840) is a default avatar", () =>
    assert.equal(isDefaultAvatar(KICK_SOCIAL_LOGO_WIDE), true));
  check("real kick profile picture is NOT a default avatar", () =>
    assert.equal(isDefaultAvatar(KICK_REAL_AVATAR), false));
  check("kick default-avatar.webp is a default avatar", () =>
    assert.equal(isDefaultAvatar(KICK_DEFAULT_AVATAR), true));
  check("twitch user-default-pictures is a default avatar", () =>
    assert.equal(isDefaultAvatar(TWITCH_DEFAULT_AVATAR), true));
  check("real twitch profile picture is NOT a default avatar", () =>
    assert.equal(isDefaultAvatar(TWITCH_REAL_AVATAR), false));

  console.log("fetchKickAvatar()");
  // Direct fetch and the proxy fallback both see the same JSON, so this covers
  // both return sites in fetchKickAvatar.
  let restore = stubFetch(KICK_SOCIAL_LOGO);
  let kickResult;
  try {
    kickResult = await fetchKickAvatar("tonyrobbins", []);
  } finally {
    restore();
  }
  check("kick social logo is never returned as an avatar", () =>
    assert.equal(kickResult, null));

  restore = stubFetch(KICK_REAL_AVATAR);
  let kickReal;
  try {
    kickReal = await fetchKickAvatar("xqc", []);
  } finally {
    restore();
  }
  check("real kick profile_pic is returned", () =>
    assert.equal(kickReal, KICK_REAL_AVATAR));

  restore = stubFetch(null);
  let kickNull;
  try {
    kickNull = await fetchKickAvatar("kickofficial", []);
  } finally {
    restore();
  }
  check("null kick profile_pic yields null", () => assert.equal(kickNull, null));

  const failed = results.filter((r) => !r.ok);
  console.log(
    `\n${results.length - failed.length}/${results.length} checks passed`,
  );
  if (failed.length > 0) process.exitCode = 1;
});
