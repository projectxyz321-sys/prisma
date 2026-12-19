import { execSync } from 'child_process';
import path from 'node:path';
import { assertScratchDatabaseUrl, SCRATCH_DATABASE_URL } from './scratch.js';

const url = process.env.DATABASE_URL ?? SCRATCH_DATABASE_URL;
assertScratchDatabaseUrl(url);
process.env.DATABASE_URL = url;

const backendRoot = path.resolve(__dirname, '../..');
const prismaCli = path.join(backendRoot, 'node_modules', '.bin', 'prisma');

export async function setup(): Promise<void> {
  try {
    execSync(`"${prismaCli}" migrate deploy`, {
      cwd: backendRoot,
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: url },
    });
  } catch (error) {
    console.error(
      'Integration scratch DB migration failed:',
      (error as Error).message,
    );
    process.exit(1);
  }

  console.log(
    `Integration scratch database "${SCRATCH_DATABASE_URL.split('/').pop()}" migrated.`,
  );
}
