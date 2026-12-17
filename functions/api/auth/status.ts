import {
  CfPagesContext,
  SYSTEM_ADMIN_KEY,
  ensureStoreTable,
  jsonResponse,
  requireAuth,
} from '../../../cloudflare/cfAuth';

interface StoredStaffUser {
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

export const onRequestGet = async (context: CfPagesContext): Promise<Response> => {
  const { request, env } = context;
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

    // Restore authenticated session automatically from HttpOnly cookie (or Bearer token)
    let account: Record<string, unknown> | null = null;
    const authUser = await requireAuth(request, env);

    if (authUser) {
      if (authUser.role === 'admin_operator') {
        account = {
          id: authUser.sub,
          username: authUser.username,
          email: authUser.email,
          name: authUser.name || 'Admin Operator Sekolah',
          role: 'admin_operator',
          availableRoles: ['admin_operator'],
          isActive: true,
          authProvider: 'cloudflare',
        };
      } else {
        const usersRow = await env.DB.prepare(
          'SELECT payload FROM school_app_store WHERE collection_key = ?'
        )
          .bind('users')
          .first<{ payload: string }>();

        const staffList: StoredStaffUser[] = usersRow?.payload ? JSON.parse(usersRow.payload) : [];
        const matched = Array.isArray(staffList)
          ? staffList.find(
              (u) =>
                u.id === authUser.sub ||
                (u.username || '').toLowerCase() === (authUser.username || '').toLowerCase()
            )
          : undefined;

        if (matched && matched.isActive !== false) {
          const { passwordHash: _ph, password: _pw, ...safeUser } = matched;
          account = {
            ...safeUser,
            availableRoles:
              Array.isArray(safeUser.availableRoles) && safeUser.availableRoles.length > 0
                ? safeUser.availableRoles
                : [safeUser.role],
            isActive: true,
            authProvider: 'cloudflare',
          };
        } else if (!matched) {
          account = {
            id: authUser.sub,
            username: authUser.username,
            email: authUser.email,
            name: authUser.name || authUser.username,
            role: authUser.role,
            availableRoles: [authUser.role],
            isActive: true,
            authProvider: 'cloudflare',
          };
        }
      }
    }

    return jsonResponse({
      ok: true,
      backend: 'cloudflare_d1',
      needsAdminSetup: !hasEnvAdmin && !hasClaimedAdmin,
      adminConfiguredByEnv: hasEnvAdmin,
      authenticated: Boolean(account),
      account,
    });
  } catch (err) {
    console.error('[CF D1] Status check error:', err);
    return jsonResponse({ ok: false, error: 'Gagal memeriksa status database Cloudflare D1.' }, 500);
  }
};
