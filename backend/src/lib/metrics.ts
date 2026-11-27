import client from 'prom-client';

/** Prometheus metrics exposed at GET /metrics (token-protected when METRICS_TOKEN is set). */
export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry, prefix: 'worksphere_' });

export const metrics = {
  httpRequestDuration: new client.Histogram({
    name: 'worksphere_http_request_duration_seconds',
    help: 'HTTP request duration',
    labelNames: ['method', 'route', 'status'],
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  }),
  dbQueryDuration: new client.Histogram({
    name: 'worksphere_db_query_duration_seconds',
    help: 'Database query duration',
    labelNames: ['model', 'operation'],
    buckets: [0.005, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [registry],
  }),
  versionConflicts: new client.Counter({
    name: 'worksphere_task_version_conflicts_total',
    help: 'Rejected stale task updates (optimistic concurrency)',
    registers: [registry],
  }),
  jobsProcessed: new client.Counter({
    name: 'worksphere_jobs_total',
    help: 'Background jobs by queue and outcome',
    labelNames: ['queue', 'outcome'],
    registers: [registry],
  }),
  notificationsDeduplicated: new client.Counter({
    name: 'worksphere_notifications_deduplicated_total',
    help: 'Notification inserts skipped because the dedupe key already existed',
    registers: [registry],
  }),
  authFailures: new client.Counter({
    name: 'worksphere_auth_failures_total',
    help: 'Authentication failures by reason',
    labelNames: ['reason'],
    registers: [registry],
  }),
};
