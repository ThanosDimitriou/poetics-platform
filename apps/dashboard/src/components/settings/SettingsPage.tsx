import { useState, useEffect } from 'react';
import { cn } from '@/lib/utils';
import { FileText, Bell, Users, UserCircle, Clapperboard } from 'lucide-react';
import { ConsentEditor } from '@/components/ConsentEditor';
import { NotificationSettings } from './NotificationSettings';
import { TeamManagement } from './TeamManagement';
import { AccountSettings } from './AccountSettings';
import { IntroVideoSettings } from './IntroVideoSettings';

type SettingsTab = 'account' | 'compliance' | 'notifications' | 'team' | 'playback';

const VALID_TABS: SettingsTab[] = ['account', 'compliance', 'notifications', 'team', 'playback'];
const STORAGE_KEY = 'poetics:settings:activeTab';

interface SettingsPageProps {
  isSuperAdmin?: boolean;
  organizationId?: string | null;
  currentUserId?: string | null;
}

function readInitialTab(): SettingsTab {
  if (typeof window === 'undefined') return 'account';
  const hash = window.location.hash.replace('#', '') as SettingsTab;
  if (VALID_TABS.includes(hash)) return hash;
  const stored = window.sessionStorage.getItem(STORAGE_KEY) as SettingsTab | null;
  if (stored && VALID_TABS.includes(stored)) return stored;
  return 'account';
}

export function SettingsPage({ isSuperAdmin, organizationId, currentUserId }: SettingsPageProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(readInitialTab);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, activeTab);
      if (window.location.hash.replace('#', '') !== activeTab) {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${activeTab}`);
      }
    } catch {
      // Ignore storage/history write failures and keep the UI state local.
    }
  }, [activeTab]);

  // Admins (non-super) only see Account + Notifications
  const isAdminOnly = !isSuperAdmin;

  const tabs: { value: SettingsTab; label: string; icon: typeof FileText; show: boolean }[] = [
    { value: 'account', label: 'Account', icon: UserCircle, show: true },
    { value: 'team', label: 'Team', icon: Users, show: !!isSuperAdmin },
    { value: 'compliance', label: 'Compliance', icon: FileText, show: !isAdminOnly },
    { value: 'playback', label: 'Intro Videos', icon: Clapperboard, show: true },
    { value: 'notifications', label: 'Notifications', icon: Bell, show: true },
  ];

  const visibleTabs = tabs.filter(t => t.show);

  return (
    <div className="flex flex-col sm:flex-row gap-6 h-full">
      <nav className="flex sm:flex-col gap-1 sm:w-48 shrink-0 border-b sm:border-b-0 sm:border-r border-border pb-3 sm:pb-0 sm:pr-4">
        {visibleTabs.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            onClick={() => setActiveTab(value)}
            className={cn(
              "flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors text-left",
              activeTab === value
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:text-foreground hover:bg-muted"
            )}
          >
            <Icon className="w-4 h-4" />
            {label}
          </button>
        ))}
      </nav>

      <div className="flex-1 min-w-0">
        {activeTab === 'account' && <AccountSettings />}
        {activeTab === 'team' && organizationId && currentUserId && (
          <TeamManagement organizationId={organizationId} currentUserId={currentUserId} />
        )}
        {activeTab === 'compliance' && <ConsentEditor />}
        {activeTab === 'playback' && <IntroVideoSettings />}
        {activeTab === 'notifications' && <NotificationSettings />}
      </div>
    </div>
  );
}

