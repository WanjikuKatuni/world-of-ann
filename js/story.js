// Narrative overlay: scroll mapping, intro sequence, companion voice, word interactions.
import { state, window01, clamp, lerp } from './store.js';

const SCENES_META = [
  { label: 'Arrival',     guide: "Oh — a visitor. Stay a moment; the world is just waking up." },
  { label: 'Ideas',       guide: "Everything here starts as an idea. Go on — reach out and touch one." },
  { label: 'Creation',    guide: "Watch closely. This is how a thought becomes something people feel." },
  { label: 'Exploration', guide: "Some doors only open if you play. Try clicking what floats by." },
  { label: 'Invitation',  guide: "That was lovely, wasn't it? So — shall we make something real?" },
];

const IDEA_WORDS = [
  { w: 'Ideas',       mean: 'the spark before the thing exists',        x: 60, y: 30, col: 'butter' },
  { w: 'Stories',     mean: 'what makes people lean in',                x: 78, y: 52, col: 'coral' },
  { w: 'Experiences', mean: 'interfaces that respond to being alive',   x: 56, y: 68, col: 'lavender' },
  { w: 'Brands',      mean: 'worlds people want to live inside',        x: 82, y: 24, col: 'blue' },
  { w: 'Products',    mean: 'built to scale for thousands, felt by one',x: 70, y: 80, col: 'coral' },
];

const PLAY_WORDS = [
  { w: 'AI that feels human',     x: 20, y: 30 },
  { w: 'Real-time, at scale',     x: 30, y: 64 },
  { w: 'Interfaces that respond', x: 16, y: 50 },
  { w: 'Secure by design',        x: 38, y: 38 },
  { w: 'Built to ship',           x: 24, y: 78 },
];

export class Story {
  constructor() {
    this.el = (id) => document.getElementById(id);
    this.panels = [...document.querySelectorAll('[data-range]')].map((p) => ({
      el: p,
      s: parseFloat(p.dataset.range.split(',')[0]),
      e: parseFloat(p.dataset.range.split(',')[1]),
    }));
    this.guide = this.el('guide');
    this.guideText = this.el('guide-text');
    this.sceneLabel = this.el('scene-label');
    this.navDots = [...document.querySelectorAll('.nav-dot')];
    this.scrollHint = this.el('scroll-hint');
    this._guideScene = -1;
    this._hintHidden = false;
    this._introStarted = false;

    this._buildWords();
    this._bindNav();
    this._bindScroll();
  }

  _buildWords() {
    const mk = (container, list, cls, onClick) => {
      const wrap = this.el(container);
      list.forEach((d, i) => {
        const b = document.createElement('button');
        b.className = `floatword ${cls}`;
        b.style.left = d.x + '%';
        b.style.top = d.y + '%';
        b.style.setProperty('--i', i);
        if (d.col) b.dataset.col = d.col;
        b.innerHTML = `<span class="fw-label">${d.w}</span>` +
          (d.mean ? `<span class="fw-mean">${d.mean}</span>` : '');
        b.addEventListener('click', (ev) => { ev.stopPropagation(); onClick(b, d); });
        b.addEventListener('pointerenter', () => onClick.hover && onClick.hover(b));
        wrap.appendChild(b);
      });
    };
    mk('ideas-words', IDEA_WORDS, 'idea', (b) => this._popWord(b));
    mk('play-words', PLAY_WORDS, 'play', (b) => this._popWord(b));
  }

  _popWord(b) {
    b.classList.add('opened');
    this.onReact && this.onReact();
    const r = b.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, b.dataset.col || 'coral');
  }

  _bindNav() {
    this.navDots.forEach((d) => {
      d.addEventListener('click', () => {
        const target = parseFloat(d.dataset.to);
        const max = document.body.scrollHeight - innerHeight;
        window.scrollTo({ top: target * max, behavior: 'smooth' });
      });
    });
  }

  _bindScroll() {
    const onScroll = () => {
      const max = document.body.scrollHeight - innerHeight;
      state.scroll = clamp(max > 0 ? window.scrollY / max : 0);
      if (!this._hintHidden && window.scrollY > 40) {
        this._hintHidden = true;
        this.scrollHint.classList.add('gone');
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  startIntro() {
    if (this._introStarted) return;
    this._introStarted = true;
    this.el('loader').classList.add('gone');
    // staged reveal of chrome after the orb awakens
    setTimeout(() => document.body.classList.add('intro-1'), 1500); // wordmark
    setTimeout(() => document.body.classList.add('intro-2'), 2300); // nav + label
    setTimeout(() => document.body.classList.add('intro-3'), 3000); // scroll hint + first guide line
  }

  // called every frame with the orb's screen position (px) + dt
  frame(orbX, orbY, dt) {
    const p = state.progress;

    // panel cross-fades
    for (const pa of this.panels) {
      const amt = window01(p, pa.s, pa.e, 0.05);
      pa.el.style.opacity = amt.toFixed(3);
      pa.el.style.transform = `translateY(${(1 - amt) * 26}px)`;
      const active = amt > 0.45;
      if (active !== pa.el.classList.contains('live')) pa.el.classList.toggle('live', active);
    }

    // scene label + nav active state
    const idx = clamp(state.scene, 0, 4);
    if (idx !== this._guideScene) {
      this._guideScene = idx;
      const m = SCENES_META[idx];
      this.sceneLabel.innerHTML =
        `<span class="sl-num">0${idx + 1}</span><span class="sl-name">${m.label}</span>`;
      // companion voice changes per scene, with a soft re-type feel
      this.guideText.textContent = m.guide;
      this.guide.classList.remove('say'); void this.guide.offsetWidth; this.guide.classList.add('say');
      this.navDots.forEach((d, i) => d.classList.toggle('on', i === idx));
    }

    // tether the companion's voice bubble to the orb on screen
    if (document.body.classList.contains('intro-3')) {
      const gx = clamp(orbX, 120, innerWidth - 260);
      const gy = clamp(orbY, 120, innerHeight - 160);
      this.guide.style.transform = `translate(${gx}px, ${gy}px)`;
      this.guide.style.opacity = (p < 0.985 ? 1 : 0).toString();
    }
  }
}

// DOM particle burst at screen coords
const BURST_COL = {
  butter: '#FFE28A', coral: '#FF6B57', lavender: '#C8C4FF', blue: '#7E8BFF', white: '#FFF8F3',
};
function burst(x, y, colKey) {
  const col = BURST_COL[colKey] || BURST_COL.coral;
  const layer = document.getElementById('burst-layer');
  const n = 16;
  for (let i = 0; i < n; i++) {
    const d = document.createElement('span');
    d.className = 'spark';
    d.style.left = x + 'px';
    d.style.top = y + 'px';
    d.style.background = col;
    layer.appendChild(d);
    const ang = (i / n) * Math.PI * 2 + Math.random() * 0.5;
    const dist = 40 + Math.random() * 90;
    const dur = 600 + Math.random() * 500;
    d.animate(
      [
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
        { transform: `translate(calc(-50% + ${Math.cos(ang) * dist}px), calc(-50% + ${Math.sin(ang) * dist}px)) scale(0)`, opacity: 0 },
      ],
      { duration: dur, easing: 'cubic-bezier(.2,.7,.3,1)' }
    ).onfinish = () => d.remove();
  }
}
