import { Teacher, ScheduleItem, UserAccount, PicketScheduleItem, PicketJournalEntry, PicketDay, GatePicketScheduleItem } from '../types';
import { consolidateScheduleItems, ConsolidatedScheduleItem } from './scheduleConsolidator';

/**
 * Normalizes a person's name by stripping common Indonesian academic titles and honorifics.
 * Example: "Dra. Hj. Siti Rahmawati, M.Pd" -> "siti rahmawati"
 */
export function normalizePersonName(name: string): string {
  if (!name) return '';
  return name
    .toLowerCase()
    .replace(/\b(dr|dra|drs|ir|hj|h|prof|apt)\.?\b/gi, '')
    .replace(/,\s*[a-z0-9\.\s]+/gi, '') // remove titles after comma: ", S.Pd", ", M.Pd", ", M.Si", etc.
    .replace(/[^\w\s]/g, ' ') // replace punctuation with space
    .replace(/\s+/g, ' ')
    .trim();
}

const isPlaceholderTeacherName = (name: string): boolean => {
  const trimmed = (name || '').trim().toLowerCase();
  if (!trimmed) return true;
  return /^guru\s+g?\d+$/i.test(trimmed) || /^g\d+$/i.test(trimmed);
};

export interface TeacherProfileResolution {
  teacher: Teacher | null;
  teacherCode: string;
  teacherName: string;
  subject: string;
  isResolved: boolean;
}

/**
 * Resolves the Teacher master entity from currentUser with high precision.
 * Prioritizes unique username / ID / exact normalized name before teacherCode
 * so shifted or re-numbered teacher codes can never resolve to another teacher.
 */
export function resolveTeacherProfile(
  currentUser: UserAccount | null | undefined,
  teachers: Teacher[] = []
): TeacherProfileResolution {
  if (!currentUser) {
    return {
      teacher: null,
      teacherCode: '',
      teacherName: '',
      subject: '',
      isResolved: false,
    };
  }

  const cleanUserCode = (currentUser.teacherCode || '').trim().toLowerCase();
  const cleanUsername = (currentUser.username || '').trim().toLowerCase();
  const cleanName = (currentUser.name || '').trim();
  const normUserName = normalizePersonName(cleanName);

  let matchedTeacher: Teacher | null = null;

  // 1. Match by unique username first (most authoritative identity)
  if (cleanUsername) {
    matchedTeacher =
      teachers.find((t) => (t.username || '').trim().toLowerCase() === cleanUsername) || null;
  }

  // 2. Match by ID (handling USR_ prefix)
  if (!matchedTeacher && currentUser.id) {
    const rawId = currentUser.id.replace(/^USR_/, '').trim().toLowerCase();
    matchedTeacher =
      teachers.find((t) => (t.id || '').trim().toLowerCase() === rawId) || null;
  }

  // 3. Match by exact normalized person name
  if (!matchedTeacher && normUserName.length >= 3) {
    matchedTeacher =
      teachers.find((t) => {
        const normT = normalizePersonName(t.name);
        return normT === normUserName && normT.length >= 3;
      }) || null;
  }

  // 4. Fallback to teacherCode ONLY if name does not contradict another real teacher
  if (!matchedTeacher && cleanUserCode) {
    const byCode = teachers.find(
      (t) => (t.teacherCode || '').trim().toLowerCase() === cleanUserCode
    );
    if (byCode) {
      const normCodeTeacher = normalizePersonName(byCode.name);
      if (
        !normUserName ||
        normUserName.length < 3 ||
        !normCodeTeacher ||
        normCodeTeacher === normUserName
      ) {
        matchedTeacher = byCode;
      }
    }
  }

  const teacherCode = matchedTeacher?.teacherCode || currentUser.teacherCode || '';
  const teacherName = matchedTeacher?.name || currentUser.name || '';
  const subject = matchedTeacher?.subject || currentUser.subject || '';

  return {
    teacher: matchedTeacher,
    teacherCode,
    teacherName,
    subject,
    isResolved: Boolean(matchedTeacher || teacherCode),
  };
}

/**
 * Strictly filters schedules so a teacher ONLY sees their own teaching assignments.
 * Guards against code collisions/shifts by verifying teacherName whenever present:
 * a schedule belonging to a different named teacher is NEVER leaked even if teacherCode matches.
 */
export function getTeacherSchedules(
  schedules: ScheduleItem[],
  currentUser: UserAccount | null | undefined,
  teachers: Teacher[] = []
): ScheduleItem[] {
  if (!currentUser) return [];

  const { teacherCode, teacherName, teacher } = resolveTeacherProfile(currentUser, teachers);

  const validCodes = new Set<string>();
  if (teacherCode) validCodes.add(teacherCode.trim().toLowerCase());
  if (teacher?.teacherCode) validCodes.add(teacher.teacherCode.trim().toLowerCase());

  const validNames = new Set<string>();
  if (teacherName) validNames.add(teacherName.trim().toLowerCase());
  if (teacher?.name) validNames.add(teacher.name.trim().toLowerCase());

  const validNormNames = new Set<string>();
  if (teacherName) {
    const n = normalizePersonName(teacherName);
    if (n.length >= 3) validNormNames.add(n);
  }
  if (teacher?.name) {
    const n = normalizePersonName(teacher.name);
    if (n.length >= 3) validNormNames.add(n);
  }

  const validUsernames = new Set<string>();
  if (currentUser.username) validUsernames.add(currentUser.username.trim().toLowerCase());
  if (teacher?.username) validUsernames.add(teacher.username.trim().toLowerCase());

  // If no identifying teacher information found at all, strictly return empty (no leakage)
  if (
    validCodes.size === 0 &&
    validNames.size === 0 &&
    validNormNames.size === 0 &&
    validUsernames.size === 0
  ) {
    return [];
  }

  return schedules.filter((s) => {
    const sCode = (s.teacherCode || '').trim().toLowerCase();
    const sName = (s.teacherName || '').trim().toLowerCase();
    const normS = normalizePersonName(sName);
    const hasRealScheduleName = Boolean(sName) && !isPlaceholderTeacherName(sName);

    // 1. Exact or normalized person name match (most reliable when schedule carries teacherName)
    if (hasRealScheduleName) {
      if (validNames.has(sName)) return true;
      if (normS.length >= 3 && validNormNames.has(normS)) return true;

      // CRITICAL SAFEGUARD: If schedule explicitly names a DIFFERENT teacher,
      // reject it even if teacherCode happens to match (prevents cross-teacher leakage on code shift!)
      if (validNormNames.size > 0 && normS.length >= 3) {
        return false;
      }
    }

    // 2. Fallback to teacherCode / username only when schedule has no real teacher name
    if (sCode && validCodes.has(sCode)) return true;
    if (sCode && validUsernames.has(sCode)) return true;

    return false;
  });
}

/**
 * Returns consolidated schedule blocks (e.g. Jam 1-3 07:00-09:15) strictly for this teacher.
 */
export function getTeacherConsolidatedSchedules(
  schedules: ScheduleItem[],
  currentUser: UserAccount | null | undefined,
  teachers: Teacher[] = []
): ConsolidatedScheduleItem[] {
  const rawTeacherSchedules = getTeacherSchedules(schedules, currentUser, teachers);
  return consolidateScheduleItems(rawTeacherSchedules);
}

/**
 * Returns strictly the unique class IDs taught by this teacher from their schedule.
 */
export function getTeacherTaughtClasses(
  schedules: ScheduleItem[],
  currentUser: UserAccount | null | undefined,
  teachers: Teacher[] = []
): string[] {
  const teacherSchedules = getTeacherSchedules(schedules, currentUser, teachers);
  const classes = Array.from(new Set(teacherSchedules.map((s) => s.classId.toUpperCase())));
  return classes.sort();
}

/**
 * Returns the Indonesian school day name ('Senin'..'Sabtu') for a Date or YYYY-MM-DD string.
 * Sundays default to 'Senin' when fallbackMonday is true.
 */
export function getIndonesianDayName(dateInput?: Date | string, fallbackMonday = true): PicketDay {
  let d: Date;
  if (!dateInput) {
    d = new Date();
  } else if (typeof dateInput === 'string') {
    const parts = dateInput.split('-').map(Number);
    d = parts.length === 3 ? new Date(parts[0], parts[1] - 1, parts[2]) : new Date(dateInput);
  } else {
    d = dateInput;
  }
  const map: Record<number, PicketDay> = {
    1: 'Senin',
    2: 'Selasa',
    3: 'Rabu',
    4: 'Kamis',
    5: 'Jumat',
    6: 'Sabtu',
  };
  return map[d.getDay()] || (fallbackMonday ? 'Senin' : 'Sabtu');
}

/**
 * Strictly filters Jadwal Piket Guru so a teacher ONLY sees their own duty shifts.
 * Matches by teacherUsername / teacherId / exact normalized teacherName and blocks cross-teacher leakage.
 */
export function getTeacherPicketSchedules(
  picketSchedules: PicketScheduleItem[],
  currentUser: UserAccount | null | undefined,
  teachers: Teacher[] = []
): PicketScheduleItem[] {
  if (!currentUser || !Array.isArray(picketSchedules) || picketSchedules.length === 0) return [];

  const { teacherCode, teacherName, teacher } = resolveTeacherProfile(currentUser, teachers);

  const validUsernames = new Set<string>();
  if (currentUser.username) validUsernames.add(currentUser.username.trim().toLowerCase());
  if (teacher?.username) validUsernames.add(teacher.username.trim().toLowerCase());

  const validIds = new Set<string>();
  if (teacher?.id) validIds.add(teacher.id.trim().toLowerCase());
  if (currentUser.id) validIds.add(currentUser.id.replace(/^USR_/, '').trim().toLowerCase());

  const validNames = new Set<string>();
  if (teacherName) validNames.add(teacherName.trim().toLowerCase());
  if (teacher?.name) validNames.add(teacher.name.trim().toLowerCase());
  if (currentUser.name) validNames.add(currentUser.name.trim().toLowerCase());

  const validNormNames = new Set<string>();
  validNames.forEach((n) => {
    const norm = normalizePersonName(n);
    if (norm.length >= 3) validNormNames.add(norm);
  });

  const validCodes = new Set<string>();
  if (teacherCode) validCodes.add(teacherCode.trim().toLowerCase());
  if (teacher?.teacherCode) validCodes.add(teacher.teacherCode.trim().toLowerCase());

  return picketSchedules.filter((p) => {
    const pUser = (p.teacherUsername || '').trim().toLowerCase();
    const pId = (p.teacherId || '').trim().toLowerCase();
    const pName = (p.teacherName || '').trim().toLowerCase();
    const normPName = normalizePersonName(pName);
    const pCode = (p.teacherCode || '').trim().toLowerCase();

    if (pUser && validUsernames.has(pUser)) return true;
    if (pId && validIds.has(pId)) return true;
    if (pName && validNames.has(pName)) return true;
    if (normPName.length >= 3 && validNormNames.has(normPName)) return true;

    // Reject if picket item explicitly names a DIFFERENT teacher
    if (normPName.length >= 3 && validNormNames.size > 0) return false;

    if (pCode && validCodes.has(pCode)) return true;
    return false;
  });
}

/**
 * Strictly filters Jurnal Piket entries authored by the logged-in teacher.
 */
export function getTeacherPicketJournals(
  journals: PicketJournalEntry[],
  currentUser: UserAccount | null | undefined,
  teachers: Teacher[] = []
): PicketJournalEntry[] {
  if (!currentUser || !Array.isArray(journals) || journals.length === 0) return [];

  const { teacherName, teacher } = resolveTeacherProfile(currentUser, teachers);

  const validUsernames = new Set<string>();
  if (currentUser.username) validUsernames.add(currentUser.username.trim().toLowerCase());
  if (teacher?.username) validUsernames.add(teacher.username.trim().toLowerCase());

  const validNormNames = new Set<string>();
  [teacherName, teacher?.name, currentUser.name].forEach((n) => {
    const norm = normalizePersonName(n || '');
    if (norm.length >= 3) validNormNames.add(norm);
  });

  return journals.filter((j) => {
    const jUser = (j.teacherUsername || '').trim().toLowerCase();
    const normJName = normalizePersonName(j.teacherName || '');
    if (jUser && validUsernames.has(jUser)) return true;
    if (normJName.length >= 3 && validNormNames.has(normJName)) return true;
    return false;
  });
}

/**
 * Strictly filters Jadwal Piket Gerbang Sekolah (2 guru/hari, 1x per bulan) for the logged-in teacher.
 * Matches if the teacher is assigned as Petugas 1 OR Petugas 2.
 */
export function getTeacherGatePicketSchedules(
  gateSchedules: GatePicketScheduleItem[],
  currentUser: UserAccount | null | undefined,
  teachers: Teacher[] = []
): Array<GatePicketScheduleItem & { partnerName: string; slotRole: 1 | 2 }> {
  if (!currentUser || !Array.isArray(gateSchedules) || gateSchedules.length === 0) return [];

  const { teacherCode, teacherName, teacher } = resolveTeacherProfile(currentUser, teachers);

  const validUsernames = new Set<string>();
  if (currentUser.username) validUsernames.add(currentUser.username.trim().toLowerCase());
  if (teacher?.username) validUsernames.add(teacher.username.trim().toLowerCase());

  const validIds = new Set<string>();
  if (teacher?.id) validIds.add(teacher.id.trim().toLowerCase());
  if (currentUser.id) validIds.add(currentUser.id.replace(/^USR_/, '').trim().toLowerCase());

  const validNormNames = new Set<string>();
  [teacherName, teacher?.name, currentUser.name].forEach((n) => {
    const norm = normalizePersonName(n || '');
    if (norm.length >= 3) validNormNames.add(norm);
  });

  const validCodes = new Set<string>();
  if (teacherCode) validCodes.add(teacherCode.trim().toLowerCase());
  if (teacher?.teacherCode) validCodes.add(teacher.teacherCode.trim().toLowerCase());

  const matchesPerson = (
    pId?: string,
    pUser?: string,
    pCode?: string,
    pName?: string
  ): boolean => {
    const id = (pId || '').trim().toLowerCase();
    const user = (pUser || '').trim().toLowerCase();
    const code = (pCode || '').trim().toLowerCase();
    const norm = normalizePersonName(pName || '');

    if (user && validUsernames.has(user)) return true;
    if (id && validIds.has(id)) return true;
    if (norm.length >= 3 && validNormNames.has(norm)) return true;
    if (norm.length >= 3 && validNormNames.size > 0) return false;
    if (code && validCodes.has(code)) return true;
    return false;
  };

  const matched: Array<GatePicketScheduleItem & { partnerName: string; slotRole: 1 | 2 }> = [];
  gateSchedules.forEach((item) => {
    if (
      matchesPerson(item.teacher1Id, item.teacher1Username, item.teacher1Code, item.teacher1Name)
    ) {
      matched.push({ ...item, partnerName: item.teacher2Name || '-', slotRole: 1 });
    } else if (
      matchesPerson(item.teacher2Id, item.teacher2Username, item.teacher2Code, item.teacher2Name)
    ) {
      matched.push({ ...item, partnerName: item.teacher1Name || '-', slotRole: 2 });
    }
  });

  return matched.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Returns active school days (Senin..Jumat, optionally Sabtu) in YYYY-MM-DD format for a given YYYY-MM month.
 */
export function getSchoolDaysInMonth(monthKey: string, includeSaturday = false): string[] {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!year || !month || month < 1 || month > 12) return [];

  const daysInMonth = new Date(year, month, 0).getDate();
  const result: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month - 1, d);
    const dow = dt.getDay(); // 0=Sun, 6=Sat
    if (dow === 0) continue;
    if (dow === 6 && !includeSaturday) continue;
    result.push(
      `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    );
  }
  return result;
}

/**
 * Generates a monthly 2-teacher-per-day gate picket schedule where each pair serves ONCE per month,
 * and the exact same ordered pairs repeat in the following months (e.g. Pair #1 in Jan -> Pair #1 in Feb).
 */
export function generateMonthlyGatePicketRotation(params: {
  pairs: Array<{
    teacher1: { id?: string; code?: string; username?: string; name: string };
    teacher2: { id?: string; code?: string; username?: string; name: string };
    notes?: string;
  }>;
  startMonthKey: string; // e.g. '2026-01'
  monthCount: number; // e.g. 1..12
  timeRange?: string;
  includeSaturday?: boolean;
  academicYear?: string;
  semester?: 'Ganjil' | 'Genap';
}): Omit<GatePicketScheduleItem, 'id'>[] {
  const {
    pairs,
    startMonthKey,
    monthCount,
    timeRange = '06.30-07.15',
    includeSaturday = false,
    academicYear,
    semester,
  } = params;

  const [startYear, startMonth] = startMonthKey.split('-').map(Number);
  if (!startYear || !startMonth || pairs.length === 0) return [];

  const output: Omit<GatePicketScheduleItem, 'id'>[] = [];

  for (let offset = 0; offset < Math.max(1, Math.min(12, monthCount)); offset++) {
    const d = new Date(startYear, startMonth - 1 + offset, 1);
    const mKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const schoolDays = getSchoolDaysInMonth(mKey, includeSaturday);

    // Pair #1 gets school day #1 of the month, Pair #2 gets school day #2, etc. (strictly 1x per month per pair)
    pairs.forEach((pair, idx) => {
      if (idx >= schoolDays.length) return;
      const dateStr = schoolDays[idx];
      output.push({
        date: dateStr,
        day: getIndonesianDayName(dateStr),
        monthKey: mKey,
        slotOrder: idx + 1,
        timeRange,
        teacher1Id: pair.teacher1.id,
        teacher1Code: pair.teacher1.code,
        teacher1Username: pair.teacher1.username,
        teacher1Name: pair.teacher1.name,
        teacher2Id: pair.teacher2.id,
        teacher2Code: pair.teacher2.code,
        teacher2Username: pair.teacher2.username,
        teacher2Name: pair.teacher2.name,
        notes: pair.notes || 'Penjagaan Piket Gerbang Sekolah (Pagi)',
        academicYear,
        semester,
      });
    });
  }

  return output;
}

