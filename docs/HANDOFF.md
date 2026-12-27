# kr-gift-tax 接手紀錄

## 目標與使用情境

- **地區與分類**：`(A) 類硬法規地區限定`｜ISO 3166-1 alpha-2：`KR`（`data-region="KR"`）
- **目前版本**：`v001 · Beta`（已完成功能實作、離線打包與自動化驗收，**待 GH 發布員統一建倉發布**）
- **目標用戶**：在韓國規劃家族贈與（配偶 6 億、成年子女 5,000 萬、未成年子女 2,000 萬、父母 5,000 萬、其他親族 1,000 萬，以及直系尊親屬婚姻／生育 +1 億追加扣除）的居民與外籍人士，需要 100% 本機、免登入、手機單手即可試算 10 年累計免稅餘額與累進稅率。

## 施工前查核與適用條件

- 查核日期：2026-12-26（依 `C:\projects\webApp\AGENTS.md`、`webapp-kit/AGENTS.md`、`languages.md`、`publishing.md`、`docs/TASTE.md`）。
- 裝置優先順序：一般全裝置工具（行動裝置單手直向優先，桌機雙欄對照），無額外硬體／鏡頭／麥克風依賴。
- 語系例外依據：`languages.md`「(A) 類硬地區限定 App 免硬翻 18 語系 UI 豁免條款」與本案開發授權——產品內文 UI 採 `ko`＋`en`（其餘語系安全回退 `en`），`tools/directory-names.json` 維持全 18 語系簡短名稱並標示適用地區（Korea）。
- 分享歸類（R053）：帶參數試算工具，主操作區保留「複製摘要」與「分享」按鈕，輸出完整文字摘要與 `#` 片段參數連結。
- 破壞性操作防護（R099）：「清除／초기화」於 `#toast`（`popover="manual"`）提供 4 秒可點擊「復原／되돌리기」。
- 預覽編號：已執行 `node tools/prepare-preview.mjs`，版本為 `v001`（畫面顯示 `v001 · Beta by TaiOne`），`offline.html` 已同步產出。

## 檔案分工、資料保存、版本與快取機制

- `tax.js`：純函式計算核心（2026 韓國相續稅及贈與稅法 제53조·제53조의2·제26조·제69조），支援瀏覽器全域與 Node `require()` 單元測試。
- `locales.js`：`ko`／`en` 雙語字典與首選語系回退邏輯。
- `app.js`：UI 狀態管理、`localStorage` 安全讀寫（`kr-gift-tax.state`，`schemaVersion: 1`）、URL `#` 參數解析、Top-layer Toast＋Undo。
- `sw.js`：預快取所有本地靜態資源（含 `./tax.js`），隔離 `browser` 自動查版與 `manual` 安裝版手動更新。
- `tools/offline.mjs`：將 `tax.js`、`version.js`、`locales.js`、`app.js` 與 `style.css` 內嵌打包為單檔 `offline.html`（不含統計與歷史腳本）。

## 共用測試清單與 GitHub 公開目錄投遞狀態

- **Local 清單（`catalog.local`）**：已執行 `node tools/catalog.mjs --add kr-gift-tax` 登記並刷新。
- **GitHub 建倉與 Pages 狀態**：**待 GH 發布員統一建倉發布**（依最新共用產線規範與 `gh-throttle` 冷卻節流，本開發對話不直接搶建倉）。
- **公開清單標記資訊（供 GH 發布員／`webApps` 收錄使用）**：
  - `slug`：`kr-gift-tax`
  - `repo`：`peterkuo/kr-gift-tax`（public, Pages on `main` / `/`）
  - `url`：`https://peterkuo.github.io/kr-gift-tax/`
  - `region`：`KR`（`data-region="KR"`）
  - `beta`：是（`v001 · Beta`）
  - `18 語系名稱`：已填妥於 `tools/directory-names.json`

### GH 發布員一鍵補推與投遞指令

待 `node tools/gh-throttle.mjs wait` 允許建倉時，由 GH 發布員依序執行：

```powershell
# 1. 在 webapp-kit 取得冷卻門票並確認無阻塞
node C:\projects\webApp\webapp-kit\tools\gh-throttle.mjs acquire --wait 120 --owner gh-publisher

# 2. 進入 kr-gift-tax 建公開倉、推送 main 並啟用 GitHub Pages
Set-Location C:\projects\webApp\kr-gift-tax
gh repo create peterkuo/kr-gift-tax --public --description "Korea 10-Year Gift Tax Exemption & Progressive Bracket Calculator (100% local, offline-ready)" --source . --remote origin --push
gh api -X POST repos/peterkuo/kr-gift-tax/pages -f source[branch]=main -f source[path]=/

# 3. 投遞至 webApps 公開清單佇列
Set-Location C:\projects\webApp\webapp-kit
node tools/publish-app.mjs kr-gift-tax --publish --queue
```

## 本機預覽、測試與驗收結果

```powershell
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node C:\projects\webApp\webapp-kit\tools\stability-lint.mjs kr-gift-tax
node C:\projects\webApp\webapp-kit\tools\stability-smoke.mjs kr-gift-tax
node tools/smoke.mjs
```

- `tools/verify.mjs`：全數通過（含 2026 韓國贈與稅 5 種關係、婚育 +1 億、10 年累計與 기납부세액扣除、5 級累進稅率、3% 申報扣除、離線單檔與 SW 隔離）。
- `stability-lint.mjs kr-gift-tax`：0 error、0 warn。
- `stability-smoke.mjs kr-gift-tax`：5/5 關卡通過（clean-load、corrupt-storage、3 viewports overflow、offline-mode、rapid-clicks）。
- **實機待測項目**：iOS Safari 主畫面加入與 Android Chrome 安裝啟動、線上正式站 GoatCounter 入帳與 Pages 部署後跨裝置實測。

## 已知限制與下一步

- 本工具未涵蓋世代跳躍贈與加徵（30%／40% 세대생략 할증）、附負擔贈與（부담부증여）或不動產／未上市股評價規則，已於結果區與「？」明確提示免責。
- 下一步：由 GH 發布員統一建倉並投遞 `webApps` 公開清單佇列；日後由 `Beta` 轉正式版前再評估是否補齊 18 語系 UI 並執行 5 角色黑盒驗貨（Persona QA）。

## GitHub 發布紀錄（GH 發布員）
- **發布時間**：2026-12-26T09:34:29.302Z
- **GitHub 儲存庫**：https://github.com/peterkuo/kr-gift-tax（Public，分支 `main`）
- **Pages 來源**：`main` 根目錄（`/`）
- **正式網址**：https://peterkuo.github.io/kr-gift-tax/
- **發布版號**：v001
- **公關佇列**：已透過 `publish-app.mjs kr-gift-tax --sync --queue` 投遞至 `webApps` 待合批收錄。

- 2026-12-27 (v002): 依 R105/R154 補齊 `[hidden] { display: none !important; }` / `#toast:not(:popover-open):not(.show)` 防護，`stability-lint` 0 錯誤與 `stability-smoke` 8/8 通過。
