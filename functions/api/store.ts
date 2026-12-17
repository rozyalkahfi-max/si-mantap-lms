import {
  ADMIN_ONLY_WRITE_KEYS,
  ALLOWED_COLLECTION_KEYS,
  CfPagesContext,
  ensureStoreTable,
  jsonResponse,
  requireAuth,
} from '../../cloudflare/cfAuth';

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
    const rows = results.map((row) => {
      let parsedPayload: unknown = null;
      try {
        parsedPayload = JSON.parse(row.payload);
      } catch {
        parsedPayload = null;
      }

      if (row.collection_key === 'users' && !isAdmin) {
        parsedPayload = sanitizeUsersForNonAdmin(parsedPayload);
      }

      return {
        collection_key: row.collection_key,
        payload: parsedPayload,
        updated_by: row.updated_by || null,
      };
    });

    return jsonResponse({ ok: true, rows });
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

    const payloadJson = JSON.stringify(body.payload);
    const updatedBy = String(body.updated_by || authUser.username || 'system').slice(0, 120);

    // Path A: Upsert / Replace-All / First Insert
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

    // Path B: Atomic Optimistic CAS (Compare-And-Swap) Update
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
