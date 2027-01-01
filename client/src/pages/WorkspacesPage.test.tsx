import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { configureStore } from '@reduxjs/toolkit';
import { readFileSync } from 'node:fs';
import { Provider } from 'react-redux';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import uiReducer from '@/store/uiSlice';
import { WorkspaceDetailPage } from '@/pages/WorkspaceDetailPage';
import { WorkspacesPage } from '@/pages/WorkspacesPage';
import { WorkspaceSwitcher } from '@/components/workspaces/WorkspaceSwitcher';
import { WorkspaceRequestError, type Workspace, type WorkspacePage } from '@/services/workspaceApi';

const mocks = vi.hoisted(() => ({
  listWorkspaces: vi.fn(),
  listAllWorkspaces: vi.fn(),
  getWorkspace: vi.fn(),
  createWorkspace: vi.fn(),
  updateWorkspace: vi.fn(),
  deleteWorkspace: vi.fn(),
  auth: { userId: 'user-1' },
}));

vi.mock('@/services/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/workspaceApi')>();
  return {
    ...actual,
    listWorkspaces: mocks.listWorkspaces,
    listAllWorkspaces: mocks.listAllWorkspaces,
    getWorkspace: mocks.getWorkspace,
    createWorkspace: mocks.createWorkspace,
    updateWorkspace: mocks.updateWorkspace,
    deleteWorkspace: mocks.deleteWorkspace,
  };
});

vi.mock('@/hooks/useAuth', () => ({
  authQueryKey: ['auth', 'current-user'],
  useAuth: () => ({ data: { id: mocks.auth.userId } }),
}));

const timestamp = '2026-12-27T10:00:00.000Z';
const alpha: Workspace = {
  id: 'workspace-alpha',
  name: 'Alpha Team',
  slug: 'alpha-team',
  description: 'Product design and delivery.',
  ownerId: 'user-1',
  createdAt: timestamp,
  updatedAt: timestamp,
  role: 'OWNER',
};
const beta: Workspace = {
  ...alpha,
  id: 'workspace-beta',
  name: 'Beta Operations',
  slug: 'beta-operations',
  description: 'Internal operations workspace.',
  role: 'ADMIN',
};
let workspaceRecords: Workspace[];
const initialViewportWidth = window.innerWidth;
const workspaceStyles = readFileSync('src/index.css', 'utf8');

function expectDialogViewportPosition(dialog: HTMLElement, widthClass: string) {
  for (const className of [
    'fixed',
    'left-1/2',
    'top-1/2',
    '-translate-x-1/2',
    '-translate-y-1/2',
    'max-h-[calc(100dvh-2rem)]',
    'overflow-y-auto',
    widthClass,
  ]) {
    expect(dialog.className).toContain(className);
  }
}

function renderRoutes(path = '/workspaces') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0, gcTime: 0 } },
  });
  const store = configureStore({ reducer: { ui: uiReducer } });
  const view = render(
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/workspaces" element={<WorkspacesPage />} />
            <Route path="/workspaces/:workspaceId" element={<WorkspaceDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
  return { ...view, queryClient, store };
}

function renderSwitcher(onNavigate?: () => void) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0, gcTime: 0 } },
  });
  const store = configureStore({ reducer: { ui: uiReducer } });
  const view = render(
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SwitcherHarness onNavigate={onNavigate} />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
  return { ...view, queryClient, store };
}

function wireWorkspaceApi() {
  mocks.listWorkspaces.mockImplementation(async (page = 1, limit = 20) => ({
    workspaces: workspaceRecords.slice((page - 1) * limit, page * limit),
    pagination: {
      page,
      limit,
      total: workspaceRecords.length,
      totalPages: Math.ceil(workspaceRecords.length / limit),
    },
  }));
  mocks.listAllWorkspaces.mockImplementation(async () => [...workspaceRecords]);
  mocks.getWorkspace.mockImplementation(async (id: string) => {
    const workspace = workspaceRecords.find((item) => item.id === id);
    if (!workspace) throw new WorkspaceRequestError('Not found', 404);
    return workspace;
  });
  mocks.createWorkspace.mockImplementation(async (input: { name: string; description: string }) => {
    const workspace: Workspace = {
      ...alpha,
      id: `workspace-${workspaceRecords.length + 1}`,
      slug: input.name.toLowerCase().replace(/\s+/g, '-'),
      name: input.name,
      description: input.description,
      role: 'OWNER',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    workspaceRecords = [workspace, ...workspaceRecords];
    return workspace;
  });
  mocks.updateWorkspace.mockImplementation(
    async (id: string, input: { name: string; description: string }) => {
      const updated = {
        ...workspaceRecords.find((item) => item.id === id)!,
        ...input,
        updatedAt: new Date().toISOString(),
      };
      workspaceRecords = workspaceRecords.map((item) => (item.id === id ? updated : item));
      return updated;
    },
  );
  mocks.deleteWorkspace.mockImplementation(async (id: string) => {
    workspaceRecords = workspaceRecords.filter((item) => item.id !== id);
  });
}

beforeEach(() => {
  cleanup();
  window.localStorage.clear();
  mocks.auth.userId = 'user-1';
  workspaceRecords = [alpha, beta];
  vi.clearAllMocks();
  wireWorkspaceApi();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: initialViewportWidth });
});

describe('workspace list and management', () => {
  it('keeps dialog centering intact while the open and close animations scale', () => {
    for (const animation of ['workspace-dialog-in', 'workspace-dialog-out']) {
      const keyframes = workspaceStyles.match(
        new RegExp(`@keyframes ${animation} \\{([\\s\\S]*?)\\n\\}`),
      )?.[1];
      expect(keyframes).toBeDefined();
      expect(keyframes).toContain('scale:');
      expect(keyframes).not.toMatch(/\btransform\s*:/);
    }
  });

  it('renders actual workspace fields and server-provided roles without fabricated counts', async () => {
    renderRoutes();
    expect(await screen.findByRole('heading', { name: 'My Workspaces' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Alpha Team' })).toBeInTheDocument();
    expect(screen.getByText('Product design and delivery.')).toBeInTheDocument();
    expect(screen.getByText('OWNER')).toBeInTheDocument();
    expect(screen.getByText('ADMIN')).toBeInTheDocument();
    expect(screen.getByText('2 workspaces available')).toBeInTheDocument();
    expect(screen.queryByText(/projects|members|activity/i)).not.toBeInTheDocument();
    expect(
      screen.getByRole('searchbox', { name: 'Search this page of workspaces' }),
    ).toBeInTheDocument();
  });

  it('wraps long unbroken descriptions inside shrinkable mobile cards', async () => {
    const longDescription = 'workspace-description'.repeat(24);
    workspaceRecords = [{ ...alpha, description: longDescription }];
    renderRoutes();

    const description = await screen.findByText(longDescription);
    const card = description.closest('.workspace-card-enter');
    expect(card).not.toBeNull();
    expect(card?.className).toContain('min-w-0');
    expect(description.className).toContain('[overflow-wrap:anywhere]');
  });

  it('shows skeletons while the API is pending, then renders returned records', async () => {
    let resolvePage: ((value: WorkspacePage) => void) | undefined;
    mocks.listWorkspaces.mockReturnValueOnce(
      new Promise((resolve) => {
        resolvePage = resolve;
      }),
    );
    renderRoutes();
    expect(screen.getByLabelText('Loading workspaces')).toBeInTheDocument();
    resolvePage?.({
      workspaces: [alpha],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    expect(await screen.findByRole('heading', { name: 'Alpha Team' })).toBeInTheDocument();
  });

  it('renders the empty state from an empty API response', async () => {
    workspaceRecords = [];
    renderRoutes();
    expect(await screen.findByRole('heading', { name: 'No workspaces yet' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create workspace' })).toBeInTheDocument();
  });

  it('offers retry after a service error and limits search to the loaded page', async () => {
    const user = userEvent.setup();
    mocks.listWorkspaces.mockRejectedValueOnce(new WorkspaceRequestError('Unavailable', 503));
    renderRoutes();
    expect(
      await screen.findByText('Workspace data is temporarily unavailable. Try again shortly.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Alpha Team' })).toBeInTheDocument();
    await user.type(
      screen.getByRole('searchbox', { name: 'Search this page of workspaces' }),
      'not on this page',
    );
    expect(screen.getByRole('heading', { name: 'No matches on this page' })).toBeInTheDocument();
    expect(screen.getByText(/Search only checks the currently loaded page/i)).toBeInTheDocument();
  });

  it('uses pagination metadata and loads the next server page', async () => {
    const user = userEvent.setup();
    workspaceRecords = Array.from({ length: 22 }, (_, index) => ({
      ...alpha,
      id: `workspace-${index}`,
      name: `Workspace ${index + 1}`,
      role: 'MEMBER',
    }));
    renderRoutes();
    expect(await screen.findByText('Page 1 of 2 · 22 workspaces')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'Workspace 21' })).toBeInTheDocument();
    expect(mocks.listWorkspaces).toHaveBeenCalledWith(2, 20);
    expect(screen.getByText('Page 2 of 2 · 22 workspaces')).toBeInTheDocument();
  });

  it('validates and creates a workspace once, displaying its server-returned OWNER role', async () => {
    const user = userEvent.setup();
    renderRoutes();
    await user.click(await screen.findByRole('button', { name: 'Create workspace' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create workspace' });
    expectDialogViewportPosition(dialog, 'w-[min(calc(100vw-2rem),32rem)]');
    await user.type(within(dialog).getByLabelText('Workspace name'), 'A');
    await user.click(within(dialog).getByRole('button', { name: 'Create workspace' }));
    expect(
      await within(dialog).findByText('Name must contain at least 2 characters.'),
    ).toBeInTheDocument();
    expect(mocks.createWorkspace).not.toHaveBeenCalled();

    await user.clear(within(dialog).getByLabelText('Workspace name'));
    await user.type(within(dialog).getByLabelText('Workspace name'), 'Research North');
    await user.type(within(dialog).getByLabelText(/^Description/), 'Research notes');
    await user.click(within(dialog).getByRole('button', { name: 'Create workspace' }));
    expect(await screen.findByText('Workspace created. You are its OWNER.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Research North' })).toBeInTheDocument();
    expect(screen.getAllByText('OWNER')).toHaveLength(2);
    expect(mocks.createWorkspace).toHaveBeenCalledTimes(1);
    expect(mocks.createWorkspace.mock.calls[0]?.[0]).toEqual({
      name: 'Research North',
      description: 'Research notes',
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the create dialog keyboard accessible at a mobile viewport and blocks duplicate submits', async () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    const user = userEvent.setup();
    let finishCreate: ((workspace: Workspace) => void) | undefined;
    mocks.createWorkspace.mockReturnValueOnce(
      new Promise((resolve) => {
        finishCreate = resolve;
      }),
    );
    renderRoutes();
    await user.click(await screen.findByRole('button', { name: 'Create workspace' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create workspace' });
    expect(dialog.className).toContain('w-[min(calc(100vw-2rem),32rem)]');
    expect(within(dialog).getByLabelText('Workspace name')).toHaveFocus();
    await user.type(within(dialog).getByLabelText('Workspace name'), 'Mobile workspace');
    const submit = within(dialog).getByRole('button', { name: 'Create workspace' });
    await user.click(submit);
    expect(await within(dialog).findByRole('button', { name: 'Creating…' })).toBeDisabled();
    expect(mocks.createWorkspace).toHaveBeenCalledTimes(1);
    const created = {
      ...alpha,
      id: 'workspace-mobile',
      name: 'Mobile workspace',
      role: 'OWNER' as const,
    };
    workspaceRecords = [created, ...workspaceRecords];
    finishCreate?.(created);
    expect(await screen.findByRole('heading', { name: 'Mobile workspace' })).toBeInTheDocument();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousWidth });
  });

  it('prefills editable fields and sends only name and description to PATCH', async () => {
    const user = userEvent.setup();
    renderRoutes();
    await screen.findByRole('heading', { name: 'Alpha Team' });
    await user.click(screen.getByRole('button', { name: 'Actions for Alpha Team' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit workspace' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit workspace' });
    expectDialogViewportPosition(dialog, 'w-[min(calc(100vw-2rem),32rem)]');
    expect(within(dialog).getByLabelText('Workspace name')).toHaveValue('Alpha Team');
    await user.clear(within(dialog).getByLabelText('Workspace name'));
    await user.type(within(dialog).getByLabelText('Workspace name'), 'Alpha Studio');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('heading', { name: 'Alpha Studio' })).toBeInTheDocument();
    expect(mocks.updateWorkspace).toHaveBeenCalledWith('workspace-alpha', {
      name: 'Alpha Studio',
      description: 'Product design and delivery.',
    });
  });

  it('requires delete confirmation, then removes the soft-deleted workspace from the active list', async () => {
    const user = userEvent.setup();
    renderRoutes();
    await screen.findByRole('heading', { name: 'Alpha Team' });
    await user.click(screen.getByRole('button', { name: 'Actions for Alpha Team' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete workspace' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Alpha Team?' });
    expectDialogViewportPosition(dialog, 'w-[min(calc(100vw-2rem),27rem)]');
    expect(
      within(dialog).getByText(/removed from your active workspace list/i),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(mocks.deleteWorkspace).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Actions for Alpha Team' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete workspace' }));
    const confirmation = await screen.findByRole('alertdialog', { name: 'Delete Alpha Team?' });
    await user.click(within(confirmation).getByRole('button', { name: 'Delete workspace' }));
    expect(
      await screen.findByText('Workspace removed from your active workspaces.'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Alpha Team' })).not.toBeInTheDocument(),
    );
    expect(mocks.deleteWorkspace).toHaveBeenCalledTimes(1);
    expect(mocks.deleteWorkspace.mock.calls[0]?.[0]).toBe('workspace-alpha');
  });

  it.each([
    ['OWNER', true, true],
    ['ADMIN', true, false],
    ['MANAGER', false, false],
    ['MEMBER', false, false],
  ] as const)(
    '%s sees only actions permitted by its workspace role',
    async (role, canEdit, canDelete) => {
      const user = userEvent.setup();
      workspaceRecords = [{ ...alpha, role }];
      renderRoutes();
      await screen.findByRole('heading', { name: 'Alpha Team' });
      if (!canEdit && !canDelete) {
        expect(
          screen.queryByRole('button', { name: 'Actions for Alpha Team' }),
        ).not.toBeInTheDocument();
        return;
      }
      await user.click(screen.getByRole('button', { name: 'Actions for Alpha Team' }));
      expect(await screen.findByRole('menuitem', { name: 'Edit workspace' })).toBeInTheDocument();
      expect(Boolean(screen.queryByRole('menuitem', { name: 'Delete workspace' }))).toBe(canDelete);
      expect(canEdit).toBe(true);
    },
  );

  it.each([
    [401, 'Your session has expired. Sign in again to continue.'],
    [403, 'You do not have permission to perform this action.'],
    [429, 'Too many requests. Wait a moment and try again.'],
    [503, 'Workspace data is temporarily unavailable. Try again shortly.'],
  ])('explains HTTP %s workspace list failures safely', async (status, expected) => {
    mocks.listWorkspaces.mockRejectedValueOnce(
      new WorkspaceRequestError('internal detail', status),
    );
    renderRoutes();
    expect(await screen.findByText(expected)).toBeInTheDocument();
    expect(screen.queryByText('internal detail')).not.toBeInTheDocument();
  });
});

describe('workspace details and account-scoped switcher', () => {
  it('shows actual detail data, role and future-module boundary', async () => {
    renderRoutes('/workspaces/workspace-alpha');
    expect(await screen.findByRole('heading', { name: 'Alpha Team' })).toBeInTheDocument();
    expect(screen.getByText('Product design and delivery.')).toBeInTheDocument();
    expect(screen.getByText('/alpha-team')).toBeInTheDocument();
    expect(
      screen.getByText(/Project and membership management are future modules/i),
    ).toBeInTheDocument();
    expect(mocks.getWorkspace).toHaveBeenCalledWith('workspace-alpha');
  });

  it('shows a not-found state for a workspace no longer available', async () => {
    mocks.getWorkspace.mockRejectedValueOnce(new WorkspaceRequestError('Not found', 404));
    renderRoutes('/workspaces/missing');
    expect(await screen.findByText('Workspace not found')).toBeInTheDocument();
  });

  it('validates a persisted workspace against the signed-in account data and switches only among authorized choices', async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    window.localStorage.setItem('worksync:user-1:active-workspace', 'workspace-not-authorized');
    renderSwitcher(onNavigate);
    expect(
      await screen.findByRole('button', { name: /Switch workspace, current Alpha Team, OWNER/i }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(window.localStorage.getItem('worksync:user-1:active-workspace')).toBe(alpha.id),
    );

    await user.click(screen.getByRole('button', { name: /Switch workspace, current Alpha Team/i }));
    await user.click(await screen.findByText('Beta Operations'));
    expect(window.localStorage.getItem('worksync:user-1:active-workspace')).toBe(beta.id);
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(
      await screen.findByRole('button', {
        name: /Switch workspace, current Beta Operations, ADMIN/i,
      }),
    ).toBeInTheDocument();
  });

  it('does not reuse a prior account selection or list cache after account identity changes', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const store = configureStore({ reducer: { ui: uiReducer } });
    window.localStorage.setItem('worksync:user-1:active-workspace', beta.id);
    const view = render(
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <SwitcherHarness />
          </MemoryRouter>
        </QueryClientProvider>
      </Provider>,
    );
    mocks.listAllWorkspaces.mockImplementation(async () =>
      mocks.auth.userId === 'user-1'
        ? [alpha, beta]
        : [{ ...alpha, id: 'user-two-space', name: 'User Two Space', role: 'MEMBER' }],
    );
    expect(await screen.findByRole('button', { name: /Beta Operations/ })).toBeInTheDocument();
    mocks.auth.userId = 'user-2';
    view.rerender(
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <SwitcherHarness />
          </MemoryRouter>
        </QueryClientProvider>
      </Provider>,
    );
    expect(
      await screen.findByRole('button', { name: /User Two Space, MEMBER/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Beta Operations')).not.toBeInTheDocument();
    expect(queryClient.getQueryData(['workspaces', 'user-2', 'all'])).toEqual([
      expect.objectContaining({ name: 'User Two Space' }),
    ]);
  });
});

function SwitcherHarness({ onNavigate }: { onNavigate?: () => void }) {
  const location = useLocation();
  return (
    <>
      <WorkspaceSwitcher compact={false} onNavigate={onNavigate} />
      <output aria-label="Current route">{location.pathname}</output>
    </>
  );
}
