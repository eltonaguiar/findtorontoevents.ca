<?php
/**
 * Regression checks for live-status freshness + TikTok live detection.
 *
 * Run: php scripts/test-live-status-freshness.php
 * (no DB, no real network: TikTok pages are injected through a stream wrapper)
 */

error_reporting(E_ALL);
ini_set('display_errors', '1');

$__base = dirname(dirname(__FILE__));
require_once $__base . '/docs/api/tiktok_live_detection.php';
require_once $__base . '/docs/api/live_status_window.php';

// Buffer all output: fetch_platform_status.php calls header() at include time,
// and PHP warns "headers already sent" if the test printed anything before that.
ob_start();

$__failures = 0;
$__total = 0;

function t_check($name, $condition, $detail = '')
{
    global $__failures, $__total;
    $__total++;
    if ($condition) {
        echo "  ok   $name\n";
    } else {
        $__failures++;
        echo "  FAIL $name" . ($detail !== '' ? " -- $detail" : '') . "\n";
    }
}

// ---------- 1. fc_detect_tiktok_live ----------
echo "fc_detect_tiktok_live()\n";

$pad = str_repeat('x', 12000);

$offlineSigi = '<html><body><script id="SIGI_STATE" type="application/json">' . json_encode(array(
    'LiveRoom' => array(
        'liveRoomUserInfo' => array(
            'user' => array('status' => 4, 'roomId' => '0'),
            'liveRoom' => array('status' => 4, 'title' => ''),
        ),
    ),
)) . '</script><script>var stream_data = {"room_id":"123456789"};</script>' . $pad . '</body></html>';
$r = fc_detect_tiktok_live($offlineSigi);
t_check('offline SIGI_STATE user.status=4 is not live', $r['live'] === false, json_encode($r));
t_check('offline SIGI_STATE method is sigi_user_status', $r['method'] === 'sigi_user_status', json_encode($r));

$liveSigi = '<html><body><script id="SIGI_STATE" type="application/json">' . json_encode(array(
    'LiveRoom' => array(
        'liveRoomUserInfo' => array(
            'user' => array('status' => 2, 'roomId' => '7460000000000000000'),
            'liveRoom' => array('status' => 2, 'title' => 'ROBLOX yes'),
        ),
    ),
)) . '</script>' . $pad . '</body></html>';
$r = fc_detect_tiktok_live($liveSigi);
t_check('live SIGI_STATE user.status=2 is live', $r['live'] === true, json_encode($r));
t_check('live SIGI_STATE title is parsed', $r['title'] === 'ROBLOX yes', json_encode($r));

$offlineRoom = '<html><body><script id="SIGI_STATE" type="application/json">' . json_encode(array(
    'LiveRoom' => array(
        'liveRoomUserInfo' => array(
            'user' => array('status' => 0, 'roomId' => '0'),
            'liveRoom' => array('status' => 4, 'title' => ''),
        ),
    ),
)) . '</script>' . $pad . '</body></html>';
$r = fc_detect_tiktok_live($offlineRoom);
t_check('offline SIGI_STATE liveRoom.status=4 is not live', $r['live'] === false, json_encode($r));

$universalOffline = '<html><body><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">'
    . '{"LiveRoom":{"liveRoomUserInfo":{"user":{"status":4}}}}' . '</script>' . $pad . '</body></html>';
$r = fc_detect_tiktok_live($universalOffline);
t_check('__UNIVERSAL_DATA status 4 is not live', $r['live'] === false, json_encode($r));

$universalLive = '<html><body><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">'
    . '{"LiveRoom":{"liveRoomUserInfo":{"user":{"status":2}}}}' . '</script>' . $pad . '</body></html>';
$r = fc_detect_tiktok_live($universalLive);
t_check('__UNIVERSAL_DATA status 2 is live', $r['live'] === true, json_encode($r));

$plainOfflineWithRoomId = '<html><body><title>Download TikTok Lite - Make Your Day</title>'
    . '<script>var stream_data = {"room_id":"123456789","liveRoomStatus":4};</script>'
    . '<a href="https://www.tiktok.com/">tiktok</a>' . $pad . '</body></html>';
$r = fc_detect_tiktok_live($plainOfflineWithRoomId);
t_check('plain offline HTML containing room_id is not live', $r['live'] === false, json_encode($r));
t_check('plain offline HTML method is no_live_indicators', $r['method'] === 'no_live_indicators', json_encode($r));
t_check('short/failed fetch is undetermined', fc_detect_tiktok_live(false)['live'] === null);

// ---------- 2. fetch_tiktok_status() end to end (mocked http) ----------
echo "fetch_tiktok_status()\n";

class FcFakeHttp
{
    public static $pages = array();
    private $data = '';
    private $pos = 0;

    public function stream_open($path, $mode, $options, &$opened_path)
    {
        $this->data = '';
        foreach (self::$pages as $needle => $body) {
            if (strpos($path, $needle) !== false) {
                $this->data = $body;
                break;
            }
        }
        return true;
    }
    public function stream_read($count)
    {
        $chunk = substr($this->data, $this->pos, $count);
        $this->pos += strlen($chunk);
        return $chunk;
    }
    public function stream_eof()
    {
        return $this->pos >= strlen($this->data);
    }
    public function stream_stat()
    {
        return array('size' => strlen($this->data));
    }
    public function stream_set_option($option, $arg1, $arg2)
    {
        return false;
    }
    public function url_stat($path, $flags)
    {
        return array('size' => 0);
    }
}

if (function_exists('curl_init')) {
    echo "  skip fetch_tiktok_status() live HTTP mock (run with -d disable_functions=curl_init)\n";
} else {
    stream_wrapper_unregister('http');
    stream_wrapper_register('http', 'FcFakeHttp');
    stream_wrapper_unregister('https');
    stream_wrapper_register('https', 'FcFakeHttp');
    $_SERVER['REQUEST_METHOD'] = 'GET';
    $_SERVER['SCRIPT_FILENAME'] = __FILE__;

    require_once $__base . '/docs/api/fetch_platform_status.php';

    FcFakeHttp::$pages = array(
        '@callmedaddynow/live' => $offlineSigi,
        '@callmedaddynow' => '<html><title>Download TikTok Lite - Make Your Day</title>' . $pad . '</html>',
    );
    $result = fetch_tiktok_status('callmedaddynow');
    t_check('fetch_tiktok_status offline page returns is_live=false', $result['is_live'] === false, json_encode($result['is_live']));
    $streamUpdates = array_values(array_filter($result['updates'], function ($u) {
        return isset($u['update_type']) && $u['update_type'] === 'stream';
    }));
    t_check('fetch_tiktok_status offline page has no stream update', count($streamUpdates) === 0);
    $livePreviews = array_values(array_filter($result['updates'], function ($u) {
        return isset($u['content_preview']) && $u['content_preview'] === 'Currently live on TikTok';
    }));
    t_check('fetch_tiktok_status offline page has no "Currently live on TikTok" row', count($livePreviews) === 0);

    FcFakeHttp::$pages = array(
        '@callmedaddynow/live' => $liveSigi,
        '@callmedaddynow' => '<html><title>Download TikTok Lite - Make Your Day</title>' . $pad . '</html>',
    );
    $result = fetch_tiktok_status('callmedaddynow');
    t_check('fetch_tiktok_status live page returns is_live=true', $result['is_live'] === true, json_encode($result['is_live']));
    $streamUpdates = array_values(array_filter($result['updates'], function ($u) {
        return isset($u['update_type']) && $u['update_type'] === 'stream' && !empty($u['is_live']);
    }));
    t_check('fetch_tiktok_status live page has one live stream update', count($streamUpdates) === 1, json_encode($streamUpdates));
    t_check('fetch_tiktok_status live stream title comes from SIGI_STATE', isset($streamUpdates[0]['content_title']) && $streamUpdates[0]['content_title'] === 'ROBLOX yes', isset($streamUpdates[0]['content_title']) ? $streamUpdates[0]['content_title'] : '');
}

// ---------- 3. live window freshness ----------
echo "live_status_window.php\n";

$old = date('Y-m-d H:i:s', time() - 125 * 60);
$fresh = date('Y-m-d H:i:s', time());
$future = date('Y-m-d H:i:s', time() + 3600);

t_check('is_live=1 with last_checked 125 min ago is stale', fc_fresh_live_flag(true, $old) === false);
t_check('is_live=1 with last_checked now is fresh', fc_fresh_live_flag(true, $fresh) === true);
t_check('is_live=0 is never live', fc_fresh_live_flag(false, $fresh) === false);
t_check('is_live=1 with no timestamps is stale', fc_fresh_live_flag(true, null, null) === false);
t_check('is_live=1 with old last_seen_online is stale', fc_fresh_live_flag(true, null, $old) === false);
t_check('is_live=1 with old last_checked but fresh last_seen_online is stale', fc_fresh_live_flag(true, $old, $fresh) === false);
t_check('future timestamp is rejected', fc_fresh_live_flag(true, $future) === false);
t_check('live window is 10 minutes', LIVE_WINDOW_MINUTES === 10);
t_check('fc_is_live_fresh accepts window override', fc_is_live_fresh(true, array($old), 180) === true);

// fc_reset_live_on_offline(): a confirmed offline check must clear the stored is_live=1 row
class FcFakeConn
{
    public $last_query = '';
    public $affected_rows = 1;
    public function real_escape_string($value)
    {
        return addslashes($value);
    }
    public function query($sql)
    {
        $this->last_query = $sql;
        return true;
    }
}
$fakeConn = new FcFakeConn();
$updated = fc_reset_live_on_offline($fakeConn, 'callmedaddynow-tiktok', 'tiktok', 'callmedaddynow');
t_check('fc_reset_live_on_offline returns affected rows', $updated === 1, (string) $updated);
t_check('fc_reset_live_on_offline sets is_live = 0', strpos($fakeConn->last_query, 'SET is_live = 0') !== false, $fakeConn->last_query);
t_check('fc_reset_live_on_offline scopes to creator/platform/username/stream', strpos($fakeConn->last_query, "creator_id = 'callmedaddynow-tiktok'") !== false && strpos($fakeConn->last_query, "platform = 'tiktok'") !== false && strpos($fakeConn->last_query, "username = 'callmedaddynow'") !== false && strpos($fakeConn->last_query, "update_type = 'stream'") !== false && strpos($fakeConn->last_query, 'is_live = 1') !== false, $fakeConn->last_query);
t_check('fc_reset_live_on_offline returns 0 without a connection', fc_reset_live_on_offline(null, 'x', 'tiktok', 'y') === 0);

echo "\n" . ($__total - $__failures) . "/" . $__total . " checks passed\n";

$__output = ob_get_clean();
echo $__output;
if ($__failures > 0) {
    exit(1);
}
exit(0);
