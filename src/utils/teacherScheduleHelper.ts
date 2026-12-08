import { Teacher, ScheduleItem, UserAccount, Subject } from '../types';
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

export interface TeacherProfileResolution {
  teacher: Teacher | null;
  teacherCode: string;
  teacherName: string;
  subject: string;
  isResolved: boolean;
}

/**
 * Resolves the Teacher master entity from currentUser with high precision.
 * Prevents defaulting to arbitrary codes like G01.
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

  // 1. Match by teacherCode in master teachers
  let matchedTeacher: Teacher | null = null;
  if (cleanUserCode) {
    matchedTeacher = teachers.find(
      (t) => (t.teacherCode || '').trim().toLowerCase() === cleanUserCode
    ) || null;
  }

  // 2. Match by username
  if (!matchedTeacher && cleanUsername) {
    matchedTeacher = teachers.find(
      (t) => (t.username || '').trim().toLowerCase() === cleanUsername
    ) || null;
  }

  // 3. Match by ID (handling USR_ prefix)
  if (!matchedTeacher && currentUser.id) {
    const rawId = currentUser.id.replace(/^USR_/, '').trim().toLowerCase();
    matchedTeacher = teachers.find(
      (t) => (t.id || '').trim().toLowerCase() === rawId
    ) || null;
  }

  // 4. Match by normalized name
  if (!matchedTeacher && normUserName.length >= 3) {
    matchedTeacher = teachers.find((t) => {
      const normT = normalizePersonName(t.name);
      return normT === normUserName && normT.length >= 3;
    }) || null;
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
 * Never leaks other teachers' classes or schedules.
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

    // 1. Strict teacher code match (e.g. "G01", "G03")
    if (sCode && validCodes.has(sCode)) return true;

    // 2. Strict exact name match
    if (sName && validNames.has(sName)) return true;

    // 3. Normalized person name equality
    if (sName) {
      const normS = normalizePersonName(sName);
      if (normS.length >= 3 && validNormNames.has(normS)) return true;
    }

    // 4. Code matches username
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
