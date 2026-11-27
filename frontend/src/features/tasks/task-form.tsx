'use client';

import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TASK_PRIORITIES, type TaskStatus } from '@worksphere/shared';
import { taskService } from '@/services';
import { errorMessage, fieldErrors } from '@/lib/api';
import { humanize, localInputToIso } from '@/lib/utils';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/providers/toast-provider';
import { useOrg } from '@/hooks/use-org';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { FormError, FormField } from '@/components/forms/form-field';
import type { ProjectDetail } from '@/types/api';

export const taskSchema = z.object({
  title: z.string().trim().min(2, 'Use at least 2 characters').max(200),
  description: z.string().max(20000).optional(),
  priority: z.enum(TASK_PRIORITIES),
  assigneeId: z.string().optional(),
  milestoneId: z.string().optional(),
  dueDate: z.string().optional(),
  estimateHours: z
    .string()
    .optional()
    .refine((v) => !v || (Number(v) >= 0 && Number(v) <= 9999), 'Enter hours between 0 and 9999'),
});
export type TaskValues = z.infer<typeof taskSchema>;

/** Contributors who may be assigned (server re-checks). */
export function assignableMembers(project: ProjectDetail) {
  return project.members.filter((m) => m.role !== 'VIEWER').map((m) => m.membership.user);
}

export function CreateTaskDialog({ open, onClose, project, status = 'TODO' }: { open: boolean; onClose: () => void; project: ProjectDetail; status?: TaskStatus }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { user } = useAuth();
  const { orgId } = useOrg();
  const form = useForm<TaskValues>({ resolver: zodResolver(taskSchema), defaultValues: { title: '', priority: 'MEDIUM' } });
  const canAssignOthers = project.viewer.canManage;
  const people = assignableMembers(project).filter((u) => canAssignOthers || u.id === user?.id);

  useEffect(() => {
    if (open) form.reset({ title: '', description: '', priority: 'MEDIUM', assigneeId: '', milestoneId: '', dueDate: '', estimateHours: '' });
  }, [open, form]);

  const create = useMutation({
    mutationFn: (v: TaskValues) =>
      taskService.create(orgId, project.id, {
        title: v.title,
        description: v.description || null,
        priority: v.priority,
        status,
        assigneeId: v.assigneeId || null,
        milestoneId: v.milestoneId || null,
        dueDate: v.dueDate ? localInputToIso(v.dueDate) : null,
        estimateHours: v.estimateHours ? Number(v.estimateHours) : null,
      }),
    onSuccess: (t) => {
      void qc.invalidateQueries({ queryKey: ['tasks'] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
      toast.success(`Created ${t.key}`, t.title);
      onClose();
    },
    onError: (err) => {
      for (const [p, message] of Object.entries(fieldErrors(err))) form.setError(p as keyof TaskValues, { message });
    },
  });
  const e = form.formState.errors;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New task"
      description={`In ${project.name}${status !== 'TODO' ? ` · ${humanize(status)}` : ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="task-form" loading={create.isPending}>
            Create task
          </Button>
        </>
      }
    >
      <form id="task-form" noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => create.mutate(v))}>
        <FormError message={create.isError && !Object.keys(fieldErrors(create.error)).length ? errorMessage(create.error) : null} />
        <FormField label="Title" error={e.title?.message} required>
          <Input autoFocus {...form.register('title')} />
        </FormField>
        <FormField label="Description" error={e.description?.message}>
          <Textarea rows={3} {...form.register('description')} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Priority">
            <Select {...form.register('priority')}>
              {TASK_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {humanize(p)}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Assignee" hint={canAssignOthers ? undefined : 'Members can assign tasks to themselves only.'}>
            <Select {...form.register('assigneeId')}>
              <option value="">Unassigned</option>
              {people.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Milestone">
            <Select {...form.register('milestoneId')}>
              <option value="">None</option>
              {project.milestones
                .filter((m) => m.status === 'OPEN')
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
            </Select>
          </FormField>
          <FormField label="Due" error={e.dueDate?.message}>
            <Input type="datetime-local" {...form.register('dueDate')} />
          </FormField>
          <FormField label="Estimate (hours)" error={e.estimateHours?.message}>
            <Input type="number" min={0} step={0.5} inputMode="decimal" {...form.register('estimateHours')} />
          </FormField>
        </div>
      </form>
    </Dialog>
  );
}

