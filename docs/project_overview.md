# Poetics Ecosystem — Project Overview

## What Is Poetics?

**Poetics** is a **VR experience management platform** for operating immersive VR events. Think of it as an event/venue management system where:

- An **operator** manages VR "pods" (stations with Quest headsets) from a web dashboard
- **Guests** book timeslots, arrive at an event, and get immersive VR experiences played on the headsets
- The dashboard communicates with headsets **in real-time** to launch/stop video experiences, monitor battery, and track playback

The system has three core components, each living in its own repository:

---

## The Three Repositories

### 1. `poetics-pods` — The Operator Dashboard (Source of Truth)
**Path:** `/Users/iliaschrysovergis/GitHub/poetics-pods`
**Tech:** React + Vite + TypeScript + Tailwind CSS + shadcn/ui
**Origin:** Built with [Lovable](https://lovable.dev) (an AI-assisted app builder)

This is the **web dashboard** that operators use to run VR events. It is the original, production source-of-truth for all dashboard logic.

**Key features:**
| Feature | Description |
|---------|-------------|
| **Timeslot Management** | Schedule VR experiences across time slots and pods |
| **Control Center** | Real-time pod monitoring — launch/stop experiences, see battery, playback position |
| **Events Manager** | Create and configure multi-day VR events |
| **Experiences Manager** | Define VR experiences (each maps to a video file on headsets) |
| **Device Management** | Pair/unpair Quest headsets, monitor device health |
| **Floor Map** | Visual layout of pod positions |
| **Booking System** | Guest-facing booking flow with QR codes, Stripe checkout |
| **Team/Settings** | Org membership, invitations, access requests |
| **Platform Admin** | Multi-org management for platform owners |
| **Reports** | Event analytics and session summaries |

**Backend:** Supabase (Postgres + Realtime + Edge Functions)  
**Supabase project:** `bvkjeemjklwufwiiobcq` (original) → migrating to `dwgifesmojknuwjgdxgc` (new)

---

### 2. `poetics-vr-player` — The Quest Headset App (Source of Truth)
**Path:** `/Users/iliaschrysovergis/GitHub/poetics-vr-player`
**Tech:** Android/Kotlin (Gradle), targets Meta Quest 2/3/3S
**Package:** `com.poetics.player.lobby`

This is the **companion Android app** that runs on each Quest headset. It is a **fullscreen VR video player** controlled remotely by the dashboard.

**Key capabilities:**
| Capability | Description |
|-----------|-------------|
| **Pairing** | 6-digit code exchange → receives a long-lived `device_token` |
| **Heartbeat** | Reports battery, playback state, position every 5s to the backend |
| **Command execution** | Receives and executes `launch`, `stop`, `pause`, `reboot`, `set_volume` commands |
| **Realtime** | Low-latency presence + telemetry broadcast + instant command push via Supabase Realtime |
| **Kiosk mode** | Auto-plays assigned experience on headset wake |
| **360° video playback** | Fullscreen immersive playback with subtitle support |
| **Admin panel** | Hidden on-device diagnostics panel for techs |

**Source structure:**
```
app/src/main/kotlin/com/poetics/player/
├── Constants.kt          # Supabase URL, anon key, intervals
├── PoeticsApp.kt         # Application entry point
├── BootReceiver.kt       # Auto-start on boot
├── command/              # Command parsing and execution
├── data/                 # Data models and persistence
├── kiosk/                # Kiosk mode logic
├── network/              # HTTP client, heartbeat, pairing
├── playback/             # Video player (ExoPlayer)
├── realtime/             # Supabase Realtime channel management
├── service/              # Background heartbeat service
└── ui/                   # Pairing screen, idle screen, admin panel
```

---

### 3. `poetics-platform` — The Owned Monorepo (Consolidation Target)
**Path:** `/Users/iliaschrysovergis/GitHub/poetics-platform`
**Tech:** pnpm workspace monorepo
**GitHub:** `ThanosDimitriou/poetics-platform`

This is the **new, owned monorepo** that consolidates both the dashboard and the headset app into a single repository, **replacing Lovable-managed scaffolding** with owned infrastructure.

**Workspace structure:**
```
poetics-platform/
├── apps/
│   ├── dashboard/           # ← Bulk-synced from poetics-pods
│   └── headset-android/     # ← Bulk-synced from poetics-vr-player
├── packages/
│   └── contracts/           # Shared TypeScript contracts
├── supabase/
│   ├── functions/           # Edge Functions (pair-device, heartbeat, etc.)
│   └── migrations/          # Schema migrations (000001–000012+)
├── docs/
│   ├── AGENT_HANDOFF.md     # Detailed state for agent continuity
│   └── NEXT_AGENT_PROMPT.md # Ready-to-use continuation prompt
└── infra/                   # Infrastructure config
```

**New Supabase project:** `dwgifesmojknuwjgdxgc` (replacing the original `bvkjeemjklwufwiiobcq`)

---

## How They Connect

```mermaid
graph TB
    subgraph "Source Repos (Original)"
        PODS["poetics-pods<br/>(Dashboard Source)"]
        VR["poetics-vr-player<br/>(Headset Source)"]
    end

    subgraph "Consolidation Target"
        PLAT["poetics-platform<br/>(Owned Monorepo)"]
        DASH["apps/dashboard"]
        HEAD["apps/headset-android"]
        CONTRACTS["packages/contracts"]
        SUPA["supabase/"]
    end

    subgraph "Shared Backend"
        SB["Supabase<br/>(Postgres + Realtime + Edge Functions)"]
    end

    PODS -->|"bulk-synced"| DASH
    VR -->|"bulk-synced"| HEAD
    PLAT --- DASH
    PLAT --- HEAD
    PLAT --- CONTRACTS
    PLAT --- SUPA

    DASH <-->|"HTTP + Realtime"| SB
    HEAD <-->|"HTTP + Realtime"| SB
    SUPA -->|"migrations + functions"| SB
```

### The Migration Story

| Aspect | Before | After (platform) |
|--------|--------|-------------------|
| Dashboard | `poetics-pods` (Lovable-managed) | `apps/dashboard` (owned, Lovable stripped) |
| Headset | `poetics-vr-player` (standalone) | `apps/headset-android` (in monorepo) |
| Backend | `bvkjeemjklwufwiiobcq` Supabase project | `dwgifesmojknuwjgdxgc` Supabase project |
| Auth | Lovable OAuth broker | Direct Supabase Google OAuth |
| Deploy | Lovable Cloud | Self-owned |

> [!IMPORTANT]
> The source repos (`poetics-pods` and `poetics-vr-player`) remain the **source of truth** for their respective features. The platform monorepo is a consolidation that should preserve parity — not simplify or re-scaffold.

---

## The Dashboard ↔ Headset Communication Contract

This is the critical integration point that ties everything together:

```mermaid
sequenceDiagram
    participant Op as Operator Dashboard
    participant SB as Supabase Backend
    participant HMD as Quest Headset

    Note over Op,HMD: 1. Pairing (one-time)
    Op->>SB: Generate 6-digit pair code
    HMD->>SB: POST /pair-device {pair_code}
    SB-->>HMD: {device_token, device_id, org_id, realtime session}

    Note over Op,HMD: 2. Heartbeat Loop (every 5s)
    loop Every 5 seconds
        HMD->>SB: POST /device-heartbeat {battery, playback_state, position}
        SB-->>HMD: {ok, pending_commands[], kiosk{}}
    end

    Note over Op,HMD: 3. Realtime (fast path, parallel)
    HMD->>SB: Subscribe to pods:{org_id} channel (private)
    HMD->>SB: Presence track (online/offline)
    HMD->>SB: Broadcast telemetry (1s while playing)
    Op->>SB: Broadcast command (launch/stop)
    SB-->>HMD: Instant command delivery

    Note over Op,HMD: 4. Command Flow (e.g., Launch)
    Op->>SB: Insert pod_device_commands row
    SB-->>HMD: Command via Realtime broadcast OR next heartbeat
    HMD->>HMD: Resolve video file, start playback
    HMD->>SB: POST /device-ack-command {status: "ack"}
    HMD->>SB: Heartbeat now reports playing + position + duration
    Op->>Op: Dashboard shows live countdown from device telemetry
```

### Key Supabase Tables

| Table | Purpose |
|-------|---------|
| `pod_devices` | One row per paired headset (status, last_seen_at) |
| `pod_device_telemetry` | Live battery + playback state per device |
| `pod_device_commands` | Command queue (launch, stop, pause, etc.) |
| `experiences` | VR experiences with `video_file_name` mapping |
| `organizations` | Multi-tenant org structure |
| `timeslot_events` | Scheduled event timeslots |
| `timeslot_reservations` | Guest bookings |

### Deployed Edge Functions

| Function | Called by |
|----------|----------|
| `pair-device` | Headset (pairing) |
| `device-heartbeat` | Headset (5s loop) |
| `device-ack-command` | Headset (command ack) |
| `device-presence-sweep` | Cron (mark offline devices) |
| `mint-file-url` | Dashboard (signed URLs) |
| `get-availability` | Guest booking page |
| `book-slot` | Guest booking page |
| `create-checkout-session` | Stripe payment flow |
| `claim-invitation` / `accept-invite` | Team management |
| `send-booking-confirmation` | Booking flow |
| `stripe-webhook` | Stripe |

---

## Current Status

> [!NOTE]
> The `poetics-platform` monorepo has reached a functional state where:
> - The dashboard builds, lints, typechecks, and runs against production data
> - The headset app builds and has been validated on a Quest 3S
> - Google OAuth works end-to-end
> - Realtime connection between dashboard and headset is working (subscribe, presence, telemetry, commands)
> - Production data from the old Supabase project has been imported

### Known TODOs
- Port remaining dashboard feature surface from `poetics-pods`
- Replace scaffolded Edge Function TODO sections with production logic
- Tighten dashboard auth and organization context
- Finish headset feature migration beyond core pairing/realtime/heartbeat/ack
- Make dashboard ↔ headset connection absolutely robust/reliable
