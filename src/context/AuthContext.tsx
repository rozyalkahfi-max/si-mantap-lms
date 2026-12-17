import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { UserAccount, UserRole, Teacher } from '../types';
import { SchoolStorage } from '../utils/storage';
import { normalizePersonName } from '../utils/teacherScheduleHelper';
import {
  supabase,
  isSupabaseConfigured,
  isCloudflareD1Active,
  detectCloudflareBackend,
  cloudflareLogin,
  cloudflareSetupAdmin,
  cloudflareLogout,
  setCloudAuthToken,
  setCloudSessionAuthenticated,
  fetchSingleSchoolCollection,
  fetchSelectedSchoolCollections,
  markCollectionSynced,
  scheduleCollectionSync,
  subscribeToSchoolStore,
  hashAccountPassword,
  clearLegacyLocalSupabaseSession,
} from '../lib/supabase';

const TAB_SESSION_KEY = 'SIMANTAP_TAB_SESSION_V1';

interface TabSessionSnapshot {
  userId: string;
  username: string;
  activeRole: UserRole;
  showPortalSelector: boolean;
  authProvider: 'supabase' | 'cloudflare' | 'local';
  userSnapshot: UserAccount;
}

const readTabSession = (): TabSessionSnapshot | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(TAB_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TabSessionSnapshot;
    if (!parsed || !parsed.username || !parsed.userSnapshot) return null;
    return parsed;
  } catch {
    return null;
  }
};

const writeTabSession = (snapshot: TabSessionSnapshot | null): void => {
  if (typeof window === 'undefined') return;
  try {
    if (!snapshot) {
      window.sessionStorage.removeItem(TAB_SESSION_KEY);
      window.sessionStorage.removeItem('SIMANTAP_ACTIVE_MENU_V1');
    } else {
      window.sessionStorage.setItem(TAB_SESSION_KEY, JSON.stringify(snapshot));
    }
  } catch {}
};

interface AuthContextType {
  currentUser: UserAccount | null;
  activeRole: UserRole;
  allUsers: UserAccount[];
  isAuthInitializing: boolean;
  isCloudflareMode: boolean;
  needsCloudflareAdminSetup: boolean;
  setupCloudflareAdmin: (
    email: string,
    password: string,
    name: string
  ) => Promise<{ success: boolean; message?: string }>;
  login: (identifier: string, password: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => Promise<void>;
  switchRole: (role: UserRole) => void;
  updateUser: (id: string, updates: Partial<UserAccount>) => void;
  createUser: (user: Omit<UserAccount, 'id'>, plainPassword?: string) => void;
  setUserPassword: (id: string, plainPassword: string) => Promise<void>;
  deleteUser: (id: string) => void;
  replaceAllUsers: (users: UserAccount[]) => void;
  resetPassword: (id: string) => Promise<string>;
  showPortalSelector: boolean;
  setShowPortalSelector: (val: boolean) => void;
  selectPortalRole: (role: UserRole) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const detectTeacherRoles = (matchedTeacher: Teacher) => {
  const normTeacherName = normalizePersonName(matchedTeacher.name);
  const allClasses = SchoolStorage.getClasses();
  const matchedHomeroomClass = allClasses.find((c) => {
    const classTeacherName = (c.homeroomTeacherName || '').trim();
    const normClassTeacher = normalizePersonName(classTeacherName);
    if (normClassTeacher.length >= 3 && normTeacherName.length >= 3) {
      if (normClassTeacher === normTeacherName) return true;
      // Reject if class explicitly names a different homeroom teacher
      return false;
    }
    return (
      c.homeroomTeacherId?.toLowerCase() === matchedTeacher.username.toLowerCase() ||
      Boolean(
        matchedTeacher.teacherCode &&
          c.homeroomTeacherId?.toLowerCase() === matchedTeacher.teacherCode.toLowerCase()
      )
    );
  });

  const detectedClassId = matchedTeacher.classId || matchedHomeroomClass?.classId;
  const detectedTeacherCode = matchedTeacher.teacherCode;
  const detectedSubject = matchedTeacher.subject;

  let detectedRoles: UserRole[] = [];

  const isBk =
    matchedTeacher.role === 'guru_bk' ||
    matchedTeacher.subject.toLowerCase().includes('konseling') ||
    matchedTeacher.subject.toLowerCase().includes('bimbingan') ||
    matchedTeacher.subject.toLowerCase().trim() === 'bk';
  if (isBk) detectedRoles.push('guru_bk');

  const isWalas = !!detectedClassId || matchedTeacher.role === 'wali_kelas';
  if (isWalas) detectedRoles.push('wali_kelas');

  const allSchedules = SchoolStorage.getSchedules();
  const hasTeachingSchedules = allSchedules.some((s) => {
    const rawSName = (s.teacherName || '').trim();
    const normSName = normalizePersonName(rawSName);
    const isPlaceholder = !rawSName || /^guru\s+g?\d+$/i.test(rawSName) || /^g\d+$/i.test(rawSName);
    if (!isPlaceholder && normSName.length >= 3 && normTeacherName.length >= 3) {
      return normSName === normTeacherName;
    }
    return Boolean(
      matchedTeacher.teacherCode &&
        s.teacherCode.toLowerCase() === matchedTeacher.teacherCode.toLowerCase()
    );
  });

  const cleanSub = (matchedTeacher.subject || '').toLowerCase().trim();
  const isPureBkSubject =
    cleanSub === 'bimbingan konseling' ||
    cleanSub === 'bimbingan & konseling' ||
    cleanSub === 'bk' ||
    cleanSub === 'konseling' ||
    cleanSub === 'konselor' ||
    cleanSub === 'guru bk';

  const hasAdditionalTeachingSubject =
    matchedTeacher.subject &&
    !isPureBkSubject &&
    !cleanSub.startsWith('operator') &&
    !cleanSub.startsWith('manajemen') &&
    (cleanSub.includes('&') ||
      cleanSub.includes('prakarya') ||
      cleanSub.includes('ipa') ||
      cleanSub.includes('ips') ||
      cleanSub.includes('matematika') ||
      cleanSub.includes('bahasa') ||
      cleanSub.includes('informatika') ||
      cleanSub.includes('seni') ||
      cleanSub.includes('pjok') ||
      cleanSub.includes('penjas') ||
      cleanSub.includes('agama') ||
      cleanSub.includes('ppkn'));

  if (isBk) {
    if (hasTeachingSchedules || hasAdditionalTeachingSubject || matchedTeacher.role === 'guru_mapel') {
      if (!detectedRoles.includes('guru_mapel')) {
        detectedRoles.push('guru_mapel');
      }
    }
  } else {
    const isMapel =
      matchedTeacher.role === 'guru_mapel' ||
      (matchedTeacher.subject &&
        !cleanSub.startsWith('operator') &&
        !cleanSub.startsWith('manajemen'));
    if (isMapel && !detectedRoles.includes('guru_mapel')) {
      detectedRoles.push('guru_mapel');
    }
  }

  if (matchedTeacher.role === 'admin_operator') detectedRoles = ['admin_operator'];
  if (matchedTeacher.role === 'kepala_sekolah') detectedRoles = ['kepala_sekolah'];

  return {
    detectedRoles: detectedRoles.length > 0 ? detectedRoles : [matchedTeacher.role],
    detectedClassId,
    detectedTeacherCode,
    detectedSubject,
  };
};

const stripSensitiveFields = (user: UserAccount): UserAccount => {
  const { password: _p, passwordHash: _h, ...safe } = user;
  return safe;
};

/**
 * Deduplicate user accounts by lowercase username.
 * Strongly prefers records that have a valid passwordHash (or password),
 * and among equal credential status prefers the most recent entry.
 */
const deduplicateUsers = (users: UserAccount[]): UserAccount[] => {
  const byUsername = new Map<string, UserAccount>();
  for (const item of users) {
    if (!item || !item.username) continue;
    const key = item.username.trim().toLowerCase();
    const existing = byUsername.get(key);
    if (!existing) {
      byUsername.set(key, item);
      continue;
    }

    const existingHasCred = Boolean(existing.passwordHash || existing.password);
    const incomingHasCred = Boolean(item.passwordHash || item.password);

    if (incomingHasCred && !existingHasCred) {
      // Newer credentialed account replaces stale duplicate without password
      byUsername.set(key, {
        ...existing,
        ...item,
      });
    } else if (!incomingHasCred && existingHasCred) {
      // Keep credential from existing while merging non-credential profile updates
      byUsername.set(key, {
        ...item,
        passwordHash: existing.passwordHash,
        password: existing.password,
      });
    } else {
      // Both have credentials or neither does: prefer latest entry
      byUsername.set(key, {
        ...existing,
        ...item,
      });
    }
  }
  return Array.from(byUsername.values());
};

const buildSupabaseAccount = (
  supaUser: { id: string; email?: string; user_metadata?: Record<string, unknown> },
  teachersList: Teacher[]
): UserAccount => {
  const email = (supaUser.email || '').trim().toLowerCase();
  const metaName =
    (typeof supaUser.user_metadata?.full_name === 'string' && supaUser.user_metadata.full_name.trim()) ||
    (typeof supaUser.user_metadata?.name === 'string' && supaUser.user_metadata.name.trim()) ||
    '';
  const metaRole =
    typeof supaUser.user_metadata?.role === 'string' ? supaUser.user_metadata.role : '';

  // Check if this Supabase user matches a registered non-admin teacher by email
  const matchedTeacher = email
    ? teachersList.find(
        (t) =>
          t.role !== 'admin_operator' &&
          t.email &&
          t.email.trim().toLowerCase() === email
      )
    : undefined;

  if (matchedTeacher && metaRole !== 'admin_operator') {
    const { detectedRoles, detectedClassId, detectedTeacherCode, detectedSubject } =
      detectTeacherRoles(matchedTeacher);
    return {
      id: supaUser.id,
      username: matchedTeacher.username || email,
      email,
      name: matchedTeacher.name || metaName || email,
      role: detectedRoles[0] || matchedTeacher.role,
      availableRoles: detectedRoles,
      classId: detectedClassId,
      teacherCode: detectedTeacherCode,
      subject: detectedSubject,
      isActive: matchedTeacher.status === 'Aktif',
      authProvider: 'supabase',
      lastLogin: new Date().toISOString(),
    };
  }

  // Primary Supabase Auth account operates as Admin Operator
  return {
    id: supaUser.id,
    username: email || 'admin',
    email,
    name: metaName || 'Admin Operator',
    role: 'admin_operator',
    availableRoles: ['admin_operator'],
    isActive: true,
    authProvider: 'supabase',
    lastLogin: new Date().toISOString(),
  };
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [allUsers, setAllUsers] = useState<UserAccount[]>(() => {
    try {
      const saved = localStorage.getItem('SIMANTAP_LMS_users');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return deduplicateUsers(parsed);
      }
    } catch {}
    return [];
  });

  // Restore tab-scoped session on reload (empty on newly opened link -> always starts at Login)
  const initialTabSession = readTabSession();

  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() =>
    initialTabSession?.authProvider === 'local'
      ? stripSensitiveFields(initialTabSession.userSnapshot)
      : null
  );
  const [activeRole, setActiveRole] = useState<UserRole>(
    () => initialTabSession?.activeRole || 'admin_operator'
  );
  const [isAuthInitializing, setIsAuthInitializing] = useState<boolean>(true);
  const [isCloudflareMode, setIsCloudflareMode] = useState<boolean>(false);
  const [needsCloudflareAdminSetup, setNeedsCloudflareAdminSetup] = useState<boolean>(false);
  const [showPortalSelector, setShowPortalSelector] = useState<boolean>(
    () => Boolean(initialTabSession?.showPortalSelector)
  );

  const cloudUsersReadyRef = useRef<boolean>(false);
  const initialUsersRef = useRef<UserAccount[]>(allUsers);
  const loginInFlightRef = useRef<boolean>(false);

  // Clean up any legacy persistent localStorage tokens from older builds
  useEffect(() => {
    clearLegacyLocalSupabaseSession();
  }, []);

  // Detect Cloudflare D1 backend first; otherwise fall back to Supabase Auth / local mode
  useEffect(() => {
    let cancelled = false;
    let authUnsubscribe: (() => void) | null = null;

    (async () => {
      try {
        const cfStatus = await detectCloudflareBackend();
        if (cancelled) return;

        if (cfStatus.active) {
          setIsCloudflareMode(true);
          setNeedsCloudflareAdminSetup(cfStatus.needsAdminSetup);

          if (cfStatus.authenticated && cfStatus.account) {
            const rawAcc = cfStatus.account as unknown as UserAccount;
            let restoredAcc: UserAccount = {
              ...rawAcc,
              authProvider: 'cloudflare',
              availableRoles:
                Array.isArray(rawAcc.availableRoles) && rawAcc.availableRoles.length > 0
                  ? rawAcc.availableRoles
                  : [rawAcc.role],
            };

            if (restoredAcc.role !== 'admin_operator') {
              const teachers = SchoolStorage.getTeachers();
              const matchedTeacher = teachers.find(
                (t) =>
                  t.username.toLowerCase() === restoredAcc.username.toLowerCase() ||
                  (t.email &&
                    restoredAcc.email &&
                    t.email.toLowerCase() === restoredAcc.email.toLowerCase())
              );
              if (matchedTeacher) {
                const { detectedRoles, detectedClassId, detectedTeacherCode, detectedSubject } =
                  detectTeacherRoles(matchedTeacher);
                const mergedRoles = Array.from(
                  new Set<UserRole>([...detectedRoles, ...(restoredAcc.availableRoles || [])])
                );
                restoredAcc = {
                  ...restoredAcc,
                  name: matchedTeacher.name || restoredAcc.name,
                  role: mergedRoles.includes(restoredAcc.role) ? restoredAcc.role : mergedRoles[0],
                  availableRoles: mergedRoles,
                  classId: detectedClassId || restoredAcc.classId,
                  teacherCode: detectedTeacherCode || restoredAcc.teacherCode,
                  subject: detectedSubject || restoredAcc.subject,
                };
              }
            }

            const safeAcc = stripSensitiveFields(restoredAcc);
            const savedTab = readTabSession();
            const restoredRole =
              savedTab?.userId === safeAcc.id &&
              savedTab.activeRole &&
              safeAcc.availableRoles.includes(savedTab.activeRole)
                ? savedTab.activeRole
                : safeAcc.availableRoles[0] || safeAcc.role;

            setCloudSessionAuthenticated(true);
            setCurrentUser(safeAcc);
            setActiveRole(restoredRole);
            setShowPortalSelector(false);
          } else {
            setCloudSessionAuthenticated(false);
            setCurrentUser(null);
            writeTabSession(null);
          }

          setIsAuthInitializing(false);
          return;
        }

        if (!isSupabaseConfigured || !supabase) {
          setIsAuthInitializing(false);
          return;
        }

        const savedTab = readTabSession();
        if (savedTab?.authProvider === 'local') {
          if (!cancelled) setIsAuthInitializing(false);
          return;
        }

        const { data } = await supabase.auth.getSession();
        if (!cancelled && data.session?.user) {
          const account = buildSupabaseAccount(data.session.user, SchoolStorage.getTeachers());
          if (account.isActive) {
            const restoredRole =
              savedTab?.activeRole && account.availableRoles.includes(savedTab.activeRole)
                ? savedTab.activeRole
                : account.availableRoles[0] || account.role;
            setCurrentUser(account);
            setActiveRole(restoredRole);
            setShowPortalSelector(Boolean(savedTab?.showPortalSelector));
          } else {
            await supabase.auth.signOut();
            writeTabSession(null);
          }
        }

        const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
          if (event === 'SIGNED_OUT') {
            setCurrentUser((prev) => {
              if (prev?.authProvider === 'supabase') {
                writeTabSession(null);
                return null;
              }
              return prev;
            });
            setShowPortalSelector(false);
          } else if (event === 'TOKEN_REFRESHED' && session?.user) {
            setCurrentUser((prev) =>
              prev?.authProvider === 'supabase'
                ? { ...prev, email: session.user.email || prev.email }
                : prev
            );
          }
        });
        authUnsubscribe = () => authListener.subscription.unsubscribe();
      } catch (err) {
        console.error('[Auth] Gagal memeriksa sesi:', err);
      } finally {
        if (!cancelled) {
          setIsAuthInitializing(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (authUnsubscribe) authUnsubscribe();
    };
  }, []);

  // Keep tab-scoped session snapshot synced (never stores passwords or Bearer tokens)
  useEffect(() => {
    if (!currentUser) {
      if (!isAuthInitializing) {
        writeTabSession(null);
      }
      return;
    }
    const safeUser = stripSensitiveFields(currentUser);
    writeTabSession({
      userId: safeUser.id,
      username: safeUser.username,
      activeRole,
      showPortalSelector,
      authProvider:
        safeUser.authProvider === 'cloudflare'
          ? 'cloudflare'
          : safeUser.authProvider === 'supabase'
          ? 'supabase'
          : 'local',
      userSnapshot: safeUser,
    });
  }, [currentUser, activeRole, showPortalSelector, isAuthInitializing]);

  // Hydrate school user accounts:
  // - On Cloudflare D1: only fetch `users` AFTER login (pre-login auth runs securely on server)
  // - On Supabase fallback: lightweight version-checked pre-login boot
  useEffect(() => {
    if (isAuthInitializing) return;

    if (isCloudflareD1Active()) {
      if (!currentUser) {
        cloudUsersReadyRef.current = false;
        return;
      }
      let cancelled = false;
      (async () => {
        const cloudUsers = await fetchSingleSchoolCollection('users', {
          hasLocalCache:
            typeof window !== 'undefined' &&
            window.localStorage.getItem('SIMANTAP_LMS_users') !== null &&
            initialUsersRef.current.length > 0,
          forceRefresh: currentUser.role === 'admin_operator',
        });
        if (cancelled) return;
        if (Array.isArray(cloudUsers)) {
          const deduped = deduplicateUsers(cloudUsers as UserAccount[]);
          markCollectionSynced('users', deduped);
          setAllUsers(deduped);
        } else {
          markCollectionSynced('users', initialUsersRef.current);
        }
        cloudUsersReadyRef.current = true;
      })();
      return () => {
        cancelled = true;
      };
    }

    if (!isSupabaseConfigured) {
      cloudUsersReadyRef.current = true;
      return;
    }

    let cancelled = false;
    (async () => {
      const hasWarmSettings =
        typeof window !== 'undefined' &&
        window.localStorage.getItem('SIMANTAP_LMS_settings') !== null;
      const hasWarmUsers =
        typeof window !== 'undefined' &&
        window.localStorage.getItem('SIMANTAP_LMS_users') !== null &&
        initialUsersRef.current.length > 0;

      const bootData = await fetchSelectedSchoolCollections(['settings', 'users'], {
        cachedKeys: {
          settings: hasWarmSettings,
          users: hasWarmUsers,
        },
      });
      if (cancelled) return;

      const cloudUsers = bootData?.users;
      if (Array.isArray(cloudUsers)) {
        const typedUsers = cloudUsers as UserAccount[];
        const deduped = deduplicateUsers(typedUsers);
        markCollectionSynced('users', deduped);
        setAllUsers(deduped);
        setCurrentUser((prev) => {
          if (!prev || prev.authProvider === 'supabase') return prev;
          const updatedSelf = deduped.find(
            (u) => u.id === prev.id || u.username.toLowerCase() === prev.username.toLowerCase()
          );
          return updatedSelf ? stripSensitiveFields({ ...prev, ...updatedSelf }) : prev;
        });
      } else {
        markCollectionSynced('users', initialUsersRef.current);
      }
      cloudUsersReadyRef.current = true;
    })();

    return () => {
      cancelled = true;
    };
  }, [isAuthInitializing, currentUser?.id, isCloudflareMode]);

  // Only attach to the shared Realtime channel AFTER user logs in (Supabase fallback only)
  useEffect(() => {
    if (isCloudflareD1Active() || !isSupabaseConfigured || !currentUser) return;

    const unsubscribe = subscribeToSchoolStore((key, payload) => {
      if (key !== 'users' || !Array.isArray(payload)) return;
      const deduped = deduplicateUsers(payload as UserAccount[]);
      markCollectionSynced('users', deduped);
      setAllUsers(deduped);
      setCurrentUser((prev) => {
        if (!prev || prev.authProvider === 'supabase') return prev;
        const updatedSelf = deduped.find(
          (u) => u.id === prev.id || u.username.toLowerCase() === prev.username.toLowerCase()
        );
        return updatedSelf ? stripSensitiveFields({ ...prev, ...updatedSelf }) : prev;
      });
    });

    return () => {
      unsubscribe();
    };
  }, [currentUser?.id]);

  useEffect(() => {
    try {
      localStorage.setItem('SIMANTAP_LMS_users', JSON.stringify(allUsers));
    } catch (e) {
      console.error(e);
    }
    if (cloudUsersReadyRef.current) {
      if (!isCloudflareD1Active() || currentUser?.role === 'admin_operator') {
        scheduleCollectionSync('users', allUsers, currentUser?.username || 'system');
      }
    }
  }, [allUsers]);

  useEffect(() => {
    if (currentUser && !currentUser.availableRoles.includes(activeRole)) {
      setActiveRole(currentUser.role || currentUser.availableRoles[0]);
    }
  }, [currentUser, activeRole]);

  const login = async (
    identifier: string,
    password: string
  ): Promise<{ success: boolean; message?: string }> => {
    if (loginInFlightRef.current) {
      return { success: false, message: 'Proses login sedang berlangsung, mohon tunggu sebentar...' };
    }
    loginInFlightRef.current = true;
    try {
      return await executeLogin(identifier, password);
    } finally {
      loginInFlightRef.current = false;
    }
  };

  const setupCloudflareAdmin = async (
    email: string,
    password: string,
    name: string
  ): Promise<{ success: boolean; message?: string }> => {
    const res = await cloudflareSetupAdmin(email, password, name);
    if (!res.ok || !res.account) {
      return { success: false, message: res.error || 'Gagal membuat akun Admin awal.' };
    }
    const adminAccount = stripSensitiveFields(res.account as unknown as UserAccount);
    setNeedsCloudflareAdminSetup(false);
    setCurrentUser(adminAccount);
    setActiveRole('admin_operator');
    setShowPortalSelector(false);
    return { success: true };
  };

  const executeLogin = async (
    identifier: string,
    password: string
  ): Promise<{ success: boolean; message?: string }> => {
    const trimmed = identifier.trim().toLowerCase();
    const rawPassword = (password || '').trim();

    if (!trimmed || !rawPassword) {
      return { success: false, message: 'Email/username dan kata sandi wajib diisi.' };
    }

    // 0. Server-Verified Cloudflare D1 Authentication (when deployed on Cloudflare Pages + D1)
    if (isCloudflareD1Active()) {
      const cfRes = await cloudflareLogin(trimmed, rawPassword);
      if (!cfRes.ok || !cfRes.account) {
        return {
          success: false,
          message: cfRes.error || 'Email/username atau kata sandi salah.',
        };
      }

      const rawAcc = cfRes.account as unknown as UserAccount;
      let enrichedAcc: UserAccount = {
        ...rawAcc,
        authProvider: 'cloudflare',
        availableRoles:
          Array.isArray(rawAcc.availableRoles) && rawAcc.availableRoles.length > 0
            ? rawAcc.availableRoles
            : [rawAcc.role],
      };

      // Enrich multi-role assignments (Wali Kelas, Guru Piket, Guru BK, Kepala Sekolah) for staff accounts
      if (enrichedAcc.role !== 'admin_operator') {
        let teachers = SchoolStorage.getTeachers();
        if (teachers.length === 0) {
          const bootMaster = await fetchSelectedSchoolCollections([
            'teachers',
            'classes',
            'schedules',
            'picket_schedules',
            'gate_picket_schedules',
            'bk_assignments',
          ]);
          if (bootMaster) {
            if (Array.isArray(bootMaster.teachers) && bootMaster.teachers.length > 0) {
              teachers = bootMaster.teachers as Teacher[];
              SchoolStorage.saveTeachers(teachers);
            }
            if (Array.isArray(bootMaster.classes) && bootMaster.classes.length > 0) {
              SchoolStorage.saveClasses(bootMaster.classes);
            }
            if (Array.isArray(bootMaster.schedules) && bootMaster.schedules.length > 0) {
              SchoolStorage.saveSchedules(bootMaster.schedules);
            }
            if (Array.isArray(bootMaster.picket_schedules) && bootMaster.picket_schedules.length > 0) {
              SchoolStorage.savePicketSchedules(bootMaster.picket_schedules);
            }
            if (
              Array.isArray(bootMaster.gate_picket_schedules) &&
              bootMaster.gate_picket_schedules.length > 0
            ) {
              SchoolStorage.saveGatePicketSchedules(bootMaster.gate_picket_schedules);
            }
            if (Array.isArray(bootMaster.bk_assignments) && bootMaster.bk_assignments.length > 0) {
              SchoolStorage.saveBKAssignments(bootMaster.bk_assignments);
            }
          }
        }

        const matchedTeacher = teachers.find(
          (t) =>
            t.username.toLowerCase() === enrichedAcc.username.toLowerCase() ||
            (t.email && enrichedAcc.email && t.email.toLowerCase() === enrichedAcc.email.toLowerCase())
        );

        if (matchedTeacher) {
          const { detectedRoles, detectedClassId, detectedTeacherCode, detectedSubject } =
            detectTeacherRoles(matchedTeacher);
          const mergedRoles = Array.from(
            new Set<UserRole>([...detectedRoles, ...(enrichedAcc.availableRoles || [])])
          );
          enrichedAcc = {
            ...enrichedAcc,
            name: matchedTeacher.name || enrichedAcc.name,
            role: mergedRoles.includes(enrichedAcc.role) ? enrichedAcc.role : mergedRoles[0],
            availableRoles: mergedRoles,
            classId: detectedClassId || enrichedAcc.classId,
            teacherCode: detectedTeacherCode || enrichedAcc.teacherCode,
            subject: detectedSubject || enrichedAcc.subject,
          };
        }
      }

      const safeAcc = stripSensitiveFields(enrichedAcc);

      const hasMultiRole = safeAcc.availableRoles.length > 1;
      setCurrentUser(safeAcc);
      setActiveRole(safeAcc.availableRoles[0] || safeAcc.role);
      setShowPortalSelector(hasMultiRole);

      SchoolStorage.logActivity(
        safeAcc.name,
        safeAcc.role,
        'Login Berhasil',
        'Master',
        `Pengguna ${safeAcc.email || safeAcc.username} masuk melalui server Cloudflare D1.`
      );
      return { success: true };
    }

    // 1. Primary Authentication via Supabase Auth (fallback when deployed on Supabase)
    let supabaseAuthErrorMsg: string | null = null;

    if (trimmed.includes('@') && (!isSupabaseConfigured || !supabase)) {
      supabaseAuthErrorMsg =
        'Koneksi Supabase belum aktif pada deployment ini. Pastikan VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY sudah diisi di Vercel (Settings → Environment Variables), lalu lakukan Redeploy.';
    } else if (isSupabaseConfigured && supabase && trimmed.includes('@')) {
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmed,
          password: rawPassword,
        });

        if (!error && data.user) {
          const account = buildSupabaseAccount(data.user, SchoolStorage.getTeachers());
          if (!account.isActive) {
            await supabase.auth.signOut();
            return {
              success: false,
              message: 'Akun Anda berstatus Nonaktif. Silakan hubungi Administrator Sekolah.',
            };
          }

          const hasMultiRole = account.availableRoles.length > 1;
          setCurrentUser(account);
          setActiveRole(account.availableRoles[0] || account.role);
          setShowPortalSelector(hasMultiRole);

          SchoolStorage.logActivity(
            account.name,
            account.role,
            'Login Berhasil',
            'Master',
            `Pengguna ${account.email || account.username} berhasil masuk ke sistem.`
          );
          return { success: true };
        }

        if (error) {
          const errLower = (error.message || '').toLowerCase();
          if (errLower.includes('email not confirmed')) {
            return {
              success: false,
              message:
                'Email akun belum dikonfirmasi di Supabase. Buka Supabase → Authentication → Users lalu aktifkan/konfirmasi akun tersebut.',
            };
          }
          if (errLower.includes('invalid api key') || errLower.includes('apikey')) {
            return {
              success: false,
              message:
                'Konfigurasi VITE_SUPABASE_ANON_KEY di Vercel tidak valid. Periksa kembali key Supabase lalu lakukan Redeploy.',
            };
          }
          if (errLower.includes('failed to fetch') || errLower.includes('network')) {
            return {
              success: false,
              message:
                'Gagal terhubung ke server Supabase. Periksa kembali VITE_SUPABASE_URL di Vercel dan koneksi internet Anda.',
            };
          }
        }
      } catch {
        return {
          success: false,
          message:
            'Gagal terhubung ke server Supabase. Periksa kembali VITE_SUPABASE_URL di Vercel dan koneksi internet Anda.',
        };
      }
    }

    // 2. School Staff Authentication (accounts created/imported by Admin in school_app_store)
    let latestUsers = deduplicateUsers(allUsers);
    const localCandidate = latestUsers.find(
      (u) =>
        (u.username.toLowerCase() === trimmed ||
          (u.email && u.email.toLowerCase() === trimmed)) &&
        Boolean(u.passwordHash || u.password)
    );

    if (isSupabaseConfigured && !localCandidate) {
      const fetched = await fetchSingleSchoolCollection('users', { forceRefresh: true });
      if (Array.isArray(fetched) && fetched.length > 0) {
        const dedupedFetched = deduplicateUsers(fetched as UserAccount[]);
        latestUsers = dedupedFetched;
        markCollectionSynced('users', dedupedFetched);
        setAllUsers(dedupedFetched);
      }
    }

    const matchingUsers = latestUsers.filter(
      (u) =>
        u.username.toLowerCase() === trimmed ||
        (u.email && u.email.toLowerCase() === trimmed)
    );

    // Prefer a matching user entry that has credentials configured
    let user =
      matchingUsers.find((u) => Boolean(u.passwordHash || u.password)) || matchingUsers[0];

    let teachers = SchoolStorage.getTeachers();
    if (isSupabaseConfigured && teachers.length === 0) {
      // Single batched HTTP query instead of 3 parallel requests when a teacher logs in on a fresh device
      const coldBoot = await fetchSelectedSchoolCollections(['teachers', 'classes', 'schedules']);
      if (coldBoot) {
        if (Array.isArray(coldBoot.teachers) && coldBoot.teachers.length > 0) {
          teachers = coldBoot.teachers as Teacher[];
          SchoolStorage.saveTeachers(teachers);
        }
        if (Array.isArray(coldBoot.classes) && coldBoot.classes.length > 0) {
          SchoolStorage.saveClasses(coldBoot.classes);
        }
        if (Array.isArray(coldBoot.schedules) && coldBoot.schedules.length > 0) {
          SchoolStorage.saveSchedules(coldBoot.schedules);
        }
      }
    }

    const matchedTeacher = teachers.find(
      (t) =>
        t.username.toLowerCase() === trimmed ||
        (t.email && t.email.toLowerCase() === trimmed)
    );

    if (!user && !matchedTeacher) {
      return {
        success: false,
        message:
          supabaseAuthErrorMsg ||
          'Email/username atau kata sandi salah. Silakan periksa kembali.',
      };
    }

    // Verify account password against stored hash (or upgrade legacy password to hash)
    const inputHash = await hashAccountPassword(rawPassword);
    let passwordValid = false;
    let upgradedHash: string | undefined;

    // If multiple matching entries existed (legacy data), accept any that matches the password hash
    const exactMatch = matchingUsers.find(
      (u) =>
        (u.passwordHash && u.passwordHash === inputHash) ||
        (u.password && u.password === rawPassword)
    );
    if (exactMatch) {
      user = exactMatch;
      passwordValid = true;
      if (!exactMatch.passwordHash && exactMatch.password) {
        upgradedHash = inputHash;
      }
    } else if (user?.passwordHash) {
      passwordValid = user.passwordHash === inputHash;
    } else if (user?.password) {
      passwordValid = user.password === rawPassword;
      if (passwordValid) {
        upgradedHash = inputHash;
      }
    } else {
      return {
        success: false,
        message:
          'Kata sandi akun belum diatur. Silakan hubungi Administrator Sekolah untuk mengatur atau mereset kata sandi.',
      };
    }

    if (!passwordValid) {
      return {
        success: false,
        message: 'Email/username atau kata sandi salah. Silakan periksa kembali.',
      };
    }

    if (matchedTeacher) {
      const { detectedRoles, detectedClassId, detectedTeacherCode, detectedSubject } =
        detectTeacherRoles(matchedTeacher);

      user = {
        ...user,
        name: matchedTeacher.name,
        role: detectedRoles.includes(user.role) ? user.role : detectedRoles[0],
        availableRoles: detectedRoles,
        classId: detectedClassId,
        teacherCode: detectedTeacherCode || user.teacherCode,
        subject: detectedSubject || user.subject,
        isActive: matchedTeacher.status === 'Aktif' && user.isActive,
      };
    }

    if (!user.isActive) {
      return {
        success: false,
        message: 'Akun Anda berstatus Nonaktif. Hubungi Administrator Sekolah.',
      };
    }

    const updatedStoredUser: UserAccount = {
      ...user,
      ...(upgradedHash ? { passwordHash: upgradedHash, password: undefined } : {}),
      authProvider: 'local',
      lastLogin: new Date().toISOString(),
    };
    delete updatedStoredUser.password;

    const safeSessionUser = stripSensitiveFields(updatedStoredUser);
    const hasMultiRole = safeSessionUser.availableRoles.length > 1;

    // Only sign out of Supabase Auth if a local Supabase session actually exists (ZERO network calls for staff logins!)
    if (isSupabaseConfigured && supabase) {
      try {
        const { data: existingSupa } = await supabase.auth.getSession();
        if (existingSupa.session) {
          await supabase.auth.signOut();
        }
      } catch {}
    }

    setCurrentUser(safeSessionUser);

    // IMPORTANT FOR 51+ SIMULTANEOUS LOGINS:
    // Never write `lastLogin` to cloud `users` collection on every teacher login — doing so causes 51 simultaneous
    // full-table writes + 5,000+ Realtime broadcasts in 1 second! Only persist `allUsers` if upgrading a legacy password hash.
    if (upgradedHash) {
      setAllUsers((prev) => {
        const exists = prev.some((u) => u.id === updatedStoredUser.id);
        return exists
          ? prev.map((u) => (u.id === updatedStoredUser.id ? updatedStoredUser : u))
          : [...prev, updatedStoredUser];
      });
    }

    SchoolStorage.logActivity(
      safeSessionUser.name,
      safeSessionUser.role,
      'Login Berhasil',
      'Master',
      `Pengguna ${safeSessionUser.username} berhasil masuk ke aplikasi (${safeSessionUser.availableRoles.join(', ')}).`
    );

    if (hasMultiRole) {
      setShowPortalSelector(true);
      setActiveRole(safeSessionUser.availableRoles[0]);
    } else {
      setShowPortalSelector(false);
      setActiveRole(safeSessionUser.availableRoles[0] || safeSessionUser.role);
    }

    return { success: true };
  };

  const selectPortalRole = (role: UserRole) => {
    setActiveRole(role);
    setShowPortalSelector(false);
    if (currentUser) {
      const roleText =
        role === 'guru_mapel'
          ? 'Guru Mata Pelajaran'
          : role === 'wali_kelas'
          ? `Wali Kelas (${currentUser.classId || ''})`
          : role === 'guru_bk'
          ? 'Guru Bimbingan Konseling (BK)'
          : role;
      SchoolStorage.logActivity(
        currentUser.name,
        role,
        'Pilih Portal Masuk',
        'Master',
        `Memilih masuk sebagai ${roleText}.`
      );
    }
  };

  const logout = async () => {
    if (currentUser) {
      SchoolStorage.logActivity(
        currentUser.name,
        activeRole,
        'Logout',
        'Master',
        `Pengguna ${currentUser.username} keluar dari aplikasi.`
      );
    }
    writeTabSession(null);
    setCloudSessionAuthenticated(false);
    setCloudAuthToken(null);
    clearLegacyLocalSupabaseSession();
    if (isCloudflareD1Active()) {
      await cloudflareLogout();
    } else if (isSupabaseConfigured && supabase) {
      try {
        await supabase.auth.signOut();
      } catch (err) {
        console.error('[Supabase Auth] Gagal logout:', err);
      }
    }
    setShowPortalSelector(false);
    setCurrentUser(null);
  };

  const switchRole = (role: UserRole) => {
    if (currentUser && currentUser.availableRoles.includes(role)) {
      setActiveRole(role);
      SchoolStorage.logActivity(
        currentUser.name,
        role,
        'Ganti Peran Aktif',
        'Master',
        `Beralih peran aktif menjadi ${role}.`
      );
    }
  };

  const updateUser = (id: string, updates: Partial<UserAccount>) => {
    const rawPassword = updates.password;
    const { password: _removed, ...cleanUpdates } = updates;

    setAllUsers((prev) =>
      prev.map((u) => {
        if (u.id === id) {
          const updated = { ...u, ...cleanUpdates };
          if (currentUser?.id === id) {
            setCurrentUser(stripSensitiveFields(updated));
          }
          return updated;
        }
        return u;
      })
    );

    if (rawPassword && rawPassword.trim()) {
      void hashAccountPassword(rawPassword.trim()).then((hash) => {
        setAllUsers((prev) =>
          prev.map((u) => (u.id === id ? { ...u, passwordHash: hash, password: undefined } : u))
        );
      });
    }
  };

  const createUser = (userData: Omit<UserAccount, 'id'>, plainPassword?: string) => {
    const rawPassword = (plainPassword ?? userData.password ?? '').trim();
    const { password: _removed, ...cleanData } = userData;
    const normalizedUsername = cleanData.username.trim().toLowerCase();
    const newId = `USR${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    setAllUsers((prev) => {
      const existingIdx = prev.findIndex(
        (u) => u.username.trim().toLowerCase() === normalizedUsername
      );
      if (existingIdx >= 0) {
        const existing = prev[existingIdx];
        const updated: UserAccount = {
          ...existing,
          ...cleanData,
          id: existing.id,
          authProvider: 'local',
        };
        return deduplicateUsers(prev.map((u, idx) => (idx === existingIdx ? updated : u)));
      }
      const newUser: UserAccount = {
        ...cleanData,
        id: newId,
        authProvider: 'local',
      };
      return deduplicateUsers([...prev, newUser]);
    });

    if (rawPassword) {
      void hashAccountPassword(rawPassword).then((hash) => {
        setAllUsers((prev) =>
          prev.map((u) => {
            if (u.username.trim().toLowerCase() === normalizedUsername) {
              const next = { ...u, passwordHash: hash };
              delete next.password;
              return next;
            }
            return u;
          })
        );
      });
    }

    SchoolStorage.logActivity(
      currentUser?.name || 'Admin',
      'admin_operator',
      'Tambah Pengguna Baru',
      'Master',
      `Membuat akun ${cleanData.username} dengan peran ${cleanData.role}.`
    );
  };

  const setUserPassword = async (id: string, plainPassword: string): Promise<void> => {
    const trimmed = plainPassword.trim();
    if (!trimmed) return;
    const hash = await hashAccountPassword(trimmed);
    setAllUsers((prev) =>
      prev.map((u) => {
        if (u.id === id) {
          const next = { ...u, passwordHash: hash };
          delete next.password;
          return next;
        }
        return u;
      })
    );
  };

  const deleteUser = (id: string) => {
    setAllUsers((prev) => prev.filter((u) => u.id !== id));
  };

  const replaceAllUsers = (users: UserAccount[]) => {
    const deduped = deduplicateUsers(users);
    setAllUsers(deduped);
    if (cloudUsersReadyRef.current || currentUser?.role === 'admin_operator') {
      scheduleCollectionSync('users', deduped, currentUser?.username || 'admin', {
        immediate: true,
        replaceAll: true,
      });
    }
  };

  const resetPassword = async (id: string): Promise<string> => {
    const tempPass = `Mantap@${Math.floor(1000 + Math.random() * 9000)}`;
    const hash = await hashAccountPassword(tempPass);
    const user = allUsers.find((u) => u.id === id);

    setAllUsers((prev) =>
      prev.map((u) => {
        if (u.id === id) {
          const next = { ...u, passwordHash: hash };
          delete next.password;
          return next;
        }
        return u;
      })
    );

    if (user) {
      SchoolStorage.logActivity(
        currentUser?.name || 'Admin',
        'admin_operator',
        'Reset Password Pengguna',
        'Master',
        `Mereset password pengguna ${user.username}.`
      );
    }
    return tempPass;
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        activeRole,
        allUsers,
        isAuthInitializing,
        isCloudflareMode,
        needsCloudflareAdminSetup,
        setupCloudflareAdmin,
        login,
        logout,
        switchRole,
        updateUser,
        createUser,
        setUserPassword,
        deleteUser,
        replaceAllUsers,
        resetPassword,
        showPortalSelector,
        setShowPortalSelector,
        selectPortalRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
