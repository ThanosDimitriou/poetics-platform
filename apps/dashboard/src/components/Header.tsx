import { useState, useEffect } from 'react';
import { RealtimeHealthIndicator } from './RealtimeHealthIndicator';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { LogOut, Monitor, Smartphone, KeyRound, Settings, Shield, Building2 } from 'lucide-react';
import { OperatorMode } from '@/types/pod';
import { QrScannerDialog } from './QrScannerDialog';
import { PoeticsPodsSvg } from './PoeticsPodsSvg';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { supabase } from '@/integrations/supabase/client';

interface HeaderProps {
  isConnected: boolean;
  hasPendingUpdates: boolean;
  operatorName: string;
  operatorMode: OperatorMode;
  organizationName?: string;
  
  onLogout: () => void;
  isMobile?: boolean;
  onNavigateToSettings?: () => void;
  isPlatformOwner?: boolean;
}
export function Header({
  isConnected,
  hasPendingUpdates,
  operatorName,
  operatorMode,
  organizationName,
  onLogout,
  isMobile,
  onNavigateToSettings,
  isPlatformOwner,
}: HeaderProps) {
  const [scannerOpen, setScannerOpen] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const ModeIcon = operatorMode === 'central' ? Monitor : Smartphone;
  const modeLabel = operatorMode === 'central' ? 'Central' : 'Station';

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return;
      supabase
        .from('profiles')
        .select('avatar_url')
        .eq('id', user.id)
        .single()
        .then(({ data }) => {
          if (data?.avatar_url) setAvatarUrl(data.avatar_url);
        });
    });
  }, []);

  const initials = operatorName
    ? operatorName.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
    : '?';

  return <header className="sticky top-0 z-50 w-full bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 border-b border-border" style={{ paddingTop: 'max(env(safe-area-inset-top), 0.5rem)' }}>
      <div className="flex items-center justify-between h-16 px-4">
        <div className="items-center gap-[24px] flex flex-row">
          <PoeticsPodsSvg className="w-[120px] sm:w-[160px] h-auto" />

          <Badge variant="outline" className="hidden sm:flex items-center gap-1.5 text-xs font-medium">
            <ModeIcon className="w-3 h-3" />
            {modeLabel}
          </Badge>
        </div>

        <div className="items-center gap-2 flex flex-row sm:gap-[24px]">
          <RealtimeHealthIndicator
            isConnected={isConnected}
            hasPendingUpdates={hasPendingUpdates}
          />

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setScannerOpen(true)}
            className="text-muted-foreground hover:text-foreground"
            title="Enter booking code to check in guest"
          >
            <KeyRound className="w-4 h-4" />
            {!isMobile && <span className="ml-2">Check-in</span>}
          </Button>


          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="relative h-8 w-8 rounded-full p-0 mr-2 hover:ring-2 hover:ring-primary/50 hover:ring-offset-2 hover:ring-offset-background transition-all">
                <Avatar className="h-8 w-8">
                  <AvatarImage src={avatarUrl || undefined} />
                  <AvatarFallback className="text-xs">{initials}</AvatarFallback>
                </Avatar>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>
                <div className="flex flex-col space-y-1">
                  <p className="text-sm font-medium">{operatorName}</p>
                  <p className="text-xs text-muted-foreground">
                    {organizationName && <>{organizationName} · </>}
                    <span className="capitalize">{operatorMode} operator</span>
                  </p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onNavigateToSettings}>
                <Settings className="w-4 h-4 mr-2" />
                Settings
              </DropdownMenuItem>
              {isPlatformOwner && (
                <>
                  <DropdownMenuItem
                    onClick={() => {
                      localStorage.removeItem('poetics_active_org');
                      window.location.reload();
                    }}
                  >
                    <Building2 className="w-4 h-4 mr-2" />
                    Switch organization
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { window.location.href = '/platform'; }}>
                    <Shield className="w-4 h-4 mr-2" />
                    Platform
                  </DropdownMenuItem>
                </>
              )}

              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onLogout} className="text-destructive focus:text-destructive">
                <LogOut className="w-4 h-4 mr-2" />
                Log out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <QrScannerDialog open={scannerOpen} onOpenChange={setScannerOpen} />
    </header>;
}