import { useState } from 'react';
import { Loader2, LockKeyhole, ShieldCheck } from 'lucide-react';
import { useStore } from '../store/useStore';
import { login } from '../lib/api';
import { Button, Input } from './ui';

export default function IdentityGate() {
  const signIn = useStore((s) => s.signIn);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      signIn(await login(username, password));
    } catch (err) {
      setError(err.message || 'Unable to sign in. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-100 p-4">
      <form onSubmit={submit} className="glass-strong w-full max-w-md rounded-2xl p-8">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-light text-brand">
            <LockKeyhole className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-bold text-slate-800">Sign in to Design Flow</h1>
            <p className="text-xs text-slate-500">登入 Design Flow</p>
          </div>
        </div>

        <p className="mb-6 text-sm text-slate-600">
          Sign in with the account details provided by your system administrator.
        </p>

        <Input
          label="Username / Email"
          type="email"
          autoComplete="username"
          value={username}
          autoFocus
          onChange={(event) => setUsername(event.target.value)}
          className="mb-4"
          required
        />
        <Input
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="mb-5"
          required
        />

        {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-status-red">{error}</p>}

        <Button type="submit" className="w-full" icon={busy ? Loader2 : ShieldCheck} disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </div>
  );
}
