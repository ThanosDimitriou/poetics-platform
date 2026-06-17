import { cn } from "@/lib/utils";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";

/**
 * Events mockup — month grid with status-coloured chips.
 */
const today = 14;
const days = Array.from({ length: 35 }, (_, i) => i - 2); // some leading blanks

const events: Record<number, { label: string; tone: "active" | "upcoming" | "completed" }[]> = {
  3: [{ label: "Soft Launch", tone: "completed" }],
  7: [{ label: "Family Day", tone: "completed" }],
  10: [{ label: "Corporate", tone: "completed" }],
  14: [
    { label: "Friday Showcase", tone: "active" },
    { label: "VIP Hour", tone: "active" },
  ],
  18: [{ label: "School Tour", tone: "upcoming" }],
  21: [{ label: "Anime Night", tone: "upcoming" }],
  25: [{ label: "Birthday", tone: "upcoming" }],
  28: [{ label: "Open House", tone: "upcoming" }],
};

const toneCls = {
  active: "bg-[hsl(var(--status-active)/0.15)] text-[hsl(var(--status-active))] border-[hsl(var(--status-active)/0.3)]",
  upcoming: "bg-primary/12 text-primary border-primary/30",
  completed: "bg-muted text-muted-foreground border-border",
};

export function EventsMockup() {
  return (
    <div className="rounded-2xl border border-border-md bg-background overflow-hidden shadow-2xl">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-secondary">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-primary" />
          <span className="text-sm font-medium text-foreground">November 2026</span>
        </div>
        <div className="flex items-center gap-1">
          <button className="w-6 h-6 rounded-md border border-border flex items-center justify-center text-muted-foreground">
            <ChevronLeft className="w-3 h-3" />
          </button>
          <button className="w-6 h-6 rounded-md border border-border flex items-center justify-center text-muted-foreground">
            <ChevronRight className="w-3 h-3" />
          </button>
        </div>
      </div>
      <div className="p-3">
        <div className="grid grid-cols-7 gap-1 mb-1.5">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d} className="text-[9px] text-muted-foreground text-center uppercase tracking-wider">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {days.map((d, i) => {
            const valid = d >= 1 && d <= 30;
            const isToday = d === today;
            const dayEvents = valid ? events[d] || [] : [];
            return (
              <div
                key={i}
                className={cn(
                  "aspect-square rounded-md border p-1 flex flex-col gap-0.5 overflow-hidden",
                  valid ? "border-border bg-card" : "border-transparent bg-transparent",
                  isToday && "ring-1 ring-primary border-primary/40"
                )}
              >
                {valid && (
                  <>
                    <span
                      className={cn(
                        "text-[9px] font-medium leading-none",
                        isToday ? "text-primary" : "text-foreground"
                      )}
                    >
                      {d}
                    </span>
                    <div className="flex flex-col gap-0.5 overflow-hidden">
                      {dayEvents.slice(0, 2).map((e, j) => (
                        <div
                          key={j}
                          className={cn(
                            "text-[7px] px-1 py-0.5 rounded border truncate leading-tight",
                            toneCls[e.tone]
                          )}
                        >
                          {e.label}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
