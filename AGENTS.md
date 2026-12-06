# 給 AI 助手（Claude、Codex 等）的規則

這個 repo 是 IWLS 2026 Programming Contest 重現專案的**公開監測網頁**，由 GitHub Pages 從 `main` 的根目錄直接發布：
https://wcmteemo.github.io/iwls2026-monitor/

隊員各自負責不同部分，**每個人都可以直接 push 到 `main`**，不需要別人同意。你的工作是把你的使用者負責的資料和頁面合併進來，並且不要弄壞別人的部分。

## 結構：三個步驟

頁面頂端有三個分頁，對應整個流程的三步。網址用 hash 切換：`#step=pools`、`#step=evo`、`#step=step3`；後面可以加 `&case=exNNN` 看單一 benchmark。路由在 `app.js` 的 `route()`。

| 步驟 | 內容 | 程式 | 資料 | 誰維護 |
|---|---|---|---|---|
| 1 輸入池 | 各版 AIG 種子池 `aigs_vN`／`aigs_vNg`（g ＝ 加了 Global resynth）：種子數、類別組成、初始池分數、各 benchmark 的前緣 | `pools.js` | `data/pools/` | wcmTeemo 的腳本 |
| 2 演化優化 | 第 7 頁各輪演化結果：總覽、benchmark 表格、單一 benchmark 分析 | `app.js` | `data/evo/` | wcmTeemo 的腳本 |
| 3 第三步 | **留給負責第三步的隊友**：目前是空的佔位頁（`index.html` 的 `#view-step3`，內容放進 `#step3-content`） | 建議新增 `step3.js` | `data/<主題>/` | 負責的隊友 |

- `index.html`、`style.css`、`app.js` 的共用部分（分頁、路由、工具函式 `$`、`esc`、`fmt`、`frame`、`stepPath`、`pareto`）誰都能改。
- **`data/evo/` 和 `data/pools/` 由 wcmTeemo 的腳本自動產生，會整個覆蓋，不要手改。**
- 背景特效在 `bg.js`：每一步一種風格（1 錦鯉池：每條魚是一顆種子、顏色＝種子類別，底下是水波方程式；2 AND 閘網路；3 星空曲速），跟著分頁切換；右下角按鈕可關閉。要換第三步的風格，改 `bg.js` 的 `STYLES.step3`（照現有風格的 `init`／`frame`／`click` 寫法）。內容卡片是半透明加模糊，背景不要搶過資料的可讀性。
- 第三步的標題（分頁上的「第三步／待更新」和 `#view-step3` 的標題）請改成你的主題名稱。

`data/pools/` 的格式：`pools.json`（每版一筆：`id`、`name`、`seeds`、`by_class`、`cases_covered`、`score`、`rounds`）、`cases.json`（每版每題：`seeds`、`score`、`by_class`）、`fronts.json`（`{pool, case, class, level, ands}`，`class = "All"` 是整個池子的前緣）。

`data/evo/` 的格式（都是 JSON）：

- `meta.json`：`{updated, experiments: [{id, label, color}]}`
- `cases.json`：每列一個（實驗 `exp`, benchmark `case`）：`score_pool`、`score_evolved`、`score_evolved_raw`、`score_nthu_official`、`generations`、`minutes`、`status` 等
- `fronts.json`：Pareto 點 `{exp, case, series, level, ands, method?, last_ops?}`；`exp = "ref"` 是官方 VBS（`series = "Official VBS"`）和 NTHU/CUHK 提交
- `history.json`：`{exp: {case: [[gen, score], ...]}}`
- `ops.json`、`contrib.json`：ABC 指令的統計、前緣點的種子類別

## 怎麼加你的內容

1. **先 `git pull`**，看最新的 `index.html`、`app.js`，了解現有的頁面。
2. 資料放 `data/<主題>/`，主題用簡短的英文小寫（例：`data/cliff/`、`data/strash/`）。
3. 頁面怎麼合併由你判斷。第三步的內容放進 `#view-step3`（可以新增 `step3.js`，加進 `index.html` 最後的 `PAGE_SCRIPTS` 清單，寫法參考 `pools.js`；不要直接寫 `<script src>`，清單會加上避免快取的參數）；需要單一 benchmark 的檢視時，用 `#step=step3&case=exNNN`，在 `app.js` 的 `route()` 加上你的分支。
   - 要用到同一個 benchmark 的資料時，可以讀 `data/evo/` 來比較，但不要改它。
4. 改共用檔案時保持現有功能能用：三個分頁、第一步和第二步的表格與單一 benchmark 分析、實驗勾選、每 5 分鐘自動檢查新資料（讀 `data/evo/meta.json` 的 `updated`）。
5. 只用靜態檔案：原生 HTML／CSS／JS 和 SVG，**沒有建置步驟**（不要 npm、framework、CDN 套件），GitHub Pages 直接發布檔案。
6. 本機測試：`python3 -m http.server 8765`，再打開 http://localhost:8765/ ，`#step=pools`、`#step=pools&case=ex243`、`#step=evo`、`#step=evo&case=ex243`、`#step=step3` 都要正常。
7. commit 訊息寫清楚改了什麼，然後 `git pull --rebase && git push`。被拒絕就再 pull 一次重試，**不要 force push**。

## 不可以放的東西

這是**公開** repo，知道網址的人都看得到：

- 不放 AIG 檔、程式碼原始檔、本機路徑（`/home/...`）、人名、email、帳號、金鑰或 token。
- 只放分數、統計、(level, AND) 這類數字和說明文字。
- 不確定能不能公開的資料，先問你的使用者。

## 用語

- 比賽：IWLS 2026 Programming Contest；我們是在**重現** NTHU/CUHK 隊（第 2 名）的方法，稱呼他們用「NTHU/CUHK 隊」，不要說「我們的」。
- 分數：主要分數是「固定 VBS 分數」，對官方 VBS 前緣的每個 level 計分、每個 level 上限 100。
- 介面文字用繁體中文。
