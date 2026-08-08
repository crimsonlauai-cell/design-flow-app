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

export function Modal({ open, title, onClose, children, footer, width = 'max-w-lg', help }) {
  // Freeze the page underneath while the dialog is up. Without this the wheel
  // scrolls whichever of the two happens to be under the pointer, so reaching
  // the end of a long dialog drags the page behind it as well and the dialog
  // appears to wander. The scrollbar's width is handed back as padding so the
  // page does not jump sideways as it disappears.
  useEffect(() => {
    if (!open) return undefined;
    const { body, documentElement: html } = document;
    // BOTH elements. Which one actually scrolls depends on the document, and
    // locking only <body> was measured to leave the page behind still moving.
    const prev = {
      bodyOverflow: body.style.overflow,
      htmlOverflow: html.style.overflow,
      padding: body.style.paddingRight,
    };
    const gap = window.innerWidth - html.clientWidth;
    body.style.overflow = 'hidden';
    html.style.overflow = 'hidden';
    if (gap > 0) body.style.paddingRight = `${gap}px`;
    return () => {
      body.style.overflow = prev.bodyOverflow;
      html.style.overflow = prev.htmlOverflow;
      body.style.paddingRight = prev.padding;
    };
  }, [open]);

  if (!open) return null;
  // Rendered into <body>, NOT where it was written. `position: fixed` stops
  // resolving against the viewport as soon as any ancestor has a transform,
  // filter or backdrop-filter — and this app's glass cards all carry
  // backdrop-blur. Inside one, the overlay sized itself to the CARD instead,
  // so a tall modal ran off the bottom of the page and its own scrollbar could
  // never reach the last rows. The Approval Register, with 28 drawing rows,
  // was where that finally showed.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
      {/* Capped to the viewport with the BODY as the only scrolling part, so a
          long list (an extracted drawings set runs to 28+ rows) stays reachable
          and the header and footer buttons never scroll out of sight. */}
      <div
        className={clsx(
          'glass-strong flex max-h-[calc(100vh-2rem)] w-full flex-col overflow-hidden rounded-2xl',
          width
        )}
      >
        <header className="flex shrink-0 items-center justify-between border-b border-white/60 px-6 py-4">
          <h4 className="flex items-center gap-1.5 font-bold text-slate-800">
            {title}
            {help && <HelpTip topic={help} />}
          </h4>
          {onClose && (
            <button
              onClick={onClose}
              aria-label="Close dialog"
              className="rounded-lg p-1 text-slate-500 transition hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">{children}</div>
        {footer && (
          <footer className="flex shrink-0 justify-end gap-3 border-t border-white/60 bg-white/40 px-6 py-4">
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
