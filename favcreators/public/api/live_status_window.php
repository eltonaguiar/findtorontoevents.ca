<?php
/**
 * Shared freshness rule for "live now" indicators.
 *
 * A livestream can end without any server push, so an is_live=1 row in
 * live_status_cache / streamer_last_seen / creator_status_updates stays 1 until
 * the next check writes offline. Consumers must only treat a row as live when
 * its last check timestamp is within LIVE_WINDOW_MINUTES.
 *
 * PHP 5.2 compatible.
 */

if (!defined('LIVE_WINDOW_MINUTES')) {
    define('LIVE_WINDOW_MINUTES', 10);
}

/**
 * True when $is_live is set and every provided timestamp is inside the live
 * window ($window_minutes). $timestamps may contain nulls; a row with no
 * usable timestamp is stale.
 */
function fc_is_live_fresh($is_live, $timestamps, $window_minutes = LIVE_WINDOW_MINUTES)
{
    if (!$is_live) {
        return false;
    }
    if (!is_array($timestamps)) {
        $timestamps = array($timestamps);
    }
    $now = time();
    $found = false;
    foreach ($timestamps as $ts) {
        if ($ts === null || $ts === '') {
            continue;
        }
        $t = strtotime($ts);
        if ($t === false) {
            continue;
        }
        $found = true;
        // Every provided timestamp must be inside the live window.
        // 60s tolerance on both sides for clock skew between hosts.
        if ($t < $now - ($window_minutes * 60) - 60 || $t > $now + 60) {
            return false;
        }
    }
    return $found;
}

/**
 * Normalize an API row's is_live flag against freshness.
 */
function fc_fresh_live_flag($raw_is_live, $last_checked, $last_seen_online = null, $window_minutes = LIVE_WINDOW_MINUTES)
{
    return fc_is_live_fresh($raw_is_live, array($last_checked, $last_seen_online), $window_minutes);
}

/**
 * True when a fetcher result actually concluded a live check.
 *
 * Fetchers return `live_checked` when they can tell the difference between
 * "checked and offline" and "could not check" (TikTok: live fetch failed or
 * the detector was undetermined). Legacy fetchers only return a boolean
 * `is_live`, which means the check ran.
 */
function fc_live_checked($fetch_result)
{
    if (!is_array($fetch_result)) {
        return false;
    }
    if (array_key_exists('live_checked', $fetch_result)) {
        return $fetch_result['live_checked'] === true;
    }
    return array_key_exists('is_live', $fetch_result) && $fetch_result['is_live'] !== null;
}

/**
 * True only when the check actually ran AND concluded the account is offline.
 * A null/undetermined `is_live` (fetch failure, WAF, rate limit) is NOT a
 * confirmed offline result and must never trigger fc_reset_live_on_offline().
 */
function fc_is_confirmed_offline($fetch_result)
{
    if (!fc_live_checked($fetch_result)) {
        return false;
    }
    return array_key_exists('is_live', $fetch_result) && $fetch_result['is_live'] === false;
}

/**
 * Call site helper: reset the stored live stream row ONLY for a confirmed
 * offline result. Returns the number of rows updated (0 when the check was
 * live or undetermined).
 */
function fc_reset_live_if_confirmed_offline($conn, $fetch_result, $creator_id, $platform, $username = '')
{
    if (!fc_is_confirmed_offline($fetch_result)) {
        return 0;
    }
    return fc_reset_live_on_offline($conn, $creator_id, $platform, $username);
}

/**
 * After a confirmed offline check, reset any stored is_live=1 stream row for
 * this account so the database stops claiming the creator is live.
 * Returns the number of rows updated.
 */
function fc_reset_live_on_offline($conn, $creator_id, $platform, $username = '')
{
    if (!isset($conn) || !$conn) {
        return 0;
    }
    $conditions = array(
        "platform = '" . $conn->real_escape_string($platform) . "'",
        "update_type = 'stream'",
        "is_live = 1"
    );
    if ($creator_id !== null && $creator_id !== '') {
        $conditions[] = "creator_id = '" . $conn->real_escape_string($creator_id) . "'";
    }
    if ($username !== null && $username !== '') {
        $conditions[] = "username = '" . $conn->real_escape_string($username) . "'";
    }
    $now = $conn->real_escape_string(date('Y-m-d H:i:s'));
    $sql = "UPDATE creator_status_updates SET is_live = 0, last_checked = '$now', last_updated = '$now'"
        . " WHERE " . implode(' AND ', $conditions);
    if (!$conn->query($sql)) {
        return 0;
    }
    return intval($conn->affected_rows);
}
