import type { Metadata } from 'next';
import { MonitorEditView } from '@/features/monitors/monitor-edit-view';

export const metadata: Metadata = { title: 'Edit monitor' };

export default async function EditMonitorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MonitorEditView id={id} />;
}
