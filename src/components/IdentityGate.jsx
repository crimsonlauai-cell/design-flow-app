import { useState } from 'react';
import { UserPlus, Loader2, ShieldCheck } from 'lucide-react';
import { useStore } from '../store/useStore';
import { SELECTABLE_ROLES, normaliseName, joinRoster, writeIdentity } from '../lib/identity';
import { Button, Input, Select } from './ui';
import { APP_NAME, APP_VERSION } from '../lib/appInfo';

// ---------------------------------------------------------------------------
// First visit: say who you are, and you are in. No approval, no password.
//
// It blocks the app rather than sitting in a corner, because the name entered
// here becomes the owner of everything that person uploads — a tester who skips
// it would file their work under someone else and the ownership rules would go
// back to being meaningless.
// ---------------------------------------------------------------------------

export default function IdentityGate() {
  const signIn = useStore((s) => s.signIn);
  const [name, setName] = useState('');
  const [role, setRole] = useState(SELECTABLE_ROLES[0]);
  const [busy, setBusy] = useState(false);

  const clean = normaliseName(name);
  const valid = clean.length >= 2;

  const submit = (e) => {
    e?.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    const identity = { name: clean, role };
    writeIdentity(identity);
    // Let them in FIRST. The roster is a courtesy — it tells everyone who else
    // is testing — and awaiting it meant a slow backend left the button stuck
    // on "Starting…" with no way through. Nothing about entering should depend
    // on a write succeeding.
    signIn(identity);
    joinRoster(identity).catch(() => {});
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-100 p-4">
      <form onSubmit={submit} className="glass-strong w-full max-w-md rounded-2xl p-8">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-light text-brand">
            <UserPlus className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-bold text-slate-800">Welcome to {APP_NAME}</h1>
            <p className="text-xs text-slate-500">歡迎使用 {APP_NAME} · v{APP_VERSION}</p>
          </div>
        </div>

        <p className="mb-1 text-sm text-slate-600">
          Tell us who you are. There is nothing to apply for and no password — enter your name and
          start.
        </p>
        <p className="mb-6 text-xs text-slate-500">
          請填寫你的姓名。毋須申請及審批，亦不設密碼，填妥即可開始使用。
        </p>

        <Input
          label="Your name / 姓名"
          placeholder="e.g. Chan Tai Man"
          value={name}
          autoFocus
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          className="mb-4"
        />

        <Select
          label="Your role / 角色"
          options={SELECTABLE_ROLES}
          value={role}
          onChange={(e) => setRole(e.target.value)}
          className="mb-2"
        />
        <p className="mb-6 text-xs text-slate-500">
          Pick whichever you want to try — you can change it at any time from the top right.
          <br />
          可任意選擇試用，其後亦可隨時於右上角更改。
        </p>

        <Button type="submit" className="w-full" icon={busy ? Loader2 : ShieldCheck} disabled={!valid || busy}>
          {busy ? 'Starting…' : 'Start using Design Flow'}
        </Button>

        <p className="mt-5 border-t border-white/60 pt-4 text-[11px] leading-relaxed text-slate-500">
          Your name marks everything you upload and every change you make, so colleagues can see who did
          what — please use your real name.
          <br />
          你的姓名會標示於你上傳及修改的所有內容，讓同事知道由誰處理，請使用真實姓名。
        </p>
      </form>
    </div>
  );
}
