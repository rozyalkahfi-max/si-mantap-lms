import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';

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

const lastSyncedJson = new Map<SchoolCollectionKey, string>();
const pendingTimers = new Map<SchoolCollectionKey, ReturnType<typeof setTimeout>>();
const pendingPayloads = new Map<
  SchoolCollectionKey,
  { payload: unknown; updatedBy: string }
>();

const safeStringify = (value: unknown): string => {
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
};

export const markCollectionSynced = (key: SchoolCollectionKey, payload: unknown): void => {
  const json = safeStringify(payload);
  if (json) {
    lastSyncedJson.set(key, json);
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

export const fetchAllSchoolCollections = async (): Promise<
  Partial<Record<SchoolCollectionKey, unknown>> | null
> => {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from(TABLE_NAME)
      .select('collection_key, payload');

    if (error) {
      console.error('[Supabase] Gagal memuat koleksi data:', error.message);
      return null;
    }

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
  }
};

export const fetchSingleSchoolCollection = async (
  key: SchoolCollectionKey
): Promise<unknown | undefined> => {
  if (!supabase) return undefined;
  try {
    const { data, error } = await supabase
      .from(TABLE_NAME)
      .select('payload')
      .eq('collection_key', key)
      .maybeSingle();

    if (error) {
      console.error(`[Supabase] Gagal memuat koleksi "${key}":`, error.message);
      return undefined;
    }

    return data?.payload;
  } catch (err) {
    console.error(`[Supabase] Kesalahan koneksi pada "${key}":`, err);
    return undefined;
  }
};

const writeCollectionNow = async (
  key: SchoolCollectionKey,
  payload: unknown,
  updatedBy: string
): Promise<void> => {
  if (!supabase) return;
  try {
    const { error } = await supabase.from(TABLE_NAME).upsert(
      {
        collection_key: key,
        payload,
        updated_by: `${updatedBy || 'system'}::${CLIENT_INSTANCE_ID}`,
      },
      { onConflict: 'collection_key' }
    );

    if (error) {
      console.error(`[Supabase] Gagal menyimpan "${key}":`, error.message);
    }
  } catch (err) {
    console.error(`[Supabase] Kesalahan saat menyimpan "${key}":`, err);
  }
};

export const scheduleCollectionSync = (
  key: SchoolCollectionKey,
  payload: unknown,
  updatedBy = 'system',
  immediate = false
): void => {
  if (!supabase) return;

  const serialized = safeStringify(payload);
  if (!serialized) return;
  if (!immediate && lastSyncedJson.get(key) === serialized) {
    return;
  }

  lastSyncedJson.set(key, serialized);

  const existingTimer = pendingTimers.get(key);
  if (existingTimer) {
    clearTimeout(existingTimer);
    pendingTimers.delete(key);
  }

  if (immediate) {
    pendingPayloads.delete(key);
    void writeCollectionNow(key, payload, updatedBy);
    return;
  }

  pendingPayloads.set(key, { payload, updatedBy });
  const timer = setTimeout(() => {
    pendingTimers.delete(key);
    const pending = pendingPayloads.get(key);
    if (pending) {
      pendingPayloads.delete(key);
      void writeCollectionNow(key, pending.payload, pending.updatedBy);
    }
  }, 350);

  pendingTimers.set(key, timer);
};

export const flushPendingSchoolSync = (): void => {
  if (!supabase || pendingPayloads.size === 0) return;

  pendingTimers.forEach((timer) => clearTimeout(timer));
  pendingTimers.clear();

  const entries = Array.from(pendingPayloads.entries());
  pendingPayloads.clear();

  entries.forEach(([key, item]) => {
    void writeCollectionNow(key, item.payload, item.updatedBy);
  });
};

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    flushPendingSchoolSync();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushPendingSchoolSync();
    }
  });
}

export const subscribeToSchoolStore = (
  onRemoteUpdate: (key: SchoolCollectionKey, payload: unknown) => void
): (() => void) => {
  if (!supabase) return () => {};

  const channel: RealtimeChannel = supabase
    .channel(`school_store_sync_${CLIENT_INSTANCE_ID}_${Math.random().toString(36).slice(2, 6)}`)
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
        if (record.updated_by && record.updated_by.endsWith(`::${CLIENT_INSTANCE_ID}`)) {
          return;
        }

        const key = record.collection_key as SchoolCollectionKey;
        const incomingJson = safeStringify(record.payload);
        if (!incomingJson || lastSyncedJson.get(key) === incomingJson) {
          return;
        }

        lastSyncedJson.set(key, incomingJson);
        onRemoteUpdate(key, record.payload);
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
};
