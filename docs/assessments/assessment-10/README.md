# Assessment 10 — Git and engineering collaboration

## 1. Objective
Professional Git/GitHub practices.

## 2. Requirements (from the assessment brief)
- Feature branches, meaningful commits, PRs, branch protection, code owners, issues, review checklists, conflict resolution, docs

## 3. Features implemented
- Conventional commit history (see `git log --oneline`) in logical milestones.
- `.github/CODEOWNERS`, PR template with review checklist, issue templates (bug/feature), `CONTRIBUTING.md` (branch strategy `main`/`develop`/`feature/*`/`fix/*`/`docs/*`, commit convention, review rules, conflict resolution procedure).
- Branch protection settings to apply are documented in `CONTRIBUTING.md`.

## 4. Architecture and design decisions


## 5. Technologies
Git, GitHub.

## 6. Folder structure
`.github/`, `CONTRIBUTING.md`.

## 7. Environment configuration
n/a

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
CI runs on every PR (Assessment 11).

## 13. Actual test results
Local history is real. **No GitHub remote has been created yet** (the `gh` CLI is unavailable and no repository URL was provided), so PRs, branch protection, issues and reviews cannot exist yet — none were fabricated.

## 14. Evidence
Manual checklist items 10.1–10.5.

## 15. Acceptance criteria checklist
- [x] Meaningful commit history, CODEOWNERS, templates, contribution guide
- [ ] PRs / branch protection / issues on GitHub (requires the remote)

## 16. Known limitations
Single contributor history.

## 17. Future improvements
Enable required reviews and signed commits.

## Screenshots

No screenshots: no GitHub remote exists yet. Nothing here is mocked up.
