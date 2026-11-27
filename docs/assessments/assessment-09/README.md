# Assessment 09 — Docker and environments

## 1. Objective
Containerise frontend, API, Python service, PostgreSQL, Redis and workers.

## 2. Requirements (from the assessment brief)
- Dockerfiles, multi-stage, non-root, health checks, volumes, internal networks, env vars, `.env.example`, Compose, graceful shutdown
- Local, staging, production-like environments

## 3. Features implemented
- `backend/Dockerfile` (API + both workers), `frontend/Dockerfile` (Next standalone), `analytics-service/Dockerfile`; all multi-stage, non-root, HEALTHCHECK, tini/SIGTERM handling.
- `docker-compose.yml`: postgres, redis (AOF), minio (+bucket init), mailpit (`dev` profile), analytics, api (runs `prisma migrate deploy`), worker-notifications, worker-analytics, frontend, nginx. **Only nginx publishes a port**; everything else on the `internal` network. Named volumes for data.
- `docker-compose.prod.yml` (TLS on 443, secure cookies) and `docker-compose.images.yml` (registry images for staging/production).

## 4. Architecture and design decisions
Environments differ only by env files and overrides; no secrets in images.

## 5. Technologies
Docker, Compose v2, nginx.

## 6. Folder structure
root `docker-compose*.yml`, `infrastructure/nginx/`, service Dockerfiles, `.dockerignore`s.

## 7. Environment configuration
Root `.env.example`.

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
`docker compose up -d --build && docker compose ps` (health column) and `curl http://localhost/ready`.

## 13. Actual test results
**NOT EXECUTED.** Docker is not installed on the development machine, and by your decision ("do without docker") the containers were not built or run here. The files are syntax-validated (YAML) and the images are built in CI (`images` job). Container evidence must be captured where Docker is available — see the manual checklist.

## 14. Evidence
Manual checklist items 9.1–9.4 in `docs/evidence-checklist.md`.

## 15. Acceptance criteria checklist
- [x] Dockerfiles / Compose / env templates written
- [ ] Compose run, container health and volume persistence **not yet verified** (requires Docker)

## 16. Known limitations
Unverified locally (see above).

## 17. Future improvements
Kubernetes manifests / Helm chart.

## Screenshots

No screenshots: Docker was not available on this machine. Nothing here is mocked up.
