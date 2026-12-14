'use client';

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/stores/ui-store';
import { Logo } from './logo';
import { NavLinks } from './nav-links';
import { StatusPageLink } from './status-page-link';

/** Desktop sidebar (≥768px): 240px, collapsible to a 64px icon rail. */
export function AppSidebar({ statusPageSlug }: { statusPageSlug: string }) {
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);

  return (
    <aside
      className={cn(
        'sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground transition-[width] duration-200 md:flex',
        collapsed ? 'w-16' : 'w-60',
      )}
    >
      <div className={cn('flex h-14 items-center px-4', collapsed && 'justify-center px-0')}>
        <Logo iconOnly={collapsed} />
      </div>
      <Separator />

      <div className="flex-1 overflow-y-auto p-3">
        <NavLinks collapsed={collapsed} />
      </div>

      <Separator />
      <div className="flex flex-col gap-1 p-3">
        <StatusPageLink slug={statusPageSlug} collapsed={collapsed} />
        <Button
          variant="ghost"
          size={collapsed ? 'icon' : 'sm'}
          onClick={toggleSidebar}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          className={cn(
            'text-sidebar-foreground/70',
            collapsed ? 'mx-auto' : 'justify-start gap-3 px-3',
          )}
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          {!collapsed && <span>Collapse</span>}
        </Button>
      </div>
    </aside>
  );
}
