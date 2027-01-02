import { useEffect, useRef } from 'react';
import { unpack, phase } from './stack-motion.js';
import openai from '@lobehub/icons-static-svg/icons/openai.svg?raw';
import claude from '@lobehub/icons-static-svg/icons/claude.svg?raw';
import gemini from '@lobehub/icons-static-svg/icons/gemini.svg?raw';
import deepseek from '@lobehub/icons-static-svg/icons/deepseek.svg?raw';
import grok from '@lobehub/icons-static-svg/icons/grok.svg?raw';
import mistral from '@lobehub/icons-static-svg/icons/mistral.svg?raw';
import perplexity from '@lobehub/icons-static-svg/icons/perplexity.svg?raw';
import githubcopilot from '@lobehub/icons-static-svg/icons/githubcopilot.svg?raw';
import cursor from '@lobehub/icons-static-svg/icons/cursor.svg?raw';
import qwen from '@lobehub/icons-static-svg/icons/qwen.svg?raw';
import meta from '@lobehub/icons-static-svg/icons/meta.svg?raw';
import cohere from '@lobehub/icons-static-svg/icons/cohere.svg?raw';

import styles from './LocalApp.module.css';

const marks = [openai, claude, gemini, deepseek, grok, mistral, perplexity, githubcopilot, cursor, qwen, meta, cohere];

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
      const porcelain = new THREE.ShaderMaterial({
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

      // A separate, shallower glass inset carries a single mark on its front face.
      const inset = new RoundedBoxGeometry(1.46, 1.24, .84, 8, .235);
      const glass = new THREE.ShaderMaterial({
        transparent: true,
        uniforms: { night: { value: 0 } },
        vertexShader: porcelain.vertexShader,
        fragmentShader: `
          uniform float night;
          uniform sampler2D mark;
          varying vec3 n;
          varying vec3 pos;
          void main() {
            vec3 normal = normalize(n);
            float rim = pow(1. - abs(normal.z), 2.);
            float light = dot(normal, normalize(vec3(-.46,.82,.34)));
            vec3 low = mix(vec3(.29,.17,.71),vec3(.13,.06,.39),night);
            vec3 color = mix(low, vec3(.76,.68,1.), smoothstep(-.5,1., light));
            color += .16 * pos.y + .045 * sin(4.*pos.x + pos.z);
            // Softbox reflection, polished edge and internal reflection at the foot.
            float line = pos.y - .32 * pos.x;
            color += .09 * smoothstep(.12,.15,line) * (1. - smoothstep(.15,.65,line));
            color += vec3(.65,.72,1.) * (rim + .24 * exp(-38.*abs(pos.y+.43)));
            color += .55 * pow(max(0.,dot(normal,normalize(vec3(-.32,.64,.7)))),36.);
            vec2 uv = pos.xy / .72 + .5;
            float ink = texture2D(mark, clamp(uv, 0., 1.)).a;
            ink *= step(.415,pos.z) * step(max(abs(pos.x),abs(pos.y)),.36);
            color = mix(color,vec3(1.,.995,1.),ink);
            gl_FragColor = vec4(color,min(1.,.83 + rim + ink));
          }`,
      });
      const group = new THREE.Group();
      scene.add(group);
      const loader = new THREE.TextureLoader();
      const blocks = marks.map(svg => {
        const source = svg.replaceAll('1em', '256');
        const mark = loader.load('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source), () => {
          if (!cancelled && reduced.matches) refresh();
        });
        const material = glass.clone();
        material.uniforms.mark = { value: mark };
        const cover = new THREE.Mesh(body, porcelain);
        group.add(cover);
        const block = new THREE.Mesh(inset, material);
        scene.add(block);
        return { block, mark, cover };
      });

      // Separate glass panels let the lid clear the stack before the walls peel away.
      const cap = new RoundedBoxGeometry(3.42, .18, 3.42, 5, .085);
      const wall = new RoundedBoxGeometry(3.28, 3.72, .08, 4, .038);
      const shell = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { opacity: { value: 1 }, night: { value: 0 } },
        vertexShader: glass.vertexShader,
        fragmentShader: `
          uniform float opacity;
          uniform float night;
          varying vec3 n;
          void main() {
            float edge = pow(1. - abs(normalize(n).z), 3.);
            vec3 tint = mix(vec3(.44,.29,.92), vec3(.83,.76,1.), night);
            gl_FragColor = vec4(tint, opacity * (.028 + edge * 1.5));
          }`,
      });
      const lid = new THREE.Mesh(cap, shell);
      const base = new THREE.Mesh(cap, shell);
      group.add(lid, base);
      const sides = Array.from({ length: 4 }, (_, i) => {
        const panel = new THREE.Mesh(wall, shell);
        panel.rotation.order = 'YXZ';
        panel.rotation.y = i * Math.PI / 2;
        group.add(panel);
        return panel;
      });
      // Small facets follow the departing blocks, retracing their paths on reverse scroll.
      const facet = new THREE.OctahedronGeometry(1);
      const polish = new THREE.MeshMatcapMaterial({ color: 0xc7b5ff, flatShading: true });
      const glints = new THREE.InstancedMesh(facet, polish, blocks.length * 5);
      const chip = new THREE.Object3D();
      glints.frustumCulled = false;
      group.add(glints);
      const target = new THREE.Vector3();
      const facingTilt = new THREE.Quaternion();
      const tilt = new THREE.Euler();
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
      let controlsHidden = false;
      let spread = 0;
      let rotation = 0;
      let frame = 0;
      const start = performance.now();
      let lastFrame = start - 16;
      function draw(now: number) {
        const { active, dark, expanded } = state.current;
        const still = reduced.matches;
        const time = still ? 0 : (now - start) / 1000;
        const mobile = innerWidth <= 900;
        const sceneHeight = host.parentElement!.offsetHeight;
        const distance = Math.min(journey.offsetHeight - sceneHeight, sceneHeight * (mobile ? .6 : .82));
        const progress = Math.min(1, Math.max(0, (innerHeight - sceneHeight - journey.getBoundingClientRect().top) /
          Math.max(1, distance)));
        const hideControls = !expanded && progress > .72;
        if (controlsHidden !== hideControls) {
          controlsHidden = hideControls;
          host.toggleAttribute('data-unpacked', hideControls);
        }
        const speed = still ? 1 : 1 - Math.exp(-Math.max(0, now - lastFrame) / 95);
        lastFrame = now;
        spread += ((expanded ? 1 : progress) - spread) * speed;
        rotation += (active * Math.PI / 2 - rotation) * speed;
        const aspect = host.clientWidth / host.clientHeight;
        const portrait = aspect < 1.16;
        const { lift, split } = unpack(spread, 0, portrait);
        group.rotation.y = -.75 + dragAngle + rotation + (still ? 0 : pointer + .075 * Math.sin(time));
        group.scale.setScalar(1 - .24 * lift);
        lid.position.y = 1.96 + lift * 1.25;
        lid.rotation.x = -lift * .64;
        base.position.y = -1.96 - split * 1.8;
        shell.uniforms.night!.value = Number(dark);
        shell.uniforms.opacity!.value = 1 - phase(spread, .32, .63);
        porcelain.uniforms.night!.value = Number(dark);
        group.visible = spread < .8;
        lid.visible = base.visible = spread < .63;
        sides.forEach(panel => {
          panel.visible = spread < .63;
          panel.rotation.x = split * 1.2;
          const radius = 1.61 + split * 2.4;
          panel.position.set(Math.sin(panel.rotation.y) * radius, -split, Math.cos(panel.rotation.y) * radius);
        });
        const width = camera.right * (mobile ? .94 : .68);
        const scale = Math.min(.96, width / (portrait ? 3.2 : 4.1), camera.top / (portrait ? 4 : 3.1));
        glints.visible = spread > .14 && spread < .78;
        blocks.forEach(({ block, cover }, i) => {
          const { x, y, release, breakaway } = unpack(spread, i, portrait);
          const column = i % 4;
          const row = 1 - Math.floor(i / 4);
          const radius = .765 + breakaway * (2.5 + .45 * Math.sin(i * 3));
          cover.position.set(column % 2 ? radius : -radius,
            row * (1.21 + 1.45 * breakaway) + .42 * breakaway * Math.cos(i),
            column < 2 ? radius : -radius);
          cover.rotation.set(breakaway * Math.cos(i), breakaway * (i % 2 ? 1 : -1), breakaway * Math.sin(i));
          cover.scale.setScalar(1 - phase(breakaway, .06, 1));
          cover.visible = breakaway < 1;

          if (glints.visible) {
            for (let j = 0; j < 5; j++) {
              const id = i * 5 + j;
              const angle = id * 2.4;
              const drift = breakaway * (1 + .22 * j);
              chip.position.set(Math.cos(angle), Math.sin(angle), Math.sin(id)).multiplyScalar(drift).add(cover.position);
              chip.rotation.set(angle, drift * 3, angle + drift);
              const size = .075 * Math.sin(Math.PI * breakaway);
              chip.scale.set(size, size * 1.6, size);
              chip.updateMatrix();
              glints.setMatrixAt(id, chip.matrix);
            }
          }
          block.visible = release > 0;
          if (!block.visible) return;
          block.material.uniforms.night!.value = Number(dark);
          const wave = Math.sin(time * 1.2 + i * 2.4);
          const arc = Math.sin(Math.PI * release);
          target.set(x * scale - (mobile ? 0 : camera.right * .28),
            (y + .05 * wave) * scale, .3 * wave);
          block.position.copy(target).multiplyScalar(.24 + .76 * release);
          block.position.y += .35 * arc;
          block.position.z += arc * (1.5 + .45 * Math.sin(i));
          block.position.applyQuaternion(camera.quaternion);
          block.scale.setScalar(scale * (release + .09 * arc));
          tilt.set(.24 + .07 * wave + .4 * arc,
            .26 * Math.cos(i * 3) + .35 * Math.sin(dragAngle + rotation) + arc * .6 * Math.sin(i),
            .13 * Math.sin(i * 5 + time * .4));
          block.quaternion.copy(camera.quaternion).multiply(facingTilt.setFromEuler(tilt));
        });
        if (glints.visible) glints.instanceMatrix.needsUpdate = true;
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
        for (const resource of [facet, polish, glints, body, porcelain, inset, glass, cap, wall, shell, renderer]) resource.dispose();
        for (const { block, mark } of blocks) {
          mark.dispose();
          block.material.dispose();
        }
        renderer.domElement.remove();
      };
    }
    void mount().catch(() => { /* The CSS stack supports browsers without WebGL. */ });
    return () => { cancelled = true; cleanup?.(); };
  }, []);
  return <div ref={root} className={styles.stack} aria-hidden="true" />;
}
