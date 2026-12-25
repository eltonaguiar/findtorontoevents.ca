<?php
/**
 * Shared TikTok live detection.
 *
 * Ported from TLC.php detectTikTokLive() so fetch_platform_status.php,
 * refresh_updates.php and refresh_all_creators.php agree with TLC.php.
 *
 * Returns:
 *   array(
 *     'live'   => true|false|null, // null = undetermined / fetch failed
 *     'method' => string,          // detection method that produced the result
 *     'title'  => string           // live stream title when present
 *   )
 *
 * Never matches a bare "room_id" substring: offline TikTok pages include it
 * inside stream_data.
 *
 * PHP 5.2 compatible.
 */

if (!function_exists('fc_detect_tiktok_live')) {

function fc_detect_tiktok_live($html)
{
    if ($html === false || $html === null || strlen($html) < 500) {
        return array('live' => null, 'method' => 'fetch_failed', 'title' => '');
    }

    // SIGI_STATE JSON check (most reliable)
    if (preg_match('/<script id="SIGI_STATE"[^>]*>(\{.+?\})<\/script>/s', $html, $matches)) {
        $sigiData = @json_decode($matches[1], true);
        if ($sigiData !== null && isset($sigiData['LiveRoom'])) {
            $liveRoom = $sigiData['LiveRoom'];
            $title = '';
            if (isset($liveRoom['liveRoomUserInfo']['liveRoom']['title']) && is_string($liveRoom['liveRoomUserInfo']['liveRoom']['title'])) {
                $title = $liveRoom['liveRoomUserInfo']['liveRoom']['title'];
            }

            // user.status: 2 = live, 4 = offline
            if (isset($liveRoom['liveRoomUserInfo']['user']['status'])) {
                $status = (int) $liveRoom['liveRoomUserInfo']['user']['status'];
                if ($status === 2) {
                    return array('live' => true, 'method' => 'sigi_user_status', 'title' => $title);
                }
                if ($status === 4) {
                    return array('live' => false, 'method' => 'sigi_user_status', 'title' => '');
                }
            }

            // liveRoom.status
            if (isset($liveRoom['liveRoomUserInfo']['liveRoom']['status'])) {
                $status = (int) $liveRoom['liveRoomUserInfo']['liveRoom']['status'];
                if ($status === 2) {
                    return array('live' => true, 'method' => 'sigi_room_status', 'title' => $title);
                }
                if ($status === 4) {
                    return array('live' => false, 'method' => 'sigi_room_status', 'title' => '');
                }
            }

            // roomId check
            if (isset($liveRoom['liveRoomUserInfo']['user']['roomId'])) {
                $roomId = $liveRoom['liveRoomUserInfo']['user']['roomId'];
                if (!empty($roomId) && $roomId !== '0' && strlen($roomId) > 5) {
                    return array('live' => true, 'method' => 'sigi_roomId', 'title' => $title);
                }
            }
        }
    }

    // __UNIVERSAL_DATA check
    if (preg_match('/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(\{.+?\})<\/script>/s', $html, $matches)) {
        $jsonStr = $matches[1];
        if (preg_match('/"status"\s*:\s*2/', $jsonStr) && strpos($jsonStr, 'LiveRoom') !== false) {
            return array('live' => true, 'method' => 'universal_status', 'title' => '');
        }
        if (preg_match('/"status"\s*:\s*4/', $jsonStr) && strpos($jsonStr, 'LiveRoom') !== false) {
            return array('live' => false, 'method' => 'universal_status', 'title' => '');
        }
    }

    // Additional detection methods for edge cases (same fallbacks as TLC.php)
    if (preg_match('/"liveStreaming"\s*:\s*true/i', $html)) {
        return array('live' => true, 'method' => 'live_streaming_meta', 'title' => '');
    }

    if (preg_match('/"isLiveStreaming"\s*:\s*true/i', $html)) {
        return array('live' => true, 'method' => 'isLiveStreaming_true', 'title' => '');
    }

    if (preg_match('/"broadcastTitle"\s*:/i', $html) && preg_match('/"roomId"\s*:\s*"\d+"/', $html)) {
        return array('live' => true, 'method' => 'broadcast_title_with_room', 'title' => '');
    }

    if (preg_match('/webapp\.live-detail/i', $html) || preg_match('/live\.tiktok\.com/i', $html)) {
        if (preg_match('/"roomInfo"\s*:/i', $html)) {
            return array('live' => true, 'method' => 'webapp_live_detail', 'title' => '');
        }
    }

    if (preg_match('/\.flv|\.m3u8|stream-\d+\.tiktok/i', $html)) {
        return array('live' => true, 'method' => 'stream_url_pattern', 'title' => '');
    }

    if (preg_match('/"viewerCount"\s*:\s*\d+/i', $html) && preg_match('/"roomId"\s*:/i', $html)) {
        return array('live' => true, 'method' => 'viewer_count_with_room', 'title' => '');
    }

    if (preg_match('/"roomId"\s*:\s*"(\d{10,})"/', $html, $match) && $match[1] !== '0') {
        return array('live' => true, 'method' => 'regex_roomId', 'title' => '');
    }

    if (preg_match('/pull-[a-z0-9-]+\.tiktokcdn\.com\/stage\/stream-\d+/', $html)) {
        return array('live' => true, 'method' => 'stream_url', 'title' => '');
    }

    // Default to offline if valid HTML
    if (strlen($html) > 10000 && strpos($html, 'tiktok') !== false) {
        return array('live' => false, 'method' => 'no_live_indicators', 'title' => '');
    }

    return array('live' => null, 'method' => 'undetermined', 'title' => '');
}

}
