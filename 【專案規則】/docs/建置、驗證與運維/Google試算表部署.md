# Google 試算表部署

網站使用同一個 Apps Script 專案的兩個部署。GitHub Pages 發布前端；Google 執行自己部署的腳本版本。私人試算表「球棒秤重」可維持僅本人存取。

| 部署 | 執行方式與存取權 | 網站用途 |
| --- | --- | --- |
| API 執行檔 | 僅限本人，由網站帶入本人授權的存取權杖 | 回傳表名供網站核對、同步及刪除木料、儲存與查詢秤重 |
| 網頁應用程式 | 以擁有者身分執行，任何人（含未登入者）可讀正式 `/exec` | 開啟網站時取得目前木料。公開回應只包含木料設定及其版本 |

## 要保留的程式與設定

- [testSheetConnection.gs](../../../apps-script/testSheetConnection.gs) 是網站登入流程的正式入口。它用指令碼屬性 `SPREADSHEET_ID` 開表並回傳真實表名。網站核對成功才開放管理功能。
- [sync.gs](../../../apps-script/sync.gs) 管理四個分頁、公開讀取、私人讀寫與重試核對。兩份腳本保留在 Git，同時放在 Google 的同一個指令碼專案。資料欄位和連結方式見[木料同步與秤重紀錄](../功能、資料與契約/木料同步與秤重紀錄.md)。
- [前端連線設定](../../../src/config/google-sheet.ts) 保存 OAuth 用戶端 ID、私人部署 ID、預期表名及公開網址。沿用原公開部署時可直接使用內建網址。要改讀另一個公開部署，可設定 GitHub Actions repository variable `VITE_MATERIALS_PUBLIC_URL` 後重新建置。試算表 ID 在 Google 的指令碼屬性設定，登入權杖只留在當次網頁記憶體。

## 首次建立或重建

1. 準備私人試算表，在 Apps Script 的「專案設定」加入指令碼屬性 `SPREADSHEET_ID`，值填網址中 `/d/` 與下一個斜線之間的試算表 ID。加入並儲存上述兩份腳本。
2. Apps Script 和網站 OAuth 用戶端使用同一個標準 Google Cloud 專案，啟用 Google Apps Script API。建立「網頁應用程式」OAuth 用戶端，授權 JavaScript 來源填實際 Pages 的來源（協定與主機名），需要本機登入時也加入實際本機來源及連接埠。個人 Gmail 採外部受眾；若在測試模式，將本人帳號加入測試使用者。網站要求 Google 試算表權限。詳見 [Google 的 API 執行條件](https://developers.google.com/apps-script/api/how-tos/execute)。
3. 在 Apps Script 建立上表的兩個版本化部署，將私人 API 部署 ID 與公開網頁應用程式的 `/exec` 分別對應到前端設定。公開端點依賴 `doGet` 的回傳範圍，私人寫入的權限由 Google API 部署限制。詳見 [Google 網頁應用程式](https://developers.google.com/apps-script/guides/web)。

## 更新原部署

1. 將有變動的 Git 版 `.gs` 更新到原 Apps Script 專案並儲存。若四分頁格式有變更，先備份有資料的分頁並對照腳本表頭。現行腳本遇到舊表頭會停止寫入。
2. 點「部署 → 管理部署」，選原本的 API 執行檔，按編輯，選「新版本」後部署。若更新了公開木料讀取或其共用欄位，同樣編輯原本的網頁應用程式，指向相應的新版本。沿用部署可維持原 ID 與網址。詳見 [Google 版本化部署](https://developers.google.com/apps-script/concepts/deployments)。
3. 用未登入的瀏覽器開網站，核對公開木料。再以本人登入，確認顯示「已連到試算表：球棒秤重」。如果只成功讀到表名，能確認的是私人連線；若這次改了資料契約，另在測試用試算表驗證儲存、重送與查詢。若只改前端畫面或 oz 輸入，送出的 g 與欄位契約相同，更新網站即可。

從編輯器執行成功但網站仍用舊行為時，先核對對應的正式部署版本。若訪客讀取失敗，核對公開網址和網頁應用程式存取權；若訪客可讀但本人登入失敗，核對 OAuth 來源、登入帳號、私人部署與表名。
