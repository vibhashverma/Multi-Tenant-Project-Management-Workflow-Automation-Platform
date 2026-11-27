# Workers

The workers run from the backend codebase (`backend/src/worker.ts`) so they share the domain logic and Prisma client instead of duplicating it. One image, two deployments selected by `WORKER_QUEUES`:

| Worker | `WORKER_QUEUES` | Jobs |
|---|---|---|
| notification-worker | `domain-events,emails,reminders,maintenance` | notification fan-out, workflow automation, e-mail, due-soon/overdue scan (15 min), outbox relay (10 s) |
| analytics-worker | `analytics` | hourly organization snapshots via the FastAPI service |

Run locally: `cd backend && npm run dev:worker` (all queues). Compose services: `worker-notifications`, `worker-analytics`.
