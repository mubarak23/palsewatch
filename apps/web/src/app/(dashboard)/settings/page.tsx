import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { DangerZoneCard } from '@/features/account/danger-zone-card';
import { PasswordCard } from '@/features/account/password-card';
import { ProfileCard } from '@/features/account/profile-card';
import { SystemStatusCard } from '@/features/system/system-status-card';
import { WorkspaceSettingsCard } from '@/features/workspace/workspace-settings-card';

export const metadata: Metadata = { title: 'Settings' };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your profile, password and workspace." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ProfileCard />
        <PasswordCard />
        <WorkspaceSettingsCard />
        <SystemStatusCard />
        <div className="lg:col-span-2">
          <DangerZoneCard />
        </div>
      </div>
    </>
  );
}
