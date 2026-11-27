# Assessment 11 — CI/CD pipeline

## 1. Objective
GitHub Actions for quality gates, images, staging and approval-gated production.

## 2. Requirements (from the assessment brief)
- Install, lint, type check, frontend/backend/Python tests, integration tests, security scans, Docker builds, registry publish, staging deploy, approval-gated production, rollback, secrets, environments, artifacts, failure notification

## 3. Features implemented
- `.github/workflows/ci.yml`: `backend` (Postgres + Redis services; lint, tsc, Vitest+coverage), `frontend` (lint, tsc, Vitest, build), `analytics` (ruff, mypy, pytest), `e2e` (full stack + Playwright), `security` (npm audit, pip-audit, gitleaks), `images` (GHCR, main only), `deploy-staging` → `deploy-production` (**GitHub environment with required reviewers = approval gate**), `notify-failure`.
- `.github/workflows/rollback.yml`: redeploy any previous image SHA.
- `scripts/deploy.sh`: SSH deploy with readiness check; secrets only from GitHub secrets / host `.env`.

## 4. Architecture and design decisions


## 5. Technologies
GitHub Actions, GHCR, Docker Buildx.

## 6. Folder structure
`.github/workflows/`, `scripts/deploy.sh`.

## 7. Environment configuration
Secrets: `DEPLOY_SSH_KEY`, `STAGING_HOST`, `PRODUCTION_HOST`; vars: `STAGING_URL`, `PRODUCTION_URL`.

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
Pushing to GitHub triggers the pipeline.

## 13. Actual test results
**No CI run exists yet** — the workflows have not been executed because the repository is not on GitHub. Every command in the workflow was run locally with passing results (see the table in Assessment 12). No CI success is claimed.

## 14. Evidence
Manual checklist items 11.1–11.4.

## 15. Acceptance criteria checklist
- [x] Workflow files with all required stages
- [ ] Successful CI run / deployment logs (require GitHub + servers)

## 16. Known limitations
Note: `npm audit --audit-level=high` currently fails for the backend on Prisma CLI dev-dependency advisories (dev-only; `--omit=dev` used, which passes).

## 17. Future improvements
SBOM + image signing (cosign).

## Screenshots

No screenshots: no CI run has happened (no GitHub remote). Nothing here is mocked up.
