# Design Flow 使用者手冊

入則生命週期與 SLA 管理平台。由內部草圖，經顧問，去到當局批准，同時自動產出隨行嘅
ISO 9001 審核文件。

---

## 目錄

1. [快速入門](#1-快速入門)
2. [核心概念](#2-核心概念)
3. [角色與權限](#3-角色與權限)
4. [Dashboard](#4-dashboard)
5. [Project 頁](#5-project-頁)
6. [Submission 工作區：三個 Stage](#6-submission-工作區三個-stage)
7. [SLA 與法定期限](#7-sla-與法定期限)
8. [Outgoing Register](#8-outgoing-register)
9. [Approval Register](#9-approval-register)
10. [ISO 9001 審核文件](#10-iso-9001-審核文件)
11. [用 AI 讀入嚟嘅文件](#11-用-ai-讀入嚟嘅文件)
12. [列印](#12-列印)
13. [編輯、刪除與 Cleanup Queue](#13-編輯刪除與-cleanup-queue)
14. [常見問題](#14-常見問題)

---

## 1. 快速入門

開網址就用得，唔使登入、唔使裝任何嘢。

一條 submission 由頭行到尾嘅最短路徑：

1. **Dashboard** → 撳項目 **View**
2. **Add Package** → 揀 scope of works（Foundation / Pile Cap / ELS…）
3. **Add Submission** → 揀 submission 號數同 attempt，填三個目標日期
4. 入到 submission 工作區，由 **Stage 1** 順住做落去
5. 每個 Stage 做完撳 **Complete Stage** 並填日期，下一個 Stage 先會解鎖
6. Stage 3 記錄當局結果 → submission 完結

> **畫面上見到 (?) 就撳落去。** 每個主要位置旁邊都有一個細細嘅問號，撳咗會即場話你知
> 呢度應該放咩、嗰個掣做咩、有咩位容易做錯。呢份手冊入面嘅操作細節，已經逐段放咗入去 ——
> 唔使揭返呢份文件。（Esc 或者撳畫面其他地方就閂返。）

> **最重要嘅一條規則：揀咗檔案唔等於儲存咗。**
> 任何上傳都要撳 **Save** 先會真正寫入。撳 Save 之前，個檔案只係「staged」，
> 揀錯咗直接移除，唔會留低任何痕跡。

---

## 2. 核心概念

呢幾個詞喺成個系統入面意思固定，唔好混淆。

| 詞 | 意思 |
|---|---|
| **Project** | 一份工程合約，有自己嘅項目編號、客戶同地盤。最外層容器。 |
| **Package** | Project 入面一個 scope of works（Foundation、Pile Cap、ELS、Hoarding…）。**Package 永遠唔會「完成」**，佢一直裝住一次又一次嘅 submission。 |
| **Submission** | 一輪設計文件行足三個 Stage。以佢喺法定序列嘅位置命名（1st Submission、5th Amendment）。法定期限同當局結果都係跟住佢。 |
| **Attempt** | 同一個號碼嘅重試。號碼**只有喺獲批之後先會遞增**，所以被拒或撤回之後，下一次係同一個號碼嘅「5th Amendment (2nd attempt)」。 |
| **Outcome** | 當局嘅決定：Approval、Disapproval、Withdraw、Withdraw and Resubmit。 |
| **Approved** | 當局批准咗。**唯一**一個令下一次 submission 攞到新號碼嘅結果。 |
| **Concluded** | Submission 到咗終局，法定時鐘停止。**Concluded 唔等於 Approved** —— 被拒同撤回一樣係 concluded。 |
| **Version** | 一次上傳嘅版本（`D0`、`SD1`、`R1`、`F1`）。編號永不重覆、永不倒退，就算刪咗嘢都唔會。 |
| **Revision** | 單張圖自己 title block 上面嗰個字母（A、B、C）。屬於嗰張圖，唔屬於 submission，係抄返落嚟而唔係計出嚟。 |
| **Issue** | Register 入面一個「發出事件」，即係一個直行（`F1`、`E1`、`R1`）。**同文件嘅 Version 係兩回事**，就算兩者都寫住 `R1`。 |
| **Record** | 記錄流入面一條不可變嘅紀錄 —— 上傳、留言、回覆、完成、結果。 |

### Submission 號碼點運作

號碼係**幢樓**同當局之間嘅歷史，唔係我哋做過幾多次。

- 接手其他行家做開嘅工程，我哋第一次 submit 已經可以係「2nd Amendment」。所以個下拉選單唔會假設你由 1st 開始。
- 5th Amendment 被拒 → 下一次仍然係 5th Amendment，只係 attempt 加一。
- 5th Amendment 獲批 → 下一次先係 6th Amendment。

系統會幫你：揀一個呢個 package 已經用過嘅號碼，attempt 會自動跳去下一個未用嘅；撞名會紅字提示並鎖住 Create 掣。

---

## 3. 角色與權限

右上角可以切換身份。

2026-12-21 起嘅角色（將來接公司人力系統時會變成權限 group）：

| 角色 | 文件 | 留言 | 修改內容 | Calendar |
|---|---|---|---|---|
| **Design Team** | 開、下載、🔗 Copy link | Stage 1／2／3 | 全部 | ✓ |
| **Management** | 開、下載 | Stage 1／2 | ✗ | ✓ |
| **Site Management** | 開、下載 | Stage 1／2 | ✗ | ✓ |
| **General** | 開、下載 | Stage 1／2 | ✗ | ✗ |
| **System Admin** | 全部 | 全部 | 全部 | ✓ |

- Stage 1 留言嘅「部門」（QS／Tender／Procurement／Site Team／Others）係選填。
- 非 Design Team 喺 Stage 2 留言，來源自動記做「Internal — 姓名（角色）」，唔會同顧問意見混埋。
- 以前揀咗 **Internal Reviewer** 嘅同事，下次打開會自動變成 General；舊記錄保留原本角色字眼。

### 誰可以改、誰可以刪

**只有上傳／輸入嗰個人本人，或者 Admin**，先可以 EDIT 或 DELETE 嗰項資料。你改唔到人哋上傳嘅嘢 —— 呢個係刻意設計，因為記錄流係審核用嘅。

---

## 4. Dashboard

所有數字同日期都由記錄流即時推導，唔係人手輸入。由上到下：

1. **三個數字**（撳落去會展開背後嗰張清單）
   - **Running Projects** —— 未標記「已完成」嘅項目
   - **Running Submissions** —— 未有最終結果嘅 submission，分 Stage 1／2／3
   - **Overdue** —— 超咗法定期限嘅 submission，撳開列明係邊份、遲幾多日
2. **ISO audit not completed** —— 已經入則但審核文件未簽好嘅 submission，逐份文件列明欠乜，撳入去直達。全部做齊就唔會出現。Design Team、Management、System Admin 見到。
3. **Projects** —— 一個項目一行，撳開睇佢啲 submission 同所處階段。已完成嘅項目排最後。
4. **Timeline** —— 時間軸，見下面
5. **Concluded Submissions** —— 每月／每年完結幾多份

> 留意 **Concluded ≠ Approved**。一條被拒嘅 submission 一樣算 concluded。

### 時間軸

每份 submission 一行，三種深淺紫色代表 Stage 1／2／3，紅線係今日。預設只顯示進行中嘅，撳 **All** 睇埋已完結嘅。

- 撳項目名可以摺埋或者展開；多過 5 個項目會自動摺埋
- 撳 submission 會喺下面多一行：實心點係意見、圓圈係第一次回覆、橙色係未回覆。撳個點直達嗰條意見
- 太近嘅點會合併，顯示數量。指住任何一條 bar 或者點都會顯示日期
- **Stage 1 由 Start Date 起計。** 未填嘅話只會喺 Stage 1 完成嗰日畫一格，可以喺項目頁撳 Edit 補填

---

## 5. Project 頁

由上到下：

1. **項目資料** —— 客戶、顧問、合約期，同埋一個開 Google Maps 嘅連結
2. **Approval Register** —— 見 [第 9 節](#9-approval-register)
3. **Submission Packages** —— 每個 package 一張卡，入面順序列出佢嘅 submission

每條 submission 顯示三個目標日期、目前 stage、狀態（進行中 / 逾期幾多日 / 最終結果）。撳落去入 submission 工作區。

右上角 **ISO 9001 Audit** 掣入審核文件頁。

### 標記項目已完成

右上角 **ISO 9001 Audit** 旁邊有 **Mark Project Completed**（Design Team 同 Admin 先見到）。兩個條件都符合先撳得：

1. 每份 submission 都有 Stage 3 結果（批准、不批准、撤回都算）
2. 每份所需嘅審核文件都齊三個簽名

未符合嘅話，撳「items outstanding」會逐項列明欠乜，撳入去直達。撳咗之後要確認兩次，第二次要打項目編號。

完成咗嘅項目會排到 Dashboard 最後，唔計入運作中，亦唔可以再加 package 或 submission。撳 **Reopen** 就可以重新開啟。邊個、幾時完成或者重新開啟都有記錄。

### 加 Package

揀 scope of works。揀「Others」要自己填名。

### 加 Submission

- **Submission type** —— 號碼
- **Attempt** —— 第幾次試同一個號碼
- **Major Amendment** —— 剔咗會將法定審批期由 1 個月延長到 2 個月
- **External Designer Engaged** —— 呢次用外判設計師／顧問，填佢個名
- **Start Date** —— 設計工作開始嗰日，預設今日，可以改。Dashboard 時間軸用嚟計 Stage 1
- **兩個目標日期** —— Draft Design Completion 同 Target Approval，必須順時序，唔啱會鎖住 Create 掣

---

## 6. Submission 工作區：三個 Stage

三個 Stage **必須順住行**。上一個 Stage 未記錄完成日期，下一個會顯示鎖頭。

但**每個 Stage 入面嘅步驟唔係線性** —— 例如 Internal Review 可以同 Submission Design 來回循環幾次，系統唔會阻你。

### Stage 1 — Design Stage（內部）

| 區塊 | 做咩 |
|---|---|
| **Incoming Design Materials** | 登記外界收到嘅資料。來源（Received from）揀 Client、Architect、Consultant、E&M、Main Contractor、Site，其他就揀 Others 自己打。要填來源、途徑（Whatsapp / Email / DMS / 專人送遞 / 其他）、收到日期，可以加備註。**呢度係之後 Design Change 頁「點解要做呢次 submission」嘅來源。** |
| **Draft Design** | 內部草稿，版本 `D0`、`D1`… Report 同 Drawings **分開上傳**。 |
| **Internal Review** | QS / Tender / Procurement / Site Team / Management 留言，Design Team 回覆。可以不斷循環。「Against version」顯示全寫，例如 `SD1 (Submission Design - Foundation · 2nd Amendment)`。 |
| **Submission Design** | 準備發畀顧問嗰一版，版本 `SD1`、`SD2`… |

完成 Stage 1 = 填「Date sent out to Consultant」。

#### 意見發出日期同回覆日期

每條留言有 **Comment Issue Date**（對方**發出**意見嗰日），每個回覆有 **Reply Date**。兩個都預設今日，唔係即日輸入就要改返真正日期。電郵匯入會自動填電郵日期。唔可以揀未來日期；事後撳 Edit 都改得到。系統另外會保留實際輸入嘅時間。

#### 留言同回覆嘅 Email 分頁（Internal Review／External Review／Authority Comments）

撳 **Add Comment**（或者喺留言下面回覆），頂部揀 **Email**，拖入**一封** `.msg`／`.eml`：

- **一封郵件 = 一條留言（或一個回覆）**，唔會按編號拆開。
- AI 讀郵件**同附件**，分層次：先讀 PDF／Word／Excel 嘅文字層；附件係圖片或者掃描本先用 AI 睇圖。簽名圖、logo 自動剔走，唔會送去 AI、唔會存。
- **Comment 欄係 AI 寫嘅中英文摘要**（名、公司、地名保留英文）；郵件原檔同附件全部附上，用原檔名顯示。
- **來源自動揀**：Stage 3 Authority 按寄件 domain（例如 `bd.gov.hk` → BD）或者信頭；Stage 2 Source 按寄件公司；Stage 1 部門按同事簽名（例如 Site Team）。揀唔到就留空標黃，Stage 2／3 要你揀咗先 Save 得。Stage 2 Channel 自動填 Email。
- **Against version 留空**，你自己揀。
- 同一個 submission 已經記錄過同一封郵件，會標紅、Save 撳唔到，要剔「仍然儲存」。
- 轉返 Manual 分頁，郵件同佢嘅附件會一齊拎走。

#### Incoming Design Materials 嘅 Email 分頁

資料係經電郵收到嘅話，用上傳區頂部嘅 **Email** 分頁，唔使逐個附件自己登記。

1. 由 Outlook 將郵件拖到桌面（會變成 `.msg`），再拖入 Email 分頁。`.eml` 都得，一次可以拖幾封。
2. 系統喺瀏覽器拆開郵件，將**內文**交畀公司 AI（Qwen）讀，每封出一張預覽卡：
   - **Received from** —— 真正發出資料嗰間公司或政府部門（例如「Arcadis Hong Kong Limited」、「Buildings Department」）。同事轉寄嘅郵件，會搵返轉寄入面原本嘅外部寄件方。AI 判斷唔到就留空、標黃，要你自己填先可以 Save。
   - **同事自己發出嘅郵件**（地盤量度、PM 指示等）填「公司 – 部門」，例如「Kin Wing – Site Team」。公司由電郵 domain 決定，部門由簽名讀出；簽名冇寫部門就只填公司。同事 **RE:** 回覆外部郵件，當係同事自己嘅訊息；**FW:** 轉寄先當外部郵件。
   - **Received date** —— 郵件日期（香港時間）。
   - **Remark** —— 英文一段、中文一段：寄件人、主旨、摘要（對方要我哋做咩、幾時要）。人名、公司名、地名、項目名保留英文 —— 系統翻譯前會鎖住呢啲名，AI 改唔到。
   - **附件清單** —— 簽名檔圖片、公司 logo 會自動剔走，收埋喺「已自動剔除」入面，剔錯可以剔返。漏咗嘅就自己剔走。
3. 核對、改好，撳 **Save** 先會上傳。之前乜都唔會留低。

Save 之後，**一封郵件就係一項 Incoming、一個 Remark**。附件收埋喺嗰項入面，以原檔名顯示，每個都可以即時開（PDF）或者下載（下載返嚟用返原檔名）。

Incoming Design Materials 嘅列表**每項都係摺埋**，只顯示一行：編號、寄件方、途徑、主旨或檔名、📎 附件數、收到日期。撳一下先展開 Remark 同附件；右上角有「Expand all / Collapse all」。

- **同一封郵件重複拖入**（例如兩位同事都收到）：同一個 submission 已經登記過嘅話，預覽卡會標紅，預設唔存，要剔「Save it anyway」先存。
- **AI 暫時用唔到**：照樣拆郵件、抽附件。Received from 暫時填寄件人 domain，摘要留空自己補，或者撳「Retry AI」。
- **刪除郵件會連同佢所有附件一齊永久刪除**，刪之前會彈警告。
- zip / rar / 7z 原樣存成一項，唔會解壓；郵件入面夾住嘅另一封郵件都係原樣存成一項。
- 內部 domain（`kinwing.com.hk`、`lab-tech.com.hk`、`kwproject.com.hk`、`driltech.com.hk`）永遠唔會當外部 party。漏咗嘅 domain 喺 `src/lib/internalParties.js` 加。

### Stage 2 — Submission Stage（顧問）

**呢個 Stage 係同顧問打交道，唔係當局。**

| 區塊 | 做咩 |
|---|---|
| **Issued to Consultant** | 確認發出 |
| **External Review** | 顧問 / 總包 / 港鐵 / ICE / 客戶嘅意見同回覆 |
| **Reviewed Submission** | 收完意見之後修訂嗰一版，版本 `R1`、`R2`… Report 同 Drawings 分開 |
| **Outgoing Register** | Stage 2 完成時觸發，將今次發出登記入 ISO 9001 Outgoing Register，見 [第 8 節](#8-outgoing-register) |

完成 Stage 2 = 填「Date submitted to Government」。**呢個日期就係法定時鐘嘅起點。**

### Stage 3 — Authority Review Stage（法定）

| 區塊 | 做咩 |
|---|---|
| **Submitting Authorities** | 確認邊幾個法定部門喺審緊 |
| **Statutory Deadline** | 自動計，見 [第 7 節](#7-sla-與法定期限) |
| **Final Submission** | 交出去嗰一版，版本 `F1`、`F2`… |
| **Authority Decision** | 記錄結果 |

#### 四個結果

| 結果 | 之後點 |
|---|---|
| **Approval** | 上傳批准信同蓋章圖則 → submission 完結，時鐘停 |
| **Disapproval** | 上傳不批准信 → submission 完結（**但唔係 approved**），時鐘停 |
| **Withdraw** | 保留相關通訊 → submission 完結，時鐘停 |
| **Withdraw and Resubmit** | **submission 唔會完結**。撤回後即時重新遞交，同一條 submission 繼續行，法定時鐘重新開始，全部歷史保留。 |

記錄咗 Approval 或 Disapproval 之後，系統會問你要唔要即刻生成 Approval Register 記錄。

---

## 7. SLA 與法定期限

由**交去當局嗰日**起計：

- **1 個月** —— 一般情況
- **2 個月** —— 1st Submission，或者剔咗 Major Amendment

期限會喺 Stage 3 顯示剩餘日數；過咗期顯示逾期幾多日。**Submission 一到終局（任何結果），倒數即刻停止。**

Design Team 可以改期限，但**必須填原因**，改動會留低審核紀錄。

---

## 8. Outgoing Register

ISO 9001 嘅發出登記表，一個矩陣：**每個 Issue 一個直行，每張圖／報告一橫行，格仔入面係嗰次發出時該圖嘅 Revision。**

- 喺 Stage 2 完成時觸發
- Issue 編號按 sheet 分開排：Foundation = `F1`、`F2`…，ELS = `E1`…，Pile Cap = `PC1`…，Report = `R1`…
- **Report 同 Drawings 係兩張獨立嘅表，用獨立嘅剔選同日期。**上傳 drawings 唔會郁到 Report 嗰張，反之亦然
- **Issue 編號可以撳** —— 直接開返嗰次發出嘅成套檔案
- **每張圖都有自己嘅單頁 PDF**：Save 入 Register 時，系統按 AI 讀到嘅頁數將成套 Drawings 拆成每張一個檔（例如 `P4013_FD-01_Rev E_(F3).pdf`），放喺成套檔旁邊嘅 `Register F3/`。每格 Revision 旁邊有 👁 開、🔗 Copy link、⬇ 下載。Report 唔拆。
- 刪除 Issue／清 sheet 再 Save，嗰批單張圖連分享連結一齊刪走
- **一個 submission 可以發出多次。** 如果呢個 submission 已經有 issue 喺 Register，`Update Register` 讀完之後會要你**揀**：新增一個 issue（例如 F3），定係覆蓋其中一個（例如 F2）。未揀 Save 撳唔到。覆蓋會換走嗰欄嘅日期、版本同單張圖（舊分享連結失效），其他 issue 唔受影響。Drawings 同 Report 分開揀。

### Report 參考編號同標題自動讀取

系統會打開報告嘅**封面（第一頁）**，讀返報告文件本身寫住嘅參考編號、標題同修訂次數，填入 Report 表 ——
唔再靠命名慣例推導。同一次讀取仲會攞到日期、BD 檔案編號同三位簽署人。

同 drawings 一樣分兩條路：有文字層即時完成（約 0.1 秒）；封面係掃描件就用 AI 睇圖（約 6 秒），
而**掃描件讀出嚟嘅行會標黃要你覆核**。

> 實測掃描封面：地址、標題、日期、三位簽署人全部正確，但**參考編號類嘅字串會讀錯** ——
> `DGP0101-FD&PC-01` 讀成 `DGPP101-FBPCP-01`，BD 編號漏咗斜線。**編號一定要自己核對。**

如果報告太大（實測有份 179MB）或者封面讀唔到，系統會等 45 秒然後靜靜退回命名慣例，
畫面會話你知係邊種情況。

### 圖則自動讀取

上傳 drawings PDF 之後，系統會自動抽取每張圖嘅圖號、標題同 Revision 填入登記表。你可以逐格改。

分兩條路，系統自己揀：

**1. 有文字層嘅 PDF（由 CAD 直接匯出）—— 讀文字層**
即時完成，準確度接近百分百，**唔需要任何 AI 模型**，離線都行。

**2. 掃描件 / 純圖片 PDF —— 用 AI 睇圖**
冇文字可讀，系統會用公司 AI 模型（IT 提供嘅 Qwen）望住 title block 讀出嚟，每頁數秒。呢條路**需要模型接得通**，
接唔通會提示你自己打。

> **AI 睇圖讀出嚟嘅行一律標記為需要覆核（黃色底）。** 實測顯示模型偶爾會將 `FD-08` 讀成
> `0D-08`，甚至喺讀唔到嘅情況下作一個似模似樣嘅圖號出嚟。**儲存之前必須逐行對返張圖。**
> 呢啲係要入 ISO 9001 登記表嘅數據，唔可以當佢一定啱。

系統會做三重提示：
- 同一頁讀三次，三次答案唔一致會特別標示「reading was unstable」
- 同一套圖入面，某張圖號嘅字頭同其餘唔同（例如十張 `FD-xx` 入面有一張 `0D-xx`），會標示出嚟
- 掃描時打橫或者倒轉都處理到，**同一份 PDF 入面每頁方向唔同都得**。實測四頁分別
  0°/90°/180°/270°，四頁都讀到完全正確嘅圖號同 revision

---

## 9. Approval Register

**位置：Project 頁**（喺項目資料同 Submission Packages 之間），**唔喺 ISO 9001 審核文件入面**。

同 Outgoing Register 一樣嘅矩陣邏輯，記錄當局每個決定：獲批嘅圖則同當時嘅 Revision，加埋嗰封決定信。四個分別：

1. **不批准冇圖則** —— 當局唔批准時唔會發還圖則，根本冇「不批准圖則」呢種文件，所以嗰個直行淨係得封不批准信
2. **冇 Report 表** —— 批准係針對圖則同信件
3. **圖則行上面有兩行固定行**：Approval Letter、Disapproval Letter
4. **Decision 編號用 `AR-01`、`AR-02`**，刻意同 Register 嘅 Issue 編號（`F1`、`E1`）唔同款，避免混淆

每個有檔案嘅格都有連結：Decision 標題 → 該次嘅批准圖則；信件行嘅剔 → 該封信。**批准圖則同樣拆成單張**（例如 `P4013_FD-01_Rev E_(Approved 2026-03-15).pdf`），每格有 👁 🔗 ⬇。

### 🔗 Copy link（分享連結）

凡有文件嘅地方，👁 旁邊都有 🔗（只限 Design Team 同 Admin）。撳一下就複製 Nextcloud 公開連結：**只讀、冇密碼、冇到期日**，對方唔使登入就可以喺瀏覽器睇 PDF 或下載。同一個檔案永遠係同一條連結；檔案刪除後連結即失效。第一個建立連結嘅人同日期，會寫喺 Nextcloud 嗰個檔案嘅留言（只有登入 Design Team 帳號先睇到，對方睇唔到）。

**每個 submission 只有一個批准／不批准記錄，只會佔一個直行**（同 Outgoing Register 可以發出多次唔同）。重新生成只會覆蓋，系統會先問你，唔會加多個直行。

---

## 10. ISO 9001 審核文件

Project 頁右上角 **ISO 9001 Audit** 入。

### Design Quality Plan

- **Cover** —— 項目資料、scope of works、設計團隊
- **Scope of Design for Works**
- **Design Change** —— **每條 submission 一張**，總結「點解要做呢次 submission」

Design Change 頁會自動由 Stage 1 嘅 Incoming Design Materials 填入，並帶三種活連結：incoming 檔案、Register 圖則 issue、Register 計算書 issue。

### Checklist

BD 設計提交檢查表。**只有 Foundation、Pile Cap、ELS 三類先會有**，每條 submission 一張。

同一類別第二次或以後嘅 submission，會**自動抄上一次已填好嗰份**，你只需要改動有變嘅項目。

### 簽署人自動填入

| 位置 | 人 |
|---|---|
| Prepared by | 該項目嘅 Design 負責人 |
| Checked by / Reviewed by | Lau Shing Chi (Crimson) |
| Approved by | Kin Wing 項目：Wai Hon Man；DrilTech 項目：Lam Hoi Fan (James) |

### 簽署

**有名唔等於簽咗。** 姓名係系統自動填嘅，每位簽署人要自己撳 **Sign**，系統會記低邊個、幾時簽。

- 要先 Save 先簽得。**簽咗之後如果改內容，嗰份文件嘅簽署會失效**，要重新簽；Save 之前會先警告
- 代人簽會先問你，並記錄為「由 A 代 B 簽」
- 簽錯可以撳 **Withdraw**，取消記錄會保留
- Checklist 同 Design Change 每份 submission 簽一次；**Outgoing Register 按每次 issue 簽**，圖則 issue 嘅簽署已經包埋同一份 submission 嘅報告
- Foundation、Pile Cap、ELS 要簽三份；其他 package 只簽 Outgoing Register
- 入則之後，三份嘅 **Prepared By** 未簽齊，Dashboard 同 Stage 3 頁都會提醒

UAT 之前未有真正登入，暫時按角色決定邊個簽得：Prepared 係 Design Team；Checked／Reviewed 係 Design Team 或 Management；Approved 係 Management。System Admin 全部都得。

### 淺藍色底 = 可以改

畫面上**淺藍色底色**嘅格子代表可以人手輸入或修改。

---

## 11. 用 AI 讀入嚟嘅文件

Design Quality Plan 嘅 Design Change 頁有個 **Read materials with AI** 掣。

**撳咗先會讀** —— 唔撳嘅話系統唔會自動去攞 incoming material 嘅內容。

按下之後：

1. 逐份 incoming material 抽取文字（PDF、Word `.docx`、Excel `.xlsx`、郵件 `.eml` / `.msg`、CAD `.dxf`）
2. 交畀公司 AI 模型（Qwen）撮要成一句「Description of Change」

**讀唔到嘅格式會明明白白話你知，唔會靜靜雞當空白**：`.zip`、`.rar`、`.7z`、`.dwg` 會列出跳過原因。（`.dwg` 係專有壓縮二進位格式，讀唔到；`.dxf` 就得。）

重複撳唔會產生重複行 —— 每份材料按 ID 對位更新。

### 如果見到黃色「AI model not reachable」

代表暫時接駁唔到公司 AI 模型（IT 提供嘅 Qwen）。**文字抽取照樣完成**，只係冇 AI 撮要，你自己打 description 就得。

> **測試版注意**：AI 撮要需要接駁一個模型服務。如果冇配置，呢個功能會顯示上述提示，其餘所有功能不受影響。

---

## 12. 列印

三份文件（Design Quality Plan、Checklist、Outgoing Register）都支援 A4 列印。列印掣喺各自畫面嘅標題列。

已處理好：

- 表格標題喺**每一頁都會重印**
- 唔會出現瀏覽器自己嘅頁首頁尾（網址、日期）
- 只保留頁數
- 畫面上嘅操作元件（掣、提示）唔會印出嚟

用 Chrome 列印，紙張揀 A4。

---

## 13. 編輯、刪除與 Cleanup Queue

### 編輯／刪除

每條紀錄旁邊有 EDIT 同 DELETE。**只有你自己上傳嗰啲先撳得**（Admin 除外）。

### 為咗安全，刪除唔會即時清走檔案

喺網頁刪除一項紀錄，**唔會**即刻刪除後端嘅實體檔案。系統會將佢**標記為待清理（Flag for cleanup）**，放入 **Cleanup Queue**。

Cleanup Queue **只有 System Admin 見到**，由 Admin 覆核之後先真正處理。呢個設計係防止誤刪 —— 一份審核文件冇得「唔小心」消失。

---

## 14. 常見問題

**Q：我上傳嘅嘢去咗邊？**
真正上傳咗去公司嘅 Google Drive，狀態記錄喺 Google Sheet。**測試期間大家共用同一個後端** ——
即係話你見到嘅嘢同事都見到，同事建立嘅嘢你都見到。

**Q：咁我試嘅時候要唔要好小心？**
唔使太緊張，測試期間建立嘅內容 Crimson 會喺收集完意見之後人手清走。但要記住兩點：
**你嘅操作係真㗎**（真係上傳、真係刪除），而且**大家會互相影響** —— 見到唔認得嘅 package
或者 submission，好可能係同事建立嘅，唔好隨手刪。

**Q：換咗部電腦／清咗瀏覽器，啲嘢仲喺唔喺度？**
仲喺。資料存喺伺服器，唔係你部機。任何電腦開同一條網址都見到同一份資料。

**Q：點解 Stage 2 撳唔到？**
Stage 1 未記錄完成日期。三個 Stage 必須順住行。

**Q：Submission 完咗但 Dashboard 唔算佢 approved？**
Concluded 同 Approved 係兩回事。只有 Approval 先算 approved；Disapproval 同 Withdraw 一樣係 concluded 但唔係 approved。

**Q：點解我改唔到同事上傳嗰份文件？**
刻意嘅。只有上傳者本人或 Admin 可以改。

**Q：Withdraw and Resubmit 之後條 submission 去咗邊？**
佢冇完結。同一條 submission 繼續行，法定時鐘重新開始，之前 Stage 1/2/3 嘅記錄全部保留。

**Q：Issue 編號 `R1` 同版本 `R1` 係咪同一樣嘢？**
唔係。Issue 係 Register 入面嘅一個直行（一次發出事件），Version 係一次上傳嘅版本。兩條序列各行各路，撞名純屬巧合。

**Q：我想反映意見。**
直接同 Crimson 講。
