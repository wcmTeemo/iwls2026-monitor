// IWLS 2026 reproduction: monitoring page. Plain JS + SVG, no dependency.
// Data: data/*.json, made by `python3 -m evo.build_site`.
'use strict';

const S = {
  meta: null, cases: [], fronts: [], history: {}, ops: [], contrib: [], cstage: 'evolved',
  shown: new Set(), sortKey: 'case', sortDir: 1, sel: null, filter: '',
  showPool: true, logY: true,
};
const $ = (id) => document.getElementById(id);
const fmt = (v, d = 2) => (v === undefined || v === null || Number.isNaN(v)) ? '—' : Number(v).toFixed(d);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mean = (xs) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
const exps = () => S.meta.experiments;
const expOf = (id) => exps().find((e) => e.id === id);
const STATUS = { converged: '已收斂', running: '進行中', waiting: '等待中' };
const REF = { 'Official VBS': { label: '官方 VBS', color: 'currentColor' },
              'NTHU/CUHK submission': { label: 'NTHU/CUHK 正式提交', color: '#7f7f7f' } };

async function getJSON(name) {
  const r = await fetch(`data/${name}.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  return r.json();
}

async function load() {
  const [meta, cases, fronts, history, ops, contrib] = await Promise.all(
    ['meta', 'cases', 'fronts', 'history', 'ops', 'contrib'].map(getJSON));
  const first = !S.meta;
  Object.assign(S, { meta, cases, fronts, history, ops, contrib });
  if (first) {
    exps().forEach((e) => S.shown.add(e.id));
    buildToggles();
    $('case-select').innerHTML = caseList().map((c) => `<option>${c}</option>`).join('');
  }
  route();
  $('updated').textContent = meta.updated;
  renderAll();
}

// Re-load when the published data changes (checked every 5 minutes).
setInterval(async () => {
  try {
    const m = await getJSON('meta');
    if (m.updated !== S.meta?.updated) await load();
  } catch (e) { /* offline: try again next time */ }
}, 5 * 60 * 1000);

function caseList() { return [...new Set(S.cases.map((r) => r.case))].sort(); }
function shownExps() { return exps().filter((e) => S.shown.has(e.id)); }

function buildToggles() {
  $('exp-toggles').innerHTML = exps().map((e) =>
    `<label><input type="checkbox" value="${e.id}" checked><span class="sw" style="background:${e.color}"></span>${esc(e.label)}</label>`).join('');
  $('exp-toggles').addEventListener('change', (ev) => {
    const id = ev.target.value;
    ev.target.checked ? S.shown.add(id) : S.shown.delete(id);
    renderAll();
  });
}

// Route: '#case=exNNN' shows that benchmark, anything else the overview.
function route() {
  const h = new URLSearchParams(location.hash.slice(1)).get('case');
  S.sel = caseList().includes(h) ? h : null;
  $('view-overview').hidden = !!S.sel;
  $('view-bench').hidden = !S.sel;
  document.title = S.sel ? `${S.sel}｜IWLS 2026 重現` : 'IWLS 2026 重現：演化結果監測';
  renderAll();
}
window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });

function renderAll() {
  if (S.sel) renderDetail(); else { renderOverview(); renderCases(); }
}

// ---------- overview ----------
function renderOverview() {
  const head = '<thead><tr><th>實驗</th><th>benchmark 數</th><th>已收斂</th><th>初始池</th><th>演化後</th><th>不設上限</th><th>超過 VBS 的題數</th><th>平均代數</th></tr></thead>';
  const rows = exps().map((e) => {
    const rs = S.cases.filter((r) => r.exp === e.id);
    const conv = rs.filter((r) => r.status === 'converged').length;
    const beyond = rs.filter((r) => (r.score_evolved_raw ?? 0) > (r.score_evolved ?? 0) + 1e-9).length;
    return `<tr><td><span class="sw" style="background:${e.color}"></span>${esc(e.label)}</td><td>${rs.length}</td><td>${conv}</td>
      <td>${fmt(mean(rs.map((r) => r.score_pool)))}</td><td><b>${fmt(mean(rs.map((r) => r.score_evolved)))}</b></td>
      <td>${fmt(mean(rs.map((r) => r.score_evolved_raw ?? r.score_evolved)))}</td><td>${beyond}</td>
      <td>${fmt(mean(rs.map((r) => r.generations ?? 0)), 1)}</td></tr>`;
  });
  const nthu = new Map(S.cases.map((r) => [r.case, r.score_nthu_official]));
  rows.push(`<tr class="muted"><td>NTHU/CUHK 正式提交（參考）</td><td>${nthu.size}</td><td></td><td></td><td>${fmt(mean([...nthu.values()].filter((v) => v !== undefined)))}</td><td></td><td></td><td></td></tr>`);
  $('overview').innerHTML = head + '<tbody>' + rows.join('') + '</tbody>';
}

// ---------- benchmark table ----------
function caseRows() {
  const by = new Map();
  for (const r of S.cases) {
    if (!by.has(r.case)) by.set(r.case, { case: r.case, category: r.category, nthu: r.score_nthu_official });
    by.get(r.case)[r.exp] = r;
  }
  return [...by.values()];
}

function renderCases() {
  const cols = [
    { key: 'case', label: 'benchmark', cls: 'l', val: (r) => r.case },
    { key: 'category', label: '類別', cls: 'l', val: (r) => r.category },
    { key: 'nthu', label: 'NTHU', val: (r) => r.nthu },
    ...shownExps().map((e) => ({ key: e.id, label: e.label.replace(/（.*）/, ''), color: e.color,
                                 val: (r) => r[e.id]?.score_evolved })),
  ];
  const f = S.filter.toLowerCase();
  let rows = caseRows().filter((r) => !f || r.case.toLowerCase().includes(f) || (r.category || '').toLowerCase().includes(f));
  const col = cols.find((c) => c.key === S.sortKey) || cols[0];
  rows.sort((a, b) => {
    const x = col.val(a), y = col.val(b);
    if (x === undefined || x === null) return 1;
    if (y === undefined || y === null) return -1;
    return (x < y ? -1 : x > y ? 1 : 0) * S.sortDir;
  });
  const arrow = (k) => k === S.sortKey ? (S.sortDir > 0 ? ' ▲' : ' ▼') : '';
  const head = '<thead><tr>' + cols.map((c) =>
    `<th class="${c.cls || ''}" data-key="${c.key}">${c.color ? `<span class="sw" style="background:${c.color}"></span>` : ''}${esc(c.label)}${arrow(c.key)}</th>`).join('') + '</tr></thead>';
  const body = rows.map((r) => `<tr data-case="${r.case}" class="${r.case === S.sel ? 'sel' : ''}">` + cols.map((c) => {
    if (c.key === 'case' || c.key === 'category') return `<td class="l">${esc(c.val(r))}</td>`;
    if (c.key === 'nthu') return `<td class="muted">${fmt(r.nthu)}</td>`;
    const x = r[c.key];
    if (!x) return '<td class="muted">—</td>';
    const beyond = (x.score_evolved_raw ?? 0) > (x.score_evolved ?? 0) + 1e-9;
    return `<td class="${beyond ? 'beyond' : ''}" title="${beyond ? '有 level 超過 VBS，不設上限 ' + fmt(x.score_evolved_raw) : ''}">${fmt(x.score_evolved)}${beyond ? '↑' : ''}</td>`;
  }).join('') + '</tr>').join('');
  $('cases').innerHTML = head + '<tbody>' + body + '</tbody>';
}

$('cases').addEventListener('click', (ev) => {
  const th = ev.target.closest('th');
  if (th) {
    const k = th.dataset.key;
    S.sortDir = (S.sortKey === k) ? -S.sortDir : (k === 'case' || k === 'category' ? 1 : -1);
    S.sortKey = k;
    renderCases();
    return;
  }
  const tr = ev.target.closest('tr[data-case]');
  if (tr) select(tr.dataset.case);
});
$('filter').addEventListener('input', (ev) => { S.filter = ev.target.value; renderCases(); });
$('prev').addEventListener('click', () => step(-1));
$('next').addEventListener('click', () => step(1));
$('show-pool').addEventListener('change', (ev) => { S.showPool = ev.target.checked; renderDetail(); });
$('log-y').addEventListener('change', (ev) => { S.logY = ev.target.checked; renderDetail(); });
$('case-select').addEventListener('change', (ev) => select(ev.target.value));
document.querySelectorAll('input[name=cstage]').forEach((el) =>
  el.addEventListener('change', (ev) => { S.cstage = ev.target.value; renderContrib(S.sel); }));

function select(c) { location.hash = `case=${c}`; }
function step(d) {
  const list = caseList(), i = list.indexOf(S.sel);
  select(list[(i + d + list.length) % list.length]);
}

// ---------- detail ----------
function renderDetail() {
  const c = S.sel;
  if (!c) return;
  const rs = S.cases.filter((r) => r.case === c);
  $('d-title').textContent = c;
  $('case-select').value = c;
  $('d-sub').textContent = `類別：${rs[0]?.category ?? '—'}　·　NTHU/CUHK 正式分數 ${fmt(rs[0]?.score_nthu_official)}`;
  const head = '<thead><tr><th>實驗</th><th>初始池</th><th>演化後</th><th>不設上限</th><th>代數</th><th>分鐘</th><th>狀態</th><th>前緣點數</th></tr></thead>';
  const body = shownExps().map((e) => {
    const r = rs.find((x) => x.exp === e.id);
    if (!r) return `<tr class="muted"><td><span class="sw" style="background:${e.color}"></span>${esc(e.label)}</td><td colspan="7">沒有這個 benchmark</td></tr>`;
    return `<tr><td><span class="sw" style="background:${e.color}"></span>${esc(e.label)}</td><td>${fmt(r.score_pool)}</td><td><b>${fmt(r.score_evolved)}</b></td>
      <td>${fmt(r.score_evolved_raw)}</td><td>${r.generations ?? '—'}</td><td>${fmt(r.minutes, 1)}</td><td>${STATUS[r.status] ?? r.status ?? '—'}</td><td>${r.front_evolved ?? '—'}</td></tr>`;
  }).join('');
  $('d-scores').innerHTML = head + '<tbody>' + body + '</tbody>';
  renderPareto(c);
  renderHistory(c);
  renderContrib(c);
  renderOps(c);
  renderPoints(c);
}

const MCOLOR = { 'Truth table': '#009E73', 'AI RTL': '#E69F00', 'Classic RTL': '#999999',
                 'RTLREX RTL': '#CC79A7', 'Global resynth': '#56B4E9' };
const mcolor = (m) => MCOLOR[m] || '#bbbbbb';

function renderContrib(c) {
  const methods = new Set();
  const rows = shownExps().map((e) => {
    const rs = S.contrib.filter((r) => r.case === c && r.exp === e.id && r.stage === S.cstage);
    const total = rs[0]?.front ?? 0;
    rs.forEach((r) => { if (r.points > 0) methods.add(r.method); });
    const segs = rs.filter((r) => r.points > 0).sort((a, b) => b.points - a.points).map((r) => {
      const pct = total ? 100 * r.points / total : 0;
      return `<span style="width:${pct}%;background:${mcolor(r.method)}" data-tip="${esc(`<b>${e.label}</b><br>${r.method}：${fmt(r.points, 1)} / ${total} 點（${fmt(pct, 0)}%）<br>這類種子 ${r.seeds} 個`)}"></span>`;
    }).join('');
    return `<div class="crow"><span><span class="sw" style="background:${e.color}"></span>${esc(e.label.replace(/（.*）/, ''))}</span>`
      + `<div class="bar">${segs}</div><span class="n">${total ? total + ' 點' : '—'}</span></div>`;
  });
  $('contrib').innerHTML = rows.join('');
  $('contrib-legend').innerHTML = [...methods].sort().map((m) =>
    `<span><span class="sw" style="background:${mcolor(m)}"></span>${esc(m)}</span>`).join('');
}

function renderOps(c) {
  const ex = shownExps();
  const rs = S.ops.filter((r) => r.case === c && S.shown.has(r.exp));
  if (!rs.length) { $('ops').innerHTML = '<tbody><tr><td class="muted">沒有資料</td></tr></tbody>'; return; }
  const by = new Map();
  for (const r of rs) {
    if (!by.has(r.op)) by.set(r.op, { op: r.op, total: 0 });
    const o = by.get(r.op); o[r.exp] = r; o.total += r.pulls;
  }
  const ops = [...by.values()].sort((a, b) => b.total - a.total);
  const best = {};
  for (const e of ex) best[e.id] = Math.max(...ops.map((o) => o[e.id]?.mean_reward ?? -1));
  const head = '<thead><tr><th>指令</th>' + ex.map((e) => `<th><span class="sw" style="background:${e.color}"></span>${esc(e.label.replace(/（.*）/, ''))}</th>`).join('') + '</tr></thead>';
  const body = ops.map((o) => `<tr><td>${esc(o.op)}</td>` + ex.map((e) => {
    const r = o[e.id];
    if (!r) return '<td class="muted">—</td>';
    const top = r.mean_reward === best[e.id];
    return `<td class="${top ? 'beyond' : ''}">${r.pulls}（${fmt(r.mean_reward, 3)}）</td>`;
  }).join('') + '</tr>').join('');
  $('ops').innerHTML = head + '<tbody>' + body + '</tbody>';
}

function pareto(pts) {
  const f = [];
  for (const p of [...pts].sort((a, b) => a.level - b.level || a.ands - b.ands)) {
    if (!f.length || p.ands < f[f.length - 1].ands) f.push(p);
  }
  return f;
}

function niceTicks(lo, hi, n) {
  const span = hi - lo || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  const stepv = [1, 2, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || 10 * mag;
  const out = [];
  for (let v = Math.ceil(lo / stepv) * stepv; v <= hi + 1e-9; v += stepv) out.push(+v.toFixed(10));
  return out;
}
function logTicks(lo, hi) {
  const out = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    for (const m of [1, 2, 5]) { const v = m * 10 ** e; if (v >= lo && v <= hi) out.push(v); }
  }
  return out.length >= 2 ? out : niceTicks(lo, hi, 5);
}

// Generic SVG frame: returns {svg parts, x(), y()}.
function frame(W, H, xd, yd, logY, xLabel, yLabel) {
  const m = { l: 56, r: 14, t: 10, b: 36 };
  const x = (v) => m.l + (v - xd[0]) / (xd[1] - xd[0] || 1) * (W - m.l - m.r);
  const ly = (v) => Math.log10(Math.max(v, 1e-9));
  const y = logY
    ? (v) => H - m.b - (ly(v) - ly(yd[0])) / (ly(yd[1]) - ly(yd[0]) || 1) * (H - m.t - m.b)
    : (v) => H - m.b - (v - yd[0]) / (yd[1] - yd[0] || 1) * (H - m.t - m.b);
  const xt = niceTicks(xd[0], xd[1], 10).filter((v) => Number.isInteger(v));
  const yt = logY ? logTicks(yd[0], yd[1]) : niceTicks(yd[0], yd[1], 6);
  let g = '<g class="grid">';
  for (const v of yt) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`;
  g += '</g><g class="axis">';
  g += `<line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}"/>`;
  for (const v of xt) g += `<text x="${x(v)}" y="${H - m.b + 15}" text-anchor="middle">${v}</text>`;
  for (const v of yt) g += `<text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${v >= 1000 ? v.toLocaleString() : v}</text>`;
  g += `<text x="${(W + m.l) / 2}" y="${H - 4}" text-anchor="middle">${xLabel}</text>`;
  g += `<text transform="translate(12 ${(H - m.b) / 2}) rotate(-90)" text-anchor="middle">${yLabel}</text></g>`;
  return { g, x, y, m };
}

function stepPath(front, x, y, xEnd) {
  if (!front.length) return '';
  let d = `M${x(front[0].level)},${y(front[0].ands)}`;
  for (let i = 1; i < front.length; i++) d += `H${x(front[i].level)}V${y(front[i].ands)}`;
  return d + `H${xEnd}`;
}

function renderPareto(c) {
  const all = S.fronts.filter((r) => r.case === c);
  const groups = [];
  for (const [name, st] of Object.entries(REF)) {
    groups.push({ label: st.label, color: st.color, width: name === 'Official VBS' ? 2.2 : 1.6,
                  dash: name === 'Official VBS' ? '' : '5 3', pts: pareto(all.filter((r) => r.exp === 'ref' && r.series === name)) });
  }
  for (const e of shownExps()) {
    if (S.showPool) groups.push({ label: `${e.label} 初始池`, color: e.color, width: 1.2, dash: '2 3', pool: true,
                                  pts: pareto(all.filter((r) => r.exp === e.id && r.series === 'Pool')) });
    groups.push({ label: e.label, color: e.color, width: 1.8, dash: '', dots: true,
                  pts: pareto(all.filter((r) => r.exp === e.id && r.series === 'Evolution')) });
  }
  const pts = groups.flatMap((g) => g.pts);
  if (!pts.length) { $('pareto').innerHTML = '<p class="sub">沒有資料</p>'; return; }
  const lv = pts.map((p) => p.level), an = pts.map((p) => p.ands);
  const xd = [Math.max(0, Math.min(...lv) - 1), Math.max(...lv) + 1];
  const yd = S.logY ? [Math.min(...an) * 0.85, Math.max(...an) * 1.15]
                    : [0, Math.max(...an) * 1.05];
  const W = 900, H = 420;
  const F = frame(W, H, xd, yd, S.logY, 'level', 'AND 數');
  let body = '';
  for (const g of groups) {
    if (!g.pts.length) continue;
    body += `<path d="${stepPath(g.pts, F.x, F.y, W - F.m.r)}" fill="none" stroke="${g.color}" stroke-width="${g.width}" stroke-dasharray="${g.dash}" opacity="${g.pool ? 0.75 : 1}"/>`;
  }
  for (const g of groups) {
    if (!g.pts.length || g.pool) continue;
    const r = g.dots ? 3.4 : 2.6;
    for (const p of g.pts) {
      const tip = `<b>${esc(g.label)}</b><br>level ${p.level}，AND ${p.ands.toLocaleString()}`
        + (p.method ? `<br>種子：${esc(p.method)}` : '') + (p.last_ops ? `<br>最後的指令：${esc(p.last_ops)}` : '');
      body += `<circle cx="${F.x(p.level)}" cy="${F.y(p.ands)}" r="${r}" fill="${g.color}" style="stroke:var(--panel)" stroke-width="1" data-tip="${esc(tip)}"/>`;
    }
  }
  $('pareto').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${c} Pareto 前緣">${F.g}${body}</svg>`;
  $('pareto-legend').innerHTML = groups.filter((g) => g.pts.length && !g.pool).map((g) =>
    `<span><span class="sw line" style="background:${g.color}"></span>${esc(g.label)}</span>`).join('')
    + (S.showPool ? '<span>虛線＝同色實驗的初始池</span>' : '');
}

function renderHistory(c) {
  const series = shownExps().map((e) => ({ e, pts: S.history[e.id]?.[c] || [] })).filter((s) => s.pts.length);
  if (!series.length) { $('history').innerHTML = '<p class="sub">沒有資料</p>'; return; }
  const gs = series.flatMap((s) => s.pts.map((p) => p[0])), vs = series.flatMap((s) => s.pts.map((p) => p[1]));
  const nthu = S.cases.find((r) => r.case === c)?.score_nthu_official;
  if (nthu !== undefined) vs.push(nthu);
  const W = 900, H = 300;
  const yd = [Math.max(0, Math.floor(Math.min(...vs) - 3)), Math.min(100, Math.ceil(Math.max(...vs) + 3))];
  const F = frame(W, H, [Math.min(...gs), Math.max(...gs)], yd, false, '代數', '分數');
  let body = '';
  if (nthu !== undefined) {
    body += `<line x1="${F.m.l}" x2="${W - F.m.r}" y1="${F.y(nthu)}" y2="${F.y(nthu)}" stroke="#7f7f7f" stroke-dasharray="5 3"/>`
          + `<text x="${W - F.m.r}" y="${F.y(nthu) - 4}" text-anchor="end">NTHU/CUHK ${fmt(nthu)}</text>`;
  }
  for (const s of series) {
    let d = '';
    s.pts.forEach((p, i) => { d += i ? `H${F.x(p[0])}V${F.y(p[1])}` : `M${F.x(p[0])},${F.y(p[1])}`; });
    body += `<path d="${d}" fill="none" stroke="${s.e.color}" stroke-width="1.8"/>`;
    const last = s.pts[s.pts.length - 1];
    body += `<circle cx="${F.x(last[0])}" cy="${F.y(last[1])}" r="3.4" fill="${s.e.color}" data-tip="${esc(`<b>${s.e.label}</b><br>第 ${last[0]} 代：${fmt(last[1])}`)}"/>`;
  }
  $('history').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${c} 分數隨代數變化">${F.g}${body}</svg>`;
}

function renderPoints(c) {
  const rows = shownExps().flatMap((e) => pareto(S.fronts.filter((r) => r.case === c && r.exp === e.id && r.series === 'Evolution')).map((p) => ({ e, p })));
  const head = '<thead><tr><th>實驗</th><th>level</th><th>AND 數</th><th class="l">種子</th><th class="l">最後的指令（新→舊）</th></tr></thead>';
  $('d-points').innerHTML = head + '<tbody>' + rows.map(({ e, p }) =>
    `<tr><td><span class="sw" style="background:${e.color}"></span>${esc(e.label)}</td><td>${p.level}</td><td>${p.ands.toLocaleString()}</td><td class="l">${esc(p.method ?? '')}</td><td class="l">${esc(p.last_ops ?? '')}</td></tr>`).join('') + '</tbody>';
}

// ---------- tooltip ----------
document.addEventListener('mousemove', (ev) => {
  const t = ev.target.closest?.('[data-tip]'), tip = $('tip');
  if (!t) { tip.hidden = true; return; }
  tip.innerHTML = t.dataset.tip;
  tip.hidden = false;
  const x = Math.min(ev.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
  tip.style.left = `${x}px`;
  tip.style.top = `${ev.clientY + 14}px`;
});

load().catch((e) => { $('updated').textContent = `載入失敗：${e.message}`; });
