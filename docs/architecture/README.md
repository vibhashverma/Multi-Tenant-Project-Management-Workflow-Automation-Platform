# Architecture

## 1. High-level system
```mermaid
flowchart LR
  U[Browser] -->|HTTPS| N[nginx reverse proxy]
  N -->|/| F[Next.js frontend]
  N -->|/api, /socket.io| A[Express API]
  A --> P[(PostgreSQL — system of record)]
  A --> R[(Redis — queues, rate limits, pub/sub)]
  A -->|service token| X[FastAPI analytics]
  A --> S[(Object storage S3/MinIO)]
  W1[Notification worker] --> R & P
  W2[Analytics worker] --> R & P & X
  W1 -->|SMTP| M[E-mail provider]
  H[External calendar] -->|signed webhook| A
```

## 2. Frontend / backend architecture
```mermaid
flowchart TB
  subgraph Frontend [Next.js App Router]
    RSC[Server Components: layouts, landing] --> CC[Client pages]
    CC --> TQ[TanStack Query] --> SVC[services/*] --> API[lib/api.ts<br/>in-memory token, single-flight refresh]
    CC --> RHF[React Hook Form + Zod]
    PX[proxy.ts optimistic redirect]
  end
  subgraph Backend [Express /api/v1]
    MW[requestId → logger → helmet/cors → auth → rate limit → resolveTenant → requirePermission] --> CTRL[controllers] --> SV[services] --> REPO[repositories / Prisma]
    SV --> OUT[outbox writer] --> PUB[publisher]
  end
  API --> MW
```

## 3. Database ER diagram
See [docs/database/README.md](../database/README.md).

## 4. Service communication
```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant DB as PostgreSQL
  participant Q as Redis/BullMQ
  participant W as Worker
  participant X as Analytics
  B->>A: PATCH /tasks/:id {version}
  A->>DB: tx: update … WHERE version=? ; activity ; outbox
  A-->>B: 200 (or 409)
  A->>Q: enqueue(eventId) ≤1.5 s, else outbox relay
  A-->>B: socket task.updated (project room)
  Q->>W: domain-event job
  W->>DB: notifications ON CONFLICT DO NOTHING; workflow executions
  W-->>B: socket notification.created (via Redis emitter)
  B->>A: GET /analytics/workload
  A->>DB: tenant-scoped minimal dataset
  A->>X: POST /api/v1/analytics/workload (Bearer service token, timeout, retry)
```

## 5. Data flow (task update)
```mermaid
flowchart LR
  E[User edit v3] --> V{version matches?}
  V -- no --> C[409 + current task + activity 'update_rejected']
  V -- yes --> T[(tasks v4)] --> AE[(activity_events)] & DE[(domain_events)]
  DE --> Q[[domain-events queue]] --> N[(notifications dedupe_key)] & WF[(workflow_executions)]
  N --> EM[[emails queue]] --> SMTP
```

## 6. Background job processing
```mermaid
stateDiagram-v2
  [*] --> Queued: add(jobId)
  Queued --> Active
  Active --> Completed
  Active --> Failed: transient error
  Failed --> Queued: backoff retry
  Active --> DeadLettered: attempts exhausted / UnrecoverableError
  Active --> Queued: stalled (worker crash) → re-delivered
  DeadLettered --> Queued: admin re-queue (idempotent)
```

## 7. Authentication
```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant DB as DB
  B->>A: POST /auth/login
  A->>DB: argon2id verify; create session + refresh(hash)
  A-->>B: accessToken (15 min, memory) + httpOnly ws_refresh cookie
  B->>A: API call (Bearer)
  A->>DB: session active? user active? role
  B->>A: POST /auth/refresh (cookie)
  A->>DB: consume token (single use) → new token
  Note over A,DB: reused token ⇒ revoke whole session
```

## 8. Deployment
```mermaid
flowchart TB
  Internet -->|443| NG[nginx TLS] --> FE[frontend] & API
  subgraph VM [Single VM, Docker Compose, UFW 22/80/443 only]
    NG
    FE
    API --> PG[(postgres, not published)]
    API --> RD[(redis, not published)]
    WN[worker-notifications]
    WA[worker-analytics]
    AN[analytics]
    MN[(minio)]
  end
  GH[GitHub Actions] -->|GHCR images + SSH deploy| VM
  BK[cron backup-db.sh] --> PG
```

## Service ownership of data
| Data | Owner | Notes |
|---|---|---|
| All business entities | Express API (PostgreSQL) | single system of record |
| Analytics results | FastAPI computes; API stores snapshots | FastAPI is stateless |
| Queues / rate limits / socket fan-out | Redis | ephemeral; outbox makes it non-authoritative |
| Attachments | Object storage | metadata in PostgreSQL |
