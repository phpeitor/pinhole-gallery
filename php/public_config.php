<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$config = appConfig();
$publicEndpoints = [];
foreach (array_keys($config['endpoints']) as $name) {
  $publicEndpoints[$name] = appEndpointUrl($name);
}
$iniBytes = static function (string $key): int {
  $value = trim((string)ini_get($key));
  if (function_exists('ini_parse_quantity')) return ini_parse_quantity($value);
  $unit = strtolower(substr($value, -1));
  return (int)$value * (['k' => 1024, 'm' => 1048576, 'g' => 1073741824][$unit] ?? 1);
};
$fileLimits = array_filter([
  $config['upload']['max_file_size_mb'] * 1024 * 1024,
  $iniBytes('upload_max_filesize'),
], static fn($limit) => $limit > 0);
$publicConfig = [
  'appName' => $config['app']['name'],
  'baseUrl' => $config['app']['base_url'],
  'pageSize' => $config['gallery']['page_size'],
  'homeSliderLimit' => $config['gallery']['home_slider_limit'],
  'maxUploadFiles' => min($config['upload']['max_files'], (int)ini_get('max_file_uploads')),
  'maxUploadBytes' => $fileLimits ? min($fileLimits) : 0,
  'maxPostBytes' => $iniBytes('post_max_size'),
  'allowedUploadExtensions' => $config['upload']['allowed_extensions'],
  'endpoints' => $publicEndpoints,
];

header('Content-Type: application/javascript; charset=utf-8');
header('Cache-Control: no-store, private');
echo 'window.PIXITOR_CONFIG = Object.freeze(' . json_encode(
  $publicConfig,
  JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_SLASHES
) . ');';
