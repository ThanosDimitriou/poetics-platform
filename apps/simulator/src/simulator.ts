/**
 * Poetics Headset Simulator — Core Engine
 *
 * TypeScript port of the Kotlin LiveMonitor. Implements the full headset
 * communication protocol:
 *   1. Pairing (pair-device edge function)
 *   2. Heartbeat (device-heartbeat edge function, every 15s)
 *   3. Realtime channel (presence, telemetry broadcast, command listener)
 *   4. Command acknowledgement (device-ack-command edge function)
 *   5. Simulated playback state machine (idle → playing → finished → idle)
 */

import { createClient, type SupabaseClient, type RealtimeChannel } from '@supabase/supabase-js';

// ── Data types (mirrors the Kotlin Models.kt) ────────────────

export interface PairResponse {
  device_id: string;
  organization_id: string;
  pod_id: string | null;
  device_token: string;
  realtime: {
    access_token: string;
    refresh_token: string;
    expires_at: number | null;
    expires_in: number | null;
    topic: string;
  } | null;
}

export interface HeartbeatResponse {
  ok: boolean;
  pod_id: string | null;
  pending_commands: PendingCommand[];
  kiosk: KioskConfig;
  realtime_topic: string;
  realtime_enabled: boolean;
}

export interface PendingCommand {
  id: string;
  device_id: string;
  command: string;
  payload: Record<string, unknown> | null;
  requested_at: string;
  expires_at: string | null;
  status: string;
}

export interface KioskConfig {
  enabled: boolean;
  source?: string;
  experience_name?: string;
  intro_video_file_names?: string[];
  subtitles?: { enabled: boolean; language: string | null };
}

export interface BroadcastCommand {
  id: string;
  device_id: string;
  command: string;
  payload: Record<string, unknown> | null;
}

export interface PlaybackState {
  state: 'idle' | 'playing' | 'finished';
  currentExperienceId: string | null;
  currentExperienceName: string | null;
  durationSeconds: number;
  positionSeconds: number;
  startTimeMs: number;
}

// ── Event system ─────────────────────────────────────────────

export type LogCategory =
  | 'system' | 'pair' | 'channel' | 'presence' | 'telemetry'
  | 'command' | 'heartbeat' | 'ack' | 'error' | 'kiosk' | 'playback';

export interface SimEvent {
  timestamp: Date;
  category: LogCategory;
  tag: string;
  message: string;
}

export type SimEventListener = (event: SimEvent) => void;
export type StatusChangeListener = (status: SimStatus) => void;
export type PlaybackChangeListener = (state: PlaybackState) => void;

export type SimStatus = 'offline' | 'pairing' | 'paired' | 'connecting' | 'online' | 'playing' | 'error';

// ── Simulator ────────────────────────────────────────────────

export class HeadsetSimulator {
  // Config
  private supabaseUrl = '';
  private anonKey = '';

  // State
  private supabase: SupabaseClient | null = null;
  private pairResponse: PairResponse | null = null;
  private channel: RealtimeChannel | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private telemetryTimer: ReturnType<typeof setInterval> | null = null;
  private _status: SimStatus = 'offline';
  private _playback: PlaybackState = {
    state: 'idle',
    currentExperienceId: null,
    currentExperienceName: null,
    durationSeconds: 0,
    positionSeconds: 0,
    startTimeMs: 0,
  };

  // Metrics (set by UI)
  batteryPercent = 85;
  temperatureCelsius = 32;
  isCharging = false;

  // Event listeners
  private eventListeners: SimEventListener[] = [];
  private statusListeners: StatusChangeListener[] = [];
  private playbackListeners: PlaybackChangeListener[] = [];

  // ── Public getters ───────────────────────────────────────

  get status(): SimStatus { return this._status; }
  get playback(): PlaybackState { return { ...this._playback }; }
  get deviceId(): string | null { return this.pairResponse?.device_id ?? null; }
  get organizationId(): string | null { return this.pairResponse?.organization_id ?? null; }
  get podId(): string | null { return this.pairResponse?.pod_id ?? null; }
  get realtimeTopic(): string | null { return this.pairResponse?.realtime?.topic ?? null; }

  // ── Event helpers ────────────────────────────────────────

  onEvent(listener: SimEventListener) { this.eventListeners.push(listener); }
  onStatusChange(listener: StatusChangeListener) { this.statusListeners.push(listener); }
  onPlaybackChange(listener: PlaybackChangeListener) { this.playbackListeners.push(listener); }

  private log(category: LogCategory, tag: string, message: string) {
    const event: SimEvent = { timestamp: new Date(), category, tag, message };
    this.eventListeners.forEach(l => l(event));
  }

  private setStatus(status: SimStatus) {
    this._status = status;
    this.statusListeners.forEach(l => l(status));
  }

  private emitPlayback() {
    this.playbackListeners.forEach(l => l({ ...this._playback }));
  }

  // ── 1. PAIRING ───────────────────────────────────────────

  async pair(url: string, anonKey: string, pairCode: string): Promise<void> {
    this.supabaseUrl = url;
    this.anonKey = anonKey;

    this.setStatus('pairing');
    this.log('pair', 'PAIR', `Pairing with code: ${pairCode}...`);

    try {
      const resp = await fetch(`${url}/functions/v1/pair-device`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': anonKey,
        },
        body: JSON.stringify({
          pair_code: pairCode,
          serial: 'SIMULATOR-BROWSER-001',
          model: 'Browser Simulator',
          firmware_version: '1.0.0',
        }),
      });

      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${resp.status}`);
      }

      this.pairResponse = await resp.json() as PairResponse;

      this.log('pair', 'PAIR', `✓ Paired! device_id=${this.pairResponse.device_id}`);
      this.log('pair', 'PAIR', `  org_id=${this.pairResponse.organization_id}`);
      this.log('pair', 'PAIR', `  pod_id=${this.pairResponse.pod_id ?? 'none'}`);
      this.log('pair', 'PAIR', `  realtime=${this.pairResponse.realtime ? 'yes' : 'no'}`);

      // Save to localStorage for reconnection
      localStorage.setItem('sim_session', JSON.stringify(this.pairResponse));
      localStorage.setItem('sim_url', url);
      localStorage.setItem('sim_anon_key', anonKey);

      this.setStatus('paired');

      // Now connect everything
      await this.connect();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.log('error', 'PAIR', `✗ Pairing failed: ${msg}`);
      this.setStatus('error');
      throw err;
    }
  }

  // Try to restore a previous session from localStorage
  tryRestoreSession(): boolean {
    try {
      const saved = localStorage.getItem('sim_session');
      const url = localStorage.getItem('sim_url');
      const key = localStorage.getItem('sim_anon_key');
      if (saved && url && key) {
        this.pairResponse = JSON.parse(saved) as PairResponse;
        this.supabaseUrl = url;
        this.anonKey = key;
        this.log('system', 'SESSION', `Restored cached session: device_id=${this.pairResponse.device_id}`);
        return true;
      }
    } catch {
      // Ignore
    }
    return false;
  }

  // ── 2. CONNECT (channel + heartbeat) ─────────────────────

  async connect(): Promise<void> {
    if (!this.pairResponse) throw new Error('Not paired');

    this.setStatus('connecting');
    this.log('channel', 'CONNECT', 'Connecting to Supabase Realtime...');

    try {
      // Create Supabase client for realtime
      this.supabase = createClient(this.supabaseUrl, this.anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      // Import the device's auth session for the private channel
      const rt = this.pairResponse.realtime;
      if (rt) {
        await this.supabase.auth.setSession({
          access_token: rt.access_token,
          refresh_token: rt.refresh_token,
        });
        this.log('channel', 'AUTH', `Session imported, topic=${rt.topic}`);
      }

      // Join the realtime channel
      await this.joinChannel();

      // Start heartbeat
      this.startHeartbeat();

      // Send initial heartbeat immediately
      await this.sendHeartbeat();

      this.setStatus('online');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.log('error', 'CONNECT', `✗ Connection failed: ${msg}`);
      this.setStatus('error');
    }
  }

  // ── 3. REALTIME CHANNEL ──────────────────────────────────

  private async joinChannel(): Promise<void> {
    const rt = this.pairResponse?.realtime;
    if (!rt || !this.supabase) {
      this.log('channel', 'CHANNEL', 'No realtime session — skipping channel join (heartbeat-only mode)');
      return;
    }

    const ch = this.supabase.channel(rt.topic, {
      config: { private: true },
    });

    // Listen for commands (dashboard → device)
    ch.on('broadcast', { event: 'command' }, ({ payload }) => {
      const cmd = payload as BroadcastCommand;
      if (!cmd?.device_id || cmd.device_id !== this.pairResponse?.device_id) {
        this.log('command', 'COMMAND', `(for other device ${cmd?.device_id}): ${cmd?.command}`);
        return;
      }
      this.log('command', '⚡ COMMAND', `━━━ ${cmd.command.toUpperCase()} ━━━`);
      this.log('command', 'COMMAND', `  id: ${cmd.id}`);
      this.log('command', 'COMMAND', `  payload: ${JSON.stringify(cmd.payload ?? {})}`);
      this.handleCommand(cmd);
    });

    // Subscribe
    await new Promise<void>((resolve, reject) => {
      ch.subscribe((status, err) => {
        this.log('channel', 'CHANNEL', `Subscribe status: ${status}`);
        if (status === 'SUBSCRIBED') {
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          reject(err ?? new Error(`Channel ${status}`));
        }
      });
    });

    this.channel = ch;
    this.log('channel', 'CHANNEL', `✓ Joined channel: ${rt.topic}`);

    // Track initial presence
    await this.trackPresence();
  }

  // ── 4. PRESENCE ──────────────────────────────────────────

  async trackPresence(): Promise<void> {
    if (!this.channel || !this.pairResponse) return;

    const presenceState = {
      device_id: this.pairResponse.device_id,
      pod_id: this.pairResponse.pod_id,
      playback_state: this._playback.state,
      battery_percent: this.batteryPercent,
      updated_at: new Date().toISOString(),
    };

    await this.channel.track(presenceState);
    this.log('presence', 'PRESENCE', `Tracked: state=${presenceState.playback_state} battery=${presenceState.battery_percent}%`);
  }

  // ── 5. HEARTBEAT ─────────────────────────────────────────

  private startHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      this.sendHeartbeat().catch(() => {/* ignore */});
    }, 15_000);
  }

  private async sendHeartbeat(): Promise<void> {
    if (!this.pairResponse) return;

    this.updatePlaybackPosition();
    const isActive = this._playback.state === 'playing' || this._playback.state === 'finished';

    try {
      const resp = await fetch(`${this.supabaseUrl}/functions/v1/device-heartbeat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': this.anonKey,
          'Authorization': `Bearer ${this.pairResponse.device_token}`,
        },
        body: JSON.stringify({
          battery_percent: this.batteryPercent,
          is_charging: this.isCharging,
          temperature_celsius: this.temperatureCelsius,
          playback_state: this._playback.state,
          playback_position_seconds: isActive ? this._playback.positionSeconds : 0,
          playback_duration_seconds: isActive ? this._playback.durationSeconds : 0,
          current_experience_id: isActive ? this._playback.currentExperienceId : null,
        }),
      });

      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${resp.status}`);
      }

      const data = await resp.json() as HeartbeatResponse;
      this.log('heartbeat', '💓 HEARTBEAT',
        `ok=${data.ok} pending=${data.pending_commands?.length ?? 0} rt=${data.realtime_enabled}`);

      // Process pending commands from heartbeat (DB queue fallback)
      if (data.pending_commands?.length) {
        for (const cmd of data.pending_commands) {
          this.log('heartbeat', 'HB-CMD', `Pending: ${cmd.command} (id=${cmd.id})`);
          this.handleCommand({
            id: cmd.id,
            device_id: cmd.device_id,
            command: cmd.command,
            payload: cmd.payload as Record<string, unknown> | null,
          });
        }
      }

      // Log kiosk config if enabled
      if (data.kiosk?.enabled) {
        this.log('kiosk', 'KIOSK', `Kiosk active: ${data.kiosk.experience_name ?? '?'}`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.log('error', 'HB-ERR', `Heartbeat failed: ${msg}`);
    }
  }

  // ── 6. TELEMETRY BROADCAST ───────────────────────────────

  private startTelemetryBroadcast(): void {
    if (this.telemetryTimer) clearInterval(this.telemetryTimer);
    this.telemetryTimer = setInterval(() => {
      this.broadcastTelemetry().catch(() => {/* ignore */});
    }, 1_000);
  }

  private stopTelemetryBroadcast(): void {
    if (this.telemetryTimer) {
      clearInterval(this.telemetryTimer);
      this.telemetryTimer = null;
    }
  }

  private async broadcastTelemetry(): Promise<void> {
    if (!this.channel || !this.pairResponse) return;

    this.updatePlaybackPosition();

    const payload = {
      device_id: this.pairResponse.device_id,
      playback_state: this._playback.state,
      playback_position_seconds: this._playback.positionSeconds,
      playback_duration_seconds: this._playback.durationSeconds,
      current_experience_id: this._playback.currentExperienceId,
      battery_percent: this.batteryPercent,
      is_charging: this.isCharging,
      temperature_celsius: this.temperatureCelsius,
      heartbeat_at: new Date().toISOString(),
    };

    try {
      await this.channel.send({
        type: 'broadcast',
        event: 'telemetry',
        payload,
      });
      // Only log every 5th telemetry to avoid flooding
      if (this._playback.positionSeconds % 5 === 0) {
        this.log('telemetry', '📡 TELEM',
          `pos=${this._playback.positionSeconds}/${this._playback.durationSeconds}s state=${this._playback.state}`);
      }
    } catch {
      // Silently ignore broadcast errors (transient)
    }
  }

  // ── 7. COMMAND HANDLING ──────────────────────────────────

  private handleCommand(cmd: BroadcastCommand): void {
    switch (cmd.command) {
      case 'launch': {
        const expId = cmd.payload?.experience_id as string | undefined;
        const expName = cmd.payload?.experience_name as string | undefined;
        const duration = (cmd.payload?.duration_seconds as number) || 120;
        this.startPlayback(expId ?? null, expName ?? null, duration);
        this.ackCommand(cmd.id, 'ack');
        break;
      }
      case 'stop': {
        this.stopPlayback();
        this.ackCommand(cmd.id, 'ack');
        break;
      }
      case 'pause': {
        // Treat pause as stop for the simulator
        this.stopPlayback();
        this.ackCommand(cmd.id, 'ack');
        break;
      }
      case 'set_volume': {
        const level = cmd.payload?.level as number | undefined;
        this.log('command', 'VOLUME', `Volume set to ${level !== undefined ? Math.round(level * 100) : '?'}%`);
        this.ackCommand(cmd.id, 'ack');
        break;
      }
      case 'reboot': {
        this.log('command', 'REBOOT', 'Reboot requested (simulating reconnect in 3s)');
        this.ackCommand(cmd.id, 'ack');
        setTimeout(() => {
          this.disconnect();
          setTimeout(() => this.connect(), 2000);
        }, 1000);
        break;
      }
      default: {
        this.log('command', 'CMD', `Unknown command: ${cmd.command} — acking anyway`);
        this.ackCommand(cmd.id, 'ack');
      }
    }
  }

  // ── 8. COMMAND ACK ───────────────────────────────────────

  private async ackCommand(commandId: string, status: string, error?: string): Promise<void> {
    if (!this.pairResponse) return;

    try {
      const resp = await fetch(`${this.supabaseUrl}/functions/v1/device-ack-command`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': this.anonKey,
          'Authorization': `Bearer ${this.pairResponse.device_token}`,
        },
        body: JSON.stringify({
          command_id: commandId,
          status,
          error: error ?? undefined,
        }),
      });

      if (resp.ok) {
        this.log('ack', 'ACK', `✓ Acked command ${commandId.slice(0, 8)}… status=${status}`);
      } else {
        this.log('error', 'ACK-ERR', `Ack failed: HTTP ${resp.status}`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.log('error', 'ACK-ERR', `Ack failed: ${msg}`);
    }
  }

  // ── 9. PLAYBACK STATE MACHINE ────────────────────────────

  startPlayback(experienceId: string | null, experienceName: string | null, durationSeconds: number): void {
    this._playback = {
      state: 'playing',
      currentExperienceId: experienceId,
      currentExperienceName: experienceName,
      durationSeconds: durationSeconds > 0 ? durationSeconds : 120,
      positionSeconds: 0,
      startTimeMs: Date.now(),
    };

    this.log('playback', '▶ PLAY',
      `Started: ${experienceName ?? experienceId ?? 'unknown'} (${durationSeconds}s)`);
    this.setStatus('playing');
    this.emitPlayback();

    // Start broadcasting telemetry every 1s
    this.startTelemetryBroadcast();

    // Update presence
    this.trackPresence();
  }

  stopPlayback(): void {
    this._playback = {
      state: 'idle',
      currentExperienceId: null,
      currentExperienceName: null,
      durationSeconds: 0,
      positionSeconds: 0,
      startTimeMs: 0,
    };

    this.log('playback', '■ STOP', 'Playback stopped → idle');
    this.setStatus('online');
    this.emitPlayback();

    // Stop telemetry broadcast
    this.stopTelemetryBroadcast();

    // Send one final telemetry to signal idle
    this.broadcastTelemetry();

    // Update presence
    this.trackPresence();
  }

  private updatePlaybackPosition(): void {
    if (this._playback.state === 'playing') {
      const elapsed = Math.floor((Date.now() - this._playback.startTimeMs) / 1000);
      if (elapsed >= this._playback.durationSeconds) {
        this._playback.state = 'finished';
        this._playback.positionSeconds = this._playback.durationSeconds;
        this.log('playback', '✓ DONE', 'Playback finished');
        this.stopTelemetryBroadcast();

        // Auto-transition to idle after 2s
        setTimeout(() => {
          if (this._playback.state === 'finished') {
            this.stopPlayback();
          }
        }, 2000);
      } else {
        this._playback.positionSeconds = elapsed;
      }
      this.emitPlayback();
    }
  }

  // ── 10. DISCONNECT ───────────────────────────────────────

  async disconnect(): Promise<void> {
    this.log('system', 'DISCONNECT', 'Disconnecting...');

    this.stopTelemetryBroadcast();

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    if (this.channel) {
      try {
        await this.channel.untrack();
        await this.channel.unsubscribe();
      } catch {
        // Ignore cleanup errors
      }
      this.channel = null;
    }

    if (this.supabase) {
      try {
        await this.supabase.removeAllChannels();
      } catch {
        // Ignore
      }
      this.supabase = null;
    }

    this.pairResponse = null;
    localStorage.removeItem('sim_session');
    localStorage.removeItem('sim_url');
    localStorage.removeItem('sim_anon_key');

    this._playback = {
      state: 'idle',
      currentExperienceId: null,
      currentExperienceName: null,
      durationSeconds: 0,
      positionSeconds: 0,
      startTimeMs: 0,
    };

    this.setStatus('offline');
    this.emitPlayback();
    this.log('system', 'DISCONNECT', '✓ Disconnected');
  }
}
