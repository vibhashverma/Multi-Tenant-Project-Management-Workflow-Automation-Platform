'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ListTodo } from 'lucide-react';
import { TASK_PRIORITIES, TASK_STATUSES } from '@worksphere/shared';
import { taskService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { formatDate, humanize } from '@/lib/utils';
import { Card } from '@/components/ui/card';
import { Select, Checkbox } from '@/components/ui/input';
import { PriorityBadge, TaskStatusBadge } from '@/components/ui/badge';
import { UserChip } from '@/components/ui/avatar';
import { Pagination, SearchInput, SortableTh, Table, Td, Th, THead, Tr } from '@/components/data/table';
import { EmptyState, QueryState } from '@/components/feedback/states';

/**
 * Filterable, sortable, paginated task list. With `projectId` it lists one
 * project; without, it searches all projects visible to the caller.
 */
export function TaskTable({ projectId, mine, emptyAction }: { projectId?: string; mine?: boolean; emptyAction?: React.ReactNode }) {
  const { orgId, path } = useOrg();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [overdue, setOverdue] = useState(false);
  const [sort, setSort] = useState('-updatedAt');
  const [page, setPage] = useState(1);
  const query = { search, status, priority, overdue: overdue || undefined, sort, page, pageSize: 25, assigneeId: mine ? 'me' : undefined };
  const q = useQuery({
    queryKey: ['tasks', orgId, projectId ?? 'all', query],
    queryFn: () => (projectId ? taskService.listForProject(orgId, projectId, query) : taskService.list(orgId, query)),
    placeholderData: (prev) => prev,
  });
  const reset = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(1);
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
        <SearchInput value={search} onChange={reset(setSearch)} placeholder="Search title or key (WEB-12)" label="Search tasks" />
        <Select aria-label="Filter by status" value={status} onChange={(e) => reset(setStatus)(e.target.value)} className="w-auto">
          <option value="">All statuses</option>
          {TASK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </Select>
        <Select aria-label="Filter by priority" value={priority} onChange={(e) => reset(setPriority)(e.target.value)} className="w-auto">
          <option value="">All priorities</option>
          {TASK_PRIORITIES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </Select>
        <Checkbox label="Overdue only" checked={overdue} onChange={(e) => reset(setOverdue)(e.target.checked)} />
      </div>
      <QueryState
        query={q}
        isEmpty={(r) => r.data.length === 0}
        empty={<EmptyState icon={<ListTodo className="size-5" />} title="No tasks found" description="Try different filters or create a task." action={emptyAction} />}
      >
        {(r) => (
          <>
            <Table>
              <THead>
                <tr>
                  <SortableTh field="number" sort={sort} onSort={setSort}>
                    Task
                  </SortableTh>
                  <Th>Status</Th>
                  <SortableTh field="priority" sort={sort} onSort={setSort}>
                    Priority
                  </SortableTh>
                  <Th>Assignee</Th>
                  <SortableTh field="dueDate" sort={sort} onSort={setSort}>
                    Due
                  </SortableTh>
                  <SortableTh field="updatedAt" sort={sort} onSort={setSort}>
                    Updated
                  </SortableTh>
                </tr>
              </THead>
              <tbody>
                {r.data.map((t) => (
                  <Tr key={t.id}>
                    <Td className="max-w-md">
                      <Link href={path(`/tasks/${t.id}`)} className="font-medium hover:underline">
                        <span className="mr-2 font-mono text-xs text-muted">{t.key}</span>
                        {t.title}
                      </Link>
                      {!projectId && <span className="block text-xs text-muted">{t.project.name}</span>}
                    </Td>
                    <Td>
                      <TaskStatusBadge status={t.status} />
                    </Td>
                    <Td>
                      <PriorityBadge priority={t.priority} />
                    </Td>
                    <Td>
                      <UserChip user={t.assignee} />
                    </Td>
                    <Td className={t.isOverdue ? 'font-medium text-danger' : 'text-muted'}>{formatDate(t.dueDate)}</Td>
                    <Td className="text-muted">{formatDate(t.updatedAt)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination meta={r.meta} onPage={setPage} />
          </>
        )}
      </QueryState>
    </Card>
  );
}
