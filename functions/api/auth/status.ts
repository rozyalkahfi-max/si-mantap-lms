import {
  CfPagesContext,
  SYSTEM_ADMIN_KEY,
  ensureStoreTable,
  jsonResponse,
} from '../../../cloudflare/cfAuth';

export const onRequestGet = async (context: CfPagesContext): Promise<Response> => {
  const { env } = context;
  if (!env.DB) {
    return jsonResponse(
      {
        ok: false,
        error: 'Database D1 (binding DB) belum terhubung di Cloudflare Pages.',
      },
      503
    );
  }

  try {
    await ensureStoreTable(env.DB);

    const hasEnvAdmin = Boolean((env.ADMIN_PASSWORD || '').trim());
    let hasClaimedAdmin = false;

    if (!hasEnvAdmin) {
      const row = await env.DB.prepare(
        'SELECT collection_key FROM school_app_store WHERE collection_key = ?'
      )
        .bind(SYSTEM_ADMIN_KEY)
        .first<{ collection_key: string }>();
      hasClaimedAdmin = Boolean(row?.collection_key);
    }

    return jsonResponse({
      ok: true,
      backend: 'cloudflare_d1',
      needsAdminSetup: !hasEnvAdmin && !hasClaimedAdmin,
      adminConfiguredByEnv: hasEnvAdmin,
    });
  } catch (err) {
    console.error('[CF D1] Status check error:', err);
    return jsonResponse({ ok: false, error: 'Gagal memeriksa status database Cloudflare D1.' }, 500);
  }
};
