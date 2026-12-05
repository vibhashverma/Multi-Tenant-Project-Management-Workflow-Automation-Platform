# Azure deployment (Container Apps + PostgreSQL + Azure Managed Redis)

**Live:** https://ws-gateway.purplemushroom-33c87e66.centralindia.azurecontainerapps.io — deployed 2026-12-06 with the Azure CLI from a developer PC (Azure for Students subscription). Images come from GitHub Container Registry, built by CI (`.github/workflows/ci.yml`, job *Build & publish images*), tag = git SHA.

```
Browser ──HTTPS──► ws-gateway (nginx)
                    ├── /api/*, /socket.io/*, /ready ──► ws-api (Express API + BullMQ worker, 1 replica)
                    └── everything else ──────────────► ws-frontend (Next.js)
ws-api ──► ws-analytics (FastAPI, scales to zero, service-token auth)
ws-api ──► Azure Database for PostgreSQL Flexible Server (B1ms, India South Central, TLS)
ws-api ──► Azure Managed Redis (Balanced B0, TLS :10000, NoEviction, NoCluster)
```

## Constraints discovered while deploying (and how the design adapts)
| Constraint | Effect |
|---|---|
| Subscription policy allows only 5 regions; B1ms PostgreSQL refused in Central India | Database in India South Central; apps in Central India (Container Apps not offered in India South Central) |
| Only **Express** Container Apps environments are available in all allowed regions | No sidecar containers → worker runs as a second process in the API container; no TCP ingress → Redis cannot be a container app; HTTPS-only between apps |
| Express routes app-to-app traffic via the public endpoint (internal-only apps answer 404) | Every app has external HTTPS ingress; nginx gateway stays the single entry point users see. Analytics requires the service token on every call |
| Azure Cache for Redis is retired for new instances | Azure Managed Redis (B0) instead |
| The API image's `npx prisma` would download Prisma 7 (CLI was a dev dependency) | Migrations run from the deploy machine; Prisma CLI moved to runtime dependencies for future images |

## Release procedure
```bash
cd backend && DATABASE_URL=<azure url, sslmode=require> npx prisma migrate deploy && cd ..
AZ_PG_HOST=<server>.postgres.database.azure.com \
AZ_REDIS_URL='rediss://:<url-encoded key>@<redis>.centralindia.redis.azure.net:10000' \
  python infrastructure/azure/deploy.py <git-sha>
```
`deploy.py` creates or updates the four apps; secrets are read from `~/.worksphere-azure.env` on the deploying machine and stored as Container Apps secrets — never in the repository.

## Verified after deployment
`/ready` → `ready` (database, redis, analytics, storage all ok) · demo login through the gateway → 200 with access token · `GET /api/v1/organizations` → Acme Corp (seed applied) · Socket.IO polling handshake → 200.

## Cost and teardown
Roughly $1/day from the student credit while running (Container Apps + Managed Redis; PostgreSQL B1ms is within the student free allowance). Remove everything:
```bash
az group delete -n worksphere-rg --yes
```
