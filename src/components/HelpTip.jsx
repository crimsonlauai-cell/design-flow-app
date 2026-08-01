import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, X, AlertTriangle } from 'lucide-react';
import clsx from 'clsx';
import { HELP } from '../content/helpTopics';

// ---------------------------------------------------------------------------
// The (?) that sits beside a control and explains it.
//
// Opens on CLICK, not hover: hover panels get in the way of the pointer on the
// way to the control, and vanish the moment you try to read them. Everything is
// keyboard reachable and Escape closes.
//
// Rendered through a portal and positioned in viewport coordinates, so a panel
// beside a control near the bottom of a scrolled modal is not clipped by the
// modal's own overflow.
// ---------------------------------------------------------------------------

const PANEL_WIDTH = 340;
const GAP = 8;

/** Renders **bold** runs. The topics need emphasis; they do not need Markdown. */
function Rich({ text }) {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith('**') && p.endsWith('**') ? (
      <strong key={i} className="font-semibold text-slate-800">{p.slice(2, -2)}</strong>
    ) : (
      <span key={i}>{p}</span>
    )
  );
}

function Panel({ topic, anchor, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);

  useLayoutEffect(() => {
    const a = anchor.getBoundingClientRect();
    const h = ref.current?.offsetHeight || 220;
    // Prefer below-right of the (?), then flip up or left to stay on screen.
    let top = a.bottom + GAP;
    if (top + h > window.innerHeight - GAP) top = Math.max(GAP, a.top - h - GAP);
    let left = a.left - 12;
    if (left + PANEL_WIDTH > window.innerWidth - GAP) {
      left = Math.max(GAP, window.innerWidth - PANEL_WIDTH - GAP);
    }
    setPos({ top, left });
  }, [anchor]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    const onDown = (e) => {
      if (!ref.current?.contains(e.target) && !anchor.contains(e.target)) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    // A panel pinned to a moving anchor is worse than no panel.
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('resize', onClose);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={topic.title}
      style={{ width: PANEL_WIDTH, top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
      className={clsx(
        'no-print fixed z-[70] rounded-xl border border-white/70 bg-white/95 p-4 shadow-xl backdrop-blur',
        'text-xs leading-relaxed text-slate-600',
        !pos && 'invisible'
      )}
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <h4 className="text-sm font-bold text-slate-800">{topic.title}</h4>
        <button
          onClick={onClose}
          className="-mr-1 -mt-1 shrink-0 rounded p-1 text-slate-400 transition hover:text-slate-700"
          aria-label="Close help"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {topic.what && <p className="mb-2 font-medium text-slate-700"><Rich text={topic.what} /></p>}

      {topic.points?.length > 0 && (
        <dl className="mb-2 space-y-1.5 rounded-lg bg-slate-50/80 p-2.5">
          {topic.points.map(([term, desc]) => (
            <div key={term}>
              <dt className="font-semibold text-slate-700">{term}</dt>
              <dd className="text-slate-600"><Rich text={desc} /></dd>
            </div>
          ))}
        </dl>
      )}

      {topic.body?.map((p, i) => (
        <p key={i} className="mb-2 last:mb-0"><Rich text={p} /></p>
      ))}

      {topic.warn && (
        <p className="mt-2 flex gap-1.5 rounded-lg bg-amber-50 p-2.5 text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span><Rich text={topic.warn} /></span>
        </p>
      )}
    </div>,
    document.body
  );
}

/**
 * @param {string} topic  key into HELP (src/content/helpTopics.js)
 */
export default function HelpTip({ topic, className }) {
  const entry = HELP[topic];
  const btn = useRef(null);
  const [open, setOpen] = useState(false);

  // A (?) that explains nothing is worse than none at all.
  if (!entry) return null;

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`What is this? ${entry.title}`}
        aria-expanded={open}
        className={clsx(
          'no-print inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full align-middle',
          'text-slate-400 transition hover:text-brand focus-visible:text-brand',
          open && 'text-brand',
          className
        )}
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      {open && <Panel topic={entry} anchor={btn.current} onClose={() => setOpen(false)} />}
    </>
  );
}
