import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Menu } from "lucide-react";
import { PoeticsPodsSvg } from "@/components/PoeticsPodsSvg";
import { OrbBackground } from "@/components/OrbBackground";
import { TimeslotsMockup } from "@/components/landing/TimeslotsMockup";
import { AppMockup } from "@/components/landing/AppMockup";
import { TimelineMockup } from "@/components/landing/TimelineMockup";
import { MobileMockup } from "@/components/landing/MobileMockup";
import { ExperiencesMockup } from "@/components/landing/ExperiencesMockup";
import { EventsMockup } from "@/components/landing/EventsMockup";
import { ReportingMockup } from "@/components/landing/ReportingMockup";
import { VrMaskBackdrop } from "@/components/landing/VrMaskBackdrop";
import landingPosterSvg from "@/assets/landing-poster.svg";
import {
  ArrowRight,
  Activity,
  CalendarClock,
  QrCode,
  Layers,
  BarChart3,
  Users,
  Sparkles,
  Zap,
  ShieldCheck,
  Lock,
  Building2,
} from "lucide-react";
import { cn } from "@/lib/utils";

const FEATURES = [
  {
    icon: Activity,
    title: "Live pod control",
    body: "Monitor every station in real time. Setup, launch, errors, overtime — all visible at a glance.",
  },
  {
    icon: CalendarClock,
    title: "Timeslot scheduling",
    body: "Drag-and-drop timeline, blocking, walk-ins and overnight slots. Built for venues that move fast.",
  },
  {
    icon: QrCode,
    title: "Guest check-in & QR posters",
    body: "6-digit codes, on-pod scanning and printable A4 posters generated in one click.",
  },
  {
    icon: Layers,
    title: "Multi-day events",
    body: "Series, flat-fee pricing, prepayment requirements, per-event experience restrictions.",
  },
  {
    icon: BarChart3,
    title: "Reporting & revenue",
    body: "Pod utilization, experience mix, no-show rates and Stripe-backed revenue insights.",
  },
  {
    icon: Users,
    title: "Multi-tenant teams",
    body: "Roles for super admins, central operators and station managers. Strict per-org isolation.",
  },
];

const STEPS = [
  { n: "01", title: "Schedule", body: "Configure events, experiences, timeslots and pricing." },
  { n: "02", title: "Book", body: "Guests reserve via a public link or get added on the spot as walk-ins." },
  { n: "03", title: "Run", body: "Station managers launch pods, track timers and check guests in live." },
];



export default function LandingPage() {
  const [scrolled, setScrolled] = useState(false);

  // Safety net: if an OAuth provider redirects back to "/" with auth tokens in
  // the URL hash, forward to /app (keeping the hash) so the Supabase client can
  // consume the session. The public landing page never loads the client itself.
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.includes('access_token=') || hash.includes('error_description=')) {
      window.location.replace(`/app${hash}`);
    }
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div className="relative min-h-screen text-foreground overflow-x-hidden">
      <Helmet>
        <title>Poetics Pods — Mission control for VR experiences</title>
        <meta name="description" content="Run every pod, every guest, every show in real time. Scheduling, booking, check-in and reporting for VR venues." />
        <link rel="canonical" href="https://pods.poeticsvr.com/" />
        <meta property="og:url" content="https://pods.poeticsvr.com/" />
        <meta property="og:type" content="website" />
        <meta property="og:title" content="Poetics Pods — Mission control for VR experiences" />
        <meta property="og:description" content="Run every pod, every guest, every show in real time. Scheduling, booking, check-in and reporting for VR venues." />
        <meta property="og:image" content="https://storage.googleapis.com/gpt-engineer-file-uploads/attachments/og-images/1d755889-ae9f-43d1-ba5f-28ab24e8e15d" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="Poetics Pods — Mission control for VR experiences" />
        <meta name="twitter:description" content="Run every pod, every guest, every show in real time. Scheduling, booking, check-in and reporting for VR venues." />
        <meta name="twitter:image" content="https://storage.googleapis.com/gpt-engineer-file-uploads/attachments/og-images/1d755889-ae9f-43d1-ba5f-28ab24e8e15d" />
        <script type="application/ld+json">{JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Organization",
          "name": "Poetics Pods",
          "url": "https://pods.poeticsvr.com",
          "logo": "https://storage.googleapis.com/gpt-engineer-file-uploads/gP62GpiKhDPSVZyrTyqRl0dBeBS2/uploads/1770463231883-Dark.png",
          "description": "Mission control for VR experiences. Scheduling, booking, check-in and reporting for VR venues."
        })}</script>
      </Helmet>
      <OrbBackground />
      {/* Top nav */}
      <header
        className={cn(
          "fixed top-0 inset-x-0 z-50 transition-all duration-300",
          scrolled
            ? "bg-card/70 backdrop-blur-xl border-b border-border"
            : "bg-transparent"
        )}
      >
        <div className="max-w-7xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center" aria-label="Poetics Pods home">
            <PoeticsPodsSvg className="h-5 text-foreground" />
          </Link>

          {/* Desktop nav */}
          <nav className="hidden md:flex items-center gap-1">
            <Button asChild variant="ghost" size="sm">
              <a href="#features">Features</a>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <a href="#preview">Preview</a>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <a href="#how">How it works</a>
            </Button>
            <Button asChild size="sm" className="rounded-md font-medium ml-2">
              <Link to="/app">Sign in</Link>
            </Button>
          </nav>

          {/* Mobile nav */}
          <div className="flex md:hidden items-center gap-2">
            <Button asChild size="sm" className="rounded-md font-medium">
              <Link to="/app">Sign in</Link>
            </Button>
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Open menu" className="h-9 w-9">
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-[80%] max-w-xs bg-card border-border">
                <nav className="flex flex-col gap-1 mt-8">
                  {[
                    { href: "#features", label: "Features" },
                    { href: "#preview", label: "Preview" },
                    { href: "#how", label: "How it works" },
                  ].map((l) => (
                    <a
                      key={l.href}
                      href={l.href}
                      className="px-3 py-3 rounded-md text-base font-light text-foreground hover:bg-secondary transition-colors"
                    >
                      {l.label}
                    </a>
                  ))}
                  <Button asChild size="lg" className="rounded-md font-medium mt-4">
                    <Link to="/app">Open the app</Link>
                  </Button>
                </nav>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>

      <main>
      {/* Hero */}
      <section className="relative pt-36 pb-16 md:pt-44 md:pb-20 px-4 md:px-8">
        <VrMaskBackdrop />

        <div className="relative z-20 max-w-5xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 mb-8 text-[11px] font-medium text-primary tracking-[0.18em] uppercase">
            <Sparkles className="w-3 h-3" />
            Mission control for LBVR
          </div>
          <h1 className="text-4xl md:text-6xl lg:text-7xl font-light tracking-tight leading-[1.02] mb-8">
            Run every pod,
            <br />
            <span className="text-primary">every guest,</span> every show
            <br />
            in real time.
          </h1>
          <p className="text-base md:text-xl text-foreground/75 max-w-2xl mx-auto mb-10 font-light leading-relaxed">
            Poetics Pods is the operating system for VR venues — scheduling, booking,
            live pod control and reporting in a single, beautiful dashboard.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button asChild size="lg" className="w-full sm:w-auto rounded-md font-medium">
              <Link to="/request-access">
                Request access
                <ArrowRight className="w-4 h-4" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="secondary" className="w-full sm:w-auto rounded-md font-medium">
              <Link to="/app">Sign in</Link>
            </Button>
          </div>
          <p className="mt-5 text-xs text-foreground/50 font-light">
            Invitation-only · Built for VR venues running 4–40+ pods
          </p>

        </div>

        {/* Hero — Timeslots view of a busy event */}
        <div className="mt-16 md:mt-20 max-w-6xl mx-auto px-2 md:px-0 relative z-20">
          <div className="relative">
            <TimeslotsMockup />
            {/* Bottom fade */}
            <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-b from-transparent to-background pointer-events-none rounded-b-2xl" />
          </div>
        </div>

      </section>


      {/* Features bento */}
      <section id="features" className="relative py-20 md:py-28 px-4 md:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="max-w-2xl mb-14">
            <div className="flex items-center gap-3 mb-5"><span className="h-px w-8 bg-primary/40" aria-hidden /><p className="text-[11px] font-medium text-primary tracking-[0.2em] uppercase">01 — What's inside</p></div>
            <h2 className="text-3xl md:text-5xl font-light tracking-tight">
              Everything your venue needs, in one place.
            </h2>
          </div>

          {/* Bento grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
            {/* Live pod control — now compact (1 col) */}
            <div className="group relative p-6 rounded-xl bg-card border border-border hover:border-border-md transition-colors overflow-hidden">
              <div className="w-10 h-10 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center mb-5">
                <Activity className="w-5 h-5 text-primary" />
              </div>
              <h3 className="text-lg font-medium mb-2">Live pod control</h3>
              <p className="text-sm text-foreground/70 font-light leading-relaxed mb-5">
                Setup, launch, countdown, overtime — every pod's state synchronised in under 150&nbsp;ms.
              </p>
              {/* Compact pod grid */}
              <div className="grid grid-cols-6 gap-1 opacity-90">
                {Array.from({ length: 12 }).map((_, i) => {
                  const states = ["active", "active", "idle", "setup", "active", "active"];
                  const s = states[i % states.length];
                  const cls = {
                    active: "bg-[hsl(var(--status-active)/0.15)] border-[hsl(var(--status-active)/0.4)]",
                    idle: "bg-muted border-border",
                    setup: "bg-[hsl(var(--launch-pending)/0.15)] border-[hsl(var(--launch-pending)/0.4)]",
                  }[s];
                  const dot = {
                    active: "bg-[hsl(var(--status-active))]",
                    idle: "bg-muted-foreground/30",
                    setup: "bg-[hsl(var(--launch-pending))]",
                  }[s];
                  return (
                    <div key={i} className={cn("aspect-square rounded border flex items-center justify-center", cls)}>
                      <span className={cn("w-1 h-1 rounded-full", dot, s === "active" && "animate-pulse")} />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Multi-tenant teams — with role visual */}
            <div className="group relative p-6 rounded-xl bg-card border border-border hover:border-border-md transition-colors overflow-hidden">
              <div className="w-10 h-10 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center mb-5">
                <Users className="w-5 h-5 text-primary" />
              </div>
              <h3 className="text-lg font-medium mb-2">Multi-tenant teams</h3>
              <p className="text-sm text-foreground/70 font-light leading-relaxed mb-5">
                Roles for super admins, central operators and station managers.
              </p>
              {/* Visual: stacked role avatars + permission chips */}
              <div className="space-y-2">
                {[
                  { initials: "AK", name: "Alex K.", role: "Super admin", perms: ["All orgs", "Billing"] },
                  { initials: "MR", name: "Maria R.", role: "Admin", perms: ["Schedule", "Reports"] },
                  { initials: "JT", name: "Jamie T.", role: "Station", perms: ["Check-in"] },
                ].map((m, i) => (
                  <div
                    key={m.name}
                    className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-md border border-border bg-background/60"
                  >
                    <div
                      className={cn(
                        "w-6 h-6 rounded-full flex items-center justify-center text-[9px] font-medium flex-shrink-0",
                        i === 0
                          ? "bg-primary/15 text-primary border border-primary/30"
                          : "bg-muted text-muted-foreground border border-border"
                      )}
                    >
                      {m.initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-[11px] text-foreground truncate">{m.name}</span>
                        <span className="text-[9px] text-muted-foreground uppercase tracking-wider truncate">
                          {m.role}
                        </span>
                      </div>
                    </div>
                    <div className="hidden sm:flex items-center gap-1 flex-shrink-0">
                      {m.perms.map((p) => (
                        <span
                          key={p}
                          className="text-[9px] px-1.5 py-0.5 rounded bg-muted/60 border border-border text-muted-foreground"
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Tenant-isolated — now with visual */}
            <div className="group relative p-6 rounded-xl bg-card border border-border hover:border-border-md transition-colors overflow-hidden">
              <div className="w-10 h-10 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center mb-5">
                <ShieldCheck className="w-5 h-5 text-primary" />
              </div>
              <h3 className="text-lg font-medium mb-2">Tenant-isolated</h3>
              <p className="text-sm text-foreground/70 font-light leading-relaxed mb-5">
                Row-level security per organisation. Strict role-based access.
              </p>
              {/* Visual: 3 orgs with org icon */}
              <div className="space-y-2">
                {[
                  { org: "Poetics · Athens", tone: "primary" },
                  { org: "Studio · Berlin", tone: "muted" },
                  { org: "Lab · Lisbon", tone: "muted" },
                ].map((o) => (
                  <div
                    key={o.org}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-border bg-background/60"
                  >
                    <div
                      className={cn(
                        "w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0",
                        o.tone === "primary"
                          ? "bg-primary/15 border-primary/30 text-primary"
                          : "bg-muted border-border text-muted-foreground"
                      )}
                    >
                      <Building2 className="w-3 h-3" />
                    </div>
                    <span className="text-[11px] text-foreground truncate">{o.org}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Remaining features */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Reporting — featured with mini visual */}
            <div className="group md:col-span-2 relative p-6 md:p-8 rounded-xl bg-card border border-border hover:border-border-md transition-colors overflow-hidden">
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr] gap-8 items-center">
                <div>
                  <div className="w-10 h-10 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center mb-5">
                    <BarChart3 className="w-5 h-5 text-primary" />
                  </div>
                  <h3 className="text-xl md:text-2xl font-medium mb-2 tracking-tight">Reporting & revenue</h3>
                  <p className="text-sm text-foreground/70 font-light leading-relaxed mb-5">
                    Revenue, utilisation, no-shows and experience mix — all backed by Stripe and ready to export.
                  </p>
                  {/* Mini KPIs */}
                  <div className="flex items-center gap-2">
                    {[
                      { label: "Revenue", value: "€12.8k" },
                      { label: "Guests", value: "1,247" },
                      { label: "Utilization", value: "84%" },
                    ].map((k) => (
                      <div key={k.label} className="px-2.5 py-1.5 rounded-md border border-border bg-background/60">
                        <div className="text-[9px] text-muted-foreground uppercase tracking-wider">{k.label}</div>
                        <div className="text-sm font-medium text-foreground">{k.value}</div>
                      </div>
                    ))}
                  </div>
                </div>
                {/* Mini bar chart */}
                <div className="flex items-end gap-1.5 sm:gap-2 h-24 sm:h-32 w-full">
                  {[35, 50, 42, 68, 92, 100, 78].map((v, i) => (
                    <div
                      key={i}
                      className="flex-1 rounded-t bg-gradient-to-t from-primary to-primary/40 min-w-[14px] max-w-[36px]"
                      style={{ height: `${v}%` }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Guest check-in & QR */}
            <div className="group relative p-6 rounded-xl bg-card border border-border hover:border-border-md transition-colors overflow-hidden">
              <div className="w-10 h-10 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center mb-5">
                <QrCode className="w-5 h-5 text-primary" />
              </div>
              <h3 className="text-lg font-medium mb-2">Guest check-in & QR posters</h3>
              <p className="text-sm text-foreground/70 font-light leading-relaxed mb-4">
                6-digit codes, on-pod scanning and printable A4 posters.
              </p>
              {/* OTP visual */}
              <div className="flex items-center gap-1">
                {["4", "9", "2", "1", "0", "7"].map((d, i) => (
                  <div
                    key={i}
                    className="w-7 h-9 rounded-md border border-border bg-background flex items-center justify-center text-sm font-mono font-medium text-foreground"
                  >
                    {d}
                  </div>
                ))}
              </div>
            </div>

            {/* Other remaining features (skip QR + Multi-tenant + Reporting which are featured above) */}
            {FEATURES.slice(1).filter((f) => f.title !== "Guest check-in & QR posters" && f.title !== "Multi-tenant teams" && f.title !== "Reporting & revenue").map((f) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className="group relative p-6 rounded-xl bg-card border border-border hover:border-border-md transition-colors"
                >
                  <div className="w-10 h-10 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center mb-5">
                    <Icon className="w-5 h-5 text-primary" />
                  </div>
                  <h3 className="text-lg font-medium mb-2">{f.title}</h3>
                  <p className="text-sm text-foreground/70 font-light leading-relaxed">{f.body}</p>
                </div>
              );
            })}

            {/* Built for speed */}
            <div className="p-6 rounded-xl bg-card border border-border">
              <div className="w-10 h-10 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center mb-5">
                <Zap className="w-5 h-5 text-primary" />
              </div>
              <h3 className="text-lg font-medium mb-2">Built for speed</h3>
              <p className="text-sm text-foreground/70 font-light leading-relaxed">
                Optimistic UI, debounced sync and zero-config realtime.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Timeline preview */}
      <section id="preview" className="relative py-20 md:py-28 px-4 md:px-8">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-[1fr_1.4fr] gap-10 lg:gap-16 items-center">
          <div>
            <div className="flex items-center gap-3 mb-5"><span className="h-px w-8 bg-primary/40" aria-hidden /><p className="text-[11px] font-medium text-primary tracking-[0.2em] uppercase">02 — Timeline scheduling</p></div>
            <h2 className="text-3xl md:text-5xl font-light tracking-tight mb-5">
              A schedule that thinks
              <br /> like an operator.
            </h2>
            <p className="text-base text-foreground/70 font-light leading-relaxed mb-6">
              Drop a guest into any open slot. Block a pod for maintenance.
              Walk-ins fill themselves. Overnight events just work.
            </p>
            <ul className="space-y-3 text-sm text-foreground/70 font-light">
              {[
                "Drag-and-drop across pods and hours",
                "Per-event experience restrictions",
                "Auto-launch on slot start, auto-reset on idle",
                "Real-time conflict prevention",
              ].map((t) => (
                <li key={t} className="flex items-start gap-3">
                  <span className="mt-1.5 w-1 h-1 rounded-full bg-primary flex-shrink-0" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative">
            <div className="absolute -inset-6 bg-primary/5 blur-3xl rounded-full pointer-events-none" aria-hidden />
            <div className="relative">
              <TimelineMockup />
            </div>
          </div>
        </div>
      </section>

      {/* Reporting */}
      <section className="relative py-20 md:py-28 px-4 md:px-8 border-t border-border">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-10 lg:gap-16 items-center">
          <div>
            <div className="flex items-center gap-3 mb-5"><span className="h-px w-8 bg-primary/40" aria-hidden /><p className="text-[11px] font-medium text-primary tracking-[0.2em] uppercase">03 — Reporting</p></div>
            <h2 className="text-3xl md:text-5xl font-light tracking-tight mb-5">
              Numbers you can
              <br /> actually trust.
            </h2>
            <p className="text-base text-foreground/75 font-light leading-relaxed mb-6">
              Revenue, utilisation, no-shows and experience mix — all backed by
              Stripe and ready to share with partners or investors.
            </p>
            <ul className="space-y-3 text-sm text-foreground/70 font-light">
              {[
                "Stripe-backed revenue, deduplicated for series",
                "Pod utilisation and experience distribution",
                "Per-event comparison and overview tabs",
                "No-show metrics that exclude waiting-list auto-fills",
              ].map((t) => (
                <li key={t} className="flex items-start gap-3">
                  <span className="mt-1.5 w-1 h-1 rounded-full bg-primary flex-shrink-0" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative">
            <div className="absolute -inset-6 bg-primary/5 blur-3xl rounded-full pointer-events-none" aria-hidden />
            <div className="relative"><ReportingMockup /></div>
          </div>
        </div>
      </section>

      {/* Experiences */}
      <section className="relative py-20 md:py-28 px-4 md:px-8">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-10 lg:gap-16 items-center">
          <div>
            <div className="flex items-center gap-3 mb-5"><span className="h-px w-8 bg-primary/40" aria-hidden /><p className="text-[11px] font-medium text-primary tracking-[0.2em] uppercase">04 — Experiences</p></div>
            <h2 className="text-3xl md:text-5xl font-light tracking-tight mb-5">
              Curate every title
              <br /> in your catalogue.
            </h2>
            <p className="text-base text-foreground/75 font-light leading-relaxed mb-6">
              Define duration, artwork and active state for every experience.
              Restrict which films play in which event with a single multi-select.
            </p>
            <ul className="space-y-3 text-sm text-foreground/70 font-light">
              {[
                "Per-event experience restrictions",
                "Active / hidden states with one-click toggles",
                "Two-step delete to prevent accidents",
                "Duration filters for fast scheduling",
              ].map((t) => (
                <li key={t} className="flex items-start gap-3">
                  <span className="mt-1.5 w-1 h-1 rounded-full bg-primary flex-shrink-0" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative">
            <div className="absolute -inset-6 bg-primary/5 blur-3xl rounded-full pointer-events-none" aria-hidden />
            <div className="relative"><ExperiencesMockup /></div>
          </div>
        </div>
      </section>

      {/* Events */}
      <section className="relative py-20 md:py-28 px-4 md:px-8">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-10 lg:gap-16 items-center">
          <div className="relative order-2 lg:order-1">
            <div className="absolute -inset-6 bg-primary/5 blur-3xl rounded-full pointer-events-none" aria-hidden />
            <div className="relative"><EventsMockup /></div>
          </div>
          <div className="order-1 lg:order-2">
            <div className="flex items-center gap-3 mb-5"><span className="h-px w-8 bg-primary/40" aria-hidden /><p className="text-[11px] font-medium text-primary tracking-[0.2em] uppercase">05 — Events</p></div>
            <h2 className="text-3xl md:text-5xl font-light tracking-tight mb-5">
              Plan a night,
              <br /> or a whole season.
            </h2>
            <p className="text-base text-foreground/75 font-light leading-relaxed mb-6">
              Single shows, multi-day series, flat-fee or pay-per-slot.
              Status — active, upcoming, completed, archived — is computed for you.
            </p>
            <ul className="space-y-3 text-sm text-foreground/70 font-light">
              {[
                "Calendar and sortable list views",
                "Multi-day series with auto-named days",
                "Flat-fee or per-ticket pricing",
                "Optional Stripe prepayment requirement",
              ].map((t) => (
                <li key={t} className="flex items-start gap-3">
                  <span className="mt-1.5 w-1 h-1 rounded-full bg-primary flex-shrink-0" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Mobile Station */}
      <section className="relative py-20 md:py-28 px-4 md:px-8">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-10 lg:gap-16 items-center">
          <div className="flex justify-center lg:justify-end order-2 lg:order-1">
            <MobileMockup />
          </div>
          <div className="order-1 lg:order-2">
            <div className="flex items-center gap-3 mb-5"><span className="h-px w-8 bg-primary/40" aria-hidden /><p className="text-[11px] font-medium text-primary tracking-[0.2em] uppercase">06 — Station mode · mobile</p></div>
            <h2 className="text-3xl md:text-5xl font-light tracking-tight mb-5">
              The floor in
              <br /> your pocket.
            </h2>
            <p className="text-base text-foreground/70 font-light leading-relaxed mb-6">
              Station managers get a dedicated mobile experience — setup requests,
              schedule, pod status and 6-digit guest check-in, all one tap away.
            </p>
            <ul className="space-y-3 text-sm text-foreground/70 font-light">
              {[
                "Audible alerts for new requests and pod errors",
                "Acknowledge → Done flow auto-launches the experience",
                "QR & 6-digit check-in for guests",
                "Read-only by design — safe for the whole team",
              ].map((t) => (
                <li key={t} className="flex items-start gap-3">
                  <span className="mt-1.5 w-1 h-1 rounded-full bg-primary flex-shrink-0" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>


      {/* How it works */}
      <section id="how" className="relative py-20 md:py-28 px-4 md:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="max-w-2xl mb-14">
            <div className="flex items-center gap-3 mb-5"><span className="h-px w-8 bg-primary/40" aria-hidden /><p className="text-[11px] font-medium text-primary tracking-[0.2em] uppercase">07 — How it works</p></div>
            <h2 className="text-3xl md:text-5xl font-light tracking-tight">
              From schedule to launch in three steps.
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {STEPS.map((s, i) => (
              <div key={s.n} className="relative p-8 rounded-xl bg-card border border-border">
                <div className="text-xs font-medium text-primary mb-6 tracking-widest">{s.n}</div>
                <h3 className="text-2xl font-medium mb-3">{s.title}</h3>
                <p className="text-sm text-foreground/70 font-light leading-relaxed">{s.body}</p>
                {i < STEPS.length - 1 && (
                  <ArrowRight className="hidden md:block absolute top-1/2 -right-3 -translate-y-1/2 w-5 h-5 text-border-md" />
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Stats band */}
      <section className="relative py-20 px-4 md:px-8">
        <div className="max-w-5xl mx-auto p-10 md:p-14 rounded-2xl bg-card border border-border text-center relative overflow-hidden">
          <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[600px] h-[600px] bg-primary/10 blur-3xl rounded-full pointer-events-none" aria-hidden />
          <div className="relative">
            <div className="flex items-center justify-center gap-3 mb-5">
              <span className="h-px w-8 bg-primary/40" aria-hidden />
              <p className="text-[11px] font-medium text-primary tracking-[0.2em] uppercase">Built for scale</p>
              <span className="h-px w-8 bg-primary/40" aria-hidden />
            </div>
            <p className="text-2xl md:text-4xl font-light tracking-tight leading-tight">
              Designed for venues running <span className="text-foreground font-medium">20+ pods</span> in parallel,
              <br className="hidden md:block" />
              with multi-tenant teams and real-time sync across every station.
            </p>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="relative py-24 md:py-32 px-4 md:px-8">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="text-3xl md:text-5xl font-light tracking-tight mb-6">
            Ready to run your floor?
          </h2>
          <p className="text-base md:text-lg text-foreground/75 mb-10 font-light">
            Request access for your venue, or sign in to your existing dashboard.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button asChild size="lg" className="rounded-md font-medium">
              <Link to="/request-access">
                Request access
                <ArrowRight className="w-4 h-4" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="secondary" className="rounded-md font-medium">
              <Link to="/app">Sign in</Link>
            </Button>
          </div>
        </div>
      </section>
      </main>

      {/* Footer */}
      <footer className="relative border-t border-border py-10 px-4 md:px-8 mt-10">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <PoeticsPodsSvg className="h-4 text-muted-foreground" />
          </div>
          <p className="text-xs text-muted-foreground font-light">
            © {new Date().getFullYear()} Poetics. All rights reserved.
          </p>
          <div className="flex items-center gap-5 text-xs text-muted-foreground">
            <a href="mailto:hello@poeticsvr.com" className="hover:text-foreground transition-colors">
              Contact
            </a>
            <Link to="/app" className="hover:text-foreground transition-colors">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

