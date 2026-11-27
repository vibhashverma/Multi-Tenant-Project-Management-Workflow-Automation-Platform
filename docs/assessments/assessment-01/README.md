# Assessment 01 — Frontend architecture

## 1. Objective
Responsive Next.js App Router application with role-specific layouts, deliberate Server/Client components, reusable validated forms, accessible navigation and protected pages.

## 2. Requirements (from the assessment brief)
- Next.js App Router + TypeScript, responsive dashboard
- Interfaces for platform admin, owner, project manager, member (and auditor)
- Reusable UI components and forms, accessible navigation, protected pages
- Loading / empty / error / success states, form validation

## 3. Features implemented
- **Public:** landing, login, registration, forgot/reset password, invitation acceptance.
- **Role-specific dashboards** at `/orgs/[orgId]` (owner, PM, member, auditor compositions) and a separate **platform admin** area `/admin` (overview, organizations, users, audit, jobs, settings).
- **Project management:** projects list, project overview, Kanban board (drag & drop **and** keyboard "Move to" select), task list with filters/sort/search/pagination, milestones, project members, activity.
- **Task detail** with subtasks, comments, attachments, history and the **concurrency conflict dialog**.
- Workflows (list/create/edit/executions), notifications (+ preferences, calendar feed), analytics, audit (+ detail), members, teams, invitations, settings, account & sessions.
- Light/dark/system theme without flash; toasts with `aria-live`; skip-link; visible focus; native `<dialog>` modals; WAI-ARIA menu button.

## 4. Architecture and design decisions
- **Server Components** for static shells (root layout, landing, auth layout, 404, loading). **Client Components** for data pages, because the access token lives only in memory (XSS cannot steal a long-lived credential) and TanStack Query manages server state.
- **Protection in depth:** `src/proxy.ts` (Next 16 proxy) does optimistic redirects using a non-sensitive `ws_session` cookie; `RequireAuth`/`RequireOrg`/`RequirePlatformAdmin` gate rendering; **the API enforces everything** (UI checks only hide controls). Permission tables come from `shared/` so UI and API agree.
- API client (`src/lib/api.ts`): single-flight refresh + one retry on 401; typed errors; field-error mapping into React Hook Form.
- Real-time: Socket.IO subscriptions invalidate TanStack Query caches.
- **Capstone UI:** the task editor remembers the version its draft started from. If someone else saves (even when the page live-updates underneath the user), saving sends the *old* version → server 409 → conflict dialog with "your change vs current" and an explicit choice. Found and fixed during E2E (see Assessment 15, incident 5).

## 5. Technologies
Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4, TanStack Query 5, React Hook Form + Zod 4, Socket.IO client, lucide icons, Vitest + React Testing Library, Playwright.

## 6. Folder structure
`frontend/src/app` (routes: `(auth)`, `(app)/orgs/[orgId]/…`, `(app)/admin/…`), `components/{ui,forms,feedback,data,layout}`, `features/*` (auth, dashboard, projects, tasks, workflows, activity, audit), `hooks`, `lib`, `services`, `providers`, `types`; tests in `frontend/tests/{unit,e2e}`.

## 7. Environment configuration
`frontend/.env.example`: `BACKEND_URL` (dev rewrite target), `NEXT_PUBLIC_REALTIME_URL` (Socket.IO; empty = same origin).

## 8–9. Installation and execution
```bash
# Prerequisites: Node 22, Python 3.11+, PostgreSQL 16+, Redis 5+ (see root README)
cd backend && npm ci && cp .env.example .env    # fill in secrets
npx prisma migrate deploy && npm run db:seed
npm run dev            # API  http://localhost:4000  (Swagger: /docs)
npm run dev:worker     # background worker
cd ../analytics-service && python -m venv .venv && .venv/Scripts/pip install -r requirements-dev.txt
.venv/Scripts/uvicorn app.main:app --port 8000
cd ../frontend && npm ci && cp .env.example .env.local && npm run dev   # http://localhost:3000
```
Demo accounts (password `WorkSphere!2026`): `admin@worksphere.test`, `owner@acme.test`, `pm@acme.test`, `dev@acme.test`, `auditor@acme.test`, `owner@globex.test` (second tenant).

## 10. API endpoints
Consumes the v1 API (Assessment 02).

## 11. Database changes
None.

## 12. Automated tests
`npm run lint && npm run typecheck && npm test && npm run build && npx playwright test`

## 13. Actual test results
| Suite | Command | Result (captured 2026-11-27) |
|---|---|---|
| Backend unit + integration (Vitest + Supertest, real PostgreSQL + Redis) | `cd backend && npx vitest run --coverage` | **130 passed**, 0 failed — lines 81.5 %, statements 77.6 % |
| Frontend components (Vitest + RTL) | `cd frontend && npm test` | **17 passed** |
| Python (pytest + HTTPX) | `cd analytics-service && pytest --cov` | **56 passed**, 97 % coverage |
| End-to-end (Playwright, full live stack) | `cd frontend && npx playwright test` | **6 passed** |

Production build: all 40 routes compiled; `tsc` and ESLint clean.

## 14. Evidence
`evidence/assessment-01/screenshots/` — genuine Playwright captures from the running app: registration, login, owner dashboard, member dashboard, projects list, Kanban board, mobile (390×844). `evidence/assessment-01/test-results/assessment-01-component-tests.txt`.

## 15. Acceptance criteria checklist
- [x] Runs from documented setup
- [x] Protected navigation (proxy + guards) and server-enforced authorization
- [x] Reusable components/forms, accessible navigation, all UI states
- [x] Tests pass and results included
- [x] Safe error messages (no stack traces; request id shown for support)

## 16. Known limitations
- Frontend unit coverage is low (≈11 % of lines); behaviour is mainly covered by the 6 Playwright journeys.
- Drag-and-drop uses native HTML5 DnD (no touch DnD on mobile; the "Move to" select works everywhere).

## 17. Future improvements
Optimistic UI for board moves, i18n, offline banners, more component tests.

## Screenshots

Real captures of the app running locally with the seeded demo data (Playwright: `tests/e2e/journey.spec.ts` and `tests/demo/tour.spec.ts`). Full walkthrough video: [`evidence/demo/worksphere-demo.webm`](../../../evidence/demo/worksphere-demo.webm).

**Kanban board**

![Kanban board](../../../evidence/assessment-01/screenshots/assessment-01-kanban-board.png)

**Login page**

![Login page](../../../evidence/assessment-01/screenshots/assessment-01-login-page.png)

**Member dashboard**

![Member dashboard](../../../evidence/assessment-01/screenshots/assessment-01-member-dashboard.png)

**Mobile responsive**

![Mobile responsive](../../../evidence/assessment-01/screenshots/assessment-01-mobile-responsive.png)

**Owner dashboard**

![Owner dashboard](../../../evidence/assessment-01/screenshots/assessment-01-owner-dashboard.png)

**Projects list**

![Projects list](../../../evidence/assessment-01/screenshots/assessment-01-projects-list.png)

**Registration page**

![Registration page](../../../evidence/assessment-01/screenshots/assessment-01-registration-page.png)

**Seeded owner dashboard**

![Seeded owner dashboard](../../../evidence/assessment-01/screenshots/assessment-01-seeded-owner-dashboard.png)
