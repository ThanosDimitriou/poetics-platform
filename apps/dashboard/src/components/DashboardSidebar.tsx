import { Button } from '@/components/ui/button';
import { LayoutGrid, Map, CalendarClock, CalendarDays, Film, PanelLeftClose, PanelLeft, BarChart3, Users, Settings, Boxes, MonitorPlay } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

type LayoutMode = 'floormap' | 'timeslots' | 'control' | 'events' | 'experiences' | 'reports' | 'guests' | 'devices' | 'settings';
type AllowedRole = 'super_admin' | 'admin' | 'station_manager';

interface DashboardSidebarProps {
  layoutMode: LayoutMode;
  onLayoutModeChange: (mode: LayoutMode) => void;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  operatorMode?: 'central' | 'station';
  allowedRole?: AllowedRole;
}

const layoutButtons: {value: LayoutMode;label: string;icon: typeof LayoutGrid;}[] = [
{ value: 'timeslots', label: 'Timeslots', icon: CalendarClock },
{ value: 'control', label: 'Control Center', icon: MonitorPlay },
{ value: 'events', label: 'Events', icon: CalendarDays },
{ value: 'experiences', label: 'Experiences', icon: Film },
{ value: 'floormap', label: 'Floor Map', icon: Map },
{ value: 'devices', label: 'Pods', icon: Boxes },
{ value: 'guests', label: 'Guests', icon: Users },
{ value: 'reports', label: 'Reports', icon: BarChart3 },
{ value: 'settings', label: 'Settings', icon: Settings }];


const stationAllowedModes: LayoutMode[] = ['timeslots', 'floormap', 'guests'];

export function DashboardSidebar({
  layoutMode,
  onLayoutModeChange,
  collapsed,
  onCollapsedChange,
  operatorMode = 'central',
  allowedRole = 'station_manager',
}: DashboardSidebarProps) {
  const visibleButtons = operatorMode === 'station'
    ? layoutButtons.filter(b => stationAllowedModes.includes(b.value))
    : layoutButtons.filter(b => allowedRole === 'super_admin' || b.value !== 'reports');
  if (collapsed) {
    return (
      <div className="w-14 flex-shrink-0 bg-card border-r border-border flex flex-col items-center">
        <div className="w-full p-3 border-b border-border flex items-center justify-center">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onCollapsedChange(false)}
            className="h-9 w-9 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/50">
            <PanelLeft className="w-4 h-4" />
          </Button>
        </div>

        <div className="flex flex-col gap-1 pt-3 px-2 w-full items-center">
          {visibleButtons.map(({ value, label, icon: Icon }) =>
            <Tooltip key={value} delayDuration={0}>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => onLayoutModeChange(value)}
                  className={cn(
                    "h-9 w-9 rounded-lg transition-colors",
                    layoutMode === value ?
                    "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground" :
                    "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                  )}>
                  <Icon className="w-4 h-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={8}>
                {label}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>);

  }

  return (
    <div className="w-64 flex-shrink-0 bg-card border-r border-border flex flex-col">
      {/* Header with collapse button */}
      <div className="p-4 border-b border-border flex items-center justify-between">
        <span className="text-sm font-medium text-foreground">Apps</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onCollapsedChange(true)}
          className="h-8 w-8 p-0">

          <PanelLeftClose className="w-4 h-4" />
        </Button>
      </div>

      <div className="p-4 space-y-6 overflow-y-auto flex-1">
        <div className="space-y-1">
          <div className="flex flex-col gap-2">
            {visibleButtons.map(({ value, label, icon: Icon }) =>
            <Button
              key={value}
              variant="ghost"
              size="sm"
              onClick={() => onLayoutModeChange(value)}
              className={cn(
                "justify-start gap-2 transition-all text-xs px-3 h-9",
                layoutMode === value ?
                "bg-primary text-primary-foreground" :
                "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
              )}>

                <Icon className="w-4 h-4" />
                {label}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>);

}