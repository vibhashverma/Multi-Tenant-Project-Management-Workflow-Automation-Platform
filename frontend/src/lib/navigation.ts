import { roleHas, type OrgRole, type Permission } from '@worksphere/shared';

export type NavIcon =
  | 'dashboard'
  | 'projects'
  | 'tasks'
  | 'teams'
  | 'members'
  | 'invitations'
  | 'workflows'
  | 'analytics'
  | 'activity'
  | 'audit'
  | 'notifications'
  | 'settings'
  | 'organizations'
  | 'users'
  | 'jobs';

export interface NavItem {
  label: string;
  href: string;
  icon: NavIcon;
  /** Permission required to see the item (rendering only; the API enforces). */
  permission?: Permission;
}
export interface NavSection {
  title: string;
  items: NavItem[];
}

/**
 * Role-specific navigation. Each role sees only what it can use:
 *  - OWNER: everything, incl. members, invitations, settings and audit.
 *  - PROJECT_MANAGER: delivery tools (projects, workflows, analytics).
 *  - MEMBER: their work (my tasks, projects, notifications).
 *  - AUDITOR: read-only views plus the audit log.
 */
export function orgNavigation(orgId: string, role: OrgRole): NavSection[] {
  const p = (s: string) => `/orgs/${orgId}${s}`;
  const sections: NavSection[] = [
    {
      title: 'Work',
      items: [
        { label: 'Dashboard', href: p(''), icon: 'dashboard' },
        { label: 'My tasks', href: p('/my-tasks'), icon: 'tasks', permission: 'tasks:update' },
        { label: 'Projects', href: p('/projects'), icon: 'projects', permission: 'projects:read' },
        { label: 'Notifications', href: p('/notifications'), icon: 'notifications' },
      ],
    },
    {
      title: 'Insights',
      items: [
        { label: 'Analytics', href: p('/analytics'), icon: 'analytics', permission: 'analytics:read' },
        { label: 'Activity', href: p('/activity'), icon: 'activity', permission: 'activity:read' },
        { label: 'Audit log', href: p('/audit'), icon: 'audit', permission: 'audit:read' },
      ],
    },
    {
      title: 'Organization',
      items: [
        { label: 'Teams', href: p('/teams'), icon: 'teams', permission: 'teams:read' },
        { label: 'Members', href: p('/members'), icon: 'members', permission: 'members:read' },
        { label: 'Invitations', href: p('/invitations'), icon: 'invitations', permission: 'invitations:manage' },
        { label: 'Workflows', href: p('/workflows'), icon: 'workflows', permission: 'workflows:read' },
        { label: 'Settings', href: p('/settings'), icon: 'settings', permission: 'org:update' },
      ],
    },
  ];
  return sections
    .map((s) => ({ ...s, items: s.items.filter((i) => !i.permission || roleHas(role, i.permission)) }))
    .filter((s) => s.items.length > 0);
}

export function adminNavigation(): NavSection[] {
  return [
    {
      title: 'Platform',
      items: [
        { label: 'Overview', href: '/admin', icon: 'dashboard' },
        { label: 'Organizations', href: '/admin/organizations', icon: 'organizations' },
        { label: 'Users', href: '/admin/users', icon: 'users' },
        { label: 'Audit & activity', href: '/admin/audit', icon: 'audit' },
        { label: 'Jobs', href: '/admin/jobs', icon: 'jobs' },
        { label: 'Settings', href: '/admin/settings', icon: 'settings' },
      ],
    },
  ];
}

/** Paths that require a session. Mirrored by src/proxy.ts for optimistic redirects. */
export const PROTECTED_PREFIXES = ['/orgs', '/admin', '/account'];
export const AUTH_PAGES = ['/login', '/register', '/forgot-password', '/reset-password'];
