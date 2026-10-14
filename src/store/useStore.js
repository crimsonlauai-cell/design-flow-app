import { create } from 'zustand';
import { ROLES, OTHERS_PACKAGE } from '../models/schema';
import { getStorage } from '../services/storage';
import { readIdentity, writeIdentity, clearIdentity } from '../lib/identity';
import { clearToken, writeToken } from '../lib/api';
import { todayISO } from '../lib/dates';
import { fetchProjects, fetchProject, DASHBOARD_FILTER } from '../lib/projects';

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
    return { packages: data.packages, submissions: data.submissions || {}, retired: data.retired || {} };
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

const stored = readIdentity();

export const useStore = create((set, get) => ({
  // ----- Session ----------------------------------------------------------
  // Account identity and role come from the authenticated API account.
  role: stored?.role || ROLES.DESIGN,
  currentUser: stored?.name || '',
  userId: stored?.id || null,
  username: stored?.username || '',
  signedIn: !!stored?.name,
  setUser: (currentUser) => set({ currentUser }),
  signIn: ({ token, user }) => {
    const identity = {
      id: user.id,
      username: user.username,
      name: user.displayName,
      role: user.role,
    };
    writeIdentity(identity);
    writeToken(token);
    set({
      currentUser: identity.name,
      role: identity.role,
      userId: identity.id,
      username: identity.username,
      signedIn: true,
    });
  },
  refreshUser: (user) => {
    const identity = {
      id: user.id,
      username: user.username,
      name: user.displayName,
      role: user.role,
    };
    writeIdentity(identity);
    set({
      currentUser: identity.name,
      role: identity.role,
      userId: identity.id,
      username: identity.username,
    });
  },
  signOut: () => {
    clearToken();
    clearIdentity();
    set({ currentUser: '', role: ROLES.DESIGN, userId: null, username: '', signedIn: false });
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

  // ----- Projects (read from the API) ---------------------------------------
  // projectsById caches every project seen; dashboardProjectIds is the ordered
  // list the Management Dashboard shows (null until its first load finishes).
  projectsById: {},
  dashboardProjectIds: null,

  async loadDashboardProjects() {
    const list = await fetchProjects(DASHBOARD_FILTER);
    set((st) => ({
      projectsById: { ...st.projectsById, ...Object.fromEntries(list.map((p) => [p.id, p])) },
      dashboardProjectIds: list.map((p) => p.id),
    }));
    return list;
  },

  async loadProject(projectId) {
    const project = await fetchProject(projectId);
    if (project) set((st) => ({ projectsById: { ...st.projectsById, [project.id]: project } }));
    return project;
  },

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
    set((st) => ({ projectPackages: { ...st.projectPackages, [projectId]: doc } }));
    try {
      await getStorage().saveState(`${projectId}/packages`, doc);
    } catch (e) {
      console.error('Persist packages failed (kept in memory):', e);
    }
  },

  async addPackage(projectId, { type, name }) {
    const doc = get().projectPackages[projectId] || emptyPackagesDoc();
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
   * Deleting a package deletes everything filed under it, so it has to do what
   * deleting a submission does — for each of them.
   *
   * It used to just drop the package from the document. Every submission's
   * record stream stayed in the sheet, its Drive files were never flagged, and
   * the Cleanup Queue never heard about any of it. Recreating a package of the
   * same name then silently re-adopted those records, which is how a brand new
   * Pile Cap submission opened already showing Stage 1 and 2 complete with two
   * files from a fortnight earlier.
   */
  async deletePackage(projectId, packageId) {
    const doc = get().projectPackages[projectId] || emptyPackagesDoc();
    const list = doc.submissions[packageId] || [];

    // One request for every submission in the package, not one each.
    const keys = list.map((sub) => submissionKey(projectId, packageId, sub.id));
    if (keys.length) {
      const states = await getStorage().loadStates(keys);
      const stamp = new Date().toISOString();
      // Sequential: these are writes, and a struggling script handles them
      // better one at a time than all at once.
      for (const key of keys) {
        const state = states[key];
        if (!state?.records?.length) continue;
        // eslint-disable-next-line no-await-in-loop
        await get()._persist(key, {
          ...state,
          records: state.records.map((r) =>
            r.fileUrl && !r.flaggedForCleanup
              ? { ...r, flaggedForCleanup: true, flaggedBy: get().currentUser, flaggedAt: stamp }
              : r
          ),
        });
      }
    }

    const submissions = { ...doc.submissions };
    delete submissions[packageId];
    await get()._persistPackages(projectId, {
      ...doc,
      packages: doc.packages.filter((p) => p.id !== packageId),
      submissions,
      retired: {
        ...(doc.retired || {}),
        [packageId]: [
          ...((doc.retired || {})[packageId] || []),
          ...list.map((sub) => ({
            ...sub,
            deletedAt: new Date().toISOString(),
            deletedBy: get().currentUser,
          })),
        ],
      },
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

  async deleteSubmission(projectId, packageId, submissionId) {
    const key = submissionKey(projectId, packageId, submissionId);
    const state = get().submissions[key];
    if (state?.records?.length) {
      const stamp = new Date().toISOString();
      await get()._persist(key, {
        ...state,
        records: state.records.map((r) =>
          r.fileUrl && !r.flaggedForCleanup
            ? { ...r, flaggedForCleanup: true, flaggedBy: get().currentUser, flaggedAt: stamp }
            : r
        ),
      });
    }

    const doc = get().projectPackages[projectId] || emptyPackagesDoc();
    const list = doc.submissions[packageId] || [];
    const gone = list.find((s) => s.id === submissionId);
    if (!gone) return;

    await get()._persistPackages(projectId, {
      ...doc,
      submissions: { ...doc.submissions, [packageId]: list.filter((s) => s.id !== submissionId) },
      retired: {
        ...(doc.retired || {}),
        [packageId]: [
          ...((doc.retired || {})[packageId] || []),
          { ...gone, deletedAt: new Date().toISOString(), deletedBy: get().currentUser },
        ],
      },
    });
  },

  async addSubmission(projectId, packageId, { name, majorAmendment = false, targets = {}, externalDesigner = '' }) {
    const doc = get().projectPackages[projectId] || emptyPackagesDoc();
    const list = doc.submissions[packageId] || [];
    const submission = {
      id: name.trim().replace(/\s+/g, '-'),
      name: name.trim(),
      majorAmendment,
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
      set((st) => ({ submissions: { ...st.submissions, [key]: state } }));
      return state;
    } catch {
      const state = get().submissions[key] || emptySubmissionState();
      set((st) => ({ submissions: { ...st.submissions, [key]: state } }));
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
      throw new Error(
        `Could not save to Google — nothing was stored. Try again. · 未能儲存至 Google，內容並未寫入，請再試一次。(${e?.message || e})`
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

  // A UI "Delete" flags a record for cleanup rather than removing it: it vanishes
  // from every submission view immediately, but survives in the append-only
  // stream so an Admin can review it in the Cleanup Queue before anything is
  // permanently removed. Ownership is enforced at the call site.
  async flagRecord(projectId, packageId, submissionId, recordId) {
    const key = submissionKey(projectId, packageId, submissionId);
    const cur = get().submissions[key] || emptySubmissionState();
    const next = {
      ...cur,
      records: cur.records.map((r) =>
        r.id === recordId
          ? { ...r, flaggedForCleanup: true, flaggedBy: get().currentUser, flaggedAt: new Date().toISOString() }
          : r
      ),
    };
    await get()._persist(key, next);
  },

  // Un-flag: bring a record back out of the Cleanup Queue.
  async restoreRecord(projectId, packageId, submissionId, recordId) {
    const key = submissionKey(projectId, packageId, submissionId);
    const cur = get().submissions[key] || emptySubmissionState();
    const next = {
      ...cur,
      records: cur.records.map((r) => {
        if (r.id !== recordId) return r;
        const { flaggedForCleanup, flaggedBy, flaggedAt, ...rest } = r; // eslint-disable-line no-unused-vars
        return rest;
      }),
    };
    await get()._persist(key, next);
  },

  // Permanently remove a record from the stream (Cleanup Queue "Purge", or an
  // immediate operational undo). Any file already uploaded to Drive is NOT
  // deleted — only its reference here. Ownership is enforced at the call site.
  async deleteRecord(projectId, packageId, submissionId, recordId) {
    const key = submissionKey(projectId, packageId, submissionId);
    const cur = get().submissions[key] || emptySubmissionState();
    const next = { ...cur, records: cur.records.filter((r) => r.id !== recordId) };
    await get()._persist(key, next);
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

  async loadProjectDoc(projectId, name) {
    const key = `${projectId}/${name}`;
    try {
      const data = await getStorage().loadState(key);
      set((st) => ({ projectDocs: { ...st.projectDocs, [key]: data || {} } }));
      return data || {};
    } catch {
      const data = get().projectDocs[key] || {};
      set((st) => ({ projectDocs: { ...st.projectDocs, [key]: data } }));
      return data;
    }
  },

  getProjectDoc(projectId, name) {
    return get().projectDocs[`${projectId}/${name}`] || null;
  },

  async saveProjectDoc(projectId, name, data) {
    const key = `${projectId}/${name}`;
    const next = { ...data, savedAt: new Date().toISOString(), savedBy: get().currentUser };
    set((st) => ({ projectDocs: { ...st.projectDocs, [key]: next } }));
    try {
      await getStorage().saveState(key, next);
    } catch (e) {
      console.error('Persist project doc failed (kept in memory):', e);
    }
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
      set((st) => ({ auditDocs: { ...st.auditDocs, [key]: data || {} } }));
      return data || {};
    } catch {
      const data = get().auditDocs[key] || {};
      set((st) => ({ auditDocs: { ...st.auditDocs, [key]: data } }));
      return data;
    }
  },

  getAuditDoc(projectId, docKey) {
    return get().auditDocs[`${projectId}/audit/${docKey}`] || null;
  },

  async saveAuditDoc(projectId, docKey, data) {
    const key = `${projectId}/audit/${docKey}`;
    const next = { ...data, savedAt: new Date().toISOString(), savedBy: get().currentUser };
    set((st) => ({ auditDocs: { ...st.auditDocs, [key]: next } }));
    try {
      await getStorage().saveState(key, next);
    } catch (e) {
      console.error('Persist audit doc failed (kept in memory):', e);
    }
    return next;
  },

  // Cross-cutting unsaved-changes state for audit pages. The active page reports
  // its dirty flag and a save() here; AuditView reads them to guard page switches
  // (and beforeunload). Only one audit page is mounted at a time.
  auditDirty: false,
  setAuditDirty: (v) => set({ auditDirty: v }),
  auditSaveHandler: null,
  setAuditSaveHandler: (fn) => set({ auditSaveHandler: fn }),
}));
