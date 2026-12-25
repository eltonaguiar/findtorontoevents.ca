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
 * True when $is_live is set and the row's latest timestamp is no older than
 * $window_minutes. $timestamps may contain nulls; the newest non-null wins.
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
        // Allow 60s clock skew in the future.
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
