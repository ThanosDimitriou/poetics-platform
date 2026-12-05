# Quest 3S System Settings — Golden Configuration

**Device:** Quest 3S (serial `340YC10GB506KL`, Android 14, build `UP1A.231005.007.A1`)
**Date:** 2026-06-21
**Use:** Reference for provisioning other devices identically.

---

## Quick Apply

```bash
cd docs/scripts
chmod +x provision-quest.sh
adb devices                          # confirm target device
./provision-quest.sh                 # apply all settings below
```

---

## 1. Developer Options

| Setting | Key | Value | Notes |
|---------|-----|-------|-------|
| ADB debugging | `global adb_enabled` | `1` | |
| ADB over WiFi | `global adb_wifi_enabled` | `0` | USB only |
| Install via ADB | `secure install_non_market_apps` | `1` | Sideloading allowed |
| Unknown sources default | `secure unknown_sources_default_reversed` | `1` | Global toggle |
| Mock location | `secure mock_location` | `0` | Off |
| Show ANR background | `secure anr_show_background` | `1` | |
| Logcat: app ANR | `global logcat_for_data_app_anr` | `0` | |
| Logcat: app crash | `global logcat_for_data_app_crash` | `0` | |
| Stay awake (plugged) | `global stay_on_while_plugged_in` | `0` | |
| Block untrusted touches | `global block_untrusted_touches` | `0` | |

ADB is enabled but NOT over WiFi. Sideloading is allowed globally.

---

## 2. Lock Screen & Wake

| Setting | Key | Value | Notes |
|---------|-----|-------|-------|
| Lock screen disabled | `secure lockscreen.disabled` | `1` | No PIN/pattern |
| Sleep timeout (secure) | `secure sleep_timeout` | `-1` | Never sleep |
| Screen off timeout (system) | `system screen_off_timeout` | `86400000` | 24 hours |
| Screen bright (system) | `system screen_brightness` | `204` | |
| Screen bright VR | `system screen_brightness_for_vr` | `86` | |
| Brightness mode | `system screen_brightness_mode` | `0` | Manual |
| Stay on plugged in | `global stay_on_while_plugged_in` | `0` | |
| Double-tap to wake | `secure double_tap_to_wake` | `1` | Enabled |
| Wake gesture | `secure wake_gesture_enabled` | `1` | |
| Lock after timeout | `global lock_screen_lock_after_timeout` | `0` | |
| Lockscreen sounds | `system lockscreen_sounds_enabled` | `0` | Off |

Screen locks are completely disabled. The display stays on for 24h (effectively never).

---

## 3. Notifications

| Setting | Key | Value | Notes |
|---------|-----|-------|-------|
| Heads-up enabled | `global heads_up_notifications_enabled` | `1` | |
| Notif badging | `secure notification_badging` | `1` | Dots on icons |
| Notif bubbles | `secure notification_bubbles` | `1` | |
| Lock screen notifs | `secure lock_screen_show_notifications` | `1` | All content |
| Private notifs lock | `secure lock_screen_allow_private_notifications` | `1` | |
| Only unseen notifs | `secure lock_screen_show_only_unseen_notifications` | `0` | |
| Swipe for notifs | `secure swipe_bottom_to_notification_enabled` | `0` | |
| Status bar vibrate | `secure status_bar_show_vibrate_icon` | `0` | |
| Notif light pulse | `system notification_light_pulse` | `1` | |
| WiFi notif available | `global wifi_networks_available_notification_on` | `1` | |

Heads-up notifications are on. Lock screen shows all notification content.

---

## 4. Sound & Volume

| Setting | Key | Value | Notes |
|---------|-----|-------|-------|
| Ringer mode | `global mode_ringer` | `2` | All sounds |
| Ringer streams affected | `system mode_ringer_streams_affected` | `128` | |
| Mute streams affected | `system mute_streams_affected` | `111` | |
| **Volume:** Music speaker | `system volume_music_speaker` | `15` | Max |
| Music headphone | `system volume_music_headphone` | `7` | |
| Music BT A2DP | `system volume_music_bt_a2dp_hp` | `5` | |
| Music USB device | `system volume_music_usb_device` | `15` | Max |
| Music USB headset | `system volume_music_usb_headset` | `5` | |
| Notification | `system volume_notification` | `5` | |
| Ring | `system volume_ring` | `5` | |
| System | `system volume_system` | `7` | |
| Alarm | `system volume_alarm` | `6` | |
| Voice | `system volume_voice` | `4` | |
| BT SCO | `system volume_bluetooth_sco` | `7` | |
| Music bus | `system volume_music_bus` | `11` | |
| Charging sounds | `secure charging_sounds_enabled` | `1` | On |
| Charging vibration | `secure charging_vibration_enabled` | `1` | On |
| Dock sounds | `global dock_sounds_enabled` | `0` | Off |
| Power sounds | `global power_sounds_enabled` | `0` | Off |
| Sound effects | `system sound_effects_enabled` | `1` | On |
| Haptic feedback | `system haptic_feedback_enabled` | `1` | On |
| Vibrate on ring | `system vibrate_when_ringing` | `0` | Off |
| Audio safe volume | `global audio_safe_volume_state` | `1` | Enabled |
| Multi-stream volume | `secure multi_stream_volume` | `0` | Off |
| Ramping ringer | `global apply_ramping_ringer` | `0` | Off |

Music speaker is maxed (15). Headphone and Bluetooth volumes are moderate. Haptics on.

---

## 5. Display & UI

| Setting | Key | Value | Notes |
|---------|-----|-------|-------|
| Night mode | `secure ui_night_mode` | `1` | Dark theme on |
| Night mode custom | `secure ui_night_mode_custom_type` | `-1` | Always dark |
| Dark custom start | `secure dark_theme_custom_start_time` | `79200000000` | 10 PM |
| Dark custom end | `secure dark_theme_custom_end_time` | `21600000000` | 6 AM |
| Transition anim scale | `global transition_animation_scale` | `1.0` | Normal |
| Window anim scale | `global window_animation_scale` | `1.0` | Normal |
| Font scale | `system font_scale` | `1.0` | Default |
| Dim screen | `system dim_screen` | `1` | On |
| Screen rotation | `system user_rotation` | `0` | Portrait |
| Accel rotation | `system accelerometer_rotation` | `1` | Enabled |
| Long press timeout | `secure long_press_timeout` | `400` ms | |
| Multi press timeout | `secure multi_press_timeout` | `300` ms | |
| Theater mode | `global theater_mode_on` | `0` | Off |
| Low power mode | `global low_power` | `0` | Off |

Dark theme always on. Animation scales at default (1.0).

---

## 6. Connectivity

| Setting | Key | Value | Notes |
|---------|-----|-------|-------|
| WiFi on | `global wifi_on` | `1` | |
| WiFi scan always | `global wifi_scan_always_enabled` | `0` | |
| WiFi sleep policy | `global wifi_sleep_policy` | `1` | Never sleep |
| WiFi wakeup | `global wifi_wakeup_enabled` | `1` | |
| WiFi display | `global wifi_display_on` | `0` | |
| Bluetooth on | `global bluetooth_on` | `1` | |
| BT disabled profiles | `global bluetooth_disabled_profiles` | `0` | All enabled |
| Airplane mode | `global airplane_mode_on` | `0` | |
| Airplane radios | `global airplane_mode_radios` | cell,bluetooth,uwb,wifi,wimax | |
| Airplane toggle radios | `global airplane_mode_toggleable_radios` | bluetooth,wifi | |
| Mobile data | `global mobile_data` | `1` | |
| Mobile data always | `global mobile_data_always_on` | `1` | |
| Data roaming | `global data_roaming` | `0` | |
| Preferred network | `global preferred_network_mode` | `0` | WCDMA preferred |
| Network recommend | `global network_recommendations_enabled` | `0` | |
| Default restrict bg | `global default_restrict_background_data` | `0` | |
| Auto time | `global auto_time` | `1` | Network time |
| Auto timezone | `global auto_time_zone` | `1` | Network TZ |
| Assisted GPS | `global assisted_gps_enabled` | `1` | |
| Location mode | `secure location_mode` | `3` | High accuracy |
| USB mass storage | `global usb_mass_storage_enabled` | `1` | |

WiFi and Bluetooth both on. Airplane mode off. High accuracy location.

---

## 7. HorizonOS / VR-Specific

| Setting | Key | Value | Notes |
|---------|-----|-------|-------|
| Snap turn angle | `secure horizonos:world_movement_snap_turn_angle` | `1` | 15° increments |
| Snap turn style | `secure horizonos:world_movement_snap_turn_style` | `0` | Default |
| Turn type | `secure horizonos:world_movement_turn_type` | `0` | Snap |
| Movement direction | `secure horizonos:world_movement_movement_direction` | `0` | Head |
| Accel style | `secure horizonos:world_movement_acceleration_style` | `1` | |
| Narrow vision comfort | `secure horizonos:world_movement_narrow_vision_for_comfort` | `1` | On |
| Narrow move | `secure horizonos:world_movement_narrow_vision_while_moving_enabled` | `1` | |
| Narrow turn | `secure horizonos:world_movement_narrow_vision_while_turning_enabled` | `1` | |
| Narrow accel | `secure horizonos:world_movement_narrow_vision_while_accelerating_enabled` | `1` | |
| Narrow appearance | `secure horizonos:world_movement_narrow_vision_appearance` | `0` | |
| Skip launch check controllers | `secure skip_launch_check_requires_controllers_enabled` | `false` | |
| Controller emulation | `secure controller_emulation_mode` | `0` | Off |
| Hand tracking (lobby perm) | `granted` | — | horizonos + oculus hand tracking |
| One-handed mode | `secure one_handed_mode_enabled` | `0` | Off |
| Auto-transition hand tracking | system | — | Enabled |
| Double-tap to wake | `secure double_tap_to_wake` | `1` | |
| Wake gesture | `secure wake_gesture_enabled` | `1` | |
| Zen mode | `global zen_mode` | `1` | Priority only (DND for intrusions) |

Snap turning at 15° increments. Comfort vignette fully enabled. Controllers not required at launch (hand tracking available). One-handed mode off.

---

## 8. Input & Keyboard

| Setting | Key | Value | Notes |
|---------|-----|-------|-------|
| Default IME | `secure default_input_method` | Oculus keyboard v2 | |
| Enabled IMEs | `secure enabled_input_methods` | Oculus keyboard v2 (only) | |
| Input subtype | `secure selected_input_method_subtype` | `-1` | |
| Show IME w/ hard kb | `secure show_ime_with_hard_keyboard` | `0` | |
| Spell checker | `secure selected_spell_checker` | — | None |
| Pointer speed | `system pointer_speed` | `0` | Default |
| Touch exploration | `secure touch_exploration_enabled` | `0` | |

---

## 9. Accessibility

| Setting | Key | Value | Notes |
|---------|-----|-------|-------|
| Accessibility on | `secure accessibility_enabled` | `0` | |
| Magnification | `secure accessibility_display_magnification_enabled` | `0` | |
| Captioning preset | `secure accessibility_captioning_preset` | `-1` | Off |
| Aware mode | `secure aware_enabled` | `0` | |
| Hearing aid | `system hearing_aid` | `0` | |
| TTY mode | `system tty_mode` | `0` | |
| Speak password | `secure speak_password` | `1` | |

---

## 10. Backup & Accounts

| Setting | Key | Value | Notes |
|---------|-----|-------|-------|
| Backup enabled | `secure backup_enabled` | `0` | |
| Backup auto-restore | `secure backup_auto_restore` | `1` | |
| Backup transport | `secure backup_transport` | Oculus transport | |
| Android ID | `secure android_id` | Per-device | **Do not clone** |
| User setup complete | `secure user_setup_complete` | `1` | |

---

## 11. Do Not Disturb / Zen

| Setting | Key | Value | Notes |
|---------|-----|-------|-------|
| Zen mode | `global zen_mode` | `1` | Priority interruptions |
| Zen duration | `global zen_duration` | `null` | Indefinite |
| Zen duration (secure) | `secure zen_duration` | `0` | |
| Zen settings updated | `secure zen_settings_updated` | `1` | |
| Zen config etag | `global zen_mode_config_etag` | (per device) | Skip in script |

---

## 12. Miscellaneous

| Setting | Key | Value | Notes |
|---------|-----|-------|-------|
| System locale | `system system_locales` | `en-US` | |
| Time format | `system time_12_24` | `null` | System default |
| Device name | `global device_name` | `Quest 3S` | |
| Device provisioned | `global device_provisioned` | `1` | |
| Dock audio media | `global dock_audio_media_enabled` | `1` | |
| HDMI CEC off | `global hdmi_control_auto_device_off_enabled` | `1` | |
| Netstats enabled | `global netstats_enabled` | `1` | |
| Safe boot disallowed | `global safe_boot_disallowed` | `1` | |
| Cached apps freezer | `global cached_apps_freezer` | `disabled` | |
| Multi-window non-resize | `global enable_non_resizable_multi_window` | `0` | |
| Hide error dialogs | `global hide_error_dialogs` | `0` | |
| Low power mode | `global low_power` | `0` | |
| CDMA broadcast SMS | `global cdma_cell_broadcast_sms` | `1` | |
| Emergency tone | `global emergency_tone` | `0` | |

---

## 13. Permissions (Poetics Apps)

Settings post-install — not covered by `settings put`, must use `pm grant` / `appops`:

| App | Permission | Command |
|-----|-----------|---------|
| `com.poetics.kiosk` | `MANAGE_EXTERNAL_STORAGE` | Not needed since 2026-12-05 (videos in `/sdcard/Android/media/com.poetics.kiosk/`). Only for the legacy `/sdcard/PoeticsVideos/` fallback: `appops set com.poetics.kiosk MANAGE_EXTERNAL_STORAGE allow` |
| `com.poetics.kiosk` | `LEGACY_STORAGE` bypass | `appops set com.poetics.kiosk LEGACY_STORAGE allow` |
| `com.poetics.player.lobby` | `MANAGE_EXTERNAL_STORAGE` | `appops set com.poetics.player.lobby MANAGE_EXTERNAL_STORAGE allow` |
| `com.poetics.player.lobby` | `LEGACY_STORAGE` bypass | `appops set com.poetics.player.lobby LEGACY_STORAGE allow` |
| `com.poetics.player.lobby` | `POST_NOTIFICATION` | `appops set com.poetics.player.lobby POST_NOTIFICATION ignore` |

> **Note:** `LEGACY_STORAGE` app-ops is a stopgap. A future Android update may remove it.

---

## Script

See `docs/scripts/provision-quest.sh` — applies all settings above via `adb shell settings put`.
