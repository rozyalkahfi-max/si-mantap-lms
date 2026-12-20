import {
  AttendanceSession,
  AttendanceStatus,
  Period1AlpaMeta,
  Student,
  WalasAttendanceSlot,
} from '../types';
import { getIndonesianDayFromDate, getLocalISODate } from './attendanceDeadlineHelper';

export interface WalasWindowEvaluation {
  slot: WalasAttendanceSlot;
  slotLabel: string;
  dayName: string;
  startTime: string;
  endTime: string;
  isOpen: boolean;
  status: 'open' | 'not_yet_open' | 'closed_past' | 'non_school_day';
  remainingMinutes: number | null;
  reason: string;
}

export type ResolvedAttendanceSource =
  | 'walas_sakit_izin'
  | 'walas_alpa'
  | 'walas_hadir'
  | 'guru_jam_1_alpa'
  | 'default_hadir';

export interface ResolvedStudentAttendance {
  status: AttendanceStatus;
  source: ResolvedAttendanceSource;
  sourceLabel: string;
  /** True when Wali Kelas has marked this student Sakit or Izin (locked from Guru Mapel edits) */
  isLockedByWalas: boolean;
  /** Note from Wali Kelas (e.g., chat pribadi alasan sakit/izin) */
  walasNote?: string;
  /** Attribution when Guru Mapel (Jam Ke-1 atau jam selanjutnya) marked this student Tanpa Keterangan / Alpa */
  period1AlpaMeta?: Period1AlpaMeta;
}

/**
 * Identifies whether an AttendanceSession record is an authoritative Wali Kelas Daily Attendance record.
 */
export function isWalasDailySession(ses?: AttendanceSession | null): boolean {
  if (!ses) return false;
  return (
    ses.sessionKind === 'walas_daily' ||
    (ses.scheduleId || '').startsWith('WALAS_DAILY_') ||
    ses.subjectCode === 'ABSEN_WALAS'
  );
}

/**
 * Identifies whether an AttendanceSession record is a Guru Mapel KBM Journal session.
 */
export function isKbmJournalSession(ses?: AttendanceSession | null): boolean {
  if (!ses) return false;
  return !isWalasDailySession(ses);
}

/**
 * Returns the canonical scheduleId for a Wali Kelas daily attendance record.
 * Disjoint per class & slot so concurrent uploads across 24+ classes never collide.
 */
export function getWalasDailyScheduleId(
  classId: string,
  slot: WalasAttendanceSlot = 'pagi'
): string {
  const cleanClass = (classId || '').trim().toUpperCase();
  if (slot === 'jumat_sesi_1') return `WALAS_DAILY_${cleanClass}_JUMAT_1`;
  if (slot === 'jumat_sesi_2') return `WALAS_DAILY_${cleanClass}_JUMAT_2`;
  return `WALAS_DAILY_${cleanClass}`;
}

/**
 * Returns the available Wali Kelas attendance slots for a given ISO date.
 * - Senin–Kamis: 1 slot ('pagi': 06:00 - 12:00)
 * - Jumat: 2 slots ('jumat_sesi_1': 06:00 - 10:00, 'jumat_sesi_2': 13:00 - 15:00)
 */
export function getAvailableWalasSlotsForDate(dateISO: string): WalasAttendanceSlot[] {
  const day = getIndonesianDayFromDate(dateISO);
  if (day === 'Jumat') {
    return ['jumat_sesi_1', 'jumat_sesi_2'];
  }
  return ['pagi'];
}

/**
 * Returns the default active Wali Kelas slot based on date and current time.
 */
export function getDefaultWalasSlotForDate(
  dateISO: string,
  now: Date = new Date()
): WalasAttendanceSlot {
  const day = getIndonesianDayFromDate(dateISO);
  if (day === 'Jumat') {
    const todayISO = getLocalISODate(now);
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    // From 12:00 onwards on Friday, default to Sesi 2 (13:00 - 15:00)
    if (dateISO === todayISO && nowMinutes >= 12 * 60) {
      return 'jumat_sesi_2';
    }
    return 'jumat_sesi_1';
  }
  return 'pagi';
}

/**
 * Maps a Guru Mapel lesson schedule (day + period) to its corresponding Wali Kelas attendance slot.
 * - Senin–Kamis: 'pagi'
 * - Jumat Jam Ke-1..5 (pagi sebelum sholat Jumat): 'jumat_sesi_1'
 * - Jumat Jam Ke-6..7 (siang 13:30-14:50): 'jumat_sesi_2'
 */
export function getWalasSlotForLesson(
  dayName: string,
  period: number
): WalasAttendanceSlot {
  const cleanDay = (dayName || '').trim().toLowerCase();
  if (cleanDay === 'jumat' || cleanDay === 'jumaat') {
    return period >= 6 ? 'jumat_sesi_2' : 'jumat_sesi_1';
  }
  return 'pagi';
}

/**
 * Determines whether a Guru Mapel schedule includes Jam Ke-1 (Period 1),
 * which grants permission to mark absent students without Wali Kelas notice as Alpa (Tanpa Keterangan).
 * Jam Ke-2, Ke-3, setelah istirahat, dst only input Jurnal KBM & Pelanggaran Siswa.
 */
export function isFirstPeriodLesson(schedule: {
  period?: number;
  rawPeriods?: number[];
}): boolean {
  if (Array.isArray(schedule.rawPeriods) && schedule.rawPeriods.length > 0) {
    return schedule.rawPeriods.includes(1);
  }
  return (schedule.period || 0) === 1;
}

/**
 * Evaluates Wali Kelas attendance input window strictly according to school rules:
 * - Senin s/d Kamis: 06:00 s/d 12:00 WIB
 * - Khusus Hari Jumat:
 *   - Sesi 1 (Jam Pertama): 06:00 s/d 10:00 WIB
 *   - Sesi 2 (Jam Kedua): 13:00 s/d 15:00 WIB
 * - Sabtu & Minggu: Tidak aktif (Hari Libur)
 */
export function evaluateWalasAttendanceWindow(
  targetDateISO: string,
  slot: WalasAttendanceSlot,
  now: Date = new Date()
): WalasWindowEvaluation {
  const todayISO = getLocalISODate(now);
  const cleanTarget = (targetDateISO || todayISO).trim().slice(0, 10);
  const dayName = getIndonesianDayFromDate(cleanTarget);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const isFriday = dayName === 'Jumat';
  const isWeekend = dayName === 'Sabtu' || dayName === 'Minggu';

  const effectiveSlot: WalasAttendanceSlot = isFriday
    ? slot === 'jumat_sesi_2'
      ? 'jumat_sesi_2'
      : 'jumat_sesi_1'
    : 'pagi';

  const startMinutes = effectiveSlot === 'jumat_sesi_2' ? 13 * 60 : 6 * 60;
  const endMinutes =
    effectiveSlot === 'jumat_sesi_2'
      ? 15 * 60
      : effectiveSlot === 'jumat_sesi_1'
      ? 10 * 60
      : 12 * 60;
  const startTime = effectiveSlot === 'jumat_sesi_2' ? '13:00' : '06:00';
  const endTime =
    effectiveSlot === 'jumat_sesi_2'
      ? '15:00'
      : effectiveSlot === 'jumat_sesi_1'
      ? '10:00'
      : '12:00';
  const slotLabel =
    effectiveSlot === 'jumat_sesi_2'
      ? 'Jumat Sesi 2 / Jam Kedua (13:00 - 15:00 WIB)'
      : effectiveSlot === 'jumat_sesi_1'
      ? 'Jumat Sesi 1 / Jam Pertama (06:00 - 10:00 WIB)'
      : 'Harian Senin–Kamis (06:00 - 12:00 WIB)';

  if (isWeekend) {
    return {
      slot: effectiveSlot,
      slotLabel,
      dayName,
      startTime,
      endTime,
      isOpen: false,
      status: 'non_school_day',
      remainingMinutes: null,
      reason: `Hari ${dayName} adalah hari libur sekolah. Input absensi Wali Kelas aktif Senin–Kamis (06:00–12:00 WIB) dan Jumat (06:00–10:00 & 13:00–15:00 WIB).`,
    };
  }

  if (cleanTarget < todayISO) {
    return {
      slot: effectiveSlot,
      slotLabel,
      dayName,
      startTime,
      endTime,
      isOpen: false,
      status: 'closed_past',
      remainingMinutes: 0,
      reason: `Tanggal ${cleanTarget} (${dayName}) sudah lewat. Input absensi Wali Kelas hanya dibuka pada hari berjalan pukul ${startTime} - ${endTime} WIB.`,
    };
  }

  if (cleanTarget > todayISO) {
    return {
      slot: effectiveSlot,
      slotLabel,
      dayName,
      startTime,
      endTime,
      isOpen: false,
      status: 'not_yet_open',
      remainingMinutes: null,
      reason: `Tanggal ${cleanTarget} (${dayName}) belum tiba. Input absensi Wali Kelas akan dibuka pada hari tersebut pukul ${startTime} - ${endTime} WIB.`,
    };
  }

  // Today (exact date match)
  if (nowMinutes < startMinutes) {
    return {
      slot: effectiveSlot,
      slotLabel,
      dayName,
      startTime,
      endTime,
      isOpen: false,
      status: 'not_yet_open',
      remainingMinutes: null,
      reason: `Sesi ${slotLabel} belum dibuka. Silakan input mulai pukul ${startTime} s/d ${endTime} WIB.`,
    };
  }

  if (nowMinutes > endMinutes) {
    return {
      slot: effectiveSlot,
      slotLabel,
      dayName,
      startTime,
      endTime,
      isOpen: false,
      status: 'closed_past',
      remainingMinutes: 0,
      reason: `Waktu input Wali Kelas untuk ${slotLabel} telah berakhir pada pukul ${endTime} WIB.`,
    };
  }

  return {
    slot: effectiveSlot,
    slotLabel,
    dayName,
    startTime,
    endTime,
    isOpen: true,
    status: 'open',
    remainingMinutes: Math.max(0, endMinutes - nowMinutes),
    reason: `Input absensi Wali Kelas sedang DIBUKA (${startTime} - ${endTime} WIB).`,
  };
}

/**
 * Finds the Wali Kelas daily attendance session for a specific class, date, and optional slot.
 */
export function findWalasDailySession(
  attendanceSessions: AttendanceSession[],
  classId: string,
  dateISO: string,
  slot?: WalasAttendanceSlot
): AttendanceSession | undefined {
  const cleanClass = (classId || '').trim().toUpperCase();
  const cleanDate = (dateISO || '').trim().slice(0, 10);
  if (!cleanClass || !cleanDate) return undefined;

  const matching = attendanceSessions.filter(
    (s) =>
      isWalasDailySession(s) &&
      (s.classId || '').trim().toUpperCase() === cleanClass &&
      (s.date || '').trim().slice(0, 10) === cleanDate
  );

  if (matching.length === 0) return undefined;
  if (!slot) return matching[0];

  const exactId = getWalasDailyScheduleId(cleanClass, slot);
  const exact = matching.find(
    (s) => s.scheduleId === exactId || s.walasSlot === slot
  );
  if (exact) return exact;

  // On Monday-Thursday, accept any daily session for this class/date
  if (slot === 'pagi') {
    return matching[0];
  }
  return undefined;
}

/**
 * Finds all Tanpa Keterangan (Alpa) entries recorded by Guru Mapel at ANY period (Jam Ke-1, Ke-2, dst)
 * for a class on a given date & slot, either embedded in the Wali Kelas daily record or on KBM sessions.
 */
export function findPeriod1AlpaMapForClassDate(
  attendanceSessions: AttendanceSession[],
  classId: string,
  dateISO: string,
  slot?: WalasAttendanceSlot
): Record<string, Period1AlpaMeta> {
  const cleanClass = (classId || '').trim().toUpperCase();
  const cleanDate = (dateISO || '').trim().slice(0, 10);
  const result: Record<string, Period1AlpaMeta> = {};

  if (!cleanClass || !cleanDate) return result;

  // 1. Check Wali Kelas daily session metadata first
  const walasSes = findWalasDailySession(attendanceSessions, cleanClass, cleanDate, slot);
  if (walasSes?.period1AlpaByTeacher) {
    Object.entries(walasSes.period1AlpaByTeacher).forEach(([stId, meta]) => {
      if (meta) result[stId] = meta;
    });
  }

  // Also inherit Friday morning Sesi 1 Alpa into Friday afternoon Sesi 2 if Sesi 2 hasn't overridden it
  if (slot === 'jumat_sesi_2') {
    const friMorning = findWalasDailySession(
      attendanceSessions,
      cleanClass,
      cleanDate,
      'jumat_sesi_1'
    );
    if (friMorning?.period1AlpaByTeacher) {
      Object.entries(friMorning.period1AlpaByTeacher).forEach(([stId, meta]) => {
        if (meta && !result[stId] && !walasSes?.records?.[stId]) result[stId] = meta;
      });
    }
  }

  // 2. Check KBM sessions of ANY period for this class & date (sorted chronologically by period)
  const dayName = getIndonesianDayFromDate(cleanDate);
  const kbmSessions = attendanceSessions
    .filter((s) => {
      if (
        !isKbmJournalSession(s) ||
        (s.classId || '').trim().toUpperCase() !== cleanClass ||
        (s.date || '').trim().slice(0, 10) !== cleanDate
      ) {
        return false;
      }
      if (slot && dayName === 'Jumat') {
        const sesSlot = getWalasSlotForLesson(dayName, s.period || 1);
        if (slot === 'jumat_sesi_1' && sesSlot !== 'jumat_sesi_1') return false;
      }
      return true;
    })
    .sort((a, b) => (a.period || 1) - (b.period || 1));

  kbmSessions.forEach((ses) => {
    if (ses.period1AlpaByTeacher) {
      Object.entries(ses.period1AlpaByTeacher).forEach(([stId, meta]) => {
        const walasExplicit = walasSes?.records?.[stId];
        if (
          meta &&
          !result[stId] &&
          walasExplicit !== 'Sakit' &&
          walasExplicit !== 'Izin' &&
          walasExplicit !== 'Hadir'
        ) {
          result[stId] = meta;
        }
      });
    }
    if (ses.records) {
      Object.entries(ses.records).forEach(([stId, stt]) => {
        // Respect explicit Wali Kelas override if Walas already saved Hadir/Sakit/Izin for this student
        const walasExplicit = walasSes?.records?.[stId];
        if (
          stt === 'Alpa' &&
          !result[stId] &&
          walasExplicit !== 'Sakit' &&
          walasExplicit !== 'Izin' &&
          walasExplicit !== 'Hadir'
        ) {
          result[stId] = {
            teacherName: ses.teacherName || 'Guru Mapel',
            teacherCode: ses.teacherCode || '',
            subjectName: ses.subjectName || 'KBM',
            period: ses.period || 1,
            markedAt: ses.submittedAt || cleanDate,
            note: ses.studentNotes?.[stId],
          };
        }
      });
    }
  });

  return result;
}

/**
 * Resolves the authoritative daily attendance status for every student in a class on a specific date & slot.
 * Priority Order:
 * 1. Wali Kelas explicit Sakit / Izin (from personal chat -> LOCKED for Guru Mapel)
 * 2. Wali Kelas explicit Alpa
 * 3. Guru Mapel (Jam Ke-1 atau jam selanjutnya) Alpa / Tanpa Keterangan (automatically propagated to all subsequent periods & Wali Kelas)
 * 4. Wali Kelas Hadir (or automatic default Hadir if no absence note exists)
 */
export function resolveClassDailyAttendance(
  classStudents: Student[],
  attendanceSessions: AttendanceSession[],
  classId: string,
  dateISO: string,
  slot?: WalasAttendanceSlot
): {
  walasSession?: AttendanceSession;
  fallbackMorningWalasSession?: AttendanceSession;
  byStudentId: Record<string, ResolvedStudentAttendance>;
  hasAuthoritativeRecord: boolean;
} {
  const effectiveSlot = slot || getDefaultWalasSlotForDate(dateISO);
  const walasSession = findWalasDailySession(
    attendanceSessions,
    classId,
    dateISO,
    effectiveSlot
  );
  // On Friday Sesi 2, if Walas hasn't submitted Sesi 2 yet, inherit morning Sesi 1 Sakit/Izin gracefully
  const fallbackMorningWalasSession =
    effectiveSlot === 'jumat_sesi_2' && !walasSession
      ? findWalasDailySession(attendanceSessions, classId, dateISO, 'jumat_sesi_1')
      : undefined;

  const activeWalas = walasSession || fallbackMorningWalasSession;
  const period1AlpaMap = findPeriod1AlpaMapForClassDate(
    attendanceSessions,
    classId,
    dateISO,
    effectiveSlot
  );

  // Cache homeroom lookups for combined/cross-class sessions (e.g. Agama Hindu KELAS 7 / KELAS 8)
  const walasByClassCache = new Map<string, AttendanceSession | undefined>();
  const alpaByClassCache = new Map<string, Record<string, Period1AlpaMeta>>();
  const cleanScheduleClass = (classId || '').trim().toUpperCase();
  walasByClassCache.set(cleanScheduleClass, activeWalas);
  alpaByClassCache.set(cleanScheduleClass, period1AlpaMap);

  const getWalasForClass = (cid: string): AttendanceSession | undefined => {
    const key = (cid || '').trim().toUpperCase();
    if (!key) return activeWalas;
    if (walasByClassCache.has(key)) return walasByClassCache.get(key);
    const direct = findWalasDailySession(attendanceSessions, key, dateISO, effectiveSlot);
    const fallback =
      effectiveSlot === 'jumat_sesi_2' && !direct
        ? findWalasDailySession(attendanceSessions, key, dateISO, 'jumat_sesi_1')
        : undefined;
    const found = direct || fallback;
    walasByClassCache.set(key, found);
    return found;
  };

  const getAlpaMapForClass = (cid: string): Record<string, Period1AlpaMeta> => {
    const key = (cid || '').trim().toUpperCase();
    if (!key) return period1AlpaMap;
    if (alpaByClassCache.has(key)) return alpaByClassCache.get(key)!;
    const found = findPeriod1AlpaMapForClassDate(attendanceSessions, key, dateISO, effectiveSlot);
    alpaByClassCache.set(key, found);
    return found;
  };

  const byStudentId: Record<string, ResolvedStudentAttendance> = {};
  let anyAuthoritative = Boolean(activeWalas) || Object.keys(period1AlpaMap).length > 0;

  classStudents.forEach((st) => {
    const studentHomeroom = (st.classId || classId || '').trim().toUpperCase();
    const studentWalas =
      studentHomeroom && studentHomeroom !== cleanScheduleClass
        ? getWalasForClass(studentHomeroom) || activeWalas
        : activeWalas;
    const studentAlpaMap =
      studentHomeroom && studentHomeroom !== cleanScheduleClass
        ? getAlpaMapForClass(studentHomeroom)
        : period1AlpaMap;

    if (studentWalas || Object.keys(studentAlpaMap).length > 0) {
      anyAuthoritative = true;
    }

    const walasStatus = studentWalas?.records?.[st.id];
    const walasNote = studentWalas?.walasNotes?.[st.id] || studentWalas?.studentNotes?.[st.id];
    const p1Alpa = studentAlpaMap[st.id] || period1AlpaMap[st.id];
    const homeroomSuffix =
      studentHomeroom && studentHomeroom !== cleanScheduleClass ? ` ${studentHomeroom}` : '';

    // 1. Wali Kelas Sakit / Izin always takes highest priority and is locked from Guru Mapel override
    if (walasStatus === 'Sakit' || walasStatus === 'Izin') {
      byStudentId[st.id] = {
        status: walasStatus,
        source: 'walas_sakit_izin',
        sourceLabel: `${walasStatus} (Input Wali Kelas${homeroomSuffix})`,
        isLockedByWalas: true,
        walasNote,
      };
      return;
    }

    // 2. Guru Mapel (Jam Ke-1 atau jam selanjutnya) Alpa / Tanpa Keterangan
    if (p1Alpa) {
      const jamLabel = p1Alpa.period ? `Jam Ke-${p1Alpa.period}` : 'Guru Mapel';
      byStudentId[st.id] = {
        status: 'Alpa',
        source: 'guru_jam_1_alpa',
        sourceLabel: `Tanpa Keterangan (${jamLabel} · ${p1Alpa.teacherName})`,
        isLockedByWalas: false,
        walasNote,
        period1AlpaMeta: p1Alpa,
      };
      return;
    }

    // 3. Wali Kelas explicit Alpa
    if (walasStatus === 'Alpa') {
      byStudentId[st.id] = {
        status: 'Alpa',
        source: 'walas_alpa',
        sourceLabel: `Tanpa Keterangan (Input Wali Kelas${homeroomSuffix})`,
        isLockedByWalas: false,
        walasNote,
      };
      return;
    }

    // 4. Wali Kelas explicit Hadir
    if (walasStatus === 'Hadir') {
      byStudentId[st.id] = {
        status: 'Hadir',
        source: 'walas_hadir',
        sourceLabel: `Hadir (Data Wali Kelas${homeroomSuffix})`,
        isLockedByWalas: false,
        walasNote,
      };
      return;
    }

    // 5. Default automatic Hadir (no Sakit/Izin/Alpa note)
    byStudentId[st.id] = {
      status: 'Hadir',
      source: 'default_hadir',
      sourceLabel: 'Hadir (Otomatis)',
      isLockedByWalas: false,
    };
  });

  return {
    walasSession,
    fallbackMorningWalasSession,
    byStudentId,
    hasAuthoritativeRecord: anyAuthoritative,
  };
}

/**
 * Computes deduplicated daily attendance counts (H, S, I, A) for a student across a list of sessions
 * (one authoritative status per date-slot, avoiding double counting across multiple KBM periods on the same day).
 */
export function computeDeduplicatedStudentAttendance(
  studentId: string,
  sessions: AttendanceSession[]
): { hadir: number; sakit: number; izin: number; alpa: number; totalDays: number } {
  // Group sessions by date (and for Friday, separate sesi 1 vs sesi 2 if both exist)
  const dayBuckets = new Map<string, AttendanceSession[]>();

  sessions.forEach((ses) => {
    if (!ses.records || !ses.records[studentId]) return;
    const dateKey = (ses.date || '').trim().slice(0, 10);
    if (!dateKey) return;
    const dayName = getIndonesianDayFromDate(dateKey);
    const slotKey =
      dayName === 'Jumat'
        ? ses.walasSlot === 'jumat_sesi_2' || (isKbmJournalSession(ses) && (ses.period || 0) >= 6)
          ? `${dateKey}::S2`
          : `${dateKey}::S1`
        : dateKey;

    const arr = dayBuckets.get(slotKey) || [];
    arr.push(ses);
    dayBuckets.set(slotKey, arr);
  });

  let hadir = 0;
  let sakit = 0;
  let izin = 0;
  let alpa = 0;

  dayBuckets.forEach((bucket) => {
    // Prefer Wali Kelas daily record first; check Period 1 Alpa; fallback to KBM records
    const walasRec = bucket.find((s) => isWalasDailySession(s));
    let resolved: AttendanceStatus | null = null;

    if (walasRec) {
      const wStatus = walasRec.records[studentId];
      if (wStatus === 'Sakit' || wStatus === 'Izin') {
        resolved = wStatus;
      } else if (walasRec.period1AlpaByTeacher?.[studentId] || wStatus === 'Alpa') {
        resolved = 'Alpa';
      } else if (wStatus === 'Hadir') {
        resolved = 'Hadir';
      }
    }

    if (!resolved) {
      // If no Wali Kelas daily record exists for that date-slot yet, check KBM sessions (any period)
      const anyKbmAlpa = bucket.some(
        (s) => isKbmJournalSession(s) && s.records[studentId] === 'Alpa'
      );
      if (anyKbmAlpa) {
        resolved = 'Alpa';
      } else {
        bucket.forEach((s) => {
          const stt = s.records[studentId];
          if (stt === 'Alpa') resolved = 'Alpa';
          else if (stt === 'Sakit' && resolved !== 'Alpa') resolved = 'Sakit';
          else if (stt === 'Izin' && resolved !== 'Alpa' && resolved !== 'Sakit') resolved = 'Izin';
          else if (!resolved && stt === 'Hadir') resolved = 'Hadir';
        });
      }
    }

    if (resolved === 'Hadir') hadir++;
    else if (resolved === 'Sakit') sakit++;
    else if (resolved === 'Izin') izin++;
    else if (resolved === 'Alpa') alpa++;
  });

  return {
    hadir,
    sakit,
    izin,
    alpa,
    totalDays: hadir + sakit + izin + alpa,
  };
}
