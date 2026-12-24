import { create } from 'zustand';
import { ROLES, OTHERS_PACKAGE } from '../models/schema';
import { getStorage } from '../services/storage';
import { readIdentity, writeIdentity, clearIdentity, joinRoster } from '../lib/identity';
import { todayISO } from '../lib/dates';
import { AUDIT_DOC_KEYS } from '../lib/auditStatus';

// ---------------------------------------------------------------------------
// Global store. Holds the current session (role), the in-app notification
// feed, and per-submission record streams loaded on demand. Domain mutations
// append immutable records and persist through the storage abstraction.
// ---------------------------------------------------------------------------

const submissionKey = (projectId, packageId, submissionId) =>
  `${projectId}/${packageId}/${submissionId}`;

// A fresh, empty submission state document.
function emptySubmissionState() {
  return {
    records: [], // append-only audit stream (see models/schema RECORD_TYPES)
    completion: { 1: null, 2: null, 3: null }, // stage -> recorded date
    deadline: null, // Stage 3 statutory due date (ISO)
    authorities: [], // Stage 3 selected authorities
    // High-water mark of the highest version sequence ever issued per upload
    // slot ("stage:docType:block"). Version numbers must never be reused, so
    // this is independent of how many versions currently exist — deleting a
    // version does not lower it. See appendVersion.
    versionCounters: {},
  };
}

export const submissionKeyOf = submissionKey;

/** Every file a record points at: its own document and any attachments. */
function filesOf(records) {
  const urls = [];
  for (const r of records || []) {
    if (r?.fileUrl) urls.push(r.fileUrl);
    for (const a of r?.attachments || []) if (a?.fileUrl) urls.push(a.fileUrl);
  }
  return [...new Set(urls)];
}

/**
 * Delete files for good, one at a time. Files go FIRST and the record after:
 * if Nextcloud refuses, the record is still there to retry from, instead of a
 * file left behind with nothing pointing at it.
 */
async function deleteFiles(urls) {
  for (const url of urls) {
    // eslint-disable-next-line no-await-in-loop
    await getStorage().deleteDocument(url);
  }
}

// ----- Package helpers ------------------------------------------------------

// `retired` keeps submissions that were deleted, so the Cleanup Queue can still
// reach the files they left in Drive. Dropping them from `submissions` alone
// would strand those files with nothing pointing at them.
const emptyPackagesDoc = () => ({ packages: [], submissions: {}, retired: {} });

// Standard scopes get a stable slug id; 'Others' gets a unique suffix so a
// project can carry several differently-named custom packages.
function makePackageId(type, label) {
  const slug = (s) => String(s).trim().replace(/\s+/g, '-').replace(/[^\w-]/g, '');
  return type === OTHERS_PACKAGE ? `Others-${slug(label)}` : slug(type);
}

// Tolerates the pre-2026-07-17 shape, where `packages` was a map of
// packageId -> submissions[] seeded from the hard-coded mock project data.
function normalizePackagesDoc(data) {
  if (!data) return emptyPackagesDoc();
  if (Array.isArray(data.packages)) {
    return {
      packages: data.packages,
      submissions: data.submissions || {},
      retired: data.retired || {},
      closed: data.closed || null, // { at, by, role } once the project is marked completed
      closedLog: data.closedLog || [], // every completion and reopening
    };
  }
  const legacy = data.packages || {};
  return {
    packages: Object.keys(legacy).map((id) => ({
      id,
      type: id,
      name: id,
      createdDate: todayISO(),
    })),
    submissions: legacy,
  };
}

const CLOSED_MESSAGE =
  'This project is marked completed. Reopen it before adding anything. · 此項目已完成，請先重新開啟。';

const stored = readIdentity();

export const useStore = create((set, get) => ({
  // ----- Session ----------------------------------------------------------
  // Nobody is signed in until they say who they are (see IdentityGate). The old
  // hardcoded name made every tester the same person, which left ownership —
  // "you may only edit your own records" — impossible to exercise.
  role: stored?.role || ROLES.DESIGN,
  currentUser: stored?.name || '',
  signedIn: !!stored?.name,
  setRole: (role) => {
    set({ role });
    const id = { name: get().currentUser, role };
    writeIdentity(id);
    joinRoster(id).catch(() => {});
  },
  setUser: (currentUser) => set({ currentUser }),
  signIn: ({ name, role }) => set({ currentUser: name, role, signedIn: true }),
  signOut: () => {
    clearIdentity();
    set({ currentUser: '', signedIn: false });
  },

  // ----- Notifications (in-app bell) --------------------------------------
  notifications: [],
  pushNotification: (n) =>
    set((st) => ({
      notifications: [
        {
          id: `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          read: false,
          time: new Date().toISOString(),
          ...n, // { kind: 'comment'|'deadline'|'system', title, body, link }
        },
        ...st.notifications,
      ],
    })),
  markNotificationRead: (id) =>
    set((st) => ({
      notifications: st.notifications.map((x) => (x.read || x.id !== id ? x : { ...x, read: true })),
    })),
  markAllRead: () =>
    set((st) => ({ notifications: st.notifications.map((x) => ({ ...x, read: true })) })),

  // ----- Global confirm dialog --------------------------------------------
  // Any destructive action awaits confirm(); a single <ConfirmHost/> renders
  // the dialog and resolves the promise. Keeps every delete behind one gate.
  confirmState: null, // { title, message, confirmLabel, thirdLabel, resolve }
  confirm(opts = {}) {
    return new Promise((resolve) => {
      set({
        confirmState: {
          title: opts.title || 'Please confirm',
          message: opts.message || 'Are you sure?',
          confirmLabel: opts.confirmLabel || 'Delete',
          // Optional middle button (e.g. "Discard"). closeConfirm resolves 'third'
          // for it; boolean callers are unaffected.
          thirdLabel: opts.thirdLabel || null,
          // 'danger' (default) warns in red; 'question' is a neutral yes/no ask,
          // so a plain question does not look like it destroys something.
          tone: opts.tone || 'danger',
          resolve,
        },
      });
    });
  },
  closeConfirm(result) {
    const cs = get().confirmState;
    if (cs) {
      cs.resolve(result);
      set({ confirmState: null });
    }
  },

  // ----- Project packages & their submissions ------------------------------
  // projectPackages[projectId] = {
  //   packages:    [ {id, type, name, createdDate} ],          ← chosen by Design Team
  //   submissions: { [packageId]: [ {id, name, majorAmendment, target*Date, createdDate} ] }
  // }
  // Persisted under the "<projectId>/packages" state key.
  projectPackages: {},

  // Which projects have been read from the backend SUCCESSFULLY. A failed read
  // falls back to an empty document, and writing that back would erase every
  // package and submission in the project — which is exactly how a Foundation
  // package and its submission were lost during testing on 2026-08-05.
  packagesLoaded: {},

  async loadPackages(projectId) {
    let doc;
    let ok = true;
    try {
      doc = normalizePackagesDoc(await getStorage().loadState(`${projectId}/packages`));
    } catch {
      ok = false;
      doc = get().projectPackages[projectId] || emptyPackagesDoc();
    }
    set((st) => ({
      projectPackages: { ...st.projectPackages, [projectId]: doc },
      packagesLoaded: { ...st.packagesLoaded, [projectId]: ok || !!st.packagesLoaded[projectId] },
    }));
    return doc;
  },

  /**
   * Every project's package list, then every submission's records, in TWO
   * requests total — however many projects and submissions there are.
   *
   * The dashboard counts KPIs across the whole portfolio, so it needs all of
   * it. Asking per project meant the number of requests grew with the company's
   * workload, on a backend whose per-request failure is independent: more
   * requests is not just slower, it is likelier to come back incomplete.
   *
   * The successfully-read flag is set per project exactly as the single load
   * does it, so the write guard keeps protecting projects that did not arrive.
   */
  async loadPortfolio(projectIds) {
    const ids = [...new Set(projectIds.filter(Boolean))];
    if (!ids.length) return;

    let docs = {};
    let ok = true;
    try {
      docs = await getStorage().loadStates(ids.map((id) => `${id}/packages`));
    } catch {
      ok = false;
    }

    const targets = [];
    set((st) => {
      const projectPackages = { ...st.projectPackages };
      const packagesLoaded = { ...st.packagesLoaded };
      ids.forEach((id) => {
        const doc = ok
          ? normalizePackagesDoc(docs[`${id}/packages`])
          : st.projectPackages[id] || emptyPackagesDoc();
        projectPackages[id] = doc;
        packagesLoaded[id] = ok || !!st.packagesLoaded[id];
        Object.entries(doc.submissions || {}).forEach(([packageId, list]) =>
          (list || []).forEach((sub) => targets.push(submissionKey(id, packageId, sub.id)))
        );
      });
      return { projectPackages, packagesLoaded };
    });

    if (!targets.length) return;
    try {
      const states = await getStorage().loadStates(targets);
      set((st) => {
        const submissions = { ...st.submissions };
        const unreadable = { ...st.unreadableSubmissions };
        targets.forEach((key) => {
          submissions[key] = states[key] || emptySubmissionState();
          unreadable[key] = false;
        });
        return { submissions, unreadableSubmissions: unreadable };
      });
    } catch {
      set((st) => {
        const unreadable = { ...st.unreadableSubmissions };
        targets.forEach((key) => {
          unreadable[key] = true;
        });
        return { unreadableSubmissions: unreadable };
      });
    }
  },

  async _persistPackages(projectId, doc) {
    // Refuse to write a document we never managed to read. Without this, one
    // failed load turns the next "Add Package" into a wipe of the project.
    if (!get().packagesLoaded[projectId]) {
      throw new Error(
        'This project has not loaded yet — reload the page before adding or changing anything, so nothing already saved is overwritten.'
      );
    }
    const before = get().projectPackages[projectId];
    set((st) => ({ projectPackages: { ...st.projectPackages, [projectId]: doc } }));
    try {
      await getStorage().saveState(`${projectId}/packages`, doc);
    } catch (e) {
      console.error('Persist packages failed:', e);
      // Take it off the screen again and say so: a package that is not stored must not look added.
      set((st) =>
        st.projectPackages[projectId] === doc
          ? { projectPackages: { ...st.projectPackages, [projectId]: before } }
          : {}
      );
      throw new Error(`Could not save — nothing was stored. Try again. · 未能儲存，請再試一次。(${e?.message || e})`);
    }
  },

  /**
   * Mark a project completed, or reopen it. Written on top of the stored
   * document and allowed to fail loudly. Whether it MAY be completed is decided
   * by lib/auditStatus completionBlockers, at the call site.
   */
  async setProjectClosed(projectId, closed) {
    const key = `${projectId}/packages`;
    const doc = normalizePackagesDoc(await getStorage().loadState(key));
    const stamp = { at: new Date().toISOString(), by: get().currentUser, role: get().role };
    const next = {
      ...doc,
      closed: closed ? stamp : null,
      closedLog: [...(doc.closedLog || []), { action: closed ? 'completed' : 'reopened', ...stamp }],
    };
    await getStorage().saveState(key, next);
    set((st) => ({
      projectPackages: { ...st.projectPackages, [projectId]: next },
      packagesLoaded: { ...st.packagesLoaded, [projectId]: true },
    }));
  },

  async addPackage(projectId, { type, name }) {
    const doc = get().projectPackages[projectId] || emptyPackagesDoc();
    if (doc.closed) throw new Error(CLOSED_MESSAGE);
    const label = (type === OTHERS_PACKAGE ? name : type)?.trim();
    if (!label) throw new Error('A package name is required.');
    if (doc.packages.some((p) => p.name.toLowerCase() === label.toLowerCase())) {
      throw new Error(`"${label}" is already in this project.`);
    }
    const pkg = { id: makePackageId(type, label), type, name: label, createdDate: todayISO() };
    await get()._persistPackages(projectId, { ...doc, packages: [...doc.packages, pkg] });
    return pkg;
  },

  // The id stays fixed on edit so existing submissions and their record streams
  // stay attached to the package.
  async updatePackage(projectId, packageId, { type, name }) {
    const doc = get().projectPackages[projectId] || emptyPackagesDoc();
    const label = (type === OTHERS_PACKAGE ? name : type)?.trim();
    if (!label) throw new Error('A package name is required.');
    if (doc.packages.some((p) => p.id !== packageId && p.name.toLowerCase() === label.toLowerCase())) {
      throw new Error(`"${label}" is already in this project.`);
    }
    const packages = doc.packages.map((p) => (p.id === packageId ? { ...p, type, name: label } : p));
    await get()._persistPackages(projectId, { ...doc, packages });
  },

  /**
   * Delete a package and everything filed under it, for good: every
   * submission's files leave Nextcloud and every submission's record stream
   * leaves the database. No bin, no backup (decision 2026-12-18).
   *
   * Leaving the streams behind is not an option: recreating a package of the
   * same name would silently re-adopt them (seen once: a brand-new Pile Cap
   * submission opened showing Stage 1 and 2 complete with old files).
   */
  async deletePackage(projectId, packageId) {
    const doc = get().projectPackages[projectId] || emptyPackagesDoc();
    for (const sub of doc.submissions[packageId] || []) {
      // eslint-disable-next-line no-await-in-loop
      await get()._purgeSubmission(projectId, packageId, sub.id);
    }
    const fresh = get().projectPackages[projectId] || emptyPackagesDoc();
    const submissions = { ...fresh.submissions };
    delete submissions[packageId];
    const retired = { ...(fresh.retired || {}) };
    delete retired[packageId];
    await get()._persistPackages(projectId, {
      ...fresh,
      packages: fresh.packages.filter((p) => p.id !== packageId),
      submissions,
      retired,
    });
  },

  /** Files out of Nextcloud, then the stream out of the database. */
  async _purgeSubmission(projectId, packageId, submissionId) {
    const key = submissionKey(projectId, packageId, submissionId);
    const state = get().submissions[key] || (await getStorage().loadState(key));
    await deleteFiles(filesOf(state?.records));
    await getStorage().deleteState(key);
    set((s) => {
      const next = { ...s.submissions };
      delete next[key];
      return { submissions: next };
    });
  },

  /**
   * Correct a submission that was entered wrongly — its name, whether it is a
   * major amendment, its target dates, the external designer.
   *
   * The ID NEVER changes, even when the name does. It is the key the whole
   * record stream hangs off (`projectId/packageId/submissionId`) and the URL
   * people bookmark; re-deriving it from a corrected name would orphan every
   * upload and comment already filed against it.
   *
   * Renaming does move where FUTURE uploads land in Drive, since the folder is
   * named after the submission. Files already there stay where they are — the
   * caller warns about that when the submission has records.
   */
  async updateSubmission(projectId, packageId, submissionId, patch) {
    const doc = get().projectPackages[projectId] || emptyPackagesDoc();
    const list = doc.submissions[packageId] || [];
    const current = list.find((s) => s.id === submissionId);
    if (!current) throw new Error('That submission no longer exists.');

    const name = (patch.name ?? current.name).trim();
    if (list.some((s) => s.id !== submissionId && s.name === name)) {
      throw new Error(`"${name}" already exists in this package.`);
    }

    const next = {
      ...current,
      name,
      majorAmendment: patch.majorAmendment ?? current.majorAmendment,
      startDate: patch.startDate ?? current.startDate ?? '',
      targetDraftDate: patch.targets?.targetDraftDate ?? current.targetDraftDate,
      targetApprovalDate: patch.targets?.targetApprovalDate ?? current.targetApprovalDate,
      externalDesigner: (patch.externalDesigner ?? current.externalDesigner ?? '').trim(),
    };
    await get()._persistPackages(projectId, {
      ...doc,
      submissions: {
        ...doc.submissions,
        [packageId]: list.map((s) => (s.id === submissionId ? next : s)),
      },
    });
    return next;
  },

  /**
   * Remove a submission that should not have been created.
   *
   * Two things happen first, and both matter:
   *
   *   1. Every record that carries a FILE is flagged for cleanup, so the
   *      documents already in Drive stay reachable by an Admin. Deleting is not
   *      licence to strand files — same principle as deleting a single record.
   *   2. The submission is moved to `retired` rather than dropped, because the
   *      Cleanup Queue walks the submission list to find flagged records. A
   *      submission that simply vanished would take its flagged files out of
   *      the queue with it, and nothing would ever point at them again.
   *
   * The record stream itself is left intact under its own key. It is the audit
   * trail; an Admin purge is what removes it.
   */
  /**
   * Move a submission's record stream aside so a submission of the same name can
   * start genuinely empty.
   *
   * The stream is NOT thrown away — a submission id is derived from its name, so
   * "delete then recreate" and "I deleted the wrong one" look identical from
   * here, and the records may be the only copy of what was filed.
   *
   * The archive key is deliberately not derivable from any packages document,
   * so no board or dashboard read can reach it: every read path builds its keys
   * from `doc.submissions`, never by scanning the sheet.
   */
  async archiveSubmissionRecords(projectId, packageId, submissionId) {
    const key = submissionKey(projectId, packageId, submissionId);
    const existing = await getStorage().loadState(key);
    if (!existing?.records?.length) return null;

    const archiveKey = `${key}__archived-${todayISO()}`;
    await getStorage().saveState(archiveKey, {
      ...existing,
      archivedAt: new Date().toISOString(),
      archivedBy: get().currentUser,
    });
    // Only once the copy is safely written.
    await get()._persist(key, emptySubmissionState());
    return archiveKey;
  },

  /**
   * Delete a submission for good: its files leave Nextcloud (with the folders
   * they leave empty), its record stream leaves the database, and it leaves the
   * package list. No bin, no backup (decision 2026-12-18).
   */
  async deleteSubmission(projectId, packageId, submissionId) {
    await get()._purgeSubmission(projectId, packageId, submissionId);
    const doc = get().projectPackages[projectId] || emptyPackagesDoc();
    const list = doc.submissions[packageId] || [];
    if (!list.some((s) => s.id === submissionId)) return;
    await get()._persistPackages(projectId, {
      ...doc,
      submissions: { ...doc.submissions, [packageId]: list.filter((s) => s.id !== submissionId) },
    });
  },

  async addSubmission(projectId, packageId, { name, majorAmendment = false, startDate = '', targets = {}, externalDesigner = '' }) {
    const doc = get().projectPackages[projectId] || emptyPackagesDoc();
    if (doc.closed) throw new Error(CLOSED_MESSAGE);
    const list = doc.submissions[packageId] || [];
    const submission = {
      id: name.trim().replace(/\s+/g, '-'),
      name: name.trim(),
      majorAmendment,
      startDate: startDate || todayISO(), // when design work began; the timeline's Stage 1
      targetDraftDate: targets.targetDraftDate || '',
      targetApprovalDate: targets.targetApprovalDate || '',
      externalDesigner: externalDesigner.trim(), // '' = none (default); optional free-text name otherwise
      createdDate: todayISO(),
    };
    if (list.some((s) => s.id === submission.id)) {
      throw new Error(`"${submission.name}" already exists in this package.`);
    }
    await get()._persistPackages(projectId, {
      ...doc,
      submissions: { ...doc.submissions, [packageId]: [...list, submission] },
    });
    return submission;
  },

  getSubmissionMeta(projectId, packageId, submissionId) {
    const list = get().projectPackages[projectId]?.submissions?.[packageId] || [];
    return list.find((s) => s.id === submissionId) || null;
  },

  // ----- Submission record streams ----------------------------------------
  // Keyed by "projectId/packageId/submissionId".
  submissions: {},
  loadingSubmission: false,
  // Keys whose record stream could not be read. NOT the same as an empty
  // submission, and the board must not draw them as one.
  unreadableSubmissions: {},

  async loadSubmission(projectId, packageId, submissionId) {
    const key = submissionKey(projectId, packageId, submissionId);
    set({ loadingSubmission: true });
    try {
      const remote = await getStorage().loadState(key);
      const state = remote || emptySubmissionState();
      set((st) => ({
        submissions: { ...st.submissions, [key]: state },
        unreadableSubmissions: { ...st.unreadableSubmissions, [key]: false },
      }));
      return state;
    } catch {
      // Never read = unknown, not empty. _persist refuses to write over it.
      const known = get().submissions[key];
      const state = known || emptySubmissionState();
      set((st) => ({
        submissions: { ...st.submissions, [key]: state },
        unreadableSubmissions: known ? st.unreadableSubmissions : { ...st.unreadableSubmissions, [key]: true },
      }));
      return state;
    } finally {
      set({ loadingSubmission: false });
    }
  },

  getSubmission(projectId, packageId, submissionId) {
    return get().submissions[submissionKey(projectId, packageId, submissionId)] || emptySubmissionState();
  },

  // Load every submission state in a project at once so the project board can
  // show each submission's live status. Fetched in parallel and merged one by
  // one, so the board fills in progressively instead of waiting for the slowest.
  async loadProjectSubmissionStates(projectId) {
    const doc = get().projectPackages[projectId];
    if (!doc) return;
    const targets = [];
    Object.entries(doc.submissions || {}).forEach(([packageId, list]) =>
      (list || []).forEach((s) => targets.push([packageId, s.id]))
    );
    // ONE request for the whole board, not one per submission. A project with
    // 48 submissions used to fire 48 requests at a script that answers in
    // seconds and fails individual requests at random; the board was as slow as
    // the unluckiest of them.
    const keys = targets.map(([packageId, submissionId]) =>
      submissionKey(projectId, packageId, submissionId)
    );
    try {
      const states = await getStorage().loadStates(keys);
      set((st) => {
        const submissions = { ...st.submissions };
        const unreadable = { ...st.unreadableSubmissions };
        keys.forEach((key) => {
          // A key the backend does not know is genuinely a submission with no
          // records yet. That is different from a read that FAILED, which is
          // the catch below.
          submissions[key] = states[key] || emptySubmissionState();
          unreadable[key] = false;
        });
        return { submissions, unreadableSubmissions: unreadable };
      });
    } catch {
      // A failed read is NOT an empty submission. Saying "Stage 1 in progress"
      // here once made a submission well into Stage 2 look like it had been
      // wiped — the data was safe the whole time.
      set((st) => {
        const unreadable = { ...st.unreadableSubmissions };
        keys.forEach((key) => {
          unreadable[key] = true;
        });
        return { unreadableSubmissions: unreadable };
      });
    }
  },

  async _persist(key, next) {
    if (get().unreadableSubmissions[key]) {
      throw new Error(
        'This submission could not be read — reload the page before saving, so nothing already saved is overwritten. · 未能讀取現有資料，請先重新載入頁面再儲存，以免覆蓋已有內容。'
      );
    }
    const before = get().submissions[key];
    // Show it immediately — the user should not watch a spinner for a change
    // that is already decided.
    set((st) => ({ submissions: { ...st.submissions, [key]: next } }));
    try {
      await getStorage().saveState(key, next);
    } catch (e) {
      // But do NOT pretend it was saved. Swallowing this is how a comment with
      // an attachment could be written, look accepted, and be gone on reload:
      // the only trace was one console line nobody was watching. Every caller
      // gets the failure and has to say so.
      console.error('Persist failed:', e);
      // Nor leave it on screen: saving again would then store it twice.
      set((st) => (st.submissions[key] === next ? { submissions: { ...st.submissions, [key]: before } } : {}));
      throw new Error(
        `Could not save — nothing was stored. Try again. · 未能儲存，內容並未寫入，請再試一次。(${e?.message || e})`
      );
    }
  },

  // Append a record to a submission's audit stream.
  async appendRecord(projectId, packageId, submissionId, record) {
    const key = submissionKey(projectId, packageId, submissionId);
    const cur = get().submissions[key] || emptySubmissionState();
    const next = { ...cur, records: [record, ...cur.records] };
    await get()._persist(key, next);
    return record;
  },

  // Append a version-upload record AND raise the version high-water mark for its
  // slot so the sequence never repeats or moves backward, even after deletes.
  async appendVersion(projectId, packageId, submissionId, record, counterKey, seq) {
    const key = submissionKey(projectId, packageId, submissionId);
    const cur = get().submissions[key] || emptySubmissionState();
    const counters = cur.versionCounters || {};
    const prev = counters[counterKey];
    const next = {
      ...cur,
      records: [record, ...cur.records],
      versionCounters: { ...counters, [counterKey]: prev === undefined ? seq : Math.max(prev, seq) },
    };
    await get()._persist(key, next);
    return record;
  },

  // Edit the mutable content of a record in place. author/timestamp are kept
  // (ownership and creation time never change on edit); editedAt is stamped so
  // the change is visible. Ownership is enforced at the call site.
  async updateRecord(projectId, packageId, submissionId, recordId, patch) {
    const key = submissionKey(projectId, packageId, submissionId);
    const cur = get().submissions[key] || emptySubmissionState();
    const next = {
      ...cur,
      records: cur.records.map((r) =>
        r.id === recordId ? { ...r, ...patch, editedAt: new Date().toISOString() } : r
      ),
    };
    await get()._persist(key, next);
  },

  /**
   * Delete a record for good, with its files. Deleting a comment also deletes
   * the replies that answer it — a reply with no comment would float free.
   * Who may delete is decided at the call site (lib/permissions canChangeRecord).
   */
  async deleteRecord(projectId, packageId, submissionId, recordId) {
    const key = submissionKey(projectId, packageId, submissionId);
    const cur = get().submissions[key] || emptySubmissionState();
    // A comment takes its replies. An email's attachments live on its own
    // record (r.attachments), so filesOf below already takes their files.
    const doomed = cur.records.filter((r) => r.id === recordId || r.commentId === recordId);
    await deleteFiles(filesOf(doomed));
    const ids = new Set(doomed.map((r) => r.id));
    await get()._persist(key, { ...cur, records: cur.records.filter((r) => !ids.has(r.id)) });
  },

  /** Delete one file for good (e.g. an attachment taken off a comment). */
  async deleteFile(fileUrl) {
    await deleteFiles([fileUrl]);
  },

  // Record a stage completion date; unlocks the next stage.
  async recordCompletion(projectId, packageId, submissionId, stage, record) {
    const key = submissionKey(projectId, packageId, submissionId);
    const cur = get().submissions[key] || emptySubmissionState();
    const next = {
      ...cur,
      records: [record, ...cur.records],
      completion: { ...cur.completion, [stage]: record.date },
    };
    await get()._persist(key, next);
  },

  // Set/replace the Stage 3 statutory deadline. Non-first sets pass a
  // DeadlineChange record which is appended for the audit trail.
  async setDeadline(projectId, packageId, submissionId, deadline, changeRecord) {
    const key = submissionKey(projectId, packageId, submissionId);
    const cur = get().submissions[key] || emptySubmissionState();
    const next = {
      ...cur,
      deadline,
      records: changeRecord ? [changeRecord, ...cur.records] : cur.records,
    };
    await get()._persist(key, next);
  },

  // Confirming the submitting authorities also stamps when/who confirmed, so the
  // "these bodies are reviewing" state is an explicit, recorded decision.
  // A re-submission to government: append the resubmission record and reset the
  // statutory deadline off the new submission date, in one write.
  async applyResubmission(projectId, packageId, submissionId, record, newDeadline) {
    const key = submissionKey(projectId, packageId, submissionId);
    const cur = get().submissions[key] || emptySubmissionState();
    await get()._persist(key, { ...cur, deadline: newDeadline, records: [record, ...cur.records] });
  },

  async setAuthorities(projectId, packageId, submissionId, authorities) {
    const key = submissionKey(projectId, packageId, submissionId);
    const cur = get().submissions[key] || emptySubmissionState();
    await get()._persist(key, {
      ...cur,
      authorities,
      authoritiesConfirmedAt: new Date().toISOString(),
      authoritiesConfirmedBy: get().currentUser,
    });
  },

  // ----- Project-level documents ------------------------------------------
  // Generic per-project docs keyed "<projectId>/<name>" — used by records that
  // live at project level rather than inside the ISO 9001 audit set (e.g. the
  // Approval Register). Same cache-then-revalidate contract as auditDocs.
  projectDocs: {},
  // Project and audit documents whose read failed with nothing cached. They look
  // empty, so saving one would erase what is stored; the two saves refuse.
  unreadDocs: {},
  _refuseUnread(key) {
    if (get().unreadDocs[key]) {
      throw new Error('This document could not be read — reload the page before saving, so nothing already saved is overwritten. · 未能讀取現有資料，請先重新載入頁面再儲存，以免覆蓋已有內容。');
    }
  },

  async loadProjectDoc(projectId, name) {
    const key = `${projectId}/${name}`;
    try {
      const data = await getStorage().loadState(key);
      set((st) => ({
        projectDocs: { ...st.projectDocs, [key]: data || {} },
        unreadDocs: { ...st.unreadDocs, [key]: false },
      }));
      return data || {};
    } catch {
      const known = get().projectDocs[key];
      if (!known) set((st) => ({ unreadDocs: { ...st.unreadDocs, [key]: true } }));
      return known || {};
    }
  },

  getProjectDoc(projectId, name) {
    return get().projectDocs[`${projectId}/${name}`] || null;
  },

  async saveProjectDoc(projectId, name, data) {
    const key = `${projectId}/${name}`;
    const next = { ...data, savedAt: new Date().toISOString(), savedBy: get().currentUser };
    get()._refuseUnread(key);
    await getStorage().saveState(key, next); // throws: the caller must say it was not saved
    set((st) => ({ projectDocs: { ...st.projectDocs, [key]: next } }));
    return next;
  },

  // ----- ISO audit documents ----------------------------------------------
  // One saved form per project + document, keyed "<projectId>/audit/<docKey>".
  // The store just persists a generic object; the audit page component owns the
  // shape and the pre-fill-from-profile logic.
  auditDocs: {},

  async loadAuditDoc(projectId, docKey) {
    const key = `${projectId}/audit/${docKey}`;
    try {
      const data = await getStorage().loadState(key);
      set((st) => ({
        auditDocs: { ...st.auditDocs, [key]: data || {} },
        unreadDocs: { ...st.unreadDocs, [key]: false },
      }));
      return data || {};
    } catch {
      const known = get().auditDocs[key];
      if (!known) set((st) => ({ unreadDocs: { ...st.unreadDocs, [key]: true } }));
      return known || {};
    }
  },

  getAuditDoc(projectId, docKey) {
    return get().auditDocs[`${projectId}/audit/${docKey}`] || null;
  },

  async saveAuditDoc(projectId, docKey, data) {
    const key = `${projectId}/audit/${docKey}`;
    const next = { ...data, savedAt: new Date().toISOString(), savedBy: get().currentUser };
    get()._refuseUnread(key);
    await getStorage().saveState(key, next); // throws: the caller must say it was not saved
    set((st) => ({ auditDocs: { ...st.auditDocs, [key]: next } }));
    return next;
  },

  /**
   * Change an audit document on top of what is stored NOW, not what this tab
   * read earlier. Three people sign the same document from three computers, so
   * a stale copy written back whole would erase somebody's signature. Throws
   * when it cannot read or write: a signature must never only look saved.
   */
  async mutateAuditDoc(projectId, docKey, fn) {
    const key = `${projectId}/audit/${docKey}`;
    const current = (await getStorage().loadState(key)) || {};
    const next = { ...fn(current), savedAt: new Date().toISOString(), savedBy: get().currentUser };
    await getStorage().saveState(key, next);
    set((st) => ({ auditDocs: { ...st.auditDocs, [key]: next } }));
    return next;
  },

  // Which projects' audit documents were read successfully. Until then nobody
  // may be told that a document is unsigned.
  auditLoaded: {},

  /** The three audit documents of every project, in one request. */
  async loadAuditDocs(projectIds) {
    const ids = [...new Set(projectIds.filter(Boolean))];
    if (!ids.length) return;
    const keys = ids.flatMap((id) => AUDIT_DOC_KEYS.map((d) => `${id}/audit/${d}`));
    try {
      const found = await getStorage().loadStates(keys);
      set((st) => ({
        auditDocs: { ...st.auditDocs, ...Object.fromEntries(keys.map((k) => [k, found[k] || {}])) },
        auditLoaded: { ...st.auditLoaded, ...Object.fromEntries(ids.map((id) => [id, true])) },
      }));
    } catch (e) {
      console.error('Load audit documents failed:', e);
      set((st) => ({ auditLoaded: { ...st.auditLoaded, ...Object.fromEntries(ids.map((id) => [id, false])) } }));
    }
  },

  // Cross-cutting unsaved-changes state for audit pages. The active page reports
  // its dirty flag and a save() here; AuditView reads them to guard page switches
  // (and beforeunload). Only one audit page is mounted at a time.
  auditDirty: false,
  setAuditDirty: (v) => set({ auditDirty: v }),
  auditSaveHandler: null,
  setAuditSaveHandler: (fn) => set({ auditSaveHandler: fn }),
}));
