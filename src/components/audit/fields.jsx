// ---------------------------------------------------------------------------
// Shared audit-form field primitives. The light-blue fill on editable fields is
// defined ONCE here, so every audit page gets the "you can type/tick here"
// affordance for free (framework principle #2).
// ---------------------------------------------------------------------------

// Editable underline input. `plain` drops the underline (for use inside table cells).
export function Line({ value, onChange, disabled, className = '', placeholder, plain }) {
  const base = plain ? 'border-0' : 'border-b';
  const fill = disabled ? 'bg-transparent border-slate-200' : 'bg-sky-50 border-slate-400';
  return (
    <input
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      placeholder={placeholder}
      className={`min-w-0 ${base} ${fill} rounded-sm px-1 py-0.5 text-[13px] outline-none focus:border-brand ${className}`}
    />
  );
}

// Multi-line editable field (light-blue fill).
export function Area({ value, onChange, disabled, rows = 2, className = '', placeholder }) {
  const fill = disabled ? 'bg-transparent border-slate-200' : 'bg-sky-50 border-slate-400';
  return (
    <textarea
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      rows={rows}
      placeholder={placeholder}
      className={`w-full rounded-sm border ${fill} px-2 py-1 text-[13px] outline-none focus:border-brand ${className}`}
    />
  );
}

export function Check({ checked, onChange, disabled }) {
  return (
    <input
      type="checkbox"
      checked={!!checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className={`h-4 w-4 rounded border-slate-400 accent-sky-600 ${disabled ? '' : 'bg-sky-50'}`}
    />
  );
}

export function SectionTitle({ children }) {
  return <div className="mb-2 text-sm font-bold underline">{children}</div>;
}

export function Note({ children }) {
  return <p className="mt-1 text-[10px] italic text-slate-500">{children}</p>;
}
