 import { useMemo } from 'react';
 import { Pod } from '@/types/pod';
 import { TimeslotConfig, TimeslotReservation, BlockedSlot } from '@/hooks/useTimeslots';
 import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
 import { Button } from '@/components/ui/button';
 import { Download, Users, Ban, Euro, Calendar } from 'lucide-react';
 import { format } from 'date-fns';
 
interface SessionSummaryProps {
  reservations: TimeslotReservation[];
  blockedSlots: BlockedSlot[];
  pods: Pod[];
  config: TimeslotConfig;
  eventName?: string;
  eventDate?: string;
}
 
 interface SummaryStats {
   totalFilledSlots: number;
   totalBlockedSlots: number;
   totalRevenue: number;
   byPod: { podName: string; filledSlots: number; revenue: number }[];
 }
 
 export function SessionSummary({ reservations, blockedSlots, pods, config, eventName, eventDate }: SessionSummaryProps) {
  const stats = useMemo<SummaryStats>(() => {
    const eventPodIds = new Set(pods.map(p => p.id));
    const byPodMap = new Map<string, { podName: string; filledSlots: number; revenue: number }>();
    
    // Initialize pod map
    pods.forEach(pod => {
      byPodMap.set(pod.id, { podName: pod.name, filledSlots: 0, revenue: 0 });
    });
    
    let totalFilledSlots = 0;
    let totalRevenue = 0;
    
    // Count filled slots and revenue — only for pods in this event
    reservations.forEach(reservation => {
      reservation.assignments.forEach(assignment => {
        if (!eventPodIds.has(assignment.pod_id)) return;
        const effectivePrice = assignment.ticket_price ?? config.defaultTicketPrice;
        totalFilledSlots++;
        totalRevenue += effectivePrice;
        
        const podStats = byPodMap.get(assignment.pod_id);
        if (podStats) {
          podStats.filledSlots++;
          podStats.revenue += effectivePrice;
        }
      });
    });

    // Only count blocked slots for pods in this event
    const relevantBlockedSlots = blockedSlots.filter(b => eventPodIds.has(b.pod_id));
    
    return {
      totalFilledSlots,
      totalBlockedSlots: relevantBlockedSlots.length,
      totalRevenue,
      byPod: Array.from(byPodMap.values()).filter(p => p.filledSlots > 0),
    };
  }, [reservations, blockedSlots, pods, config]);
 
   const handleExport = () => {
     const rows: string[] = [];
     
     // Header
     rows.push('Guest Name,Film,Pod,Timeslot,Price');
     
     // Build pod lookup
     const podLookup = new Map(pods.map(p => [p.id, p.name]));
     
     // Data rows
     reservations.forEach(reservation => {
       reservation.assignments.forEach(assignment => {
         const effectivePrice = assignment.ticket_price ?? config.defaultTicketPrice;
         const podName = podLookup.get(assignment.pod_id) || 'Unknown';
         rows.push(
           `"${reservation.guest_name}","${reservation.film}","${podName}","${assignment.timeslot}",${effectivePrice.toFixed(2)}`
         );
       });
     });
     
     // Total row
     rows.push(`TOTAL,,,${stats.totalFilledSlots} slots,€${stats.totalRevenue.toFixed(2)}`);
     
     // Create and download CSV
     const csvContent = rows.join('\n');
     const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
     const url = URL.createObjectURL(blob);
     const link = document.createElement('a');
     link.setAttribute('href', url);
     link.setAttribute('download', `${eventName ? eventName.replace(/[^a-zA-Z0-9]/g, '-') : 'session'}-${eventDate || format(new Date(), 'yyyy-MM-dd')}.csv`);
     link.style.visibility = 'hidden';
     document.body.appendChild(link);
     link.click();
     document.body.removeChild(link);
     URL.revokeObjectURL(url);
   };
 
   return (
     <div className="space-y-4">
       {/* Summary Cards */}
       <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
         <Card className="bg-secondary/50">
           <CardHeader className="pb-2">
             <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
               <Users className="h-4 w-4" />
               Filled Slots
             </CardTitle>
           </CardHeader>
           <CardContent>
             <div className="text-2xl font-bold text-foreground">
               {stats.totalFilledSlots}
             </div>
           </CardContent>
         </Card>
 
         <Card className="bg-secondary/50">
           <CardHeader className="pb-2">
             <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
               <Ban className="h-4 w-4" />
               Blocked Slots
             </CardTitle>
           </CardHeader>
           <CardContent>
             <div className="text-2xl font-bold text-foreground">
               {stats.totalBlockedSlots}
             </div>
           </CardContent>
         </Card>
 
         <Card className="bg-secondary/50">
           <CardHeader className="pb-2">
             <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
               <Euro className="h-4 w-4" />
               Expected Revenue
             </CardTitle>
           </CardHeader>
           <CardContent>
             <div className="text-2xl font-bold text-foreground">
               €{stats.totalRevenue.toFixed(2)}
             </div>
           </CardContent>
         </Card>
 
         <Card className="bg-secondary/50">
           <CardHeader className="pb-2">
             <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
               <Calendar className="h-4 w-4" />
               Default Price
             </CardTitle>
           </CardHeader>
           <CardContent>
             <div className="text-2xl font-bold text-foreground">
               €{config.defaultTicketPrice.toFixed(2)}
             </div>
           </CardContent>
         </Card>
       </div>
 
       {/* Breakdown by Pod */}
       {stats.byPod.length > 0 && (
         <Card className="bg-secondary/50">
           <CardHeader className="pb-2">
             <CardTitle className="text-sm font-medium text-muted-foreground">
               Breakdown by Pod
             </CardTitle>
           </CardHeader>
           <CardContent>
             <div className="space-y-2">
               {stats.byPod.map((pod) => (
                 <div key={pod.podName} className="flex items-center justify-between py-1 border-b border-border last:border-0">
                   <span className="font-medium text-foreground">{pod.podName}</span>
                   <div className="flex items-center gap-4 text-sm">
                     <span className="text-muted-foreground">{pod.filledSlots} slots</span>
                     <span className="font-medium text-foreground">€{pod.revenue.toFixed(2)}</span>
                   </div>
                 </div>
               ))}
             </div>
           </CardContent>
         </Card>
       )}
 
       {/* Export Button */}
       <Button onClick={handleExport} variant="outline" className="w-full sm:w-auto">
         <Download className="h-4 w-4 mr-2" />
         Export CSV
       </Button>
     </div>
   );
 }