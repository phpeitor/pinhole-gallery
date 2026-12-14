<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/storage.php';
require_once __DIR__ . '/media_paths.php';
startAppSession();

header('Content-Type: application/json; charset=utf-8');

if (
  empty($_SESSION['upload_token']) ||
  $_SESSION['upload_token']['expires'] < time()
) {
  http_response_code(401);
  echo json_encode(['ok' => false, 'error' => 'Token de subida invalido o expirado']);
  exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
  http_response_code(405);
  echo json_encode(['ok' => false, 'error' => 'Metodo no permitido']);
  exit;
}

$path = trim((string)($_POST['path'] ?? ''), '/');
if ($path === '' || str_contains($path, '..')) {
  http_response_code(400);
  echo json_encode(['ok' => false, 'error' => 'Ruta invalida']);
  exit;
}

$allowed = array_merge(['jpg', 'jpeg', 'png', 'webp'], array_keys(VIDEO_TYPES));
$extension = strtolower(pathinfo($path, PATHINFO_EXTENSION));
if (!in_array($extension, $allowed, true)) {
  http_response_code(403);
  echo json_encode(['ok' => false, 'error' => 'Tipo de archivo no permitido']);
  exit;
}

$imgRoot = realpath(__DIR__ . '/../img');
if ($imgRoot) $quotaLock = lockGalleryStorage($imgRoot);
$targetPath = privateMediaPath($path);

if (!$imgRoot || !$targetPath || basename(dirname($targetPath)) === '.thumbs') {
  http_response_code(404);
  echo json_encode(['ok' => false, 'error' => 'Archivo no encontrado']);
  exit;
}

$folderPath = dirname($targetPath);
$thumbDir = $folderPath . DIRECTORY_SEPARATOR . '.thumbs';
$gallery = appConfig()['gallery'];
$thumbName = sha1(implode('|', [basename($targetPath), filemtime($targetPath), filesize($targetPath), $gallery['thumb_width'], $gallery['thumb_quality']])) . '.webp';

if (!@unlink($targetPath)) {
  http_response_code(500);
  echo json_encode(['ok' => false, 'error' => 'No se pudo eliminar el archivo']);
  exit;
}

if (isset(VIDEO_TYPES[$extension])) {
  echo json_encode(['ok' => true]);
  exit;
}
$thumbPath = $thumbDir . DIRECTORY_SEPARATOR . $thumbName;
if (is_file($thumbPath)) {
  @unlink($thumbPath);
}

$cacheFile = $folderPath . DIRECTORY_SEPARATOR . '.meta.json';
if (is_file($cacheFile)) {
  @unlink($cacheFile);
}

echo json_encode(['ok' => true], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
