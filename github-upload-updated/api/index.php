<?php
// Student Course Planner - accounts and saved data.
declare(strict_types=1);
ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function out(array $d, int $code = 200): void { http_response_code($code); echo json_encode($d); exit; }
function fail(string $msg, int $code = 400): void { out(['error' => $msg], $code); }
set_exception_handler(function (Throwable $e) { error_log((string)$e); fail('Server error. Please try again.', 500); });

// Keep the database outside public_html when the host allows it, so re-uploading the site keeps accounts.
function data_dir(): string {
    $inside = __DIR__ . '/data';
    if (is_file("$inside/app.sqlite")) return $inside;
    $outside = dirname(rtrim($_SERVER['DOCUMENT_ROOT'] ?? __DIR__, '/')) . '/scp_private';
    if ((@is_dir($outside) || @mkdir($outside, 0700)) && @is_writable($outside)) return $outside;
    if (!is_dir($inside)) mkdir($inside, 0700);
    if (!is_file("$inside/.htaccess")) file_put_contents("$inside/.htaccess", "Require all denied\n");
    return $inside;
}

$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
$dir = data_dir();
if (!is_dir("$dir/sessions")) mkdir("$dir/sessions", 0700);
session_save_path("$dir/sessions");
ini_set('session.gc_maxlifetime', '604800');
ini_set('session.gc_probability', '1');
ini_set('session.gc_divisor', '100');
ini_set('session.use_strict_mode', '1');
session_name('scp_sid');
session_set_cookie_params(['lifetime' => 604800, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax', 'secure' => $https]);
session_start();

$db = new PDO("sqlite:$dir/app.sqlite", null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$db->exec('PRAGMA busy_timeout=5000');
$db->exec('CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  pass TEXT NOT NULL, ver INTEGER NOT NULL DEFAULT 1, photo TEXT NOT NULL DEFAULT "", data TEXT NOT NULL DEFAULT "{}", rev INTEGER NOT NULL DEFAULT 0)');
$db->exec('CREATE TABLE IF NOT EXISTS attempts(k TEXT NOT NULL, t INTEGER NOT NULL)');
function q(string $sql, array $p = []): PDOStatement { global $db; $s = $db->prepare($sql); $s->execute($p); return $s; }

function limit_check(string $k, int $max, int $window): void {
    q('DELETE FROM attempts WHERE t < ?', [time() - 3600]);
    if ((int)q('SELECT COUNT(*) c FROM attempts WHERE k=? AND t>?', [$k, time() - $window])->fetch()['c'] >= $max)
        fail('Too many attempts. Please wait 15 minutes and try again.', 429);
}
function note(string $k): void { q('INSERT INTO attempts(k,t) VALUES(?,?)', [$k, time()]); }
function profile(array $u): array {
    return ['user' => ['id' => (int)$u['id'], 'name' => $u['name'], 'email' => $u['email'], 'photo' => $u['photo']],
            'data' => json_decode($u['data'], true) ?: new stdClass(), 'rev' => (int)$u['rev']];
}
function current_user(): array {
    $u = isset($_SESSION['uid']) ? q('SELECT * FROM users WHERE id=?', [$_SESSION['uid']])->fetch() : false;
    if (!$u || (int)$u['ver'] !== ($_SESSION['ver'] ?? 0)) fail('Please sign in.', 401);
    return $u;
}
function sign_in(array $u): void { session_regenerate_id(true); $_SESSION = ['uid' => (int)$u['id'], 'ver' => (int)$u['ver']]; }

$a = (string)($_GET['a'] ?? '');
if ($a === 'me') out(profile(current_user()));

// Every change must be a POST carrying our own header, which other websites cannot send.
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || ($_SERVER['HTTP_X_SCP'] ?? '') !== '1') fail('Bad request.', 405);
$raw = file_get_contents('php://input');
if (strlen($raw) > 1500000) fail('Too much data.', 413);
$in = json_decode($raw, true);
if (!is_array($in)) fail('Bad request.');
$str = fn(string $k): string => is_string($in[$k] ?? null) ? $in[$k] : '';
$ip = $_SERVER['REMOTE_ADDR'] ?? '';
$email = strtolower(trim($str('email')));
$password = function (string $p): string {
    if (strlen($p) < 8 || strlen($p) > 72) fail('Password must be 8 to 72 characters.');
    return password_hash($p, PASSWORD_DEFAULT);
};

switch ($a) {
case 'signup':
    limit_check("signup|$ip", 20, 3600);
    $name = trim($str('name'));
    if ($name === '' || strlen($name) > 120) fail('Please enter your name.');
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 190) fail('Please enter a valid email address.');
    $hash = $password($str('password'));
    note("signup|$ip");
    if (q('SELECT 1 FROM users WHERE email=?', [$email])->fetch()) fail('This email already has an account. Please sign in.', 409);
    q('INSERT INTO users(name,email,pass) VALUES(?,?,?)', [$name, $email, $hash]);
    $u = q('SELECT * FROM users WHERE email=?', [$email])->fetch();
    sign_in($u);
    out(profile($u));
case 'login':
    limit_check("login|$ip|$email", 8, 900);
    limit_check("loginip|$ip", 60, 900);
    $u = q('SELECT * FROM users WHERE email=?', [$email])->fetch();
    if (!$u || !password_verify($str('password'), $u['pass'])) {
        note("login|$ip|$email"); note("loginip|$ip");
        fail('Email or password is not correct.', 401);
    }
    sign_in($u);
    out(profile($u));
case 'logout':
    $_SESSION = [];
    session_destroy();
    setcookie('scp_sid', '', time() - 3600, '/');
    out(['ok' => true]);
case 'save':
    $u = current_user();
    if (($in['uid'] ?? null) !== (int)$u['id']) fail('Please sign in.', 401);
    $data = [];
    foreach (['scp.courses', 'scp.settings', 'scp.activity'] as $k)
        if (is_string($in['data'][$k] ?? null)) $data[$k] = $in['data'][$k];
    $done = q('UPDATE users SET data=?, rev=rev+1 WHERE id=? AND rev=?', [json_encode($data), $u['id'], (int)($in['rev'] ?? -1)]);
    if (!$done->rowCount()) fail('Data changed on another device.', 409);
    out(['rev' => (int)$in['rev'] + 1]);
case 'photo':
    $u = current_user();
    $photo = $str('photo');
    if ($photo !== '') {
        if (strlen($photo) > 300000 || !preg_match('#^data:image/jpeg;base64,([A-Za-z0-9+/=]+)$#', $photo, $m)
            || substr((string)base64_decode($m[1], true), 0, 3) !== "\xFF\xD8\xFF") fail('This picture could not be saved.');
    }
    q('UPDATE users SET photo=? WHERE id=?', [$photo, $u['id']]);
    out(['ok' => true]);
case 'password':
    $u = current_user();
    limit_check("pw|{$u['id']}", 8, 900);
    if (!password_verify($str('old'), $u['pass'])) { note("pw|{$u['id']}"); fail('Current password is not correct.'); }
    q('UPDATE users SET pass=?, ver=ver+1 WHERE id=?', [$password($str('password')), $u['id']]);
    sign_in(q('SELECT * FROM users WHERE id=?', [$u['id']])->fetch());
    out(['ok' => true]);
default:
    fail('Not found.', 404);
}
