# Assessment 14 — Production deployment

## 1. Objective
Deploy the complete system with HTTPS, reverse proxy, restricted DB, secrets, backups, monitoring.

## 2. Requirements (from the assessment brief)
- Frontend, API, FastAPI, PostgreSQL, Redis, workers; domain, HTTPS, reverse proxy, secrets, restricted DB, backups + restore verification, health checks, logs, monitoring

## 3. Features implemented
- Deployment runbook: `docs/deployment/README.md` (single VM with Docker Compose, Let's Encrypt, UFW allowing only 22/80/443, Postgres never published, secrets in host `.env` with 600 perms, least-privilege DB role, CORS = production origin).
- nginx prod config with HTTP→HTTPS redirect, HSTS, TLS 1.2/1.3, WebSocket proxying, `/metrics` denied publicly, login rate limiting.
- `scripts/backup-db.sh` (daily pg_dump custom format, checksum, 14-day retention) and `scripts/restore-verify.sh` (restore into a scratch DB and print row counts).
- Health: `/health` (liveness), `/ready` (DB required, Redis/analytics reported), Prometheus `/metrics`, JSON logs everywhere.

## 4. Architecture and design decisions


## 5. Technologies
Docker Compose, nginx, Let's Encrypt, pg_dump.

## 6. Folder structure
`docs/deployment/`, `infrastructure/nginx/nginx.prod.conf`, `scripts/`.

## 7. Environment configuration
Root `.env.example` + `docker-compose.prod.yml`.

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
n/a

## 11. Database changes
n/a

## 12. Automated tests
n/a

## 13. Actual test results
**NOT DEPLOYED.** No cloud VM, domain or registry credentials were provided, and deploying incurs cost, which requires your confirmation. There is no live URL and no HTTPS evidence. A backup + restore was verified locally against the development database (see evidence).

## 14. Evidence
`evidence/assessment-14/logs/assessment-14-backup-restore.txt` (local), manual checklist 14.x.

## 15. Acceptance criteria checklist
- [x] Deployment configuration, runbook, backup/restore scripts
- [x] Backup and restore verified locally
- [ ] Live URL, HTTPS, deployed health checks (require hosting)

## 16. Known limitations
Not deployed.

## 17. Future improvements
Managed Postgres (PITR), uptime monitoring, Grafana dashboards.


## Live demo deployment (Render, free plan) — verified 2026-12-04

Deployed from [`render.yaml`](../../../render.yaml) as a Render Blueprint (commit `56b363c`): PostgreSQL, Key Value (Redis), API (+ in-process worker), analytics service and web frontend, all on free plans.

| Service | URL |
|---|---|
| Web app | https://worksphere-web-k7q2.onrender.com |
| API | https://worksphere-api-k7q2.onrender.com (`/ready`, `/docs`) |
| Analytics | https://worksphere-analytics-k7q2.onrender.com (`/health`, `/docs`) |

Checks run against the live deployment: `GET /ready` → 200 with database, redis, analytics and storage all `ok`; analytics `/health` → 200; web `/login` → 200; demo login through the web app's `/api/v1` proxy → 200 with the refresh cookie set; `GET /api/v1/organizations` with the issued token → Acme Corp (seed applied); Socket.IO polling handshake → 200.

This is a **demo** deployment, not the production design in this folder: the worker shares the API process, free services sleep after 15 min idle, the free database expires after 30 days, e-mails are written to disk instead of sent, and attachments live on ephemeral disk. No custom domain, TLS is Render's default `onrender.com` certificate.


## Live deployment on Microsoft Azure — verified 2026-12-06

https://ws-gateway.purplemushroom-33c87e66.centralindia.azurecontainerapps.io — Container Apps (nginx gateway, Next.js, API + worker, FastAPI) running the CI-built images for commit `7851ca6`, Azure Database for PostgreSQL Flexible Server and Azure Managed Redis. `/ready` reports database, redis, analytics and storage ok; demo login and organization listing work through the gateway; Socket.IO handshake succeeds. Design, the platform constraints met on the way and the release procedure: [docs/deployment/azure.md](../../deployment/azure.md).

## Screenshots

No screenshots: nothing has been deployed. Nothing here is mocked up.
