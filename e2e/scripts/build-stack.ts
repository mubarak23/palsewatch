/**
 * Builds the API and web app for E2E into their own folders (apps/api/dist-e2e and
 * apps/web/.next-e2e), so a running dev stack is not disturbed.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { API_DIR, API_DIST, ROOT_DIR, WEB_DIR, webEnv } from '../stack';

const run = (cmd: string, args: string[], cwd: string, env: Record<string, string> = {}) => {
  console.log(`\n[e2e] ${cmd} ${args.join(' ')}  (in ${cwd.replace(ROOT_DIR, '.') || '.'})`);
  execFileSync(cmd, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
};

run('pnpm', ['--filter', '@pulsewatch/shared', 'build'], ROOT_DIR);

rmSync(API_DIST, { recursive: true, force: true });
run('pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json', '--outDir', API_DIST], API_DIR);

// `next build` with a custom distDir rewrites next-env.d.ts and tsconfig.json to point at it.
// Put them back so an E2E build leaves no changes in git.
const restore = ['next-env.d.ts', 'tsconfig.json'].map((f) => {
  const path = resolve(WEB_DIR, f);
  return { path, content: readFileSync(path, 'utf8') };
});
try {
  run('pnpm', ['exec', 'next', 'build'], WEB_DIR, { ...webEnv, NODE_ENV: 'production' });
} finally {
  for (const { path, content } of restore) writeFileSync(path, content);
}

console.log('\n[e2e] stack built');
