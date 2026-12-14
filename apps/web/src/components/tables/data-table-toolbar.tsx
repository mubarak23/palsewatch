'use client';

import { Search, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useDebounce } from '@/hooks/use-debounce';
import { cn } from '@/lib/utils';

/**
 * Search box (debounced) + filter slot + actions slot. The search value is owned by the
 * parent (usually a URL param); local state keeps typing responsive while debouncing.
 */
export function DataTableToolbar({
  search,
  onSearchChange,
  searchPlaceholder = 'Search…',
  debounceMs = 300,
  filters,
  actions,
  className,
}: {
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  debounceMs?: number;
  filters?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  const [value, setValue] = useState(search);
  const debounced = useDebounce(value, debounceMs);
  const onChangeRef = useRef(onSearchChange);
  onChangeRef.current = onSearchChange;

  // External changes (back/forward navigation) win over local state.
  useEffect(() => setValue(search), [search]);

  useEffect(() => {
    if (debounced !== search) onChangeRef.current(debounced);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to the debounced value
  }, [debounced]);

  return (
    <div
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative w-full sm:max-w-xs">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden"
          />
          {value && (
            <Button
              variant="ghost"
              size="icon-xs"
              className="absolute top-1/2 right-1.5 -translate-y-1/2"
              onClick={() => setValue('')}
              aria-label="Clear search"
            >
              <X />
            </Button>
          )}
        </div>
        {filters}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
