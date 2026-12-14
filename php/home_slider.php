<?php
declare(strict_types=1);

require_once __DIR__ . '/gallery_media.php';
require_once __DIR__ . '/media_paths.php';
startAppSession();
header('Content-Type: application/json; charset=utf-8');
$appConfig = appConfig();

if (
  empty($_SESSION['gallery_token']) ||
  $_SESSION['gallery_token']['expires'] < time()
) {
  http_response_code(401);
  echo json_encode(['items' => []], JSON_UNESCAPED_SLASHES);
  exit;
}

$imgRoot = realpath(__DIR__ . '/../img');
if (!$imgRoot || !is_dir($imgRoot)) {
  echo json_encode(['items' => []], JSON_UNESCAPED_SLASHES);
  exit;
}

$limit = min($appConfig['gallery']['home_slider_limit'], max(1, (int)($_GET['limit'] ?? $appConfig['gallery']['home_slider_limit'])));
$candidates = [];
$allowed = ['jpg' => true, 'jpeg' => true, 'png' => true, 'webp' => true];
function sliderFiles(string $root): RecursiveIteratorIterator {
  return new RecursiveIteratorIterator(
  new RecursiveCallbackFilterIterator(
    new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS),
    static function (SplFileInfo $current): bool {
      if ($current->isLink()) return false;
      if ($current->isDir()) {
        $name = $current->getFilename();
        return $name !== '' && $name[0] !== '.';
      }

      return true;
    }
  )
  );
}

foreach (sliderFiles($imgRoot) as $file) {
  if (!$file instanceof SplFileInfo || !$file->isFile()) continue;

  $extension = strtolower($file->getExtension());
  if (!isset($allowed[$extension])) continue;

  $candidates[] = $file->getPathname();
}

$videoRoot = realpath(__DIR__ . '/../videos');
if ($videoRoot && !is_link(__DIR__ . '/../videos')) {
  foreach (sliderFiles($videoRoot) as $file) {
    if ($file->isFile() && isset(VIDEO_TYPES[strtolower($file->getExtension())])) {
      $candidates[] = $file->getPathname();
    }
  }
}
shuffle($candidates);

$images = [];
foreach ($candidates as $filePath) {
  if (isset(VIDEO_TYPES[strtolower(pathinfo($filePath, PATHINFO_EXTENSION))])) {
    $images[] = [
      'type' => 'video',
      'filename' => basename($filePath),
      'url' => appEndpointUrl('media') . '?path=' . rawurlencode(galleryRelativePath($videoRoot, $filePath)),
    ];
    if (count($images) >= $limit) break;
    continue;
  }
  $size = @getimagesize($filePath);
  if (!$size) continue;

  $dirPath = dirname($filePath);
  $thumb = createGalleryThumb($filePath, $dirPath . DIRECTORY_SEPARATOR . '.thumbs');
  $relative = galleryRelativePath($imgRoot, $filePath);
  $folder = dirname($relative);
  $folder = $folder === '.' ? '' : $folder;
  $thumbPath = $thumb && $folder !== '' ? $folder . '/' . $thumb : $relative;

  $images[] = [
    'url' => appEndpointUrl('media') . '?path=' . rawurlencode($relative),
    'thumb' => appEndpointUrl('media') . '?path=' . rawurlencode($thumbPath),
    'width' => (int)$size[0],
    'height' => (int)$size[1],
  ];

  if (count($images) >= $limit) break;
}

echo json_encode([
  'items' => $images,
], JSON_UNESCAPED_SLASHES);
