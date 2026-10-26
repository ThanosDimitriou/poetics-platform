#!/usr/bin/env bash
set -euo pipefail

# ============================================================
# Poetics Platform — Local Dev Startup
# ============================================================
# Starts the full local development stack:
#   1. Supabase (Docker containers)
#   2. Dashboard (Vite dev server)
#
# Prerequisites:
#   • Docker Desktop running
#   • Supabase CLI installed (brew install supabase/tap/supabase)
#   • Node.js + pnpm (the packageManager version from package.json);
#     pnpm is always invoked through the hermetic scripts/pnpm.mjs wrapper
#
# Usage:
#   ./scripts/dev-start.sh                    # Start everything
#   ./scripts/dev-start.sh --reset             # Reset DB + reseed before starting
#   ./scripts/dev-start.sh --simulator         # Also start the headset simulator (if apps/simulator exists)
#   ./scripts/dev-start.sh --reset --simulator # Both
# ============================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

# Hermetic Node toolchain: never rely on a globally installed pnpm shim.
pnpm() { node "${ROOT_DIR}/scripts/pnpm.mjs" "$@"; }

RESET_DB=false
START_SIMULATOR=false
for arg in "$@"; do
  case "$arg" in
    --reset) RESET_DB=true ;;
    --simulator) START_SIMULATOR=true ;;
    -h|--help)
      sed -n '4,22p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown option: $arg (use --reset, --simulator)"
      exit 1
      ;;
  esac
done

# ── Colors ───────────────────────────────────────────────────
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

echo -e "${CYAN}╔══════════════════════════════════════════╗${NC}"
echo -e "${CYAN}║   Poetics Platform — Local Dev Stack     ║${NC}"
echo -e "${CYAN}╚══════════════════════════════════════════╝${NC}"
echo ""

# ── 1. Check prerequisites ──────────────────────────────────
echo -e "${YELLOW}▸ Checking prerequisites...${NC}"

if ! command -v docker &>/dev/null; then
  echo "❌ Docker is not installed. Install Docker Desktop first."
  exit 1
fi

if ! docker info &>/dev/null 2>&1; then
  echo "❌ Docker is not running. Start Docker Desktop first."
  exit 1
fi

if ! command -v supabase &>/dev/null; then
  echo "❌ Supabase CLI not found. Run: brew install supabase/tap/supabase"
  exit 1
fi

if ! command -v node &>/dev/null; then
  echo "❌ Node.js not found. Install the Node version required by package.json."
  exit 1
fi

# Fails fast with a clear message if the Node/pnpm toolchain is not the supported one.
pnpm --check-runtime

echo -e "${GREEN}✓ Prerequisites OK${NC}"
echo ""

# ── 2. Start Supabase ───────────────────────────────────────
echo -e "${YELLOW}▸ Starting Supabase...${NC}"

supabase start

if $RESET_DB; then
  echo -e "${YELLOW}  (--reset flag: will reset DB and reseed)${NC}"
  supabase db reset
fi

echo ""
echo -e "${GREEN}✓ Supabase is running${NC}"
echo ""

# ── 3. Capture keys ─────────────────────────────────────────
echo -e "${YELLOW}▸ Capturing Supabase keys...${NC}"

# Temporarily disable pipefail/exit-on-error so grep mismatches don't abort the script
set +e
ANON_KEY=$(supabase status -o json 2>/dev/null | grep -i -o '"anon_key"[[:space:]]*:[[:space:]]*"[^"]*"' | cut -d'"' -f4)
SERVICE_ROLE_KEY=$(supabase status -o json 2>/dev/null | grep -i -o '"service_role_key"[[:space:]]*:[[:space:]]*"[^"]*"' | cut -d'"' -f4)
API_URL=$(supabase status -o json 2>/dev/null | grep -i -o '"api_url"[[:space:]]*:[[:space:]]*"[^"]*"' | cut -d'"' -f4)
set -e

if [[ -z "$ANON_KEY" ]]; then
  echo "⚠️  Could not auto-capture keys. Run 'supabase status' to get them."
  echo "   Then update:"
  echo "     • apps/dashboard/.env.local  (VITE_SUPABASE_PUBLISHABLE_KEY)"
  echo "     • apps/headset-android/app/build.gradle.kts  (local flavor SUPABASE_ANON_KEY)"
else
  echo -e "${GREEN}  API URL:          ${API_URL}${NC}"
  echo -e "${GREEN}  Anon Key:         ${ANON_KEY:0:20}...${NC}"
  echo -e "${GREEN}  Service Role Key: ${SERVICE_ROLE_KEY:0:20}...${NC}"

  # Update dashboard .env.local
  if [[ -f "apps/dashboard/.env.local" ]]; then
    sed -i '' "s|CHANGE_ME_LOCAL_ANON_KEY|${ANON_KEY}|g" apps/dashboard/.env.local
    echo -e "${GREEN}  ✓ Updated apps/dashboard/.env.local${NC}"
  fi

  # Show what to put in build.gradle.kts for the local flavor
  echo ""
  echo -e "${CYAN}  ┌─ For headset local flavor (build.gradle.kts) ──────┐${NC}"
  echo -e "${CYAN}  │ SUPABASE_ANON_KEY = \"${ANON_KEY}\"${NC}"
  echo -e "${CYAN}  └────────────────────────────────────────────────────┘${NC}"
fi

echo ""

# ── 4. Detect LAN IP ────────────────────────────────────────
echo -e "${YELLOW}▸ Detecting LAN IP for Quest headset...${NC}"
LAN_IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo "unknown")
echo -e "${GREEN}  LAN IP: ${LAN_IP}${NC}"
echo ""

if [[ "$LAN_IP" != "unknown" ]]; then
  echo -e "${CYAN}  For headset local flavor, set SUPABASE_URL to:${NC}"
  echo -e "${CYAN}    http://${LAN_IP}:54321${NC}"
else
  echo -e "${YELLOW}  ⚠️  Could not detect LAN IP. Check your network settings.${NC}"
fi

echo ""

# ── 5. Install dependencies ─────────────────────────────────
echo -e "${YELLOW}▸ Installing dependencies...${NC}"
pnpm install --frozen-lockfile 2>/dev/null || pnpm install
echo -e "${GREEN}✓ Dependencies installed${NC}"
echo ""

# ── 6. Start simulator (if requested) ───────────────────────
SIMULATOR_PID=""
if $START_SIMULATOR; then
  if [[ -d "apps/simulator" ]]; then
    echo -e "${YELLOW}▸ Starting headset simulator on port 5174...${NC}"
    (cd apps/simulator && pnpm dev) &
    SIMULATOR_PID=$!
    echo -e "${GREEN}  Simulator: http://127.0.0.1:5174${NC}"
    echo ""
    trap 'if [[ -n "$SIMULATOR_PID" ]]; then kill "$SIMULATOR_PID" 2>/dev/null || true; fi' EXIT
  else
    echo -e "${YELLOW}  ⚠️  --simulator requested but apps/simulator is not present in this checkout; skipping.${NC}"
    echo ""
    START_SIMULATOR=false
  fi
fi

# ── 7. Start dashboard ──────────────────────────────────────
echo -e "${YELLOW}▸ Starting dashboard...${NC}"
echo -e "${GREEN}  Dashboard will be available at: http://127.0.0.1:8080${NC}"
if $START_SIMULATOR; then
  echo -e "${GREEN}  Simulator will be available at: http://127.0.0.1:5174${NC}"
fi
echo -e "${GREEN}  Login: dev@poetics.local / localdev123${NC}"
echo ""
echo -e "${CYAN}  Press Ctrl+C to stop.${NC}"
echo -e "${CYAN}  Run 'supabase stop' separately to stop Supabase.${NC}"
echo ""

pnpm dev:dashboard
