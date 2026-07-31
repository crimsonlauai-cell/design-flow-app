import { Plus, X } from 'lucide-react';
import { PACKAGE_TYPES, OTHERS_PACKAGE } from '../../models/schema';
import { useAuditPage } from '../../lib/useAuditPage';
import AuditSheet from './AuditSheet';
import { Line, Area, Check, SectionTitle, Note } from './fields';

// ---------------------------------------------------------------------------
// ISO 9001 Design Quality Plan — Page 1 of 4 (Scope of Design for Works).
// A framework page: it defines only the pre-fill rules (buildForm) and the body
// layout; the header, Save, dirty-guard, cache and light-blue styling all come
// from useAuditPage + AuditSheet.
// ---------------------------------------------------------------------------

const REFERENCE_STANDARDS = [
  { key: 'hkBuildingReg', label: 'H.K. Building (Construction) Regulation' },
  { key: 'hkha', label: 'General Specification of HKHA' },
  { key: 'asd', label: 'General Specification of ASD' },
  { key: 'civilEng', label: 'Civil Engineering Manual' },
  { key: 'particularSpec', label: 'Particular Specification' },
];

// Design Team always has these two roles; task text is fixed, name is editable.
const FIXED_TEAM_TASKS = ['Design in-charge', 'Prepare the Drawing'];

function buildForm(project, pkgs, saved) {
  const kp = project.keyPersons || {};
  const pkgTypes = pkgs.map((p) => p.type);
  const othersPkg = pkgs.find((p) => p.type === OTHERS_PACKAGE);
  const defaults = {
    revisionNo: '',
    revisionDate: '',
    formalName: project.formalName || project.description || '',
    scopeChecks: Object.fromEntries(PACKAGE_TYPES.map((t) => [t, pkgTypes.includes(t)])),
    scopeOthers: othersPkg ? othersPkg.name : '',
    submissionSchedule: pkgs.filter((p) => p.type !== OTHERS_PACKAGE).map((p) => ({ label: p.name, date: '' })),
    scopeOfWorks: project.scopeOfWorks || '',
    designTeam: [
      { name: kp.design || '', task: FIXED_TEAM_TASKS[0] },
      { name: '', task: FIXED_TEAM_TASKS[1] },
    ],
    rse: 'N.A.',
    idc: 'N.A.',
    ref: { hkBuildingReg: false, hkha: false, asd: false, civilEng: false, particularSpec: false },
    refOthers: '',
    director: project.director || '',
    signatureDate: '',
  };
  const merged = { ...defaults, ...(saved && Object.keys(saved).length ? saved : {}) };
  const team = Array.isArray(merged.designTeam) ? merged.designTeam.slice() : [];
  FIXED_TEAM_TASKS.forEach((task, i) => {
    team[i] = team[i] ? { ...team[i], task } : { name: '', task };
  });
  merged.designTeam = team;
  return merged;
}

export default function AuditPage1({ project }) {
  const { form, setField, editable, save, saving, savedTick } = useAuditPage({
    project,
    docKey: 'dqp',
    build: buildForm,
  });

  if (!form) return <p className="text-sm text-slate-500">Loading document…</p>;

  const dis = !editable;
  const setSchedule = (i, patch) =>
    setField({ submissionSchedule: form.submissionSchedule.map((s, idx) => (idx === i ? { ...s, ...patch } : s)) });
  const setTeam = (i, patch) =>
    setField({ designTeam: form.designTeam.map((t, idx) => (idx === i ? { ...t, ...patch } : t)) });

  return (
    <AuditSheet
      project={project}
      docTitle="Design Quality Plan"
      pageNo={1}
      pageTotal={4}
      revisionNo={form.revisionNo}
      revisionDate={form.revisionDate}
      onRevision={(v) => setField({ revisionNo: v })}
      onRevisionDate={(v) => setField({ revisionDate: v })}
      editable={editable}
      saving={saving}
      savedTick={savedTick}
      onSave={save}
    >
      {/* Scope of Design for Works */}
      <div className="mt-4 text-center font-serif text-sm font-bold italic">SCOPE OF DESIGN FOR WORKS</div>
      <div className="mt-2 flex items-start gap-2">
        <span className="shrink-0 pt-1 text-[13px]">Project Name :</span>
        {/* Formal names are long — two-line field so nothing is hidden. */}
        <Area value={form.formalName} onChange={(v) => setField({ formalName: v })} disabled={dis} rows={2} className="flex-1" />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-6">
        {/* SCOPE — same scopes as Add Submission Package */}
        <div>
          <SectionTitle>SCOPE</SectionTitle>
          <div className="space-y-1.5">
            {PACKAGE_TYPES.filter((t) => t !== OTHERS_PACKAGE).map((t, i) => (
              <label key={t} className="flex items-center gap-2 text-[13px]">
                <span className="w-4 text-slate-500">{i + 1}.</span>
                <Check
                  checked={form.scopeChecks[t]}
                  disabled={dis}
                  onChange={(c) => setField({ scopeChecks: { ...form.scopeChecks, [t]: c } })}
                />
                {t}
              </label>
            ))}
            <label className="flex items-center gap-2 text-[13px]">
              <span className="w-4 text-slate-500">{PACKAGE_TYPES.length}.</span>
              <Check
                checked={form.scopeChecks[OTHERS_PACKAGE]}
                disabled={dis}
                onChange={(c) => setField({ scopeChecks: { ...form.scopeChecks, [OTHERS_PACKAGE]: c } })}
              />
              Others :
              <Line value={form.scopeOthers} onChange={(v) => setField({ scopeOthers: v })} disabled={dis} className="flex-1" />
            </label>
          </div>
          <Note>*Please tick as appropriate</Note>
        </div>

        {/* Submission Schedule */}
        <div>
          <SectionTitle>Submission Schedule</SectionTitle>
          <div className="space-y-1.5">
            {form.submissionSchedule.map((s, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-4 shrink-0 text-[13px]">{i + 1}.</span>
                <Line value={s.label} onChange={(v) => setSchedule(i, { label: v })} disabled={dis} className="flex-1" />
                <Line value={s.date} onChange={(v) => setSchedule(i, { date: v })} disabled={dis} className="w-24" placeholder="d/m/yyyy" />
                {editable && (
                  <button
                    onClick={() => setField({ submissionSchedule: form.submissionSchedule.filter((_, idx) => idx !== i) })}
                    className="text-slate-300 hover:text-status-red"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
          {editable && (
            <button
              onClick={() => setField({ submissionSchedule: [...form.submissionSchedule, { label: '', date: '' }] })}
              className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-brand hover:underline"
            >
              <Plus className="h-3 w-3" /> Add row
            </button>
          )}
        </div>
      </div>

      <div className="mt-4">
        <SectionTitle>Scope of Works</SectionTitle>
        <Line value={form.scopeOfWorks} onChange={(v) => setField({ scopeOfWorks: v })} disabled={dis} className="w-full" />
      </div>

      {/* Design Input */}
      <div className="mt-6">
        <SectionTitle>DESIGN INPUT</SectionTitle>
        <p className="text-[13px]">1.&nbsp;&nbsp;Tender Quality Plan</p>
        <p className="mt-1 text-[13px] font-semibold">2.&nbsp;&nbsp;Design Resources</p>

        <div className="mt-2">
          <p className="mb-1 text-[13px]">Design Team :</p>
          <table className="w-full border border-slate-800 text-[12px]">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-50">
                <th className="w-2/5 border-r border-slate-800 py-1 font-semibold">Name</th>
                <th className="py-1 font-semibold">Task</th>
                {editable && <th className="w-8" />}
              </tr>
            </thead>
            <tbody>
              {form.designTeam.map((t, i) => {
                const fixed = i < FIXED_TEAM_TASKS.length;
                return (
                  <tr key={i} className="border-b border-slate-300 last:border-0">
                    <td className="border-r border-slate-800 px-2 py-1">
                      <Line value={t.name} onChange={(v) => setTeam(i, { name: v })} disabled={dis} className="w-full" plain />
                    </td>
                    <td className="px-2 py-1">
                      {fixed ? (
                        <span className="text-slate-700">{t.task}</span>
                      ) : (
                        <Line value={t.task} onChange={(v) => setTeam(i, { task: v })} disabled={dis} className="w-full" plain />
                      )}
                    </td>
                    {editable && (
                      <td className="text-center">
                        {!fixed && (
                          <button
                            onClick={() => setField({ designTeam: form.designTeam.filter((_, idx) => idx !== i) })}
                            className="text-slate-300 hover:text-status-red"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {editable && (
            <button
              onClick={() => setField({ designTeam: [...form.designTeam, { name: '', task: '' }] })}
              className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-brand hover:underline"
            >
              <Plus className="h-3 w-3" /> Add member
            </button>
          )}
        </div>

        <div className="mt-3 space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="w-56 shrink-0 text-[13px]">RSE (if required) :</span>
            <Line value={form.rse} onChange={(v) => setField({ rse: v })} disabled={dis} className="flex-1" />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-56 shrink-0 text-[13px]">IDC/ICE/DCC (if required) :</span>
            <Line value={form.idc} onChange={(v) => setField({ idc: v })} disabled={dis} className="flex-1" />
          </div>
          <Note>*Be appointed by the Contractor if required in the contract</Note>
        </div>

        <div className="mt-3">
          <p className="mb-1 text-[13px] font-semibold underline">Reference Standard and Statutory Requirements :</p>
          <div className="space-y-1">
            {REFERENCE_STANDARDS.map((r) => (
              <label key={r.key} className="flex items-center gap-2 text-[13px]">
                <Check checked={form.ref[r.key]} disabled={dis} onChange={(c) => setField({ ref: { ...form.ref, [r.key]: c } })} />
                {r.label}
              </label>
            ))}
            <div className="flex items-center gap-2">
              <span className="text-[13px]">Others, please specify :</span>
              <Line value={form.refOthers} onChange={(v) => setField({ refOthers: v })} disabled={dis} className="flex-1" />
            </div>
          </div>
          <Note>*Please tick as appropriate</Note>
        </div>
      </div>

      {/* Approval */}
      <div className="mt-6 border-t border-slate-300 pt-3">
        <p className="mb-3 text-[13px]">Approved Design Quality Plan</p>
        <div className="flex flex-wrap items-end gap-8">
          <div className="flex items-end gap-2">
            <span className="text-[13px]">Director &amp; General Manager :</span>
            <Line value={form.director} onChange={(v) => setField({ director: v })} disabled={dis} className="w-48" />
          </div>
          <div className="flex items-end gap-2">
            <span className="text-[13px]">Date :</span>
            <Line value={form.signatureDate} onChange={(v) => setField({ signatureDate: v })} disabled={dis} className="w-40" />
          </div>
        </div>
      </div>
    </AuditSheet>
  );
}
