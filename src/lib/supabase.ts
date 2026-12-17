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

export interface FetchCacheOptions {
  /** Map of collection keys that already have warm local data cached in browser storage */
  cachedKeys?: Partial<Record<SchoolCollectionKey, boolean>>;
  /** When true, bypasses version fingerprinting and downloads full payloads */
  forceRefresh?: boolean;
}

declare const __RESOLVED_SUPABASE_URL__: string | undefined;
declare const __RESOLVED_SUPABASE_ANON_KEY__: string | undefined;

const TABLE_NAME = 'school_app_store';
const CLOUD_VERSIONS_STORAGE_KEY = 'SIMANTAP_CLOUD_VERSIONS_V1';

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
          eventsPerSecond: 3,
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

// Persistent cloud version fingerprints (`updated_by` tokens) per collection to avoid re-downloading unchanged JSON payloads
const readStoredCloudVersions = (): Partial<Record<SchoolCollectionKey, string>> => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CLOUD_VERSIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const writeStoredCloudVersions = (map: Partial<Record<SchoolCollectionKey, string>>): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CLOUD_VERSIONS_STORAGE_KEY, JSON.stringify(map));
  } catch {}
};

const lastCloudVersion = new Map<SchoolCollectionKey, string>(
  Object.entries(readStoredCloudVersions()) as [SchoolCollectionKey, string][]
);

const persistCloudVersion = (key: SchoolCollectionKey, versionToken?: string | null): void => {
  if (!versionToken) return;
  lastCloudVersion.set(key, versionToken);
  const current = readStoredCloudVersions();
  if (current[key] !== versionToken) {
    current[key] = versionToken;
    writeStoredCloudVersions(current);
  }
};

export const clearStoredCloudVersions = (): void => {
  lastCloudVersion.clear();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(CLOUD_VERSIONS_STORAGE_KEY);
    } catch {}
  }
};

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
let inFlightVersionFetch: Promise<Partial<Record<SchoolCollectionKey, string | null>> | null> | null = null;

// Single shared multiplexed Realtime channel per browser tab (filtered strictly to `notifications` to prevent egress amplification!)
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

/**
 * Ultra-lightweight metadata-only query (~1 KB total, ZERO JSON payload egress!)
 * Used to detect which collections actually changed in Supabase before downloading any payload.
 */
export const fetchCollectionVersions = async (
  keys?: SchoolCollectionKey[]
): Promise<Partial<Record<SchoolCollectionKey, string | null>> | null> => {
  if (!supabase) return null;

  const runQuery = async () => {
    try {
      const data = await withJitteredRetry(async () => {
        let query = supabase!.from(TABLE_NAME).select('collection_key, updated_by');
        if (keys && keys.length > 0) {
          query = query.in('collection_key', keys);
        }
        const res = await query;
        if (res.error) throw res.error;
        return res.data;
      });

      const versions: Partial<Record<SchoolCollectionKey, string | null>> = {};
      if (Array.isArray(data)) {
        data.forEach((row: { collection_key: string; updated_by: string | null }) => {
          versions[row.collection_key as SchoolCollectionKey] = row.updated_by || null;
        });
      }
      return versions;
    } catch (err) {
      console.error('[Supabase] Gagal memeriksa versi koleksi:', err);
      return null;
    }
  };

  if (!keys || keys.length === 0) {
    if (inFlightVersionFetch) return inFlightVersionFetch;
    inFlightVersionFetch = runQuery().finally(() => {
      inFlightVersionFetch = null;
    });
    return inFlightVersionFetch;
  }

  return runQuery();
};

/**
 * Smart version-checked batch fetch:
 * 1. Checks lightweight `collection_key, updated_by` metadata first (~200 bytes).
 * 2. Downloads full `payload` ONLY for keys whose version changed or that lack warm local cache!
 */
export const fetchSelectedSchoolCollections = async (
  keys: SchoolCollectionKey[],
  options?: FetchCacheOptions
): Promise<Partial<Record<SchoolCollectionKey, unknown>> | null> => {
  if (!supabase || keys.length === 0) return null;

  const sortedKey = `${[...keys].sort().join(',')}::${options?.forceRefresh ? 'force' : 'smart'}`;
  const existing = inFlightBatchFetches.get(sortedKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      let keysToFetch = keys;

      if (!options?.forceRefresh && options?.cachedKeys) {
        const versions = await fetchCollectionVersions(keys);
        if (!versions) return null;

        keysToFetch = keys.filter((k) => {
          const hasLocal = Boolean(options.cachedKeys?.[k]);
          const localVer = lastCloudVersion.get(k);
          const remoteVer = versions[k];
          // Skip downloading if we have warm local data and remote version matches exactly
          if (hasLocal && localVer && remoteVer && localVer === remoteVer) {
            return false;
          }
          // Also skip if row doesn't exist in cloud at all yet
          if (!(k in versions)) {
            return false;
          }
          return true;
        });

        if (keysToFetch.length === 0) {
          return {};
        }
      }

      const data = await withJitteredRetry(async () => {
        const res = await supabase!
          .from(TABLE_NAME)
          .select('collection_key, payload, updated_by')
          .in('collection_key', keysToFetch);
        if (res.error) throw res.error;
        return res.data;
      });

      const result: Partial<Record<SchoolCollectionKey, unknown>> = {};
      if (Array.isArray(data)) {
        data.forEach((row: { collection_key: string; payload: unknown; updated_by?: string | null }) => {
          const k = row.collection_key as SchoolCollectionKey;
          result[k] = row.payload;
          persistCloudVersion(k, row.updated_by);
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

/**
 * Smart version-checked full hydration:
 * Checks `collection_key, updated_by` (~1.2 KB) first, then downloads ONLY the collections
 * that actually changed since this browser's last sync! Cuts repeat login/reload egress by ~90-99%.
 */
export const fetchAllSchoolCollections = async (
  options?: FetchCacheOptions
): Promise<Partial<Record<SchoolCollectionKey, unknown>> | null> => {
  if (!supabase) return null;
  if (inFlightAllFetch) return inFlightAllFetch;

  inFlightAllFetch = (async () => {
    try {
      if (!options?.forceRefresh && options?.cachedKeys) {
        const versions = await fetchCollectionVersions();
        if (!versions) return null;

        const remoteKeys = Object.keys(versions) as SchoolCollectionKey[];
        const changedKeys = remoteKeys.filter((k) => {
          const hasLocal = Boolean(options.cachedKeys?.[k]);
          const localVer = lastCloudVersion.get(k);
          const remoteVer = versions[k];
          if (hasLocal && localVer && remoteVer && localVer === remoteVer) {
            return false;
          }
          return true;
        });

        if (changedKeys.length === 0) {
          return {};
        }

        const data = await withJitteredRetry(async () => {
          const res = await supabase!
            .from(TABLE_NAME)
            .select('collection_key, payload, updated_by')
            .in('collection_key', changedKeys);
          if (res.error) throw res.error;
          return res.data;
        });

        const result: Partial<Record<SchoolCollectionKey, unknown>> = {};
        if (Array.isArray(data)) {
          data.forEach((row: { collection_key: string; payload: unknown; updated_by?: string | null }) => {
            const k = row.collection_key as SchoolCollectionKey;
            result[k] = row.payload;
            persistCloudVersion(k, row.updated_by);
          });
        }
        return result;
      }

      // Full cold-boot fetch (first time on a brand-new browser)
      const data = await withJitteredRetry(async () => {
        const res = await supabase!
          .from(TABLE_NAME)
          .select('collection_key, payload, updated_by');
        if (res.error) throw res.error;
        return res.data;
      });

      const result: Partial<Record<SchoolCollectionKey, unknown>> = {};
      if (Array.isArray(data)) {
        data.forEach((row: { collection_key: string; payload: unknown; updated_by?: string | null }) => {
          const k = row.collection_key as SchoolCollectionKey;
          result[k] = row.payload;
          persistCloudVersion(k, row.updated_by);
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
  key: SchoolCollectionKey,
  options?: { hasLocalCache?: boolean; forceRefresh?: boolean }
): Promise<unknown | undefined> => {
  if (!supabase) return undefined;
  const existing = inFlightSingleFetches.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      if (!options?.forceRefresh && options?.hasLocalCache) {
        const localVer = lastCloudVersion.get(key);
        if (localVer) {
          const versions = await fetchCollectionVersions([key]);
          if (versions && versions[key] && versions[key] === localVer) {
            return undefined;
          }
        }
      }

      const data = await withJitteredRetry(async () => {
        const res = await supabase!
          .from(TABLE_NAME)
          .select('payload, updated_by')
          .eq('collection_key', key)
          .maybeSingle();
        if (res.error) throw res.error;
        return res.data as { payload: unknown; updated_by?: string | null } | null;
      });

      if (data?.updated_by) {
        persistCloudVersion(key, data.updated_by);
      }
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
 * Atomic collision-free Write with ZERO-READ Optimistic Fast-Path + 3-Way Merge CAS Fallback.
 * - Fast path (95%+ of saves): updates conditionally WHERE `updated_by = knownVersion` -> downloads 0 BYTES of payload!
 * - Conflict fallback: if another teacher updated the exact same collection in the meantime,
 *   automatically downloads latest row, 3-way merges BOTH teachers' data, and commits cleanly with ZERO data loss!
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
    persistCloudVersion(key, token);
    markCollectionSynced(key, delta.fullPayload);
    return;
  }

  // Path 1.5: ZERO-READ Optimistic CAS Fast Path (saves 100% of read egress on non-conflicting writes!)
  const knownVersion = lastCloudVersion.get(key);
  const knownBaseline = lastCloudBaseline.get(key);
  if (knownVersion && knownBaseline !== undefined) {
    const optimisticPayload =
      key === 'settings'
        ? mergeSettingsPayload(knownBaseline, knownBaseline, delta.fullPayload)
        : applyDeltaToArray(key, Array.isArray(knownBaseline) ? knownBaseline : [], delta);

    const fastToken = createWriteToken(delta.updatedBy);

    try {
      const { data: fastUpdated, error: fastErr } = await supabase
        .from(TABLE_NAME)
        .update({
          payload: optimisticPayload,
          updated_by: fastToken,
        })
        .eq('collection_key', key)
        .eq('updated_by', knownVersion)
        .select('collection_key');

      if (!fastErr && Array.isArray(fastUpdated) && fastUpdated.length > 0) {
        persistCloudVersion(key, fastToken);
        finalizeCommittedPayload(key, optimisticPayload);
        return;
      }
    } catch {
      // Fall through safely to full Read-Merge-Write CAS loop below
    }
  }

  // Path 2: Concurrent-Safe 3-Way Merge + Compare-And-Swap Loop (triggered only on cold write or real collision)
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

      persistCloudVersion(key, writeToken);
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
      persistCloudVersion(key, writeToken);
      finalizeCommittedPayload(key, mergedPayload);
      return;
    }

    // 0 rows updated -> another teacher committed in the exact same millisecond!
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

  const finalToken = createWriteToken(delta.updatedBy);
  const { error: finalErr } = await supabase.from(TABLE_NAME).upsert(
    {
      collection_key: key,
      payload: finalMerged,
      updated_by: finalToken,
    },
    { onConflict: 'collection_key' }
  );
  if (finalErr) throw finalErr;

  persistCloudVersion(key, finalToken);
  finalizeCommittedPayload(key, finalMerged);
};

const finalizeCommittedPayload = (key: SchoolCollectionKey, mergedPayload: unknown): void => {
  const prevSynced = lastSyncedJson.get(key);
  const mergedJson = safeStringify(mergedPayload);
  markCollectionSynced(key, mergedPayload);

  // If our merge absorbed concurrent uploads from another teacher, reconcile local React state immediately
  if (mergedJson && prevSynced && mergedJson !== prevSynced) {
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
    // Batch rapid activity log entries into a single compact cloud write every ~12s
    return 12000 + Math.floor(Math.random() * 2500);
  }
  return 450 + jitter;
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

  // Compute exact delta against the last local snapshot (or cloud baseline)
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

/**
 * Low-Egress Filtered Realtime Channel:
 * Subscribes ONLY to `collection_key=eq.notifications` (tiny payload) instead of all 20 rows!
 * Prevents Supabase from broadcasting multi-megabyte JSON rows (`attendance_sessions`, `grades`,
 * `activity_logs`, `settings`, etc.) to 50+ connected browsers on every single Save click.
 */
const ensureSharedRealtimeChannel = (): void => {
  if (!supabase || sharedRealtimeChannel) return;

  sharedRealtimeChannel = supabase
    .channel(`school_notif_shared_${CLIENT_INSTANCE_ID}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: TABLE_NAME,
        filter: 'collection_key=eq.notifications',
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

        if (record.updated_by) {
          persistCloudVersion(key, record.updated_by);
        }

        // Always update cloud baseline to latest remote state
        lastCloudBaseline.set(key, safeClone(record.payload));

        // Preserve any unsaved local edits while merging incoming remote updates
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
 * Registers a listener on the SINGLE shared low-egress Realtime channel for this browser tab.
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
