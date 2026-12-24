import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { PagePlaceholder } from '@/components/layout/page-placeholder';
import { SystemStatusCard } from '@/features/system/system-status-card';
import { WorkspaceSettingsCard } from '@/features/workspace/workspace-settings-card';

export const metadata: Metadata = { title: 'Settings' };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your profile, password and workspace." />
      <div className="grid gap-6 lg:grid-cols-2">
        <WorkspaceSettingsCard />
        <SystemStatusCard />
        <PagePlaceholder>Profile and password forms are not built yet.</PagePlaceholder>
      </div>
    </>
  );
}
