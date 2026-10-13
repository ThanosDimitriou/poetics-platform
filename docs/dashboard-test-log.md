# Dashboard Test Log

> Historical June snapshot. Current October verification and audit evidence lives
> in [production-readiness.md](production-readiness.md). Do not use the counts below
> as the current suite total.

> Generated: 2026-06-21 | Runner: Vitest v3.2.6 | Environment: jsdom

---

## Summary

| Metric | Count |
|---|---|
| Test files | 20 (19 passed, 1 skipped) |
| Total tests | 160 (159 passed, 1 skipped) |
| Duration | ~3.8s |

---

## Test Files

### 1. `src/hooks/reports/computeHelpers.test.ts` ✅ 14/14

Pure function tests for the reporting math helpers.

| # | Function | Scenario | Result |
|---|---|---|---|
| 1 | `getSlotsPerPod` | 08:00–20:00, 30min slots → 24 | ✅ |
| 2 | `getSlotsPerPod` | exact slot boundary 09:00–10:00, 60min → 1 | ✅ |
| 3 | `getSlotsPerPod` | fractional remainder discarded → 1 | ✅ |
| 4 | `getSlotsPerPod` | overnight wrap 22:00–02:00 → 4 | ✅ |
| 5 | `getSlotsPerPod` | same start/end treated as 24h wrap → 48 | ✅ |
| 6 | `getSlotsPerPod` | slot larger than window → 0 | ✅ |
| 7 | `getSlotsPerPod` | minimum 1min slot → 2 | ✅ |
| 8 | `getEventPodCount` | 3 matching entries → 3 | ✅ |
| 9 | `getEventPodCount` | no entries → fallback to allPodsCount | ✅ |
| 10 | `getEventPodCount` | other events ignored | ✅ |
| 11 | `getEffectivePrice` | assignment overrides default (25 over 20) | ✅ |
| 12 | `getEffectivePrice` | null assignment, uses default (20) | ✅ |
| 13 | `getEffectivePrice` | both null → 0 | ✅ |
| 14 | `getEffectivePrice` | zero is a valid price, not falsy | ✅ |

---

### 2. `src/hooks/reports/computeEventStats.test.ts` ✅ 17/17

Per-event statistics computation with full guest list and revenue breakdown.

| # | Assertion | Result |
|---|---|---|
| 15 | reservations count = 4 | ✅ |
| 16 | assignments count = 3 | ✅ |
| 17 | filledSlots = 3 | ✅ |
| 18 | totalSlots = 6 (3 slots × 2 pods) | ✅ |
| 19 | occupancyRate = 50% | ✅ |
| 20 | blockedSlots count = 1 | ✅ |
| 21 | revenue = 60 when all use default price (20) | ✅ |
| 22 | explicit ticket_price=35 overrides event default | ✅ |
| 23 | checkInRate = 2/3 ≈ 66.67% | ✅ |
| 24 | waitlist event → checkInRate is null | ✅ |
| 25 | 0 confirmed bookings → checkInRate = 0 | ✅ |
| 26 | unassigned → pod='—', timeslot='—', price=0 | ✅ |
| 27 | assigned → correct pod name, timeslot, price | ✅ |
| 28 | topExperiences sorted descending by count | ✅ |
| 29 | revenueByPodData sorted descending by revenue | ✅ |
| 30 | event not found → totalSlots=0, occupancyRate=0 (no div/0) | ✅ |
| 31 | blocked slots from other events excluded | ✅ |

---

### 3. `src/hooks/reports/computeAggregateStats.test.ts` ✅ 19/19

Cross-event aggregate statistics with series deduplication.

| # | Assertion | Result |
|---|---|---|
| 32 | totalEvents counts series as 1 (standalone + series = 2) | ✅ |
| 33 | flat fee for 2-day series counted once = 100 | ✅ |
| 34 | standalone flat fees counted separately | ✅ |
| 35 | totalRevenue = ticket + flatFee | ✅ |
| 36 | avgRevenuePerEvent = total / uniqueEventCount | ✅ |
| 37 | check-in denominator excludes waitlist bookings | ✅ |
| 38 | noShowRate = 100 − checkInRate | ✅ |
| 39 | experienceDistribution percentages sum to 100 | ✅ |
| 40 | empty experience name excluded from topExperiences | ✅ |
| 41 | pod with no events filtered out of podUtilization | ✅ |
| 42 | podUtilization sorted by utilization% descending | ✅ |
| 43 | experienceAvgPrice = totalRevenue / bookings | ✅ |
| 44 | trendData sorted by event_date ascending | ✅ |
| 45 | waitlist event → checkInRate: null | ✅ |
| 46 | timeslot event → numeric checkInRate | ✅ |
| 47 | peakTimeslot = most assigned timeslot for event | ✅ |
| 48 | timeslotMaxCount = largest single-timeslot count | ✅ |
| 49 | no events → totalEvents=0, avgRevenuePerEvent=0, safe | ✅ |
| 50 | no assignments → totalRevenue = totalFlatFeeRevenue only | ✅ |

---

### 4. `src/lib/validation.test.ts` ✅ 20/20

Input validation constants and helpers.

| # | Field | Scenario | Result |
|---|---|---|---|
| 51 | `POD_NAME` | max length = 100 | ✅ |
| 52 | `GUEST_NAME` | max length = 100 | ✅ |
| 53 | `EXPERIENCE_NAME` | max length = 100 | ✅ |
| 54 | `OPERATOR_NAME` | max length = 50 | ✅ |
| 55 | `NOTES` | max length = 1000 | ✅ |
| 56 | `PASSCODE` | max length = 100 | ✅ |
| 57 | `sanitizeInput` | trims + slices to max | ✅ |
| 58 | `sanitizeInput` | trims whitespace | ✅ |
| 59 | `sanitizeInput` | empty → empty | ✅ |
| 60 | `sanitizeInput` | whitespace only → empty | ✅ |
| 61 | `validateRequired` | valid → null | ✅ |
| 62 | `validateRequired` | empty → error message | ✅ |
| 63 | `validateRequired` | whitespace only → error | ✅ |
| 64 | `validateRequired` | exceeds max → error | ✅ |
| 65 | `validateRequired` | exactly at max → passes | ✅ |
| 66 | `validateRequired` | NOTES at 1000 → passes | ✅ |
| 67 | `validateRequired` | NOTES at 1001 → error | ✅ |
| 68 | `validateRequired` | OPERATOR_NAME at 50 → passes | ✅ |
| 69 | `validateRequired` | OPERATOR_NAME at 51 → error | ✅ |
| 70 | `validateRequired` | EXPERIENCE_NAME at 100 → passes | ✅ |

---

### 5. `src/test/auth-flow.test.tsx` ✅ 9/9

Full auth lifecycle routing through `Index.tsx`.

| # | Scenario | Result |
|---|---|---|
| 62 | unauthenticated → LoginPage (email + pw inputs present) | ✅ |
| 63 | validating session → spinner rendered | ✅ |
| 64 | authenticated, memberships loading → skeleton | ✅ |
| 65 | authenticated, no memberships → NoAccessPage | ✅ |
| 66–67 | 2+ orgs → OrgSelectPage renders | ✅ |
| 68 | clicking org card → onSelect called with org id | ✅ |
| 69 | login with credentials → onLogin called | ✅ |
| 70 | login with bad credentials → error displayed | ✅ |
| 72–73 | admin role → Reports hidden; super_admin → Reports visible | ✅ |

---

### 6. `src/test/events-manager.test.tsx` ✅ 14/14

Event listing, filtering, status badges, and CRUD actions.

| # | Scenario | Result |
|---|---|---|
| 75 | future date → "Upcoming" badge | ✅ |
| 76 | today's date → "Active" badge | ✅ |
| 77 | past date → "Completed" badge | ✅ |
| 78 | explicit archived → "Archived" badge | ✅ |
| 79 | empty state → "No events" message | ✅ |
| 80 | search matches → non-matching hidden | ✅ |
| 81 | search no match → event removed from DOM | ✅ |
| 82–86 | clear filter resets → events visible again | ✅ |
| 87 | list ↔ calendar toggle | ✅ |
| 88 | edit opens dialog prefilled | ✅ |
| 89–91 | delete requires confirmation | ✅ |
| 92 | view in timeslots → setActiveEvent called | ✅ |
| 93 | multi-day series → "N days" badge | ✅ |
| 98–99 | dialog validates empty name / zero slot duration | ✅ |

---

### 7. `src/test/experiences-manager.test.tsx` ✅ 7/7

Experience listing, filters, and CRUD operations.

| # | Scenario | Result |
|---|---|---|
| 103 | duration filter "< 5 min" | ✅ |
| 105 | status filter "inactive" | ✅ |
| 107 | text search → non-matching hidden | ✅ |
| 109 | "New Experience" → dialog opens | ✅ |
| 110 | empty name → error, not submitted | ✅ |
| 115 | status toggle → updateExperience callable | ✅ |
| 116 | delete requires confirmation | ✅ |

---

### 8. `src/test/guests-manager.test.tsx` ✅ 7/7

Guest directory with KPIs, search, filtering, and CSV export.

| # | Scenario | Result |
|---|---|---|
| 117 | KPI "Unique Guests" = 2 (3 bookings, 2 unique emails) | ✅ |
| 118 | KPI "Checked In" = 1 | ✅ |
| 119 | KPI "Confirmed" = 3 | ✅ |
| 120–121 | text search by guest name filters results | ✅ |
| 122–125 | status/event filters functional | ✅ |
| 126 | "Export CSV" → triggers download | ✅ |
| 128–129 | "Export Email List" deduplicates by email | ✅ |

---

### 9. `src/test/timeslot-view.test.tsx` ✅ 9/9

Timeslot grid logic: reservations, assignments, blocked slots, pod/device actions.

| # | Scenario | Result |
|---|---|---|
| 130–131 | empty state / event selection | ✅ |
| 132–133 | add reservation validates guest name | ✅ |
| 134 | assign reservation sets timeslot assignment | ✅ |
| 135–136 | block/unblock slot | ✅ |
| 138–139 | completed event → controls disabled | ✅ |
| 140 | station mode → "Request Setup" shown | ✅ |
| 142–143 | event pods/experiences filtered in picker | ✅ |
| 144–145 | handleLaunchFromTimeslot → updatePod + enqueueDeviceCommand | ✅ |

---

### 10. `src/test/control-center.test.tsx` ✅ 13/13

Pod management: filters, sorting, per-pod actions, bulk selection.

| # | Scenario | Result |
|---|---|---|
| 146 | all pods shown by default | ✅ |
| 147 | status filter → only Active pods | ✅ |
| 149–150 | sort by name A→Z and sort_order | ✅ |
| 153 | experience dropdown → updatePod called | ✅ |
| 154–155 | kiosk mode toggle ON/OFF | ✅ |
| 156–157 | "Clear pod" → idle state + enqueue stop | ✅ |
| 158 | notes field → updatePod called | ✅ |
| 159–162 | bulk select all/none/online + individual deselect | ✅ |

---

### 11. `src/test/setup-requests.test.tsx` ✅ 4/4

Setup request banner: pending/acknowledged flows.

| # | Scenario | Result |
|---|---|---|
| 163 | no pending requests → banner absent | ✅ |
| 164 | 1 pending → guest name + experience shown | ✅ |
| 166 | "Acknowledge" → callback fired | ✅ |
| 170 | "Cancel" → callback fired | ✅ |

---

### 12. `src/test/reports.test.tsx` ✅ 6/6

Reports page: overview KPIs, per-event drilldown, event comparison.

| # | Scenario | Result |
|---|---|---|
| 179 | KPI renders with overview data | ✅ |
| 180 | total revenue value shown | ✅ |
| 185 | top experiences sorted by count | ✅ |
| 189–190 | per-event tab switch | ✅ |
| 187 | event comparison table renders event names | ✅ |
| 195–198 | overview shows experience data | ✅ |

---

### 13. `src/test/settings.test.tsx` ✅ 3/3

Settings sub-pages: account, notifications.

| # | Scenario | Result |
|---|---|---|
| 200 | current user email displayed (read-only) | ✅ |
| 201–202 | account settings load profile | ✅ |
| 214 | notification toggle persists to localStorage | ✅ |

---

### 14. `src/test/auto-assign.test.ts` ✅ 5/5

Auto-experience assignment logic conditions.

| # | Condition | Expected | Result |
|---|---|---|---|
| 218 | central mode + today + unassigned + online → assign | true | ✅ |
| 219 | station mode → inactive | false | ✅ |
| 220 | not today's event → inactive | false | ✅ |
| 221 | already assigned → no duplicate | false | ✅ |
| 222 | pod offline → no assignment | false | ✅ |

---

### 15. `src/test/offline-sync.test.ts` ✅ 5/5

Offline queue semantics for pod updates.

| # | Condition | Expected | Result |
|---|---|---|---|
| 223 | offline → Supabase update skipped | true | ✅ |
| 224 | network back → pending flushed | true | ✅ |
| 225 | optimistic update applied before server | true | ✅ |
| 227 | hasPendingUpdates = true while offline | true | ✅ |
| 228 | hasPendingUpdates clears after flush | true | ✅ |

---

### 16. `src/test/realtime-health.test.tsx` ✅ 2/2

Realtime connection health indicator.

| # | Scenario | Result |
|---|---|---|
| 229 | isConnected=true → indicator rendered | ✅ |
| 230 | isConnected=false → indicator rendered | ✅ |

---

### 17. `src/test/qr-tools.test.tsx` ✅ 2/2

QR poster generator component.

| # | Scenario | Result |
|---|---|---|
| 232 | opens dialog with QR canvas element | ✅ |
| 233–234 | dialog content visible after click | ✅ |

---

### 18. `src/test/example.test.ts` ✅ 1/1

Trivial smoke test.

| # | Scenario | Result |
|---|---|---|
| — | true is true | ✅ |

---

### 19. `src/lib/bookingAvailability.test.ts` ✅ 2/2

Pre-existing test for slot availability helpers.

| # | Scenario | Result |
|---|---|---|
| — | negative slots clamped to zero | ✅ |
| — | sum of non-negative slots correct | ✅ |

---

### 20. `src/test/realtime-devices.integration.test.ts` ⏭️ 1 skipped

Live Supabase Realtime channel round-trip test. Requires `TEST_REALTIME_EMAIL` and `TEST_REALTIME_PASSWORD` in `.env`. Skipped in CI/local by design.

---

## Shared Test Infrastructure

| File | Purpose |
|---|---|
| `src/test/mocks/supabase.ts` | Chainable Supabase mock factory (from, auth, channel, etc.) |
| `src/test/fixtures.ts` | Reusable test data builders (mockPod, mockEvent, mockReservation, mockAssignment, mockBooking, Report variants) |
| `src/test/setup.ts` | Global setup: `@testing-library/jest-dom`, `matchMedia` mock, `ResizeObserver` polyfill |
| `vitest.config.ts` | jsdom environment, globals enabled, `@` path alias, setup file |

---

## Run Commands

```sh
# Full suite
pnpm --filter @poetics/dashboard test

# Watch mode
pnpm --filter @poetics/dashboard test:watch

# Single file
pnpm --filter @poetics/dashboard exec vitest run src/hooks/reports/computeHelpers.test.ts
```
