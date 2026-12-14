import { setupWorker } from 'msw/browser';
import type { ApiMocking } from './config';
import { handlers, partialHandlers } from './handlers';

export function createWorker(mode: Exclude<ApiMocking, 'disabled'>) {
  return setupWorker(...(mode === 'partial' ? partialHandlers : handlers));
}
