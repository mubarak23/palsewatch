import { CheckResult, type IncidentDetailDto, IncidentStatus } from '@pulsewatch/shared';
import { http, HttpResponse } from 'msw';
import { db } from '../db';
import { toIncidentItem } from '../serializers';
import {
  api,
  dataPrelude,
  inWindow,
  notFound,
  paginate,
  parsePagination,
  toCheckDto,
} from '../utils';

const findIncident = (id: string | readonly string[] | undefined) =>
  db.current.incidents.find((i) => i.id === id);

export const incidentHandlers = [
  http.get(api('/incidents'), async ({ request }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;

    const url = new URL(request.url);
    const { page, limit } = parsePagination(url);
    if (empty) return HttpResponse.json(paginate([], page, limit));

    const status = url.searchParams.get('status');
    const monitorId = url.searchParams.get('monitorId');
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');

    let list = [...db.current.incidents];
    if (status === IncidentStatus.OPEN || status === IncidentStatus.RESOLVED) {
      list = list.filter((i) => i.status === status);
    }
    if (monitorId) list = list.filter((i) => i.monitorId === monitorId);
    if (from) list = list.filter((i) => Date.parse(i.startedAt) >= Date.parse(from));
    if (to) list = list.filter((i) => Date.parse(i.startedAt) <= Date.parse(to));
    list.sort((a, b) => b.startedAt.localeCompare(a.startedAt));

    return HttpResponse.json(paginate(list.map(toIncidentItem), page, limit));
  }),

  http.get(api('/incidents/:id'), async ({ request, params }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;
    const incident = findIncident(params.id);
    if (!incident || empty) return notFound('Incident');

    const end = incident.resolvedAt ? Date.parse(incident.resolvedAt) : Infinity;
    const checksDuring = inWindow(
      db.current.checks.get(incident.monitorId) ?? [],
      Date.parse(incident.startedAt),
      end,
    )
      .filter((c) => c.result === CheckResult.FAILURE)
      .slice(0, 50)
      .map(toCheckDto);

    const body: IncidentDetailDto = { ...toIncidentItem(incident), checksDuring };
    return HttpResponse.json(body);
  }),

  http.get(api('/incidents/:id/events'), async ({ request, params }) => {
    const { response, empty } = await dataPrelude(request);
    if (response) return response;
    if (!findIncident(params.id)) return notFound('Incident');
    const events = empty ? [] : (db.current.incidentEvents.get(String(params.id)) ?? []);
    return HttpResponse.json([...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  }),
];
