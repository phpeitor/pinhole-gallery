const palette = ["#b999ff", "#58d9c4", "#ffac79", "#ec87bc", "#76afff", "#d4ec86"];
const normalize = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function render(root, groups, storage, tools) {
  const { signal, formatBytes, formatPercent, countPhotos, escapeHtml, showAlbumStorage } = tools;
  const { usedBytes, freeBytes, limitBytes } = storage;
  const percent = Math.min(100, usedBytes * 100 / limitBytes);
  const photos = groups.reduce((n, group) => n + countPhotos(group), 0);
  const albums = [...groups].sort((a,b) => b.bytes - a.bytes).map((group, index) => ({
    group, index, name: group.group, color: palette[index % palette.length],
    share: usedBytes ? group.bytes * 100 / usedBytes : 0
  }));
  // Agrupar segmentos pequeños sin ocultar ningún álbum en la lista.
  const slices = albums.length > 6 ? [...albums.slice(0, 5), {
    index: -1, name: "Otros", color: palette[5],
    share: albums.slice(5).reduce((n, album) => n + album.share, 0)
  }] : albums;
  let end = 0;
  const gradient = slices.map(slice => {
    const start = end;
    end += slice.share;
    return `${slice.color} ${start}% ${end}%`;
  }).join(",");
  root.innerHTML = `
    <div class="storage-stats">
      <section class="capacity-card">
        <h3><i class="fa fa-cloud" aria-hidden="true"></i> Espacio compartido</h3>
        <div class="capacity-number"><strong>${formatBytes(usedBytes)}</strong> de ${formatBytes(limitBytes)}</div>
        <div class="capacity-track" aria-hidden="true"><span style="width:${percent}%"></span></div>
        <div class="capacity-label"><span>${formatPercent(percent)} usado</span><strong>${freeBytes ? formatBytes(freeBytes) + " libres" : "Sin espacio libre"}</strong></div>
        <div class="capacity-totals">
          <div>Álbumes<strong>${albums.length}</strong></div>
          <div>Archivos<strong>${photos.toLocaleString("es-PE")}</strong></div>
          <div>Media por archivo<strong>${photos ? formatBytes(usedBytes / photos) : "—"}</strong></div>
        </div>
      </section>
      <section class="distribution-card">
        <h3>Distribución del espacio usado</h3>
        <div class="distribution-body">
          <div class="storage-chart" aria-hidden="true"><div class="flat-ring" style="background:${usedBytes && gradient ? "conic-gradient(" + gradient + ")" : "#464255"}"></div></div>
          <div class="distribution-legend">${slices.map(slice => `
            <button type="button" data-album="${slice.index}" style="--tint:${slice.color}" ${slice.index < 0 ? "disabled" : ""}>
              <span>${escapeHtml(slice.name)}</span><b>${formatPercent(slice.share)}</b>
            </button>`).join("") || "Sin archivos"}</div>
        </div>
      </section>
    </div>
    <section class="storage-library">
      <div class="storage-tools">
        <h3>Uso por álbum</h3>
        <label><i class="fa fa-search" aria-hidden="true"></i><input type="search" aria-label="Buscar álbum o subcarpeta" placeholder="Buscar álbum o carpeta"></label>
        <select aria-label="Ordenar álbumes">
          <option value="bytes">Mayor tamaño</option><option value="photos">Más archivos</option><option value="name">Nombre A–Z</option>
        </select>
      </div>
      <div class="storage-columns" aria-hidden="true"><span>Álbum</span><span>Archivos</span><span>Del total usado</span><span>Tamaño</span></div>
      <div class="storage-items" aria-live="polite"></div>
    </section>
    <p class="storage-foot">Cada álbum incluye sus subcarpetas. Las fotos y los videos originales cuentan para la cuota de 2 GB.</p>`;

  const search = root.querySelector("input");
  const order = root.querySelector("select");
  const list = root.querySelector(".storage-items");
  const all = [];
  function collect(group, index, path) {
    const name = group.group || group.title;
    const fullPath = [...path, name];
    all.push({ group, index, name, path, photos: countPhotos(group), key: normalize(name) });
    for (const child of group.items || group.children || []) collect(child, index, fullPath);
  }
  albums.forEach(({group, index}) => collect(group, index, []));
  function drawRows() {
    const query = normalize(search.value.trim());
    const entries = all.filter(item => query ? item.key.includes(query) : !item.path.length);
    entries.sort((a,b) => order.value === "name" ? a.name.localeCompare(b.name,"es") :
      order.value === "photos" ? b.photos - a.photos : b.group.bytes - a.group.bytes);
    list.innerHTML = entries.map(({group, index, name, path, photos}) => {
      const ratio = usedBytes ? group.bytes * 100 / usedBytes : 0;
      return `<button type="button" class="storage-item" data-album="${index}" style="--tint:${albums[index].color}">
        <span class="storage-name"><i class="fa fa-folder" aria-hidden="true"></i><span>${escapeHtml(name)}
          ${path.length ? "<small>" + escapeHtml(path.join(" / ")) + "</small>" : ""}</span></span>
        <span class="storage-photos">${photos} <small>${photos === 1 ? "archivo" : "archivos"}</small></span>
        <span class="storage-share"><span><b style="width:${ratio}%"></b></span>${formatPercent(ratio)}</span>
        <strong>${formatBytes(group.bytes)}</strong><i class="fa fa-angle-right" aria-hidden="true"></i></button>`;
    }).join("") || '<p class="storage-empty">' + (query ? "No encontramos ese álbum o carpeta." : "Todavía no hay archivos.") + '</p>';
    list.querySelectorAll("button").forEach((button,i) => {
      button.onclick = () => showAlbumStorage(entries[i].group);
    });
  }
  drawRows();
  search.oninput = order.onchange = drawRows;
  root.querySelectorAll(".distribution-legend button:enabled").forEach(button => {
    button.onclick = () => showAlbumStorage(albums[button.dataset.album].group);
  });

  const animate = window.gsap && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (animate) {
    const ctx = gsap.context(() => {
      gsap.from(".capacity-card,.distribution-card,.storage-library", { y:14, opacity:0, duration:.4, stagger:.07, clearProps:"opacity,transform" });
      gsap.from(".capacity-track span,.storage-share b", { scaleX:0, transformOrigin:"left", duration:.65, ease:"power3.out" });
    },root);
    signal.addEventListener("abort", () => ctx.revert(), {once:true});
  }
  if (usedBytes && slices.length && animate) {
    draw3D(root, slices, signal).catch(error => console.warn("Se mantiene el gráfico 2D.", error));
  }
}

async function draw3D(root, slices, signal) {
  const THREE = await import("./three.module.min.js");
  if (signal.aborted) return;
  const host = root.querySelector(".storage-chart");
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {alpha:true, antialias:true});
  if (!gl) return;
  const renderer = new THREE.WebGLRenderer({ canvas, context:gl, alpha:true, antialias:true });
  renderer.setSize(560, 448, false);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1.48,1.48,1.184,-1.184,.1,20);
  camera.position.z = 6;
  const ring = new THREE.Group();
  ring.rotation.x = -.75;
  scene.add(ring, new THREE.HemisphereLight(0xfffaff,0x8872bd,1.75));
  const key = new THREE.DirectionalLight(0xfffaff, 2.25);
  key.position.set(-2,4,3);
  scene.add(key);
  let angle = Math.PI / 2;
  const pieces = [];
  for (const slice of slices) {
    if (!slice.share) continue;
    const span = slice.share * Math.PI / 50;
    const gap = Math.min(.024,span * .04);
    const from = angle - span + gap;
    const to = angle - gap;
    const shape = new THREE.Shape();
    shape.absarc(0,0,1.23,from,to,false);
    shape.absarc(0,0,.68,to,from,true);
    shape.closePath();
    const bevel = Math.min(.016,gap * .65);
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth:.29, bevelSegments:3, bevelSize:bevel, bevelThickness:bevel, curveSegments:48
    });
    geometry.translate(0,0,-.145);
    const material = new THREE.MeshStandardMaterial({ color:slice.color, roughness:.4, metalness:.12 });
    const mesh = new THREE.Mesh(geometry,material);
    mesh.userData.index = slice.index;
    ring.add(mesh);
    pieces.push(mesh);
    angle -= span;
  }
  const draw = () => renderer.render(scene,camera);
  draw();
  host.replaceChildren(canvas);
  gsap.from(ring.rotation,{x:-1.25,duration:.72,ease:"power3.out",onUpdate:draw});
  let current;
  function highlight(index) {
    if (index === current) return;
    current = index;
    for (const mesh of pieces) {
      gsap.to(mesh.position,{z:mesh.userData.index === index ? .23 : 0,duration:.24,overwrite:true,onUpdate:draw});
    }
  }
  function track(e) {
    const button = e.target.closest("[data-album]");
    const index = button ? Number(button.dataset.album) : undefined;
    highlight(index >= 5 && slices.at(-1)?.index === -1 ? -1 : index);
  }
  // La leyenda ofrece las mismas acciones para teclado y lectores de pantalla.
  const pointer = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  function hit(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = 2 * (event.clientX - rect.left) / rect.width - 1;
    pointer.y = 1 - 2 * (event.clientY - rect.top) / rect.height;
    ray.setFromCamera(pointer, camera);
    return ray.intersectObjects(pieces, false)[0]?.object.userData.index;
  }
  canvas.addEventListener("pointermove", e => {
    const index = hit(e);
    canvas.style.cursor = index >= 0 ? "pointer" : "default";
    highlight(index);
  }, {signal});
  canvas.addEventListener("pointerleave", () => highlight(), {signal});
  canvas.addEventListener("click", e => {
    const index = hit(e);
    if (index >= 0) root.querySelector(`.distribution-legend [data-album="${index}"]`)?.click();
  }, {signal});
  root.addEventListener("pointerover",track,{signal});
  root.addEventListener("focusin",track,{signal});
  root.addEventListener("pointerleave",()=>highlight(),{signal});
  root.addEventListener("focusout",()=>highlight(),{signal});
  signal.addEventListener("abort",()=>{
    gsap.killTweensOf(ring.rotation);
    for (const mesh of pieces) {
      gsap.killTweensOf(mesh.position);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    renderer.dispose();
    renderer.forceContextLoss();
  },{once:true});
}
