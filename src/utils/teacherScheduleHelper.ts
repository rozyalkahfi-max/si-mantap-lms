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
 * Strictly filters Jadwal Piket Gerbang Sekolah (2 atau 3 guru/hari, 1–4x per bulan) for the logged-in teacher.
 * Matches if the teacher is assigned as Petugas 1, Petugas 2, OR Petugas 3.
 */
export function getTeacherGatePicketSchedules(
  gateSchedules: GatePicketScheduleItem[],
  currentUser: UserAccount | null | undefined,
  teachers: Teacher[] = []
): Array<
  GatePicketScheduleItem & {
    partnerName: string;
    partnerNames: string[];
    slotRole: 1 | 2 | 3;
    officerCount: 2 | 3;
  }
> {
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

  const matched: Array<
    GatePicketScheduleItem & {
      partnerName: string;
      partnerNames: string[];
      slotRole: 1 | 2 | 3;
      officerCount: 2 | 3;
    }
  > = [];

  gateSchedules.forEach((item) => {
    const t3Name = (item.teacher3Name || '').trim();
    const hasThird = Boolean(t3Name);
    const officerCount: 2 | 3 = hasThird ? 3 : 2;

    if (
      matchesPerson(item.teacher1Id, item.teacher1Username, item.teacher1Code, item.teacher1Name)
    ) {
      const partners = [item.teacher2Name, ...(hasThird ? [t3Name] : [])].filter(Boolean);
      matched.push({
        ...item,
        partnerNames: partners,
        partnerName: partners.join(' & ') || '-',
        slotRole: 1,
        officerCount,
      });
    } else if (
      matchesPerson(item.teacher2Id, item.teacher2Username, item.teacher2Code, item.teacher2Name)
    ) {
      const partners = [item.teacher1Name, ...(hasThird ? [t3Name] : [])].filter(Boolean);
      matched.push({
        ...item,
        partnerNames: partners,
        partnerName: partners.join(' & ') || '-',
        slotRole: 2,
        officerCount,
      });
    } else if (
      hasThird &&
      matchesPerson(item.teacher3Id, item.teacher3Username, item.teacher3Code, t3Name)
    ) {
      const partners = [item.teacher1Name, item.teacher2Name].filter(Boolean);
      matched.push({
        ...item,
        partnerNames: partners,
        partnerName: partners.join(' & ') || '-',
        slotRole: 3,
        officerCount,
      });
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

export type GatePicketGroupingMode = 'auto_fit' | 'prefer_two' | 'prefer_three';

export interface GatePicketOfficerRef {
  id?: string;
  code?: string;
  username?: string;
  name: string;
}

export interface GatePicketGroup {
  slot: number;
  teacher1: GatePicketOfficerRef;
  teacher2: GatePicketOfficerRef;
  teacher3?: GatePicketOfficerRef;
  notes?: string;
}

/**
 * Distributes active teachers cleanly into groups of 2 and 3 officers per day (1x per month per teacher).
 * - 'auto_fit': Fits all teachers into the available school days of the month by combining 2-officer and 3-officer days.
 * - 'prefer_two': Mostly 2 officers/day; if teacher count is odd, the last group becomes 3 officers (no teacher left out).
 * - 'prefer_three': Mostly 3 officers/day; remainder forms 2-officer day(s) cleanly.
 */
export function buildGatePicketGroups(
  teachers: Teacher[],
  mode: GatePicketGroupingMode = 'auto_fit',
  availableDaysInMonth = 20
): GatePicketGroup[] {
  const pool: GatePicketOfficerRef[] = teachers
    .filter((t) => t.status === 'Aktif' && t.name)
    .map((t) => ({
      id: t.id,
      code: t.teacherCode,
      username: t.username,
      name: t.name,
    }));

  const n = pool.length;
  if (n < 2) return [];

  let groupSizes: Array<2 | 3> = [];

  if (mode === 'prefer_three') {
    const rem = n % 3;
    if (rem === 0) {
      groupSizes = Array(n / 3).fill(3);
    } else if (rem === 2) {
      groupSizes = [...Array(Math.floor(n / 3)).fill(3), 2];
    } else {
      // rem === 1 (n >= 4): convert one 3+1 into 2+2
      const threes = Math.max(0, Math.floor(n / 3) - 1);
      groupSizes = [...Array(threes).fill(3), 2, 2];
    }
  } else if (mode === 'prefer_two') {
    if (n % 2 === 0) {
      groupSizes = Array(n / 2).fill(2);
    } else {
      const twos = Math.max(0, Math.floor((n - 3) / 2));
      groupSizes = [...Array(twos).fill(2), 3];
    }
  } else {
    // 'auto_fit': use 2-person and 3-person groups so everyone fits inside availableDaysInMonth
    const maxDays = Math.max(1, availableDaysInMonth);
    if (n <= maxDays * 2) {
      // Enough school days for pairs of 2 (with 1 group of 3 if odd)
      if (n % 2 === 0) {
        groupSizes = Array(n / 2).fill(2);
      } else {
        const twos = Math.max(0, Math.floor((n - 3) / 2));
        groupSizes = [...Array(twos).fill(2), 3];
      }
    } else {
      // More teachers than 2 * maxDays: upgrade exact number of days from 2 -> 3 officers
      const threeCount = Math.min(maxDays, n - maxDays * 2);
      const twoCount = Math.max(0, maxDays - threeCount);
      groupSizes = [...Array(threeCount).fill(3), ...Array(twoCount).fill(2)];
      // If teacher count still exceeds 3 * maxDays, remaining teachers won't exceed capacity of 3/day
    }
  }

  const groups: GatePicketGroup[] = [];
  let cursor = 0;
  groupSizes.forEach((size, idx) => {
    if (cursor + 1 >= n) return;
    const t1 = pool[cursor];
    const t2 = pool[cursor + 1];
    const t3 = size === 3 && cursor + 2 < n ? pool[cursor + 2] : undefined;
    cursor += t3 ? 3 : 2;
    groups.push({
      slot: idx + 1,
      teacher1: t1,
      teacher2: t2,
      teacher3: t3,
      notes: `Piket Gerbang Utama (${t3 ? '3 Petugas' : '2 Petugas'} · Kelompok #${idx + 1})`,
    });
  });

  return groups;
}

/**
 * Generates a monthly 2-or-3-teacher-per-day gate picket schedule (min 1x, max 4x per month per teacher).
 * When fillAllSchoolDays is true and group count < school days in a month, groups cycle evenly across the
 * remaining school days of that month without exceeding maxPerMonth (default 4) per teacher.
 */
export function generateMonthlyGatePicketRotation(params: {
  pairs: Array<{
    teacher1: GatePicketOfficerRef;
    teacher2: GatePicketOfficerRef;
    teacher3?: GatePicketOfficerRef;
    notes?: string;
  }>;
  startMonthKey: string; // e.g. '2026-01'
  monthCount: number; // e.g. 1..12
  timeRange?: string;
  includeSaturday?: boolean;
  fillAllSchoolDays?: boolean;
  maxPerMonth?: number; // default 4 (aturan: min 1x, maks 4x sebulan)
  academicYear?: string;
  semester?: 'Ganjil' | 'Genap';
}): Omit<GatePicketScheduleItem, 'id'>[] {
  const {
    pairs,
    startMonthKey,
    monthCount,
    timeRange = '06.30-07.15',
    includeSaturday = false,
    fillAllSchoolDays = false,
    maxPerMonth = 4,
    academicYear,
    semester,
  } = params;

  const [startYear, startMonth] = startMonthKey.split('-').map(Number);
  if (!startYear || !startMonth || pairs.length === 0) return [];

  const cap = Math.max(1, Math.min(4, maxPerMonth));
  const output: Omit<GatePicketScheduleItem, 'id'>[] = [];

  for (let offset = 0; offset < Math.max(1, Math.min(12, monthCount)); offset++) {
    const d = new Date(startYear, startMonth - 1 + offset, 1);
    const mKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const schoolDays = getSchoolDaysInMonth(mKey, includeSaturday);
    const teacherCounts = new Map<string, number>();

    const totalDaysToAssign = fillAllSchoolDays
      ? schoolDays.length
      : Math.min(pairs.length, schoolDays.length);

    let assignedCount = 0;
    for (let dayIdx = 0; dayIdx < totalDaysToAssign; dayIdx++) {
      const group = pairs[dayIdx % pairs.length];
      const hasThird = Boolean(group.teacher3?.name?.trim());
      const keys = [
        normalizePersonName(group.teacher1.name) || group.teacher1.name.toLowerCase(),
        normalizePersonName(group.teacher2.name) || group.teacher2.name.toLowerCase(),
        ...(hasThird && group.teacher3
          ? [normalizePersonName(group.teacher3.name) || group.teacher3.name.toLowerCase()]
          : []),
      ];

      // Respect maxPerMonth cap (max 4x per month per teacher)
      if (keys.some((k) => (teacherCounts.get(k) || 0) >= cap)) {
        continue;
      }

      const dateStr = schoolDays[dayIdx];
      keys.forEach((k) => teacherCounts.set(k, (teacherCounts.get(k) || 0) + 1));
      assignedCount++;

      output.push({
        date: dateStr,
        day: getIndonesianDayName(dateStr),
        monthKey: mKey,
        slotOrder: assignedCount,
        timeRange,
        teacher1Id: group.teacher1.id,
        teacher1Code: group.teacher1.code,
        teacher1Username: group.teacher1.username,
        teacher1Name: group.teacher1.name,
        teacher2Id: group.teacher2.id,
        teacher2Code: group.teacher2.code,
        teacher2Username: group.teacher2.username,
        teacher2Name: group.teacher2.name,
        teacher3Id: hasThird ? group.teacher3?.id : undefined,
        teacher3Code: hasThird ? group.teacher3?.code : undefined,
        teacher3Username: hasThird ? group.teacher3?.username : undefined,
        teacher3Name: hasThird ? group.teacher3?.name.trim() : undefined,
        notes:
          group.notes ||
          `Penjagaan Piket Gerbang Sekolah (${hasThird ? '3 Petugas' : '2 Petugas'})`,
        academicYear,
        semester,
      });
    }
  }

  return output;
}


