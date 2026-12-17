import {
  CfPagesContext,
  SYSTEM_ADMIN_KEY,
  buildSessionCookieHeader,
  ensureStoreTable,
  getSigningSecret,
  hashPasswordPBKDF2,
  jsonResponse,
  signSessionToken,
} from '../../../cloudflare/cfAuth';

export const onRequestPost = async (context: CfPagesContext): Promise<Response> => {
  const { request, env } = context;
  if (!env.DB) {
    return jsonResponse({ ok: false, error: 'Binding database D1 (DB) belum dikonfigurasi.' }, 503);
  }

  try {
    await ensureStoreTable(env.DB);

    // Block setup permanently once env.ADMIN_PASSWORD is configured
    if ((env.ADMIN_PASSWORD || '').trim()) {
      return jsonResponse(
        {
          ok: false,
          error: 'Akun Admin sudah dikunci melalui Environment Variable Cloudflare Pages.',
        },
        403
      );
    }

    const existing = await env.DB.prepare(
      'SELECT collection_key FROM school_app_store WHERE collection_key = ?'
    )
      .bind(SYSTEM_ADMIN_KEY)
      .first<{ collection_key: string }>();

    if (existing) {
      return jsonResponse(
        {
          ok: false,
          error: 'Akun Admin utama sudah pernah dibuat. Silakan login menggunakan akun tersebut.',
        },
        403
      );
    }

    const body = (await request.json().catch(() => null)) as
      | { email?: string; password?: string; name?: string }
      | null;

    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '').trim();
    const name = String(body?.name || 'Admin Operator Sekolah').trim() || 'Admin Operator Sekolah';

    if (!email || !email.includes('@') || email.length < 5) {
      return jsonResponse({ ok: false, error: 'Masukkan alamat email Admin yang valid.' }, 400);
    }
    if (password.length < 8) {
      return jsonResponse(
        { ok: false, error: 'Kata sandi Admin minimal 8 karakter.' },
        400
      );
    }

    const passwordHash = await hashPasswordPBKDF2(password);
    const adminRecord = {
      email,
      username: email.split('@')[0] || 'admin',
      name,
      passwordHash,
      createdAt: new Date().toISOString(),
    };

    const insertRes = await env.DB.prepare(
      'INSERT OR IGNORE INTO school_app_store (collection_key, payload, updated_by) VALUES (?, ?, ?)'
    )
      .bind(SYSTEM_ADMIN_KEY, JSON.stringify(adminRecord), 'first_run_setup')
      .run();

    if (!insertRes.meta || insertRes.meta.changes === 0) {
      return jsonResponse(
        { ok: false, error: 'Akun Admin sudah dibuat oleh sesi lain.' },
        409
      );
    }

    const secret = await getSigningSecret(env);
    const token = await signSessionToken(
      {
        sub: 'ADMIN_CF_PRIMARY',
        username: adminRecord.username,
        email: adminRecord.email,
        name: adminRecord.name,
        role: 'admin_operator',
      },
      secret
    );

    return jsonResponse(
      {
        ok: true,
        token,
        account: {
          id: 'ADMIN_CF_PRIMARY',
          username: adminRecord.username,
          email: adminRecord.email,
          name: adminRecord.name,
          role: 'admin_operator',
          availableRoles: ['admin_operator'],
          isActive: true,
          authProvider: 'cloudflare',
        },
      },
      200,
      { 'Set-Cookie': buildSessionCookieHeader(token, request) }
    );
  } catch (err) {
    console.error('[CF D1] Admin setup error:', err);
    return jsonResponse({ ok: false, error: 'Gagal menyimpan akun Admin awal.' }, 500);
  }
};
