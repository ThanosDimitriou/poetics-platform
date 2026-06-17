import { BarChart3, TrendingUp, Users, Euro } from "lucide-react";

/**
 * Reporting mockup — KPIs + bar chart of revenue by event.
 */
const KPIS = [
  { icon: Euro, label: "Revenue", value: "€12,840", delta: "+18%" },
  { icon: Users, label: "Guests", value: "1,247", delta: "+24%" },
  { icon: TrendingUp, label: "Utilization", value: "84%", delta: "+6%" },
];

const BARS = [
  { label: "Mon", v: 35 },
  { label: "Tue", v: 50 },
  { label: "Wed", v: 42 },
  { label: "Thu", v: 68 },
  { label: "Fri", v: 92 },
  { label: "Sat", v: 100 },
  { label: "Sun", v: 78 },
];

export function ReportingMockup() {
  return (
    <div className="rounded-2xl border border-border-md bg-background overflow-hidden shadow-2xl">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-secondary">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-primary" />
          <span className="text-sm font-medium text-foreground">Reports</span>
          <span className="text-[11px] text-muted-foreground">· Last 7 days</span>
        </div>
        <div className="flex items-center gap-1.5 text-[10px] text-[hsl(var(--status-active))]">
          <span className="w-1.5 h-1.5 rounded-full bg-[hsl(var(--status-active))] animate-pulse" />
          Live
        </div>
      </div>

      <div className="p-3 space-y-3">
        {/* KPIs */}
        <div className="grid grid-cols-3 gap-2">
          {KPIS.map((k) => {
            const Icon = k.icon;
            return (
              <div key={k.label} className="p-2.5 rounded-lg border border-border bg-card">
                <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground mb-1">
                  <Icon className="w-3 h-3" />
                  {k.label}
                </div>
                <div className="text-base font-medium text-foreground leading-tight">{k.value}</div>
                <div className="text-[9px] text-[hsl(var(--status-active))] mt-0.5">{k.delta}</div>
              </div>
            );
          })}
        </div>

        {/* Chart */}
        <div className="p-3 rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-medium text-foreground">Revenue by day</span>
            <span className="text-[10px] text-muted-foreground">EUR</span>
          </div>
          <div className="h-28 flex items-end gap-2">
            {BARS.map((b) => (
              <div key={b.label} className="flex-1 flex flex-col items-center gap-1.5 h-full">
                <div className="flex-1 w-full flex items-end">
                  <div
                    className="w-full rounded-t bg-gradient-to-t from-primary to-primary/40"
                    style={{ height: `${b.v}%` }}
                  />
                </div>
                <span className="text-[9px] text-muted-foreground">{b.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
