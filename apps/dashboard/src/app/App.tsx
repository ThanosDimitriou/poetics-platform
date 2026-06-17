import { NavLink, Outlet } from 'react-router-dom';
import { ClipboardList, RadioTower, Settings, TabletSmartphone } from 'lucide-react';
import { useOrganizationId } from '@/app/organization-context';

const links = [
  { to: '/pods', label: 'Pods', icon: RadioTower },
  { to: '/devices', label: 'Devices', icon: TabletSmartphone },
  { to: '/setup-requests', label: 'Setup Requests', icon: ClipboardList },
  { to: '/settings', label: 'Settings', icon: Settings }
];

export function App() {
  const { allowedRole, displayName, isAuthenticated, memberships, operatorMode, organizationId, selectedOrganizationName, userEmail } = useOrganizationId();
  const visibleLinks = links.filter((link) => {
    if (link.to === '/devices') {
      return allowedRole === 'super_admin' || allowedRole === 'admin';
    }
    return true;
  });

  return (
    <div className="min-h-screen bg-transparent text-stone-50">
      <div className="mx-auto flex min-h-screen max-w-7xl flex-col px-4 py-6 sm:px-6 lg:px-8">
        <header className="mb-8 rounded-3xl border border-white/10 bg-white/5 p-6 shadow-glow backdrop-blur">
          <p className="text-xs uppercase tracking-[0.3em] text-amber-300/80">Poetics Platform</p>
          <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h1 className="text-3xl font-semibold text-stone-50">Owned dashboard foundation</h1>
              <p className="mt-2 max-w-2xl text-sm text-stone-300">
                Durable Supabase device state remains authoritative. Realtime is wired as the fast path for
                private pod channels, presence, telemetry, and command broadcast.
              </p>
              <div className="mt-4 flex flex-wrap gap-2 text-xs text-stone-300">
                <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1">
                  {isAuthenticated ? `Signed in: ${userEmail ?? 'unknown user'}` : 'Not signed in'}
                </span>
                <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1">
                  {selectedOrganizationName ?? (organizationId ? `Manual org: ${organizationId}` : 'No organization selected')}
                </span>
                <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1">
                  {displayName ?? 'Unknown operator'}
                </span>
                <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1">
                  {memberships.length} membership{memberships.length === 1 ? '' : 's'}
                </span>
                <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1">
                  {allowedRole ?? 'no role'} {operatorMode ? `· ${operatorMode}` : ''}
                </span>
              </div>
            </div>
            <nav className="flex flex-wrap gap-2">
              {visibleLinks.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  className={({ isActive }) =>
                    [
                      'inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm transition',
                      isActive
                        ? 'border-amber-400/70 bg-amber-400/15 text-amber-100'
                        : 'border-white/10 bg-black/20 text-stone-300 hover:border-white/30 hover:text-stone-50'
                    ].join(' ')
                  }
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </NavLink>
              ))}
            </nav>
          </div>
        </header>
        <main className="flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
}