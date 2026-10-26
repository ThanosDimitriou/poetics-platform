"""Explicit localhost API fixtures; these do not execute Postgres/RLS or Edge Functions."""
import base64
import copy
import json
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

ORG_A = '11111111-1111-4111-8111-111111111111'
ORG_B = '22222222-2222-4222-8222-222222222222'
USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
POD_A = '33333333-3333-4333-8333-333333333333'
DEVICE_A = '44444444-4444-4444-8444-444444444444'
EXP_A = '55555555-5555-4555-8555-555555555555'
EVENT_A = '66666666-6666-4666-8666-666666666666'
TOKEN = 'local-booking-token'
ANON_KEY = 'local-e2e-public-key'


def now():
    return datetime.now(timezone.utc).isoformat()


class TenantForbidden(Exception):
    """Raised when a write targets an organization outside the session's memberships (HTTP 403)."""


class Backend:
    def __init__(self):
        self.lock = threading.RLock()
        self.reset()

    def reset(self, role='super_admin', memberships=(ORG_A, ORG_B)):
        with self.lock:
            self.errors, self.requests, self.broadcasts, self.rejections = [], [], [], []
            self.role, self.memberships, self.tokens = role, memberships, set()
            stamp = now()
            self.tables = {name: [] for name in (
                'platform_admins', 'organization_members', 'organizations', 'profiles',
                'pods', 'pod_devices', 'pod_device_telemetry', 'pod_device_commands',
                'experiences', 'timeslot_events', 'timeslot_reservations',
                'timeslot_assignments', 'timeslot_blocked_slots', 'event_pods',
                'event_experiences', 'customer_bookings', 'setup_requests', 'app_settings',
                'pending_invitations',
            )}
            for index, org in enumerate((ORG_A, ORG_B)):
                name = 'Alpha Venue' if index == 0 else 'Beta Venue'
                pod_id = POD_A if index == 0 else 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
                self.tables['organizations'].append(dict(id=org, name=name))
                if org in memberships:
                    self.tables['organization_members'].append(dict(
                        user_id=USER, organization_id=org, role=role,
                        display_name='Local Operator', organizations={'name': name}))
                self.tables['pods'].append(dict(
                    id=pod_id, organization_id=org, name='Alpha Pod' if index == 0 else 'Beta Secret Pod',
                    selected_experience='', status='Active', notes='', updated_at=stamp,
                    updated_by='Local Operator', sort_order=0, created_at=stamp,
                    x_position=30, y_position=35, launch_state='idle', launch_requested_at=None,
                    launched_at=None, launched_by=None, duration_minutes=None, eta_end_at=None,
                    last_experience_change_at=None, last_experience_change_by=None,
                    headset_serial='LOCAL-001', pod_code='POD-001', in_service_since='2026-01-01',
                    health_status='good', kiosk_mode=False, staged_experience_id=EXP_A if index == 0 else None,
                    subtitle_enabled=False, subtitle_language=None))
                device = DEVICE_A if index == 0 else 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
                self.tables['pod_devices'].append(dict(id=device, organization_id=org,
                    pod_id=pod_id, model='Quest 3S', status='online', last_seen_at=stamp, paired_at=stamp))
                self.tables['pod_device_telemetry'].append(dict(device_id=device,
                    organization_id=org, battery_percent=87, temperature_celsius=32,
                    is_charging=False, current_experience_id=None, playback_state='idle',
                    playback_position_seconds=0, playback_duration_seconds=600,
                    subtitle_tracks=[], heartbeat_at=stamp))
            self.tables['experiences'] = [dict(id=EXP_A, organization_id=ORG_A,
                name='Local Genesis', sort_order=0, duration_minutes=10, duration_seconds=0,
                interactive=False, status='active', video_file_name='Genesis_360.mp4', created_at=stamp)]
            self.tables['profiles'] = [dict(id=USER, display_name='Local Operator', avatar_url=None)]
            self.event = dict(id=EVENT_A, organization_id=ORG_A, name='Local Festival',
                event_date=(datetime.now(timezone.utc) + timedelta(days=1)).date().isoformat(),
                time_zone='UTC', booking_configured=True,
                start_time='10:00', end_time='11:00', slot_duration_minutes=20,
                default_ticket_price=15, is_active=True, status='upcoming', booking_mode='timeslot',
                is_flat_fee=False, flat_fee_amount=None, requires_prepayment=False,
                kiosk_mode=False, series_id=None, series_name=None, created_at=stamp, updated_at=stamp)
            self.tables['timeslot_events'] = [self.event]
            self.tables['event_pods'] = [dict(id='event-pod', event_id=EVENT_A,
                organization_id=ORG_A, pod_id=POD_A)]
            self.tables['event_experiences'] = [dict(id='event-exp', event_id=EVENT_A,
                organization_id=ORG_A, experience_id=EXP_A)]
            self.tables['timeslot_reservations'] = [dict(id='reservation-local', organization_id=ORG_A,
                event_id=EVENT_A, guest_name='Schedule Guest', film='Local Genesis', created_at=stamp)]
            self.tables['timeslot_assignments'] = [dict(id='assignment-local', organization_id=ORG_A,
                event_id=EVENT_A,
                reservation_id='reservation-local', pod_id=POD_A, timeslot='10:20-10:40', ticket_price=15)]
            self.tables['setup_requests'] = [dict(id='setup-local', organization_id=ORG_A,
                pod_id=POD_A, guest_name='Setup Guest', experience='Local Genesis', notes='Local fixture',
                status='pending', requested_by='Local Central', requested_at=stamp, created_at=stamp,
                acknowledged_by=None, acknowledged_at=None, completed_by=None, completed_at=None)]

    def session(self):
        def encoded(value):
            return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip('=')
        token = '.'.join((encoded({'alg': 'HS256', 'typ': 'JWT'}),
            encoded({'sub': USER, 'role': 'authenticated', 'exp': int(time.time()) + 3600}), 'local-signature'))
        self.tokens.add(token)
        return dict(access_token=token, refresh_token='local-refresh', token_type='bearer',
            expires_in=3600, expires_at=int(time.time()) + 3600,
            user=dict(id=USER, aud='authenticated', role='authenticated',
                email='operator@example.test', app_metadata={'provider': 'email'},
                user_metadata={'display_name': 'Local Operator'}, created_at=now()))

    def authenticated(self, headers):
        return headers.get('Authorization', '').removeprefix('Bearer ') in self.tokens

    def matches(self, row, query):
        for key, values in query.items():
            if key in ('select', 'order', 'limit', 'offset', 'on_conflict', 'columns'):
                continue
            for value in values:
                actual = row
                for part in key.split('.'):
                    actual = actual.get(part) if isinstance(actual, dict) else None
                if value.startswith('eq.'):
                    if str(actual).lower() != value[3:].lower():
                        return False
                elif value.startswith('in.('):
                    if str(actual) not in value[4:-1].split(','):
                        return False
                elif value == 'not.is.null':
                    if actual is None:
                        return False
                elif value == 'is.null':
                    if actual is not None:
                        return False
                elif value.startswith('gte.'):
                    if actual is None or str(actual) < value[4:]:
                        return False
                elif value.startswith('lte.'):
                    if actual is None or str(actual) > value[4:]:
                        return False
                else:
                    raise AssertionError(f'Unsupported filter {key}={value}')
        return True

    def dispatch(self, method, target, headers, body):
        with self.lock:
            parsed = urlsplit(target)
            path, query = parsed.path, parse_qs(parsed.query)
            self.requests.append(dict(method=method, path=path, query=query, body=copy.deepcopy(body)))
            if path == '/auth/v1/token' and method == 'POST':
                assert body.get('email') == 'operator@example.test'
                assert body.get('password') == 'local-password'
                return 200, self.session()
            if path == '/auth/v1/user' and method == 'GET':
                assert self.authenticated(headers), 'Missing local access token'
                return 200, self.session()['user']
            if path == '/auth/v1/logout' and method == 'POST':
                self.tokens.discard(headers.get('Authorization', '').removeprefix('Bearer '))
                return 204, None
            if path == '/functions/v1/get-availability' and method == 'POST':
                assert body['token'] == TOKEN
                return 200, dict(event=self.event, experiences=self.tables['experiences'], availability=[
                    dict(timeslot='10:00-10:20', available=1, total=1),
                    dict(timeslot='10:20-10:40', available=0, total=1)])
            if path == '/functions/v1/book-slot' and method == 'POST':
                assert body['token'] == TOKEN and body['experience_id'] == EXP_A
                assert body['timeslot'] == '10:00-10:20'
                booking = dict(id=str(uuid.uuid4()), booking_code='784219', organization_id=ORG_A,
                    event_id=EVENT_A, guest_name=body['guest_name'], guest_email=body['guest_email'],
                    timeslot=body['timeslot'], experience='Local Genesis', event_name=self.event['name'],
                    event_date=self.event['event_date'], pod='Alpha Pod', pod_id=POD_A,
                    timeslot_events=copy.deepcopy(self.event), status='confirmed', checked_in_at=None)
                self.tables['customer_bookings'].append(booking)
                return 200, {'booking': {**booking, 'booking_id': booking['id']}}
            if path == '/functions/v1/checkin-booking' and method == 'POST':
                assert self.authenticated(headers), 'Check-in must send user access token'
                booking = next(b for b in self.tables['customer_bookings']
                    if (b['id'] == body['booking_id'] if body.get('booking_id') else b['booking_code'] == body['booking_code']))
                assert booking['organization_id'] in self.memberships
                assert body.get('organization_id', ORG_A) == booking['organization_id']
                assert body.get('event_id', booking['event_id']) == booking['event_id']
                already = booking['checked_in_at'] is not None
                booking['checked_in_at'] = booking['checked_in_at'] or now()
                booking['status'] = 'checked_in'
                return 200, dict(success=True, already_checked_in=already, booking=booking)
            if path == '/realtime/v1/api/broadcast' and method == 'POST':
                self.broadcasts.append(body)
                return 202, {}
            if not path.startswith('/rest/v1/'):
                raise AssertionError(f'Unsupported endpoint {method} {target}')
            table = path.removeprefix('/rest/v1/')
            assert table in self.tables, f'Unsupported table {table}'
            assert self.authenticated(headers), f'Unauthenticated table request: {table}'
            rows = self.tables[table]
            visible = [r for r in rows if r.get('organization_id', ORG_A) in self.memberships]
            selected = [r for r in visible if self.matches(r, query)]
            if method in ('GET', 'HEAD'):
                result = copy.deepcopy(selected)
                if 'offset' in query:
                    result = result[int(query['offset'][0]):]
                if 'limit' in query:
                    result = result[:int(query['limit'][0])]
            elif method == 'PATCH':
                assert selected, f'Update matched no fixture rows: {target}'
                for row in selected:
                    if body.get('organization_id', row.get('organization_id')) != row.get('organization_id'):
                        raise TenantForbidden(f'{table}: cannot move row to another organization')
                    row.update(body)
                result = copy.deepcopy(selected)
            elif method == 'POST':
                result = body if isinstance(body, list) else [body]
                for row in result:
                    if row.get('organization_id') not in self.memberships:
                        raise TenantForbidden(f'{table}: organization_id {row.get("organization_id")} is outside the session scope')
                for row in result:
                    row.setdefault('id', str(uuid.uuid4()))
                    row.setdefault('created_at', now())
                    rows.append(copy.deepcopy(row))
            else:
                raise AssertionError(f'Unsupported method {method} for {table}')
            if 'application/vnd.pgrst.object+json' in headers.get('Accept', ''):
                assert len(result) <= 1, 'Single query matched multiple fixture rows'
                result = result[0] if result else None
            return (201 if method == 'POST' else 200), result


class MockServer:
    def __init__(self, port=54329):
        self.backend = Backend()
        backend = self.backend

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def do_OPTIONS(self):
                self.reply(204, None)

            def reply(self, status, data):
                payload = json.dumps(data).encode() if data is not None else b''
                self.send_response(status)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Access-Control-Allow-Origin', '*')
                self.send_header('Access-Control-Allow-Headers', '*')
                self.send_header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, HEAD, OPTIONS')
                self.send_header('Content-Length', str(len(payload)))
                self.end_headers()
                if self.command != 'HEAD':
                    self.wfile.write(payload)

            def handle_request(self):
                try:
                    body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))) or 'null')
                    status, data = backend.dispatch(self.command, self.path, self.headers, body)
                except TenantForbidden as exc:
                    # Deliberate RLS-style denial: observable via backend.rejections, not an internal error.
                    backend.rejections.append(f'{self.command} {self.path}: {exc}')
                    status, data = 403, {'code': '42501', 'message': str(exc)}
                except Exception as exc:
                    backend.errors.append(f'{self.command} {self.path}: {exc}')
                    status, data = 500, {'error': str(exc)}
                self.reply(status, data)

            do_GET = do_POST = do_PATCH = do_DELETE = do_HEAD = handle_request

        class Server(ThreadingHTTPServer):
            # socketserver defaults to five pending connections, too small for fleet clients.
            request_queue_size = 128

        self.server = Server(('127.0.0.1', port), Handler)
        self.port = self.server.server_port
        self.origin = f'http://127.0.0.1:{self.port}'
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *_args):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
