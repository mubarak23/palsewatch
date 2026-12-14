import { act, fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useUiStore } from '@/stores/ui-store';
import { AppSidebar } from './app-sidebar';
import { getInitials } from './user-menu';

vi.mock('next/navigation', () => ({ usePathname: () => '/monitors/abc' }));

function renderSidebar() {
  return render(
    <TooltipProvider>
      <AppSidebar statusPageSlug="demo-a1b2" />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  act(() => useUiStore.setState({ sidebarCollapsed: false }));
});

describe('AppSidebar', () => {
  it('marks the current section as active', () => {
    renderSidebar();
    expect(screen.getByRole('link', { name: 'Monitors' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');
  });

  it('links to the public status page in a new tab', () => {
    renderSidebar();
    const link = screen.getByRole('link', { name: /view status page/i });
    expect(link).toHaveAttribute('href', '/status/demo-a1b2');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('collapses to an icon rail and keeps links accessible by name', () => {
    renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));

    expect(useUiStore.getState().sidebarCollapsed).toBe(true);
    expect(screen.queryByText('Monitors')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Monitors' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
  });
});

describe('getInitials', () => {
  it.each([
    ['Demo User', 'DU'],
    ['ada', 'A'],
    ['  Grace  Brewster Hopper ', 'GH'],
    ['', '?'],
  ])('%j → %s', (name, initials) => {
    expect(getInitials(name)).toBe(initials);
  });
});
