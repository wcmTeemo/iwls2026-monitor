# 給 AI 助手（Claude、Codex 等）的規則

這個 repo 是 IWLS 2026 Programming Contest 重現專案的**公開監測網頁**，由 GitHub Pages 從 `main` 的根目錄直接發布：
https://wcmteemo.github.io/iwls2026-monitor/

隊員各自負責不同部分，**每個人都可以直接 push 到 `main`**，不需要別人同意。你的工作是把你的使用者負責的資料和頁面合併進來，並且不要弄壞別人的部分。

## 結構：三個步驟

頁面頂端有三個分頁，對應整個流程的三步。網址用 hash 切換：`#step=pools`、`#step=evo`、`#step=step3`；後面可以加 `&case=exNNN` 看單一 benchmark。路由在 `app.js` 的 `route()`。

| 步驟 | 內容 | 程式 | 資料 | 誰維護 |
|---|---|---|---|---|
| 1 輸入池 | 各版 AIG 種子池 `aigs_vN`／`aigs_vNg`（g ＝ 加了 Global resynth）：種子數、類別組成、初始池分數、各 benchmark 的前緣 | `pools.js` | `data/pools/` | wcmTeemo 的腳本 |
| 2 演化式後優化 | 自適應演化演算法各輪實驗結果：進步指標、各類種子分數、benchmark 表格、單一 benchmark 分析（可縮放的 Pareto 圖、演化過程播放） | `app.js` | `data/evo/` | wcmTeemo 的腳本 |
| 3 第三步 | **留給負責第三步的隊友**：目前是空的佔位頁（`index.html` 的 `#view-step3`，內容放進 `#step3-content`） | 建議新增 `step3.js` | `data/<主題>/` | 負責的隊友 |

- `index.html`、`style.css`、`app.js` 的共用部分（分頁、路由、工具函式 `$`、`esc`、`fmt`、`sgn`、`heat`、`toast`、`frame`、`stepPath`、`pareto`）誰都能改。
- **聚焦的 benchmark**（三步共用）：任何一步點進某個 benchmark，它就被聚焦（頂端 🔎 標籤），三個分頁的連結都會帶上 `&case=`，直接打開該題在那一步的檢視；按 ✕ 取消。第三步可用 `FOCUS.get()` 讀目前的題目，或監聽 `window` 的 `iwls:focus` 事件。頂端還有跳題輸入框、最近看過、複製連結、說明（`?`）。
- 鍵盤快捷鍵在 `app.js` 最後（`1`/`2`/`3` 換步驟、`←`/`→` 換題、`Esc` 回總覽、`/` 篩選、`J` 跳題；換題是去點畫面上看得到的 `#prev`/`#next`/`#pool-prev`/`#pool-next`，第三步要支援換題，就把你的按鈕 id 加進那兩份清單）。使用者設定存在 `localStorage`（前綴 `iwls-monitor:`）。
- **benchmark 類別篩選**（頁首，第 1、2 步共用）：`app.js` 的 `CATS`。各步用 `CATS.add(rows)` 登記（case, category），用 `CATS.ok(case)` 決定要不要算進總表和平均；單一 benchmark 的檢視不受影響。第三步要跟著篩選就用同一組函式（並把 `route()` 裡隱藏 `#cat-filter` 的條件改掉）。
- **`data/evo/` 和 `data/pools/` 由 wcmTeemo 的腳本自動產生，會整個覆蓋，不要手改。**
- 背景特效在 `bg.js`：每一步一種風格（1 錦鯉池：每條魚是一顆種子、顏色＝種子類別，卡通漣漪；2 AND 閘網路；3 星空曲速），跟著分頁切換；右下角按鈕可開關，**預設關閉**（使用者打開過才會記住）。要換第三步的風格，改 `bg.js` 的 `STYLES.step3`（照現有風格的 `init`／`frame`／`click` 寫法）。內容卡片是半透明加模糊，背景不要搶過資料的可讀性。
- 第三步的標題（分頁上的「第三步／待更新」和 `#view-step3` 的標題）請改成你的主題名稱。

`data/pools/` 的格式：`pools.json`（每版一筆：`id`、`name`、`seeds`、`by_class`、`cases_covered`、`score`、`rounds`）、`cases.json`（每版每題：`seeds`、`score`、`by_class`）、`fronts.json`（`{pool, case, class, level, ands}`，`class = "All"` 是整個池子的前緣）。

`data/evo/` 的格式（都是 JSON）：

- `meta.json`：`{updated, score_rule, reference_updated, experiments: [{id, label, color}]}`（`score_rule`：`vbs_ext`＝擴充 VBS 分數（目前）；`vbs_raw`＝固定官方 VBS、不設上限；`union_capped`＝官方 VBS ∪ 合併前緣、上限 100）
- `cases.json`：每列一個（實驗 `exp`, benchmark `case`）：`score_pool`、`score_evolved`（＝`score_evolved_raw`）、`score_evolved_capped`（同一參考、每個 level 上限 100）、`score_nthu`（NTHU/CUHK 隊提交用同一算法的分數）、`score_nthu_official`（比賽正式分數）、`generations`、`minutes`、`status` 等
- `fronts.json`：Pareto 點 `{exp, case, series, level, ands, method?, last_ops?}`；`exp = "ref"` 是官方 VBS（`series = "Official VBS"`）和 NTHU/CUHK 提交
- `history.json`：`{exp: {case: [[gen, score], ...]}}`
- `ops.json`、`contrib.json`：ABC 指令的統計、前緣點的種子類別
- `class_scores.json`：每個（實驗, benchmark, 種子類別）一列：`pool`＝只用該類種子的初始池分數；`evolved`／`evolved_raw`＝演化後前緣上追溯到該類的點的分數（前緣貢獻，不是消融）
- `process/<case>.json`：`{exp: [[gen, level, ands, kept], ...]}`，演化中評估過的每個子代（打開「演化過程」時才載入）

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
- 分數（第 1、2 步，2026-12-22 起）：**擴充 VBS 分數**：官方 VBS 當 100 分基準、不設上限；計分 level＝官方 VBS 的 level ∪ 被評前緣贏過官方 VBS 的 level。參賽隊伍分數不變（NTHU/CUHK 74.50）。`score_evolved_capped` 是固定官方 VBS、每 level 上限 100。第 2 步不列 B／C。第 3 步的分數由負責的隊友自己定義。
- 介面文字用繁體中文。
