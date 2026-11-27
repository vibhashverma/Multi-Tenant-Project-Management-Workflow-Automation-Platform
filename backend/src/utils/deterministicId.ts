import crypto from 'node:crypto';

/**
 * Name-based UUID (RFC 4122 v5 layout over SHA-256). The same name always
 * yields the same id, so inserting an event keyed by e.g.
 * `overdue:<taskId>:<dueDate>` twice is rejected by the primary key —
 * idempotency without an extra lookup table.
 */
export function deterministicUuid(name: string): string {
  const h = crypto.createHash('sha256').update(`worksphere:${name}`).digest();
  h[6] = (h[6]! & 0x0f) | 0x50;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const hex = h.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
