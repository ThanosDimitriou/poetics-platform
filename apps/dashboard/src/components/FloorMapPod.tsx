import { memo } from 'react';
import { Pod } from '@/types/pod';
import { cn } from '@/lib/utils';
import { PodDeviceBadge } from './PodDeviceBadge';
import { PodCountdownBadge } from './PodCountdownBadge';
import { usePodCountdown } from '@/hooks/usePodCountdown';
import { usePodPlayback } from '@/hooks/usePodPlayback';
import { usePodDevice } from '@/hooks/usePodDevices';
import { GripVertical } from 'lucide-react';

interface FloorMapPodProps {
  pod: Pod;
  x: number;
  y: number;
  editMode: boolean;
  isDragging: boolean;
  isSelected: boolean;
  /** When set, the marker is sized to represent its real footprint to scale. */
  scaleMarkers: boolean;
  footprintWPct: number;
  footprintHPct: number;
  onDragStart: () => void;
  onClick: () => void;
}

function FloorMapPodImpl({
  pod,
  x,
  y,
  editMode,
  isDragging,
  isSelected,
  scaleMarkers,
  footprintWPct,
  footprintHPct,
  onDragStart,
  onClick
}: FloorMapPodProps) {
  const isError = pod.status === 'Error';
  const countdown = usePodCountdown(pod);
  const playback = usePodPlayback(pod);
  const device = usePodDevice(pod.id);

  return (
    <div
      className={cn(
        "absolute transform -translate-x-1/2 -translate-y-1/2 touch-none",
        // No layout transitions while dragging — keep it pinned to the cursor
        !isDragging && "transition-[left,top] duration-150 ease-out",
        editMode && "cursor-grab active:cursor-grabbing",
        isDragging && "z-50 scale-110",
        !editMode && "cursor-pointer hover:scale-105 hover:z-10"
      )}
      style={{
        left: `${x}%`,
        top: `${y}%`,
        willChange: isDragging ? 'left, top' : undefined,
        // Size the wrapper to the real-world footprint (% of the map container).
        width: scaleMarkers ? `${footprintWPct}%` : undefined,
        height: scaleMarkers ? `${footprintHPct}%` : undefined,
        minWidth: scaleMarkers ? 56 : undefined,
        minHeight: scaleMarkers ? 44 : undefined,
      }}
      onMouseDown={(e) => {
        if (editMode) {
          e.preventDefault();
          onDragStart();
        }
      }}
      onTouchStart={() => {
        if (editMode) {
          onDragStart();
        }
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <div
        className={cn(
          "relative rounded-lg border-2 bg-card shadow-lg overflow-hidden",
          scaleMarkers
            ? "w-full h-full flex flex-col items-center justify-center px-1.5 py-1"
            : "px-3 py-2 min-w-[100px]",
          "text-center",
          isError && "border-destructive bg-destructive/10",
          !isError && !isSelected && "border-border",
          editMode && !isSelected && "border-primary/50",
          isSelected && "border-primary ring-2 ring-primary/40"
        )}
      >
        {/* Drag handle indicator in edit mode */}
        {editMode && (
          <div className="absolute -top-1 -left-1 p-0.5 rounded bg-primary text-primary-foreground">
            <GripVertical className="w-3 h-3" />
          </div>
        )}

        {/* Pod name */}
        <h4 className="text-sm font-semibold text-foreground truncate max-w-full">
          {pod.name}
        </h4>

        {/* Headset connection indicator */}
        <div className="flex items-center justify-center gap-1 mt-1">
          <PodDeviceBadge info={device} showBattery={false} />
        </div>

        {/* Experience name from live device state */}
        {playback?.isActive && playback.experienceName && !editMode && (
          <p className="text-xs text-muted-foreground mt-1 truncate max-w-full">
            {playback.experienceName}
            {!playback.verified && <span className="text-[hsl(var(--launch-pending))]"> · unverified</span>}
          </p>
        )}

        {/* Countdown timer */}
        {countdown && !editMode && (
          <div className="mt-1">
            <PodCountdownBadge countdown={countdown} variant="badge" />
          </div>
        )}
      </div>
    </div>
  );
}

export const FloorMapPod = memo(FloorMapPodImpl, (prev, next) => (
  prev.pod === next.pod &&
  prev.x === next.x &&
  prev.y === next.y &&
  prev.editMode === next.editMode &&
  prev.isDragging === next.isDragging &&
  prev.isSelected === next.isSelected &&
  prev.scaleMarkers === next.scaleMarkers &&
  prev.footprintWPct === next.footprintWPct &&
  prev.footprintHPct === next.footprintHPct
  // onDragStart/onClick captures pod.id which is stable
));
