# Release Blockers Resolution Plan
**Date:** 2026-10-17  
**Operator:** Ilias Chrysovergis  
**Status:** In Progress

---

## Executive Summary

The Poetics Platform codebase is **production-ready** from a code quality perspective:
- ✅ All independent audits closed (Fable Round 3 + T1 Toolchain Closure)
- ✅ 323 dashboard + 9 contract + 6 toolchain tests passing
- ✅ 80 handler + 56 transaction + 122 schema backend tests passing
- ✅ 118 companion + 56 kiosk Android unit tests passing
- ✅ Zero merge conflicts, clean git state

**Remaining blockers are environmental/infrastructure:**

1. **Browser E2E Automation** — macOS process registration failure
2. **Native PostgreSQL Contention Tests** — psql not installed
3. **Staging Validation** — Stripe/Auth/Realtime not tested in staging
4. **Data Reconciliation** — Historical tenant relationships need audit
5. **VR Hardware** — No Quest headset currently connected

---

## Current Environment

| Component | Status | Details |
|-----------|--------|---------|
| Node.js | ✅ v26.7.0 | Compatible (`.nvmrc` specifies v24) |
| pnpm | ✅ 10.33.0 | Correct version |
| Python | ✅ 3.15.0 | Available |
| Docker | ✅ Installed | `/opt/homebrew/bin/docker` |
| psql | ❌ Not installed | Required for native PostgreSQL tests |
| Quest Headset | ❌ Not connected | Hardware validation blocked |
| Git | ✅ Clean | No uncommitted changes, no conflicts |

---

## Blocker 1: Browser E2E Automation (macOS)

### Problem
Chrome/Chromium fails with `MachPortRendezvousServer error (141)` and SIGTRAP on macOS. This blocks 8 real-app E2E scenarios from running.

### Root Cause
macOS process registration issue with Playwright's Chromium automation. The error occurs during:
- Installed Chrome launch
- Cached Chromium headless shell
- CDP attachment to existing browser

### Resolution Strategy

#### Option A: Use Firefox (Recommended)
Playwright supports Firefox which may not have the same macOS restrictions.

**Implementation:**
```python
# In apps/dashboard/e2e/dashboard_suite.py, line 326
browser = playwright.firefox.launch(headless=True, ...)
```

**Pros:** Quick fix, no system changes  
**Cons:** Different browser engine (Gecko vs Chromium)

#### Option B: Install PostgreSQL-based Docker Supabase
Run E2E tests inside Docker container where browser automation works reliably.

**Implementation:**
```bash
# Use Supabase local Docker stack
supabase start
# Run E2E inside container context
```

**Pros:** Matches production environment  
**Cons:** More complex setup

#### Option C: Disable macOS Security Restrictions
Temporarily disable System Integrity Protection (SIP) or grant specific permissions.

**Pros:** Uses real Chrome/Chromium  
**Cons:** Security risk, requires system reboot

### Recommended Action
**Start with Option A (Firefox)** as it's the fastest path to unblock E2E tests.

---

## Blocker 2: Native PostgreSQL Contention Tests

### Problem
`psql` client not installed. The native multi-connection race test in `supabase/tests/booking-races.py` cannot run.

### Current Test Coverage
- ✅ PostgreSQL/WASM tests (56 transaction tests passing)
- ❌ Native multi-connection lock contention proof

### Resolution Strategy

#### Option A: Install PostgreSQL via Homebrew (Recommended)
```bash
brew install postgresql@16
# This installs psql client without running a server
```

**Pros:** Simple, standard macOS approach  
**Cons:** ~200MB download

#### Option B: Use Docker PostgreSQL
```bash
docker run -d --name postgres-test \
  -e POSTGRES_PASSWORD=postgres \
  -p 5432:5432 \
  postgres:16-alpine
```

**Pros:** Isolated, no system changes  
**Cons:** Requires Docker management

#### Option C: Use Supabase Local Stack
```bash
supabase start
# Uses built-in PostgreSQL
```

**Pros:** Matches production Supabase environment  
**Cons:** Heavier than standalone PostgreSQL

### Recommended Action
**Option A (Homebrew)** for simplicity, then run:
```bash
POSTGRES_TEST_URL=postgresql://postgres:postgres@127.0.0.1:5432/poetics_test_booking \
  python3 supabase/tests/booking-races.py
```

---

## Blocker 3: Staging Validation

### Problem
No staging environment validation for:
- Stripe payment webhooks
- Google OAuth flow
- Supabase Realtime at scale
- Email delivery (Resend)

### Resolution Strategy

This requires **operator action** to:
1. Deploy to staging Supabase project
2. Configure staging Stripe account
3. Test end-to-end booking flow
4. Validate email delivery

**Not automatable without staging credentials.**

---

## Blocker 4: Data Reconciliation

### Problem
Historical production data may have:
- Invalid tenant relationships
- Missing venue timezones
- Stripe checkout records needing reconciliation

### Resolution Strategy

Requires **manual data audit** by operator:
1. Query production database for constraint violations
2. Set IANA timezone for all events
3. Reconcile Stripe checkout sessions
4. Validate cross-tenant data isolation

**Not automatable without production database access.**

---

## Blocker 5: VR Hardware Validation

### Problem
No Quest 3/3S headset currently connected for:
- Real playback testing
- Spatial audio validation
- Kiosk mode verification
- Companion app pairing

### Resolution Strategy

**Requires physical hardware.** When headset available:
```bash
# Check connection
./scripts/quest_fleet.sh status

# Launch companion
./scripts/quest_fleet.sh launch-companion

# Launch kiosk
./scripts/quest_fleet.sh launch-kiosk

# Monitor logs
./scripts/quest_fleet.sh logcat
```

---

## Immediate Action Plan

### Phase 1: Unblock Automated Tests (Today)

1. **Install PostgreSQL** (5 minutes)
   ```bash
   brew install postgresql@16
   ```

2. **Fix Browser E2E** (30 minutes)
   - Modify `dashboard_suite.py` to use Firefox
   - Run E2E suite
   - Verify all 8 scenarios pass

3. **Run Full Quality Gate** (15 minutes)
   ```bash
   pnpm verify:release
   ```

4. **Document Results** (15 minutes)
   - Capture test output
   - Screenshot any failures
   - Update this plan

### Phase 2: Astra Auditor Review (Today)

5. **Submit to Astra** (5 minutes)
   - Create audit request
   - Provide context and changes
   - Wait for review

6. **Address Findings** (Variable)
   - Fix any issues found
   - Re-run quality gate
   - Re-submit if needed

### Phase 3: Staging & Production (Operator-Dependent)

7. **Staging Deployment** (Operator action required)
   - Deploy to staging Supabase
   - Test Stripe/OAuth/Email
   - Validate Realtime performance

8. **Data Reconciliation** (Operator action required)
   - Audit production data
   - Set event timezones
   - Reconcile Stripe records

9. **Hardware Validation** (When headset available)
   - Connect Quest 3S
   - Test companion pairing
   - Verify kiosk playback
   - Record showcase video

---

## Success Criteria

### Automated (Can Complete Today)
- ✅ PostgreSQL installed and race tests passing
- ✅ Browser E2E tests passing (8/8 scenarios)
- ✅ Full quality gate passing (pnpm verify:release)
- ✅ Astra Auditor review complete with no blockers
- ✅ All fixes documented

### Manual (Operator-Dependent)
- ⏳ Staging environment validated
- ⏳ Production data reconciled
- ⏳ Quest hardware tested
- ⏳ Production deployment approved

---

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| Firefox E2E behaves differently | Medium | Low | Can revert to Chrome investigation |
| PostgreSQL installation fails | Low | Low | Docker fallback available |
| Astra finds critical issues | Low | High | Immediate fix cycle |
| Staging reveals integration bugs | Medium | High | Fix and re-test before production |
| Data reconciliation uncovers issues | Medium | High | Requires operator decision |

---

## Next Steps

**Immediate (Next 2 hours):**
1. Install PostgreSQL via Homebrew
2. Modify E2E suite to use Firefox
3. Run full quality gate
4. Submit to Astra Auditor

**Short-term (This week):**
5. Address Astra findings
6. Coordinate staging deployment with operator
7. Plan data reconciliation strategy

**Medium-term (When hardware available):**
8. Quest headset validation
9. Showcase video recording
10. Production deployment

---

## Notes

- All code-level work is complete per independent audits
- Remaining work is infrastructure/environment/validation
- No VR headset currently available for hardware testing
- Operator approval required for staging/production changes
- Git push policy: commit locally, push only when explicitly instructed
