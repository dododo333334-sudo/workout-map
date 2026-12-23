# 訓練誌 UI／UX 互動參考

先依 [DESIGN.md](DESIGN.md) 與[既有設計 Skills](.agents/skills/README.md) 確認操作需求，再按下表挑選相關案例。這些是設計參考，未安裝任何元件庫。以下皆為後續提案，沿用目前的原生 HTML、CSS、JavaScript。

## 按任務選案例

| 資源與推薦元件 | 適用情境與取捨 | 技術相容性 |
| --- | --- | --- |
| [Animate UI](https://animate-ui.com/) · [Button](https://animate-ui.com/docs/primitives/animate-ui/button)、[Checkbox](https://animate-ui.com/docs/primitives/radix-ui/checkbox)、[Tabs](https://animate-ui.com/docs/primitives/animate-ui/tabs)、[Dropdown Menu](https://animate-ui.com/docs/primitives/radix-ui/dropdown-menu) | 完成按鈕的按壓感與勾選、肌群圖 Day A／B／C 的選取指示、換動作選單的開關回饋。保留搜尋與鍵盤操作。 | 所選範例用 React，部分用 Radix UI。原生按鈕搭配 `:active`、既有選取屬性與 CSS 即可表達狀態。 |
| [Motion Primitives](https://motion-primitives.com/) · [Animated Number](https://motion-primitives.com/docs/animated-number)、[Transition Panel](https://motion-primitives.com/docs/transition-panel) | 步數更新、動作編輯區切換。只強調變動的數字或內容，保持欄位和按鈕位置穩定。 | React、Motion、Tailwind CSS。以等寬數字及短暫透明度變化重現，避免整頁滑動。 |
| [Aceternity UI](https://ui.aceternity.com/) · [Bento Grid](https://ui.aceternity.com/components/bento-grid) | 整理今日摘要與容量詳情的主次。桌面讓進度或圖表占較大區域，輔助數據靠側邊。手機依閱讀順序排列。 | React、Tailwind CSS、Motion。只取格線比例，用 CSS Grid 與既有 860px 斷點排版，省略動態背景與傾斜特效。 |
| [Cult UI](https://cult-ui.com/) · [Expandable](https://www.cult-ui.com/docs/components/expandable)、[Expandable Screen](https://www.cult-ui.com/docs/components/expandable-screen) | 教練建議的摘要與展開、肌群清單進入容量詳情的視覺連續性。收合時保留標題，返回時恢復焦點及捲動位置。 | React、shadcn/ui、Tailwind CSS、Motion。沿用原生 `details`／`summary` 與既有彈窗，避免重建整個編輯區。 |
| [React Bits](https://reactbits.dev/) · [Count Up](https://reactbits.dev/text-animations/count-up)、[Blur Text](https://reactbits.dev/text-animations/blur-text) | 僅在整堂完成時考慮一次性的總量變化或標題淡入，二選一。略過逐字模糊、每秒倒數翻動與輸入中的數字動畫。 | 兩例均依賴 React 和 Motion。原生文字先顯示最終值，裝飾用 CSS，讀屏只報一次結果。 |

## 目前網站的建議順序

1. **先區分完成與同步。** `train.js` 的 `popSet` 已有完成回饋，保留可立即撤銷的勾選。優先改善 `paintSync` 和備註旁的狀態提示，讓使用者分辨本機草稿、待同步與失敗重試。只有伺服器確認才提示同步成功，避免每次打字都跳動。
2. **讓切換後的位置更清楚。** 肌群圖只移動選取底線。今日訓練切換動作時只淡入新內容，維持橫向選單可見、鍵盤焦點穩定，快速連點以最後一次選取為準。
3. **減少找資料的捲動。** 用格線整理容量圖和統計，讓歷次組數接在圖下。教練建議沿用可收合區，展開時保留重量、次數及備註內容，避免觸控目標在手指下移動。
4. **數字效果最後評估。** 步數已有 `bumpSteps`，有重複提示就保留一種。休息時間維持即時可讀，計時、儲存與切換都不能等待動畫結束。

## 授權與查核範圍

本次直接連線五個官網均收到 HTTP 403，未實測線上示範或確認所有官網路徑。上表為推薦入口，以下列出實際查閱的文件與程式。授權以所連結版本的公開儲存庫為範圍，付費範本、圖像、字型與其他素材需另查。

| 來源 | 授權與使用界線 | 範例依據 |
| --- | --- | --- |
| Motion Primitives | [MIT](https://github.com/ibelick/motion-primitives/blob/120f64f6ca60348e251f929e9c81f11ccbe45eda/LICENCE.md)，複製程式或實質部分須保留版權與授權聲明。 | [數字](https://github.com/ibelick/motion-primitives/blob/120f64f6ca60348e251f929e9c81f11ccbe45eda/app/docs/animated-number/page.mdx)、[面板](https://github.com/ibelick/motion-primitives/blob/120f64f6ca60348e251f929e9c81f11ccbe45eda/app/docs/transition-panel/page.mdx) |
| Animate UI | [MIT + Commons Clause](https://github.com/imskyleen/animate-ui/blob/43ac1f4d356eb0c2fd162a45d0b4e735a948a5fb/LICENSE.md)，可整合至商用網站，須保留聲明。禁止單獨或打包銷售、再散布原樣元件。 | [按鈕與頁籤](https://github.com/imskyleen/animate-ui/tree/43ac1f4d356eb0c2fd162a45d0b4e735a948a5fb/apps/v2/content/docs/primitives/animate-ui)、[勾選與選單](https://github.com/imskyleen/animate-ui/tree/43ac1f4d356eb0c2fd162a45d0b4e735a948a5fb/apps/v2/content/docs/primitives/radix-ui) |
| Aceternity UI | **官方元件授權未確認**。只觀察版面與資訊層級，不複製程式、素材或模板。第三方範例的授權不能代表原站。 | [shadcn 技術目錄](https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/directory.json)、[第三方 Bento Grid 實例](https://github.com/adrianhajdin/portfolio/blob/aa3fc6de5066925313070cbb5bdce9d85cc89241/components/ui/BentoGrid.tsx) |
| Cult UI | [MIT](https://github.com/nolly-studio/cult-ui/blob/d71b1428b811c2779d46ea41b7ef8c9f9c9991c2/LICENSE.md)，複製程式或實質部分須保留版權與授權聲明。 | [展開卡片](https://github.com/nolly-studio/cult-ui/blob/d71b1428b811c2779d46ea41b7ef8c9f9c9991c2/apps/www/content/docs/components/expandable.mdx)、[展開畫面](https://github.com/nolly-studio/cult-ui/blob/d71b1428b811c2779d46ea41b7ef8c9f9c9991c2/apps/www/content/docs/components/expandable-screen.mdx) |
| React Bits | [MIT + Commons Clause v1.0](https://github.com/DavidHDev/react-bits/blob/4c8848811a1add254042c81babee510492d962b2/LICENSE.md)，可整合至商用網站，須保留聲明。禁止銷售、再授權或再散布元件本身，含移植版及套裝。 | [數字](https://github.com/DavidHDev/react-bits/blob/4c8848811a1add254042c81babee510492d962b2/src/content/TextAnimations/CountUp/CountUp.jsx)、[文字](https://github.com/DavidHDev/react-bits/blob/4c8848811a1add254042c81babee510492d962b2/src/content/TextAnimations/BlurText/BlurText.jsx) |

## 實作與驗收

- 從操作目的自行設計。優先用 CSS 的 `transform`、`opacity`，需要協調時才用原生 JavaScript 或既有 anime.js。每次操作只留一個主要提示，避免重複播放、持續重繪及額外網路請求。
- CSS 沿用 `@media (prefers-reduced-motion: reduce)`，今日訓練的 JavaScript 沿用 `motionOn()`。減少動態時直接顯示終態，保留文字、勾選、焦點與錯誤提示。
- 在 360–430px 手機與桌面檢查連點、單手捲動、鍵盤及減少動態。觸控目標以至少 44×44px 為原則，操作不依賴滑鼠懸停。確認軟鍵盤、休息條及底部導覽不遮擋目前欄位。
