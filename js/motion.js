export async function present(hero, signal) {
    if (signal.aborted || !hero.isConnected) return;
    const video = hero.querySelector("video");
    if (video) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "memory-play";
        const sync = () => {
            button.textContent = video.paused ? "▶" : "Ⅱ";
            button.setAttribute("aria-label", video.paused ? "Reproducir video" : "Pausar video");
        };
        video.addEventListener("play", sync, { signal });
        video.addEventListener("pause", sync, { signal });
        button.addEventListener("click", () => {
            if (video.paused) video.play().catch(() => { video.controls = true; });
            else video.pause();
        }, { signal });
        sync();
        video.parentElement.append(button);
    }

    if (!window.gsap || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const stack = hero.querySelector(".memory-stack");
    const context = gsap.context(() => {
        gsap.from(".home-welcome > *", {
            y: 16, opacity: 0, stagger: .065, duration: .52, ease: "power3.out", clearProps: "opacity,transform"
        });
        gsap.from(stack, { y: 24, rotation: 4, duration: .72, ease: "power3.out", clearProps: "transform" });
    }, hero);
    signal.addEventListener("abort", () => context.revert(), { once: true });

    if (!video || !matchMedia("(pointer:fine) and (min-width:801px)").matches) return;
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: true });
    if (!gl) return;
    const THREE = await import("./three.module.min.js");
    if (signal.aborted || !hero.isConnected) return;
    const renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
    renderer.setSize(360, 360, false);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, .1, 20);
    camera.position.z = 6;
    const knot = new THREE.Mesh(
        new THREE.TorusKnotGeometry(.93, .31, 144, 24),
        new THREE.MeshStandardMaterial({ color: 0xc599ff, roughness: .23, metalness: .24 })
    );
    const key = new THREE.DirectionalLight(0xfffaff, 4);
    key.position.set(3, 5, 3);
    const rim = new THREE.DirectionalLight(0xff619d, 6);
    rim.position.set(-4, -2, 0);
    scene.add(knot, key, rim, new THREE.HemisphereLight(0xffeeff, 0x6341e5, 1.6));
    hero.querySelector(".memory-knot").append(canvas);
    // Render only during interaction, without an idle animation loop.
    const draw = () => renderer.render(scene, camera);
    knot.rotation.set(.4, .6, -.4);
    draw();
    const rotate = (x, y) => gsap.to(knot.rotation, {
        x, y, duration: .65, overwrite: true, ease: "power3.out", onUpdate: draw
    });
    hero.addEventListener("pointermove", event => {
        const rect = hero.getBoundingClientRect();
        rotate((event.clientY - rect.top) / rect.height, 1.6 * (event.clientX - rect.left) / rect.width);
    }, { signal });
    hero.addEventListener("pointerleave", () => rotate(.4, .6), { signal });
    signal.addEventListener("abort", () => {
        gsap.killTweensOf(knot.rotation);
        knot.geometry.dispose();
        knot.material.dispose();
        renderer.dispose();
    }, { once: true });
}
