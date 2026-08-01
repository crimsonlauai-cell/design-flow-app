// ---------------------------------------------------------------------------
// The text behind every (?) in the app.
//
// Cut from docs/USER-MANUAL.md and kept HERE, in one file, so the wording can
// be corrected without hunting through components — and so it stays consistent
// with the manual, which is the same content at longer length.
//
// Written in Cantonese with the technical terms left in English, matching how
// the team actually talks about this work and how the manual reads. The UI
// labels stay English; the explanation is in the language people ask their
// questions in.
//
// House style for a topic:
//   * `what`  — one line: what this thing IS. No preamble.
//   * `body`  — short paragraphs. What to put here, what happens next.
//   * `points`— the specifics people get wrong.
//   * `warn`  — the one thing that causes real damage if missed.
// Keep it to what someone stuck at THIS control needs. Anything longer belongs
// in the manual.
// ---------------------------------------------------------------------------

export const HELP = {
  // ---- global ------------------------------------------------------------
  saveGate: {
    title: '揀咗檔案 ≠ 儲存咗',
    what: '任何上傳都要撳 Save 先會真正寫入。',
    body: [
      '撳 Save 之前，個檔案只係「staged」—— 畫面會用虛線框同琥珀色「Not saved yet」標示。',
      '揀錯咗直接移除就得，唔會喺 Google Drive 或者記錄入面留低任何痕跡。',
    ],
  },

  ownership: {
    title: '點解我改唔到人哋上傳嘅嘢',
    what: '只有上傳／輸入嗰個人本人，或者 System Admin，先可以 EDIT 或 DELETE。',
    body: [
      '呢個係刻意設計，唔係 bug。記錄流係 ISO 審核文件嘅底稿，唔可以畀人隨手改人哋嗰行。',
      '發現人哋填錯，同佢講，或者搵 Admin。',
    ],
  },

  deleteBehaviour: {
    title: '刪除之後檔案去咗邊',
    what: '喺網頁刪除唔會即刻清走 Google Drive 上嘅實體檔案。',
    body: [
      '系統會將佢標記為「待清理」，放入 Cleanup Queue，只有 System Admin 見到，由 Admin 覆核先真正處理。',
      '咁樣一份審核文件就唔會有辦法「唔小心」消失。',
    ],
  },

  // ---- project page ------------------------------------------------------
  addPackage: {
    title: 'Submission Package',
    what: '一個 scope of works —— Foundation、Pile Cap、ELS、Hoarding…',
    body: [
      'Package 係容器，佢會裝住呢個 scope 一次又一次嘅 submission。',
      '揀「Others」就要自己填名。',
    ],
    points: [
      ['Package 唔會「完成」', '只有入面嘅 submission 會到終局。所以你唔會見到「完成 package」呢個掣。'],
    ],
  },

  addSubmission: {
    title: '開一條新 Submission',
    what: '一輪設計文件，行足三個 Stage。',
    points: [
      ['Submission type', '呢次喺法定序列嘅位置。**唔一定由 1st Submission 開始** —— 接手其他行家嘅工程，我哋第一次 submit 已經可以係 2nd Amendment。'],
      ['Attempt', '第幾次試同一個號碼。號碼**只有獲批之後先會遞增**：5th Amendment 被拒 → 下次仍然係 5th Amendment，attempt 加一。'],
      ['Major Amendment', '剔咗會將法定審批期由 1 個月延長到 2 個月（同 1st Submission 一樣）。'],
      ['External Designer', '呢次用外判設計師／顧問先剔，並填佢個名。預設係冇。'],
      ['三個目標日期', 'Draft → External → Authority，必須順時序，唔啱會鎖住 Create 掣。'],
    ],
  },

  approvalRegisterPanel: {
    title: 'Approval Register',
    what: '記錄當局批咗／唔批邊啲圖、當時係邊個 Revision。',
    body: [
      '每個 package 一張表。Decision 編號用 AR-01、AR-02，刻意同 Outgoing Register 嘅 F1／E1 唔同款，避免撈亂。',
      '喺 Stage 3 記錄咗 Approval 或 Disapproval 之後，系統會問你要唔要即刻生成。',
    ],
    points: [
      ['一條 submission 只佔一個直行', '重新生成會先問你要唔要覆蓋，唔會靜靜雞加多個直行。'],
      ['放喺 Project 頁', '唔喺 ISO 9001 審核文件入面 —— 佢係項目層級嘅記錄。'],
    ],
  },

  // ---- stages ------------------------------------------------------------
  stageGating: {
    title: '點解下一個 Stage 撳唔到',
    what: '三個 Stage 必須順住行，上一個未記錄完成日期，下一個會鎖住。',
    body: [
      '但**每個 Stage 入面嘅步驟唔係線性** —— Internal Review 同 Submission Design 可以來回循環幾多次都得，系統唔會阻你。',
    ],
  },

  incomingMaterials: {
    title: 'Incoming Design Materials',
    what: '外界收到、令到今次要做 submission 嘅資料。',
    body: [
      '客戶、顧問、總包、地盤隊發過嚟嘅嘢都放呢度：修訂圖、指令、電郵、會議紀錄。',
      '要填來源、途徑（Whatsapp / Email / DMS / 專人送遞 / 其他）同收到日期，可以加備註。',
    ],
    points: [
      ['呢度係「點解」嘅源頭', 'ISO 9001 嘅 Design Change 頁會由呢度自動抽出「點解要做呢次 submission」。呢度唔登記，嗰版就要自己打。'],
      ['讀得到嘅格式', 'PDF、Word .docx、Excel .xlsx、Outlook .eml、CAD .dxf。ZIP／RAR／.msg／.dwg 讀唔到，會明確話你知。'],
    ],
  },

  draftDesign: {
    title: 'Draft Design',
    what: '未出街嘅內部草稿，版本 D0、D1、D2…',
    body: ['畀 Internal Review 睇嗰版。Report 同 Drawings **要分開上傳**，佢哋係兩份文件。'],
  },

  internalReview: {
    title: 'Internal Review',
    what: 'QS、Tender、Procurement、Site Team 喺呢度留意見，Design Team 回覆。',
    body: ['可以不斷循環，改完再傾、傾完再改都得，唔使急住完成個 Stage。'],
  },

  submissionDesign: {
    title: 'Submission Design',
    what: '準備發畀顧問嗰一版，版本 SD1、SD2…',
    body: ['同 Draft 分開，因為呢版係真係出街嘅。Internal Review 仍然可以繼續針對佢循環。'],
  },

  stage1Complete: {
    title: '完成 Stage 1',
    what: '填「Date sent out to Consultant」—— 實際發畀顧問嗰日。',
    body: ['填咗之後 Stage 2 先會解鎖。日期可以填返以前嘅，唔一定係今日。'],
  },

  externalReview: {
    title: 'External Review',
    what: '顧問、總包、港鐵、ICE、客戶嘅意見同我哋嘅回覆。',
    body: ['由 Design Team 統一收集同輸入。同 Internal Review 分開，因為呢啲係外部意見。'],
  },

  reviewedSubmission: {
    title: 'Reviewed Submission',
    what: '收完顧問意見之後修訂嗰一版，版本 R1、R2…',
    body: ['Report 同 Drawings 一樣要分開上傳。'],
  },

  stage2Complete: {
    title: '完成 Stage 2',
    what: '填「Date submitted to Government」。',
    warn: '呢個日期就係法定時鐘嘅起點 —— 填錯會令所有 SLA 計錯。',
    body: ['填咗之後系統會問你要唔要即刻寫入 Outgoing Register。'],
  },

  submittingAuthorities: {
    title: 'Submitting Authorities',
    what: '確認邊幾個法定部門喺審緊呢份 submission。',
  },

  statutoryDeadline: {
    title: 'Statutory Deadline',
    what: '由交去當局嗰日起計嘅法定審批期限。',
    points: [
      ['1 個月', '一般情況'],
      ['2 個月', '1st Submission，或者剔咗 Major Amendment'],
    ],
    body: [
      'Submission 一到終局（**任何**結果，唔淨止獲批），倒數即刻停止。',
      'Design Team 可以改期限，但必須填原因，改動會留低審核紀錄。',
    ],
  },

  finalSubmission: {
    title: 'Final Submission',
    what: '真正交去當局嗰一版，版本 F1、F2…',
  },

  authorityDecision: {
    title: '記錄當局決定',
    what: '四個結果，之後嘅流程唔同。',
    points: [
      ['Approval', '上傳批准信同蓋章圖則 → submission 完結。**只有呢個結果**先令下一次攞到新號碼。'],
      ['Disapproval', '上傳不批准信 → submission 完結，但**唔算 approved**。'],
      ['Withdraw', '保留相關通訊 → submission 完結。'],
      ['Withdraw and Resubmit', '**submission 唔會完結。** 撤回後即時重新遞交，同一條 submission 繼續行，法定時鐘重新開始，全部歷史保留。'],
    ],
    warn: 'Concluded ≠ Approved。被拒同撤回一樣算「完結」，但唔算「獲批」。',
  },

  // ---- registers ---------------------------------------------------------
  outgoingRegister: {
    title: 'Outgoing Register',
    what: 'ISO 9001 嘅發出登記表：一個 Issue 一個直行，一張圖／報告一橫行，格入面係嗰次發出時該圖嘅 Revision。',
    points: [
      ['Issue ≠ Version', 'Issue 係「發出事件」（F1、E1、R1）；Version 係文件版本（R1、F1）。兩條序列各行各路，撞名純屬巧合。'],
      ['Report 同 Drawings 分開', '兩張獨立嘅表，獨立剔選、獨立日期。上傳 drawings 唔會郁到 Report 嗰張。'],
      ['Issue 編號可以撳', '直接開返嗰次發出嘅檔案。'],
    ],
  },

  drawingsRead: {
    title: '圖則自動讀取',
    what: '系統自動抽每張圖嘅圖號、標題同 Revision 填入表。',
    points: [
      ['有文字層嘅 PDF（CAD 直出）', '即時完成，準確度接近百分百，唔使模型。'],
      ['掃描件 / 純圖片 PDF', '用本機 AI 睇圖，約 5 秒／頁。打橫或者倒轉都處理到，同一份 PDF 每頁方向唔同都得。'],
    ],
    warn: 'AI 睇圖讀出嚟嘅行會標黃。實測**編號類字串會讀錯**（FD-08 讀成 0D-08）。儲存之前必須逐行對返張圖。',
  },

  reportCoverRead: {
    title: 'Report 參考編號同標題',
    what: '系統打開報告封面（第一頁），讀返文件本身寫住嘅參考編號、標題同修訂次數。',
    body: [
      '同一次讀取仲會攞到日期、BD 檔案編號同三位簽署人。',
      '封面讀唔到或者報告太大（逾時 45 秒），會退回命名慣例，畫面會話你知係邊種情況。',
    ],
    warn: '封面係掃描件時，地址同人名讀得準，但**參考編號會讀錯**（DGP0101-FD&PC-01 讀成 DGPP101-FBPCP-01）。編號一定要自己核對。',
  },

  // ---- audit -------------------------------------------------------------
  designChange: {
    title: 'Design Change',
    what: '每條 submission 一張，總結「點解要做呢次 submission」。',
    body: ['會由 Stage 1 嘅 Incoming Design Materials 自動填入，並帶三種活連結：incoming 檔案、Register 圖則 issue、Register 計算書 issue。'],
  },

  readWithAI: {
    title: 'Read materials with AI',
    what: '打開呢條 submission 喺 Stage 1 登記過嘅 incoming material，讀內容，撮成一句 Description of Change。',
    body: [
      '**撳咗先會讀** —— 唔撳嘅話系統唔會自動去攞內容。',
      '重複撳係安全嘅，會更新同一行，唔會產生重複。',
    ],
    points: [
      ['讀得到', 'PDF、Word .docx、Excel .xlsx、Outlook .eml、CAD .dxf'],
      ['讀唔到', 'ZIP、RAR、7z、.msg、.dwg —— 會列出原因，唔會靜靜當空白'],
      ['見到「local model not running」', '接駁唔到本機模型。文字照抽咗，只係冇撮要，自己打就得。'],
    ],
  },

  checklist: {
    title: 'Checklist',
    what: 'BD 設計提交檢查表。',
    body: [
      '**只有 Foundation、Pile Cap、ELS 三類先會有**，每條 submission 一張。',
      '同一類別第二次或以後嘅 submission，會自動抄上一次已填好嗰份，你只需要改有變嘅項目。',
    ],
  },

  editableFields: {
    title: '淺藍色底 = 可以改',
    what: '畫面上淺藍色底色嘅格代表可以人手輸入或修改，白色嗰啲係系統推導出嚟。',
  },

  signatories: {
    title: '簽署人點樣填',
    what: '由項目自動推導，唔使每次揀。',
    points: [
      ['Prepared by', '該項目嘅 Design 負責人'],
      ['Checked / Reviewed by', 'Lau Shing Chi (Crimson)'],
      ['Approved by', 'Kin Wing 項目：Wai Hon Man；DrilTech 項目：Lam Hoi Fan (James)'],
    ],
    body: ['每份文件都留咗實體簽名位置。'],
  },

  printA4: {
    title: '列印',
    what: '三份文件都撐 A4 列印，表格標題每一頁都會重印。',
    body: [
      '用 Chrome，紙張揀 A4。瀏覽器自己嘅頁首頁尾（網址、日期）已經關咗，只保留頁數。',
      '畫面上嘅操作元件（掣、提示、呢個 ? 本身）唔會印出嚟。',
    ],
  },
};
