'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity, BarChart3, Bell, Building2, Check, ChevronsUpDown, ClipboardList, FolderKanban, LayoutDashboard, LogOut, Mail, Menu, Monitor, Moon, ScrollText,
  Settings, Shield, Sun, User, Users, UsersRound, Workflow, X, Cpu,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { adminNavigation, orgNavigation, type NavIcon, type NavSection } from '@/lib/navigation';
import { useAuth } from '@/providers/auth-provider';
import { useTheme } from '@/providers/theme-provider';
import { useOrg } from '@/hooks/use-org';
import { useRealtime } from '@/hooks/use-realtime';
import { notificationService } from '@/services';
import { Avatar } from '@/components/ui/avatar';
import { RoleBadge } from '@/components/ui/badge';
import { DropdownMenu } from '@/components/ui/dropdown-menu';

const ICONS: Record<NavIcon, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard, projects: FolderKanban, tasks: ClipboardList, teams: UsersRound, members: Users, invitations: Mail,
  workflows: Workflow, analytics: BarChart3, activity: Activity, audit: ScrollText, notifications: Bell, settings: Settings,
  organizations: Building2, users: User, jobs: Cpu,
};

function Brand() {
  return (
    <Link href="/orgs" className="flex items-center gap-2 px-2 text-base font-semibold tracking-tight">
      <span className="grid size-7 place-items-center rounded-lg bg-accent text-sm font-bold text-accent-foreground">W</span>
      WorkSphere
    </Link>
  );
}

function SidebarNav({ sections, onNavigate }: { sections: NavSection[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  // The most specific matching href is the active one.
  const all = sections.flatMap((s) => s.items.map((i) => i.href));
  const active = all.filter((h) => pathname === h || pathname.startsWith(`${h}/`)).sort((a, b) => b.length - a.length)[0];
  return (
    <nav aria-label="Main" className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
      {sections.map((section) => (
        <div key={section.title}>
          <p className="mb-1.5 px-2 text-[11px] font-semibold tracking-wider text-muted uppercase">{section.title}</p>
          <ul className="space-y-0.5">
            {section.items.map((item) => {
              const Icon = ICONS[item.icon];
              const isActive = item.href === active;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={isActive ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors',
                      isActive ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:bg-surface-2 hover:text-foreground',
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function OrgSwitcher() {
  const { user } = useAuth();
  const { orgId, organization } = useOrg();
  const router = useRouter();
  const items = [
    ...(user?.memberships ?? []).map((m) => ({
      label: m.organization.name,
      icon: m.organization.id === orgId ? <Check className="size-4" /> : <span className="size-4" />,
      onSelect: () => router.push(`/orgs/${m.organization.id}`),
    })),
    { label: 'All organizations…', icon: <Building2 className="size-4" />, onSelect: () => router.push('/orgs') },
    ...(user?.platformRole === 'PLATFORM_ADMIN' ? [{ label: 'Platform admin', icon: <Shield className="size-4" />, onSelect: () => router.push('/admin') }] : []),
  ];
  return (
    <DropdownMenu
      label="Switch organization"
      align="start"
      items={items}
      trigger={() => (
        <span className="flex max-w-[14rem] items-center gap-2 rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm hover:bg-surface-2">
          <Building2 className="size-4 text-muted" aria-hidden />
          <span className="truncate font-medium">{organization?.name ?? (orgId ? 'Organization' : 'Platform')}</span>
          <ChevronsUpDown className="size-3.5 text-muted" aria-hidden />
        </span>
      )}
    />
  );
}

function NotificationBell() {
  const { orgId, path } = useOrg();
  const q = useQuery({ queryKey: ['notifications', orgId, 'count'], queryFn: () => notificationService.unreadCount(orgId), enabled: Boolean(orgId), refetchInterval: 60_000 });
  if (!orgId) return null;
  const n = q.data?.unread ?? 0;
  return (
    <Link href={path('/notifications')} className="relative rounded-md p-2 text-muted hover:bg-surface-2 hover:text-foreground" aria-label={`Notifications, ${n} unread`}>
      <Bell className="size-5" aria-hidden />
      {n > 0 && (
        <span className="absolute top-1 right-1 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] leading-4 font-semibold text-white" aria-hidden>
          {n > 99 ? '99+' : n}
        </span>
      )}
    </Link>
  );
}

function ThemeMenu() {
  const { theme, setTheme, resolved } = useTheme();
  const Icon = resolved === 'dark' ? Moon : Sun;
  const mark = (t: string) => (theme === t ? <Check className="size-4" /> : <span className="size-4" />);
  return (
    <DropdownMenu
      label="Theme"
      items={[
        { label: 'Light', icon: mark('light'), onSelect: () => setTheme('light') },
        { label: 'Dark', icon: mark('dark'), onSelect: () => setTheme('dark') },
        { label: 'System', icon: theme === 'system' ? <Check className="size-4" /> : <Monitor className="size-4" />, onSelect: () => setTheme('system') },
      ]}
      trigger={() => (
        <span className="block rounded-md p-2 text-muted hover:bg-surface-2 hover:text-foreground">
          <Icon className="size-5" aria-hidden />
        </span>
      )}
    />
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const { role } = useOrg();
  return (
    <DropdownMenu
      label="Account menu"
      items={[
        { label: 'Account & security', icon: <User className="size-4" />, onSelect: () => router.push('/account') },
        {
          label: 'Sign out',
          icon: <LogOut className="size-4" />,
          destructive: true,
          onSelect: async () => {
            await logout();
            router.replace('/login');
          },
        },
      ]}
      trigger={() => (
        <span className="flex items-center gap-2 rounded-md py-1 pr-1 pl-1 hover:bg-surface-2">
          <Avatar name={user?.name} id={user?.id} />
          <span className="hidden text-left md:block">
            <span className="block text-sm leading-tight font-medium">{user?.name}</span>
            <span className="block text-xs leading-tight text-muted">{role ? role.replace('_', ' ').toLowerCase() : user?.platformRole === 'PLATFORM_ADMIN' ? 'platform admin' : user?.email}</span>
          </span>
        </span>
      )}
    />
  );
}

/** Authenticated layout shared by organization and platform-admin areas. */
export function AppShell({ children, variant }: { children: ReactNode; variant: 'org' | 'admin' }) {
  const { orgId, role } = useOrg();
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  useRealtime(variant === 'org' ? orgId : undefined);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- close the drawer after navigation
  useEffect(() => setMobileOpen(false), [pathname]);

  const sections = variant === 'admin' ? adminNavigation() : role ? orgNavigation(orgId, role) : [];
  const sidebar = (
    <>
      <div className="flex h-14 items-center border-b border-border px-3">
        <Brand />
      </div>
      {variant === 'org' && role && (
        <div className="flex items-center justify-between border-b border-border px-5 py-2 text-xs text-muted">
          Your role <RoleBadge role={role} />
        </div>
      )}
      <SidebarNav sections={sections} onNavigate={() => setMobileOpen(false)} />
    </>
  );

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only z-50 rounded bg-accent px-3 py-2 text-accent-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-surface lg:flex">{sidebar}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} aria-hidden />
          <aside className="relative flex h-full w-72 max-w-[85vw] flex-col bg-surface shadow-xl">
            <button className="absolute top-3 right-3 rounded p-1.5 text-muted hover:bg-surface-2" onClick={() => setMobileOpen(false)} aria-label="Close navigation">
              <X className="size-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-surface/90 px-3 backdrop-blur sm:px-5">
          <button className="rounded-md p-2 text-muted hover:bg-surface-2 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation" aria-expanded={mobileOpen}>
            <Menu className="size-5" />
          </button>
          <OrgSwitcher />
          <div className="ml-auto flex items-center gap-1">
            <NotificationBell />
            <ThemeMenu />
            <UserMenu />
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
