import { Router } from 'express';
import { asyncHandler } from '../lib/http';
import { authenticate } from '../middleware/authenticate';
import { optionalAuthenticate } from '../middleware/optionalAuth';
import { resolveTenant } from '../middleware/tenant';
import { requirePermission } from '../middleware/authorize';
import { apiRateLimit } from '../middleware/rateLimit';
import { authRouter } from '../modules/auth/auth.routes';
import { organizationsController as orgs } from '../modules/organizations/organizations.controller';
import { invitationsController as invites } from '../modules/invitations/invitations.controller';
import { teamsRouter } from '../modules/teams/teams.routes';
import { projectsController as projects } from '../modules/projects/projects.controller';
import { milestonesController as milestones } from '../modules/milestones/milestones.controller';
import { tasksController as tasks } from '../modules/tasks/tasks.controller';
import { subtasksController as subtasks } from '../modules/subtasks/subtasks.module';
import { commentsController as comments } from '../modules/comments/comments.module';
import { activityController as activity } from '../modules/activity/activity.controller';
import { auditController as audit } from '../modules/audit/audit.controller';
import { notificationsController as notifications } from '../modules/notifications/notifications.controller';
import { workflowsRouter } from '../modules/workflows/workflows.routes';
import { analyticsRouter } from '../modules/analytics/analytics.routes';
import { attachmentsRouter, attachmentDownloadRouter } from '../modules/attachments/attachments.routes';
import { calendarRouter, calendarPublicRouter } from '../modules/calendar/calendar.routes';
import { adminRouter } from '../modules/admin/admin.routes';

const h = asyncHandler;
export const v1 = Router();

// ── Public / unauthenticated
v1.use('/auth', authRouter);
v1.get('/invitations/:token', apiRateLimit, h(invites.preview));
v1.post('/invitations/:token/accept', apiRateLimit, optionalAuthenticate, h(invites.accept));
v1.use('/calendar', calendarPublicRouter);
v1.use('/files', attachmentDownloadRouter); // signed-URL downloads (local storage adapter)

// ── Authenticated
v1.use(authenticate, apiRateLimit);
v1.use('/admin', adminRouter);
v1.get('/organizations', h(orgs.listMine));
v1.post('/organizations', h(orgs.create));

// ── Tenant-scoped: every route below resolves and verifies membership first.
const org = Router({ mergeParams: true });
v1.use('/organizations/:orgId', resolveTenant, org);

org.get('/', requirePermission('org:read'), h(orgs.get));
org.patch('/', requirePermission('org:update'), h(orgs.update));

org.get('/members', requirePermission('members:read'), h(orgs.listMembers));
org.delete('/members/me', h(orgs.leave));
org.patch('/members/:membershipId', requirePermission('members:manage'), h(orgs.updateMember));
org.delete('/members/:membershipId', requirePermission('members:manage'), h(orgs.removeMember));

org.get('/invitations', requirePermission('invitations:manage'), h(invites.list));
org.post('/invitations', requirePermission('invitations:manage'), h(invites.create));
org.delete('/invitations/:invitationId', requirePermission('invitations:manage'), h(invites.revoke));
org.post('/invitations/:invitationId/resend', requirePermission('invitations:manage'), h(invites.resend));

org.use('/teams', teamsRouter);

org.get('/projects', requirePermission('projects:read'), h(projects.list));
org.post('/projects', requirePermission('projects:create'), h(projects.create));
org.get('/projects/:projectId', requirePermission('projects:read'), h(projects.get));
org.patch('/projects/:projectId', requirePermission('projects:manage'), h(projects.update));
org.post('/projects/:projectId/archive', requirePermission('projects:manage'), h(projects.archive));
org.get('/projects/:projectId/members', requirePermission('projects:read'), h(projects.listMembers));
org.post('/projects/:projectId/members', requirePermission('projects:manage'), h(projects.addMember));
org.patch('/projects/:projectId/members/:userId', requirePermission('projects:manage'), h(projects.updateMember));
org.delete('/projects/:projectId/members/:userId', requirePermission('projects:manage'), h(projects.removeMember));

org.get('/projects/:projectId/milestones', requirePermission('projects:read'), h(milestones.list));
org.post('/projects/:projectId/milestones', requirePermission('projects:manage'), h(milestones.create));
org.patch('/projects/:projectId/milestones/:milestoneId', requirePermission('projects:manage'), h(milestones.update));
org.delete('/projects/:projectId/milestones/:milestoneId', requirePermission('projects:manage'), h(milestones.remove));

org.get('/projects/:projectId/tasks', requirePermission('tasks:read'), h(tasks.listForProject));
org.post('/projects/:projectId/tasks', requirePermission('tasks:create'), h(tasks.create));
org.get('/tasks', requirePermission('tasks:read'), h(tasks.listForOrganization));
org.get('/tasks/:taskId', requirePermission('tasks:read'), h(tasks.get));
org.patch('/tasks/:taskId', requirePermission('tasks:update'), h(tasks.update));
org.delete('/tasks/:taskId', requirePermission('tasks:update'), h(tasks.remove));
org.get('/tasks/:taskId/activity', requirePermission('activity:read'), h(tasks.activity));

org.get('/tasks/:taskId/subtasks', requirePermission('tasks:read'), h(subtasks.list));
org.post('/tasks/:taskId/subtasks', requirePermission('tasks:update'), h(subtasks.create));
org.patch('/tasks/:taskId/subtasks/:subtaskId', requirePermission('tasks:update'), h(subtasks.update));
org.delete('/tasks/:taskId/subtasks/:subtaskId', requirePermission('tasks:update'), h(subtasks.remove));

org.get('/tasks/:taskId/comments', requirePermission('tasks:read'), h(comments.list));
org.post('/tasks/:taskId/comments', requirePermission('comments:create'), h(comments.create));
org.patch('/tasks/:taskId/comments/:commentId', requirePermission('comments:create'), h(comments.update));
org.delete('/tasks/:taskId/comments/:commentId', requirePermission('comments:create'), h(comments.remove));

org.use('/tasks/:taskId/attachments', attachmentsRouter);

org.get('/activity', requirePermission('activity:read'), h(activity.list));
org.get('/audit-logs', requirePermission('audit:read'), h(audit.list));
org.get('/audit-logs/:auditId', requirePermission('audit:read'), h(audit.get));

org.get('/notifications', h(notifications.list));
org.get('/notifications/unread-count', h(notifications.unreadCount));
org.post('/notifications/read-all', h(notifications.markAllRead));
org.post('/notifications/:notificationId/read', h(notifications.markRead));
org.get('/notification-preferences', h(notifications.preferences));
org.put('/notification-preferences', h(notifications.updatePreferences));

org.use('/workflows', workflowsRouter);
org.use('/analytics', analyticsRouter);
org.use('/calendar-feeds', calendarRouter);
