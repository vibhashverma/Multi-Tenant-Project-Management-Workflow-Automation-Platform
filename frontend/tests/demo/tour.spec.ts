import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, type Page } from '@playwright/test';

/**
 * Product tour: drives the REAL running stack with the seeded demo data,
 * recording a video (see demo.config.ts) and capturing screenshots for the
 * assessment READMEs. Not part of the test suite — run with:
 *   npx playwright test -c tests/demo/demo.config.ts
 */
const ROOT = path.resolve(__dirname, '../../..');
const API = process.env.DEMO_API_URL ?? 'http://localhost:4000';
const ANALYTICS = process.env.DEMO_ANALYTICS_URL ?? 'http://localhost:8000';
const PASSWORD = 'WorkSphere!2026';

async function shot(page: Page, assessment: string, name: string) {
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(ROOT, 'evidence', assessment, 'screenshots', `${assessment}-${name}.png`) });
}
const pause = (page: Page, ms = 1500) => page.waitForTimeout(ms);

async function login(page: Page, email: string) {
  await page.goto('/login');
  await pause(page, 800);
  await page.getByLabel('E-mail').pressSequentially(email, { delay: 40 });
  await page.getByLabel('Password').pressSequentially(PASSWORD, { delay: 40 });
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Each step is independent: a missing element skips that step but never ends the tour. */
async function step(name: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (err) {
    console.warn(`[tour] step "${name}" skipped: ${(err as Error).message.split('\n')[0]}`);
  }
}

test('WorkSphere product tour', async ({ page }) => {
  test.setTimeout(300_000);

  await step('login', async () => {
    await shot(page, 'assessment-04', 'login-page');
    await login(page, 'owner@acme.test');
    await page.waitForURL(/\/orgs\/[0-9a-f-]{36}/, { timeout: 20_000 });
  });
  const orgUrl = (/\/orgs\/[0-9a-f-]{36}/.exec(page.url()) ?? [''])[0];

  await step('dashboard', async () => {
    await pause(page, 2500);
    await shot(page, 'assessment-01', 'seeded-owner-dashboard');
  });

  let projectUrl = '';
  await step('projects', async () => {
    await page.goto(`${orgUrl}/projects`);
    await pause(page, 2000);
    await shot(page, 'assessment-02', 'projects-list');
    const href = await page.locator(`a[href^="${orgUrl}/projects/"]`).first().getAttribute('href');
    projectUrl = (/\/orgs\/[0-9a-f-]{36}\/projects\/[0-9a-f-]{36}/.exec(href ?? '') ?? [''])[0];
  });

  await step('board', async () => {
    await page.goto(`${projectUrl}/board`);
    await pause(page, 2500);
    await shot(page, 'assessment-03', 'kanban-board-seeded');
  });

  await step('list', async () => {
    await page.goto(`${projectUrl}/list`);
    await pause(page, 2000);
    await shot(page, 'assessment-02', 'task-list-filters');
  });

  await step('task detail', async () => {
    await page.locator(`a[href*="/tasks/"]`).first().click();
    await page.waitForURL(/\/tasks\//);
    await pause(page, 2500);
    await shot(page, 'assessment-03', 'task-detail-comments-subtasks');
    await page.mouse.wheel(0, 600);
    await pause(page, 1500);
    await shot(page, 'assessment-08', 'task-attachments');
  });

  for (const [sub, assessment, name] of [
    ['milestones', 'assessment-03', 'milestones'],
    ['members', 'assessment-04', 'project-members'],
    ['activity', 'assessment-07', 'project-activity-feed'],
  ] as const) {
    await step(sub, async () => {
      await page.goto(`${projectUrl}/${sub}`);
      await pause(page, 1800);
      await shot(page, assessment, name);
    });
  }

  for (const [sub, assessment, name] of [
    ['my-tasks', 'assessment-02', 'my-tasks'],
    ['teams', 'assessment-03', 'teams'],
    ['members', 'assessment-04', 'org-members-roles'],
    ['invitations', 'assessment-04', 'invitations'],
    ['workflows', 'assessment-07', 'workflow-rules'],
    ['notifications', 'assessment-07', 'notifications'],
    ['analytics', 'assessment-06', 'analytics-dashboard-seeded'],
    ['audit', 'assessment-15', 'org-audit-log'],
    ['settings', 'assessment-08', 'org-settings-integrations'],
  ] as const) {
    await step(sub, async () => {
      await page.goto(`${orgUrl}/${sub}`);
      await pause(page, 2000);
      await shot(page, assessment, name);
    });
  }

  await step('account', async () => {
    await page.goto('/account');
    await pause(page, 1800);
    await shot(page, 'assessment-04', 'account-sessions');
  });

  await step('cross-tenant', async () => {
    await page.goto('/orgs/00000000-0000-4000-8000-000000000000');
    await pause(page, 1800);
    await shot(page, 'assessment-15', 'unknown-org-404');
  });

  await step('admin', async () => {
    await page.getByRole('button', { name: 'Account menu' }).click().catch(() => undefined);
    await page.getByRole('menuitem', { name: 'Sign out' }).click().catch(() => undefined);
    await page.context().clearCookies();
    await login(page, 'admin@worksphere.test');
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 });
    for (const [sub, name] of [
      ['', 'platform-admin-overview'],
      ['/organizations', 'platform-admin-organizations'],
      ['/jobs', 'platform-admin-jobs-dlq'],
      ['/audit', 'platform-admin-audit'],
    ] as const) {
      await page.goto(`/admin${sub}`);
      await pause(page, 1800);
      await shot(page, sub === '/jobs' ? 'assessment-07' : 'assessment-15', name);
    }
  });

  await step('api docs', async () => {
    await page.goto(`${API}/docs`);
    await pause(page, 3000);
    await shot(page, 'assessment-13', 'swagger-core-api');
  });
  await step('analytics docs', async () => {
    await page.goto(`${ANALYTICS}/docs`);
    await pause(page, 3000);
    await shot(page, 'assessment-06', 'swagger-analytics-api');
  });
  await step('readiness', async () => {
    await page.goto(`${API}/ready`);
    await pause(page, 1500);
    await shot(page, 'assessment-15', 'readiness-probe');
  });
  await step('coverage', async () => {
    await page.goto(pathToFileURL(path.join(ROOT, 'backend/coverage/index.html')).href);
    await pause(page, 2000);
    await shot(page, 'assessment-12', 'backend-coverage-report');
  });
});
