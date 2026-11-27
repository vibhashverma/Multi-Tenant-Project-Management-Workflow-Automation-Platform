/**
 * Incident 2 regression: during a Redis outage the producer must not block the
 * HTTP request. enqueue() rejects within ENQUEUE_TIMEOUT_MS and publishEvents()
 * defers to the outbox instead of hanging.
 */
import { describe, expect, it, vi } from 'vitest';

describe('enqueue during a Redis outage', () => {
  it('fails fast instead of waiting for Redis to come back', async () => {
    process.env.QUEUES_ENABLED = 'true';
    process.env.REDIS_URL = 'redis://127.0.0.1:6399'; // nothing listens here
    vi.resetModules();
    const queues = await import('../../src/jobs/queues');
    const started = Date.now();
    await expect(queues.enqueue(queues.QUEUES.EVENTS, 'x', { eventId: 'e' }, 'drill:1')).rejects.toThrow(/timed out/);
    expect(Date.now() - started).toBeLessThan(queues.ENQUEUE_TIMEOUT_MS + 1000);

    const { publishEvents } = await import('../../src/events/publisher');
    const t0 = Date.now();
    await expect(publishEvents([{ id: '00000000-0000-4000-8000-000000000099', organizationId: 'o', type: 'task.created' }])).resolves.toBeUndefined();
    expect(Date.now() - t0).toBeLessThan(queues.ENQUEUE_TIMEOUT_MS + 1000);
    await queues.closeQueues();
    process.env.QUEUES_ENABLED = 'false';
  }, 15000);
});
