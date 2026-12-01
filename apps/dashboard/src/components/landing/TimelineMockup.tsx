import { cn } from "@/lib/utils";
import { Lock, Calendar } from "lucide-react";

/**
 * Timeline mockup — mirrors actual TimelineView: pod columns, time-row cells,
 * blocks with guest name + experience, blocked/empty cells, NOW marker.
 */
const PODS = ["Pod 3", "Pod 6", "Pod 7", "Pod 8"];
const HOURS = ["18:00", "19:00", "20:00", "21:00", "22:00", "23:00"];

type Cell = { kind: "slot"; label: string; sub: string; tone: "filled" | "walkin" } | { kind: "blocked" } | { kind: "empty" };

// rows = pods, cols = hours
const GRID: Cell[][] = [
  // Pod 3
  [
    { kind: "slot", label: "M. Iliadis", sub: "Aurora", tone: "filled" },
    { kind: "slot", label: "K. Petrou", sub: "Lighthouse", tone: "filled" },
    { kind: "empty" },
    { kind: "slot", label: "Walk-in", sub: "The Deep", tone: "walkin" },
    { kind: "slot", label: "A. Roussos", sub: "Orchard", tone: "filled" },
    { kind: "empty" },
  ],
  // Pod 6
  [
    { kind: "blocked" },
    { kind: "slot", label: "L. Costa", sub: "Orbit", tone: "filled" },
    { kind: "slot", label: "N. Kara", sub: "Rivers", tone: "filled" },
    { kind: "slot", label: "S. Vlahos", sub: "Night Train", tone: "filled" },
    { kind: "empty" },
    { kind: "slot", label: "Walk-in", sub: "Paper Cities", tone: "walkin" },
  ],
  // Pod 7
  [
    { kind: "slot", label: "P. Mavros", sub: "Aurora", tone: "filled" },
    { kind: "empty" },
    { kind: "slot", label: "E. Drosos", sub: "Silent Reef", tone: "filled" },
    { kind: "slot", label: "T. Lambros", sub: "The Deep", tone: "filled" },
    { kind: "slot", label: "K. Iordanou", sub: "Orchard", tone: "filled" },
    { kind: "blocked" },
  ],
  // Pod 8
  [
    { kind: "slot", label: "G. Argyros", sub: "Orbit", tone: "filled" },
    { kind: "slot", label: "Walk-in", sub: "Lighthouse", tone: "walkin" },
    { kind: "slot", label: "M. Vassiliou", sub: "Rivers", tone: "filled" },
    { kind: "empty" },
    { kind: "slot", label: "D. Konstas", sub: "Aurora", tone: "filled" },
    { kind: "slot", label: "I. Galanis", sub: "Night Train", tone: "filled" },
  ],
];

export function TimelineMockup() {
  return (
    <div className="rounded-2xl border border-border-md bg-background overflow-hidden shadow-2xl">
      {/* Header strip — matches Timeslot Controls bg-secondary card */}
      <div className="flex items-center justify-between px-4 py-3 bg-secondary border-b border-border">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-border bg-card text-[10px] text-foreground">
            <Calendar className="w-2.5 h-2.5" />
            Friday Showcase
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <span className="w-1.5 h-1.5 rounded-full bg-[hsl(var(--status-active))] animate-pulse" />
            Live · 4 pods
          </div>
        </div>
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-border text-[10px] text-foreground">
          <Lock className="w-2.5 h-2.5" />
          Lock
        </div>
      </div>

      {/* Timeline grid */}
      <div className="p-3">
        {/* Hour header */}
        <div className="grid grid-cols-[60px_repeat(6,minmax(0,1fr))] gap-1 mb-1.5">
          <div />
          {HOURS.map((h) => (
            <div key={h} className="text-[9px] text-muted-foreground font-mono pl-1">
              {h}
            </div>
          ))}
        </div>

        {/* Rows */}
        <div className="space-y-1.5 relative">
          {/* NOW vertical line — at 2.5/6 of grid (≈ 20:30) */}
          <div
            className="absolute top-0 bottom-0 w-px bg-primary z-10 pointer-events-none"
            style={{ left: "calc(60px + 4px + ((100% - 60px - 4px) * 0.42))" }}
          >
            <div className="absolute -top-1 -left-[3px] w-1.5 h-1.5 rounded-full bg-primary" />
            <div className="absolute -top-4 left-1.5 text-[8px] font-mono text-primary whitespace-nowrap">
              NOW 20:30
            </div>
          </div>

          {GRID.map((row, podIdx) => (
            <div key={podIdx} className="grid grid-cols-[60px_repeat(6,minmax(0,1fr))] gap-1 items-stretch">
              <div className="text-[10px] text-foreground font-medium flex items-center sticky left-0 bg-background">
                {PODS[podIdx]}
              </div>
              {row.map((cell, i) => (
                <Cell key={i} cell={cell} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Cell({ cell }: { cell: Cell }) {
  if (cell.kind === "empty") {
    return <div className="h-10 rounded border border-dashed border-border/50" />;
  }
  if (cell.kind === "blocked") {
    return (
      <div className="h-10 rounded border border-border bg-muted/40 flex items-center justify-center">
        <span className="text-[8px] uppercase tracking-widest text-muted-foreground">Blocked</span>
      </div>
    );
  }
  const tone =
    cell.tone === "walkin"
      ? "border-[hsl(var(--launch-pending)/0.4)] bg-[hsl(var(--launch-pending)/0.1)]"
      : "border-primary/40 bg-primary/10";
  const labelColor = cell.tone === "walkin" ? "text-[hsl(var(--launch-pending))]" : "text-primary";
  return (
    <div className={cn("h-10 rounded border px-1.5 py-1 flex flex-col justify-center overflow-hidden", tone)}>
      <span className={cn("text-[9px] font-medium truncate leading-tight", labelColor)}>{cell.label}</span>
      <span className="text-[8px] text-muted-foreground truncate leading-tight">{cell.sub}</span>
    </div>
  );
}
