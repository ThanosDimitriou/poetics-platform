#!/usr/bin/env bash
# ==============================================================================
# Poetics Platform — Automated Quality Gate
# Usage: ./scripts/quality_gate.sh [--android] [--allow-skip]
# ==============================================================================
set -euo pipefail

# Respect the caller's selected Node runtime; do not prepend user-level wrappers.
if [ -d "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home" ]; then
    export JAVA_HOME="/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
fi

# ANSI color codes
BOLD="\033[1m"
GREEN="\033[0;32m"
BLUE="\033[0;34m"
YELLOW="\033[1;33m"
RED="\033[0;31m"
RESET="\033[0m"

RUN_ANDROID=0
ALLOW_SKIP=0
for arg in "$@"; do
    case "$arg" in
        --android|--all) RUN_ANDROID=1 ;;
        --allow-skip) ALLOW_SKIP=1 ;;
    esac
done

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${REPO_ROOT}"

node scripts/pnpm.mjs --check-runtime
pnpm() { node "${REPO_ROOT}/scripts/pnpm.mjs" "$@"; }

echo -e "\n${BOLD}${BLUE}==============================================================================${RESET}"
echo -e "${BOLD}${BLUE}       Poetics Platform — Production Pre-Commit & Verification Quality Gate    ${RESET}"
echo -e "${BOLD}${BLUE}==============================================================================${RESET}\n"

FAILURES=0

# ------------------------------------------------------------------------------
# Gate 1: Check for Leftover Merge Conflict Markers
# ------------------------------------------------------------------------------
echo -e "${BOLD}[Gate 1/5] Checking for leftover merge conflict markers...${RESET}"
if ./scripts/check_conflict_markers.sh; then
    echo -e "${GREEN}✔ PASSED: No conflict markers found.${RESET}\n"
else
    echo -e "${RED}❌ FAILED: Merge conflict markers found in codebase!${RESET}\n"
    FAILURES=$((FAILURES + 1))
fi

# ------------------------------------------------------------------------------
# Gate 2: Code Hygiene & Linting
# ------------------------------------------------------------------------------
echo -e "${BOLD}[Gate 2/5] Running ESLint across workspace...${RESET}"
if pnpm lint; then
    echo -e "${GREEN}✔ PASSED: Linting clean.${RESET}\n"
else
    echo -e "${RED}❌ FAILED: ESLint reported issues!${RESET}\n"
    FAILURES=$((FAILURES + 1))
fi

# ------------------------------------------------------------------------------
# Gate 3: TypeScript Typecheck Integrity
# ------------------------------------------------------------------------------
echo -e "${BOLD}[Gate 3/5] Verifying TypeScript type integrity...${RESET}"
if pnpm typecheck; then
    echo -e "${GREEN}✔ PASSED: TypeScript typecheck clean.${RESET}\n"
else
    echo -e "${RED}❌ FAILED: TypeScript compilation errors found!${RESET}\n"
    FAILURES=$((FAILURES + 1))
fi

# ------------------------------------------------------------------------------
# Gate 4: Hermetic Unit & Contract Test Suites
# ------------------------------------------------------------------------------
echo -e "${BOLD}[Gate 4/5] Executing hermetic offline test suites (Dashboard + Contracts)...${RESET}"
if pnpm test; then
    echo -e "${GREEN}✔ PASSED: All unit and contract tests passed.${RESET}\n"
else
    echo -e "${RED}❌ FAILED: One or more unit/contract tests failed!${RESET}\n"
    FAILURES=$((FAILURES + 1))
fi

# ------------------------------------------------------------------------------
# Gate 5: Production Vite Bundle Build
# ------------------------------------------------------------------------------
echo -e "${BOLD}[Gate 5/5] Compiling production Vite bundle (@poetics/dashboard)...${RESET}"
if pnpm build:dashboard; then
    echo -e "${GREEN}✔ PASSED: Production dashboard bundle built successfully.${RESET}\n"
else
    echo -e "${RED}❌ FAILED: Dashboard production build failed!${RESET}\n"
    FAILURES=$((FAILURES + 1))
fi

# ------------------------------------------------------------------------------
# Gate 6 (Optional): Android Gradle Unit Tests (Kiosk + Headset Companion)
# ------------------------------------------------------------------------------
if [ ${RUN_ANDROID} -eq 1 ]; then
    echo -e "${BOLD}[Gate 6/6] Running Android unit tests (Kiosk & Headset Companion)...${RESET}"
    ANDROID_ERR=0
    if [ -d "apps/kiosk" ]; then
        echo "  -> Running Kiosk unit tests..."
        if ! (cd apps/kiosk && ./gradlew testDebugUnitTest -q); then
            ANDROID_ERR=1
        fi
    fi
    if [ -d "apps/headset-android" ]; then
        echo "  -> Running Headset Companion unit tests..."
        if ! (cd apps/headset-android && ./gradlew testDebugUnitTest -q); then
            ANDROID_ERR=1
        fi
    fi

    if [ ${ANDROID_ERR} -eq 0 ]; then
        echo -e "${GREEN}✔ PASSED: Android unit tests passed.${RESET}\n"
    else
        echo -e "${RED}❌ FAILED: Android unit tests failed!${RESET}\n"
        FAILURES=$((FAILURES + 1))
    fi
fi

# ------------------------------------------------------------------------------
# Summary
# ------------------------------------------------------------------------------
echo -e "${BOLD}${BLUE}==============================================================================${RESET}"
if [ ${FAILURES} -eq 0 ]; then
    echo -e "${BOLD}${GREEN}  QUALITY GATE PASSED: All stages succeeded (100% Green).${RESET}"
    echo -e "${BOLD}${BLUE}==============================================================================${RESET}\n"
    exit 0
else
    echo -e "${BOLD}${RED}  QUALITY GATE FAILED: ${FAILURES} stage(s) failed.${RESET}"
    echo -e "${BOLD}${BLUE}==============================================================================${RESET}\n"
    if [ ${ALLOW_SKIP} -eq 1 ]; then
        echo -e "${YELLOW}Warning: Exiting with 0 because --allow-skip was specified.${RESET}"
        exit 0
    fi
    exit 1
fi
