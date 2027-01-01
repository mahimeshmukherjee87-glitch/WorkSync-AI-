import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { navigationItems } from '@/components/layout/navigation';
import uiReducer, { toggleSidebar } from '@/store/uiSlice';
import { Sidebar } from '@/components/layout/Sidebar';

vi.mock('@/components/workspaces/WorkspaceSwitcher', () => ({
  WorkspaceSwitcher: () => null,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  window.localStorage.clear();
});

function NavigationControls() {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  return (
    <div>
      <output aria-label="Current route">{pathname}</output>
      <button type="button" onClick={() => navigate('/settings')}>
        Navigate to settings programmatically
      </button>
      <button type="button" onClick={() => navigate(-1)}>
        Go back
      </button>
      <button type="button" onClick={() => navigate(1)}>
        Go forward
      </button>
    </div>
  );
}

function renderSidebar(path = '/dashboard', collapsed = false) {
  const store = configureStore({ reducer: { ui: uiReducer } });
  if (collapsed) store.dispatch(toggleSidebar());

  const view = render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <Sidebar />
        <NavigationControls />
      </MemoryRouter>
    </Provider>,
  );

  return { ...view, store };
}

function mockNavigationRects() {
  const routeOffsets: Record<string, number> = {
    '/dashboard': 24,
    '/workspaces': 68,
    '/projects': 112,
    '/tasks': 156,
    '/team': 236,
    '/chat': 280,
    '/calendar': 324,
    '/documents': 368,
    '/ai/planner': 448,
    '/ai/assistant': 492,
    '/analytics': 572,
    '/notifications': 616,
    '/settings': 660,
  };
  const groupOffsetByRoute: Record<string, number> = {
    '/dashboard': 1,
    '/workspaces': 1,
    '/projects': 1,
    '/tasks': 1,
    '/team': 2,
    '/chat': 2,
    '/calendar': 2,
    '/documents': 2,
    '/ai/planner': 3,
    '/ai/assistant': 3,
    '/analytics': 4,
    '/notifications': 4,
    '/settings': 4,
  };

  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.classList.contains('sidebar-nav-content')) {
      const compact = this.closest('.sidebar-shell')?.getAttribute('data-collapsed') === 'true';
      return new DOMRect(0, 0, compact ? 52 : 228, 720);
    }
    if (this instanceof HTMLAnchorElement) {
      const path = this.getAttribute('href') ?? '';
      const compact = this.closest('.sidebar-shell')?.getAttribute('data-collapsed') === 'true';
      const compactOffset = compact ? (groupOffsetByRoute[path] ?? 0) * 16 : 0;
      return new DOMRect(0, (routeOffsets[path] ?? 0) - compactOffset, compact ? 52 : 228, 40);
    }
    return new DOMRect(0, 0, 0, 0);
  });
}

describe('sidebar navigation indicator and tooltips', () => {
  it('measures one shared indicator from the Router active link and moves it between routes', async () => {
    mockNavigationRects();
    const user = userEvent.setup();
    renderSidebar('/dashboard');

    const dashboardLink = screen.getByRole('link', { name: 'Dashboard' });
    const indicator = screen.getByTestId('active-navigation-indicator');
    expect(dashboardLink).toHaveAttribute('aria-current', 'page');
    expect(indicator).toHaveAttribute('data-visible', 'true');
    expect(indicator.style.transform).toBe('translate3d(0px, 24px, 0px)');
    expect(screen.getAllByTestId('active-navigation-indicator')).toHaveLength(1);

    await user.click(screen.getByRole('link', { name: 'Projects' }));
    expect(await screen.findByRole('link', { name: 'Projects' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await waitFor(() => expect(indicator.style.transform).toBe('translate3d(0px, 112px, 0px)'));

    await user.click(screen.getByRole('link', { name: 'AI assistant' }));
    expect(await screen.findByRole('link', { name: 'AI assistant' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await waitFor(() => expect(indicator.style.transform).toBe('translate3d(0px, 492px, 0px)'));
    expect(screen.getAllByTestId('active-navigation-indicator')).toHaveLength(1);
  });

  it('aligns on direct routes and updates for programmatic and history navigation', async () => {
    mockNavigationRects();
    const user = userEvent.setup();
    render(
      <Provider store={configureStore({ reducer: { ui: uiReducer } })}>
        <MemoryRouter initialEntries={['/dashboard', '/projects']} initialIndex={1}>
          <Sidebar />
          <NavigationControls />
        </MemoryRouter>
      </Provider>,
    );

    const indicator = screen.getByTestId('active-navigation-indicator');
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page');
    expect(indicator.style.transform).toBe('translate3d(0px, 112px, 0px)');

    await user.click(screen.getByRole('button', { name: 'Go back' }));
    expect(await screen.findByRole('link', { name: 'Dashboard' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await waitFor(() => expect(indicator.style.transform).toBe('translate3d(0px, 24px, 0px)'));

    await user.click(screen.getByRole('button', { name: 'Navigate to settings programmatically' }));
    expect(await screen.findByRole('link', { name: 'Settings' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await waitFor(() => expect(indicator.style.transform).toBe('translate3d(0px, 660px, 0px)'));

    await user.click(screen.getByRole('button', { name: 'Go back' }));
    expect(await screen.findByRole('link', { name: 'Dashboard' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await user.click(screen.getByRole('button', { name: 'Go forward' }));
    expect(await screen.findByRole('link', { name: 'Settings' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('hides the indicator for an unmatched route', () => {
    renderSidebar('/missing-page');
    expect(screen.queryByTestId('active-navigation-indicator')).not.toBeInTheDocument();
    expect(screen.getAllByRole('link').every((link) => !link.hasAttribute('aria-current'))).toBe(
      true,
    );
  });

  it('keeps every navigation label available as an accessible name when collapsed', () => {
    renderSidebar('/dashboard', true);

    for (const item of navigationItems) {
      expect(screen.getByRole('link', { name: item.label })).toHaveAttribute(
        'aria-label',
        item.label,
      );
    }
  });

  it('repositions the shared indicator when the sidebar collapses and expands', async () => {
    mockNavigationRects();
    const user = userEvent.setup();
    renderSidebar('/projects');
    const indicator = screen.getByTestId('active-navigation-indicator');

    expect(indicator.style.transform).toBe('translate3d(0px, 112px, 0px)');
    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    await waitFor(() => expect(indicator.style.transform).toBe('translate3d(0px, 96px, 0px)'));
    await user.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    await waitFor(() => expect(indicator.style.transform).toBe('translate3d(0px, 112px, 0px)'));
  });

  it('keeps compact links named and shows a portal tooltip on keyboard focus', async () => {
    const user = userEvent.setup();
    renderSidebar('/dashboard', true);

    const dashboardLink = screen.getByRole('link', { name: 'Dashboard' });
    expect(dashboardLink).toHaveAttribute('aria-label', 'Dashboard');
    expect(dashboardLink).not.toHaveAttribute('title');

    dashboardLink.focus();
    await user.tab();

    const tooltip = await screen.findByRole('tooltip', { name: 'Workspaces' });
    expect(tooltip).toBeInTheDocument();
    expect(tooltip.closest('nav')).toBeNull();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('opens a pointer tooltip and closes it after route navigation', async () => {
    const user = userEvent.setup();
    renderSidebar('/dashboard', true);
    const projectLink = screen.getByRole('link', { name: 'Projects' });

    await user.hover(projectLink);
    expect(await screen.findByRole('tooltip', { name: 'Projects' })).toBeInTheDocument();

    await user.unhover(projectLink);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    await user.hover(projectLink);
    expect(await screen.findByRole('tooltip', { name: 'Projects' })).toBeInTheDocument();

    await user.click(projectLink);
    expect(await screen.findByRole('link', { name: 'Projects' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('closes a collapsed tooltip when the sidebar expands', async () => {
    const user = userEvent.setup();
    renderSidebar('/dashboard', true);
    const dashboardLink = screen.getByRole('link', { name: 'Dashboard' });

    await user.hover(dashboardLink);
    expect(await screen.findByRole('tooltip', { name: 'Dashboard' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('does not show custom tooltips while expanded', () => {
    renderSidebar('/dashboard');
    const projectLink = screen.getByRole('link', { name: 'Projects' });
    projectLink.focus();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(projectLink).not.toHaveAttribute('title');
  });
});
