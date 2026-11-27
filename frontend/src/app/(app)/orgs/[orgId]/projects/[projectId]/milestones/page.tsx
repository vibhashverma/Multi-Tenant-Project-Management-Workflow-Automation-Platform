'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CheckCircle2, Flag, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { projectService } from '@/services';
import { useProject } from '@/features/projects/use-project';
import { useToast } from '@/providers/toast-provider';
import { errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { Card, ProgressBar } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { FormError, FormField } from '@/components/forms/form-field';
import { EmptyState, QueryState } from '@/components/feedback/states';
import type { Milestone } from '@/types/api';

const schema = z.object({ name: z.string().trim().min(2, 'Use at least 2 characters').max(120), description: z.string().max(5000).optional(), dueDate: z.string().optional() });

export default function MilestonesPage() {
  const { orgId, projectId, project } = useProject();
  const qc = useQueryClient();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Milestone | null>(null);
  const q = useQuery({ queryKey: ['projects', orgId, 'milestones', projectId], queryFn: () => projectService.milestones(orgId, projectId) });
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: '', description: '', dueDate: '' } });
  const refresh = () => qc.invalidateQueries({ queryKey: ['projects', orgId] });

  const create = useMutation({
    mutationFn: (v: z.infer<typeof schema>) => projectService.createMilestone(orgId, projectId, { name: v.name, description: v.description || null, dueDate: v.dueDate || null }),
    onSuccess: () => (refresh(), setCreating(false), form.reset(), toast.success('Milestone created')),
  });
  const setStatus = useMutation({
    mutationFn: (m: Milestone) => projectService.updateMilestone(orgId, projectId, m.id, { status: m.status === 'OPEN' ? 'COMPLETED' : 'OPEN' }),
    onSuccess: () => refresh(),
    onError: (e) => toast.error('Could not update milestone', errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (m: Milestone) => projectService.deleteMilestone(orgId, projectId, m.id),
    onSuccess: () => (refresh(), setDeleting(null), toast.success('Milestone deleted', 'Its tasks were kept and detached.')),
  });
  const canManage = project?.viewer.canManage;

  return (
    <>
      {canManage && (
        <div className="mb-4 flex justify-end">
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" /> New milestone
          </Button>
        </div>
      )}
      <Card>
        <QueryState query={q} isEmpty={(d) => d.length === 0} empty={<EmptyState icon={<Flag className="size-5" />} title="No milestones" description="Milestones group tasks into delivery checkpoints." />}>
          {(items) => (
            <ul className="divide-y divide-border">
              {items.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-medium">
                      {m.name} <Badge tone={m.status === 'COMPLETED' ? 'success' : 'neutral'}>{m.status === 'COMPLETED' ? 'Completed' : 'Open'}</Badge>
                    </p>
                    {m.description && <p className="mt-0.5 text-sm text-muted">{m.description}</p>}
                    <p className="mt-1 text-xs text-muted">Due {formatDate(m.dueDate)}</p>
                  </div>
                  <div className="w-48">
                    <ProgressBar value={m.progress.percent} label={`${m.name} progress`} />
                    <p className="text-xs text-muted">
                      {m.progress.done}/{m.progress.total} tasks
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setStatus.mutate(m)} loading={setStatus.isPending && setStatus.variables?.id === m.id}>
                        {m.status === 'OPEN' ? <CheckCircle2 className="size-4" /> : <RotateCcw className="size-4" />}
                        {m.status === 'OPEN' ? 'Complete' : 'Reopen'}
                      </Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => setDeleting(m)} aria-label={`Delete ${m.name}`}>
                        <Trash2 className="size-4 text-danger" />
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </QueryState>
      </Card>
      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title="New milestone"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button type="submit" form="milestone-form" loading={create.isPending}>
              Create
            </Button>
          </>
        }
      >
        <form id="milestone-form" noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => create.mutate(v))}>
          <FormError message={create.error ? errorMessage(create.error) : null} />
          <FormField label="Name" error={form.formState.errors.name?.message} required>
            <Input autoFocus {...form.register('name')} />
          </FormField>
          <FormField label="Description">
            <Textarea rows={2} {...form.register('description')} />
          </FormField>
          <FormField label="Due date">
            <Input type="date" {...form.register('dueDate')} />
          </FormField>
        </form>
      </Dialog>
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting)}
        loading={remove.isPending}
        destructive
        title="Delete milestone?"
        description={`“${deleting?.name}” will be deleted. Its tasks stay in the project without a milestone.`}
        confirmLabel="Delete"
      />
    </>
  );
}
