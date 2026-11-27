'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { FolderKanban, Plus } from 'lucide-react';
import { PROJECT_STATUSES } from '@worksphere/shared';
import { projectService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { formatDate, humanize } from '@/lib/utils';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, ProgressBar } from '@/components/ui/card';
import { Select, Checkbox } from '@/components/ui/input';
import { ProjectStatusBadge } from '@/components/ui/badge';
import { Pagination, SearchInput, SortableTh, Table, Td, Th, THead, Tr } from '@/components/data/table';
import { EmptyState, QueryState } from '@/components/feedback/states';
import { ProjectFormDialog } from '@/features/projects/project-form';

export default function ProjectsPage() {
  const { orgId, path, can } = useOrg();
  const params = useSearchParams();
  const router = useRouter();
  const [creating, setCreating] = useState(params.get('new') === '1');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [archived, setArchived] = useState(false);
  const [sort, setSort] = useState('-createdAt');
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['projects', orgId, { search, status, archived, sort, page }],
    queryFn: () => projectService.list(orgId, { search, status, includeArchived: archived, sort, page, pageSize: 20 }),
    placeholderData: (prev) => prev,
  });

  return (
    <>
      <PageHeader
        title="Projects"
        description="Projects you can access in this organization."
        actions={
          can('projects:create') && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> New project
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <SearchInput value={search} onChange={(v) => (setSearch(v), setPage(1))} placeholder="Search by name or key" label="Search projects" />
          <Select aria-label="Filter by status" value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))} className="w-auto">
            <option value="">All statuses</option>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
          <Checkbox label="Include archived" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
        </div>
        <QueryState
          query={q}
          isEmpty={(r) => r.data.length === 0}
          empty={
            <EmptyState
              icon={<FolderKanban className="size-5" />}
              title={search || status ? 'No matching projects' : 'No projects yet'}
              description={can('projects:create') ? 'Create a project to start planning work.' : 'You will see projects here once you are added to one.'}
              action={can('projects:create') && <Button onClick={() => setCreating(true)}>New project</Button>}
            />
          }
        >
          {(r) => (
            <>
              <Table>
                <THead>
                  <tr>
                    <SortableTh field="name" sort={sort} onSort={setSort}>
                      Project
                    </SortableTh>
                    <SortableTh field="status" sort={sort} onSort={setSort}>
                      Status
                    </SortableTh>
                    <Th className="w-48">Progress</Th>
                    <Th>Team</Th>
                    <SortableTh field="dueDate" sort={sort} onSort={setSort}>
                      Due
                    </SortableTh>
                  </tr>
                </THead>
                <tbody>
                  {r.data.map((p) => (
                    <Tr key={p.id} className="cursor-pointer" onClick={() => router.push(path(`/projects/${p.id}`))}>
                      <Td>
                        <Link href={path(`/projects/${p.id}`)} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                          <span className="mr-2 font-mono text-xs text-muted">{p.key}</span>
                          {p.name}
                        </Link>
                        {p.overdueTasks > 0 && <span className="ml-2 text-xs text-danger">{p.overdueTasks} overdue</span>}
                      </Td>
                      <Td>
                        <ProjectStatusBadge status={p.status} />
                      </Td>
                      <Td>
                        <ProgressBar value={p.progress.percent} label={`${p.name} progress`} />
                        <span className="text-xs text-muted">
                          {p.progress.done}/{p.progress.total} tasks
                        </span>
                      </Td>
                      <Td className="text-muted">{p.team?.name ?? '—'}</Td>
                      <Td className="text-muted">{formatDate(p.dueDate)}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
              <Pagination meta={r.meta} onPage={setPage} />
            </>
          )}
        </QueryState>
      </Card>
      <ProjectFormDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}
