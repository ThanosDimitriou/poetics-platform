#!/bin/bash
# ──────────────────────────────────────────────────────────────
# provision-quest.sh — Apply golden Quest 3S system settings
#
# Source: docs/HMD_SETTINGS_SNAPSHOT.md
# Target device must be connected via adb (USB).
# Run: chmod +x provision-quest.sh && ./provision-quest.sh
# ──────────────────────────────────────────────────────────────
set -euo pipefail

ADB="${ADB:-adb}"
DRY_RUN="${DRY_RUN:-false}"

say() { echo "  [$(date +%H:%M:%S)] $*"; }
run() {
    if [ "$DRY_RUN" = "true" ]; then
        echo "  [DRY] $*"
    else
        $ADB shell "$@"
    fi
}

# ── Verify device ────────────────────────────────────────────
say "Verifying adb connection…"
DEVICE_COUNT=$($ADB devices | grep -v "List of" | grep -c "device" || true)
if [ "$DEVICE_COUNT" -eq 0 ]; then
    echo "ERROR: No device connected. Plug in via USB and ensure adb is authorized."
    exit 1
fi
DEVICE_MODEL=$($ADB shell getprop ro.product.model 2>/dev/null || echo "unknown")
DEVICE_SERIAL=$($ADB shell getprop ro.serialno 2>/dev/null || echo "unknown")
say "Device: $DEVICE_MODEL (serial=$DEVICE_SERIAL)"
say "Ready to provision. Press Enter to continue or Ctrl+C to abort…"
read -r

# ── Developer Options ────────────────────────────────────────
say "=== 1. Developer Options ==="
run settings put global adb_enabled 1
run settings put global adb_wifi_enabled 0
run settings put secure install_non_market_apps 1
run settings put secure unknown_sources_default_reversed 1
run settings put secure mock_location 0
run settings put secure anr_show_background 1
run settings put global logcat_for_data_app_anr 0
run settings put global logcat_for_data_app_crash 0
run settings put global stay_on_while_plugged_in 0
run settings put global block_untrusted_touches 0

# ── Lock Screen & Wake ───────────────────────────────────────
say "=== 2. Lock Screen & Wake ==="
run settings put secure lockscreen.disabled 1
run settings put secure sleep_timeout -1
run settings put system screen_off_timeout 86400000
run settings put system screen_brightness 204
run settings put system screen_brightness_for_vr 86
run settings put system screen_brightness_mode 0
run settings put global stay_on_while_plugged_in 0
run settings put secure double_tap_to_wake 1
run settings put secure wake_gesture_enabled 1
run settings put global lock_screen_lock_after_timeout 0
run settings put system lockscreen_sounds_enabled 0

# ── Notifications ────────────────────────────────────────────
say "=== 3. Notifications ==="
run settings put global heads_up_notifications_enabled 1
run settings put secure notification_badging 1
run settings put secure notification_bubbles 1
run settings put secure lock_screen_show_notifications 1
run settings put secure lock_screen_allow_private_notifications 1
run settings put secure lock_screen_show_only_unseen_notifications 0
run settings put secure swipe_bottom_to_notification_enabled 0
run settings put secure status_bar_show_vibrate_icon 0
run settings put system notification_light_pulse 1
run settings put global wifi_networks_available_notification_on 1

# ── Sound & Volume ───────────────────────────────────────────
say "=== 4. Sound & Volume ==="
run settings put global mode_ringer 2
run settings put system mode_ringer_streams_affected 128
run settings put system mute_streams_affected 111
# Volume levels
run settings put system volume_music_speaker 15
run settings put system volume_music_headphone 7
run settings put system volume_music_bt_a2dp_hp 5
run settings put system volume_music_usb_device 15
run settings put system volume_music_usb_headset 5
run settings put system volume_notification 5
run settings put system volume_ring 5
run settings put system volume_system 7
run settings put system volume_alarm 6
run settings put system volume_voice 4
run settings put system volume_bluetooth_sco 7
run settings put system volume_music_bus 11
# Sound toggles
run settings put secure charging_sounds_enabled 1
run settings put secure charging_vibration_enabled 1
run settings put global dock_sounds_enabled 0
run settings put global power_sounds_enabled 0
run settings put system sound_effects_enabled 1
run settings put system haptic_feedback_enabled 1
run settings put system vibrate_when_ringing 0
run settings put global audio_safe_volume_state 1
run settings put secure multi_stream_volume 0
run settings put global apply_ramping_ringer 0

# ── Display & UI ─────────────────────────────────────────────
say "=== 5. Display & UI ==="
run settings put secure ui_night_mode 1
run settings put secure ui_night_mode_custom_type -1
run settings put secure dark_theme_custom_start_time 79200000000
run settings put secure dark_theme_custom_end_time 21600000000
run settings put global transition_animation_scale 1.0
run settings put global window_animation_scale 1.0
run settings put system font_scale 1.0
run settings put system dim_screen 1
run settings put system user_rotation 0
run settings put system accelerometer_rotation 1
run settings put secure long_press_timeout 400
run settings put secure multi_press_timeout 300
run settings put global theater_mode_on 0
run settings put global low_power 0

# ── Connectivity ─────────────────────────────────────────────
say "=== 6. Connectivity ==="
run settings put global wifi_on 1
run settings put global wifi_scan_always_enabled 0
run settings put global wifi_sleep_policy 1
run settings put global wifi_wakeup_enabled 1
run settings put global wifi_display_on 0
run settings put global bluetooth_on 1
run settings put global bluetooth_disabled_profiles 0
run settings put global airplane_mode_on 0
# airplane_mode_radios and toggleable_radios are set by the system — skip
run settings put global mobile_data 1
run settings put global mobile_data_always_on 1
run settings put global data_roaming 0
run settings put global preferred_network_mode 0
run settings put global network_recommendations_enabled 0
run settings put global default_restrict_background_data 0
run settings put global auto_time 1
run settings put global auto_time_zone 1
run settings put global assisted_gps_enabled 1
run settings put secure location_mode 3
run settings put global usb_mass_storage_enabled 1

# ── HorizonOS / VR-Specific ──────────────────────────────────
say "=== 7. HorizonOS VR Settings ==="
run settings put secure horizonos:world_movement_snap_turn_angle 1
run settings put secure horizonos:world_movement_snap_turn_style 0
run settings put secure horizonos:world_movement_turn_type 0
run settings put secure horizonos:world_movement_movement_direction 0
run settings put secure horizonos:world_movement_acceleration_style 1
run settings put secure horizonos:world_movement_narrow_vision_for_comfort 1
run settings put secure horizonos:world_movement_narrow_vision_while_moving_enabled 1
run settings put secure horizonos:world_movement_narrow_vision_while_turning_enabled 1
run settings put secure horizonos:world_movement_narrow_vision_while_accelerating_enabled 1
run settings put secure horizonos:world_movement_narrow_vision_appearance 0
run settings put secure skip_launch_check_requires_controllers_enabled false
run settings put secure controller_emulation_mode 0
run settings put secure one_handed_mode_enabled 0
run settings put secure double_tap_to_wake 1
run settings put secure wake_gesture_enabled 1
run settings put global zen_mode 1

# ── Input & Keyboard ─────────────────────────────────────────
say "=== 8. Input & Keyboard ==="
# IME settings are best left at system defaults — Oculus handles these.
# Only set non-IME values:
run settings put secure show_ime_with_hard_keyboard 0
run settings put secure selected_spell_checker ''
run settings put system pointer_speed 0
run settings put secure touch_exploration_enabled 0

# ── Accessibility ────────────────────────────────────────────
say "=== 9. Accessibility ==="
run settings put secure accessibility_enabled 0
run settings put secure accessibility_display_magnification_enabled 0
run settings put secure accessibility_captioning_preset -1
run settings put secure aware_enabled 0
run settings put system hearing_aid 0
run settings put system tty_mode 0
run settings put secure speak_password 1

# ── Backup & Accounts ────────────────────────────────────────
say "=== 10. Backup & Accounts ==="
run settings put secure backup_enabled 0
run settings put secure backup_auto_restore 1
# backup_transport is an Oculus system property — skip
run settings put secure user_setup_complete 1

# ── DND / Zen ────────────────────────────────────────────────
say "=== 11. DND / Zen ==="
run settings put global zen_mode 1
# zen_duration=null (indefinite) — skip to avoid overriding user preference
run settings put secure zen_duration 0
run settings put secure zen_settings_updated 1
# zen_mode_config_etag is per-device — skip

# ── Miscellaneous ────────────────────────────────────────────
say "=== 12. Miscellaneous ==="
run settings put system system_locales en-US
# time_12_24=null (system default) — skip
run settings put global device_name "Quest 3S"
run settings put global device_provisioned 1
run settings put global dock_audio_media_enabled 1
run settings put global hdmi_control_auto_device_off_enabled 1
run settings put global netstats_enabled 1
run settings put global safe_boot_disallowed 1
run settings put global cached_apps_freezer disabled
run settings put global enable_non_resizable_multi_window 0
run settings put global hide_error_dialogs 0
run settings put global low_power 0
run settings put global cdma_cell_broadcast_sms 1
run settings put global emergency_tone 0

# ── Post-Install: Poetics App Permissions ────────────────────
say ""
say "=== 13. Poetics App Permissions (post-install) ==="
say "These require the APKs to already be installed."
say "Skipping any that fail gracefully (app may not be installed yet)."

for pkg in com.poetics.kiosk com.poetics.player.lobby; do
    if $ADB shell pm list packages | grep -q "$pkg"; then
        say "$pkg — granting storage bypass…"
        run appops set "$pkg" LEGACY_STORAGE allow 2>/dev/null || say "  ⚠ LEGACY_STORAGE for $pkg skipped (may already be set)"
        run appops set "$pkg" MANAGE_EXTERNAL_STORAGE allow 2>/dev/null || say "  ⚠ MANAGE_EXTERNAL_STORAGE for $pkg skipped"
    else
        say "$pkg — not installed, skipping permissions"
    fi
done

# com.poetics.player.lobby specific
if $ADB shell pm list packages | grep -q "com.poetics.player.lobby"; then
    run appops set com.poetics.player.lobby POST_NOTIFICATION ignore 2>/dev/null || true
fi

say ""
say "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
say "✅ Provisioning complete."
say "   Device: $DEVICE_MODEL ($DEVICE_SERIAL)"
say "   Reboot the headset for all settings to take full effect:"
say "     $ADB reboot"
say "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
