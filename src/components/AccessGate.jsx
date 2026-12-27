import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Loader2, RefreshCw } from 'lucide-react';
import { checkSession, login, onLoginRequired } from '../services/access';
import { isLocalMode } from '../services/storage';
import { APP_NAME, APP_VERSION } from '../lib/appInfo';
import { Button, Input } from './ui';

// ---------------------------------------------------------------------------
// The site password, asked before anything else — before IdentityGate, which
// only records a name. Nothing inside is mounted (so nothing is requested)
// until the API says this browser is signed in.
//
// When a session ends while someone is working, the page stays mounted under
// this screen: a half-written comment or a staged file must survive typing the
// password again.
// ---------------------------------------------------------------------------

const PROBLEM = {
  wrong: () => 'Wrong password. · 密碼不正確。',
  locked: (m) => `Too many wrong passwords. Try again in ${m} minute(s). · 錯誤次數過多，請於 ${m} 分鐘後再試。`,
  down: () => 'The server is not answering. Please try again shortly. · 伺服器沒有回應，請稍後再試。',
};

function PasswordScreen({ again, onOpen }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setProblem('');
    const r = await login(password);
    if (r.ok) return onOpen();
    setProblem(PROBLEM[r.reason](r.minutes));
    if (r.reason === 'wrong') setPassword('');
    return setBusy(false);
  };

  return (
    <form onSubmit={submit} className="glass-strong w-full max-w-md rounded-2xl p-8">
      <div className="mb-6 flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-light text-brand">
          <KeyRound className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-lg font-bold text-slate-800">{APP_NAME}</h1>
          <p className="text-xs text-slate-500">v{APP_VERSION}</p>
        </div>
      </div>

      <p className="mb-1 text-sm text-slate-600">
        {again
          ? 'Your session has ended. Enter the password to carry on — your page is still here, and anything being saved will finish.'
          : 'Enter the site password. If you do not have it, ask the Design Team.'}
      </p>
      <p className="mb-6 text-xs text-slate-500">
        {again
          ? '登入已過期。輸入密碼即可繼續，頁面內容仍然保留，正在儲存的項目會自動完成。'
          : '請輸入網站密碼。如未有密碼，請向 Design Team 查詢。'}
      </p>

      <Input
        label="Password / 密碼"
        type="password"
        name="password"
        autoComplete="current-password"
        value={password}
        autoFocus
        onChange={(e) => setPassword(e.target.value)}
        className="mb-4"
      />
      <p role="alert" className={problem ? 'mb-4 text-xs text-status-red' : ''}>
        {problem}
      </p>

      <Button type="submit" className="w-full" icon={busy ? Loader2 : KeyRound} disabled={!password || busy}>
        {busy ? 'Checking…' : 'Enter / 進入'}
      </Button>
    </form>
  );
}

export default function AccessGate({ children }) {
  const local = isLocalMode(); // browser-only build: there is no API to ask
  const [state, setState] = useState(local ? 'open' : 'checking'); // checking | open | locked | down
  const [wasOpen, setWasOpen] = useState(local);

  const open = useCallback(() => {
    setWasOpen(true);
    setState('open');
  }, []);

  const check = useCallback(() => {
    checkSession()
      .then((ok) => (ok ? open() : setState('locked')))
      .catch(() => setState('down'));
  }, [open]);

  useEffect(() => {
    if (local) return undefined;
    check();
    return onLoginRequired(() => setState('locked'));
  }, [local, check]);

  return (
    <>
      {/* inert: the page underneath must not take clicks or keys while locked. */}
      {wasOpen && <div inert={state !== 'open'}>{children}</div>}
      {state !== 'open' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Site password"
          className="fixed inset-0 z-[90] flex overflow-y-auto bg-slate-100 p-4"
        >
          <div className="m-auto flex w-full justify-center">
          {state === 'checking' && <Loader2 className="h-6 w-6 animate-spin text-brand" aria-label="Loading" />}
          {state === 'locked' && <PasswordScreen again={wasOpen} onOpen={open} />}
          {state === 'down' && (
            <div className="glass-strong w-full max-w-md rounded-2xl p-8 text-center">
              <p className="mb-5 text-sm text-slate-700">{PROBLEM.down()}</p>
              <Button
                icon={RefreshCw}
                onClick={() => {
                  setState('checking');
                  check();
                }}
              >
                Try again / 重試
              </Button>
            </div>
          )}
          </div>
        </div>
      )}
    </>
  );
}
