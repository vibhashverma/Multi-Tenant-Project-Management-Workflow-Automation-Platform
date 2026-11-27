import { prisma } from '../../lib/prisma';
import { logger } from '../../lib/logger';
import { callAnalytics, type AnalyticsEndpoint } from '../../integrations/analyticsClient';
import { buildDataset } from '../../modules/analytics/analytics.service';

const KINDS: AnalyticsEndpoint[] = ['project-health', 'workload', 'delivery', 'overdue', 'cycle-time', 'productivity'];

/** Compute and store an analytics snapshot for one organization (scheduled hourly, or on demand). */
export async function computeSnapshot(organizationId: string) {
  const dataset = await buildDataset({ organizationId });
  const results = await Promise.all(KINDS.map(async (k) => [k, await callAnalytics(k, dataset)] as const));
  const snapshot = await prisma.analyticsSnapshot.create({
    data: { organizationId, kind: 'summary', data: Object.fromEntries(results) as object },
    select: { id: true, computedAt: true },
  });
  // Retain the last 48 snapshots per organization.
  const stale = await prisma.analyticsSnapshot.findMany({ where: { organizationId, kind: 'summary' }, orderBy: { computedAt: 'desc' }, skip: 48, select: { id: true } });
  if (stale.length) await prisma.analyticsSnapshot.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } });
  return { snapshotId: snapshot.id, tasks: dataset.tasks.length };
}

export async function computeAllSnapshots() {
  const orgs = await prisma.organization.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
  let ok = 0;
  for (const o of orgs) {
    try {
      await computeSnapshot(o.id);
      ok++;
    } catch (err) {
      logger.warn({ organizationId: o.id, err: (err as Error).message }, 'analytics snapshot failed for organization');
    }
  }
  if (ok < orgs.length) throw new Error(`analytics snapshots failed for ${orgs.length - ok} of ${orgs.length} organizations`);
  return { organizations: orgs.length };
}
