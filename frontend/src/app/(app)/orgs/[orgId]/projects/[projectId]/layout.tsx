'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Pencil } from 'lucide-react';
import { useOrg } from '@/hooks/use-org';
import { useRealtime } from '@/hooks/use-realtime';
import { useProject } from '@/features/projects/use-project';
import { ProjectFormDialog } from '@/features/projects/project-form';
import { PageHeader } from '@/components/layout/page-header';
import { ProjectStatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ErrorState, Spinner } from '@/components/feedback/states';
import { cn } from '@/lib/utils';

const TABS = [
  { label: 'Overview', href: '' },
  { label: 'Board', href: '/board' },
  { label: 'List', href: '/list' },
  { label: 'Milestones', href: '/milestones' },
  { label: 'Members', href: '/members' },
  { label: 'Activity', href: '/activity' },
];

/** Project area: header + tab navigation; subscribes to live project updates. */
export default function ProjectLayout({ children }: { children: ReactNode }) {
  const { path } = useOrg();
  const { orgId, projectId, query, project } = useProject();
  const pathname = usePathname();
  const [editing, setEditing] = useState(false);
  useRealtime(orgId, projectId);

  if (query.isPending) return <Spinner />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const base = path(`/projects/${projectId}`);

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Projects', href: path('/projects') }, { label: project!.key }]}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {project!.name} <ProjectStatusBadge status={project!.status} />
          </span>
        }
        description={project!.description ?? undefined}
        actions={
          project!.viewer.canManage && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              <Pencil className="size-4" /> Edit
            </Button>
          )
        }
      />
      <nav aria-label="Project sections" className="mb-6 overflow-x-auto border-b border-border">
        <ul className="flex gap-1">
          {TABS.map((t) => {
            const href = base + t.href;
            const active = t.href === '' ? pathname === base : pathname.startsWith(href);
            return (
              <li key={t.label}>
                <Link
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn('-mb-px block border-b-2 px-3 py-2 text-sm whitespace-nowrap', active ? 'border-accent font-medium text-accent' : 'border-transparent text-muted hover:text-foreground')}
                >
                  {t.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {children}
      <ProjectFormDialog open={editing} onClose={() => setEditing(false)} project={project} />
    </>
  );
}
