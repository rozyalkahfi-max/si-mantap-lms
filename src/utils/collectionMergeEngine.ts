import type { SchoolCollectionKey } from '../lib/supabase';

export interface CollectionDelta {
  /** Items added or updated locally by this client since the last synced cloud baseline */
  upserts: Map<string, Record<string, unknown>>;
  /** Canonical merge keys explicitly deleted by this client since the last synced cloud baseline */
  deletes: Set<string>;
  /** Full replacement flag (used ONLY for explicit admin bulk resets, clear-all, restore backup, or replace imports) */
  replaceAll: boolean;
  /** Full snapshot fallback when replaceAll === true or for object collections (settings) */
  fullPayload?: unknown;
  /** Latest non-empty actor label */
  updatedBy: string;
}

const norm = (val: unknown): string => String(val ?? '').trim().toLowerCase();

/**
 * Generates collision-proof unique IDs safe when 51+ users click Save at the exact same millisecond.
 */
export function generateUniqueRecordId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : `${Math.random().toString(36).slice(2, 8)}${Math.random().toString(36).slice(2, 6)}`;
  return `${prefix}_${Date.now()}_${rand}`;
}

/**
 * Returns a canonical business/identity merge key for any record in a school collection.
 * Records from different teachers/classes/subjects produce disjoint keys so concurrent uploads
 * merge side-by-side without overwriting one another.
 */
export function getRecordMergeKey(
  collectionKey: SchoolCollectionKey,
  item: unknown
): string | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const rec = item as Record<string, unknown>;

  switch (collectionKey) {
    case 'attendance_sessions': {
      const schId = String(rec.scheduleId ?? '').trim();
      const dt = String(rec.date ?? '').trim();
      if (schId && dt) return `att::${schId}::${dt}`;
      const cls = norm(rec.classId);
      const sub = norm(rec.subjectCode);
      const per = String(rec.period ?? '').trim();
      if (cls && sub && dt && per) return `att::${cls}::${sub}::${dt}::${per}`;
      return rec.id ? `id::${String(rec.id)}` : null;
    }

    case 'grades': {
      const stId = String(rec.studentId ?? '').trim();
      const sub = norm(rec.subjectCode);
      const sem = norm(rec.semester);
      const yr = norm(rec.academicYear);
      if (stId && sub) return `grd::${stId}::${sub}::${sem}::${yr}`;
      return rec.id ? `id::${String(rec.id)}` : null;
    }

    case 'daily_scores': {
      const stId = String(rec.studentId ?? '').trim();
      const sub = norm(rec.subjectCode);
      const dt = String(rec.date ?? '').trim();
      const typ = norm(rec.assessmentType);
      if (stId && sub && dt) return `ds::${stId}::${sub}::${dt}::${typ}`;
      return rec.id ? `id::${String(rec.id)}` : null;
    }

    case 'attitudes': {
      const stId = String(rec.studentId ?? '').trim();
      const evId = norm(rec.evaluatorId);
      const dt = String(rec.date ?? '').trim();
      if (stId && evId && dt) return `atd::${stId}::${evId}::${dt}`;
      return rec.id ? `id::${String(rec.id)}` : null;
    }

    case 'classes': {
      const cid = norm(rec.classId);
      return cid ? `cls::${cid}` : null;
    }

    case 'subjects': {
      const code = norm(rec.code);
      return code ? `sub::${code}` : null;
    }

    case 'users': {
      const uname = norm(rec.username);
      if (uname) return `usr::${uname}`;
      return rec.id ? `id::${String(rec.id)}` : null;
    }

    default: {
      return rec.id ? `id::${String(rec.id)}` : null;
    }
  }
}

const safeJson = (val: unknown): string => {
  try {
    return JSON.stringify(val);
  } catch {
    return '';
  }
};

/**
 * Computes exact per-record delta (added/updated items + explicitly deleted keys)
 * between the last known baseline array and the new local array.
 */
export function computeArrayDelta(
  collectionKey: SchoolCollectionKey,
  baselineArray: unknown[],
  nextArray: unknown[],
  updatedBy: string
): CollectionDelta {
  const baseMap = new Map<string, string>();
  baselineArray.forEach((item) => {
    const k = getRecordMergeKey(collectionKey, item);
    if (k) baseMap.set(k, safeJson(item));
  });

  const upserts = new Map<string, Record<string, unknown>>();
  const nextKeys = new Set<string>();

  nextArray.forEach((item) => {
    const k = getRecordMergeKey(collectionKey, item);
    if (!k) return;
    nextKeys.add(k);
    const nextStr = safeJson(item);
    const prevStr = baseMap.get(k);
    if (prevStr !== nextStr) {
      upserts.set(k, item as Record<string, unknown>);
    }
  });

  const deletes = new Set<string>();
  baseMap.forEach((_prevStr, k) => {
    if (!nextKeys.has(k)) {
      deletes.add(k);
    }
  });

  return {
    upserts,
    deletes,
    replaceAll: false,
    updatedBy,
  };
}

/**
 * Merges a newer delta into an existing pending delta so rapid local edits accumulate cleanly
 * without losing any earlier unsynced changes.
 */
export function combineDeltas(
  collectionKey: SchoolCollectionKey,
  existing: CollectionDelta | undefined,
  incoming: CollectionDelta
): CollectionDelta {
  if (!existing || incoming.replaceAll) {
    return {
      upserts: new Map(incoming.upserts),
      deletes: new Set(incoming.deletes),
      replaceAll: incoming.replaceAll,
      fullPayload: incoming.fullPayload,
      updatedBy: incoming.updatedBy,
    };
  }

  if (existing.replaceAll) {
    // Previous edit was a full replacement; apply incoming incremental edits on top of fullPayload
    const mergedFull = Array.isArray(existing.fullPayload)
      ? applyDeltaToArray(collectionKey, existing.fullPayload, incoming)
      : incoming.fullPayload ?? existing.fullPayload;
    return {
      upserts: new Map(),
      deletes: new Set(),
      replaceAll: true,
      fullPayload: mergedFull,
      updatedBy: incoming.updatedBy,
    };
  }

  const upserts = new Map(existing.upserts);
  const deletes = new Set(existing.deletes);

  incoming.deletes.forEach((k) => {
    upserts.delete(k);
    deletes.add(k);
  });

  incoming.upserts.forEach((val, k) => {
    deletes.delete(k);
    upserts.set(k, val);
  });

  return {
    upserts,
    deletes,
    replaceAll: false,
    fullPayload: incoming.fullPayload,
    updatedBy: incoming.updatedBy,
  };
}

/**
 * Collections that prepend newest items at the front and have a bounded max length.
 */
const PREPEND_CAPPED_COLLECTIONS: Partial<Record<SchoolCollectionKey, number>> = {
  notifications: 150,
  activity_logs: 100,
};

const PREPEND_COLLECTIONS = new Set<SchoolCollectionKey>([
  'attendance_sessions',
  'violations',
  'counseling',
  'attitudes',
  'picket_journals',
  'notifications',
  'activity_logs',
]);

/**
 * 3-way merge: starts from the authoritative remote/cloud array, deletes ONLY keys explicitly
 * deleted by this client, and upserts ONLY items created/updated by this client.
 * Concurrent uploads from other teachers in `remoteArray` are 100% preserved!
 */
export function applyDeltaToArray(
  collectionKey: SchoolCollectionKey,
  remoteArray: unknown[],
  delta: CollectionDelta
): unknown[] {
  if (delta.replaceAll && Array.isArray(delta.fullPayload)) {
    return delta.fullPayload;
  }

  const orderedKeys: string[] = [];
  const mergedMap = new Map<string, unknown>();
  const unkeyed: unknown[] = [];

  // 1. Keep all remote records except those explicitly deleted by this client
  remoteArray.forEach((item) => {
    const k = getRecordMergeKey(collectionKey, item);
    if (!k) {
      unkeyed.push(item);
      return;
    }
    if (delta.deletes.has(k)) return;
    if (!mergedMap.has(k)) {
      orderedKeys.push(k);
    }
    mergedMap.set(k, item);
  });

  // 2. Apply this client's upserts (update in-place if key exists, or insert new)
  const newKeys: string[] = [];
  delta.upserts.forEach((item, k) => {
    if (mergedMap.has(k)) {
      if (collectionKey === 'users') {
        // Never wipe out another user's credentials during merge
        const prevUser = mergedMap.get(k) as Record<string, unknown>;
        mergedMap.set(k, {
          ...prevUser,
          ...item,
          passwordHash: item.passwordHash || prevUser.passwordHash,
        });
      } else {
        mergedMap.set(k, item);
      }
    } else {
      newKeys.push(k);
      mergedMap.set(k, item);
    }
  });

  // 3. Preserve chronological order (newest-first for journals/sessions/notifications/logs, append for master lists)
  const finalKeys = PREPEND_COLLECTIONS.has(collectionKey)
    ? [...newKeys, ...orderedKeys]
    : [...orderedKeys, ...newKeys];

  let result = [...finalKeys.map((k) => mergedMap.get(k)), ...unkeyed];

  // 4. Enforce safe caps for bounded operational streams
  const maxCap = PREPEND_CAPPED_COLLECTIONS[collectionKey];
  if (maxCap && result.length > maxCap) {
    result = result.slice(0, maxCap);
  }

  return result;
}

/**
 * Shallow-safe object merge for `settings` collection so two admins editing different settings
 * don't overwrite unrelated fields.
 */
export function mergeSettingsPayload(
  remoteSettings: unknown,
  baselineSettings: unknown,
  localSettings: unknown
): Record<string, unknown> {
  const remoteObj =
    remoteSettings && typeof remoteSettings === 'object' && !Array.isArray(remoteSettings)
      ? (remoteSettings as Record<string, unknown>)
      : {};
  const baseObj =
    baselineSettings && typeof baselineSettings === 'object' && !Array.isArray(baselineSettings)
      ? (baselineSettings as Record<string, unknown>)
      : {};
  const localObj =
    localSettings && typeof localSettings === 'object' && !Array.isArray(localSettings)
      ? (localSettings as Record<string, unknown>)
      : {};

  const merged: Record<string, unknown> = { ...remoteObj };
  Object.keys(localObj).forEach((field) => {
    if (safeJson(localObj[field]) !== safeJson(baseObj[field])) {
      merged[field] = localObj[field];
    }
  });
  return merged;
}
