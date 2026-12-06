// Interactive backgrounds, one style per step (switches with the step tab):
//   1 pools  "seed pool": bubbles rising through water; the cursor pushes
//            them aside and leaves ripples; click releases a burst.
//   2 evo    "AND-gate network": drifting gates wired to their neighbours,
//            signal pulses run along the wires; the cursor pulls and swirls
//            the gates and wires itself to them; click sends a shockwave.
//   3 step3  "warp": stars stream out of a vanishing point that follows the
//            cursor; hold the mouse button to accelerate.
// Off switch: the button at the bottom right (remembered in localStorage).
// Cost per frame: O(n^2) for the network (n <= 170), O(n) for the others.
'use strict';

(() => {
  const KEY = 'bg-fx';
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let on = localStorage.getItem(KEY) !== 'off';

  const cv = document.createElement('canvas');
  cv.id = 'bg';
  cv.setAttribute('aria-hidden', 'true');
  document.body.prepend(cv);
  const ctx = cv.getContext('2d');

  const btn = document.createElement('button');
  btn.id = 'bg-toggle';
  btn.type = 'button';
  document.body.append(btn);
  const label = () => { btn.textContent = on ? '✨ 背景特效：開' : '背景特效：關'; };

  const dark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;
  const mouse = { x: -1e4, y: -1e4, active: false, down: false };
  let W = 0, H = 0, running = false, style = null, styleId = '';
  const t0 = performance.now();
  const rnd = (a, b) => a + Math.random() * (b - a);

  // Soft round glow at (x, y).
  function glow(x, y, r, color) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'hsla(0, 0%, 0%, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  function aurora(t, hues, dk) {
    ctx.globalCompositeOperation = 'source-over';
    hues.forEach((h, i) => {
      const bx = W * (0.5 + 0.38 * Math.sin(t * 0.07 + i * 2.1));
      const by = H * (0.5 + 0.35 * Math.cos(t * 0.05 + i * 1.7));
      glow(bx, by, Math.max(W, H) * 0.45, `hsla(${h + 20 * Math.sin(t * 0.1 + i)}, 85%, ${dk ? 45 : 70}%, ${dk ? 0.17 : 0.2})`);
    });
  }

  // ---------------------------------------------------------------- style 1
  const pool = {
    init() {
      this.b = []; this.ripples = []; this.last = 0;
      const n = Math.min(110, Math.round(W * H / 14000));
      for (let i = 0; i < n; i++) this.b.push(this.bubble(rnd(0, H)));
    },
    bubble(y) {
      return { x: rnd(0, W), y: y ?? H + 20, r: rnd(2, 9) ** 1.15, vy: rnd(0.25, 0.9),
               ph: rnd(0, 6.28), wob: rnd(0.4, 1.4), vx: 0, hue: rnd(160, 200) };
    },
    click(x, y) {
      for (let i = 0; i < 28; i++) {
        const q = this.bubble(y + rnd(-10, 10));
        q.x = x + rnd(-15, 15); q.vy = rnd(1.2, 3.2); q.r = rnd(2, 7); q.vx = rnd(-2, 2);
        this.b.push(q);
      }
      this.ripples.push({ x, y, r: 0, life: 1, w: 3 });
    },
    frame(t, dk) {
      aurora(t, [175, 150, 200], dk);
      // Caustic light rays from the surface.
      ctx.globalCompositeOperation = dk ? 'lighter' : 'source-over';
      for (let i = 0; i < 7; i++) {
        const x = W * ((i + 0.5) / 7) + 80 * Math.sin(t * 0.3 + i * 1.3);
        const g = ctx.createLinearGradient(x, 0, x + 120, H);
        g.addColorStop(0, `hsla(175, 90%, ${dk ? 60 : 75}%, ${dk ? 0.07 : 0.12})`);
        g.addColorStop(1, 'hsla(175, 90%, 60%, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x - 30, 0); ctx.lineTo(x + 30, 0); ctx.lineTo(x + 200, H); ctx.lineTo(x + 60, H);
        ctx.fill();
      }
      // Ripples left by the moving cursor.
      if (mouse.active && t - this.last > 0.12) {
        this.last = t;
        this.ripples.push({ x: mouse.x, y: mouse.y, r: 0, life: 0.6, w: 1.2 });
      }
      this.ripples = this.ripples.filter((q) => (q.life -= 0.012) > 0);
      for (const q of this.ripples) {
        q.r += 1.6;
        ctx.strokeStyle = `hsla(180, 90%, ${dk ? 70 : 40}%, ${q.life * 0.5})`;
        ctx.lineWidth = q.w;
        ctx.beginPath(); ctx.ellipse(q.x, q.y, q.r, q.r * 0.55, 0, 0, 6.283); ctx.stroke();
      }
      // Bubbles: rise, wobble, dodge the cursor.
      for (const q of this.b) {
        const dx = q.x - mouse.x, dy = q.y - mouse.y, d = Math.hypot(dx, dy), R = 140;
        if (d < R && d > 1) { const f = (1 - d / R) * 1.2; q.vx += dx / d * f; q.y += dy / d * f; }
        q.vx *= 0.92;
        q.x += Math.sin(t * q.wob + q.ph) * 0.4 + q.vx;
        q.y -= q.vy * (1 + q.r / 12);
        if (q.y < -30) Object.assign(q, this.bubble());
        const hue = q.hue + 20 * Math.sin(t * 0.5 + q.ph);
        const g = ctx.createRadialGradient(q.x - q.r * 0.35, q.y - q.r * 0.35, q.r * 0.1, q.x, q.y, q.r);
        g.addColorStop(0, `hsla(${hue}, 100%, ${dk ? 92 : 98}%, ${dk ? 0.55 : 0.7})`);
        g.addColorStop(0.7, `hsla(${hue}, 90%, ${dk ? 60 : 55}%, ${dk ? 0.12 : 0.15})`);
        g.addColorStop(1, `hsla(${hue}, 90%, ${dk ? 70 : 45}%, ${dk ? 0.5 : 0.45})`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.283); ctx.fill();
      }
      if (this.b.length > 260) this.b.splice(0, this.b.length - 260);
      if (mouse.active) glow(mouse.x, mouse.y, 160, `hsla(175, 90%, 60%, ${dk ? 0.16 : 0.12})`);
    },
  };

  // ---------------------------------------------------------------- style 2
  const net = {
    LINK: 130, R: 210,
    init() {
      this.n = []; this.pulses = []; this.waves = []; this.sparks = [];
      const want = Math.min(170, Math.round(W * H / 9000));
      for (let i = 0; i < want; i++) {
        this.n.push({ x: rnd(0, W), y: rnd(0, H), vx: rnd(-0.18, 0.18), vy: rnd(-0.18, 0.18),
                      r: rnd(1.2, 3.4), ph: rnd(0, 6.28), hue: rnd(200, 300) });
      }
    },
    click(x, y) {
      this.waves.push({ x, y, r: 0, life: 1 });
      for (let i = 0; i < 36; i++) {
        const a = rnd(0, 6.283), s = rnd(2, 7);
        this.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, hue: rnd(180, 330) });
      }
    },
    frame(t, dk) {
      aurora(t, [220, 270, 300], dk);
      const { LINK, R } = this;
      if (mouse.active) glow(mouse.x, mouse.y, R, `hsla(${(t * 40) % 360}, 90%, 60%, ${dk ? 0.2 : 0.13})`);
      ctx.globalCompositeOperation = dk ? 'lighter' : 'source-over';
      for (const n of this.n) {
        const dx = mouse.x - n.x, dy = mouse.y - n.y, d = Math.hypot(dx, dy);
        if (d < R && d > 1) {
          const f = (1 - d / R) * 0.045;
          n.vx += dx / d * f - dy / d * f * 0.6;
          n.vy += dy / d * f + dx / d * f * 0.6;
        }
        for (const w of this.waves) {
          const wx = n.x - w.x, wy = n.y - w.y, wd = Math.hypot(wx, wy);
          if (Math.abs(wd - w.r) < 40 && wd > 1) { n.vx += wx / wd * 1.4 * w.life; n.vy += wy / wd * 1.4 * w.life; }
        }
        const sp = Math.hypot(n.vx, n.vy);
        if (sp > 2.4) { n.vx *= 2.4 / sp; n.vy *= 2.4 / sp; }
        n.vx *= 0.985; n.vy *= 0.985;
        if (sp < 0.15) { n.vx += rnd(-0.025, 0.025); n.vy += rnd(-0.025, 0.025); }
        n.x += n.vx; n.y += n.vy;
        if (n.x < -20) n.x = W + 20; else if (n.x > W + 20) n.x = -20;
        if (n.y < -20) n.y = H + 20; else if (n.y > H + 20) n.y = -20;
      }
      ctx.lineWidth = 1;
      for (let i = 0; i < this.n.length; i++) {
        const a = this.n[i];
        for (let j = i + 1; j < this.n.length; j++) {
          const b = this.n[j], dx = a.x - b.x, dy = a.y - b.y;
          if (Math.abs(dx) > LINK || Math.abs(dy) > LINK) continue;
          const d = Math.hypot(dx, dy);
          if (d > LINK) continue;
          ctx.strokeStyle = `hsla(${(a.hue + b.hue) / 2 + t * 10}, 80%, ${dk ? 65 : 45}%, ${(1 - d / LINK) * (dk ? 0.5 : 0.35)})`;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          if (Math.random() < 0.0009 && this.pulses.length < 60) this.pulses.push({ a, b, p: 0, s: rnd(0.012, 0.032) });
        }
        const dx = mouse.x - a.x, dy = mouse.y - a.y, d = Math.hypot(dx, dy);
        if (d < R) {
          ctx.strokeStyle = `hsla(${(t * 40 + a.hue) % 360}, 95%, ${dk ? 70 : 45}%, ${(1 - d / R) * 0.8})`;
          ctx.lineWidth = 1.3;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke();
          ctx.lineWidth = 1;
        }
      }
      for (const n of this.n) {
        ctx.fillStyle = `hsla(${n.hue + t * 10}, 90%, ${dk ? 70 : 50}%, ${dk ? 0.9 : 0.75})`;
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r * (1 + 0.35 * Math.sin(t * 2 + n.ph)), 0, 6.283); ctx.fill();
      }
      this.pulses = this.pulses.filter((q) => (q.p += q.s) < 1 && Math.hypot(q.a.x - q.b.x, q.a.y - q.b.y) < LINK * 1.2);
      for (const q of this.pulses) {
        glow(q.a.x + (q.b.x - q.a.x) * q.p, q.a.y + (q.b.y - q.a.y) * q.p, 9,
             `hsla(${(q.a.hue + 40) % 360}, 100%, ${dk ? 80 : 50}%, 0.95)`);
      }
      this.waves = this.waves.filter((w) => (w.life -= 0.018) > 0);
      for (const w of this.waves) {
        w.r += 9;
        ctx.strokeStyle = `hsla(${(t * 60) % 360}, 95%, ${dk ? 70 : 50}%, ${w.life * 0.8})`;
        ctx.lineWidth = 3 * w.life + 0.5;
        ctx.beginPath(); ctx.arc(w.x, w.y, w.r, 0, 6.283); ctx.stroke();
      }
      ctx.lineWidth = 1;
      this.sparks = this.sparks.filter((s) => (s.life -= 0.02) > 0);
      for (const s of this.sparks) {
        s.x += s.vx; s.y += s.vy; s.vx *= 0.96; s.vy = s.vy * 0.96 + 0.05;
        ctx.fillStyle = `hsla(${s.hue}, 100%, ${dk ? 70 : 50}%, ${s.life})`;
        ctx.beginPath(); ctx.arc(s.x, s.y, 2.2 * s.life + 0.4, 0, 6.283); ctx.fill();
      }
    },
  };

  // ---------------------------------------------------------------- style 3
  const warp = {
    init() {
      this.s = []; this.cx = W / 2; this.cy = H / 2; this.speed = 1;
      const n = Math.min(800, Math.round(W * H / 2000));
      for (let i = 0; i < n; i++) this.s.push(this.star(true));
    },
    star(any) {
      return { x: rnd(-1, 1) * W, y: rnd(-1, 1) * H, z: any ? rnd(0.05, 1) : 1, pz: 0, hue: rnd(10, 60) + (Math.random() < 0.25 ? 260 : 0) };
    },
    click(x, y) { this.speed = 6; },
    frame(t, dk) {
      aurora(t, [20, 330, 45], dk);
      const tx = mouse.active ? mouse.x : W / 2 + Math.sin(t * 0.2) * W * 0.08;
      const ty = mouse.active ? mouse.y : H / 2 + Math.cos(t * 0.17) * H * 0.08;
      this.cx += (tx - this.cx) * 0.05; this.cy += (ty - this.cy) * 0.05;
      const target = mouse.down ? 10 : 1.6;
      this.speed += (target - this.speed) * 0.04;
      glow(this.cx, this.cy, 220, `hsla(${30 + 20 * Math.sin(t)}, 100%, 60%, ${(dk ? 0.12 : 0.1) * (0.6 + this.speed / 6)})`);
      ctx.globalCompositeOperation = dk ? 'lighter' : 'source-over';
      const f = Math.max(W, H) * 0.5;
      for (const s of this.s) {
        s.z -= 0.0035 * this.speed;
        s.pz = s.z + 0.0035 * this.speed * 6;   // trail: where the star was 6 frames ago
        if (s.z <= 0.02) { Object.assign(s, this.star(false)); continue; }
        const x = this.cx + s.x / s.z * f / W * 0.9, y = this.cy + s.y / s.z * f / H * 0.9;
        const px = this.cx + s.x / s.pz * f / W * 0.9, py = this.cy + s.y / s.pz * f / H * 0.9;
        if (x < -50 || x > W + 50 || y < -50 || y > H + 50) { Object.assign(s, this.star(false)); continue; }
        const b = 1 - s.z;
        ctx.strokeStyle = `hsla(${s.hue + t * 8}, 100%, ${dk ? 60 + 30 * b : 35 + 20 * b}%, ${Math.min(1, 0.25 + b * 1.4)})`;
        ctx.lineWidth = 0.8 + b * 2.8;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke();
      }
      ctx.lineWidth = 1;
    },
  };

  const STYLES = { pools: pool, evo: net, step3: warp };
  function currentStep() {
    const p = new URLSearchParams(location.hash.slice(1));
    return p.get('step') || (p.get('case') ? 'evo' : 'pools');
  }
  function pick() {
    const id = STYLES[currentStep()] ? currentStep() : 'evo';
    if (id === styleId) return;
    styleId = id; style = STYLES[id]; style.init();
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (style) style.init();
  }

  function frame(now) {
    if (!on || document.hidden) { running = false; return; }
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);
    style.frame((now - t0) / 1000, dark());
    if (reduced) { running = false; return; }   // one still frame only
    requestAnimationFrame(frame);
  }
  function start() {
    if (on && !running && !document.hidden) { running = true; requestAnimationFrame(frame); }
  }

  window.addEventListener('resize', resize);
  window.addEventListener('hashchange', () => { pick(); if (reduced) start(); });
  window.addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true; });
  document.addEventListener('pointerleave', () => { mouse.active = false; mouse.down = false; mouse.x = mouse.y = -1e4; });
  window.addEventListener('pointerup', () => { mouse.down = false; });
  window.addEventListener('pointerdown', (e) => {
    if (!on || e.target.closest('button, a, input, select, label, table, svg, .bar')) return;
    mouse.down = true;
    style.click(e.clientX, e.clientY);
  });
  btn.addEventListener('click', () => {
    on = !on;
    localStorage.setItem(KEY, on ? 'on' : 'off');
    label();
    document.body.classList.toggle('fx', on);
    if (on) start(); else ctx.clearRect(0, 0, W, H);
  });
  document.addEventListener('visibilitychange', start);

  label();
  resize();
  pick();
  document.body.classList.toggle('fx', on);
  start();
})();
