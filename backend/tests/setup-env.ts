import path from 'node:path';

// Load local .env (if present), then force test-safe settings BEFORE the app's env module is imported.
try {
  process.loadEnvFile(path.resolve(__dirname, '../.env'));
} catch {
  /* CI provides env vars directly */
}
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.QUEUES_ENABLED = process.env.TEST_WITH_REDIS === 'true' ? 'true' : 'false';
process.env.REALTIME_ENABLED = 'false';
process.env.RATE_LIMIT_ENABLED = 'false';
process.env.EMAIL_PROVIDER = 'file';
process.env.EMAIL_FILE_DIR = path.resolve(__dirname, '../var/test-mail');
process.env.STORAGE_PROVIDER = 'local';
process.env.STORAGE_LOCAL_DIR = path.resolve(__dirname, '../var/test-storage');
process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-0123456789abcdefghijkl';
process.env.ANALYTICS_SERVICE_TOKEN ??= 'test-service-token-0123456789abcdefghijklmnop';
process.env.STORAGE_SIGNING_SECRET ??= 'test-storage-secret-0123456789abcdefghij';
process.env.WEBHOOK_SECRET ??= 'test-webhook-secret-0123456789abcdefghij';
