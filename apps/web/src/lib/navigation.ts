import { Activity, Bell, LayoutDashboard, type LucideIcon, Settings, Siren } from 'lucide-react';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Monitors', href: '/monitors', icon: Activity },
  { label: 'Incidents', href: '/incidents', icon: Siren },
  { label: 'Alerts', href: '/alerts', icon: Bell },
  { label: 'Settings', href: '/settings', icon: Settings },
];

/** A nav item is active on its own path and on any nested path (e.g. /monitors/123). */
export function isNavItemActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Title shown in the topbar for the current dashboard route. */
export function getPageTitle(pathname: string): string {
  const segments = pathname.split('/').filter(Boolean);
  const [section, id, action] = segments;

  if (section === 'monitors') {
    if (id === 'new') return 'New monitor';
    if (id && action === 'edit') return 'Edit monitor';
    if (id) return 'Monitor details';
  }
  if (section === 'incidents' && id) return 'Incident details';

  const item = NAV_ITEMS.find((n) => isNavItemActive(pathname, n.href));
  return item?.label ?? 'PulseWatch';
}
