import { useState, useCallback } from 'react';
import { Pod, OperatorMode, SetupRequest } from '@/types/pod';
import { PodCard, NextReservation, CompletedSetup } from './PodCard';
import { GripVertical } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ReorderablePodGridProps {
  pods: Pod[];
  onPodClick: (pod: Pod) => void;
  onReorder: (podId: string, newIndex: number) => void;
  operatorMode: OperatorMode;
  getRequestsForPod: (podId: string) => SetupRequest[];
  getNextReservationForPod?: (podId: string) => NextReservation | null;
  getCompletedSetupForPod: (podId: string) => CompletedSetup | null;
}

export function ReorderablePodGrid({
  pods,
  onPodClick,
  onReorder,
  operatorMode,
  getRequestsForPod,
  getNextReservationForPod,
  getCompletedSetupForPod,
}: ReorderablePodGridProps) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const handleDragStart = useCallback((e: React.DragEvent, podId: string) => {
    setDraggedId(podId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', podId);
  }, []);

  const handleDragEnd = useCallback(() => {
    setDraggedId(null);
    setDragOverId(null);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, podId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (podId !== draggedId) {
      setDragOverId(podId);
    }
  }, [draggedId]);

  const handleDragLeave = useCallback(() => {
    setDragOverId(null);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent, targetPodId: string) => {
    e.preventDefault();
    const draggedPodId = e.dataTransfer.getData('text/plain');
    
    if (draggedPodId && draggedPodId !== targetPodId) {
      const targetIndex = pods.findIndex(p => p.id === targetPodId);
      if (targetIndex !== -1) {
        onReorder(draggedPodId, targetIndex);
      }
    }
    
    setDraggedId(null);
    setDragOverId(null);
  }, [pods, onReorder]);

  const isCentralMode = operatorMode === 'central';

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 auto-rows-fr">
      {pods.map((pod) => (
        <div
          key={pod.id}
          draggable={isCentralMode}
          onDragStart={(e) => handleDragStart(e, pod.id)}
          onDragEnd={handleDragEnd}
          onDragOver={(e) => handleDragOver(e, pod.id)}
          onDragLeave={handleDragLeave}
          onDrop={(e) => handleDrop(e, pod.id)}
          className={cn(
            "relative group",
            isCentralMode && "cursor-move",
            draggedId === pod.id && "opacity-50",
            dragOverId === pod.id && "ring-2 ring-primary ring-offset-2 ring-offset-background rounded-lg"
          )}
        >
          {/* Drag handle indicator for central mode */}
          {isCentralMode && (
            <div className="absolute -left-1 top-1/2 -translate-y-1/2 z-10 opacity-0 group-hover:opacity-100 transition-opacity">
              <div className="bg-muted rounded-l-md px-1 py-2">
                <GripVertical className="w-4 h-4 text-muted-foreground" />
              </div>
            </div>
          )}
          
          <PodCard
            pod={pod}
            onClick={() => onPodClick(pod)}
            operatorMode={operatorMode}
            setupRequests={getRequestsForPod(pod.id)}
            nextReservation={getNextReservationForPod ? getNextReservationForPod(pod.id) : null}
            completedSetup={getCompletedSetupForPod(pod.id)}
          />
        </div>
      ))}
    </div>
  );
}
