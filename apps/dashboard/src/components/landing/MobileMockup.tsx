import { Bell, CalendarClock, List, KeyRound, CheckCircle2, Hand } from "lucide-react";
import { cn } from "@/lib/utils";
import { PoeticsPodsSvg } from "@/components/PoeticsPodsSvg";

/**
 * Mobile Station mockup — mirrors MobileStationLayout: bottom tab bar,
 * setup-request cards, pending/active counts.
 */
export function MobileMockup() {
  const requests = [
    { name: "M. Iliadis", pod: "Pod 3", film: "Beneath the Aurora", status: "pending", time: "in 2 min" },
    { name: "Walk-in", pod: "Pod 6", film: "Echoes of the Deep", status: "pending", time: "now" },
    { name: "L. Costa", pod: "Pod 7", film: "Night Train North", status: "ack", time: "5 min ago" },
  ];

  return (
    <div className="relative mx-auto w-[280px]">
      {/* Glow */}
      <div className="absolute -inset-10 bg-primary/15 blur-3xl rounded-full pointer-events-none" aria-hidden />

      {/* Phone frame */}
      <div className="relative rounded-[2.5rem] border-[10px] border-card-2 bg-background overflow-hidden shadow-2xl aspect-[9/19.5]">
        {/* Notch */}
        <div className="absolute top-2 left-1/2 -translate-x-1/2 w-20 h-5 rounded-full bg-card-2 z-20" />

        {/* Status bar */}
        <div className="flex items-center justify-between px-5 pt-3 pb-2 text-[9px] font-mono text-foreground">
          <span>20:30</span>
          <span className="opacity-60">5G</span>
        </div>

        {/* App header */}
        <div className="flex items-center justify-between px-3 pt-1 pb-2 border-b border-border">
          <PoeticsPodsSvg className="h-2.5 text-foreground" />
          <div className="flex items-center gap-1">
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-[hsl(var(--status-active)/0.4)] bg-[hsl(var(--status-active)/0.1)] text-[7px] text-[hsl(var(--status-active))]">
              <span className="w-1 h-1 rounded-full bg-[hsl(var(--status-active))] animate-pulse" />
              Live
            </div>
            <div className="w-4 h-4 rounded-full bg-gradient-to-br from-primary to-primary/40" />
          </div>
        </div>

        {/* Tab heading */}
        <div className="px-3 pt-3 pb-2 flex items-center justify-between">
          <div>
            <h4 className="text-[11px] font-medium">Setup Requests</h4>
            <p className="text-[8px] text-muted-foreground mt-0.5">2 pending · 1 active</p>
          </div>
          <div className="relative">
            <Bell className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[hsl(var(--launch-pending))] animate-pulse" />
          </div>
        </div>

        {/* Cards */}
        <div className="px-3 space-y-2">
          {requests.map((r, i) => (
            <div
              key={i}
              className={cn(
                "rounded-lg border p-2.5",
                r.status === "pending"
                  ? "border-[hsl(var(--launch-pending)/0.3)] bg-[hsl(var(--launch-pending)/0.05)]"
                  : "border-border bg-card"
              )}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-medium text-foreground">{r.pod}</span>
                <span className="text-[8px] text-muted-foreground">{r.time}</span>
              </div>
              <div className="text-[9px] text-foreground">{r.name}</div>
              <div className="text-[8px] text-muted-foreground mb-2">{r.film}</div>
              {r.status === "pending" ? (
                <div className="grid grid-cols-2 gap-1">
                  <div className="flex items-center justify-center gap-1 py-1 rounded bg-primary text-primary-foreground text-[8px] font-medium">
                    <Hand className="w-2.5 h-2.5" />
                    Acknowledge
                  </div>
                  <div className="flex items-center justify-center gap-1 py-1 rounded border border-border text-[8px] text-foreground">
                    <CheckCircle2 className="w-2.5 h-2.5" />
                    Done
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-1 text-[8px] text-[hsl(var(--status-active))]">
                  <span className="w-1 h-1 rounded-full bg-[hsl(var(--status-active))] animate-pulse" />
                  Acknowledged · setting up
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Bottom tab bar */}
        <div className="absolute bottom-0 inset-x-0 border-t border-border bg-card-2 grid grid-cols-4 px-2 pt-2 pb-5">
          {[
            { icon: Bell, label: "Requests", active: true, badge: 2 },
            { icon: CalendarClock, label: "Schedule" },
            { icon: List, label: "Pods" },
            { icon: KeyRound, label: "Check-in" },
          ].map((t, i) => {
            const Icon = t.icon;
            return (
              <div
                key={i}
                className={cn(
                  "flex flex-col items-center gap-0.5 py-1 relative",
                  t.active ? "text-primary" : "text-muted-foreground"
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="text-[7px]">{t.label}</span>
                {t.badge && (
                  <span className="absolute top-0 right-3 w-3 h-3 rounded-full bg-[hsl(var(--launch-pending))] text-[7px] text-background flex items-center justify-center font-medium">
                    {t.badge}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
