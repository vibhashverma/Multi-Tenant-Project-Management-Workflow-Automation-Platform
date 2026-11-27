import type { ApiErrorBody, PaginationMeta } from '@worksphere/shared';

/**
 * Typed fetch wrapper for the WorkSphere API.
 *
 *  - The short-lived access token lives only in memory (never localStorage),
 *    so XSS cannot read a long-lived credential. The refresh token is an
 *    httpOnly cookie the browser sends to /api/v1/auth/* only.
 *  - On 401 the client performs ONE refresh (single-flight: concurrent
 *    requests share the same refresh promise, which also prevents the server
 *    from seeing a refresh-token "reuse") and retries the request once.
 *  - Errors are normalised into ApiError with the server's code/message.
 */

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
    public requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface AuthPayload {
  user: { id: string; email: string; name: string; platformRole: 'USER' | 'PLATFORM_ADMIN' };
  accessToken: string;
  expiresIn: number;
}

let accessToken: string | null = null;
let refreshing: Promise<AuthPayload | null> | null = null;
const listeners = new Set<(token: string | null) => void>();

export function setAccessToken(token: string | null) {
  accessToken = token;
  listeners.forEach((l) => l(token));
}
export function getAccessToken() {
  return accessToken;
}
export function onAccessTokenChange(fn: (token: string | null) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const BASE = '/api/v1';

async function parse(res: Response) {
  if (res.status === 204) return null;
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(res.status, 'INVALID_RESPONSE', 'The server returned an unexpected response');
  }
}

function toError(res: Response, body: unknown): ApiError {
  const err = (body as ApiErrorBody | null)?.error;
  if (err) return new ApiError(res.status, err.code, err.message, err.details, err.requestId);
  return new ApiError(res.status, 'HTTP_ERROR', `Request failed (${res.status})`);
}

/** Exchange the refresh cookie for a new access token. Shared by concurrent callers. */
export function refreshSession(): Promise<AuthPayload | null> {
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: '{}' });
      if (!res.ok) {
        setAccessToken(null);
        return null;
      }
      const body = (await parse(res)) as { data: AuthPayload };
      setAccessToken(body.data.accessToken);
      return body.data;
    } catch {
      return null;
    } finally {
      // Allow a later refresh once this one settles.
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

export type Query = Record<string, string | number | boolean | undefined | null | string[]>;

export function buildQuery(q?: Query) {
  if (!q) return '';
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === '') continue;
    params.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Skip the automatic refresh-and-retry (used by auth endpoints). */
  noRetry?: boolean;
}

export interface ApiResult<T> {
  data: T;
  meta?: PaginationMeta & { unread?: number };
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<ApiResult<T>> {
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  const doFetch = () =>
    fetch(`${BASE}${path}${buildQuery(opts.query)}`, {
      method: opts.method ?? 'GET',
      credentials: 'include',
      signal: opts.signal,
      headers: {
        ...(opts.body !== undefined && !isForm ? { 'content-type': 'application/json' } : {}),
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        ...opts.headers,
      },
      body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
    });

  let res: Response;
  try {
    res = await doFetch();
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection and try again.');
  }
  if (res.status === 401 && !opts.noRetry && accessToken !== undefined) {
    const refreshed = await refreshSession();
    if (refreshed) res = await doFetch();
  }
  const body = await parse(res);
  if (!res.ok) throw toError(res, body);
  return (body ?? { data: null }) as ApiResult<T>;
}

/** Convenience: return only `data`. */
export async function api<T>(path: string, opts?: RequestOptions): Promise<T> {
  return (await request<T>(path, opts)).data;
}

/** Field errors from a VALIDATION_ERROR response, keyed by path. */
export function fieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof ApiError) || err.code !== 'VALIDATION_ERROR' || !Array.isArray(err.details)) return {};
  return Object.fromEntries((err.details as { path: string; message: string }[]).map((d) => [d.path, d.message]));
}

export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.') {
  if (err instanceof ApiError) return err.message;
  return fallback;
}
