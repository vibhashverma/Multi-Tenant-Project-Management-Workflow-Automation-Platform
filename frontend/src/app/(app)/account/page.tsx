'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authService } from '@/services';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/providers/toast-provider';
import { errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import { passwordField } from '@/features/auth/schemas';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { FormError, FormField } from '@/components/forms/form-field';
import { QueryState } from '@/components/feedback/states';

export default function AccountPage() {
  const { user, reload } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(user?.name ?? '');
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [pwError, setPwError] = useState<string | null>(null);
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: authService.sessions });
  const saveName = useMutation({ mutationFn: () => authService.updateMe(name), onSuccess: async () => { await reload(); toast.success('Profile updated'); } });
  const changePw = useMutation({
    mutationFn: () => authService.changePassword(pw),
    onSuccess: () => { setPw({ currentPassword: '', newPassword: '' }); toast.success('Password changed', 'Other sessions were signed out.'); void qc.invalidateQueries({ queryKey: ['sessions'] }); },
    onError: (e) => setPwError(errorMessage(e)),
  });
  const revoke = useMutation({ mutationFn: (id: string) => authService.revokeSession(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['sessions'] }) });
  const all = useMutation({ mutationFn: authService.logoutAll, onSuccess: () => router.replace('/login') });
  return (
    <>
      <PageHeader title="Account & security" description={user?.email} />
      <div className="grid max-w-4xl gap-6">
        <Card>
          <CardHeader title="Profile" />
          <CardBody>
            <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (name.trim().length >= 2) saveName.mutate(); }}>
              <FormField label="Full name" className="min-w-64 flex-1"><Input value={name} onChange={(e) => setName(e.target.value)} /></FormField>
              <Button type="submit" loading={saveName.isPending} disabled={name.trim().length < 2}>Save</Button>
            </form>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Change password" description="Other sessions are signed out." />
          <CardBody>
            <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => {
              e.preventDefault(); setPwError(null);
              const check = passwordField.safeParse(pw.newPassword);
              if (!check.success) return setPwError(check.error.issues[0]?.message ?? 'Invalid password');
              changePw.mutate();
            }}>
              <div className="sm:col-span-2"><FormError message={pwError} /></div>
              <FormField label="Current password"><Input type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></FormField>
              <FormField label="New password" hint="10+ characters with a letter and a number"><Input type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></FormField>
              <div><Button type="submit" loading={changePw.isPending}>Change password</Button></div>
            </form>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Active sessions" actions={<Button variant="danger" size="sm" onClick={() => all.mutate()} loading={all.isPending}>Sign out everywhere</Button>} />
          <QueryState query={sessions}>
            {(list) => (
              <ul className="divide-y divide-border">
                {list.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                    <span className="min-w-0 flex-1 truncate">{s.userAgent ?? 'Unknown device'}<span className="block text-xs text-muted">{s.ipAddress ?? ''} - last used {formatDateTime(s.lastUsedAt)}</span></span>
                    {s.current ? <Badge tone="success">This device</Badge> : <Button variant="ghost" size="sm" onClick={() => revoke.mutate(s.id)}>Revoke</Button>}
                  </li>
                ))}
              </ul>
            )}
          </QueryState>
        </Card>
      </div>
    </>
  );
}
