<?php
/**
 * Database configuration for Live Trading Monitor
 * Uses same database as stocks/crypto/forex (all share ejaguiar1_stocks)
 * PHP 5.2 compatible
 */
error_reporting(0);
ini_set('display_errors', '0');

// Read a key from the adjacent .env file (gitignored, FTP-deployed).
// 50webs shared hosting cannot set custom PHP env vars via .htaccess, so
// getenv() returns false for our own variables. The .env file is the
// authoritative credential store on the live server.
// Format: KEY=value or KEY="value with spaces" — see .env.example.
function _lm_read_env_file($key) {
    $envFile = dirname(__FILE__) . '/.env';
    if (!file_exists($envFile) || !is_readable($envFile)) return '';
    $raw = file_get_contents($envFile);
    if ($raw === false) return '';
    foreach (preg_split('/\r?\n/', $raw) as $line) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#' || strpos($line, '=') === false) continue;
        $eq  = strpos($line, '=');
        $k   = trim(substr($line, 0, $eq));
        if ($k !== $key) continue;
        $v   = trim(substr($line, $eq + 1));
        $len = strlen($v);
        if ($len >= 2 && (
            ($v[0] === '"'  && $v[$len-1] === '"')  ||
            ($v[0] === "'"  && $v[$len-1] === "'")
        )) { $v = substr($v, 1, $len - 2); }
        return $v;
    }
    return '';
}

// Resolve a credential: prefer getenv() (CI/staging), then .env file (prod 50webs), then $default.
function _lm_cred($key, $default) {
    $v = @getenv($key);
    if ($v !== false && $v !== '') return $v;
    if (isset($_ENV[$key]) && $_ENV[$key] !== '') return $_ENV[$key];
    $fromFile = _lm_read_env_file($key);
    if ($fromFile !== '') return $fromFile;
    return $default;
}

$servername = 'mysql.50webs.com';
$username   = 'ejaguiar1_stocks';
$password   = 'stocks';
$dbname     = 'ejaguiar1_stocks';

// API Keys for real-time data sources
$FREECRYPTO_API_KEY    = 'qb8ddikglknpseumlz4w';
$CURRENCYLAYER_API_KEY = 'd7ea1ac2fe1deb49ed6f8e07c882b341';
$FINNHUB_API_KEY       = _lm_cred('FINNHUB_API_KEY', '');

// Sports Betting — separate database
$sports_servername = 'mysql.50webs.com';
$sports_username   = 'ejaguiar1_sportsbet';
$sports_password   = 'eltonsportsbets';
$sports_dbname     = 'ejaguiar1_sportsbet';

// Sports Betting - The Odds API (free tier: 500 credits/month)
// Sign up at https://the-odds-api.com to get your key
$THE_ODDS_API_KEY      = 'b91c3bedfe2553cf90a5fa2003417b2a';

// Multi-Dimensional Supplemental Data API Keys
// Get free API keys from:
// - FMP: https://financialmodelingprep.com/register (250 calls/day)
// - Massive: https://massive.com/signup (5 calls/min, formerly Polygon.io)
$FMP_API_KEY           = 'iF4K10WedJZINDhUWGXlGAiA57rn4sRD';
$MASSIVE_API_KEY       = 'fy4jr0InvOwOQuK43jLspga5xqhQr0Lq';
?>