import { execFileSync } from 'node:child_process';
import path from 'node:path';

/**
 * Runs once before the whole suite: apply the committed migrations to the
 * dedicated TEST database (`migrate deploy` is idempotent and never drops
 * data). Each test file then truncates its own data via resetDb().
 */
export default function setup() {
  try {
    process.loadEnvFile(path.resolve(__dirname, '../.env'));
  } catch {
    /* CI provides env vars directly */
  }
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL must be set for the backend test suite');
  if (!/test/i.test(new URL(url).pathname)) throw new Error('Refusing to reset a database whose name does not contain "test"');
  const prismaCli = path.resolve(__dirname, '../node_modules/prisma/build/index.js');
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
