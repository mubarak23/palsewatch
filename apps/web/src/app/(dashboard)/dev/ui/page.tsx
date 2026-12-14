import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/layout/page-header';
import { ComponentGallery } from './component-gallery';

export const metadata: Metadata = { title: 'UI components' };

/** Dev-only gallery of the shared components, fed by the MSW mock API. */
export default function DevUiPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return (
    <>
      <PageHeader
        title="UI components"
        description="Dev-only gallery. Append ?mock=empty, ?mock=error or ?mock=loading to see each state."
      />
      <ComponentGallery />
    </>
  );
}
