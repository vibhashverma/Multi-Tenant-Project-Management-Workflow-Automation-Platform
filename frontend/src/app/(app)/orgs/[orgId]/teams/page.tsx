'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus, Trash2, UserPlus, UsersRound, X } from 'lucide-react';
import { orgService, teamService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { useToast } from '@/providers/toast-provider';
import { errorMessage } from '@/lib/api';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { UserChip } from '@/components/ui/avatar';
import { ProjectStatusBadge } from '@/components/ui/badge';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { FormError, FormField } from '@/components/forms/form-field';
import { SearchInput } from '@/components/data/table';
import { EmptyState, QueryState } from '@/components/feedback/states';
import type { Team } from '@/types/api';

const schema = z.object({ name: z.string().trim().min(2, 'Use at least 2 characters').max(80), description: z.string().max(500).optional() });

function TeamDetail({ team, onDelete }: { team: Team; onDelete: () => void }) {
  const { orgId, can } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [userId, setUserId] = useState('');
  const manage = can('teams:manage');
  const detail = useQuery({ queryKey: ['teams', orgId, team.id], queryFn: () => teamService.get(orgId, team.id) });
  const members = useQuery({ queryKey: ['members', orgId, 'all'], queryFn: () => orgService.members(orgId, { pageSize: 100 }), enabled: manage });
  const refresh = () => qc.invalidateQueries({ queryKey: ['teams', orgId] });
  const onError = (e: unknown) => toast.error('Team update failed', errorMessage(e));
  const add = useMutation({ mutationFn: () => teamService.addMember(orgId, team.id, userId), onSuccess: () => (setUserId(''), refresh()), onError });
  const remove = useMutation({ mutationFn: (uid: string) => teamService.removeMember(orgId, team.id, uid), onSuccess: refresh, onError });
  const inTeam = new Set(detail.data?.members?.map((m) => m.membership.user.id));

  return (
    <Card>
      <CardHeader
        title={team.name}
        description={team.description ?? undefined}
        actions={
          manage && (
            <Button variant="ghost" size="icon-sm" onClick={onDelete} aria-label={`Delete team ${team.name}`}>
              <Trash2 className="size-4 text-danger" />
            </Button>
          )
        }
      />
      <QueryState query={detail}>
        {(d) => (
          <div className="grid gap-0 sm:grid-cols-2">
            <div className="border-border sm:border-r">
              <p className="px-5 pt-4 text-xs font-semibold text-muted uppercase">Members ({d.members?.length ?? 0})</p>
              <ul className="py-2">
                {d.members?.map((m) => (
                  <li key={m.id} className="flex items-center justify-between px-5 py-1.5">
                    <UserChip user={m.membership.user} />
                    {manage && (
                      <Button variant="ghost" size="icon-sm" onClick={() => remove.mutate(m.membership.user.id)} aria-label={`Remove ${m.membership.user.name} from team`}>
                        <X className="size-4" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {manage && (
                <form className="flex gap-2 border-t border-border p-3" onSubmit={(e) => (e.preventDefault(), userId && add.mutate())}>
                  <Select aria-label="Add member to team" value={userId} onChange={(e) => setUserId(e.target.value)}>
                    <option value="">Add a member…</option>
                    {members.data?.data
                      .filter((m) => !inTeam.has(m.user.id))
                      .map((m) => (
                        <option key={m.user.id} value={m.user.id}>
                          {m.user.name}
                        </option>
                      ))}
                  </Select>
                  <Button type="submit" variant="secondary" disabled={!userId} loading={add.isPending} aria-label="Add to team">
                    <UserPlus className="size-4" />
                  </Button>
                </form>
              )}
            </div>
            <div>
              <p className="px-5 pt-4 text-xs font-semibold text-muted uppercase">Projects ({d.projects?.length ?? 0})</p>
              <ul className="py-2">
                {d.projects?.length === 0 && <li className="px-5 py-1.5 text-sm text-muted">No projects linked.</li>}
                {d.projects?.map((p) => (
                  <li key={p.id} className="flex items-center justify-between px-5 py-1.5 text-sm">
                    <span>
                      <span className="mr-1.5 font-mono text-xs text-muted">{p.key}</span>
                      {p.name}
                    </span>
                    <ProjectStatusBadge status={p.status} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </QueryState>
    </Card>
  );
}

export default function TeamsPage() {
  const { orgId, can } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Team | null>(null);
  const q = useQuery({ queryKey: ['teams', orgId, 'list', search], queryFn: () => teamService.list(orgId, { search, pageSize: 50 }) });
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: '', description: '' } });
  const create = useMutation({
    mutationFn: (v: z.infer<typeof schema>) => teamService.create(orgId, { name: v.name, description: v.description || null }),
    onSuccess: () => (qc.invalidateQueries({ queryKey: ['teams', orgId] }), setCreating(false), form.reset(), toast.success('Team created')),
  });
  const remove = useMutation({
    mutationFn: (t: Team) => teamService.remove(orgId, t.id),
    onSuccess: () => (qc.invalidateQueries({ queryKey: ['teams', orgId] }), setDeleting(null), toast.success('Team deleted')),
  });

  return (
    <>
      <PageHeader
        title="Teams"
        description="Group people and link projects to the team that delivers them."
        actions={
          can('teams:manage') && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> New team
            </Button>
          )
        }
      />
      <div className="mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder="Search teams" label="Search teams" />
      </div>
      <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<Card><EmptyState icon={<UsersRound className="size-5" />} title="No teams yet" /></Card>}>
        {(r) => (
          <div className="grid gap-6 xl:grid-cols-2">
            {r.data.map((t) => (
              <TeamDetail key={t.id} team={t} onDelete={() => setDeleting(t)} />
            ))}
          </div>
        )}
      </QueryState>
      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title="New team"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button type="submit" form="team-form" loading={create.isPending}>
              Create team
            </Button>
          </>
        }
      >
        <form id="team-form" noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => create.mutate(v))}>
          <FormError message={create.error ? errorMessage(create.error) : null} />
          <FormField label="Name" error={form.formState.errors.name?.message} required>
            <Input autoFocus {...form.register('name')} />
          </FormField>
          <FormField label="Description">
            <Textarea rows={2} {...form.register('description')} />
          </FormField>
        </form>
      </Dialog>
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting)}
        loading={remove.isPending}
        destructive
        title={`Delete ${deleting?.name}?`}
        description="Members stay in the organization and linked projects are kept (they just lose the team link)."
        confirmLabel="Delete team"
      />
    </>
  );
}
