# Dashboard Test Spec

This document is an implementation brief for an agent. Read it in full before writing any code.

---

## Scope

**In scope:** Every dashboard-owned feature — routing, auth, CRUD pages, reports, settings, scheduling, setup requests, offline sync.

**Out of scope:** Anything that crosses the boundary into the VR headset. Specifically:
- `enqueueDeviceCommandForPod` and anything in `src/lib/deviceCommands.ts`
- `usePodPlayback`, `usePodLiveChannel`, `usePodDevices` (telemetry)
- Live playback state display (progress bars, phase labels, battery %, temperature)
- Device command delivery (launch/stop/volume/reboot sent to headset)
- `useAutoClearExpiredLaunch`
- The existing `src/test/realtime-devices.integration.test.ts` — do not modify it

When a component under test calls `enqueueDeviceCommandForPod`, mock it as `vi.fn()` and assert it was called with the expected arguments, but do not test the internals of that function.

---

## Stack & Tooling

- **Test runner:** Vitest (`pnpm --filter @poetics/dashboard test`)
- **Environment:** jsdom (already configured in `vitest.config.ts`)
- **React:** `@testing-library/react` v16 (already installed)
- **DOM matchers:** `@testing-library/jest-dom` (already installed, imported in `src/test/setup.ts`)
- **User events:** Install `@testing-library/user-event` if not already present (`pnpm --filter @poetics/dashboard add -D @testing-library/user-event`)
- **Path alias:** `@` resolves to `src/` (already configured in `vitest.config.ts`)

---

## Supabase Mocking Strategy

All tests that touch hooks or components must mock Supabase at the module boundary. Do NOT reach the real network.

Create a shared mock factory at `src/test/mocks/supabase.ts`:

```ts
// src/test/mocks/supabase.ts
import { vi } from 'vitest';

export const mockSelect = vi.fn().mockResolvedValue({ data: [], error: null });
export const mockInsert = vi.fn().mockResolvedValue({ data: null, error: null });
export const mockUpdate = vi.fn().mockResolvedValue({ data: null, error: null });
export const mockDelete = vi.fn().mockResolvedValue({ data: null, error: null });
export const mockUpsert = vi.fn().mockResolvedValue({ data: null, error: null });

const chainable = {
  select: () => chainable,
  insert: mockInsert,
  update: () => chainable,
  delete: () => chainable,
  upsert: mockUpsert,
  eq: () => chainable,
  neq: () => chainable,
  not: () => chainable,
  in: () => chainable,
  order: () => chainable,
  limit: () => chainable,
  maybeSingle: () => Promise.resolve({ data: null, error: null }),
  single: () => Promise.resolve({ data: null, error: null }),
  then: (resolve: (v: unknown) => void) => resolve({ data: [], error: null }),
};

export const mockFrom = vi.fn(() => chainable);

export const mockSupabase = {
  from: mockFrom,
  auth: {
    getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    signInWithPassword: vi.fn(),
    signInWithOAuth: vi.fn(),
    signOut: vi.fn(),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
  },
  channel: vi.fn(() => ({
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn().mockReturnThis(),
    unsubscribe: vi.fn(),
    send: vi.fn(),
    track: vi.fn(),
  })),
  removeChannel: vi.fn(),
};

vi.mock('@/integrations/supabase/client', () => ({ supabase: mockSupabase }));
```

In each component/hook test file, import this mock at the top before any component imports:

```ts
import '@/test/mocks/supabase';
```

---

## Shared Test Fixtures

Create `src/test/fixtures.ts` with the following baseline data. Tests can extend or override as needed.

```ts
// src/test/fixtures.ts
import type { Database } from '@/integrations/supabase/types';

type EventRow = Database['public']['Tables']['timeslot_events']['Row'];
type PodRow = Database['public']['Tables']['pods']['Row'];
type ReservationRow = Database['public']['Tables']['timeslot_reservations']['Row'];
type AssignmentRow = Database['public']['Tables']['timeslot_assignments']['Row'];
type CustomerBooking = Database['public']['Tables']['customer_bookings']['Row'];

export const mockPod = (overrides: Partial<PodRow> = {}): PodRow => ({
  id: 'pod-1',
  organization_id: 'org-1',
  name: 'Pod A',
  status: 'Active',
  kiosk_mode: false,
  selected_experience: null,
  staged_experience_id: null,
  launch_state: 'idle',
  launched_at: null,
  launched_by: null,
  duration_minutes: null,
  eta_end_at: null,
  x_position: 0,
  y_position: 0,
  sort_order: 0,
  notes: null,
  subtitle_enabled: false,
  subtitle_language: null,
  updated_by: null,
  updated_at: new Date().toISOString(),
  ...overrides,
});

export const mockEvent = (overrides: Partial<EventRow> = {}): EventRow => ({
  id: 'event-1',
  organization_id: 'org-1',
  name: 'Test Event',
  event_date: new Date().toISOString().slice(0, 10), // today
  start_time: '09:00',
  end_time: '21:00',
  slot_duration_minutes: 30,
  default_ticket_price: 20,
  booking_mode: 'timeslot',
  is_flat_fee: false,
  flat_fee_amount: null,
  requires_prepayment: false,
  kiosk_mode: false,
  is_active: false,
  status: null,
  series_id: null,
  series_name: null,
  created_at: new Date().toISOString(),
  ...overrides,
});

export const mockReservation = (overrides: Partial<ReservationRow> = {}): ReservationRow => ({
  id: 'res-1',
  event_id: 'event-1',
  organization_id: 'org-1',
  guest_name: 'Alice',
  film: 'Skyward',
  created_at: new Date().toISOString(),
  ...overrides,
});

export const mockAssignment = (overrides: Partial<AssignmentRow> = {}): AssignmentRow => ({
  id: 'asn-1',
  reservation_id: 'res-1',
  pod_id: 'pod-1',
  timeslot: '09:00',
  ticket_price: null,
  organization_id: 'org-1',
  created_at: new Date().toISOString(),
  ...overrides,
});

export const mockBooking = (overrides: Partial<CustomerBooking> = {}): CustomerBooking => ({
  id: 'booking-1',
  event_id: 'event-1',
  organization_id: 'org-1',
  guest_name: 'Alice',
  email: 'alice@example.com',
  experience: 'Skyward',
  status: 'confirmed',
  checked_in_at: null,
  created_at: new Date().toISOString(),
  ...overrides,
});
```

---

## Files to Create

```
apps/dashboard/src/
├── hooks/reports/
│   ├── computeHelpers.test.ts
│   ├── computeEventStats.test.ts
│   └── computeAggregateStats.test.ts
├── lib/
│   └── validation.test.ts
└── test/
    ├── mocks/
    │   └── supabase.ts
    ├── fixtures.ts
    ├── auth-flow.test.tsx
    ├── events-manager.test.tsx
    ├── experiences-manager.test.tsx
    ├── guests-manager.test.tsx
    ├── timeslot-view.test.tsx
    ├── control-center.test.tsx
    ├── setup-requests.test.tsx
    ├── reports.test.tsx
    └── settings.test.tsx
```

---

## 1. `computeHelpers.test.ts`

File: `src/hooks/reports/computeHelpers.test.ts`

Import `getSlotsPerPod`, `getEventPodCount`, `getEffectivePrice` from `./computeHelpers`.

### getSlotsPerPod

| # | description | event fields | expected |
|---|---|---|---|
| 1 | normal day window | start=08:00, end=20:00, slot=30 | 24 |
| 2 | exact slot boundary | start=09:00, end=10:00, slot=60 | 1 |
| 3 | fractional remainder discarded | start=09:00, end=10:30, slot=60 | 1 |
| 4 | overnight wrap (end < start) | start=22:00, end=02:00, slot=60 | 4 |
| 5 | same start and end time | start=09:00, end=09:00, slot=30 | 0 |
| 6 | slot larger than window | start=09:00, end=10:00, slot=90 | 0 |
| 7 | minimum slot 1 min | start=09:00, end=09:02, slot=1 | 2 |

### getEventPodCount

| # | description | eventPods | allPodsCount | expected |
|---|---|---|---|---|
| 8 | 3 pods assigned to event | 3 matching entries | 10 | 3 |
| 9 | no pods assigned → fallback | 0 matching entries | 10 | 10 |
| 10 | entries from other events ignored | 2 entries for event-A, 3 for event-B | 5 | 2 (when queried for event-A) |

### getEffectivePrice

| # | description | ticketPrice | eventDefault | expected |
|---|---|---|---|---|
| 11 | assignment price set | 25 | 20 | 25 |
| 12 | assignment null, default set | null | 20 | 20 |
| 13 | both null | null | null | 0 |
| 14 | assignment price zero | 0 | 20 | 0 (zero is a valid price, not falsy) |

---

## 2. `computeEventStats.test.ts`

File: `src/hooks/reports/computeEventStats.test.ts`

Import `computeEventStats` from `./computeEventStats`. Import helpers from `../test/fixtures` (adjust relative path as needed).

Build a `ReportData` object:
- 2 pods (`pod-1`, `pod-2`)
- 1 event: `id='event-1'`, `start=09:00`, `end=10:30`, `slot=30` → 3 slots/pod → 6 total slots
- 4 reservations (`res-1..res-4`) all for `event-1`
- 3 assignments (`res-1→pod-1@09:00`, `res-2→pod-2@09:00`, `res-3→pod-1@09:30`)
- 1 blocked slot for `event-1`
- `customerBookings`: 3 confirmed, 2 with `checked_in_at` set

| # | what to assert | expected |
|---|---|---|
| 15 | `reservations` count | 4 |
| 16 | `assignments` count | 3 |
| 17 | `filledSlots` | 3 |
| 18 | `totalSlots` (3 slots × 2 pods) | 6 |
| 19 | `occupancyRate` | 50 |
| 20 | `blockedSlots` count | 1 |
| 21 | `revenue` when all assignments use event default price (20) | 60 |
| 22 | assignment with explicit `ticket_price=35` overrides event default | that pod's contribution = 35 |
| 23 | `checkInRate` = 2 checked-in / 3 confirmed × 100 | ~66.67 (use toBeCloseTo) |
| 24 | waitlist event: `checkInRate` is `null` | null |
| 25 | timeslot event with 0 confirmed bookings: `checkInRate` is `0` | 0 |
| 26 | unassigned reservation → guest list entry has `pod='—'`, `timeslot='—'`, `price=0` | exact values |
| 27 | assigned reservation → guest list entry has correct pod name, timeslot, price | exact values |
| 28 | `topExperiences` sorted by count descending | most-booked film first |
| 29 | `revenueByPodData` sorted by revenue descending | highest revenue pod first |
| 30 | event not found in events array (bad eventId) → `totalSlots=0`, `occupancyRate=0` | no division by zero / no throw |
| 31 | blocked slots from other events are not counted | count = 0 |

---

## 3. `computeAggregateStats.test.ts`

File: `src/hooks/reports/computeAggregateStats.test.ts`

Import `computeAggregateStats` from `./computeAggregateStats`.

Build a `ReportData` with:
- 3 events: `event-A` (standalone, `is_flat_fee=false`), `event-B` and `event-C` sharing `series_id='s1'` with `flat_fee_amount=100`
- 2 pods
- Mix of timeslot and waitlist events
- Reservations/assignments spread across events
- Customer bookings: some checked-in, some not, one waitlist event excluded

| # | what to assert | expected |
|---|---|---|
| 32 | `totalEvents` counts series as 1 → 2 unique (standalone + series) | 2 |
| 33 | flat fee for 2-day series counted once (not twice) | `totalFlatFeeRevenue = 100` |
| 34 | standalone event with flat fee counted separately | adds its own amount |
| 35 | `totalRevenue = totalTicketRevenue + totalFlatFeeRevenue` | correct sum |
| 36 | `avgRevenuePerEvent = totalRevenue / uniqueEventCount` | correct |
| 37 | check-in rate denominator excludes waitlist event bookings | only timeslot bookings counted |
| 38 | `noShowRate = 100 − checkInRate` (use toBeCloseTo) | correct |
| 39 | `experienceDistribution` percentages: sum across all experiences = 100 | within 0.01 |
| 40 | empty experience name (`''` or whitespace) excluded from `topExperiences` | not present in array |
| 41 | pod with no events assigned: filtered out of `podUtilization` | not in array |
| 42 | `podUtilization` entries sorted by `utilizationPercent` descending | correct order |
| 43 | `experienceAvgPrice`: avg = totalRevenue / bookings for that film | correct |
| 44 | `trendData` sorted by `event_date` ascending | chronological |
| 45 | `eventComparisons` waitlist event has `checkInRate: null` | null |
| 46 | `eventComparisons` timeslot event has numeric `checkInRate` | number |
| 47 | `peakTimeslot` is the timeslot with most assignments for that event | correct string |
| 48 | `timeslotMaxCount` = largest single-timeslot count across all assignments | correct |
| 49 | no events at all → `totalEvents=0`, `avgRevenuePerEvent=0`, no divide-by-zero | safe |
| 50 | no assignments → `totalRevenue = totalFlatFeeRevenue` only | correct |

---

## 4. `validation.test.ts`

File: `src/lib/validation.test.ts`

Read `src/lib/validation.ts` first to find the exact exported constants and functions. Write assertions against whatever is exported there.

| # | field | scenario | expected |
|---|---|---|---|
| 51 | `POD_NAME` max | string of exactly max length | valid / does not throw |
| 52 | `POD_NAME` exceeded | string of max+1 | rejected / truncated |
| 53 | `GUEST_NAME` empty | `''` | invalid |
| 54 | `GUEST_NAME` whitespace only | `'   '` | invalid |
| 55 | `EXPERIENCE_NAME` at max | valid |
| 56 | `NOTES` at max (1000) | valid |
| 57 | `NOTES` at 1001 | invalid / truncated |
| 58 | `video_file_name` at 200 | valid |
| 59 | `video_file_name` at 201 | truncated to 200 |
| 60 | `OPERATOR_NAME` at 50 | valid |
| 61 | `OPERATOR_NAME` at 51 | invalid |

If `validation.ts` only exports constants (not functions), write tests that assert the constant values directly and write separate helper tests for trim/length logic in the dialogs that use them.

---

## 5. `auth-flow.test.tsx`

File: `src/test/auth-flow.test.tsx`

Mock strategy:
- `vi.mock('@/hooks/useAuth')` — return controlled `useAuth` state
- `vi.mock('@/integrations/supabase/client', ...)` — from shared mock
- Wrap render in `<MemoryRouter>` + `<QueryClientProvider>`

| # | scenario | setup | expected DOM / call |
|---|---|---|---|
| 62 | unauthenticated | `isAuthenticated=false`, `isValidating=false` | `LoginPage` renders (email input present) |
| 63 | validating session | `isValidating=true` | Spinner/skeleton, no redirect |
| 64 | auth'd, memberships loading | `isAuthenticated=true`, `membershipsLoaded=false` | Skeleton, not `NoAccessPage` |
| 65 | auth'd, no memberships | `isAuthenticated=true`, `membershipsLoaded=true`, `memberships=[]` | `NoAccessPage` renders |
| 66 | 1 org membership | single membership | `Dashboard` renders (sidebar present), skips `OrgSelectPage` |
| 67 | 2+ org memberships | multiple memberships | `OrgSelectPage` renders (org list visible) |
| 68 | select org on `OrgSelectPage` | click first org card | org selection callback called with org id |
| 69 | login: correct credentials | `signInWithPassword` mocked to resolve | auth transition triggered |
| 70 | login: wrong credentials | `signInWithPassword` rejects with error message | error displayed on page, stays on `LoginPage` |
| 71 | Google OAuth button click | click Google button | `signInWithOAuth` called with `{ provider: 'google' }` |
| 72 | `admin` role: Reports tab hidden | `allowedRole='admin'` | no "Reports" link in sidebar |
| 73 | `super_admin` role: Reports tab visible | `allowedRole='super_admin'` | "Reports" link in sidebar |
| 74 | `station_manager`: Control Center is read-only | `operatorMode='STATION'` | pod action buttons absent or disabled |

---

## 6. `events-manager.test.tsx`

File: `src/test/events-manager.test.tsx`

Mock `useEvents` and `useExperiences`. Render `<EventsManager />` inside providers.

### Status badges (computed from date)

| # | scenario | event_date / status | badge text |
|---|---|---|---|
| 75 | future date | tomorrow, no status | "Upcoming" |
| 76 | today's date | today, no status | "Active" |
| 77 | past date | yesterday, no status | "Completed" |
| 78 | explicit archived status | any date, `status='archived'` | "Archived" |

### Filters

| # | scenario | expected |
|---|---|---|
| 79 | empty state | "No events found" message |
| 80 | text search matches name | non-matching rows hidden |
| 81 | text search no match | all rows hidden, empty state shown |
| 82 | status filter "active" | only today's events shown |
| 83 | status filter "upcoming" | only future events |
| 84 | date range filter: `from` set | events before that date hidden |
| 85 | date range filter: `to` set | events after that date hidden |
| 86 | "Clear filters" resets | all events visible |
| 87 | List ↔ Calendar view toggle | calendar renders (look for date grid) |

### Row actions

| # | scenario | expected |
|---|---|---|
| 88 | "Edit" opens dialog pre-filled | dialog visible, name field has event name |
| 89 | "Clone" calls `cloneEvent` | `cloneEvent` called with event id |
| 90 | "Delete" requires typing name | confirm button disabled until exact name typed |
| 91 | "Delete" with correct name | `deleteEvent` called after confirm |
| 92 | "View in Timeslots" | `setActiveEvent` called; navigation to `/app/timeslots` |

### Series actions

| # | scenario | expected |
|---|---|---|
| 93 | multi-day event shows "N days" badge | badge shows correct day count |
| 94 | "Delete series" option present on series event | option visible in actions menu |
| 95 | "Delete series" calls `deleteEventSeries` | called with series_id |
| 96 | "Rename series" dialog appears | input pre-filled with current series name |
| 97 | "Rename series" submit | `renameEventSeries` called with series_id + new name |

### EventConfigDialog validation

| # | scenario | expected |
|---|---|---|
| 98 | submit with empty name | error message, form not submitted |
| 99 | slot_duration_minutes = 0 | error, form not submitted |
| 100 | flat fee toggle on | `flat_fee_amount` input appears |
| 101 | submit flat fee with empty amount | error |
| 102 | booking mode "waitlist" | correct value sent to `createEvent` |

---

## 7. `experiences-manager.test.tsx`

File: `src/test/experiences-manager.test.tsx`

Mock `useExperiences`. Render `<ExperiencesManager />`.

| # | scenario | expected |
|---|---|---|
| 103 | duration filter "< 5 min" | only experiences with duration_minutes < 5 shown |
| 104 | duration filter "> 30 min" | only those > 30 min |
| 105 | status filter "inactive" | only inactive experiences |
| 106 | type filter "interactive" | only interactive=true |
| 107 | text search | non-matching hidden |
| 108 | clear filters | all visible again |
| 109 | "New Experience" button | dialog opens |
| 110 | submit empty name | error, not submitted |
| 111 | duration_seconds input: typing 60 | value clamped to 59 on save |
| 112 | duration_seconds input: typing -1 | value clamped to 0 |
| 113 | `video_file_name` > 200 chars submitted | value truncated to 200 in mutation |
| 114 | status toggle active→inactive | `updateExperience` called with `status: 'inactive'` |
| 115 | status toggle inactive→active | `updateExperience` called with `status: 'active'` |
| 116 | "Delete" requires confirmation | `deleteExperience` not called until confirmed |

---

## 8. `guests-manager.test.tsx`

File: `src/test/guests-manager.test.tsx`

Mock `useEvents` and the Supabase `customer_bookings` query (return controlled `mockBooking` rows).

| # | scenario | expected |
|---|---|---|
| 117 | KPI "Unique Guests": 3 bookings, 2 emails identical | unique count = 2 |
| 118 | KPI "Checked In": 2 rows with `checked_in_at` | count = 2 |
| 119 | KPI "Confirmed": rows with status='confirmed' | correct count |
| 120 | text search by guest name | non-matching hidden |
| 121 | text search by email | non-matching hidden |
| 122 | event filter: specific event | only that event's rows |
| 123 | status filter "checked_in" | only rows with non-null `checked_in_at` |
| 124 | status filter "waitlisted" | only waitlisted rows |
| 125 | status filter "cancelled" | only cancelled rows |
| 126 | "Export CSV" button click | triggers file download; check `URL.createObjectURL` or `a.click` called |
| 127 | export CSV columns | downloaded content includes headers: name, email, event, experience, timeslot, status, checked_in_at, created_at |
| 128 | "Export Email List" deduplicates by email | output has no duplicate email entries |
| 129 | "Export Email List" keeps latest booking per email | latest `created_at` booking selected per email |

---

## 9. `timeslot-view.test.tsx`

File: `src/test/timeslot-view.test.tsx`

Mock `useTimeslots`, `useEvents`, `useEventPods`, `useEventExperiences`, `usePods`, `useExperiences`. Mock `enqueueDeviceCommandForPod` as `vi.fn()`.

Render `<TimeslotView />` (or the wrapper that includes it) with providers.

| # | scenario | expected |
|---|---|---|
| 130 | no active event | empty state shows list of recent / upcoming events |
| 131 | clicking event in empty state | `setActiveEvent` called with that event's id |
| 132 | add reservation: empty guest name | error, mutation not called |
| 133 | add reservation: valid name + experience | `addReservation` called, row appears |
| 134 | assign reservation to pod + timeslot | `setTimeslotAssignment` called with (reservationId, podId, timeslot) |
| 135 | block a slot | `blockSlot` called; blocked indicator shown |
| 136 | unblock a slot | `unblockSlot` called; indicator gone |
| 137 | booking link button | `navigator.clipboard.writeText` called with URL containing booking_token |
| 138 | completed event: edit controls disabled by default | inputs and action buttons disabled/absent |
| 139 | "Edit Locked Event" toggle + confirm | controls re-enabled |
| 140 | station mode: "Request Setup" button shown instead of "Launch" | button label text = "Request Setup" |
| 141 | "Request Setup" opens `SetupRequestDialog` with guest name pre-filled | dialog visible, guest name field populated |
| 142 | event with assigned pods: only those pods in picker | other pods absent from dropdown |
| 143 | event with assigned experiences: only those in experience dropdown | other experiences absent |
| 144 | `handleLaunchFromTimeslot`: updates pod record with `launch_state='launched'` | `updatePod` called with correct fields |
| 145 | `handleLaunchFromTimeslot`: `enqueueDeviceCommandForPod` called with `'launch'` | mock called (do not test its internals) |

---

## 10. `control-center.test.tsx`

File: `src/test/control-center.test.tsx`

Scope: UI-level interaction only. Mock `usePods`, `useExperiences`, `useEventPods`, `useSetupRequests`. Mock `enqueueDeviceCommandForPod` as `vi.fn()`. Do NOT test playback states, battery %, temperature, or live telemetry.

Render `<ControlCenterPage />` (from `src/components/ControlCenterPage.tsx`).

### Filters and display

| # | scenario | expected |
|---|---|---|
| 146 | default: all pods shown | all mock pods render |
| 147 | status filter "online" | only pods with `status='Active'` shown (or online device flag) |
| 148 | experience filter | only pods with matching `selected_experience` shown |
| 149 | sort by name A→Z | pods in alphabetical order |
| 150 | sort by default (`sort_order`) | pods in sort_order order |
| 151 | density "Compact" | compact row component renders instead of full card |
| 152 | density "Comfortable" | standard card layout renders |

### Per-pod DB-level actions

| # | scenario | expected |
|---|---|---|
| 153 | experience selected in dropdown | `updatePod` called with `selected_experience` |
| 154 | kiosk mode toggle ON | `updatePod` called with `{ kiosk_mode: true }` |
| 155 | kiosk mode toggle OFF | `updatePod` called with `{ kiosk_mode: false }` |
| 156 | "Clear pod" button | `updatePod` called with `{ launch_state: 'idle', selected_experience: '', launched_at: null, eta_end_at: null }` |
| 157 | "Clear pod" also calls `enqueueDeviceCommandForPod('stop')` | mock called with `'stop'` |
| 158 | notes field edit + save | `updatePod` called with updated `notes` |

### Bulk selection (dashboard-state only)

| # | scenario | expected |
|---|---|---|
| 159 | "Select all" checkbox | all pod checkboxes checked |
| 160 | "Select none" | all unchecked |
| 161 | "Select online" | only pods with active/online status checked |
| 162 | deselect individual pod | that pod's checkbox unchecked |

---

## 11. `setup-requests.test.tsx`

File: `src/test/setup-requests.test.tsx`

Mock `useSetupRequests` and `useSetupRequestActions`. Render `<SetupRequestBanner />` and test `<SetupRequestDialog />`.

| # | scenario | expected |
|---|---|---|
| 163 | no pending requests | banner not in DOM |
| 164 | 1 pending request | banner visible, guest name + experience shown |
| 165 | 2 pending requests | request count indicator shows "2" (or similar) |
| 166 | "Acknowledge" clicked | `acknowledgeRequest(id)` called |
| 167 | acknowledged request shows "Complete" button | button present |
| 168 | "Complete" with experience pod selected | `completeRequest(id)` called; `updatePod` called with `launch_state='launched'` |
| 169 | "Complete" without experience | `completeRequest(id)` called; `updatePod` NOT called |
| 170 | "Cancel" clicked | `cancelRequest(id)` called; banner item removed |
| 171 | new request arrives (not in knownIds) | `onNewRequest` callback fired |
| 172 | completed requests (< 2hrs old) shown in history | row visible in completed section |
| 173 | station mode: "Cancel" and "Complete" buttons hidden; only "Acknowledge" shown | correct buttons absent |
| 174 | central mode: all action buttons present | Acknowledge + Complete + Cancel all visible |
| 175 | `SetupRequestDialog` pre-fills guest name | input value = provided guestName prop |
| 176 | `SetupRequestDialog` notes > 1000 chars | submit blocked or text truncated |
| 177 | `SetupRequestDialog` empty guest name | error shown, submit blocked |
| 178 | submit creates request | `createRequest` called with correct payload |

---

## 12. `reports.test.tsx`

File: `src/test/reports.test.tsx`

Mock `useReportData` to return controlled `aggregateStats` and `getEventStats`. Render `<ReportsPage />`.

### Overview tab

| # | what to assert | expected |
|---|---|---|
| 179 | KPI "Total Events": 2-day series = 1 event | shows `2` (series + standalone) |
| 180 | KPI "Total Revenue": ticket + flat fee | correct combined value |
| 181 | KPI "Avg Revenue/Event" | totalRevenue / uniqueEventCount |
| 182 | KPI "Check-in Rate" | correct percentage string |
| 183 | KPI "No-Show Rate" | 100 − checkInRate |
| 184 | Revenue breakdown: ticket vs flat fee segments both render | both segment labels visible |
| 185 | "Top Experiences" list sorted by count | highest first |
| 186 | Pod Utilization chart renders | chart container present (check for chart svg or recharts wrapper) |
| 187 | Event Comparison table: one row per event | correct row count |
| 188 | flat fee event in comparison table shows indicator | `isFlatFee` marker present |

### Per Event tab

| # | what to assert | expected |
|---|---|---|
| 189 | switch to "Per Event" tab | tab panel content changes |
| 190 | select single event | event stats (occupancy, revenue) shown |
| 191 | select multi-day series → "All days" | aggregate across days |
| 192 | series day selector appears | day dropdown or buttons visible |
| 193 | select "Day 2" | only day 2 stats; flat fee prorated (assert revenue ≠ full flat fee) |
| 194 | occupancy KPI: filledSlots / totalSlots | correct % |
| 195 | guest list: click "Name" column header | rows re-sort alphabetically |
| 196 | guest list: click "Timeslot" header | rows re-sort by timeslot string |
| 197 | guest list: click "Price" header | rows re-sort by price |
| 198 | unassigned guest: pod = "—", timeslot = "—" | those values in row |
| 199 | "Mini Impact Report" button | opens `MiniImpactReportDialog` with event name |

---

## 13. `settings.test.tsx`

File: `src/test/settings.test.tsx`

Mock Supabase from shared mock. Render each settings sub-page.

### AccountSettings

| # | scenario | expected |
|---|---|---|
| 200 | current user email displayed | email shown in read-only field |
| 201 | change password: empty new password | submit blocked, error shown |
| 202 | change password: success response | success toast / confirmation message |

### TeamManagement

| # | scenario | expected |
|---|---|---|
| 203 | member list: each member shows role label | "Admin", "Station Manager", etc. |
| 204 | invite form: invalid email format | error message |
| 205 | invite form: valid email + role | `inviteMember` (Supabase insert) called |
| 206 | "Resend invite" button | re-sends invite (mutation called) |
| 207 | "Cancel invite" | invite removed from list |
| 208 | own row: "Remove" button absent or disabled | cannot remove self |
| 209 | change another member's role | update mutation called with new role |

### IntroVideoSettings

| # | scenario | expected |
|---|---|---|
| 210 | toggle intro feature off | `app_settings` upserted with `intro_videos_enabled='false'` |
| 211 | toggle intro on | upserted with `intro_videos_enabled='true'` |
| 212 | add a video filename | appended to list; upsert called with updated JSON array |
| 213 | remove a video filename | removed from list; upsert called |

### NotificationSettings

| # | scenario | expected |
|---|---|---|
| 214 | toggle setup request notifications | preference persisted (mutation called) |

### ConsentEditor

| # | scenario | expected |
|---|---|---|
| 215 | renders current consent text | text content matches mocked value |
| 216 | edit and save | save mutation called with new text |
| 217 | empty text: save blocked | submit disabled or error shown |

---

## 14. `auto-assign.test.ts`

File: `src/test/auto-assign.test.ts`

Test `useAutoExperienceAssign` hook. Mock `usePods`, `useTimeslots`, `useEventPods`. The hook should NOT be tested via its side effects on the device — only its DB writes (timeslot assignments).

| # | scenario | expected |
|---|---|---|
| 218 | central mode, today's event, unassigned reservation with matching pod online | `setTimeslotAssignment` called with (reservationId, podId, timeslot) |
| 219 | station mode: hook is inactive | `setTimeslotAssignment` never called |
| 220 | event is not today: hook is inactive | `setTimeslotAssignment` never called |
| 221 | reservation already has an assignment | no duplicate call |
| 222 | pod is offline: no assignment | `setTimeslotAssignment` not called for offline pod |

---

## 15. `offline-sync.test.ts`

File: `src/test/offline-sync.test.ts`

Test the `usePods` offline queue behaviour. Mock `navigator.onLine`. This tests only the dashboard's optimistic/queue layer, not device commands.

| # | scenario | expected |
|---|---|---|
| 223 | `updatePod` while `navigator.onLine=false` | Supabase `update` NOT called; pending update stored in internal queue |
| 224 | `network online` event dispatched | pending updates flushed; Supabase `update` called for each queued item |
| 225 | optimistic update applied immediately | React Query cache reflects new value before server confirms |
| 226 | offline toast shown | toast message includes "Offline" or similar text |
| 227 | `hasPendingUpdates` is true while offline | hook returns `true` |
| 228 | `hasPendingUpdates` clears after successful flush | hook returns `false` |

---

## 16. `realtime-health.test.tsx`

File: `src/test/realtime-health.test.tsx`

Render `<RealtimeHealthIndicator />` with a mocked connection state prop.

| # | scenario | expected |
|---|---|---|
| 229 | `isConnected=true` | green indicator present (check CSS class or aria-label) |
| 230 | `isConnected=false` | amber/red indicator (different class/label) |
| 231 | hover tooltip | tooltip text describes connection status |

---

## 17. `qr-tools.test.tsx`

File: `src/test/qr-tools.test.tsx`

| # | component | scenario | expected |
|---|---|---|---|
| 232 | `QrPosterGenerator` | renders with valid event booking URL | QR element present in DOM |
| 233 | `QrPosterGenerator` | event name shown in poster area | text content matches event name |
| 234 | `QrPosterGenerator` | booking URL shown | URL string visible |

---

## Run Command

```sh
pnpm --filter @poetics/dashboard test
```

Or in watch mode:
```sh
pnpm --filter @poetics/dashboard test:watch
```

To run a single file:
```sh
pnpm --filter @poetics/dashboard exec vitest run src/hooks/reports/computeHelpers.test.ts
```

---

## Implementation Notes for the Agent

1. **Install user-event first** if not present:
   ```sh
   pnpm --filter @poetics/dashboard add -D @testing-library/user-event
   ```

2. **Start with pure unit tests** (sections 1–4). They require no mocks and will pass immediately if the logic is correct. This validates the test harness before tackling component tests.

3. **Read each source file before writing its test.** The exact exported names, prop shapes, and hook return signatures matter. Do not assume — read the file.

4. **For React component tests**, always wrap in:
   ```tsx
   import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
   import { MemoryRouter } from 'react-router-dom';

   const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

   render(
     <QueryClientProvider client={queryClient}>
       <MemoryRouter>
         <ComponentUnderTest />
       </MemoryRouter>
     </QueryClientProvider>
   );
   ```

5. **For hook tests**, use `renderHook` from `@testing-library/react` with the same wrapper.

6. **Do not test implementation details** (internal state, private refs). Assert on what the user sees or what mutations are called.

7. **`enqueueDeviceCommandForPod` must be mocked in every test that triggers a launch or stop**:
   ```ts
   vi.mock('@/lib/deviceCommands', () => ({ enqueueDeviceCommandForPod: vi.fn() }));
   ```
   Verify it was called with the expected command type, but do not test its internals.

8. **Date-sensitive tests** (event status badges): control `Date.now()` with `vi.useFakeTimers()` and `vi.setSystemTime()` so "today" is deterministic.

9. **CSV export tests**: mock `URL.createObjectURL` and `document.createElement('a').click` to verify download is triggered without actually writing a file.

10. **If a component is too deeply coupled to Supabase to render in isolation**, prefer testing the hook it uses via `renderHook` rather than fighting the component tree.
