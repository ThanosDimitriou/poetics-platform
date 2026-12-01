import { cn } from "@/lib/utils";
import {
  Calendar,
  Users,
  Lock,
  Clock4,
  Film,
  Map,
  BarChart3,
  Cog,
  KeyRound,
  Monitor,
  Settings,
  PanelRight,
  PanelLeft,
} from "lucide-react";
import { PoeticsPodsSvg } from "@/components/PoeticsPodsSvg";

/**
 * Hero mockup — full app shell with navbar, left Apps sidebar,
 * Timeslots table in the centre, and right Pods sidebar.
 * Mirrors the actual TimeslotView with a heavy bookings sample event.
 */
const PODS = ["Pod 1", "Pod 2", "Pod 3", "Pod 4", "Pod 5", "Pod 6"];
const TIMES = ["18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00", "21:30"];

type Cell =
  | { kind: "res"; name: string; exp: string; tone?: "primary" | "walkin" }
  | { kind: "blocked" }
  | { kind: "empty" };

const G: Cell[][] = [
  [
    { kind: "res", name: "M. Iliadis", exp: "Aurora" },
    { kind: "res", name: "K. Petrou", exp: "Lighthouse" },
    { kind: "res", name: "A. Roussos", exp: "Orchard" },
    { kind: "res", name: "L. Costa", exp: "Orbit" },
    { kind: "blocked" },
    { kind: "res", name: "P. Mavros", exp: "The Deep" },
  ],
  [
    { kind: "res", name: "S. Vlahos", exp: "Night Train" },
    { kind: "res", name: "Walk-in", exp: "Paper Cities", tone: "walkin" },
    { kind: "res", name: "N. Kara", exp: "Rivers" },
    { kind: "res", name: "E. Drosos", exp: "Reef" },
    { kind: "res", name: "T. Lambros", exp: "Aurora" },
    { kind: "empty" },
  ],
  [
    { kind: "res", name: "K. Iordanou", exp: "Orchard" },
    { kind: "res", name: "G. Argyros", exp: "Orbit" },
    { kind: "res", name: "Walk-in", exp: "Lighthouse", tone: "walkin" },
    { kind: "res", name: "M. Vassiliou", exp: "Rivers" },
    { kind: "res", name: "D. Konstas", exp: "Aurora" },
    { kind: "res", name: "I. Galanis", exp: "Night Train" },
  ],
  [
    { kind: "res", name: "A. Nikolaou", exp: "The Deep" },
    { kind: "res", name: "C. Marinos", exp: "Aurora" },
    { kind: "res", name: "F. Stavros", exp: "Orchard" },
    { kind: "blocked" },
    { kind: "res", name: "V. Pappas", exp: "Orbit" },
    { kind: "res", name: "Walk-in", exp: "Paper Cities", tone: "walkin" },
  ],
  [
    { kind: "res", name: "R. Demos", exp: "Lighthouse" },
    { kind: "res", name: "H. Kanaris", exp: "Reef" },
    { kind: "res", name: "T. Vourlou", exp: "Rivers" },
    { kind: "res", name: "B. Manos", exp: "Aurora" },
    { kind: "res", name: "Y. Sideris", exp: "Orchard" },
    { kind: "res", name: "P. Halkias", exp: "The Deep" },
  ],
  [
    { kind: "empty" },
    { kind: "res", name: "E. Tassou", exp: "Orbit" },
    { kind: "res", name: "M. Bourlos", exp: "Night Train" },
    { kind: "res", name: "S. Kritikos", exp: "Paper Cities" },
    { kind: "res", name: "Walk-in", exp: "The Deep", tone: "walkin" },
    { kind: "res", name: "L. Antoniou", exp: "Orchard" },
  ],
  [
    { kind: "res", name: "I. Papas", exp: "Aurora" },
    { kind: "res", name: "N. Christou", exp: "Lighthouse" },
    { kind: "blocked" },
    { kind: "res", name: "K. Voulgaris", exp: "Reef" },
    { kind: "res", name: "A. Manolas", exp: "Rivers" },
    { kind: "res", name: "G. Tselios", exp: "The Deep" },
  ],
  [
    { kind: "res", name: "D. Spanos", exp: "Orchard" },
    { kind: "res", name: "Walk-in", exp: "Orbit", tone: "walkin" },
    { kind: "res", name: "F. Papadakis", exp: "Aurora" },
    { kind: "res", name: "M. Lazaridis", exp: "Night Train" },
    { kind: "empty" },
    { kind: "res", name: "C. Vlachos", exp: "Paper Cities" },
  ],
];

const navItems = [
  { icon: Clock4, label: "Timeslots", active: true },
  { icon: Calendar, label: "Events", active: false },
  { icon: Film, label: "Experiences", active: false },
  { icon: Map, label: "Floor Map", active: false },
  { icon: Users, label: "Guests", active: false },
  { icon: BarChart3, label: "Reports", active: false },
  { icon: Cog, label: "Settings", active: false },
];

const sidePods = [
  { name: "Pod 1", status: "active" },
  { name: "Pod 2", status: "active" },
  { name: "Pod 3", status: "active" },
  { name: "Pod 4", status: "setup" },
  { name: "Pod 5", status: "idle" },
  { name: "Pod 6", status: "active" },
];

export function TimeslotsMockup() {
  const totalRes = G.flat().filter((c) => c.kind === "res").length;

  return (
    <div className="rounded-2xl border border-border-md bg-background overflow-hidden shadow-2xl">
      {/* Browser chrome */}
      <div className="flex items-center gap-2 px-4 h-9 border-b border-border bg-card-2">
        <div className="flex gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#FF5F57]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#FEBC2E]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#28C840]" />
        </div>
        <div className="flex-1 flex justify-center">
          <div className="px-3 py-1 rounded-md bg-background/60 text-[10px] text-muted-foreground font-mono">
            pods.poeticsvr.com / timeslots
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
          <div className="hidden sm:flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-border text-[10px] text-foreground">
            <KeyRound className="w-2.5 h-2.5" />
            Check-in
          </div>
          <div className="w-5 h-5 rounded-full bg-gradient-to-br from-primary to-primary/40" />
        </div>
      </div>

      {/* Shell — sidebars collapse on mobile */}
      <div className="grid grid-cols-1 sm:grid-cols-[110px_1fr] lg:grid-cols-[140px_1fr_160px] min-h-[440px] sm:min-h-[480px]">
        {/* Apps sidebar — hidden on mobile */}
        <div className="hidden sm:flex border-r border-border bg-sidebar p-2 flex-col gap-0.5">
          <div className="flex items-center justify-between px-1.5 py-1 mb-1">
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
                  i.active ? "bg-primary/15 text-primary" : "text-muted-foreground"
                )}
              >
                <Icon className="w-3 h-3" />
                <span>{i.label}</span>
              </div>
            );
          })}
        </div>

        {/* Main — Timeslots view */}
        <div className="bg-background flex flex-col min-w-0">
          {/* Event control bar */}
          <div className="flex items-center justify-between px-3 py-2.5 bg-secondary border-b border-border gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-border bg-card text-[11px] text-foreground whitespace-nowrap">
                <Calendar className="w-3 h-3" />
                Friday Showcase
              </div>
              <div className="hidden md:flex items-center gap-1.5 text-[10px] text-muted-foreground whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-[hsl(var(--status-active))] animate-pulse" />
                Live · 6 pods
              </div>
              <div className="hidden lg:flex items-center gap-1.5 text-[10px] text-muted-foreground whitespace-nowrap">
                <Users className="w-3 h-3" />
                {totalRes} reservations
              </div>
            </div>
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-border text-[10px] text-foreground whitespace-nowrap">
              <Lock className="w-2.5 h-2.5" />
              Lock
            </div>
          </div>

          {/* Table — horizontally scrollable on mobile */}
          <div className="flex-1 overflow-x-auto p-2">
            <table className="w-full border-collapse min-w-[560px]">
              <thead>
                <tr>
                  <th className="sticky left-0 bg-background z-10 text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-2 py-1.5 border-b border-border w-14">
                    Time
                  </th>
                  {PODS.map((p) => (
                    <th
                      key={p}
                      className="text-left text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-1.5 py-1.5 border-b border-border min-w-[72px]"
                    >
                      {p}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {G.map((row, ri) => (
                  <tr key={ri} className="border-b border-border last:border-0">
                    <td className="sticky left-0 bg-background text-[10px] text-foreground font-mono px-2 py-1 border-r border-border align-middle">
                      {TIMES[ri]}
                    </td>
                    {row.map((c, ci) => (
                      <td key={ci} className="px-0.5 py-0.5 align-middle min-w-[72px]">
                        <CellView c={c} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Pods sidebar — desktop only */}
        <div className="hidden lg:flex border-l border-border bg-sidebar p-2 flex-col gap-1.5">
          <div className="flex items-center justify-between px-1 py-1 mb-1">
            <span className="text-[11px] font-medium text-foreground">Pods</span>
            <div className="flex items-center gap-1">
              <Settings className="w-3 h-3 text-muted-foreground" />
              <PanelRight className="w-3 h-3 text-muted-foreground" />
            </div>
          </div>
          {sidePods.map((p) => {
            const tone =
              p.status === "active"
                ? { bar: "bg-[hsl(var(--status-active)/0.2)] border-[hsl(var(--status-active)/0.4)]", dot: "bg-[hsl(var(--status-active))]", pos: "right-0" }
                : p.status === "setup"
                ? { bar: "bg-[hsl(var(--launch-pending)/0.2)] border-[hsl(var(--launch-pending)/0.4)]", dot: "bg-[hsl(var(--launch-pending))]", pos: "right-0" }
                : { bar: "bg-muted border-border", dot: "bg-muted-foreground/40", pos: "left-0" };
            return (
              <div
                key={p.name}
                className="flex items-center justify-between px-2 py-1.5 rounded-md border border-border bg-card"
              >
                <span className="text-[10px] text-foreground">{p.name}</span>
                <div className={cn("w-6 h-3 rounded-full border relative", tone.bar)}>
                  <span className={cn("absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full", tone.dot, tone.pos)} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function CellView({ c }: { c: Cell }) {
  if (c.kind === "empty") {
    return <div className="h-9 rounded border border-dashed border-border/50" />;
  }
  if (c.kind === "blocked") {
    return (
      <div className="h-9 rounded border border-border bg-muted/40 flex items-center justify-center">
        <span className="text-[8px] uppercase tracking-widest text-muted-foreground">Blocked</span>
      </div>
    );
  }
  const isWalkin = c.tone === "walkin";
  const tone = isWalkin
    ? "border-[hsl(var(--launch-pending)/0.4)] bg-[hsl(var(--launch-pending)/0.1)]"
    : "border-primary/40 bg-primary/10";
  const labelColor = isWalkin ? "text-[hsl(var(--launch-pending))]" : "text-primary";
  return (
    <div className={cn("h-9 rounded border px-1.5 py-1 flex flex-col justify-center overflow-hidden", tone)}>
      <span className={cn("text-[10px] font-medium truncate leading-tight", labelColor)}>{c.name}</span>
      <span className="text-[9px] text-muted-foreground truncate leading-tight">{c.exp}</span>
    </div>
  );
}
