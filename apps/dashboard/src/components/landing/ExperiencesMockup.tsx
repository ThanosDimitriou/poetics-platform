import { cn } from "@/lib/utils";
import { Film, Clock, Plus } from "lucide-react";

/**
 * Experiences mockup — mirrors ExperiencesManager list/card UI.
 */
const EXPERIENCES = [
  { name: "Beneath the Aurora", duration: 12, active: true, color: "from-primary to-primary/30" },
  { name: "The Last Lighthouse", duration: 10, active: true, color: "from-emerald-500 to-emerald-500/30" },
  { name: "Echoes of the Deep", duration: 8, active: true, color: "from-pink-500 to-pink-500/30" },
  { name: "Letters from Orbit", duration: 9, active: true, color: "from-amber-500 to-amber-500/30" },
  { name: "The Glass Orchard", duration: 15, active: false, color: "from-violet-500 to-violet-500/30" },
  { name: "Where Rivers Sleep", duration: 8, active: true, color: "from-rose-500 to-rose-500/30" },
];

export function ExperiencesMockup() {
  return (
    <div className="rounded-2xl border border-border-md bg-background overflow-hidden shadow-2xl">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-secondary">
        <div className="flex items-center gap-2">
          <Film className="w-4 h-4 text-primary" />
          <span className="text-sm font-medium text-foreground">Experiences</span>
          <span className="text-[11px] text-muted-foreground">· 6 titles</span>
        </div>
        <button className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary/15 border border-primary/30 text-[11px] text-primary">
          <Plus className="w-3 h-3" />
          New
        </button>
      </div>
      <div className="p-3 space-y-2">
        {EXPERIENCES.map((e) => (
          <div
            key={e.name}
            className="flex items-center gap-3 p-2.5 rounded-lg border border-border bg-card hover:border-border-md transition-colors"
          >
            <div className={cn("w-10 h-10 rounded-md bg-gradient-to-br shrink-0", e.color)} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-medium text-foreground truncate">{e.name}</span>
                {e.active ? (
                  <span className="text-[9px] px-1.5 py-0.5 rounded border border-[hsl(var(--status-active)/0.4)] bg-[hsl(var(--status-active)/0.1)] text-[hsl(var(--status-active))]">
                    Active
                  </span>
                ) : (
                  <span className="text-[9px] px-1.5 py-0.5 rounded border border-border text-muted-foreground">
                    Hidden
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 text-[10px] text-muted-foreground mt-0.5">
                <Clock className="w-2.5 h-2.5" />
                {e.duration} min
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
