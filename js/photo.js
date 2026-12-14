document.addEventListener("DOMContentLoaded", async () => {
  let currentFolder = "";
  let renderIndex = 0;
  let totalItems = 0;
  let isLoading = false;
  let msnry = null;
  let HAS_TOKEN = false;
  const THUMB_WIDTH = 378;
  const FALLBACK_WIDTH = 1920;
  const FALLBACK_HEIGHT = 1280;
  const configuredPageSize = Number(window.PIXITOR_CONFIG?.pageSize);
  const CHUNK = Number.isInteger(configuredPageSize) && configuredPageSize > 0
    ? Math.min(configuredPageSize, 50)
    : 12;
  const API = {
    tokenValidate: "php/token_validate.php",
    checkToken: "php/check_token.php",
    logout: "php/logout.php",
    menu: "php/menu.php",
    homeSlider: "php/home_slider.php",
    media: "php/media.php",
    list: "php/list.php",
    zip: "php/zip.php",
    deleteImage: "php/delete_image.php",
    deleteFolder: "php/delete_folder.php",
    checkUploadToken: "php/check_upload_token.php",
    uploadTokenValidate: "php/upload_token_validate.php",
    createFolder: "php/create_folder.php",
    upload: "php/upload.php",
    ...(window.PIXITOR_CONFIG?.endpoints || {}),
  };
  const configuredUploadLimit = Number(window.PIXITOR_CONFIG?.maxUploadFiles);
  const MAX_UPLOAD_FILES = Number.isInteger(configuredUploadLimit) && configuredUploadLimit > 0
    ? configuredUploadLimit
    : 20;
  const ALLOWED_UPLOAD_EXTENSIONS = Array.isArray(window.PIXITOR_CONFIG?.allowedUploadExtensions)
    ? window.PIXITOR_CONFIG.allowedUploadExtensions
    : ["jpg", "jpeg", "png", "webp", "mp4", "webm"];
  const galleryContainer = document.querySelector(".pinhole-gallery");
  const titleEl = document.querySelector(".entry-title");
  const metaEl = document.querySelector(".entry-meta");
  const loader = document.querySelector(".infiniteLoader");

  let sentinel = document.querySelector(".infiniteSentinel");
  if (!sentinel) {
    sentinel = document.createElement("div");
    sentinel.className = "infiniteSentinel";
    sentinel.style.height = "1px";
    sentinel.style.width = "100%";
    loader?.parentNode?.insertBefore(sentinel, loader); 
  }

  let io = null;
  let activeController = null;
  let activeRequestId = 0;
  let downloadResetTimer = null;
  let homeSliderTimer = null;
  let homeVideoResizeHandler = null;
  let homeVideoLoadTimer = null;
  const tokenLockTimers = {};
  const menuRouteMap = new Map();
  let galleryMenuGroups = [];

  const HOME_HASHES = new Set(["", "/", "home", "inicio", "viewall"]);
  let activeColorThemeId = "default";
  const galleryTokenForm = document.getElementById("mc-embedded-subscribe-form");
  const galleryTokenInput = document.getElementById("token");
  const galleryTokenButton = document.getElementById("btn_token");
  const galleryTokenButtonLabel = galleryTokenButton?.querySelector(".token-button-label");
  const galleryTokenStatus = document.getElementById("mce-responses");

  function setGalleryTokenLoading(loading, label = loading ? "Validando" : "Ingresar") {
    galleryTokenForm?.classList.toggle("is-validating", loading);
    if (galleryTokenInput) galleryTokenInput.disabled = loading;
    if (galleryTokenButton) {
      galleryTokenButton.disabled = loading;
      galleryTokenButton.toggleAttribute("aria-busy", loading);
    }
    if (galleryTokenButtonLabel) galleryTokenButtonLabel.textContent = label;
  }

  // Evita que el script del tema vuelva a tomar control del layout de esta galería.
  galleryContainer?.classList.remove("pinhole-masonry", "pinhole-grid");

  document.querySelectorAll(".current-year").forEach(el => {
    el.textContent = new Date().getFullYear();
  });

  function setThemeLogo() {
    const useDarkInkLogo = activeColorThemeId === "default" || activeColorThemeId === "color-3";
    const logoSrc = useDarkInkLogo
      ? "./resources/phpeitor-pixsvg.svg?v=4"
      : "./resources/phpeitor-pixsvg-light.svg?v=2";
    document.querySelectorAll(".pinhole-site-branding img").forEach(img => {
      if (!img.src.endsWith(logoSrc.replace("./", ""))) img.src = logoSrc;
      img.removeAttribute("srcset");
    });
  }

  function applyColorTheme(themeId = "default") {
    activeColorThemeId = themeId;
    document.body.classList.remove("theme-default", "theme-color-1", "theme-color-2", "theme-color-3", "theme-color-4");
    document.body.classList.add("theme-" + themeId);
    setThemeLogo();
    window.refreshInteractiveBackground?.();
  }

  const brandingLogoObserver = new MutationObserver(setThemeLogo);
  document.querySelectorAll(".pinhole-site-branding img.pinhole-logo").forEach(img => {
    brandingLogoObserver.observe(img, { attributes: true, attributeFilter: ["src", "srcset"] });
  });
  // The bundled theme swaps its logo on breakpoints; restore Pixitor's themed SVG afterwards.
  window.addEventListener("resize", setThemeLogo, { passive: true });

  function applySwitcherStylesheet(type, themeId, url) {
    document.querySelectorAll(".pinhole-switcher-" + type).forEach(el => el.remove());
    if (themeId === "default" || !url) return;

    const stylesheet = document.createElement("link");
    stylesheet.media = "all";
    stylesheet.type = "text/css";
    stylesheet.href = url;
    stylesheet.className = "pinhole-switcher-" + type;
    stylesheet.rel = "stylesheet";
    document.head.appendChild(stylesheet);
  }

  function setSwitcherActive(type, themeId) {
    const selector = `.switcher_items a[data-type='${type}']`;
    document.querySelectorAll(selector).forEach(item => {
      item.classList.toggle("active", item.dataset.id === themeId);
      item.setAttribute("aria-pressed", String(item.dataset.id === themeId));
    });
  }

  const appearance = document.getElementById("switcher_wrap");
  const appearanceToggle = document.querySelector("#switcher_link a");
  const appearanceClose = appearance.querySelector(".switcher_close");
  const themeLabels = ["Claro", "Oscuro", "Violeta", "Atardecer", "Océano"];
  appearance.querySelectorAll(".switcher_items a").forEach(item => {
    item.setAttribute("role", "button");
    if (item.dataset.type === "color") {
      item.title = themeLabels[Number(item.dataset.id.split("-")[1]) || 0];
    } else if (item.dataset.id === "default") item.title = "Predeterminada";
    item.setAttribute("aria-label", item.title);
    item.addEventListener("keydown", event => {
      if (event.key === " ") { event.preventDefault(); item.click(); }
    });
  });
  new MutationObserver(() => {
    appearanceToggle.setAttribute("aria-expanded", String(!appearance.classList.contains("switcher_moved")));
  }).observe(appearance, { attributes: true, attributeFilter: ["class"] });
  document.addEventListener("click", event => {
    if (!appearance.classList.contains("switcher_moved") && !event.target.closest("#switcher_wrap, #switcher_link")) {
      appearanceClose.click();
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !appearance.classList.contains("switcher_moved")) {
      appearanceClose.click();
      appearanceToggle.focus();
    }
  });

  function restoreSwitcherPreference(type, storageKey, defaultId = "default") {
    const savedId = localStorage.getItem(storageKey) || defaultId;
    const savedLink = document.querySelector(`.switcher_items a[data-type='${type}'][data-id='${savedId}']`);
    if (!savedLink) return defaultId;

    applySwitcherStylesheet(type, savedId, savedLink.dataset.url || "");
    setSwitcherActive(type, savedId);
    return savedId;
  }

  const themePreferenceMigrationKey = "galleryColorThemeDarkDefaultV2";
  if (localStorage.getItem(themePreferenceMigrationKey) !== "1") {
    const previousColorPreference = localStorage.getItem("galleryColorTheme");
    if (!previousColorPreference || previousColorPreference === "default") {
      localStorage.setItem("galleryColorTheme", "color-1");
    }
    localStorage.setItem(themePreferenceMigrationKey, "1");
  }
  const restoredColorTheme = restoreSwitcherPreference("color", "galleryColorTheme", "color-1");
  restoreSwitcherPreference("font", "galleryFontTheme");
  applyColorTheme(restoredColorTheme);

  const savedRtl = localStorage.getItem("galleryRtl") === "1";
  const rtlInput = document.getElementById("show-rtl");
  if (rtlInput) {
    rtlInput.checked = savedRtl;
    if (savedRtl) {
      const stylesheet = document.createElement("link");
      stylesheet.media = "all";
      stylesheet.type = "text/css";
      stylesheet.href = rtlInput.dataset.url || "";
      stylesheet.id = "pinhole-rtl-css-custom";
      stylesheet.rel = "stylesheet";
      document.head.appendChild(stylesheet);
    }
  }

  document.querySelectorAll(".switcher_items.colors a[data-type='color']").forEach(link => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      applySwitcherStylesheet("color", link.dataset.id || "default", link.dataset.url || "");
      setSwitcherActive("color", link.dataset.id || "default");
      localStorage.setItem("galleryColorTheme", link.dataset.id || "default");
      applyColorTheme(link.dataset.id || "default");
    }, true);
  });

  document.querySelectorAll(".switcher_items.fonts a[data-type='font']").forEach(link => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      applySwitcherStylesheet("font", link.dataset.id || "default", link.dataset.url || "");
      setSwitcherActive("font", link.dataset.id || "default");
      localStorage.setItem("galleryFontTheme", link.dataset.id || "default");
    }, true);
  });

  rtlInput?.addEventListener("change", (e) => {
    e.stopImmediatePropagation();
    localStorage.setItem("galleryRtl", rtlInput.checked ? "1" : "0");
  }, true);

  // ====== Token ======
  function showGalleryTokenLock(retryAfter) {
    const input = document.getElementById("token");
    const btnToken = document.getElementById("btn_token");
    const tokenStatus = document.getElementById("mce-responses");

    input?.classList.add("input-error");
    setGalleryTokenLoading(false, "Bloqueado");
    if (btnToken) btnToken.disabled = true;
    if (!tokenStatus) return;

    tokenStatus.innerHTML = '<span class="error"><i class="fa fa-info-circle" aria-hidden="true"></i> Demasiados intentos. Regresa en <b class="token-countdown"></b></span>';
    const countdownEl = tokenStatus.querySelector(".token-countdown");

    startTokenCountdown({
      seconds: retryAfter,
      timerName: "galleryTokenLockTimer",
      render: (remaining) => {
        if (countdownEl) countdownEl.textContent = formatRetryAfter(remaining);
      },
      onDone: () => {
        setGalleryTokenLoading(false);
        input?.classList.remove("input-error");
        tokenStatus.innerHTML = '<span class="info">Ya puedes intentar nuevamente</span>';
      }
    });
  }

  galleryTokenInput?.addEventListener("input", () => {
    galleryTokenInput.classList.remove("input-error");
    galleryTokenInput.removeAttribute("aria-invalid");
    if (galleryTokenStatus) galleryTokenStatus.textContent = "";
  });

  galleryTokenForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = galleryTokenInput;
      const tokenStatus = galleryTokenStatus;
      const token = input.value.trim();
      let keepLocked = false;
      let keepUnlocking = false;
      input.classList.remove("input-error");
      if (tokenStatus) tokenStatus.innerHTML = "";

      if (!token) {
        input.classList.add("input-error");
        input.setAttribute("aria-invalid", "true");
        if (tokenStatus) tokenStatus.textContent = "Escribe tu token para ingresar.";
        input.focus();
        return;
      }

      setGalleryTokenLoading(true, "Validando");
      if (tokenStatus) tokenStatus.innerHTML = '<span class="info">Comprobando acceso seguro…</span>';

      try {
        const res = await fetch(API.tokenValidate, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "token=" + encodeURIComponent(token),
        });
        const data = await res.json();

        if (data.ok) {
          keepUnlocking = true;
          await showAccessConfirmation();
        } else if (data.locked) {
          keepLocked = true;
          showGalleryTokenLock(data.retryAfter);
          notifyUploadError("Demasiados intentos. Intenta nuevamente en unos minutos.");
        } else {
          input.classList.add("input-error");
          input.setAttribute("aria-invalid", "true");
          const message = data.attemptsLeft !== undefined
            ? "Token inválido. Intentos restantes: " + data.attemptsLeft
            : "Token inválido o vencido.";
          if (tokenStatus) {
            tokenStatus.innerHTML = '<span class="error"><i class="fa fa-info-circle" aria-hidden="true"></i> ' + message + '</span>';
          }
          if (!tokenStatus) notifyUploadError(message);
        }
      } catch (err) {
        console.error(err);
        if (tokenStatus) tokenStatus.innerHTML = '<span class="error"><i class="fa fa-info-circle" aria-hidden="true"></i> No se pudo validar. Revisa tu conexión e intenta de nuevo.</span>';
      } finally {
        if (!keepLocked && !keepUnlocking) {
          setGalleryTokenLoading(false);
          if (input.classList.contains("input-error")) {
            input.focus();
            input.select();
          }
        }
      }
    });

  function lockGallery() {
    HAS_TOKEN = false;
    document.body.classList.remove("has-token");
    document.body.classList.add("pinhole-lock");
    setDownloadActionState({ enabled: false, loading: false });
    refreshTopActionsVisibility();
    document.querySelectorAll(".pinhole-upload-trigger").forEach(el => el.style.display = "none");
  }

  function unlockGallery() {
    HAS_TOKEN = true;
    document.body.classList.add("has-token");
    document.body.classList.remove("pinhole-lock", "pinhole-sidebar-open");
    refreshTopActionsVisibility();
    document.querySelectorAll(".pinhole-upload-trigger").forEach(el => el.style.display = "");
  }

  async function showAccessConfirmation() {
    document.body.classList.remove("pinhole-sidebar-open");
    document.body.classList.add("pinhole-unlocking");
    document.querySelector(".home-guest-video")?.pause();
    setGalleryTokenLoading(true, "Abriendo");
    if (galleryTokenStatus) galleryTokenStatus.textContent = "";

    const dialog = document.createElement("dialog");
    dialog.className = "token-unlock-card";
    dialog.setAttribute("aria-labelledby", "unlock-title");
    dialog.setAttribute("aria-describedby", "unlock-message");
    dialog.innerHTML = `
      <div class="unlock-orbit" aria-hidden="true">
        <i class="fa fa-picture-o"></i>
        <span>✦</span><span>✦</span>
      </div>
      <h2 id="unlock-title">¡Ya estás <span>dentro!</span></h2>
      <p id="unlock-message">Cargando tu galería…</p>
      <div class="unlock-counts" role="status"></div>`;
    dialog.addEventListener("cancel", event => event.preventDefault());
    document.body.append(dialog);
    dialog.showModal();
    const start = performance.now();
    const motion = new AbortController();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    if (!reduced) {
      import("./unlock.js").then(module => module.animateAlbum(dialog, motion.signal)).catch(console.warn);
    }
    const counts = dialog.querySelector(".unlock-counts");
    const timeout = setTimeout(() => {
      const retry = document.createElement("button");
      retry.textContent = "Volver a intentar";
      retry.onclick = () => location.reload();
      dialog.append(retry);
    }, 12000);
    try {
      await checkToken();
      if (!HAS_TOKEN) {
        setGalleryTokenLoading(false);
        galleryTokenStatus.textContent = "No se pudo iniciar la sesión. Vuelve a ingresar.";
        if (!reduced) document.querySelector(".home-guest-video")?.play().catch(() => {});
        return;
      }
      galleryTokenInput.value = "";
      await loadDynamicMenus(true);
      let albums = 0, photos = 0, videos = 0;
      function countAlbums(nodes) {
        for (const node of nodes) {
          if (node.folder && node.id) {
            albums++;
            videos += node.videoCount || 0;
            photos += (Number(node.directCount ?? node.imageCount) || 0) - (node.videoCount || 0);
          }
          countAlbums(node.items || node.children || []);
        }
      }
      countAlbums(galleryMenuGroups);
      counts.innerHTML = `<span><b>${albums}</b> ${albums === 1 ? "álbum" : "álbumes"}</span>
        <span><b>${photos.toLocaleString("es-PE")}</b> ${photos === 1 ? "foto" : "fotos"}</span>
        ${videos ? `<span><b>${videos}</b> ${videos === 1 ? "video" : "videos"}</span>` : ""}`;

      const id = location.hash.slice(1);
      if (isHomeRoute(id)) {
        await showHomeView();
      } else {
        const route = resolveRouteInfo(id);
        await fetchAndRender(route.folder, route.title);
      }
      // Mantener legibles los totales sin esperar a descargar el álbum completo.
      const minimum = reduced ? 0 : Math.min(3100, 1350 + albums * 65 + Math.sqrt(photos + videos) * 38);
      const cover = galleryContainer.querySelector(".home-hero-slide img, .pinhole-item img");
      await Promise.all([
        Promise.race([cover?.decode().catch(() => {}), wait(3500)]),
        wait(Math.max(0, minimum - (performance.now() - start)))
      ]);
    } catch (error) {
      console.error(error);
      location.reload();
    } finally {
      clearTimeout(timeout);
      motion.abort();
      dialog.close();
      dialog.remove();
      document.body.classList.remove("pinhole-unlocking");
    }
  }

  async function checkToken() {
    try {
      const res = await fetch(API.checkToken, { cache: "no-store" });
      const data = await res.json();
      if (data.valid) {
        unlockGallery();
      } else {
        lockGallery();
        if (data.locked) showGalleryTokenLock(data.retryAfter);
      }
    } catch (e) {
      console.error(e);
      lockGallery();
    }
  }

  // ====== Helpers ======
  function fallbackIdToFolder(id) {
    const m = id.match(/^([a-zA-Z]+)(\d+)(.*)$/);
    if (m) return `${m[1]}/${m[2]}${m[3] || ""}`;
    return id.replace(/_/g, "/");
  }

  function isHomeRoute(id) {
    return HOME_HASHES.has(String(id || "").trim().toLowerCase());
  }

  function normalizeFolderSegment(value) {
    return String(value || "").replace(/[^\p{L}\p{N}_ -]/gu, "").trim().replace(/\s+/g, "_");
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function formatRetryAfter(seconds) {
    const total = Math.max(0, Number(seconds) || 0);
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    return `${minutes}:${String(rest).padStart(2, "0")}`;
  }

  function startTokenCountdown({ seconds, render, onDone, timerName }) {
    if (tokenLockTimers[timerName]) clearInterval(tokenLockTimers[timerName]);
    let remaining = Math.max(0, Number(seconds) || 0);
    render(remaining);

    tokenLockTimers[timerName] = setInterval(() => {
      remaining -= 1;
      render(Math.max(0, remaining));
      if (remaining <= 0) {
        clearInterval(tokenLockTimers[timerName]);
        tokenLockTimers[timerName] = null;
        setTimeout(() => onDone?.(), 700);
      }
    }, 1000);
  }

  function toRouteId(value) {
    return String(value || "").trim().toLowerCase();
  }

  function menuLabel(title, imageCount) {
    const count = Math.max(0, Number.parseInt(imageCount, 10) || 0);
    const safeTitle = escapeHtml(title);
    return `<span class="menu-item-label">${safeTitle}</span><span class="menu-image-count" aria-hidden="true"><i class="fa fa-image"></i>${count.toLocaleString("es-ES")}</span>`;
  }

  function registerRoute({ id, folder, title }) {
    const key = toRouteId(id);
    if (!key || !folder) return;
    menuRouteMap.set(key, {
      id: key,
      folder,
      title: title || key
    });
  }

  function indexRoutesFromDom() {
    menuRouteMap.clear();

    document.querySelectorAll("#menu-main-menu a[href^='#'], #menu-main-menu-1 a[href^='#'], #menu-main-menu-2 a[href^='#']")
      .forEach((link) => {
        const rawId = (link.getAttribute("href") || "").replace("#", "");
        if (!rawId || isHomeRoute(rawId)) return;

        const folder = link.dataset.folder || fallbackIdToFolder(rawId);
        const title = link.dataset.title || link.textContent.trim();
        registerRoute({ id: rawId, folder, title });
      });
  }

  function renderMenuItems(items, groupName, parentTitle = "") {
    return (items || []).map((item) => {
      const title = String(item.title || "");
      const fullTitleText = [groupName, parentTitle, title].filter(Boolean).join(" ");
      const id = item.id ? escapeHtml(item.id) : "";
      const folder = item.folder ? escapeHtml(item.folder) : "";
      const children = renderMenuItems(item.children, groupName, [parentTitle, title].filter(Boolean).join(" "));
      const hasChildren = children !== "";
      const count = Math.max(0, Number.parseInt(item.imageCount, 10) || 0);
      const label = menuLabel(title, count);
      const ariaLabel = `${title}, ${count} ${count === 1 ? "archivo" : "archivos"}`;
      const link = id
        ? `<a href="#${id}" data-folder="${folder}" data-title="${escapeHtml(fullTitleText)}" aria-label="${escapeHtml(ariaLabel)}">${label}</a>`
        : `<a href="${hasChildren ? "#" : "javascript:void(0)"}"${hasChildren ? ` aria-label="${escapeHtml(ariaLabel)}"` : ""}>${label}</a>`;
      const classes = [
        "menu-item",
        "menu-item-type-custom",
        "menu-item-object-custom",
        id,
        hasChildren ? "menu-item-has-children" : ""
      ].filter(Boolean).join(" ");
      return `<li class="${classes}">${link}${hasChildren ? `<ul class="sub-menu">${children}</ul>` : ""}</li>`;
    }).join("");
  }

  function buildDesktopMenu(groups) {
    const desktopRoots = document.querySelectorAll("#menu-main-menu, #menu-main-menu-1");

    desktopRoots.forEach((desktopRoot) => {
      const galleryLi = desktopRoot.querySelector(":scope > li.menu-item-has-children");
      if (!galleryLi) return;

      let subMenu = galleryLi.querySelector(":scope > ul.sub-menu");
      if (!subMenu) {
        subMenu = document.createElement("ul");
        subMenu.className = "sub-menu";
        galleryLi.appendChild(subMenu);
      }

      subMenu.innerHTML = groups.map((group) => {
      const groupName = escapeHtml(group.group);
      const groupClass = `menu-${String(group.group || "").toLowerCase().replace(/\s+/g, "-")}`;
      const groupId = group.id ? escapeHtml(group.id) : "";
      const groupFolder = group.folder ? escapeHtml(group.folder) : "";
      const hasChildren = Array.isArray(group.items) && group.items.length > 0;
      const count = Math.max(0, Number.parseInt(group.imageCount, 10) || 0);
      const groupLabel = menuLabel(group.group, count);
      const groupAriaLabel = `${group.group}, ${count} ${count === 1 ? "archivo" : "archivos"}`;
      const groupHref = groupId ? `#${groupId}` : "#";
      const groupData = groupId
        ? ` data-folder="${groupFolder}" data-title="${groupName}" aria-label="${escapeHtml(groupAriaLabel)}"`
        : ` data-menu-group="${groupName}" aria-label="${escapeHtml(groupAriaLabel)}"`;

      const children = renderMenuItems(group.items, group.group);

      const liClasses = [
        "menu-item",
        "menu-item-type-custom",
        "menu-item-object-custom",
        groupClass,
        hasChildren ? "menu-item-has-children" : ""
      ].filter(Boolean).join(" ");

      return `
        <li class="${liClasses}">
          <a href="${groupHref}"${groupData}>${groupLabel}</a>
          ${hasChildren ? `<ul class="sub-menu">${children}</ul>` : ""}
        </li>
      `;
      }).join("");
    });
  }

  function buildResponsiveMenu(groups) {
    const responsiveRoot = document.querySelector("#menu-main-menu-2");
    if (!responsiveRoot) return;

    const homeLi = responsiveRoot.querySelector(":scope > li a[href='#home']")?.closest("li");
    const homeHtml = homeLi
      ? homeLi.outerHTML
      : `<li class="menu-item menu-item-type-post_type menu-item-object-page"><a href="#home">Inicio</a></li>`;

    const groupHtml = groups.map((group) => {
      const groupName = escapeHtml(group.group);
      const groupClass = `menu-${String(group.group || "").toLowerCase().replace(/\s+/g, "-")}`;
      const groupId = group.id ? escapeHtml(group.id) : "";
      const groupFolder = group.folder ? escapeHtml(group.folder) : "";
      const hasChildren = Array.isArray(group.items) && group.items.length > 0;
      const count = Math.max(0, Number.parseInt(group.imageCount, 10) || 0);
      const groupLabel = menuLabel(group.group, count);
      const groupAriaLabel = `${group.group}, ${count} ${count === 1 ? "archivo" : "archivos"}`;
      const groupHref = groupId ? `#${groupId}` : "#";
      const groupData = groupId
        ? ` data-folder="${groupFolder}" data-title="${groupName}" aria-label="${escapeHtml(groupAriaLabel)}"`
        : ` data-menu-group="${groupName}" aria-label="${escapeHtml(groupAriaLabel)}"`;

      const children = renderMenuItems(group.items, group.group);

      const liClasses = [
        "menu-item",
        "menu-item-type-custom",
        "menu-item-object-custom",
        groupClass,
        hasChildren ? "menu-item-has-children" : ""
      ].filter(Boolean).join(" ");

      return `
        <li class="${liClasses}">
          <a href="${groupHref}"${groupData}>${groupLabel}</a>
          ${hasChildren ? `<ul class="sub-menu">${children}</ul>` : ""}
        </li>
      `;
    }).join("");

    const uploadHtml = `
      <li class="menu-item menu-item-type-custom pinhole-upload-trigger" style="display:none">
        <a href="javascript:void(0)">Subir</a>
      </li>`;
    responsiveRoot.innerHTML = `${homeHtml}${groupHtml}<li class="menu-item storage-menu"><a href="#" data-storage-open>Almacenamiento</a></li>${uploadHtml}`;
    if (HAS_TOKEN) responsiveRoot.querySelector(".pinhole-upload-trigger").style.display = "";

    responsiveRoot.querySelectorAll(".menu-item-has-children").forEach((item) => {
      if (!item.querySelector(":scope > .pinhole-nav-widget-acordion")) {
        item.querySelector(":scope > a")?.insertAdjacentHTML(
          "afterend",
          '<button class="pinhole-nav-widget-acordion" type="button" aria-label="Abrir submenú" aria-expanded="false"><i class="fa fa-angle-down" aria-hidden="true"></i></button>'
        );
      }
    });
  }

  let storageInfo = null;
  const storageDashboard = document.getElementById("storage-dashboard");

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes)) return "—";
    const unit = bytes >= 1e9 ? 3 : bytes >= 1e6 ? 2 : bytes >= 1000 ? 1 : 0;
    return (bytes / 1000 ** unit).toLocaleString("es-PE", { maximumFractionDigits: 2 }) +
      " " + ["B", "KB", "MB", "GB"][unit];
  }

  function findAlbum(entries, folder) {
    for (const entry of entries) {
      if (entry.folder === folder) return entry;
      const nested = findAlbum(entry.items || entry.children || [], folder);
      if (nested) return nested;
    }
  }

  function updateAlbumSize() {
    const button = metaEl.querySelector(".album-storage");
    if (!button) return;
    const album = findAlbum(galleryMenuGroups, currentFolder);
    button.textContent = Number.isFinite(album?.bytes)
      ? formatBytes(album.bytes) + (album.bytes > album.directBytes ? " con subcarpetas" : " · Almacenamiento")
      : "Almacenamiento";
    button.setAttribute("aria-label", "Ver almacenamiento. " + button.textContent);
  }

  function storageRows(entries, total) {
    return [...entries].sort((a, b) => b.bytes - a.bytes).map(album => {
      const children = album.items || album.children || [];
      const label = escapeHtml(album.group || album.title || "Archivos directos");
      const line = `<span class="usage-line"><span>${label}</span><strong>${formatBytes(album.bytes)}</strong></span>
        <meter min="0" max="${Math.max(1, total)}" value="${album.bytes}" aria-label="${label}"></meter>`;
      if (!children.length) return `<div class="usage-row">${line}</div>`;
      const parts = album.directBytes ? [{ title: "Archivos directos", bytes: album.directBytes }, ...children] : children;
      return `<details class="usage-row"><summary>${line}</summary>${storageRows(parts, album.bytes)}</details>`;
    }).join("");
  }

  const overview = document.getElementById("storage-overview");
  const overviewBody = document.getElementById("overview-body");
  const storageLoader = overview.querySelector(".storage-loading");
  const refreshStorage = document.getElementById("storage-refresh");
  let overviewController;

  function showAlbumStorage(album) {
    const report = document.getElementById("storage-report");
    document.getElementById("storage-title").textContent = album.group || album.title;
    const children = album.items || album.children || [];
    const { usedBytes } = storageInfo;
    const percent = usedBytes ? album.bytes * 100 / usedBytes : 0;
    const parts = album.directBytes ? [{ title: "Archivos directos", bytes: album.directBytes }, ...children] : children;
    const totalPhotos = countPhotos(album);
    report.innerHTML = `<div class="usage-summary">
      <div class="usage-ring" style="--used:${percent}%">${formatPercent(percent)}</div>
      <div><strong>${formatBytes(album.bytes)}</strong>
      <p>${totalPhotos} ${totalPhotos === 1 ? "archivo" : "archivos"}${children.length ? ` · ${children.length} ${children.length === 1 ? "subcarpeta" : "subcarpetas"}` : ""}</p></div>
      </div>
      <p class="usage-note">Este álbum ocupa el ${formatPercent(percent)} del espacio usado por la galería.</p>
      ${children.length ? '<h3>Dentro del álbum</h3>' + storageRows(parts, album.bytes) : ""}
      <button type="button" class="storage-all">${overview.open ? "Volver al panel" : "Ver almacenamiento general"} <i class="fa fa-arrow-right" aria-hidden="true"></i></button>`;
    report.querySelector(".storage-all").onclick = () => {
      storageDashboard.close();
      if (!overview.open) openStorage();
    };
    storageDashboard.showModal();
    storageDashboard.scrollTop = 0;
    if (window.gsap && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      gsap.from(report, { y: 8, opacity: 0, duration: .24, clearProps: "transform,opacity", overwrite: true });
    }
  }

  function formatPercent(value) {
    if (value > 0 && value < .1) return "<0,1 %";
    return Math.min(value < 100 ? 99.9 : 100, value).toLocaleString("es-PE", { maximumFractionDigits: 1 }) + "%";
  }

  function countPhotos(album) {
    const children = album.items || album.children || [];
    const direct = album.directCount ?? (album.directBytes ? album.imageCount || 0 : 0);
    return children.reduce((sum, child) => sum + countPhotos(child), direct);
  }

  function updateCapacity() {
    const box = document.getElementById("upload-capacity");
    const submit = document.getElementById("btn-upload");
    if (!box || !submit) return;
    box.hidden = !storageInfo;
    if (!storageInfo) return;
    const { freeBytes, limitBytes } = storageInfo;
    const selected = selectedUploadFiles.reduce((sum, file) => sum + file.size, 0);
    box.classList.toggle("capacity-warning", freeBytes === 0 || selected > freeBytes);
    box.textContent = freeBytes === 0 ? "Almacenamiento lleno. Elimina archivos para poder subir más."
      : formatBytes(freeBytes) + " disponibles de " + formatBytes(limitBytes) +
        (selected > freeBytes ? ". La selección supera el espacio libre. Solo cabrá si reemplaza archivos." : "");
    if (!submit.hasAttribute("aria-busy")) submit.disabled = freeBytes === 0;
  }

  function setStorageLoading(loading) {
    refreshStorage.disabled = loading;
    storageLoader.hidden = !loading;
    overviewBody.hidden = loading;
    overviewBody.setAttribute("aria-busy", String(loading));
  }

  overview.addEventListener("close", () => {
    overviewController?.abort();
    setStorageLoading(false);
    overviewBody.replaceChildren();
    document.body.classList.remove("storage-open");
  });
  refreshStorage.addEventListener("click", () => openStorage());

  async function openStorage(albumFolder = "") {
    if (!HAS_TOKEN) return;
    if (document.body.classList.contains("pinhole-sidebar-open")) document.querySelector(".pinhole-sidebar-close")?.click();
    if (albumFolder && storageInfo) {
      const album = findAlbum(galleryMenuGroups, albumFolder);
      if (album) return showAlbumStorage(album);
    }
    overviewController?.abort();
    overviewController = new AbortController();
    const { signal } = overviewController;
    if (!overview.open) {
      overview.showModal();
      overview.scrollTop = 0;
      document.body.classList.add("storage-open");
    }
    setStorageLoading(true);
    try {
      const [dashboard] = await Promise.all([
        import("./storage.js?v=2"),
        loadDynamicMenus(),
        new Promise(resolve => setTimeout(resolve, 350))
      ]);
      if (signal.aborted) return;
      if (!storageInfo) throw new Error("No hay datos de almacenamiento");
      dashboard.render(overviewBody, galleryMenuGroups, storageInfo, {
        signal, formatBytes, formatPercent, countPhotos, escapeHtml, showAlbumStorage
      });
    } catch (error) {
      if (!signal.aborted) overviewBody.innerHTML = '<p role="alert">No se pudo consultar el espacio. Pulsa Actualizar para reintentar.</p>';
      console.warn(error);
    } finally {
      if (!signal.aborted) setStorageLoading(false);
    }
  }

  async function loadDynamicMenus(required = false) {
    try {
      const res = await fetch(API.menu, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const data = await res.json();
      const groups = Array.isArray(data?.groups) ? data.groups : [];
      galleryMenuGroups = groups;
      storageInfo = data.storage || null;
      updateAlbumSize();
      buildDesktopMenu(groups);
      buildResponsiveMenu(groups);
      const albums = document.querySelector(".home-album-slot");
      if (albums) albums.innerHTML = renderHomeAlbumRail();
    } catch (err) {
      storageInfo = null;
      if (required) throw err;
      console.error("No se pudo construir el menú dinámico", err);
    } finally {
      indexRoutesFromDom();
    }
  }

  function resolveRouteInfo(id, fallbackTitle = "") {
    const key = toRouteId(id);
    const mapped = menuRouteMap.get(key);
    if (mapped) {
      return { folder: mapped.folder, title: mapped.title || fallbackTitle || key };
    }

    return {
      folder: fallbackIdToFolder(id),
      title: fallbackTitle || id.replace(/\d+/g, m => " " + m + " ").trim()
    };
  }

  function getRouteIdByFolder(folder) {
    const normalizedFolder = String(folder || "").trim();
    for (const route of menuRouteMap.values()) {
      if (route.folder === normalizedFolder) return route.id;
    }
    return "";
  }

  function shareOptions() {
    // Solo rutas del menú. La URL actual puede contener parámetros de acceso.
    const page = new URL(location.pathname, location.origin);
    page.hash = getRouteIdByFolder(currentFolder);
    const url = page.href;
    const text = "Media PHPeitor · Se requiere un token de acceso";
    const media = new URL("./resources/gallery-cover.png", page).href;
    const link = (base, params) => base + "?" + new URLSearchParams(params);
    return [
      { id: "facebook", label: "Facebook", url: link("https://www.facebook.com/sharer/sharer.php", { u: url }) },
      { id: "twitter", label: "X (Twitter)", url: link("https://twitter.com/intent/tweet", { text, url }) },
      { id: "pinterest", label: "Pinterest", url: link("https://www.pinterest.com/pin/create/button/", { url, media, description: text }) }
    ];
  }

  function updateShareLinks() {
    const target = currentFolder ? "del álbum" : "de la galería";
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    document.getElementById("share-caption").textContent =
      "Compartir enlace " + target + (local ? " · Solo funciona en este equipo" : " · Se requiere un token");
    document.querySelector(".pinhole-share .meks_ess").replaceChildren(...shareOptions().map(({ id, label, url }) => {
      const a = document.createElement("a");
      a.className = "meks_ess-item prevent-share-popup socicon-" + id;
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.title = "Compartir enlace " + target + " en " + label;
      a.setAttribute("aria-label", a.title);
      const name = document.createElement("span");
      name.textContent = label;
      a.append(name);
      return a;
    }));
  }

  function getGalleryRoutes() {
    return Array.from(menuRouteMap.values()).filter(route => route.id && route.folder);
  }

  function setStickyGalleryNavVisible(visible) {
    document.body.classList.toggle("gallery-sticky-bottom-ready", visible);
  }

  function updateStickyGalleryNav(routeId = "") {
    const stickyBar = document.querySelector(".pinhole-sticky-bottom");
    if (!stickyBar) return;

    const routes = getGalleryRoutes();
    const activeId = toRouteId(routeId || getRouteIdByFolder(currentFolder) || location.hash.replace("#", ""));
    const activeIndex = routes.findIndex(route => route.id === activeId);
    const canNavigate = HAS_TOKEN && routes.length > 1 && activeIndex >= 0 && !isHomeRoute(activeId);

    setStickyGalleryNavVisible(canNavigate);
    if (!canNavigate) return;

    const previousRoute = routes[(activeIndex - 1 + routes.length) % routes.length];
    const nextRoute = routes[(activeIndex + 1) % routes.length];
    const previousLink = stickyBar.querySelector(".slot-left");
    const nextLink = stickyBar.querySelector(".slot-right");

    if (previousLink) {
      previousLink.href = `#${previousRoute.id}`;
      previousLink.dataset.galleryNav = previousRoute.id;
      previousLink.querySelector("span").textContent = previousRoute.title;
      previousLink.setAttribute("aria-label", `Galería anterior: ${previousRoute.title}`);
      previousLink.title = previousRoute.title;
    }

    if (nextLink) {
      nextLink.href = `#${nextRoute.id}`;
      nextLink.dataset.galleryNav = nextRoute.id;
      nextLink.querySelector("span").textContent = nextRoute.title;
      nextLink.setAttribute("aria-label", `Siguiente galería: ${nextRoute.title}`);
      nextLink.title = nextRoute.title;
    }
  }

  function ensureTopActions() {
    let bar = document.querySelector(".pinhole-top-actions");
    if (bar) return bar;

    bar = document.createElement("div");
    bar.className = "pinhole-top-actions";
    bar.setAttribute("aria-label", "Acciones rápidas");
    bar.innerHTML = `
      <a class="top-action-btn mobile-menu-action pinhole-action-sidebar has-tooltip" href="javascript:void(0);" data-tooltip="Ver galerías" aria-label="Ver galerías">
        <i class="fa fa-bars" aria-hidden="true"></i>
      </a>
      <a class="top-action-btn download-all download-cta has-tooltip is-disabled" href="#" data-tooltip="Descargar galería" aria-label="Descargar galería" aria-disabled="true">
        <i class="fa fa-download" aria-hidden="true"></i>
      </a>
      <a class="top-action-btn logout-action has-tooltip" href="${escapeHtml(API.logout)}" data-tooltip="Cerrar sesión" aria-label="Cerrar sesión">
        <i class="fa fa-sign-out" aria-hidden="true"></i>
      </a>
    `;

    document.body.appendChild(bar);
    return bar;
  }

  function setDownloadActionState({ enabled = false, loading = false } = {}) {
    const btn = ensureTopActions().querySelector(".download-all");
    if (!btn) return;

    btn.classList.toggle("is-disabled", !enabled || loading);
    btn.classList.toggle("is-loading", loading);
    btn.setAttribute("aria-disabled", (!enabled || loading) ? "true" : "false");
  }

  function setDownloadActionVisibility(visible) {
    const btn = ensureTopActions().querySelector(".download-all");
    if (!btn) return;
    btn.classList.toggle("is-hidden-action", !visible);
  }

  function setTopActionsVisibility(visible) {
    ensureTopActions().classList.toggle("is-hidden", !visible);
  }

  function refreshTopActionsVisibility() {
    const currentId = location.hash.replace("#", "");
    const isHome = isHomeRoute(currentId);
    setTopActionsVisibility(HAS_TOKEN);
    setDownloadActionVisibility(!isHome);
    updateStickyGalleryNav(currentId);
  }

  function stopHomeSlider() {
    if (homeSliderTimer) {
      clearInterval(homeSliderTimer);
      homeSliderTimer = null;
    }
  }

  // Recortes de 200 × 200 en la lámina animada de 1600 × 1200.
  const albumEmojis = [
    [426, 270], [690, 270], [964, 270], [396, 505],
    [941, 468], [427, 721], [678, 728], [971, 725]
  ];

  function renderHomeAlbumRail() {
    const findFirstChildAlbum = (items, path = []) => {
      for (const item of items || []) {
        const itemPath = [...path, String(item.title || "")].filter(Boolean);
        if (item.id && item.folder) {
          return {
            id: item.id,
            folder: item.folder,
            title: itemPath.join(" ")
          };
        }
        const nested = findFirstChildAlbum(item.children, itemPath);
        if (nested) return nested;
      }
      return null;
    };

    const parentAlbums = galleryMenuGroups.map((group) => {
      if (group.id && group.folder) {
        return { group, destination: { id: group.id, folder: group.folder, title: String(group.group || group.id) } };
      }
      const firstChild = findFirstChildAlbum(group.items);
      return firstChild ? { group, destination: firstChild } : null;
    }).filter(Boolean).slice(0, 12);
    if (parentAlbums.length === 0) return "";

    const albumLinks = parentAlbums.map(({ group, destination }, index) => {
      const title = String(group.group || group.id);
      const [x, y] = albumEmojis[index % albumEmojis.length];
      const destinationTitle = [title, destination.title].filter((part, partIndex) => partIndex === 0 || part !== title).join(" ");
      return `
        <a class="home-album-link story-tone-${index % 6}" href="#${escapeHtml(destination.id)}"
           data-menu-group="${escapeHtml(title)}" data-folder="${escapeHtml(destination.folder)}"
           data-title="${escapeHtml(destinationTitle)}"
           aria-label="Abrir álbum ${escapeHtml(destinationTitle)}">
          <span class="home-story-avatar" aria-hidden="true">
            <span><span class="emoji-sprite home-story-emoji" style="--emoji-x:${x / 14}%;--emoji-y:${y / 10}%"></span></span>
          </span>
          <span class="home-album-name">${escapeHtml(title)}</span>
          ${Number.isFinite(group.bytes) ? `<small class="album-weight">${formatBytes(group.bytes)}</small>` : ""}
        </a>
      `;
    }).join("");

    return `
      <div class="home-album-section">
        <div class="home-album-heading"><span>Álbumes</span><span>${parentAlbums.length}</span></div>
        <nav class="home-album-rail" aria-label="Acceso rápido a álbumes">${albumLinks}</nav>
      </div>
    `;
  }

  function showInteractiveBackground() {
    document.body.classList.toggle("show-interactive-background", true);
  }

  function showHomeView() {
    showInteractiveBackground();
    document.body.classList.add("home-intro");
    document.body.classList.remove("home-story-ready");
    if (homeVideoLoadTimer) {
      clearTimeout(homeVideoLoadTimer);
      homeVideoLoadTimer = null;
    }
    if (homeVideoResizeHandler) {
      window.removeEventListener("resize", homeVideoResizeHandler);
      homeVideoResizeHandler = null;
    }
    if (activeController) activeController.abort();
    activeController = new AbortController();
    const requestId = ++activeRequestId;
    const guestVideos = ["2.mp4", "3.mp4", "4.mp4", "5.mp4"];
    const homeVideo = guestVideos[Math.floor(Math.random() * guestVideos.length)];

    stopHomeSlider();
    disconnectIO();
    destroyMasonry();
    showLoader(false);

    currentFolder = "";
    updateShareLinks();
    renderIndex = 0;
    totalItems = 0;
    isLoading = false;

    titleEl.textContent = "Tu espacio de recuerdos";
    metaEl.textContent = "";
    setDownloadActionState({ enabled: false, loading: false });
    setTopActionsVisibility(HAS_TOKEN);
    setDownloadActionVisibility(false);
    updateStickyGalleryNav("home");

    galleryContainer.style.height = "auto";
    galleryContainer.style.minHeight = "0";
    galleryContainer.style.paddingBottom = "0";
    galleryContainer.classList.add("pinhole-gallery-loaded");

    galleryContainer.innerHTML = `
      <section class="home-hero" aria-label="Presentación de la galería">
        <div class="home-welcome">
          <span class="home-welcome-kicker"><i class="fa fa-lock" aria-hidden="true"></i> Galer&iacute;a privada</span>
          ${HAS_TOKEN ? '<h2>Tus <span>recuerdos</span></h2>' : '<h2>Momentos que <span>se quedan.</span></h2>'}
          <p>Vuelve a tus fotos y videos favoritos en un solo&nbsp;lugar.</p>
          ${HAS_TOKEN ? `<div class="home-album-slot">${renderHomeAlbumRail()}</div>` : ""}
        </div>
        <div class="home-hero-visual">
          <div class="memory-stack">
          <div class="home-hero-slider is-loading" aria-label="Imágenes destacadas aleatorias">
          ${HAS_TOKEN
            ? `<div class="home-hero-slider-loader">Cargando recuerdos...</div>`
            : `<video class="home-guest-video" src="./resources/${homeVideo}" muted loop playsinline preload="auto" aria-label="Video de presentación"></video>`
          }
          </div>
          <div class="memory-knot" aria-hidden="true"></div>
          </div>
        </div>
      </section>
    `;

    const hero = galleryContainer.querySelector(".home-hero");
    const { signal } = activeController;
    import("./motion.js").then(module => module.present(hero, signal)).catch(console.warn);
    if (HAS_TOKEN) {
      return loadHomeSlider(requestId, activeController.signal);
    } else {
      document.body.classList.remove("pinhole-sidebar-open");
      hero.querySelector(".home-welcome").append(galleryTokenForm);
      const slider = galleryContainer.querySelector(".home-hero-slider");
      slider?.classList.add("is-guest-video");
      const video = slider?.querySelector(".home-guest-video");
      if (video && slider) {
        const attemptedVideos = new Set([homeVideo]);
        const clearVideoLoadTimer = () => {
          if (homeVideoLoadTimer) clearTimeout(homeVideoLoadTimer);
          homeVideoLoadTimer = null;
        };
        homeVideoResizeHandler = () => {
          if (!video.videoWidth || !video.videoHeight) return;
          const ratio = video.videoWidth / video.videoHeight;
          const maxWidth = Math.min(460, slider.parentElement.clientWidth || window.innerWidth - 64);
          const maxHeight = Math.min(440, window.innerHeight * 0.46);
          const width = Math.min(maxWidth, maxHeight * ratio);
          hero.style.setProperty("--video-width", width + "px");
          slider.style.width = `${width}px`;
          slider.style.height = `${width / ratio}px`;
        };
        const showVideoFallback = () => {
          clearVideoLoadTimer();
          if (homeVideoResizeHandler) window.removeEventListener("resize", homeVideoResizeHandler);
          homeVideoResizeHandler = null;
          slider.classList.remove("is-loading");
          slider.classList.add("has-video-error");
          slider.innerHTML = '<div class="home-video-fallback"><i class="fa fa-film" aria-hidden="true"></i><span>El video no está disponible</span><small>Vuelve a intentarlo más tarde.</small></div>';
        };
        const tryNextVideo = () => {
          clearVideoLoadTimer();
          const nextVideo = guestVideos.find(source => !attemptedVideos.has(source));
          if (!nextVideo) {
            showVideoFallback();
            return;
          }
          attemptedVideos.add(nextVideo);
          video.src = `./resources/${nextVideo}`;
          video.load();
          homeVideoLoadTimer = setTimeout(tryNextVideo, 10000);
        };

        video.addEventListener("loadedmetadata", homeVideoResizeHandler);
        video.addEventListener("loadeddata", () => {
          clearVideoLoadTimer();
          slider.classList.remove("is-loading");
          if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
          const playback = video.play();
          playback?.catch(error => {
            if (error.name === "NotAllowedError") video.controls = true;
            else if (error.name !== "AbortError") tryNextVideo();
          });
        }, { once: true });
        video.addEventListener("error", tryNextVideo);
        homeVideoResizeHandler();
        window.addEventListener("resize", homeVideoResizeHandler, { passive: true });
        homeVideoLoadTimer = setTimeout(tryNextVideo, 10000);
      }
    }
  }

  async function loadHomeSlider(requestId, signal) {
    try {
      const sliderLimit = Math.min(Number(window.PIXITOR_CONFIG?.homeSliderLimit) || 5, 10);
      const res = await fetch(`${API.homeSlider}?limit=${sliderLimit}`, { signal, cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const data = await res.json();
      if (requestId !== activeRequestId) return;

      renderHomeSlider(Array.isArray(data.items) ? data.items : []);
    } catch (e) {
      if (e.name === "AbortError") return;
      console.error(e);
      if (requestId === activeRequestId) renderHomeSlider([], true);
    }
  }

  function renderGalleryPlaceholder(container, message, retry) {
    const isSlider = container.classList.contains("home-hero-slider");
    container.innerHTML = `
      <div class="album-placeholder ${isSlider ? "home-hero-slider-empty" : ""}">
        <i class="fa fa-picture-o" aria-hidden="true"></i>
        <h2 role="status">${escapeHtml(message)}</h2>
        <button type="button" class="${retry ? "retry-gallery" : "pinhole-upload-trigger"}">${retry ? "Reintentar" : "Subir archivos"}</button>
      </div>`;
    if (retry) container.querySelector(".retry-gallery").addEventListener("click", retry);
  }

  function renderHomeSlider(items, failed = false) {
    const slider = galleryContainer.querySelector(".home-hero-slider");
    if (!slider) return;

    stopHomeSlider();
    document.body.classList.remove("home-story-ready");

    if (!items.length) {
      slider.classList.remove("is-loading");
      renderGalleryPlaceholder(slider, failed ? "No se pudieron cargar las fotos" : "Aún no hay fotos",
        failed ? showHomeView : null);
      return;
    }

    slider.classList.remove("is-loading");
    document.body.classList.add("home-story-ready");
    const slideHtml = items.map((item, index) => {
      if (item.type === "video") return '<div class="home-hero-slide" aria-hidden="true"></div>';
      const src = escapeHtml(item.thumb || item.url || "");
      return `
        <div class="home-hero-slide" aria-hidden="true">
          <img src="${src}" alt="Recuerdo destacado ${index + 1}" loading="${index === 0 ? "eager" : "lazy"}" decoding="async">
        </div>
      `;
    }).join("");

    slider.innerHTML = `
      <div class="home-slider-deck">
        <div class="home-story-indicators" aria-hidden="true">${items.map((_, index) => `<i${index === 0 ? ' class="is-active"' : ""}></i>`).join("")}</div>
        ${slideHtml}
        <button type="button" class="home-story-nav home-story-prev" aria-label="Imagen anterior"><i class="fa fa-chevron-left" aria-hidden="true"></i></button>
        <button type="button" class="home-story-nav home-story-next" aria-label="Imagen siguiente"><i class="fa fa-chevron-right" aria-hidden="true"></i></button>
        <span class="home-story-count" aria-hidden="true"></span>
      </div>
    `;

    let activeIndex = 0;
    const slides = Array.from(slider.querySelectorAll(".home-hero-slide"));
    slides.forEach((slide, i) => {
      if (items[i].type === "video") slide.append(videoTile(items[i].url, items[i].filename));
    });
    const indicators = Array.from(slider.querySelectorAll(".home-story-indicators i"));
    const counter = slider.querySelector(".home-story-count");

    const showSlide = (index) => {
      activeIndex = (index + slides.length) % slides.length;
      slides.forEach((slide, index) => {
        slide.classList.toggle("is-active", index === activeIndex);
        slide.inert = index !== activeIndex;
        slide.setAttribute("aria-hidden", index === activeIndex ? "false" : "true");
      });
      indicators.forEach((indicator, index) => {
        indicator.classList.toggle("is-active", index === activeIndex);
        indicator.classList.toggle("is-done", index < activeIndex);
      });
      if (counter) counter.textContent = `${String(activeIndex + 1).padStart(2, "0")} / ${String(slides.length).padStart(2, "0")}`;
    };

    showSlide(0);
    const previousButton = slider.querySelector(".home-story-prev");
    const nextButton = slider.querySelector(".home-story-next");
    if (items.length < 2) {
      if (previousButton) previousButton.disabled = true;
      if (nextButton) nextButton.disabled = true;
      return;
    }

    previousButton?.addEventListener("click", () => showSlide(activeIndex - 1));
    nextButton?.addEventListener("click", () => showSlide(activeIndex + 1));

    if (!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      const pauseRotation = () => {
        if (homeSliderTimer) clearInterval(homeSliderTimer);
        homeSliderTimer = null;
      };
      const resumeRotation = () => {
        pauseRotation();
        homeSliderTimer = setInterval(() => {
          if (!document.hidden && !overview.open && !storageDashboard.open && !videoPlayer.open) showSlide(activeIndex + 1);
        }, 4800);
      };
      slider.addEventListener("mouseenter", pauseRotation);
      slider.addEventListener("mouseleave", resumeRotation);
      slider.addEventListener("focusin", pauseRotation);
      slider.addEventListener("focusout", (event) => {
        if (!slider.contains(event.relatedTarget)) resumeRotation();
      });
      resumeRotation();
    }
  }

  function getParentFromMenu(id) {
    const child = document.querySelector(`a[href="#${id}"]`);
    if (!child) return null;

    const parentUl = child.closest("ul.sub-menu");
    if (!parentUl) return null;

    const parentLi = parentUl.closest("li.menu-item-has-children");
    if (!parentLi) return null;

    const parentLink = parentLi.querySelector(":scope > a");
    return parentLink ? parentLink.textContent.trim() : null;
  }

  const videoPlayer = document.getElementById("video-player");
  const movie = videoPlayer.querySelector("video");
  const playbackError = videoPlayer.querySelector("p");
  videoPlayer.addEventListener("close", () => {
    movie.pause();
    movie.removeAttribute("src");
    movie.load();
  });
  movie.addEventListener("error", () => { playbackError.hidden = false; });
  videoPlayer.addEventListener("click", event => {
    if (event.target === videoPlayer) videoPlayer.close();
  });

  function videoTile(url, filename) {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "video-tile";
    tile.setAttribute("aria-label", "Reproducir " + filename);
    tile.innerHTML = '<video muted playsinline preload="metadata" aria-hidden="true"></video><i class="fa fa-play" aria-hidden="true"></i><span></span>';
    const preview = tile.querySelector("video");
    const badge = tile.querySelector("span");
    badge.textContent = filename.split(".").pop().toUpperCase();
    preview.addEventListener("loadedmetadata", () => {
      if (!Number.isFinite(preview.duration)) return;
      const seconds = Math.floor(preview.duration);
      badge.textContent = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
    });
    preview.src = url + "#t=0.1";
    tile.addEventListener("click", () => {
      videoPlayer.querySelector("strong").textContent = filename;
      const download = videoPlayer.querySelector("a");
      download.href = url;
      download.download = filename;
      playbackError.hidden = true;
      movie.src = url;
      videoPlayer.showModal();
      movie.play().catch(error => {
        if (error.name === "NotSupportedError") playbackError.hidden = false;
      });
    });
    return tile;
  }

  function buildPinholeItem(folder, itemData) {
    let filename, thumb, realW, realH;

    if (typeof itemData === "string") {
      filename = itemData;
      thumb = "";
      realW = FALLBACK_WIDTH;
      realH = FALLBACK_HEIGHT;
    } else {
      filename = itemData.filename;
      thumb = itemData.thumb || "";
      realW = Number(itemData.width) || FALLBACK_WIDTH;
      realH = Number(itemData.height) || FALLBACK_HEIGHT;
    }

    // Si la metadata viene corrupta (0/NaN), evita alturas gigantes que rompen Masonry.
    if (!Number.isFinite(realW) || realW <= 0) realW = FALLBACK_WIDTH;
    if (!Number.isFinite(realH) || realH <= 0) realH = FALLBACK_HEIGHT;

    const sourcePath = `${folder}/${filename}`;
    const thumbPath = thumb ? `${folder}/${thumb}` : sourcePath;
    const url = `${API.media}?path=${encodeURIComponent(sourcePath)}`;
    const imgSrc = `${API.media}?path=${encodeURIComponent(thumbPath)}`;
    const thumbH = Math.round(THUMB_WIDTH * (realH / realW));

    const wrap = document.createElement("div");
    wrap.className = "pinhole-item col-lg-4 col-md-4 col-sm-6 is-loading-image";
    if (itemData.type === "video") {
      wrap.classList.replace("is-loading-image", "is-loaded-image");
      wrap.innerHTML = '<button type="button" class="gallery-delete-image" aria-label="Eliminar video"><i class="fa fa-trash" aria-hidden="true"></i></button>';
      wrap.querySelector("button").dataset.path = sourcePath;
      wrap.prepend(videoTile(url, filename));
      return wrap;
    }
    wrap.innerHTML = `
      <a class="item-link" href="${url}" data-size='{"width":${realW},"height":${realH}}'>
        <img
          src="${imgSrc}"
          alt=""
          width="${THUMB_WIDTH}"
          height="${thumbH}"
          loading="lazy"
          decoding="async"
          fetchpriority="low"
        >
      </a>
      <button type="button" class="gallery-delete-image" data-path="${escapeHtml(sourcePath)}" aria-label="Eliminar imagen">
        <i class="fa fa-trash" aria-hidden="true"></i>
      </button>
    `;

    const img = wrap.querySelector("img");
    const markLoaded = () => {
      wrap.classList.remove("is-loading-image");
      wrap.classList.add("is-loaded-image");
    };

    if (img.complete) {
      markLoaded();
    } else {
      img.addEventListener("load", markLoaded, { once: true });
      img.addEventListener("error", () => {
        wrap.classList.remove("is-loading-image");
        wrap.classList.add("is-error-image");
      }, { once: true });
    }

    return wrap;
  }

  function destroyMasonry() {
    if (msnry) {
      msnry.destroy();
      msnry = null;
    }

    if (window.jQuery && typeof window.jQuery.fn?.masonry === "function") {
      try {
          const $gallery = window.jQuery(galleryContainer);
          if ($gallery.data("masonry")) {
            $gallery.masonry("destroy");
          }
      } catch (_) {
        // Ignorar: puede no existir una instancia previa de jQuery Masonry.
      }
    }

    galleryContainer?.classList.remove("masonry", "pinhole-gallery-loaded");
  }

  function disconnectIO() {
    if (io) {
      io.disconnect();
      io = null;
    }
  }

  function showLoader(show) {
    if (!loader) return;
    loader.style.display = show ? "block" : "none";
  }

  function showEmptyGallery(folder, titleText, failed = false) {
    showInteractiveBackground();
    const id = folder.replace(/\//g, ""); // fix
    const parent = getParentFromMenu(id);

    titleEl.textContent = titleText || parent || "Galería vacía";
    metaEl.textContent = "";
    setDownloadActionState({ enabled: false, loading: false });

    destroyMasonry();
    disconnectIO();
    showLoader(false);

    galleryContainer.style.height = "auto";
    galleryContainer.style.minHeight = "0";
    galleryContainer.style.paddingBottom = "40px";
    galleryContainer.classList.add("pinhole-gallery-loaded");
    renderGalleryPlaceholder(galleryContainer, failed ? "No se pudo cargar el álbum" : "Este álbum está vacío",
      failed ? () => fetchAndRender(folder, titleText) : null);
  }

  async function fetchList({ folder, offset, limit, signal }) {
    const url = `${API.list}?folder=${encodeURIComponent(folder)}&offset=${offset}&limit=${limit}`;
    const res = await fetch(url, { signal, cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data || !Array.isArray(data.items)) return { total: 0, items: [] };
    return data;
  }

  // ====== Render principal ======
  let currentTitle = "";

  async function fetchAndRender(folder, titleText = "") {
    if (!HAS_TOKEN) return;
    document.body.classList.remove("home-intro");
    if (homeVideoLoadTimer) {
      clearTimeout(homeVideoLoadTimer);
      homeVideoLoadTimer = null;
    }
    if (homeVideoResizeHandler) {
      window.removeEventListener("resize", homeVideoResizeHandler);
      homeVideoResizeHandler = null;
    }
    showInteractiveBackground();
    setDownloadActionVisibility(true);

    currentFolder = folder;
    currentTitle = titleText;
    updateShareLinks();
    updateStickyGalleryNav(getRouteIdByFolder(folder));

    stopHomeSlider();

    // cancela request previo
    if (activeController) activeController.abort();
    activeController = new AbortController();
    const requestId = ++activeRequestId;

    isLoading = true;
    showLoader(true);

    disconnectIO();
    destroyMasonry();

    currentFolder = folder;
    renderIndex = 0;
    totalItems = 0;
    galleryContainer.innerHTML = "";

    try {
      const data = await fetchList({
        folder,
        offset: 0,
        limit: CHUNK,
        signal: activeController.signal,
      });

      // si llegó tarde (otro request ganó), ignorar
      if (requestId !== activeRequestId) return;

      totalItems = data.total || 0;
      renderIndex = data.items.length;

      if (data.items.length === 0) {
        showEmptyGallery(folder, titleText);
        return;
      }

      const frag = document.createDocumentFragment();
      const newElems = data.items.map(item => buildPinholeItem(folder, item));
      newElems.forEach(el => frag.appendChild(el));
      galleryContainer.appendChild(frag);

      msnry = new Masonry(galleryContainer, {
        itemSelector: ".pinhole-item",
        percentPosition: true,
        transitionDuration: 0
      });

      updateMasonryOnLoad(newElems, requestId);

      // Title
      titleEl.textContent = titleText || folder;

      metaEl.innerHTML = `
        <span class="photo-count">${totalItems} ${data.videoCount ? (totalItems === 1 ? "archivo" : "archivos") : (totalItems === 1 ? "foto" : "fotos")}</span>
        <button type="button" class="album-storage" data-storage-open>Almacenamiento</button>
      `;

      updateAlbumSize();
      setDownloadActionState({ enabled: totalItems > 0, loading: false });
      setTopActionsVisibility(true);

      // Infinite scroll habilitar/deshabilitar
      if (renderIndex < totalItems) {
        setupInfiniteScroll();
      } else {
        disconnectIO();
        showLoader(false);
      }
    } catch (e) {
      if (e.name === "AbortError") return; // cambio de galería
      console.error(e);
      if (requestId === activeRequestId) showEmptyGallery(folder, titleText, true);
    } finally {
      if (requestId === activeRequestId) {
        isLoading = false;
        showLoader(false);
      }
    }
  }

  function updateMasonryOnLoad(elements, requestId) {
    const imgLoad = imagesLoaded(elements);
    imgLoad.on("progress", () => {
      if (requestId === activeRequestId) msnry.layout();
    });
    imgLoad.on("always", () => {
      if (requestId !== activeRequestId) return;
      msnry.reloadItems();
      msnry.layout();
      galleryContainer.classList.add("pinhole-gallery-loaded");
    });
  }

  function setupInfiniteScroll() {
    disconnectIO();

    io = new IntersectionObserver(
      (entries, observer) => {
        if (observer !== io) return;
        const entry = entries[entries.length - 1];
        if (!entry.isIntersecting) return;
        if (isLoading) return;
        if (renderIndex >= totalItems) return;
        renderMore();
      },
      { rootMargin: window.matchMedia("(max-width: 600px)").matches
          ? "0px 0px 40px"
          : "0px 0px 360px" }
    );

    io.observe(sentinel);
  }

  async function renderMore() {
    if (!HAS_TOKEN) return;
    if (isLoading) return;
    if (renderIndex >= totalItems) return;

    isLoading = true;
    showLoader(true);

    const requestId = activeRequestId;

    try {
      const data = await fetchList({
        folder: currentFolder,
        offset: renderIndex,
        limit: CHUNK,
        signal: activeController?.signal,
      });

      if (requestId !== activeRequestId) return;

      if (!data.items || data.items.length === 0) {
        showLoader(false);
        disconnectIO();
        return;
      }

      const frag = document.createDocumentFragment();
      const newElems = data.items.map(item => buildPinholeItem(currentFolder, item));
      newElems.forEach(el => frag.appendChild(el));
      galleryContainer.appendChild(frag);

      renderIndex += data.items.length;

      msnry.appended(newElems);
      msnry.layout();

      updateMasonryOnLoad(newElems, requestId);

      if (renderIndex >= totalItems) {
        disconnectIO();
      } else {
        // Si el marcador sigue visible, no hay otro cruce de umbral.
        io.unobserve(sentinel);
        io.observe(sentinel);
      }
    } catch (e) {
      if (e.name === "AbortError") return;
      console.error(e);
    } finally {
      if (requestId === activeRequestId) {
        isLoading = false;
        showLoader(false);
      }
    }
  }

  // ====== Delegación de eventos (más limpio) ======
  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".download-all");
    if (!btn) return;
    e.preventDefault();

    if (!HAS_TOKEN) {
      notifyUploadError("Necesitas validar el token de acceso antes de descargar.");
      return;
    }

    if (!currentFolder || btn.classList.contains("is-disabled")) {
      notifyUploadError("Selecciona una galería antes de descargar.");
      return;
    }

    if (downloadResetTimer) {
      clearTimeout(downloadResetTimer);
      downloadResetTimer = null;
    }

    setDownloadActionState({ enabled: true, loading: true });

    const url = `${API.zip}?folder=${encodeURIComponent(currentFolder)}`;
    const a = document.createElement("a");
    a.href = url;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    downloadResetTimer = setTimeout(() => {
      setDownloadActionState({ enabled: true, loading: false });
      downloadResetTimer = null;
    }, 5000);
  });

  // ====== Navegación de menú ======
  document.addEventListener("click", (e) => {
    const clickedDesktopMenu = e.target.closest("#menu-main-menu, #menu-main-menu-1");
    if (!clickedDesktopMenu) {
      document.querySelectorAll("#menu-main-menu li.menu-open, #menu-main-menu-1 li.menu-open").forEach((item) => {
        item.classList.remove("menu-open");
        item.querySelector(":scope > a")?.setAttribute("aria-expanded", "false");
      });
    }

    const accordion = e.target.closest(".pinhole-responsive-menu .pinhole-nav-widget-acordion");
    if (accordion) {
      window.setTimeout(() => {
        const expanded = accordion.closest("li")?.classList.contains("active") || false;
        accordion.setAttribute("aria-expanded", String(expanded));
        accordion.setAttribute("aria-label", expanded ? "Cerrar submenú" : "Abrir submenú");
      }, 80);
      return;
    }

    if (e.target.closest("[data-storage-open]")) {
      e.preventDefault();
      openStorage(e.target.closest(".album-storage") ? currentFolder : "");
      return;
    }
    const parentShortcut = e.target.closest(".home-album-link[data-menu-group]");
    if (parentShortcut && !parentShortcut.dataset.folder) {
      e.preventDefault();
      const groupName = parentShortcut.dataset.menuGroup;
      const desktopAnchors = Array.from(document.querySelectorAll("#menu-main-menu a[data-menu-group], #menu-main-menu-1 a[data-menu-group]"));
      const desktopAnchor = desktopAnchors.find(anchor => anchor.dataset.menuGroup === groupName && anchor.closest("li")?.classList.contains("menu-item-has-children"));

      if (desktopAnchor && desktopAnchor.closest(".pinhole-main-nav")?.getClientRects().length) {
        const groupItem = desktopAnchor.closest("li.menu-item-has-children");
        const galleryItem = groupItem?.parentElement?.closest("li.menu-item-has-children");
        galleryItem?.classList.add("menu-open");
        groupItem?.classList.add("menu-open");
        desktopAnchor.setAttribute("aria-expanded", "true");
      } else {
        const responsiveAnchor = Array.from(document.querySelectorAll("#menu-main-menu-2 a[data-menu-group]"))
          .find(anchor => anchor.dataset.menuGroup === groupName);
        const groupItem = responsiveAnchor?.closest("li.menu-item-has-children");
        if (groupItem) {
          if (!document.body.classList.contains("pinhole-sidebar-open")) {
            document.querySelector(".pinhole-action-sidebar")?.click();
          }
          if (!groupItem.classList.contains("active")) {
            groupItem.querySelector(":scope > .pinhole-nav-widget-acordion")?.click();
          }
          groupItem.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
      }
      return;
    }

    const link = e.target.closest("#menu-main-menu a[href^='#'], #menu-main-menu-1 a[href^='#'], #menu-main-menu-2 a[href^='#'], .pinhole-sticky-bottom a[href^='#'], .pinhole-site-branding a[rel='home'], .home-album-link[href^='#']");
    if (!link) return;

    // En escritorio, abrir grupos con clic evita depender de una trayectoria
    // precisa del puntero para alcanzar opciones cortas como «test».
    const menuItem = link.closest("li.menu-item-has-children");
    const childMenu = menuItem?.querySelector(":scope > ul.sub-menu");
    if (childMenu && link.closest("#menu-main-menu, #menu-main-menu-1")) {
      const willOpen = !menuItem.classList.contains("menu-open");
      const hasRoute = Boolean(link.dataset.folder) && link.getAttribute("href") !== "#";
      // Si el grupo también representa un álbum, primer clic abre sus niveles;
      // el siguiente clic en el mismo título navega a ese álbum.
      if (!willOpen && hasRoute) {
        // Deja que continúe el manejador de navegación de álbumes.
      } else {
        e.preventDefault();
        const siblingList = menuItem.parentElement;
        siblingList?.querySelectorAll(":scope > li.menu-open").forEach((sibling) => {
          if (sibling !== menuItem) sibling.classList.remove("menu-open");
        });
        menuItem.classList.toggle("menu-open", willOpen);
        link.setAttribute("aria-expanded", String(willOpen));
        return;
      }
    }

    const href = link.getAttribute("href") || "";
    const isBrandHome = link.matches(".pinhole-site-branding a[rel='home']");
    let id = isBrandHome ? "home" : href.replace("#", "");

    if (!id) {
      e.preventDefault();
      return;
    }

    if (link.closest(".pinhole-sidebar")) document.querySelector(".pinhole-sidebar-close").click();
    if (isHomeRoute(id)) {
      e.preventDefault();
      history.replaceState(null, "", "#home");
      showHomeView();
      return;
    }

    if (!HAS_TOKEN) {
      e.preventDefault();
      return;
    }

    e.preventDefault();
    history.replaceState(null, "", "#" + id);
    updateStickyGalleryNav(id);

    const fallbackTitle = link.dataset.title || link.textContent.trim();
    const route = resolveRouteInfo(id, fallbackTitle);
    fetchAndRender(route.folder, route.title);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    document.querySelectorAll("#menu-main-menu li.menu-open, #menu-main-menu-1 li.menu-open").forEach((item) => {
      item.classList.remove("menu-open");
      item.querySelector(":scope > a")?.setAttribute("aria-expanded", "false");
    });
  });

  // ====== Init ======
  await loadDynamicMenus();

  let id = location.hash.replace("#", "");
  if (isHomeRoute(id)) id = "home";

  ensureTopActions();
  setDownloadActionState({ enabled: false, loading: false });
  setTopActionsVisibility(false);

  const link = document.querySelector(`a[href="#${id}"]`);
  const titleText = link
    ? (link.dataset.title || link.textContent.trim())
    : id.replace(/\d+/g, m => " " + m + " ").trim();

  checkToken().then(() => {
    if (isHomeRoute(id)) {
      history.replaceState(null, "", "#home");
      showHomeView();
      return;
    }

    if (HAS_TOKEN) {
      const route = resolveRouteInfo(id, titleText);
      fetchAndRender(route.folder, route.title);
      return;
    }

    // Mantener el hash para abrir el álbum solicitado después de validar.
    showHomeView();
  });

  // ====== PhotoSwipe (click en imagen) ======
  galleryContainer.addEventListener("click", (e) => {
    if (!HAS_TOKEN) return;

    const deleteBtn = e.target.closest(".gallery-delete-image");
    if (deleteBtn) {
      e.preventDefault();
      e.stopPropagation();

      if (!uploadTokenValid) {
        notifyUploadError("Valida el token de subida antes de eliminar archivos.");
        return;
      }

      const path = deleteBtn.dataset.path || "";
      if (!path) return;

      alertify.confirm("¿Eliminar este archivo?", "El archivo se eliminará del álbum de forma permanente.", async () => {
        deleteBtn.disabled = true;
        try {
          const formData = new FormData();
          formData.append("path", path);
          const res = await fetch(API.deleteImage, { method: "POST", body: formData });
          const data = await res.json();
          if (!data.ok) {
            notifyUploadError(data.error || "No se pudo eliminar el archivo.");
            deleteBtn.disabled = false;
            return;
          }
          notifyUploadSuccess("Archivo eliminado correctamente.");
          await loadDynamicMenus();
          if (currentFolder && currentTitle) fetchAndRender(currentFolder, currentTitle);
        } catch (err) {
          console.error(err);
          notifyUploadError("No se pudo eliminar el archivo. Intenta nuevamente.");
          deleteBtn.disabled = false;
        }
      }, () => {}).set({
        labels: { ok: "Eliminar", cancel: "Cancelar" },
        defaultFocus: "cancel", closable: true, closableByDimmer: true
      });
      return;
    }

    const link = e.target.closest("a.item-link");
    if (!link) return;

    e.preventDefault();
    e.stopPropagation();

    const allLinks = Array.from(galleryContainer.querySelectorAll("a.item-link"));
    const index = allLinks.indexOf(link);

    const items = allLinks.map(a => {
      const size = JSON.parse(a.dataset.size || '{"width":1920,"height":1280}');
      return {
        src: a.href,
        w: size.width,
        h: size.height
      };
    });

    const pswp = new PhotoSwipe(
      document.querySelector(".pswp"),
      PhotoSwipeUI_Default,
      items,
      {
        index,
        history: false,
        shareEl: true,
        shareButtons: shareOptions(),
        getImageURLForShare: () => "",
        getPageURLForShare: () => "",
        getTextForShare: () => "",
        fullscreenEl: true,
        zoomEl: true,
        closeEl: true,
        counterEl: true,
        captionEl: false
      }
    );

    // Botón download
    pswp.listen("beforeChange", () => {
      const btn = document.querySelector(".pswp__button--download");
      if (btn) {
        btn.href = pswp.currItem.src;
        btn.download = pswp.currItem.src.split("/").pop();
      }
    });

    pswp.init();
  });

  // ====== Upload modal ======
  const uploadModal = document.getElementById("upload-modal");
  const modalClose = uploadModal?.querySelector(".upload-modal-close");
  const uploadTokenSection = document.getElementById("upload-token-section");
  const uploadFormSection = document.getElementById("upload-form-section");
  const uploadTokenInput = document.getElementById("upload-token-input");
  const btnUploadToken = document.getElementById("btn-upload-token");
  const uploadTokenStatus = document.getElementById("upload-token-status");
  const uploadForm = document.getElementById("upload-form");
  const folderSelect = document.getElementById("upload-folder");
  const folderCombobox = document.querySelector("[data-upload-combobox]");
  const folderTrigger = document.getElementById("upload-folder-trigger");
  const folderTriggerValue = folderTrigger?.querySelector(".upload-combobox-value");
  const folderSearch = document.getElementById("upload-folder-search");
  const folderResults = document.getElementById("upload-folder-results");
  const deleteFolderButton = document.getElementById("btn-delete-upload-folder");
  const deleteFolderHint = document.getElementById("folder-delete-hint");
  const newAlbumName = document.getElementById("new-album-name");
  const folderLevelList = document.getElementById("folder-level-list");
  const addFolderLevelButton = document.getElementById("add-folder-level");
  const folderPathPreview = document.getElementById("folder-path-preview");
  const fileInput = document.getElementById("upload-files");
  const fileDropzone = document.getElementById("upload-dropzone");
  const fileSummary = document.getElementById("upload-file-summary");
  const preview = document.getElementById("upload-preview");
  const status = document.getElementById("upload-status");
  const btnUpload = document.getElementById("btn-upload");
  const uploadProgress = document.getElementById("upload-progress");
  const uploadProgressTitle = document.getElementById("upload-progress-title");
  const uploadProgressDetail = document.getElementById("upload-progress-detail");
  const uploadProgressSteps = Array.from(document.querySelectorAll("[data-upload-step]"));

  let uploadTokenValid = false;
  let uploadAlbumOptions = [];
  let selectedUploadFiles = [];
  let preparedFolder = "";
  let uploadOpener;
  let uploadProgressTimer = null;
  let folderLevelInputs = [];
  let alertifyLiftObserver = null;

  function liftAlertifyNotifier() {
    const lift = () => {
      document.querySelectorAll(".ajs-notifier").forEach((notifier) => {
        const modalIsOpen = uploadModal?.classList.contains("open");
        const host = modalIsOpen ? uploadModal : document.body;
        if (notifier.parentElement !== host) host.appendChild(notifier);
        notifier.style.setProperty("position", modalIsOpen ? "absolute" : "fixed", "important");
        notifier.style.setProperty("top", modalIsOpen ? "12px" : "max(14px, env(safe-area-inset-top))", "important");
        notifier.style.setProperty("right", modalIsOpen ? "12px" : "max(14px, env(safe-area-inset-right))", "important");
        notifier.style.setProperty("bottom", "auto", "important");
        notifier.style.setProperty("left", "auto", "important");
        notifier.style.setProperty("width", modalIsOpen ? "min(390px, calc(100% - 24px))" : "min(390px, calc(100vw - 28px))", "important");
        notifier.style.setProperty("z-index", "2147483647", "important");
        notifier.style.setProperty("isolation", "isolate", "important");
      });
    };
    if (!alertifyLiftObserver && document.body) {
      alertifyLiftObserver = new MutationObserver(lift);
      alertifyLiftObserver.observe(document.body, { childList: true, subtree: true });
    }
    requestAnimationFrame(lift);
    setTimeout(lift, 80);
  }

  function notifyUploadError(message) {
    if (status) status.replaceChildren();
    alertify.error(escapeHtml(String(message || "Ocurrió un error. Intenta nuevamente.")));
    liftAlertifyNotifier();
  }

  function notifyUploadSuccess(message) {
    if (status) status.replaceChildren();
    alertify.success(escapeHtml(String(message || "Listo.")));
    liftAlertifyNotifier();
  }

  function stopUploadProgressTicker() {
    if (uploadProgressTimer !== null) clearTimeout(uploadProgressTimer);
    uploadProgressTimer = null;
  }

  function cycleUploadProgressDetails(messages, index = 0) {
    stopUploadProgressTicker();
    if (!uploadProgressDetail || !messages.length) return;

    uploadProgressDetail.textContent = messages[index];
    uploadProgressTimer = setTimeout(() => {
      cycleUploadProgressDetails(messages, (index + 1) % messages.length);
    }, 900);
  }

  function keepUploadProgressVisible(startedAt) {
    const remaining = Math.max(0, 1800 - (Date.now() - startedAt));
    return remaining ? new Promise(resolve => setTimeout(resolve, remaining)) : Promise.resolve();
  }

  function setUploadProgress(step, visible = true) {
    if (!uploadProgress) return;
    uploadProgress.hidden = !visible;
    if (!visible) {
      stopUploadProgressTicker();
      return;
    }

    const progressCopy = {
      prepare: ["Preparando tus archivos", "Estamos organizando el destino y preparando los archivos."],
      send: ["Subiendo tus archivos", "Enviando los archivos al servidor. Puede tardar un momento."],
      finish: ["Casi listo", "Esperando la confirmación del servidor."],
    };
    const [title, detail] = progressCopy[step] || progressCopy.prepare;
    if (uploadProgressTitle) uploadProgressTitle.textContent = title;
    if (uploadProgressDetail) uploadProgressDetail.textContent = detail;

    const steps = ["prepare", "send", "finish"];
    const activeIndex = steps.indexOf(step);
    uploadProgressSteps.forEach((item, index) => {
      item.classList.toggle("done", index < activeIndex);
      item.classList.toggle("active", index === activeIndex);
    });
  }

  function setUploadTokenState(valid) {
    uploadTokenValid = valid;
    document.body.classList.toggle("has-upload-token", valid);
  }

  async function checkUploadToken() {
    try {
      const res = await fetch(API.checkUploadToken, { cache: "no-store" });
      const data = await res.json();
      setUploadTokenState(Boolean(data.valid));
    } catch {
      setUploadTokenState(false);
    }
  }

  async function openUploadModal() {
    if (!uploadModal) return;
    if (uploadModal.classList.contains("open")) return;
    clearUploadForm();
    uploadOpener = document.activeElement;
    uploadModal.classList.add("open");
    uploadModal.querySelector(".upload-modal-content").scrollTop = 0;
    document.body.classList.add("upload-modal-active");
    if (uploadTokenInput) uploadTokenInput.value = "";
    if (uploadTokenStatus) uploadTokenStatus.innerHTML = "";
    await checkUploadToken();
    if (!uploadModal.classList.contains("open")) return;
    if (uploadTokenValid) {
      if (uploadTokenSection) uploadTokenSection.style.display = "none";
      if (uploadFormSection) uploadFormSection.style.display = "block";
      loadFolderList();
      folderTrigger.focus();
    } else {
      if (uploadTokenSection) uploadTokenSection.style.display = "block";
      if (uploadFormSection) uploadFormSection.style.display = "none";
      uploadTokenInput.focus();
    }
  }

  function closeUploadModal() {
    if (!uploadModal) return;
    if (btnUpload.hasAttribute("aria-busy")) return;
    closeUploadAlbumCombobox();
    uploadModal.classList.remove("open");
    uploadOpener?.focus();
    document.body.classList.remove("upload-modal-active");
  }

  document.addEventListener("click", (e) => {
    if (e.target.closest(".pinhole-upload-trigger") && HAS_TOKEN) {
      e.preventDefault();
      if (document.body.classList.contains("pinhole-sidebar-open")) {
        document.querySelector(".pinhole-sidebar-close").click();
        document.querySelector(".mobile-menu-action")?.focus();
      }
      openUploadModal();
    }
  });

  uploadModal?.addEventListener("keydown", e => {
    if (e.key === "Escape" && e.target !== folderSearch && !folderCombobox.classList.contains("open")) {
      e.stopPropagation();
      closeUploadModal();
    }
    if (e.key !== "Tab") return;
    const controls = [...uploadModal.querySelectorAll("button,input,select,[tabindex]")]
      .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
    const first = controls[0], last = controls.at(-1);
    if (e.shiftKey && e.target === first || !e.shiftKey && e.target === last) {
      e.preventDefault();
      (e.shiftKey ? last : first)?.focus();
    }
  });

  if (modalClose) modalClose.addEventListener("click", closeUploadModal);

  if (btnUploadToken) {
    btnUploadToken.addEventListener("click", async () => {
      if (!uploadTokenInput || !uploadTokenStatus) return;
      const token = uploadTokenInput.value.trim();
      if (!token) {
        uploadTokenInput.classList.add("input-error");
        notifyUploadError("Escribe el token de subida para continuar.");
        uploadTokenInput.focus();
        return;
      }
      uploadTokenInput.classList.remove("input-error");
      uploadTokenStatus.innerHTML = '<span class="info">Validando...</span>';
      try {
        const res = await fetch(API.uploadTokenValidate, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "token=" + encodeURIComponent(token),
        });
        const data = await res.json();
        if (data.ok) {
          setUploadTokenState(true);
          uploadTokenStatus.innerHTML = "";
          if (uploadTokenSection) uploadTokenSection.style.display = "none";
          if (uploadFormSection) uploadFormSection.style.display = "block";
          uploadTokenInput.value = "";
          if (!selectedUploadFiles.length) loadFolderList();
          (selectedUploadFiles.length ? btnUpload : folderTrigger).focus();
        } else if (data.locked) {
          uploadTokenInput.classList.add("input-error");
          uploadTokenInput.focus();
          btnUploadToken.disabled = true;
          uploadTokenStatus.innerHTML = '<span class="error"><i class="fa fa-info-circle" aria-hidden="true"></i> Demasiados intentos. Intenta nuevamente en <b class="token-countdown"></b></span>';
          notifyUploadError("Se alcanzó el límite de intentos. Podrás probar de nuevo cuando termine el contador.");
          const countdownEl = uploadTokenStatus.querySelector(".token-countdown");
          startTokenCountdown({
            seconds: data.retryAfter,
            timerName: "uploadTokenLockTimer",
            render: (remaining) => {
              if (countdownEl) countdownEl.textContent = formatRetryAfter(remaining);
            },
            onDone: () => {
              btnUploadToken.disabled = false;
              uploadTokenInput.classList.remove("input-error");
              uploadTokenStatus.innerHTML = '<span class="info">Ya puedes intentar nuevamente</span>';
            }
          });
        } else {
          uploadTokenInput.classList.add("input-error");
          uploadTokenInput.focus();
          uploadTokenStatus.innerHTML = "";
          notifyUploadError(data.attemptsLeft !== undefined
            ? `El token no es válido. Te quedan ${data.attemptsLeft} intento(s).`
            : "El token no es válido o ya expiró.");
        }
      } catch {
        uploadTokenInput.classList.add("input-error");
        uploadTokenInput.focus();
        uploadTokenStatus.innerHTML = "";
        notifyUploadError("No se pudo validar el token. Revisa tu conexión e inténtalo de nuevo.");
      }
    });

    uploadTokenInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        btnUploadToken.click();
      }
    });
  }

  async function loadFolderList() {
    if (!folderSelect) return;
    folderSelect.innerHTML = '<option value="">-- Seleccionar existente --</option>';
    folderSelect.disabled = true;
    uploadAlbumOptions = [];
    if (deleteFolderButton) deleteFolderButton.hidden = true;
    if (deleteFolderHint) deleteFolderHint.hidden = true;
    renderUploadAlbumOptions();
    try {
      const res = await fetch(API.menu, { cache: "no-store" });
      const data = await res.json();
      const groups = Array.isArray(data?.groups) ? data.groups : [];
      storageInfo = data.storage || null;
      updateCapacity();
      groups.forEach(g => {
        const parentFolder = g.parentFolder || g.folder;
        if (parentFolder) {
          const opt = document.createElement("option");
          opt.value = parentFolder;
          opt.textContent = g.group;
          folderSelect.appendChild(opt);
          uploadAlbumOptions.push({
            value: parentFolder,
            label: g.group,
            meta: g.folder ? "Álbum principal" : "Álbum padre · crear subcarpeta aquí",
          });
        }
        const addNestedOptions = (items, ancestors = []) => {
          (items || []).forEach(item => {
            const trail = [...ancestors, item.title];
            const label = [g.group, ...trail].join(" / ");
            const opt = document.createElement("option");
            opt.value = item.folder;
            opt.textContent = label;
            folderSelect.appendChild(opt);
            uploadAlbumOptions.push({ value: item.folder, label, meta: "Carpeta dentro de " + g.group });
            addNestedOptions(item.children, trail);
          });
        };
        addNestedOptions(g.items);
      });
    } catch {
      // ignore
    } finally {
      folderSelect.disabled = false;
      renderUploadAlbumOptions();
    }
  }

  function closeUploadAlbumCombobox() {
    folderCombobox?.classList.remove("open");
    folderTrigger?.setAttribute("aria-expanded", "false");
  }

  function openUploadAlbumCombobox() {
    if (!folderCombobox || !folderTrigger) return;
    folderCombobox.classList.add("open");
    folderTrigger.setAttribute("aria-expanded", "true");
    renderUploadAlbumOptions();
    setTimeout(() => folderSearch?.focus(), 0);
  }

  function selectUploadAlbum(value, label) {
    if (folderSelect) folderSelect.value = value;
    if (folderTriggerValue) folderTriggerValue.textContent = label || "Buscar o seleccionar álbum";
    if (deleteFolderButton) deleteFolderButton.hidden = !value;
    if (deleteFolderHint) deleteFolderHint.hidden = !value;
    if (folderSearch) folderSearch.value = "";
    setUploadInvalid(folderTrigger, false);
    closeUploadAlbumCombobox();
    updateFolderPathPreview();

    const routeId = getRouteIdByFolder(value);
    if (HAS_TOKEN && routeId) {
      history.replaceState(null, "", "#" + routeId);
      fetchAndRender(value, label);
    }
  }

  async function deleteSelectedFolder() {
    const path = folderSelect?.value || "";
    if (!path || !deleteFolderButton) return;

    deleteFolderButton.disabled = true;
    try {
      const inspectForm = new FormData();
      inspectForm.append("action", "inspect");
      inspectForm.append("path", path);
      const inspectResponse = await fetch(API.deleteFolder, { method: "POST", body: inspectForm, cache: "no-store" });
      const details = await inspectResponse.json();
      if (!inspectResponse.ok || !details.ok) {
        throw new Error(details.error || "No se pudo revisar la carpeta seleccionada.");
      }

      const folderText = escapeHtml(path.replaceAll("/", " › "));
      const fileCount = details.images + (details.videos || 0);
      const imageText = `${fileCount} ${fileCount === 1 ? "archivo" : "archivos"}`;
      const folderCountText = `${details.folders} ${details.folders === 1 ? "carpeta" : "carpetas"}`;
      const message = `<p>Vas a eliminar <b>${folderText}</b> y todo su contenido.</p>
        <p>Se eliminarán <b>${folderCountText}</b> y <b>${imageText}</b>.</p>
        <p><b>Esta acción no se puede deshacer.</b></p>`;

      alertify.confirm("Eliminar carpeta", message, async () => {
        try {
          const deleteForm = new FormData();
          deleteForm.append("action", "delete");
          deleteForm.append("path", path);
          const response = await fetch(API.deleteFolder, { method: "POST", body: deleteForm, cache: "no-store" });
          const result = await response.json();
          if (!response.ok || !result.ok) {
            throw new Error(result.error || "No se pudo eliminar la carpeta.");
          }

          const removedPath = result.path || path;
          if (currentFolder === removedPath || currentFolder.startsWith(removedPath + "/")) {
            history.replaceState(null, "", "#home");
            showHomeView();
          }
          folderSelect.value = "";
          if (folderTriggerValue) folderTriggerValue.textContent = "Buscar o seleccionar álbum";
          deleteFolderButton.hidden = true;
          if (deleteFolderHint) deleteFolderHint.hidden = true;
          await loadFolderList();
          await loadDynamicMenus();
          notifyUploadSuccess(`Carpeta “${removedPath.replaceAll("/", " › ")}” eliminada.`);
        } catch (error) {
          notifyUploadError(error.message || "No se pudo eliminar la carpeta.");
        } finally {
          deleteFolderButton.disabled = false;
        }
      }, () => {
        deleteFolderButton.disabled = false;
      }).set({
        labels: { ok: "Eliminar", cancel: "Conservar" },
        defaultFocus: "cancel",
        closable: true,
        closableByDimmer: true,
      });
    } catch (error) {
      deleteFolderButton.disabled = false;
      notifyUploadError(error.message || "No se pudo revisar la carpeta seleccionada.");
    }
  }

  deleteFolderButton?.addEventListener("click", deleteSelectedFolder);

  function renderUploadAlbumOptions() {
    if (!folderResults) return;
    const query = (folderSearch?.value || "").trim().toLowerCase();
    const filtered = uploadAlbumOptions.filter(option => {
      return option.label.toLowerCase().includes(query) || option.value.toLowerCase().includes(query);
    });

    if (filtered.length === 0) {
      folderResults.innerHTML = '<div class="upload-combobox-empty">No hay albums que coincidan</div>';
      return;
    }

    folderResults.innerHTML = "";
    filtered.forEach(option => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "upload-combobox-option";
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", folderSelect?.value === option.value ? "true" : "false");
      button.dataset.value = option.value;
      button.innerHTML = '<span>' + escapeHtml(option.label) + '</span>'
        + (option.meta ? '<small>' + escapeHtml(option.meta) + '</small>' : '');
      button.addEventListener("click", () => selectUploadAlbum(option.value, option.label));
      folderResults.appendChild(button);
    });
  }

  function setUploadInvalid(el, invalid) {
    el?.classList.toggle("upload-invalid", invalid);
  }

  function clearUploadValidation() {
    setUploadInvalid(folderTrigger, false);
    setUploadInvalid(newAlbumName, false);
    setUploadInvalid(fileDropzone, false);
  }

  if (folderTrigger) {
    folderTrigger.addEventListener("click", () => {
      setUploadInvalid(folderTrigger, false);
      folderCombobox?.classList.contains("open") ? closeUploadAlbumCombobox() : openUploadAlbumCombobox();
    });
  }

  if (folderSearch) {
    folderSearch.addEventListener("input", renderUploadAlbumOptions);
    folderSearch.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeUploadAlbumCombobox();
        folderTrigger.focus();
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const firstOption = folderResults?.querySelector(".upload-combobox-option");
        if (firstOption) {
          e.preventDefault();
          selectUploadAlbum(firstOption.dataset.value || "", firstOption.querySelector("span")?.textContent || "");
        }
      }
    });
  }

  document.addEventListener("click", (e) => {
    if (folderCombobox && !folderCombobox.contains(e.target)) closeUploadAlbumCombobox();
  });

  // Upload mode tabs
  const uploadTabs = document.querySelectorAll(".upload-tab");
  const modeExisting = document.getElementById("upload-mode-existing");
  const modeNew = document.getElementById("upload-mode-new");
  let uploadMode = "existing";

  uploadTabs.forEach(tab => {
    tab.addEventListener("click", () => {
      uploadTabs.forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      uploadMode = tab.dataset.mode;
      if (modeExisting) modeExisting.classList.toggle("active", uploadMode === "existing");
      if (modeNew) modeNew.classList.toggle("active", uploadMode === "new");
      if (modeExisting) modeExisting.hidden = uploadMode !== "existing";
      if (modeNew) modeNew.hidden = uploadMode !== "new";
      clearUploadValidation();
      updateFolderPathPreview();
    });
  });

  function clearUploadForm() {
    if (fileInput) fileInput.value = "";
    selectedUploadFiles = [];
    preparedFolder = "";
    document.getElementById("upload-selection-feedback").textContent = "";
    if (btnUpload) btnUpload.textContent = "Subir archivos";
    if (preview) preview.innerHTML = "";
    if (fileSummary) fileSummary.textContent = "Sin archivos seleccionados";
    if (status) status.innerHTML = "";
    setUploadProgress("prepare", false);
    if (newAlbumName) newAlbumName.value = "";
    folderLevelInputs = [];
    if (folderLevelList) folderLevelList.replaceChildren();
    if (folderLevelList) folderLevelList.hidden = true;
    if (addFolderLevelButton) addFolderLevelButton.innerHTML = '<i class="fa fa-plus" aria-hidden="true"></i> Añadir carpeta';
    if (folderPathPreview) {
      folderPathPreview.hidden = true;
      folderPathPreview.replaceChildren();
    }
    if (btnUpload) btnUpload.disabled = false;
    updateCapacity();
    if (folderSelect) folderSelect.value = "";
    if (folderTriggerValue) folderTriggerValue.textContent = "Buscar o seleccionar álbum";
    if (folderSearch) folderSearch.value = "";
    closeUploadAlbumCombobox();
    clearUploadValidation();
    // Reset mode to "Album existente"
    uploadMode = "existing";
    uploadTabs.forEach(t => t.classList.remove("active"));
    if (uploadTabs[0]) uploadTabs[0].classList.add("active");
    if (modeExisting) modeExisting.classList.add("active");
    if (modeNew) modeNew.classList.remove("active");
    if (modeExisting) modeExisting.hidden = false;
    if (modeNew) modeNew.hidden = true;
  }

  function updateFolderPathPreview() {
    if (!folderPathPreview) return;
    const base = uploadMode === "new"
      ? newAlbumName?.value.trim()
      : (folderSelect?.value ? folderTriggerValue?.textContent.trim() : "Selecciona un álbum");
    const levels = folderLevelInputs.map(input => input.value.trim()).filter(Boolean);
    const parts = [base, ...levels].filter(Boolean);
    folderPathPreview.replaceChildren();
    if (!levels.length) {
      folderPathPreview.hidden = true;
      return;
    }
    folderPathPreview.hidden = false;
    const label = document.createElement("span");
    label.className = "folder-path-caption";
    label.textContent = "Destino";
    const breadcrumb = document.createElement("strong");
    breadcrumb.textContent = parts.join("  ›  ");
    folderPathPreview.append(label, breadcrumb);
  }

  function addFolderLevel(value = "") {
    if (!folderLevelList) return;
    const row = document.createElement("div");
    row.className = "folder-level-row";

    const number = document.createElement("span");
    number.className = "folder-level-number";
    number.textContent = String(folderLevelInputs.length + 1).padStart(2, "0");
    number.setAttribute("aria-hidden", "true");

    const input = document.createElement("input");
    input.type = "text";
    input.className = "folder-level-input";
    input.placeholder = "Nombre de la carpeta";
    input.autocomplete = "off";
    input.maxLength = 80;
    input.value = value;
    input.setAttribute("aria-label", `Nombre de la carpeta, nivel ${folderLevelInputs.length + 1}`);
    input.addEventListener("input", updateFolderPathPreview);

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "folder-level-remove";
    remove.innerHTML = '<i class="fa fa-trash" aria-hidden="true"></i>';
    remove.setAttribute("aria-label", "Quitar esta carpeta");
    remove.addEventListener("click", () => {
      folderLevelInputs = folderLevelInputs.filter(item => item !== input);
      row.remove();
      if (folderLevelInputs.length === 0) {
        folderLevelList.hidden = true;
        addFolderLevelButton.innerHTML = '<i class="fa fa-plus" aria-hidden="true"></i> Añadir carpeta';
      }
      [...folderLevelList.children].forEach((item, index) => {
        const field = item.querySelector("input");
        item.querySelector(".folder-level-number").textContent = String(index + 1).padStart(2, "0");
        field.setAttribute("aria-label", `Nombre de la carpeta, nivel ${index + 1}`);
      });
      updateFolderPathPreview();
    });

    row.append(number, input, remove);
    folderLevelList.append(row);
    folderLevelList.hidden = false;
    folderLevelInputs.push(input);
    addFolderLevelButton.innerHTML = '<i class="fa fa-plus" aria-hidden="true"></i> Añadir otro nivel';
    input.focus();
    updateFolderPathPreview();
  }

  addFolderLevelButton?.addEventListener("click", () => addFolderLevel());
  newAlbumName?.addEventListener("input", updateFolderPathPreview);
  folderTrigger?.addEventListener("click", updateFolderPathPreview);

  function renderSelectedFiles() {
      updateCapacity();
      status.textContent = "";
      document.getElementById("upload-selection-feedback").textContent = "";
      const count = selectedUploadFiles.length;
      btnUpload.textContent = count ? "Subir " + count + (count === 1 ? " archivo" : " archivos") : "Subir archivos";
      if (!preview) return;
      preview.innerHTML = "";
      const files = selectedUploadFiles;
      if (fileSummary) {
        const bytes = files.reduce((sum, file) => sum + file.size, 0);
        const size = bytes < 1048576
          ? Math.ceil(bytes / 1024) + " KB"
          : (bytes / 1048576).toFixed(1) + " MB";
        fileSummary.textContent = files.length
          ? count + " de " + MAX_UPLOAD_FILES + " · " + size
          : "Sin archivos seleccionados";
      }
      if (files.length === 0) return;
      for (const f of files) {

        const item = document.createElement("div");
        item.className = "upload-preview-item";
        const isVideo = /\.(mp4|webm)$/i.test(f.name);
        const img = document.createElement(isVideo ? "video" : "img");
        const objectUrl = URL.createObjectURL(f);
        if (isVideo) {
          img.muted = true;
          img.playsInline = true;
          img.onloadeddata = () => URL.revokeObjectURL(objectUrl);
          item.classList.add("preview-video");
        } else {
          img.alt = f.name;
          img.onload = () => URL.revokeObjectURL(objectUrl);
        }
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          const fallback = document.createElement("span");
          fallback.textContent = "Sin vista previa";
          img.replaceWith(fallback);
          item.classList.add("preview-unavailable");
        };
        img.src = objectUrl;
        const name = document.createElement("span");
        name.textContent = f.name;
        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "upload-preview-remove";
        removeBtn.innerHTML = '<i class="fa fa-trash" aria-hidden="true"></i>';
        removeBtn.setAttribute("aria-label", "Quitar " + f.name);
        removeBtn.addEventListener("click", () => {
          selectedUploadFiles = selectedUploadFiles.filter(file => file !== f);
          renderSelectedFiles();
        });
        item.appendChild(img);
        item.appendChild(removeBtn);
        item.appendChild(name);
        preview.appendChild(item);
      }
  }

  if (fileInput) {
    const maxBytes = Number(window.PIXITOR_CONFIG?.maxUploadBytes);
    const maxPost = Number(window.PIXITOR_CONFIG?.maxPostBytes);
    const formats = ALLOWED_UPLOAD_EXTENSIONS.map(ext => ext.toUpperCase()).join(", ");
    const mb = bytes => (bytes / 1048576).toLocaleString("es-PE") + " MB";
    fileInput.accept = ALLOWED_UPLOAD_EXTENSIONS.map(ext => "." + ext).join(",");
    document.getElementById("upload-limits").textContent = [
      formats, "Hasta " + MAX_UPLOAD_FILES + " archivos",
      maxBytes > 0 && mb(maxBytes) + " por archivo",
      maxPost > 0 && mb(maxPost) + " en total"
    ].filter(Boolean).join(" · ");

    function addFiles(incoming) {
      const problems = new Set();
      let size = selectedUploadFiles.reduce((sum, f) => sum + f.size, 0);
      for (const file of incoming) {
        const ext = file.name.split(".").pop().toLowerCase();
        if (!file.size || !file.name.includes(".") || !ALLOWED_UPLOAD_EXTENSIONS.includes(ext)) {
          problems.add("Selecciona archivos válidos en " + formats + ".");
        } else if (selectedUploadFiles.some(f => f.name.toLowerCase() === file.name.toLowerCase())) {
          problems.add("Se omitieron nombres repetidos.");
        } else if (selectedUploadFiles.length >= MAX_UPLOAD_FILES) {
          problems.add("Máximo " + MAX_UPLOAD_FILES + " archivos por envío.");
        } else if (maxBytes > 0 && file.size > maxBytes) {
          problems.add("Cada archivo admite hasta " + mb(maxBytes) + ".");
        } else if (maxPost > 0 && size + file.size >= maxPost) {
          problems.add("El envío debe pesar menos de " + mb(maxPost) + ".");
        } else {
          size += file.size;
          selectedUploadFiles.push(file);
        }
      }
      fileInput.value = "";
      renderSelectedFiles();
      setUploadInvalid(fileDropzone, !selectedUploadFiles.length);
      document.getElementById("upload-selection-feedback").textContent = [...problems].join(" ");
    }
    fileInput.addEventListener("change", () => addFiles(fileInput.files));

    newAlbumName?.addEventListener("input", () => setUploadInvalid(newAlbumName, false));
    folderSelect?.addEventListener("change", () => setUploadInvalid(folderTrigger, false));

    if (fileDropzone) {
      ["dragenter", "dragover"].forEach(eventName => {
        fileDropzone.addEventListener(eventName, (e) => {
          e.preventDefault();
          fileDropzone.classList.add("dragging");
        });
      });
      ["dragleave", "drop"].forEach(eventName => {
        fileDropzone.addEventListener(eventName, (e) => {
          e.preventDefault();
          fileDropzone.classList.remove("dragging");
        });
      });
      fileDropzone.addEventListener("drop", (e) => {
        addFiles(e.dataTransfer?.files || []);
      });
    }
  }

  function sendImages(formData) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const bar = document.getElementById("upload-meter");
      xhr.open("POST", API.upload);
      xhr.responseType = "json";
      xhr.upload.onprogress = event => {
        if (!event.lengthComputable) return;
        bar.hidden = false;
        bar.value = Math.round(100 * event.loaded / event.total);
        uploadProgressDetail.textContent = bar.value + "% enviado";
      };
      xhr.upload.onload = () => setUploadProgress("finish");
      xhr.onload = () => resolve(xhr.status === 401 ? { expired: true } : xhr.response || {
        error: xhr.status === 413 ? "La carga supera el límite del servidor." : "No se pudo confirmar la subida."
      });
      xhr.onerror = xhr.onabort = () => reject(new Error("No se pudo confirmar la subida. Comprueba tu conexión."));
      xhr.send(formData);
    });
  }

  if (uploadForm) {
    uploadForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!folderSelect || !newAlbumName || !fileInput || !status || !btnUpload) return;

      if (btnUpload.disabled) return;
      const files = selectedUploadFiles.slice();
      clearUploadValidation();

      // Construye una ruta con tantos niveles como haya indicado el usuario.
      let targetFolder = "";
      const customPath = folderLevelInputs.map(input => normalizeFolderSegment(input.value)).filter(Boolean).join("/");
      const missingFiles = files.length === 0;
      let missingDestination = false;

      if (uploadMode === "new") {
        const newAlbum = newAlbumName.value.trim();
        if (!normalizeFolderSegment(newAlbum)) {
          missingDestination = true;
          setUploadInvalid(newAlbumName, true);
        } else {
          targetFolder = normalizeFolderSegment(newAlbum);
        }
        if (customPath) targetFolder += "/" + customPath;
      } else {
        const selectedFolder = folderSelect.value;
        if (!selectedFolder) {
          missingDestination = true;
          setUploadInvalid(folderTrigger, true);
        } else {
          targetFolder = selectedFolder;
        }
        if (customPath) targetFolder += "/" + customPath;
      }

      const invalidLevel = folderLevelInputs.find(input => input.value.trim() && !normalizeFolderSegment(input.value));
      if (invalidLevel) {
        invalidLevel.focus();
        notifyUploadError("Escribe un nombre de carpeta con letras o números.");
        return;
      }
      if (missingFiles) setUploadInvalid(fileDropzone, true);
      if (missingFiles || missingDestination) {
        const message = missingDestination && missingFiles
          ? "Selecciona un álbum y añade al menos un archivo para continuar."
          : missingDestination
            ? "Selecciona o crea un álbum de destino para tus archivos."
            : "Añade al menos un archivo antes de iniciar la subida.";
        notifyUploadError(message);
        return;
      }

      document.getElementById("upload-selection-feedback").textContent = "";
      const names = files.map(file => escapeHtml(file.name)).join("<br>");
      const msg = "<strong>" + escapeHtml(targetFolder) + "</strong><br>" +
        files.length + (files.length === 1 ? " archivo" : " archivos") +
        '<div class="upload-review">' + names + '</div>' +
        "Los archivos con el mismo nombre se reemplazarán.";
      alertify.confirm("Confirmar subida", msg, doUpload, () => {}).set({
        labels: { ok: "Subir", cancel: "Cancelar" },
        defaultFocus: "ok",
        closable: false, closableByDimmer: false
      });

      async function doUpload() {
        if (btnUpload.disabled) return;
        const started = Date.now();
        status.textContent = "";
        btnUpload.disabled = true;
        btnUpload.setAttribute("aria-busy", "true");
        const panel = uploadModal.querySelector(".upload-modal-content");
        panel.inert = true;
        document.getElementById("upload-meter").hidden = true;
        setUploadProgress("prepare");
        let result;
        try {
          if ((uploadMode === "new" || customPath) && preparedFolder !== targetFolder) {
            cycleUploadProgressDetails(["Verificando el destino…", "Preparando las carpetas…"]);
            const folderData = new FormData();
            const separator = targetFolder.lastIndexOf("/");
            folderData.append("parent", separator >= 0 ? targetFolder.slice(0, separator) : "");
            folderData.append("name", targetFolder.slice(separator + 1));
            const res = await fetch(API.createFolder, { method: "POST", body: folderData });
            if (res.status === 401) throw new Error("expired");
            const folder = await res.json();
            if (!folder.ok) throw new Error(folder.error || "No se pudo crear la carpeta.");
            preparedFolder = targetFolder;
          }
          stopUploadProgressTicker();
          setUploadProgress("send");
          const formData = new FormData();
          formData.append("folder", targetFolder);
          files.forEach(f => formData.append("files[]", f));
          result = await sendImages(formData);
        } catch (error) {
          result = { expired: error.message === "expired", error: error instanceof TypeError ? "Comprueba tu conexión e inténtalo de nuevo." : error.message };
        } finally {
          stopUploadProgressTicker();
          await keepUploadProgressVisible(started);
          setUploadProgress("finish", false);
          panel.inert = false;
          btnUpload.disabled = false;
          btnUpload.removeAttribute("aria-busy");
        }

        if (result.storage) {
          storageInfo = result.storage;
          updateCapacity();
        }
        if (result.expired) {
          setUploadTokenState(false);
          uploadFormSection.style.display = "none";
          uploadTokenSection.style.display = "block";
          uploadTokenInput.value = "";
          uploadTokenStatus.textContent = "El permiso caducó. Valida tu token para continuar con la misma selección.";
          uploadTokenInput.focus();
          return;
        }
        if (result.ok || result.uploaded > 0) {
          await loadDynamicMenus();
          if (currentFolder === targetFolder) fetchAndRender(currentFolder, currentTitle);
          else if (!currentFolder) showHomeView();
        }
        if (result.ok) {
          clearUploadForm();
          loadFolderList();
          panel.scrollTop = 0;
          folderTrigger.focus();
          notifyUploadSuccess("Se guardaron todos los archivos en " + targetFolder + ".");
          return;
        }
        if (result.savedIndices?.length) {
          const saved = new Set(result.savedIndices);
          selectedUploadFiles = files.filter((_, i) => !saved.has(i));
          renderSelectedFiles();
        }
        const summary = result.uploaded > 0
          ? "Se guardaron " + result.uploaded + " de " + files.length + ". Revisa los pendientes."
          : result.error || "No se pudieron subir los archivos.";
        status.textContent = [summary, ...(result.errors || [])].join(" ");
        status.scrollIntoView({ block: "nearest" });
        btnUpload.focus({ preventScroll: true });
      }
    });
  }

  checkUploadToken();
});
