import { Battery, BatteryCharging, Wifi, WifiOff, Glasses } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PodDeviceInfo } from '@/hooks/usePodDevices';

interface Props {
  info: PodDeviceInfo | null;
  className?: string;
  showBattery?: boolean;
}

export function PodDeviceBadge({ info, className, showBattery = true }: Props) {
  // Not paired
  if (!info) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-md border border-border/60 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground/70',
          className
        )}
        title="No headset paired"
      >
        <Glasses className="w-3 h-3" />
        Unpaired
      </span>
    );
  }

  const { telemetry, isOnline } = info;
  const battery = telemetry?.battery_percent;
  const lowBattery = battery != null && battery <= 20;
  const BatteryIcon = telemetry?.is_charging ? BatteryCharging : Battery;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[10px] font-medium',
        isOnline
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500'
          : 'border-border/60 text-muted-foreground',
        className
      )}
      title={isOnline ? 'Headset online' : 'Headset offline'}
    >
      {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3 opacity-70" />}
      <span>{isOnline ? 'Online' : 'Offline'}</span>
      {showBattery && battery != null && (
        <span className={cn('inline-flex items-center gap-0.5 pl-1 border-l border-current/20', lowBattery && 'text-destructive')}>
          <BatteryIcon className="w-3 h-3" />
          {battery}%
        </span>
      )}
    </span>
  );
}
