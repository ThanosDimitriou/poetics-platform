import { useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationId } from '@/hooks/useOrganization';
import type { RealtimeChannel, RealtimePostgresChangesPayload } from '@supabase/supabase-js';

type TableName = string;
type RealtimePayload = RealtimePostgresChangesPayload<Record<string, unknown>>;
type Callback = (payload?: RealtimePayload) => void;

// Singleton shared channel manager
const listeners = new Map<TableName, Set<Callback>>();
let channel: RealtimeChannel | null = null;
let subscribedChannel: RealtimeChannel | null = null;
let subscribedTables = new Set<string>();
let currentOrgId: string | null = null;
let refCount = 0;
let rebuildScheduled = false;
let channelBuildId = 0;

// Debounce timers per table to batch rapid realtime events
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingPayloads = new Map<string, RealtimePayload[]>();
const DEBOUNCE_MS = 150;

function debouncedNotify(table: string, payload: RealtimePayload) {
  const existing = debounceTimers.get(table);
  if (existing) clearTimeout(existing);
  const queue = pendingPayloads.get(table) ?? [];
  queue.push(payload);
  pendingPayloads.set(table, queue);
  debounceTimers.set(table, setTimeout(() => {
    debounceTimers.delete(table);
    const queuedPayloads = pendingPayloads.get(table) ?? [];
    pendingPayloads.delete(table);
    const cbs = listeners.get(table);
    if (!cbs || queuedPayloads.length === 0) return;
    queuedPayloads.forEach((queuedPayload) => {
      cbs.forEach(cb => cb(queuedPayload));
    });
  }, DEBOUNCE_MS));
}

function notifyAllListenersWithoutPayload() {
  listeners.forEach((cbs) => {
    cbs.forEach((cb) => cb());
  });
}

function scheduleRebuild() {
  if (rebuildScheduled) return;
  rebuildScheduled = true;
  queueMicrotask(() => {
    rebuildScheduled = false;
    const currentTables = new Set(listeners.keys());

    if (
      currentTables.size === subscribedTables.size &&
      [...currentTables].every(t => subscribedTables.has(t)) &&
      channel !== null
    ) {
      return;
    }

    rebuildChannel();
  });
}

function rebuildChannel() {
  if (channel) {
    const previousChannel = channel;
    channel = null;
    if (subscribedChannel === previousChannel) subscribedChannel = null;
    subscribedTables.clear();
    void supabase.removeChannel(previousChannel);
  }

  const tables = Array.from(listeners.keys());
  if (tables.length === 0 || !currentOrgId) {
    channel = null;
    subscribedTables.clear();
    return;
  }

  const topic = `org:${currentOrgId}:changes:${++channelBuildId}`;
  let ch = supabase.channel(topic);
  for (const table of tables) {
    ch = ch.on(
      'postgres_changes',
      { event: '*', schema: 'public', table, filter: `organization_id=eq.${currentOrgId}` },
      (payload) => {
        debouncedNotify(table, payload as RealtimePayload);
      }
    );
  }
  channel = ch;
  subscribedTables = new Set(tables);

  if (subscribedChannel !== ch) {
    subscribedChannel = ch;
    ch.subscribe((status) => {
    if (channel !== ch) return;
    if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      channel = null;
      if (subscribedChannel === ch) subscribedChannel = null;
      subscribedTables.clear();
      notifyAllListenersWithoutPayload();
      scheduleRebuild();
    }
    });
  }
}

/**
 * Force the shared org channel to tear down and re-subscribe. Used by the
 * realtime recovery watchdog after the tab wakes from sleep / the network
 * returns, where the underlying socket can be a silently-dead "zombie" that
 * never emits a CHANNEL_ERROR — so no automatic rebuild would otherwise fire.
 */
export function reconnectSharedRealtime() {
  if (!currentOrgId || listeners.size === 0) return;
  rebuildChannel();
  notifyAllListenersWithoutPayload();
}

function setOrgId(orgId: string | null) {
  if (orgId === currentOrgId) return;
  currentOrgId = orgId;
  // Force a rebuild on the next microtask if we have listeners
  if (listeners.size > 0) {
    if (channel) {
      const previousChannel = channel;
      channel = null;
      if (subscribedChannel === previousChannel) subscribedChannel = null;
      subscribedTables.clear();
      void supabase.removeChannel(previousChannel);
    }
    scheduleRebuild();
  }
}

function subscribe(table: string, callback: Callback) {
  if (!listeners.has(table)) {
    listeners.set(table, new Set());
  }
  listeners.get(table)!.add(callback);
  refCount++;

  if (!subscribedTables.has(table)) {
    scheduleRebuild();
  }
}

function unsubscribe(table: string, callback: Callback) {
  const cbs = listeners.get(table);
  if (cbs) {
    cbs.delete(callback);
    if (cbs.size === 0) {
      listeners.delete(table);
      const timer = debounceTimers.get(table);
      if (timer) {
        clearTimeout(timer);
        debounceTimers.delete(table);
      }
      pendingPayloads.delete(table);
    }
  }
  refCount--;
  if (refCount <= 0) {
    refCount = 0;
    if (channel) {
      const previousChannel = channel;
      channel = null;
      if (subscribedChannel === previousChannel) subscribedChannel = null;
      subscribedTables.clear();
      void supabase.removeChannel(previousChannel);
    }
  } else if (!listeners.has(table)) {
    scheduleRebuild();
  }
}

/**
 * Subscribe to realtime changes on one or more tables via a single shared channel.
 * Callbacks now receive the postgres_changes payload for targeted cache updates.
 */
export function useSharedRealtimeChannel(
  subscriptions: { table: string; callback: Callback }[]
) {
  const wrappersRef = useRef<Map<string, Callback>>(new Map());
  const subsRef = useRef(subscriptions);
  subsRef.current = subscriptions;
  const orgId = useOrganizationId();

  // Keep the singleton's org id in sync with the active organization.
  useEffect(() => {
    setOrgId(orgId);
  }, [orgId]);

  useEffect(() => {
    const subs = subsRef.current;
    const wrappers = new Map<string, Callback>();

    subs.forEach(({ table }) => {
      const wrapper: Callback = (payload) =>
        subsRef.current.find(s => s.table === table)?.callback(payload);
      wrappers.set(table, wrapper);
      subscribe(table, wrapper);
    });

    wrappersRef.current = wrappers;

    return () => {
      wrappers.forEach((wrapper, table) => {
        unsubscribe(table, wrapper);
      });
    };
  }, []);
}
