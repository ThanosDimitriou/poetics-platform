import { useMemo, useState, useEffect, DragEvent } from 'react';
import { Pod } from '@/types/pod';
import { TimeslotConfig, TimeslotReservation, BlockedSlot } from '@/hooks/useTimeslots';
import { cn } from '@/lib/utils';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { X, Trash2, Plus, Ban, UserPlus, Euro, Rocket, Timer } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Experience } from '@/hooks/useExperiences';
import { usePodCountdown } from '@/hooks/usePodCountdown';
import { toast } from 'sonner';
import { schedulingErrorMessage } from '@/lib/schedulingErrors';

interface TimelineViewProps {
  pods: Pod[];
  config: TimeslotConfig;
  reservations: TimeslotReservation[];
  blockedSlots: BlockedSlot[];
  experiences: Experience[];
  onAssignmentChange: (reservationId: string, podId: string, timeslot: string | null) => Promise<void>;
  onUpdateReservation: (id: string, updates: { guest_name?: string; film?: string }) => Promise<void>;
  onDeleteReservation: (id: string) => Promise<void>;
  onAddReservation: (guestName: string, film: string) => Promise<{ id: string } | null>;
  onMoveAssignment?: (reservationId: string, fromPodId: string, toPodId: string, newTimeslot: string) => Promise<void>;
  onBlockSlot: (podId: string, timeslot: string) => Promise<void>;
  onUnblockSlot: (podId: string, timeslot: string) => Promise<void>;
  isCentralMode: boolean;
  onRequestSetup?: (podId: string, guestName: string, film: string) => void;
  onUpdateAssignmentPrice?: (assignmentId: string, price: number | null) => Promise<void>;
  onLaunch?: (podId: string, guestName: string, film: string) => void;
}

interface TimelineSlot {
  time: string;
  label: string;
}

function generateTimelineSlots(config: TimeslotConfig): TimelineSlot[] {
  const slots: TimelineSlot[] = [];
  const [startHour, startMin] = config.startTime.split(':').map(Number);
  const [endHour, endMin] = config.endTime.split(':').map(Number);
  
  let currentMinutes = startHour * 60 + startMin;
  let endMinutes = endHour * 60 + endMin;
  
  // Handle overnight schedules (e.g., 20:00 to 01:00)
  if (endMinutes <= currentMinutes) {
    endMinutes += 24 * 60; // Add 24 hours to end time
  }
  
  while (currentMinutes < endMinutes) {
    // Normalize hours for display (wrap around midnight)
    const displayHours = Math.floor(currentMinutes / 60) % 24;
    const mins = currentMinutes % 60;
    const slotStart = `${displayHours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
    
    const nextMinutes = currentMinutes + config.slotDurationMinutes;
    const nextDisplayHours = Math.floor(nextMinutes / 60) % 24;
    const nextMins = nextMinutes % 60;
    const slotEnd = `${nextDisplayHours.toString().padStart(2, '0')}:${nextMins.toString().padStart(2, '0')}`;
    
    slots.push({
      time: `${slotStart}-${slotEnd}`,
      label: slotStart,
    });
    currentMinutes = nextMinutes;
  }
  
  return slots;
}

// Generate consistent colors for reservations based on film
function getReservationColor(film: string): string {
  const colors = [
    'bg-blue-500/80 hover:bg-blue-500',
    'bg-emerald-500/80 hover:bg-emerald-500',
    'bg-amber-500/80 hover:bg-amber-500',
    'bg-purple-500/80 hover:bg-purple-500',
    'bg-rose-500/80 hover:bg-rose-500',
    'bg-cyan-500/80 hover:bg-cyan-500',
    'bg-orange-500/80 hover:bg-orange-500',
    'bg-indigo-500/80 hover:bg-indigo-500',
  ];
  
  // No film assigned - use a neutral gray
  if (!film) {
    return 'bg-muted-foreground/60 hover:bg-muted-foreground/80';
  }
  
  let hash = 0;
  for (let i = 0; i < film.length; i++) {
    hash = film.charCodeAt(i) + ((hash << 5) - hash);
  }
  
  return colors[Math.abs(hash) % colors.length];
}

// Check if a timeslot is currently active
function isSlotActive(slotTime: string): boolean {
  const match = slotTime.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
  if (!match) return false;
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const startMin = parseInt(match[1]) * 60 + parseInt(match[2]);
  const endMin = parseInt(match[3]) * 60 + parseInt(match[4]);
  return nowMin >= startMin && nowMin < endMin;
}

// Small live countdown for timeline cells — driven by device telemetry (source of truth).
function CellCountdown({ pod }: { pod: Pod }) {
  const countdown = usePodCountdown(pod);
  if (!countdown) return null;

  const { remainingSeconds, isOvertime, isWarning } = countdown;
  const abs = Math.abs(remainingSeconds);
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  const formatted = `${isOvertime ? '+' : ''}${mins}:${secs.toString().padStart(2, '0')}`;

  return (
    <div className={cn(
      "flex items-center gap-0.5 mt-0.5 text-[10px] font-mono tabular-nums",
      isOvertime ? "text-red-200" : isWarning ? "text-yellow-200" : "text-white/80"
    )}>
      <Timer className="w-2.5 h-2.5" />
      {formatted}
    </div>
  );
}

export function TimelineView({ 
  pods, 
  config, 
  reservations,
  blockedSlots,
  experiences,
  onAssignmentChange,
  onUpdateReservation,
  onDeleteReservation,
  onAddReservation,
  onMoveAssignment,
  onBlockSlot,
  onUnblockSlot,
  isCentralMode,
  onRequestSetup,
  onUpdateAssignmentPrice,
  onLaunch,
}: TimelineViewProps) {
  const [draggedReservation, setDraggedReservation] = useState<{
    reservation: TimeslotReservation;
    sourcePodId: string | null;
    sourceTimeslot: string | null;
  } | null>(null);
  const [dragOverCell, setDragOverCell] = useState<{ podId: string; timeslot: string } | null>(null);
  
  // State for editing
  const [editingCell, setEditingCell] = useState<{ podId: string; timeslot: string } | null>(null);
  const [newGuestName, setNewGuestName] = useState('');
  const [newFilm, setNewFilm] = useState('');
  const [editingPrice, setEditingPrice] = useState('');

  // Catch at the user-action boundary, after the whole action succeeds. Failed
  // writes keep editors open and never continue to follow-up destructive writes.
  const perform = async (action: () => Promise<void>) => {
    try { await action(); }
    catch (error) { toast.error(schedulingErrorMessage(error)); }
  };

  const timelineSlots = useMemo(() => generateTimelineSlots(config), [config]);
  const sortedPods = useMemo(() => [...pods].sort((a, b) => a.sort_order - b.sort_order), [pods]);

  // Build a map of podId -> timeslot -> { reservation, assignment } for quick lookups
  const assignmentMap = useMemo(() => {
    const map: Record<string, Record<string, { reservation: TimeslotReservation; assignment: { id: string; ticket_price: number | null } }>> = {};
    
    reservations.forEach(reservation => {
      reservation.assignments.forEach(assignment => {
        if (!map[assignment.pod_id]) {
          map[assignment.pod_id] = {};
        }
        map[assignment.pod_id][assignment.timeslot] = {
          reservation,
          assignment: { id: assignment.id, ticket_price: assignment.ticket_price }
        };
      });
    });
    
    return map;
  }, [reservations]);

  // Find unassigned reservations (those with no assignments at all)
  const unassignedReservations = useMemo(() => {
    return reservations.filter(r => r.assignments.length === 0);
  }, [reservations]);

  // Build a set of blocked slots for quick lookup
  const blockedSlotSet = useMemo(() => {
    const set = new Set<string>();
    blockedSlots.forEach(bs => set.add(`${bs.pod_id}-${bs.timeslot}`));
    return set;
  }, [blockedSlots]);

  const isSlotBlocked = (podId: string, timeslot: string): boolean => {
    return blockedSlotSet.has(`${podId}-${timeslot}`);
  };

  const handleDragStart = (
    e: DragEvent<HTMLDivElement>, 
    reservation: TimeslotReservation,
    sourcePodId: string | null = null,
    sourceTimeslot: string | null = null
  ) => {
    if (!isCentralMode) return;
    
    e.dataTransfer.effectAllowed = 'move';
    setDraggedReservation({ reservation, sourcePodId, sourceTimeslot });
  };

  const handleDragEnd = () => {
    setDraggedReservation(null);
    setDragOverCell(null);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>, podId: string, timeslot: string) => {
    if (!isCentralMode || !draggedReservation) return;
    
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverCell({ podId, timeslot });
  };

  const handleDragLeave = () => {
    setDragOverCell(null);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>, targetPodId: string, targetTimeslot: string) => {
    e.preventDefault();
    if (!draggedReservation || !isCentralMode) return;

    const { reservation, sourcePodId, sourceTimeslot } = draggedReservation;
    
    // Check if target slot is already taken by another reservation
    const existing = assignmentMap[targetPodId]?.[targetTimeslot];
    if (existing && existing.reservation.id !== reservation.id) {
      toast.error('That slot is occupied. Choose another slot.');
      setDraggedReservation(null);
      setDragOverCell(null);
      return;
    }

    await perform(async () => {
      if (sourcePodId && sourceTimeslot) {
        if (!onMoveAssignment) throw new Error('Moving assignments is unavailable. Refresh and try again.');
        await onMoveAssignment(reservation.id, sourcePodId, targetPodId, targetTimeslot);
      } else {
        await onAssignmentChange(reservation.id, targetPodId, targetTimeslot);
      }
    });
    
    setDraggedReservation(null);
    setDragOverCell(null);
  };

  const getSlotData = (podId: string, timeslot: string): { reservation: TimeslotReservation; assignment: { id: string; ticket_price: number | null } } | undefined => {
    return assignmentMap[podId]?.[timeslot];
  };

  const isDropTarget = (podId: string, timeslot: string): boolean => {
    return dragOverCell?.podId === podId && dragOverCell?.timeslot === timeslot;
  };

  const canDropAt = (podId: string, timeslot: string): boolean => {
    if (!draggedReservation) return false;
    const existing = assignmentMap[podId]?.[timeslot];
    return !existing || existing.reservation.id === draggedReservation.reservation.id;
  };

  const handleRemoveFromSlot = async (reservation: TimeslotReservation, podId: string) => {
    await perform(async () => {
      await onAssignmentChange(reservation.id, podId, null);
      setEditingCell(null);
    });
  };

  const handleAddToEmptySlot = async (podId: string, timeslot: string) => {
    const guestName = newGuestName.trim() || 'Walk-in';
    
    await perform(async () => {
      const result = await onAddReservation(guestName, newFilm);
      if (!result) throw new Error('Could not create the reservation.');
      await onAssignmentChange(result.id, podId, timeslot);
      setNewGuestName('');
      setNewFilm('');
      setEditingCell(null);
    });
  };

  const openEditPopover = (podId: string, timeslot: string, slotData?: { reservation: TimeslotReservation; assignment: { id: string; ticket_price: number | null } }) => {
    if (!isCentralMode) return;
    setEditingCell({ podId, timeslot });
    if (slotData) {
      setNewGuestName(slotData.reservation.guest_name);
      setNewFilm(slotData.reservation.film || '');
      setEditingPrice(slotData.assignment.ticket_price?.toString() || '');
    } else {
      setNewGuestName('');
      setNewFilm(experiences.length === 1 ? experiences[0].name : '');
      setEditingPrice('');
    }
  };

  // Get effective price for display
  const getEffectivePrice = (assignmentPrice: number | null): number => {
    return assignmentPrice ?? config.defaultTicketPrice;
  };

  return (
    <TooltipProvider>
      <div className="space-y-4">
        {/* Unassigned reservations pool */}
        {unassignedReservations.length > 0 && (
          <div className="p-4 rounded-lg bg-secondary/50 border border-border">
            <h4 className="text-sm font-medium text-muted-foreground mb-3">
              Unassigned Reservations ({unassignedReservations.length})
            </h4>
            <div className="flex flex-wrap gap-2">
              {unassignedReservations.map((reservation) => (
                <Popover key={reservation.id}>
                  <PopoverTrigger asChild>
                    <div
                      draggable={isCentralMode}
                      onDragStart={(e) => handleDragStart(e, reservation)}
                      onDragEnd={handleDragEnd}
                      className={cn(
                        "px-3 py-2 rounded-md text-white text-sm font-medium shadow-sm relative group",
                        getReservationColor(reservation.film),
                        isCentralMode && "cursor-grab active:cursor-grabbing"
                      )}
                    >
                      <div className="font-semibold">{reservation.guest_name}</div>
                      <div className="text-xs opacity-80">
                        {reservation.film || <em>No film</em>}
                      </div>
                    </div>
                  </PopoverTrigger>
                  {isCentralMode && (
                    <PopoverContent className="w-64 p-3" align="start">
                      <div className="space-y-3">
                        <div className="font-medium text-sm">Edit Reservation</div>
                        <Input
                          value={reservation.guest_name}
                          onChange={(e) => { const value = e.target.value; void perform(() => onUpdateReservation(reservation.id, { guest_name: value })); }}
                          placeholder="Guest name"
                          className="h-8 text-sm"
                        />
                        <Select
                          value={reservation.film || '__none__'}
                          onValueChange={(value) => { void perform(() => onUpdateReservation(reservation.id, { film: value === '__none__' ? '' : value })); }}
                        >
                          <SelectTrigger className="h-8 text-sm">
                            <SelectValue placeholder="Select film" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__none__">
                              <em>No film</em>
                            </SelectItem>
                            {experiences.map((exp) => (
                              <SelectItem key={exp.id} value={exp.name}>
                                {exp.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          variant="destructive"
                          size="sm"
                          className="w-full"
                          onClick={() => perform(() => onDeleteReservation(reservation.id))}
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          Delete Reservation
                        </Button>
                      </div>
                    </PopoverContent>
                  )}
                </Popover>
              ))}
            </div>
          </div>
        )}

        {/* Timeline grid */}
        <div className="rounded-lg border border-border overflow-hidden bg-background w-full">
          <div className="overflow-x-auto w-full" style={{ maxWidth: 'calc(100vw - 2rem)' }}>
            <div className="min-w-max">
              {/* Header row with pod names */}
              <div className="flex border-b border-border bg-muted/50 sticky top-0 z-10">
                <div className="w-20 flex-shrink-0 p-3 border-r border-border font-semibold text-sm text-muted-foreground">
                  Time
                </div>
                {sortedPods.map((pod) => (
                  <div 
                    key={pod.id}
                    className="flex-1 min-w-[120px] p-3 border-r border-border last:border-r-0 font-semibold text-sm text-center text-foreground"
                  >
                    {pod.name}
                  </div>
                ))}
              </div>

              {/* Timeline rows */}
              {timelineSlots.map((slot, index) => (
                <div 
                  key={slot.time}
                  className={cn(
                    "flex border-b border-border last:border-b-0",
                    index % 2 === 0 ? "bg-background" : "bg-muted/20"
                  )}
                >
                  {/* Time label */}
                  <div className="w-20 flex-shrink-0 p-2 border-r border-border text-xs font-medium text-muted-foreground flex items-center justify-center">
                    {slot.label}
                  </div>

                  {/* Pod columns */}
                  {sortedPods.map((pod) => {
                    const slotData = getSlotData(pod.id, slot.time);
                    const reservation = slotData?.reservation;
                    const assignment = slotData?.assignment;
                    const isTarget = isDropTarget(pod.id, slot.time);
                    const canDrop = canDropAt(pod.id, slot.time);
                    const isEditing = editingCell?.podId === pod.id && editingCell?.timeslot === slot.time;
                    const isBlocked = isSlotBlocked(pod.id, slot.time);

                    return (
                      <div
                        key={`${pod.id}-${slot.time}`}
                        className={cn(
                          "flex-1 min-w-[120px] p-1 border-r border-border last:border-r-0 min-h-[52px] transition-colors",
                          isTarget && canDrop && !isBlocked && "bg-primary/20 ring-2 ring-primary ring-inset",
                          isTarget && (!canDrop || isBlocked) && "bg-destructive/20 ring-2 ring-destructive ring-inset",
                          !reservation && !isBlocked && isCentralMode && "hover:bg-muted/40 cursor-pointer",
                          isBlocked && "bg-muted/60"
                        )}
                        onDragOver={(e) => !isBlocked && handleDragOver(e, pod.id, slot.time)}
                        onDragLeave={handleDragLeave}
                        onDrop={(e) => !isBlocked && handleDrop(e, pod.id, slot.time)}
                      >
                        {isBlocked ? (
                          // Blocked slot
                          <Popover open={isEditing} onOpenChange={(open) => {
                            if (open) {
                              setEditingCell({ podId: pod.id, timeslot: slot.time });
                            } else {
                              setEditingCell(null);
                            }
                          }}>
                            <PopoverTrigger asChild>
                              <div className={cn(
                                "w-full h-full min-h-[44px] rounded px-2 py-1.5 flex items-center justify-center bg-muted/80 border border-dashed border-muted-foreground/30",
                                isCentralMode && "cursor-pointer hover:bg-muted"
                              )}>
                                <div className="flex items-center gap-1.5 text-muted-foreground">
                                  <Ban className="h-3.5 w-3.5" />
                                  <span className="text-xs font-medium">Not Available</span>
                                </div>
                              </div>
                            </PopoverTrigger>
                            {isCentralMode && (
                              <PopoverContent className="w-56 p-3" align="start">
                                <div className="space-y-3">
                                  <div className="font-medium text-sm flex justify-between items-center">
                                    Blocked Slot
                                    <span className="text-xs text-muted-foreground">{slot.time}</span>
                                  </div>
                                  <p className="text-sm text-muted-foreground">
                                    This slot is marked as not available.
                                  </p>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="w-full"
                                    onClick={() => perform(async () => {
                                      await onUnblockSlot(pod.id, slot.time);
                                      setEditingCell(null);
                                    })}
                                  >
                                    <X className="h-4 w-4 mr-2" />
                                    Unblock Slot
                                  </Button>
                                </div>
                              </PopoverContent>
                            )}
                          </Popover>
                        ) : reservation ? (
                          <Popover open={isEditing} onOpenChange={(open) => {
                            if (open) {
                              openEditPopover(pod.id, slot.time, slotData);
                            } else {
                              setEditingCell(null);
                            }
                          }}>
                            <PopoverTrigger asChild>
                              <div
                                draggable={isCentralMode}
                                onDragStart={(e) => handleDragStart(e, reservation, pod.id, slot.time)}
                                onDragEnd={handleDragEnd}
                                className={cn(
                                  "w-full h-full min-h-[44px] rounded px-2 py-1.5 text-white transition-all",
                                  getReservationColor(reservation.film),
                                  isCentralMode && "cursor-pointer hover:scale-[1.02] hover:shadow-md",
                                  draggedReservation?.reservation.id === reservation.id && "opacity-50"
                                )}
                              >
                                <div className="font-semibold text-xs truncate">
                                  {reservation.guest_name}
                                </div>
                                <div className="text-[10px] opacity-80 truncate">
                                  {reservation.film || <em>No film</em>}
                                </div>
                                {assignment && (
                                  <div className="text-[10px] opacity-80 flex items-center gap-0.5 mt-0.5">
                                    <Euro className="h-2.5 w-2.5" />
                                    {getEffectivePrice(assignment.ticket_price).toFixed(2)}
                                  </div>
                                )}
                                {isSlotActive(slot.time) && (
                                  <CellCountdown pod={pod} />
                                )}
                              </div>
                            </PopoverTrigger>
                            {isCentralMode && (
                              <PopoverContent className="w-64 p-3" align="start">
                                <div className="space-y-3">
                                  <div className="font-medium text-sm flex justify-between items-center">
                                    Edit Slot
                                    <span className="text-xs text-muted-foreground">{slot.time}</span>
                                  </div>
                                  <Input
                                    defaultValue={reservation.guest_name}
                                    onBlur={(e) => {
                                      if (e.target.value !== reservation.guest_name) {
                                        const value = e.target.value;
                                        void perform(() => onUpdateReservation(reservation.id, { guest_name: value }));
                                      }
                                    }}
                                    placeholder="Guest name"
                                    className="h-8 text-sm"
                                  />
                                  <Select
                                    value={reservation.film || '__none__'}
                                    onValueChange={(value) => { void perform(() => onUpdateReservation(reservation.id, { film: value === '__none__' ? '' : value })); }}
                                  >
                                    <SelectTrigger className="h-8 text-sm">
                                      <SelectValue placeholder="Select film" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="__none__">
                                        <em>No film</em>
                                      </SelectItem>
                                      {experiences.map((exp) => (
                                        <SelectItem key={exp.id} value={exp.name}>
                                          {exp.name}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                  {assignment && onUpdateAssignmentPrice && (
                                    <div className="space-y-1">
                                      <Label className="text-xs flex items-center gap-1">
                                        <Euro className="h-3 w-3" />
                                        Ticket Price
                                      </Label>
                                      <Input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={editingPrice}
                                        onChange={(e) => setEditingPrice(e.target.value)}
                                        onBlur={async (e) => {
                                          const newPrice = e.target.value ? parseFloat(e.target.value) : null;
                                          if (newPrice !== assignment.ticket_price) {
                                            await perform(() => onUpdateAssignmentPrice(assignment.id, newPrice));
                                          }
                                        }}
                                        placeholder={config.defaultTicketPrice.toFixed(2)}
                                        className="h-8 text-sm"
                                      />
                                      <p className="text-[10px] text-muted-foreground">
                                        Leave empty to use default (€{config.defaultTicketPrice.toFixed(2)})
                                      </p>
                                    </div>
                                  )}
                                  <div className="flex gap-2">
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="flex-1"
                                      onClick={() => handleRemoveFromSlot(reservation, pod.id)}
                                    >
                                      <X className="h-4 w-4 mr-1" />
                                      Unassign
                                    </Button>
                                    <Button
                                      variant="destructive"
                                      size="sm"
                                      className="flex-1"
                                      onClick={() => perform(async () => {
                                        await onDeleteReservation(reservation.id);
                                        setEditingCell(null);
                                      })}
                                    >
                                      <Trash2 className="h-4 w-4 mr-1" />
                                      Delete
                                    </Button>
                                  </div>
                                  {onRequestSetup && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="w-full"
                                      onClick={() => {
                                        onRequestSetup(pod.id, reservation.guest_name, reservation.film || '');
                                        setEditingCell(null);
                                      }}
                                    >
                                      <UserPlus className="h-4 w-4 mr-2" />
                                      Request Setup
                                    </Button>
                                  )}
                                  {onLaunch && reservation.film && (
                                    <Button
                                      size="sm"
                                      className="w-full"
                                      onClick={() => {
                                        onLaunch(pod.id, reservation.guest_name, reservation.film);
                                        setEditingCell(null);
                                      }}
                                    >
                                      <Rocket className="h-4 w-4 mr-2" />
                                      Launch
                                    </Button>
                                  )}
                                </div>
                              </PopoverContent>
                            )}
                          </Popover>
                        ) : (
                          isCentralMode && (
                            <Popover open={isEditing} onOpenChange={(open) => {
                              if (open) {
                                openEditPopover(pod.id, slot.time);
                              } else {
                                setEditingCell(null);
                                setNewGuestName('');
                                setNewFilm('');
                              }
                            }}>
                              <PopoverTrigger asChild>
                                <div className="w-full h-full min-h-[44px] flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity">
                                  <Plus className="h-4 w-4 text-muted-foreground" />
                                </div>
                              </PopoverTrigger>
                              <PopoverContent className="w-64 p-3" align="start">
                                <div className="space-y-3">
                                  <div className="font-medium text-sm flex justify-between items-center">
                                    Add to Slot
                                    <span className="text-xs text-muted-foreground">{slot.time}</span>
                                  </div>
                                  <Input
                                    value={newGuestName}
                                    onChange={(e) => setNewGuestName(e.target.value)}
                                    placeholder="Guest name (optional)"
                                    className="h-8 text-sm"
                                    autoFocus
                                  />
                                  <Select
                                    value={newFilm || '__none__'}
                                    onValueChange={(value) => setNewFilm(value === '__none__' ? '' : value)}
                                  >
                                    <SelectTrigger className="h-8 text-sm">
                                      <SelectValue placeholder="Select film" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="__none__">
                                        <em>No film</em>
                                      </SelectItem>
                                      {experiences.map((exp) => (
                                        <SelectItem key={exp.id} value={exp.name}>
                                          {exp.name}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                  <Button
                                    size="sm"
                                    className="w-full"
                                    onClick={() => handleAddToEmptySlot(pod.id, slot.time)}
                                  >
                                    <Plus className="h-4 w-4 mr-2" />
                                    Add Reservation
                                  </Button>
                                  <div className="border-t border-border pt-3">
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="w-full text-muted-foreground"
                                      onClick={() => perform(async () => {
                                        await onBlockSlot(pod.id, slot.time);
                                        setEditingCell(null);
                                      })}
                                    >
                                      <Ban className="h-4 w-4 mr-2" />
                                      Mark as Not Available
                                    </Button>
                                  </div>
                                </div>
                              </PopoverContent>
                            </Popover>
                          )
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Legend */}
        <div className="text-xs text-muted-foreground">
          {isCentralMode ? (
            <span>💡 Click slots to edit • Drag to move • Click empty slots to add</span>
          ) : (
            <span>View-only mode. Switch to Central mode to make changes.</span>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
