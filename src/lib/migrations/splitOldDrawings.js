// ---------------------------------------------------------------------------
// ONE-OFF MIGRATION (SCL, 2026-12-21): cut single-drawing PDFs for register
// issues made before splitting existed. New issues are split on Save, so this
// is never needed again — there is deliberately no button for it.
//
// Runs in the browser (the drawing reader needs pdf.js and the model), from
// the dev server's page console:
//
//   const m = await import('/design/src/lib/migrations/splitOldDrawings.js');
//   const plan = await m.planSplit();      // reads every old issue, writes NOTHING
//   m.printPlan(plan);                     // the matching report to check
//   await m.applySplit(plan);              // cuts, uploads, saves the registers
//
// To run against PROD, point a dev server at PROD's API and run the same three
// lines. Re-running is safe: an issue whose rows already have files is skipped.
//
// A row is matched to a page by drawing number (spaces and case ignored). A
// row with no matching page is left without a single file — never guessed.
// ---------------------------------------------------------------------------

import { useStore } from '../../store/useStore';
import { getStorage, base64ToBytes } from '../../services/storage';
import { mockProjects } from '../../data/mockProjects';
import { extractDrawingsSmart } from '../drawingExtract';
import { splitDrawingSet } from '../drawingSplit';
import { normalizeRegister, REPORT_SHEET } from '../../models/outgoingRegister';
import { normalizeRecord } from '../../models/approvalRegister';

const norm = (s) => String(s || '').replace(/\s+/g, '').toUpperCase();

/** Each register issue that has a drawing set and rows still without files. */
function pendingIssues(projectId, kind, doc) {
  const out = [];
  for (const [sheetKey, sheet] of Object.entries(doc?.sheets || {})) {
    if (sheetKey === REPORT_SHEET) continue; // reports are never split
    for (const issue of sheet?.issues || []) {
      if (!issue.fileUrl) continue;
      const rows = (sheet.rows || []).filter((r) => r.cells?.[issue.id] && !r.files?.[issue.id]);
      if (rows.length) out.push({ projectId, kind, sheetKey, issue, rows });
    }
  }
  return out;
}

/** The single-file tag: "F3", or "Approved 2026-03-15". */
const tagFor = (kind, issue) => (kind === 'outgoing' ? issue.no : `${issue.outcome || 'Approved'} ${issue.date || issue.no}`);

/**
 * Read every pending issue's drawing set and match pages to rows. Writes nothing.
 * @returns {Promise<Array>} the plan
 */
export async function planSplit({ log = console.log } = {}) {
  const st = useStore.getState();
  const plan = [];
  for (const p of mockProjects) {
    const outgoing = normalizeRegister(await st.loadAuditDoc(p.id, 'outgoing'));
    const approvals = normalizeRecord(await st.loadProjectDoc(p.id, 'approvals'));
    for (const job of [...pendingIssues(p.id, 'outgoing', outgoing), ...pendingIssues(p.id, 'approvals', approvals)]) {
      log(`Reading ${job.projectId} ${job.kind} ${job.sheetKey} ${job.issue.no} …`);
      let pages = [];
      let error = '';
      let bytes = null;
      try {
        const { base64 } = await getStorage().fetchDocument(job.issue.fileUrl);
        bytes = base64ToBytes(base64);
        const { rows } = await extractDrawingsSmart(base64ToBytes(base64), {});
        pages = rows;
      } catch (e) {
        error = e.message || String(e);
      }
      const byNo = new Map(pages.filter((r) => r.drawingNo && r.page).map((r) => [norm(r.drawingNo), r]));
      const matches = job.rows.map((r) => {
        const hit = byNo.get(norm(r.drawingNo));
        return { rowId: r.id, drawingNo: r.drawingNo, revision: r.cells[job.issue.id], page: hit?.page || null, readAs: hit ? `${hit.drawingNo} rev ${hit.revision || '-'}` : '' };
      });
      const unused = pages.filter((r) => !job.rows.some((x) => norm(x.drawingNo) === norm(r.drawingNo))).map((r) => `${r.drawingNo || '(no number)'} p.${r.page}`);
      plan.push({ ...job, tag: tagFor(job.kind, job.issue), bytes, error, matches, unused });
    }
  }
  return plan;
}

/** The matching report, as a table per issue. */
export function printPlan(plan) {
  const lines = [];
  for (const j of plan) {
    const ok = j.matches.filter((m) => m.page).length;
    lines.push(`\n=== ${j.projectId} · ${j.kind} · ${j.sheetKey} · ${j.issue.no} (${j.tag}) — ${ok}/${j.matches.length} matched${j.error ? ` · ERROR: ${j.error}` : ''}`);
    for (const m of j.matches) lines.push(`  ${m.page ? `p.${String(m.page).padStart(2)}` : ' --  '}  ${m.drawingNo}  rev ${m.revision}${m.page ? '' : '   ← no page found, left without a file'}`);
    if (j.unused.length) lines.push(`  (pages read but not in the register: ${j.unused.join(', ')})`);
  }
  const text = lines.join('\n');
  console.log(text);
  return text;
}

/** Cut, upload and save. Each register is saved once, after all its issues are cut. */
export async function applySplit(plan, { log = console.log } = {}) {
  const st = useStore.getState();
  const touched = new Map(); // `${projectId}|${kind}` → doc
  const load = async (projectId, kind) => {
    const k = `${projectId}|${kind}`;
    if (!touched.has(k)) {
      touched.set(
        k,
        kind === 'outgoing'
          ? normalizeRegister(await st.loadAuditDoc(projectId, 'outgoing'))
          : normalizeRecord(await st.loadProjectDoc(projectId, 'approvals'))
      );
    }
    return touched.get(k);
  };

  let made = 0;
  for (const j of plan) {
    const entries = j.matches.filter((m) => m.page);
    if (!entries.length || !j.bytes) continue;
    const { files } = await splitDrawingSet({
      bytes: j.bytes,
      setFileUrl: j.issue.fileUrl,
      projectId: j.projectId,
      tag: j.tag,
      entries,
    });
    const doc = await load(j.projectId, j.kind);
    const sheet = doc.sheets[j.sheetKey];
    sheet.rows = sheet.rows.map((r) => {
      const m = entries.find((e) => e.rowId === r.id);
      const f = m && files.get(m.drawingNo);
      return f ? { ...r, files: { ...(r.files || {}), [j.issue.id]: f } } : r;
    });
    made += files.size;
    log(`${j.projectId} ${j.kind} ${j.issue.no}: ${files.size} single drawing(s) cut`);
  }
  for (const [k, doc] of touched) {
    const [projectId, kind] = k.split('|');
    if (kind === 'outgoing') await st.saveAuditDoc(projectId, 'outgoing', doc);
    else await st.saveProjectDoc(projectId, 'approvals', doc);
  }
  log(`Done: ${made} single drawing file(s), ${touched.size} register(s) saved.`);
  return made;
}

/**
 * Re-cut every single-drawing file already in the registers, in place (same
 * folder, same name, so the registers need no change). Used once on
 * 2026-12-21: the first cut carried the whole set inside every one-page PDF
 * (cross-page links), 15 MB each. A share link made on an old file dies with
 * it; the next Copy link makes a new one.
 */
export async function recutSingles({ log = console.log } = {}) {
  const { loadDrawingSet, extractPage, folderOfFileUrl } = await import('../drawingSplit');
  const st = useStore.getState();
  const storage = getStorage();
  let done = 0;
  let after = 0;
  for (const p of mockProjects) {
    const regs = [
      normalizeRegister(await st.loadAuditDoc(p.id, 'outgoing')),
      normalizeRecord(await st.loadProjectDoc(p.id, 'approvals')),
    ];
    for (const reg of regs) {
      for (const sheet of Object.values(reg.sheets || {})) {
        for (const issue of sheet.issues || []) {
          const singles = (sheet.rows || []).map((r) => r.files?.[issue.id]).filter((f) => f?.fileUrl && f.page);
          if (!singles.length || !issue.fileUrl) continue;
          const { base64 } = await storage.fetchDocument(issue.fileUrl);
          const set = await loadDrawingSet(base64ToBytes(base64));
          for (const f of singles) {
            const bytes = await extractPage(set, f.page);
            await storage.deleteDocument(f.fileUrl);
            await storage.uploadDocument({
              file: new File([bytes], f.fileName, { type: 'application/pdf' }),
              fileName: f.fileName,
              mimeType: 'application/pdf',
              folderPath: folderOfFileUrl(f.fileUrl),
            });
            after += bytes.length;
            done += 1;
          }
          log(`${p.id} ${issue.no}: ${singles.length} re-cut`);
        }
      }
    }
  }
  log(`Done: ${done} file(s), now ${Math.round(after / 1048576)} MB in all`);
  return { done, afterMB: Math.round(after / 1048576) };
}
