# 每週訓練肌群圖

以手機為主的訓練記錄網站。可填寫各組重量與次數、查看組間倒數，也能從人體肌群圖檢視相關動作及訓練容量趨勢。[開啟正式網站](https://dododo333334-sudo.github.io/workout-map/#today)

## 功能

- **今日訓練（`#today`）**：切換日期，查看教練菜單、上次紀錄、步數與 7,000 步目標。可不限順序完成動作、切換 lb／kg 和每邊重量、換動作或新增動作、加組、刪組及復原。
- **組間休息**：完成一組後自動倒數，可調整或跳過。Day A 坐姿器械胸推 165 秒，腿推、划船、下拉、上斜胸推及肩推 120 秒，辨識到的單關節動作 75 秒。其他動作沿用菜單秒數，空白預設 90 秒。
- **肌群圖（`#map`）**：切換 Day A／B／C，查看正背面及主要／次要肌群。從肌肉進入相關動作，再查看統計、容量圖與歷次組數。
- **同步**：訓練組先更新本機，再送到試算表。瀏覽器以 `localStorage` 保存暫存菜單、紀錄、編輯狀態、倒數與離線佇列，連線後可補送待同步組數。

## 架構與目錄

前端使用 HTML、CSS、原生 JavaScript 與 SVG，直接載入腳本，無套件安裝或建置步驟。動畫使用隨庫附上的 anime.js 4.5.0。後端為繫結 Google 試算表的 Apps Script 網頁應用程式。

| 路徑 | 用途 |
| --- | --- |
| `index.html`、`styles.css` | 頁面骨架、共用元件與響應式樣式 |
| `data.js`、`app.js` | 每週 Day A／B／C 課表、肌群對照、SVG 與互動 |
| `train.js`、`train-core.js` | 今日訓練、表單、倒數、同步，以及可獨立測試的資料邏輯 |
| `muscle-sheet.js`、`log.js` | 路由、肌群彈窗、容量圖與凍結的歷史資料 |
| `apps-script/` | 後端 `Code.gs` 與 V8、Asia/Taipei 等部署設定 |
| `vendor/` | 隨庫附上的第三方動畫程式 |
| `scripts/`、`tests/`、`.github/workflows/check.yml` | 靜態檢查、純邏輯和 Apps Script 模擬測試、GitHub Actions |

## 資料來源與格式

- 肌群圖的每週課表來自 `data.js`。今日訓練讀取 Google 試算表「健身紀錄 workout-log」的「菜單」。填寫方式見試算表「說明」分頁。
- 每完成一組在「紀錄」寫一列，包含日期、課表、動作、組號、重量、單位、每邊、次數、時間戳、備註、ID 和實際順序。實際順序表示當天第幾個開始做的動作。日期採 `YYYY-MM-DD`，不同機器保持不同名稱。
- iPhone 捷徑可呼叫 Apps Script 將每日步數寫入「步數」，網站隨菜單讀取步數，休息日也會顯示。網頁上的同步步數是重新讀取資料。
- `log.js` 保存截至 2026-12-07 的歷史紀錄，維持凍結。歷史結構以日期和 `day`（`A`、`B`、`C` 或 `other`）分堂，包含動作、組數與有記錄的跑步資料。每台機器以 `machine` 識別，組數用 `weight`、`unit` 與 `reps` 表示，單邊設 `perSide: true`。舊格式可用 `status: 'in-progress'` 標記未完成，欄位細節見檔頭。新紀錄寫入試算表，從歷史資料搬過去的 `legacy-` 紀錄在合併圖表資料時排除重複。
- 容量為每組重量乘次數後加總，排除熱身組與空槓。每邊重量乘二，同一機器混用磅與公斤時統一換算成公斤再繪圖。

## 本機開發與部署

```sh
python3 -m http.server 3000 --bind 127.0.0.1
```

從專案根目錄啟動，開啟 `http://127.0.0.1:3000/#today` 或 `/#map`。現有前端預設連到正式 Apps Script，測試寫入時應使用模擬端點或獨立試算表。

```sh
bash scripts/check.sh
```

CI 使用 Node.js 22、Python 3.12，在指向 `main` 的 PR 及推送到 `main` 時執行同一套檢查。

- **前端**由 GitHub Pages 從 `main` 的根目錄發布，`.nojekyll` 保留靜態部署方式。合併後以 Pages 部署狀態確認發布結果。
- **後端**獨立發布。由有權限的維護者在對應試算表的 Apps Script 專案更新 `apps-script/` 內容，並更新網頁應用程式部署版本。程式可透過 `setup()` 初始化缺少的工作表。前端呼叫的 `/exec` 由 `train.js` 的 `SCRIPT_URL` 設定，僅在部署網址變更時同步更新。GitHub Pages 不會代為部署 Apps Script。

協作規則見 [AGENTS.md](AGENTS.md)，介面規範見 [DESIGN.md](DESIGN.md)，重要改版見 [CHANGELOG.md](CHANGELOG.md)。
