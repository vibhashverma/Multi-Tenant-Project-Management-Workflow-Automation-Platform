'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/lib/api';
import { taskService, type TaskInput } from '@/services';
import { useToast } from '@/providers/toast-provider';
import { useOrg } from '@/hooks/use-org';
import type { Task } from '@/types/api';

export interface ConflictInfo {
  attemptedVersion: number;
  currentVersion: number;
  current: Task;
  attempted: TaskInput;
}

/**
 * Task update with optimistic-concurrency awareness. The submitted version is
 * the one the user saw. On 409 the caller receives the server's current task
 * and the attempted change so the UI can show what happened — the client
 * never retries blindly over someone else's change.
 */
export function useUpdateTask(opts: { onConflict?: (c: ConflictInfo) => void; onSaved?: (t: Task) => void } = {}) {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ task, changes }: { task: Pick<Task, 'id' | 'version'>; changes: TaskInput }) => taskService.update(orgId, task.id, { ...changes, version: task.version }),
    onSuccess: (t) => {
      opts.onSaved?.(t);
      qc.setQueryData(['task', orgId, t.id], (old: Task | undefined) => (old ? { ...old, ...t } : t));
      void qc.invalidateQueries({ queryKey: ['tasks', orgId] });
      void qc.invalidateQueries({ queryKey: ['projects', orgId] });
      void qc.invalidateQueries({ queryKey: ['task', orgId, t.id, 'activity'] });
    },
    onError: (err, vars) => {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        const d = err.details as Omit<ConflictInfo, 'attempted'>;
        qc.setQueryData(['task', orgId, vars.task.id], d.current);
        void qc.invalidateQueries({ queryKey: ['tasks', orgId] });
        void qc.invalidateQueries({ queryKey: ['task', orgId, vars.task.id, 'activity'] });
        if (opts.onConflict) opts.onConflict({ ...d, attempted: vars.changes });
        else toast.error('This task was changed by someone else', `Your change was not applied. The latest version (v${d.currentVersion}) is now shown — please re-apply it.`);
        return;
      }
      toast.error('Could not update task', err instanceof ApiError ? err.message : undefined);
    },
  });
}
