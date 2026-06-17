import { Lock, Settings, PanelRight, PanelLeft, Calendar, Film, Map, Users, BarChart3, Cog, Clock4, KeyRound, Monitor } from "lucide-react";
import { cn } from "@/lib/utils";
import { PoeticsPodsSvg } from "@/components/PoeticsPodsSvg";

/**
 * High-fidelity mockup of the actual Central Operator layout.
 * Mirrors: 3-column shell (Apps / Main / Pods), header pills, real iconography.
 */
export function AppMockup() {
  const navItems = [
    { icon: Clock4, label: "Timeslots", active: false },
    { icon: Calendar, label: "Events", active: false },
    { icon: Film, label: "Experiences", active: false },
    { icon: Map, label: "Floor Map", active: true },
    { icon: Users, label: "Guests", active: false },
    { icon: BarChart3, label: "Reports", active: false },
    { icon: Cog, label: "Settings", active: false },
  ];

  const sidePods = ["Pod 3", "Pod 6", "Pod 7", "Pod 8"];

  // Floor map pod positions (% of canvas) — matches real product
  const floorPods = [
    { name: "Pod 6", x: 38, y: 12, status: "Active" },
    { name: "Pod 8", x: 14, y: 28, status: "Active" },
    { name: "Pod 7", x: 60, y: 62, status: "Active" },
    { name: "Pod 3", x: 70, y: 74, status: "Active" },
  ];

  return (
    <div className="relative">
      <div className="absolute -inset-8 bg-primary/10 blur-3xl rounded-full pointer-events-none" aria-hidden />

      <div className="relative rounded-2xl border border-border-md bg-background overflow-hidden shadow-2xl">
        {/* Browser chrome */}
        <div className="flex items-center gap-2 px-4 h-9 border-b border-border bg-card-2">
          <div className="flex gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#FF5F57]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#FEBC2E]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#28C840]" />
          </div>
          <div className="flex-1 flex justify-center">
            <div className="px-3 py-1 rounded-md bg-background/60 text-[10px] text-muted-foreground font-mono">
              pods.poeticsvr.com/app
            </div>
          </div>
        </div>

        {/* App header */}
        <div className="flex items-center justify-between h-12 px-4 border-b border-border bg-background">
          <div className="flex items-center gap-3">
            <PoeticsPodsSvg className="h-3 text-foreground" />
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-border text-[10px] text-foreground">
              <Monitor className="w-2.5 h-2.5" />
              Central
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[hsl(var(--status-active)/0.4)] bg-[hsl(var(--status-active)/0.1)] text-[10px] text-[hsl(var(--status-active))]">
              <span className="w-1.5 h-1.5 rounded-full bg-[hsl(var(--status-active))] animate-pulse" />
              Live
            </div>
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-border text-[10px] text-foreground">
              <KeyRound className="w-2.5 h-2.5" />
              Check-in
            </div>
            <div className="w-5 h-5 rounded-full bg-gradient-to-br from-primary to-primary/40" />
          </div>
        </div>

        {/* 3-column shell */}
        <div className="grid grid-cols-[170px_1fr_180px] min-h-[440px]">
          {/* Apps sidebar */}
          <div className="border-r border-border bg-sidebar p-2.5 flex flex-col gap-1">
            <div className="flex items-center justify-between px-1.5 py-1 mb-1.5">
              <span className="text-[10px] font-medium text-foreground">Apps</span>
              <PanelLeft className="w-3 h-3 text-muted-foreground" />
            </div>
            {navItems.map((i) => {
              const Icon = i.icon;
              return (
                <div
                  key={i.label}
                  className={cn(
                    "flex items-center gap-2 px-2 py-1.5 rounded-md text-[11px]",
                    i.active
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground"
                  )}
                >
                  <Icon className="w-3 h-3" />
                  <span>{i.label}</span>
                </div>
              );
            })}
          </div>

          {/* Main — Floor Map view */}
          <div className="bg-background p-4 flex flex-col">
            <div className="flex items-start justify-between mb-3">
              <div>
                <h3 className="text-base font-medium leading-tight">Floor Map</h3>
                <p className="text-[10px] text-muted-foreground mt-0.5">Visual layout of your pod positions</p>
              </div>
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-border text-[10px] text-foreground">
                <Lock className="w-2.5 h-2.5" />
                Lock Positions
              </div>
            </div>

            {/* Floor canvas */}
            <div className="relative flex-1 rounded-lg border border-dashed border-border bg-card/30 min-h-[300px]">
              <div className="absolute inset-0 flex items-center justify-center text-[10px] text-muted-foreground/40">
                Floor Map
              </div>
              {floorPods.map((p) => (
                <div
                  key={p.name}
                  className="absolute"
                  style={{ left: `${p.x}%`, top: `${p.y}%` }}
                >
                  <div className="px-2.5 py-1.5 rounded-lg border border-border-md bg-card flex flex-col items-center gap-1 min-w-[64px]">
                    <span className="text-[10px] font-medium text-foreground">{p.name}</span>
                    <span className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-[hsl(var(--status-active)/0.4)] bg-[hsl(var(--status-active)/0.1)] text-[8px] text-[hsl(var(--status-active))]">
                      <span className="w-1 h-1 rounded-full bg-[hsl(var(--status-active))]" />
                      Active
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Pods sidebar */}
          <div className="border-l border-border bg-sidebar p-2.5 flex flex-col gap-1.5">
            <div className="flex items-center justify-between px-1 py-1 mb-1">
              <span className="text-[11px] font-medium text-foreground">Pods</span>
              <div className="flex items-center gap-1">
                <Settings className="w-3 h-3 text-muted-foreground" />
                <PanelRight className="w-3 h-3 text-muted-foreground" />
              </div>
            </div>
            {sidePods.map((p) => (
              <div
                key={p}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-border bg-card"
              >
                <span className="text-[10px] text-foreground">{p}</span>
                {/* Toggle */}
                <div className="w-6 h-3 rounded-full bg-[hsl(var(--status-active)/0.2)] border border-[hsl(var(--status-active)/0.4)] relative">
                  <span className="absolute right-0 top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-[hsl(var(--status-active))]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
