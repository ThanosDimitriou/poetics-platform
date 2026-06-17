import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { LineChart, Line, XAxis, YAxis, CartesianGrid } from 'recharts';
import { TrendingUp } from 'lucide-react';

interface TrendPoint {
  name: string;
  date: string;
  revenue: number;
  reservations: number;
}

interface RevenueTrendChartProps {
  data: TrendPoint[];
}

const chartConfig = {
  revenue: { label: 'Revenue (€)', color: 'hsl(var(--primary))' },
  reservations: { label: 'Reservations', color: 'hsl(var(--accent))' },
};

export function RevenueTrendChart({ data }: RevenueTrendChartProps) {
  if (data.length === 0) return null;

  return (
    <Card className="bg-secondary/50">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
          <TrendingUp className="h-4 w-4" />
          Revenue & Reservations Trend
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig} className="h-72 w-full">
          <LineChart data={data} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
            <XAxis
              dataKey="date"
              tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
              angle={-30}
              textAnchor="end"
              height={50}
            />
            <YAxis yAxisId="left" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
            <YAxis yAxisId="right" orientation="right" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Line
              yAxisId="left"
              type="monotone"
              dataKey="revenue"
              stroke="hsl(var(--primary))"
              strokeWidth={2}
              dot={{ r: 4, fill: 'hsl(var(--primary))' }}
            />
            <Line
              yAxisId="right"
              type="monotone"
              dataKey="reservations"
              stroke="hsl(var(--accent))"
              strokeWidth={2}
              dot={{ r: 4, fill: 'hsl(var(--accent))' }}
            />
          </LineChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
