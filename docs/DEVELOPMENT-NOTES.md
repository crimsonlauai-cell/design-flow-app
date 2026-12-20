# Design Flow 開發筆記

由零到 beta 上線嘅完整記錄 —— 做過咩決定、點解咁做、撞過咩板、學到咩。

寫畀三種人睇：日後接手嘅公司 IT、返嚟改嘢嘅自己、以及需要理解點解某段 code 「明明可以簡單啲」
但偏偏唔簡單嘅任何人。

**現況**：約 13,200 行 JS/JSX。私有 repo `crimsonlauai-cell/Design-Flow`，
beta 部署喺 `design-flow.crimsonlau-ai.workers.dev`。

---

## 0. 起點：點解要重做

前身係 `Design-flow-control`，一個 13-STEP 線性雛型。用落發現一個根本問題：**入則流程唔係線性嘅。**

Internal Review 同 Submission Design 會來回循環好多次；顧問意見返嚟之後又要改圖再入。用 13 個
順序步驟去表達，實際操作時就要不停「返轉頭」，而每次返轉頭都令之前嘅步驟狀態變得曖昧。

重做嘅核心決定：**三個 Stage 之間嚴格順序，Stage 入面嘅子步驟完全非線性。**

```
Stage 1 Design（內部）→ Stage 2 Submission（顧問）→ Stage 3 Authority（法定）
```

Stage 之間靠「完成日期」呢個節點閂門 —— 上一個 Stage 冇記錄完成日期，下一個唔會解鎖
（`lib/stageMachine.js`）。Stage 入面就完全唔管，愛點循環都得。呢個分野令狀態機夠簡單去講得清，
同時夠鬆去容納真實工作流程。

---

## 1. 技術選型

| 決定 | 理由 |
|---|---|
| **React 19 + Vite 6** | 團隊已有經驗，build 快，dev 體驗好 |
| **Tailwind 3** | 唔想維護 CSS 檔案；設計語言直接寫喺 markup |
| **Zustand 5**（唔用 Context） | 前一個項目用 Context 管跨切面狀態，boilerplate 多、re-render 難控。Zustand 一個 store 搞掂，selector 精準訂閱 |
| **date-fns + 自寫 `lib/dates.js`** | 見 §7 嘅時區陷阱 |
| **GAS Web App + Google Sheets + Drive** | 公司已經全面用緊 Google Workspace，零額外採購、零伺服器維運 |

### 最重要嘅一個結構決定：`StorageProvider`

後端唔係直接寫入 component，而係收喺 `src/services/storage/` 一個介面後面：

```
StorageProvider (介面：uploadDocument / fetchDocument / saveState / loadState)
├── GoogleDriveProvider   （GAS + Sheets + Drive）
└── LocalProvider         （IndexedDB）
```

當初做呢層抽象嘅理由係「將來可能換 DMS」。**結果佢喺兩個完全預料唔到嘅場合救咗成個項目**：

1. Beta 部署（§12）—— 唔填一個環境變數就變成完全隔離嘅沙盒，零改動
2. 交接畀公司 IT —— 佢哋只需要加一個 provider 接公司 DB，UI 一行都唔使改

教訓：**抽象層嘅價值唔一定喺你當初諗嗰個用途上兌現。**

### GAS 嘅一個具體技巧

前端打去 GAS 用 `Content-Type: text/plain` 而唔係 `application/json`。原因：`application/json`
會觸發 CORS preflight（OPTIONS 請求），而 Apps Script Web App 唔識回應 OPTIONS，直接失敗。
用 `text/plain` 屬於 simple request，冇 preflight。Body 照樣係 JSON 字串，GAS 嗰邊自己
`JSON.parse`。

---

## 2. 記錄流：append-only，狀態靠推導

所有操作寫成**不可變紀錄**，每條帶 author / role / timestamp / version：

```js
RECORD_TYPES = {
  VERSION, INCOMING, COMMENT, REPLY, COMPLETION,
  DEADLINE_CHANGE, APPROVAL, OUTCOME, RESUBMISSION
}
```

**所有衍生狀態都係 derive，唔係 mutate。**「而家喺邊個 Stage」、「逾期幾多日」、「最終結果係咩」
全部由記錄流即場計出嚟（`lib/stageMachine.js`、`lib/submissionStatus.js`、`lib/sla.js`）。

好處喺後來體現得好明顯：Dashboard 嘅 KPI 唔可能同記錄不一致，因為佢哋根本係同一個來源。

### 版本編號永不倒退

`D0` → `D1` → `SD1` → `R1` → `F1`。就算刪咗一個版本，下一個仍然係接住最大值加一。呢個係審核要求：
版本號係歷史證據，唔係計數器。

---

## 3. Save Gate：一個已經蝕過一次嘅教訓

**原本嘅設計係揀完檔案即刻上傳。** 用真實資料行一轉之後即刻發現問題：揀錯檔案 → Drive 已經有咗
一份垃圾 → 記錄流已經有咗一條紀錄 → 要清理兩邊。

而且我當時查落去發現情況比報告嘅更差：連留言附件都係即揀即傳。

改成：**揀檔案只係 staged，撳 Save 先真正寫入。** 全部上傳位置一致執行，包括留言附件。

Staged 狀態喺 UI 用虛線框 + 琥珀色「Not saved yet」badge 標示，可以直接移除。

> 呢條規則寫咗入 `CLAUDE.md` 嘅 house rules，因為佢已經蝕過一次。

---

## 4. 權限與刪除

### 誰改得

原本任何身份都可以改任何嘢。改成：**只有上傳／輸入者本人或 Admin**（`lib/permissions.js`
嘅 `ownsRecord`）。理由簡單 —— 記錄流係審核文件嘅底稿，唔可以畀人隨便改人哋嗰行。

### 刪除唔會真删

討論過「網頁刪除是否真係刪 Drive 檔案」。結論係**唔好**，改用 **Flag for cleanup**：

- 刪除 = 標記待清理，紀錄仍然存在但標示咗
- 進入 **Cleanup Queue**，**只有 System Admin 見到**
- 由 Admin 覆核先真正處理

一份審核文件唔應該有辦法「唔小心」消失。

---

## 5. Outgoing Register：由 Excel 逆向工程

公司原本有一份人手填嘅 Excel。做法係**讀返份真表，逆向出佢嘅規則**，而唔係自己諗一套。

結構：**一個 Issue 一個直行，一張圖／報告一橫行，格入面係嗰次發出時該圖嘅 Revision。**

Issue 編號按 sheet 分開排（`models/outgoingRegister.js`）：

| Sheet | 前綴 |
|---|---|
| Report | `R` |
| Foundation | `F` |
| Pile Cap | `PC` |
| ELS | `E` |
| Steel Platform | `S` |
| Hoarding | `H` |

### 驗證方法：重播真實資料

寫完 `applyIssue()` 之後，攞公司真實嘅 Foundation F1–F8 人手填表，逐個 issue 重播入去，
同原表對比 —— **輸出逐字元一致，連行序都一樣**。

呢種驗證方式比寫單元測試更有說服力，因為佢證明嘅唔係「我嘅邏輯自洽」，而係「我嘅邏輯同人手做法一致」。

### 兩處刻意同 Excel 唔同

1. **Issue 編號可以撳**，直接開返嗰次發出嘅檔案 —— 紙本做唔到嘅嘢
2. **刪走「Issue To / Name / Copies」整塊** —— 實際冇人用

---

## 6. 讀圖：文字層優先，掃描件用 vision 補上

原本嘅構想係用本機 vision model 睇圖抽圖號同 Revision。實際用真實 R1 圖則對比：

| 方法 | 準確度 |
|---|---|
| Vision model 睇成張圖 | 3 / 6 |
| **pdf.js 抽文字層** | **6 / 6** |

所以文字層行先。但呢個對比**有個隱藏前提**：SCL 當時畀嘅係 CAD 直出、有文字層嘅 PDF。
真實運作會遇到掃描件，冇文字層，抽出嚟一片空白。呢個缺口喺 2026-08-01 補返（見下）。

### 補上 vision fallback，同途中推翻嘅一個結論

原本以為 vision 輸咗係因為模型唔夠力。重新量度先發現**真正嘅變數係裁切**：

| 送咩落模型 | 準確度 |
|---|---|
| 成張 A1 圖，1400px | 3 / 9 |
| 成張 A1 圖，2000px | 2 / 9 |
| 右邊直欄 | 5 / 9 |
| **右邊直欄下半部** | **32 / 33** |

A1 圖縮到模型食得落，title block 就糊成一撻。「vision 輸畀文字層 3/6 vs 6/6」實際上量度緊
嘅係「餵成張圖」呢個做法，唔係模型能力。

### Title block 位置唔固定

SCL 指出：一般喺右邊直行排列，但橫放嘅 A1/A0 有少部分放喺下方。所以唔可以寫死一個裁切位。
做法係按常見程度**順序試候選區域**，命中就記住位置畀後續頁用 —— 同一套圖共用一個圖框範本，
所以第二頁之後通常一次呼叫搞掂。

### 兩個唔可以慳嘅安全機制

實測揭露咗兩件事，直接決定咗設計：

1. **送一個冇圖框嘅區域畀佢，佢有機會照吹。** 5 次入面 1 次作咗個 `TYP. 10` 出嚟。所以唔可以
   淨係信模型自己講 `found: true`，要加格式閘（冇空格、有數字）。
2. **同一個清晰圖框讀三次，可以得三個唔同答案**（`FD-08` / `0D-08` / `DF-08`）。所以每頁取樣
   三次投票，而且**所有 vision 讀出嚟嘅行一律標記 `needsReview`** 並顯示一致度。
   一個作出嚟嘅圖號絕對唔可以就咁寫入 ISO 9001 登記表。

另外加咗前綴一致性檢查：十張 `FD-xx` 入面有一張 `0D-xx`，標示出嚟但**唔自動改** —— 猜一個
「修正」只係換個方向犯同一個錯。

### 圖紙方向：唔止「右邊定下方」

SCL 進一步指出：所謂右邊／下方係以 A1/A0 橫放為基準，但實際上傳時每頁擺放角度都可能唔同。
唔處理嘅後果唔係「讀唔到」咁簡單 —— 實測同一張圖轉向之後：90° 拒絕、180° 拒絕、
**270° 作咗個 `BD 34080822` 出嚟**。

做法係喺區域 cascade 外面再包一層角度 cascade。第一版**四頁全部搵到圖框，但打橫嗰兩頁讀成
`F103`、漏咗 revision**。記錄低實際揀咗邊個角度之後，真相清楚咗：**唔係模型讀唔到轉向圖，
係 cascade 揀錯角度**——打橫頁沿用咗上一頁嘅 0°，喺錯角度下模型仍然吐咗個似樣嘅 `F103`，
過咗格式閘，搜尋就此停止。

**係我自己加嘅「記住上一頁角度」優化反噬**，而且正正喺 SCL 警告嗰個情況（逐頁方向唔同）下反噬。

修正：**只有全票通過（3/3）先即刻採用**；2/3 只當候選，繼續試其餘角度，最後揀最高票。
重測：**四頁全部正確，`FD-03` / rev `E` / 3/3**，揀嘅角度分別係 0/270/180/90。39 秒
（比之前貴 11 秒，但只有讀得唔穩嘅頁先付呢個錢）。

> 教訓：一個「加速」嘅捷徑，如果會令搜尋提早收貨，就唔係加速，係改變咗答案。

途中修正咗一個自己嘅錯誤：**旋轉方向慣例搞反咗**。用 `set_rotation()` 交叉驗證先發現，一張以
`rotate=90` 掃入嘅圖需要嘅修正係 **+90 而唔係 270**。呢個錯令我一度判定「模型答錯」，但佢其實
答啱咗；亦令一個用手寫矩陣做嘅測試得出「locate 探測完全無用」呢個錯誤結論。
**幾何唔啱，所有基於佢嘅量度都係垃圾。**

另外要留意：由 PDF 攞內嵌 bitmap 會**忽略圖片喺頁面上嘅擺放矩陣**。角度 cascade 會補救返正確性，
但代價係慢。造測試檔時亦要小心 —— 用 `insert_image(rotate=90)` 只係改咗擺放矩陣，內嵌圖仍然係
正的，**測唔到真實掃描件**；要將旋轉燒入像素先算數。

### 效能：兩次都係踩同一個坑

第一版每個裁切都叫一次 `page.render()`，一頁最多 12 次，**一頁掃描件超過 90 秒**。
改成整頁 render 一次再裁 —— 仍然超過 100 秒。

真正嘅答案係：**掃描頁本身就係一張圖，根本唔使重新光柵化。** 用 `getOperatorList()` 搵
`paintImageXObject`，再由 `page.objs` 攞返嗰個 `ImageBitmap`：**604 毫秒**，而且係原生
4967×3509 解析度，比重新畫更清。

最終實測：3 頁真實掃描件（150dpi JPEG）**14 秒，9/9 欄全對**；有文字層嗰份 11 頁**0 秒**，
`usedVision: false`，一行都冇被標記 —— 冇回歸。

> 教訓：兩次都係「攞錯咗一個貴嘅原語去做本來唔使做嘅嘢」。落手優化之前，先問「呢步係咪
> 根本唔需要」。

### 一個查咗好耐嘅 bug：`/Rotate 270`

有一頁圖抽出嚟嘅文字位置完全錯亂。原因係 **pdf.js 嘅 `getTextContent()` 唔理會頁面旋轉**，
回傳嘅係未旋轉嘅 user space 座標。

查嘅過程仲有個陷阱：我用 Python 嘅 pdfplumber 做交叉驗證，佢**自動幫你正規化旋轉**，所以
重現唔到問題，白白繞咗一大個圈。

解法：用 `page.getViewport({ scale: 1 }).transform` 轉換座標。要留意 **viewport 嘅 y 軸係向下增長**，
同 user space 相反。

---

## 7. 幾個踩過嘅坑

### 日期：`toISOString()` 喺香港會差一日

`new Date('2026-08-01').toISOString()` 喺 UTC+8 會變成前一日。全部日期處理集中喺 `lib/dates.js`，
用本地時間格式化。**唔准喺其他地方直接用 `toISOString()` 攞日期。**

### Ollama 回傳空白：`think: false`

`gemma4:12b` 預設會先思考再答。我哋設咗 `num_predict: 80`（因為只要一句短語），結果
**成個 token 預算畀思考食晒，回應係空字串**，`done_reason: "length"`。

加 `think: false` 之後正常，而且快咗大約一倍。呢個 trap 寫咗喺 `lib/summarise.js` 嘅註釋入面，
因為淨係睇 code 完全睇唔出。

### DOCX / XLSX：零依賴解 ZIP

Office 檔案本質係 ZIP。原本諗住裝 JSZip，後尾發現瀏覽器原生就有
`DecompressionStream('deflate-raw')` —— 手動解析 ZIP central directory 再解壓每個 entry，
**唔使加任何依賴**。（`lib/materialRead.js`）

### Report 同 Drawings 撈埋咗

Outgoing Register 一開始由「上傳」呢個動作觸發，但 Report 同 Drawings 用同一個觸發點，
結果上傳 drawings 會連 Report 嗰張表都更新。

改成兩張表**獨立剔選、獨立日期**。同時要清理已經產生嘅 3 行錯資料 —— 靠 `fileName` 為空
呢個特徵識別出嚟。

### 快取覆蓋新資料

`OutgoingRegisterSheet` 有一句 `if (loaded) return;`，令已經開過嘅分頁永遠唔再驗證，
而佢**撳 Save 時會用舊資料覆蓋伺服器上較新嘅版本**。改成永遠重新驗證 + dirty guard。

### 重複讀 AI 產生重複行

「Read materials with AI」重複撳會累積到 13 行重複。原本用 filter 比對，好脆弱。
改成用 `incomingId` 做 key 嘅冪等 `mergeMaterialRows()`。

### 「Maximum update depth exceeded」

`const submissions = submission ? [submission] : []` —— 每次 render 都係一個新陣列，
放咗入 dependency list 就無限迴圈。改成直接用個 prop。

### 一個過闊嘅正則污染咗 15 個檔案

做無障礙優化時寫咗個加 `aria-label` 嘅正則，佢**連 React 嘅 `title` prop 都比中**
（`GlassCard`、`Modal`），仲入埋 `subtitle` 文字入面，一次過改壞 15 個檔案 72 處。
全部還原，改成只比對 `<button>` 標籤先重做。

> 教訓：批量改寫之前，先喺一個檔案上驗證正則嘅比對範圍。

---

## 8. 列印：兩個 CSS 關鍵

ISO 文件要印 A4，撞到兩個問題：

1. **內容太長分頁時，第二頁冇標題。** CSS 冇「每頁重複某個 div」呢種原語 —— 但
   `<thead>` 有。將標題包成表格 `thead`，瀏覽器會自動每頁重印（`components/audit/PrintableSheet.jsx`）。
2. **Chrome 自己會加頁首頁尾**（網址、日期、標題）。`@page { margin: 0 }` 可以消除，
   再用容器自己控制邊距。

另外將原本嘅「固定頁碼」概念拆走 —— 由 Excel 搬過嚟嘅 Page 1/2/3/4 分類唔適合網頁，改成
按內容組裝，Design Change 每條 submission 一張。

---

## 9. Checklist：由 Excel 程式化生成

`models/checklistTemplates.js` 係**由公司真實 Excel 程式化生成**（Foundation 96 項 /
Pile Cap 38 / ELS 61），措辭同次序同正式表格逐字一致。項目 id 編碼咗 sheet + 行 + 欄。

> **呢個檔案唔好人手改。** 要改就改生成程序再重新生成。

規則：只有 Foundation / Pile Cap / ELS 三類有 checklist；每條 submission 一張；
同類第二次起自動抄上一份已填版本。

---

## 10. Dashboard KPI：由寫死 0 到真數據

Dashboard 嘅指標一直寫死 `= 0`，註釋仲寫住「wired to zero」。用戶指出「Completed Submissions
一直係 0」—— 完全成立。

改成 `lib/dashboardMetrics.js`，全部由記錄流推導。因為狀態本身就係 derived，呢個改動好直接。

---

## 11. 領域建模：一次遲來但值得嘅梳理

項目做到後期，同用戶逐個詞釐清，寫成 `CONTEXT.md`（28 個詞，五組）同 `docs/adr/`。

最重要嘅幾個釐清：

| 分辨 | 內容 |
|---|---|
| **Package 永遠唔會「完成」** | 只有 Submission 會到終局。Package 一直裝住新嘅 submission |
| **Approved ≠ Concluded** | Approved 係當局批准；Concluded 係到咗任何終局、時鐘停止。被拒同撤回一樣係 concluded |
| **Withdraw and Resubmit 唔會令 submission 完結** | 同一條 submission 繼續行，重新開始法定時鐘，保留全部歷史 |
| **Issue ≠ Version** | Register 直行 vs 文件版本，兩條獨立序列，撞名（都叫 `R1`）純屬巧合 |
| **Approval Record → Approval Register** | Register = 受控 ISO 矩陣文件；Record = 記錄流一條紀錄。原本個名兩者撈埋 |

### Submission 號碼：ADR 0001

號碼係**幢樓**同當局之間嘅歷史，唔係我哋做過幾多次：

- **只有 Approved 之後號碼先遞增。** 被拒／撤回之後係同一個號碼嘅另一次 attempt（「5th Amendment (2nd attempt)」）
- **起始號碼係承繼返嚟。** 接手其他行家嘅工程，我哋第一次 submit 可以已經係 2nd Amendment

推論：唔可以當號碼係唯一鍵、唔可以自動遞增、唔可以驗證「下一條一定係下一個號」。
數 Approval 有意義，數 Submission 冇 —— 因為重試會令佢虛高。

### 按詞彙表改咗嘅 code

1. `isPackageComplete` → `isSubmissionConcluded`
2. `finalStatusOf()` 唔再默認 `'Approved'` —— 冇記錄結果 = Unknown，唔可以當批咗。
   **呢個係呢個檔案唯一絕對唔可以犯嘅錯：聲稱當局批咗一樣佢冇批嘅嘢**
3. UI「Package Completed」→「Submission Concluded」，顏色跟實際結果而唔係一律綠色
4. Dashboard「Completed」→「Concluded」，補上 approved 分項
5. Approval Record → Approval Register（三個檔案改名）—— **但 storage key `<projectId>/approvals`
   刻意保持不變**，保住資料相容
6. 加 attempt 支援，同時修正 `lib/naming.js` 一個未爆嘅陷阱：`subToken()` 原本會令 1st 同 2nd
   attempt 都變 `Amd5`，兩份唔同 submission 產生**完全相同嘅檔名**

> 教訓：領域建模應該早啲做。上面第 6 項係一個潛伏咗好耐、遲早會爆嘅 bug，係梳理詞彙時
> 順手發現嘅 —— 唔係靠測試搵到。

---

## 12. Beta 發佈

### 目標同約束

同事測試用，收流程同 UI 意見。正式上線會交公司 IT 接公司 DB、員工名冊同登入權限。

**所以呢邊唔起 auth。** 起咗都係將來被拆走嘅工。

### 第一版方案：沙盒（後來推翻咗，但機制值得記住）

`src/services/storage/index.js` 見唔到 GAS URL 就自動用 `LocalProvider`（IndexedDB）。
Beta 一開始就係咁部署 —— 每個測試者一個獨立沙盒，掂唔到真實 Drive／Sheet，因為冇共用後端
所以連 auth 都唔使起。

**機制核心：Cloudflare 喺乾淨容器 build，`.env` 係 gitignored，所以變數自然係空。**

實測驗證過（唔係推論）：正常 build 嘅 bundle 入面搵到 `AKfycb…`，沙盒 build 搵唔到；
dev build 顯示 P4013 有 3 packages / 6 submissions，沙盒版顯示 0。

### 最終方案：共用真實後端

SCL 喺沙盒版已經上線之後推翻咗上面嘅決定。理由成立：**沙盒模式下每個人各自為政，
測試唔到協作**（誰改得、誰見到、register 點樣累積），而呢啲正正係要試嘅嘢。
測試者係公司同事，收完意見佢會人手清走測試內容。

於是 `.env.production` 加返 `VITE_GAS_API_URL` 同 `VITE_DRIVE_ROOT_FOLDER_ID`。

兩個代價，事前明確講咗而佢接受：

1. **GAS URL 會印喺公開 bundle 入面。** 任何有 beta 連結嘅人都攞得到，可以繞過個 app 直接
   對 Drive 同 Sheet 讀寫。公開 SPA 藏唔到秘密 —— 結構性限制，唔係實作問題。
2. **測試者共用一個後端**，會互相見到同互相改，出錯即刻落喺真實資料上。

> **緊急回退**：刪走 `.env.production` 嗰兩行再 push，部署即刻變返獨立沙盒。呢個係
> kill switch。

> 呢一段刻意保留咗被推翻嘅第一版方案，因為交接時 IT 好可能需要同一個沙盒機制去做 staging。

### 部署

- Repo **必須 private** —— `Resource/Audit Doc/` 有真實 ISO 文件，`src/data/` 有真實同事同客戶姓名
- Cloudflare **Workers**（dashboard 已經轉咗 Workers-first，唔再係 Pages）
- `wrangler.jsonc` 宣告一個 assets-only Worker 服務 `./dist`；冇佢 `npx wrangler deploy` 會失敗
- App 用 HashRouter，所以唔需要 server-side rewrite

> ⚠️ `VITE_GAS_API_URL` 呢個變數就係「沙盒／真實後端」嘅唯一開關。**加咗 = 寫入真實 Drive
> 同 Sheet**（現時嘅狀態，刻意嘅）；**刪走 = 每個瀏覽器獨立沙盒**。改之前要清楚自己想要邊樣。

### 一個部署後先發現嘅限制

`http://127.0.0.1:11434`（Ollama）**由 https 網站打唔到** —— 瀏覽器喺請求發出之前就攔截。
本機 dev（`http://localhost:5175`）冇呢個限制，所以之前一直冇察覺。

實測確認：同一部機 `curl` 打 Ollama 回 200，但由部署好嘅頁面 fetch 同一個地址 →
`Failed to fetch`。

影響範圍比預期窄好多 —— 全 codebase 只有 `DesignChangeSheet.jsx` 用 Ollama。
圖則抽取、上傳、記錄流、Register、Checklist、列印全部唔受影響。

處理：將 endpoint 改成可設定（localStorage override → `VITE_AI_ENDPOINT` → 本機預設），
咁樣換一個有 HTTPS 嘅模型端點就唔使改 code。**刻意同 `VITE_GAS_API_URL` 分開兩個變數** ——
接駁遠端模型唔應該同時接駁真實 Drive。

---

## 13. 開發過程本身嘅幾條教訓

### 「Build 綠燈」唔代表個 app 行到

試過漏咗一個 import，`npm run build` 完全綠色通過，開頁面白畫面。缺失 import 同 render loop
只會喺 runtime 爆。

**寫咗入 `CLAUDE.md`：改完一定要開頁面睇，先可以話「做好咗」。**

### Vite HMR 會靜靜雞揸住舊 module

改動中途 reload 失敗，HMR 會保留舊 module，令你以為改動冇生效。試過因為咁查咗好耐 —— 
實際上 dev server 已經送緊新 code，係瀏覽器揸住舊嘅。

**唔見改動，先硬重載（Ctrl+Shift+R）再 debug。**

### 用測試替身，唔好污染真實資料

驗證 AI 讀取流程時，用 stub 咗嘅 `fetchDocument` + 記憶體內注入紀錄嚟測，
**冇喺用戶真實 Drive 產生任何測試檔案**（purge 功能唔會刪 Drive 檔案，所以污染咗就要人手清）。

### 「優化 UI」要分清做咗咩

做過一輪 UI 優化之後，用戶講「完全感覺唔到有任何美化」。**批評成立** —— 我做嘅係無障礙、
cursor、focus-visible、reduced-motion，全部係正確性同可用性，冇一樣係視覺。

之後先真正做視覺：KPI 卡進度條、髮絲線、tabular-nums、專案卡完成度、三階段 stepper、
逾期日數對齊。

> 教訓：講「優化」之前，講清楚優化緊邊個維度。

---

## 14. 交接畀公司 IT 嘅重點

### 要換嘅嘢

1. **加一個 `StorageProvider`** 接公司 DB —— `src/services/storage/` 加一個檔案，
   實作四個方法（`uploadDocument` / `fetchDocument` / `saveState` / `loadState`），
   喺 `index.js` 揀佢。**UI 一行都唔使改。**
2. **接公司員工名冊** —— 目前身份係 `store/useStore.js` hardcode + 一個下拉選單，
   冇任何驗證
3. **接登入同權限控制** —— `lib/permissions.js` 嘅規則（誰改得、誰刪得）可以保留，
   只需要將「currentUser 係邊個」換成真身份
4. ~~**AI 撮要搬去 server 端**~~ —— 2026-12-18 已完成：全部 AI 經 `/designapi/ai` 用 IT 嘅 Qwen，key 只喺 server

### 唔好郁嘅嘢

- `models/checklistTemplates.js` —— 由 Excel 生成，人手改會同正式表格脫節
- storage key `<projectId>/approvals` —— 改咗舊資料讀唔返
- `lib/dates.js` —— 唔好圖方便用 `toISOString()`
- `lib/summarise.js` 嘅 `think: false` —— 拎走會回傳空字串
- Save gate 同 Cleanup Queue 嘅設計 —— 兩者都係為咗保護審核紀錄，唔係多餘嘅步驟

### 文件位置

| 文件 | 內容 |
|---|---|
| `CONTEXT.md` | 領域詞彙表 —— **改 code 前應該先睇** |
| `docs/adr/` | 架構決策紀錄 |
| `CLAUDE.md` | 專案導覽 + 已經蝕過一次嘅 house rules |
| `docs/USER-MANUAL.md` | 使用者手冊 |
| `docs/agents/` | Agent 工作流（issue tracker、domain docs、triage labels）|
| `gas/Code.gs` | Apps Script Web App。**改 scope 要開新 deployment，唔係 update** |

---

## 附錄：主要模組

```
src/
├── models/          領域模型
│   ├── schema.js              3-Stage 狀態機、角色、記錄類型、SLA 規則
│   ├── outgoingRegister.js    發出登記矩陣（純函數，畀 approvalRegister 重用）
│   ├── approvalRegister.js    批准登記矩陣
│   ├── checklist.js           BD 檢查表
│   ├── checklistTemplates.js  由 Excel 生成 —— 唔好人手改
│   └── designChange.js        DQP Design Change 頁
├── lib/             純邏輯（優先放呢度，唔好放 component）
│   ├── stageMachine.js        Stage 閂門、submission 是否 concluded
│   ├── submissionStatus.js    統一嘅「呢條 submission 去到邊」
│   ├── sla.js                 法定期限計算
│   ├── dates.js               本地時間日期處理 —— 一定要用呢個
│   ├── naming.js              Drive 資料夾層次 + 檔名
│   ├── permissions.js         角色能力 + 擁有權
│   ├── aiModel.js             AI 呼叫，經 /designapi/ai 用 IT 嘅 Qwen（撮要、讀圖、讀封面共用）
│   ├── drawingExtract.js      文字層抽圖號／標題／Revision，掃描件用 vision 補
│   ├── materialRead.js        PDF/DOCX/XLSX/EML/DXF 文字抽取
│   ├── summarise.js           本機模型撮要
│   ├── signatories.js         簽署人推導
│   └── dashboardMetrics.js    KPI 推導
├── services/storage/  唯一知道檔案存喺邊嘅地方
├── components/audit/  ISO 9001 文件
├── views/             Dashboard / ProjectDetail / SubmissionView / AuditView / CleanupQueue
└── store/useStore.js  Zustand store
```
