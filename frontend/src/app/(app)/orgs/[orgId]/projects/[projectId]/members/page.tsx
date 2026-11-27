'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus, X } from 'lucide-react';
import { PROJECT_ROLES, type ProjectRole } from '@worksphere/shared';
import { orgService, projectService } from '@/services';
import { useProject } from '@/features/projects/use-project';
import { useToast } from '@/providers/toast-provider';
import { errorMessage } from '@/lib/api';
import { humanize } from '@/lib/utils';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { RoleBadge } from '@/components/ui/badge';
import { UserChip } from '@/components/ui/avatar';
import { Table, Td, Th, THead, Tr } from '@/components/data/table';

export default function ProjectMembersPage() {
  const { orgId, projectId, project } = useProject();
  const qc = useQueryClient();
  const toast = useToast();
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState<ProjectRole>('CONTRIBUTOR');
  const canManage = Boolean(project?.viewer.canManage);
  const orgMembers = useQuery({ queryKey: ['members', orgId, 'all'], queryFn: () => orgService.members(orgId, { pageSize: 100 }), enabled: canManage });
  const refresh = () => qc.invalidateQueries({ queryKey: ['projects', orgId] });
  const onError = (e: unknown) => toast.error('Could not update project members', errorMessage(e));
  const add = useMutation({ mutationFn: () => projectService.addMember(orgId, projectId, { userId, role }), onSuccess: () => (refresh(), setUserId(''), toast.success('Member added')), onError });
  const change = useMutation({ mutationFn: (v: { userId: string; role: ProjectRole }) => projectService.updateMember(orgId, projectId, v.userId, v.role), onSuccess: refresh, onError });
  const remove = useMutation({ mutationFn: (uid: string) => projectService.removeMember(orgId, projectId, uid), onSuccess: () => (refresh(), toast.success('Member removed')), onError });
  if (!project) return null;
  const inProject = new Set(project.members.map((m) => m.membership.user.id));
  const candidates = (orgMembers.data?.data ?? []).filter((m) => !inProject.has(m.user.id));

  return (
    <Card>
      <CardHeader title="Project members" description="Managers plan and assign work; contributors update tasks; viewers have read-only access." />
      {canManage && (
        <form
          className="flex flex-wrap items-end gap-3 border-b border-border p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (userId) add.mutate();
          }}
        >
          <label className="min-w-56 flex-1 text-sm">
            <span className="mb-1 block font-medium">Add organization member</span>
            <Select value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">Select a person…</option>
              {candidates.map((m) => (
                <option key={m.user.id} value={m.user.id}>
                  {m.user.name} ({humanize(m.role)})
                </option>
              ))}
            </Select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Project role</span>
            <Select value={role} onChange={(e) => setRole(e.target.value as ProjectRole)} className="w-40">
              {PROJECT_ROLES.map((r) => (
                <option key={r} value={r}>
                  {humanize(r)}
                </option>
              ))}
            </Select>
          </label>
          <Button type="submit" disabled={!userId} loading={add.isPending}>
            <UserPlus className="size-4" /> Add
          </Button>
        </form>
      )}
      <Table>
        <THead>
          <tr>
            <Th>Person</Th>
            <Th>Organization role</Th>
            <Th>Project role</Th>
            {canManage && <Th className="w-12">
              <span className="sr-only">Actions</span>
            </Th>}
          </tr>
        </THead>
        <tbody>
          {project.members.map((m) => (
            <Tr key={m.id}>
              <Td>
                <UserChip user={m.membership.user} />
              </Td>
              <Td>
                <RoleBadge role={m.membership.role} />
              </Td>
              <Td>
                {canManage ? (
                  <Select aria-label={`Project role for ${m.membership.user.name}`} value={m.role} onChange={(e) => change.mutate({ userId: m.membership.user.id, role: e.target.value as ProjectRole })} className="w-40">
                    {PROJECT_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {humanize(r)}
                      </option>
                    ))}
                  </Select>
                ) : (
                  humanize(m.role)
                )}
              </Td>
              {canManage && (
                <Td>
                  <Button variant="ghost" size="icon-sm" onClick={() => remove.mutate(m.membership.user.id)} aria-label={`Remove ${m.membership.user.name} from project`}>
                    <X className="size-4" />
                  </Button>
                </Td>
              )}
            </Tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}
