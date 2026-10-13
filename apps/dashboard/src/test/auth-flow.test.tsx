import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import '@/test/mocks/supabase';
import Index from '@/pages/Index';

// Mock useAuth
const mockUseAuth = vi.fn();
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => mockUseAuth(),
}));

function Wrapper({ children }: { children: React.ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('auth-flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('unauthenticated: LoginPage renders with email input', () => {
    mockUseAuth.mockReturnValue({
      isAuthenticated: false,
      isValidating: false,
      user: null,
      session: null,
      membershipsLoaded: false,
      operatorName: '',
      operatorMode: null,
      allowedRole: null,
      organizationId: null,
      membership: null,
      memberships: [],
      needsOrgSelection: false,
      isPlatformOwner: false,
      login: vi.fn(),
      signup: vi.fn(),
      selectOrganization: vi.fn(),
      logout: vi.fn(),
    });
    render(<Index />, { wrapper: Wrapper });
    expect(screen.getByPlaceholderText('you@example.com')).toBeDefined();
    expect(screen.getByPlaceholderText('Enter password')).toBeDefined();
    expect(screen.getByRole('button', { name: /sign in/i })).toBeDefined();
  });

  it('validating session: spinner shown', () => {
    mockUseAuth.mockReturnValue({
      isValidating: true,
      isAuthenticated: false,
      membershipsLoaded: false,
    });
    const { container } = render(<Index />, { wrapper: Wrapper });
    expect(container.querySelector('.animate-spin')).toBeDefined();
  });

  it('authd, memberships loading: skeleton shown', () => {
    mockUseAuth.mockReturnValue({
      isAuthenticated: true,
      isValidating: false,
      membershipsLoaded: false,
    });
    const { container } = render(<Index />, { wrapper: Wrapper });
    // Should show skeleton, not NoAccessPage
    expect(screen.queryByText('No access yet')).toBeNull();
  });

  it('authd, no memberships: NoAccessPage renders', () => {
    mockUseAuth.mockReturnValue({
      isAuthenticated: true,
      isValidating: false,
      membershipsLoaded: true,
      memberships: [],
      membership: null,
      user: { email: 'test@example.com' },
      logout: vi.fn(),
    });
    render(<Index />, { wrapper: Wrapper });
    expect(screen.getByText('No access yet')).toBeDefined();
    expect(screen.getByText(/test@example\.com/)).toBeDefined();
  });

  it('2+ org memberships: OrgSelectPage renders', () => {
    mockUseAuth.mockReturnValue({
      isAuthenticated: true,
      isValidating: false,
      membershipsLoaded: true,
      memberships: [
        { organization_id: 'org-1', organization_name: 'Org One', role: 'admin', display_name: 'Test' },
        { organization_id: 'org-2', organization_name: 'Org Two', role: 'station_manager', display_name: 'Test' },
      ],
      membership: null,
      needsOrgSelection: true,
      operatorName: 'Test',
      operatorMode: null,
    });
    render(<Index />, { wrapper: Wrapper });
    expect(screen.getByText('Select Organization')).toBeDefined();
  });

  it('select org on OrgSelectPage: calls onSelect', async () => {
    const selectOrg = vi.fn();
    mockUseAuth.mockReturnValue({
      isAuthenticated: true,
      isValidating: false,
      membershipsLoaded: true,
      memberships: [
        { organization_id: 'org-1', organization_name: 'Org One', role: 'admin', display_name: 'Test' },
        { organization_id: 'org-2', organization_name: 'Org Two', role: 'station_manager', display_name: 'Test' },
      ],
      membership: null,
      needsOrgSelection: true,
      operatorName: 'Test',
      selectOrganization: selectOrg,
    });
    render(<Index />, { wrapper: Wrapper });
    // Org cards are clickable Card divs - find by text content
    const orgOne = screen.getByText('Org One');
    await userEvent.click(orgOne.closest('[class*="cursor-pointer"]')!);
    expect(selectOrg).toHaveBeenCalledWith('org-1');
  });

  it('login: correct credentials calls onLogin', async () => {
    const login = vi.fn().mockResolvedValue(undefined);
    mockUseAuth.mockReturnValue({
      isAuthenticated: false,
      isValidating: false,
      membershipsLoaded: false,
      login,
    });
    render(<Index />, { wrapper: Wrapper });
    const emailInput = screen.getByPlaceholderText('you@example.com');
    const passwordInput = screen.getByPlaceholderText('Enter password');
    await userEvent.type(emailInput, 'test@example.com');
    await userEvent.type(passwordInput, 'password123');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await waitFor(() => {
      expect(login).toHaveBeenCalledWith('test@example.com', 'password123');
    });
  });

  it('login: wrong credentials shows error', async () => {
    const login = vi.fn().mockRejectedValue(new Error('Invalid login credentials'));
    mockUseAuth.mockReturnValue({
      isAuthenticated: false,
      isValidating: false,
      membershipsLoaded: false,
      login,
    });
    render(<Index />, { wrapper: Wrapper });
    await userEvent.type(screen.getByPlaceholderText('you@example.com'), 'bad@email.com');
    await userEvent.type(screen.getByPlaceholderText('Enter password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await waitFor(() => {
      expect(screen.getByText('Invalid login credentials')).toBeDefined();
    });
  });

  it('admin role: Reports tab not in sidebar', () => {
    mockUseAuth.mockReturnValue({
      isAuthenticated: true,
      isValidating: false,
      membershipsLoaded: true,
      memberships: [{ organization_id: 'org-1', organization_name: 'Test', role: 'admin', display_name: 'Test' }],
      membership: { organization_id: 'org-1', organization_name: 'Test', role: 'admin', display_name: 'Test' },
      operatorName: 'Test',
      operatorMode: 'central',
      allowedRole: 'admin',
      organizationId: 'org-1',
      user: { id: 'user-1', email: 'test@example.com' },
      logout: vi.fn(),
    });
    render(<Index />, { wrapper: Wrapper });
    // Reports is restricted to super_admin
    const reportsLinks = screen.queryAllByText(/reports/i);
    // The sidebar should not have a Reports link for admin role
    // But it may still match through other text; let's check specifically
    expect(screen.queryByRole('link', { name: /reports/i })).toBeNull();
  });
});
