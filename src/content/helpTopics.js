// ---------------------------------------------------------------------------
// The text behind every (?) in the app.
//
// Cut from docs/USER-MANUAL.md and kept HERE, in one file, so the wording can
// be corrected without hunting through components — and so it stays consistent
// with the manual, which is the same content at greater length.
//
// BILINGUAL. Every string is a tuple: [English, 繁體中文]. Both are shown, English
// first to match the UI labels, Chinese below it. The Chinese is FORMAL WRITTEN
// CHINESE (書面語), not Cantonese speech — this sits inside an ISO 9001 tool and
// should read like the documents it produces.
//
// House style for a topic:
//   * `what`   — one line: what this thing IS. No preamble.
//   * `points` — the specifics people get wrong.
//   * `body`   — short paragraphs. What to put here, what happens next.
//   * `warn`   — the one thing that causes real damage if missed.
// Keep it to what someone stuck at THIS control needs. Anything longer belongs
// in the manual. `**bold**` is honoured in both languages.
// ---------------------------------------------------------------------------

export const HELP = {
  // ---- dashboard KPIs ----------------------------------------------------
  kpiActiveProjects: {
    title: ['Running Projects', '運作中專案'],
    what: [
      'Projects that have not been marked completed.',
      '尚未標記為「已完成」的專案數目。',
    ],
    body: [
      [
        'Click the figure to open the project list, and a project to see its submissions and the stage each is in. Completed projects sit at the end.',
        '點按數字可展開專案清單，再點按專案可查看其 submission 及所處階段。已完成的專案排於最後。',
      ],
    ],
  },

  kpiRunningSubmissions: {
    title: ['Running Submissions', '進行中 Submission'],
    what: [
      'Submissions without a final outcome, split by the stage they are in.',
      '尚未有最終結果的 submission，按所處階段劃分。',
    ],
    body: [
      [
        'Stage 1 is internal design, Stage 2 is with the consultant, Stage 3 is with the authority. Click the figure to open the timeline.',
        'Stage 1 為內部設計，Stage 2 為顧問審閱，Stage 3 為政府審批。點按數字可展開時間軸。',
      ],
    ],
  },

  timeline: {
    title: ['Timeline', '時間軸'],
    what: [
      'One line per submission, from start to outcome, with a bar for each stage.',
      '每份 submission 一行，由開始至結果，各階段以橫條表示。',
    ],
    body: [
      [
        'Click a submission to show its comments and replies. A filled dot is a comment, a ring is the first reply, and an orange line is a comment nobody has replied to. Click a mark to open that comment.',
        '點按 submission 可顯示意見及回覆：實心點為意見，圓圈為首次回覆，橙色線為尚未回覆的意見。點按標記可直達該意見。',
      ],
      [
        'Marks that fall too close together are joined and show a number. Point at any bar or mark for its dates.',
        '過於接近的標記會合併並顯示數量。將游標移至橫條或標記上，可查看日期。',
      ],
    ],
    warn: [
      'Stage 1 is measured from the Start Date. Without one, only the day Stage 1 was completed is shown.',
      'Stage 1 由開始日期起計；未填開始日期者，只顯示 Stage 1 完成當日。',
    ],
  },

  auditSignoff: {
    title: ['ISO audit sign-off', 'ISO 審核文件簽署'],
    what: [
      'Which audit documents a submission needs, and when they count as done.',
      '每份 submission 所需的審核文件，以及何時視作完成。',
    ],
    body: [
      [
        'Foundation, Pile Cap and ELS need the Checklist, the Design Change sheet and the Outgoing Register. Other packages need only the Outgoing Register.',
        'Foundation、Pile Cap 及 ELS 須備 Checklist、Design Change 頁及 Outgoing Register；其他 package 只須 Outgoing Register。',
      ],
      [
        'The reminder starts when the submission goes to the authority, and clears once **Prepared By** is signed on every document. All three signatures are needed before the project can be marked completed.',
        '提醒於入則後開始，所有文件的 **Prepared By** 簽妥後消失。專案標記為已完成前，三個簽名均須齊備。',
      ],
      [
        'In the Outgoing Register each issue is signed separately. A drawing issue covers the report sent out with the same submission.',
        'Outgoing Register 按每次 issue 分別簽署；圖則 issue 的簽署已涵蓋同一 submission 的報告。',
      ],
    ],
    warn: [
      'Changing a signed document voids its signatures. A printed name alone is not a signature.',
      '修改已簽署的文件會令簽署失效。僅有姓名並不等於已簽署。',
    ],
  },

  projectCompleted: {
    title: ['Mark Project Completed', '標記專案已完成'],
    what: [
      'Moves the project to the end of the Dashboard and out of the running count.',
      '將專案移至 Dashboard 最後，不再計入運作中。',
    ],
    body: [
      [
        'Available once every submission has its Stage 3 outcome and every audit document carries all three signatures. An outcome may be an Approval, a Disapproval or a Withdrawal.',
        '須所有 submission 已有 Stage 3 結果，且所有審核文件的三個簽名齊備。結果包括批准、不批准或撤回。',
      ],
      [
        'Nothing can be added to a completed project until it is reopened. Who completed or reopened it, and when, is kept.',
        '已完成的專案須重新開啟方可新增內容。完成及重新開啟的人員與時間均會保留。',
      ],
    ],
  },

  kpiConcluded: {
    title: ['Concluded Submissions', '已結案 Submission'],
    what: [
      'How many submissions reached a final outcome this month, this year, and in total.',
      '本月、本年度及累計已取得最終結果的 submission 數目。',
    ],
    body: [
      [
        'Switch the chart with **Month / Year**: Month shows the last twelve months, Year shows one bar per year.',
        '可用 **Month / Year** 切換圖表：Month 顯示最近十二個月，Year 以年度為單位。',
      ],
      [
        'A submission concluded in an earlier year is counted under Year, never under this month. A month with nothing concluded is drawn as empty rather than skipped.',
        '於往年結案的 submission 計入 Year，不會出現在本月數字。並無結案的月份以空白柱顯示，不予略過。',
      ],
      [
        '**Concluded is not the same as Approved.** A Disapproval or a Withdraw also concludes a submission.',
        '**「已結案」不等同「已批准」。** 不批准或撤回同樣屬結案。',
      ],
    ],
    warn: [
      'Counted on the date the decision was received, not the date somebody entered it. A decision received in March but typed in during April counts to March.',
      '統計依據為收到決定的日期，而非輸入系統的日期。三月收到、四月才輸入的決定，仍計入三月。',
    ],
  },

  kpiOverdue: {
    title: ['Overdue', '逾期'],
    what: [
      'Live submissions that have passed their statutory deadline without a decision.',
      '已超過法定審批期限但仍未取得決定的進行中 submission。',
    ],
    body: [
      [
        'The deadline is the date submitted to the authority plus the statutory window — **one month** normally, **two months** for a 1st Submission or a Major Amendment.',
        '期限為送交政府當日加上法定審批期：一般為**一個月**，首次提交或重大修訂則為**兩個月**。',
      ],
      [
        'The line underneath warns of submissions due within the next seven days, so they can be chased before they become overdue.',
        '下方提示為未來七日內到期的 submission，以便及早跟進，避免逾期。',
      ],
      [
        'Only Stage 3 submissions can be overdue in this sense. This is the statutory clock, and it is separate from the Target Approval Date, which is a plan rather than a legal limit.',
        '僅 Stage 3 的 submission 適用此逾期定義。此為法定時限，與 Target Approval Date 並不相同 —— 後者屬內部計劃，並非法定限期。',
      ],
    ],
    warn: [
      'A concluded submission is never counted, even if its decision arrived late. This is a list of what still needs chasing, not a record of past performance.',
      '已結案的 submission 一律不予計入，即使其決定逾期送達。此數字用以顯示尚待跟進的個案，而非過往表現紀錄。',
    ],
  },

  // ---- Stage 2 / 3 read-only panels --------------------------------------
  issuedToConsultant: {
    title: ['Issued to Consultant', '已發出予顧問'],
    what: [
      'The exact Submission Design version that went out when Stage 1 closed.',
      'Stage 1 完成時實際發出的 Submission Design 版本。',
    ],
    body: [
      [
        'Shown for reference only — there is nothing to upload here. It is the same files as Stage 1’s Submission Design, held in view so comments below can be read against what the consultant actually received.',
        '此處僅供參考，無須上傳任何檔案。內容與 Stage 1 的 Submission Design 相同，置於此處是為了讓下方的意見能對照顧問實際收到的版本。',
      ],
      [
        'If the wrong version went out, correct it at Stage 1 — not here.',
        '如發出版本有誤，請於 Stage 1 更正，而非在此處處理。',
      ],
    ],
  },

  submittedToAuthority: {
    title: ['Submitted to Authority', '已呈交政府'],
    what: [
      'The Reviewed Submission that went to the authority when Stage 2 closed.',
      'Stage 2 完成時呈交政府的 Reviewed Submission。',
    ],
    body: [
      [
        'Reference only. The date shown is the date submitted to government, and the statutory deadline is counted from it.',
        '僅供參考。所示日期為呈交政府之日期，法定審批期限由該日起計。',
      ],
      [
        'A later re-submission does not replace this panel; it is recorded separately so the original issue stays visible.',
        '其後的重新呈交不會取代此處內容，而是另行記錄，以保留最初呈交的版本。',
      ],
    ],
  },

  // ---- Stage 3 -----------------------------------------------------------
  authorityComments: {
    title: ['Authority Comments', '政府意見'],
    what: [
      'Comments received from the statutory authorities, entered by the Design Team, with your replies.',
      '由設計部輸入的政府部門意見，以及我方的回覆。',
    ],
    points: [
      [
        'Received by email? Use the Email tab',
        'In Add Comment (or a reply), switch to Email and drop ONE .msg / .eml. The AI reads the mail and its attachments — text first, pictures and scans by sight — then fills in who it is from and an English + Chinese summary, and attaches the mail and its files (signature pictures and logos left out). Check, then Save.',
        '於 Add Comment（或回覆）切換至 Email，拖入一封 .msg／.eml。AI 會讀取郵件及附件（先讀文字，圖片及掃描本以圖像讀取），填入來源及中英文摘要，並附上郵件及附件（簽名圖片及標誌已剔除）。核對後按 Save。',
      ],
    ],
    body: [
      [
        'Choose **which authority** the comment came from. A submission reviewed by several bodies keeps them apart here, so each one’s position can be read on its own.',
        '請選擇該意見**來自哪一個部門**。同一份 submission 若由多個部門審批，系統會分別記錄，以便逐一檢視各部門的立場。',
      ],
      [
        'Link the comment to the version it targets, and attach the authority’s letter if there is one.',
        '請將意見連結至其針對的版本；如有部門來函，一併附加。',
      ],
    ],
    warn: [
      'Attachments upload only when you press Save Comment.',
      '附件須按下 Save Comment 後方會上載。',
    ],
  },

  resubmitAuthority: {
    title: ['Re-submit to Authority', '重新呈交政府'],
    what: [
      'Send a revised issue back to government after a Disapproval or a Withdraw and Resubmit.',
      '於收到不批准或撤回重交的決定後，將修訂版本重新呈交政府。',
    ],
    body: [
      [
        'Upload the updated Reviewed Submission, then record the new date submitted to government. **The statutory deadline is recalculated from that date** and the countdown starts again.',
        '先上傳更新後的 Reviewed Submission，再記錄新的呈交政府日期。**法定審批期限將由該日重新計算**，倒數亦重新開始。',
      ],
      [
        'Everything already recorded stays. The earlier decision and its documents become history rather than being replaced.',
        '既有紀錄一律保留。先前的決定及其文件會成為歷史紀錄，而非被覆蓋。',
      ],
    ],
  },

  submissionConcluded: {
    title: ['Submission Concluded', 'Submission 已結案'],
    what: [
      'This submission has reached a final outcome and is no longer waiting on anyone.',
      '此 submission 已取得最終結果，不再有待辦事項。',
    ],
    body: [
      [
        '**Concluded is not the same as approved.** A submission also concludes on a Disapproval or a Withdraw; the outcome is shown beside it.',
        '**「已結案」不等同「已批准」。** 不批准或撤回同樣屬結案，實際結果會一併顯示。',
      ],
      [
        'On an Approval, the approval letter and the stamped drawings are held here, and the package appears in the project’s Approval Register. There is no approved report — the authority stamps drawings only.',
        '如獲批准，批准信及已蓋章圖則會存於此處，該 package 亦會列入專案的 Approval Register。政府只會蓋章圖則，不設已批准報告。',
      ],
    ],
  },

  // ---- ISO 9001 audit ----------------------------------------------------
  auditModule: {
    title: ['ISO 9001 Audit Documents', 'ISO 9001 審核文件'],
    what: [
      'The audit forms, composed from records already in the system rather than typed again.',
      '審核表格由系統既有紀錄自動組成，毋須重複輸入。',
    ],
    body: [
      [
        'Choose a document above, then a page. Everything shown is drawn from this project’s submissions, so a sheet cannot disagree with the records behind it.',
        '請於上方選擇文件及頁面。所有內容均取自本專案的 submission 紀錄，故表格內容不會與紀錄有所出入。',
      ],
      [
        'Fields with a pale blue background can be corrected by hand where the system has no source for them. Use **Print A4** for a copy to sign and file.',
        '淺藍色底的欄位可供人手填寫，適用於系統無資料來源的項目。如需簽署存檔，請使用 **Print A4**。',
      ],
    ],
  },

  designQualityPlan: {
    title: ['Design Quality Plan', '設計品質計劃'],
    what: [
      'The project-level quality plan: a cover, the scope of works, and one Design Change sheet for each submission.',
      '專案層面的品質計劃，包括封面、工程範圍，以及每份 submission 各一頁的設計變更表。',
    ],
    body: [
      [
        'The tabs beneath run in the order the document is assembled. A Design Change sheet records **why** that submission happened and what changed, filled in from the incoming material recorded at Stage 1.',
        '下方分頁依文件裝訂次序排列。設計變更表用以說明該份 submission **因何而起**及變更內容，資料取自 Stage 1 所記錄的來文材料。',
      ],
      [
        'Pages appear as submissions are created, so the plan grows with the project. Print the whole set at the end.',
        '頁面會隨 submission 建立而增加，計劃書亦隨專案擴充。可於完成後整份列印。',
      ],
    ],
  },

  // ---- global ------------------------------------------------------------
  saveGate: {
    title: ['Choosing a file is not saving it', '選擇檔案並不等於已儲存'],
    what: [
      'Every upload takes effect only when you press Save.',
      '所有上傳均須按 Save 後才會正式寫入。',
    ],
    body: [
      [
        'Before you save, the file is only staged — shown in a dashed frame with an amber "Not saved yet" badge.',
        '儲存前，檔案僅屬暫存狀態，畫面會以虛線框及琥珀色「Not saved yet」標示。',
      ],
      [
        'If you picked the wrong file, just remove it. Nothing is left behind in Google Drive or in the record.',
        '如選錯檔案，直接移除即可，不會在 Google Drive 或紀錄中留下任何痕跡。',
      ],
    ],
  },

  ownership: {
    title: ['Who can edit or delete an entry', '誰可修改或刪除紀錄'],
    what: [
      'Any Design Team member may edit or delete any entry — files and records — not only their own.',
      'Design Team 任何成員均可修改或刪除任何紀錄（包括文件及紀錄），不限於自己輸入的項目。',
    ],
    body: [
      [
        'General, Site Management and Management may edit or delete only their own comments; otherwise they open and download, and change nothing.',
        'General、Site Management 及 Management 只可修改或刪除自己的意見；其餘只可開啟及下載文件，不可更改。',
      ],
      [
        'Every entry still shows who made it, and “(edited)” once someone has changed it.',
        '每項紀錄仍會顯示輸入者；經修改的紀錄會標示「(edited)」。',
      ],
    ],
  },

  deleteBehaviour: {
    title: ['What happens when you delete', '刪除後檔案的處理'],
    what: [
      'Deleting is permanent: the record is removed from the database and its file is deleted from Nextcloud straight away.',
      '刪除即永久生效：紀錄會即時從資料庫移除，相關文件亦會即時從 Nextcloud 刪除。',
    ],
    body: [
      [
        'There is no bin and no undo. Deleting a comment also deletes its replies; deleting a submission or package deletes everything filed under it.',
        '系統不設回收站，亦無法復原。刪除意見會連同其回覆一併刪除；刪除 Submission 或 Package 會刪除其下所有內容。',
      ],
      [
        'A register or Design Quality Plan entry that linked to a deleted file keeps its text, but its link no longer opens.',
        '登記表或 Design Quality Plan 中曾連結該文件的項目會保留文字，但連結將無法再開啟。',
      ],
    ],
  },

  // ---- project page ------------------------------------------------------
  addPackage: {
    title: ['Submission Package', '入則分項（Package）'],
    what: [
      'One scope of works — Foundation, Pile Cap, ELS, Hoarding, and so on.',
      '一個工程範圍，例如 Foundation、Pile Cap、ELS、Hoarding 等。',
    ],
    points: [
      [
        'A Package is never "completed"',
        'Only the submissions inside it reach an outcome, which is why there is no "complete package" button.',
        '只有其下的 submission 會有最終結果，因此系統並無「完成 package」的操作。',
      ],
    ],
    body: [
      [
        'A Package is a container: it holds this scope’s submissions, one round after another.',
        'Package 是一個容器，會持續收納該範圍歷次的 submission。',
      ],
      ['Choosing "Others" requires you to enter a name.', '選擇「Others」時須自行輸入名稱。'],
    ],
  },

  addSubmission: {
    title: ['Creating a Submission', '建立新的 Submission'],
    what: [
      'One round of design documents, taken through all three stages.',
      '一輪設計文件，須完整經過三個 Stage。',
    ],
    points: [
      [
        'Submission type',
        'Its place in the statutory sequence. **It need not start at 1st Submission** — taking over a job part-way means our first submission may already be, say, the 2nd Amendment.',
        '即該次遞交在法定序列中的位置。**不一定由 1st Submission 開始** —— 若接手他人已開展的工程，我方首次遞交可能已是 2nd Amendment。',
      ],
      [
        'Attempt',
        'Which try at the same number. The number advances **only after an Approval**: a 5th Amendment that is disapproved comes back as another 5th Amendment, with the attempt increased.',
        '即同一編號的第幾次嘗試。編號**僅於獲批後才會遞增**：5th Amendment 被拒後，下一次仍為 5th Amendment，只是 attempt 加一。',
      ],
      [
        'Major Amendment',
        'Ticking this extends the statutory review window from one month to two, the same as a 1st Submission.',
        '勾選後，法定審批期由一個月延長至兩個月，與 1st Submission 相同。',
      ],
      [
        'External Designer',
        'Tick only when an outside designer or consultant is engaged, and enter the name. The default is none.',
        '只在委聘外部設計師或顧問時勾選，並填寫其名稱。預設為無。',
      ],
      [
        'The two target dates',
        'Draft Design Completion Date — when the design team delivers the draft. Target Approval Date — when the authority is expected to approve; **only an Approval meets it**. Everything in between is recorded as it happens, with no target. The approval date cannot come before the draft date.',
        'Draft Design Completion Date 為設計部交付草稿的日期；Target Approval Date 為預計獲得批准的日期，**只有批准方屬達成**。其餘階段日期只作實際紀錄，不設目標。批准日期不得早於草稿日期。',
      ],
    ],
  },

  approvalRegisterPanel: {
    title: ['Approval Register', '審批登記表（Approval Register）'],
    what: [
      'The authority’s decisions for this package: the drawings approved and their revisions, with each decision letter.',
      '記錄當局就本 package 作出的決定：獲批圖則及其 Revision，並附各決定信件。',
    ],
    points: [
      [
        'A disapproval has no drawings',
        'The authority returns no drawing set when it disapproves — a "disapproved drawing" does not exist, so nothing is uploaded and that column holds the disapproval letter alone.',
        '當局不批准時並不會發還圖則 —— 並無「不批准圖則」此一文件，故毋須上傳，該欄僅載有不批准信。',
      ],
      [
        'One submission occupies one column',
        'Regenerating asks you to confirm an overwrite; it never quietly adds a second column.',
        '重新產生時會先要求確認覆寫，不會自動新增另一欄。',
      ],
      [
        'It lives on the Project page',
        'Not inside the ISO 9001 audit set — this is a project-level record.',
        '此表位於專案頁面，並不屬於 ISO 9001 審核文件組，因其為專案層級的紀錄。',
      ],
    ],
    body: [
      [
        'One sheet per package. Decision numbers run AR-01, AR-02 — deliberately unlike the Outgoing Register’s F1 / E1 so the two can never be confused.',
        '每個 package 一張表。Decision 編號採用 AR-01、AR-02，刻意與 Outgoing Register 的 F1／E1 區別，以免混淆。',
      ],
      [
        'After an Approval or Disapproval is recorded at Stage 3, the app offers to generate this for you.',
        '於 Stage 3 記錄 Approval 或 Disapproval 後，系統會詢問是否即時產生。',
      ],
    ],
  },

  // ---- stages ------------------------------------------------------------
  stageGating: {
    title: ['Why the next stage is locked', '為何下一個 Stage 未能開啟'],
    what: [
      'The three stages run strictly in order; the next one unlocks only once this one records its completion date.',
      '三個 Stage 必須順序進行，須先記錄本階段的完成日期，下一階段方會解鎖。',
    ],
    body: [
      [
        'Within a stage, however, the steps are **not** linear — Internal Review and Submission Design may cycle as often as the work requires.',
        '惟同一 Stage 內的步驟**並非線性**：Internal Review 與 Submission Design 可按實際需要反覆循環。',
      ],
    ],
  },

  incomingMaterials: {
    title: ['Incoming Design Materials', '外來設計資料'],
    what: [
      'Material received from outside that caused this submission to be made.',
      '由外界收到、導致本次 submission 的資料。',
    ],
    points: [
      [
        'This is the source of the "why"',
        'The ISO 9001 Design Change sheet draws "why this submission happened" from here. If nothing is logged, that sheet has to be typed by hand.',
        'ISO 9001 的 Design Change 會由此自動整理「為何進行本次 submission」。若未在此登記，該頁須人手填寫。',
      ],
      [
        'Readable formats',
        'PDF, Word .docx, Excel .xlsx, email .eml / .msg, CAD .dxf. ZIP / RAR / .dwg cannot be read, and will say so.',
        'PDF、Word .docx、Excel .xlsx、電郵 .eml／.msg、CAD .dxf。ZIP／RAR／.dwg 無法讀取，系統會明確說明。',
      ],
      [
        'Received by email? Use the Email tab',
        'Drop the Outlook .msg or .eml in. The AI reads the body and fills in the sender company, the date and an English + Chinese remark; the attachments are pulled out with signature pictures and logos already left out. Check the card, then Save — the email becomes ONE entry with one remark, its attachments folded inside it, each with open and download.',
        '拖入 Outlook .msg 或 .eml。AI 會讀取內文，填寫寄件公司、日期及中英文備註；附件會自動抽出，簽名圖片及標誌已預先剔除。核對預覽卡後按 Save，整封郵件成為一項紀錄、一則備註，附件摺疊於其下，可逐個開啟或下載。',
      ],
      [
        'Deleting an email',
        'Deletes every attachment saved with it too, for good.',
        '刪除郵件會一併永久刪除其所有附件。',
      ],
    ],
    body: [
      [
        'Anything from the client, architect, consultant, E&M, main contractor or site belongs here: revised drawings, instructions, emails, meeting minutes. Anyone else: choose Others and type the name.',
        '客戶、建築師、顧問、機電（E&M）、總承建商或地盤發出的資料均應存放於此：修訂圖則、指示、電郵、會議紀錄等。其他來源請選 Others 並自行填寫。',
      ],
      [
        'Record the source, the channel (Whatsapp / Email / DMS / by hand / other) and the date received. A remark is optional.',
        '須填寫來源、途徑（Whatsapp／Email／DMS／專人送遞／其他）及收到日期，備註為選填。',
      ],
    ],
  },

  draftDesign: {
    title: ['Draft Design', '內部草稿'],
    what: ['The internal draft, not yet issued. Versions D0, D1, D2…', '尚未對外發出的內部草稿，版本為 D0、D1、D2…'],
    body: [
      [
        'This is what Internal Review looks at. The Report and the Drawings **upload separately** — they are two documents.',
        '此為 Internal Review 審視的版本。Report 與 Drawings **須分開上傳**，兩者為獨立文件。',
      ],
    ],
  },

  internalReview: {
    title: ['Internal Review', '內部審核'],
    what: [
      'QS, Tender, Procurement, the Site Team and Management comment here; the Design Team replies.',
      'QS、Tender、Procurement、Site Team 及 Management 在此提出意見，由 Design Team 回覆。',
    ],
    points: [
      [
        'Received by email? Use the Email tab',
        'In Add Comment (or a reply), switch to Email and drop ONE .msg / .eml. The AI reads the mail and its attachments — text first, pictures and scans by sight — then fills in who it is from and an English + Chinese summary, and attaches the mail and its files (signature pictures and logos left out). Check, then Save.',
        '於 Add Comment（或回覆）切換至 Email，拖入一封 .msg／.eml。AI 會讀取郵件及附件（先讀文字，圖片及掃描本以圖像讀取），填入來源及中英文摘要，並附上郵件及附件（簽名圖片及標誌已剔除）。核對後按 Save。',
      ],
    ],
    body: [
      [
        'It may cycle as many times as needed — revise, discuss, revise again — without having to close the stage.',
        '可按需要反覆循環：修改、討論、再修改，毋須急於完成該 Stage。',
      ],
    ],
  },

  submissionDesign: {
    title: ['Submission Design', '送交顧問版本'],
    what: ['The issue that goes out to the consultant. Versions SD1, SD2…', '準備發予顧問的版本，編號為 SD1、SD2…'],
    body: [
      [
        'Kept separate from the Draft because this one actually leaves the office. Internal Review may still cycle against it.',
        '與 Draft 分開，因本版本會實際對外發出。Internal Review 仍可針對此版本繼續循環。',
      ],
    ],
  },

  stage1Complete: {
    title: ['Completing Stage 1', '完成 Stage 1'],
    what: [
      'Enter the "Date sent out to Consultant" — the day it actually went to the consultant.',
      '填寫「Date sent out to Consultant」，即實際送交顧問的日期。',
    ],
    body: [
      [
        'Stage 2 unlocks once this is recorded. The date may be back-dated; it need not be today.',
        '記錄後 Stage 2 方會解鎖。日期可回填，毋須為當日。',
      ],
    ],
  },

  externalReview: {
    title: ['External Review', '外部意見'],
    what: [
      'Comments from the consultant, main contractor, MTR, ICE or client, and our replies.',
      '顧問、總承建商、港鐵、ICE 或客戶的意見，以及我方的回覆。',
    ],
    points: [
      [
        'Received by email? Use the Email tab',
        'In Add Comment (or a reply), switch to Email and drop ONE .msg / .eml. The AI reads the mail and its attachments — text first, pictures and scans by sight — then fills in who it is from and an English + Chinese summary, and attaches the mail and its files (signature pictures and logos left out). Check, then Save.',
        '於 Add Comment（或回覆）切換至 Email，拖入一封 .msg／.eml。AI 會讀取郵件及附件（先讀文字，圖片及掃描本以圖像讀取），填入來源及中英文摘要，並附上郵件及附件（簽名圖片及標誌已剔除）。核對後按 Save。',
      ],
    ],
    body: [
      [
        'Collected and entered by the Design Team. Kept apart from Internal Review because these are external comments.',
        '由 Design Team 統一收集及輸入。與 Internal Review 分開處理，因兩者性質不同。',
      ],
    ],
  },

  reviewedSubmission: {
    title: ['Reviewed Submission', '修訂後版本'],
    what: [
      'The revised issue after the consultant’s comments. Versions R1, R2…',
      '按顧問意見修訂後的版本，編號為 R1、R2…',
    ],
    body: [['Report and Drawings again upload separately.', 'Report 與 Drawings 同樣須分開上傳。']],
  },

  stage2Complete: {
    title: ['Completing Stage 2', '完成 Stage 2'],
    what: ['Enter the "Date submitted to Government".', '填寫「Date submitted to Government」。'],
    warn: [
      'This date starts the statutory clock. Enter it wrongly and every SLA figure is wrong.',
      '此日期為法定時鐘的起算點，一旦填錯，所有 SLA 計算均會出錯。',
    ],
    body: [
      [
        'Once recorded, the app offers to write this issue into the Outgoing Register.',
        '記錄後，系統會詢問是否即時寫入 Outgoing Register。',
      ],
    ],
  },

  submittingAuthorities: {
    title: ['Submitting Authorities', '審批部門'],
    what: [
      'Confirm which statutory bodies are reviewing this submission.',
      '確認正在審批本次 submission 的法定部門。',
    ],
  },

  statutoryDeadline: {
    title: ['Statutory Deadline', '法定審批期限'],
    what: [
      'The review window, counted from the day the submission went to the authority.',
      '由送交當局當日起算的審批期限。',
    ],
    points: [
      ['One month', 'The normal case.', '一般情況。'],
      ['Two months', 'A 1st Submission, or anything ticked as a Major Amendment.', '1st Submission，或已勾選 Major Amendment 者。'],
    ],
    body: [
      [
        'The countdown stops as soon as the submission is concluded — on **any** outcome, not only an approval.',
        'Submission 一旦到達終局即停止倒數，**任何結果**均會停錶，不限於獲批。',
      ],
      [
        'The Design Team may change the deadline, but must give a reason, and the change is kept in the audit trail.',
        'Design Team 可修改期限，惟必須填寫原因，該變更會保留於審核紀錄中。',
      ],
    ],
  },

  finalSubmission: {
    title: ['Final Submission', '最終遞交版本'],
    what: ['The issue actually lodged with the authority. Versions F1, F2…', '實際送交當局的版本，編號為 F1、F2…'],
  },

  authorityDecision: {
    title: ['Recording the authority’s decision', '記錄當局決定'],
    what: ['Four outcomes, each with a different consequence.', '共四種結果，後續流程各異。'],
    points: [
      [
        'Approval',
        'Upload the approval letter and the stamped drawings; the submission concludes. **Only this outcome** lets the next submission take the next number.',
        '上傳批准信及蓋章圖則，submission 即告完結。**僅此結果**方使下一次 submission 取得新編號。',
      ],
      [
        'Disapproval',
        'Upload the disapproval letter; the submission concludes, but is **not** approved.',
        '上傳不批准信，submission 完結，但**不屬**獲批。',
      ],
      ['Withdraw', 'Keep the related correspondence; the submission concludes.', '保留相關通訊，submission 完結。'],
      [
        'Withdraw and Resubmit',
        '**The submission does not conclude.** It is withdrawn and immediately re-lodged: the same submission continues, the statutory clock restarts, and the whole history is kept.',
        '**Submission 不會完結。** 撤回後即時重新遞交，同一 submission 繼續進行，法定時鐘重新起算，全部歷史紀錄保留。',
      ],
    ],
    warn: [
      'Concluded is not the same as Approved. A disapproval or a withdrawal still "concludes" the submission.',
      'Concluded 不等於 Approved。被拒或撤回同樣屬於「完結」，但並非「獲批」。',
    ],
  },

  // ---- registers ---------------------------------------------------------
  outgoingRegister: {
    title: ['Outgoing Register', '發出登記表'],
    what: [
      'The ISO 9001 dispatch register: one column per issue, one row per drawing or report, each cell holding that drawing’s revision at that issue.',
      'ISO 9001 的發出登記表：每次發出佔一欄，每張圖則或報告佔一行，格內為該次發出時的 Revision。',
    ],
    points: [
      [
        'Issue is not Version',
        'An Issue is a dispatch event (F1, E1, R1); a Version is a document revision (R1, F1). The two sequences are independent, and any clash of names is coincidence.',
        'Issue 指一次發出事件（F1、E1、R1）；Version 指文件版本（R1、F1）。兩者為獨立序列，名稱相同純屬巧合。',
      ],
      [
        'Report and Drawings are separate',
        'Two independent sheets, each with its own tick box and date. Uploading drawings does not touch the Report sheet.',
        '兩張獨立表格，各有其勾選及日期。上傳 drawings 不會影響 Report 一表。',
      ],
      [
        'Issue numbers are clickable',
        'They open the file that was actually issued.',
        '可直接開啟該次發出的實際檔案。',
      ],
    ],
  },

  drawingsRead: {
    title: ['Reading the drawings automatically', '圖則自動讀取'],
    what: [
      'The app extracts each sheet’s drawing number, title and revision and fills the register.',
      '系統會自動抽取每張圖則的圖號、標題及 Revision 並填入登記表。',
    ],
    points: [
      [
        'PDF with a text layer (exported from CAD)',
        'Instant, near-perfect, and needs no model at all.',
        '即時完成，準確度極高，且毋須使用任何模型。',
      ],
      [
        'Scanned or image-only PDF',
        'Read by the company AI model (Qwen, run by IT), a few seconds a page. Sideways and upside-down pages are handled, including a file whose pages differ.',
        '由公司 AI 模型（IT 提供的 Qwen）讀取，每頁數秒。可處理打橫或倒轉的頁面，即使同一檔案內各頁方向不同亦可。',
      ],
    ],
    warn: [
      'Rows read from an image are highlighted. In testing the model misread reference codes (FD-08 read as 0D-08). Check every row against the drawing before saving.',
      '由影像讀取的資料行會被標示。測試中模型曾誤讀編號（FD-08 讀成 0D-08）。儲存前務必逐行核對圖則。',
    ],
  },

  reportCoverRead: {
    title: ['Report reference and title', '報告參考編號及標題'],
    what: [
      'The app opens the report’s cover page and takes the reference number, title and amendment the document itself carries.',
      '系統會開啟報告封面，讀取文件本身所載的參考編號、標題及修訂次數。',
    ],
    body: [
      [
        'The same read also picks up the date, the BD reference and all three signatories.',
        '同一次讀取亦會取得日期、BD 檔案編號及三位簽署人。',
      ],
      [
        'If the cover cannot be read, or the report is too large (45-second limit), the naming convention is used instead and the screen says which applied.',
        '若封面無法讀取，或報告過大（45 秒上限），系統會改用命名慣例，畫面會顯示實際採用的方式。',
      ],
    ],
    warn: [
      'On a scanned cover the address and names read accurately, but reference codes do not (DGP0101-FD&PC-01 read as DGPP101-FBPCP-01). Always check the reference yourself.',
      '封面為掃描件時，地址及人名讀取準確，惟參考編號會出錯（DGP0101-FD&PC-01 讀成 DGPP101-FBPCP-01）。編號務必自行核對。',
    ],
  },

  // ---- audit -------------------------------------------------------------
  designChange: {
    title: ['Design Change', '設計變更'],
    what: [
      'One sheet per submission, summarising why this submission was made.',
      '每次 submission 一頁，總結進行該次 submission 的原因。',
    ],
    body: [
      [
        'Filled from the Stage 1 Incoming Design Materials, with three kinds of live link: the incoming file, the register’s drawing issue, and the register’s calculation issue.',
        '內容由 Stage 1 的 Incoming Design Materials 自動填入，並附三類連結：外來檔案、登記表的圖則 issue，以及登記表的計算書 issue。',
      ],
    ],
  },

  readWithAI: {
    title: ['Read materials with AI', '以 AI 讀取資料'],
    what: [
      'Opens this submission’s Stage 1 incoming materials, reads them, and summarises each into one Description of Change.',
      '開啟本次 submission 於 Stage 1 登記的外來資料，讀取內容並各自撮要為一句 Description of Change。',
    ],
    points: [
      ['Readable', 'PDF, Word .docx, Excel .xlsx, email .eml / .msg, CAD .dxf', 'PDF、Word .docx、Excel .xlsx、電郵 .eml／.msg、CAD .dxf'],
      [
        'Not readable',
        'ZIP, RAR, 7z, .dwg — each is listed with its reason, never silently left blank.',
        'ZIP、RAR、7z、.dwg —— 系統會逐項列出原因，不會靜默留空。',
      ],
      [
        'If you see "AI model not reachable"',
        'The company AI model could not be reached. The text was still extracted; only the summary is missing, so type it yourself.',
        '表示暫時無法連接公司 AI 模型。文字已成功抽取，僅欠撮要，自行填寫即可。',
      ],
    ],
    body: [
      [
        '**Nothing is read until you press it** — the app does not fetch material contents on its own.',
        '**必須按下此鍵才會讀取** —— 系統不會自行讀取資料內容。',
      ],
      [
        'Pressing it again is safe: rows are updated in place, never duplicated.',
        '重複按下屬安全操作：系統會更新原有資料行，不會產生重複。',
      ],
    ],
  },

  checklist: {
    title: ['Checklist', '檢查表'],
    what: ['The Buildings Department design submission checklist.', '屋宇署設計提交檢查表。'],
    body: [
      [
        'Only Foundation, Pile Cap and ELS have one, and there is one per submission.',
        '僅 Foundation、Pile Cap 及 ELS 三類設有檢查表，每次 submission 一張。',
      ],
      [
        'From the second submission of the same type onwards, the previous completed sheet is copied over, so you only amend what changed.',
        '同類別第二次或以後的 submission，會自動複製上一份已填妥的版本，只須修改有變動的項目。',
      ],
    ],
  },

  editableFields: {
    title: ['Pale blue means editable', '淺藍色代表可編輯'],
    what: [
      'Fields with a pale blue background can be typed in or amended; white ones are derived by the system.',
      '底色為淺藍的欄位可供輸入或修改；白色欄位由系統推導產生。',
    ],
  },

  signatories: {
    title: ['How signatories are filled', '簽署人的填寫方式'],
    what: ['Derived from the project — no need to choose each time.', '由專案自動推導，毋須每次選擇。'],
    points: [
      ['Prepared by', 'The project’s Design lead.', '該專案的設計負責人。'],
      ['Checked / Reviewed by', 'Lau Shing Chi (Crimson).', 'Lau Shing Chi (Crimson)。'],
      [
        'Approved by',
        'Wai Hon Man for Kin Wing projects; Lam Hoi Fan (James) for DrilTech.',
        'Kin Wing 專案為 Wai Hon Man；DrilTech 專案為 Lam Hoi Fan (James)。',
      ],
    ],
    body: [['The names fill themselves in, but that is not a signature. Each person presses **Sign**, and the system records who signed and when.', '姓名由系統自動填入，但不等於已簽署。各簽署人須按 **Sign**，系統會記錄簽署人及時間。']],
  },

  printA4: {
    title: ['Printing', '列印'],
    what: [
      'All three documents print on A4, and table headings repeat on every page.',
      '三份文件均支援 A4 列印，表格標題會在每頁重複顯示。',
    ],
    body: [
      [
        'Use Chrome and select A4. The browser’s own header and footer (address, date) are already suppressed; only the page number remains.',
        '請使用 Chrome 並選擇 A4。瀏覽器本身的頁首及頁尾（網址、日期）已停用，僅保留頁碼。',
      ],
      [
        'On-screen controls — buttons, notices, and this (?) itself — are not printed.',
        '畫面上的操作元件（按鈕、提示，以及此 (?) 本身）不會列印出來。',
      ],
    ],
  },
};
