import { z } from 'zod';

/**
 * Validated runtime configuration. The process refuses to start with a
 * missing or malformed variable instead of failing later at request time.
 * Every variable is documented in backend/.env.example.
 */
const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),

  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(14),
  JWT_ISSUER: z.string().default('worksphere-api'),
  JWT_AUDIENCE: z.string().default('worksphere-web'),
  COOKIE_SECURE: bool.default(false),

  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),

  ANALYTICS_SERVICE_URL: z.string().url().default('http://localhost:8000'),
  ANALYTICS_SERVICE_TOKEN: z.string().min(32, 'ANALYTICS_SERVICE_TOKEN must be at least 32 characters'),
  ANALYTICS_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),

  EMAIL_PROVIDER: z.enum(['file', 'smtp', 'failing']).default('file'),
  EMAIL_FROM: z.string().default('WorkSphere <no-reply@worksphere.local>'),
  EMAIL_FILE_DIR: z.string().default('var/mail'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_SECURE: bool.default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  EMAIL_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),

  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('storage'),
  STORAGE_SIGNING_SECRET: z.string().min(32, 'STORAGE_SIGNING_SECRET must be at least 32 characters'),
  STORAGE_BUCKET: z.string().default('worksphere-attachments'),
  STORAGE_REGION: z.string().default('us-east-1'),
  STORAGE_ENDPOINT: z.string().optional(),
  STORAGE_ACCESS_KEY: z.string().optional(),
  STORAGE_SECRET_KEY: z.string().optional(),
  STORAGE_FORCE_PATH_STYLE: bool.default(true),
  SIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive().default(300),

  WEBHOOK_SECRET: z.string().min(32, 'WEBHOOK_SECRET must be at least 32 characters'),
  WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().positive().default(300),

  RATE_LIMIT_ENABLED: bool.default(true),
  RATE_LIMIT_POINTS: z.coerce.number().int().positive().default(300),
  RATE_LIMIT_DURATION_SECONDS: z.coerce.number().int().positive().default(60),
  AUTH_RATE_LIMIT_POINTS: z.coerce.number().int().positive().default(10),

  QUEUES_ENABLED: bool.default(true),
  REALTIME_ENABLED: bool.default(true),
  METRICS_TOKEN: z.string().optional(),
  /** Incident drill support: artificial DB latency (ms) injected per query. Ignored in production. */
  CHAOS_DB_LATENCY_MS: z.coerce.number().int().min(0).default(0),
});

export type Env = z.infer<typeof schema>;

function load(): Env {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    // Do not print values: they may be secrets.
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

export const env: Env = load();
export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
export const corsOrigins = env.CORS_ORIGINS.split(',')
  .map((s) => s.trim())
  .filter(Boolean);
