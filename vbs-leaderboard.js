// Shared three-mode leaderboard for the monitor and offline evaluation report.
'use strict';

(() => {
  const modes = {
    original: ['A · 固定官方 VBS', '使用官方 VBS 的 Level 和面積，單點無上限。'],
    vbs_ext: ['B · 擴充 VBS', '以官方 VBS 為基準，額外計入被評前緣嚴格優於官方面積且有基準的 Level。單點無上限。'],
  };
  const number = (value) => value.toLocaleString('zh-TW');
  const signed = (value, digits = 4) => value === 0 ? (0).toFixed(digits) :
    (value > 0 ? '+' : '−') + Math.abs(value).toFixed(digits);

  function show(section, doc) {
    if (doc.schema !== 1 || doc.benchmarks !== 100 || doc.teams?.length !== 13) {
      throw new Error('模擬排名資料格式有誤');
    }
    section.innerHTML = '<div class="detail-head"><h2 id="updated-vbs-title">Updated VBS 模擬排行榜</h2>' +
      '<label>評分模式 <select aria-label="Updated VBS 評分模式"></select></label></div>' +
      '<p class="sub">賽後模擬重新評分 · 原賽 12 隊與本專案經來源稽核的合併前緣</p>' +
      '<p class="sub vbs-description" aria-live="polite"></p>' +
      '<p class="vbs-impact"></p>' +
      '<div class="table-wrap"><table aria-labelledby="updated-vbs-title"></table></div>';
    section.setAttribute('aria-labelledby', 'updated-vbs-title');
    const select = section.querySelector('select');
    const table = section.querySelector('table');
    const impact = doc.impact;
    section.querySelector('.vbs-impact').textContent =
      `100 題中改善 ${number(impact.improved_benchmarks)} 題的 VBS，降低 ${number(impact.lowered_original_constraints)} 個原始評分位置的 Area。新增 ${number(impact.added_coordinates)} 個前緣座標，淘汰 ${number(impact.removed_coordinates)} 個。`;
    for (const [key, [name]] of Object.entries(modes)) {
      if (doc.teams.every((team) => Number.isFinite(team.scores[key]))) select.add(new Option(name, key));
    }
    select.value = doc.teams.every((team) => Number.isFinite(team.scores.vbs_ext)) ? 'vbs_ext' : 'original';
    function render() {
      const key = select.value;
      section.querySelector('.vbs-description').textContent = modes[key][1];
      table.replaceChildren();
      const header = table.createTHead().insertRow();
      for (const label of ['模式名次', '隊伍', '原賽名次', '分數', '較 A 分數差', '較原賽名次進步']) {
        const th = document.createElement('th');
        th.scope = 'col';
        th.textContent = label;
        header.append(th);
      }
      const body = table.createTBody();
      const ranked = [...doc.teams].sort((a, b) => a.ranks[key] - b.ranks[key]);
      for (const team of ranked) {
        const rank = team.ranks[key];
        const val = team.scores[key];
        const row = body.insertRow();
        if (team.project) row.className = 'vbs-project';
        for (const [i, text] of [
          rank, team.label, team.official_rank ?? '—', val.toFixed(4), signed(val - team.scores.original),
          team.official_rank === null ? '—' : signed(team.official_rank - rank, 0),
        ].entries()) {
          const cell = row.insertCell();
          cell.textContent = text;
          if (i === 1) cell.className = 'vbs-team';
        }
      }
    }
    const shared = document.getElementById('step3-score-mode');
    if (shared && select.querySelector('option[value="vbs_ext"]')) {
      const sync = () => {
        select.value = shared.value === 'a' ? 'original' : 'vbs_ext';
        render();
      };
      shared.addEventListener('change', sync);
      select.addEventListener('change', () => {
        shared.value = select.value === 'original' ? 'a' : 'b';
        shared.dispatchEvent(new Event('change'));
      });
      sync();
    } else {
      select.addEventListener('change', render);
      render();
    }
  }

  const loading = new WeakMap();
  async function mount(section) {
    if (loading.has(section)) return loading.get(section);
    const task = (async () => {
      try {
        const inline = document.getElementById('vbs-leaderboard-data');
        let doc;
        if (inline) {
          doc = JSON.parse(inline.textContent);
        } else {
          const response = await fetch(section.dataset.source, { cache: 'no-store' });
          if (!response.ok) throw new Error('Leaderboard snapshot unavailable');
          doc = await response.json();
        }
        show(section, doc);
        return true;
      } catch {
        section.textContent = 'Updated VBS 模擬資料暫時無法讀取。';
        loading.delete(section);
        return false;
      }
    })();
    loading.set(section, task);
    return task;
  }

  window.VbsLeaderboard = { mount };
  if (document.getElementById('vbs-leaderboard-data')) {
    mount(document.querySelector('[data-vbs-leaderboard]'));
  }
})();
