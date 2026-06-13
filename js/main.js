// Bootstrap: wire pointer/scroll, run the render loop, sequence the awakening.
import * as THREE from 'three';
import { state, clamp, damp } from './store.js';
import { World } from './world.js';
import { Story } from './story.js';

state.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const canvas = document.getElementById('world');
let world, story;
try {
  world = new World(canvas);
} catch (err) {
  document.getElementById('loader').innerHTML =
    '<div style="font-family:monospace;color:#FFF8F3;opacity:.7;max-width:30ch;text-align:center;line-height:1.6">This experience needs WebGL. Try a modern browser to step inside.</div>';
  throw err;
}
story = new Story();
story.onReact = () => world.companion.react();

// ----- pointer -----
const onPointer = (clientX, clientY) => {
  state.pointer.x = (clientX / innerWidth) * 2 - 1;
  state.pointer.y = -((clientY / innerHeight) * 2 - 1);
};
window.addEventListener('pointermove', (e) => onPointer(e.clientX, e.clientY), { passive: true });
window.addEventListener('touchmove', (e) => {
  if (e.touches[0]) onPointer(e.touches[0].clientX, e.touches[0].clientY);
}, { passive: true });

// clicking empty space delights the companion
window.addEventListener('pointerdown', (e) => {
  const el = e.target;
  if (el && el.nodeType === 1 && el.closest && el.closest('button, a, .nav-dot')) return;
  world.companion.react();
});

window.addEventListener('resize', () => world.resize());

// ----- intro awakening -----
let awakenStart = null;
const AWAKEN_MS = 1900;

// ----- main loop -----
let last = performance.now();
let lastTick = last;
const _sp = new THREE.Vector3();
function tick() {
  const now = performance.now();
  if (now - lastTick < 8) return;     // de-dupe rAF + fallback driver
  lastTick = now;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  state.dt = dt;
  state.time += dt;

  // awaken tween (starts once the first frame is about to paint)
  if (awakenStart === null) { awakenStart = now; story.startIntro(); }
  const aw = clamp((now - awakenStart) / AWAKEN_MS);
  state.awaken = aw;
  if (aw > 0.98 && !state.introDone) state.introDone = true;

  // eased pointer + scroll progress
  state.smoothPointer.x = damp(state.smoothPointer.x, state.pointer.x, 5, dt);
  state.smoothPointer.y = damp(state.smoothPointer.y, state.pointer.y, 5, dt);
  state.progress = damp(state.progress, state.scroll, 4.2, dt);

  world.update(dt);

  // orb screen position for the voice bubble
  _sp.copy(world.companion.group.position).project(world.camera);
  const ox = (_sp.x * 0.5 + 0.5) * innerWidth;
  const oy = (-_sp.y * 0.5 + 0.5) * innerHeight;
  story.frame(ox + 70, oy - 60, dt);
}

function rafLoop() { tick(); requestAnimationFrame(rafLoop); }
requestAnimationFrame(rafLoop);
// fallback driver so the world still breathes if rAF is throttled (hidden/embedded views)
setInterval(tick, 66);

// expose for inspection / debugging
window.__exp = { world, story, state };
