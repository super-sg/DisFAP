import { useEffect, useRef } from 'react';
import styles from './LocalApp.module.css';

type StackProps = { active: number; dark: boolean; expanded: boolean };

export function Stack(props: StackProps) {
  const root = useRef<HTMLDivElement>(null);
  const state = useRef(props);
  const redraw = useRef<() => void>(() => {});
  useEffect(() => {
    state.current = props;
    redraw.current();
  }, [props]);

  useEffect(() => {
    const host = root.current!;
    if (!window.WebGL2RenderingContext || !window.ResizeObserver) return;
    const journey = host.closest('section')!.parentElement!;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    async function mount() {
      const [THREE, { RoundedBoxGeometry }] = await Promise.all([
        import('three'), import('three/examples/jsm/geometries/RoundedBoxGeometry.js'),
      ]);
      if (cancelled) return;
      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      const scene = new THREE.Scene();
      const camera = new THREE.OrthographicCamera(-3, 3, 3, -3, 0.1, 40);
      camera.position.set(0, 6, 11);
      camera.lookAt(0, 0, 0);
      const body = new RoundedBoxGeometry(1.48, 1.15, 1.48, 8, .32);
      const glass = new THREE.ShaderMaterial({
        uniforms: { night: { value: 0 } },
        vertexShader: `
          varying vec3 n;
          varying vec3 pos;
          void main() {
            n = normalMatrix * normal;
            pos = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
          }`,
        fragmentShader: `
          uniform float night;
          varying vec3 n;
          varying vec3 pos;
          void main() {
            vec3 normal = normalize(n);
            float light = smoothstep(-.6, .95, dot(normal, normalize(vec3(-.42,.84,.35))));
            float rim = pow(1.-abs(normal.z), 2.);
            vec3 low = mix(vec3(.42,.28,.83),vec3(.14,.06,.43),night);
            vec3 high = mix(vec3(.88,.86,.96),vec3(.74,.68,1.),night);
            vec3 color = mix(low,high,light);
            color += .105*pos.y + .06*sin(4.*pos.x+pos.z) + rim*(.14+.25*night);
            float stripe = 1.-smoothstep(.13,.145,abs(pos.x));
            color -= stripe * vec3(.094,.092,.035) * smoothstep(-.4,.55,pos.y);
            color += vec3(.22,.16,.3)*pow(max(0.,dot(normal,normalize(vec3(-.3,.65,.7)))),22.);
            color -= vec3(.13,.14,.03)*exp(-11.*abs(pos.y+.29));
            gl_FragColor = vec4(color,1.);
          }`,
      });
      const group = new THREE.Group();
      scene.add(group);
      const blocks = Array.from({ length: 12 }, () => {
        const block = new THREE.Mesh(body, glass);
        group.add(block);
        return block;
      });
      const reduced = matchMedia('(prefers-reduced-motion: reduce)');
      let pointer = 0;
      let dragAngle = 0;
      let dragStart = 0;
      function grab(event: PointerEvent) {
        if (!event.isPrimary || event.button !== 0) return;
        host.setPointerCapture(event.pointerId);
        dragStart = event.clientX;
      }
      function turn(event: PointerEvent) {
        if (!host.hasPointerCapture(event.pointerId)) return;
        dragAngle += (event.clientX - dragStart) * .012;
        dragStart = event.clientX;
        if (reduced.matches) refresh();
      }
      host.addEventListener('pointerdown', grab);
      host.addEventListener('pointermove', turn);
      let spread = 0;
      let rotation = 0;
      let frame = 0;
      const start = performance.now();
      function draw(now: number) {
        const { active, dark, expanded } = state.current;
        const still = reduced.matches;
        const time = still ? 0 : (now - start) / 1000;
        const progress = Math.min(1, Math.max(0, -journey.getBoundingClientRect().top /
          Math.max(1, journey.offsetHeight - host.parentElement!.offsetHeight)));
        const speed = still ? 1 : .09;
        spread += ((expanded ? 1 : progress) - spread) * speed;
        rotation += (active * Math.PI / 2 - rotation) * speed;
        glass.uniforms.night!.value = Number(dark);
        group.rotation.y = -.75 + dragAngle + rotation + (still ? 0 : pointer + .09 * Math.sin(time) + progress * Math.PI / 2);
        group.position.x = innerWidth > 800 ? -progress * 1.05 : 0;
        group.scale.setScalar(1 - .25 * spread);
        blocks.forEach((block, i) => {
          const column = i % 4;
          const row = Math.floor(i / 4) - 1;
          const radius = .765 + spread * .98;
          const angle = i * Math.PI / 6 + time * .18;
          const orbit = expanded ? spread : 0;
          block.position.set(column % 2 ? radius : -radius,
            row * (1.21 + .34 * spread) + Math.sin(time * 1.4 + column) * (.045 + spread * .19),
            column < 2 ? radius : -radius);
          block.position.x += (3.12 * Math.cos(angle) - block.position.x) * orbit;
          block.position.y += (.28 * Math.sin(angle * 2) - block.position.y) * orbit;
          block.position.z += (3.12 * Math.sin(angle) - block.position.z) * orbit;
          block.scale.setScalar(1 - orbit * .39);
          block.rotation.y = spread * row * .32 + orbit * angle;
        });
        renderer.render(scene, camera);
        if (!reduced.matches) frame = requestAnimationFrame(draw);
      }
      function refresh() {
        cancelAnimationFrame(frame);
        draw(performance.now());
      }
      redraw.current = refresh;
      const resize = new ResizeObserver(() => {
        const aspect = host.clientWidth / host.clientHeight;
        const size = Math.max(3.22, 3.1 / aspect);
        camera.top = size;
        camera.bottom = -size;
        camera.left = -size * aspect;
        camera.right = size * aspect;
        camera.updateProjectionMatrix();
        renderer.setSize(host.clientWidth, host.clientHeight);
        refresh();
      });
      const move = (event: PointerEvent) => { pointer = (event.clientX / innerWidth - .5) * .55; };
      const visibility = new IntersectionObserver(([entry]) => {
        if (entry?.isIntersecting) refresh();
        else cancelAnimationFrame(frame);
      });
      host.append(renderer.domElement);
      resize.observe(host);
      visibility.observe(host);
      window.addEventListener('scroll', onScroll);
      function onScroll() { if (reduced.matches) refresh(); }
      reduced.addEventListener('change', refresh);
      window.addEventListener('pointermove', move);
      cleanup = () => {
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('pointermove', move);
        reduced.removeEventListener('change', refresh);
        host.removeEventListener('pointerdown', grab);
        host.removeEventListener('pointermove', turn);
        resize.disconnect();
        visibility.disconnect();
        cancelAnimationFrame(frame);
        for (const resource of [body, glass, renderer]) resource.dispose();
        renderer.domElement.remove();
      };
    }
    void mount().catch(() => { /* The CSS stack supports browsers without WebGL. */ });
    return () => { cancelled = true; cleanup?.(); };
  }, []);
  return <div ref={root} className={styles.stack} aria-hidden="true" />;
}
