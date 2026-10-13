#!/usr/bin/env python3
"""Loopback-only companion protocol fixture. No Supabase client or outbound requests.

Run: python3 scripts/quest_local_smoke.py --output /path/to/evidence.jsonl
Use GET /evidence and POST /control on 127.0.0.1:54329 to inspect/queue commands.
Control body: {"commands": [...], "heartbeat_status": 200, "kiosk": {...}}
Pending commands remain until ack; queue the same ID again to exercise deduplication.
"""

import argparse
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Fixture:
    def __init__(self, output):
        self.output = output
        self.lock = threading.Lock()
        self.commands = []
        self.kiosk = {"enabled": False}
        self.heartbeat_status = 200
        self.events = []

    def record(self, path, body, status):
        event = {"time": time.time(), "path": path, "body": body, "status": status}
        self.events.append(event)
        with self.output.open("a") as stream:
            stream.write(json.dumps(event) + "\n")


def handler_for(fixture):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def respond(self, status, body):
            payload = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def do_GET(self):
            with fixture.lock:
                self.respond(200 if self.path == "/evidence" else 404,
                             fixture.events if self.path == "/evidence" else {"error": "Not found"})

        def do_POST(self):
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 65536:
                    self.respond(400, {"error": "Invalid body size"})
                    return
                body = json.loads(self.rfile.read(size))
                if not isinstance(body, dict):
                    raise ValueError("Expected object")
            except (ValueError, json.JSONDecodeError):
                self.respond(400, {"error": "Invalid JSON object"})
                return

            with fixture.lock:
                status, response = 200, {"ok": True}
                if self.path == "/control":
                    if "commands" in body:
                        fixture.commands = body["commands"]
                    if "kiosk" in body:
                        fixture.kiosk = body["kiosk"]
                    fixture.heartbeat_status = body.get("heartbeat_status", fixture.heartbeat_status)
                elif self.path == "/functions/v1/pair-device":
                    if body.get("pair_code") != "AB12CD34":
                        status, response = 400, {"error": "Invalid local pair code"}
                    else:
                        response = {
                            "device_id": "00000000-0000-4000-8000-000000000001",
                            "organization_id": "00000000-0000-4000-8000-000000000002",
                            "pod_id": "00000000-0000-4000-8000-000000000003",
                            "device_token": "local-smoke-device-token",
                            "realtime": None,
                        }
                elif self.path in ("/functions/v1/device-heartbeat", "/functions/v1/device-ack-command"):
                    if self.headers.get("Authorization") != "Bearer local-smoke-device-token":
                        status, response = 401, {"error": "Local token required"}
                    elif self.path.endswith("device-heartbeat"):
                        status = fixture.heartbeat_status
                        response = {"ok": status == 200, "pending_commands": fixture.commands,
                                    "kiosk": fixture.kiosk, "realtime_enabled": False}
                    else:
                        fixture.commands = [c for c in fixture.commands if c["id"] != body.get("command_id")]
                else:
                    status, response = 404, {"error": "Not found"}
                fixture.record(self.path, body, status)
                self.respond(status, response)

    return Handler


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=54329)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), handler_for(Fixture(args.output)))
    print(f"Local Quest fixture listening on 127.0.0.1:{args.port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
