import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { PagePlaceholder } from '@/components/layout/page-placeholder';
import { SystemStatusCard } from '@/features/system/system-status-card';

export const metadata: Metadata = { title: 'Settings' };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your profile, password and workspace." />
      <div className="grid gap-6 lg:grid-cols-2">
        <PagePlaceholder>Profile, password and workspace forms arrive in Phase 2.</PagePlaceholder>
        <SystemStatusCard />
      </div>
    </>
  );
}
