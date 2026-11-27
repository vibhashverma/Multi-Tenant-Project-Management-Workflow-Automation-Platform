'use client';

import { AlertTriangle } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { formatDateTime, humanize } from '@/lib/utils';
import type { ConflictInfo } from './use-update-task';

const LABELS: Record<string, string> = { assigneeId: 'Assignee', milestoneId: 'Milestone', dueDate: 'Due date', estimateHours: 'Estimate' };

function show(field: string, value: unknown, c: ConflictInfo['current']) {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'assigneeId') return c.assignee?.id === value ? c.assignee.name : 'another person';
  if (field === 'milestoneId') return typeof value === 'string' && value.length === 36 ? 'selected milestone' : String(value);
  if (field === 'dueDate') return formatDateTime(String(value));
  if (field === 'description') return String(value).slice(0, 80) + (String(value).length > 80 ? '…' : '');
  if (typeof value === 'string' && /^[A-Z_]+$/.test(value)) return humanize(value);
  return String(value);
}

function currentValue(field: string, c: ConflictInfo['current']) {
  if (field === 'assigneeId') return c.assignee?.id ?? null;
  if (field === 'milestoneId') return c.milestone?.name ?? null;
  return (c as unknown as Record<string, unknown>)[field];
}

/**
 * Shown when the server rejects a stale update (HTTP 409). The user sees their
 * attempted change next to the current server values and decides explicitly:
 * discard it, or re-apply it on top of the latest version.
 */
export function ConflictDialog({ conflict, onDiscard, onReapply, reapplying }: { conflict: ConflictInfo | null; onDiscard: () => void; onReapply: () => void; reapplying?: boolean }) {
  if (!conflict) return null;
  const fields = Object.keys(conflict.attempted);
  return (
    <Dialog
      open
      onClose={onDiscard}
      title="This task was changed by someone else"
      description={`You edited version ${conflict.attemptedVersion}, but it is now at version ${conflict.currentVersion}. Your change was NOT saved and nothing was overwritten.`}
      footer={
        <>
          <Button variant="secondary" onClick={onDiscard}>
            Keep the latest version
          </Button>
          <Button onClick={onReapply} loading={reapplying}>
            Re-apply my change
          </Button>
        </>
      }
    >
      <div className="mb-3 flex items-start gap-2 rounded-md bg-warning-soft p-3 text-sm text-warning" role="alert">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        Review the current values before re-applying — re-applying replaces them for the fields you changed.
      </div>
      <table className="w-full text-sm">
        <thead className="text-xs text-muted uppercase">
          <tr>
            <th scope="col" className="py-1 text-left font-medium">
              Field
            </th>
            <th scope="col" className="py-1 text-left font-medium">
              Your change
            </th>
            <th scope="col" className="py-1 text-left font-medium">
              Current (v{conflict.currentVersion})
            </th>
          </tr>
        </thead>
        <tbody>
          {fields.map((f) => (
            <tr key={f} className="border-t border-border">
              <td className="py-2 font-medium">{LABELS[f] ?? humanize(f)}</td>
              <td className="py-2">{show(f, (conflict.attempted as Record<string, unknown>)[f], conflict.current)}</td>
              <td className="py-2">{show(f, currentValue(f, conflict.current), conflict.current)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
}
