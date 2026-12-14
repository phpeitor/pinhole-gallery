<?php
declare(strict_types=1);

const VIDEO_TYPES = ['mp4' => 'video/mp4', 'webm' => 'video/webm'];

// Each logical album is anchored in img/. Only albums with videos need a mirror.
function mediaDirectory(string $folder, bool $video = false, bool $create = false): ?string {
  $root = __DIR__ . ($video ? '/../videos' : '/../img');
  if (is_link($root) || !is_dir($root)) return null;
  $directory = realpath($root);
  if (!$directory || strpbrk($folder, "\\:\0") !== false) return null;
  foreach (explode('/', $folder) as $part) {
    if ($part === '' || $part[0] === '.' || rtrim($part, ". ") !== $part) return null;
    $directory .= DIRECTORY_SEPARATOR . $part;
    if (is_link($directory)) return null;
    if ($create && !is_dir($directory) && !@mkdir($directory, 0755)) return null;
    if (!is_dir($directory)) return null;
  }
  return $directory;
}

function privateMediaPath(string $path): ?string {
  if (strpbrk($path, "\\:\0") !== false) return null;
  $name = basename($path);
  if (!$name || $name[0] === '.') return null;
  $folder = dirname($path);
  $video = isset(VIDEO_TYPES[strtolower(pathinfo($name, PATHINFO_EXTENSION))]);
  $thumb = !$video && basename($folder) === '.thumbs';
  if ($thumb) $folder = dirname($folder);
  $dir = mediaDirectory($folder, $video);
  if (!$dir) return null;
  if ($thumb) $dir .= DIRECTORY_SEPARATOR . '.thumbs';
  $file = $dir . DIRECTORY_SEPARATOR . $name;
  return !is_link($dir) && !is_link($file) && is_file($file) ? $file : null;
}

function albumVideos(string $folder): array {
  $dir = mediaDirectory($folder, true);
  if (!$dir) return [];
  $videos = [];
  foreach (new DirectoryIterator($dir) as $entry) {
    if ($entry->getFilename()[0] === '.' || $entry->isLink() || !$entry->isFile()) continue;
    if (isset(VIDEO_TYPES[strtolower($entry->getExtension())])) $videos[] = $entry->getPathname();
  }
  return $videos;
}
