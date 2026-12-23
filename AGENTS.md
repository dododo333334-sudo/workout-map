# AI 開發工作守則

適用於 Codex、Claude、Antigravity 及其他協作者，範圍為整個儲存庫。

## 開工前

1. 每次開工先閱讀 [README.md](README.md) 和 [DESIGN.md](DESIGN.md) 的相關設計規範。涉及既有行為或版本沿革時，再查 [CHANGELOG.md](CHANGELOG.md) 與相關提交。
2. 查看 `git status --short --branch`，確認目前分支、工作範圍與既有修改。以實際程式及測試核對文件描述。
3. 先確認需求涉及前端、試算表後端或部署哪一層。單純文件任務只修改文件。

## UI／UX 設計與前端美化

- 進行 UI 設計前，主動查閱 [UI 設計參考](UI_REFERENCES.md) 中的 Motion Primitives、Animate UI、Aceternity UI、Cult UI 和 React Bits。依本次操作情境挑選合適模式，簡述取捨。外站無法存取時，依本地摘要和 Skills 評估並註明限制。
- 進行 UI／UX 設計、介面審查、無障礙調整或互動改善前，必須閱讀並使用 [UI／UX Pro Max](.agents/skills/ui-ux-pro-max/SKILL.md)。
- 新增畫面、調整版型、視覺層級、字體、配色或動畫時，也必須閱讀並使用 [Frontend Design](.agents/skills/frontend-design/SKILL.md)。工具沒有自動載入 Skill 時，直接開啟對應的 `SKILL.md`。
- 以使用者要求與 [DESIGN.md](DESIGN.md) 為準。Skill 提供設計方法，沿用既有原生前端架構及資料流。套件或框架調整需另行確認範圍，勿執行未審查的上游命令。來源、授權及元件評估見 [設計輔助 Skill 整合評估](.agents/skills/README.md)。

## 修改界線

- 保留既有資料來源、路由、試算表欄位、資料格式與離線同步行為。改動 API、紀錄識別碼、單位、容量公式或名稱別名時，先確認相容性與使用者授權的範圍。
- `log.js` 的歷史紀錄截至 2026-12-07，維持凍結。新的訓練組數透過今日訓練寫入試算表。機器別名應指向同一台機器，不同機型或握把保留各自名稱。
- 以模擬資料或獨立測試試算表驗證新增、編輯和刪除。未經授權不得改動正式訓練紀錄、試算表結構或部署設定。
- 勿將密碼、API Key、權杖、憑證、私有試算表識別資料或測試用個人紀錄寫入程式、文件、提交或 PR。

## Git 與發布

- 保留使用者既有修改，提交前檢視差異，僅納入本次範圍。開發以最新 `main` 為基準使用獨立分支，透過 PR 審查。
- 取得明確授權後才推送、建立 PR、合併或發布。不得自行強制推送、重寫共享歷史或直接更新 `main`。合併會觸發 GitHub Pages 發布，確認 CI 與部署結果後才回報上線。

## 測試與文件

- 執行 `bash scripts/check.sh` 和 `git diff --check`。CI 使用 Node.js 22 及 Python 3.12。若未能執行某項檢查，回報實際限制。
- 修改 UI 或互動時，以 360–430px 手機寬度及桌面寬度檢查排版、鍵盤焦點、底部導覽與主要操作流程。改動同步、倒數或資料轉換時，驗證成功、失敗重試及相關邊界情況。
- 完成重要功能或設計改動後，同步更新對應文件。功能、架構與部署寫在 README，介面與操作規範寫在 DESIGN，重要使用者可見變更寫在 CHANGELOG。保留仍有價值的既有說明。
