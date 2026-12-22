'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { qk } from '@/lib/query-keys';
import { type IncidentsQuery, incidentsApi } from './api';

export function useIncidents(query: IncidentsQuery) {
  return useQuery({
    queryKey: qk.incidents.list({ ...query }),
    queryFn: () => incidentsApi.list(query),
    placeholderData: keepPreviousData,
  });
}

export function useIncident(id: string) {
  return useQuery({ queryKey: qk.incidents.detail(id), queryFn: () => incidentsApi.get(id) });
}

export function useIncidentEvents(id: string) {
  return useQuery({ queryKey: qk.incidents.events(id), queryFn: () => incidentsApi.events(id) });
}

/** Current time, re-rendering every `intervalMs` while `active` (for live durations). */
export function useNow(active: boolean, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [active, intervalMs]);
  return now;
}

/** Seconds an incident has lasted: stored for resolved ones, counted up to `now` for open ones. */
export function incidentDurationSeconds(
  incident: { startedAt: string; durationSeconds: number | null; resolvedAt: string | null },
  now: number,
): number {
  if (incident.resolvedAt !== null && incident.durationSeconds !== null) {
    return incident.durationSeconds;
  }
  return Math.max(0, Math.floor((now - Date.parse(incident.startedAt)) / 1000));
}
