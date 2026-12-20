import React, { useMemo, useState, useEffect } from 'react';
import {
  CalendarDays,
  Clock,
  Plus,
  Trash2,
  Edit3,
  CheckCircle2,
  AlertTriangle,
  Users,
  Wand2,
  X,
  ChevronDown,
  ChevronUp,
  BookOpen,
  UserCheck,
  RefreshCw,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { ScheduleItem, StudentReligion, Teacher } from '../../types';
import {
  detectSubjectReligion,
  detectTeacherReligion,
  filterStudentsForSubjectClass,
  findMatchingPaiSchedules,
  formatReligionClassLabel,
  getClassesWithReligionStudents,
  isClassCoveredBySchedules,
  normalizeStudentReligion,
  RELIGION_DEFAULT_CODE,
  RELIGION_SUBJECT_LABEL,
  resolveReligionTeacherSubject,
} from '../../utils/religionHelper';
import {
  consolidateScheduleItems,
  ConsolidatedScheduleItem,
} from '../../utils/scheduleConsolidator';
import {
  getLessonPeriodTime,
  getLessonSlotsForDay,
  SCHOOL_DAYS,
} from '../../utils/schoolBellSchedule';

type SpecialReligion = 'Hindu' | 'Kristen' | 'Katolik';
type SchoolDay = 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat';

const SPECIAL_RELIGIONS: {
  key: SpecialReligion;
  code: string;
  shortLabel: string;
  fullLabel: string;
  accentText: string;
  accentBg: string;
  accentBorder: string;
}[] = [
  {
    key: 'Hindu',
    code: 'PAH',
    shortLabel: 'Agama Hindu (PAH)',
    fullLabel: 'Pendidikan Agama Hindu',
    accentText: 'text-amber-800',
    accentBg: 'bg-amber-50',
    accentBorder: 'border-amber-200',
  },
  {
    key: 'Kristen',
    code: 'PAKP',
    shortLabel: 'Agama Kristen (PAKP)',
    fullLabel: 'Pendidikan Agama Kristen Protestan',
    accentText: 'text-sky-800',
    accentBg: 'bg-sky-50',
    accentBorder: 'border-sky-200',
  },
  {
    key: 'Katolik',
    code: 'PAKK',
    shortLabel: 'Agama Katolik (PAKK)',
    fullLabel: 'Pendidikan Agama Katolik',
    accentText: 'text-indigo-800',
    accentBg: 'bg-indigo-50',
    accentBorder: 'border-indigo-200',
  },
];

const GROUPED_CLASS_OPTIONS: { value: string; label: string; description: string }[] = [
  { value: 'KELAS 7', label: 'Kelas 7 (Gabungan)', description: 'Seluruh siswa agama ini di Tingkat 7 (7A–7H)' },
  { value: 'KELAS 8', label: 'Kelas 8 (Gabungan)', description: 'Seluruh siswa agama ini di Tingkat 8 (8A–8H)' },
  { value: 'KELAS 9', label: 'Kelas 9 (Gabungan)', description: 'Seluruh siswa agama ini di Tingkat 9 (9A–9H)' },
  { value: 'SEMUA', label: 'Semua Kelas (7–9)', description: 'Gabungan seluruh siswa agama ini semua tingkat' },
];

const DEFAULT_SCHOOL_PATTERNS: Record<
  SpecialReligion,
  Array<{ day: SchoolDay; classId: string; note: string }>
> = {
  Katolik: [
    { day: 'Senin', classId: '9G', note: 'Pola jadwal Katolik hari Senin' },
    { day: 'Selasa', classId: '8H', note: 'Pola jadwal Katolik hari Selasa' },
    { day: 'Rabu', classId: '7F', note: 'Pola jadwal Katolik hari Rabu' },
    { day: 'Rabu', classId: '7G', note: 'Pola jadwal Katolik hari Rabu' },
    { day: 'Kamis', classId: '7H', note: 'Pola jadwal Katolik hari Kamis' },
    { day: 'Kamis', classId: '8G', note: 'Pola jadwal Katolik hari Kamis' },
    { day: 'Kamis', classId: '9H', note: 'Pola jadwal Katolik hari Kamis' },
  ],
  Kristen: [
    { day: 'Senin', classId: '9G', note: 'Pola jadwal Kristen hari Senin' },
    { day: 'Selasa', classId: '8H', note: 'Pola jadwal Kristen hari Selasa' },
    { day: 'Rabu', classId: '7F', note: 'Pola jadwal Kristen hari Rabu' },
    { day: 'Rabu', classId: '7G', note: 'Pola jadwal Kristen hari Rabu' },
    { day: 'Kamis', classId: '7H', note: 'Pola jadwal Kristen hari Kamis' },
    { day: 'Kamis', classId: '8G', note: 'Pola jadwal Kristen hari Kamis' },
    { day: 'Kamis', classId: '9H', note: 'Pola jadwal Kristen hari Kamis' },
  ],
  Hindu: [
    { day: 'Selasa', classId: 'KELAS 8', note: 'Gabungan siswa Hindu Kelas 8' },
    { day: 'Rabu', classId: 'KELAS 7', note: 'Gabungan siswa Hindu Kelas 7' },
  ],
};

interface BatchDraftRow {
  uid: string;
  selected: boolean;
  day: SchoolDay;
  classId: string;
  periods: number[];
  matchedFromPai: boolean;
  paiHint?: string;
}

const formatPeriodsSummary = (day: SchoolDay, periods: number[]): { label: string; timeRange: string } => {
  const sorted = [...new Set(periods)].sort((a, b) => a - b);
  if (sorted.length === 0) {
    return { label: 'Belum pilih jam', timeRange: '-' };
  }
  const first = getLessonPeriodTime(day, sorted[0]);
  const last = getLessonPeriodTime(day, sorted[sorted.length - 1]);
  const isContiguous = sorted.every((p, idx) => idx === 0 || p === sorted[idx - 1] + 1);
  const label =
    sorted.length === 1
      ? `Jam Ke-${sorted[0]}`
      : isContiguous
      ? `Jam Ke-${sorted[0]} s/d ${sorted[sorted.length - 1]}`
      : `Jam Ke-${sorted.join(', ')}`;
  return {
    label,
    timeRange: `${first.startTime} - ${last.endTime}`,
  };
};

const detectDefaultTeacherForReligion = (
  religion: SpecialReligion,
  teachers: Teacher[],
  schedules: ScheduleItem[]
): Teacher | null => {
  // 1. Prefer teacher whose subject or existing schedules directly match this religion
  const bySubject = teachers.find(
    (t) => t.status === 'Aktif' && detectSubjectReligion(t.subject, t.subject) === religion
  );
  if (bySubject) return bySubject;

  const byAnyStatusSubject = teachers.find(
    (t) => detectSubjectReligion(t.subject, t.subject) === religion
  );
  if (byAnyStatusSubject) return byAnyStatusSubject;

  // 2. Fallback to teacher referenced in existing schedules of this religion
  const existingSch = schedules.find(
    (s) => detectSubjectReligion(s.subjectCode, s.subjectName) === religion
  );
  if (existingSch) {
    const matched = teachers.find(
      (t) =>
        (existingSch.teacherCode &&
          t.teacherCode.trim().toLowerCase() === existingSch.teacherCode.trim().toLowerCase()) ||
        (existingSch.teacherName &&
          t.name.trim().toLowerCase() === existingSch.teacherName.trim().toLowerCase())
    );
    if (matched) return matched;
  }

  // 3. Fallback to teacher whose existing schedules detect this religion
  const bySchedules = teachers.find((t) => {
    const tSch = schedules.filter(
      (s) =>
        s.teacherCode.trim().toLowerCase() === t.teacherCode.trim().toLowerCase() ||
        s.teacherName.trim().toLowerCase() === t.name.trim().toLowerCase()
    );
    return detectTeacherReligion(t.subject, tSch) === religion;
  });
  return bySchedules || null;
};

export const AdminReligionScheduleView: React.FC = () => {
  const {
    schedules,
    teachers,
    students,
    classes,
    subjects,
    settings,
    addSubject,
    addSchedulesBatch,
    deleteSchedulesBatch,
  } = useSchool();

  const [activeReligion, setActiveReligion] = useState<SpecialReligion>('Katolik');
  const [selectedTeacherByReligion, setSelectedTeacherByReligion] = useState<
    Partial<Record<SpecialReligion, string>>
  >({});
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [dayFilter, setDayFilter] = useState<string>('Semua');

  // Toast feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ type, message });
    window.setTimeout(() => setToast(null), 4500);
  };

  // Single / Edit Session Modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<ConsolidatedScheduleItem | null>(null);
  const [formTargetMode, setFormTargetMode] = useState<'rombel' | 'tingkat'>('rombel');
  const [formDay, setFormDay] = useState<SchoolDay>('Senin');
  const [formClassId, setFormClassId] = useState<string>('9G');
  const [formTeacherId, setFormTeacherId] = useState<string>('');
  const [formPeriods, setFormPeriods] = useState<number[]>([1, 2, 3]);
  const [formError, setFormError] = useState<string | null>(null);

  // Batch Quick Builder Modal state
  const [isBatchOpen, setIsBatchOpen] = useState(false);
  const [batchSource, setBatchSource] = useState<'school_pattern' | 'auto_pai'>('school_pattern');
  const [batchRows, setBatchRows] = useState<BatchDraftRow[]>([]);
  const [batchReplaceExisting, setBatchReplaceExisting] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);

  // Delete confirmation modal state
  const [deleteConfirm, setDeleteConfirm] = useState<{
    title: string;
    description: string;
    ids: string[];
  } | null>(null);

  const activeReligionMeta = useMemo(
    () => SPECIAL_RELIGIONS.find((r) => r.key === activeReligion) || SPECIAL_RELIGIONS[0],
    [activeReligion]
  );

  // Per-religion live summaries for the 3 tabs
  const religionTabCounts = useMemo(() => {
    const result: Record<SpecialReligion, { sessions: number; jp: number; students: number }> = {
      Hindu: { sessions: 0, jp: 0, students: 0 },
      Kristen: { sessions: 0, jp: 0, students: 0 },
      Katolik: { sessions: 0, jp: 0, students: 0 },
    };
    (['Hindu', 'Kristen', 'Katolik'] as SpecialReligion[]).forEach((rel) => {
      const raw = schedules.filter(
        (s) => detectSubjectReligion(s.subjectCode, s.subjectName) === rel
      );
      const consolidated = consolidateScheduleItems(raw);
      const activeSt = students.filter(
        (st) => st.status === 'Aktif' && normalizeStudentReligion(st.religion) === rel
      );
      result[rel] = {
        sessions: consolidated.length,
        jp: raw.length,
        students: activeSt.length,
      };
    });
    return result;
  }, [schedules, students]);

  // Active religion teacher resolution
  const detectedTeacher = useMemo(
    () => detectDefaultTeacherForReligion(activeReligion, teachers, schedules),
    [activeReligion, teachers, schedules]
  );

  const activeTeacher = useMemo(() => {
    const manualId = selectedTeacherByReligion[activeReligion];
    if (manualId) {
      const found = teachers.find((t) => t.id === manualId);
      if (found) return found;
    }
    return detectedTeacher;
  }, [selectedTeacherByReligion, activeReligion, teachers, detectedTeacher]);

  const activeSubject = useMemo(
    () => resolveReligionTeacherSubject(subjects, activeReligion, activeTeacher?.subject),
    [subjects, activeReligion, activeTeacher]
  );

  // Active religion schedules (raw + consolidated)
  const religionRawSchedules = useMemo(
    () =>
      schedules.filter(
        (s) => detectSubjectReligion(s.subjectCode, s.subjectName) === activeReligion
      ),
    [schedules, activeReligion]
  );

  const religionConsolidatedSchedules = useMemo(
    () => consolidateScheduleItems(religionRawSchedules),
    [religionRawSchedules]
  );

  const filteredSessions = useMemo(() => {
    if (dayFilter === 'Semua') return religionConsolidatedSchedules;
    return religionConsolidatedSchedules.filter((s) => s.day === dayFilter);
  }, [religionConsolidatedSchedules, dayFilter]);

  // Active students of this religion + their rombels & coverage
  const activeReligionStudents = useMemo(
    () =>
      students
        .filter((s) => s.status === 'Aktif' && normalizeStudentReligion(s.religion) === activeReligion)
        .sort((a, b) => a.classId.localeCompare(b.classId, undefined, { numeric: true }) || a.name.localeCompare(b.name)),
    [students, activeReligion]
  );

  const detectedRombels = useMemo(() => {
    const classIds = getClassesWithReligionStudents(students, activeReligion);
    const scheduledClassIds = religionRawSchedules.map((s) => s.classId);
    return classIds.map((cid) => {
      const count = activeReligionStudents.filter(
        (st) => st.classId.trim().toUpperCase() === cid
      ).length;
      const covered = isClassCoveredBySchedules(cid, scheduledClassIds);
      const paiSlots = findMatchingPaiSchedules(schedules, cid);
      const paiDays = Array.from(new Set(paiSlots.map((p) => p.day)));
      return { classId: cid, count, covered, paiDays };
    });
  }, [students, activeReligion, religionRawSchedules, activeReligionStudents, schedules]);

  const uncoveredRombels = useMemo(
    () => detectedRombels.filter((r) => !r.covered),
    [detectedRombels]
  );

  // Sorted homeroom options for dropdown
  const sortedClasses = useMemo(
    () =>
      [...classes].sort((a, b) =>
        a.classId.localeCompare(b.classId, undefined, { numeric: true })
      ),
    [classes]
  );

  // Sorted active teachers for dropdown (religion-matching teachers floated to top)
  const sortedTeachers = useMemo(() => {
    return [...teachers].sort((a, b) => {
      const aMatch = detectSubjectReligion(a.subject, a.subject) === activeReligion ? 0 : 1;
      const bMatch = detectSubjectReligion(b.subject, b.subject) === activeReligion ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.name.localeCompare(b.name);
    });
  }, [teachers, activeReligion]);

  // Keep form periods within valid range when switching to/from Jumat (7 JP max)
  useEffect(() => {
    const maxP = formDay === 'Jumat' ? 7 : 9;
    setFormPeriods((prev) => prev.filter((p) => p <= maxP));
  }, [formDay]);

  // Helper: ensure subject exists in Master Mata Pelajaran so Grading & Leger always stay synced
  const ensureReligionSubjectExists = () => {
    const exists = subjects.some(
      (sub) =>
        sub.code.trim().toUpperCase() === activeSubject.code.trim().toUpperCase() ||
        detectSubjectReligion(sub.code, sub.name) === activeReligion
    );
    if (!exists) {
      addSubject({
        code: RELIGION_DEFAULT_CODE[activeReligion],
        name: RELIGION_SUBJECT_LABEL[activeReligion],
        group: 'Muatan Nasional',
        hoursPerWeek: 3,
        passingGrade: 75,
        status: 'Aktif',
      });
    }
  };

  // PAI lookup for currently edited form (same day + any day)
  const formPaiSameDay = useMemo(
    () => findMatchingPaiSchedules(schedules, formClassId, formDay),
    [schedules, formClassId, formDay]
  );

  const formPaiAnyDay = useMemo(
    () => findMatchingPaiSchedules(schedules, formClassId),
    [schedules, formClassId]
  );

  const formPreviewStudents = useMemo(
    () =>
      filterStudentsForSubjectClass(students, formClassId, activeReligion, {
        activeOnly: true,
      }),
    [students, formClassId, activeReligion]
  );

  const openAddModal = (prefill?: { classId?: string; day?: SchoolDay }) => {
    const defaultClass =
      prefill?.classId ||
      (activeReligion === 'Hindu'
        ? 'KELAS 8'
        : uncoveredRombels[0]?.classId || detectedRombels[0]?.classId || sortedClasses[0]?.classId || '7A');
    const isGrouped =
      defaultClass.startsWith('KELAS ') || defaultClass === 'SEMUA' || defaultClass === 'ALL';

    // Auto-detect PAI day & periods if available for this class
    const paiAll = findMatchingPaiSchedules(schedules, defaultClass);
    const chosenDay: SchoolDay =
      prefill?.day ||
      ((paiAll[0]?.day as SchoolDay | undefined) || (activeReligion === 'Hindu' ? 'Selasa' : 'Senin'));
    const paiOnDay = findMatchingPaiSchedules(schedules, defaultClass, chosenDay);
    const detectedPeriods = Array.from(new Set(paiOnDay.map((p) => p.period))).sort((a, b) => a - b);

    setEditingSession(null);
    setFormTargetMode(isGrouped ? 'tingkat' : 'rombel');
    setFormClassId(defaultClass);
    setFormDay(chosenDay);
    setFormTeacherId(activeTeacher?.id || sortedTeachers[0]?.id || '');
    setFormPeriods(detectedPeriods.length > 0 ? detectedPeriods : [1, 2, 3]);
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditModal = (session: ConsolidatedScheduleItem) => {
    const cleanCid = session.classId.trim().toUpperCase();
    const isGrouped =
      cleanCid.startsWith('KELAS ') || cleanCid === 'SEMUA' || cleanCid === 'ALL' || /^[789]$/.test(cleanCid);
    const normalizedClass = /^[789]$/.test(cleanCid) ? `KELAS ${cleanCid}` : cleanCid;

    const matchedTeacher =
      teachers.find(
        (t) =>
          t.teacherCode.trim().toLowerCase() === session.teacherCode.trim().toLowerCase() ||
          t.name.trim().toLowerCase() === session.teacherName.trim().toLowerCase()
      ) || activeTeacher;

    setEditingSession(session);
    setFormTargetMode(isGrouped ? 'tingkat' : 'rombel');
    setFormClassId(normalizedClass);
    setFormDay((session.day === 'Sabtu' ? 'Jumat' : session.day) as SchoolDay);
    setFormTeacherId(matchedTeacher?.id || sortedTeachers[0]?.id || '');
    setFormPeriods([...session.rawPeriods].sort((a, b) => a - b));
    setFormError(null);
    setIsFormOpen(true);
  };

  const toggleFormPeriod = (periodNum: number) => {
    setFormPeriods((prev) =>
      prev.includes(periodNum)
        ? prev.filter((p) => p !== periodNum)
        : [...prev, periodNum].sort((a, b) => a - b)
    );
  };

  const handleSaveSingleSession = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const chosenTeacher = teachers.find((t) => t.id === formTeacherId) || activeTeacher;
    if (!chosenTeacher) {
      setFormError('Silakan pilih Guru Pengampu terlebih dahulu dari Data Master Guru.');
      return;
    }
    if (!formClassId.trim()) {
      setFormError('Target kelas atau tingkat wajib dipilih.');
      return;
    }
    if (formPeriods.length === 0) {
      setFormError('Pilih minimal 1 Jam Pelajaran (Jam Ke-).');
      return;
    }

    ensureReligionSubjectExists();

    const sortedPeriods = [...new Set(formPeriods)].sort((a, b) => a - b);
    const itemsToCreate: Omit<ScheduleItem, 'id'>[] = sortedPeriods.map((p) => {
      const bell = getLessonPeriodTime(formDay, p);
      return {
        day: formDay,
        period: p,
        startTime: bell.startTime,
        endTime: bell.endTime,
        classId: formClassId.trim().toUpperCase(),
        teacherCode: chosenTeacher.teacherCode || chosenTeacher.username,
        teacherName: chosenTeacher.name,
        subjectCode: activeSubject.code,
        subjectName: activeSubject.name,
        academicYear: settings.activeAcademicYear,
        semester: settings.activeSemester,
      };
    });

    const result = addSchedulesBatch(itemsToCreate, {
      replaceIds: editingSession ? editingSession.allScheduleIds : undefined,
      skipConflicts: false,
    });

    if (result.added === 0 && result.conflicts.length > 0) {
      setFormError(result.conflicts[0]);
      return;
    }

    setSelectedTeacherByReligion((prev) => ({
      ...prev,
      [activeReligion]: chosenTeacher.id,
    }));

    const { label } = formatPeriodsSummary(formDay, sortedPeriods);
    showToast(
      editingSession
        ? `Jadwal ${activeReligionMeta.shortLabel} (${formatReligionClassLabel(formClassId)}, ${formDay} ${label}) berhasil diperbarui.`
        : `Jadwal ${activeReligionMeta.shortLabel} (${formatReligionClassLabel(formClassId)}, ${formDay} ${label}) berhasil disimpan & tersinkron ke akun ${chosenTeacher.name}.`
    );
    setIsFormOpen(false);
    setEditingSession(null);
  };

  // Build batch rows for Quick Builder
  const buildBatchDraftRows = (
    religion: SpecialReligion,
    source: 'school_pattern' | 'auto_pai'
  ): BatchDraftRow[] => {
    if (source === 'school_pattern') {
      const pattern = DEFAULT_SCHOOL_PATTERNS[religion];
      return pattern.map((entry, idx) => {
        const paiOnDay = findMatchingPaiSchedules(schedules, entry.classId, entry.day);
        const paiPeriods = Array.from(new Set(paiOnDay.map((p) => p.period)))
          .filter((p) => p <= (entry.day === 'Jumat' ? 7 : 9))
          .sort((a, b) => a - b);

        // If grouped grade (e.g. KELAS 8) has multiple classes with PAI on that day, pick the earliest contiguous block
        let selectedPeriods = paiPeriods;
        if (entry.classId.startsWith('KELAS ') && paiOnDay.length > 0) {
          const firstClassId = paiOnDay[0].classId;
          selectedPeriods = Array.from(
            new Set(paiOnDay.filter((p) => p.classId === firstClassId).map((p) => p.period))
          ).sort((a, b) => a - b);
        }

        const matchedFromPai = selectedPeriods.length > 0;
        const paiHint = matchedFromPai
          ? `Ikuti PAI (${formatPeriodsSummary(entry.day, selectedPeriods).label})`
          : 'Jam PAI belum terdeteksi — silakan pilih Jam Ke-';

        return {
          uid: `pat_${religion}_${idx}_${entry.day}_${entry.classId}`,
          selected: true,
          day: entry.day,
          classId: entry.classId,
          periods: matchedFromPai ? selectedPeriods : [1, 2, 3],
          matchedFromPai,
          paiHint,
        };
      });
    }

    // source === 'auto_pai': scan every rombel with students of this religion and copy its PAI day & periods
    const relClasses = getClassesWithReligionStudents(students, religion);
    const rows: BatchDraftRow[] = [];

    relClasses.forEach((cid, idx) => {
      const paiSlots = findMatchingPaiSchedules(schedules, cid);
      if (paiSlots.length > 0) {
        const byDay = new Map<SchoolDay, number[]>();
        paiSlots.forEach((slot) => {
          const d = (slot.day === 'Sabtu' ? 'Jumat' : slot.day) as SchoolDay;
          const arr = byDay.get(d) || [];
          if (!arr.includes(slot.period)) arr.push(slot.period);
          byDay.set(d, arr);
        });
        byDay.forEach((periods, day) => {
          const sorted = [...periods].sort((a, b) => a - b);
          rows.push({
            uid: `pai_${religion}_${cid}_${day}_${idx}`,
            selected: true,
            day,
            classId: cid,
            periods: sorted,
            matchedFromPai: true,
            paiHint: `Sinkron otomatis dari PAI ${cid} (${formatPeriodsSummary(day, sorted).label})`,
          });
        });
      } else {
        rows.push({
          uid: `nopai_${religion}_${cid}_${idx}`,
          selected: true,
          day: 'Senin',
          classId: cid,
          periods: [1, 2, 3],
          matchedFromPai: false,
          paiHint: `Belum ada jadwal PAI untuk ${cid} — atur hari & jam manual`,
        });
      }
    });

    return rows;
  };

  const openBatchModal = (source: 'school_pattern' | 'auto_pai' = 'school_pattern') => {
    setBatchSource(source);
    setBatchRows(buildBatchDraftRows(activeReligion, source));
    setBatchReplaceExisting(false);
    setBatchError(null);
    setIsBatchOpen(true);
  };

  const switchBatchSource = (source: 'school_pattern' | 'auto_pai') => {
    setBatchSource(source);
    setBatchRows(buildBatchDraftRows(activeReligion, source));
    setBatchError(null);
  };

  const updateBatchRow = (uid: string, patch: Partial<BatchDraftRow>) => {
    setBatchRows((prev) =>
      prev.map((row) => {
        if (row.uid !== uid) return row;
        const nextDay = patch.day ?? row.day;
        const nextClass = patch.classId ?? row.classId;
        const maxP = nextDay === 'Jumat' ? 7 : 9;
        let nextPeriods = patch.periods ?? row.periods;
        nextPeriods = nextPeriods.filter((p) => p <= maxP);

        // If admin changed day or classId, auto-recheck PAI match
        if (patch.day !== undefined || patch.classId !== undefined) {
          const paiMatch = findMatchingPaiSchedules(schedules, nextClass, nextDay);
          if (paiMatch.length > 0) {
            const firstCid = paiMatch[0].classId;
            const autoP = Array.from(
              new Set(paiMatch.filter((p) => p.classId === firstCid).map((p) => p.period))
            )
              .filter((p) => p <= maxP)
              .sort((a, b) => a - b);
            if (autoP.length > 0) {
              return {
                ...row,
                ...patch,
                day: nextDay,
                classId: nextClass,
                periods: autoP,
                matchedFromPai: true,
                paiHint: `Ikuti PAI (${formatPeriodsSummary(nextDay, autoP).label})`,
              };
            }
          }
          return {
            ...row,
            ...patch,
            day: nextDay,
            classId: nextClass,
            periods: nextPeriods.length > 0 ? nextPeriods : [1, 2, 3],
            matchedFromPai: false,
            paiHint: 'Atur Jam Ke- sesuai jadwal',
          };
        }

        return { ...row, ...patch, periods: nextPeriods };
      })
    );
  };

  const toggleBatchRowPeriod = (uid: string, periodNum: number) => {
    setBatchRows((prev) =>
      prev.map((row) => {
        if (row.uid !== uid) return row;
        const nextPeriods = row.periods.includes(periodNum)
          ? row.periods.filter((p) => p !== periodNum)
          : [...row.periods, periodNum].sort((a, b) => a - b);
        return { ...row, periods: nextPeriods };
      })
    );
  };

  const addEmptyBatchRow = () => {
    const defaultClass =
      activeReligion === 'Hindu'
        ? 'KELAS 9'
        : uncoveredRombels[0]?.classId || sortedClasses[0]?.classId || '7A';
    setBatchRows((prev) => [
      ...prev,
      {
        uid: `custom_${Date.now()}_${prev.length}`,
        selected: true,
        day: 'Senin',
        classId: defaultClass,
        periods: [1, 2, 3],
        matchedFromPai: false,
        paiHint: 'Baris tambahan manual',
      },
    ]);
  };

  const handleSaveBatch = () => {
    setBatchError(null);
    if (!activeTeacher) {
      setBatchError(
        `Guru pengampu ${activeReligionMeta.shortLabel} belum dipilih. Pilih guru pengampu pada panel atas terlebih dahulu.`
      );
      return;
    }

    const chosenRows = batchRows.filter((r) => r.selected);
    if (chosenRows.length === 0) {
      setBatchError('Centang minimal 1 baris jadwal untuk disimpan.');
      return;
    }

    const missingPeriodsRow = chosenRows.find((r) => r.periods.length === 0);
    if (missingPeriodsRow) {
      setBatchError(
        `Baris ${formatReligionClassLabel(missingPeriodsRow.classId)} (${missingPeriodsRow.day}) belum memiliki Jam Ke- yang dipilih.`
      );
      return;
    }

    ensureReligionSubjectExists();

    const itemsToCreate: Omit<ScheduleItem, 'id'>[] = [];
    chosenRows.forEach((row) => {
      const sortedPeriods = [...new Set(row.periods)].sort((a, b) => a - b);
      sortedPeriods.forEach((p) => {
        const bell = getLessonPeriodTime(row.day, p);
        itemsToCreate.push({
          day: row.day,
          period: p,
          startTime: bell.startTime,
          endTime: bell.endTime,
          classId: row.classId.trim().toUpperCase(),
          teacherCode: activeTeacher.teacherCode || activeTeacher.username,
          teacherName: activeTeacher.name,
          subjectCode: activeSubject.code,
          subjectName: activeSubject.name,
          academicYear: settings.activeAcademicYear,
          semester: settings.activeSemester,
        });
      });
    });

    const replaceIds = batchReplaceExisting ? religionRawSchedules.map((s) => s.id) : undefined;
    const res = addSchedulesBatch(itemsToCreate, {
      replaceIds,
      skipConflicts: true,
    });

    if (res.added === 0 && res.conflicts.length > 0) {
      setBatchError(res.conflicts[0]);
      return;
    }

    showToast(
      `Berhasil menyimpan ${res.added} slot JP (${chosenRows.length} sesi) untuk ${activeReligionMeta.shortLabel} · Guru: ${activeTeacher.name}.${
        res.skipped > 0 ? ` (${res.skipped} slot dilewati karena sudah ada)` : ''
      }`
    );
    setIsBatchOpen(false);
  };

  // Re-link all existing schedules of this religion to a newly selected teacher
  const handleSyncExistingSchedulesToTeacher = (teacher: Teacher) => {
    setSelectedTeacherByReligion((prev) => ({ ...prev, [activeReligion]: teacher.id }));
    if (religionRawSchedules.length === 0) return;

    const alreadyLinked = religionRawSchedules.every(
      (s) =>
        s.teacherCode.trim().toLowerCase() === (teacher.teacherCode || teacher.username).trim().toLowerCase() &&
        s.teacherName.trim().toLowerCase() === teacher.name.trim().toLowerCase()
    );
    if (alreadyLinked) return;

    const updatedItems: Omit<ScheduleItem, 'id'>[] = religionRawSchedules.map((s) => ({
      day: s.day,
      period: s.period,
      startTime: s.startTime,
      endTime: s.endTime,
      classId: s.classId,
      teacherCode: teacher.teacherCode || teacher.username,
      teacherName: teacher.name,
      subjectCode: activeSubject.code,
      subjectName: activeSubject.name,
      academicYear: s.academicYear || settings.activeAcademicYear,
      semester: s.semester || settings.activeSemester,
    }));

    addSchedulesBatch(updatedItems, {
      replaceIds: religionRawSchedules.map((s) => s.id),
      skipConflicts: true,
    });
    showToast(
      `Seluruh ${religionConsolidatedSchedules.length} sesi jadwal ${activeReligionMeta.shortLabel} kini terhubung ke akun ${teacher.name}.`
    );
  };

  const formLessonSlots = useMemo(() => getLessonSlotsForDay(formDay), [formDay]);
  const formSummary = useMemo(
    () => formatPeriodsSummary(formDay, formPeriods),
    [formDay, formPeriods]
  );

  return (
    <div className="space-y-5">
      {/* Feedback Toast */}
      {toast && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-500 hover:text-slate-800 cursor-pointer"
            aria-label="Tutup notifikasi"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            Jadwal Khusus Mapel Agama
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 max-w-2xl leading-relaxed">
            Pengaturan jadwal khusus Guru Agama Hindu (PAH), Kristen (PAKP), dan Katolik (PAKK) tanpa upload template master. Dapat mengikuti jam PAI secara paralel atau digabung per tingkat (Kelas 7 / 8 / 9), dan otomatis tersinkron ke akun guru serta daftar siswa sesuai kolom Agama.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openBatchModal('school_pattern')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Wand2 className="w-4 h-4 text-blue-600" />
            <span>Isi Cepat &amp; Sinkron Jam PAI</span>
          </button>
          <button
            type="button"
            onClick={() => openAddModal()}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Sesi Jadwal</span>
          </button>
        </div>
      </div>

      {/* Religion Segmented Switcher */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 grid grid-cols-1 sm:grid-cols-3 gap-1.5">
        {SPECIAL_RELIGIONS.map((rel) => {
          const isActive = activeReligion === rel.key;
          const stats = religionTabCounts[rel.key];
          return (
            <button
              key={rel.key}
              type="button"
              onClick={() => {
                setActiveReligion(rel.key);
                setDayFilter('Semua');
                setExpandedSessionId(null);
              }}
              className={`px-4 py-2.5 rounded-lg text-left transition-colors cursor-pointer border ${
                isActive
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-transparent hover:bg-slate-50 text-slate-700 border-transparent'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold whitespace-nowrap">{rel.shortLabel}</span>
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    isActive ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  {stats.sessions} sesi · {stats.jp} JP
                </span>
              </div>
              <div
                className={`text-[11px] mt-0.5 tabular-nums ${
                  isActive ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                {stats.students} siswa aktif terdeteksi
              </div>
            </button>
          );
        })}
      </div>

      {/* Single-Elevation Summary & Teacher Assignment Panel */}
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Teacher Binding */}
          <div className="flex-1 min-w-0 space-y-1.5">
            <label className="block text-[11px] font-semibold text-slate-500">
              Guru Pengampu {activeReligionMeta.fullLabel} ({activeSubject.code})
            </label>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="relative flex-1 max-w-md">
                <select
                  value={activeTeacher?.id || ''}
                  onChange={(e) => {
                    const chosen = teachers.find((t) => t.id === e.target.value);
                    if (chosen) {
                      handleSyncExistingSchedulesToTeacher(chosen);
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">-- Pilih Guru Pengampu dari Data Master Guru --</option>
                  {sortedTeachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.teacherCode || t.username}) — {t.subject || 'Guru Mapel'}
                    </option>
                  ))}
                </select>
              </div>
              {activeTeacher ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 font-medium">
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Tersinkron ke akun <strong className="font-mono">{activeTeacher.username}</strong>
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs text-amber-700 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Pilih guru agar jadwal otomatis muncul di akun guru</span>
                </span>
              )}
            </div>
          </div>

          {/* Numeric KPI Strip (unboxed, tabular) */}
          <div className="grid grid-cols-3 gap-4 sm:gap-6 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 lg:border-l border-slate-100 lg:pl-6">
            <div>
              <div className="text-[11px] text-slate-500">Siswa Aktif</div>
              <div className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                {activeReligionStudents.length}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">Rombel Siswa</div>
              <div className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                {detectedRombels.length}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">Total Beban</div>
              <div className="text-lg font-bold text-blue-700 font-mono tabular-nums mt-0.5">
                {religionRawSchedules.length} <span className="text-xs font-sans font-semibold text-slate-500">JP</span>
              </div>
            </div>
          </div>
        </div>

        {/* Detected Rombels & Coverage Strip */}
        <div className="px-4 py-3 sm:px-5 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-700">
              <span className="font-semibold text-slate-900">
                Rombel dengan siswa {activeReligion}:
              </span>
              {detectedRombels.length === 0 ? (
                <span className="text-amber-700">
                  Belum ada siswa dengan kolom Agama = {activeReligion} di Data Master Siswa.
                </span>
              ) : (
                detectedRombels.map((r, idx) => (
                  <React.Fragment key={r.classId}>
                    {idx > 0 && <span className="text-slate-300" aria-hidden="true">·</span>}
                    <button
                      type="button"
                      onClick={() =>
                        openAddModal({
                          classId: r.classId,
                          day: (r.paiDays[0] as SchoolDay | undefined) || 'Senin',
                        })
                      }
                      title={
                        r.covered
                          ? `Kelas ${r.classId} sudah terjadwal (${r.count} siswa ${activeReligion})`
                          : `Klik untuk membuat jadwal Kelas ${r.classId} (${r.count} siswa ${activeReligion})`
                      }
                      className={`font-mono tabular-nums hover:underline cursor-pointer ${
                        r.covered ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-bold'
                      }`}
                    >
                      {r.classId} ({r.count})
                      {!r.covered ? '*' : ''}
                    </button>
                  </React.Fragment>
                ))
              )}
            </div>
            {uncoveredRombels.length > 0 && (
              <p className="text-[11px] text-amber-800">
                Tanda <strong>*</strong> menandakan {uncoveredRombels.length} rombel belum memiliki sesi jadwal khusus ({uncoveredRombels.map((u) => u.classId).join(', ')}). Klik nama kelas di atas untuk langsung menjadwalkan.
              </p>
            )}
          </div>

          {religionRawSchedules.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setDeleteConfirm({
                  title: `Kosongkan Semua Jadwal ${activeReligionMeta.shortLabel}`,
                  description: `Seluruh ${religionConsolidatedSchedules.length} sesi (${religionRawSchedules.length} JP) jadwal ${activeReligionMeta.fullLabel} akan dihapus. Jadwal mapel lain dan data PAI tidak terpengaruh.`,
                  ids: religionRawSchedules.map((s) => s.id),
                })
              }
              className="text-xs font-semibold text-rose-700 hover:text-rose-800 hover:underline cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              Reset Jadwal {activeReligion}
            </button>
          )}
        </div>
      </div>

      {/* Main Schedule Table Container */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Table Toolbar */}
        <div className="px-4 py-3 sm:px-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <CalendarDays className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="font-bold text-slate-900">
              Daftar Jadwal {activeReligionMeta.shortLabel}
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-500">
              {filteredSessions.length} sesi · TP {settings.activeAcademicYear} ({settings.activeSemester})
            </span>
          </div>

          {/* Interactive Day Filter */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {['Semua', ...SCHOOL_DAYS].map((day) => {
              const active = dayFilter === day;
              const count =
                day === 'Semua'
                  ? religionConsolidatedSchedules.length
                  : religionConsolidatedSchedules.filter((s) => s.day === day).length;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => setDayFilter(day)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 text-white font-semibold'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {day}
                  {count > 0 && (
                    <span
                      className={`ml-1 font-mono tabular-nums text-[10px] ${
                        active ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Empty State */}
        {filteredSessions.length === 0 ? (
          <div className="p-8 sm:p-10 text-center space-y-4">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="max-w-lg mx-auto space-y-1.5">
              <h3 className="text-sm font-bold text-slate-900">
                {dayFilter === 'Semua'
                  ? `Belum Ada Jadwal Khusus ${activeReligionMeta.shortLabel}`
                  : `Tidak Ada Jadwal ${activeReligionMeta.shortLabel} pada Hari ${dayFilter}`}
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                {activeReligion === 'Hindu' &&
                  'Pola standar: Selasa Kelas 8 (Gabungan) dan Rabu Kelas 7 (Gabungan). Gunakan tombol Isi Cepat untuk langsung mengatur Jam Ke- sesuai jadwal sekolah.'}
                {activeReligion === 'Kristen' &&
                  'Pola standar: Senin 9G, Selasa 8H, Rabu 7F & 7G, Kamis 7H, 8G & 9H. Jam pelajaran dapat mengikuti jadwal PAI secara otomatis atau disesuaikan manual.'}
                {activeReligion === 'Katolik' &&
                  'Pola standar: Senin 9G, Selasa 8H, Rabu 7F & 7G, Kamis 7H, 8G & 9H. Jam pelajaran dapat mengikuti jadwal PAI secara otomatis atau disesuaikan manual.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => openBatchModal('school_pattern')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                <Wand2 className="w-4 h-4" />
                <span>Isi Cepat Pola {activeReligion} &amp; Atur Jam</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  openAddModal(
                    dayFilter !== 'Semua' ? { day: dayFilter as SchoolDay } : undefined
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Sesi Manual</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4 w-28">Hari</th>
                  <th className="py-2.5 px-4 w-48">Jam &amp; Pukul (WIB)</th>
                  <th className="py-2.5 px-4">Target Kelas / Rombel</th>
                  <th className="py-2.5 px-4">Guru &amp; Mapel</th>
                  <th className="py-2.5 px-4 w-40">Siswa Otomatis</th>
                  <th className="py-2.5 px-4 w-28 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSessions.map((ses) => {
                  const matchedStudents = filterStudentsForSubjectClass(
                    students,
                    ses.classId,
                    activeReligion,
                    { activeOnly: true }
                  );
                  const paiParallel = findMatchingPaiSchedules(schedules, ses.classId, ses.day).filter(
                    (p) => ses.rawPeriods.includes(p.period)
                  );
                  const isExpanded = expandedSessionId === ses.id;

                  return (
                    <React.Fragment key={ses.id}>
                      <tr className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">
                          {ses.day}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-semibold text-slate-900 font-mono tabular-nums">
                            {ses.periodDisplay}{' '}
                            <span className="text-slate-400 font-normal">({ses.periodCount} JP)</span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                            {ses.timeDisplay} WIB
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">
                            {formatReligionClassLabel(ses.classId)}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {paiParallel.length > 0
                              ? 'Paralel mengikuti jam PAI'
                              : 'Jadwal khusus mandiri'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{ses.teacherName}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                            {ses.subjectCode} · {ses.teacherCode}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSessionId(isExpanded ? null : ses.id)
                            }
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer ${
                              matchedStudents.length > 0
                                ? 'text-blue-700 hover:text-blue-900'
                                : 'text-amber-700 hover:text-amber-900'
                            }`}
                          >
                            <Users className="w-3.5 h-3.5 shrink-0" />
                            <span className="font-mono tabular-nums">
                              {matchedStudents.length} Siswa
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(ses)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 transition-colors cursor-pointer"
                              title="Edit hari, jam, atau kelas"
                              aria-label="Edit sesi"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteConfirm({
                                  title: 'Hapus Sesi Jadwal Agama',
                                  description: `Hapus sesi ${ses.subjectName} untuk ${formatReligionClassLabel(
                                    ses.classId
                                  )} pada hari ${ses.day} ${ses.periodDisplay} (${ses.periodCount} JP)?`,
                                  ids: ses.allScheduleIds,
                                })
                              }
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                              title="Hapus sesi jadwal"
                              aria-label="Hapus sesi"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={6} className="px-4 py-3">
                            {matchedStudents.length === 0 ? (
                              <p className="text-xs text-amber-800">
                                Belum ada siswa aktif beragama <strong>{activeReligion}</strong> di{' '}
                                <strong>{formatReligionClassLabel(ses.classId)}</strong>. Lengkapi kolom Agama pada menu Data Siswa agar otomatis muncul di sini dan di akun guru.
                              </p>
                            ) : (
                              <div className="space-y-1.5">
                                <div className="text-[11px] font-semibold text-slate-600">
                                  Daftar {matchedStudents.length} siswa beragama {activeReligion} yang otomatis masuk pada sesi ini:
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1 text-xs">
                                  {matchedStudents.map((st, idx) => (
                                    <div
                                      key={st.id}
                                      className="flex items-center justify-between py-1 border-b border-slate-200/70 last:border-b-0"
                                    >
                                      <span className="truncate text-slate-800">
                                        <span className="font-mono text-slate-400 mr-1.5 tabular-nums">
                                          {idx + 1}.
                                        </span>
                                        {st.name}
                                      </span>
                                      <span className="font-mono text-[11px] text-slate-500 ml-2 shrink-0">
                                        {st.classId} · {st.nis}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal 1: Tambah / Edit Sesi Jadwal Khusus */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {editingSession
                    ? `Edit Jadwal ${activeReligionMeta.shortLabel}`
                    : `Tambah Sesi Jadwal ${activeReligionMeta.shortLabel}`}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Jadwal ini dapat berjalan paralel mengikuti jam PAI tanpa bentrok kelas.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSingleSession} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg flex items-start gap-2 font-medium">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Teacher Selector */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  Guru Pengampu ({activeSubject.code})
                </label>
                <select
                  value={formTeacherId}
                  onChange={(e) => setFormTeacherId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                >
                  <option value="">-- Pilih Guru Pengampu --</option>
                  {sortedTeachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.teacherCode || t.username}) — {t.subject || 'Guru'}
                    </option>
                  ))}
                </select>
              </div>

              {/* Target Mode: Rombel Spesifik vs Gabungan Tingkat */}
              <div className="space-y-2">
                <label className="block font-semibold text-slate-700">
                  Mode Rombel / Kelas Tujuan
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setFormTargetMode('rombel');
                      if (formClassId.startsWith('KELAS ') || formClassId === 'SEMUA') {
                        setFormClassId(
                          detectedRombels[0]?.classId || sortedClasses[0]?.classId || '7A'
                        );
                      }
                    }}
                    className={`py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      formTargetMode === 'rombel'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Rombel Spesifik (misal 9G, 8H)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFormTargetMode('tingkat');
                      if (!formClassId.startsWith('KELAS ') && formClassId !== 'SEMUA') {
                        setFormClassId('KELAS 8');
                      }
                    }}
                    className={`py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      formTargetMode === 'tingkat'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Gabungan Tingkat (misal Kelas 7 / 8)
                  </button>
                </div>

                {formTargetMode === 'rombel' ? (
                  <select
                    value={formClassId}
                    onChange={(e) => setFormClassId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  >
                    {sortedClasses.map((c) => {
                      const count = activeReligionStudents.filter(
                        (s) => s.classId.trim().toUpperCase() === c.classId.trim().toUpperCase()
                      ).length;
                      return (
                        <option key={c.classId} value={c.classId}>
                          Kelas {c.classId} {count > 0 ? `— ${count} siswa ${activeReligion}` : '(0 siswa)'}
                        </option>
                      );
                    })}
                  </select>
                ) : (
                  <select
                    value={formClassId}
                    onChange={(e) => setFormClassId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  >
                    {GROUPED_CLASS_OPTIONS.map((opt) => {
                      const count = filterStudentsForSubjectClass(
                        students,
                        opt.value,
                        activeReligion,
                        { activeOnly: true }
                      ).length;
                      return (
                        <option key={opt.value} value={opt.value}>
                          {opt.label} — {count} siswa {activeReligion} ({opt.description})
                        </option>
                      );
                    })}
                  </select>
                )}
              </div>

              {/* Day Selector */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">Hari Pembelajaran</label>
                <div className="grid grid-cols-5 gap-1.5">
                  {SCHOOL_DAYS.map((day) => {
                    const active = formDay === day;
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => setFormDay(day as SchoolDay)}
                        className={`py-2 px-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live PAI Reference Box */}
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="text-[11px] text-slate-600 leading-relaxed">
                  {formPaiSameDay.length > 0 ? (
                    <>
                      <strong className="text-slate-900">Jadwal PAI terdeteksi hari {formDay}:</strong>{' '}
                      {(() => {
                        const firstCid = formPaiSameDay[0].classId;
                        const pList = Array.from(
                          new Set(formPaiSameDay.filter((p) => p.classId === firstCid).map((p) => p.period))
                        ).sort((a, b) => a - b);
                        const sum = formatPeriodsSummary(formDay, pList);
                        return `${formatReligionClassLabel(firstCid)} · ${sum.label} (${sum.timeRange} WIB)`;
                      })()}
                    </>
                  ) : formPaiAnyDay.length > 0 ? (
                    <>
                      <strong className="text-slate-900">Referensi PAI {formatReligionClassLabel(formClassId)}:</strong>{' '}
                      terjadwal hari <strong>{formPaiAnyDay[0].day}</strong>{' '}
                      {(() => {
                        const targetDay = formPaiAnyDay[0].day as SchoolDay;
                        const pList = Array.from(
                          new Set(formPaiAnyDay.filter((p) => p.day === targetDay).map((p) => p.period))
                        ).sort((a, b) => a - b);
                        return formatPeriodsSummary(targetDay, pList).label;
                      })()}
                      .
                    </>
                  ) : (
                    <span>
                      Belum ada jadwal PAI di data master untuk {formatReligionClassLabel(formClassId)}. Silakan pilih Jam Ke- secara langsung di bawah.
                    </span>
                  )}
                </div>

                {formPaiSameDay.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      const firstCid = formPaiSameDay[0].classId;
                      const pList = Array.from(
                        new Set(formPaiSameDay.filter((p) => p.classId === firstCid).map((p) => p.period))
                      ).sort((a, b) => a - b);
                      setFormPeriods(pList);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Pakai Jam PAI</span>
                  </button>
                ) : formPaiAnyDay.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      const targetDay = (
                        formPaiAnyDay[0].day === 'Sabtu' ? 'Jumat' : formPaiAnyDay[0].day
                      ) as SchoolDay;
                      const pList = Array.from(
                        new Set(formPaiAnyDay.filter((p) => p.day === targetDay).map((p) => p.period))
                      ).sort((a, b) => a - b);
                      setFormDay(targetDay);
                      setFormPeriods(pList);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-slate-100 text-blue-700 border border-blue-200 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Ikuti Hari &amp; Jam PAI</span>
                  </button>
                ) : null}
              </div>

              {/* Multi-JP Period Selector */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="font-semibold text-slate-700">
                    Pilih Jam Pelajaran ({formDay})
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-blue-700 font-semibold">
                    {formSummary.label} · {formSummary.timeRange} WIB ({formPeriods.length} JP)
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                  {formLessonSlots.map((slot) => {
                    const pNum = slot.periodNumber || 1;
                    const checked = formPeriods.includes(pNum);
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        onClick={() => toggleFormPeriod(pNum)}
                        className={`p-2 rounded-lg border text-center transition-colors cursor-pointer ${
                          checked
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        <div className="text-xs font-bold font-mono tabular-nums">
                          Jam {pNum}
                        </div>
                        <div
                          className={`text-[10px] font-mono tabular-nums mt-0.5 ${
                            checked ? 'text-blue-100' : 'text-slate-400'
                          }`}
                        >
                          {slot.pukul}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Student Preview */}
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-600">
                  Siswa {activeReligion} otomatis masuk sesi ini:
                </span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    formPreviewStudents.length > 0 ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {formPreviewStudents.length} Siswa Aktif
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg font-semibold cursor-pointer"
                >
                  {editingSession ? 'Simpan Perubahan' : 'Simpan Sesi Jadwal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Isi Cepat & Sinkron Jam PAI */}
      {isBatchOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Isi Cepat &amp; Atur Jam — {activeReligionMeta.shortLabel}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Jam pelajaran otomatis mengikuti jadwal PAI jika tersedia, dan Anda dapat langsung menyesuaikan Jam Ke- pada setiap baris sebelum disimpan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsBatchOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {batchError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg flex items-start gap-2 font-medium">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{batchError}</span>
                </div>
              )}

              {/* Source Mode & Teacher Info */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => switchBatchSource('school_pattern')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      batchSource === 'school_pattern'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Pola Jadwal {activeReligion} Sekolah
                  </button>
                  <button
                    type="button"
                    onClick={() => switchBatchSource('auto_pai')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      batchSource === 'auto_pai'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Deteksi Otomatis dari Jadwal PAI ({detectedRombels.length} Rombel)
                  </button>
                </div>

                <div className="text-[11px] text-slate-600">
                  Guru Pengampu:{' '}
                  <strong className="text-slate-900">
                    {activeTeacher ? `${activeTeacher.name} (${activeTeacher.teacherCode})` : 'Belum dipilih'}
                  </strong>
                </div>
              </div>

              {/* Editable Batch Rows */}
              {batchRows.length === 0 ? (
                <div className="p-6 text-center text-slate-500 border border-dashed border-slate-300 rounded-xl">
                  Belum ada kelas yang terdeteksi untuk sumber ini. Klik tombol &ldquo;Tambah Baris&rdquo; di bawah untuk menambahkan jadwal manual.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {batchRows.map((row) => {
                    const maxP = row.day === 'Jumat' ? 7 : 9;
                    const rowStudentsCount = filterStudentsForSubjectClass(
                      students,
                      row.classId,
                      activeReligion,
                      { activeOnly: true }
                    ).length;
                    const summary = formatPeriodsSummary(row.day, row.periods);

                    return (
                      <div
                        key={row.uid}
                        className={`p-3 rounded-xl border transition-colors ${
                          row.selected
                            ? 'bg-white border-slate-200'
                            : 'bg-slate-50 border-slate-200/70 opacity-60'
                        }`}
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                          {/* Checkbox + Day + Class */}
                          <div className="flex items-center gap-2 shrink-0">
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={(e) =>
                                updateBatchRow(row.uid, { selected: e.target.checked })
                              }
                              className="w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                            />
                            <select
                              value={row.day}
                              onChange={(e) =>
                                updateBatchRow(row.uid, { day: e.target.value as SchoolDay })
                              }
                              className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-white"
                            >
                              {SCHOOL_DAYS.map((d) => (
                                <option key={d} value={d}>
                                  {d}
                                </option>
                              ))}
                            </select>

                            <select
                              value={row.classId}
                              onChange={(e) =>
                                updateBatchRow(row.uid, { classId: e.target.value })
                              }
                              className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-white min-w-[140px]"
                            >
                              <optgroup label="Gabungan Tingkat">
                                {GROUPED_CLASS_OPTIONS.map((g) => (
                                  <option key={g.value} value={g.value}>
                                    {g.label}
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label="Rombel Spesifik">
                                {sortedClasses.map((c) => (
                                  <option key={c.classId} value={c.classId}>
                                    Kelas {c.classId}
                                  </option>
                                ))}
                              </optgroup>
                            </select>
                          </div>

                          {/* Period Number Toggles */}
                          <div className="flex-1 flex flex-wrap items-center gap-1">
                            {Array.from({ length: maxP }, (_, i) => i + 1).map((pNum) => {
                              const active = row.periods.includes(pNum);
                              return (
                                <button
                                  key={pNum}
                                  type="button"
                                  onClick={() => toggleBatchRowPeriod(row.uid, pNum)}
                                  className={`w-8 h-8 rounded-md text-xs font-mono font-bold tabular-nums border transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-blue-700 text-white border-blue-700'
                                      : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-200'
                                  }`}
                                  title={`Jam Ke-${pNum} (${getLessonPeriodTime(row.day, pNum).pukul})`}
                                >
                                  {pNum}
                                </button>
                              );
                            })}
                          </div>

                          {/* Row Summary & Delete */}
                          <div className="flex items-center justify-between lg:justify-end gap-3 shrink-0">
                            <div className="text-right">
                              <div className="font-mono text-[11px] font-semibold text-slate-800 tabular-nums">
                                {summary.timeRange}
                              </div>
                              <div className="text-[10px] text-slate-500 tabular-nums">
                                {rowStudentsCount} siswa {activeReligion}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setBatchRows((prev) => prev.filter((r) => r.uid !== row.uid))
                              }
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md cursor-pointer"
                              aria-label="Hapus baris"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {row.paiHint && (
                          <div className="mt-1.5 pl-6 text-[11px] text-slate-500 flex items-center gap-1.5">
                            <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className={row.matchedFromPai ? 'text-emerald-700 font-medium' : ''}>
                              {row.paiHint}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={addEmptyBatchRow}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer self-start"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah Baris</span>
                </button>

                {religionRawSchedules.length > 0 && (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={batchReplaceExisting}
                      onChange={(e) => setBatchReplaceExisting(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                    />
                    <span>
                      Ganti seluruh jadwal lama {activeReligionMeta.shortLabel} ({religionConsolidatedSchedules.length} sesi)
                    </span>
                  </label>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-600 font-mono tabular-nums">
                Terpilih: <strong>{batchRows.filter((r) => r.selected).length}</strong> sesi (
                <strong>
                  {batchRows
                    .filter((r) => r.selected)
                    .reduce((sum, r) => sum + r.periods.length, 0)}
                </strong>{' '}
                JP)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsBatchOpen(false)}
                  className="px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-lg font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSaveBatch}
                  className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg font-semibold cursor-pointer"
                >
                  Simpan Semua Jadwal Terpilih
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* In-App Delete Confirmation Modal */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-5 text-xs space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{deleteConfirm.title}</h3>
              <p className="text-slate-600 mt-1.5 leading-relaxed">{deleteConfirm.description}</p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const deleted = deleteSchedulesBatch(deleteConfirm.ids);
                  setDeleteConfirm(null);
                  showToast(`Berhasil menghapus ${deleted} slot jadwal.`);
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-semibold cursor-pointer"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
