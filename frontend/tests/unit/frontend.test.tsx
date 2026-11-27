import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { orgNavigation, adminNavigation } from '@/lib/navigation';
import { safeNext, registerSchema } from '@/features/auth/schemas';
import { describeActivity } from '@/features/activity/describe';
import { buildQuery, fieldErrors, ApiError } from '@/lib/api';

// ── Next.js navigation + auth mocks ─────────────────────────────────────────
const replace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams('next=/orgs/abc'),
  usePathname: () => '/orgs/o1',
  useParams: () => ({ orgId: 'o1' }),
}));
const auth = { status: 'authenticated', user: null as unknown, login: vi.fn(), register: vi.fn(), logout: vi.fn(), reload: vi.fn(), adoptToken: vi.fn() };
vi.mock('@/providers/auth-provider', () => ({ useAuth: () => auth }));

import { LoginForm } from '@/features/auth/login-form';
import { RegisterForm } from '@/features/auth/register-form';
import { RequireOrg, RequirePlatformAdmin } from '@/components/layout/guards';
import { ConflictDialog } from '@/features/tasks/conflict-dialog';
import { FormField } from '@/components/forms/form-field';
import { Input } from '@/components/ui/input';
import { DropdownMenu } from '@/components/ui/dropdown-menu';

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const me = (role: string, platformRole = 'USER') => ({ id: 'u1', name: 'Ana', email: 'ana@example.test', platformRole, memberships: [{ role, organization: { id: 'o1', name: 'Acme', slug: 'acme' } }] });

beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

describe('role-specific navigation', () => {
  const labels = (role: Parameters<typeof orgNavigation>[1]) => orgNavigation('o1', role).flatMap((s) => s.items.map((i) => i.label));
  it('owners see administration; members do not', () => {
    expect(labels('OWNER')).toEqual(expect.arrayContaining(['Members', 'Invitations', 'Settings', 'Audit log', 'Workflows']));
    expect(labels('MEMBER')).not.toEqual(expect.arrayContaining(['Invitations']));
    expect(labels('MEMBER')).not.toContain('Settings');
    expect(labels('MEMBER')).not.toContain('Audit log');
    expect(labels('MEMBER')).toContain('My tasks');
  });
  it('auditors get the audit log but no "My tasks"', () => {
    expect(labels('AUDITOR')).toContain('Audit log');
    expect(labels('AUDITOR')).not.toContain('My tasks');
    expect(labels('PROJECT_MANAGER')).toContain('Workflows');
    expect(labels('PROJECT_MANAGER')).not.toContain('Settings');
  });
  it('links are tenant-scoped and admin nav is separate', () => {
    expect(orgNavigation('o1', 'OWNER')[0]!.items.every((i) => i.href.startsWith('/orgs/o1'))).toBe(true);
    expect(adminNavigation()[0]!.items.map((i) => i.href)).toContain('/admin/jobs');
  });
});

describe('permission-based rendering', () => {
  it('RequireOrg hides content from roles without the permission', () => {
    auth.user = me('MEMBER');
    wrap(<RequireOrg permission="audit:read"><p>secret audit</p></RequireOrg>);
    expect(screen.queryByText('secret audit')).toBeNull();
    expect(screen.getByText('Access denied')).toBeInTheDocument();
  });
  it('RequireOrg shows content to permitted roles', () => {
    auth.user = me('AUDITOR');
    wrap(<RequireOrg permission="audit:read"><p>secret audit</p></RequireOrg>);
    expect(screen.getByText('secret audit')).toBeInTheDocument();
  });
  it('non-members of the URL organization see "not found"', () => {
    auth.user = { ...me('OWNER'), memberships: [] };
    wrap(<RequireOrg><p>inside</p></RequireOrg>);
    expect(screen.getByText('Organization not found')).toBeInTheDocument();
  });
  it('platform admin pages require the platform role', () => {
    auth.user = me('OWNER');
    const { rerender } = wrap(<RequirePlatformAdmin><p>admin</p></RequirePlatformAdmin>);
    expect(screen.queryByText('admin')).toBeNull();
    auth.user = me('OWNER', 'PLATFORM_ADMIN');
    rerender(<QueryClientProvider client={new QueryClient()}><RequirePlatformAdmin><p>admin</p></RequirePlatformAdmin></QueryClientProvider>);
    expect(screen.getByText('admin')).toBeInTheDocument();
  });
});

describe('forms and validation', () => {
  it('login shows validation errors and does not submit invalid input', async () => {
    wrap(<LoginForm />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('E-mail is required')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();
    expect(screen.getByLabelText(/E-mail/)).toHaveAttribute('aria-invalid', 'true');
    expect(auth.login).not.toHaveBeenCalled();
  });
  it('login submits, then redirects to a safe ?next', async () => {
    auth.login.mockResolvedValue(me('OWNER'));
    wrap(<LoginForm />);
    await userEvent.type(screen.getByLabelText(/E-mail/), 'ana@example.test');
    await userEvent.type(screen.getByLabelText(/Password/), 'whatever');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/orgs/abc'));
  });
  it('login shows the server error safely', async () => {
    auth.login.mockRejectedValue(new ApiError(401, 'UNAUTHENTICATED', 'Invalid e-mail or password'));
    wrap(<LoginForm />);
    await userEvent.type(screen.getByLabelText(/E-mail/), 'ana@example.test');
    await userEvent.type(screen.getByLabelText(/Password/), 'bad');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid e-mail or password');
  });
  it('register enforces password policy and confirmation', async () => {
    wrap(<RegisterForm />);
    await userEvent.type(screen.getByLabelText(/Full name/), 'Ana Test');
    await userEvent.type(screen.getByLabelText(/Work e-mail/), 'ana@example.test');
    await userEvent.type(screen.getByLabelText(/^Password/), 'short');
    await userEvent.type(screen.getByLabelText(/Confirm password/), 'different');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Use at least 10 characters')).toBeInTheDocument();
    expect(auth.register).not.toHaveBeenCalled();
    expect(registerSchema.safeParse({ name: 'Ana', email: 'a@b.co', password: 'abcdefghi1', confirmPassword: 'abcdefghi2' }).success).toBe(false);
  });
  it('FormField wires label, hint and error accessibly', () => {
    render(<FormField label="Name" hint="Your full name" error="Required"><Input /></FormField>);
    const input = screen.getByLabelText('Name');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByRole('alert')).toHaveTextContent('Required');
  });
});

describe('concurrency conflict dialog', () => {
  it('shows attempted vs current values and lets the user decide', async () => {
    const onDiscard = vi.fn();
    const onReapply = vi.fn();
    const current = { id: 't', title: 'Server title', priority: 'URGENT', version: 4, assignee: null, milestone: null } as never;
    render(<ConflictDialog conflict={{ attemptedVersion: 3, currentVersion: 4, current, attempted: { priority: 'LOW' } }} onDiscard={onDiscard} onReapply={onReapply} />);
    expect(screen.getByText('This task was changed by someone else')).toBeInTheDocument();
    expect(screen.getByText(/You edited version 3, but it is now at version 4/)).toBeInTheDocument();
    expect(screen.getByText('Low')).toBeInTheDocument();
    expect(screen.getByText('Urgent')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Re-apply my change' }));
    expect(onReapply).toHaveBeenCalled();
  });
});

describe('accessible dropdown menu', () => {
  it('opens with keyboard, moves focus with arrows, closes with Escape', async () => {
    const pick = vi.fn();
    render(<DropdownMenu label="Actions" items={[{ label: 'One', onSelect: pick }, { label: 'Two', onSelect: vi.fn() }]} trigger={() => <span>Open</span>} />);
    const btn = screen.getByRole('button', { name: 'Actions' });
    btn.focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'One' })).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Two' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(btn).toHaveFocus();
  });
});

describe('helpers', () => {
  it('safeNext blocks open redirects', () => {
    expect(safeNext('/orgs/x')).toBe('/orgs/x');
    expect(safeNext('https://evil.example')).toBe('/orgs');
    expect(safeNext('//evil.example')).toBe('/orgs');
    expect(safeNext(null)).toBe('/orgs');
  });
  it('buildQuery and fieldErrors', () => {
    expect(buildQuery({ a: 1, b: '', c: undefined, d: ['x', 'y'] })).toBe('?a=1&d=x%2Cy');
    expect(fieldErrors(new ApiError(400, 'VALIDATION_ERROR', 'x', [{ path: 'title', message: 'too short' }]))).toEqual({ title: 'too short' });
  });
  it('describes activity including rejected stale updates', () => {
    expect(describeActivity({ type: 'task.update_rejected', payload: { attemptedVersion: 1, currentVersion: 2 }, task: null })).toMatch(/stale.*nothing overwritten/);
    expect(describeActivity({ type: 'task.updated', payload: { changes: { status: { from: 'TODO', to: 'IN_PROGRESS' } }, toVersion: 2 }, task: null })).toBe('changed status from Todo to In progress · v2');
  });
});
