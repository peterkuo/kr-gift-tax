# kr-gift-tax 專案規則

此為獨立的 GitHub Pages Web App。先讀全域指示指定的共用庫，或相鄰的 ../webapp-kit/AGENTS.md 及其共用章節。無法存取時，讀 [完整規則快照](docs/WEBAPP-RULES.md)。本專案的具體例外優先。用繁體中文溝通。

- 每次施工先依共用開工流程檢查規範更新。已登記時從共用庫執行 `node tools/audit.mjs changes kr-gift-tax`，核對收件匣和適用範圍。無可靠基準時重讀完整原文。再按固定順序查本專案的 `README.md`、`docs/HANDOFF.md`、`docs/KNOWLEDGE.md`（**必先完整讀完第一層「願景／憲法／真人原話」與第二層「給人看的技術真相」，絕不擅改真人原話與憲法**）、`docs/RIGHTS.md` 和 Git 工作區；預設嚴格隔離不讀其他專案。保留既有修改。
- App 交付內容修改後先核對 `origin/main`，第一次預覽前執行 `node tools/prepare-preview.mjs` 編下一版並建置單檔，再跑 `node --test tools/verify.mjs`、共用庫 `stability-lint.mjs kr-gift-tax` 與 `stability-smoke.mjs kr-gift-tax` 確認通過。

## 本專案特有需求與分類

- **地區代碼與分類**：`(A) 類硬法規地區限定`｜ISO 3166-1 alpha-2：**`KR`**（大韓民國／South Korea）。公開清單 `webApps` 必須標記 `data-region="KR"`。
- **介面語系豁免條款（Beta / 80-20）**：依 `webapp-kit/languages.md`「(A) 類硬地區限定 App 免硬翻 18 語系 UI 豁免條款」，產品內文 UI（`locales.js`）僅維護目標國母語 **`ko`** 與 **`en`**（其餘瀏覽器語系依首選語系規則安全回退至 `en`）；`tools/directory-names.json` 仍須維持全 18 語系公開簡短名稱並標示適用地區（Korea / 韓國 / 한국）。待未來由 `Beta` 轉正式版前，若需補充 18 語系 UI 再行評估。
- **核心功能**：100% 本機試算大韓民國「상속세 및 증여세법」（遺產與贈與稅法，2026 基準）10 年累計贈與免稅額（配偶 6 億、成年直系卑親屬 5,000 萬、未成年 2,000 萬、父母等直系尊親屬 5,000 萬、其他親族 1,000 萬；直系尊親屬贈與之婚姻／生育 1 億追加扣除）與 5 級超額累進稅率（10%–50%）及 3% 準時申報稅額扣除。
- **法規免責聲明**：主結果區與「？」說明頁均須標示「僅供本機試算參考，非正式法律／稅務意見」及所依據法條（상속세 및 증여세법 제53조·제53조의2·제26조·제69조）。
- **分享定位（R053）**：屬於帶參數模擬工具（支援 URL `#rel=...&gift=...&prior=...&mb=...&fc=...`），主畫面提供「複製結果摘要」與「分享」按鈕，輸出可讀試算摘要與連結。
