import { Router } from 'express';
import { asyncHandler } from '../../lib/http';
import { requirePermission } from '../../middleware/authorize';
import { teamsController as c } from './teams.controller';

// ── Routes (mounted at /organizations/:orgId/teams) ─────────────────────────
export const teamsRouter = Router({ mergeParams: true });
teamsRouter.get('/', requirePermission('teams:read'), asyncHandler(c.list));
teamsRouter.post('/', requirePermission('teams:manage'), asyncHandler(c.create));
teamsRouter.get('/:teamId', requirePermission('teams:read'), asyncHandler(c.get));
teamsRouter.patch('/:teamId', requirePermission('teams:manage'), asyncHandler(c.update));
teamsRouter.delete('/:teamId', requirePermission('teams:manage'), asyncHandler(c.remove));
teamsRouter.post('/:teamId/members', requirePermission('teams:manage'), asyncHandler(c.addMember));
teamsRouter.delete('/:teamId/members/:userId', requirePermission('teams:manage'), asyncHandler(c.removeMember));
