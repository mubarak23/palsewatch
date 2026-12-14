import type { SortingState } from '@tanstack/react-table';

/** API sort param ("name" | "-name") → TanStack sorting state. */
export function sortParamToSorting(sort: string | null | undefined): SortingState {
  if (!sort) return [];
  const desc = sort.startsWith('-');
  const id = desc ? sort.slice(1) : sort;
  return id ? [{ id, desc }] : [];
}

/** TanStack sorting state → API sort param. */
export function sortingToSortParam(sorting: SortingState): string | undefined {
  const first = sorting[0];
  if (!first) return undefined;
  return first.desc ? `-${first.id}` : first.id;
}
