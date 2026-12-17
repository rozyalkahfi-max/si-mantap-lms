// Server-side Cloudflare D1 multi-row sharding & delta upsert utilities
// Splits high-growth collections into per-record rows in `school_app_items`
// so collections never hit D1's 2 MB single-row limit and concurrent teachers
// can save simultaneously without CAS conflicts.

import { D1Database, D1PreparedStatement } from './cfAuth';

export const SHARDED_MARKER = '{"__sharded":true,"v":1}';

export const SHARDED_COLLECTION_KEYS = new Set<string>([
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

export const PREPEND_COLLECTIONS = new Set<string>([
  'attendance_sessions',
  'violations',
  'counseling',
  'attitudes',
  'picket_journals',
  'notifications',
  'activity_logs',
]);

export const PREPEND_CAPPED_COLLECTIONS: Record<string, number> = {
  notifications: 60,
  activity_logs: 60,
};

const MAX_ROWS_PER_INSERT = 24; // 24 rows * 4 bound params = 96 params (D1 limit: 100)
const MAX_SQL_BYTES_PER_INSERT = 65_000; // Safe margin below D1's 100 KB SQL statement limit
const MAX_KEYS_PER_DELETE = 50; // 50 + 1 bound params (D1 limit: 100)
const MAX_STATEMENTS_PER_BATCH = 40;

const norm = (val: unknown): string => String(val ?? '').trim().toLowerCase();

export function isShardedMarker(payload?: string | null): boolean {
  if (!payload) return false;
  const trimmed = payload.trim();
  if (trimmed === SHARDED_MARKER) return true;
  if (trimmed.startsWith('{"__sharded":true')) return true;
  return false;
}

/**
 * Produces the exact same canonical merge key as `src/utils/collectionMergeEngine.ts`
 * so legacy migrated rows, PUT rows, and PATCH delta rows always share identical keys.
 */
export function getServerRecordItemKey(
  collectionKey: string,
  item: unknown,
  fallbackIndex = 0
): string {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return `idx::${fallbackIndex}`;
  }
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
      return rec.id ? `id::${String(rec.id)}` : `idx::${fallbackIndex}`;
    }

    case 'grades': {
      const stId = String(rec.studentId ?? '').trim();
      const sub = norm(rec.subjectCode);
      const sem = norm(rec.semester);
      const yr = norm(rec.academicYear);
      if (stId && sub) return `grd::${stId}::${sub}::${sem}::${yr}`;
      return rec.id ? `id::${String(rec.id)}` : `idx::${fallbackIndex}`;
    }

    case 'daily_scores': {
      const stId = String(rec.studentId ?? '').trim();
      const sub = norm(rec.subjectCode);
      const dt = String(rec.date ?? '').trim();
      const typ = norm(rec.assessmentType);
      if (stId && sub && dt) return `ds::${stId}::${sub}::${dt}::${typ}`;
      return rec.id ? `id::${String(rec.id)}` : `idx::${fallbackIndex}`;
    }

    case 'attitudes': {
      const stId = String(rec.studentId ?? '').trim();
      const evId = norm(rec.evaluatorId);
      const dt = String(rec.date ?? '').trim();
      if (stId && evId && dt) return `atd::${stId}::${evId}::${dt}`;
      return rec.id ? `id::${String(rec.id)}` : `idx::${fallbackIndex}`;
    }

    case 'classes': {
      const cid = norm(rec.classId);
      return cid ? `cls::${cid}` : `idx::${fallbackIndex}`;
    }

    case 'subjects': {
      const code = norm(rec.code);
      return code ? `sub::${code}` : `idx::${fallbackIndex}`;
    }

    case 'users': {
      const uname = norm(rec.username);
      if (uname) return `usr::${uname}`;
      return rec.id ? `id::${String(rec.id)}` : `idx::${fallbackIndex}`;
    }

    default: {
      return rec.id ? `id::${String(rec.id)}` : `idx::${fallbackIndex}`;
    }
  }
}

export interface ShardedItemEntry {
  itemKey: string;
  payloadJson: string;
  sortOrder: number;
}

export function buildMultiRowUpsertStatements(
  db: D1Database,
  collectionKey: string,
  entries: ShardedItemEntry[],
  overwriteSortOrder = false
): D1PreparedStatement[] {
  if (entries.length === 0) return [];

  // Deduplicate by itemKey (latest wins)
  const dedupedMap = new Map<string, ShardedItemEntry>();
  for (const entry of entries) {
    if (!entry.itemKey) continue;
    dedupedMap.set(entry.itemKey, entry);
  }
  const deduped = Array.from(dedupedMap.values());
  if (deduped.length === 0) return [];

  const statements: D1PreparedStatement[] = [];
  let chunk: ShardedItemEntry[] = [];
  let chunkBytes = 0;

  const flushChunk = () => {
    if (chunk.length === 0) return;
    const placeholders = chunk.map(() => '(?, ?, ?, ?, CURRENT_TIMESTAMP)').join(', ');
    const params: unknown[] = [];
    for (const row of chunk) {
      params.push(collectionKey, row.itemKey, row.payloadJson, row.sortOrder);
    }
    const onConflictSet = overwriteSortOrder
      ? 'payload = excluded.payload, sort_order = excluded.sort_order, updated_at = CURRENT_TIMESTAMP'
      : 'payload = excluded.payload, updated_at = CURRENT_TIMESTAMP';

    statements.push(
      db
        .prepare(
          `INSERT INTO school_app_items (collection_key, item_key, payload, sort_order, updated_at)
           VALUES ${placeholders}
           ON CONFLICT(collection_key, item_key) DO UPDATE SET ${onConflictSet}`
        )
        .bind(...params)
    );
    chunk = [];
    chunkBytes = 0;
  };

  for (const entry of deduped) {
    const entryBytes = entry.payloadJson.length + entry.itemKey.length + 32;
    if (
      chunk.length >= MAX_ROWS_PER_INSERT ||
      (chunk.length > 0 && chunkBytes + entryBytes > MAX_SQL_BYTES_PER_INSERT)
    ) {
      flushChunk();
    }
    chunk.push(entry);
    chunkBytes += entryBytes;
  }
  flushChunk();

  return statements;
}

export function buildMultiRowDeleteStatements(
  db: D1Database,
  collectionKey: string,
  itemKeys: string[]
): D1PreparedStatement[] {
  const uniqueKeys = Array.from(new Set(itemKeys.map((k) => String(k || '').trim()).filter(Boolean)));
  if (uniqueKeys.length === 0) return [];

  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < uniqueKeys.length; i += MAX_KEYS_PER_DELETE) {
    const slice = uniqueKeys.slice(i, i + MAX_KEYS_PER_DELETE);
    const placeholders = slice.map(() => '?').join(', ');
    statements.push(
      db
        .prepare(
          `DELETE FROM school_app_items WHERE collection_key = ? AND item_key IN (${placeholders})`
        )
        .bind(collectionKey, ...slice)
    );
  }
  return statements;
}

export function buildCapEnforcementStatement(
  db: D1Database,
  collectionKey: string
): D1PreparedStatement | null {
  const maxCap = PREPEND_CAPPED_COLLECTIONS[collectionKey];
  if (!maxCap) return null;
  return db
    .prepare(
      `DELETE FROM school_app_items
       WHERE collection_key = ?
         AND item_key NOT IN (
           SELECT item_key FROM school_app_items
           WHERE collection_key = ?
           ORDER BY sort_order ASC
           LIMIT ?
         )`
    )
    .bind(collectionKey, collectionKey, maxCap);
}

export async function executeBatchedStatements(
  db: D1Database,
  statements: D1PreparedStatement[]
): Promise<void> {
  if (statements.length === 0) return;
  for (let i = 0; i < statements.length; i += MAX_STATEMENTS_PER_BATCH) {
    const batchSlice = statements.slice(i, i + MAX_STATEMENTS_PER_BATCH);
    await db.batch(batchSlice);
  }
}

/**
 * Lazily migrates an existing single-row JSON array in `school_app_store` into
 * per-record rows in `school_app_items` with zero data loss.
 */
export async function ensureCollectionMigratedToItems(
  db: D1Database,
  collectionKey: string
): Promise<void> {
  if (!SHARDED_COLLECTION_KEYS.has(collectionKey)) return;

  const existing = await db
    .prepare('SELECT payload, updated_by FROM school_app_store WHERE collection_key = ?')
    .bind(collectionKey)
    .first<{ payload: string; updated_by: string | null }>();

  if (!existing) return;
  if (isShardedMarker(existing.payload)) return;

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(existing.payload);
  } catch {
    parsed = null;
  }

  const items = Array.isArray(parsed) ? parsed : [];
  const entries: ShardedItemEntry[] = items.map((item, idx) => ({
    itemKey: getServerRecordItemKey(collectionKey, item, idx),
    payloadJson: JSON.stringify(item),
    sortOrder: idx,
  }));

  const stmts: D1PreparedStatement[] = [
    ...buildMultiRowUpsertStatements(db, collectionKey, entries, true),
    db
      .prepare(
        `UPDATE school_app_store
         SET payload = ?, updated_at = CURRENT_TIMESTAMP
         WHERE collection_key = ?`
      )
      .bind(SHARDED_MARKER, collectionKey),
  ];

  await executeBatchedStatements(db, stmts);
}

/**
 * Reads all sharded rows for a collection and joins them directly into a JSON array string
 * without redundant JSON.parse + JSON.stringify cycles.
 */
export async function readShardedCollectionJsonArray(
  db: D1Database,
  collectionKey: string
): Promise<string> {
  const { results } = await db
    .prepare(
      `SELECT payload FROM school_app_items
       WHERE collection_key = ?
       ORDER BY sort_order ASC`
    )
    .bind(collectionKey)
    .all<{ payload: string }>();

  if (!results || results.length === 0) return '[]';
  return `[${results.map((r) => r.payload).join(',')}]`;
}

/**
 * Fully replaces a sharded collection's rows (used for admin replace_all / restore / initial bulk import).
 */
export async function replaceShardedCollection(
  db: D1Database,
  collectionKey: string,
  items: unknown[],
  updatedBy: string
): Promise<void> {
  const cap = PREPEND_CAPPED_COLLECTIONS[collectionKey];
  const bounded = cap && items.length > cap ? items.slice(0, cap) : items;

  const entries: ShardedItemEntry[] = bounded.map((item, idx) => ({
    itemKey: getServerRecordItemKey(collectionKey, item, idx),
    payloadJson: JSON.stringify(item),
    sortOrder: idx,
  }));

  const stmts: D1PreparedStatement[] = [
    db.prepare('DELETE FROM school_app_items WHERE collection_key = ?').bind(collectionKey),
    ...buildMultiRowUpsertStatements(db, collectionKey, entries, true),
    db
      .prepare(
        `INSERT INTO school_app_store (collection_key, payload, updated_by, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(collection_key) DO UPDATE SET
           payload = excluded.payload,
           updated_by = excluded.updated_by,
           updated_at = CURRENT_TIMESTAMP`
      )
      .bind(collectionKey, SHARDED_MARKER, updatedBy),
  ];

  await executeBatchedStatements(db, stmts);
}

/**
 * Applies incremental per-item upserts & deletes directly to `school_app_items`
 * with zero full-collection serialization and zero concurrent teacher CAS collisions!
 */
export async function patchShardedCollection(params: {
  db: D1Database;
  collectionKey: string;
  upserts: Array<{ item_key?: string; item: unknown }>;
  deletes: string[];
  updatedBy: string;
  baseSortOrder?: number;
}): Promise<void> {
  const { db, collectionKey, upserts, deletes, updatedBy, baseSortOrder } = params;

  // Ensure any pre-existing legacy single-row data is migrated before applying delta
  await ensureCollectionMigratedToItems(db, collectionKey);

  const isPrepend = PREPEND_COLLECTIONS.has(collectionKey);
  const nowBase = Date.now() * 100;
  const hasExplicitOrder = typeof baseSortOrder === 'number' && Number.isFinite(baseSortOrder);

  const entries: ShardedItemEntry[] = upserts.map((u, idx) => {
    const itemKey =
      (typeof u.item_key === 'string' && u.item_key.trim()) ||
      getServerRecordItemKey(collectionKey, u.item, idx);
    // If explicit baseSortOrder is given (chunked restore/import), preserve exact original order.
    // Otherwise: prepend collections get smaller negative sort_order so newest appear first;
    // append collections get larger positive sort_order so newest appear at the end.
    const sortOrder = hasExplicitOrder
      ? baseSortOrder + idx
      : isPrepend
      ? -(nowBase + (upserts.length - idx))
      : nowBase + idx;
    return {
      itemKey,
      payloadJson: JSON.stringify(u.item),
      sortOrder,
    };
  });

  const stmts: D1PreparedStatement[] = [
    ...buildMultiRowDeleteStatements(db, collectionKey, deletes),
    ...buildMultiRowUpsertStatements(db, collectionKey, entries, hasExplicitOrder),
  ];

  const capStmt = buildCapEnforcementStatement(db, collectionKey);
  if (capStmt) stmts.push(capStmt);

  stmts.push(
    db
      .prepare(
        `INSERT INTO school_app_store (collection_key, payload, updated_by, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(collection_key) DO UPDATE SET
           payload = excluded.payload,
           updated_by = excluded.updated_by,
           updated_at = CURRENT_TIMESTAMP`
      )
      .bind(collectionKey, SHARDED_MARKER, updatedBy)
  );

  await executeBatchedStatements(db, stmts);
}
