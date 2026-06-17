# Headset Source Sync — Walkthrough

Synced all changes from `poetics-vr-player` (source of truth) into `poetics-platform/apps/headset-android`, preserving the monorepo's Supabase project credentials.

## Changes Synced (22 files)

### Architecture: App-Scoped Singletons via `PoeticsApp`

The biggest architectural change moves dependency ownership **from `MainViewModel` to `PoeticsApp`** (the Application class). This solves a critical reliability problem: when Android recreates the ViewModel (e.g., config change), the old approach would create duplicate managers and orphan the ones used by `HeartbeatService`.

| File | Change |
|------|--------|
| [PoeticsApp.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/PoeticsApp.kt) | Now hosts lazy singletons for `SecureStorage`, `ApiService`, `PlaybackManager`, `CommandExecutor`, `RealtimeManager`, and `BatteryInfoProvider` |
| [MainViewModel.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/ui/MainViewModel.kt) | Reads from `PoeticsApp` singletons instead of creating its own instances; `onCleared()` no longer destroys app-scoped managers |
| [HeartbeatService.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/service/HeartbeatService.kt) | Reads singletons from `PoeticsApp` instead of nullable static vars; uses app's `BatteryInfoProvider`; uses the service's own coroutine scope for screen-on events |
| [MainActivity.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/ui/MainActivity.kt) | Reads `isLaunchingImmersive` from app singleton instead of fragile `ViewModelProvider` access; removes per-recomposition wiring and `pair_code` intent handling |

---

### Reliability: Realtime Session Persistence

A critical fix — when Supabase refreshes the realtime access token, the new token was previously lost on app restart, causing `Unauthorized` errors until re-pair.

| File | Change |
|------|--------|
| [Interfaces.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/realtime/Interfaces.kt) | New `RealtimeSessionStore` interface for persisting refreshed tokens |
| [SecureStorage.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/data/SecureStorage.kt) | Now implements `RealtimeSessionStore` |
| [RealtimeChannelProvider.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/realtime/RealtimeChannelProvider.kt) | `importSession()` returns `RealtimeSessionSnapshot` (with refreshed tokens) instead of just the access token string; removes stale `presenceScope.cancel()` |
| [RealtimeManager.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/realtime/RealtimeManager.kt) | Persists refreshed tokens after `importSession()`; `disconnect()` now uses `NonCancellable` + `withContext` for safe cleanup; `cleanupFailedConnection()` deduplicates via `disconnect()`; `onScreenOff/destroy` use proper blocking coroutine dispatch |

---

### Robustness: Command Execution & Playback

| File | Change |
|------|--------|
| [CommandExecutor.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/command/CommandExecutor.kt) | Idempotency set uses explicit `synchronized` lock with `recordExecutedId()`/`wasAlreadyExecuted()` for thread-safe compound operations; `ackCommand()` wrapped in `NonCancellable` so acks survive coroutine cancellation; proper `CancellationException` re-throw |
| [PlaybackManager.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/playback/PlaybackManager.kt) | Uses `PendingIntent.send()` instead of `startActivity()` for launching `ImmersivePlaybackActivity` from a foreground service — required by Android's BAL restrictions; skips wake when user pressed power button (prevents kiosk from fighting user sleep) |
| [VrPlaybackBridge.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/playback/VrPlaybackBridge.kt) | Atomic write-to-temp-then-rename for the bridge file — prevents the main process from reading a truncated file during concurrent writes |

---

### Quest-Specific Fixes

| File | Change |
|------|--------|
| [HeartbeatService.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/service/HeartbeatService.kt) | `isDeviceInteractive()` now also checks if a VR process (`:lobby` or `:vr`) is running, since Quest's `PowerManager.isInteractive` is always false during VR sessions; heartbeat during sleep now continues (sends heartbeat to get kiosk config) instead of skipping entirely |
| [LobbyActivity.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/ui/LobbyActivity.kt) | Wraps `super.onCreate()` in try-catch for Meta Spatial SDK crashes (dual VR activity, native null pointer) — finishes gracefully instead of crash-looping |

---

### Memory & Safety

| File | Change |
|------|--------|
| [BundledVideoInstaller.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/BundledVideoInstaller.kt) | Streams asset for size check and copy instead of loading entire video into memory — prevents OOM on large 360° files during `Application.onCreate()` |
| [SupabaseProvider.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/network/SupabaseProvider.kt) | Explicit CIO engine import |

---

### UI Improvements

| File | Change |
|------|--------|
| [AdminPanel.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/ui/screens/AdminPanel.kt) | New "Offline Kiosk" section (placeholder UI for future local kiosk setup without dashboard connectivity) |
| [IdleScreen.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/ui/screens/IdleScreen.kt) | Visible "Admin" button on idle screen (previously only accessible via hidden long-press) |
| [strings.xml](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/res/values/strings.xml) | New string resources for offline kiosk UI |

---

### Build & Config

| File | Change |
|------|--------|
| [build.gradle.kts](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/build.gradle.kts) | Added comment explaining why compileSdk=36 |
| [proguard-rules.pro](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/proguard-rules.pro) | Added Meta Spatial SDK keep rules (JNI) and OkHttp optional platform class suppressions |

---

### Integration Tests

| File | Change |
|------|--------|
| [build.gradle.kts](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/integration-tests/build.gradle.kts) | 60-second per-test timeout to prevent hanging suites |
| [BaseIntegrationTest.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/integration-tests/src/test/kotlin/com/poetics/player/integration/BaseIntegrationTest.kt) | Auto-refresh expired tokens before re-pairing; proper test scope lifecycle |
| [DeviceClient.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/integration-tests/src/test/kotlin/com/poetics/player/integration/DeviceClient.kt) | New `isSessionExpired()` and `refreshSession()` methods |
| [CommandBroadcastTest.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/integration-tests/src/test/kotlin/com/poetics/player/integration/CommandBroadcastTest.kt) | Proper command filtering assertion with drain-and-check pattern |

---

### Test Updates (unit)

| File | Change |
|------|--------|
| [TestFakes.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/test/kotlin/com/poetics/player/realtime/TestFakes.kt) | `FakeSecureStorage` implements `RealtimeSessionStore`; `FakeChannelProvider` returns `RealtimeSessionSnapshot` |
| [RealtimeManagerTest.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/test/kotlin/com/poetics/player/realtime/RealtimeManagerTest.kt) | New test verifying refreshed session persistence; existing tests verify stored tokens |
| [MainViewModelLogicTest.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/test/kotlin/com/poetics/player/ui/MainViewModelLogicTest.kt) | `coVerify` instead of `verify` for suspend `disconnect()` |

## Intentionally Preserved Differences

Only **2 files** differ between the repos — both contain Supabase credentials pointing to the correct project:

| File | Source repo | Monorepo |
|------|------------|----------|
| `Constants.kt` | `bvkjeemjklwufwiiobcq` | `dwgifesmojknuwjgdxgc` ✓ |
| `IntegrationConfig.kt` | `bvkjeemjklwufwiiobcq` | `dwgifesmojknuwjgdxgc` ✓ |

## Verification

- ✅ `./gradlew :app:testDebugUnitTest` — **BUILD SUCCESSFUL** (all tests pass)
- ✅ `./gradlew :app:assembleDebug` — **BUILD SUCCESSFUL** (APK built)
- ⚠️ 1 deprecation warning: `Build.SERIAL` usage in `AdminPanel.kt:345` (pre-existing, from source repo)
