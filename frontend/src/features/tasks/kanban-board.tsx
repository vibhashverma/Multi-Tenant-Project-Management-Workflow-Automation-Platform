'use client';

import Link from 'next/link';
import { useState, type DragEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MessageSquare, Paperclip, Plus } from 'lucide-react';
import { TASK_STATUSES, TASK_TRANSITIONS, type TaskStatus } from '@worksphere/shared';
import { taskService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { cn, formatDate, humanize } from '@/lib/utils';
import { PriorityBadge } from '@/components/ui/badge';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { QueryState } from '@/components/feedback/states';
import type { ProjectDetail, Task } from '@/types/api';
import { CreateTaskDialog } from './task-form';
import { useUpdateTask } from './use-update-task';

const COLUMNS: TaskStatus[] = TASK_STATUSES.filter((s) => s !== 'CANCELLED');

/**
 * Kanban board. Moving a card sends the card's version; the server rejects
 * illegal transitions (422) and stale versions (409). Every card also has a
 * keyboard-accessible "Move to" select, so drag-and-drop is never required.
 */
export function KanbanBoard({ project }: { project: ProjectDetail }) {
  const { orgId, path } = useOrg();
  const [creatingIn, setCreatingIn] = useState<TaskStatus | null>(null);
  const [dragOver, setDragOver] = useState<TaskStatus | null>(null);
  const q = useQuery({
    queryKey: ['tasks', orgId, 'board', project.id],
    queryFn: () => taskService.listForProject(orgId, project.id, { pageSize: 100, sort: 'position', status: COLUMNS.join(',') }),
  });
  const update = useUpdateTask();
  const canContribute = project.viewer.canContribute;

  const move = (task: Task, to: TaskStatus) => {
    if (task.status === to) return;
    update.mutate({ task, changes: { status: to } });
  };
  const onDrop = (e: DragEvent, to: TaskStatus) => {
    e.preventDefault();
    setDragOver(null);
    const id = e.dataTransfer.getData('text/task-id');
    const task = q.data?.data.find((t) => t.id === id);
    if (task) move(task, to);
  };

  return (
    <QueryState query={q}>
      {(r) => (
        <div className="flex gap-4 overflow-x-auto pb-4" role="list" aria-label="Board columns">
          {COLUMNS.map((status) => {
            const tasks = r.data.filter((t) => t.status === status);
            return (
              <section
                key={status}
                role="listitem"
                aria-label={`${humanize(status)} column, ${tasks.length} tasks`}
                onDragOver={(e) => {
                  if (!canContribute) return;
                  e.preventDefault();
                  setDragOver(status);
                }}
                onDragLeave={() => setDragOver(null)}
                onDrop={(e) => onDrop(e, status)}
                className={cn('flex w-72 shrink-0 flex-col rounded-xl border border-border bg-surface-2/50', dragOver === status && 'ring-2 ring-accent/50')}
              >
                <header className="flex items-center justify-between px-3 py-2.5">
                  <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">
                    {humanize(status)} <span className="ml-1 font-normal">{tasks.length}</span>
                  </h3>
                  {canContribute && (
                    <Button variant="ghost" size="icon-sm" onClick={() => setCreatingIn(status)} aria-label={`Add task to ${humanize(status)}`}>
                      <Plus className="size-4" />
                    </Button>
                  )}
                </header>
                <ul className="flex min-h-24 flex-1 flex-col gap-2 px-2 pb-2">
                  {tasks.map((t) => (
                    <li
                      key={t.id}
                      draggable={canContribute}
                      onDragStart={(e) => e.dataTransfer.setData('text/task-id', t.id)}
                      className="rounded-lg border border-border bg-surface p-3 shadow-sm"
                      data-testid="board-card"
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-muted">{t.key}</span>
                        <PriorityBadge priority={t.priority} />
                      </div>
                      <Link href={path(`/tasks/${t.id}`)} className="block text-sm leading-snug font-medium hover:underline">
                        {t.title}
                      </Link>
                      <div className="mt-2.5 flex items-center gap-2 text-xs text-muted">
                        {t.assignee ? <Avatar name={t.assignee.name} id={t.assignee.id} size="xs" /> : <span className="italic">Unassigned</span>}
                        {t.dueDate && <span className={cn(t.isOverdue && 'font-medium text-danger')}>{formatDate(t.dueDate)}</span>}
                        <span className="ml-auto flex items-center gap-2">
                          {t._count.comments > 0 && (
                            <span className="flex items-center gap-0.5" aria-label={`${t._count.comments} comments`}>
                              <MessageSquare className="size-3" aria-hidden /> {t._count.comments}
                            </span>
                          )}
                          {t._count.attachments > 0 && (
                            <span className="flex items-center gap-0.5" aria-label={`${t._count.attachments} attachments`}>
                              <Paperclip className="size-3" aria-hidden /> {t._count.attachments}
                            </span>
                          )}
                        </span>
                      </div>
                      {canContribute && (
                        <label className="mt-2 block">
                          <span className="sr-only">Move {t.key} to</span>
                          <select
                            className="w-full rounded border border-border bg-surface px-1.5 py-1 text-xs text-muted"
                            value=""
                            onChange={(e) => e.target.value && move(t, e.target.value as TaskStatus)}
                            disabled={update.isPending}
                          >
                            <option value="">Move to…</option>
                            {TASK_TRANSITIONS[t.status].map((s) => (
                              <option key={s} value={s}>
                                {humanize(s)}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {creatingIn && <CreateTaskDialog open onClose={() => setCreatingIn(null)} project={project} status={creatingIn} />}
        </div>
      )}
    </QueryState>
  );
}
