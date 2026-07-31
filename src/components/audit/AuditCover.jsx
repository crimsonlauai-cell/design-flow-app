import { format, parseISO } from 'date-fns';

// ---------------------------------------------------------------------------
// ISO 9001 audit document — Cover page (page 1). Replaces the hand-filled Excel
// cover: pulls company / project fields straight from project data so nothing is
// typed twice. Rendered as an A4 sheet (white, print-oriented — deliberately not
// glassmorphism) so it reads as the real document.
// ---------------------------------------------------------------------------

// Boilerplate reproduced verbatim from the P4013 sample (typos kept — it is the
// controlled document's fixed wording).
const CHANGE_CONTROL = [
  'Amendment/Design Change to this Design Quality Plan will be issued under the authority of Quality Assurance Manager.',
  'Exchange page(s) will be reissued to incorporate all Amendments/Design Change up to that time when necessary.',
  'Holders of controlled copies are to incorporate Amendments/Design Changes as they are issued and are to completed the amendment status record.',
];

function fmtDate(iso) {
  if (!iso) return '';
  try {
    return format(parseISO(iso), 'd/M/yyyy');
  } catch {
    return iso;
  }
}

function InfoRow({ label, value, center }) {
  return (
    <div className="flex items-start gap-6">
      <div className="w-32 shrink-0 pt-1 text-sm text-slate-800">{label}</div>
      <div className="flex-1">
        <div
          className={`min-h-[1.6rem] border-b border-slate-800 pb-1 text-sm font-bold text-slate-900 ${
            center ? 'text-center' : ''
          }`}
        >
          {value || ' '}
        </div>
      </div>
    </div>
  );
}

export default function AuditCover({ project, docTitle = 'DESIGN QUALITY PLAN' }) {
  const projectName = project.description || project.name || '';
  const initialDate = fmtDate(project.commencementDate);

  return (
    <div className="a4-page mx-auto w-full max-w-[794px] bg-white text-slate-900 shadow-xl ring-1 ring-slate-200">
      <div className="a4-body flex min-h-[1123px] flex-col px-16 py-12">
        {/* Company header */}
        <header className="border-b-2 border-slate-800 pb-3">
          <div className="text-2xl font-bold tracking-[0.15em] text-slate-900">
            {project.companyNameChinese || '—'}
          </div>
          <div className="mt-0.5 text-sm font-semibold uppercase tracking-[0.2em] text-slate-700">
            {project.companyNameEnglish || '—'}
          </div>
        </header>

        {/* Title */}
        <div className="mt-40 text-center">
          <h1 className="font-serif text-4xl font-bold tracking-wide text-slate-900">{docTitle}</h1>
        </div>

        {/* Project info */}
        <div className="mt-32 space-y-8 pl-6">
          <InfoRow label="Project No. :" value={project.id} />
          <InfoRow label="Project Name :" value={projectName} />
          <InfoRow label="Initial Date :" value={initialDate} center />
        </div>

        <div className="flex-1" />

        {/* Change control */}
        <footer className="mt-16 border-t border-slate-300 pt-3">
          <p className="mb-1.5 text-xs font-semibold text-slate-800 underline">CHANGE CONTROL</p>
          <div className="space-y-1.5 text-[11px] leading-relaxed text-slate-600">
            {CHANGE_CONTROL.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
        </footer>
      </div>
    </div>
  );
}
