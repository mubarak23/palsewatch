import { alertHandlers } from './alerts';
import { authHandlers } from './auth';
import { dashboardHandlers } from './dashboard';
import { incidentHandlers } from './incidents';
import { monitorHandlers } from './monitors';
import { publicHandlers } from './public';

/**
 * MSW handlers implementing the REST contract in spec §6.
 * `/api/health` and `/api/events/stream` are intentionally not mocked (they pass through).
 */
export const handlers = [
  ...authHandlers,
  ...monitorHandlers,
  ...incidentHandlers,
  ...dashboardHandlers,
  ...alertHandlers,
  ...publicHandlers,
];

/**
 * `NEXT_PUBLIC_API_MOCKING=partial`: only endpoints the API doesn't serve yet are mocked
 * (the public status page, until Phase 6); everything else goes to the real API.
 */
export const partialHandlers = [...publicHandlers];
