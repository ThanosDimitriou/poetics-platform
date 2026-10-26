"""Native PostgreSQL multi-connection race proof; ONLY a fresh local test DB.

POSTGRES_TEST_URL=postgresql://postgres:postgres@127.0.0.1:5432/poetics_test_booking \
  python3 supabase/tests/booking-races.py

With POSTGRES_TEST_URL unset, boots a throwaway local cluster (initdb/pg_ctl) in a
temp dir on a free loopback port and tears it down at exit.

Requires psql and an EMPTY disposable database whose name starts poetics_test_.
Never drops databases, never connects to a remote hostname, never loads
historical production import migrations. Every worker is a separate connection.
"""
import atexit
import concurrent.futures
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
from urllib.parse import urlparse

PG_BIN_DIRS = ["/opt/homebrew/opt/postgresql@16/bin"]


def pg_tool(name):
    found = shutil.which(name)
    if found:
        return found
    for directory in PG_BIN_DIRS:
        candidate = Path(directory) / name
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return str(candidate)
    return None


def free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def boot_temporary_cluster():
    tools = {name: pg_tool(name) for name in ("initdb", "pg_ctl", "createdb", "psql")}
    missing = [name for name, path in tools.items() if not path]
    if missing:
        raise SystemExit("Native SQL race proof unavailable: missing " + ", ".join(missing)
                         + " (set POSTGRES_TEST_URL or install PostgreSQL 16)")
    tmp = tempfile.mkdtemp(prefix="poetics_pg_race_")
    # Unix sockets are capped at ~104 bytes on macOS/BSD, so the socket directory
    # must live under short /tmp even when TMPDIR is a long per-user path.
    socket_dir = tempfile.mkdtemp(prefix="pg_sock_", dir="/tmp" if os.path.isdir("/tmp") else None)
    data = os.path.join(tmp, "data")
    port = free_port()

    def teardown():
        subprocess.run([tools["pg_ctl"], "-D", data, "-m", "fast", "stop"], capture_output=True, timeout=30)
        shutil.rmtree(tmp, ignore_errors=True)
        shutil.rmtree(socket_dir, ignore_errors=True)
    atexit.register(teardown)

    subprocess.run([tools["initdb"], "-D", data, "-U", "postgres", "-A", "trust", "--no-sync"],
                   check=True, capture_output=True, text=True, timeout=120)
    subprocess.run([tools["pg_ctl"], "-D", data, "-w", "-t", "60", "-l", os.path.join(tmp, "postgres.log"),
                    "-o", f"-p {port} -k {socket_dir} -h 127.0.0.1 -c fsync=off", "start"],
                   check=True, capture_output=True, text=True, timeout=90)
    for _ in range(60):
        ready = subprocess.run([tools["psql"], "-h", "127.0.0.1", "-p", str(port), "-U", "postgres", "-d", "postgres",
                                "-X", "-qAt", "-c", "select 1"], capture_output=True, text=True, timeout=10)
        if ready.returncode == 0:
            break
        time.sleep(0.5)
    else:
        raise SystemExit("Temporary Postgres cluster did not accept connections")
    subprocess.run([tools["createdb"], "-h", "127.0.0.1", "-p", str(port), "-U", "postgres", "poetics_test_booking"],
                   check=True, capture_output=True, text=True, timeout=60)
    print(f"Booted temporary Postgres cluster on 127.0.0.1:{port} in {tmp}")
    return f"postgresql://postgres@127.0.0.1:{port}/poetics_test_booking"


URL = os.environ.get("POSTGRES_TEST_URL", "")
if not URL:
    URL = boot_temporary_cluster()
parsed = urlparse(URL)
if parsed.scheme not in ("postgres", "postgresql") or parsed.hostname not in ("127.0.0.1", "localhost", "::1") or not parsed.path.startswith("/poetics_test_") or parsed.query:
    raise SystemExit("Refusing connection: set a loopback POSTGRES_TEST_URL with database poetics_test_* and no query parameters")
PSQL = pg_tool("psql")
if not PSQL:
    raise SystemExit("Native SQL race proof unavailable: psql is not installed")

ROOT = Path(__file__).resolve().parents[1] / "migrations"


def sql(statement, service=False, expect_ok=True):
    prefix = "set statement_timeout='15s'; set lock_timeout='10s';"
    if service:
        prefix += "begin; set local role service_role;"
        statement += ";commit;"
    result = subprocess.run([PSQL, URL, "-X", "-qAt", "-v", "ON_ERROR_STOP=1"],
                            input=prefix + statement, text=True, capture_output=True, timeout=25)
    if expect_ok and result.returncode:
        raise AssertionError(result.stderr)
    return result


def literal(value):
    return "'" + str(value).replace("'", "''") + "'"


def allocate(slot, key, email="race@example.test", paid=False):
    request = {"token": "paid" if paid else "free", "experience_id": EXP,
               "guest_name": "Race Guest", "guest_email": email,
               "timeslot": slot, "idempotency_key": key, "mode": "payment" if paid else "free"}
    return "select public.allocate_customer_booking(" + literal(json.dumps(request)) + "::jsonb)"


def race(statements):
    barrier = threading.Barrier(len(statements))

    def worker(statement):
        barrier.wait(timeout=10)
        return sql(statement, service=True, expect_ok=False)

    with concurrent.futures.ThreadPoolExecutor(max_workers=len(statements)) as pool:
        return list(pool.map(worker, statements))


if sql("select count(*) from information_schema.tables where table_schema='public'").stdout.strip() != "0":
    raise SystemExit("Refusing fixture bootstrap: public schema is not empty")
sql("""do $$ begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
end $$;""")
source = (ROOT / "000001_core_schema.sql").read_text() + (ROOT / "000008_dashboard_parity_tables.sql").read_text()
for table in ("organizations", "pods", "experiences", "timeslot_events", "event_experiences", "event_pods", "booking_tokens", "timeslot_reservations", "timeslot_assignments", "timeslot_blocked_slots", "customer_bookings"):
    match = re.search(r"create table if not exists public\." + table + r" \([\s\S]*?\n\);", source)
    assert match, table
    sql(match.group())
sql("alter table pods add column sort_order integer not null default 0;")
code_index = re.search(r"create unique index if not exists customer_bookings_booking_code_key[\s\S]*?;", source)
assert code_index, "Missing real booking-code unique index"
sql(code_index.group())
sql((ROOT / "000011_timeslot_labels_text.sql").read_text())
sql((ROOT / "20261013041627_atomic_booking_allocation.sql").read_text())
sql("grant usage on schema public to service_role; grant all on all tables in schema public to service_role;")
ORG = "10000000-0000-4000-8000-000000000001"
EVENT = "20000000-0000-4000-8000-000000000001"
PAID_EVENT = "20000000-0000-4000-8000-000000000002"
EXP = "30000000-0000-4000-8000-000000000001"
POD = "40000000-0000-4000-8000-000000000001"
sql(f"""insert into organizations(id,name) values('{ORG}','Race Org');
insert into pods(id,organization_id,name) values('{POD}','{ORG}','Only Pod');
insert into experiences(id,organization_id,name) values('{EXP}','{ORG}','Film');
insert into timeslot_events(id,organization_id,name,event_date,start_time,end_time,slot_duration_minutes,requires_prepayment,default_ticket_price)
  values('{EVENT}','{ORG}','Free',current_date + 1,'10:00','14:00',20,false,0),('{PAID_EVENT}','{ORG}','Paid',current_date + 1,'10:00','14:00',20,true,5);
insert into event_experiences(organization_id,event_id,experience_id) values('{ORG}','{EVENT}','{EXP}'),('{ORG}','{PAID_EVENT}','{EXP}');
insert into booking_tokens(organization_id,event_id,token) values('{ORG}','{EVENT}','free'),('{ORG}','{PAID_EVENT}','paid');
update timeslot_events set time_zone='UTC';
create function test_slow_booking() returns trigger language plpgsql as $$ begin perform pg_sleep(0.15); return new; end $$;
create trigger test_slow_booking before insert on customer_bookings for each row execute function test_slow_booking();""")

results = race([allocate("10:00-10:20", f"capacity-{i}", f"race{i}@example.test") for i in range(12)])
assert sum(r.returncode == 0 for r in results) == 1, [r.stderr for r in results]
assert all(r.returncode == 0 or "No available future slot" in r.stderr for r in results)
assert sql("select count(*) from timeslot_reservations").stdout.strip() == "1"
print("PASS: 12 independent allocators -> 1 winner, 11 capacity conflicts, no orphans")

results = race([allocate("10:20-10:40", "same-request") for _ in range(8)])
assert all(r.returncode == 0 for r in results), [r.stderr for r in results]
assert len({json.loads(r.stdout.strip())["booking"]["booking_id"] for r in results}) == 1
assert sql("select count(*) from customer_bookings").stdout.strip() == "2"
print("PASS: 8 independent retries -> one booking and one capacity allocation")

hold = json.loads(sql(allocate("10:00-10:20", "paid-race", paid=True), service=True).stdout.strip())
booking_id = hold["booking"]["booking_id"]
sql(f"select bind_booking_checkout('{booking_id}','cs_race_paid')", service=True)
results = race([f"select finalize_booking_payment('{booking_id}','cs_race_paid',500,'eur')" for _ in range(8)])
assert all(r.returncode == 0 for r in results), [r.stderr for r in results]
assert all(json.loads(r.stdout.strip())["status"] == "confirmed" for r in results)
assert sql("select count(*) from booking_payment_intents where state='paid'").stdout.strip() == "1"
print("PASS: webhook/verification concurrency -> one paid intent, stable booking")

direct = f"""with r as (insert into timeslot_reservations(organization_id,event_id,guest_name,film)
 values('{ORG}','{EVENT}','Direct operator','Film') returning id)
 insert into timeslot_assignments(organization_id,event_id,reservation_id,pod_id,timeslot)
 select '{ORG}','{EVENT}',id,'{POD}','10:40-11:00' from r"""
results = race([direct, allocate("10:40-11:00", "rpc-vs-dashboard")])
assert sum(r.returncode == 0 for r in results) == 1, [r.stderr for r in results]
assert sql("select count(*) from timeslot_assignments where timeslot='10:40-11:00'").stdout.strip() == "1"
print("PASS: direct dashboard insert versus RPC -> one winner")
print("Native multi-connection race suite passed; "
      + ("temporary cluster will be stopped and removed" if not os.environ.get("POSTGRES_TEST_URL")
         else "disposable fixture retained for inspection"))
