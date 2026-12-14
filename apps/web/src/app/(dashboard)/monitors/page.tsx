import { Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageSkeleton } from '@/components/feedback/page-skeleton';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { MonitorsTable } from '@/features/monitors/monitors-table';

export const metadata: Metadata = { title: 'Monitors' };

export default function MonitorsPage() {
  return (
    <>
      <PageHeader
        title="Monitors"
        description="Endpoints PulseWatch checks on a schedule."
        actions={
          <Button asChild>
            <Link href="/monitors/new">
              <Plus /> New monitor
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<PageSkeleton stats={0} />}>
        <MonitorsTable />
      </Suspense>
    </>
  );
}
