# WorkSphere — Multi-Tenant Project Management & Workflow Automation Platform

A multi-tenant SaaS where organizations plan projects, assign work, collaborate, automate workflows, receive real-time notifications and analyse delivery — with strict tenant isolation enforced in the API **and** the database.

## 🚀 Live demo

- **Azure:** https://ws-gateway.purplemushroom-33c87e66.centralindia.azurecontainerapps.io ([how it's deployed](docs/deployment/azure.md))
- **Render:** https://worksphere-web-k7q2.onrender.com

Sign in with `owner@acme.test` / `WorkSphere!2026` (also `pm@acme.test`, `dev@acme.test`, `auditor@acme.test`; platform admin: `admin@worksphere.test`). Demo data only — don't enter real information.

API docs: https://worksphere-api-k7q2.onrender.com/docs · Analytics docs: https://worksphere-analytics-k7q2.onrender.com/docs

> Hosted on Render's free plan: after 15 minutes without visitors the services sleep, so the first visit can take about a minute to load.

## Features
Organizations, invitations, teams, role-based access (platform admin, owner, project manager, member, auditor) · projects, milestones, Kanban board, task list, tasks/subtasks/comments/attachments · optimistic concurrency with conflict resolution UI · complete activity history and append-only audit log · workflow automation rules with execution history · real-time updates (Socket.IO) · de-duplicated in-app + e-mail notifications, reminders, iCalendar feed · analytics (health, workload, cycle time, delivery, overdue, productivity) via a FastAPI service · signed idempotent webhooks · platform administration with job recovery.

## Stack
Next.js 16 · React 19 · TypeScript · Tailwind v4 · TanStack Query · React Hook Form + Zod — Node 22 · Express 5 · Prisma 6 · PostgreSQL · Redis · BullMQ · Socket.IO — Python 3.13 · FastAPI · Pydantic — Vitest · Supertest · RTL · pytest · HTTPX · Playwright — Docker · Compose · nginx · GitHub Actions.

## Architecture
See [`docs/architecture`](docs/architecture/README.md) (8 diagrams), [`docs/database`](docs/database/README.md) (ER), [`docs/technical-review.md`](docs/technical-review.md).

```
frontend/            Next.js app (src/app, components, features, hooks, lib, services, providers, types, tests)
backend/             Express API + workers (src/modules/*, middleware, jobs, events, integrations, realtime; prisma/; tests/)
analytics-service/   FastAPI service (app, routers, schemas, services) + worksphere_processing package (Assessment 05)
shared/              RBAC, enums, task state machine, API contracts (used by API and UI)
workers/ database/   pointers/docs (code lives with the API that owns it)
infrastructure/      nginx configs        scripts/  deploy, backup, restore-verify
docs/                architecture, api, database, deployment, security, incidents, assessments/01–15
evidence/            assessment-01 … assessment-15 (screenshots, test-results, logs)
postman/             collection + environment
```

## Requirements
Node ≥ 22.12, Python ≥ 3.11, PostgreSQL ≥ 16, Redis ≥ 5 (BullMQ). Docker optional.

## Local development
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

Environment templates: `backend/.env.example`, `frontend/.env.example`, `analytics-service/.env.example`, root `.env.example` (Compose).
Windows + a path containing `&`: create `backend/.npmrc` and `frontend/.npmrc` with `script-shell=C:/Program Files/Git/bin/bash.exe` (git-ignored).

## Database
`npx prisma migrate deploy` (apply) · `npm run db:seed` (demo data) · `npx prisma migrate status`.

## Testing
| Suite | Command | Last result |
|---|---|---|
| Backend (130) | `cd backend && npx vitest run --coverage` (needs `TEST_DATABASE_URL`, Redis) | ✅ 130/130, lines 81.5 % |
| Frontend (17) | `cd frontend && npm test` | ✅ 17/17 |
| Python (56) | `cd analytics-service && pytest --cov` | ✅ 56/56, 97 % |
| E2E (6) | `cd frontend && npm run build && npx playwright test` (API, worker, analytics running) | ✅ 6/6 |

## Docker
`cp .env.example .env` → `docker compose up -d --build` → http://localhost. Production-like: `-f docker-compose.prod.yml`. *(Not executed in this environment — see limitations.)*

## API docs
Swagger: http://localhost:4000/docs and http://localhost:8000/docs · specs in `docs/api/` · Postman in `postman/`.

## Deployment
[`docs/deployment/README.md`](docs/deployment/README.md) · CI/CD: `.github/workflows/ci.yml`, `rollback.yml`.

## Assessments
| # | Topic | Status |
|---|---|---|
| 01 | Frontend architecture | ✅ implemented, tested, screenshots |
| 02 | Express core API | ✅ (Swagger/Postman screenshots manual) |
| 03 | PostgreSQL data model | ✅ |
| 04 | Authentication & authorization | ✅ |
| 05 | Python processing | ✅ incl. benchmark |
| 06 | FastAPI analytics | ✅ |
| 07 | Real-time & job queues | ✅ |
| 08 | Integrations | ✅ dev/sandbox adapters; live providers not tested |
| 09 | Docker | ⚠️ files written, **not run** (no Docker) |
| 10 | Git collaboration | ⚠️ local history + templates; **GitHub remote needed** for PRs/protection |
| 11 | CI/CD | ⚠️ workflows written; **no CI run yet** |
| 12 | Testing strategy | ✅ |
| 13 | API documentation | ✅ |
| 14 | Production deployment | ⚠️ runbook + scripts; **not deployed**; backup/restore verified locally |
| 15 | Architecture & incidents | ✅ 6 drills, 2 real defects fixed |

## Mocked / not done (honest list)
- E-mail: file **development adapter** locally; SMTP code path not exercised against a live relay.
- Storage: local signed-URL adapter tested; S3/MinIO path implemented but untested here.
- No payments (no subscription plans in scope).
- Docker images/Compose, GitHub PRs/branch protection, CI runs and cloud deployment are **not** verified — they require Docker, a GitHub remote and hosting. See `docs/evidence-checklist.md`.
- Frontend unit coverage is low (pages are covered by E2E).

