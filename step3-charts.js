// Step 3 uses the shared SVG axes, Pareto pruning, step paths and tooltip.
'use strict';

const Step3Chart = (() => {
  const W = 900, H = 394;
  const mount = $('step3-chart');
  let groups = [], active = '', choose = () => {}, logY = true;
  let view, plot, pointer, ignoreClick = false;

  function draw() {
    const points = groups.flatMap((group) => group.points);
    if (!points.length) {
      mount.innerHTML = '<p class="sub">目前圖例沒有啟用可繪製的前緣。</p>';
      plot = null;
      return;
    }
    const levels = points.map((p) => p.level), areas = points.map((p) => p.ands);
    const canLog = logY && Math.min(...areas) > 0;
    const xPad = Math.max(1, (Math.max(...levels) - Math.min(...levels)) * .045);
    const fit = {
      x: [Math.max(0, Math.min(...levels) - xPad), Math.max(...levels) + xPad],
      y: canLog ? [Math.min(...areas) * .85, Math.max(...areas) * 1.2] : [0, Math.max(1, Math.max(...areas) * 1.12)],
    };
    const dom = view || fit;
    const F = frame(W, H, dom.x, dom.y, canLog, 'Level', 'AND 數');
    plot = { dom, fit, F, canLog };
    const paths = groups.map((g) => {
      // Clip against the right edge in SVG coordinates, retaining the plateau past the last point.
      const right = Math.max(F.x(g.points.at(-1).level), W - F.m.r);
      return `<path d="${stepPath(g.points, F.x, F.y, right)}" fill="none" stroke="${g.color}"
        stroke-width="${g.major ? 2.8 : 1.6}" stroke-dasharray="${g.dash || ''}" vector-effect="non-scaling-stroke"/>`;
    });
    const dots = [];
    for (const g of groups) {
      for (const p of g.points) {
        if (p.level < dom.x[0] || p.level > dom.x[1] ||
            p.ands < dom.y[0] || p.ands > dom.y[1]) continue;
        const key = `${g.key}:${p.level}:${p.ands}`;
        const text = `${g.label} · Level ${p.level} · AND ${p.ands.toLocaleString()}`;
        const tip = `<b>${esc(g.label)}</b><br>Level ${p.level} · AND ${p.ands.toLocaleString()}`
          + (p.new ? '<br>新增非支配點，點擊查看比較' : '');
        dots.push(`<circle cx="${F.x(p.level)}" cy="${F.y(p.ands)}" r="${p.new ? 5.7 : 3.1}"
          fill="${g.color}" class="${key === active ? 'selected' : ''} ${p.new ? 'improved' : ''}"
          data-tip="${esc(tip)}" data-point="${esc(key)}" ${p.new ?
            `tabindex="0" role="button" aria-label="${esc(text)}"` : ''}/>`);
      }
    }
    mount.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Level 與 AND 數的 Pareto 前緣">
      ${F.g}<defs><clipPath id="step3-clip"><rect x="${F.m.l}" y="${F.m.t}" width="${W - F.m.l - F.m.r}"
        height="${H - F.m.t - F.m.b}"/></clipPath></defs>
      <g clip-path="url(#step3-clip)">${paths.join('')}${dots.join('')}</g></svg>
      ${logY && !canLog ? '<p class="sub">可見前緣含 0 AND，圖表使用線性軸。</p>' : ''}`;
  }

  function update(next, activeKey, logarithmic, onChoose, reset) {
    if (reset || logY !== logarithmic) view = null;
    groups = next;
    active = activeKey;
    logY = logarithmic;
    choose = onChoose;
    draw();
  }

  function position(ev) {
    const svg = mount.querySelector('svg');
    return new DOMPoint(ev.clientX, ev.clientY).matrixTransform(svg.getScreenCTM().inverse());
  }

  function yTransform(value) { return plot.canLog ? Math.log(value) : value; }
  function yFrom(value) { return plot.canLog ? Math.exp(value) : value; }

  function zoom(factor, point) {
    if (!plot) return;
    const { dom, F, fit } = plot;
    const rx = point ? Math.max(0, Math.min(1, (point.x - F.m.l) / (W - F.m.l - F.m.r))) : .5;
    const ry = point ? Math.max(0, Math.min(1, (H - F.m.b - point.y) / (H - F.m.t - F.m.b))) : .5;
    const scaled = (range, r) => {
      const pivot = range[0] + (range[1] - range[0]) * r;
      return range.map((n) => pivot + (n - pivot) * factor);
    };
    const x = scaled(dom.x, rx), y = scaled(dom.y.map(yTransform), ry);
    if (x[1] - x[0] < .2 || x[1] - x[0] > (fit.x[1] - fit.x[0]) * 12 ||
        y[1] - y[0] < 1e-5 || y[1] - y[0] > (yTransform(fit.y[1]) - yTransform(fit.y[0])) * 12) return;
    view = { x, y: y.map(yFrom) };
    draw();
  }

  function reset() { view = null; draw(); }
  function highlight(key) {
    active = key;
    for (const el of mount.querySelectorAll('[data-point]')) {
      el.classList.toggle('selected', el.dataset.point === active);
    }
  }

  mount.addEventListener('wheel', (ev) => {
    if (!plot) return;
    ev.preventDefault();
    zoom(Math.exp(Math.max(-160, Math.min(160, ev.deltaY)) * .003), position(ev));
  }, { passive: false });
  mount.addEventListener('pointerdown', (ev) => {
    if (!plot || ev.button !== 0) return;
    ignoreClick = false;
    pointer = { id: ev.pointerId, start: position(ev), dom: plot.dom, moved: false };
  });
  mount.addEventListener('pointermove', (ev) => {
    if (!plot || pointer?.id !== ev.pointerId) return;
    const here = position(ev);
    const dx = here.x - pointer.start.x, dy = here.y - pointer.start.y;
    if (!pointer.moved && Math.hypot(dx, dy) < 5) return;
    if (!pointer.moved) mount.setPointerCapture(ev.pointerId);
    pointer.moved = true;
    const { F } = plot, { x, y } = pointer.dom;
    const deltaX = -dx / (W - F.m.l - F.m.r) * (x[1] - x[0]);
    const deltaY = dy / (H - F.m.t - F.m.b) * (yTransform(y[1]) - yTransform(y[0]));
    view = { x: x.map((n) => n + deltaX), y: y.map((n) => yFrom(yTransform(n) + deltaY)) };
    draw();
    $('tip').hidden = true;
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'pointerleave']) {
    mount.addEventListener(type, (ev) => {
      if (pointer?.id !== ev.pointerId) return;
      if (type === 'pointerleave' && pointer.moved) return;
      ignoreClick = pointer.moved;
      pointer = null;
    });
  }
  mount.addEventListener('click', (ev) => {
    if (!ignoreClick && ev.target.dataset.point) choose(ev.target.dataset.point);
    ignoreClick = false;
  });
  mount.addEventListener('keydown', (ev) => {
    if (ev.target.dataset.point && (ev.key === 'Enter' || ev.key === ' ')) {
      ev.preventDefault();
      choose(ev.target.dataset.point);
    }
  });
  mount.addEventListener('dblclick', reset);
  $('step3-zoom-in').addEventListener('click', () => zoom(1 / 1.5));
  $('step3-zoom-out').addEventListener('click', () => zoom(1.5));
  $('step3-reset').addEventListener('click', reset);
  return { update, zoom, reset, highlight };
})();
