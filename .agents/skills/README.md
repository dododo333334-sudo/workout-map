# 設計輔助 Skill 整合評估

workout-map 是以 GitHub Pages 發布的靜態網站，使用 HTML、CSS、原生 JavaScript、SVG 與現有的 anime.js。這次整合只加入本地設計指引。Codex、Claude 和 Antigravity 可依根目錄 `AGENTS.md` 直接讀取對應檔案，無需依賴工具自動辨識此目錄。

## 上游 Skill

| 來源與審查範圍 | 評估及採用方式 |
| --- | --- |
| [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/tree/3e3f09bd454a282ca9e23d13b6d9a427f97ad169/.claude/skills/ui-ux-pro-max) | 查看 Skill 說明、搜尋與輸出選項、腳本清單及 MIT 原授權。可採用無障礙、表單、手機互動、導覽及圖表檢查。上游提供本機 Python 搜尋及資料目錄，部分選項可建立或覆寫設計文件、預覽和變數。框架建議包含 HTML + Tailwind，與本站的原生 CSS 仍有差異。加入針對本站改寫的 [文字版 Skill](ui-ux-pro-max/SKILL.md) 和 [MIT 授權](ui-ux-pro-max/LICENSE)。 |
| [Anthropic Frontend Design](https://github.com/anthropics/claude-plugins-official/tree/c9308d8f85c0dd11919e9c9620743e5246980241/plugins/frontend-design) | 查看外掛目錄、外掛中繼資料、Skill 全文及該 Skill 的 Apache 2.0 授權。上游此目錄沒有執行腳本或掛鉤，設計方法與框架無關。保留依使用情境規劃、實作及自我檢討的方法，將色彩、字體、動態等選擇約束在既有介面規範內。加入改寫的 [文字版 Skill](frontend-design/SKILL.md) 和 [Apache 2.0 授權](frontend-design/LICENSE.txt)。 |

本次只納入上述兩份已審閱的改編文字及原授權。未執行上游程式，亦未引入搜尋資料庫、安裝器、外掛設定、掛鉤、遠端資源或瀏覽器腳本。審查結論僅涵蓋固定提交和此次採用的內容。若要擴大範圍或更新來源，應重新核對授權、指令、網路存取及檔案寫入行為。

## 元件與圖示

本次僅評估，未安裝這三項資源。

| 資源 | 授權與相容性 | 本專案建議 |
| --- | --- | --- |
| [shadcn/ui](https://github.com/shadcn-ui/ui) | MIT。主要元件以 React 和 Tailwind CSS 為基礎，部分元件依賴 Radix UI 或 Base UI。 | 可參考表單、對話框和鍵盤互動模式。維持原生元件，不引入 CLI 或修改建置方式。 |
| [Magic UI](https://github.com/magicuidesign/magicui) | MIT。元件與範例主要使用 React、Tailwind CSS 和 Motion。 | 可參考少量狀態回饋的設計。現有 CSS 和 anime.js 足以處理本專案動畫，保留減少動態選項。 |
| [Lucide](https://github.com/lucide-icons/lucide/blob/main/LICENSE) | 主要為 ISC，源自 Feather 的指定圖示另外附 MIT 條款。單顆 SVG 可以直接內嵌於 HTML。 | 三者中最容易與現有架構整合。有圖示需求時可審查後選取少量 SVG、保留對應授權及署名，維持按鈕的可讀名稱。 |
