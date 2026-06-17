import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { BarChart3 } from 'lucide-react';

interface EventComparison {
  name: string;
  date: string;
  reservations: number;
  assignments: number;
  revenue: number;
  flatFeeAmount: number | null;
  isFlatFee: boolean;
  occupancyRate: number;
  checkInRate: number | null;
  peakTimeslot: string | null;
  bookingMode: string;
}

interface EventComparisonTableProps {
  data: EventComparison[];
}

export function EventComparisonTable({ data }: EventComparisonTableProps) {
  if (data.length === 0) return null;

  return (
    <Card className="bg-secondary/50">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
          <BarChart3 className="h-4 w-4" />
          Event Comparison
        </CardTitle>
      </CardHeader>
      <CardContent className="px-2 sm:px-6">
        <div className="overflow-x-auto -mx-2 sm:mx-0">
          <Table className="min-w-[750px]">
            <TableHeader>
              <TableRow>
                <TableHead className="whitespace-nowrap">Event</TableHead>
                <TableHead className="whitespace-nowrap">Date</TableHead>
                <TableHead className="text-right whitespace-nowrap">Booked</TableHead>
                <TableHead className="text-right whitespace-nowrap">Filled</TableHead>
                <TableHead className="text-right whitespace-nowrap">Revenue</TableHead>
                <TableHead className="text-right whitespace-nowrap">Occupancy</TableHead>
                <TableHead className="text-right whitespace-nowrap">Check-in</TableHead>
                <TableHead className="text-right whitespace-nowrap">Peak Slot</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((evt, i) => (
                <TableRow key={i}>
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-2">
                      <span className="truncate">{evt.name}</span>
                      {evt.isFlatFee && (
                        <Badge variant="outline" className="shrink-0 whitespace-nowrap text-[10px] px-1.5 py-0 border-primary/40 bg-primary/10 text-primary">
                          Flat Fee
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground whitespace-nowrap">{evt.date}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">{evt.reservations}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">{evt.assignments}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div>€{evt.revenue.toFixed(2)}</div>
                    {evt.isFlatFee && evt.flatFeeAmount != null && evt.flatFeeAmount > 0 && (
                      <div className="text-[10px] text-muted-foreground">+€{evt.flatFeeAmount.toFixed(2)} flat</div>
                    )}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">{evt.occupancyRate.toFixed(1)}%</TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {evt.checkInRate !== null ? `${evt.checkInRate.toFixed(1)}%` : (
                      <Badge variant="outline" className="shrink-0 whitespace-nowrap text-[10px] px-1.5 py-0 border-primary/40 bg-primary/10 text-primary">Auto</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground whitespace-nowrap">{evt.peakTimeslot ?? '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
