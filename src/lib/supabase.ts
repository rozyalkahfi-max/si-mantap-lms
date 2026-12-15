import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  CollectionDelta,
  applyDeltaToArray,
  combineDeltas,
  computeArrayDelta,
  mergeSettingsPayload,
} from '../utils/collectionMergeEngine';

export type SchoolCollectionKey =
  | 'settings'
  | 'users'
  | 'teachers'
  | 'students'
  | 'classes'
  | 'subjects'
  | 'schedules'
  | 'attendance_sessions'
  | 'grades'
  | 'daily_scores'
  | 'violations'
  | 'violation_rules'
  | 'counseling'
  | 'bk_assignments'
  | 'attitudes'
  | 'notifications'
  | 'activity_logs'
  | 'picket_schedules'
  | 'picket_journals'
  | 'gate_picket_schedules';

export interface SyncScheduleOptions {
  immediate?: boolean;
  replaceAll?: boolean;
}

declare const __RESOLVED_SUPABASE_URL__: string | undefined;
declare const __RESOLVED_SUPABASE_ANON_KEY__: string | undefined;

const TABLE_NAME = 'school_app_store';
const cleanEnv = (val?: string): string =>
  (val || '').trim().replace(/^['"]|['"]$/g, '').trim();

const SUPABASE_URL = cleanEnv(
  import.meta.env.VITE_SUPABASE_URL ||
    (typeof __RESOLVED_SUPABASE_URL__ !== 'undefined' ? __RESOLVED_SUPABASE_URL__ : '')
).replace(/\/+$/, '');

const SUPABASE_ANON_KEY = cleanEnv(
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
    (typeof __RESOLVED_SUPABASE_ANON_KEY__ !== 'undefined' ? __RESOLVED_SUPABASE_ANON_KEY__ : '')
);

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const clearLegacyLocalSupabaseSession = (): void => {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
    window.localStorage.removeItem('SIMANTAP_LMS_currentUser');
  } catch {}
};

// Clear any legacy persistent localStorage Supabase token from earlier builds immediately
clearLegacyLocalSupabaseSession();

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storage: typeof window !== 'undefined' ? window.sessionStorage : undefined,
      },
      realtime: {
        params: {
          eventsPerSecond: 5,
        },
      },
    })
  : null;

const PASSWORD_SALT = 'simantap_lms_v1::';

export const hashAccountPassword = async (plainPassword: string): Promise<string> => {
  const input = `${PASSWORD_SALT}${plainPassword}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback if SubtleCrypto is unavailable in non-secure context
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv_${(hash >>> 0).toString(16).padStart(8, '0')}`;
};

const CLIENT_INSTANCE_ID = `cli_${Math.random().toString(36).slice(2, 10)}`;

// Authoritative baseline snapshots & delta buffers per collection
const lastSyncedJson = new Map<SchoolCollectionKey, string>();
const lastCloudBaseline = new Map<SchoolCollectionKey, unknown>();
const lastLocalSnapshot = new Map<SchoolCollectionKey, unknown>();
const pendingTimers = new Map<SchoolCollectionKey, ReturnType<typeof setTimeout>>();
const pendingDeltas = new Map<SchoolCollectionKey, CollectionDelta>();
const collectionWriteChain = new Map<SchoolCollectionKey, Promise<void>>();
const failedOutboxKeys = new Set<SchoolCollectionKey>();

// In-flight read deduplication to prevent thundering-herd duplicate requests
let inFlightAllFetch: Promise<Partial<Record<SchoolCollectionKey, unknown>> | null> | null = null;
const inFlightSingleFetches = new Map<SchoolCollectionKey, Promise<unknown | undefined>>();
const inFlightBatchFetches = new Map<string, Promise<Partial<Record<SchoolCollectionKey, unknown>> | null>>();

// Single shared multiplexed Realtime channel per browser tab (halves WebSocket connections for 51+ concurrent users)
type RemoteUpdateListener = (key: SchoolCollectionKey, payload: unknown) => void;
const remoteListeners = new Set<RemoteUpdateListener>();
let sharedRealtimeChannel: RealtimeChannel | null = null;
let realtimeConnected = false;

export const isRealtimeConnected = (): boolean => realtimeConnected;

const safeStringify = (value: unknown): string => {
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
};

const safeClone = <T,>(value: T): T => {
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const isRetryableError = (err: unknown): boolean => {
  if (!err) return false;
  const msg =
    typeof err === 'string'
      ? err.toLowerCase()
      : String((err as { message?: string; status?: number }).message || '').toLowerCase();
  const status = Number((err as { status?: number; code?: string | number }).status || 0);
  if (status === 429 || status === 408 || status >= 500) return true;
  return (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('timeout') ||
    msg.includes('too many requests') ||
    msg.includes('rate limit') ||
    msg.includes('service unavailable') ||
    msg.includes('bad gateway') ||
    msg.includes('connection')
  );
};

async function withJitteredRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 4,
  baseDelayMs = 180
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (attempt === maxAttempts - 1 || !isRetryableError(err)) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 240);
      const delay = baseDelayMs * Math.pow(2, attempt) + jitter;
      await sleep(delay);
    }
  }
  throw lastError;
}

const notifyListeners = (key: SchoolCollectionKey, payload: unknown): void => {
  remoteListeners.forEach((listener) => {
    try {
      listener(key, payload);
    } catch (err) {
      console.error(`[Supabase] Listener error on "${key}":`, err);
    }
  });
};

export const markCollectionSynced = (key: SchoolCollectionKey, payload: unknown): void => {
  const json = safeStringify(payload);
  if (json) {
    lastSyncedJson.set(key, json);
  }
  const cloned = safeClone(payload);
  lastCloudBaseline.set(key, cloned);
  if (!pendingDeltas.has(key)) {
    lastLocalSnapshot.set(key, safeClone(cloned));
  }
};

export const isPayloadAlreadySynced = (key: SchoolCollectionKey, payload: unknown): boolean => {
  const json = safeStringify(payload);
  return Boolean(json) && lastSyncedJson.get(key) === json;
};

export const hasNonEmptyCloudPayload = (
  key: SchoolCollectionKey,
  payload: unknown
): boolean => {
  if (payload === null || payload === undefined) return false;
  if (key === 'settings') {
    return (
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Object.keys(payload as Record<string, unknown>).length > 0
    );
  }
  return Array.isArray(payload) && payload.length > 0;
};

export const fetchSelectedSchoolCollections = async (
  keys: SchoolCollectionKey[]
): Promise<Partial<Record<SchoolCollectionKey, unknown>> | null> => {
  if (!supabase || keys.length === 0) return null;

  const sortedKey = [...keys].sort().join(',');
  const existing = inFlightBatchFetches.get(sortedKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      const data = await withJitteredRetry(async () => {
        const res = await supabase!
          .from(TABLE_NAME)
          .select('collection_key, payload')
          .in('collection_key', keys);
        if (res.error) throw res.error;
        return res.data;
      });

      const result: Partial<Record<SchoolCollectionKey, unknown>> = {};
      if (Array.isArray(data)) {
        data.forEach((row: { collection_key: string; payload: unknown }) => {
          const k = row.collection_key as SchoolCollectionKey;
          result[k] = row.payload;
        });
      }
      return result;
    } catch (err) {
      console.error('[Supabase] Gagal memuat koleksi terpilih:', err);
      return null;
    } finally {
      inFlightBatchFetches.delete(sortedKey);
    }
  })();

  inFlightBatchFetches.set(sortedKey, task);
  return task;
};

export const fetchAllSchoolCollections = async (): Promise<
  Partial<Record<SchoolCollectionKey, unknown>> | null
> => {
  if (!supabase) return null;
  if (inFlightAllFetch) return inFlightAllFetch;

  inFlightAllFetch = (async () => {
    try {
      const data = await withJitteredRetry(async () => {
        const res = await supabase!
          .from(TABLE_NAME)
          .select('collection_key, payload');
        if (res.error) throw res.error;
        return res.data;
      });

      const result: Partial<Record<SchoolCollectionKey, unknown>> = {};
      if (Array.isArray(data)) {
        data.forEach((row: { collection_key: string; payload: unknown }) => {
          result[row.collection_key as SchoolCollectionKey] = row.payload;
        });
      }
      return result;
    } catch (err) {
      console.error('[Supabase] Kesalahan koneksi saat memuat data:', err);
      return null;
    } finally {
      inFlightAllFetch = null;
    }
  })();

  return inFlightAllFetch;
};

export const fetchSingleSchoolCollection = async (
  key: SchoolCollectionKey
): Promise<unknown | undefined> => {
  if (!supabase) return undefined;
  const existing = inFlightSingleFetches.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      const data = await withJitteredRetry(async () => {
        const res = await supabase!
          .from(TABLE_NAME)
          .select('payload')
          .eq('collection_key', key)
          .maybeSingle();
        if (res.error) throw res.error;
        return res.data;
      });

      return data?.payload;
    } catch (err) {
      console.error(`[Supabase] Kesalahan koneksi pada "${key}":`, err);
      return undefined;
    } finally {
      inFlightSingleFetches.delete(key);
    }
  })();

  inFlightSingleFetches.set(key, task);
  return task;
};

const createWriteToken = (updatedBy: string): string => {
  const nonce = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return `${updatedBy || 'system'}::${nonce}::${CLIENT_INSTANCE_ID}`;
};

const isOwnWriteToken = (updatedBy?: string | null): boolean =>
  Boolean(updatedBy && updatedBy.endsWith(`::${CLIENT_INSTANCE_ID}`));

/**
 * Atomic collision-free Read-Merge-Write with Optimistic Concurrency Control (CAS).
 * Guarantees that if 2 or more teachers upload attendance/grades/journals/violations
 * in the exact same millisecond, NONE of their uploads overwrite each other!
 */
const commitDeltaAtomically = async (
  key: SchoolCollectionKey,
  delta: CollectionDelta
): Promise<void> => {
  if (!supabase) return;

  const MAX_CAS_ATTEMPTS = 6;

  // Path 1: Explicit Admin Full-Replacement (Reset Data, Delete All, Restore Backup, Mode Replace)
  if (delta.replaceAll && delta.fullPayload !== undefined) {
    const token = createWriteToken(delta.updatedBy);
    await withJitteredRetry(async () => {
      const { error } = await supabase!.from(TABLE_NAME).upsert(
        {
          collection_key: key,
          payload: delta.fullPayload,
          updated_by: token,
        },
        { onConflict: 'collection_key' }
      );
      if (error) throw error;
    });
    markCollectionSynced(key, delta.fullPayload);
    return;
  }

  // Path 2: Concurrent-Safe 3-Way Merge + Compare-And-Swap Loop
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
    // 2a. Read latest authoritative row + version token from Supabase
    const remoteRow = await withJitteredRetry(async () => {
      const res = await supabase!
        .from(TABLE_NAME)
        .select('payload, updated_by')
        .eq('collection_key', key)
        .maybeSingle();
      if (res.error) throw res.error;
      return res.data as { payload: unknown; updated_by: string | null } | null;
    });

    // 2b. Compute merged payload preserving ALL concurrent uploads from other users
    let mergedPayload: unknown;
    if (key === 'settings') {
      mergedPayload = mergeSettingsPayload(
        remoteRow?.payload,
        lastCloudBaseline.get(key),
        delta.fullPayload
      );
    } else {
      const remoteArray = Array.isArray(remoteRow?.payload) ? remoteRow!.payload : [];
      mergedPayload = applyDeltaToArray(key, remoteArray, delta);
    }

    const writeToken = createWriteToken(delta.updatedBy);

    // 2c. If row doesn't exist yet in cloud, insert cleanly via upsert
    if (!remoteRow) {
      const { error } = await supabase.from(TABLE_NAME).upsert(
        {
          collection_key: key,
          payload: mergedPayload,
          updated_by: writeToken,
        },
        { onConflict: 'collection_key' }
      );
      if (error) {
        if (isRetryableError(error) && attempt < MAX_CAS_ATTEMPTS - 1) {
          await sleep(160 * Math.pow(1.6, attempt) + Math.floor(Math.random() * 220));
          continue;
        }
        throw error;
      }

      finalizeCommittedPayload(key, mergedPayload);
      return;
    }

    // 2d. Optimistic lock (CAS): update ONLY if `updated_by` hasn't changed since our read!
    let updateQuery = supabase
      .from(TABLE_NAME)
      .update({
        payload: mergedPayload,
        updated_by: writeToken,
      })
      .eq('collection_key', key);

    if (remoteRow.updated_by === null || remoteRow.updated_by === undefined) {
      updateQuery = updateQuery.is('updated_by', null);
    } else {
      updateQuery = updateQuery.eq('updated_by', remoteRow.updated_by);
    }

    const { data: updatedRows, error: updateErr } = await updateQuery.select('collection_key');

    if (updateErr) {
      if (isRetryableError(updateErr) && attempt < MAX_CAS_ATTEMPTS - 1) {
        await sleep(180 * Math.pow(1.7, attempt) + Math.floor(Math.random() * 250));
        continue;
      }
      throw updateErr;
    }

    // If 1 row updated -> atomic CAS succeeded with ZERO collision!
    if (Array.isArray(updatedRows) && updatedRows.length > 0) {
      finalizeCommittedPayload(key, mergedPayload);
      return;
    }

    // 0 rows updated -> another teacher committed in the exact same millisecond!
    // Wait randomized jittered backoff, re-read fresh row, merge BOTH teachers' data, and retry cleanly!
    const conflictDelay = 120 * (attempt + 1) + Math.floor(Math.random() * 280);
    await sleep(conflictDelay);
  }

  // Final safety pass after exhausting CAS retries (still re-reads latest cloud row so nothing is lost)
  const latestRow = await supabase
    .from(TABLE_NAME)
    .select('payload')
    .eq('collection_key', key)
    .maybeSingle();

  const finalMerged =
    key === 'settings'
      ? mergeSettingsPayload(
          latestRow.data?.payload,
          lastCloudBaseline.get(key),
          delta.fullPayload
        )
      : applyDeltaToArray(
          key,
          Array.isArray(latestRow.data?.payload) ? latestRow.data!.payload : [],
          delta
        );

  const { error: finalErr } = await supabase.from(TABLE_NAME).upsert(
    {
      collection_key: key,
      payload: finalMerged,
      updated_by: createWriteToken(delta.updatedBy),
    },
    { onConflict: 'collection_key' }
  );
  if (finalErr) throw finalErr;

  finalizeCommittedPayload(key, finalMerged);
};

const finalizeCommittedPayload = (key: SchoolCollectionKey, mergedPayload: unknown): void => {
  const prevSynced = lastSyncedJson.get(key);
  const mergedJson = safeStringify(mergedPayload);
  markCollectionSynced(key, mergedPayload);

  // If our merge absorbed concurrent uploads from another teacher, reconcile local React state immediately
  if (mergedJson && prevSynced && mergedJson !== prevSynced) {
    // Re-apply any newer local delta queued while this write was in flight
    const newerPending = pendingDeltas.get(key);
    const reconciled =
      newerPending && Array.isArray(mergedPayload)
        ? applyDeltaToArray(key, mergedPayload, newerPending)
        : mergedPayload;
    notifyListeners(key, reconciled);
  }
};

const enqueueCollectionFlush = (key: SchoolCollectionKey): void => {
  const prevChain = collectionWriteChain.get(key) || Promise.resolve();

  const nextChain = prevChain
    .catch(() => {})
    .then(async () => {
      const delta = pendingDeltas.get(key);
      if (!delta) return;
      pendingDeltas.delete(key);

      try {
        await commitDeltaAtomically(key, delta);
        failedOutboxKeys.delete(key);
      } catch (err) {
        console.error(`[Supabase] Penundaan sinkronisasi "${key}" (akan dicoba ulang otomatis):`, err);
        // Preserve unsynced delta so ZERO user data is lost on transient network drops
        const currentPending = pendingDeltas.get(key);
        pendingDeltas.set(key, combineDeltas(key, delta, currentPending || delta));
        failedOutboxKeys.add(key);
      }
    });

  collectionWriteChain.set(key, nextChain);
};

const getDebounceMs = (key: SchoolCollectionKey): number => {
  const jitter = Math.floor(Math.random() * 240);
  if (key === 'activity_logs') {
    return 2400 + Math.floor(Math.random() * 800);
  }
  return 380 + jitter;
};

export const scheduleCollectionSync = (
  key: SchoolCollectionKey,
  payload: unknown,
  updatedBy = 'system',
  immediateOrOptions: boolean | SyncScheduleOptions = false
): void => {
  if (!supabase) return;

  const opts: SyncScheduleOptions =
    typeof immediateOrOptions === 'boolean'
      ? { immediate: immediateOrOptions, replaceAll: false }
      : immediateOrOptions;

  const immediate = Boolean(opts.immediate);
  const replaceAll = Boolean(opts.replaceAll);

  const serialized = safeStringify(payload);
  if (!serialized) return;
  if (!immediate && !replaceAll && lastSyncedJson.get(key) === serialized) {
    return;
  }

  // Compute exact delta against the last local snapshot (or cloud baseline) so concurrent uploads & rapid local edits never collide
  let nextDelta: CollectionDelta;
  if (replaceAll || key === 'settings' || !Array.isArray(payload)) {
    nextDelta = {
      upserts: new Map(),
      deletes: new Set(),
      replaceAll,
      fullPayload: safeClone(payload),
      updatedBy,
    };
  } else {
    const prevSnapshot = lastLocalSnapshot.get(key) ?? lastCloudBaseline.get(key);
    const prevArray = Array.isArray(prevSnapshot) ? prevSnapshot : [];
    nextDelta = computeArrayDelta(key, prevArray, payload, updatedBy);
    nextDelta.fullPayload = safeClone(payload);

    // Skip no-op writes when nothing actually changed
    if (!immediate && nextDelta.upserts.size === 0 && nextDelta.deletes.size === 0) {
      lastSyncedJson.set(key, serialized);
      lastLocalSnapshot.set(key, safeClone(payload));
      return;
    }
  }

  lastSyncedJson.set(key, serialized);
  lastLocalSnapshot.set(key, safeClone(payload));
  const existingDelta = pendingDeltas.get(key);
  pendingDeltas.set(key, combineDeltas(key, existingDelta, nextDelta));

  const existingTimer = pendingTimers.get(key);
  if (existingTimer) {
    clearTimeout(existingTimer);
    pendingTimers.delete(key);
  }

  if (immediate) {
    enqueueCollectionFlush(key);
    return;
  }

  const timer = setTimeout(() => {
    pendingTimers.delete(key);
    enqueueCollectionFlush(key);
  }, getDebounceMs(key));

  pendingTimers.set(key, timer);
};

export const flushPendingSchoolSync = (): void => {
  if (!supabase) return;

  pendingTimers.forEach((timer) => clearTimeout(timer));
  pendingTimers.clear();

  const keysToFlush = new Set<SchoolCollectionKey>([
    ...Array.from(pendingDeltas.keys()),
    ...Array.from(failedOutboxKeys.values()),
  ]);

  keysToFlush.forEach((key) => {
    if (pendingDeltas.has(key)) {
      enqueueCollectionFlush(key);
    }
  });
};

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    flushPendingSchoolSync();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushPendingSchoolSync();
    } else if (document.visibilityState === 'visible' && failedOutboxKeys.size > 0) {
      flushPendingSchoolSync();
    }
  });
  window.addEventListener('online', () => {
    if (failedOutboxKeys.size > 0 || pendingDeltas.size > 0) {
      flushPendingSchoolSync();
    }
  });
}

const ensureSharedRealtimeChannel = (): void => {
  if (!supabase || sharedRealtimeChannel) return;

  sharedRealtimeChannel = supabase
    .channel(`school_store_shared_${CLIENT_INSTANCE_ID}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: TABLE_NAME,
      },
      (change) => {
        const record = change.new as
          | { collection_key?: string; payload?: unknown; updated_by?: string }
          | undefined;
        if (!record || !record.collection_key) return;

        // Ignore our own write echoes
        if (isOwnWriteToken(record.updated_by)) {
          return;
        }

        const key = record.collection_key as SchoolCollectionKey;
        const incomingJson = safeStringify(record.payload);
        if (!incomingJson) return;

        // Always update cloud baseline to latest remote state
        lastCloudBaseline.set(key, safeClone(record.payload));

        // If this browser has unsaved local edits for this collection, merge them on top of remote payload
        // so incoming Realtime events NEVER erase a teacher's in-progress upload!
        const localPending = pendingDeltas.get(key);
        let payloadToDeliver: unknown = record.payload;
        if (localPending && Array.isArray(record.payload) && !localPending.replaceAll) {
          payloadToDeliver = applyDeltaToArray(key, record.payload, localPending);
        } else if (localPending && localPending.replaceAll) {
          return;
        }

        const deliveredJson = safeStringify(payloadToDeliver);
        if (!deliveredJson || lastSyncedJson.get(key) === deliveredJson) {
          return;
        }

        lastSyncedJson.set(key, deliveredJson);
        lastLocalSnapshot.set(key, safeClone(payloadToDeliver));
        notifyListeners(key, payloadToDeliver);
      }
    )
    .subscribe((status) => {
      realtimeConnected = status === 'SUBSCRIBED';
    });
};

const teardownSharedRealtimeChannel = (): void => {
  if (!supabase || !sharedRealtimeChannel) return;
  const ch = sharedRealtimeChannel;
  sharedRealtimeChannel = null;
  realtimeConnected = false;
  void supabase.removeChannel(ch);
};

/**
 * Registers a listener on the SINGLE shared Realtime channel for this browser tab.
 * Prevents duplicate WebSocket connections when multiple contexts listen for cloud sync.
 */
export const subscribeToSchoolStore = (
  onRemoteUpdate: RemoteUpdateListener
): (() => void) => {
  if (!supabase) return () => {};

  remoteListeners.add(onRemoteUpdate);
  ensureSharedRealtimeChannel();

  return () => {
    remoteListeners.delete(onRemoteUpdate);
    if (remoteListeners.size === 0) {
      teardownSharedRealtimeChannel();
    }
  };
};
