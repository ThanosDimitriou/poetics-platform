#!/usr/bin/env bash
# ==============================================================================
# Poetics Platform — Meta Quest Fleet ADB Management Utility
# Inspired by SeriousGames fleet operations
# ==============================================================================
set -euo pipefail

BOLD="\033[1m"
GREEN="\033[0;32m"
BLUE="\033[0;34m"
YELLOW="\033[1;33m"
RED="\033[0;31m"
RESET="\033[0m"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${REPO_ROOT}"

# Set Android SDK & Java paths if not already configured
if [ -d "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home" ]; then
    export JAVA_HOME="/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
fi
export ANDROID_HOME="${ANDROID_HOME:-$HOME/.cache/aste-toolchain/android-sdk}"
export PATH="${ANDROID_HOME}/platform-tools:$PATH"

CMD="${1:-status}"

get_devices() {
    adb devices | grep -w "device" | awk '{print $1}'
}

case "$CMD" in
    status)
        echo -e "\n${BOLD}${BLUE}=== Poetics Quest Fleet Status ===${RESET}"
        DEVICES=$(get_devices)
        if [ -z "$DEVICES" ]; then
            echo -e "${YELLOW}No authorized ADB devices detected.${RESET}"
            exit 0
        fi

        for d in $DEVICES; do
            MODEL=$(adb -s "$d" shell getprop ro.product.model 2>/dev/null || echo "Unknown")
            BATTERY=$(adb -s "$d" shell dumpsys battery | grep "level:" | awk '{print $2}' || echo "N/A")
            CHARGING=$(adb -s "$d" shell dumpsys battery | grep "status:" | awk '{print $2}' || echo "N/A")
            IS_CHARGING="No"
            [ "$CHARGING" = "2" ] && IS_CHARGING="Yes"
            
            # Check running Poetics packages
            RUNNING_APP="None"
            if adb -s "$d" shell pidof com.poetics.player.lobby &>/dev/null; then
                RUNNING_APP="Headset Companion (Lobby)"
            elif adb -s "$d" shell pidof com.poetics.kiosk &>/dev/null; then
                RUNNING_APP="Standalone Kiosk"
            fi

            # Volume level (STREAM_MUSIC index)
            VOL=$(adb -s "$d" shell media volume --stream 3 --get 2>/dev/null | grep -oE '[0-9]+' | tail -1 || echo "N/A")

            echo -e "Device: ${BOLD}${GREEN}$d${RESET} ($MODEL)"
            echo -e "  Battery:  ${BATTERY}% (Charging: $IS_CHARGING)"
            echo -e "  Volume:   Music Stream $VOL / 15"
            echo -e "  Active:   ${BOLD}$RUNNING_APP${RESET}"
            echo ""
        done
        ;;

    launch-companion)
        DEVICES=$(get_devices)
        for d in $DEVICES; do
            echo "Launching Headset Companion on $d..."
            adb -s "$d" shell am start -n com.poetics.player.lobby/com.poetics.player.MainActivity
        done
        ;;

    launch-kiosk)
        DEVICES=$(get_devices)
        for d in $DEVICES; do
            echo "Launching Standalone Kiosk on $d..."
            adb -s "$d" shell am start -n com.poetics.kiosk/com.poetics.kiosk.playback.KioskSpatialPlaybackActivity
        done
        ;;

    stay-awake)
        DEVICES=$(get_devices)
        for d in $DEVICES; do
            echo "Setting stay-awake settings on $d..."
            adb -s "$d" shell settings put system screen_off_timeout 1800000 # 30 min
            adb -s "$d" shell svc power stayon true
            echo -e "${GREEN}✔ Headset power timeout extended to 30 mins.${RESET}"
        done
        ;;

    logcat)
        TAG="${2:-Poetics}"
        echo "Streaming logcat filtered by '$TAG'..."
        adb logcat -v time | grep -iE "$TAG|Spatial|ExoPlayer|Realtime"
        ;;

    *)
        echo "Usage: ./scripts/quest_fleet.sh [status | launch-companion | launch-kiosk | stay-awake | logcat]"
        exit 1
        ;;
esac
