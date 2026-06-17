/**
 * LIVE integration test for the device Realtime connection.
 *
 * This connects to the REAL backend `pods:{organization_id}` channel (the same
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
 * test therefore needs real credentials. Provide them in your root `.env`:
 *
 *   TEST_REALTIME_EMAIL=operator@yourorg.com
 *   TEST_REALTIME_PASSWORD=••••••
 *   # optional — otherwise resolved from the signed-in user's first membership
 *   TEST_REALTIME_ORG_ID=00000000-0000-0000-0000-000000000001
 *
 * When the credentials are absent the whole suite is SKIPPED (it never fails CI),
 * so it's a safe, opt-in connectivity probe you can run on demand:
 *
 *   bunx vitest run src/test/realtime-devices.integration.test.ts
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// ---- env loading (vitest doesn't auto-load .env for non-VITE_ keys) ---------
function loadEnv(): Record<string, string> {
  const env: Record<string, string> = { ...process.env } as Record<string, string>;
  try {
    const raw = readFileSync(resolve(process.cwd(), ".env"), "utf8");
    for (const line of raw.split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (!m) continue;
      const key = m[1];
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (env[key] === undefined) env[key] = val;
    }
  } catch {
    /* no .env file — rely on process.env */
  }
  return env;
}

const ENV = loadEnv();
const SUPABASE_URL = ENV.VITE_SUPABASE_URL || ENV.SUPABASE_URL;
const ANON_KEY = ENV.VITE_SUPABASE_PUBLISHABLE_KEY || ENV.SUPABASE_PUBLISHABLE_KEY || ENV.SUPABASE_ANON_KEY;
const EMAIL = ENV.TEST_REALTIME_EMAIL;
const PASSWORD = ENV.TEST_REALTIME_PASSWORD;

const haveCreds = Boolean(SUPABASE_URL && ANON_KEY && EMAIL && PASSWORD);
const describeLive = haveCreds ? describe : describe.skip;

if (!haveCreds) {
  console.warn(
    "[realtime-devices] SKIPPED — set TEST_REALTIME_EMAIL & TEST_REALTIME_PASSWORD in .env to run the live device channel test.",
  );
}

function makeClient(): SupabaseClient {
  return createClient(SUPABASE_URL!, ANON_KEY!, {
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

describeLive("live device realtime channel", () => {
  let dashboard: SupabaseClient;
  let device: SupabaseClient;
  let orgId: string;
  const deviceId = `test-device-${Math.random().toString(16).slice(2, 10)}`;

  beforeAll(async () => {
    dashboard = makeClient();
    device = makeClient();

    // Sign both clients in with the same operator session (authorizes the org topic).
    const { data: signIn, error: signErr } = await dashboard.auth.signInWithPassword({
      email: EMAIL!,
      password: PASSWORD!,
    });
    if (signErr || !signIn.session) throw signErr ?? new Error("sign-in failed");
    await device.auth.setSession({
      access_token: signIn.session.access_token,
      refresh_token: signIn.session.refresh_token,
    });

    // Resolve org id: explicit env override, else the user's first membership,
    // else the org embedded in the JWT's app_metadata.
    orgId = ENV.TEST_REALTIME_ORG_ID || "";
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
