"""Browser scenarios execute the shipped React app; only transport boundaries are faked."""
import json
import os
import re
import time
import traceback
from datetime import datetime, timezone
from urllib.parse import urlsplit

from playwright.sync_api import Error, expect, sync_playwright
from e2e.mock_backend import ORG_A, ORG_B, POD_A, DEVICE_A, EXP_A, EVENT_A, USER, TOKEN, now
from e2e.realtime import decode_frame, reply_frame

MACOS_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
CHROMIUM_ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--disable-background-networking']
# Browser-side transport failures that are the expected consequence of context.set_offline().
OFFLINE_NOISE = re.compile(r'due to access control checks|Load failed|Failed to fetch|NetworkError|net::ERR_')
OFFLINE_GRACE_SECONDS = 2.0

# Headless engines without a camera (or with permission denied) must still let html5-qrcode
# start; it needs one videoinput device and a MediaStream with a video track. No real camera,
# QR decoding or image is proven here; the stream is a locally painted canvas.
SYNTHETIC_CAMERA_SCRIPT = r"""
(() => {
  const RECOVERABLE = ['NotAllowedError', 'NotFoundError', 'NotSupportedError', 'NotReadableError', 'OverconstrainedError'];
  const device = { deviceId: 'e2e-synthetic-camera', groupId: 'e2e-synthetic', kind: 'videoinput',
    label: 'E2E Synthetic Camera', toJSON() { return { ...this }; } };
  const synthesizeStream = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 320; canvas.height = 240;
    const ctx = canvas.getContext('2d');
    let tick = 0;
    const paint = () => { ctx.fillStyle = tick++ % 2 ? '#1f2937' : '#111827'; ctx.fillRect(0, 0, canvas.width, canvas.height); };
    paint();
    setInterval(paint, 66);
    return canvas.captureStream(15);
  };
  const native = navigator.mediaDevices;
  const nativeEnumerate = native && typeof native.enumerateDevices === 'function' ? native.enumerateDevices.bind(native) : null;
  const nativeGetUserMedia = native && typeof native.getUserMedia === 'function' ? native.getUserMedia.bind(native) : null;
  const enumerateDevices = async () => {
    let devices = [];
    try { devices = nativeEnumerate ? await nativeEnumerate() : []; } catch { devices = []; }
    return devices.some((d) => d.kind === 'videoinput') ? devices : [...devices, device];
  };
  const getUserMedia = async (constraints) => {
    if (!nativeGetUserMedia) return synthesizeStream();
    try { return await nativeGetUserMedia(constraints); }
    catch (error) {
      if (error && RECOVERABLE.includes(error.name)) return synthesizeStream();
      throw error;
    }
  };
  if (native) {
    native.enumerateDevices = enumerateDevices;
    native.getUserMedia = getUserMedia;
  } else {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true,
      value: { enumerateDevices, getUserMedia, getSupportedConstraints: () => ({}),
        addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false } });
  }
  const nativePlay = typeof HTMLMediaElement !== 'undefined' && HTMLMediaElement.prototype.play;
  if (typeof nativePlay === 'function') {
    HTMLMediaElement.prototype.play = function (...args) {
      const result = nativePlay.apply(this, args);
      if (result && typeof result.catch === 'function') {
        return result.catch((err) => {
          if (err && (err.name === 'AbortError' || /media was removed from the document/i.test(String(err.message || err)))) {
            return undefined;
          }
          throw err;
        });
      }
      return result;
    };
  }
})();
"""


class Harness:
    offline = False
    offline_grace_until = 0.0

    def __init__(self, browser, origin, mock, artifacts, mobile=False):
        self.origin, self.mock, self.backend, self.artifacts = origin, mock, mock.backend, artifacts
        self.errors, self.console, self.sockets = [], [], []
        # WebKit doesn't support camera permission; only Chromium does
        context_options = {
            'viewport': {'width': 390 if mobile else 1440, 'height': 844 if mobile else 1000},
            'service_workers': 'block'
        }
        if browser.browser_type.name == 'chromium':
            context_options['permissions'] = ['camera']
        self.context = browser.new_context(**context_options)
        self.context.add_init_script(SYNTHETIC_CAMERA_SCRIPT)
        # Scenarios and the README extension point call context.set_offline directly;
        # wrap it so expected transport noise is attributed to the offline window.
        self._set_offline = self.context.set_offline
        self.context.set_offline = self.set_offline
        self.context.route('**/*', self.http_guard)
        self.context.route_web_socket('**/*', self.websocket)
        self.context.tracing.start(screenshots=True, snapshots=True, sources=True)
        self.page = self.context.new_page()
        self.page.set_default_timeout(12000)
        self.page.on('pageerror', lambda error: self.report(f'pageerror: {error}'))
        self.page.on('console', self.on_console)
        self.page.on('response', lambda r: self.report(f'HTTP {r.status}: {r.url}') if r.status >= 400 else None)

    def set_offline(self, offline):
        self.offline = bool(offline)
        if not self.offline:
            self.offline_grace_until = time.monotonic() + OFFLINE_GRACE_SECONDS
        self._set_offline(self.offline)

    def offline_noise_expected(self):
        return self.offline or time.monotonic() < self.offline_grace_until

    def report(self, text):
        if self.offline_noise_expected() and OFFLINE_NOISE.search(text):
            return
        self.errors.append(text)

    def on_console(self, message):
        self.console.append({'type': message.type, 'text': message.text})
        if message.type == 'error' or (message.type == 'warning' and re.search(r'React|Warning:|validateDOMNesting', message.text)):
            self.report(f'console {message.type}: {message.text}')

    def http_guard(self, route):
        url = urlsplit(route.request.url)
        origin = f'{url.scheme}://{url.netloc}'
        if origin in (self.origin, self.mock.origin):
            route.continue_()
        elif url.scheme in ('data', 'blob'):
            route.continue_()
        elif url.hostname == 'fonts.googleapis.com' and url.path == '/css2':
            # Explicit offline font stylesheet fixture. No external connection is made.
            route.fulfill(status=200, content_type='text/css', body='/* offline system font fixture */')
        else:
            self.errors.append(f'Blocked outside HTTP request: {route.request.url}')
            route.abort('blockedbyclient')

    def websocket(self, ws):
        url = urlsplit(ws.url)
        if url.netloc == urlsplit(self.origin).netloc:
            ws.connect_to_server()  # Vite HMR on the exact owned loopback origin.
            return
        if url.netloc != urlsplit(self.mock.origin).netloc or url.path != '/realtime/v1/websocket':
            self.errors.append(f'Blocked outside WebSocket: {ws.url}')
            ws.close(code=1008, reason='Outside network blocked')
            return
        self.sockets.append(ws)

        def message(raw):
            try:
                data, array_format = decode_frame(raw)
                event, topic = data['event'], data['topic']
                if event == 'broadcast':
                    self.backend.broadcasts.append(data)
                    if data['payload'].get('event') == 'command':
                        self.errors.append('Dashboard emitted legacy executable command event')
                    payload = data['payload'].get('payload', {})
                    command_id = payload.get('id')
                    if command_id and not any(c['id'] == command_id for c in self.backend.tables['pod_device_commands']):
                        self.errors.append('Command broadcast preceded durable HTTP insertion')
                response = {}
                if event == 'phx_join':
                    config = data.get('payload', {}).get('config', {})
                    if topic.startswith('realtime:pods:'):
                        if not config.get('private'):
                            self.errors.append('Pod channel was not private')
                    response = {'postgres_changes': [dict(binding, id=i + 1)
                        for i, binding in enumerate(config.get('postgres_changes', []))]}
                ws.send(reply_frame(data, response, array_format))
            except Exception as exc:
                self.errors.append(f'Unsupported WebSocket fixture message: {exc}: {raw}')
        ws.on_message(message)

    def goto(self, route):
        self.page.goto(self.origin + route)
        self.page.wait_for_load_state('networkidle')

    def login(self, route='/app/control', org='Alpha Venue'):
        self.goto(route)
        self.page.get_by_label('Email', exact=True).fill('operator@example.test')
        self.page.get_by_label('Password', exact=True).fill('local-password')
        self.page.get_by_role('button', name='Sign In', exact=True).click()
        if len(self.backend.memberships) > 1:
            self.page.get_by_text(org, exact=True).click()
        expect(self.page.locator('header')).to_be_visible()
        self.page.wait_for_load_state('networkidle')

    def wait_backend(self, predicate, description, timeout=12):
        deadline = time.monotonic() + timeout
        while not predicate():
            assert time.monotonic() < deadline, description
            self.page.wait_for_timeout(50)

    def screenshot(self, name):
        self.page.screenshot(path=str(self.artifacts / f'{name}.png'), full_page=True)

    def finish(self, name):
        self.screenshot(name)
        (self.artifacts / f'{name}.dom.txt').write_text(self.page.locator('body').inner_text())
        (self.artifacts / f'{name}.console.json').write_text(json.dumps(self.console, indent=2))
        (self.artifacts / f'{name}.requests.json').write_text(json.dumps(self.backend.requests, indent=2))
        self.context.tracing.stop(path=str(self.artifacts / f'{name}.trace.zip'))
        self.context.close()


def auth_isolation(h):
    p = h.page
    h.goto('/app/reports')
    expect(p.get_by_label('Password', exact=True)).to_be_visible()
    assert not h.backend.requests, 'Protected route queried backend before login'
    h.login()
    expect(p.get_by_text('Alpha Pod', exact=True).first).to_be_visible()
    expect(p.get_by_text('Beta Secret Pod', exact=True)).to_have_count(0)
    scoped_tables = {'pods', 'pod_device_telemetry', 'experiences', 'timeslot_events', 'setup_requests'}
    reads = [r for r in h.backend.requests if r['method'] == 'GET' and r['path'].split('/')[-1] in scoped_tables]
    assert reads and all(r['query'].get('organization_id') == ['eq.' + ORG_A] for r in reads)
    h.screenshot('auth-alpha')
    # Exercise persisted organization selection and full query-cache teardown through real picker.
    p.evaluate("localStorage.removeItem('poetics_active_org')")
    p.reload()
    p.get_by_text('Beta Venue', exact=True).click()
    expect(p.get_by_text('Beta Secret Pod', exact=True).first).to_be_visible()
    expect(p.get_by_text('Alpha Pod', exact=True)).to_have_count(0)
    p.get_by_role('button', name='LO', exact=True).click()
    p.get_by_role('menuitem', name='Log out').click()
    expect(p.get_by_label('Password', exact=True)).to_be_visible()
    p.reload()
    expect(p.get_by_label('Password', exact=True)).to_be_visible()


def durable_commands(h):
    h.login()
    p = h.page
    # Non-kiosk playback requires an explicit operator selection. A staged kiosk
    # experience does not preselect this control or authorize a launch.
    expect(p.get_by_role('button', name='Play', exact=True)).to_be_disabled()
    p.get_by_role('combobox').filter(has_text='Select experience').click()
    p.get_by_role('option', name='Local Genesis · 10m', exact=True).click()
    expect(p.get_by_role('button', name='Play', exact=True)).to_be_enabled()
    p.get_by_role('button', name='Play', exact=True).click()
    commands = h.backend.tables['pod_device_commands']
    h.wait_backend(lambda: len(commands) == 1, 'No durable launch insertion')
    launch = commands[0]
    assert launch['command'] == 'launch'
    assert launch['organization_id'] == ORG_A and launch['device_id'] == DEVICE_A
    assert launch['payload']['video_file_name'] == 'Genesis_360.mp4'
    assert launch['payload']['experience_id'] == EXP_A
    assert launch['payload']['duration_seconds'] == 600
    # A fixture heartbeat, not optimistic UI intent, confirms playback.
    telemetry = h.backend.tables['pod_device_telemetry'][0]
    telemetry.update(playback_state='playing', current_experience_id=EXP_A, heartbeat_at=now())
    p.reload()
    p.get_by_role('button', name='Pause', exact=True).click()
    h.wait_backend(lambda: len(commands) == 2, 'No durable pause insertion')
    assert commands[-1]['command'] == 'pause'
    telemetry.update(playback_state='paused', heartbeat_at=now())
    p.reload()
    p.get_by_role('button', name='Resume', exact=True).click()
    h.wait_backend(lambda: len(commands) == 3, 'No durable resume insertion')
    assert commands[-1]['command'] == 'resume'
    p.get_by_role('button', name='Stop', exact=True).click()
    h.wait_backend(lambda: len(commands) == 4, 'No durable stop insertion')
    assert commands[-1]['command'] == 'stop'
    assert len({c['id'] for c in commands}) == 4
    h.wait_backend(lambda: h.backend.tables['pods'][0]['launch_state'] == 'idle',
        'Stop command inserted but idle pod intent was not persisted')
    h.wait_backend(lambda: any(b.get('event') == 'broadcast'
        and b.get('payload', {}).get('event') == 'command_hint'
        and b['payload']['payload'].get('id') == launch['id'] for b in h.backend.broadcasts),
        'No mocked realtime launch hint using the durable command id observed')
    hints = [b['payload']['payload'] for b in h.backend.broadcasts
        if b.get('event') == 'broadcast' and b.get('payload', {}).get('event') == 'command_hint']
    assert all(set(hint) == {'id', 'device_id', 'command', 'payload'} and hint['payload'] == {}
        for hint in hints), 'Command hints exposed private execution payloads'


def routes(h):
    h.login()
    for route, heading in [('floor-map', 'Floor Map'), ('devices', 'Pods'),
                           ('timeslots', 'Local Festival'), ('reports', 'Reports')]:
        h.goto('/app/' + route)
        expect(h.page.get_by_role('heading', name=heading, exact=True)).to_be_visible()
        expect(h.page.get_by_text('Beta Secret Pod', exact=True)).to_have_count(0)
        if route == 'floor-map':
            h.page.get_by_role('button', name='Lock Positions', exact=True).click()
            h.page.get_by_role('heading', name='Alpha Pod', level=4, exact=True).click()
            h.page.keyboard.press('ArrowRight')
            h.wait_backend(lambda: h.backend.tables['pods'][0]['x_position'] == 31,
                'Floor-map nudge was not persisted')
        if route == 'timeslots':
            expect(h.page.get_by_text('Schedule Guest', exact=True).first).to_be_visible()
        if route == 'reports':
            expect(h.page.get_by_text('€15.00', exact=True).first).to_be_visible()
        h.screenshot('route-' + route)


def setup(h):
    h.login()
    p = h.page
    expect(p.get_by_text('Setup Guest', exact=True).first).to_be_visible()
    p.get_by_role('button', name='On It', exact=True).click()
    h.wait_backend(lambda: h.backend.tables['setup_requests'][0]['status'] == 'acknowledged', 'Setup acknowledge not persisted')
    p.get_by_role('button', name='Done', exact=True).click()
    h.wait_backend(lambda: h.backend.tables['setup_requests'][0]['status'] == 'completed', 'Setup completion not persisted')
    assert h.backend.tables['setup_requests'][0]['completed_by'] == 'Local Operator'


def booking_checkin(h):
    p = h.page
    h.goto('/book/' + TOKEN)
    expect(p.get_by_role('button', name=re.compile('Full'))).to_be_disabled()
    p.get_by_role('button', name=re.compile('1 left')).click()
    p.get_by_label('Name', exact=True).fill('Browser Guest')
    p.get_by_label('Email', exact=True).fill('guest@example.test')
    p.get_by_label('I have read and agree', exact=False).check()
    p.get_by_role('button', name='Confirm Booking', exact=True).click()
    expect(p.get_by_role('heading', name="You're Booked!")).to_be_visible()
    expect(p.get_by_text('784219', exact=True)).to_be_visible()
    expect(p.locator('canvas')).to_be_visible()
    assert h.backend.tables['customer_bookings'][0]['guest_name'] == 'Browser Guest'
    h.screenshot('public-booking-confirmation')
    h.login()
    p.get_by_title('Enter booking code to check in guest').click()
    p.get_by_role('button', name='Enter Code', exact=True).click()
    p.get_by_placeholder('123456').fill('784219')
    p.get_by_role('button', name='Check In', exact=True).click()
    expect(p.get_by_text('Checked In!', exact=True)).to_be_visible()
    assert h.backend.tables['customer_bookings'][0]['checked_in_at']
    h.screenshot('operator-checkin')
    p.get_by_role('button', name='Check In Another Guest').click()
    p.get_by_placeholder('123456').fill('784219')
    p.get_by_role('button', name='Check In', exact=True).click()
    expect(p.get_by_text('Already Checked In', exact=True)).to_be_visible()


def mobile(h):
    h.login('/app/timeslots')
    p = h.page
    expect(p.get_by_text('Setup Guest', exact=True)).to_be_visible()
    h.screenshot('mobile-requests')
    p.get_by_role('button', name='On It', exact=True).click()
    h.wait_backend(lambda: h.backend.tables['setup_requests'][0]['status'] == 'acknowledged', 'Mobile setup acknowledge not persisted')
    p.get_by_role('button', name='Done', exact=True).click()
    h.wait_backend(lambda: h.backend.tables['setup_requests'][0]['status'] == 'completed', 'Mobile setup completion not persisted')
    p.get_by_role('button', name='Pods', exact=True).click()
    expect(p.get_by_text('Alpha Pod', exact=True)).to_be_visible()
    p.get_by_role('button', name='Check-in', exact=True).click()
    expect(p.get_by_role('heading', name='Code Check-in')).to_be_visible()
    h.goto('/app/reports')
    expect(p).to_have_url(re.compile('/app/timeslots$'))
    expect(p.get_by_role('heading', name='Reports', exact=True)).to_have_count(0)


def offline_replay(h):
    p = h.page
    booking_id = '90000000-0000-4000-8000-000000000001'
    h.backend.tables['customer_bookings'] = [dict(id=booking_id, booking_code='123456', organization_id=ORG_A,
        event_id=EVENT_A, guest_name='Offline Browser Guest', pod_id=POD_A, timeslot='10:00-10:20',
        status='confirmed', checked_in_at=None,
        timeslot_events={**h.backend.event, 'event_date': datetime.now(timezone.utc).date().isoformat(), 'organization_id': ORG_A, 'time_zone': 'UTC'})]
    h.login('/app/floor-map')
    cache_key = f'poetics:offline:v2:{ORG_A}:{USER}:pins'
    p.wait_for_function('(key) => JSON.parse(localStorage.getItem(key) || "[]").length === 1', arg=cache_key)
    p.get_by_role('button', name='Lock Positions', exact=True).click()
    p.get_by_role('heading', name='Alpha Pod', level=4, exact=True).click()
    h.context.set_offline(True)
    p.keyboard.press('ArrowRight')
    prefix = f'poetics:offline:v2:{ORG_A}:{USER}:mutation:'
    p.wait_for_function('(prefix) => Object.keys(localStorage).filter(k => k.startsWith(prefix)).length === 1', arg=prefix)
    assert h.backend.tables['pods'][0]['x_position'] == 30
    h.screenshot('offline-floor-position-pending')
    h.context.set_offline(False)
    h.wait_backend(lambda: h.backend.tables['pods'][0]['x_position'] == 31, 'Queued floor position was not replayed')
    p.wait_for_function('(prefix) => !Object.keys(localStorage).some(k => k.startsWith(prefix))', arg=prefix)
    p.reload()
    p.get_by_title('Enter booking code to check in guest').click()
    p.get_by_role('button', name='Enter Code', exact=True).click()
    h.context.set_offline(True)
    p.get_by_placeholder('123456').fill('123456')
    p.get_by_role('button', name='Check In', exact=True).click()
    expect(p.get_by_text('Saved Offline — Pending Sync', exact=True)).to_be_visible()
    assert h.backend.tables['customer_bookings'][0]['checked_in_at'] is None
    h.screenshot('offline-checkin-pending')
    h.context.set_offline(False)
    h.wait_backend(lambda: h.backend.tables['customer_bookings'][0]['checked_in_at'] is not None, 'Offline check-in was not replayed')
    checkins = [r for r in h.backend.requests if r['path'] == '/functions/v1/checkin-booking']
    assert len(checkins) == 1 and checkins[0]['body'] == dict(booking_id=booking_id, event_id=EVENT_A, organization_id=ORG_A)


def reconnect(h):
    h.login()
    p = h.page
    expect(p.get_by_text('Alpha Pod', exact=True).first).to_be_visible()
    h.context.set_offline(True)
    expect(p.get_by_text('Alpha Pod', exact=True).first).to_be_visible()
    # Network state is restored before issuing requests. This tests reconnection/refetch,
    # not queued offline mutations (those are owned by the offline-integration suite).
    h.backend.tables['pods'][0]['name'] = 'Alpha Reconnected'
    h.context.set_offline(False)
    p.reload()
    expect(p.get_by_text('Alpha Reconnected', exact=True).first).to_be_visible()


CASES = {'auth-isolation': auth_isolation, 'durable-commands': durable_commands,
    'routes': routes, 'setup': setup, 'booking-checkin': booking_checkin,
    'mobile': mobile, 'reconnect': reconnect, 'offline-replay': offline_replay}


def launch_browser(playwright, executable=None, cdp_url=None):
    if cdp_url:
        if urlsplit(cdp_url).hostname not in ('127.0.0.1', 'localhost', '::1'):
            raise ValueError('CDP attachment must use a loopback automation browser')
        return playwright.chromium.connect_over_cdp(cdp_url)
    chromium = executable or (MACOS_CHROME if os.path.exists(MACOS_CHROME) else None)
    if chromium and os.environ.get('POETICS_E2E_BROWSER', 'chromium') != 'webkit':
        try:
            return playwright.chromium.launch(headless=True, executable_path=chromium, args=CHROMIUM_ARGS)
        except Error as exc:
            # Sandboxed macOS shells reject Chromium's MachPortRendezvousServer bootstrap
            # registration; WebKit is the native engine and launches without it.
            print(f'Chromium launch failed ({exc.message.splitlines()[0]}); falling back to WebKit', flush=True)
    return playwright.webkit.launch(headless=True)


def run(origin, mock, artifacts, executable=None, selected=None, cdp_url=None):
    chosen = selected or list(CASES)
    assert all(name in CASES for name in chosen), f'Unknown case; choose from {list(CASES)}'
    results = []
    with sync_playwright() as playwright:
        browser = launch_browser(playwright, executable, cdp_url)
        engine = f'{browser.browser_type.name} {browser.version}'
        print(f'Browser: {engine}', flush=True)
        for name in chosen:
            mock.backend.reset(role='station_manager' if name == 'mobile' else 'super_admin')
            h = Harness(browser, origin, mock, artifacts, mobile=name == 'mobile')
            start = time.monotonic()
            result = {'name': name, 'status': 'passed'}
            try:
                CASES[name](h)
                assert not h.errors, '\n'.join(h.errors)
                assert not mock.backend.errors, '\n'.join(mock.backend.errors)
            except Exception:
                result.update(status='failed', error=traceback.format_exc())
            finally:
                result.update(seconds=round(time.monotonic() - start, 2),
                    browser_errors=h.errors, backend_errors=mock.backend.errors,
                    http_requests=len(mock.backend.requests))
                h.finish(name)
                if h.errors or mock.backend.errors:
                    result['status'] = 'failed'
                results.append(result)
                print(f'{name}: {result["status"]}', flush=True)
        if not cdp_url:
            browser.close()
    return {'scope': 'Real Vite React UI + localhost HTTP contract fixtures + mocked Phoenix transport',
        'browser': engine,
        'limitations': ['No deployed Supabase/RLS, OAuth/Stripe/email, physical headset or camera QR decoding proof',
            'Offline replay scenarios cover a single browser station, not duplicate admission across disconnected stations',
            'Browser assertions require a successful browser run; fixture tests alone do not prove the UI'],
        'cases': results}
