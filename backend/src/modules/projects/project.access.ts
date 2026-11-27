import type { ProjectRole } from '@prisma/client';
import { ORG_WIDE_PROJECT_VISIBILITY } from '@worksphere/shared';
import { prisma, type Tx } from '../../lib/prisma';
import { forbidden, notFound } from '../../lib/errors';

/**
 * Resource-level authorization for projects (applies on top of role RBAC).
 *
 *  | Level      | Who                                                              |
 *  |------------|------------------------------------------------------------------|
 *  | read       | OWNER / AUDITOR (org-wide), or any project member                |
 *  | contribute | OWNER, or project MANAGER/CONTRIBUTOR who is not an AUDITOR      |
 *  | manage     | OWNER, or org PROJECT_MANAGER holding project role MANAGER       |
 *
 * A project the caller cannot read is reported as 404, never 403, so project
 * ids cannot be probed. Every lookup is filtered by organization_id.
 */
export type AccessLevel = 'read' | 'contribute' | 'manage';

export interface ProjectAccess {
  project: { id: string; organizationId: string; key: string; name: string; status: string; archivedAt: Date | null };
  projectRole: ProjectRole | null;
  canContribute: boolean;
  canManage: boolean;
}

export async function getProjectAccess(
  tenant: Express.TenantContext,
  userId: string,
  projectId: string,
  level: AccessLevel,
  db: Tx | typeof prisma = prisma,
): Promise<ProjectAccess> {
  const project = await db.project.findFirst({
    where: { id: projectId, organizationId: tenant.organizationId },
    select: {
      id: true,
      organizationId: true,
      key: true,
      name: true,
      status: true,
      archivedAt: true,
      members: { where: { userId }, select: { role: true } },
    },
  });
  if (!project) throw notFound('Project');
  const projectRole = project.members[0]?.role ?? null;
  const orgWide = ORG_WIDE_PROJECT_VISIBILITY.includes(tenant.role);
  if (!orgWide && !projectRole) throw notFound('Project');

  const isOwner = tenant.role === 'OWNER';
  const canManage = isOwner || (tenant.role === 'PROJECT_MANAGER' && projectRole === 'MANAGER');
  const canContribute =
    tenant.role !== 'AUDITOR' && (isOwner || projectRole === 'MANAGER' || projectRole === 'CONTRIBUTOR');

  if (level === 'manage' && !canManage) throw forbidden('Only the project manager or an owner can do this');
  if (level === 'contribute' && !canContribute) throw forbidden('You have read-only access to this project');

  const { members: _m, ...rest } = project;
  return { project: rest, projectRole, canContribute, canManage };
}

/** Prisma filter selecting the projects visible to the caller (used by list endpoints, avoids N+1 checks). */
export function visibleProjectsWhere(tenant: Express.TenantContext, userId: string) {
  return ORG_WIDE_PROJECT_VISIBILITY.includes(tenant.role)
    ? { organizationId: tenant.organizationId }
    : { organizationId: tenant.organizationId, members: { some: { userId } } };
}
