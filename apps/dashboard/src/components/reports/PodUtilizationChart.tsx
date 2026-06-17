import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';
import { HardDrive } from 'lucide-react';
import type { PodUtilization } from '@/hooks/useReportData';

interface Props {
  data: PodUtilization[];
}

interface PodTooltipFormatterProps {
  payload: PodUtilization;
}

export function PodUtilizationChart({ data }: Props) {
  if (data.length === 0) return null;

  const chartConfig = {
    utilizationPercent: { label: 'Utilization %', color: 'hsl(var(--primary))' },
  };

  return (
    <Card className="bg-secondary/50">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
          <HardDrive className="h-4 w-4" />
          Pod Utilization (All Events)
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig} className="h-64 w-full">
          <BarChart data={data} layout="vertical" margin={{ top: 5, right: 20, left: 60, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" className="stroke-border" horizontal={false} />
            <XAxis type="number" domain={[0, 100]} tick={{ fill: 'hsl(var(--muted-foreground))' }} unit="%" />
            <YAxis type="category" dataKey="podName" tick={{ fill: 'hsl(var(--muted-foreground))' }} width={55} />
            <ChartTooltip
              content={<ChartTooltipContent />}
              formatter={(value: number, _name: string, props: PodTooltipFormatterProps) => [
                `${value.toFixed(1)}% (${props.payload.totalAssignments}/${props.payload.totalSlots} slots)`,
                'Utilization',
              ]}
            />
            <Bar dataKey="utilizationPercent" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} />
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
