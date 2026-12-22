import type { Paginated } from '@pulsewatch/shared';
import { http, HttpResponse } from 'msw';
import { api, dataPrelude, notFound, paginate, parsePagination } from '../utils';

/**
 * `NEXT_PUBLIC_API_MOCKING=partial`: stand-ins for endpoints the API doesn't serve yet.
 * Everything not listed here (auth, workspace, monitors, checks, metrics, uptime and the
 * dashboard) goes to the real API.
 *
 * Nothing here invents data: incidents are empty until their phase ships
 * (Phase 5: incidents; alerts and the public status page stay fully mocked).
 */

const emptyPage = (url: URL): Paginated<never> => {
  const { page, limit } = parsePagination(url);
  return paginate([], page, limit);
};

export const pendingHandlers = [
  // ---------- Phase 5: incidents ----------
  http.get(api('/incidents'), async ({ request }) => {
    const { response } = await dataPrelude(request);
    return response ?? HttpResponse.json(emptyPage(new URL(request.url)));
  }),

  http.get(api('/incidents/:id'), () => notFound('Incident')),
  http.get(api('/incidents/:id/events'), () => notFound('Incident')),
];
