import { spawnSync } from 'node:child_process';
import { loadRootEnv } from '../src/config/env.js';

loadRootEnv();
if (process.env.NODE_ENV === 'production' || !process.env.DATABASE_URL) {
  console.error('Reset requires a local DATABASE_URL and will not run in production');
  process.exitCode = 1;
} else {
  process.exitCode = spawnSync('pnpm', ['exec', 'prisma', 'migrate', 'reset', '--skip-seed'], { stdio: 'inherit' }).status ?? 1;
}
