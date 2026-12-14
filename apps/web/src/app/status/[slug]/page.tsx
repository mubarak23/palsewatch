import { Activity } from 'lucide-react';
import type { Metadata } from 'next';

// Public, server-rendered status page. Data fetching arrives in Phase 6.
export const revalidate = 30;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return { title: `Status · ${slug}` };
}

export default async function PublicStatusPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-6 px-4 py-10">
      <header className="flex items-center gap-2">
        <Activity className="size-5 text-status-up" aria-hidden />
        <h1 className="text-xl font-semibold">{slug}</h1>
      </header>
      <div className="rounded-lg border border-status-up/40 bg-status-up/10 px-4 py-5 text-lg font-medium text-status-up">
        All systems operational
      </div>
      <div className="flex min-h-48 items-center justify-center rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
        Monitors, 90-day uptime bars and incident history arrive in Phase 6.
      </div>
      <footer className="text-center text-xs text-muted-foreground">Powered by PulseWatch</footer>
    </main>
  );
}
