import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import clsx from 'clsx';
import HelpTip from './HelpTip';

// ---------------------------------------------------------------------------
// Shared glassmorphism primitives. Kept deliberately small — these exist so the
// White & Blue glass language stays consistent instead of being re-typed per view.
// ---------------------------------------------------------------------------

export function GlassCard({ title, subtitle, icon: Icon, actions, children, className, help }) {
  return (
    <section className={clsx('glass-panel p-6', className)}>
      {(title || actions) && (
        <header className="mb-5 flex items-start justify-between gap-4 border-b border-white/60 pb-4">
          <div className="flex items-start gap-3">
            {Icon && (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-light text-brand">
                <Icon className="h-5 w-5" />
              </span>
            )}
            <div>
              <h3 className="flex items-center gap-1.5 text-base font-bold text-slate-800">
                {title}
                {help && <HelpTip topic={help} />}
              </h3>
              {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
            </div>
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function Button({ children, variant = 'primary', size = 'md', icon: Icon, className, ...rest }) {
  const variants = {
    primary: 'bg-brand text-white hover:bg-brand-dark disabled:bg-slate-300',
    secondary: 'bg-white/70 border border-slate-300 text-slate-700 hover:bg-white',
    ghost: 'text-slate-600 hover:bg-white/60',
    danger: 'bg-status-red text-white hover:bg-red-600',
    success: 'bg-status-green text-white hover:bg-emerald-600',
  };
  const sizes = { sm: 'px-3 py-1.5 text-xs', md: 'px-4 py-2 text-sm' };
  return (
    <button
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold shadow-sm transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100',
        variants[variant],
        sizes[size],
        className
      )}
      {...rest}
    >
      {Icon && <Icon className="h-4 w-4" />}
      {children}
    </button>
  );
}

export function Label({ children }) {
  return (
    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
      {children}
    </label>
  );
}

const fieldClass =
  'w-full rounded-lg border border-slate-300 bg-white/70 px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-brand focus:ring-1 focus:ring-brand';

export function Input({ label, className, ...rest }) {
  return (
    <div className={className}>
      {label && <Label>{label}</Label>}
      <input className={fieldClass} {...rest} />
    </div>
  );
}

export function TextArea({ label, rows = 3, className, ...rest }) {
  return (
    <div className={className}>
      {label && <Label>{label}</Label>}
      <textarea rows={rows} className={fieldClass} {...rest} />
    </div>
  );
}

export function Select({ label, options = [], className, ...rest }) {
  return (
    <div className={className}>
      {label && <Label>{label}</Label>}
      <select className={fieldClass} {...rest}>
        {options.map((o) => {
          const value = typeof o === 'string' ? o : o.value;
          const text = typeof o === 'string' ? o : o.label;
          return (
            <option key={value} value={value}>
              {text}
            </option>
          );
        })}
      </select>
    </div>
  );
}

export function Badge({ children, tone = 'slate', className }) {
  const tones = {
    slate: 'bg-slate-100 text-slate-600',
    blue: 'bg-blue-100 text-blue-700',
    green: 'bg-emerald-100 text-emerald-700',
    amber: 'bg-amber-100 text-amber-700',
    red: 'bg-red-100 text-red-700',
  };
  return (
    <span className={clsx('rounded-full px-2.5 py-1 text-xs font-semibold', tones[tone], className)}>
      {children}
    </span>
  );
}

// ----- Page scroll lock (shared by every dialog) -----------------------------
//
// The first version set overflow:hidden on <html> and <body>. In this layout
// that throws the scroll position away: every dialog — a confirm, a register,
// a delete — sent the page back to the top, and closing it left the user
// there (SCL, 2026-12-23). Now the body is pinned with position:fixed at its
// current offset, so nothing visibly moves, and the exact position is put back
// on close. A counter lets dialogs stack (a confirm over a register) — only
// the first lock records the position and only the last unlock restores it.

let lockCount = 0;
let saved = null;

export function lockPageScroll() {
  lockCount += 1;
  if (lockCount > 1) return;
  const { body, documentElement: html } = document;
  const y = window.scrollY;
  const gap = window.innerWidth - html.clientWidth; // scrollbar width, handed back as padding
  saved = {
    y,
    style: {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      paddingRight: body.style.paddingRight,
    },
  };
  body.style.position = 'fixed';
  body.style.top = `-${y}px`;
  body.style.left = '0';
  body.style.right = '0';
  body.style.width = '100%';
  if (gap > 0) body.style.paddingRight = `${gap}px`;
}

export function unlockPageScroll() {
  lockCount = Math.max(0, lockCount - 1);
  if (lockCount > 0 || !saved) return;
  const { body } = document;
  Object.assign(body.style, saved.style);
  // 'instant' beats any CSS smooth scrolling, so the page does not visibly glide back.
  window.scrollTo({ top: saved.y, left: 0, behavior: 'instant' });
  saved = null;
}

export function Modal({ open, title, onClose, children, footer, width = 'max-w-lg', help, viewOnly = false }) {
  // Freeze the page underneath while the dialog is up, WITHOUT moving it.
  // Without a freeze the wheel scrolls whichever of the two is under the
  // pointer, so a long dialog dragged the page behind it. See lockPageScroll.
  useEffect(() => {
    if (!open) return undefined;
    lockPageScroll();
    return unlockPageScroll;
  }, [open]);

  // Nothing to lose in a dialog that only shows things, so Escape or a click
  // beside it closes it. A form must not vanish on a stray click.
  useEffect(() => {
    if (!open || !viewOnly) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, viewOnly, onClose]);

  if (!open) return null;
  // Rendered into <body>, NOT where it was written. `position: fixed` stops
  // resolving against the viewport as soon as any ancestor has a transform,
  // filter or backdrop-filter — and this app's glass cards all carry
  // backdrop-blur. Inside one, the overlay sized itself to the CARD instead,
  // so a tall modal ran off the bottom of the page and its own scrollbar could
  // never reach the last rows. The Approval Register, with 28 drawing rows,
  // was where that finally showed.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
      onClick={viewOnly ? (e) => e.target === e.currentTarget && onClose?.() : undefined}
    >
      {/* Capped to the viewport with the BODY as the only scrolling part, so a
          long list (an extracted drawings set runs to 28+ rows) stays reachable
          and the header and footer buttons never scroll out of sight. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        className={clsx(
          'glass-strong flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-2xl',
          width
        )}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/60 px-6 py-4">
          <h4 className="flex min-w-0 items-center gap-1.5 break-words font-bold text-slate-800">
            {title}
            {help && <HelpTip topic={help} />}
          </h4>
          {onClose && (
            <button
              onClick={onClose}
              aria-label="Close dialog"
              className="shrink-0 rounded-lg p-1 text-slate-500 transition hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">{children}</div>
        {footer && (
          <footer className="flex shrink-0 flex-wrap justify-end gap-3 border-t border-white/60 bg-white/40 px-6 py-4">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body
  );
}

// Small subtext that resolves a generic role (Client/Consultant/Main Contractor)
// to the project's actual company name — only rendered when one is on file.
export function CompanyHint({ name, className }) {
  if (!name) return null;
  return <p className={clsx('text-[11px] text-slate-500', className)}>{name}</p>;
}

export function EmptyState({ icon: Icon, title, hint }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white/40 px-6 py-10 text-center">
      {Icon && <Icon className="mx-auto mb-3 h-8 w-8 text-slate-300" />}
      <p className="text-sm font-semibold text-slate-600">{title}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
