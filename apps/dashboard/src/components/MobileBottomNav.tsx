import { CalendarClock, CalendarDays, Film, Map as MapIcon, BarChart3, Users, Settings } from 'lucide-react';
import { cn } from '@/lib/utils';

type LayoutMode = 'floormap' | 'timeslots' | 'control' | 'events' | 'experiences' | 'reports' | 'guests' | 'devices' | 'settings';
type AllowedRole = 'super_admin' | 'admin' | 'station_manager';

interface MobileBottomNavProps {
  layoutMode: LayoutMode;
  onLayoutModeChange: (mode: LayoutMode) => void;
  operatorMode?: 'central' | 'station';
  allowedRole?: AllowedRole;
}

const navItems: { value: LayoutMode; label: string; icon: typeof CalendarClock }[] = [
  { value: 'timeslots', label: 'Timeslots', icon: CalendarClock },
  { value: 'events', label: 'Events', icon: CalendarDays },
  { value: 'experiences', label: 'Experiences', icon: Film },
  { value: 'guests', label: 'Guests', icon: Users },
  { value: 'reports', label: 'Reports', icon: BarChart3 },
  { value: 'settings', label: 'Settings', icon: Settings },
];

const stationAllowedModes: LayoutMode[] = ['timeslots', 'guests'];

export function MobileBottomNav({ layoutMode, onLayoutModeChange, operatorMode = 'central', allowedRole = 'station_manager' }: MobileBottomNavProps) {
  const visibleItems = operatorMode === 'station'
    ? navItems.filter(item => stationAllowedModes.includes(item.value))
    : navItems.filter(item => allowedRole === 'super_admin' || item.value !== 'reports');
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 bg-card/95 backdrop-blur border-t border-border" style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 0.25rem)' }}>
      <div className="flex items-center justify-around h-14">
        {visibleItems.map(({ value, label, icon: Icon }) => {
          const active = layoutMode === value;
          return (
            <button
              key={value}
              onClick={() => onLayoutModeChange(value)}
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 flex-1 h-full transition-colors',
                active ? 'text-primary' : 'text-muted-foreground'
              )}
            >
              <Icon className={cn('w-5 h-5', active && 'scale-110')} />
              <span className="text-[10px] font-medium">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
