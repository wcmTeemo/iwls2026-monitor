// Stage 3 overview and case analysis. The index references immutable JSON objects.
'use strict';

(() => {
  const ui = {
    index: null, catalog: {}, loaded: new Map(), pending: null,
    case: null, run: null, data: null, baseline: 'base',
    search: '', filter: 'all', sort: 'case', dir: 1,
    detail: null, point: '', overlays: new Set(), hidden: new Set(),
    round: null,
    log: store.get('step3-log', true), generation: 0, detailGeneration: 0, traceGeneration: 0,
  };
  const root = 'data/cross_aig/';
  const compactV6 = new Set(['v6-e', 'v6-t3', 'v6-r11-e']);
  const supplementaryV6 = (e) => e.version === 'v6' && !compactV6.has(e.id);
  const statuses = {
    frozen: '已凍結', partial: '階段快照', running: '進行中', failed: '失敗',
    verified: '已驗證', budget: '達時間上限・已驗證', pending: '等待已驗證結果', outside: '未納入此實驗',
  };
  const statusLabel = (run) => ({ pending: '待評估報告', subset: '局部研究' }[run.coverage] ||
    statuses[run.status] || run.status);
  const color = ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#848291', '#5478b2', '#997400'];
  const structureLabels = {
    base_union: 'Base 可達 AND', retained_union: '保留的 base cone 聯集', donor_union: '所選 donor cone 聯集',
    final_union: 'Offspring 實際可達 AND', removed: '移除 AND', added: '新增 AND',
    preserved: 'Base 與 offspring 共有 AND', retained_donor_shared: '保留 cone 與 donor 共享 AND',
    cross_parent_union_shared: '跨 parent 結構共享 AND',
  };
  const finite = Number.isFinite;
  const meanOf = (rows, key) => mean(rows.map((r) => r[key]).filter(finite));
  const count = (n) => finite(n) ? n.toLocaleString('en-US') : '—';
  const pct = (n) => finite(n) ? `${fmt(n * 100, 2)}%` : '—';
  const delta = (n, d = 4) => sgn(n, d);
  // Same text as delta(), coloured by sign (green = better, orange = worse). Used outside the tables.
  const tone = (n, d = 4) => finite(n) && n !== 0 ? `<span class="${n > 0 ? 'pos-t' : 'neg-t'}">${sgn(n, d)}</span>` : delta(n, d);
  const duration = (n) => finite(n) ? n >= 3600 ? `${fmt(n / 3600, 2)} 小時` : `${fmt(n, 2)} 秒` : '—';
  const cell = (text, cls = '') => `<td${cls ? ` class="${cls}"` : ''}>${text}</td>`;
  const table = (headers, rows) => `<thead><tr>${headers.map((h) =>
    `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) =>
    `<tr>${r.map((v) => cell(v)).join('')}</tr>`).join('')}</tbody>`;
  const message = (text) => `<p class="sub">${esc(text)}</p>`;
  const category = (c) => ui.catalog[c]?.category || CATS.of.get(c) || '';
  const visible = () => document.body.dataset.step === 'step3';

  function params() { return new URLSearchParams(location.hash.slice(1)); }

  function url(c, experiment = ui.run?.id, baseline = ui.baseline) {
    const p = new URLSearchParams({ step: 'step3' });
    if (c) p.set('case', c);
    if (experiment) p.set('exp', experiment);
    if (baseline && baseline !== 'base') p.set('base', baseline);
    return '#' + p;
  }

  async function fetchJSON(path) {
    const res = await fetch(path, { cache: 'no-store' });
    if (!res.ok) throw new Error('資料檔暫時無法讀取');
    return res.json();
  }

  function cached(file) {
    if (!/^(summaries|frontiers|traces|references|matrices|leaderboards|scores)\/[a-f0-9]{24}\.json$/.test(file)) {
      return Promise.reject(new Error('資料索引格式有誤'));
    }
    if (!ui.loaded.has(file)) ui.loaded.set(file, fetchJSON(root + file).catch((err) => {
      ui.loaded.delete(file);
      throw err;
    }));
    return ui.loaded.get(file);
  }

  function preferred(index) {
    const id = params().get('exp') || store.get('step3-experiment', null);
    return index.experiments.find((r) => r.id === id) ||
      index.experiments.find((r) => r.id === index.default) || index.experiments[0];
  }

  function validateIndex(next, catalog) {
    if (next.schema !== 1 || !Array.isArray(next.experiments) || !Array.isArray(next.versions) ||
        Object.keys(catalog).length !== next.reference_cases) throw new Error('資料索引格式有誤');
    for (const e of next.experiments) {
      if (!e.rollups || !e.baselines?.base || !Array.isArray(e.evaluated_cases)) {
        throw new Error('實驗索引格式有誤');
      }
    }
  }

  function summary(run) {
    return cached(run.summary).then((data) => {
      if (!Array.isArray(data.rows) || !Array.isArray(data.planned_cases) ||
          !Array.isArray(data.evidence) || !data.details) throw new Error('實驗摘要格式有誤');
      return data;
    });
  }

  async function refresh(manual = false) {
    if (ui.pending) return ui.pending;
    ui.pending = (async () => {
      const status = $('step3-refresh-status');
      $('step3-refresh').disabled = true;
      try {
        const response = await fetch(root + 'index.json', { cache: 'no-store' });
        if (!response.ok) throw new Error('找不到第三步的資料索引');
        const stamp = await response.text();
        if (stamp !== ui.stamp) {
          const next = JSON.parse(stamp);
          const catalog = await cached(next.catalog);
          validateIndex(next, catalog);
          const run = preferred(next);
          if (run) await summary(run);
          const scoring = next.scoring ? await cached(next.scoring) : null;
          Object.assign(ui, { index: next, catalog, stamp, scoring, leaderboard: null });
          CATS.add(Object.entries(catalog).map(([c, data]) => ({ case: c, category: data.category })));
        }
        if (ui.index.leaderboard && !ui.leaderboard) {
          ui.leaderboard = await cached(ui.index.leaderboard).catch(() => null);
        }
        status.hidden = !manual;
        status.textContent = manual ? '已重新檢查 Dashboard 快照。' : '';
        if (visible()) renderFocusBar('step3');
        if (visible()) await activate();
      } catch {
        if (ui.index) {
          status.textContent = '新快照暫時無法載入，正在顯示上一份有效資料。';
          status.hidden = false;
        } else {
          $('step3-meta').textContent = '第三步資料目前無法讀取。';
          status.textContent = '執行 exporter 後可重新載入快照。';
          status.hidden = false;
          $('step3-selectors').hidden = false;
        }
      } finally {
        $('step3-refresh').disabled = false;
        ui.pending = null;
      }
    })();
    return ui.pending;
  }

  function routeView(c) {
    const next = /^ex[0-9]{3}$/.test(c) ? c : null;
    if (ui.case !== next) {
      ui.case = next;
      ui.detail = null;
      ui.point = '';
      ui.detailGeneration++;
    }
    if (ui.index) activate();
    else refresh();
  }

  async function activate() {
    const generation = ++ui.generation;
    const target = preferred(ui.index);
    if (!target) {
      $('step3-meta').textContent = '目前沒有可用的第三步實驗快照。';
      $('step3-selectors').hidden = false;
      renderVersions();
      return;
    }
    const requested = params().get('base') || store.get(`step3-baseline:${target.id}`, 'base');
    const baseline = Object.hasOwn(target.baselines, requested) ? requested : 'base';
    if (ui.run !== target || ui.baseline !== baseline) {
      ui.point = '';
      ui.hidden.clear();
      ui.detail = null;
      ui.detailGeneration++;
    }
    $('step3-selectors').hidden = false;
    const option = (e) => `<option value="${esc(e.id)}" ${target.id === e.id ? 'selected' : ''}>${esc(e.label)}</option>`;
    const additional = ui.index.experiments.filter(supplementaryV6);
    $('step3-experiment').innerHTML = ui.index.experiments.filter((e) => !supplementaryV6(e)).map(option).join('') +
      (additional.length ? `<optgroup label="V6 延伸研究">${additional.map(option).join('')}</optgroup>` : '');
    $('step3-baseline').innerHTML = Object.entries(target.baselines).map(([id, label]) =>
      `<option value="${esc(id)}" ${baseline === id ? 'selected' : ''}>${esc(label)}</option>`).join('');
    try {
      const data = await summary(target);
      if (generation !== ui.generation || !visible()) return;
      if (ui.run?.id !== target.id) ui.round = null;
      ui.run = target;
      ui.baseline = baseline;
      ui.data = data;
      renderFocusBar('step3');
      render();
    } catch {
      if (generation !== ui.generation || !visible()) return;
      $('step3-refresh-status').textContent = '所選實驗的摘要暫時無法載入。';
      $('step3-refresh-status').hidden = false;
      if (ui.run) $('step3-experiment').value = ui.run.id;
    }
  }

  function render() {
    for (const id of ['versions', 'benchmarks', 'contribution', 'research']) $(`step3-${id}`).hidden = !!ui.case;
    $('step3-detail').hidden = !ui.case;
    const rows = evaluatedRows();
    renderKpis(rows);
    renderLeaderboard();
    const updatedVbs = $('step3-updated-vbs');
    updatedVbs.hidden = !!ui.case || !window.VbsLeaderboard;
    if (!updatedVbs.hidden) {
      window.VbsLeaderboard.mount(updatedVbs).then(() => {
        if (visible() && !ui.case && params().get('view') === 'updated-vbs' &&
            ui.updatedVbsLocation !== location.hash) {
          ui.updatedVbsLocation = location.hash;
          updatedVbs.scrollIntoView({ block: 'start' });
        }
      });
    }
    if (params().get('view') !== 'updated-vbs') ui.updatedVbsLocation = null;
    renderRounds();
    if (ui.case) {
      loadDetail();
    } else {
      renderVersions();
      renderBenchmarks();
      renderEvidence();
      renderInsights(rows);
    }
  }

  function evaluatedRows() {
    return ui.data.rows.filter((r) => (ui.case ? r.case === ui.case : CATS.ok(r.case)) && r.comparisons[ui.baseline])
      .map((r) => ({ case: r.case, runtime: r.runtime, stats: r.stats, ...r.comparisons[ui.baseline] }));
  }

  const scoreMode = () => $('step3-score-mode').value;
  const scoreLabel = () => scoreMode() === 'b' ? '擴充 VBS' : '固定官方 VBS';

  function renderLeaderboard() {
    const rows = ui.leaderboard?.map((row) => ({
      ...row, score: scoreMode() === 'a' ? row.score_a : row.score,
    })).sort((a, b) => b.score - a.score);
    const section = $('step3-leaderboard');
    section.hidden = !!ui.case || !Array.isArray(rows) || rows.length < 6;
    if (section.hidden) return;
    $('step3-leaderboard-table').innerHTML = `<thead><tr>
      <th scope="col">對照排名</th><th scope="col" class="leaderboard-team">隊伍</th>
      <th scope="col">${scoreLabel()} 分數</th></tr></thead><tbody>${rows.map((row, i) => {
        const label = esc(row.label);
        const title = ui.index.experiments.some((e) => e.id === row.id)
          ? `<a href="${esc(url(null, row.id, 'base'))}">${label}</a>` : label;
        const team = row.project ? `${title} <span class="leaderboard-project-tag">本專案</span>` : label;
        return `<tr${row.project ? ' class="leaderboard-project"' : ''}><td>${i + 1}</td>
          <td class="leaderboard-team">${team}</td><td>${fmt(row.score, 4)}</td></tr>`;
      }).join('')}</tbody>`;
  }

  function freshness(stamp) {
    const t = new Date(stamp);
    if (!finite(t.getTime())) return '時間未提供';
    const elapsed = Math.max(0, Math.floor((Date.now() - t.getTime()) / 60000));
    const age = elapsed < 1 ? '未滿 1 分鐘' : elapsed < 60 ? `${elapsed} 分鐘前` :
      elapsed < 1440 ? `${Math.floor(elapsed / 60)} 小時前` : `${Math.floor(elapsed / 1440)} 天前`;
    return t.toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }) + ` 台北時間（${age}）`;
  }

  function renderKpis(rows) {
    const { run, data, baseline } = ui;
    const mode = scoreMode() === 'b' ? 1 : 0;
    const scores = rows.map(({case: id}) => ui.scoring?.[run.id]?.[id]);
    const n = rows.length;
    const available = scores.every((s) => finite(s?.[baseline]?.[mode]) && finite(s?.final?.[mode]));
    const base = n && available ? mean(scores.map((s) => s[baseline][mode])) : null;
    const final = n && available ? mean(scores.map((s) => s.final[mode])) : null;
    const gain = finite(base) && finite(final) ? final - base : null, relative = base > 0 ? gain / base : null;
    const improved = rows.filter((r) => r.new_points > 0).length;
    const timing = rows.reduce((sum, r) => sum + (r.timing_points || 0), 0);
    const timed = rows.filter((r) => finite(r.runtime));
    const runtime = timed.length ? timed.reduce((total, r) => total + r.runtime, 0) : null;
    const planned = data.planned_cases.filter((c) => ui.case ? c === ui.case : CATS.ok(c)).length;
    $('step3-meta').textContent = [
      run.input, `比較基準 ${run.baselines[baseline]}`,
      `${statusLabel(run)} · ${run.evaluated}/${run.planned} 題有驗證結果 · 全賽 ${run.evaluated}/${ui.index.reference_cases}`,
      freshness(run.updated),
    ].join('　·　');
    const scope = ui.case || `目前範圍 ${n}/${planned} 題`;
    const tiles = [
      ['Baseline Score', fmt(base, 4), scoreLabel()],
      ['Final Score', fmt(final, 4), scoreLabel()],
      ['絕對分數增益', delta(gain), 'Final − Baseline', gain > 0 ? 'pos' : gain < 0 ? 'neg' : ''],
      ['相對分數增益', pct(relative), '絕對增益 ÷ Baseline', relative > 0 ? 'pos' : relative < 0 ? 'neg' : ''],
      ['改善／已評估題數', n ? `${improved} / ${n}` : '—', '以新增非支配點判定'],
      ['新增非支配點', n ? count(rows.reduce((sum, r) => sum + r.new_points, 0)) : '—',
        n ? `其中 ${timing} 個為新增時序覆蓋` : ''],
      ['同 Level 面積縮減', pct(meanOf(rows, 'same_level')), '逐題最佳值的平均'],
      ['最小 Level 改善', fmt(meanOf(rows, 'level_gain'), 2), '逐題減少的 Level'],
      ['最小面積改善', pct(mean(rows.map((r) => r.base_area > 0 ? r.area_gain / r.base_area : NaN).filter(finite))),
        '逐題最小 AND 數縮減比例'],
      ['Runtime', duration(runtime), timed.length ? `累計 ${timed.length}/${n} 題的量測時間` : ''],
    ];
    $('step3-kpis').innerHTML = tiles.map(([name, value, sub, cls = '']) =>
      `<div class="kpi ${cls}"><div class="k">${name}</div><div class="v">${value}</div><div class="s">${sub}</div></div>`).join('');
    const readiness = run.coverage === 'snapshot' ? 'Coverage 代表該快照已有結果的題數，搜尋是否完成依實驗階段標示。' : '';
    const scoring = '此處的分數卡採所選模式，單點無上限。下方歷史實驗與逐輪紀錄沿用各快照原評分。';
    $('step3-kpi-note').textContent = `${scope}。分數與改善量以題目等權平均。同 Level 指相同 Level 上限下的可達最小 AND 數。 ${scoring} ${readiness}`;
  }

  function headline(run) {
    const buckets = Object.entries(run.rollups).filter(([key]) => CATS.sel === null || CATS.sel.has(key)).map(([, row]) => row);
    const total = (key) => buckets.reduce((sum, r) => sum + r[key], 0);
    const n = total('n');
    return { n, base: n ? total('base') / n : null, final: n ? total('final') / n : null,
      runtime: total('timed') ? total('runtime') : null, timed: total('timed') };
  }

  function renderVersions() {
    $('step3-versions').hidden = !!ui.case;
    const versions = new Map(ui.index.versions.map((v) => [v.id, v]));
    const row = (e) => {
      const a = headline(e);
      return [
        `<a href="${esc(url(null, e.id, 'base'))}" ${e.id === ui.run?.id ? 'aria-current="true"' : ''}>${esc(e.label)}</a>`,
        esc(e.input), esc(e.baselines.base), `${a.n} / ${ui.index.reference_cases} · 計畫 ${e.planned}`,
        fmt(a.base, 4), fmt(a.final, 4), delta(a.n ? a.final - a.base : null),
        `${duration(a.runtime)}${a.timed && a.timed < a.n ? `（${a.timed}/${a.n} 題）` : ''}`,
        esc(statusLabel(e)),
      ];
    };
    const headers = [
      '實驗', 'Input Pool', 'Baseline', 'Benchmark Coverage', 'Baseline Score', 'Final Score',
      'Δ Score', 'Runtime', '狀態',
    ];
    $('step3-version-table').innerHTML = table(headers, ui.index.experiments.filter((e) => !supplementaryV6(e)).map(row));
    const more = ui.index.experiments.filter(supplementaryV6);
    $('step3-v6-more').hidden = !more.length;
    $('step3-v6-more-label').textContent = `V6 延伸研究與對照（${more.length} 組）`;
    $('step3-v6-table').innerHTML = table(headers, more.map(row));
    $('step3-algorithms').innerHTML = [...versions.values()].map((v) => {
      const note = v.id === ui.run?.version ? `<p class="sub">${esc(ui.run.detail)}</p>` : '';
      return `<details ${v.id === ui.run?.version ? 'open' : ''}><summary>${esc(v.name)}</summary>
        <p>${esc(v.description)}</p>${note}</details>`;
    }).join('');
  }

  const roundBaseline = () => ({
    'r20-production': 'B2', 'r24-production': 'B4', 'near-front-production': 'B2', 'r25-production': 'B2', 'r6-28-production': 'B2',
  })[ui.run?.id] ?? 'P_start';
  const roundLabel = (n) => n ? `第 ${n} 輪` : roundBaseline();
  const roundOptions = (rounds) => rounds.map(({ round }) =>
    `<option value="${round}">${roundLabel(round)}</option>`).join('');

  function drawRoundChart() {
    const graph = $('step3-round-chart');
    const rounds = ui.data?.rounds;
    if ($('step3-rounds').hidden || !rounds?.length || !graph.clientWidth) return;
    const width = graph.clientWidth, height = 174;
    const left = 53, right = width - 18, top = 28, bottom = 143;
    const base = rounds[0].score;
    const end = rounds.at(-1).round;
    const maxGain = Math.max(rounds.at(-1).score - base, .01);
    const x = (round) => left + (right - left) * round / Math.max(1, end);
    const y = (gain) => bottom - (bottom - top) * gain / maxGain;
    const ticks = Array.from({length: 4}, (_, i) => maxGain * i / 3);
    const stride = width < 500 ? 5 : 2;
    const points = rounds.map(({round, score}) => `${x(round)},${y(score - base)}`).join(' ');
    graph.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="各輪相對 ${roundBaseline()} 的累計 Fixed VBS 增益">
      <text x="${left}" y="13">累計分數增益</text>
      ${ticks.map((tick) => `<line class="round-grid" x1="${left}" x2="${right}" y1="${y(tick)}" y2="${y(tick)}"/>
        <text text-anchor="end" x="${left - 7}" y="${y(tick) + 4}">${fmt(tick, 3)}</text>`).join('')}
      <polyline class="round-score" points="${points}"/>
      ${rounds.map(({round, score}) => {
        const selected = ui.round === round;
        return `<circle class="round-dot${selected ? ' round-selected' : ''}" data-round="${round}" cx="${x(round)}"
          cy="${y(score - base)}" r="${selected ? 5 : 3.5}"><title>${roundLabel(round)} · ${fmt(score, 4)}</title></circle>
          ${round % stride === 0 || round === end ? `<text x="${x(round)}" y="${bottom + 19}" text-anchor="middle">${round}</text>` : ''}`;
      }).join('')}
    </svg>`;
  }

  function renderRounds() {
    const rounds = ui.data?.rounds;
    $('step3-rounds').hidden = !!ui.case || !rounds?.length;
    if ($('step3-rounds').hidden) return;
    const input = $('step3-round');
    input.innerHTML = roundOptions(rounds);
    const wave = rounds[ui.round ?? rounds.at(-1).round] || rounds.at(-1);
    ui.round = wave.round;
    input.value = String(wave.round);
    drawRoundChart();
    const added = wave.entries.reduce((total, entry) => total + entry.added, 0);
    $('step3-round-note').innerHTML = `<strong>${roundLabel(wave.round)} · ${fmt(wave.score, 4)} 分</strong> · ` +
      `累計 ${tone(wave.score - rounds[0].score)}` + (wave.round ?
        ` · 本輪 ${tone(wave.gain)} · ${wave.entries.length} 題完成 · ${added} 個新前緣點 · worker ${duration(wave.seconds)}` : '');
    $('step3-round-cases').hidden = !wave.entries.length;
    const rows = [...wave.entries].sort((a, b) => b.gain - a.gain || a.case.localeCompare(b.case));
    $('step3-round-table').innerHTML = table(['Benchmark', 'Fixed VBS', '本輪增益', '前緣點', '本輪新點', 'Worker 時間'],
      rows.map((entry) => [
        `<a href="${esc(url(entry.case))}&amp;round=${wave.round}">${esc(entry.case)}</a>`,
        fmt(entry.score, 4), delta(entry.gain), count(entry.points), count(entry.added), duration(entry.seconds),
      ]));
  }

  function caseRound() {
    const value = params().get('round');
    return value !== null && /^\d+$/.test(value) ? ui.data?.rounds?.[Number(value)] : null;
  }

  const columns = [
    ['case', 'Benchmark', (r) => `<a href="${esc(url(r.case))}">${esc(r.case)}</a>`],
    ['category', '類別', (r) => esc(r.category)],
    ['base', 'Baseline Score', (r) => fmt(r.base, 4)],
    ['final', 'Final Score', (r) => fmt(r.final, 4)],
    ['gain', 'Δ Score', (r) => delta(r.gain)],
    ['base_level', 'Baseline Min Level', (r) => count(r.base_level)],
    ['final_level', 'Final Min Level', (r) => count(r.final_level)],
    ['level_gain', 'Δ Level 改善', (r) => delta(r.level_gain, 0)],
    ['base_area', 'Baseline Min AND', (r) => count(r.base_area)],
    ['final_area', 'Final Min AND', (r) => count(r.final_area)],
    ['area_gain', 'Δ 最小 AND 改善', (r) => delta(r.area_gain, 0)],
    ['same_level', '同 Level 最佳面積縮減', (r) => pct(r.same_level)],
    ['new_points', '新增前緣點', (r) => count(r.new_points)],
    ['timing_points', '新增時序覆蓋點', (r) => count(r.timing_points)],
    ['runtime', 'Runtime', (r) => duration(r.runtime)],
    ['method', '方法', (r) => esc(r.method || '—')],
    ['status', '狀態', (r) => esc(statuses[r.status] || r.status)],
  ];

  function renderBenchmarks() {
    const lookup = new Map(ui.data.rows.map((r) => [r.case, r]));
    const planned = new Set(ui.data.planned_cases);
    const search = ui.search.trim().toLowerCase();
    const rows = Object.keys(ui.catalog).filter((c) => CATS.ok(c)).map((c) => {
      const row = lookup.get(c);
      return { case: c, category: category(c), method: row?.method, runtime: row?.runtime,
        status: row?.status || (planned.has(c) ? 'pending' : 'outside'), ...row?.comparisons[ui.baseline] };
    }).filter((r) => `${r.case} ${r.category}`.toLowerCase().includes(search));
    const matches = {
      all: () => true, improved: (r) => r.new_points > 0, unchanged: (r) => r.new_points === 0,
      top: (r) => r.gain > 0, pending: (r) => planned.has(r.case) && !finite(r.final),
    };
    let ordered = rows.filter(matches[ui.filter]);
    if (ui.filter === 'top') ordered = ordered.sort((a, b) => b.gain - a.gain || b.new_points - a.new_points).slice(0, 10);
    ordered.sort((a, b) => {
      const x = a[ui.sort], y = b[ui.sort];
      if (x == null || y == null) return (x == null) - (y == null);
      return ui.dir * (typeof x === 'number' ? x - y : x.localeCompare(y)) || a.case.localeCompare(b.case);
    });
    $('step3-result-note').textContent = ordered.length ?
      `顯示 ${ordered.length} 題。點題號開啟 Pareto 前緣與各點比較。` : '沒有符合目前搜尋與篩選的題目。';
    $('step3-results').innerHTML = `<thead><tr>${columns.map(([key, label]) =>
      `<th scope="col" aria-sort="${ui.sort === key ? ui.dir === 1 ? 'ascending' : 'descending' : 'none'}">
        <button type="button" data-sort="${key}">${label}${ui.sort === key ? ui.dir === 1 ? ' ↑' : ' ↓' : ''}</button></th>`
    ).join('')}</tr></thead><tbody>${ordered.map((r) =>
      `<tr>${columns.map(([key, , value]) => cell(value(r), ['case', 'category', 'method', 'status'].includes(key) ? 'l' : '')).join('')}</tr>`
    ).join('')}</tbody>`;
  }

  function renderEvidence() {
    const groups = new Map();
    for (const row of ui.data.evidence.filter((r) => CATS.ok(r.case))) {
      const key = `${row.arm}|${row.budget}|${row.context}|${row.same_pool}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    const output = $('step3-evidence');
    if (!groups.size) {
      output.innerHTML = message('目前範圍沒有可用的配對或階段消融資料。');
      return;
    }
    const compare = [], stages = [];
    for (const rows of groups.values()) {
      const a = rows[0];
      const rate = mean(rows.filter((r) => r.runtime > 0).map((r) => r.gain / r.runtime));
      const timed = meanOf(rows, 'runtime');
      if (a.control) {
        compare.push([esc(a.arm + ' · ' + a.label), count(rows.length), duration(a.budget),
          a.same_pool === true ? '相同' : a.same_pool === false ? '不同' : '—',
          delta(meanOf(rows, 'gain')), pct(meanOf(rows, 'same_level')), duration(timed),
          fmt(rate, 5), delta(meanOf(rows, 'extra')), esc(a.control)]);
      } else {
        stages.push([esc(a.label), count(rows.length), delta(meanOf(rows, 'gain')),
          delta(meanOf(rows, 'step_gain')), pct(meanOf(rows, 'same_level'))]);
      }
    }
    output.innerHTML = (compare.length ? `<h3>同搜尋預算的對照</h3>
      ${message('各列使用該方法與 ABC-only 都有資料的題目。數值為逐題等權平均。Δ 對 ABC 比較各 arm 實測分數。V3／V4 搜尋時間另列前處理，V5 計入前處理分攤，V6 計入輸入載入、索引及驗證。')}
      <div class="table-wrap"><table>${table(['方法', '配對題數', '每題預算', 'Donor pool', 'Δ Score',
        '同 Level 面積縮減', '平均 Runtime', '平均 Gain / 秒', 'Δ 對 ABC', 'ABC 對照'], compare)}</table></div>` : '')
      + (stages.length ? `<h3>同一方法的累積前緣</h3>
        ${message('依序納入 raw crossover、internal graft 和後最佳化候選。逐階差由同一份前緣累積結果計算。')}
        <div class="table-wrap"><table>${table(['階段', '題數', '相對 baseline', '相對上一階段',
          '同 Level 面積縮減'], stages)}</table></div>` : '');
  }

  function renderInsights(rows) {
    const output = $('step3-insights');
    if (!rows.length) {
      output.innerHTML = message('目前範圍沒有已評估的題目。');
      return;
    }
    const sorted = [...rows].sort((a, b) => b.gain - a.gain || b.new_points - a.new_points);
    const stagnant = rows.filter((r) => r.new_points === 0).length;
    const flat = rows.filter((r) => r.new_points > 0 && Math.abs(r.gain) < 1e-8).length;
    const caseLink = (r) => `<a href="${esc(url(r.case))}">${esc(r.case)}</a> ${tone(r.gain)}`;
    const groups = new Map();
    for (const row of sorted) {
      const c = category(row.case);
      if (!groups.has(c)) groups.set(c, []);
      groups.get(c).push(row);
    }
    const magnitude = Math.max(...[...groups.values()].map((rs) => Math.abs(meanOf(rs, 'gain'))), .0001);
    const bars = [...groups].sort((a, b) => meanOf(b[1], 'gain') - meanOf(a[1], 'gain')).map(([name, rs]) => {
      const gain = meanOf(rs, 'gain');
      return `<div class="step3-gain"><span>${esc(name)} <small>(${rs.length})</small></span>
        <span class="bar" aria-hidden="true"><span style="width:${100 * Math.abs(gain) / magnitude}%;background:var(--${gain < 0 ? 'neg' : 'pos'})"></span></span>
        <b>${tone(gain)}</b></div>`;
    }).join('');
    const counters = [];
    for (const [key, [label, mode]] of Object.entries(ui.index.stats)) {
      const samples = rows.map((r) => r.stats[key]).filter(finite);
      if (!samples.length) continue;
      const sum = samples.reduce((total, x) => total + x, 0);
      const value = mode === 'max' ? Math.max(...samples) : mode === 'mean' ? sum / samples.length : sum;
      const displayed = mode === 'mean' ? tone(value) :
        key.startsWith('seconds_') || key.endsWith('_seconds') ? duration(value) : count(value);
      counters.push([esc(label), displayed, `${samples.length} 題`]);
    }
    output.innerHTML = `<div class="two"><div>
      <p>分數增益最高 ${caseLink(sorted[0])} · 最低 ${caseLink(sorted.at(-1))}</p>
      <p>${stagnant} 題前緣未改善。另有 ${flat} 題前緣新增非支配點且固定 VBS 分數持平。</p>
      <h3>各類別平均分數增益</h3>${bars}</div>
      <div><h3>實測診斷</h3>${counters.length ?
        `<div class="table-wrap"><table>${table(['指標', '值', '資料覆蓋'], counters)}</table></div>` :
        message('此實驗摘要沒有診斷計數或分段時間。')}</div></div>`;
  }

  const toPoints = (pairs) => pareto((pairs || []).map(([level, ands]) => ({ level, ands })));
  const incumbent = (points, level) => points.findLast((p) => p.level <= level)?.ands;
  let pools;
  let poolFronts;

  function caseListForStep() {
    const eligible = Object.keys(ui.catalog).filter((c) => CATS.ok(c));
    return eligible.includes(ui.case) ? eligible : [...eligible, ui.case].filter(Boolean).sort();
  }

  function caseStep(d) {
    const eligible = caseListForStep();
    const i = eligible.indexOf(ui.case);
    if (eligible.length > 1) location.hash = url(eligible[(i + d + eligible.length) % eligible.length]);
  }

  function getPools() {
    if (!pools) pools = fetchJSON('data/pools/pools.json').catch(() => null);
    return pools;
  }

  function getPoolFront(caseId, id) {
    if (!id) return Promise.resolve([]);
    if (!poolFronts) poolFronts = fetchJSON('data/pools/fronts.json').catch((error) => {
      poolFronts = null;
      throw error;
    });
    return poolFronts.then((rows) => pareto(rows
      .filter((r) => r.pool === id && r.case === caseId && r.class === 'All')
      .map(({ level, ands }) => ({ level, ands }))));
  }

  async function loadDetail() {
    const caseId = ui.case, run = ui.run, catalog = ui.catalog[caseId];
    $('step3-back').href = url(null);
    $('step3-detail-title').textContent = `${caseId}${catalog ? ' · ' + catalog.category : ''}`;
    const eligible = caseListForStep();
    $('step3-case').innerHTML = eligible.map((c) =>
      `<option ${caseId === c ? 'selected' : ''}>${esc(c)}</option>`).join('');
    $('step3-prev').disabled = $('step3-next').disabled = eligible.length < 2;
    if (ui.detail?.caseId === caseId && ui.detail.run === run) {
      renderDetail(false);
      return;
    }
    const token = ++ui.detailGeneration;
    $('step3-detail-meta').textContent = '正在載入前緣…';
    $('step3-case-round-label').hidden = $('step3-case-round-note').hidden = true;
    $('step3-legend').replaceChildren();
    $('step3-regions').replaceChildren();
    $('step3-trace').replaceChildren();
    Step3Chart.update([], '', ui.log, selectPoint, true);
    const perCase = ui.data.details[caseId];
    const loadSeries = async (e) => {
      const summaryData = e.id === run.id ? ui.data : await summary(e);
      const file = summaryData.details[caseId];
      if (!file) return {};
      const detail = await cached(file);
      if (detail.case !== caseId || !detail.series) throw new Error('前緣索引格式有誤');
      return detail;
    };
    try {
      const [detail, poolList] = await Promise.all([perCase ? loadSeries(run) : {}, getPools()]);
      if (token !== ui.detailGeneration || !visible()) return;
      const selectedPool = store.get('step3-pool', '');
      $('step3-pool').innerHTML = '<option value="">未顯示</option>' + (poolList || []).map((p) =>
        `<option value="${esc(p.id)}" ${p.id === selectedPool ? 'selected' : ''}>${esc(p.id)}</option>`).join('');
      const pending = Object.fromEntries(await Promise.all([...ui.overlays].map(async (id) => {
        const exp = ui.index.experiments.find((x) => x.id === id && x.id !== run.id && x.evaluated_cases.includes(caseId));
        if (!exp) return [id, null];
        return [id, await loadSeries(exp).catch(() => null)];
      })));
      if (token !== ui.detailGeneration || !visible()) return;
      const pool = await getPoolFront(caseId, $('step3-pool').value).catch(() => []);
      if (token !== ui.detailGeneration || !visible()) return;
      ui.detail = { caseId, run, detail, overlays: pending, pool };
      renderDetail(true);
    } catch {
      if (token !== ui.detailGeneration || !visible()) return;
      $('step3-detail-meta').textContent = '前緣暫時無法載入，可重新載入快照再試。';
    }
  }

  function chartGroups() {
    const { detail, overlays, pool } = ui.detail;
    const run = ui.run;
    const local = detail.series || {};
    const catalog = ui.catalog[ui.case];
    const base = toPoints(local[ui.baseline] || (ui.baseline === 'base' && !local.base &&
      run.baselines.base === 'Stage 2 Union' ? catalog?.stage2 : []));
    const names = { ...run.series, ...run.baselines };
    if (!local.final && !base.length && catalog?.stage2) names.reference = 'Stage 2 Union（參考）';
    const series = Object.entries(names).filter(([key]) => key !== ui.baseline && key !== 'final')
      .map(([key, label], i) => ({ key, label, points: toPoints(key === 'reference' ? catalog?.stage2 : local[key]),
        on: key === 'reference', color: color[(i + 3) % color.length], dash: '5 3' }));
    series.push({ key: 'official', label: '官方 VBS', points: toPoints(catalog?.official),
      color: 'var(--fg)', on: true, dash: '4 4' });
    if ($('step3-pool').value) series.push({ key: 'stage1', label: `Stage 1 · ${$('step3-pool').value}`,
      points: pool, on: true, color: '#997400', dash: '2 4' });
    const versions = ui.index.experiments.filter((e) => e.id !== run.id && e.evaluated_cases.includes(ui.case));
    for (const [i, e] of versions.entries()) {
      series.push({ key: `overlay:${e.id}`, label: e.label, points: toPoints(overlays[e.id]?.series?.final),
        on: ui.overlays.has(e.id), overlay: true, supplementary: supplementaryV6(e),
        color: color[(i + 2) % color.length], dash: '6 3' });
    }
    const wave = caseRound();
    if (wave && detail.rounds) {
      const snapshot = detail.rounds.findLast(([index]) => index <= wave.round);
      series.push({ key: 'round', label: roundLabel(wave.round), points: toPoints(snapshot?.[1] || local.base),
        on: true, color: color[2], dash: '8 4' });
    }
    series.push({ key: ui.baseline, label: run.baselines[ui.baseline], points: base,
      on: true, color: color[0], major: true });
    const final = toPoints(local.final);
    series.push({ key: 'final', label: run.label, points: final, on: true, color: color[1], major: true });
    for (const group of series) {
      if (!base.length || !['final', 'raw', 'internal', 'post', 'focused'].includes(group.key)) continue;
      group.points = group.points.map((p) => {
        const a = incumbent(base, p.level);
        return { ...p, new: a === undefined || a > p.ands };
      });
    }
    return { base, final, series: series.filter((g) => g.overlay || g.points.length) };
  }

  function renderDetail(reset, preserveTrace = false) {
    const { base, final, series } = chartGroups();
    const catalog = ui.catalog[ui.case];
    const row = ui.data.rows.find((r) => r.case === ui.case);
    const enabled = (g) => g.on !== ui.hidden.has(g.key);
    const scope = !catalog ? '此題不在 benchmark 目錄中。' : row ?
      `${statuses[row.status] || row.status} · ${row.method || ui.run.label}` :
      ui.data.planned_cases.includes(ui.case) ? '此題仍在等候已驗證的結果。' : '此題未納入所選實驗。';
    $('step3-detail-meta').textContent = scope;
    const legend = $('step3-legend');
    const expanded = legend.querySelector('.step3-v6-legend')?.open;
    const legendButton = (g) => {
      const on = enabled(g);
      return `<button class="lg${on ? '' : ' off'}" type="button" data-series="${esc(g.key)}" aria-pressed="${on}">
        <span class="sw line" style="background:${g.color}"></span>${esc(g.label)}</button>`;
    };
    const extra = series.filter((g) => g.supplementary);
    legend.innerHTML = series.filter((g) => !g.supplementary).map(legendButton).join('') +
      (extra.length ? `<details class="step3-v6-legend" ${expanded || extra.some((g) => g.on) ? 'open' : ''}>
        <summary>V6 延伸研究前緣（${extra.length}）</summary><div class="legend">${extra.map(legendButton).join('')}</div></details>` : '');
    renderCaseRound();
    $('step3-log').checked = ui.log;
    Step3Chart.update(series.filter((g) => enabled(g) && g.points.length), ui.point, ui.log, selectPoint, reset);
    renderRegions(base, final, caseRound() ? null : row?.stats);
    if (preserveTrace) return;
    if (ui.point) renderTrace(ui.point);
    else $('step3-trace').innerHTML = message(final.length ?
      '點擊前緣座標查看同 Level 比較與可用 lineage。新增非支配點以環形標記顯示。' :
      '選擇有已驗證前緣的實驗，即可比較新增點。');
  }

  function renderCaseRound() {
    const { detail } = ui.detail;
    const label = $('step3-case-round-label'), note = $('step3-case-round-note');
    const input = $('step3-case-round');
    label.hidden = !detail.rounds?.length;
    const wave = caseRound();
    note.hidden = label.hidden || !wave;
    if (label.hidden) return;
    input.innerHTML = '<option value="">最終結果</option>' + roundOptions(ui.data.rounds);
    input.value = wave ? String(wave.round) : '';
    if (!wave) return;
    const last = detail.rounds.findLast(([round]) => round <= wave.round)?.[0] ?? 0;
    const entry = ui.data.rounds[last].entries.find(({case: id}) => id === ui.case);
    const score = entry?.score ?? ui.data.rows.find((row) => row.case === ui.case).comparisons.base.base;
    const carried = last < wave.round ? ` · 本輪沿用${roundLabel(last)}前緣` : '';
    note.textContent = `${roundLabel(wave.round)} · Fixed VBS ${fmt(score, 4)}${carried}` +
      (last === wave.round && entry ? ` · 本輪 ${delta(entry.gain)} · 新增 ${count(entry.added)} 點` : '');
  }

  function renderRegions(base, final, stats) {
    if (!base.length || !final.length) return $('step3-regions').replaceChildren();
    const minBase = base[0], minFinal = final[0];
    const areaBase = base.at(-1), areaFinal = final.at(-1);
    const improved = final.filter((p) => {
      const before = incumbent(base, p.level);
      return before !== undefined && p.ands < before;
    });
    const gaps = base.slice(1).map((p, i) => ({ left: base[i], right: p }));
    const biggest = [...gaps].sort((a, b) => (b.left.ands - b.right.ands) - (a.left.ands - a.right.ands))[0];
    const widest = [...gaps].sort((a, b) => (b.right.level - b.left.level) - (a.right.level - a.left.level))[0];
    const repair = biggest && improved.filter((p) => p.level >= biggest.left.level && p.level < biggest.right.level);
    const text = (q) => `L${q.level}／${count(q.ands)} AND`;
    const right = finite(stats?.right_lmax_before) ? `
      <p>${roundBaseline()} Lmax ${count(stats.right_lmax_before)} → ${count(stats.right_lmax_after)}，右側新增 ${count(stats.right_new_points)} 點</p>
      <p>最高探索 Level ${count(stats.right_max_level)} · ${duration(stats.right_worker_seconds)}</p>
      <p>${roundBaseline()} Lmax 右側的固定 VBS 分數增量 ${tone(stats.right_fixed_gain)}</p>` : '';
    $('step3-regions').innerHTML = `<div class="step3-regions">
      <div><h3>左側 · 最小 Level</h3><p>${text(minBase)} → ${text(minFinal)}</p>
        ${minFinal.level < minBase.level ? `<p>新增時序覆蓋 L${minFinal.level}–${minBase.level - 1}</p>` : ''}</div>
      <div><h3>中段 · Cliff／Gap</h3>
        <p>${biggest ? `最大面積跳差 L${biggest.left.level} → L${biggest.right.level}，${count(biggest.left.ands - biggest.right.ands)} AND` : 'Baseline 僅有一個前緣座標。'}</p>
        ${widest ? `<p>最寬 Level 間距 L${widest.left.level} → L${widest.right.level}（${widest.right.level - widest.left.level}）</p>` : ''}
        ${repair?.length ? `<p>Cliff 之前可提前改善 ${repair.map((p) => 'L' + p.level).join('、')}</p>` : ''}</div>
      <div><h3>右側 · 最小 AND</h3><p>${text(areaBase)} → ${text(areaFinal)}</p>
        <p>面積改善 ${tone(areaBase.ands - areaFinal.ands, 0)} AND</p>${right}</div>
      </div>${improved.length ? `<p class="sub">可達最小 AND 改善的前緣轉折 Level：${improved.map((p) => p.level).join('、')}</p>` : ''}`;
  }

  function selectPoint(key) {
    if (!ui.detail) return;
    ui.point = key;
    Step3Chart.highlight(key);
    renderTrace(key);
    $('step3-trace').scrollIntoView({ block: 'nearest' });
  }

  const xyText = (point) => point ? `L${count(point[0])} · ${count(point[1])} AND` : '—';
  const verification = (status) => ({ verified: '官方 truth table 重驗', runner: 'Runner 驗證' }[status] || '—');

  async function renderTrace(key) {
    const token = ++ui.traceGeneration;
    const detail = ui.detail, { base, final, series } = chartGroups();
    const [, groupKey, levelText, areaText] = key.match(/^(.*):(\d+):(\d+)$/) || [];
    if (!groupKey) return;
    const group = series.find((g) => g.key === groupKey);
    if (!group) return;
    const level = Number(levelText), area = Number(areaText);
    const before = incumbent(base, level), after = incumbent(final, level);
    const baselineExists = base.length > 0;
    const same = before > 0 ? (before - area) / before : null;
    const output = $('step3-trace');
    const header = `<h3>Pareto 點與 lineage</h3><p><b>${esc(group.label)}</b> · ${xyText([level, area])}</p>
      <p class="sub">Level 上限 ${level} · Baseline ${count(before)} AND · Final ${count(after)} AND ·
      ${baselineExists && before === undefined ? '新增時序覆蓋' : `所選點同 Level 縮減 ${pct(same)}`}</p>`;
    const overlay = groupKey.startsWith('overlay:') ? detail.overlays[groupKey.slice(8)] : null;
    const traceFile = overlay ? overlay.trace : detail.detail.trace;
    const traceKey = overlay ? `final:${level}:${area}` : key;
    output.innerHTML = header + message(traceFile ? '正在查詢這個點的 lineage…' : '此版本無 lineage 資料');
    if (!traceFile) return;
    try {
      const traces = await cached(traceFile);
      if (ui.detail !== detail || ui.point !== key || token !== ui.traceGeneration || !visible()) return;
      const trace = traces[traceKey];
      output.innerHTML = header + (trace ? traceBody(trace) : message('此點無可追溯的 lineage 資料。'));
      if (trace?.matrix_ref || trace?.matrix?.length) {
        const matrix = trace.matrix || await cached(trace.matrix_ref).catch(() => []);
        if (ui.detail !== detail || ui.point !== key || token !== ui.traceGeneration || !visible()) return;
        initMatrix(matrix, trace.outputs || []);
      }
    } catch {
      if (ui.detail === detail && ui.point === key && token === ui.traceGeneration && visible()) {
        output.innerHTML = header + message('Lineage 資料暫時無法載入。');
      }
    }
  }

  function traceBody(trace) {
    const parents = trace.parents || [], outputs = trace.outputs || [];
    const timing = outputs.some((p) => [p.base_level, p.donor_level, p.hybrid_level].some(finite));
    const cone = outputs.some((p) => ['base_cone', 'donor_cone', 'base_exclusive', 'donor_exclusive',
      'base_shared', 'donor_shared', 'base_support', 'donor_support'].some((key) => finite(p[key])));
    const name = (p) => !finite(p.source) ? '—' : p.source ? `Donor ${p.source}` : 'Base';
    const source = (p) => `<span class="step3-source" style="--source:${color[(p.source || 0) % color.length]}">${name(p)}</span>`;
    const levelCell = (p) => finite(trace.target) && p > trace.target ?
      `<strong class="step3-over">${count(p)}</strong>` : count(p);
    const lineage = (trace.lineage || []).map((stage) => [esc(stage.operator), xyText(stage.point),
      duration(stage.runtime), esc(verification(stage.verification)), esc((stage.commands || []).join(' → ') || '—')]);
    const structure = Object.entries(trace.structure || {}).filter(([key]) => structureLabels[key])
      .map(([key, value]) => [esc(structureLabels[key]), count(value)]);
    return `<p class="sub">目標 Level ${count(trace.target)} · ${esc(verification(trace.verification))}
      · 實驗原 baseline 可達面積 ${count(trace.baseline_area)} AND · 同 Level 縮減 ${pct(trace.same_level)}</p>
      ${parents.length ? `<div class="table-wrap"><table>${table(['Parent', '座標'], parents.map((p) =>
        [p.role === 'base' ? 'Base' : `Donor ${p.index}`, xyText(p.point)]))}</table></div>` : ''}
      ${lineage.length ? `<h3>已追蹤的生成步驟</h3><div class="table-wrap"><table>
        ${table(['Operator', '輸出座標', 'Runtime', '等價驗證', 'ABC commands'], lineage)}</table></div>` : ''}
      <h3>PO timing 與來源</h3>
      ${!timing ? message('這份 trace 缺逐輸出的 timing profile。') : ''}
      ${outputs.length ? `<div class="table-wrap tall"><table>${table(
        ['PO', 'Base Level', 'Donor Level', 'Hybrid Level', 'Slack', '群組', '來源'],
        outputs.map((p) => [count(p.po), levelCell(p.base_level), levelCell(p.donor_level), levelCell(p.hybrid_level),
          finite(trace.target) && finite(p.hybrid_level) ? delta(trace.target - p.hybrid_level, 0) : '—',
          count(p.group), source(p)]))}</table></div>` : ''}
      <h3>PO cone area</h3>
      ${cone ? `<p class="sub">共享節點會在多個 full cone 中重複計數。整張 offspring 的 AND 數採可達節點聯集。</p>
        <div class="table-wrap tall"><table>${table(['PO', 'Base Full', 'Donor Full', 'Base Exclusive', 'Donor Exclusive',
          'Base Shared', 'Donor Shared', 'Base Support', 'Donor Support', '來源'],
          outputs.map((p) => [count(p.po), ...['base_cone', 'donor_cone', 'base_exclusive', 'donor_exclusive',
            'base_shared', 'donor_shared', 'base_support', 'donor_support'].map((k) => count(p[k])), source(p)]))}
        </table></div>` : message('這份 trace 缺逐輸出的 cone 面積資料。')}
      <h3>Joint structural hashing</h3>
      ${structure.length ? `<p class="sub">共同網路的結構共享統計及 offspring 可達 AND 數分別列示。</p>
        <div class="table-wrap"><table>${table(['結構統計', 'AND 節點'], structure)}</table></div>` :
        message('這份 trace 缺可用的 structural hashing 計數。')}
      <h3>PO cone sharing</h3>
      ${trace.matrix_ref || trace.matrix?.length ? '<div id="step3-matrix-section"></div>' :
        message('這份 trace 沒有保存 PO-to-PO sharing matrix。')}`;
  }

  function initMatrix(matrix, outputs) {
    const mount = $('step3-matrix-section');
    if (!matrix.length) {
      mount.innerHTML = message('矩陣暫時無法載入。');
      return;
    }
    const groups = new Map(outputs.filter((p) => finite(p.group)).map((p) => [p.po, p.group]));
    const entries = groups.size ? matrix.map((p) => ({ ...p,
      group: p.group ?? (groups.has(p.a) && groups.get(p.a) === groups.get(p.b) ? groups.get(p.a) : undefined) })) : matrix;
    const ids = [...new Set(matrix.flatMap((p) => [p.a, p.b]))].sort((a, b) => a - b);
    const blockSize = 24;
    const blocks = [];
    for (let start = 0; start < ids.length; start += blockSize) {
      blocks.push(ids.slice(start, start + blockSize));
    }
    const options = blocks.map((block, i) => `<option value="${i}">PO ${block[0]}–${block.at(-1)}</option>`).join('');
    const metrics = [['shared', 'Shared AND'], ['jaccard', 'Structural Jaccard'], ['joint', 'Joint Cone Area'], ['group', '共同替換群組']];
    mount.innerHTML = `<div class="controls step3-controls">
      <label>矩陣指標 <select id="step3-matrix-metric">${metrics
        .filter(([k]) => entries.some((p) => finite(p[k])))
        .map(([k, label]) => `<option value="${k}">${label}</option>`).join('')}</select></label>
      <label ${blocks.length < 2 ? 'hidden' : ''}>列 <select id="step3-matrix-rows">${options}</select></label>
      <label ${blocks.length < 2 ? 'hidden' : ''}>欄 <select id="step3-matrix-cols">${options}</select></label>
      </div><div id="step3-matrix" class="table-wrap tall"></div>`;
    const metric = $('step3-matrix-metric'), rows = $('step3-matrix-rows'), cols = $('step3-matrix-cols');
    const draw = () => renderMatrix(entries, metric.value, blocks[+rows.value], blocks[+cols.value]);
    mount.addEventListener('change', draw);
    draw();
  }

  function renderMatrix(matrix, metric, rowIds, colIds) {
    const valid = matrix.filter((p) => finite(p[metric]));
    if (!valid.length) {
      $('step3-matrix').innerHTML = message('目前矩陣指標無資料。');
      return;
    }
    const values = new Map(valid.map((p) => [`${p.a}:${p.b}`, p[metric]]));
    const max = valid.reduce((hi, p) => Math.max(hi, p[metric]), 1);
    const rows = rowIds.map((a) => `<tr><th scope="row">PO ${a}</th>${colIds.map((b) => {
      const value = values.get(`${a}:${b}`);
      const formatted = metric === 'jaccard' ? fmt(value, 3) : count(value);
      return `<td style="--intensity:${finite(value) ? Math.max(0, value / max) * 65 : 0}%"
        title="PO ${a} × PO ${b} · ${formatted}">${formatted}</td>`;
    }).join('')}</tr>`);
    $('step3-matrix').innerHTML = `<table class="step3-matrix"><thead><tr><th scope="col">PO</th>
      ${colIds.map((id) => `<th scope="col">${id}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
  }

  $('step3-score-mode').addEventListener('change', () => {
    if (!ui.run) return;
    renderKpis(evaluatedRows());
    renderLeaderboard();
  });
  $('step3-experiment').addEventListener('change', (ev) => {
    const id = ev.target.value;
    store.set('step3-experiment', id);
    location.hash = url(ui.case, id, store.get(`step3-baseline:${id}`, 'base'));
  });
  $('step3-baseline').addEventListener('change', (ev) => {
    const id = $('step3-experiment').value;
    store.set(`step3-baseline:${id}`, ev.target.value);
    const round = caseRound();
    location.hash = url(ui.case, id, ev.target.value) + (round ? `&round=${round.round}` : '');
  });
  $('step3-refresh').addEventListener('click', () => refresh(true));
  $('step3-round').addEventListener('change', (ev) => {
    ui.round = Number(ev.target.value);
    renderRounds();
  });
  $('step3-round-chart').addEventListener('click', (ev) => {
    const dot = ev.target.closest('[data-round]');
    if (!dot) return;
    ui.round = Number(dot.dataset.round);
    renderRounds();
  });
  new ResizeObserver(drawRoundChart).observe($('step3-round-chart'));
  $('step3-case-round').addEventListener('change', (ev) => {
    ui.point = '';
    ui.hidden.delete('round');
    location.hash = url(ui.case) + (ev.target.value ? `&round=${ev.target.value}` : '');
  });
  $('step3-case').addEventListener('change', (ev) => { location.hash = url(ev.target.value); });
  $('step3-prev').addEventListener('click', () => caseStep(-1));
  $('step3-next').addEventListener('click', () => caseStep(1));
  $('step3-result-filter').addEventListener('change', (ev) => {
    ui.filter = ev.target.value;
    if (ui.filter === 'top') { ui.sort = 'gain'; ui.dir = -1; }
    renderBenchmarks();
  });
  $('step3-filter').addEventListener('input', (ev) => { ui.search = ev.target.value; renderBenchmarks(); });
  $('step3-results').addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-sort]');
    if (!btn) return;
    const key = btn.dataset.sort;
    ui.dir = ui.sort === key ? -ui.dir : ['case', 'category', 'method', 'status'].includes(key) ? 1 : -1;
    ui.sort = key;
    renderBenchmarks();
    $('step3-results').querySelector(`button[data-sort="${key}"]`)?.focus({ preventScroll: true });
  });
  $('step3-log').addEventListener('change', (ev) => {
    ui.log = ev.target.checked;
    store.set('step3-log', ui.log);
    if (ui.detail) renderDetail(true, true);
  });
  $('step3-pool').addEventListener('change', async (ev) => {
    const id = ev.target.value, detail = ui.detail;
    if (!detail) return;
    store.set('step3-pool', id);
    const points = await getPoolFront(ui.case, id).catch(() => []);
    if (ui.detail !== detail || $('step3-pool').value !== id) return;
    detail.pool = points;
    renderDetail(true, true);
    if (id && !points.length) toast('這個第一步池沒有此題的公開前緣');
  });
  $('step3-legend').addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-series]');
    if (!btn || !ui.detail) return;
    const key = btn.dataset.series, detail = ui.detail;
    if (key.startsWith('overlay:')) {
      const id = key.slice('overlay:'.length);
      if (ui.overlays.has(id)) ui.overlays.delete(id);
      else {
        ui.overlays.add(id);
        const exp = ui.index.experiments.find((e) => e.id === id);
        try {
          const data = await summary(exp);
          detail.overlays[id] = await cached(data.details[detail.caseId]);
        } catch {
          ui.overlays.delete(id);
          toast('比較前緣暫時無法載入');
        }
      }
    } else if (ui.hidden.has(key)) ui.hidden.delete(key);
    else ui.hidden.add(key);
    if (ui.detail === detail) renderDetail(true, true);
  });

  window.STEP3 = { route: routeView, href: url, chartKey(k, ev) {
    if (!ui.case || !ui.detail) return;
    if (k === '+' || k === '=') { ev.preventDefault(); Step3Chart.zoom(1 / 1.5); }
    else if (k === '-') { ev.preventDefault(); Step3Chart.zoom(1.5); }
    else if (['r', 'R', '0'].includes(k)) { ev.preventDefault(); Step3Chart.reset(); }
  } };
  setInterval(() => { if (ui.index || visible()) refresh(); }, 5 * 60 * 1000);
  if (params().get('step') === 'step3') route();
})();
