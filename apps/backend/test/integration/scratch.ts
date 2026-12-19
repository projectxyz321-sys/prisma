// Phase 11/14 M4 integration-test database safety.
// NEVER targets the live database. Only the disposable scratch database
// `chatting_app_m4_test` is approved. Any other database name aborts loudly.

export const SCRATCH_DATABASE_URL =
  'postgresql://postgres:postgres@localhost:5432/chatting_app_m4_test?schema=public';
export const SCRATCH_DB_NAME = 'chatting_app_m4_test';
export const TEST_JWT_SECRET =
  'm4-integration-test-secret-do-not-use-in-production';

const LIVE_DB_NAMES = new Set([
  'chatting_app',
  'postgres',
  'template0',
  'template1',
]);

export function assertScratchDatabaseUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`DATABASE_URL is not a valid URL: ${url}`);
  }
  const pathname = parsed.pathname.replace(/^\//, '').replace(/\?.*$/, '');
  const dbName = decodeURIComponent(pathname);
  if (LIVE_DB_NAMES.has(dbName)) {
    throw new Error(
      `Refusing to run integration tests against non-scratch database: ${dbName}`,
    );
  }
  if (dbName !== SCRATCH_DB_NAME) {
    throw new Error(
      `Only "${SCRATCH_DB_NAME}" is an approved scratch database; got "${dbName}". ` +
        'Integration tests must never touch the live database.',
    );
  }
}

export function ensureScratchEnv(): void {
  const current = process.env.DATABASE_URL;
  if (current && current !== SCRATCH_DATABASE_URL) {
    assertScratchDatabaseUrl(current);
  }
  process.env.DATABASE_URL = SCRATCH_DATABASE_URL;
  process.env.JWT_ACCESS_SECRET ??= TEST_JWT_SECRET;
  process.env.JWT_ACCESS_EXPIRY ??= '15m';
  process.env.NODE_ENV ??= 'test';
}
