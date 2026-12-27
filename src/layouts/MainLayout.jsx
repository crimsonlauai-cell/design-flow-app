import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, ChevronDown, ShieldCheck, LayoutDashboard, TriangleAlert, LogOut, CalendarDays, Lock } from 'lucide-react';
import { canSeeCalendar } from '../views/DesignCalendar';
import { useStore } from '../store/useStore';
import { ROLES } from '../models/schema';
import { SELECTABLE_ROLES, loadRoster } from '../lib/identity';
import { isLocalMode } from '../services/storage';
import { logout } from '../services/access';
import ConfirmHost from '../components/ConfirmHost';
import logo from '../../Resource/Company Logo/logo.jpg';
import HelpTip from '../components/HelpTip';
import { APP_NAME, APP_VERSION } from '../lib/appInfo';

/** A header menu closes on a click elsewhere or Escape, not only on its own button. */
function useDismiss(open, setOpen) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, setOpen]);
  return ref;
}

// Who you are, and what role you are exercising.
//
// It no longer offers a fixed cast of people: testers register themselves (see
// IdentityGate), so this shows YOUR identity, lets you change your own role,
// and lists everyone else who has joined — useful for checking that you cannot
// touch their records, which is the whole point of having separate names.
function RoleSwitcher() {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const setRole = useStore((s) => s.setRole);
  const signOut = useStore((s) => s.signOut);
  const [open, setOpen] = useState(false);
  const [roster, setRoster] = useState([]);

  useEffect(() => {
    if (open) loadRoster().then(setRoster).catch(() => setRoster([]));
  }, [open]);

  const others = roster.filter((u) => u.name !== currentUser);

  const ref = useDismiss(open, setOpen);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="glass flex items-center gap-2 rounded-full px-4 py-2 text-slate-700 hover:bg-white/80 transition"
      >
        <ShieldCheck className="h-4 w-4 shrink-0 text-brand" />
        <span className="hidden flex-col items-start leading-tight sm:flex">
          <span className="text-sm font-semibold">{currentUser}</span>
          <span className="text-[10px] font-medium text-slate-500">{role}</span>
        </span>
        <ChevronDown className="h-4 w-4 text-slate-500" />
      </button>
      <span className="absolute -right-1 -top-1">
        <HelpTip topic="ownership" />
      </span>
      {open && (
        <div className="glass-strong absolute right-0 mt-2 max-h-[calc(100dvh-6rem)] w-72 overflow-y-auto overscroll-contain rounded-xl p-1.5 z-50">
          <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Signed in as / 目前身份
          </p>
          <p className="px-3 pb-2 text-sm font-semibold text-slate-800">{currentUser}</p>

          <p className="border-t border-white/60 px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            My role / 我的角色
          </p>
          {SELECTABLE_ROLES.concat(ROLES.ADMIN).map((r) => (
            <button
              key={r}
              onClick={() => {
                setRole(r);
                setOpen(false);
              }}
              className={`w-full rounded-lg px-3 py-1.5 text-left text-sm transition ${
                r === role ? 'bg-brand text-white' : 'text-slate-700 hover:bg-brand-light'
              }`}
            >
              {r}
            </button>
          ))}

          {others.length > 0 && (
            <>
              <p className="border-t border-white/60 px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Also testing / 其他測試者
              </p>
              <div className="max-h-40 overflow-y-auto px-3 pb-1">
                {others.map((u) => (
                  <p key={u.name} className="py-0.5 text-xs text-slate-600">
                    {u.name} <span className="text-slate-400">· {u.role}</span>
                  </p>
                ))}
              </div>
            </>
          )}

          <button
            onClick={signOut}
            className="mt-1 flex w-full items-center gap-2 border-t border-white/60 px-3 py-2 text-left text-xs text-slate-600 transition hover:text-status-red"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign in as someone else / 改用其他身份
          </button>
          {!isLocalMode() && (
            <button
              onClick={() =>
                logout()
                  .then(() => window.location.reload())
                  .catch((e) => window.alert(e.message))
              }
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-600 transition hover:text-status-red"
            >
              <Lock className="h-3.5 w-3.5" />
              Lock this browser / 鎖定此瀏覽器
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function NotificationBell() {
  const notifications = useStore((s) => s.notifications);
  const markAllRead = useStore((s) => s.markAllRead);
  const [open, setOpen] = useState(false);
  const unread = notifications.filter((n) => !n.read).length;

  const ref = useDismiss(open, setOpen);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="glass relative flex h-10 w-10 items-center justify-center rounded-full text-slate-600 hover:bg-white/80 transition"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-status-red px-1 text-[10px] font-bold text-white">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div className="glass-strong absolute right-0 mt-2 max-h-[calc(100dvh-6rem)] w-80 max-sm:fixed max-sm:inset-x-4 max-sm:w-auto overflow-y-auto overscroll-contain rounded-xl p-2 z-50">
          <div className="flex items-center justify-between px-2 py-1.5">
            <span className="text-sm font-bold text-slate-700">Notifications</span>
            {notifications.length > 0 && (
              <button onClick={markAllRead} className="text-xs font-medium text-brand hover:underline">
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto">
            {notifications.length === 0 ? (
              <p className="px-2 py-8 text-center text-xs text-slate-500">No notifications yet.</p>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className={`rounded-lg px-3 py-2.5 text-sm ${n.read ? 'text-slate-500' : 'bg-brand-light/60 text-slate-800'}`}
                >
                  <p className="font-semibold">{n.title}</p>
                  {n.body && <p className="mt-0.5 text-xs text-slate-500">{n.body}</p>}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function MainLayout({ children }) {
  const local = isLocalMode();
  const role = useStore((s) => s.role);
  const isAdmin = role === ROLES.ADMIN;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 glass-strong">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3">
          {/* The logo is a ~8:1 logotype — it must keep its aspect ratio and be
              given real width, or the company name becomes unreadable. */}
          {/* ~6:1 logotype. Width-driven (w-full h-auto) so it actually fills its
              third of the bar — height-driven sizing left it visually tiny. */}
          <Link to="/" className="flex min-w-0 basis-1/3 items-center">
            <img
              src={logo}
              alt="Chinney Kin Wing Holdings Limited"
              className="h-auto w-full max-w-[28rem]"
            />
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            <span
              className="mr-2 rounded-full bg-brand-light px-2.5 py-1 text-[11px] font-semibold text-brand"
              title={`${APP_NAME} v${APP_VERSION}`}
            >
              {APP_NAME} · v{APP_VERSION}
            </span>
            <Link
              to="/"
              className="flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-slate-600 hover:bg-white/70"
            >
              <LayoutDashboard className="h-4 w-4" />
              Dashboard
            </Link>
            {canSeeCalendar(role) && (
              <Link
                to="/calendar"
                className="flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-slate-600 hover:bg-white/70"
              >
                <CalendarDays className="h-4 w-4" />
                Calendar
              </Link>
            )}
          </nav>

          <div className="flex items-center gap-3">
            <NotificationBell />
            <RoleSwitcher />
          </div>
        </div>
      </header>

      {/* Local mode means nothing is in a database — the user explicitly does not
          want that to be the silent default, so it is stated loudly. */}
      {local && (
        <div className="mx-auto max-w-7xl px-6 pt-6">
          <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50/90 p-4">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="text-xs leading-relaxed text-amber-900">
              <strong className="block text-sm">Local Mode — no database connected</strong>
              Every entry and file is being kept in <strong>this browser only</strong> (localStorage / IndexedDB).
              Nothing reaches the Design Flow API, MySQL or Nextcloud, and nobody else can see it. This build was made
              with <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">VITE_STORAGE_MODE=local</code>; leave it
              blank to use the API.
            </div>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-7xl px-6 py-8">{children}</main>

      <ConfirmHost />
    </div>
  );
}
