import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  CollectionDelta,
  applyDeltaToArray,
  combineDeltas,
  computeArrayDelta,
  getRecordMergeKey,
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

export interface CloudflareBackendStatus {
  active: boolean;
  needsAdminSetup: boolean;
  adminConfiguredByEnv: boolean;
  authenticated?: boolean;
  account?: Record<string, unknown> | null;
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

// ==================== CLOUDFLARE D1 RUNTIME STATE & IN-MEMORY BEARER TOKEN ====================
let cloudflareActive = false;
let cloudflareStatusPromise: Promise<CloudflareBackendStatus> | null = null;
// Security: Bearer token lives strictly in JS memory (never localStorage/sessionStorage).
// On browser reload, authentication is restored via the HttpOnly `simantap_session` cookie
// (`cloudflareSessionAuthenticated === true`), so cloud sync must remain active even when
// `inMemoryCloudToken` is null.
let inMemoryCloudToken: string | null = null;
let cloudflareSessionAuthenticated = false;

export const setCloudAuthToken = (token: string | null): void => {
  inMemoryCloudToken = token;
  if (token) {
    cloudflareSessionAuthenticated = true;
  }
};

export const setCloudSessionAuthenticated = (authenticated: boolean): void => {
  cloudflareSessionAuthenticated = authenticated;
  if (!authenticated) {
    inMemoryCloudToken = null;
  }
};

export const getCloudAuthToken = (): string | null => inMemoryCloudToken;

export const isCloudflareD1Active = (): boolean => cloudflareActive;

export const isCloudBackendConfigured = (): boolean => cloudflareActive || isSupabaseConfigured;

export const detectCloudflareBackend = async (): Promise<CloudflareBackendStatus> => {
  if (cloudflareStatusPromise) return cloudflareStatusPromise;

  cloudflareStatusPromise = (async () => {
    if (typeof window === 'undefined') {
      return { active: false, needsAdminSetup: false, adminConfiguredByEnv: false };
    }
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const res = await fetch('/api/auth/status', {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        cloudflareActive = false;
        return { active: false, needsAdminSetup: false, adminConfiguredByEnv: false };
      }

      const data = (await res.json()) as {
        ok?: boolean;
        backend?: string;
        needsAdminSetup?: boolean;
        adminConfiguredByEnv?: boolean;
        authenticated?: boolean;
        account?: Record<string, unknown> | null;
      };

      if (data?.ok && data.backend === 'cloudflare_d1') {
        cloudflareActive = true;
        cloudflareSessionAuthenticated = Boolean(data.authenticated);
        return {
          active: true,
          needsAdminSetup: Boolean(data.needsAdminSetup),
          adminConfiguredByEnv: Boolean(data.adminConfiguredByEnv),
          authenticated: Boolean(data.authenticated),
          account: data.account || null,
        };
      }
    } catch {
      // Not deployed on Cloudflare Pages Functions (or local preview) -> keep Supabase/local fallback
    }
    cloudflareActive = false;
    cloudflareSessionAuthenticated = false;
    return { active: false, needsAdminSetup: false, adminConfiguredByEnv: false };
  })();

  return cloudflareStatusPromise;
};

export const cloudflareLogin = async (
  identifier: string,
  password: string
): Promise<{ ok: boolean; token?: string; account?: Record<string, unknown>; error?: string }> => {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });
    const data = (await res.json().catch(() => null)) as
      | { ok?: boolean; token?: string; account?: Record<string, unknown>; error?: string }
      | null;
    if (res.ok && data?.ok && data.token && data.account) {
      setCloudAuthToken(data.token);
      return { ok: true, token: data.token, account: data.account };
    }
    return { ok: false, error: data?.error || 'Email/username atau kata sandi salah.' };
  } catch {
    return { ok: false, error: 'Gagal menghubungi server Cloudflare. Periksa koneksi internet Anda.' };
  }
};

export const cloudflareSetupAdmin = async (
  email: string,
  password: string,
  name: string
): Promise<{ ok: boolean; token?: string; account?: Record<string, unknown>; error?: string }> => {
  try {
    const res = await fetch('/api/auth/setup', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email, password, name }),
    });
    const data = (await res.json().catch(() => null)) as
      | { ok?: boolean; token?: string; account?: Record<string, unknown>; error?: string }
      | null;
    if (res.ok && data?.ok && data.token && data.account) {
      setCloudAuthToken(data.token);
      return { ok: true, token: data.token, account: data.account };
    }
    return { ok: false, error: data?.error || 'Gagal membuat akun Admin awal.' };
  } catch {
    return { ok: false, error: 'Gagal menghubungi server Cloudflare saat setup Admin.' };
  }
};

export const cloudflareLogout = async (): Promise<void> => {
  setCloudSessionAuthenticated(false);
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
  } catch {
    // Ignore network errors on logout
  }
};

const cfAuthHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (inMemoryCloudToken) {
    headers['Authorization'] = `Bearer ${inMemoryCloudToken}`;
  }
  return headers;
};

// ==================== LEGACY SUPABASE CLIENT (FALLBACK WHEN NOT ON CLOUDFLARE) ====================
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
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv_${(hash >>> 0).toString(16).padStart(8, '0')}`;
};

const CLIENT_INSTANCE_ID = `cli_${Math.random().toString(36).slice(2, 10)}`;

// Persistent cloud version fingerprints (`updated_by` tokens) per collection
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
const inFlightWrites = new Set<SchoolCollectionKey>();
const failedOutboxKeys = new Set<SchoolCollectionKey>();

export const hasPendingCollectionSync = (key: SchoolCollectionKey): boolean =>
  pendingDeltas.has(key) ||
  pendingTimers.has(key) ||
  inFlightWrites.has(key) ||
  failedOutboxKeys.has(key);

// In-flight read deduplication
let inFlightAllFetch: Promise<Partial<Record<SchoolCollectionKey, unknown>> | null> | null = null;
const inFlightSingleFetches = new Map<SchoolCollectionKey, Promise<unknown | undefined>>();
const inFlightBatchFetches = new Map<string, Promise<Partial<Record<SchoolCollectionKey, unknown>> | null>>();
let inFlightVersionFetch: Promise<Partial<Record<SchoolCollectionKey, string | null>> | null> | null = null;

// Single shared multiplexed Realtime channel (Supabase fallback only)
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
      console.error(`[CloudSync] Listener error on "${key}":`, err);
    }
  });
};

export const markCollectionSynced = (key: SchoolCollectionKey, payload: unknown): void => {
  const cloned = safeClone(payload);
  lastCloudBaseline.set(key, cloned);
  if (!pendingDeltas.has(key)) {
    const json = safeStringify(payload);
    if (json) {
      lastSyncedJson.set(key, json);
    }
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

// ==================== INTERNAL CLOUD TRANSPORT ABSTRACTION (CF D1 OR SUPABASE) ====================
const cfFetchRows = async (
  keys?: SchoolCollectionKey[]
): Promise<{ collection_key: string; payload: unknown; updated_by: string | null }[]> => {
  const qs = new URLSearchParams({ mode: 'data' });
  if (keys && keys.length > 0) qs.set('keys', keys.join(','));
  const res = await fetch(`/api/store?${qs.toString()}`, {
    method: 'GET',
    credentials: 'same-origin',
    headers: cfAuthHeaders(),
  });
  if (!res.ok) {
    const err = new Error(`Cloudflare D1 GET failed (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const data = (await res.json()) as {
    ok?: boolean;
    rows?: { collection_key: string; payload: unknown; updated_by: string | null }[];
  };
  return Array.isArray(data.rows) ? data.rows : [];
};

const cfFetchVersions = async (
  keys?: SchoolCollectionKey[]
): Promise<Partial<Record<SchoolCollectionKey, string | null>>> => {
  const qs = new URLSearchParams({ mode: 'versions' });
  if (keys && keys.length > 0) qs.set('keys', keys.join(','));
  const res = await fetch(`/api/store?${qs.toString()}`, {
    method: 'GET',
    credentials: 'same-origin',
    headers: cfAuthHeaders(),
  });
  if (!res.ok) {
    const err = new Error(`Cloudflare D1 versions failed (${res.status})`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  const data = (await res.json()) as {
    ok?: boolean;
    versions?: Partial<Record<SchoolCollectionKey, string | null>>;
  };
  return data.versions || {};
};

const CF_SHARDED_COLLECTIONS = new Set<SchoolCollectionKey>([
  'attendance_sessions',
  'daily_scores',
  'grades',
  'violations',
  'counseling',
  'attitudes',
  'picket_journals',
  'students',
  'schedules',
  'notifications',
  'activity_logs',
]);

// Safe items-per-request chunk size (320 items / 24 rows per SQL = ~14 SQL queries << 50 D1 Free limit)
const CF_SHARD_CHUNK_SIZE = 320;

const cfPutRow = async (body: {
  collection_key: SchoolCollectionKey;
  payload: unknown;
  updated_by: string;
  expected_updated_by?: string | null;
  replace_all?: boolean;
  upsert?: boolean;
}): Promise<{ updated: boolean }> => {
  const res = await fetch('/api/store', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: {
      ...cfAuthHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = new Error(`Cloudflare D1 PUT failed (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const data = (await res.json()) as { ok?: boolean; updated?: boolean };
  return { updated: Boolean(data.updated) };
};

const cfPatchItems = async (body: {
  collection_key: SchoolCollectionKey;
  upserts: Array<{ item_key: string; item: unknown }>;
  deletes: string[];
  updated_by: string;
  base_sort_order?: number;
}): Promise<{ updated: boolean }> => {
  const res = await fetch('/api/store', {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: {
      ...cfAuthHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = new Error(`Cloudflare D1 PATCH failed (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const data = (await res.json()) as { ok?: boolean; updated?: boolean };
  return { updated: Boolean(data.updated) };
};

/**
 * Ultra-lightweight metadata-only query (~1 KB total, ZERO JSON payload egress!)
 */
export const fetchCollectionVersions = async (
  keys?: SchoolCollectionKey[]
): Promise<Partial<Record<SchoolCollectionKey, string | null>> | null> => {
  if (!cloudflareActive && !supabase) return null;

  const runQuery = async () => {
    try {
      if (cloudflareActive) {
        return await withJitteredRetry(() => cfFetchVersions(keys));
      }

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
      console.error('[CloudSync] Gagal memeriksa versi koleksi:', err);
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
 * Smart version-checked batch fetch: downloads ONLY collections that changed since last sync.
 */
export const fetchSelectedSchoolCollections = async (
  keys: SchoolCollectionKey[],
  options?: FetchCacheOptions
): Promise<Partial<Record<SchoolCollectionKey, unknown>> | null> => {
  if ((!cloudflareActive && !supabase) || keys.length === 0) return null;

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
          if (hasLocal && localVer && remoteVer && localVer === remoteVer) {
            return false;
          }
          if (!(k in versions)) {
            return false;
          }
          return true;
        });

        if (keysToFetch.length === 0) {
          return {};
        }
      }

      const rows = cloudflareActive
        ? await withJitteredRetry(() => cfFetchRows(keysToFetch))
        : await withJitteredRetry(async () => {
            const res = await supabase!
              .from(TABLE_NAME)
              .select('collection_key, payload, updated_by')
              .in('collection_key', keysToFetch);
            if (res.error) throw res.error;
            return (res.data || []) as {
              collection_key: string;
              payload: unknown;
              updated_by: string | null;
            }[];
          });

      const result: Partial<Record<SchoolCollectionKey, unknown>> = {};
      rows.forEach((row) => {
        const k = row.collection_key as SchoolCollectionKey;
        result[k] = row.payload;
        persistCloudVersion(k, row.updated_by);
      });
      return result;
    } catch (err) {
      console.error('[CloudSync] Gagal memuat koleksi terpilih:', err);
      return null;
    } finally {
      inFlightBatchFetches.delete(sortedKey);
    }
  })();

  inFlightBatchFetches.set(sortedKey, task);
  return task;
};

/**
 * Smart version-checked full hydration.
 */
export const fetchAllSchoolCollections = async (
  options?: FetchCacheOptions
): Promise<Partial<Record<SchoolCollectionKey, unknown>> | null> => {
  if (!cloudflareActive && !supabase) return null;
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

        const rows = cloudflareActive
          ? await withJitteredRetry(() => cfFetchRows(changedKeys))
          : await withJitteredRetry(async () => {
              const res = await supabase!
                .from(TABLE_NAME)
                .select('collection_key, payload, updated_by')
                .in('collection_key', changedKeys);
              if (res.error) throw res.error;
              return (res.data || []) as {
                collection_key: string;
                payload: unknown;
                updated_by: string | null;
              }[];
            });

        const result: Partial<Record<SchoolCollectionKey, unknown>> = {};
        rows.forEach((row) => {
          const k = row.collection_key as SchoolCollectionKey;
          result[k] = row.payload;
          persistCloudVersion(k, row.updated_by);
        });
        return result;
      }

      const rows = cloudflareActive
        ? await withJitteredRetry(() => cfFetchRows())
        : await withJitteredRetry(async () => {
            const res = await supabase!
              .from(TABLE_NAME)
              .select('collection_key, payload, updated_by');
            if (res.error) throw res.error;
            return (res.data || []) as {
              collection_key: string;
              payload: unknown;
              updated_by: string | null;
            }[];
          });

      const result: Partial<Record<SchoolCollectionKey, unknown>> = {};
      rows.forEach((row) => {
        const k = row.collection_key as SchoolCollectionKey;
        result[k] = row.payload;
        persistCloudVersion(k, row.updated_by);
      });
      return result;
    } catch (err) {
      console.error('[CloudSync] Kesalahan koneksi saat memuat data:', err);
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
  if (!cloudflareActive && !supabase) return undefined;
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

      if (cloudflareActive) {
        const rows = await withJitteredRetry(() => cfFetchRows([key]));
        const match = rows[0];
        if (match?.updated_by) persistCloudVersion(key, match.updated_by);
        return match?.payload;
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
      console.error(`[CloudSync] Kesalahan koneksi pada "${key}":`, err);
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
 * Works identically on both Cloudflare D1 (/api/store) and Supabase.
 */
const commitDeltaAtomically = async (
  key: SchoolCollectionKey,
  delta: CollectionDelta
): Promise<void> => {
  if (!cloudflareActive && !supabase) return;
  if (cloudflareActive && !inMemoryCloudToken && !cloudflareSessionAuthenticated) return;

  const MAX_CAS_ATTEMPTS = 6;

  // Path 0: Cloudflare D1 Sharded Multi-Row Storage (per-record rows in `school_app_items`)
  // Eliminates D1's 2 MB single-row limit and concurrent teacher CAS collisions completely.
  if (cloudflareActive && CF_SHARDED_COLLECTIONS.has(key)) {
    // 0A: Explicit Admin Full-Replacement (Reset Data, Delete All, Restore Backup, Replace Import)
    if (delta.replaceAll && Array.isArray(delta.fullPayload)) {
      const items = delta.fullPayload;
      const finalToken = createWriteToken(delta.updatedBy);

      if (items.length <= CF_SHARD_CHUNK_SIZE) {
        await withJitteredRetry(() =>
          cfPutRow({
            collection_key: key,
            payload: items,
            updated_by: finalToken,
            replace_all: true,
          })
        );
      } else {
        // Clear & write initial slice, then stream remaining slices with deterministic sort order
        const firstSlice = items.slice(0, CF_SHARD_CHUNK_SIZE);
        await withJitteredRetry(() =>
          cfPutRow({
            collection_key: key,
            payload: firstSlice,
            updated_by: createWriteToken(delta.updatedBy),
            replace_all: true,
          })
        );

        for (let offset = CF_SHARD_CHUNK_SIZE; offset < items.length; offset += CF_SHARD_CHUNK_SIZE) {
          const slice = items.slice(offset, offset + CF_SHARD_CHUNK_SIZE);
          const isLast = offset + CF_SHARD_CHUNK_SIZE >= items.length;
          const chunkToken = isLast ? finalToken : createWriteToken(delta.updatedBy);
          await withJitteredRetry(() =>
            cfPatchItems({
              collection_key: key,
              upserts: slice.map((item, idx) => ({
                item_key: getRecordMergeKey(key, item) || `idx::${offset + idx}`,
                item,
              })),
              deletes: [],
              updated_by: chunkToken,
              base_sort_order: offset,
            })
          );
        }
      }

      persistCloudVersion(key, finalToken);
      markCollectionSynced(key, items);
      return;
    }

    // 0B: Incremental Per-Record Delta PATCH (sends ONLY changed/added/deleted records!)
    if (!delta.replaceAll) {
      const upsertEntries = Array.from(delta.upserts.entries()).map(([item_key, item]) => ({
        item_key,
        item,
      }));
      const deleteKeys = Array.from(delta.deletes.values());

      if (upsertEntries.length === 0 && deleteKeys.length === 0) {
        return;
      }

      const finalToken = createWriteToken(delta.updatedBy);

      if (upsertEntries.length <= CF_SHARD_CHUNK_SIZE && deleteKeys.length <= CF_SHARD_CHUNK_SIZE) {
        await withJitteredRetry(() =>
          cfPatchItems({
            collection_key: key,
            upserts: upsertEntries,
            deletes: deleteKeys,
            updated_by: finalToken,
          })
        );
      } else {
        // Chunk large incremental batches (e.g., bulk religion update on 700+ students)
        const totalDeleteChunks = Math.ceil(deleteKeys.length / CF_SHARD_CHUNK_SIZE);
        const totalUpsertChunks = Math.ceil(upsertEntries.length / CF_SHARD_CHUNK_SIZE);

        for (let i = 0; i < totalDeleteChunks; i++) {
          const delSlice = deleteKeys.slice(i * CF_SHARD_CHUNK_SIZE, (i + 1) * CF_SHARD_CHUNK_SIZE);
          const isLastOverall = totalUpsertChunks === 0 && i === totalDeleteChunks - 1;
          await withJitteredRetry(() =>
            cfPatchItems({
              collection_key: key,
              upserts: [],
              deletes: delSlice,
              updated_by: isLastOverall ? finalToken : createWriteToken(delta.updatedBy),
            })
          );
        }

        for (let i = 0; i < totalUpsertChunks; i++) {
          const upSlice = upsertEntries.slice(i * CF_SHARD_CHUNK_SIZE, (i + 1) * CF_SHARD_CHUNK_SIZE);
          const isLastOverall = i === totalUpsertChunks - 1;
          await withJitteredRetry(() =>
            cfPatchItems({
              collection_key: key,
              upserts: upSlice,
              deletes: [],
              updated_by: isLastOverall ? finalToken : createWriteToken(delta.updatedBy),
            })
          );
        }
      }

      const prevBaseline = lastCloudBaseline.get(key);
      const nextBaseline = Array.isArray(prevBaseline)
        ? applyDeltaToArray(key, prevBaseline, delta)
        : Array.isArray(delta.fullPayload)
        ? delta.fullPayload
        : [];

      persistCloudVersion(key, finalToken);
      markCollectionSynced(key, nextBaseline);
      return;
    }
  }

  // Path 1: Explicit Admin Full-Replacement (Reset Data, Delete All, Restore Backup, Mode Replace)
  if (delta.replaceAll && delta.fullPayload !== undefined) {
    const token = createWriteToken(delta.updatedBy);
    await withJitteredRetry(async () => {
      if (cloudflareActive) {
        await cfPutRow({
          collection_key: key,
          payload: delta.fullPayload,
          updated_by: token,
          replace_all: true,
        });
      } else {
        const { error } = await supabase!.from(TABLE_NAME).upsert(
          {
            collection_key: key,
            payload: delta.fullPayload,
            updated_by: token,
          },
          { onConflict: 'collection_key' }
        );
        if (error) throw error;
      }
    });
    persistCloudVersion(key, token);
    markCollectionSynced(key, delta.fullPayload);
    return;
  }

  // Path 1.5: ZERO-READ Optimistic CAS Fast Path
  const knownVersion = lastCloudVersion.get(key);
  const knownBaseline = lastCloudBaseline.get(key);
  if (knownVersion && knownBaseline !== undefined) {
    const optimisticPayload =
      key === 'settings'
        ? mergeSettingsPayload(knownBaseline, knownBaseline, delta.fullPayload)
        : applyDeltaToArray(key, Array.isArray(knownBaseline) ? knownBaseline : [], delta);

    const fastToken = createWriteToken(delta.updatedBy);

    try {
      let didUpdate = false;
      if (cloudflareActive) {
        const res = await cfPutRow({
          collection_key: key,
          payload: optimisticPayload,
          updated_by: fastToken,
          expected_updated_by: knownVersion,
        });
        didUpdate = res.updated;
      } else {
        const { data: fastUpdated, error: fastErr } = await supabase!
          .from(TABLE_NAME)
          .update({
            payload: optimisticPayload,
            updated_by: fastToken,
          })
          .eq('collection_key', key)
          .eq('updated_by', knownVersion)
          .select('collection_key');
        didUpdate = !fastErr && Array.isArray(fastUpdated) && fastUpdated.length > 0;
      }

      if (didUpdate) {
        persistCloudVersion(key, fastToken);
        finalizeCommittedPayload(key, optimisticPayload);
        return;
      }
    } catch {
      // Fall through safely to full Read-Merge-Write CAS loop
    }
  }

  // Path 2: Concurrent-Safe 3-Way Merge + Compare-And-Swap Loop
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
    const remoteRow = await withJitteredRetry(async () => {
      if (cloudflareActive) {
        const rows = await cfFetchRows([key]);
        const r = rows[0];
        return r ? { payload: r.payload, updated_by: r.updated_by } : null;
      }
      const res = await supabase!
        .from(TABLE_NAME)
        .select('payload, updated_by')
        .eq('collection_key', key)
        .maybeSingle();
      if (res.error) throw res.error;
      return res.data as { payload: unknown; updated_by: string | null } | null;
    });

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

    if (!remoteRow) {
      try {
        if (cloudflareActive) {
          await cfPutRow({
            collection_key: key,
            payload: mergedPayload,
            updated_by: writeToken,
            upsert: true,
          });
        } else {
          const { error } = await supabase!.from(TABLE_NAME).upsert(
            {
              collection_key: key,
              payload: mergedPayload,
              updated_by: writeToken,
            },
            { onConflict: 'collection_key' }
          );
          if (error) throw error;
        }
        persistCloudVersion(key, writeToken);
        finalizeCommittedPayload(key, mergedPayload);
        return;
      } catch (err) {
        if (isRetryableError(err) && attempt < MAX_CAS_ATTEMPTS - 1) {
          await sleep(160 * Math.pow(1.6, attempt) + Math.floor(Math.random() * 220));
          continue;
        }
        throw err;
      }
    }

    try {
      let didUpdate = false;
      if (cloudflareActive) {
        const res = await cfPutRow({
          collection_key: key,
          payload: mergedPayload,
          updated_by: writeToken,
          expected_updated_by: remoteRow.updated_by ?? null,
        });
        didUpdate = res.updated;
      } else {
        let updateQuery = supabase!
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
        if (updateErr) throw updateErr;
        didUpdate = Array.isArray(updatedRows) && updatedRows.length > 0;
      }

      if (didUpdate) {
        persistCloudVersion(key, writeToken);
        finalizeCommittedPayload(key, mergedPayload);
        return;
      }
    } catch (err) {
      if (isRetryableError(err) && attempt < MAX_CAS_ATTEMPTS - 1) {
        await sleep(180 * Math.pow(1.7, attempt) + Math.floor(Math.random() * 250));
        continue;
      }
      throw err;
    }

    const conflictDelay = 120 * (attempt + 1) + Math.floor(Math.random() * 280);
    await sleep(conflictDelay);
  }

  // Final safety pass
  const latestPayload = cloudflareActive
    ? (await cfFetchRows([key]))[0]?.payload
    : (
        await supabase!
          .from(TABLE_NAME)
          .select('payload')
          .eq('collection_key', key)
          .maybeSingle()
      ).data?.payload;

  const finalMerged =
    key === 'settings'
      ? mergeSettingsPayload(latestPayload, lastCloudBaseline.get(key), delta.fullPayload)
      : applyDeltaToArray(key, Array.isArray(latestPayload) ? latestPayload : [], delta);

  const finalToken = createWriteToken(delta.updatedBy);
  if (cloudflareActive) {
    await cfPutRow({
      collection_key: key,
      payload: finalMerged,
      updated_by: finalToken,
      upsert: true,
    });
  } else {
    const { error: finalErr } = await supabase!.from(TABLE_NAME).upsert(
      {
        collection_key: key,
        payload: finalMerged,
        updated_by: finalToken,
      },
      { onConflict: 'collection_key' }
    );
    if (finalErr) throw finalErr;
  }

  persistCloudVersion(key, finalToken);
  finalizeCommittedPayload(key, finalMerged);
};

const finalizeCommittedPayload = (key: SchoolCollectionKey, mergedPayload: unknown): void => {
  const prevSynced = lastSyncedJson.get(key);
  const mergedJson = safeStringify(mergedPayload);
  markCollectionSynced(key, mergedPayload);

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
        inFlightWrites.add(key);
        await commitDeltaAtomically(key, delta);
        failedOutboxKeys.delete(key);
      } catch (err) {
        console.error(`[CloudSync] Penundaan sinkronisasi "${key}" (akan dicoba ulang otomatis):`, err);
        const currentPending = pendingDeltas.get(key);
        pendingDeltas.set(key, combineDeltas(key, delta, currentPending || delta));
        failedOutboxKeys.add(key);
      } finally {
        inFlightWrites.delete(key);
      }
    });

  collectionWriteChain.set(key, nextChain);
};

const getDebounceMs = (key: SchoolCollectionKey): number => {
  const jitter = Math.floor(Math.random() * 240);
  if (key === 'activity_logs') {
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
  if (!cloudflareActive && !supabase) return;
  if (cloudflareActive && !inMemoryCloudToken && !cloudflareSessionAuthenticated) return;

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
  if (!cloudflareActive && !supabase) return;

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
 * Low-Egress Filtered Realtime Channel (active only when running on Supabase fallback).
 * On Cloudflare D1, version-checked lightweight polling handles updates cleanly with zero egress limits.
 */
const ensureSharedRealtimeChannel = (): void => {
  if (cloudflareActive || !supabase || sharedRealtimeChannel) return;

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

        if (isOwnWriteToken(record.updated_by)) {
          return;
        }

        const key = record.collection_key as SchoolCollectionKey;
        const incomingJson = safeStringify(record.payload);
        if (!incomingJson) return;

        if (record.updated_by) {
          persistCloudVersion(key, record.updated_by);
        }

        lastCloudBaseline.set(key, safeClone(record.payload));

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

export const subscribeToSchoolStore = (
  onRemoteUpdate: RemoteUpdateListener
): (() => void) => {
  if (!cloudflareActive && !supabase) return () => {};

  remoteListeners.add(onRemoteUpdate);
  if (!cloudflareActive) {
    ensureSharedRealtimeChannel();
  }

  return () => {
    remoteListeners.delete(onRemoteUpdate);
    if (remoteListeners.size === 0) {
      teardownSharedRealtimeChannel();
    }
  };
};
