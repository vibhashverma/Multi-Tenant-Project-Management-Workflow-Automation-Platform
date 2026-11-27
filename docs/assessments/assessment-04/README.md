# Assessment 04 — Authentication and authorization

## 1. Objective
Secure login, short-lived access tokens, refresh rotation, revocation, RBAC and record-level tenant checks enforced server-side.

## 2. Requirements (from the assessment brief)
- Register, login, hashing, short-lived tokens, rotation, storage & revocation, logout, sessions, RBAC, resource + tenant authorization, protected routes/endpoints
- Tests: valid login, invalid credentials, expired token, rotation, revoked token, unauthorized role, cross-tenant access

## 3. Features implemented
- Argon2id (OWASP params); constant-time dummy verify for unknown e-mails; lockout after 5 failures (15 min).
- HS256 access JWT, 15 min, carrying only `sub`/`sid`; **role and session validity re-read from the DB each request** → logout, suspension and role changes apply immediately; forged role claims are ignored (tested).
- Refresh tokens: 256-bit random, stored as SHA-256, single use; **reuse ⇒ whole session revoked** + audit event. httpOnly, SameSite=Lax cookie scoped to `/api/v1/auth`; Origin check on cookie endpoints.
- Sessions list/revoke, logout-all, password change revokes other sessions, reset revokes all.
- RBAC table in `shared/`; escalation guards (only owners grant roles, never your own, last owner protected).

## 4. Architecture and design decisions
Access token kept in memory on the client; refresh is single-flight to avoid false reuse detection. Tokens never logged (pino redaction).

## 5. Technologies
jsonwebtoken, @node-rs/argon2, cookie-parser.

## 6. Folder structure
`backend/src/modules/auth`, `backend/src/middleware/{authenticate,authorize,tenant,origin}.ts`, `frontend/src/proxy.ts`, `frontend/src/providers/auth-provider.tsx`.

## 7. Environment configuration
`JWT_ACCESS_SECRET`, `JWT_ACCESS_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`, `COOKIE_SECURE`.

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
`/api/v1/auth/{register,login,refresh,logout,logout-all,me,change-password,sessions,forgot-password,reset-password}`

## 11. Database changes
`sessions`, `refresh_tokens`, `password_reset_tokens`.

## 12. Automated tests
`cd backend && npx vitest run tests/integration/auth.test.ts tests/integration/rbac.test.ts tests/integration/tenant-isolation.test.ts`

## 13. Actual test results
| Suite | Command | Result (captured 2026-11-27) |
|---|---|---|
| Backend unit + integration (Vitest + Supertest, real PostgreSQL + Redis) | `cd backend && npx vitest run --coverage` | **130 passed**, 0 failed — lines 81.5 %, statements 77.6 % |
| Frontend components (Vitest + RTL) | `cd frontend && npm test` | **17 passed** |
| Python (pytest + HTTPX) | `cd analytics-service && pytest --cov` | **56 passed**, 97 % coverage |
| End-to-end (Playwright, full live stack) | `cd frontend && npx playwright test` | **6 passed** |

`auth.test.ts` 19 tests, `rbac.test.ts` 11, `tenant-isolation.test.ts` 21 — all passing.

## 14. Evidence
`docs/security/README.md`, test logs in `evidence/assessment-12/`, login/registration screenshots in `evidence/assessment-01/screenshots/`.

## 15. Acceptance criteria checklist
- [x] No plaintext passwords, tokens not logged
- [x] Rotation + revocation + expiry handled
- [x] Role escalation prevented; cross-tenant access denied server-side

## 16. Known limitations
HS256 shared secret (single API service); no MFA; password-reset e-mail goes through the configured e-mail provider (file adapter in dev).

## 17. Future improvements
Asymmetric keys (RS256/EdDSA) with key rotation, MFA/WebAuthn, breached-password check.

## Screenshots

Real captures of the app running locally with the seeded demo data (Playwright: `tests/e2e/journey.spec.ts` and `tests/demo/tour.spec.ts`). Full walkthrough video: [`evidence/demo/worksphere-demo.webm`](../../../evidence/demo/worksphere-demo.webm).

**Account sessions**

![Account sessions](../../../evidence/assessment-04/screenshots/assessment-04-account-sessions.png)

**Invitations**

![Invitations](../../../evidence/assessment-04/screenshots/assessment-04-invitations.png)

**Login page**

![Login page](../../../evidence/assessment-04/screenshots/assessment-04-login-page.png)

**Org members roles**

![Org members roles](../../../evidence/assessment-04/screenshots/assessment-04-org-members-roles.png)

**Project members**

![Project members](../../../evidence/assessment-04/screenshots/assessment-04-project-members.png)
