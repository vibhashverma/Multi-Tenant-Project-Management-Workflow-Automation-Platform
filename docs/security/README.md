# Security notes
- **Passwords:** Argon2id (19 MiB, t=2, p=1); 10–128 chars with letter+digit; lockout 5 failures / 15 min; generic errors; timing equalised.
- **Tokens:** 15-min HS256 access JWT in memory only; refresh tokens 256-bit, SHA-256 at rest, single-use, reuse revokes the session; httpOnly + SameSite=Lax + Secure (prod) cookie scoped to `/api/v1/auth`; Origin check.
- **Authorization:** RBAC table (`shared/src/index.ts`) enforced by middleware; resource checks in services; tenant from URL verified against membership; foreign ids → 404/422; composite tenant FKs in PostgreSQL.
- **Input:** zod on every body/query/param; allow-listed sort fields; upload allow-list + magic bytes + size; filename sanitising; JSON body limit 1 MB.
- **Output/logging:** error envelope never exposes stacks/SQL; pino redacts auth headers, cookies, passwords, tokens; job payload redaction for e-mail bodies.
- **Transport/headers:** helmet, HSTS (nginx prod), X-Frame-Options DENY, nosniff, Referrer-Policy; CORS limited to configured origins.
- **Secrets:** never committed (`.gitignore`, gitleaks in CI); `.env.example` placeholders only; production secrets in host `.env` / GitHub secrets.
- **Known dev-dependency advisories:** Prisma CLI (deepmerge-ts, effect) — dev-only, not shipped in the runtime image after `npm prune --omit=dev`.
