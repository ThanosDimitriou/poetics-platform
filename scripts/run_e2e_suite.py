#!/usr/bin/env python3
"""Run real-dashboard browser tests against a hermetic localhost HTTP fixture."""
import argparse
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import time
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
sys.path.insert(0, str(ROOT / 'apps/dashboard/e2e'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=4179, help='Owned Vite loopback port')
    parser.add_argument('--api-port', type=int, default=0, help='Owned mock HTTP backend port (0 selects a free port)')
    parser.add_argument('--artifacts', type=Path, default=ROOT / 'artifacts/e2e')
    parser.add_argument('--browser-executable', help='Optional Chromium executable; defaults to Playwright Chromium')
    parser.add_argument('--cdp-url', help='Attach to an existing loopback automation browser; creates only isolated test contexts')
    parser.add_argument('--case', action='append', help='Run named scenario(s); see README for names')
    args = parser.parse_args()
    from e2e.mock_backend import MockServer, ANON_KEY
    from dashboard_suite import run

    args.artifacts.mkdir(parents=True, exist_ok=True)
    origin = f'http://127.0.0.1:{args.port}'
    with MockServer(args.api_port) as mock:
        env = {**os.environ, 'VITE_SUPABASE_URL': mock.origin,
            'VITE_SUPABASE_PUBLISHABLE_KEY': ANON_KEY, 'BROWSER': 'none'}
        with (args.artifacts / 'vite.log').open('w') as log:
            server = subprocess.Popen(['node', str(ROOT / 'scripts/pnpm.mjs'), '--filter', '@poetics/dashboard', 'exec', 'vite',
                '--host', '127.0.0.1', '--port', str(args.port), '--strictPort'],
                cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
            try:
                deadline = time.monotonic() + 60
                while True:
                    if server.poll() is not None:
                        raise RuntimeError(f'Vite exited: see {args.artifacts / "vite.log"}')
                    try:
                        with urlopen(origin, timeout=1) as response:
                            if response.status == 200:
                                break
                    except OSError:
                        if time.monotonic() > deadline:
                            raise RuntimeError('Vite startup timed out')
                        time.sleep(0.1)
                try:
                    result = run(origin, mock, args.artifacts, args.browser_executable, args.case, args.cdp_url)
                except Exception as exc:
                    result = {'scope': 'Browser execution unavailable', 'cases': [
                        {'name': 'browser-startup', 'status': 'failed', 'error': str(exc)}]}
                (args.artifacts / 'results.json').write_text(json.dumps(result, indent=2))
                print(json.dumps(result, indent=2))
                return 0 if all(c['status'] == 'passed' for c in result['cases']) else 1
            finally:
                if server.poll() is None:
                    os.killpg(server.pid, signal.SIGTERM)
                server.wait(timeout=10)


if __name__ == '__main__':
    sys.exit(main())
