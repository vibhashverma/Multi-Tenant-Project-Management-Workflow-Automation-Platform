import { prisma } from '../../lib/prisma';
import { callAnalytics, type AnalyticsEndpoint } from '../../integrations/analyticsClient';
import { visibleProjectsWhere } from '../projects/project.access';

/** Upper bound on tasks sent in one synchronous request; larger orgs rely on the scheduled snapshot job. */
const MAX_TASKS = 20000;

export interface AnalyticsDataset {
  organizationId: string;
  asOf: string;
  projects: { id: string; key: string; name: string; status: string; startDate: string | null; dueDate: string | null }[];
  members: { userId: string; name: string }[];
  tasks: {
    id: string;
    projectId: string;
    status: string;
    priority: string;
    assigneeId: string | null;
    createdAt: string;
    startedAt: string | null;
    completedAt: string | null;
    dueDate: string | null;
    estimateHours: number | null;
  }[];
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Builds the analytics payload from PostgreSQL (the system of record). The
 * FastAPI service is stateless and receives only the minimum fields needed —
 * no titles, descriptions or e-mail addresses leave the core API.
 */
export async function buildDataset(
  scope: { tenant: Express.TenantContext; userId: string } | { organizationId: string },
  projectId?: string,
): Promise<AnalyticsDataset> {
  const organizationId = 'tenant' in scope ? scope.tenant.organizationId : scope.organizationId;
  const projectWhere = {
    ...('tenant' in scope ? visibleProjectsWhere(scope.tenant, scope.userId) : { organizationId }),
    archivedAt: null,
    ...(projectId ? { id: projectId } : {}),
  };
  const projects = await prisma.project.findMany({
    where: projectWhere,
    select: { id: true, key: true, name: true, status: true, startDate: true, dueDate: true },
  });
  const projectIds = projects.map((p) => p.id);
  const [tasks, members] = await Promise.all([
    prisma.task.findMany({
      where: { organizationId, projectId: { in: projectIds }, deletedAt: null },
      select: {
        id: true,
        projectId: true,
        status: true,
        priority: true,
        assigneeId: true,
        createdAt: true,
        startedAt: true,
        completedAt: true,
        dueDate: true,
        estimateHours: true,
      },
      take: MAX_TASKS,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.organizationMembership.findMany({
      where: { organizationId, status: 'ACTIVE' },
      select: { userId: true, user: { select: { name: true } } },
    }),
  ]);
  return {
    organizationId,
    asOf: new Date().toISOString(),
    projects: projects.map((p) => ({ ...p, startDate: day(p.startDate), dueDate: day(p.dueDate) })),
    members: members.map((m) => ({ userId: m.userId, name: m.user.name })),
    tasks: tasks.map((t) => ({
      ...t,
      createdAt: t.createdAt.toISOString(),
      startedAt: iso(t.startedAt),
      completedAt: iso(t.completedAt),
      dueDate: iso(t.dueDate),
      estimateHours: t.estimateHours === null ? null : Number(t.estimateHours),
    })),
  };
}

export const analyticsService = {
  async compute(endpoint: AnalyticsEndpoint, tenant: Express.TenantContext, userId: string, projectId: string | undefined, requestId: string) {
    const dataset = await buildDataset({ tenant, userId }, projectId);
    return callAnalytics(endpoint, dataset, requestId);
  },

  latestSnapshot(organizationId: string, kind = 'summary') {
    return prisma.analyticsSnapshot.findFirst({ where: { organizationId, kind }, orderBy: { computedAt: 'desc' } });
  },
};
