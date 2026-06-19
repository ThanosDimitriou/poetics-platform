# Local Development Stack: Supabase + Dashboard + VR Player

Run the full Poetics stack locally — Supabase in Docker on your Mac, the dashboard in a browser, and the Quest headset connecting over your LAN.

## User Review Required

> [!IMPORTANT]
> **Network topology**: Your Mac's LAN IP is `100.64.99.40` (this looks like a Tailscale/VPN IP, not a standard WiFi LAN). The Quest headset needs to reach this IP on ports `54321` (Supabase API) and `5173`/`8080` (dashboard). If the headset is on a different network, this won't work — you'd need a standard WiFi LAN IP that both devices share. **Please confirm the headset can reach `100.64.99.40`**, or tell me the correct LAN interface/IP.

> [!WARNING]
> **Auth limitation**: The local Supabase instance uses email/password auth — Google OAuth won't work locally without extra config. We'll create a local dev user with email/password for the dashboard login.

## Open Questions

> [!IMPORTANT]  
> 1. **LAN IP**: Is `100.64.99.40` reachable from the Quest headset? If not, what's the shared WiFi network IP? (Check `ifconfig en1` or similar)
> 2. **Do you want the headset APK to auto-detect local vs production?** I'm planning a Gradle `local` build flavor that bakes in `http://<your-ip>:54321`. The `debug` and `release` flavors will continue pointing at production.

## Proposed Changes

### 1. Install Missing Tools

#### Install Supabase CLI and pnpm
- `brew install supabase/tap/supabase` — required for `supabase start`
- `npm install -g pnpm@10` — required by the monorepo's `packageManager` field

No code changes — just runtime prerequisites.

---

### 2. Supabase Config — Bind to LAN

#### [MODIFY] [config.toml](file:///Users/iliaschrysovergis/GitHub/poetics-platform/supabase/config.toml)

Add `host` setting under `[api]` so the Supabase API Gateway binds to all interfaces (not just localhost), allowing the Quest headset to reach it via LAN IP:

```diff
 [api]
 enabled = true
 port = 54321
+# Bind to all interfaces so the Quest headset can connect over LAN
+host = "0.0.0.0"
```

Also update `[auth]` to accept requests from the dashboard running on LAN IP:

```diff
 [auth]
 enabled = true
-site_url = "http://127.0.0.1:5173"
-additional_redirect_urls = ["http://127.0.0.1:5173"]
+site_url = "http://127.0.0.1:5173"
+additional_redirect_urls = ["http://127.0.0.1:5173", "http://100.64.99.40:5173", "http://localhost:5173"]
```

---

### 3. Seed Data — Realistic Local Dev Data

#### [MODIFY] [seed.sql](file:///Users/iliaschrysovergis/GitHub/poetics-platform/supabase/seed.sql)

Expand the seed to include:
- A local dev user (email/password) in `auth.users` via Supabase's `auth.users` insert  
- A profile + organization membership (super_admin)
- An experience with a `video_file_name` that matches what's on the headset
- A pod device row with a fresh `pair_code` so you can pair the headset immediately

```sql
-- Dev user: dev@poetics.local / localdev123
-- Organization: Local Poetics Org (already exists)
-- Pod: Pod A (already exists)
-- Experience: Genesis (video_file_name = Genesis_360.mp4)
-- Pod device with pair code 123456
```

---

### 4. Dashboard — Local Env File

#### [NEW] [.env.local](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/dashboard/.env.local)

Point the dashboard at local Supabase (the anon key is printed by `supabase start`):

```env
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=<local-anon-key-from-supabase-start>
VITE_DEFAULT_ORGANIZATION_ID=22222222-2222-2222-2222-222222222222
```

This will be created after `supabase start` outputs the keys. The Vite dev server already binds to `::` (all interfaces) on port `8080`.

---

### 5. Android — `local` Build Flavor

#### [MODIFY] [Constants.kt](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/src/main/kotlin/com/poetics/player/Constants.kt)

Make Supabase URL and anon key read from `BuildConfig` instead of hardcoded strings:

```kotlin
const val SUPABASE_URL = BuildConfig.SUPABASE_URL
const val SUPABASE_ANON_KEY = BuildConfig.SUPABASE_ANON_KEY
```

#### [MODIFY] [build.gradle.kts](file:///Users/iliaschrysovergis/GitHub/poetics-platform/apps/headset-android/app/build.gradle.kts)

Add product flavors `local`, `staging`, `prod`:

```kotlin
flavorDimensions += "environment"
productFlavors {
    create("local") {
        dimension = "environment"
        applicationIdSuffix = ".local"
        buildConfigField("String", "SUPABASE_URL", "\"http://100.64.99.40:54321\"")
        buildConfigField("String", "SUPABASE_ANON_KEY", "\"<local-anon-key>\"")
    }
    create("prod") {
        dimension = "environment"
        buildConfigField("String", "SUPABASE_URL", "\"https://dwgifesmojknuwjgdxgc.supabase.co\"")
        buildConfigField("String", "SUPABASE_ANON_KEY", "\"<prod-anon-key>\"")
    }
}
```

This way:
- `./gradlew :app:assembleLocalDebug` → APK that talks to your local Supabase  
- `./gradlew :app:assembleProdDebug` → APK that talks to production (current behavior)
- `./gradlew :app:assembleProdRelease` → Production release APK

---

### 6. Root `.env` for Supabase Functions

#### [NEW] [.env](file:///Users/iliaschrysovergis/GitHub/poetics-platform/.env)

The Edge Functions need `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. When running locally, `supabase start` automatically injects these, but we'll document the expected values.

---

## Operational Steps (after changes are applied)

```bash
# 1. Install tools
brew install supabase/tap/supabase
npm install -g pnpm@10

# 2. Install monorepo dependencies
cd poetics-platform
pnpm install

# 3. Start Supabase (Docker must be running)
supabase start
# → Note the API URL, anon key, and service_role key from the output

# 4. Reset DB with migrations + seed
supabase db reset

# 5. Create the dashboard .env.local with the local keys
# (I'll automate this with a script)

# 6. Start the dashboard
pnpm dev:dashboard
# → Dashboard on http://127.0.0.1:8080

# 7. Build and install the local APK on the headset
cd apps/headset-android
./gradlew :app:assembleLocalDebug
adb install -r app/build/outputs/apk/local/debug/app-local-debug.apk

# 8. On the headset: enter pair code 123456 (from seed data)
```

## Verification Plan

### Automated Tests
- `./gradlew :app:testLocalDebugUnitTest` — unit tests with local flavor
- `pnpm --filter @poetics/dashboard build` — dashboard still builds

### Manual Verification
1. `supabase start` completes and shows the API URL + keys
2. Dashboard loads at `http://127.0.0.1:8080`, login with `dev@poetics.local` / `localdev123`
3. Dashboard shows "Local Poetics Org" with "Pod A" 
4. Install `localDebug` APK on headset
5. Headset pairs with code `123456`
6. Heartbeat shows the headset as online in the dashboard
7. Launch an experience from the dashboard → headset receives and plays it
