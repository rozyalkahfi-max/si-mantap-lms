import {
  CfPagesContext,
  SYSTEM_ADMIN_KEY,
  buildSessionCookieHeader,
  ensureStoreTable,
  getSigningSecret,
  jsonResponse,
  signSessionToken,
  timingSafeEqualStrings,
  verifyLegacyStaffSha256,
  verifyPasswordPBKDF2,
} from '../../../cloudflare/cfAuth';

interface StoredAdminAuth {
  email: string;
  username?: string;
  name?: string;
  passwordHash: string;
}

interface StoredUser {
  id: string;
  username: string;
  email?: string;
  name: string;
  role: string;
  availableRoles?: string[];
  classId?: string;
  bkClasses?: string[];
  teacherCode?: string;
  subject?: string;
  avatar?: string;
  isActive?: boolean;
  passwordHash?: string;
  password?: string;
}

export const onRequestPost = async (context: CfPagesContext): Promise<Response> => {
  const { request, env } = context;
  if (!env.DB) {
    return jsonResponse({ ok: false, error: 'Binding database D1 (DB) belum dikonfigurasi.' }, 503);
  }

  try {
    await ensureStoreTable(env.DB);

    const body = (await request.json().catch(() => null)) as
      | { identifier?: string; password?: string }
      | null;

    const identifier = String(body?.identifier || '').trim().toLowerCase();
    const password = String(body?.password || '').trim();

    if (!identifier || !password) {
      return jsonResponse(
        { ok: false, error: 'Email/username dan kata sandi wajib diisi.' },
        400
      );
    }

    const secret = await getSigningSecret(env);

    // 1. Check Primary Admin via Cloudflare Pages Environment Variables (highest priority)
    const envAdminPassword = (env.ADMIN_PASSWORD || '').trim();
    const envAdminEmail = (env.ADMIN_EMAIL || 'admin').trim().toLowerCase();
    const envAdminName = (env.ADMIN_NAME || 'Admin Operator Sekolah').trim();

    if (envAdminPassword) {
      const envAdminUsername = envAdminEmail.includes('@')
        ? envAdminEmail.split('@')[0]
        : envAdminEmail;

      const idMatches =
        identifier === envAdminEmail ||
        identifier === envAdminUsername ||
        (envAdminEmail === 'admin' && identifier === 'admin');

      if (idMatches && timingSafeEqualStrings(password, envAdminPassword)) {
        const token = await signSessionToken(
          {
            sub: 'ADMIN_CF_ENV',
            username: envAdminUsername,
            email: envAdminEmail.includes('@') ? envAdminEmail : undefined,
            name: envAdminName,
            role: 'admin_operator',
          },
          secret
        );

        return jsonResponse(
          {
            ok: true,
            token,
            account: {
              id: 'ADMIN_CF_ENV',
              username: envAdminUsername,
              email: envAdminEmail.includes('@') ? envAdminEmail : undefined,
              name: envAdminName,
              role: 'admin_operator',
              availableRoles: ['admin_operator'],
              isActive: true,
              authProvider: 'cloudflare',
            },
          },
          200,
          { 'Set-Cookie': buildSessionCookieHeader(token, request) }
        );
      }
    }

    // 2. Check First-Run Claimed Admin in server-only D1 row (if env.ADMIN_PASSWORD is not set)
    if (!envAdminPassword) {
      const adminRow = await env.DB.prepare(
        'SELECT payload FROM school_app_store WHERE collection_key = ?'
      )
        .bind(SYSTEM_ADMIN_KEY)
        .first<{ payload: string }>();

      if (adminRow?.payload) {
        const storedAdmin = JSON.parse(adminRow.payload) as StoredAdminAuth;
        const adminEmail = (storedAdmin.email || '').toLowerCase();
        const adminUser = (storedAdmin.username || adminEmail.split('@')[0] || 'admin').toLowerCase();

        if (identifier === adminEmail || identifier === adminUser) {
          const valid = await verifyPasswordPBKDF2(password, storedAdmin.passwordHash);
          if (valid) {
            const token = await signSessionToken(
              {
                sub: 'ADMIN_CF_PRIMARY',
                username: adminUser,
                email: adminEmail,
                name: storedAdmin.name || 'Admin Operator Sekolah',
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
                  username: adminUser,
                  email: adminEmail,
                  name: storedAdmin.name || 'Admin Operator Sekolah',
                  role: 'admin_operator',
                  availableRoles: ['admin_operator'],
                  isActive: true,
                  authProvider: 'cloudflare',
                },
              },
              200,
              { 'Set-Cookie': buildSessionCookieHeader(token, request) }
            );
          }
          return jsonResponse(
            { ok: false, error: 'Kata sandi Admin salah. Silakan periksa kembali.' },
            401
          );
        }
      }
    }

    // 3. Check School Staff Accounts (`users` collection migrated from Supabase/Backup)
    const usersRow = await env.DB.prepare(
      'SELECT payload FROM school_app_store WHERE collection_key = ?'
    )
      .bind('users')
      .first<{ payload: string }>();

    const staffList: StoredUser[] = usersRow?.payload ? JSON.parse(usersRow.payload) : [];
    const matchingUsers = Array.isArray(staffList)
      ? staffList.filter(
          (u) =>
            (u.username || '').toLowerCase() === identifier ||
            (u.email || '').toLowerCase() === identifier
        )
      : [];

    const matchedUser =
      matchingUsers.find((u) => Boolean(u.passwordHash || u.password)) || matchingUsers[0];

    if (!matchedUser) {
      return jsonResponse(
        {
          ok: false,
          error: 'Username atau email tidak terdaftar. Silakan hubungi Admin Operator Sekolah.',
        },
        401
      );
    }

    if (matchedUser.isActive === false) {
      return jsonResponse(
        {
          ok: false,
          error: 'Akun Anda berstatus Nonaktif. Silakan hubungi Admin Operator Sekolah.',
        },
        403
      );
    }

    let passwordMatches = false;
    if (matchedUser.passwordHash) {
      if (matchedUser.passwordHash.startsWith('pbkdf2$')) {
        passwordMatches = await verifyPasswordPBKDF2(password, matchedUser.passwordHash);
      } else {
        passwordMatches = await verifyLegacyStaffSha256(password, matchedUser.passwordHash);
      }
    } else if (matchedUser.password) {
      passwordMatches = timingSafeEqualStrings(password, matchedUser.password);
    }

    if (!passwordMatches) {
      return jsonResponse(
        {
          ok: false,
          error: 'Kata sandi salah. Periksa kembali huruf besar/kecil kata sandi Anda.',
        },
        401
      );
    }

    const token = await signSessionToken(
      {
        sub: matchedUser.id,
        username: matchedUser.username,
        email: matchedUser.email,
        name: matchedUser.name,
        role: matchedUser.role,
      },
      secret
    );

    // Strip credential fields before sending back to client
    const { passwordHash: _ph, password: _pw, ...safeUser } = matchedUser;
    return jsonResponse(
      {
        ok: true,
        token,
        account: {
          ...safeUser,
          availableRoles:
            Array.isArray(safeUser.availableRoles) && safeUser.availableRoles.length > 0
              ? safeUser.availableRoles
              : [safeUser.role],
          isActive: true,
          authProvider: 'cloudflare',
        },
      },
      200,
      { 'Set-Cookie': buildSessionCookieHeader(token, request) }
    );
  } catch (err) {
    console.error('[CF D1] Login error:', err);
    return jsonResponse({ ok: false, error: 'Gagal memproses login pada server Cloudflare.' }, 500);
  }
};
