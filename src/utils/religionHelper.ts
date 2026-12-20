import { ClassRoom, ScheduleItem, Student, StudentReligion, Subject } from '../types';

export const STUDENT_RELIGIONS: readonly StudentReligion[] = [
  'Islam',
  'Kristen',
  'Katolik',
  'Hindu',
  'Buddha',
  'Konghucu',
] as const;

export const RELIGION_SUBJECT_LABEL: Record<StudentReligion, string> = {
  Islam: 'Pendidikan Agama Islam (PAI)',
  Kristen: 'Pendidikan Agama Kristen Protestan (PAKP)',
  Katolik: 'Pendidikan Agama Katolik (PAKK)',
  Hindu: 'Pendidikan Agama Hindu (PAH)',
  Buddha: 'Pendidikan Agama Buddha (PAB)',
  Konghucu: 'Pendidikan Agama Konghucu (PAKH)',
};

export const RELIGION_DEFAULT_CODE: Record<StudentReligion, string> = {
  Islam: 'PAI',
  Kristen: 'PAKP',
  Katolik: 'PAKK',
  Hindu: 'PAH',
  Buddha: 'PAB',
  Konghucu: 'PAKH',
};

/**
 * Normalizes any Indonesian religion string or code (e.g. "Kristen Protestan", "PAKP", "Katholik", "PAH")
 * into a canonical StudentReligion value.
 */
export function normalizeStudentReligion(raw?: string | null): StudentReligion | undefined {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!clean || clean === '-' || clean === 'null' || clean === 'undefined') return undefined;

  if (
    clean.includes('katolik') ||
    clean.includes('katholik') ||
    clean === 'pakk' ||
    clean === 'pakt'
  ) {
    return 'Katolik';
  }
  if (
    clean.includes('kristen') ||
    clean.includes('protestan') ||
    clean === 'pakp' ||
    clean === 'pak' ||
    clean === 'pakr'
  ) {
    return 'Kristen';
  }
  if (clean.includes('hindu') || clean === 'pah' || clean === 'pahd') {
    return 'Hindu';
  }
  if (clean.includes('buddha') || clean.includes('budha') || clean === 'pab') {
    return 'Buddha';
  }
  if (clean.includes('konghucu') || clean.includes('khonghucu') || clean === 'pakh') {
    return 'Konghucu';
  }
  if (
    clean.includes('islam') ||
    clean.includes('muslim') ||
    clean === 'pai' ||
    clean === 'paibp' ||
    clean === 'pais'
  ) {
    return 'Islam';
  }

  return undefined;
}

/**
 * Detects whether a subject code / name is a religious education subject (PAI, PAKP, PAKK, PAH, PAB, PAKH).
 * Returns null for non-religion subjects (MAT, BIN, IPA, etc.).
 */
export function detectSubjectReligion(
  subjectCode?: string | null,
  subjectName?: string | null
): StudentReligion | null {
  const code = String(subjectCode || '')
    .trim()
    .toUpperCase()
    .replace(/[\s._-]+/g, '');
  const name = String(subjectName || '')
    .trim()
    .toLowerCase();

  // 1. Check specific non-Islam religions first (more specific than generic "Pendidikan Agama")
  if (
    code === 'PAKK' ||
    code === 'PAKT' ||
    code.startsWith('PAKK') ||
    name.includes('katolik') ||
    name.includes('katholik') ||
    /\bpakk\b/.test(name)
  ) {
    return 'Katolik';
  }

  if (
    code === 'PAKP' ||
    code === 'PAKR' ||
    code === 'PAK' ||
    code.startsWith('PAKP') ||
    name.includes('kristen') ||
    name.includes('protestan') ||
    /\bpakp\b/.test(name)
  ) {
    return 'Kristen';
  }

  if (
    code === 'PAH' ||
    code === 'PAHD' ||
    code.startsWith('PAH') ||
    name.includes('hindu') ||
    /\bpah\b/.test(name)
  ) {
    return 'Hindu';
  }

  if (
    code === 'PAB' ||
    code.startsWith('PAB') ||
    name.includes('buddha') ||
    name.includes('budha') ||
    /\bpab\b/.test(name)
  ) {
    return 'Buddha';
  }

  if (
    code === 'PAKH' ||
    code.startsWith('PAKH') ||
    name.includes('konghucu') ||
    name.includes('khonghucu') ||
    /\bpakh\b/.test(name)
  ) {
    return 'Konghucu';
  }

  if (
    code === 'PAI' ||
    code === 'PAIBP' ||
    code === 'PAIS' ||
    code.startsWith('PAI') ||
    name.includes('agama islam') ||
    name.includes('pendidikan agama islam') ||
    /\bpai\b/.test(name) ||
    name.includes('pendidikan agama dan budi pekerti')
  ) {
    return 'Islam';
  }

  return null;
}

/**
 * Detects whether a teacher teaches a religious education subject based on their master subject
 * and/or their assigned schedule items.
 */
export function detectTeacherReligion(
  teacherSubject?: string | null,
  teacherSchedules: ScheduleItem[] = []
): StudentReligion | null {
  const fromSubject = detectSubjectReligion(teacherSubject, teacherSubject);
  if (fromSubject) return fromSubject;

  for (const s of teacherSchedules) {
    const fromSch = detectSubjectReligion(s.subjectCode, s.subjectName);
    if (fromSch) return fromSch;
  }
  return null;
}

/**
 * Checks if any student in the school already has a religion value populated.
 */
export function hasAnyStudentReligionData(students: Student[]): boolean {
  return students.some((s) => Boolean(normalizeStudentReligion(s.religion)));
}

/**
 * Extracts a target grade level ('7' | '8' | '9') from a grouped/non-standard religion classId
 * such as "7", "KELAS 7", "7 HINDU", "VII", "PAH 8", "9A-9H".
 */
function extractGradeFromGroupedClassId(classId: string): '7' | '8' | '9' | null {
  const upper = (classId || '').trim().toUpperCase();
  if (!upper) return null;
  // Exact homeroom like "7A", "8B", "9H" is NOT a grouped grade class
  if (/^[789][A-Z]$/.test(upper)) return null;

  if (/(^|[^0-9])7([^0-9]|$)/.test(upper) || /\bVII\b/.test(upper)) return '7';
  if (/(^|[^0-9])8([^0-9]|$)/.test(upper) || /\bVIII\b/.test(upper)) return '8';
  if (/(^|[^0-9])9([^0-9]|$)/.test(upper) || /\bIX\b/.test(upper)) return '9';
  return null;
}

/**
 * Filters students for a given classId and optional religious education subject.
 *
 * - For normal subjects (targetReligion === null): returns students strictly in `classId`.
 * - For religion subjects (PAI / PAKP / PAKK / PAH / PAB / PAKH):
 *   - If `classId` matches a real homeroom class (e.g. "7A"): returns ONLY students in "7A"
 *     whose `religion === targetReligion`.
 *   - If `classId` is a grouped grade label (e.g. "7", "7 HINDU", "KELAS 7", "PAH 7"):
 *     returns ALL students in grade 7 whose `religion === targetReligion`.
 *   - If `classId` is an all-school religion label (e.g. "SEMUA", "ALL", "HINDU", "PAH") or
 *     doesn't match any homeroom class: returns ALL students matching `targetReligion`.
 *   - Backward-compatible safeguard: if NO student in the entire database has `religion` filled
 *     yet and `targetReligion === 'Islam'`, falls back to class members so PAI isn't broken before
 *     the Admin uploads the Agama column.
 */
export function filterStudentsForSubjectClass(
  students: Student[],
  classId: string,
  targetReligion: StudentReligion | null,
  options?: { activeOnly?: boolean }
): Student[] {
  const activeOnly = options?.activeOnly ?? false;
  const pool = activeOnly ? students.filter((s) => s.status === 'Aktif') : students;
  const cleanClassId = (classId || '').trim().toUpperCase();

  if (!targetReligion) {
    if (!cleanClassId) return [];
    return pool
      .filter((s) => s.classId.trim().toUpperCase() === cleanClassId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  const anyReligionPopulated = hasAnyStudentReligionData(students);

  // Check if classId matches an actual homeroom class that has students
  const exactClassStudents = cleanClassId
    ? pool.filter((s) => s.classId.trim().toUpperCase() === cleanClassId)
    : [];

  const isExactHomeroom = /^[789][A-Z]$/.test(cleanClassId);

  let scopedPool: Student[];
  if (exactClassStudents.length > 0 || isExactHomeroom) {
    scopedPool = exactClassStudents;
  } else {
    const groupedGrade = extractGradeFromGroupedClassId(cleanClassId);
    if (groupedGrade) {
      scopedPool = pool.filter((s) => s.classId.trim().toUpperCase().startsWith(groupedGrade));
    } else if (!cleanClassId || cleanClassId === 'ALL' || cleanClassId === 'SEMUA' || exactClassStudents.length === 0) {
      // Unmatched religion-group class label (e.g. "HINDU", "PAKP", "KELAS PAH") -> match across school
      scopedPool = pool;
    } else {
      scopedPool = exactClassStudents;
    }
  }

  if (!anyReligionPopulated && targetReligion === 'Islam') {
    return scopedPool.sort((a, b) => a.name.localeCompare(b.name));
  }

  return scopedPool
    .filter((s) => normalizeStudentReligion(s.religion) === targetReligion)
    .sort((a, b) => a.classId.localeCompare(b.classId) || a.name.localeCompare(b.name));
}

/**
 * Returns sorted list of unique homeroom classIds that contain at least one active student
 * with the specified religion.
 */
export function getClassesWithReligionStudents(
  students: Student[],
  targetReligion: StudentReligion
): string[] {
  const classSet = new Set<string>();
  students.forEach((s) => {
    if (s.status !== 'Aktif') return;
    if (normalizeStudentReligion(s.religion) === targetReligion && s.classId) {
      classSet.add(s.classId.trim().toUpperCase());
    }
  });
  return Array.from(classSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/**
 * Resolves the effective list of rombel classIds taught by a teacher.
 *
 * For PAH (Hindu), PAKP (Kristen), PAKK (Katolik), PAB (Buddha), PAKH (Konghucu):
 * automatically includes every homeroom class that has students of that religion,
 * merged with any valid scheduled classes, so their rombels appear automatically!
 *
 * For PAI (Islam):
 * - If the teacher already has scheduled classes (e.g. 7A-7H), uses those scheduled classes
 *   (so multiple PAI teachers don't overlap each other's rombels).
 * - If the teacher has no scheduled classes yet, auto-includes all rombels with Islam students.
 */
export function getEffectiveTeacherClassIds(params: {
  scheduledClassIds: string[];
  teacherReligion: StudentReligion | null;
  students: Student[];
  classes: ClassRoom[];
}): string[] {
  const { scheduledClassIds, teacherReligion, students, classes } = params;
  const knownClassIds = new Set(classes.map((c) => c.classId.trim().toUpperCase()));
  const cleanScheduled = Array.from(
    new Set(scheduledClassIds.map((c) => c.trim().toUpperCase()).filter(Boolean))
  );

  if (!teacherReligion) {
    return cleanScheduled.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  const autoReligionClassIds = getClassesWithReligionStudents(students, teacherReligion);

  // For minority religion teachers (Hindu, Kristen, Katolik, Buddha, Konghucu):
  // Always auto-route every rombel that has students of that religion into their rombel list!
  if (teacherReligion !== 'Islam') {
    const merged = new Set<string>(autoReligionClassIds);
    cleanScheduled.forEach((cid) => {
      // Only keep scheduled classId if it's a real homeroom with matching students OR if auto list is empty
      if (knownClassIds.has(cid)) {
        const hasMatch = students.some(
          (s) =>
            s.status === 'Aktif' &&
            s.classId.trim().toUpperCase() === cid &&
            normalizeStudentReligion(s.religion) === teacherReligion
        );
        if (hasMatch || autoReligionClassIds.length === 0) {
          merged.add(cid);
        }
      }
    });
    return Array.from(merged).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  // For PAI (Islam): respect scheduled homeroom classes when present; otherwise auto-include all rombels with Islam students
  const validScheduledHomerooms = cleanScheduled.filter((cid) => knownClassIds.has(cid));
  if (validScheduledHomerooms.length > 0) {
    return validScheduledHomerooms.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }
  return autoReligionClassIds.length > 0 ? autoReligionClassIds : cleanScheduled;
}

/**
 * Finds the best matching Subject object in master subjects for a religion teacher,
 * or synthesizes a clean fallback Subject descriptor when the teacher has no schedule yet.
 */
export function resolveReligionTeacherSubject(
  subjects: Subject[],
  teacherReligion: StudentReligion,
  teacherSubjectName?: string
): Subject {
  const matched = subjects.find(
    (sub) => detectSubjectReligion(sub.code, sub.name) === teacherReligion
  );
  if (matched) return matched;

  const fallbackCode = RELIGION_DEFAULT_CODE[teacherReligion];
  const fallbackName = teacherSubjectName?.trim() || RELIGION_SUBJECT_LABEL[teacherReligion];
  return {
    code: fallbackCode,
    name: fallbackName,
    group: 'Muatan Nasional',
    hoursPerWeek: 3,
    passingGrade: 75,
    status: 'Aktif',
  };
}

export function getReligionBadgeClasses(religion?: StudentReligion): string {
  switch (religion) {
    case 'Islam':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Kristen':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'Katolik':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'Hindu':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Buddha':
      return 'bg-purple-50 text-purple-700 border-purple-200';
    case 'Konghucu':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-500 border-slate-200';
  }
}

/**
 * Checks whether a homeroom classId (e.g. "8C") is already covered by a list of scheduled classIds
 * (either exact match "8C", grade-level grouped match "KELAS 8" / "8", or school-wide "SEMUA"/"ALL").
 */
export function isClassCoveredBySchedules(
  homeroomClassId: string,
  scheduledClassIds: string[]
): boolean {
  const target = (homeroomClassId || '').trim().toUpperCase();
  if (!target || scheduledClassIds.length === 0) return false;
  const targetGrade = target.charAt(0);

  return scheduledClassIds.some((raw) => {
    const cid = (raw || '').trim().toUpperCase();
    if (!cid) return false;
    if (cid === target) return true;
    if (cid === 'ALL' || cid === 'SEMUA' || cid === 'KELAS 7-9') return true;
    const groupedGrade = extractGradeFromGroupedClassId(cid);
    if (groupedGrade && groupedGrade === targetGrade) return true;
    return false;
  });
}

/**
 * Formats any schedule classId (homeroom "9G" or grouped "KELAS 8" / "SEMUA") into a clean display label
 * without duplicating the word "Kelas".
 */
export function formatReligionClassLabel(classId: string): string {
  const clean = (classId || '').trim().toUpperCase();
  if (!clean) return '-';
  if (clean === 'ALL' || clean === 'SEMUA' || clean === 'KELAS 7-9') {
    return 'Semua Kelas (7–9)';
  }
  const groupedGrade = extractGradeFromGroupedClassId(clean);
  if (groupedGrade) {
    return `Kelas ${groupedGrade} (Gabungan)`;
  }
  if (clean.startsWith('KELAS ')) {
    return `Kelas ${clean.slice(6).trim()}`;
  }
  return `Kelas ${clean}`;
}

/**
 * Finds existing Pendidikan Agama Islam (PAI) schedule slots matching a target homeroom or grouped grade
 * so Hindu / Kristen / Katolik schedules can mirror PAI hours directly.
 */
export function findMatchingPaiSchedules(
  schedules: ScheduleItem[],
  targetClassId: string,
  day?: string
): ScheduleItem[] {
  const cleanTarget = (targetClassId || '').trim().toUpperCase();
  const cleanDay = (day || '').trim().toLowerCase();
  const groupedGrade = extractGradeFromGroupedClassId(cleanTarget);

  return schedules
    .filter((s) => {
      if (detectSubjectReligion(s.subjectCode, s.subjectName) !== 'Islam') return false;
      if (cleanDay && (s.day || '').trim().toLowerCase() !== cleanDay) return false;

      const sClass = (s.classId || '').trim().toUpperCase();
      if (!cleanTarget || cleanTarget === 'ALL' || cleanTarget === 'SEMUA' || cleanTarget === 'KELAS 7-9') {
        return true;
      }
      if (groupedGrade) {
        return sClass.startsWith(groupedGrade);
      }
      return sClass === cleanTarget;
    })
    .sort((a, b) => (a.period || 1) - (b.period || 1) || a.classId.localeCompare(b.classId));
}

