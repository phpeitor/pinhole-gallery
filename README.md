# Media Gallery 📷
[![forthebadge](http://forthebadge.com/images/badges/uses-css.svg)](https://www.linkedin.com/in/drphp/)
[![forthebadge](http://forthebadge.com/images/badges/built-with-love.svg)](https://www.linkedin.com/in/drphp/)

<a href="https://www.instagram.com/amvsoft.tech/">
  <img src="https://cdn.dribbble.com/userupload/36814701/file/original-f485756c337f78411c0767aba0f6596f.jpg" alt="instagram" width="600">
</a>

`Hello Everyone 🙌`

**Media Gallery** es un portal privado de fotos y videos. Cada carpeta de `img/` representa un álbum o agrupa otros álbumes. PHP construye el catálogo desde el sistema de archivos, sin base de datos. El navegador consulta el catálogo, carga los archivos por páginas y permite descargar el álbum activo en ZIP.

El portal distingue dos permisos. El token de galería permite ver y descargar fotos y videos. El token de subida habilita la creación de carpetas, la carga de fotos y videos y el borrado permanente. La cuota compartida es de **2 GB** para toda la instalación.

[Instalación](#instalación) · [Configuración](#configuración) · [Arquitectura](#arquitectura) · [Flujos](#flujos) · [API](#api) · [Operación](#operación) · [Verificación](#verificación)

## Instalación

Necesitas Apache 2.4 con PHP 8.x, Composer, GD con soporte WebP, Fileinfo y ZIP. PHP necesita acceso de escritura a `img/`, `videos/` y al directorio temporal del servidor. Los recursos del frontend se sirven directamente desde el proyecto.

### 1. Preparar el proyecto

Desde la raíz del repositorio, ejecuta los comandos correspondientes a tu entorno. Ambos ejemplos conservan el archivo `.env` si ya existe.

**PowerShell**

```powershell
composer install
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env_example .env }
New-Item -ItemType Directory -Force -Path img,videos | Out-Null
php -m
```

**Linux o terminal de cPanel**

```bash
composer install --no-dev --prefer-dist --optimize-autoloader
test -f .env || cp .env_example .env
mkdir -p img videos
php -m
```

Configura `GALLERY_TOKEN` y `UPLOAD_TOKEN` en `.env` con valores distintos y difíciles de adivinar. Si migras una instalación, compara las claves con [la plantilla](.env_example) y conserva los secretos existentes. Comprueba que el PHP que atiende las peticiones web también tenga habilitadas las extensiones.

### 2. Proteger los originales

> [!IMPORTANT]
> Publica también los archivos ocultos [`img/.htaccess`](img/.htaccess) y [`videos/.htaccess`](videos/.htaccess). Ambas carpetas bloquean la lectura HTTP directa. PHP lee los archivos desde el disco y los entrega con una sesión válida mediante `php/media.php`.

Con `mod_rewrite` y `AllowOverride FileInfo`, integra estas reglas en el `.htaccess` raíz antes de las excepciones para archivos existentes. Están incluidas en [`.htaccess_example`](.htaccess_example).

```apache
RewriteEngine On
RewriteRule ^(?:img|videos)(?:/|$) - [F,NC,L]
```

Comprueba que el servidor permita esa directiva y que `mod_rewrite` esté activo si usas las reglas de la plantilla raíz. Evita publicar el directorio `.git/` y las copias de seguridad. Desactivar el listado de directorios por sí solo deja accesibles los archivos cuya ruta se conoce.

### 3. Publicar en Apache o cPanel

En local, si el proyecto está en `htdocs/gallery/`, abre [el portal local](http://127.0.0.1/gallery/). Para cPanel, conserva el controlador de PHP, las rutas de sesión y los ajustes que genera el hosting. Integra las reglas de acceso de la plantilla en el `.htaccess` activo sin sobrescribir los bloques administrados por cPanel.

| Ubicación pública | `RewriteBase` | `ErrorDocument 403` | `ErrorDocument 404` |
| --- | --- | --- | --- |
| Raíz del dominio | `/` | `/403.html` | `/404.html` |
| Subcarpeta `/fotos/` | `/fotos/` | `/fotos/403.html` | `/fotos/404.html` |

Usa esta configuración para una instalación con HTTPS. Las rutas vacías activan la detección automática.

```dotenv
APP_ENV=production
APP_DEBUG=false
APP_BASE_URL=
SESSION_COOKIE_PATH=
SESSION_COOKIE_SECURE=true
```

Para fijar la ruta, `APP_BASE_URL` admite `/`, `/fotos` o una URL completa como `https://ejemplo.com/fotos`. PHP conserva la ruta y el navegador usa el origen actual. En desarrollo por HTTP, deja `SESSION_COOKIE_SECURE=` vacío. Mantén el mismo host durante las pruebas, ya que `localhost` y `127.0.0.1` usan cookies distintas.

### 4. Comprobar el acceso

Coloca **una imagen de prueba sin datos privados** en `img/Demo/prueba.jpg` y un video de prueba en `videos/Demo/prueba.mp4`. Ejecuta estas consultas sin cookies desde una terminal Bash. En Windows puedes usar `curl.exe` y sustituir la variable por la URL de tu instalación.

```bash
base="http://127.0.0.1/gallery"
curl -s -o /dev/null -w "%{http_code}\n" "$base/.env"
curl -s -o /dev/null -w "%{http_code}\n" "$base/img/Demo/prueba.jpg"
curl -s -o /dev/null -w "%{http_code}\n" "$base/videos/Demo/prueba.mp4"
curl -s -o /dev/null -w "%{http_code}\n" "$base/php/media.php?path=Demo%2Fprueba.jpg"
```

Con las reglas anteriores, los códigos esperados son `403`, `403`, `403` y `401`, respectivamente. Si alguno devuelve `200`, revisa la respuesta y las reglas de Apache antes de cargar originales. Después, inicia sesión y comprueba que el álbum Demo muestre la imagen a través de `media.php`.

## Configuración

[`php/bootstrap.php`](php/bootstrap.php) carga el entorno con `phpdotenv`, aplica límites y configura la sesión. [`php/public_config.php`](php/public_config.php) entrega al navegador las rutas y los límites de la interfaz mediante `window.PIXITOR_CONFIG`. Los secretos permanecen en el servidor.

| Variable | Valor de plantilla | Efecto |
| --- | --- | --- |
| `GALLERY_SESSION_TTL_SECONDS` | `43200` | Vigencia del permiso de lectura, 12 horas |
| `UPLOAD_SESSION_TTL_SECONDS` | `43200` | Vigencia independiente del permiso de escritura |
| `TOKEN_MAX_ATTEMPTS` / `TOKEN_LOCK_SECONDS` | `3` / `300` | Bloqueo temporal por sesión, con contadores separados por token |
| `GALLERY_PAGE_SIZE` / `GALLERY_MAX_PAGE_SIZE` | `12` / `50` | Tamaño inicial de página y máximo del endpoint |
| `HOME_SLIDER_LIMIT` | `5` | Fotos y videos destacados en el inicio |
| `GALLERY_THUMB_WIDTH` / `GALLERY_THUMB_QUALITY` | `640` / `78` | Ancho objetivo en píxeles y calidad WebP |
| `UPLOAD_MAX_FILES` | `20` | Número máximo de archivos por envío, sujeto a `max_file_uploads` |
| `UPLOAD_MAX_FILE_SIZE_MB` | `0` | Delega el límite por archivo en PHP |
| `UPLOAD_ALLOWED_EXTENSIONS` | `jpg,jpeg,png,webp,mp4,webm` | Formatos admitidos para la carga |

La sesión puede finalizar antes del TTL si PHP elimina sus datos. Revisa `session.gc_maxlifetime` en el hosting. Para cargas grandes, contrasta `upload_max_filesize` con `post_max_size`, que limita el envío completo, incluidos los campos del formulario.

## Arquitectura

```mermaid
flowchart LR
    Browser["Navegador"] --> UI["index.html y js/photo.js"]
    UI -->|Configuración pública| Config["public_config.php"]
    UI -->|Cookie de sesión| API["Endpoints PHP"]
    Config --> Boot["bootstrap.php"]
    API --> Boot
    Boot --> Env[".env y Composer"]
    API -->|Lectura y escritura| Albums[("img/ y videos/")]
    API -->|Miniaturas| GD["gallery_media.php y GD"]
    GD --> Albums
    API -->|Uso y cuota| Storage["storage.php"]
    Storage --> Albums
    API -->|Descarga| Zip["ZIP temporal"]
```

| Responsabilidad | Archivos principales |
| --- | --- |
| Navegación, acceso, álbumes, visor y carga de archivos | [`index.html`](index.html), [`js/photo.js`](js/photo.js) |
| Componentes y diseño adaptable | [`css/index.css`](css/index.css), [`css/portal.css`](css/portal.css) |
| Resumen de almacenamiento y detalle por álbum | [`js/storage.js`](js/storage.js), [`css/storage.css`](css/storage.css), [`php/storage.php`](php/storage.php) |
| Fondo interactivo, inicio y transición de acceso | [`js/script.js`](js/script.js), [`js/motion.js`](js/motion.js), [`js/unlock.js`](js/unlock.js) |
| Índice, paginación y entrega de archivos | [`php/menu.php`](php/menu.php), [`php/list.php`](php/list.php), [`php/media.php`](php/media.php) |
| Páginas de error | [`403.html`](403.html), [`404.html`](404.html), [`js/404.js`](js/404.js) |

## Flujos

### Acceso y navegación

```mermaid
sequenceDiagram
    actor User as Visitante
    participant UI as Portal
    participant Auth as Sesión PHP
    participant Catalog as Catálogo
    User->>UI: Abrir inicio o enlace a un álbum
    UI->>Auth: GET check_token.php
    opt Sesión ausente o vencida
        UI-->>User: Mostrar formulario de acceso
        User->>UI: Introducir token
        UI->>Auth: POST token_validate.php
        Auth-->>UI: Resultado e información de bloqueo
    end
    alt Acceso válido
        UI->>Catalog: GET menu.php
        Catalog-->>UI: Árbol de álbumes y almacenamiento
        alt Inicio
            UI->>Catalog: GET home_slider.php
        else Enlace directo
            UI->>Catalog: GET list.php con la carpeta solicitada
        end
        UI-->>User: Mostrar la vista solicitada
    else Acceso rechazado
        UI-->>User: Indicar intentos restantes o tiempo de espera
    end
```

El portal conserva el fragmento de la URL, por ejemplo `#emma`, al pedir el token. El indicador de bienvenida usa los totales del catálogo y espera la primera vista. El resto del álbum se carga al desplazarse. Los enlaces para compartir apuntan al portal o al álbum y omiten los parámetros de acceso. Pinterest utiliza una portada pública genérica.

### Lectura y caché

```mermaid
flowchart TD
    A["list.php recibe folder, offset y limit"] --> B{"Sesión y carpeta válidas"}
    B -->|No| C["Respuesta de error"]
    B -->|Sí| D["Ordenar archivos y calcular firma"]
    D --> E{"Metadatos vigentes"}
    E -->|Sí| F["Leer .meta.json"]
    E -->|No| G["Obtener dimensiones y preparar miniaturas WebP"]
    G --> H["Actualizar .meta.json"]
    H --> I["Devolver total y página de items"]
    F --> I
    I --> J["Solicitar la miniatura o el original a media.php"]
    J --> K["Validar sesión y servir el archivo o responder 304"]
```

La primera consulta de un álbum grande puede tardar más. [`list.php`](php/list.php) indexa la carpeta completa antes de recortar la página. La firma incluye nombre, fecha de modificación y tamaño. Un cambio en el ancho o la calidad de las miniaturas también invalida el índice.

### Subida y cuota compartida

```mermaid
flowchart TD
    A["Elegir destino y revisar archivos"] --> B{"Permiso de subida vigente"}
    B -->|No| C["Solicitar token de subida"]
    C -->|Validado| A
    B -->|Sí| D["Crear carpetas necesarias y enviar lote"]
    D --> E["upload.php adquiere el bloqueo de escritura"]
    E --> F["Validar archivos y calcular uso y crecimiento"]
    F --> G{"Cuota llena o crecimiento superior al espacio libre"}
    G -->|Sí| H["HTTP 413 con storage_limit"]
    G -->|No| I["Guardar archivos válidos"]
    I --> J["Invalidar el índice si hubo escrituras"]
    J --> K["Devolver uploaded, savedIndices y errors"]
```

- **Cuota.** [`GALLERY_LIMIT_BYTES`](php/storage.php) fija el máximo en `2_000_000_000` bytes. El servidor cuenta las fotos y los videos de todas las carpetas visibles y omite enlaces simbólicos y directorios ocultos. Las miniaturas, los metadatos y los ZIP temporales también ocupan disco, aunque estén fuera de la cuota.
- **Reemplazos.** Un archivo con el mismo nombre sustituye al anterior. Para reservar espacio, PHP suma `max(0, tamaño nuevo − tamaño anterior)` por archivo. Si la cuota ya está llena, rechaza el envío completo, incluso si algún reemplazo reduciría el uso.
- **Concurrencia.** La subida y los borrados usan un bloqueo exclusivo sobre `img/.quota.lock`. Una copia manual o por FTP evita esta validación. El siguiente recuento incluirá los archivos que se hayan copiado.
- **Resultado parcial.** Si falla un archivo, otros pueden haberse guardado. Comprueba `savedIndices` y `errors` antes de repetir el envío. Un rechazo por cuota ocurre antes de mover los archivos del lote.

## API

Las rutas de la tabla son relativas a `php/`. El cliente usa las rutas de [`bootstrap.php`](php/bootstrap.php) y las posibles sustituciones `API_*` del entorno. En las peticiones POST, envía campos de formulario. Para subir archivos usa `multipart/form-data`.

| Método y ruta | Permiso o entrada | Resultado |
| --- | --- | --- |
| `GET public_config.php` | Público | Configuración JavaScript del cliente |
| `POST token_validate.php` | Campo `token` de galería | Valida el acceso de lectura |
| `GET check_token.php` | Cookie de sesión | Estado de lectura y bloqueo |
| `POST upload_token_validate.php` | Campo `token` de subida | Valida el acceso de escritura |
| `GET check_upload_token.php` | Cookie de sesión | Estado de escritura |
| `GET menu.php` | Lectura | `groups` y `storage`. Sin sesión devuelve `groups: []` |
| `GET home_slider.php` | Lectura, `limit` | Fotos y videos destacados |
| `GET list.php` | Lectura, `folder`, `offset`, `limit` | `total` e `items` de la carpeta |
| `GET media.php` | Lectura, `path` | Imagen, miniatura o video. Admite rangos de bytes en videos |
| `GET zip.php` | Lectura, `folder` | ZIP de los archivos directos de la carpeta |
| `POST create_folder.php` | Escritura, `parent`, `name` | Crea una carpeta bajo el destino |
| `POST upload.php` | Escritura, `folder`, `files[]` | Resultado del lote |
| `POST delete_image.php` | Escritura, `path` | Elimina una foto o un video |
| `POST delete_folder.php` | Escritura, `path`, `action` | `inspect` resume el contenido y `delete` borra el árbol |
| `GET logout.php` | Cookie de sesión | Destruye la sesión y redirige al inicio |

## Operación

### Organizar los álbumes

```text
img/
├── .htaccess
├── .quota.lock
└── Viajes/
    ├── portada.jpg
    ├── .meta.json
    ├── .thumbs/
    └── Lima/
        └── Centro/
            └── plaza.webp
```

En este ejemplo, `Viajes` y `Viajes/Lima/Centro` tienen fotos propias. `Lima` agrupa subcarpetas. El espacio de `Viajes` incluye todo el árbol, mientras que su ZIP solo contiene `portada.jpg` con el nombre interno que genera el servidor. El ZIP se crea en el directorio temporal y se elimina después de enviarlo.

### Videos MP4 y WebM

En **Subir fotos y videos** se pueden mezclar ambos formatos con imágenes. En instalaciones existentes agrega `mp4,webm` a `UPLOAD_ALLOWED_EXTENSIONS` en el `.env` del servidor. Comprueba los límites de PHP antes de subir videos grandes.

- La carpeta en `img/` define el álbum, incluso cuando está vacía. Al subir `viaje.mp4` a `Viajes/Lima`, el servidor guarda el original en `videos/Viajes/Lima/viaje.mp4`. Si importas por FTP, crea también `img/Viajes/Lima/`.
- El servidor contrasta la extensión con el tipo MIME mediante Fileinfo. Conserva los originales sin transcodificación. Si el navegador no admite el códec, el reproductor ofrece la descarga.
- El catálogo suma los dos directorios para calcular el espacio. `directCount` incluye todos los archivos del nivel y `videoCount` identifica cuántos son videos. El ZIP incluye ambos tipos. Borrar el álbum elimina también su carpeta de videos.
- Para avanzar en la reproducción, el navegador pide rangos a `media.php`. Una petición válida con `Range: bytes=0-1023` recibe `206 Partial Content`. Un rango fuera del archivo devuelve `416`.

### Mantenimiento y diagnóstico

Antes de borrar una carpeta, revisa el resumen de archivos y subcarpetas y comprueba que exista una copia recuperable de los originales. Mantén los secretos fuera del repositorio. Para restaurar, recupera los originales y las reglas de acceso, configura el entorno y vuelve a abrir los álbumes para reconstruir los índices.

| Síntoma | Qué comprobar |
| --- | --- |
| El portal vuelve a pedir el token | Host, ruta de la cookie, HTTPS, vigencia del permiso y duración de la sesión PHP |
| Un álbum no aparece | Sesión válida, permisos de lectura, extensiones compatibles y presencia de archivos en la carpeta o sus descendientes |
| Una foto reemplazada sigue igual | Fecha de modificación, tamaño, caché del navegador y `.meta.json`. Si faltan miniaturas, revisa GD y los permisos de `.thumbs/` |
| La subida devuelve `413` | Si el cuerpo contiene `storage_limit`, libera espacio. En otros casos revisa la cantidad de archivos y los límites de PHP y del servidor web |
| El recuento devuelve `503` | Permisos para recorrer `img/` y `videos/`, leer tamaños y abrir `.quota.lock` |
| El ZIP falla | Comprueba que la carpeta tenga archivos directos, que `ZipArchive` esté disponible y que el directorio temporal tenga espacio |

## Verificación

Desde la raíz del proyecto, con PHP y Node.js instalados, ejecuta estas comprobaciones de sintaxis en PowerShell. Node.js solo interviene en la verificación.

```powershell
Get-ChildItem php -Filter *.php | ForEach-Object {
    php -l $_.FullName
    if ($LASTEXITCODE -ne 0) { throw "Error en $($_.Name)" }
}
node --check js/photo.js
if ($LASTEXITCODE -ne 0) { throw "Error en photo.js" }
foreach ($file in 'script.js', 'motion.js', 'unlock.js', 'storage.js') {
    Get-Content "js/$file" -Raw -Encoding UTF8 | node --input-type=module --check
    if ($LASTEXITCODE -ne 0) { throw "Error en $file" }
}
git diff --check
```

### Pruebas de aceptación

Usa una instalación de prueba con imágenes descartables.

- [ ] Abrir un enlace directo sin sesión, validar el token y llegar al álbum solicitado. Cerrar sesión y comprobar que una petición nueva a `media.php` devuelve `401`.
- [ ] Probar el bloqueo temporal de cada token y verificar que el permiso de lectura por sí solo no permita subir ni borrar.
- [ ] Abrir un álbum de 33 fotos con páginas de 12. Confirmar que se cargan 12, 12 y 9 fotos sin duplicados.
- [ ] Revisar el visor, el menú lateral y el desplazamiento en móvil. Abrir y cerrar los diálogos con teclado.
- [ ] Crear una subcarpeta, subir dos archivos, reemplazar uno y comparar el uso del álbum con el total del panel.
- [ ] Probar un lote que supere el espacio disponible. Esperar `413` con `storage_limit` y verificar que ningún archivo del lote se haya guardado.
- [ ] Subir un MP4, un WebM y una foto juntos. Comprobar reproducción, avance, descarga y cuota. Repetir con un álbum solo de video.
- [ ] Descargar el ZIP y comparar su contenido con las fotos directas del álbum. Comprobar por separado las subcarpetas.
- [ ] Simular una carga fallida y recuperar el carrusel y el álbum con **Reintentar**.
