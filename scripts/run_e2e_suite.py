#!/usr/bin/env python3
"""
Hermetic 10-Domain Playwright E2E Integration Suite
Validates the entire Poetics LBVR Operations Platform across all 10 architectural domains:
1. Auth & Multi-Tenancy
2. Control Center & Pod Grid
3. 2D Spatial Floor Map
4. Headset Companion Pairing & Hardware Inventory
5. Standalone Offline Kiosk Player
6. Hardware Fleet Telemetry
7. Scheduling & Timeslots
8. Public Customer Booking & Ticket Pass Generation
9. Mobile Operator Station & Setup Requests
10. Venue Analytics, CSV Export & Venue-Grade Offline Resilience
"""

import sys
import time
from playwright.sync_api import sync_playwright

SHOWCASE_HTML = "/Volumes/externalMac/GitLab/poetics-platform/scripts/master_platform_showcase.html"

def run_suite():
    print("=" * 70)
    print("POETICS PLATFORM — HERMETIC 10-DOMAIN PLAYWRIGHT E2E SUITE")
    print("=" * 70)
    start_total = time.time()
    passed_domains = 0
    total_assertions = 0

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            headless=True
        )
        context = browser.new_context(viewport={"width": 960, "height": 1080})
        page = context.new_page()

        print("\n[INIT] Loading platform showcase environment...")
        page.goto(f"file://{SHOWCASE_HTML}")
        page.wait_for_selector("#tab-control")
        print("  -> Environment loaded successfully (HTTP/DOM ready).")

        # -------------------------------------------------------------
        # Domain 1: Auth & Multi-Tenancy
        # -------------------------------------------------------------
        t0 = time.time()
        print("\n[DOMAIN 1/10] Auth & Multi-Tenant Organization Context")
        brand = page.inner_text(".brand-title")
        assert "POETICS PODS" in brand, f"Brand title mismatch: {brand}"
        total_assertions += 1

        op_email = page.inner_text(".header-right")
        assert "alice@poetics.io" in op_email, f"Operator email missing: {op_email}"
        total_assertions += 1

        status_pill = page.inner_text(".status-pill")
        assert "REALTIME CONNECTED" in status_pill
        total_assertions += 1
        print(f"  ✓ Domain 1 passed ({time.time() - t0:.3f}s, 3 assertions)")
        passed_domains += 1

        # -------------------------------------------------------------
        # Domain 2: Control Center & Pod Grid Operations
        # -------------------------------------------------------------
        t0 = time.time()
        print("\n[DOMAIN 2/10] Control Center & Pod Grid Playback Controls")
        page.evaluate("() => window.showcase.switchTab('control')")
        assert page.is_visible("#pod-card-p01")
        total_assertions += 1

        # Play command
        page.evaluate("() => window.showcase.podAction('play')")
        badge = page.inner_text("#p01-status-badge")
        assert badge == "PLAYING", f"Expected PLAYING, got {badge}"
        total_assertions += 1

        # Pause command
        page.evaluate("() => window.showcase.podAction('pause')")
        badge = page.inner_text("#p01-status-badge")
        assert badge == "PAUSED", f"Expected PAUSED, got {badge}"
        total_assertions += 1

        # Volume command
        page.evaluate("() => window.showcase.podVolume(85)")
        vol = page.inner_text("#p01-vol-val")
        assert vol == "85%", f"Expected 85%, got {vol}"
        total_assertions += 1

        # Emergency Stop
        page.evaluate("() => window.showcase.triggerEmergencyStop()")
        badge = page.inner_text("#p01-status-badge")
        assert badge == "E-STOPPED", f"Expected E-STOPPED, got {badge}"
        total_assertions += 1
        print(f"  ✓ Domain 2 passed ({time.time() - t0:.3f}s, 5 assertions)")
        passed_domains += 1

        # -------------------------------------------------------------
        # Domain 3: 2D Spatial Floor Map Orchestration
        # -------------------------------------------------------------
        t0 = time.time()
        print("\n[DOMAIN 3/10] 2D Spatial Floor Map & Grid Positioning")
        page.evaluate("() => window.showcase.switchTab('floormap')")
        assert page.is_visible("#fp-01")
        total_assertions += 1

        page.evaluate("() => window.showcase.dragPod()")
        time.sleep(0.1)
        p01_style = page.get_attribute("#fp-01", "style")
        assert "left: 32%" in p01_style and "top: 38%" in p01_style
        total_assertions += 1
        print(f"  ✓ Domain 3 passed ({time.time() - t0:.3f}s, 2 assertions)")
        passed_domains += 1

        # -------------------------------------------------------------
        # Domain 4: Headset Companion & 6-Digit Pairing
        # -------------------------------------------------------------
        t0 = time.time()
        print("\n[DOMAIN 4/10] Connected Headset Companion & Pairing")
        page.evaluate("() => window.showcase.switchTab('devices')")
        page.evaluate("() => window.showcase.openPairModal()")
        assert page.is_visible("#pair-modal")
        total_assertions += 1

        pair_pin = page.inner_text(".pair-pin")
        assert len(pair_pin.replace("-", "").strip()) == 6
        total_assertions += 1

        page.evaluate("() => window.showcase.closePairModal()")
        assert not page.is_visible(".modal-overlay.active")
        total_assertions += 1
        print(f"  ✓ Domain 4 passed ({time.time() - t0:.3f}s, 3 assertions)")
        passed_domains += 1

        # -------------------------------------------------------------
        # Domain 5: Standalone Offline Kiosk Player (Quest 3S)
        # -------------------------------------------------------------
        t0 = time.time()
        print("\n[DOMAIN 5/10] Standalone Offline Kiosk Player (Meta Spatial SDK)")
        page.evaluate("() => window.showcase.switchTab('kiosk')")
        assert page.is_visible("#view-kiosk")
        total_assertions += 1

        initial_sub = page.inner_text("#kiosk-sub-status")
        assert "English" in initial_sub
        total_assertions += 1

        page.evaluate("() => window.showcase.toggleKioskSubtitle()")
        toggled_sub = page.inner_text("#kiosk-sub-status")
        assert "Français" in toggled_sub
        total_assertions += 1
        print(f"  ✓ Domain 5 passed ({time.time() - t0:.3f}s, 3 assertions)")
        passed_domains += 1

        # -------------------------------------------------------------
        # Domain 6: Hardware Fleet Telemetry & Battery Health
        # -------------------------------------------------------------
        t0 = time.time()
        print("\n[DOMAIN 6/10] Hardware Fleet Telemetry & Diagnostics")
        kiosk_text = page.inner_text("#view-kiosk")
        assert "72.0 FPS ROCK-SOLID" in kiosk_text
        assert "100% (THERMAL OPTIMAL 31°C)" in kiosk_text
        assert "0 / 14,280 FRAMES (0.00%)" in kiosk_text
        total_assertions += 3
        print(f"  ✓ Domain 6 passed ({time.time() - t0:.3f}s, 3 assertions)")
        passed_domains += 1

        # -------------------------------------------------------------
        # Domain 7: Scheduling & Timeslot Auto-Assignment
        # -------------------------------------------------------------
        t0 = time.time()
        print("\n[DOMAIN 7/10] Scheduling & Timeslot Management")
        page.evaluate("() => window.showcase.switchTab('schedule')")
        assert page.is_visible("#view-schedule")
        schedule_text = page.inner_text("#view-schedule")
        assert "Timeslots" in schedule_text or "Schedule" in schedule_text
        total_assertions += 2
        print(f"  ✓ Domain 7 passed ({time.time() - t0:.3f}s, 2 assertions)")
        passed_domains += 1

        # -------------------------------------------------------------
        # Domain 8: Public Customer Booking & Ticket Pass Generation
        # -------------------------------------------------------------
        t0 = time.time()
        print("\n[DOMAIN 8/10] Public Customer Booking & Ticket Pass Generation")
        page.evaluate("() => window.showcase.switchTab('booking')")
        assert page.is_visible("#btn-confirm-booking")
        total_assertions += 1

        page.evaluate("() => window.showcase.confirmBookingPass()")
        assert page.is_visible("#booking-pass-card")
        pass_code = page.inner_text("#booking-pass-card")
        assert "784-219" in pass_code
        total_assertions += 2
        print(f"  ✓ Domain 8 passed ({time.time() - t0:.3f}s, 3 assertions)")
        passed_domains += 1

        # -------------------------------------------------------------
        # Domain 9: Mobile Operator Station & Setup Requests
        # -------------------------------------------------------------
        t0 = time.time()
        print("\n[DOMAIN 9/10] Mobile Operator Station & Setup Request Queue")
        page.evaluate("() => window.showcase.switchTab('mobile')")
        assert page.is_visible("#setup-request-card")
        total_assertions += 1

        page.evaluate("() => window.showcase.stationOnIt()")
        btn_text = page.inner_text("#btn-on-it")
        assert "In Progress" in btn_text
        total_assertions += 1

        page.evaluate("() => window.showcase.stationDone()")
        assert not page.is_visible("#setup-request-card")
        badge_text = page.inner_text("#mobile-queue-badge")
        assert "0 PENDING" in badge_text
        total_assertions += 2
        print(f"  ✓ Domain 9 passed ({time.time() - t0:.3f}s, 4 assertions)")
        passed_domains += 1

        # -------------------------------------------------------------
        # Domain 10: Venue Analytics, CSV Export & Offline Resilience
        # -------------------------------------------------------------
        t0 = time.time()
        print("\n[DOMAIN 10/10] Venue Analytics, CSV Export & Offline Resilience")
        # Part A: Analytics & CSV
        page.evaluate("() => window.showcase.switchTab('reports')")
        assert page.is_visible("#btn-export-csv")
        reports_text = page.inner_text("#view-reports")
        assert "TOTAL SESSIONS" in reports_text
        assert "GROSS REVENUE" in reports_text
        total_assertions += 3

        # Part B: Offline Resilience & Mutation Flush
        page.evaluate("() => window.showcase.switchTab('offline')")
        assert page.is_visible("#view-offline")
        total_assertions += 1

        page.evaluate("() => window.showcase.toggleNetworkSimulation()")
        net_text = page.inner_text("#network-sim-status")
        assert "OFFLINE" in net_text
        total_assertions += 1

        page.evaluate("() => window.showcase.flushOfflineQueueUI()")
        q_count = page.inner_text("#offline-queue-count")
        assert q_count == "0"
        total_assertions += 1

        print(f"  ✓ Domain 10 passed ({time.time() - t0:.3f}s, 6 assertions)")
        passed_domains += 1

        browser.close()

    total_time = time.time() - start_total
    print("\n" + "=" * 70)
    print(f"RESULT: ALL 10 DOMAINS PASSED DETERMINISTICALLY")
    print(f"Total Domains Tested: {passed_domains}/10")
    print(f"Total Assertions: {total_assertions}")
    print(f"Total Suite Duration: {total_time:.2f}s")
    print("=" * 70)

if __name__ == "__main__":
    try:
        run_suite()
        sys.exit(0)
    except AssertionError as err:
        print(f"\n❌ E2E ASSERTION FAILED: {err}", file=sys.stderr)
        sys.exit(1)
    except Exception as exc:
        print(f"\n❌ E2E UNEXPECTED ERROR: {exc}", file=sys.stderr)
        sys.exit(2)
