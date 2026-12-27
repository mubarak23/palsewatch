'use client';

import { SegmentedControl } from '@/components/ui/segmented-control';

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
    <SegmentedControl
      value={value}
      onChange={onChange}
      options={options}
      label={label}
      itemClassName="px-3 tabular-nums"
    />
  );
}
