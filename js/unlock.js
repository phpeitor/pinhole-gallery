// A small stack of instant prints. No private media is used in the animation.
export async function animateAlbum(dialog, signal) {
  if (signal.aborted || !window.gsap) return;
  const orbit = dialog.querySelector(".unlock-orbit");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) return;
  const T = await import("./three.module.min.js");
  if (signal.aborted) return;
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.setSize(320, 320, false);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(36, 1, .1, 20);
  camera.position.z = 6;
  const album = new T.Group();
  const light = new T.DirectionalLight(0xfff6ff, 2.2);
  light.position.set(3, 5, 6);
  scene.add(album, light, new T.HemisphereLight(0xfffaff, 0x9977ff, 1.75));

  function print(color) {
    const outline = new T.Shape();
    outline.moveTo(-.84, -.99);
    outline.lineTo(.84, -.99);
    outline.quadraticCurveTo(.96, -.99, .96, -.87);
    outline.lineTo(.96, .87);
    outline.quadraticCurveTo(.96, .99, .84, .99);
    outline.lineTo(-.84, .99);
    outline.quadraticCurveTo(-.96, .99, -.96, .87);
    outline.lineTo(-.96, -.87);
    outline.quadraticCurveTo(-.96, -.99, -.84, -.99);
    const geometry = new T.ExtrudeGeometry(outline, {
      depth: .05, bevelSize: .035, bevelThickness: .035, bevelSegments: 3
    });
    const card = new T.Mesh(geometry, new T.MeshStandardMaterial({ color, roughness: .45 }));
    album.add(card);
    return card;
  }
  const back = print(0x8854ed);
  const middle = print(0xd7a6ff);
  const front = print(0xfff5e8);
  back.position.z = -.36;
  middle.position.z = -.18;

  function layer(geometry, color, x, y, z) {
    const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ color }));
    mesh.position.set(x, y, z);
    front.add(mesh);
  }
  layer(new T.PlaneGeometry(1.68, 1.42), 0xb29afa, 0, .15, .09);
  layer(new T.CircleGeometry(.2, 32), 0xffebae, .38, .48, .1);
  for (const [peak, height, color, depth] of [[-.31, .44, 0x7552c3, .11], [.37, .13, 0x422677, .12]]) {
    const ridge = new T.Shape();
    ridge.moveTo(-.84, -.56);
    ridge.lineTo(-.84, -.14);
    ridge.lineTo(peak, height);
    ridge.lineTo(.84, -.27);
    ridge.lineTo(.84, -.56);
    layer(new T.ShapeGeometry(ridge), color, 0, 0, depth);
  }

  const draw = () => renderer.render(scene, camera);
  album.rotation.set(-.12, -.3, .09);
  const motion = gsap.context(() => {
    gsap.from(album.rotation, { y: -1.6, duration: .6, ease: "power3.out" });
    gsap.to(back.rotation, { z: -.52, duration: .65, ease: "back.out(1.4)" });
    gsap.to(middle.rotation, { z: .28, duration: .65, ease: "back.out(1.4)" });
    gsap.to(album.rotation, { y: .32, delay: .6, duration: 1.5, repeat: -1, yoyo: true, ease: "sine.inOut" });
    gsap.to(album.position, { y: .12, duration: 1, repeat: -1, yoyo: true, ease: "sine.inOut" });
  });
  const dispose = () => {
    gsap.ticker.remove(draw);
    motion.revert();
    scene.traverse(object => {
      object.geometry?.dispose();
      object.material?.dispose();
    });
    renderer.dispose();
    canvas.remove();
  };
  signal.addEventListener("abort", dispose, { once: true });
  canvas.addEventListener("webglcontextlost", dispose, { once: true, signal });
  draw();
  orbit.append(canvas);
  gsap.ticker.add(draw);
}
