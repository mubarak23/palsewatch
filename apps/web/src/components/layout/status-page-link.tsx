import { ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Opens the workspace's public status page in a new tab. */
export function StatusPageLink({ slug, collapsed = false }: { slug: string; collapsed?: boolean }) {
  return (
    <a
      href={`/status/${slug}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={collapsed ? 'View status page (opens in a new tab)' : undefined}
      className={cn(
        'flex h-9 items-center gap-3 rounded-md px-3 text-sm text-sidebar-foreground/70 outline-none transition-colors',
        'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
        'focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50',
        collapsed && 'justify-center px-0',
      )}
    >
      <ExternalLink className="size-4 shrink-0" aria-hidden />
      {!collapsed && (
        <span>
          View status page<span className="sr-only"> (opens in a new tab)</span>
        </span>
      )}
    </a>
  );
}
