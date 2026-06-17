import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Euro } from 'lucide-react';
import type { ExperienceAvgPrice } from '@/hooks/useReportData';

interface Props {
  data: ExperienceAvgPrice[];
}

export function ExperienceAvgPriceTable({ data }: Props) {
  if (data.length === 0) return null;

  return (
    <Card className="bg-secondary/50">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
          <Euro className="h-4 w-4" />
          Average Ticket Price per Experience
        </CardTitle>
      </CardHeader>
      <CardContent className="px-2 sm:px-6">
        <div className="overflow-x-auto -mx-2 sm:mx-0">
        <Table className="min-w-[400px]">
          <TableHeader>
            <TableRow>
              <TableHead className="whitespace-nowrap">Experience</TableHead>
              <TableHead className="text-right whitespace-nowrap">Bookings</TableHead>
              <TableHead className="text-right whitespace-nowrap">Avg Price</TableHead>
              <TableHead className="text-right whitespace-nowrap">Total Revenue</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map(exp => (
              <TableRow key={exp.name}>
                <TableCell className="font-medium">{exp.name}</TableCell>
                <TableCell className="text-right whitespace-nowrap">{exp.bookings}</TableCell>
                <TableCell className="text-right whitespace-nowrap">€{exp.avgPrice.toFixed(2)}</TableCell>
                <TableCell className="text-right whitespace-nowrap">€{exp.totalRevenue.toFixed(2)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>
      </CardContent>
    </Card>
  );
}
