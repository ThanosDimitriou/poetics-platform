#!/usr/bin/env python3
"""Concurrent localhost command-queue contract load test, NOT a hardware/network SLA test.

Runs real HTTP clients against the same in-memory mock API as dashboard E2E.
Every simulated pod cycles through the LBVR session lifecycle (launch, set_volume,
pause, resume, stop) so the queue sees the realistic command mix an operator issues.
No Supabase service, headset runtime, telemetry sensor or RF/network is exercised.
"""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import math
from pathlib import Path
import statistics
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import uuid

from e2e.mock_backend import MockServer, ORG_A, ORG_B, EXP_A

LIFECYCLE = ('launch', 'set_volume', 'pause', 'resume', 'stop')


def require(condition, message):
    """Validation that survives ``python3 -O`` (bare ``assert`` statements are stripped)."""
    if not condition:
        raise RuntimeError(message)


def positive(value):
    number = int(value)
    if number <= 0:
        raise argparse.ArgumentTypeError('must be greater than zero')
    return number


def percentile(values, fraction):
    # Nearest-rank method; well defined for a single sample, unlike statistics.quantiles.
    ordered = sorted(values)
    return ordered[max(0, math.ceil(fraction * len(ordered)) - 1)]


def lifecycle_command(sequence, rounds):
    command = LIFECYCLE[sequence % len(LIFECYCLE)]
    if command == 'launch':
        payload = {'experience_id': EXP_A, 'video_file_name': 'Genesis_360.mp4'}
    elif command == 'set_volume':
        payload = {'level': round(sequence / rounds, 3)}
    else:
        payload = {}
    return command, payload


def command_payload(organization_id, device_id, command, payload):
    return {'organization_id': organization_id, 'device_id': device_id, 'command': command,
        'payload': payload, 'requested_by': 'local-load-client',
        'expires_at': (datetime.now(timezone.utc) + timedelta(seconds=45)).isoformat()}


def adversarial_cross_tenant_probe(origin, headers):
    """POST a command for ORG_B with an ORG_A-scoped session; the server must answer 403."""
    payload = command_payload(ORG_B, str(uuid.uuid4()), 'launch',
        {'experience_id': EXP_A, 'video_file_name': 'Genesis_360.mp4'})
    request = Request(origin + '/rest/v1/pod_device_commands?select=id',
        data=json.dumps(payload).encode(), headers=headers, method='POST')
    try:
        with urlopen(request, timeout=10) as response:
            raise RuntimeError(f'Cross-tenant command for ORG_B was accepted with HTTP {response.status}')
    except HTTPError as error:
        error.close()
        require(error.code == 403, f'Cross-tenant command for ORG_B must be rejected with 403, got {error.code}')
        return error.code


def run_fleet_simulation(pods=16, rounds=10):
    with MockServer(port=0) as mock:
        # Operator session strictly scoped to ORG_A so ORG_B rows are out of scope, like RLS.
        mock.backend.reset(memberships=(ORG_A,))
        token = mock.backend.session()['access_token']
        headers = {'Authorization': f'Bearer {token}', 'Content-Type': 'application/json',
            'Accept': 'application/vnd.pgrst.object+json', 'Prefer': 'return=representation'}

        def send(worker):
            device_id = str(uuid.uuid4())
            latencies, ids, commands = [], [], Counter()
            for sequence in range(rounds):
                command, lifecycle_payload = lifecycle_command(sequence, rounds)
                payload = command_payload(ORG_A, device_id, command, lifecycle_payload)
                start = time.perf_counter()
                request = Request(mock.origin + '/rest/v1/pod_device_commands?select=id',
                    data=json.dumps(payload).encode(), headers=headers, method='POST')
                with urlopen(request, timeout=10) as response:
                    require(response.status == 201, f'Insert returned HTTP {response.status}')
                    row = json.load(response)
                latencies.append((time.perf_counter() - start) * 1000)
                ids.append(row['id'])
                commands[command] += 1
                request = Request(mock.origin + '/rest/v1/pod_device_commands?id=eq.' + row['id'], headers=headers)
                with urlopen(request, timeout=10) as response:
                    persisted = json.load(response)
                require(persisted['device_id'] == device_id and persisted['command'] == command,
                    f'Read-back mismatch for command {row["id"]}')
                require(persisted['payload'] == payload['payload'], f'Payload mismatch for command {row["id"]}')
            return latencies, ids, commands

        start = time.perf_counter()
        with ThreadPoolExecutor(max_workers=pods) as pool:
            results = list(pool.map(send, range(pods)))
        elapsed = time.perf_counter() - start
        latencies = [lat for result, _, _ in results for lat in result]
        ids = [cid for _, result, _ in results for cid in result]
        breakdown = Counter()
        for _, _, commands in results:
            breakdown.update(commands)
        require(len(ids) == len(set(ids)) == pods * rounds, 'Command ids are not unique or incomplete')
        require(not mock.backend.errors, f'Mock backend errors: {mock.backend.errors}')

        rejected_status = adversarial_cross_tenant_probe(mock.origin, headers)
        require(len(mock.backend.rejections) == 1, f'Expected one tenant rejection, saw {mock.backend.rejections}')
        require(not mock.backend.errors, f'Adversarial probe must not be an internal error: {mock.backend.errors}')

        stored = mock.backend.tables['pod_device_commands']
        leaked = [c for c in stored if c['organization_id'] == ORG_B]
        require(not leaked, f'{len(leaked)} ORG_B command(s) leaked into the queue')
        require(Counter(c['command'] for c in stored if c['organization_id'] == ORG_A) == breakdown,
            'Stored ORG_A command mix differs from the issued breakdown')
        require(sum(breakdown.values()) == pods * rounds, 'Breakdown total differs from pods * rounds')
        return dict(scope='localhost mock HTTP command queue only', clients=pods,
            inserts=len(ids), verified_reads=len(ids), unique_command_ids=len(set(ids)),
            seconds=round(elapsed, 3), mock_insert_mean_ms=round(statistics.mean(latencies), 3),
            mock_insert_max_ms=round(max(latencies), 3),
            mock_insert_p50_ms=round(percentile(latencies, 0.50), 3),
            mock_insert_p95_ms=round(percentile(latencies, 0.95), 3),
            mock_insert_p99_ms=round(percentile(latencies, 0.99), 3),
            throughput_commands_per_sec=round(len(ids) / elapsed, 3) if elapsed else None,
            lifecycle=list(LIFECYCLE),
            command_breakdown={command: breakdown.get(command, 0) for command in LIFECYCLE},
            session_memberships=[ORG_A],
            adversarial_cross_tenant_rejected=rejected_status == 403,
            adversarial_cross_tenant_status=rejected_status,
            tenant_isolation_verified=not leaked and rejected_status == 403,
            leaked_commands=len(leaked), status='passed',
            limitations=['In-memory fixture; not Supabase persistence or RLS verification',
                'Cross-tenant 403 comes from the mock membership check, not Postgres RLS policies',
                'No device command acknowledgement, telemetry, playback, Wi-Fi or hardware SLA measurement',
                'Latency percentiles describe the loopback mock insert path, not Quest 3S delivery'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pods', type=positive, default=16, help='Concurrent mock clients (not physical headsets)')
    parser.add_argument('--rounds', type=positive, default=10, help='Commands per client')
    parser.add_argument('--output', type=Path, help='Optional JSON evidence file')
    args = parser.parse_args()
    result = run_fleet_simulation(args.pods, args.rounds)
    text = json.dumps(result, indent=2)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(text + '\n')
    print(text)


if __name__ == '__main__':
    main()
