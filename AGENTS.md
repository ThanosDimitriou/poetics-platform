# AGENTS.md — Master Platform Guide & Autonomous Agent Engineering Handbook

Entry point for any AI coding assistant (Antigravity, Claude, Copilot, etc.) and human engineers. Read this file fully before taking action.

---

## 1. Project Mission & System Architecture

**Poetics Platform** is an enterprise operations platform for location-based virtual reality (LBVR) experiences. It unifies cloud booking, multi-tenant fleet telemetry, spatial floor plan orchestration, and headset runtime execution across Meta Quest 3 / 3S devices.

```
[Public Web / Kiosk QR] ──HTTP──> [Booking / Ticketing Engine]
                                          │
                                   Postgres + RLS
                                          ▼
[Desktop / Mobile Dashboard] <──Realtime WSS──> [Supabase Backend]
                                          │
                                   pods:{org_id} (Private Channels)
                                          ▼
                               [Connected Headset Companion (Quest 3S)]
                                          
[Standalone Offline Kiosk APK] ──(Autonomous Meta Spatial SDK 360° Player)
```

---

## 2. Fundamental Operating Rules & Agent Invariants

> [!IMPORTANT]
> **RULE 1: Git Push Safety Policy**  
> **NEVER push to Git unless explicitly instructed by the operator.** Committing locally is allowed and encouraged. Pushing is NEVER automatic. Always verify `git status --short` before committing. If uncommitted changes accumulate, prompt the operator.

> [!IMPORTANT]
> **RULE 2: Hermetic Development & Zero Production Database Touches**  
> Never perform live writes, destructive mutations, or call state-mutating Edge Functions against the production cloud Supabase instance (`dwgifesmojknuwjgdxgc.supabase.co`). All automated test suites, development flows, and quality gates must run 100% hermetically offline using mock data or local loopbacks.

> [!IMPORTANT]
> **RULE 3: Deterministic Quality Gate (`pnpm verify` / `./scripts/quality_gate.sh`)**  
> Never rely on probabilistic self-assessment. Before concluding any task or declaring completion, run `./scripts/quality_gate.sh` (or `pnpm verify`). All 5 stages (conflict detection, linting, typechecking, unit tests, and production bundle build) must exit with code 0.

> [!IMPORTANT]
> **RULE 4: Leftover Merge Conflict Scanning**  
> Source files must be scanned for git conflict markers (`<<<<<<<`, `=======`, `>>>>>>>`) via `./scripts/check_conflict_markers.sh`. Zero conflict markers are tolerated.

> [!IMPORTANT]
> **RULE 5: Visual Inspection & Review Loop**  
> For UI and WebXR changes, inspect visual artifacts and verify console hygiene: **0 unhandled exceptions**, **0 fatal framework warnings**, and **0 404 asset errors**. When generating showcase videos (`python3 scripts/record_showcase.py`), review the composite recording before handoff.

> [!IMPORTANT]
> **RULE 6: Multi-Tenant RLS & Platform Owner Isolation**  
> Multi-tenant organizations are strictly isolated by `organization_id` via Supabase Row-Level Security (RLS). The `platform_owner` role is a hidden virtual `super_admin` with cross-tenant observability; never leak cross-tenant records into standard tenant views.

---

## 3. Master Feature Catalog (All 10 Platform Domains)

| Domain | Area | Key Routes & Components | Primary Services & Hooks |
|:---:|---|---|---|
| **1** | **Auth & Multi-Tenancy** | `/login`, `/platform`, `PlatformDashboard`, `PlatformOrgPage` | `useAuth`, `useOrganization`, `useRoles`, RLS policies |
| **2** | **Control Center & Pod Grid** | `/app`, `ControlCenterPage`, `PodCard`, `PodCountdownBadge` | `usePods`, `usePodDevices`, `usePodPlayback`, `usePodCountdown` |
| **3** | **2D Spatial Floor Map** | `FloorMapView`, `FloorMapPod`, scale math | `useFloorDimensions`, drag/nudge handlers, grid snap |
| **4** | **Headset Companion (Online)** | `apps/headset-android` (Quest 3S target) | Supabase Realtime `pods:{org_id}`, telemetry heartbeat, volume |
| **5** | **Standalone Kiosk (Offline)** | `apps/kiosk` (Quest 3S target) | Meta Spatial SDK, ExoPlayer HEVC, lock-task admin mode, subtitles |
| **6** | **Device Management & Pairing** | `/app/devices`, `DevicesPage`, `PairHeadsetDialog` | `usePodDevices`, pair code generation, hardware battery/thermal |
| **7** | **Booking & Ticketing** | `/book/:slug`, `BookingPage`, `BookingCalendar` | `useBookingFlow`, Stripe checkout, QR/numeric checkin codes |
| **8** | **Scheduling & Timeslots** | `TimeslotView`, `EventsManager`, `GuestsManager` | `useTimeslots`, `useEvents`, reservation auto-assignment |
| **9** | **Mobile Station Layout** | `MobileStationLayout`, `ActiveViewerCard` | Quick pod launch, setup request queue ("On It" / "Done") |
| **10** | **Analytics & Reports** | `/app/reports`, `ReportsPage`, stats charts | `computeAggregateStats`, `computeEventStats`, CSV export |

---

## 4. Hardware Fleet Operations (Meta Quest 3S)

The platform includes automated ADB fleet tooling in [`scripts/quest_fleet.sh`](file:///Volumes/externalMac/GitLab/poetics-platform/scripts/quest_fleet.sh):

```sh
# Check connected headsets, battery levels, streaming volume, and running app
./scripts/quest_fleet.sh status

# Sideload & launch the online Headset Companion
./scripts/quest_fleet.sh launch-companion

# Sideload & launch the standalone offline Kiosk player
./scripts/quest_fleet.sh launch-kiosk

# Extend display timeout for uninterrupted testing sessions
./scripts/quest_fleet.sh stay-awake

# Stream formatted logcat filtered to Poetics tags
./scripts/quest_fleet.sh logcat
```

---

## 5. Automated Walkthrough & Showcase Video Pipeline

Showcase videos can be recorded without human intervention using [`scripts/record_showcase.py`](file:///Volumes/externalMac/GitLab/poetics-platform/scripts/record_showcase.py):
1. Captures Meta Quest 3S video feed over ADB.
2. Drives Playwright Dashboard HUD.
3. Synchronizes playback state (Play $\rightarrow$ Pause $\rightarrow$ Resume $\rightarrow$ Volume).
4. Composites split-screen master 1080p MP4 with hardware telemetry overlay.

Run via:
```sh
pnpm record:showcase
```

---

## 6. Self-Healing & Error Recovery

- **Inner Development Loop (< 10s)**:
  - Run fast checks while actively coding: `pnpm --filter @poetics/dashboard test src/test/<file>.test.tsx`
- **Master Quality Gate**:
  - Run full suite: `./scripts/quality_gate.sh` (or `pnpm verify`)
- **Circuit Breaker Protocol**:
  - If a gate or test fails **3 consecutive times** on the same issue:
    1. Halt execution to prevent token burn.
    2. Formulate a structured Root Cause Analysis (RCA) with the exact command, stack trace, and 2 proposed remedies for operator review.

---

## 7. Modules & Directory Layout

- **`apps/dashboard/`** — React 19 + Vite + Tailwind CSS + shadcn/ui SPA dashboard.
- **`apps/headset-android/`** — VR headset companion app (Quest 3S). Dashboard-paired, realtime-driven.
- **`apps/kiosk/`** — Standalone offline kiosk APK. Fully autonomous — no dashboard, no pairing, no network.
- **`packages/contracts/`** — Shared TypeScript payload interfaces, schemas, and contract tests.
- **`supabase/`** — Postgres migrations, seeds, RLS policies, and Deno Edge Functions.
- **`scripts/`** — Quality gate, conflict marker scanner, fleet ADB tooling, and showcase recorders.

---

## 8. Priority Reading Order

Before any non-trivial task, read:
1. `docs/PROJECT_STATE.md` — high-level status of the monorepo migration and completed milestones.
2. Plus the spec relevant to the task:
   - Dashboard work $\rightarrow$ `docs/dashboard-realtime-expectations.md`
   - Headset / device work $\rightarrow$ `docs/headset-client.md` + `docs/headset-realtime-spec.md`
   - UI / visual work $\rightarrow$ `docs/poetics-design-system.md`
   - Kiosk architecture $\rightarrow$ `.agents/skills/poetics-kiosk/SKILL.md`
   - Local dev setup $\rightarrow$ `docs/runbooks/local-dev.md`
   - Release process $\rightarrow$ `docs/runbooks/release.md`
