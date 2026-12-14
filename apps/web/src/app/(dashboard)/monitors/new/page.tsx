import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { MonitorForm } from '@/features/monitors/monitor-form';

export const metadata: Metadata = { title: 'New monitor' };

export default function NewMonitorPage() {
  return (
    <>
      <PageHeader
        title="New monitor"
        description="Register an HTTP endpoint to check on a schedule."
      />
      <MonitorForm />
    </>
  );
}
