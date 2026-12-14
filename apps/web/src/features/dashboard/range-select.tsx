'use client';

import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

export interface RangeOption<T extends string> {
  value: T;
  label: string;
}

export const DASHBOARD_RANGES = [
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
] as const satisfies readonly RangeOption<string>[];

export const METRICS_RANGES = [
  { value: '1h', label: '1h' },
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
] as const satisfies readonly RangeOption<string>[];

/** Segmented control for a time range. The parent syncs `value` to the URL (`?range=`). */
export function RangeSelect<T extends string>({
  value,
  onChange,
  options,
  label = 'Time range',
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly RangeOption<T>[];
  label?: string;
}) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as T)}>
      <TabsList aria-label={label}>
        {options.map((o) => (
          <TabsTrigger key={o.value} value={o.value} className="px-3 tabular-nums">
            {o.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
