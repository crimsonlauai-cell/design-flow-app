import { useCallback, useEffect, useState } from 'react';
import { UserPlus, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { Button, GlassCard, Input, Select } from '../components/ui';

const ROLES = ['Design Team', 'Internal Reviewer', 'Management', 'System Admin'];

export default function AdminUsers() {
  const [users, setUsers] = useState([]);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState(ROLES[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadUsers = useCallback(async () => {
    const result = await apiRequest('/api/admin/users');
    setUsers(result.users);
  }, []);

  useEffect(() => {
    loadUsers().catch((err) => setError(err.message || 'Could not load user accounts.'));
  }, [loadUsers]);

  const createUser = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({ username, displayName, password, role }),
      });
      setUsername('');
      setDisplayName('');
      setPassword('');
      await loadUsers();
    } catch (err) {
      setError(err.message || 'Could not create the account.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <GlassCard title="User accounts" subtitle="Create individual password accounts for Design Flow." icon={Users}>
        <form onSubmit={createUser} className="grid gap-4 md:grid-cols-2">
          <Input
            label="Username / Email"
            type="email"
            autoComplete="off"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            required
          />
          <Input
            label="Display name"
            value={displayName}
            maxLength={120}
            onChange={(event) => setDisplayName(event.target.value)}
            required
          />
          <Input
            label="Temporary password (at least 12 characters)"
            type="password"
            autoComplete="new-password"
            value={password}
            minLength={12}
            maxLength={128}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <Select label="Role" options={ROLES} value={role} onChange={(event) => setRole(event.target.value)} />
          <div className="md:col-span-2">
            <Button type="submit" icon={UserPlus} disabled={busy}>
              {busy ? 'Creating…' : 'Create account'}
            </Button>
          </div>
        </form>
        {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-status-red">{error}</p>}
      </GlassCard>

      <GlassCard title="Existing accounts" subtitle={`${users.length} account${users.length === 1 ? '' : 's'}`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-4">Name</th>
                <th className="py-2 pr-4">Username</th>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} className="border-b border-slate-100 text-slate-700">
                  <td className="py-3 pr-4 font-medium">{user.displayName}</td>
                  <td className="py-3 pr-4">{user.email}</td>
                  <td className="py-3 pr-4">{user.role}</td>
                  <td className="py-3">{user.status}</td>
                </tr>
              ))}
              {users.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-500">No user accounts found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>
    </div>
  );
}
