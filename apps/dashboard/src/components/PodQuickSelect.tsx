import { Pod } from '@/types/pod';
import { PodDeviceBadge } from './PodDeviceBadge';
import { Button } from '@/components/ui/button';
import { ChevronRight } from 'lucide-react';
import { usePodDevice } from '@/hooks/usePodDevices';

interface PodQuickSelectProps {
  pods: Pod[];
  onSelect: (pod: Pod) => void;
}

function PodQuickSelectItem({ pod, onSelect }: { pod: Pod; onSelect: (pod: Pod) => void }) {
  const device = usePodDevice(pod.id);

  return (
    <Button
      variant="outline"
      onClick={() => onSelect(pod)}
      className="w-full justify-between touch-target h-auto py-4 px-4 bg-card border-border hover:bg-secondary hover:border-primary/50 transition-all"
    >
      <div className="flex items-center gap-4">
        <span className="text-lg font-semibold text-foreground">{pod.name}</span>
        <PodDeviceBadge info={device} showBattery={false} />
      </div>
      <ChevronRight className="w-5 h-5 text-muted-foreground" />
    </Button>
  );
}

export function PodQuickSelect({ pods, onSelect }: PodQuickSelectProps) {
  return (
    <div className="space-y-3">
      {pods.map((pod) => (
        <PodQuickSelectItem key={pod.id} pod={pod} onSelect={onSelect} />
      ))}
    </div>
  );
}
