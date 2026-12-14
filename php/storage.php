<?php
declare(strict_types=1);

// Cuota compartida entre los álbumes. Un GB equivale a mil millones de bytes.
const GALLERY_LIMIT_BYTES = 2_000_000_000;

function storageUnavailable(): void {
  http_response_code(503);
  echo json_encode(['ok' => false, 'error' => 'No se pudo comprobar el espacio disponible. Inténtalo de nuevo.']);
  exit;
}

// El proceso conserva la referencia hasta que finaliza la escritura o el borrado.
function lockGalleryStorage(string $root) {
  $handle = @fopen($root . DIRECTORY_SEPARATOR . '.quota.lock', 'c');
  if (!$handle || !flock($handle, LOCK_EX)) storageUnavailable();
  clearstatcache();
  return $handle;
}

function storageSummary(int $bytes): array {
  return [
    'usedBytes' => $bytes,
    'limitBytes' => GALLERY_LIMIT_BYTES,
    'freeBytes' => max(0, GALLERY_LIMIT_BYTES - $bytes),
  ];
}

// Cada directorio incluye las fotos directas y el total de su árbol.
function galleryUsage(string $path, array &$albums, bool $video = false): int {
  $entries = @scandir($path);
  if ($entries === false) storageUnavailable();
  $direct = $children = $count = 0;
  foreach ($entries as $name) {
    if ($name === '.' || $name === '..') continue;
    $file = $path . DIRECTORY_SEPARATOR . $name;
    if (is_link($file)) continue;
    if (is_dir($file)) {
      if ($name[0] !== '.') $children += galleryUsage($file, $albums, $video);
    } elseif (preg_match($video ? '/\.(mp4|webm)$/iD' : '/\.(?:jpe?g|png|webp)$/iD', $name)) {
      $size = @filesize($file);
      if ($size === false) storageUnavailable();
      $direct += $size;
      $count++;
    }
  }
  $albums[$path] = ['bytes' => $direct + $children, 'directBytes' => $direct, 'count' => $count];
  return $direct + $children;
}

function combinedUsage(string $imgRoot, array &$albums): int {
  $used = galleryUsage($imgRoot, $albums);
  $videoRoot = realpath(__DIR__ . '/../videos');
  if (!$videoRoot || is_link(__DIR__ . '/../videos')) return $used;
  $videos = [];
  $used += galleryUsage($videoRoot, $videos, true);
  foreach ($videos as $dir => $usage) {
    $key = $imgRoot . substr($dir, strlen($videoRoot));
    if (!isset($albums[$key])) continue;
    foreach ($usage as $field => $value) $albums[$key][$field] += $value;
    $albums[$key]['videoCount'] = $usage['count'];
  }
  return $used;
}
