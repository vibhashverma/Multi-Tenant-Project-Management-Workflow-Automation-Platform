# Deployment runbook (single VM, Docker Compose)

> Status: **not yet deployed** — needs a VM, a domain and your approval of the hosting cost.

1. **VM:** Ubuntu 24.04, 2 vCPU / 4 GB. Install Docker. `ufw allow 22,80,443/tcp && ufw enable` (Postgres/Redis are never published — only nginx has `ports:`).
2. **DNS:** `A worksphere.example.com → VM IP`.
3. **Code & secrets:** `git clone … /opt/worksphere && cd /opt/worksphere && cp .env.example .env && chmod 600 .env`; set `PUBLIC_URL=https://worksphere.example.com`, `COOKIE_SECURE=true`, strong random secrets, real SMTP relay.
4. **TLS:** `certbot certonly --standalone -d worksphere.example.com` then link to `/etc/letsencrypt/live/worksphere/`; renew via cron.
5. **Start:** `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build` (or registry images via `docker-compose.images.yml` + `scripts/deploy.sh`).
6. **Verify:** `curl -fsS https://worksphere.example.com/ready`, `docker compose ps` (all healthy), log in with a seeded or invited account.
7. **Least privilege:** after migrations, run the app with a DB role that has DML only (no DDL); migrations run as the owner role in CI/deploy.
8. **Backups:** cron `0 2 * * * /opt/worksphere/scripts/backup-db.sh /var/backups/worksphere` (daily, 14 kept, off-site copy recommended); quarterly `scripts/restore-verify.sh`.
9. **Monitoring:** scrape `/metrics` with `METRICS_TOKEN` (Prometheus), alert on `/ready` failures, p95 latency, `worksphere_jobs_total{outcome="dead_lettered"}`, outbox backlog; ship JSON logs (stdout) to a log store.
10. **Rollback:** GitHub → Actions → *Rollback* with a previous image SHA.
