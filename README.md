# 每週訓練肌群圖

靜態頁面。開啟 `index.html` 即可查看今日訓練和肌群圖。

- 課表在 `data.js`。
- 訓練紀錄在試算表。`log.js` 是 2026-12-07 以前的歷史紀錄，已凍結，不要再加新的一堂。肌群圖點一塊肌肉會跳出相關動作，再點動作會畫出容量（重量 × 次數 × 組數）折線圖，讀的就是 `log.js`（歷史）加上試算表同步回來的紀錄。

## 加一筆訓練紀錄（只適用 2026-12-07 以前的歷史，現在新紀錄請記在試算表）

完整說明在 `log.js` 最上面。日期用 `YYYY-MM-DD`。`day` 是 `A`、`B`、`C` 或 `other`。同一台機器的 `machine` 要每次都寫成同一個字串；換機器就換名字，不要併在一起。重量用 `lb`（磅）或 `kg`（公斤），單邊加 `perSide: true`。

```javascript
{
  date: '2026-11-23',
  day: 'A',
  status: 'in-progress', // 練完就刪掉這行
  note: '',
  exercises: [
    { machine: '腿推機', sets: [ { weight: 270, unit: 'lb', reps: [10, 9, 9] } ] }
  ],
  runs: [
    { machine: '跑步機', distanceKm: 5.65, time: '47:12', pace: '8:21', avgHr: 146, zone: 'Zone 2' }
  ]
}
```

## 今日訓練（試算表）

- 網址：`https://dododo333334-sudo.github.io/workout-map/#today`
- 菜單和紀錄存在 Google 試算表「健身紀錄 workout-log」（Adam 的帳號）。Luna 在「菜單」分頁寫菜單，填法寫在試算表的「說明」分頁。
- 網頁每完成一組就寫一列到「紀錄」分頁（日期、課表、動作、第幾組、重量、單位、每邊、次數、時間戳、備註、ID、實際順序），記的是實際做的機器和重量。實際順序是這天第幾個開始做的動作。肌群圖的容量折線圖會把這些和 `log.js` 一起算；從 log.js 搬過去的列 ID 以 `legacy-` 開頭，不會重複顯示。
- 今日訓練不限順序；每個動作可以「換動作」（從網站機器名稱挑或自己打）、切 kg / lb 和每邊，也能加菜單上沒有的動作。
- 後端程式在 `apps-script/`（Apps Script 網頁應用程式），網址設在 `train.js` 最上面的 `SCRIPT_URL`。
- 純邏輯在 `train-core.js`，測試在 `tests/`，`bash scripts/check.sh` 會一起跑。
