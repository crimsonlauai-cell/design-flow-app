import { Search } from 'lucide-react';
import clsx from 'clsx';

export default function SearchInput({ value, onChange, placeholder, label = 'Search', className }) {
  return (
    <label className={clsx('relative block', className)}>
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="w-full rounded-lg border border-slate-300 bg-white/70 py-2 pl-9 pr-3 text-sm text-slate-800 outline-none transition focus:border-brand focus:ring-1 focus:ring-brand"
      />
    </label>
  );
}
