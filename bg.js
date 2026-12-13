// Interactive backgrounds, one style per step (switches with the step tab):
//   1 pools  "koi pond": each fish is a seed (coloured by seed class) over
//            the pond; cartoon ripples follow the cursor; a slow cursor
//            attracts fish, a fast one scares them; click drops tomatoes.
//   2 evo    "AND-gate network": drifting gates wired to their neighbours,
//            signal pulses run along the wires; the cursor pulls and swirls
//            the gates and wires itself to them; click sends a shockwave.
//   3 step3  "warp": stars stream out of a vanishing point that follows the
//            cursor; hold the mouse button to accelerate.
// Off switch: the button at the bottom right (remembered in localStorage; off by default).
// Cost: at most 30 frames/s, canvas at CSS-pixel resolution (no HiDPI
// upscaling); O(n^2) per frame for the network (n <= 110) and the fish
// (n <= 22), O(n) for the stars (n <= 400).
'use strict';

(() => {
  const KEY = 'bg-fx';
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let on = localStorage.getItem(KEY) === 'on';  // off unless the visitor turned it on

  const cv = document.createElement('canvas');
  cv.id = 'bg';
  cv.setAttribute('aria-hidden', 'true');
  document.body.prepend(cv);
  const ctx = cv.getContext('2d');

  const controls = document.createElement('div');
  controls.id = 'bg-controls';
  const feed = document.createElement('button');
  feed.id = 'bg-feed';
  feed.type = 'button';
  feed.textContent = '🍅 餵番茄';
  const btn = document.createElement('button');
  btn.id = 'bg-toggle';
  btn.type = 'button';
  controls.append(feed, btn);
  document.body.append(controls);
  const label = () => {
    btn.textContent = on ? '✨ 背景特效：開' : '背景特效：關';
    btn.setAttribute('aria-pressed', String(on));
  };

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
  // Koi pond. Every fish is a seed, coloured by its seed class. Ripples are
  // cartoon rings (vector ellipses, no simulation grid). Fish flock (boids:
  // separation, alignment, cohesion), come to a slow cursor, flee a fast
  // one, and race for tomatoes dropped by a click. O(fish^2) per frame, fish <= 22.
  const pool = {
    CLASSES: [['#009E73', 0.42], ['#E69F00', 0.26], ['#CC79A7', 0.1], ['#56B4E9', 0.22]],
    MAX_RIPPLES: 24,
    MAX_TOMATOES: 40,
    init() {
      this.tomatoes = []; this.rip = []; this.lastM = { x: mouse.x, y: mouse.y };
      this.lastRip = { x: -1e4, y: -1e4 }; this.mspeed = 0;
      this.fish = [];
      const n = Math.max(10, Math.min(22, Math.round(W * H / 60000)));
      for (let i = 0; i < n; i++) {
        let u = Math.random(), col = this.CLASSES[0][0];
        for (const [c, w] of this.CLASSES) { if ((u -= w) <= 0) { col = c; break; } }
        const a = rnd(0, 6.283);
        this.fish.push({ x: rnd(0, W), y: rnd(0, H), vx: Math.cos(a) * 0.8, vy: Math.sin(a) * 0.8,
                         len: rnd(24, 40), col, ph: rnd(0, 6.28), glow: 0,
                         spots: Array.from({ length: 2 + (Math.random() * 3 | 0) }, () => [rnd(-0.3, 0.3), rnd(-0.12, 0.12), rnd(0.06, 0.12)]) });
      }
    },
    // One ripple: `rings` concentric rings growing to `size` px.
    ripple(x, y, size, rings = 2) {
      if (this.rip.length >= this.MAX_RIPPLES) this.rip.shift();
      this.rip.push({ x, y, r: 0, size, rings, life: 1 });
    },
    click(x, y) {
      this.ripple(x, y, 170, 3);
      for (let i = 0; i < 4; i++) {
        if (this.tomatoes.length >= this.MAX_TOMATOES) this.tomatoes.shift();
        this.tomatoes.push({
          x: Math.max(10, Math.min(W - 10, x + rnd(-28, 28))),
          y: Math.max(10, Math.min(H - 10, y + rnd(-28, 28))),
          life: 1, r: rnd(6, 9), angle: rnd(-0.5, 0.5),
        });
      }
    },
    drawTomato(p, t) {
      const r = p.r;
      ctx.save();
      ctx.translate(p.x, p.y + Math.sin(t * 3 + p.x * 0.1) * 1.4);
      ctx.rotate(p.angle);
      ctx.globalAlpha = Math.min(1, p.life * 1.5);
      ctx.fillStyle = '#e64b3c';
      ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.84, 0, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = '#ffaaa0';
      ctx.beginPath(); ctx.ellipse(-r * 0.38, -r * 0.23, r * 0.24, r * 0.12, -0.65, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = '#30874b';
      ctx.beginPath(); ctx.moveTo(-r * 0.65, -r * 0.82);
      ctx.lineTo(-r * 0.16, -r * 0.77); ctx.lineTo(0, -r * 1.13);
      ctx.lineTo(r * 0.18, -r * 0.78); ctx.lineTo(r * 0.61, -r * 0.83);
      ctx.lineTo(r * 0.2, -r * 0.45); ctx.lineTo(-r * 0.03, -r * 0.61);
      ctx.lineTo(-r * 0.32, -r * 0.43); ctx.closePath(); ctx.fill();
      ctx.restore();
    },
    drawRipples(dk) {
      ctx.lineCap = 'round';
      this.rip = this.rip.filter((q) => q.life > 0);
      for (const q of this.rip) {
        q.r += (q.size - q.r) * 0.035 + 0.25;       // fast at first, then eases out
        q.life = 1 - q.r / q.size;
        for (let k = 0; k < q.rings; k++) {
          const r = q.r * (1 - k * 0.28);
          if (r <= 2) continue;
          const a = q.life * (1 - k * 0.25);
          // Cartoon ring: a bright line with a darker lower edge.
          ctx.lineWidth = 2.2 - k * 0.5;
          ctx.strokeStyle = dk ? `rgba(200, 255, 245, ${a * 0.75})` : `rgba(255, 255, 255, ${a * 0.95})`;
          ctx.beginPath(); ctx.ellipse(q.x, q.y, r, r * 0.55, 0, 0, 6.283); ctx.stroke();
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = dk ? `rgba(0, 40, 50, ${a * 0.5})` : `rgba(0, 90, 110, ${a * 0.35})`;
          ctx.beginPath(); ctx.ellipse(q.x, q.y + 2, r, r * 0.55, 0, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
        }
      }
    },
    drawFish(f, t, dk) {
      const a = Math.atan2(f.vy, f.vx), sp = Math.hypot(f.vx, f.vy), L = f.len;
      const wig = Math.sin(t * (3 + sp * 3) + f.ph) * (0.18 + sp * 0.08);
      if (f.glow > 0) glow(f.x, f.y, L * 1.5, `hsla(50, 100%, 70%, ${f.glow * 0.55})`);
      ctx.save();
      ctx.translate(f.x, f.y); ctx.rotate(a);
      ctx.fillStyle = `rgba(0, 0, 0, ${dk ? 0.3 : 0.12})`;
      ctx.beginPath(); ctx.ellipse(-2, 6, L * 0.5, L * 0.17, 0, 0, 6.283); ctx.fill();
      ctx.fillStyle = f.col; ctx.globalAlpha = 0.85;
      ctx.save(); ctx.translate(-L * 0.42, 0); ctx.rotate(wig);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-L * 0.3, -L * 0.28, -L * 0.42, -L * 0.22);
      ctx.quadraticCurveTo(-L * 0.3, 0, -L * 0.42, L * 0.22); ctx.quadraticCurveTo(-L * 0.3, L * 0.28, 0, 0); ctx.fill();
      ctx.restore();
      for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.ellipse(L * 0.12, s * L * 0.17, L * 0.14, L * 0.05, s * (0.7 + wig * 0.5), 0, 6.283); ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(L * 0.5, 0);
      ctx.bezierCurveTo(L * 0.4, -L * 0.2, -L * 0.25, -L * 0.17, -L * 0.45, 0);
      ctx.bezierCurveTo(-L * 0.25, L * 0.17, L * 0.4, L * 0.2, L * 0.5, 0);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      for (const [sx, sy, sr] of f.spots) { ctx.beginPath(); ctx.arc(sx * L, sy * L, sr * L * 0.6, 0, 6.283); ctx.fill(); }
      ctx.fillStyle = '#111';
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(L * 0.36, s * L * 0.07, Math.max(1, L * 0.035), 0, 6.283); ctx.fill(); }
      ctx.restore();
    },
    frame(t, dk) {
      aurora(t, [180, 160, 200], dk);
      // Cursor: a ripple every 45 px of travel; speed decides curious vs scared.
      const mdx = mouse.x - this.lastM.x, mdy = mouse.y - this.lastM.y;
      this.mspeed = this.mspeed * 0.8 + Math.min(80, Math.hypot(mdx, mdy)) * 0.2;
      this.lastM = { x: mouse.x, y: mouse.y };
      if (mouse.active && Math.hypot(mouse.x - this.lastRip.x, mouse.y - this.lastRip.y) > 45) {
        this.ripple(mouse.x, mouse.y, 55, 1);
        this.lastRip = { x: mouse.x, y: mouse.y };
      }
      if (Math.random() < 0.006) this.ripple(rnd(0, W), rnd(0, H), 70, 2);   // a drop now and then

      this.drawRipples(dk);
      this.tomatoes = this.tomatoes.filter((p) => (p.life -= 0.002) > 0);
      for (const p of this.tomatoes) this.drawTomato(p, t);

      const scared = this.mspeed > 16;
      for (const f of this.fish) {
        let ax = 0, ay = 0, cx = 0, cy = 0, vx = 0, vy = 0, sx = 0, sy = 0, n = 0;
        for (const o of this.fish) {
          if (o === f) continue;
          const dx = o.x - f.x, dy = o.y - f.y, d = Math.hypot(dx, dy);
          if (d < 80) {
            n++; cx += o.x; cy += o.y; vx += o.vx; vy += o.vy;
            if (d < 30 && d > 0.1) { sx -= dx / d / d * 30; sy -= dy / d / d * 30; }
          }
        }
        if (n) { ax += (cx / n - f.x) * 0.0004 + (vx / n - f.vx) * 0.02; ay += (cy / n - f.y) * 0.0004 + (vy / n - f.vy) * 0.02; }
        ax += sx * 0.03; ay += sy * 0.03;
        let best = null, bd = 380;
        for (const p of this.tomatoes) {
          if (p.life <= 0) continue;
          const d = Math.hypot(p.x - f.x, p.y - f.y);
          if (d < bd) { bd = d; best = p; }
        }
        if (best) {
          if (bd < f.len * 0.5) {
            best.life = 0; f.glow = 1; f.len = Math.min(56, f.len + 1.5);
            this.ripple(best.x, best.y, 45, 1);
          } else {
            ax += (best.x - f.x) / bd * 0.08; ay += (best.y - f.y) / bd * 0.08;
          }
        }
        const mx = f.x - mouse.x, my = f.y - mouse.y, md = Math.hypot(mx, my);
        if (mouse.active && md < 220 && md > 1) {
          if (scared) { ax += mx / md * 0.6 * (1 - md / 220); ay += my / md * 0.6 * (1 - md / 220); }
          else if (md > 60) { ax -= mx / md * 0.012; ay -= my / md * 0.012; }
        }
        f.ph += 0.006;
        ax += Math.cos(f.ph * 1.7 + f.len) * 0.01; ay += Math.sin(f.ph * 1.3 + f.len) * 0.01;
        const m = 60;
        if (f.x < m) ax += 0.05; if (f.x > W - m) ax -= 0.05;
        if (f.y < m) ay += 0.05; if (f.y > H - m) ay -= 0.05;
        f.vx += ax; f.vy += ay;
        const sp = Math.hypot(f.vx, f.vy), max = scared && md < 220 ? 3.6 : (best ? 2.4 : 1.2), min = 0.35;
        if (sp > max) { f.vx *= max / sp; f.vy *= max / sp; } else if (sp < min) { f.vx *= min / sp; f.vy *= min / sp; }
        f.x += f.vx; f.y += f.vy;
        f.glow = Math.max(0, f.glow - 0.012);
        if (Math.random() < 0.0015) this.ripple(f.x, f.y, 40, 1);   // a fish touches the surface
      }
      ctx.globalCompositeOperation = 'source-over';
      for (const f of this.fish) this.drawFish(f, t, dk);
    },
  };

  // ---------------------------------------------------------------- style 2
  const net = {
    LINK: 130, R: 210,
    init() {
      this.n = []; this.pulses = []; this.waves = []; this.sparks = [];
      const want = Math.min(110, Math.round(W * H / 14000));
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
      const n = Math.min(400, Math.round(W * H / 3500));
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
        s.z -= 0.006 * this.speed;   // per frame at 30 fps
        s.pz = s.z + 0.006 * this.speed * 4;   // trail: where the star was 4 frames ago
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
    feed.hidden = style !== pool;
  }

  function resize() {
    const dpr = 1;   // background: CSS-pixel resolution is enough
    W = window.innerWidth; H = window.innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (style) style.init();
  }

  let lastDraw = 0;
  function frame(now) {
    if (!on || document.hidden) { running = false; return; }
    if (now - lastDraw < 32 && !reduced) { requestAnimationFrame(frame); return; }   // cap at ~30 fps
    lastDraw = now;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);
    style.frame((now - t0) / 1000, dark());
    if (reduced) { running = false; return; }   // one still frame only
    requestAnimationFrame(frame);
  }
  function start() {
    if (on && !running && !document.hidden) { running = true; requestAnimationFrame(frame); }
  }

  function setEffects(enabled) {
    on = enabled;
    localStorage.setItem(KEY, on ? 'on' : 'off');
    label();
    document.body.classList.toggle('fx', on);
    if (on) start(); else ctx.clearRect(0, 0, W, H);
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
    if (reduced && style === pool) start();
  });
  btn.addEventListener('click', () => setEffects(!on));
  feed.addEventListener('click', () => {
    if (style !== pool) return;
    pool.click(Math.max(30, W - 44), Math.max(30, H - 98));
    if (on) start(); else setEffects(true);
  });
  document.addEventListener('visibilitychange', start);

  label();
  resize();
  pick();
  document.body.classList.toggle('fx', on);
  start();
})();
