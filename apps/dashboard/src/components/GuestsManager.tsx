import { useState, useMemo, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSharedRealtimeChannel } from '@/hooks/useSharedRealtimeChannel';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationId } from '@/hooks/useOrganization';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Search, Download, Users, Mail, CheckCircle2, Clock } from 'lucide-react';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';

interface GuestRow {
  id: string;
  guest_name: string;
  guest_email: string;
  event_id: string;
  experience_id: string;
  timeslot: string;
  status: string;
  checked_in_at: string | null;
  created_at: string;
  event_name?: string;
  experience_name?: string;
}

export function GuestsManager() {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [eventFilter, setEventFilter] = useState<string>('all');

  const invalidateBookings = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['customer-bookings-admin'] });
  }, [queryClient]);

  // Live-update when bookings change
  useSharedRealtimeChannel([
    { table: 'customer_bookings', callback: invalidateBookings },
  ]);

  const { data: bookings = [], isLoading } = useQuery({
    queryKey: ['customer-bookings-admin', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('customer_bookings')
        .select('*')
        .eq('organization_id', organizationId!)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    },
    enabled: !!organizationId,
  });

  const { data: events = [] } = useQuery({
    queryKey: ['events-for-guests', organizationId],
    queryFn: async () => {
      const { data } = await supabase.from('timeslot_events').select('id, name').eq('organization_id', organizationId!);
      return data || [];
    },
    enabled: !!organizationId,
  });

  const { data: experiences = [] } = useQuery({
    queryKey: ['experiences-for-guests', organizationId],
    queryFn: async () => {
      const { data } = await supabase.from('experiences').select('id, name').eq('organization_id', organizationId!);
      return data || [];
    },
    enabled: !!organizationId,
  });

  const eventMap = useMemo(() => Object.fromEntries(events.map(e => [e.id, e.name])), [events]);
  const expMap = useMemo(() => Object.fromEntries(experiences.map(e => [e.id, e.name])), [experiences]);

  const filtered = useMemo(() => {
    return bookings.filter(b => {
      const matchesSearch = !search ||
        b.guest_name.toLowerCase().includes(search.toLowerCase()) ||
        b.guest_email.toLowerCase().includes(search.toLowerCase());
      const matchesStatus = statusFilter === 'all' || b.status === statusFilter;
      const matchesEvent = eventFilter === 'all' || b.event_id === eventFilter;
      return matchesSearch && matchesStatus && matchesEvent;
    });
  }, [bookings, search, statusFilter, eventFilter]);

  const stats = useMemo(() => ({
    total: bookings.length,
    uniqueEmails: new Set(bookings.map(b => b.guest_email)).size,
    checkedIn: bookings.filter(b => b.checked_in_at).length,
    confirmed: bookings.filter(b => b.status === 'confirmed').length,
  }), [bookings]);

  const downloadCSV = (filename: string, headers: string[], rows: string[][]) => {
    const csv = [headers, ...rows].map(r => r.map(c => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCSV = () => {
    const headers = ['Name', 'Email', 'Event', 'Experience', 'Timeslot', 'Status', 'Checked In', 'Booked At'];
    const rows = filtered.map(b => [
      b.guest_name,
      b.guest_email,
      eventMap[b.event_id] || '',
      expMap[b.experience_id] || '',
      b.timeslot,
      b.status,
      b.checked_in_at ? format(new Date(b.checked_in_at), 'yyyy-MM-dd HH:mm') : '',
      format(new Date(b.created_at), 'yyyy-MM-dd HH:mm'),
    ]);
    downloadCSV(`guests-${format(new Date(), 'yyyy-MM-dd')}.csv`, headers, rows);
  };

  const handleExportEmailList = () => {
    // Deduplicate by email, keeping the most recent booking per email
    const sorted = [...bookings].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const seen = new Map<string, typeof sorted[0]>();
    for (const b of sorted) {
      const email = b.guest_email.toLowerCase().trim();
      if (!seen.has(email)) seen.set(email, b);
    }
    const unique = Array.from(seen.values());
    const headers = ['Name', 'Email', 'Total Bookings', 'Last Event', 'Last Booking Date'];
    const emailCounts = bookings.reduce((acc, b) => {
      const e = b.guest_email.toLowerCase().trim();
      acc[e] = (acc[e] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    const rows = unique.map(b => [
      b.guest_name,
      b.guest_email,
      String(emailCounts[b.guest_email.toLowerCase().trim()] || 1),
      eventMap[b.event_id] || '',
      format(new Date(b.created_at), 'yyyy-MM-dd HH:mm'),
    ]);
    downloadCSV(`email-list-${format(new Date(), 'yyyy-MM-dd')}.csv`, headers, rows);
  };

  const statusBadge = (status: string) => {
    const variants: Record<string, string> = {
      confirmed: 'bg-[hsl(var(--status-active)/0.15)] text-[hsl(var(--status-active))] border-[hsl(var(--status-active)/0.3)]',
      checked_in: 'bg-primary/15 text-primary border-primary/30',
      cancelled: 'bg-destructive/15 text-destructive border-destructive/30',
      waitlisted: 'bg-[hsl(var(--launch-pending)/0.15)] text-[hsl(var(--launch-pending))] border-[hsl(var(--launch-pending)/0.3)]',
    };
    return (
      <Badge variant="outline" className={cn('text-xs capitalize', variants[status] || '')}>
        {status.replace('_', ' ')}
      </Badge>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Guest Directory</h1>
          <p className="text-muted-foreground text-sm mt-1">View and manage all visitor bookings and contact information</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleExportEmailList} disabled={bookings.length === 0}>
            <Mail className="w-4 h-4 mr-1.5" />
            Export Email List
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportCSV} disabled={filtered.length === 0}>
            <Download className="w-4 h-4 mr-1.5" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-3 flex items-center gap-3">
            <Users className="w-5 h-5 text-primary" />
            <div>
              <p className="text-2xl font-bold text-foreground">{stats.total}</p>
              <p className="text-xs text-muted-foreground">Total Bookings</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 flex items-center gap-3">
            <Mail className="w-5 h-5 text-primary" />
            <div>
              <p className="text-2xl font-bold text-foreground">{stats.uniqueEmails}</p>
              <p className="text-xs text-muted-foreground">Unique Guests</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-[hsl(var(--status-active))]" />
            <div>
              <p className="text-2xl font-bold text-foreground">{stats.checkedIn}</p>
              <p className="text-xs text-muted-foreground">Checked In</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 flex items-center gap-3">
            <Clock className="w-5 h-5 text-[hsl(var(--launch-pending))]" />
            <div>
              <p className="text-2xl font-bold text-foreground">{stats.confirmed}</p>
              <p className="text-xs text-muted-foreground">Confirmed</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search by name or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={eventFilter} onValueChange={setEventFilter}>
          <SelectTrigger className="w-full sm:w-[180px]">
            <SelectValue placeholder="All Events" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Events</SelectItem>
            {events.map(e => (
              <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-[150px]">
            <SelectValue placeholder="All Statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="confirmed">Confirmed</SelectItem>
            <SelectItem value="checked_in">Checked In</SelectItem>
            <SelectItem value="waitlisted">Waitlisted</SelectItem>
            <SelectItem value="cancelled">Cancelled</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-8 text-center text-muted-foreground">Loading guests…</div>
          ) : filtered.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">No guests found</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead className="hidden md:table-cell">Event</TableHead>
                  <TableHead className="hidden md:table-cell">Experience</TableHead>
                  <TableHead className="hidden sm:table-cell">Timeslot</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden lg:table-cell">Booked</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map(b => (
                  <TableRow key={b.id}>
                    <TableCell className="font-medium">{b.guest_name}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">{b.guest_email}</TableCell>
                    <TableCell className="hidden md:table-cell text-sm">{eventMap[b.event_id] || '—'}</TableCell>
                    <TableCell className="hidden md:table-cell text-sm">{expMap[b.experience_id] || '—'}</TableCell>
                    <TableCell className="hidden sm:table-cell text-sm font-mono">{b.timeslot || '—'}</TableCell>
                    <TableCell>{statusBadge(b.status)}</TableCell>
                    <TableCell className="hidden lg:table-cell text-xs text-muted-foreground">
                      {format(new Date(b.created_at), 'MMM d, HH:mm')}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
