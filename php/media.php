<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/media_paths.php';
startAppSession();

if (
  empty($_SESSION['gallery_token']) ||
  $_SESSION['gallery_token']['expires'] < time()
) {
  http_response_code(401);
  exit;
}

$path = trim((string)($_GET['path'] ?? ''), '/');
if ($path === '' || str_contains($path, '..')) {
  http_response_code(400);
  exit;
}

session_write_close();
$targetPath = privateMediaPath($path);
if (!$targetPath) {
  http_response_code(404);
  exit;
}

$extension = strtolower(pathinfo($targetPath, PATHINFO_EXTENSION));
$types = [
  'jpg' => 'image/jpeg',
  'jpeg' => 'image/jpeg',
  'png' => 'image/png',
  'webp' => 'image/webp',
] + VIDEO_TYPES;

if (!isset($types[$extension])) {
  http_response_code(403);
  exit;
}

$mtime = (int)filemtime($targetPath);
$size = (int)filesize($targetPath);
$etag = '"' . sha1($path . '|' . $mtime . '|' . $size) . '"';
$lastModified = gmdate('D, d M Y H:i:s', $mtime) . ' GMT';

header(isset(VIDEO_TYPES[$extension]) ? 'Cache-Control: private, no-store' : 'Cache-Control: private, max-age=86400');
header('ETag: ' . $etag);
header('Last-Modified: ' . $lastModified);
header('X-Content-Type-Options: nosniff');

$ifNoneMatch = trim((string)($_SERVER['HTTP_IF_NONE_MATCH'] ?? ''));
$ifModifiedSince = strtotime((string)($_SERVER['HTTP_IF_MODIFIED_SINCE'] ?? ''));
if ($ifNoneMatch === $etag || ($ifModifiedSince && $ifModifiedSince >= $mtime)) {
  http_response_code(304);
  exit;
}

header('Content-Type: ' . $types[$extension]);
if (isset(VIDEO_TYPES[$extension])) {
  header('Accept-Ranges: bytes');
  $start = 0;
  $end = $size - 1;
  $range = $_SERVER['HTTP_RANGE'] ?? '';
  $validator = $_SERVER['HTTP_IF_RANGE'] ?? $etag;
  if ($range !== '' && in_array($validator, [$etag, $lastModified], true)) {
    if (!preg_match('/^bytes=(\d*)-(\d*)$/D', trim($range), $matches)
        || ($matches[1] === '' && $matches[2] === '')) {
      header("Content-Range: bytes */$size", true, 416);
      exit;
    }
    if ($matches[1] === '') {
      $start = max(0, $size - (int)$matches[2]);
    } else {
      $start = (int)$matches[1];
      if ($matches[2] !== '') $end = min($end, (int)$matches[2]);
    }
    if ($start > $end) {
      header("Content-Range: bytes */$size", true, 416);
      exit;
    }
    header("Content-Range: bytes $start-$end/$size", true, 206);
  }
  $remaining = $end - $start + 1;
  header("Content-Length: $remaining");
  if ($_SERVER['REQUEST_METHOD'] === 'HEAD') exit;
  $stream = fopen($targetPath, 'rb');
  if (!$stream || fseek($stream, $start) !== 0) {
    http_response_code(500);
    exit;
  }
  while ($remaining > 0 && !connection_aborted()) {
    $chunk = fread($stream, min(262144, $remaining));
    if ($chunk === false || $chunk === '') break;
    echo $chunk;
    $remaining -= strlen($chunk);
    flush();
  }
  fclose($stream);
  exit;
}
header('Content-Length: ' . (string)$size);

readfile($targetPath);
