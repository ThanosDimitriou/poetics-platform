import { useState, useMemo } from 'react';
import { useReportData } from '@/hooks/useReportData';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { CalendarDays, Users, Euro, Film, ArrowUpDown, Percent, TrendingUp, UserCheck, FileDown } from 'lucide-react';
import { format } from 'date-fns';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
import { PodUtilizationChart } from '@/components/reports/PodUtilizationChart';
import { EventComparisonTable } from '@/components/reports/EventComparisonTable';
import { MiniImpactReportDialog } from '@/components/reports/MiniImpactReportDialog';

function KpiCard({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: string | number }) {
  return (
    <Card className="bg-secondary/50">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
          <Icon className="h-4 w-4" />
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold text-foreground">{value}</div>
      </CardContent>
    </Card>
  );
}

type SortKey = 'guestName' | 'experience' | 'pod' | 'timeslot' | 'price';
type SortDir = 'asc' | 'desc';

interface SeriesOption {
  type: 'series' | 'single';
  id: string; // series_id or event id
  label: string;
  eventIds: string[];
}

interface RevenueByPodRow {
  pod: string;
  revenue: number;
  assignments: number;
}

interface GuestRow {
  id: string;
  guestName: string;
  experience: string;
  pod: string;
  timeslot: string;
  price: number;
  assigned: boolean;
}

interface TopExperienceRow {
  name: string;
  count: number;
}

interface CombinedStats {
  reservations: number;
  assignments: number;
  revenue: number;
  filledSlots: number;
  totalSlots: number;
  occupancyRate: number;
  checkInRate: number | null;
  checkedInCount: number;
  confirmedCount: number;
  revenueByPodData: RevenueByPodRow[];
  guestList: GuestRow[];
  topExperiences: TopExperienceRow[];
  blockedSlots: number;
}

export function ReportsPage() {
  const { events, eventPods, loading, error, aggregateStats, getEventStats } = useReportData();
  const [selectedId, setSelectedId] = useState<string>('');
  const [selectedDayId, setSelectedDayId] = useState<string>('all');
  const [sortKey, setSortKey] = useState<SortKey>('guestName');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [impactReportOpen, setImpactReportOpen] = useState(false);

  // Build grouped options for Per Event selector
  const seriesOptions = useMemo<SeriesOption[]>(() => {
    const seriesMap = new Map<string, { name: string; eventIds: string[] }>();
    const singles: SeriesOption[] = [];

    events.forEach(evt => {
      if (evt.series_id) {
        const existing = seriesMap.get(evt.series_id);
        if (existing) {
          existing.eventIds.push(evt.id);
        } else {
          seriesMap.set(evt.series_id, {
            name: evt.series_name || evt.name,
            eventIds: [evt.id],
          });
        }
      } else {
        singles.push({
          type: 'single',
          id: evt.id,
          label: `${evt.name} — ${format(new Date(evt.event_date + 'T00:00:00'), 'dd MMM yyyy')}`,
          eventIds: [evt.id],
        });
      }
    });

    const seriesEntries: SeriesOption[] = Array.from(seriesMap.entries()).map(([sid, s]) => ({
      type: 'series' as const,
      id: sid,
      label: `${s.name} (${s.eventIds.length} days)`,
      eventIds: s.eventIds,
    }));

    return [...seriesEntries, ...singles];
  }, [events]);

  const selectedOption = seriesOptions.find(o => o.id === selectedId);

  // For multi-day, get events sorted by date
  const selectedEvents = useMemo(() => {
    if (!selectedOption) return [];
    return events
      .filter(e => selectedOption.eventIds.includes(e.id))
      .sort((a, b) => a.event_date.localeCompare(b.event_date));
  }, [selectedOption, events]);

  // Which event IDs to show stats for
  const activeEventIds = useMemo(() => {
    if (!selectedOption) return [];
    if (selectedOption.type === 'series' && selectedDayId !== 'all') {
      return [selectedDayId];
    }
    return selectedOption.eventIds;
  }, [selectedOption, selectedDayId]);

  // Aggregate stats across selected event IDs
  const combinedStats = useMemo(() => {
    if (activeEventIds.length === 0) return null;
    const allStats = activeEventIds.map(id => getEventStats(id)).filter(Boolean);
    if (allStats.length === 0) return null;

    return allStats.reduce<CombinedStats>((acc, s) => {
      if (!s) return acc;
      return {
        reservations: acc.reservations + s.reservations,
        assignments: acc.assignments + s.assignments,
        revenue: acc.revenue + s.revenue,
        filledSlots: acc.filledSlots + s.filledSlots,
        totalSlots: acc.totalSlots + s.totalSlots,
        occupancyRate: 0, // computed below
        checkInRate: 0,
        checkedInCount: acc.checkedInCount + s.checkedInCount,
        confirmedCount: acc.confirmedCount + s.confirmedCount,
        revenueByPodData: [...acc.revenueByPodData, ...s.revenueByPodData],
        guestList: [...acc.guestList, ...s.guestList],
        topExperiences: acc.topExperiences, // merged below
        blockedSlots: acc.blockedSlots + s.blockedSlots,
      };
    }, {
      reservations: 0, assignments: 0, revenue: 0, filledSlots: 0, totalSlots: 0,
      occupancyRate: 0, checkInRate: 0, checkedInCount: 0, confirmedCount: 0,
      revenueByPodData: [], guestList: [], topExperiences: [],
      blockedSlots: 0,
    });
  }, [activeEventIds, getEventStats]);

  // Compute derived fields
  const displayStats = useMemo(() => {
    if (!combinedStats) return null;
    const occupancyRate = combinedStats.totalSlots > 0
      ? (combinedStats.filledSlots / combinedStats.totalSlots) * 100 : 0;
    // If all selected events are waitlist, show null (auto); otherwise compute from timeslot bookings only
    const allWalkin = activeEventIds.every(id => {
      const evt = events.find(e => e.id === id);
      return evt?.booking_mode === 'waitlist';
    });
    const checkInRate = allWalkin
      ? null
      : combinedStats.confirmedCount > 0
        ? (combinedStats.checkedInCount / combinedStats.confirmedCount) * 100
        : 0;

    // Merge revenue by pod
    const podMap = new Map<string, { revenue: number; assignments: number }>();
    combinedStats.revenueByPodData.forEach((podStats) => {
      const existing = podMap.get(podStats.pod) || { revenue: 0, assignments: 0 };
      existing.revenue += podStats.revenue;
      existing.assignments += podStats.assignments;
      podMap.set(podStats.pod, existing);
    });
    const revenueByPodData = Array.from(podMap.entries())
      .map(([pod, d]) => ({ pod, revenue: d.revenue, assignments: d.assignments }))
      .sort((a, b) => b.revenue - a.revenue);

    // Merge experience counts
    const expMap = new Map<string, number>();
    combinedStats.guestList.forEach((guest) => {
      if (guest.experience && guest.experience.trim()) {
        expMap.set(guest.experience, (expMap.get(guest.experience) || 0) + 1);
      }
    });
    const topExperiences = Array.from(expMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);

    return {
      ...combinedStats,
      occupancyRate,
      checkInRate,
      revenueByPodData,
      topExperiences,
    };
  }, [combinedStats, activeEventIds, events]);

  const sortedGuests = useMemo(() => {
    if (!displayStats) return [];
    return [...displayStats.guestList].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'price') cmp = a.price - b.price;
      else cmp = (a[sortKey] ?? '').localeCompare(b[sortKey] ?? '');
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [displayStats, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
  };

  const chartConfig = {
    revenue: { label: 'Revenue (€)', color: 'hsl(var(--primary))' },
    assignments: { label: 'Assignments', color: 'hsl(var(--accent))' },
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Reports</h1>
          <p className="text-muted-foreground">Insights and analytics across your events</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Reports</h1>
          <p className="text-muted-foreground">Insights and analytics across your events</p>
        </div>
        <Card className="bg-destructive/10 border-destructive/30">
          <CardContent className="pt-6">
            <p className="text-destructive">Failed to load report data: {error}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const SortButton = ({ column, label }: { column: SortKey; label: string }) => (
    <Button variant="ghost" size="sm" className="h-auto p-0 font-medium hover:bg-transparent" onClick={() => handleSort(column)}>
      {label}
      <ArrowUpDown className="ml-1 h-3 w-3" />
    </Button>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Reports</h1>
        <p className="text-muted-foreground text-sm">Insights and analytics across your events</p>
      </div>

      <Tabs defaultValue="general" className="space-y-4">
        <TabsList className="w-full flex overflow-x-auto">
          <TabsTrigger value="general" className="flex-1 min-w-0 text-xs sm:text-sm">Overview</TabsTrigger>
          <TabsTrigger value="per-event" className="flex-1 min-w-0 text-xs sm:text-sm">Per Event</TabsTrigger>
        </TabsList>

        {/* Overview */}
        <TabsContent value="general" className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <KpiCard icon={CalendarDays} label="Total Events" value={aggregateStats.totalEvents} />
            <KpiCard icon={Users} label="Guests Booked" value={aggregateStats.totalReservations} />
            <KpiCard icon={Euro} label="Total Revenue" value={`€${aggregateStats.totalRevenue.toFixed(2)}`} />
            <KpiCard icon={TrendingUp} label="Avg Revenue / Event" value={`€${aggregateStats.avgRevenuePerEvent.toFixed(2)}`} />
            <KpiCard icon={UserCheck} label="Check-in Rate (Timeslot)" value={`${aggregateStats.checkInRate.toFixed(1)}%`} />
            <KpiCard icon={Percent} label="No-Show Rate (Timeslot)" value={`${aggregateStats.noShowRate.toFixed(1)}%`} />
          </div>

          {/* Overall Occupancy */}
          {aggregateStats.podUtilization.length > 0 && (() => {
            const totalSlots = aggregateStats.podUtilization.reduce((s, p) => s + p.totalSlots, 0);
            const totalFilled = aggregateStats.podUtilization.reduce((s, p) => s + p.totalAssignments, 0);
            const overallOcc = totalSlots > 0 ? (totalFilled / totalSlots) * 100 : 0;
            return (
              <Card className="bg-secondary/50">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                    <Percent className="h-4 w-4" />
                    Overall Occupancy
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="text-2xl font-bold text-foreground">{overallOcc.toFixed(1)}%</div>
                  <Progress value={overallOcc} className="h-2" />
                  <p className="text-xs text-muted-foreground">{totalFilled} / {totalSlots} slots filled across all events</p>
                </CardContent>
              </Card>
            );
          })()}

          {/* Revenue Breakdown */}
          {(aggregateStats.totalFlatFeeRevenue > 0 || aggregateStats.totalTicketRevenue > 0) && (
            <Card className="bg-secondary/50">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <Euro className="h-4 w-4" />
                  Revenue Breakdown
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Ticket Revenue</p>
                    <p className="text-xl font-bold text-foreground">€{aggregateStats.totalTicketRevenue.toFixed(2)}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Flat Fee Revenue</p>
                    <p className="text-xl font-bold text-foreground">€{aggregateStats.totalFlatFeeRevenue.toFixed(2)}</p>
                  </div>
                </div>
                {aggregateStats.totalRevenue > 0 && (
                  <div className="mt-3">
                    <div className="flex gap-1 h-2 rounded-full overflow-hidden bg-muted">
                      <div
                        className="bg-primary rounded-l-full transition-all"
                        style={{ width: `${(aggregateStats.totalTicketRevenue / aggregateStats.totalRevenue) * 100}%` }}
                      />
                      <div
                        className="bg-accent rounded-r-full transition-all"
                        style={{ width: `${(aggregateStats.totalFlatFeeRevenue / aggregateStats.totalRevenue) * 100}%` }}
                      />
                    </div>
                    <div className="flex justify-between mt-1">
                      <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-primary inline-block" /> Tickets
                      </span>
                      <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-accent inline-block" /> Flat Fees
                      </span>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {aggregateStats.topExperiences.length > 0 && (
            <Card className="bg-secondary/50">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <Film className="h-4 w-4" />
                  Top Experiences by Booking Count
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {aggregateStats.topExperiences.map((exp, i) => (
                    <div key={exp.name} className="flex items-center justify-between py-1 border-b border-border last:border-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground w-5">{i + 1}.</span>
                        <span className="font-medium text-foreground">{exp.name}</span>
                      </div>
                      <span className="text-sm text-muted-foreground">{exp.count} bookings</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {aggregateStats.totalEvents > 0 && (
            <>
              <PodUtilizationChart data={aggregateStats.podUtilization} />
              <EventComparisonTable data={aggregateStats.eventComparisons} />
            </>
          )}

          {aggregateStats.totalEvents === 0 && (
            <Card className="bg-secondary/50">
              <CardContent className="pt-6 text-center text-muted-foreground">
                No events found. Create events in the Events tab to see report data here.
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Per Event */}
        <TabsContent value="per-event" className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <Select value={selectedId} onValueChange={(v) => { setSelectedId(v); setSelectedDayId('all'); }}>
              <SelectTrigger className="w-full sm:w-80">
                <SelectValue placeholder="Select an event..." />
              </SelectTrigger>
              <SelectContent>
                {seriesOptions.map(opt => (
                  <SelectItem key={opt.id} value={opt.id}>{opt.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {displayStats && (
              <Button variant="outline" size="sm" onClick={() => setImpactReportOpen(true)} className="sm:ml-auto">
                <FileDown className="w-4 h-4 mr-2" />
                Mini Impact Report
              </Button>
            )}
          </div>

          {/* Day selector for multi-day events */}
          {selectedOption?.type === 'series' && selectedEvents.length > 1 && (
            <Select value={selectedDayId} onValueChange={setSelectedDayId}>
              <SelectTrigger className="w-full sm:w-60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Days (Overall)</SelectItem>
                {selectedEvents.map((evt, i) => (
                  <SelectItem key={evt.id} value={evt.id}>
                    Day {i + 1} — {format(new Date(evt.event_date + 'T00:00:00'), 'dd MMM yyyy')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {displayStats ? (() => {
            // Compute flat fee for selected events
            const selectedEvts = events.filter(e => activeEventIds.includes(e.id));
            // Look up flat fee from any sibling in the same series
            let flatFeeAmount = 0;
            const processedSeries = new Set<string>();
            selectedEvts.forEach(e => {
              if (e.series_id) {
                if (!processedSeries.has(e.series_id)) {
                  processedSeries.add(e.series_id);
                  // Find flat fee from any event in this series
                  const seriesEvts = events.filter(ev => ev.series_id === e.series_id);
                  const flatFeeEvt = seriesEvts.find(ev => ev.is_flat_fee && ev.flat_fee_amount != null && ev.flat_fee_amount > 0);
                  if (flatFeeEvt && flatFeeEvt.flat_fee_amount) {
                    const seriesDayCount = seriesEvts.length;
                    const viewingDays = selectedEvts.filter(ev => ev.series_id === e.series_id).length;
                    flatFeeAmount += (flatFeeEvt.flat_fee_amount / seriesDayCount) * viewingDays;
                  }
                }
              } else if (e.is_flat_fee && e.flat_fee_amount != null && e.flat_fee_amount > 0) {
                flatFeeAmount += e.flat_fee_amount;
              }
            });
            const isFlatFee = flatFeeAmount > 0;
            const combinedRevenue = displayStats.revenue + flatFeeAmount;

            return (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <KpiCard icon={Users} label="Guests Booked" value={displayStats.reservations} />
                <KpiCard icon={Users} label="Slots Filled" value={displayStats.assignments} />
                <Card className="bg-secondary/50">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                      <Euro className="h-4 w-4" />
                      Revenue
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-foreground">€{combinedRevenue.toFixed(2)}</div>
                    {isFlatFee && flatFeeAmount > 0 && (
                      <div className="mt-1 space-y-0.5">
                        <p className="text-xs text-muted-foreground">€{displayStats.revenue.toFixed(2)} tickets + €{flatFeeAmount.toFixed(2)} flat fee</p>
                      </div>
                    )}
                  </CardContent>
                </Card>
                <KpiCard icon={UserCheck} label="Check-in Rate" value={displayStats.checkInRate !== null ? `${displayStats.checkInRate.toFixed(1)}%` : 'Auto (Walk-in)'} />
                <Card className="bg-secondary/50">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                      <Percent className="h-4 w-4" />
                      Occupancy Rate
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <div className="text-2xl font-bold text-foreground">{displayStats.occupancyRate.toFixed(1)}%</div>
                    <Progress value={displayStats.occupancyRate} className="h-2" />
                    <p className="text-xs text-muted-foreground">{displayStats.filledSlots} / {displayStats.totalSlots} slots</p>
                  </CardContent>
                </Card>
              </div>

              {displayStats.revenueByPodData.length > 0 && (
                <Card className="bg-secondary/50">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                      <Euro className="h-4 w-4" />
                      Revenue by Pod
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ChartContainer config={chartConfig} className="h-64 w-full">
                      <BarChart data={displayStats.revenueByPodData} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                        <XAxis dataKey="pod" className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                        <YAxis tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                        <ChartTooltip content={<ChartTooltipContent />} />
                        <Bar dataKey="revenue" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ChartContainer>
                  </CardContent>
                </Card>
              )}

              {displayStats.topExperiences.length > 0 && (
                <Card className="bg-secondary/50">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                      <Film className="h-4 w-4" />
                      Experiences Breakdown
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      {displayStats.topExperiences.map((exp, i: number) => (
                        <div key={exp.name} className="flex items-center justify-between py-1 border-b border-border last:border-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground w-5">{i + 1}.</span>
                            <span className="font-medium text-foreground">{exp.name}</span>
                          </div>
                          <span className="text-sm text-muted-foreground">{exp.count} bookings</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {sortedGuests.length > 0 && (
                <Card className="bg-secondary/50">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                      <Users className="h-4 w-4" />
                      Guest List ({sortedGuests.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="overflow-x-auto">
                      <Table className="min-w-[500px]">
                        <TableHeader>
                          <TableRow>
                            <TableHead><SortButton column="guestName" label="Guest" /></TableHead>
                            <TableHead><SortButton column="experience" label="Experience" /></TableHead>
                            <TableHead><SortButton column="pod" label="Pod" /></TableHead>
                            <TableHead><SortButton column="timeslot" label="Timeslot" /></TableHead>
                            <TableHead className="text-right"><SortButton column="price" label="Price" /></TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {sortedGuests.map((g) => (
                            <TableRow key={g.id}>
                              <TableCell className="font-medium">{g.guestName}</TableCell>
                              <TableCell>{g.experience}</TableCell>
                              <TableCell>{g.pod}</TableCell>
                              <TableCell>{g.timeslot}</TableCell>
                              <TableCell className="text-right">€{g.price.toFixed(2)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
            );
          })() : (
            <Card className="bg-secondary/50">
              <CardContent className="pt-6 text-center text-muted-foreground">
                Select an event above to see its detailed report.
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {displayStats && (
        <MiniImpactReportDialog
          open={impactReportOpen}
          onOpenChange={setImpactReportOpen}
          selectedEvents={events.filter(e => activeEventIds.includes(e.id))}
          eventPodIds={Array.from(new Set(eventPods.filter(ep => activeEventIds.includes(ep.event_id)).map(ep => ep.pod_id)))}
          stats={{
            filledSlots: displayStats.filledSlots,
            totalSlots: displayStats.totalSlots,
            checkedInCount: displayStats.checkedInCount,
            confirmedCount: displayStats.confirmedCount,
            guestList: displayStats.guestList.map((guest) => ({ timeslot: guest.timeslot })),
          }}
        />
      )}
    </div>
  );
}
