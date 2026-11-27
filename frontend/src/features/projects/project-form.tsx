'use client';

import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PROJECT_STATUSES } from '@worksphere/shared';
import { projectService, teamService } from '@/services';
import { errorMessage, fieldErrors } from '@/lib/api';
import { humanize } from '@/lib/utils';
import { useOrg } from '@/hooks/use-org';
import { useToast } from '@/providers/toast-provider';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { FormError, FormField } from '@/components/forms/form-field';
import type { Project } from '@/types/api';

export const projectSchema = z
  .object({
    key: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,9}$/, '2–10 letters/digits, starting with a letter'),
    name: z.string().trim().min(2, 'Use at least 2 characters').max(120),
    description: z.string().max(5000).optional(),
    status: z.enum(PROJECT_STATUSES),
    teamId: z.string().optional(),
    startDate: z.string().optional(),
    dueDate: z.string().optional(),
  })
  .refine((v) => !v.startDate || !v.dueDate || v.dueDate >= v.startDate, { message: 'Due date must be on or after the start date', path: ['dueDate'] });
export type ProjectValues = z.infer<typeof projectSchema>;

/** Create / edit project dialog (reusable form; server re-validates everything). */
export function ProjectFormDialog({ open, onClose, project }: { open: boolean; onClose: () => void; project?: Project }) {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const teams = useQuery({ queryKey: ['teams', orgId, 'all'], queryFn: () => teamService.list(orgId, { pageSize: 100 }), enabled: open });
  const form = useForm<ProjectValues>({ resolver: zodResolver(projectSchema) });

  useEffect(() => {
    if (open)
      form.reset({
        key: project?.key ?? '',
        name: project?.name ?? '',
        description: project?.description ?? '',
        status: project?.status ?? 'PLANNING',
        teamId: project?.team?.id ?? '',
        startDate: project?.startDate?.slice(0, 10) ?? '',
        dueDate: project?.dueDate?.slice(0, 10) ?? '',
      });
  }, [open, project, form]);

  const save = useMutation({
    mutationFn: (v: ProjectValues) => {
      const body = { name: v.name, description: v.description || null, status: v.status, teamId: v.teamId || null, startDate: v.startDate || null, dueDate: v.dueDate || null };
      return project ? projectService.update(orgId, project.id, body) : projectService.create(orgId, { ...body, key: v.key });
    },
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ['projects', orgId] });
      toast.success(project ? 'Project updated' : `Project ${p.key} created`);
      onClose();
    },
    onError: (err) => {
      for (const [path, message] of Object.entries(fieldErrors(err))) form.setError(path as keyof ProjectValues, { message });
    },
  });

  const e = form.formState.errors;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={project ? 'Edit project' : 'New project'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="project-form" loading={save.isPending}>
            {project ? 'Save changes' : 'Create project'}
          </Button>
        </>
      }
    >
      <form id="project-form" noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))} className="space-y-4">
        <FormError message={save.isError && !Object.keys(fieldErrors(save.error)).length ? errorMessage(save.error) : null} />
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField label="Key" error={e.key?.message} hint="Prefix for task ids" required>
            <Input {...form.register('key')} disabled={Boolean(project)} className="uppercase" maxLength={10} />
          </FormField>
          <FormField label="Name" error={e.name?.message} required className="sm:col-span-2">
            <Input {...form.register('name')} />
          </FormField>
        </div>
        <FormField label="Description" error={e.description?.message}>
          <Textarea rows={3} {...form.register('description')} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Status" error={e.status?.message}>
            <Select {...form.register('status')}>
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Team" error={e.teamId?.message}>
            <Select {...form.register('teamId')}>
              <option value="">No team</option>
              {teams.data?.data.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Start date" error={e.startDate?.message}>
            <Input type="date" {...form.register('startDate')} />
          </FormField>
          <FormField label="Due date" error={e.dueDate?.message}>
            <Input type="date" {...form.register('dueDate')} />
          </FormField>
        </div>
      </form>
    </Dialog>
  );
}
