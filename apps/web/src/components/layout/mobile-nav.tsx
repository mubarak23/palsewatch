'use client';

import { Menu } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Logo } from './logo';
import { NavLinks } from './nav-links';
import { StatusPageLink } from './status-page-link';

/** Mobile navigation (<768px): hamburger in the topbar opens the nav in a left sheet. */
export function MobileNav({ statusPageSlug }: { statusPageSlug: string }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open navigation">
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-72 bg-sidebar p-0 text-sidebar-foreground">
        <SheetHeader className="h-14 flex-row items-center px-4 py-0">
          <Logo onClick={close} />
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">Main navigation</SheetDescription>
        </SheetHeader>
        <Separator />
        <div className="flex-1 overflow-y-auto p-3">
          <NavLinks onNavigate={close} />
        </div>
        <Separator />
        <div className="p-3">
          <StatusPageLink slug={statusPageSlug} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
