/**
 * LOCAL-ONLY opt-in integration test for the device Realtime connection.
 *
 * This connects to a local Supabase `pods:{organization_id}` channel (the same
 * private channel headsets and dashboards share, see docs/headset-realtime-spec.md)
 * and verifies the full round-trip:
 *
 *   1. A "device" client joins the channel and `track()`s presence.
 *   2. A "dashboard" client receives that presence join.
 *   3. The "device" broadcasts a `telemetry` event.
 *   4. The "dashboard" receives the telemetry payload.
 *
 * Because the channel is PRIVATE, both clients must hold a valid Supabase session
 * authorized for the org (operator membership OR a device machine identity). This
 * test therefore needs a seeded local operator. Set explicit process env vars:
 *
 *   TEST_REALTIME_LOCAL=1
 *   TEST_REALTIME_URL=http://127.0.0.1:54321
 *   TEST_REALTIME_ANON_KEY=<local-anon-key>
 *   TEST_REALTIME_EMAIL=operator@example.test
 *   TEST_REALTIME_PASSWORD=<local-password>
 *   # optional — otherwise resolved from the signed-in user's first membership
 *   TEST_REALTIME_ORG_ID=00000000-0000-0000-0000-000000000001
 *
 * Without TEST_REALTIME_LOCAL=1 the suite is skipped, even with credentials.
 * Cloud URLs are rejected before creating any client. App URLs and .env files
 * are never used. After exporting the local variables above, run:
 *
 *   pnpm --filter @poetics/dashboard test src/test/realtime-devices.integration.test.ts
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { localRealtimeConfig } from './helpers/local-realtime-config';

const config = localRealtimeConfig(process.env);
const describeLive = config ? describe : describe.skip;

function makeClient(): SupabaseClient {
  if (!config) throw new Error('Local realtime probe is not enabled');
  return createClient(config.url, config.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Resolve a value within `ms`, otherwise reject with a helpful label. */
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timeout: ${label} (${ms}ms)`)), ms)),
  ]);
}

describeLive("local-only device realtime channel (TEST_REALTIME_LOCAL=1)", () => {
  let dashboard: SupabaseClient;
  let device: SupabaseClient;
  let orgId: string;
  const deviceId = `test-device-${Math.random().toString(16).slice(2, 10)}`;

  beforeAll(async () => {
    dashboard = makeClient();
    device = makeClient();

    // Sign both clients in with the same operator session (authorizes the org topic).
    const { data: signIn, error: signErr } = await dashboard.auth.signInWithPassword({
      email: config!.email,
      password: config!.password,
    });
    if (signErr || !signIn.session) throw signErr ?? new Error("sign-in failed");
    await device.auth.setSession({
      access_token: signIn.session.access_token,
      refresh_token: signIn.session.refresh_token,
    });

    // Resolve org id: explicit env override, else the user's first membership,
    // else the org embedded in the JWT's app_metadata.
    orgId = config!.orgId || "";
    if (!orgId) {
      const { data: members } = await dashboard
        .from("organization_members")
        .select("organization_id")
        .limit(1);
      orgId = members?.[0]?.organization_id ?? "";
    }
    if (!orgId) {
      orgId = (signIn.session.user.app_metadata as { organization_id?: string })?.organization_id ?? "";
    }
    if (!orgId) throw new Error("could not resolve organization_id for the realtime topic");
  }, 30_000);

  afterAll(async () => {
    if (device) await device.removeAllChannels();
    if (dashboard) await dashboard.removeAllChannels();
    if (device) await device.auth.signOut();
    if (dashboard) await dashboard.auth.signOut();
  });

  it("delivers presence + telemetry from a device to the dashboard", async () => {
    const topic = `pods:${orgId}`;

    // ---- dashboard side: listen exactly like usePodLiveChannel does ----------
    const presenceJoin = new Promise<{ device_id: string }>((resolvePresence) => {
      const ch = dashboard.channel(topic, { config: { private: true, broadcast: { self: false } } });
      ch.on("presence", { event: "join" }, () => {
        const state = ch.presenceState<{ device_id: string }>();
        for (const key of Object.keys(state)) {
          const entry = state[key]?.[state[key].length - 1];
          if (entry?.device_id === deviceId) resolvePresence(entry);
        }
      });
    });

    const telemetryRecv = new Promise<Record<string, unknown>>((resolveTelemetry) => {
      // Reuse the dashboard channel created above by name.
      const ch = dashboard.channel(topic, { config: { private: true, broadcast: { self: false } } });
      ch.on("broadcast", { event: "telemetry" }, ({ payload }) => {
        if ((payload as { device_id?: string })?.device_id === deviceId) {
          resolveTelemetry(payload as Record<string, unknown>);
        }
      });
      ch.subscribe();
    });

    // ---- device side: join, track presence, broadcast telemetry --------------
    const deviceChannel = device.channel(topic, { config: { private: true } });
    await new Promise<void>((resolveSub, reject) => {
      deviceChannel.subscribe((status, err) => {
        if (status === "SUBSCRIBED") resolveSub();
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          reject(err ?? new Error(`device channel ${status}`));
        }
      });
    });

    await deviceChannel.track({
      device_id: deviceId,
      pod_id: null,
      playback_state: "idle",
      battery_percent: 88,
      updated_at: new Date().toISOString(),
    });

    const joined = await withTimeout(presenceJoin, 15_000, "presence join");
    expect(joined.device_id).toBe(deviceId);

    const telemetryPayload = {
      device_id: deviceId,
      playback_state: "playing",
      playback_position_seconds: 42,
      playback_duration_seconds: 600,
      current_experience_id: null,
      battery_percent: 88,
      is_charging: false,
      temperature_celsius: 31.5,
      heartbeat_at: new Date().toISOString(),
    };
    await deviceChannel.send({ type: "broadcast", event: "telemetry", payload: telemetryPayload });

    const received = await withTimeout(telemetryRecv, 15_000, "telemetry broadcast");
    expect(received.device_id).toBe(deviceId);
    expect(received.playback_state).toBe("playing");
    expect(received.playback_duration_seconds).toBe(600);
  }, 40_000);
});
