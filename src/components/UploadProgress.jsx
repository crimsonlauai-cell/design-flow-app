import { Loader2 } from 'lucide-react';

// ---------------------------------------------------------------------------
// What an upload is doing, while it does it.
//
// Two phases, because both are slow enough to look like a hang on a large
// report: READING turns the file into base64 in the browser, UPLOADING puts it
// on the wire. The percentage is real — bytes read, then bytes sent — never a
// fake animation, so a stalled upload visibly stops instead of pretending.
//
// A retry restarts the bar at zero and says so. That is honest: the previous
// attempt sent nothing that survived.
// ---------------------------------------------------------------------------

const LABEL = {
  reading: ['Preparing', '準備中'],
  uploading: ['Uploading', '上傳中'],
  waiting: ['Nextcloud is not answering — waiting to retry', 'Nextcloud 未有回應，等候重試'],
};

export default function UploadProgress({ progress, className }) {
  if (!progress) return null;
  const { phase = 'uploading', pct = 0, attempt = 1, index, total } = progress;
  // With several files staged, "45%" alone is unreadable — it is 45% of which
  // one? The counter is what tells you the batch is still moving.
  const counter = total > 1 ? `${index} / ${total}` : null;
  const [en, zh] = LABEL[phase] || LABEL.uploading;

  return (
    <div className={className}>
      <div className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-600">
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-brand" />
        <span className="font-medium">
          {en} · {zh}
        </span>
        {counter && (
          <span className="tabular-nums font-semibold text-slate-600">{counter}</span>
        )}
        {attempt > 1 && (
          <span className="text-amber-700">
            attempt {attempt} · 第 {attempt} 次
          </span>
        )}
        {progress.waitSecs ? (
          <span className="ml-auto tabular-nums font-semibold text-amber-700">
            {progress.waitSecs}s
          </span>
        ) : (
          <span className="ml-auto tabular-nums font-semibold text-slate-700">{pct}%</span>
        )}
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
        <div
          className={`h-full rounded-full transition-[width] duration-200 ${
            phase === 'waiting' ? 'bg-amber-400' : 'bg-brand'
          }`}
          style={{ width: `${phase === 'waiting' ? 100 : pct}%` }}
        />
      </div>
    </div>
  );
}
