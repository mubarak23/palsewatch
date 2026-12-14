import { Activity } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

export function Logo({
  href = '/dashboard',
  iconOnly = false,
  className,
  onClick,
}: {
  href?: string;
  iconOnly?: boolean;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-label="PulseWatch home"
      className={cn(
        'flex items-center gap-2 rounded-md font-semibold tracking-tight outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        className,
      )}
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <Activity className="size-4" aria-hidden />
      </span>
      {!iconOnly && <span className="text-base">PulseWatch</span>}
    </Link>
  );
}
