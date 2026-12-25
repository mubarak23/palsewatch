/**
 * API and worker in one process, for hosts whose free tier has no background workers
 * (Render free web service). Production setups with paid plans should run `main.js` and
 * `worker.js` as separate services instead (spec §15: the worker stays separate).
 *
 * Shutdown: on SIGTERM/SIGINT the API stops taking requests first, then the worker finishes
 * its in-flight jobs, then the process exits.
 */
import 'reflect-metadata';
import { startApi } from './main';
import { startWorker } from './worker';

async function main(): Promise<void> {
  const worker = await startWorker({ shutdownHooks: false });
  const api = await startApi({ shutdownHooks: false });

  let closing = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (closing) return;
    closing = true;
    console.log(`${signal} received, shutting down`);
    void (async () => {
      await api.close().catch((err: unknown) => console.error('API close failed', err));
      await worker.close().catch((err: unknown) => console.error('Worker close failed', err));
      process.exit(0);
    })();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

main().catch((err: unknown) => {
  console.error('Failed to start', err);
  process.exit(1);
});
