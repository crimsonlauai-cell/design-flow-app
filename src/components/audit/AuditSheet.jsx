import { Save, Loader2 } from 'lucide-react';
import { Button } from '../ui';
import { Line } from './fields';
import PrintableSheet from './PrintableSheet';

// ---------------------------------------------------------------------------
// A4 sheet shell for an audit page: the shared controlled-document header
// (company / doc title / Project No. / Page X of N / Revision) plus the Save bar.
// A page component renders its body as children; the header + save are uniform.
// ---------------------------------------------------------------------------

export default function AuditSheet({
  project,
  docTitle,
  pageNo,
  pageTotal,
  revisionNo,
  revisionDate,
  onRevision,
  onRevisionDate,
  editable,
  saving,
  savedTick,
  onSave,
  children,
}) {
  return (
    <div>
      {editable && (
        <div className="mb-3 flex items-center gap-3">
          <Button icon={saving ? Loader2 : Save} disabled={saving} onClick={onSave}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
          {savedTick && <span className="text-xs text-slate-500">Saved {savedTick}</span>}
          <span className="text-xs text-slate-500">Light-blue fields are editable.</span>
        </div>
      )}

      <div className="a4-page mx-auto w-full max-w-[794px] bg-white text-slate-900 shadow-xl ring-1 ring-slate-200">
        <div className="p-8 text-[13px]">
          <PrintableSheet
            header={
              /* Controlled-document header — this box IS the heading that has to
                 reappear when the sheet runs onto a second page. */
              <div className="mb-3 grid grid-cols-[1.4fr_1.1fr_1.5fr] border border-slate-800">
            <div className="border-r border-slate-800 p-2">
              <div className="text-sm font-bold tracking-wide">{project.companyNameChinese || '—'}</div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                {project.companyNameEnglish || '—'}
              </div>
            </div>
            <div className="flex items-center justify-center border-r border-slate-800 p-2 font-serif text-base font-bold">
              {docTitle}
            </div>
            <div className="space-y-0.5 p-2 text-[11px]">
              <div>Project No. : {project.id}</div>
              <div>
                Page {pageNo} of {pageTotal}
              </div>
              <div className="flex items-center gap-1">
                Revision No. :
                <Line value={revisionNo} onChange={onRevision} disabled={!editable} className="w-14" />
                Date :
                <Line value={revisionDate} onChange={onRevisionDate} disabled={!editable} className="w-20" />
              </div>
            </div>
              </div>
            }
          >
            {children}
          </PrintableSheet>
        </div>
      </div>
    </div>
  );
}
