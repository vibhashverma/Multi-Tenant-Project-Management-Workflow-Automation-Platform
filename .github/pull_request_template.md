## Summary

## Assessment / issue
Closes #

## Review checklist
- [ ] Tests added/updated and passing locally (`backend`, `frontend`, `analytics-service`)
- [ ] Lint + type checks pass
- [ ] Authorization checked server-side; tenant scoping on every new query
- [ ] Input validated with zod/pydantic; no stack traces or secrets in responses/logs
- [ ] Migrations reviewed (`--create-only`), backwards compatible
- [ ] Docs / OpenAPI / README updated
- [ ] No secrets committed
