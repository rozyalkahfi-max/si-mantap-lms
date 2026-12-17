import {
  ADMIN_ONLY_WRITE_KEYS,
  ALLOWED_COLLECTION_KEYS,
  CfPagesContext,
  ensureStoreTable,
  jsonResponse,
  requireAuth,
} from '../../cloudflare/cfAuth';
import {
  SHARDED_COLLECTION_KEYS,
  isShardedMarker,
  patchShardedCollection,
  readShardedCollectionJsonArray,
  replaceShardedCollection,
} from '../../cloudflare/cfStoreSharding';

const sanitizeUsersForNonAdmin = (payload: unknown): unknown => {
  if (!Array.isArray(payload)) return payload;
  return payload.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const { passwordHash: _ph, password: _pw, ...rest } = item as Record<string, unknown>;
    return rest;
  });
};

export const onRequestGet = async (context: CfPagesContext): Promise<Response> => {
  const { request, env } = context;
  if (!env.DB) {
    return jsonResponse({ ok: false, error: 'Binding database D1 (DB) belum terhubung.' }, 503);
  }

  try {
    await ensureStoreTable(env.DB);

    const url = new URL(request.url);
    const mode = url.searchParams.get('mode') === 'versions' ? 'versions' : 'data';
    const rawKeys = (url.searchParams.get('keys') || '').trim();

    const requestedKeys = rawKeys
      ? rawKeys
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean)
      : Array.from(ALLOWED_COLLECTION_KEYS);

    const validKeys = requestedKeys.filter((k) => ALLOWED_COLLECTION_KEYS.has(k));
    if (validKeys.length === 0) {
      return jsonResponse({ ok: false, error: 'Parameter keys tidak valid.' }, 400);
    }

    // Unauthenticated callers may ONLY read `settings` (logo & school name for Login page)
    const isPublicSettingsOnly = validKeys.length === 1 && validKeys[0] === 'settings';
    const authUser = await requireAuth(request, env);

    if (!authUser && !isPublicSettingsOnly) {
      return jsonResponse(
        { ok: false, error: 'Sesi tidak valid. Silakan login terlebih dahulu.' },
        401
      );
    }

    const placeholders = validKeys.map(() => '?').join(', ');

    if (mode === 'versions') {
      const { results } = await env.DB.prepare(
        `SELECT collection_key, updated_by FROM school_app_store WHERE collection_key IN (${placeholders})`
      )
        .bind(...validKeys)
        .all<{ collection_key: string; updated_by: string | null }>();

      const versions: Record<string, string | null> = {};
      results.forEach((row) => {
        versions[row.collection_key] = row.updated_by || null;
      });
      return jsonResponse({ ok: true, versions });
    }

    const { results } = await env.DB.prepare(
      `SELECT collection_key, payload, updated_by FROM school_app_store WHERE collection_key IN (${placeholders})`
    )
      .bind(...validKeys)
      .all<{ collection_key: string; payload: string; updated_by: string | null }>();

    const isAdmin = authUser?.role === 'admin_operator';
    const serializedRows: string[] = [];

    for (const row of results) {
      const key = row.collection_key;
      const updatedByJson = JSON.stringify(row.updated_by || null);

      // Sharded multi-row collections: stitch raw JSON rows with zero parse/stringify CPU overhead
      if (SHARDED_COLLECTION_KEYS.has(key) && isShardedMarker(row.payload)) {
        const rawArrayJson = await readShardedCollectionJsonArray(env.DB, key);
        serializedRows.push(
          `{"collection_key":${JSON.stringify(key)},"payload":${rawArrayJson},"updated_by":${updatedByJson}}`
        );
        continue;
      }

      if (key === 'users' && !isAdmin) {
        let parsedPayload: unknown = null;
        try {
          parsedPayload = JSON.parse(row.payload);
        } catch {
          parsedPayload = null;
        }
        const safeUsers = sanitizeUsersForNonAdmin(parsedPayload);
        serializedRows.push(
          `{"collection_key":${JSON.stringify(key)},"payload":${JSON.stringify(safeUsers)},"updated_by":${updatedByJson}}`
        );
        continue;
      }

      // Non-sharded or legacy (pre-migration) row
      const trimmed = (row.payload || '').trim();
      let safePayloadJson = 'null';
      if (trimmed) {
        try {
          // Validate JSON only if small or non-sharded; for legacy large arrays check outer brackets first
          if ((trimmed.startsWith('[') && trimmed.endsWith(']')) || (trimmed.startsWith('{') && trimmed.endsWith('}'))) {
            safePayloadJson = trimmed;
          } else {
            safePayloadJson = JSON.stringify(JSON.parse(trimmed));
          }
        } catch {
          safePayloadJson = 'null';
        }
      }

      serializedRows.push(
        `{"collection_key":${JSON.stringify(key)},"payload":${safePayloadJson},"updated_by":${updatedByJson}}`
      );
    }

    return new Response(`{"ok":true,"rows":[${serializedRows.join(',')}]}`, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('[CF D1] Store GET error:', err);
    return jsonResponse({ ok: false, error: 'Gagal membaca data dari Cloudflare D1.' }, 500);
  }
};

export const onRequestPut = async (context: CfPagesContext): Promise<Response> => {
  const { request, env } = context;
  if (!env.DB) {
    return jsonResponse({ ok: false, error: 'Binding database D1 (DB) belum terhubung.' }, 503);
  }

  try {
    const authUser = await requireAuth(request, env);
    if (!authUser) {
      return jsonResponse(
        { ok: false, error: 'Akses ditolak. Silakan login kembali.' },
        401
      );
    }

    await ensureStoreTable(env.DB);

    const body = (await request.json().catch(() => null)) as
      | {
          collection_key?: string;
          payload?: unknown;
          updated_by?: string;
          expected_updated_by?: string | null;
          replace_all?: boolean;
          upsert?: boolean;
        }
      | null;

    const collectionKey = String(body?.collection_key || '').trim();
    if (!ALLOWED_COLLECTION_KEYS.has(collectionKey)) {
      return jsonResponse({ ok: false, error: 'Collection key tidak diizinkan.' }, 400);
    }

    const isAdmin = authUser.role === 'admin_operator';
    if (
      (ADMIN_ONLY_WRITE_KEYS.has(collectionKey) || body?.replace_all) &&
      !isAdmin
    ) {
      return jsonResponse(
        { ok: false, error: 'Hanya Admin Operator yang diizinkan mengubah koleksi ini.' },
        403
      );
    }

    if (body?.payload === undefined) {
      return jsonResponse({ ok: false, error: 'Payload tidak boleh kosong.' }, 400);
    }

    const updatedBy = String(body.updated_by || authUser.username || 'system').slice(0, 120);

    // Sharded multi-row storage path for high-growth array collections
    if (SHARDED_COLLECTION_KEYS.has(collectionKey) && Array.isArray(body.payload)) {
      if (!body.replace_all && !body.upsert && body.expected_updated_by !== undefined) {
        const currentMeta = await env.DB.prepare(
          'SELECT updated_by FROM school_app_store WHERE collection_key = ?'
        )
          .bind(collectionKey)
          .first<{ updated_by: string | null }>();
        const currentVer = currentMeta?.updated_by ?? null;
        const expectedVer = body.expected_updated_by ?? null;
        if (currentVer !== expectedVer) {
          return jsonResponse({ ok: true, updated: false, updated_by: currentVer });
        }
      }

      await replaceShardedCollection(env.DB, collectionKey, body.payload, updatedBy);
      return jsonResponse({ ok: true, updated: true, updated_by: updatedBy, sharded: true });
    }

    const payloadJson = JSON.stringify(body.payload);

    // Non-sharded collections (settings, users, teachers, classes, subjects, etc.)
    if (body.replace_all || body.upsert || body.expected_updated_by === undefined) {
      await env.DB.prepare(
        `INSERT INTO school_app_store (collection_key, payload, updated_by, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(collection_key) DO UPDATE SET
           payload = excluded.payload,
           updated_by = excluded.updated_by,
           updated_at = CURRENT_TIMESTAMP`
      )
        .bind(collectionKey, payloadJson, updatedBy)
        .run();

      return jsonResponse({ ok: true, updated: true, updated_by: updatedBy });
    }

    // Atomic Optimistic CAS (Compare-And-Swap) Update for non-sharded rows
    let res: { success: boolean; meta: { changes: number } };
    if (body.expected_updated_by === null) {
      res = await env.DB.prepare(
        `UPDATE school_app_store
         SET payload = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
         WHERE collection_key = ? AND updated_by IS NULL`
      )
        .bind(payloadJson, updatedBy, collectionKey)
        .run();
    } else {
      res = await env.DB.prepare(
        `UPDATE school_app_store
         SET payload = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
         WHERE collection_key = ? AND updated_by = ?`
      )
        .bind(payloadJson, updatedBy, collectionKey, String(body.expected_updated_by))
        .run();
    }

    return jsonResponse({
      ok: true,
      updated: Boolean(res.meta && res.meta.changes > 0),
      updated_by: updatedBy,
    });
  } catch (err) {
    console.error('[CF D1] Store PUT error:', err);
    return jsonResponse({ ok: false, error: 'Gagal menyimpan data ke Cloudflare D1.' }, 500);
  }
};

/**
 * Incremental Delta Endpoint (PATCH /api/store):
 * Writes ONLY changed/added/deleted records directly to `school_app_items` (per-record rows),
 * completely eliminating the 2 MB single-row limit and concurrent teacher CAS conflicts.
 */
export const onRequestPatch = async (context: CfPagesContext): Promise<Response> => {
  const { request, env } = context;
  if (!env.DB) {
    return jsonResponse({ ok: false, error: 'Binding database D1 (DB) belum terhubung.' }, 503);
  }

  try {
    const authUser = await requireAuth(request, env);
    if (!authUser) {
      return jsonResponse(
        { ok: false, error: 'Akses ditolak. Silakan login kembali.' },
        401
      );
    }

    await ensureStoreTable(env.DB);

    const body = (await request.json().catch(() => null)) as
      | {
          collection_key?: string;
          upserts?: Array<{ item_key?: string; item: unknown }>;
          deletes?: string[];
          updated_by?: string;
          base_sort_order?: number;
        }
      | null;

    const collectionKey = String(body?.collection_key || '').trim();
    if (!ALLOWED_COLLECTION_KEYS.has(collectionKey) || !SHARDED_COLLECTION_KEYS.has(collectionKey)) {
      return jsonResponse({ ok: false, error: 'Collection key tidak mendukung PATCH delta.' }, 400);
    }

    const isAdmin = authUser.role === 'admin_operator';
    if (ADMIN_ONLY_WRITE_KEYS.has(collectionKey) && !isAdmin) {
      return jsonResponse(
        { ok: false, error: 'Hanya Admin Operator yang diizinkan mengubah koleksi ini.' },
        403
      );
    }

    const upserts = Array.isArray(body?.upserts) ? body!.upserts : [];
    const deletes = Array.isArray(body?.deletes)
      ? body!.deletes.map((k) => String(k || '').trim()).filter(Boolean)
      : [];

    if (upserts.length === 0 && deletes.length === 0) {
      return jsonResponse({ ok: true, updated: false, sharded: true, upserted: 0, deleted: 0 });
    }

    const updatedBy = String(body?.updated_by || authUser.username || 'system').slice(0, 120);

    await patchShardedCollection({
      db: env.DB,
      collectionKey,
      upserts,
      deletes,
      updatedBy,
      baseSortOrder:
        typeof body?.base_sort_order === 'number' && Number.isFinite(body.base_sort_order)
          ? body.base_sort_order
          : undefined,
    });

    return jsonResponse({
      ok: true,
      updated: true,
      updated_by: updatedBy,
      sharded: true,
      upserted: upserts.length,
      deleted: deletes.length,
    });
  } catch (err) {
    console.error('[CF D1] Store PATCH error:', err);
    return jsonResponse({ ok: false, error: 'Gagal menyimpan pembaruan delta ke Cloudflare D1.' }, 500);
  }
};
