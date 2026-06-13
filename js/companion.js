// The companion: a luminous orb that reads as a curious living character.
import * as THREE from 'three';
import { state, COL, lerp, damp, clamp, ease } from './store.js';
import { CORE_VERT, CORE_FRAG, HALO_VERT, HALO_FRAG } from './shaders.js';

const WHITE = new THREE.Color(0xffffff);
const FORWARD = new THREE.Vector3(0, 0, 1);

export class Companion {
  constructor(scene) {
    this.group = new THREE.Group();       // overall position (follows scroll anchor + cursor)
    this.body = new THREE.Group();        // breathing / squash scale + wobble
    this.group.add(this.body);
    scene.add(this.group);

    this.anchor = new THREE.Vector3(0, 0, 0);
    this.baseScale = 1;
    this.targetScale = 1;
    this.squash = 0;
    this.blink = 0;          // 0 open .. 1 closed
    this.nextBlink = 1.2;
    this.blinkT = -1;
    this.wavePhase = 999;    // big = not waving
    this.nextWave = 6;
    this.colA = COL.lavender.clone();
    this.colB = COL.blue.clone();
    this.colC = COL.coral.clone();
    this.tColA = this.colA.clone();
    this.tColB = this.colB.clone();
    this.tColC = this.colC.clone();
    this.haloColor = COL.coral.clone();
    this.tHalo = this.haloColor.clone();

    this._buildCore();
    this._buildEyes();
    this._buildRings();

    this.lookTarget = new THREE.Vector3(0, 0, 5);
    this._tmpQ = new THREE.Quaternion();
    this._dir = new THREE.Vector3(0, 0, 1);
    this._tmpM = new THREE.Matrix4();
    this._idleLook = new THREE.Vector3();
  }

  _buildCore() {
    const geo = new THREE.IcosahedronGeometry(1, 24);
    this.coreMat = new THREE.ShaderMaterial({
      vertexShader: CORE_VERT,
      fragmentShader: CORE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uDisplace: { value: 0.16 },
        uPulse: { value: 0 },
        uColA: { value: this.colA },
        uColB: { value: this.colB },
        uColC: { value: this.colC },
      },
    });
    this.core = new THREE.Mesh(geo, this.coreMat);
    this.body.add(this.core);

    // soft camera-facing glow sprites (no hard edges, no fresnel pitfalls)
    const mkSprite = (scale, op) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: makeGlowTexture(), color: 0xffffff,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: op,
      }));
      s.scale.setScalar(scale);
      this.group.add(s);
      return s;
    };
    this.glowOuter = mkSprite(6.4, 0.0);   // wide colored ambient bloom
    this.glowInner = mkSprite(3.1, 0.0);   // tight warm core bloom
    this._glowTint = new THREE.Color();
  }

  _buildEyes() {
    this.face = new THREE.Group();
    this.body.add(this.face);
    const eyeGeo = new THREE.SphereGeometry(0.165, 28, 28);
    const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#171026') });
    const glintGeo = new THREE.SphereGeometry(0.052, 14, 14);
    const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.eyes = [];
    for (const sx of [-1, 1]) {
      const e = new THREE.Group();
      const ball = new THREE.Mesh(eyeGeo, eyeMat);
      const glint = new THREE.Mesh(glintGeo, glintMat);
      glint.position.set(0.06, 0.07, 0.13);
      e.add(ball); e.add(glint);
      e.position.set(sx * 0.29, 0.33, 0.93);
      e.userData.ball = ball;
      this.face.add(e);
      this.eyes.push(e);
    }
  }

  _buildRings() {
    // pool of expanding reaction rings emitted on click
    this.rings = [];
    const geo = new THREE.RingGeometry(0.86, 1.0, 64);
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: COL.coral, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      this.group.add(m);
      this.rings.push({ mesh: m, t: -1 });
    }
    this._ringIdx = 0;
  }

  setPalette(a, b, c, halo) {
    this.tColA.copy(a); this.tColB.copy(b); this.tColC.copy(c); this.tHalo.copy(halo);
  }

  react() {
    // click squash + pulse + ring
    this.squash = 1;
    state.clickPulse = 1;
    const r = this.rings[this._ringIdx];
    this._ringIdx = (this._ringIdx + 1) % this.rings.length;
    r.t = 0;
    r.mesh.position.copy(this.group.position);
    r.mesh.material.color.copy(this.haloColor);
    r.mesh.visible = true;
    // quick double blink for delight
    this.blinkT = 0; this.blink = 0;
  }

  update(dt, camera) {
    const t = state.time;
    // --- color easing ---
    const k = 1 - Math.exp(-2.2 * dt);
    this.colA.lerp(this.tColA, k);
    this.colB.lerp(this.tColB, k);
    this.colC.lerp(this.tColC, k);
    this.haloColor.lerp(this.tHalo, k);
    // outer bloom = lightened halo hue; inner bloom = warm white
    this._glowTint.copy(this.haloColor).lerp(WHITE, 0.4);
    this.glowOuter.material.color.copy(this._glowTint);

    // --- position: anchor + gentle cursor lean ---
    const lean = state.introDone ? 1 : 0.35;
    const tx = this.anchor.x + state.smoothPointer.x * 0.9 * lean;
    const ty = this.anchor.y + state.smoothPointer.y * 0.6 * lean;
    this.group.position.x = damp(this.group.position.x, tx, 4.5, dt);
    this.group.position.y = damp(this.group.position.y, ty, 4.5, dt);
    this.group.position.z = damp(this.group.position.z, this.anchor.z, 4.5, dt);

    // --- breathing + awaken scale + squash ---
    this.squash = damp(this.squash, 0, 7, dt);
    const breathe = 1 + Math.sin(t * 1.5) * 0.028;
    const aw = ease.outBack(clamp(state.awaken));
    const s = this.baseScale * aw * breathe;
    const sq = this.squash * 0.22;
    this.body.scale.set(s * (1 + sq), s * (1 - sq), s * (1 + sq));

    // gentle idle bob + tilt
    this.body.position.y = Math.sin(t * 1.5) * 0.04;
    let tiltZ = Math.sin(t * 0.6) * 0.04;

    // --- occasional wave ---
    this.nextWave -= dt;
    if (this.nextWave <= 0 && this.wavePhase > 6) { this.wavePhase = 0; this.nextWave = 7 + Math.random() * 6; }
    if (this.wavePhase <= Math.PI * 3) {
      this.wavePhase += dt * 7;
      tiltZ += Math.sin(this.wavePhase) * 0.18 * Math.max(0, 1 - this.wavePhase / (Math.PI * 3));
    }
    this.body.rotation.z = damp(this.body.rotation.z, tiltZ, 6, dt);

    // --- eyes: look toward cursor in world space, with idle wandering ---
    this._idleLook.set(
      Math.sin(t * 0.27) * 1.4,
      0.5 + Math.cos(t * 0.21) * 0.4,
      6
    );
    const lookMix = state.introDone ? 0.7 : 0.3;
    this.lookTarget.set(
      lerp(this._idleLook.x, state.pointerWorld.x, lookMix),
      lerp(this._idleLook.y, state.pointerWorld.y, lookMix),
      6
    );
    this._dir.copy(this.lookTarget).sub(this.group.position).normalize();
    // limit how far the face turns so the eyes stay forward & friendly
    this._dir.x = clamp(this._dir.x, -0.42, 0.42);
    this._dir.y = clamp(this._dir.y, -0.26, 0.42);
    this._dir.normalize();
    this._tmpQ.setFromUnitVectors(FORWARD, this._dir);
    this.face.quaternion.slerp(this._tmpQ, 1 - Math.exp(-6 * dt));

    // --- blink ---
    this.nextBlink -= dt;
    if (this.blinkT < 0 && this.nextBlink <= 0) { this.blinkT = 0; this.nextBlink = 2.4 + Math.random() * 3.4; }
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      const dur = 0.16;
      const p = this.blinkT / dur;
      this.blink = p < 0.5 ? p * 2 : Math.max(0, 2 - p * 2);
      if (this.blinkT > dur) { this.blinkT = -1; this.blink = 0; }
    }
    const eyeOpen = 1 - this.blink * 0.92;
    for (const e of this.eyes) e.userData.ball.scale.y = eyeOpen;

    // --- uniforms ---
    this.coreMat.uniforms.uTime.value = t;
    this.coreMat.uniforms.uPulse.value = state.clickPulse;
    this.glowOuter.material.opacity = (0.34 + state.clickPulse * 0.3) * aw;
    this.glowInner.material.opacity = (0.4 + state.clickPulse * 0.4) * aw;

    // --- rings ---
    for (const r of this.rings) {
      if (r.t < 0) continue;
      r.t += dt;
      const dur = 0.9;
      const p = r.t / dur;
      if (p >= 1) { r.t = -1; r.mesh.visible = false; continue; }
      const sc = lerp(1.1, 5.5, ease.outCubic(p)) * this.baseScale;
      r.mesh.scale.setScalar(sc);
      r.mesh.material.opacity = (1 - p) * 0.55;
      r.mesh.quaternion.copy(camera.quaternion);
    }
  }
}

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
