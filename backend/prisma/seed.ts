/**
 * Demo seed (synthetic data only). Idempotent: does nothing if the demo
 * organization already exists. Refuses to run in production.
 *
 *   npm run db:seed
 *
 * Every demo account uses the password below — documented, demo-only.
 */
import { PrismaClient, type TaskPriority, type TaskStatus } from '@prisma/client';
import { hash } from '@node-rs/argon2';

const prisma = new PrismaClient();
export const DEMO_PASSWORD = 'WorkSphere!2026';

const day = 86400_000;
const at = (offsetDays: number, hour = 10) => {
  const d = new Date(Date.now() + offsetDays * day);
  d.setUTCHours(hour, 0, 0, 0);
  return d;
};

async function main() {
  // ALLOW_DEMO_SEED=true is set only on the public demo deployment (render.yaml).
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Refusing to seed demo data in production');
  }
  if (await prisma.organization.findUnique({ where: { slug: 'acme' } })) {
    console.log('Seed data already present — nothing to do.');
    return;
  }
  const passwordHash = await hash(DEMO_PASSWORD, { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const user = (email: string, name: string, platformRole: 'USER' | 'PLATFORM_ADMIN' = 'USER') =>
    prisma.user.create({ data: { email, name, passwordHash, platformRole, lastLoginAt: new Date() } });

  const admin = await user('admin@worksphere.test', 'Ada Admin', 'PLATFORM_ADMIN');
  const owner = await user('owner@acme.test', 'Olivia Owner');
  const pm = await user('pm@acme.test', 'Priya Patel');
  const dev = await user('dev@acme.test', 'Dev Kumar');
  const dev2 = await user('sam@acme.test', 'Sam Rivera');
  const auditor = await user('auditor@acme.test', 'Audrey Auditor');
  const globexOwner = await user('owner@globex.test', 'Gary Globex');

  const acme = await prisma.organization.create({
    data: { name: 'Acme Corp', slug: 'acme', settings: { timezone: 'UTC', defaultTaskPriority: 'MEDIUM', description: 'Demo tenant A', weekStartsOn: 'MONDAY' } },
  });
  const globex = await prisma.organization.create({
    data: { name: 'Globex Ltd', slug: 'globex', settings: { timezone: 'UTC', defaultTaskPriority: 'MEDIUM', description: 'Demo tenant B (isolation checks)', weekStartsOn: 'MONDAY' } },
  });
  const m = (organizationId: string, userId: string, role: 'OWNER' | 'PROJECT_MANAGER' | 'MEMBER' | 'AUDITOR') =>
    prisma.organizationMembership.create({ data: { organizationId, userId, role } });
  await m(acme.id, owner.id, 'OWNER');
  await m(acme.id, pm.id, 'PROJECT_MANAGER');
  await m(acme.id, dev.id, 'MEMBER');
  await m(acme.id, dev2.id, 'MEMBER');
  await m(acme.id, auditor.id, 'AUDITOR');
  await m(globex.id, globexOwner.id, 'OWNER');

  const team = await prisma.team.create({ data: { organizationId: acme.id, name: 'Web Platform', description: 'Customer-facing web apps' } });
  for (const u of [pm, dev, dev2]) await prisma.teamMember.create({ data: { organizationId: acme.id, teamId: team.id, userId: u.id } });

  const web = await prisma.project.create({
    data: { organizationId: acme.id, key: 'WEB', name: 'Website relaunch', description: 'New marketing site and customer portal.', status: 'ACTIVE', teamId: team.id, startDate: at(-30), dueDate: at(45), createdById: pm.id },
  });
  const ops = await prisma.project.create({
    data: { organizationId: acme.id, key: 'OPS', name: 'Infrastructure hardening', description: 'Backups, monitoring and on-call.', status: 'ACTIVE', startDate: at(-60), dueDate: at(-2), createdById: pm.id },
  });
  for (const p of [web, ops]) {
    await prisma.projectMember.create({ data: { organizationId: acme.id, projectId: p.id, userId: pm.id, role: 'MANAGER' } });
    await prisma.projectMember.create({ data: { organizationId: acme.id, projectId: p.id, userId: dev.id, role: 'CONTRIBUTOR' } });
    await prisma.projectMember.create({ data: { organizationId: acme.id, projectId: p.id, userId: dev2.id, role: 'CONTRIBUTOR' } });
  }
  const beta = await prisma.milestone.create({ data: { organizationId: acme.id, projectId: web.id, name: 'Public beta', dueDate: at(14) } });
  const ga = await prisma.milestone.create({ data: { organizationId: acme.id, projectId: web.id, name: 'General availability', dueDate: at(45) } });

  type Seed = { title: string; status: TaskStatus; priority: TaskPriority; assignee?: string; due?: number; created: number; started?: number; done?: number; milestone?: string; est?: number };
  const plan: [typeof web, Seed[]][] = [
    [
      web,
      [
        { title: 'Design system tokens', status: 'DONE', priority: 'HIGH', assignee: dev.id, created: -28, started: -27, done: -24, due: -22, milestone: beta.id, est: 8 },
        { title: 'Landing page hero', status: 'DONE', priority: 'MEDIUM', assignee: dev2.id, created: -25, started: -20, done: -12, due: -14, milestone: beta.id, est: 5 },
        { title: 'Customer login flow', status: 'IN_REVIEW', priority: 'URGENT', assignee: dev.id, created: -18, started: -10, due: 2, milestone: beta.id, est: 13 },
        { title: 'Pricing page copy', status: 'IN_PROGRESS', priority: 'MEDIUM', assignee: dev2.id, created: -9, started: -3, due: 5, milestone: beta.id, est: 3 },
        { title: 'Accessibility audit', status: 'TODO', priority: 'HIGH', assignee: dev.id, created: -6, due: 10, milestone: ga.id, est: 8 },
        { title: 'Analytics consent banner', status: 'BLOCKED', priority: 'HIGH', assignee: dev2.id, created: -12, started: -8, due: -1, milestone: beta.id, est: 5 },
        { title: 'Localise checkout', status: 'TODO', priority: 'LOW', created: -2, due: 30, milestone: ga.id },
        { title: 'Performance budget in CI', status: 'TODO', priority: 'MEDIUM', assignee: dev.id, created: -1, due: 20, milestone: ga.id, est: 5 },
      ],
    ],
    [
      ops,
      [
        { title: 'Nightly database backups', status: 'DONE', priority: 'URGENT', assignee: dev.id, created: -55, started: -54, done: -50, due: -48, est: 5 },
        { title: 'Restore drill', status: 'DONE', priority: 'HIGH', assignee: dev2.id, created: -45, started: -40, done: -30, due: -35, est: 3 },
        { title: 'Alerting runbooks', status: 'IN_PROGRESS', priority: 'MEDIUM', assignee: dev2.id, created: -20, started: -15, due: -5, est: 8 },
        { title: 'Rotate service credentials', status: 'TODO', priority: 'HIGH', assignee: dev.id, created: -10, due: -3, est: 2 },
      ],
    ],
  ];

  for (const [project, tasks] of plan) {
    let n = 0;
    for (const s of tasks) {
      n++;
      const t = await prisma.task.create({
        data: {
          organizationId: acme.id,
          projectId: project.id,
          number: n,
          title: s.title,
          description: `Seeded demo task: ${s.title}.`,
          status: s.status,
          priority: s.priority,
          assigneeId: s.assignee ?? null,
          reporterId: pm.id,
          milestoneId: s.milestone ?? null,
          dueDate: s.due !== undefined ? at(s.due, 17) : null,
          createdAt: at(s.created, 9),
          startedAt: s.started !== undefined ? at(s.started) : null,
          completedAt: s.done !== undefined ? at(s.done, 16) : null,
          estimateHours: s.est ?? null,
          position: n * 1024,
        },
      });
      await prisma.activityEvent.create({ data: { organizationId: acme.id, projectId: project.id, taskId: t.id, actorId: pm.id, type: 'task.created', payload: { title: t.title, key: `${project.key}-${n}`, version: 1 }, createdAt: at(s.created, 9) } });
      if (s.started !== undefined) {
        await prisma.activityEvent.create({ data: { organizationId: acme.id, projectId: project.id, taskId: t.id, actorId: s.assignee ?? pm.id, type: 'task.updated', payload: { changes: { status: { from: 'TODO', to: 'IN_PROGRESS' } } }, createdAt: at(s.started) } });
      }
      if (n === 3 && project.id === web.id) {
        await prisma.subtask.createMany({
          data: [
            { organizationId: acme.id, taskId: t.id, title: 'Password form validation', isCompleted: true, completedAt: at(-5), position: 0 },
            { organizationId: acme.id, taskId: t.id, title: 'Refresh-token handling', isCompleted: true, completedAt: at(-3), position: 1 },
            { organizationId: acme.id, taskId: t.id, title: 'Lockout messaging', position: 2 },
          ],
        });
        await prisma.comment.create({ data: { organizationId: acme.id, taskId: t.id, authorId: pm.id, body: 'Please make sure the lockout message does not reveal whether the e-mail exists.', createdAt: at(-4) } });
        await prisma.comment.create({ data: { organizationId: acme.id, taskId: t.id, authorId: dev.id, body: 'Done — same generic message for both cases. Ready for review.', createdAt: at(-1) } });
      }
    }
    await prisma.project.update({ where: { id: project.id }, data: { taskSequence: n } });
  }

  // Tenant B gets one project so isolation can be demonstrated with real data.
  const gp = await prisma.project.create({ data: { organizationId: globex.id, key: 'GLX', name: 'Globex secret roadmap', status: 'ACTIVE', createdById: globexOwner.id, taskSequence: 1 } });
  await prisma.projectMember.create({ data: { organizationId: globex.id, projectId: gp.id, userId: globexOwner.id, role: 'MANAGER' } });
  await prisma.task.create({ data: { organizationId: globex.id, projectId: gp.id, number: 1, title: 'Confidential Globex task', reporterId: globexOwner.id } });

  await prisma.workflowRule.create({
    data: {
      organizationId: acme.id,
      name: 'Escalate blocked urgent work',
      description: 'When a high/urgent task becomes BLOCKED, notify the project managers.',
      trigger: 'TASK_STATUS_CHANGED',
      conditions: [
        { field: 'toStatus', operator: 'equals', value: 'BLOCKED' },
        { field: 'priority', operator: 'in', value: ['HIGH', 'URGENT'] },
      ],
      actions: [{ type: 'NOTIFY_USERS', target: 'project_managers', message: 'A high-priority task is blocked and needs attention.' }],
      createdById: owner.id,
    },
  });
  await prisma.workflowRule.create({
    data: {
      organizationId: acme.id,
      projectId: web.id,
      name: 'Urgent bugs start immediately',
      trigger: 'TASK_CREATED',
      conditions: [{ field: 'priority', operator: 'equals', value: 'URGENT' }],
      actions: [
        { type: 'SET_STATUS', status: 'IN_PROGRESS' },
        { type: 'ADD_COMMENT', body: 'Urgent task — work started automatically.' },
      ],
      createdById: pm.id,
    },
  });

  await prisma.notification.createMany({
    data: [
      { organizationId: acme.id, userId: dev.id, type: 'TASK_ASSIGNED', title: 'Priya Patel assigned you WEB-5 Accessibility audit', link: `/orgs/${acme.id}/projects/${web.id}`, dedupeKey: 'seed:1' },
      { organizationId: acme.id, userId: dev.id, type: 'TASK_COMMENTED', title: 'Priya Patel commented on WEB-3 Customer login flow', dedupeKey: 'seed:2' },
      { organizationId: acme.id, userId: pm.id, type: 'TASK_OVERDUE', title: 'OPS-4 Rotate service credentials is overdue', dedupeKey: 'seed:3' },
    ],
  });
  for (const [action, actor] of [
    ['organization.created', owner.id],
    ['member.role_changed', owner.id],
    ['project.created', pm.id],
    ['auth.login', dev.id],
  ] as const) {
    await prisma.auditLog.create({ data: { organizationId: acme.id, actorId: actor, action, entityType: action.split('.')[0]!, entityId: acme.id, metadata: { seeded: true } } });
  }
  await prisma.auditLog.create({ data: { actorId: admin.id, action: 'platform.settings_updated', entityType: 'platform_settings', entityId: 'platform', metadata: { seeded: true } } });

  console.log('Seeded demo data. Accounts (password: %s):', DEMO_PASSWORD);
  for (const u of [admin, owner, pm, dev, dev2, auditor, globexOwner]) console.log(`  ${u.email}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
