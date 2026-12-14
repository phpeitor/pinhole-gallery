<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/storage.php';
require_once __DIR__ . '/media_paths.php';
$appConfig = appConfig();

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

$imgRoot = realpath(__DIR__ . '/../img');
if (!$imgRoot || !is_dir($imgRoot)) {
  http_response_code(500);
  echo json_encode(['ok' => false, 'error' => 'Directorio de imagenes no encontrado']);
  exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
  http_response_code(405);
  echo json_encode(['ok' => false, 'error' => 'Metodo no permitido']);
  exit;
}

$folder = trim($_POST['folder'] ?? '', '/');
if ($folder === '' || str_contains($folder, '..')) {
  http_response_code(400);
  echo json_encode(['ok' => false, 'error' => 'Carpeta invalida']);
  exit;
}

$quotaLock = lockGalleryStorage($imgRoot);
$targetReal = mediaDirectory($folder);
if (!$targetReal) {
  http_response_code(403);
  echo json_encode(['ok' => false, 'error' => 'Elige un album existente.']);
  exit;
}

if (empty($_FILES['files'])) {
  http_response_code(400);
  echo json_encode(['ok' => false, 'error' => 'No se enviaron archivos']);
  exit;
}

$allowed = [
  'jpg' => 'image/jpeg',
  'jpeg' => 'image/jpeg',
  'png' => 'image/png',
  'webp' => 'image/webp',
] + VIDEO_TYPES;
$allowed = array_intersect_key($allowed, array_flip($appConfig['upload']['allowed_extensions']));

$files = $_FILES['files'];
$uploaded = 0;
$savedIndices = [];
$errors = [];
$fileCount = is_array($files['name']) ? count($files['name']) : 1;
$maxFileSizeBytes = $appConfig['upload']['max_file_size_mb'] * 1024 * 1024;

if ($fileCount > $appConfig['upload']['max_files']) {
  http_response_code(413);
  echo json_encode(['ok' => false, 'error' => 'Se permiten hasta ' . $appConfig['upload']['max_files'] . ' archivos por carga']);
  exit;
}

function uploadErrorMessage(int $code): string {
  return match ($code) {
    UPLOAD_ERR_INI_SIZE => 'El archivo excede upload_max_filesize configurado en PHP',
    UPLOAD_ERR_FORM_SIZE => 'El archivo excede el limite permitido por el formulario',
    UPLOAD_ERR_PARTIAL => 'El archivo se subio parcialmente',
    UPLOAD_ERR_NO_FILE => 'No se recibio el archivo',
    UPLOAD_ERR_NO_TMP_DIR => 'Falta el directorio temporal de PHP',
    UPLOAD_ERR_CANT_WRITE => 'No se pudo escribir el archivo en disco',
    UPLOAD_ERR_EXTENSION => 'Una extension de PHP bloqueo la subida',
    default => 'Error al subir (codigo ' . $code . ')',
  };
}

// Unificar envíos individuales y múltiples para validar cada archivo una sola vez.
if (!is_array($files['name'])) {
  $files = array_map(static fn($value) => [$value], $files);
}
$pending = [];
for ($i = 0; $i < $fileCount; $i++) {
  if ($files['error'][$i] !== UPLOAD_ERR_OK) {
    $errors[] = $files['name'][$i] . ': ' . uploadErrorMessage((int)$files['error'][$i]);
    continue;
  }

  if ($maxFileSizeBytes > 0 && (int)$files['size'][$i] > $maxFileSizeBytes) {
    $errors[] = $files['name'][$i] . ': El archivo excede el maximo de ' . $appConfig['upload']['max_file_size_mb'] . ' MB';
    continue;
  }

  $ext = strtolower(pathinfo($files['name'][$i], PATHINFO_EXTENSION));
  if (!isset($allowed[$ext])) {
    $errors[] = $files['name'][$i] . ': Tipo de archivo no permitido';
    continue;
  }

  $name = $files['name'][$i];
  $tmp = $files['tmp_name'][$i];
  $video = isset(VIDEO_TYPES[$ext]);
  if ($name[0] === '.' || strpbrk($name, "/\\:\0") !== false || !is_uploaded_file($tmp)) {
    $errors[] = 'Nombre o archivo no válido.';
    continue;
  }
  if ($video && !class_exists('finfo')) {
    $errors[] = 'Activa la extensión Fileinfo de PHP para subir videos.';
    continue;
  }
  $mime = $video ? (new finfo(FILEINFO_MIME_TYPE))->file($tmp) : (@getimagesize($tmp)['mime'] ?? '');
  if ($mime !== $allowed[$ext]) {
    $errors[] = $name . ': Contenido o formato incorrecto';
    continue;
  }
  $directory = $video ? mediaDirectory($folder, true, true) : $targetReal;
  if (!$directory) {
    $errors[] = 'No se pudo abrir la carpeta de videos. Revisa los permisos.';
    continue;
  }
  $dest = $directory . DIRECTORY_SEPARATOR . $name;
  $pending[$i] = $dest;
}

$albums = [];
$used = combinedUsage($imgRoot, $albums);
$growth = 0;
foreach ($pending as $i => $dest) {
  if (is_link($dest)) storageUnavailable();
  $previous = is_file($dest) ? @filesize($dest) : 0;
  $size = @filesize($files['tmp_name'][$i]);
  if ($previous === false || $size === false) storageUnavailable();
  // No anticipar el espacio que liberaría una sustitución que podría fallar.
  $growth += max(0, $size - $previous);
}
if ($used >= GALLERY_LIMIT_BYTES || $growth > GALLERY_LIMIT_BYTES - $used) {
  http_response_code(413);
  echo json_encode([
    'ok' => false, 'code' => 'storage_limit', 'storage' => storageSummary($used),
    'error' => 'La carga supera el límite compartido de 2 GB. Quita imágenes o libera espacio.',
  ]);
  exit;
}

foreach ($pending as $i => $dest) {
  if (move_uploaded_file($files['tmp_name'][$i], $dest)) {
    $savedIndices[] = $i;
    $uploaded++;
  } else {
    $errors[] = $files['name'][$i] . ': No se pudo guardar';
  }
}

// Limpiar cache
$cacheFile = $targetReal . '/.meta.json';
if ($uploaded > 0 && file_exists($cacheFile)) {
  @unlink($cacheFile);
}

echo json_encode([
  'ok' => count($errors) === 0,
  'uploaded' => $uploaded,
  'savedIndices' => $savedIndices,
  'errors' => $errors,
], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
