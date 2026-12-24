import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { fetchPublicStatus } from '@/features/status-page/fetch-status';
import { StatusPageView } from '@/features/status-page/status-page-view';

// Public, server-rendered and cached: re-rendered at most every 30 s (spec §10.4).
export const revalidate = 30;

/**
 * No slugs at build time; each one is rendered on its first request and then cached (ISR).
 * Without this the route is fully dynamic and renders on every request.
 */
export function generateStaticParams(): { slug: string }[] {
  return [];
}

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  // Same request as the page; Next dedupes it within one render.
  const data = await fetchPublicStatus(slug).catch(() => null);
  return {
    title: data ? `${data.workspace.name} status` : 'Status page',
    robots: data ? undefined : { index: false },
  };
}

export default async function PublicStatusPage({ params }: Params) {
  const { slug } = await params;
  const data = await fetchPublicStatus(slug);
  if (!data) notFound();
  return <StatusPageView data={data} />;
}
