#!/usr/bin/env python3
"""Concurrent localhost command-queue contract load test, NOT a hardware/network SLA test.

Runs real HTTP clients against the same in-memory mock API as dashboard E2E.
No Supabase service, headset runtime, telemetry sensor or RF/network is exercised.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import statistics
import time
from urllib.request import Request, urlopen
import uuid

from e2e.mock_backend import MockServer, ORG_A, ORG_B


def positive(value):
    number = int(value)
    if number <= 0:
        raise argparse.ArgumentTypeError('must be greater than zero')
    return number


def run_fleet_simulation(pods=16, rounds=10):
    with MockServer(port=0) as mock:
        token = mock.backend.session()['access_token']
        headers = {'Authorization': f'Bearer {token}', 'Content-Type': 'application/json',
            'Accept': 'application/vnd.pgrst.object+json', 'Prefer': 'return=representation'}

        def send(worker):
            device_id = str(uuid.uuid4())
            latencies, ids = [], []
            for sequence in range(rounds):
                payload = {'organization_id': ORG_A, 'device_id': device_id, 'command': 'set_volume',
                    'payload': {'level': sequence / rounds}, 'requested_by': 'local-load-client',
                    'expires_at': (datetime.now(timezone.utc) + timedelta(seconds=45)).isoformat()}
                start = time.perf_counter()
                request = Request(mock.origin + '/rest/v1/pod_device_commands?select=id',
                    data=json.dumps(payload).encode(), headers=headers, method='POST')
                with urlopen(request, timeout=10) as response:
                    assert response.status == 201
                    row = json.load(response)
                latencies.append((time.perf_counter() - start) * 1000)
                ids.append(row['id'])
                request = Request(mock.origin + '/rest/v1/pod_device_commands?id=eq.' + row['id'], headers=headers)
                with urlopen(request, timeout=10) as response:
                    persisted = json.load(response)
                assert persisted['device_id'] == device_id and persisted['payload'] == payload['payload']
            return latencies, ids

        start = time.perf_counter()
        with ThreadPoolExecutor(max_workers=pods) as pool:
            results = list(pool.map(send, range(pods)))
        elapsed = time.perf_counter() - start
        latencies = [lat for result, _ in results for lat in result]
        ids = [cid for _, result in results for cid in result]
        assert len(ids) == len(set(ids)) == pods * rounds
        assert not mock.backend.errors, mock.backend.errors
        assert not [c for c in mock.backend.tables['pod_device_commands'] if c['organization_id'] == ORG_B]
        return dict(scope='localhost mock HTTP command queue only', clients=pods,
            inserts=len(ids), verified_reads=len(ids), unique_command_ids=len(set(ids)),
            seconds=round(elapsed, 3), mock_insert_mean_ms=round(statistics.mean(latencies), 3),
            mock_insert_max_ms=round(max(latencies), 3), status='passed',
            limitations=['In-memory fixture; not Supabase persistence or RLS verification',
                'No device command acknowledgement, telemetry, playback, Wi-Fi or hardware SLA measurement'])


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
