// Shared mutable state + palette + math helpers for the whole world.
import * as THREE from 'three';

export const PALETTE = {
  ivory:    '#FFF8F3',
  blue:     '#4B5DFF',
  coral:    '#FF6B57',
  lavender: '#C8C4FF',
  butter:   '#FFE28A',
  ink:      '#211B2E',
};

export const COL = Object.fromEntries(
  Object.entries(PALETTE).map(([k, v]) => [k, new THREE.Color(v)])
);

// Global, mutable runtime state shared across modules.
export const state = {
  time: 0,
  dt: 0,
  // pointer in normalized device coords (-1..1)
  pointer: new THREE.Vector2(0, 0),
  // smoothed pointer for lazy parallax
  smoothPointer: new THREE.Vector2(0, 0),
  // world-space point the pointer maps to on the orb plane
  pointerWorld: new THREE.Vector3(0, 0, 0),
  // raw + eased scroll progress 0..1
  scroll: 0,
  progress: 0,
  // which scene index is dominant (0..4)
  scene: 0,
  // intro completion 0..1 (orb awakening)
  awaken: 0,
  introDone: false,
  // pulse triggered on click; decays each frame
  clickPulse: 0,
  clickWorld: new THREE.Vector3(0, 0, 0),
  reduceMotion: false,
};

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
// fade in/out window: 0 outside [s,e], 1 in the middle, eased edges
export const window01 = (x, s, e, fade = 0.06) =>
  smoothstep(s, s + fade, x) * (1 - smoothstep(e - fade, e, x));
// frame-rate independent damping
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));

export const ease = {
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  outElastic: (t) => {
    const c4 = (2 * Math.PI) / 3;
    return t === 0 ? 0 : t === 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  },
};
