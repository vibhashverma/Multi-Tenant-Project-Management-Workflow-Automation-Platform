import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const MAIL_DIR = process.env.E2E_MAIL_DIR ?? path.resolve(__dirname, '../../../backend/var/mail');
const EVIDENCE = path.resolve(__dirname, '../../../evidence');
const shot = (page: Page, assessment: string, name: string) =>
  page.screenshot({ path: path.join(EVIDENCE, assessment, 'screenshots', `${assessment}-${name}.png`), fullPage: true });

const run = Date.now().toString(36);
const owner = { name: 'Olive Owner', email: `owner-${run}@example.test`, password: 'CorrectHorse42' };
const member = { name: 'Max Member', email: `member-${run}@example.test`, password: 'CorrectHorse43' };

/** The dev e-mail adapter writes each message as JSON; read the invitation link from it. */
async function invitationLink(to: string) {
  for (let i = 0; i < 40; i++) {
    const files = fs.existsSync(MAIL_DIR) ? fs.readdirSync(MAIL_DIR).filter((f) => f.startsWith('invitation')) : [];
    for (const f of files) {
      const mail = JSON.parse(fs.readFileSync(path.join(MAIL_DIR, f), 'utf8'));
      if (mail.to === to) return /\/invitations\/[A-Za-z0-9_-]+/.exec(mail.text)![0];
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('invitation e-mail not delivered');
}

test.describe.serial('complete user journey', () => {
  let orgUrl = '';
  let taskUrl = '';

  test('1-2. register, log in and create an organization', async ({ page }) => {
    await page.goto('/register');
    await shot(page, 'assessment-01', 'registration-page');
    await page.getByLabel('Full name').fill(owner.name);
    await page.getByLabel('Work e-mail').fill(owner.email);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(owner.password);
    await page.getByLabel('Confirm password').fill(owner.password);
    await page.getByLabel('Organization name').fill(`E2E Org ${run}`);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByTestId('dashboard-owner')).toBeVisible();
    orgUrl = new URL(page.url()).pathname;
    // Sign out and back in.
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);
    await shot(page, 'assessment-01', 'login-page');
    await page.getByLabel('E-mail').fill(owner.email);
    await page.getByLabel('Password').fill(owner.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByTestId('dashboard-owner')).toBeVisible();
    await shot(page, 'assessment-01', 'owner-dashboard');
  });

  test('3-7. invite a member, create team, project and an assigned task', async ({ page, browser }) => {
    await login(page, owner);
    await page.goto(`${orgUrl}/invitations`);
    await page.getByLabel('E-mail').fill(member.email);
    await page.getByRole('button', { name: 'Send invite' }).click();
    await expect(page.getByRole('cell', { name: member.email })).toBeVisible();

    // Member accepts in a separate browser session.
    const link = await invitationLink(member.email);
    const ctx = await browser.newContext();
    const mp = await ctx.newPage();
    await mp.goto(link);
    await mp.getByLabel('Full name').fill(member.name);
    await mp.getByLabel('Choose a password').fill(member.password);
    await mp.getByRole('button', { name: 'Create account & join' }).click();
    await expect(mp.getByTestId('dashboard-member')).toBeVisible();
    await shot(mp, 'assessment-01', 'member-dashboard');
    await ctx.close();

    await page.goto(`${orgUrl}/teams`);
    await page.getByRole('button', { name: 'New team' }).click();
    await page.getByLabel('Name').fill('Delivery');
    await page.getByRole('button', { name: 'Create team' }).click();
    await expect(page.getByRole('heading', { name: 'Delivery' })).toBeVisible();

    await page.goto(`${orgUrl}/projects`);
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByLabel('Key').fill('E2E');
    await page.getByLabel('Name').fill('E2E Launch');
    await page.getByRole('button', { name: 'Create project' }).click();
    await page.getByRole('link', { name: /E2E Launch/ }).click();
    await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Members' }).click();
    await page.getByLabel('Add organization member').selectOption({ label: `${member.name} (Member)` });
    await page.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByRole('cell', { name: member.name }).first()).toBeVisible();

    await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'List' }).click();
    await page.getByRole('button', { name: 'New task' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Title').fill('Write launch announcement');
    await dialog.getByLabel('Assignee').selectOption({ label: member.name });
    await dialog.getByLabel('Priority').selectOption('HIGH');
    await page.getByRole('button', { name: 'Create task' }).click();
    await page.getByRole('link', { name: /Write launch announcement/ }).click();
    await expect(page.getByText('Version 1')).toBeVisible();
    taskUrl = new URL(page.url()).pathname;
    await page.goto(`${orgUrl}/projects`);
    await shot(page, 'assessment-01', 'projects-list');
  });

  test('8-10. member updates the task, comments and receives a notification', async ({ page }) => {
    await login(page, member);
    // Assignment notification produced by the worker.
    await page.goto(`${orgUrl}/notifications`);
    await expect(page.getByText(/assigned you E2E-1/)).toBeVisible({ timeout: 30_000 });
    await shot(page, 'assessment-07', 'notification-center');

    await page.goto(taskUrl);
    await page.getByLabel('Status').selectOption('IN_PROGRESS');
    await expect(page.getByText('Version 2')).toBeVisible();
    await page.getByLabel('Comment').fill('Draft is in the shared folder.');
    await page.getByRole('button', { name: 'Comment' }).click();
    await expect(page.getByTestId('comment')).toContainText('Draft is in the shared folder.');
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, 'assessment-01', 'mobile-responsive');
  });

  test('11. owner sees the update notification and analytics', async ({ page }) => {
    await login(page, owner);
    await page.goto(`${orgUrl}/notifications`);
    await expect(page.getByText(/commented on E2E-1/)).toBeVisible({ timeout: 30_000 });
    await page.goto(`${orgUrl}/analytics`);
    await expect(page.getByRole('cell', { name: /E2E Launch/ }).first()).toBeVisible();
    await shot(page, 'assessment-06', 'analytics-dashboard');
    await page.goto(`${orgUrl}/projects`);
    await page.getByRole('link', { name: /E2E Launch/ }).click();
    await page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Board' }).click();
    await expect(page.getByTestId('board-card')).toHaveCount(1);
    await shot(page, 'assessment-01', 'kanban-board');
  });

  test('capstone: two sessions edit the same task — stale update is rejected, nothing is overwritten', async ({ page, browser }) => {
    await login(page, owner);
    const ctx = await browser.newContext();
    const other = await ctx.newPage();
    await login(other, member);
    await page.goto(taskUrl);
    await other.goto(taskUrl);
    await expect(page.getByText('Version 2')).toBeVisible();
    await expect(other.getByText('Version 2')).toBeVisible();

    // User A saves first.
    await page.getByLabel('Title', { exact: true }).fill('Launch announcement (final)');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Version 3')).toBeVisible();

    // User B still holds version 2 (unsaved edit keeps the stale copy) and submits.
    await other.getByLabel('Description', { exact: true }).fill('Stale edit from the second session');
    await other.getByRole('button', { name: 'Save' }).click();
    await expect(other.getByRole('dialog', { name: 'This task was changed by someone else' })).toBeVisible();
    await shot(other, 'assessment-15', 'stale-update-conflict-dialog');
    await other.getByRole('button', { name: 'Keep the latest version' }).click();
    await expect(other.getByText('Version 3')).toBeVisible();
    await expect(other.getByRole('heading', { name: /Launch announcement \(final\)/ })).toBeVisible();
    // The rejected attempt is in the history.
    await expect(other.getByText(/change rejected, nothing overwritten/)).toBeVisible();
    await ctx.close();
  });

  test('tenant isolation in the UI: another organization is not reachable', async ({ page }) => {
    await login(page, member);
    await page.goto('/orgs/00000000-0000-4000-8000-000000000000');
    await expect(page.getByText('Organization not found')).toBeVisible();
    await shot(page, 'assessment-15', 'cross-tenant-ui-denied');
  });
});

async function login(page: Page, u: { email: string; password: string }) {
  await page.goto('/login');
  if (!page.url().includes('/login')) return;
  await page.getByLabel('E-mail').fill(u.email);
  await page.getByLabel('Password').fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/orgs\//);
}
