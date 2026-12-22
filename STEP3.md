# 第三步 · 跨 AIG 帕累托最佳化

## 本機預覽與資料更新

在 monitor repo 根目錄執行以下指令。Exporter 需要 Python 3.10 以上與可讀取的既有評估報告。

```bash
python3 scripts/export_step3.py
python3 -m http.server 8765 --bind 127.0.0.1
```

開啟 [第三步總覽](http://localhost:8765/#step=step3) 或 [r24 ex205 的前緣](http://localhost:8765/#step=step3&case=ex205&exp=r24-production)。第三步網址可帶 `case`、`exp` 和 `base`。正式搜尋的單題網址也接受 `round`。

Runner 寫入實驗報告後，由 exporter 產生 `data/cross_aig/`。Dashboard 開頁及每五分鐘檢查快照，也可按「重新載入快照」。GitHub Pages 的公開資料則來自已推送到 `main` 的檔案。網頁重新載入只讀既有 JSON。

預設讀取相鄰的 `../iwls2026-ls-contest`。可指定資料來源，或只刷新某版本或實驗。

```bash
python3 scripts/export_step3.py --source-root ../iwls2026-ls-contest --version v5
python3 scripts/export_step3.py --experiment v5-study
python3 scripts/export_step3.py --source-root ../iwls2026-ls-contest --version v6
python3 scripts/export_step3.py --experiment r18-production
python3 scripts/export_step3.py --experiment r20-production
python3 scripts/export_step3.py --experiment r24-production
```

V5 study 發布新的 `matched_budget_results.csv`、`frontier_comparison.csv`、`verified_aig_outputs.csv`、`crossover_trace.jsonl` 和報告後，執行第一條 V5 指令。已發布的 PO profiles 會提供 parent timing、cone 面積與 cone sharing。沒有逐 PO hybrid timing 時該欄顯示空值。Exporter 使用已完成的評估輸出，遇到更新中的報告會保留先前有效的實驗快照。搜尋宣告完畢且評估報告還在產生時，首次匯入的實驗會顯示待評估。

## 分數與實驗範圍

Dashboard 的固定 VBS 分數在官方前緣每個 Level 約束取可達最小 AND 數。各點的分數先取整數，再平均為單題分數。歷史研究的單點分數以 100 封頂。r18、r20 與 r24 正式搜尋採原始 evaluator 的未封頂公式。已評估題數及全賽覆蓋都會顯示。類別篩選套用在版本和逐題總覽，正式搜尋的逐輪曲線固定使用全部 100 題。

歷史排行榜以 100 題固定 VBS 平均分排序，包含 IWLS 2026 官方前五名與本專案最佳的全量正式搜尋結果。排行榜採全賽分數，紫色列標示賽後重現的版本。

同 Level 面積縮減比較相同 Level 上限 D 下的最小可達面積。逐題值取兩條前緣轉折點上的最大縮減比例。Baseline 無可行電路的上限計為新增時序覆蓋。零面積 baseline 的百分比留空。分數、最小 Level、全域最小 AND 和同 Level 縮減都採題目等權。Runtime 加總有量測的 worker 時間，各實驗的前處理和搜尋計費方式顯示在版面或實驗說明中。

| 實驗資料 | 匯入範圍 | 來源與狀態 |
| --- | --- | --- |
| V1 歷史全量 | 100 題 | 已評估摘要，Stage 2 Old |
| V2 | A、B、C 各 4 題，另含 ex255 與 ex299 的 Pool C 單題 | 部分 benchmark 的已驗證 extraction |
| V3 Union、ABC-only | 各 100 題 | 凍結 V3 報告，Stage 2 Union，另列配對控制 |
| V4 | D 快照 100 題、Focused 凍結對照 8 題、R11 pilot 5 題 | adaptive 報告標為階段快照，另兩組採各自的完成或凍結報告 |
| Focused | 8 題 | V4 ∪ F，支援凍結 V4 或 Stage 2 Union baseline，另有配對實驗 |
| V5 | P1 study 的 M7、M0 各 8 題，P1 smoke 的 M7、M0 各 2 題 | 各組使用自己的預算與覆蓋。P1 study 有逐點 trace 與部分 PO 診斷 |
| V6 | 原 P1 與獨立 R11 P1-new，共 29 個方法／池組合與 68 筆逐題結果 | 版本總表保留 P1 全域 PO 擷取、P1 T3 交錯及 R11 全域 PO 擷取。其餘組合可展開 |
| r18 正式搜尋 | 100 題，22 輪，共 687 筆逐題快照 | 從 P_start 出發。每輪結束後以最新前緣回算 100 題分數，未參與的題目沿用最近的快照 |
| r20 正式搜尋 | 100 題 | 從 B2 出發，可切換 B0、B1、r18 standalone、r18 Production Final。右側以各題 B2 的 Lmax 為界 |
| r24 正式搜尋 | 100 題 | 從 B4 出發，可切換 r23、r24、兩輪聯集、所有 Stage 2、r18 及 r20 Production Final。右側以各題 B4 的 Lmax 為界 |

舊版本缺逐點 lineage 的位置會顯示缺資料。Focused 聯集及凍結 V4 的報告缺該聯集逐題 runtime，配對實驗已有 runtime 時會另列。V5 的矩陣使用實測 base cone pair 資料，輸出群組取實際共同替換的 PO。公開 schema 限定前緣座標、彙總統計和經篩選的文字標籤。V5 importer 只採獨立 P1。

V6 exporter 只採凍結後的獨立 P1 與 P1-new。它核對預算、基準與評分，再以公開欄位輸出前緣、ABC 對照、最優性統計與匿名化 lineage。P2、P3 的研究資料維持本機。

## JSON 檔案與擴充

[scripts/step3.schema.json](scripts/step3.schema.json) 定義 Dashboard 的 schema 1。座標陣列使用 `[level, AND]`，無量測的數值使用 `null` 或標為缺值。

| 檔案 | 欄位重點 |
| --- | --- |
| `index.json` | `versions`、`experiments`、`status`、`updated`、`baselines`、計畫題數、coverage、各類別摘要及資料指標 |
| `references/<hash>.json` | 題目類別、官方 VBS、Stage 2 Union 前緣 |
| `summaries/<hash>.json` | `planned_cases`、逐題 metrics 和診斷、同預算／階段證據 `evidence`、逐題前緣索引 `details`、正式搜尋的 `rounds` 摘要 |
| `frontiers/<hash>.json` | `case`、各 baseline 和結果 `series`、可選 trace 索引與逐輪前緣 |
| `traces/<hash>.json` | 由 series 與座標索引的匿名 parent、PO timing／cone、驗證狀態、lineage、經選定的 ABC command 序列和矩陣索引 |
| `matrices/<hash>.json` | PO pair 的 shared AND、Jaccard、joint area，以及來源記錄提供的群組資訊 |

Exporter 在輸出目錄內使用短鎖來協調並行匯出。先以原子替換寫入不可變的內容位址檔，再替換索引。舊索引所引用的檔案可以供已開啟的頁面繼續讀取。Runner 路徑、AIG、checkpoint 和程序均保持唯讀。

新增 V6 等版本時，在 [實驗清單](scripts/step3_experiments.json) 新增版本及實驗。既有格式可重用相符的 adapter。新格式可選 `adapter: "public"`，在來源 repo 的 `out/public_step3/<experiment-id>.json` 提供人工確認允許公開的獨立實驗。以下為格式示範，數值只用來說明欄位。

```json
{
  "track": "independent",
  "publication": "approved",
  "status": "partial",
  "planned_cases": ["ex200", "ex201"],
  "cases": {
    "ex200": {"status": "verified", "base": [[12, 500]], "final": [[12, 489]], "runtime": 2.3},
    "ex201": {"status": "running"}
  }
}
```

每題可加 `stages` 的 `raw`、`internal`、`post` 座標。可選的 `traces` 依系列提供陣列，每筆要有 `point`。Trace 的 parent、output、structure、matrix 欄位沿用輸出 schema。來源的 lineage `operator` 使用 `word_raw`、`focused_raw`、`internal` 或 `abc`。輸出器只投影支援的指標與欄位。

## 測試與共用 repo 同步

```bash
python3 scripts/test_step3.py
python3 scripts/check_step3_browser.py
```

第一個測試驗證 frontier 數學、可重複匯出、未完成報告保留舊快照及公開資料限制。安裝 Python `jsonschema` 可執行完整 schema 驗證。第二個測試需要 Playwright 的 Chromium 與本機伺服器，涵蓋三步路由、手機版、benchmark 聚焦、篩選、Pareto、V5 trace、矩陣和快照故障。

確認要公開的檔案後，先檢視 `git status`、`git diff` 及待加入的 `data/cross_aig/`。提交經確認的第三步程式與 JSON，再執行 `git pull --rebase`。遇到衝突時保留隊友的 Step 1／2 更新，重新跑測試。取得此次發佈授權後再用一般 `git push` 同步到 `main`。

## Updated VBS 模擬排行榜

第三步的歷史排行榜把所有已驗證的專案成果以 r25 Production Final 合併前緣代表，和原賽 12 隊同榜。每題的評分位置取官方 VBS Level 與本專案前緣 Level 的聯集。給定 Level，以 13 個參賽前緣的最小可達 AND 為 100 分的分子，沿用競賽對 Level 內取整、題內平均與 100 題等權平均的方式。以榜首的整體原始分數為 100 等比例換算。下方榜單可切換回原賽評分、固定 Level 更新 VBS 與嚴格前緣重建 VBS。

下列指令從已封存的 r25 報告與官方重建資料更新第三步。公開資料只包含隊伍標籤、分數、名次、座標與數值統計。

```bash
python3 scripts/export_step3.py --experiment r25-production
python3 scripts/export_updated_vbs.py \
  --source-dir ../iwls2026-ls-contest/out/r25_stage3_production \
  --official-dir ../iwls2026-ls-contest/out/updated_vbs_evaluation
```
