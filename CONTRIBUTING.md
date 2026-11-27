# Contributing

## Branches
`main` (releasable, protected) ← `develop` (integration) ← `feature/<scope>`, `fix/<scope>`, `docs/<scope>`.

## Commits
Conventional Commits: `feat(tasks): …`, `fix(queue): …`, `test(security): …`, `docs(assessment-07): …`, `ci: …`. One logical change per commit.

## Pull requests
Open against `develop`; fill the template checklist; at least one CODEOWNER approval; CI must be green; squash or rebase-merge.

## Branch protection (to configure on GitHub)
`main` and `develop`: require PR, ≥1 approving review, CODEOWNERS review, status checks `Backend`, `Frontend`, `Python analytics`, `End-to-end`, `Dependency & secret scanning`; require up-to-date branches; no force pushes; no deletions. Production environment: required reviewers.

## Resolving conflicts
`git fetch && git rebase origin/develop`, resolve file by file, re-run the full test suite, `git push --force-with-lease` to your own branch only. Never resolve a migration conflict by editing an applied migration — create a new one.

## Local checks
`cd backend && npm run lint && npm run typecheck && npx vitest run` · `cd frontend && npm run lint && npm run typecheck && npm test` · `cd analytics-service && ruff check . && mypy . && pytest`
