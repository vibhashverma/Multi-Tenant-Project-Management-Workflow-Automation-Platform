'use client';

import Link from 'next/link';
import { Plus } from 'lucide-react';
import type { OrgRole } from '@worksphere/shared';
import { useAuth } from '@/providers/auth-provider';
import { useOrg } from '@/hooks/use-org';
import { buttonClasses } from '@/components/ui/button';
import { PageHeader } from '@/components/layout/page-header';
import { ActivityPanel, AuditPanel, HealthPanel, MyTasksPanel, OrgStats, OverduePanel, ProjectsPanel } from '@/features/dashboard/widgets';

const SUBTITLE: Record<OrgRole, string> = {
  OWNER: 'Organization overview — people, delivery health and recent changes.',
  PROJECT_MANAGER: 'Your projects, risks and the work that needs attention.',
  MEMBER: 'Your assigned work and what changed recently.',
  AUDITOR: 'Read-only overview with the latest audit events.',
};

/** Role-specific dashboard: same route, different composition per role. */
export default function DashboardPage() {
  const { user } = useAuth();
  const { role, organization, path, can } = useOrg();
  if (!role) return null;
  const first = user?.name.split(' ')[0];

  return (
    <>
      <PageHeader
        title={`Welcome back, ${first}`}
        description={`${organization?.name} · ${SUBTITLE[role]}`}
        actions={
          can('projects:create') && (
            <Link href={path('/projects?new=1')} className={buttonClasses('primary')}>
              <Plus className="size-4" /> New project
            </Link>
          )
        }
      />
      {role === 'OWNER' && (
        <div className="space-y-6" data-testid="dashboard-owner">
          <OrgStats />
          <div className="grid gap-6 lg:grid-cols-2">
            <HealthPanel />
            <OverduePanel />
            <ProjectsPanel />
            <ActivityPanel />
          </div>
        </div>
      )}
      {role === 'PROJECT_MANAGER' && (
        <div className="grid gap-6 lg:grid-cols-2" data-testid="dashboard-manager">
          <ProjectsPanel title="My projects" />
          <HealthPanel />
          <OverduePanel />
          <MyTasksPanel />
        </div>
      )}
      {role === 'MEMBER' && (
        <div className="grid gap-6 lg:grid-cols-2" data-testid="dashboard-member">
          <div className="lg:col-span-2">
            <MyTasksPanel />
          </div>
          <ProjectsPanel title="My projects" />
          <ActivityPanel />
        </div>
      )}
      {role === 'AUDITOR' && (
        <div className="space-y-6" data-testid="dashboard-auditor">
          <OrgStats />
          <div className="grid gap-6 lg:grid-cols-2">
            <AuditPanel />
            <ActivityPanel />
          </div>
        </div>
      )}
    </>
  );
}
