'use client';

import type { UserDto } from '@pulsewatch/shared';
import { usePathname } from 'next/navigation';
import { LiveIndicator } from '@/components/feedback/live-indicator';
import { getPageTitle } from '@/lib/navigation';
import { MobileNav } from './mobile-nav';
import { ThemeToggle } from './theme-toggle';
import { UserMenu } from './user-menu';

export function Topbar({
  user,
  statusPageSlug,
  liveConnected,
  onLogout,
}: {
  user: UserDto;
  statusPageSlug: string;
  liveConnected: boolean;
  onLogout: () => void;
}) {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:px-6">
      <MobileNav statusPageSlug={statusPageSlug} />
      <p className="min-w-0 flex-1 truncate text-sm font-semibold md:text-base">
        {getPageTitle(pathname)}
      </p>
      <div className="flex items-center gap-1 sm:gap-2">
        <LiveIndicator connected={liveConnected} />
        <ThemeToggle />
        <UserMenu user={user} onLogout={onLogout} />
      </div>
    </header>
  );
}
