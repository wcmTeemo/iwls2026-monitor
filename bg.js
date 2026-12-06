// Interactive backgrounds, one style per step (switches with the step tab):
//   1 pools  "koi pond": each fish is a seed (coloured by seed class) over
//            a wave-equation water surface; a slow cursor draws ripples and
//            attracts fish, a fast one scares them; click drops food.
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
  // Koi pond. Every fish is a seed, coloured by its seed class. Under them a
  // 2-D wave equation (grid of S px cells) makes real ripples:
  //   h' = (h[l] + h[r] + h[u] + h[d]) / 2 - h_prev,  damped by DAMP.
  // Fish flock (boids: separation, alignment, cohesion), come to a slow
  // cursor, flee a fast one, and race for food dropped by a click.
  const pool = {
    S: 6, DAMP: 0.982,
    CLASSES: [['#009E73', 0.42], ['#E69F00', 0.26], ['#CC79A7', 0.1], ['#56B4E9', 0.22]],
    init() {
      const S = this.S;
      this.gw = Math.ceil(W / S) + 2; this.gh = Math.ceil(H / S) + 2;
      this.cur = new Float32Array(this.gw * this.gh);
      this.prev = new Float32Array(this.gw * this.gh);
      this.oc = document.createElement('canvas');
      this.oc.width = this.gw; this.oc.height = this.gh;
      this.octx = this.oc.getContext('2d');
      this.img = this.octx.createImageData(this.gw, this.gh);
      this.food = []; this.lastM = { x: mouse.x, y: mouse.y }; this.mspeed = 0;
      this.fish = [];
      const n = Math.max(16, Math.min(36, Math.round(W * H / 36000)));
      for (let i = 0; i < n; i++) {
        let u = Math.random(), col = this.CLASSES[0][0];
        for (const [c, w] of this.CLASSES) { if ((u -= w) <= 0) { col = c; break; } }
        const a = rnd(0, 6.283);
        this.fish.push({ x: rnd(0, W), y: rnd(0, H), vx: Math.cos(a), vy: Math.sin(a),
                         len: rnd(26, 46), col, ph: rnd(0, 6.28), glow: 0,
                         spots: Array.from({ length: 2 + (Math.random() * 3 | 0) }, () => [rnd(-0.3, 0.3), rnd(-0.12, 0.12), rnd(0.06, 0.12)]) });
      }
    },
    splash(x, y, r, amp) {
      const S = this.S, gx = Math.round(x / S) + 1, gy = Math.round(y / S) + 1, gr = Math.max(1, Math.round(r / S));
      for (let j = -gr; j <= gr; j++) {
        for (let i = -gr; i <= gr; i++) {
          const xx = gx + i, yy = gy + j, d2 = i * i + j * j;
          if (xx < 1 || yy < 1 || xx >= this.gw - 1 || yy >= this.gh - 1 || d2 > gr * gr) continue;
          this.cur[yy * this.gw + xx] += amp * (1 - d2 / (gr * gr + 1));
        }
      }
    },
    click(x, y) {
      this.splash(x, y, 26, 260);
      for (let i = 0; i < 9; i++) this.food.push({ x: x + rnd(-28, 28), y: y + rnd(-28, 28), life: 1, r: rnd(2, 3.5) });
    },
    waves(dk) {
      const { gw, gh, DAMP } = this;
      let a = this.cur, b = this.prev;
      for (let y = 1; y < gh - 1; y++) {
        for (let x = 1, i = y * gw + 1; x < gw - 1; x++, i++) {
          b[i] = ((a[i - 1] + a[i + 1] + a[i - gw] + a[i + gw]) * 0.5 - b[i]) * DAMP;
        }
      }
      this.cur = b; this.prev = a; a = this.cur;
      // Shade by the slope: light where the surface tilts toward the light.
      const d = this.img.data;
      for (let y = 1; y < gh - 1; y++) {
        for (let x = 1, i = y * gw + 1; x < gw - 1; x++, i++) {
          const s = (a[i + 1] - a[i - 1]) + (a[i + gw] - a[i - gw]);
          const v = Math.max(-1, Math.min(1, s / 22));
          const k = i * 4;
          if (v > 0) { d[k] = 170; d[k + 1] = 255; d[k + 2] = 240; d[k + 3] = v * (dk ? 200 : 150); }
          else { d[k] = 0; d[k + 1] = 40; d[k + 2] = 60; d[k + 3] = -v * (dk ? 150 : 90); }
        }
      }
      this.octx.putImageData(this.img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.oc, 1, 1, gw - 2, gh - 2, 0, 0, (gw - 2) * this.S, (gh - 2) * this.S);
    },
    drawFish(f, t, dk) {
      const a = Math.atan2(f.vy, f.vx), sp = Math.hypot(f.vx, f.vy), L = f.len;
      const wig = Math.sin(t * (6 + sp * 5) + f.ph) * (0.25 + sp * 0.12);
      if (f.glow > 0) glow(f.x, f.y, L * 1.6, `hsla(50, 100%, 70%, ${f.glow * 0.6})`);
      ctx.save();
      ctx.translate(f.x, f.y); ctx.rotate(a);
      // Shadow on the pond floor.
      ctx.fillStyle = `rgba(0, 0, 0, ${dk ? 0.35 : 0.12})`;
      ctx.beginPath(); ctx.ellipse(-2, 6, L * 0.5, L * 0.17, 0, 0, 6.283); ctx.fill();
      // Tail (swings), pectoral fins, body, spots, eyes.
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
      // Cursor speed: a slow cursor attracts, a fast one scares.
      const mdx = mouse.x - this.lastM.x, mdy = mouse.y - this.lastM.y;
      this.mspeed = this.mspeed * 0.8 + Math.min(80, Math.hypot(mdx, mdy)) * 0.2;
      if (mouse.active && Math.hypot(mdx, mdy) > 1.5) this.splash(mouse.x, mouse.y, 7, Math.min(40, 6 + this.mspeed * 1.2));
      this.lastM = { x: mouse.x, y: mouse.y };
      if (Math.random() < 0.06) this.splash(rnd(0, W), rnd(0, H), 7, 90);   // rain drop

      this.waves(dk);

      // Food pellets sink and fade.
      this.food = this.food.filter((p) => (p.life -= 0.0025) > 0);
      for (const p of this.food) {
        ctx.fillStyle = `rgba(200, 140, 70, ${Math.min(1, p.life * 1.5)})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
      }

      const scared = this.mspeed > 14;
      for (const f of this.fish) {
        let ax = 0, ay = 0, cx = 0, cy = 0, vx = 0, vy = 0, sx = 0, sy = 0, n = 0;
        for (const o of this.fish) {
          if (o === f) continue;
          const dx = o.x - f.x, dy = o.y - f.y, d = Math.hypot(dx, dy);
          if (d < 70) {
            n++; cx += o.x; cy += o.y; vx += o.vx; vy += o.vy;
            if (d < 24 && d > 0.1) { sx -= dx / d / d * 24; sy -= dy / d / d * 24; }
          }
        }
        if (n) { ax += (cx / n - f.x) * 0.0006 + (vx / n - f.vx) * 0.03; ay += (cy / n - f.y) * 0.0006 + (vy / n - f.vy) * 0.03; }
        ax += sx * 0.05; ay += sy * 0.05;
        // Food: race to the nearest pellet, eat it on contact.
        let best = null, bd = 380;
        for (const p of this.food) { const d = Math.hypot(p.x - f.x, p.y - f.y); if (d < bd) { bd = d; best = p; } }
        if (best) {
          ax += (best.x - f.x) / bd * 0.16; ay += (best.y - f.y) / bd * 0.16;
          if (bd < f.len * 0.5) { best.life = 0; f.glow = 1; f.len = Math.min(60, f.len + 1.5); this.splash(best.x, best.y, 8, 70); }
        }
        // Cursor.
        const mx = f.x - mouse.x, my = f.y - mouse.y, md = Math.hypot(mx, my);
        if (mouse.active && md < 230 && md > 1) {
          if (scared) { ax += mx / md * 0.5 * (1 - md / 230) * 3; ay += my / md * 0.5 * (1 - md / 230) * 3; }
          else if (md > 50) { ax -= mx / md * 0.035; ay -= my / md * 0.035; }
        }
        // Wander, keep off the edges.
        f.ph += 0.01;
        ax += Math.cos(f.ph * 1.7 + f.len) * 0.02; ay += Math.sin(f.ph * 1.3 + f.len) * 0.02;
        const m = 60;
        if (f.x < m) ax += 0.08; if (f.x > W - m) ax -= 0.08;
        if (f.y < m) ay += 0.08; if (f.y > H - m) ay -= 0.08;
        f.vx += ax; f.vy += ay;
        const sp = Math.hypot(f.vx, f.vy), max = scared && md < 230 ? 5.5 : (best ? 3.4 : 1.9), min = 0.5;
        if (sp > max) { f.vx *= max / sp; f.vy *= max / sp; } else if (sp < min) { f.vx *= min / sp; f.vy *= min / sp; }
        f.x += f.vx; f.y += f.vy;
        f.glow = Math.max(0, f.glow - 0.015);
        if (Math.random() < 0.08 * sp) this.splash(f.x - f.vx * 5, f.y - f.vy * 5, 6, 18 + sp * 10);   // wake
      }
      ctx.globalCompositeOperation = 'source-over';
      for (const f of this.fish) this.drawFish(f, t, dk);
      if (mouse.active) {
        ctx.globalCompositeOperation = dk ? 'lighter' : 'source-over';
        glow(mouse.x, mouse.y, 120, `hsla(175, 90%, 60%, ${dk ? 0.12 : 0.08})`);
      }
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
