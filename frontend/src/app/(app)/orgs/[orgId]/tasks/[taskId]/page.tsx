'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, Trash2 } from 'lucide-react';
import { TASK_PRIORITIES, TASK_TRANSITIONS, type TaskPriority, type TaskStatus } from '@worksphere/shared';
import { projectService, taskService, type TaskInput } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { useRealtime } from '@/hooks/use-realtime';
import { useToast } from '@/providers/toast-provider';
import { errorMessage } from '@/lib/api';
import { formatDateTime, humanize, isoToLocalInput, localInputToIso } from '@/lib/utils';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardBody } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { PriorityBadge, TaskStatusBadge, Badge } from '@/components/ui/badge';
import { UserChip } from '@/components/ui/avatar';
import { ConfirmDialog } from '@/components/ui/dialog';
import { ErrorState, Spinner } from '@/components/feedback/states';
import { assignableMembers } from '@/features/tasks/task-form';
import { useUpdateTask, type ConflictInfo } from '@/features/tasks/use-update-task';
import { ConflictDialog } from '@/features/tasks/conflict-dialog';
import { Attachments, Comments, Subtasks, TaskHistory } from '@/features/tasks/task-sections';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] items-center gap-2 py-2 text-sm">
      <span className="text-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export default function TaskPage() {
  const { orgId, path } = useOrg();
  const { taskId } = useParams<{ taskId: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [conflict, setConflict] = useState<ConflictInfo | null>(null);
  // An edit draft remembers the version (and values) it started from. Saving sends THAT
  // version, so if someone else saved meanwhile the server answers 409 instead of us
  // silently overwriting their change with stale form contents.
  const [draft, setDraft] = useState<{ title: string; description: string; baseVersion: number; baseTitle: string; baseDescription: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const q = useQuery({ queryKey: ['task', orgId, taskId], queryFn: () => taskService.get(orgId, taskId) });
  const task = q.data;
  const project = useQuery({ queryKey: ['projects', orgId, 'detail', task?.projectId], queryFn: () => projectService.get(orgId, task!.projectId), enabled: Boolean(task) });
  useRealtime(orgId, task?.projectId);
  const update = useUpdateTask({
    onConflict: setConflict,
    onSaved: (t) =>
      setDraft((d) => {
        const unsaved = d && (d.title !== d.baseTitle || d.description !== d.baseDescription);
        const textSaved = d && d.title.trim() === t.title && d.description === (t.description ?? '');
        if (!d || !unsaved || textSaved) return fresh(t);
        // Our own sidebar change applied directly on top of the draft's base: keep the typed text.
        return t.version === d.baseVersion + 1 ? { ...d, baseVersion: t.version } : d;
      }),
  });

  // Keep the edit form in sync with the server copy unless the user has unsaved edits.
  const dirty = Boolean(draft && (draft.title !== draft.baseTitle || draft.description !== draft.baseDescription));
  const fresh = (t: { title: string; description: string | null; version: number }) => ({ title: t.title, description: t.description ?? '', baseVersion: t.version, baseTitle: t.title, baseDescription: t.description ?? '' });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- adopt the new server version only when there are no unsaved edits
    if (task && !dirty) setDraft(fresh(task));
  }, [task?.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const remove = useMutation({
    mutationFn: () => taskService.remove(orgId, taskId, task!.version),
    onSuccess: () => {
      toast.success(`Deleted ${task!.key}`);
      void qc.invalidateQueries({ queryKey: ['tasks', orgId] });
      router.replace(path(`/projects/${task!.projectId}/board`));
    },
    onError: (e) => toast.error('Could not delete', errorMessage(e)),
  });

  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!task) return null;
  const canEdit = Boolean(task.viewer?.canEdit);
  const canAssign = Boolean(task.viewer?.canAssign);
  const change = (changes: TaskInput) => update.mutate({ task, changes });
  const people = project.data ? assignableMembers(project.data) : [];

  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Projects', href: path('/projects') },
          { label: task.project.key, href: path(`/projects/${task.projectId}/board`) },
          { label: task.key },
        ]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-base text-muted">{task.key}</span> {task.title}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <TaskStatusBadge status={task.status} /> <PriorityBadge priority={task.priority} />
            {task.isOverdue && <Badge tone="danger">Overdue</Badge>}
            <span className="text-xs">
              Version {task.version} · updated {formatDateTime(task.updatedAt)}
            </span>
          </span>
        }
        actions={
          task.viewer?.canDelete && (
            <Button variant="secondary" onClick={() => setDeleting(true)}>
              <Trash2 className="size-4 text-danger" /> Delete
            </Button>
          )
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardBody className="space-y-3">
              {draft && canEdit ? (
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const changes: TaskInput = {};
                    if (draft.title.trim() !== draft.baseTitle) changes.title = draft.title.trim();
                    if (draft.description !== draft.baseDescription) changes.description = draft.description || null;
                    if (Object.keys(changes).length) update.mutate({ task: { id: task.id, version: draft.baseVersion }, changes });
                  }}
                >
                  <label className="block text-sm font-medium" htmlFor="task-title">
                    Title
                  </label>
                  <Input id="task-title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} minLength={2} maxLength={200} required />
                  <label className="block text-sm font-medium" htmlFor="task-description">
                    Description
                  </label>
                  <Textarea id="task-description" rows={6} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="Add details…" />
                  <div className="flex items-center justify-end gap-2">
                    {dirty && (
                      <span className="text-xs text-warning" role="status">
                        Unsaved changes (editing v{draft.baseVersion}){task.version > draft.baseVersion && ` — v${task.version} was saved by someone else meanwhile`}
                      </span>
                    )}
                    <Button type="submit" disabled={!dirty || draft.title.trim().length < 2} loading={update.isPending}>
                      <Save className="size-4" /> Save
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="text-sm whitespace-pre-wrap text-muted">{task.description || 'No description.'}</p>
              )}
            </CardBody>
          </Card>
          <Subtasks taskId={task.id} canEdit={canEdit} />
          <Comments taskId={task.id} canComment={Boolean(project.data?.viewer.canContribute)} />
          <TaskHistory taskId={task.id} />
        </div>

        <aside className="space-y-6">
          <Card>
            <CardBody className="divide-y divide-border py-2">
              <Field label="Status">
                {canEdit ? (
                  <Select aria-label="Status" value={task.status} onChange={(e) => change({ status: e.target.value as TaskStatus })} disabled={update.isPending}>
                    {[task.status, ...TASK_TRANSITIONS[task.status]].map((s) => (
                      <option key={s} value={s}>
                        {humanize(s)}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <TaskStatusBadge status={task.status} />
                )}
              </Field>
              <Field label="Priority">
                {canEdit ? (
                  <Select aria-label="Priority" value={task.priority} onChange={(e) => change({ priority: e.target.value as TaskPriority })} disabled={update.isPending}>
                    {TASK_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {humanize(p)}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <PriorityBadge priority={task.priority} />
                )}
              </Field>
              <Field label="Assignee">
                {canAssign ? (
                  <Select aria-label="Assignee" value={task.assignee?.id ?? ''} onChange={(e) => change({ assigneeId: e.target.value || null })} disabled={update.isPending}>
                    <option value="">Unassigned</option>
                    {people.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <UserChip user={task.assignee} />
                )}
              </Field>
              <Field label="Milestone">
                {canAssign && project.data ? (
                  <Select aria-label="Milestone" value={task.milestone?.id ?? ''} onChange={(e) => change({ milestoneId: e.target.value || null })}>
                    <option value="">None</option>
                    {project.data.milestones.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <span>{task.milestone?.name ?? '—'}</span>
                )}
              </Field>
              <Field label="Due">
                {canEdit ? (
                  <Input type="datetime-local" aria-label="Due date" defaultValue={isoToLocalInput(task.dueDate)} key={task.version} onBlur={(e) => {
                    const iso = localInputToIso(e.target.value);
                    if (iso !== task.dueDate) change({ dueDate: iso });
                  }} />
                ) : (
                  <span>{formatDateTime(task.dueDate)}</span>
                )}
              </Field>
              <Field label="Estimate">
                <span>{task.estimateHours != null ? `${task.estimateHours} h` : '—'}</span>
              </Field>
              <Field label="Reporter">
                <UserChip user={task.reporter} />
              </Field>
              <Field label="Started">
                <span className="text-xs">{formatDateTime(task.startedAt)}</span>
              </Field>
              <Field label="Completed">
                <span className="text-xs">{formatDateTime(task.completedAt)}</span>
              </Field>
            </CardBody>
          </Card>
          <Attachments taskId={task.id} canUpload={Boolean(project.data?.viewer.canContribute)} />
        </aside>
      </div>

      <ConflictDialog
        conflict={conflict}
        reapplying={update.isPending}
        onDiscard={() => {
          setConflict(null);
          if (conflict) setDraft(fresh(conflict.current));
        }}
        onReapply={() => {
          if (!conflict) return;
          const { current, attempted } = conflict;
          setConflict(null);
          update.mutate({ task: current, changes: attempted });
        }}
      />
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={() => remove.mutate()}
        loading={remove.isPending}
        destructive
        title={`Delete ${task.key}?`}
        description="The task is removed from boards and lists. Its history is retained for audit."
        confirmLabel="Delete task"
      />
    </>
  );
}
