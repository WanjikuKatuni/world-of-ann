// The persistent real-time world: atmosphere, particles, network, cinematic camera.
import * as THREE from 'three';
import { state, COL, lerp, clamp, damp, smoothstep } from './store.js';
import { PARTICLE_VERT, PARTICLE_FRAG, NOISE3D } from './shaders.js';
import { Companion } from './companion.js';

// ----- per-scene cinematic keyframes -----
const SCENES = [
  { // 01 Arrival
    camPos: [0, 0, 6.6], camLook: [0, 0, 0],
    orb: [0, 0, 0], orbScale: 1.0,
    atmTop: '#14102a', atmBot: '#2a1f3c',
    palA: '#C8C4FF', palB: '#4B5DFF', palC: '#FF6B57', halo: '#FF6B57',
  },
  { // 02 Ideas
    camPos: [0.9, 0.25, 6.1], camLook: [0.35, 0, 0],
    orb: [-1.75, 0.15, 0], orbScale: 0.82,
    atmTop: '#181333', atmBot: '#3a2b3a',
    palA: '#FFE28A', palB: '#FF6B57', palC: '#C8C4FF', halo: '#FFE28A',
  },
  { // 03 Creation
    camPos: [-0.5, -0.15, 5.4], camLook: [0, 0.05, 0],
    orb: [0, 0.1, 0], orbScale: 0.96,
    atmTop: '#0f1838', atmBot: '#241a46',
    palA: '#4B5DFF', palB: '#C8C4FF', palC: '#FFE28A', halo: '#4B5DFF',
  },
  { // 04 Exploration
    camPos: [0.8, 0.35, 5.9], camLook: [0.2, 0.08, 0],
    orb: [1.75, 0.0, 0], orbScale: 0.8,
    atmTop: '#2a1638', atmBot: '#3c1f30',
    palA: '#FF6B57', palB: '#FFE28A', palC: '#C8C4FF', halo: '#FF6B57',
  },
  { // 05 Invitation
    camPos: [0, 0.15, 5.0], camLook: [0, 0.25, 0],
    orb: [0, -1.35, 0.5], orbScale: 0.92,
    atmTop: '#241f4a', atmBot: '#403766',
    palA: '#C8C4FF', palB: '#4B5DFF', palC: '#FFE28A', halo: '#C8C4FF',
  },
];
SCENES.forEach(s => {
  s._top = new THREE.Color(s.atmTop); s._bot = new THREE.Color(s.atmBot);
  s._a = new THREE.Color(s.palA); s._b = new THREE.Color(s.palB);
  s._c = new THREE.Color(s.palC); s._h = new THREE.Color(s.halo);
});

export class World {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.autoClear = false;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.1, 100);
    this.camera.position.set(0, 0, 6.6);

    this._buildBackground();
    this._buildParticles();
    this._buildNetwork();
    this.companion = new Companion(this.scene);

    this.camTarget = new THREE.Vector3(0, 0, 0);
    this._raycaster = new THREE.Raycaster();
    this._planeZ0 = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

    // working colors
    this._atmTop = new THREE.Color(SCENES[0].atmTop);
    this._atmBot = new THREE.Color(SCENES[0].atmBot);

    this.resize();
  }

  _buildBackground() {
    this.bgScene = new THREE.Scene();
    this.bgCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.bgMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uTop: { value: new THREE.Color(SCENES[0].atmTop) },
        uBot: { value: new THREE.Color(SCENES[0].atmBot) },
        uAspect: { value: innerWidth / innerHeight },
        uOrb: { value: new THREE.Vector2(0.5, 0.5) },
        uGlow: { value: new THREE.Color(SCENES[0].halo) },
        uGlowAmt: { value: 0.0 },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`,
      fragmentShader: `
        precision highp float;
        varying vec2 vUv;
        uniform float uTime, uAspect, uGlowAmt;
        uniform vec3 uTop, uBot, uGlow;
        uniform vec2 uOrb;
        ${NOISE3D}
        void main(){
          vec2 uv = vUv;
          float g = smoothstep(0.0,1.0, uv.y);
          vec3 col = mix(uBot, uTop, g);
          // slow drifting nebula texture
          vec2 p = vec2(uv.x*uAspect, uv.y);
          float n = snoise(vec3(p*2.2, uTime*0.03))*0.5+0.5;
          float n2 = snoise(vec3(p*5.0+10.0, uTime*0.05))*0.5+0.5;
          col += (n*0.06 + n2*0.03) * vec3(0.5,0.45,0.7);
          // soft volumetric pool of light behind the orb
          vec2 d = vec2((uv.x-uOrb.x)*uAspect, uv.y-uOrb.y);
          float pool = exp(-dot(d,d)*1.15);
          col += uGlow * pool * (0.15 + uGlowAmt*0.2);
          // vignette
          float vig = smoothstep(1.25, 0.25, length((uv-0.5)*vec2(uAspect,1.0)));
          col *= mix(0.74, 1.06, vig);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bgMat);
    quad.frustumCulled = false;
    this.bgScene.add(quad);
  }

  _buildParticles() {
    const N = Math.min(window.innerWidth < 700 ? 1400 : 2600, 2600);
    const pos = new Float32Array(N * 3);
    const scale = new Float32Array(N);
    const speed = new Float32Array(N);
    const phase = new Float32Array(N);
    const color = new Float32Array(N * 3);
    const tints = [COL.lavender, COL.butter, COL.coral, COL.blue, new THREE.Color('#ffffff')];
    for (let i = 0; i < N; i++) {
      const r = 6 + Math.pow(Math.random(), 0.6) * 16;
      const a = Math.random() * Math.PI * 2;
      const y = (Math.random() - 0.5) * 18;
      pos[i * 3] = Math.cos(a) * r * (0.6 + Math.random() * 0.6);
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = -2 - Math.random() * 22;
      scale[i] = 0.4 + Math.random() * 1.7;
      speed[i] = 0.5 + Math.random() * 1.8;
      phase[i] = Math.random() * Math.PI * 2;
      const c = tints[(Math.random() * tints.length) | 0];
      color[i * 3] = c.r; color[i * 3 + 1] = c.g; color[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aScale', new THREE.BufferAttribute(scale, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
    this.particleMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      uniforms: {
        uTime: { value: 0 }, uSize: { value: 5.5 },
        uPointer: { value: new THREE.Vector2() }, uScroll: { value: 0 },
      },
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.particles = new THREE.Points(geo, this.particleMat);
    this.particles.frustumCulled = false;
    this.scene.add(this.particles);
  }

  _buildNetwork() {
    // constellation of nodes that wire up during Scene 03 (Creation)
    const M = 34;
    this.nodes = [];
    for (let i = 0; i < M; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 2.4 + Math.random() * 2.6;
      this.nodes.push(new THREE.Vector3(
        Math.cos(a) * r, (Math.random() - 0.5) * 3.4, Math.sin(a) * 1.6 - 0.6
      ));
    }
    const maxSeg = M * 5;
    this.linePos = new Float32Array(maxSeg * 2 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3));
    this.lineMat = new THREE.LineBasicMaterial({
      color: COL.lavender, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.network = new THREE.LineSegments(geo, this.lineMat);
    this.network.frustumCulled = false;
    this.scene.add(this.network);

    // glowing dots at nodes
    const np = new Float32Array(M * 3);
    this.nodes.forEach((n, i) => { np[i * 3] = n.x; np[i * 3 + 1] = n.y; np[i * 3 + 2] = n.z; });
    const ng = new THREE.BufferGeometry();
    ng.setAttribute('position', new THREE.BufferAttribute(np, 3));
    this.nodeMat = new THREE.PointsMaterial({
      color: COL.butter, size: 0.09, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    });
    this.nodePoints = new THREE.Points(ng, this.nodeMat);
    this.scene.add(this.nodePoints);
  }

  // sample interpolated keyframe values from progress 0..1
  _sample(progress) {
    const seg = progress * (SCENES.length - 1);
    const i = clamp(Math.floor(seg), 0, SCENES.length - 2);
    const f = smoothstep(0, 1, seg - i);
    const a = SCENES[i], b = SCENES[i + 1];
    const v3 = (ka, kb) => [lerp(ka[0], kb[0], f), lerp(ka[1], kb[1], f), lerp(ka[2], kb[2], f)];
    return {
      camPos: v3(a.camPos, b.camPos),
      camLook: v3(a.camLook, b.camLook),
      orb: v3(a.orb, b.orb),
      orbScale: lerp(a.orbScale, b.orbScale, f),
      top: a._top.clone().lerp(b._top, f),
      bot: a._bot.clone().lerp(b._bot, f),
      pa: a._a.clone().lerp(b._a, f),
      pb: a._b.clone().lerp(b._b, f),
      pc: a._c.clone().lerp(b._c, f),
      ph: a._h.clone().lerp(b._h, f),
      idx: Math.round(seg),
    };
  }

  update(dt) {
    const t = state.time;
    const kf = this._sample(state.progress);
    state.scene = kf.idx;

    // --- pointer → world on z=0 plane (for eyes + word picking) ---
    this._raycaster.setFromCamera(state.pointer, this.camera);
    this._raycaster.ray.intersectPlane(this._planeZ0, state.pointerWorld);
    if (!isFinite(state.pointerWorld.x)) state.pointerWorld.set(0, 0, 0);

    // --- camera: keyframe + handheld float + cursor parallax ---
    const float = state.reduceMotion ? 0 : 1;
    const cx = kf.camPos[0] + Math.sin(t * 0.18) * 0.12 * float + state.smoothPointer.x * 0.3;
    const cy = kf.camPos[1] + Math.cos(t * 0.15) * 0.1 * float + state.smoothPointer.y * 0.2;
    const cz = kf.camPos[2];
    this.camera.position.x = damp(this.camera.position.x, cx, 3.2, dt);
    this.camera.position.y = damp(this.camera.position.y, cy, 3.2, dt);
    this.camera.position.z = damp(this.camera.position.z, cz, 3.2, dt);
    this.camTarget.x = damp(this.camTarget.x, kf.camLook[0], 3.2, dt);
    this.camTarget.y = damp(this.camTarget.y, kf.camLook[1], 3.2, dt);
    this.camTarget.z = damp(this.camTarget.z, kf.camLook[2], 3.2, dt);
    this.camera.lookAt(this.camTarget);

    // --- companion target state ---
    this.companion.anchor.set(kf.orb[0], kf.orb[1], kf.orb[2]);
    this.companion.baseScale = kf.orbScale;
    this.companion.setPalette(kf.pa, kf.pb, kf.pc, kf.ph);
    this.companion.update(dt, this.camera);

    // --- background ---
    this.bgMat.uniforms.uTime.value = t;
    this._atmTop.lerp(kf.top, 1 - Math.exp(-3 * dt));
    this._atmBot.lerp(kf.bot, 1 - Math.exp(-3 * dt));
    this.bgMat.uniforms.uTop.value.copy(this._atmTop);
    this.bgMat.uniforms.uBot.value.copy(this._atmBot);
    this.bgMat.uniforms.uGlow.value.copy(this.companion.haloColor);
    this.bgMat.uniforms.uGlowAmt.value = state.clickPulse;
    // orb screen position for the light pool
    const sp = this.companion.group.position.clone().project(this.camera);
    this.bgMat.uniforms.uOrb.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);

    // --- particles ---
    this.particleMat.uniforms.uTime.value = t;
    this.particleMat.uniforms.uPointer.value.set(state.smoothPointer.x, state.smoothPointer.y);
    this.particleMat.uniforms.uScroll.value = state.progress;
    this.particles.rotation.y = state.progress * 0.3 + t * 0.005;

    // --- network wiring (scene 03) ---
    const netAmt = smoothstep(0.36, 0.5, state.progress) * (1 - smoothstep(0.62, 0.74, state.progress));
    this.lineMat.opacity = netAmt * 0.5;
    this.nodeMat.opacity = netAmt * 0.9;
    if (netAmt > 0.02) {
      let s = 0;
      const grow = smoothstep(0.36, 0.58, state.progress);
      const maxD = lerp(0.2, 3.2, grow);
      for (let i = 0; i < this.nodes.length; i++) {
        for (let j = i + 1; j < this.nodes.length; j++) {
          if (s >= this.linePos.length / 6) break;
          const d = this.nodes[i].distanceTo(this.nodes[j]);
          if (d < maxD) {
            const ni = this.nodes[i], nj = this.nodes[j];
            this.linePos[s * 6] = ni.x; this.linePos[s * 6 + 1] = ni.y; this.linePos[s * 6 + 2] = ni.z;
            this.linePos[s * 6 + 3] = nj.x; this.linePos[s * 6 + 4] = nj.y; this.linePos[s * 6 + 5] = nj.z;
            s++;
          }
        }
      }
      // zero the rest
      for (let k = s * 6; k < this.linePos.length; k++) this.linePos[k] = 0;
      this.network.geometry.attributes.position.needsUpdate = true;
      this.network.geometry.setDrawRange(0, s * 2);
      this.network.rotation.y = t * 0.05;
      this.nodePoints.rotation.y = t * 0.05;
    } else {
      this.network.geometry.setDrawRange(0, 0);
    }

    // decay click pulse
    state.clickPulse = damp(state.clickPulse, 0, 4.5, dt);

    // --- render ---
    this.renderer.clear();
    this.renderer.render(this.bgScene, this.bgCam);
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.bgMat.uniforms.uAspect.value = innerWidth / innerHeight;
  }
}
