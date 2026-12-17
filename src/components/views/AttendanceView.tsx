import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar,
  Save,
  CheckCircle2,
  Clock,
  BookOpen,
  AlertCircle,
  FileSpreadsheet,
  CalendarDays,
  ShieldCheck,
  Lock,
  Unlock,
  AlertTriangle,
  Info,
  UserX,
  UserCheck,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { AttendanceStatus } from '../../types';
import { exportOfficialStyledExcel } from '../../utils/officialExcelExport';
import {
  consolidateScheduleItems,
  findAttendanceForConsolidated,
  ConsolidatedScheduleItem,
} from '../../utils/scheduleConsolidator';
import {
  resolveTeacherProfile,
  getTeacherSchedules,
  getTeacherConsolidatedSchedules,
  normalizePersonName,
} from '../../utils/teacherScheduleHelper';
import {
  evaluateAttendanceWindow,
  formatClockHHMM,
  getLocalISODate,
} from '../../utils/attendanceDeadlineHelper';
import {
  getWalasSlotForLesson,
  isKbmJournalSession,
  resolveClassDailyAttendance,
} from '../../utils/attendancePolicyHelper';
import {
  detectTeacherReligion,
  detectSubjectReligion,
  getEffectiveTeacherClassIds,
  filterStudentsForSubjectClass,
  resolveReligionTeacherSubject,
  RELIGION_SUBJECT_LABEL,
} from '../../utils/religionHelper';

const QUICK_VIOLATION_CHIPS = [
  { label: 'Membolos (+15)', text: 'Membolos saat jam pelajaran berlangsung' },
  { label: 'Keluar Tanpa Izin (+10)', text: 'Keluar kelas tanpa izin guru saat KBM' },
  { label: 'Mengganggu KBM (+5)', text: 'Ribut / mengganggu ketertiban pembelajaran di kelas' },
];

export const AttendanceView: React.FC<{ initialTab?: 'input' | 'recap' }> = ({ initialTab = 'input' }) => {
  const {
    schedules,
    students,
    classes,
    subjects,
    teachers,
    attendanceSessions,
    violations,
    saveAttendanceSession,
    addViolation,
    settings,
  } = useSchool();
  const { currentUser, activeRole } = useAuth();

  // Determine user mode
  const isAdminOrKepsek = activeRole === 'admin_operator' || activeRole === 'kepala_sekolah';
  const isTeacher = !isAdminOrKepsek;

  // High-precision teacher resolution
  const teacherProfile = useMemo(() => {
    return resolveTeacherProfile(currentUser, teachers);
  }, [currentUser, teachers]);

  const teacherCode = teacherProfile.teacherCode;
  const teacherName = teacherProfile.teacherName || currentUser?.name || '';
  const teacherMasterSubject = teacherProfile.subject || currentUser?.subject || '';

  // Admin filter state
  const [adminTeacherFilter, setAdminTeacherFilter] = useState<string>('all');

  // Live app clock (ticks every 15s so deadline lock triggers automatically)
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const today = getLocalISODate(now);
  const currentClockLabel = formatClockHHMM(now);
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    try {
      const stored = sessionStorage.getItem('SIMANTAP_targetDate');
      if (stored) return stored;
    } catch {}
    return getLocalISODate(new Date());
  });
  const [adminUnlockOverride, setAdminUnlockOverride] = useState(false);

  const getDayName = (dateStr: string): string => {
    try {
      const d = new Date(dateStr + 'T00:00:00');
      const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
      return days[d.getDay()] || 'Senin';
    } catch {
      return 'Senin';
    }
  };

  const selectedDayName = useMemo(() => getDayName(selectedDate), [selectedDate]);
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('all');

  const teacherRawSchedules = useMemo(
    () => (isTeacher ? getTeacherSchedules(schedules, currentUser, teachers) : []),
    [schedules, isTeacher, currentUser, teachers]
  );

  const teacherReligion = useMemo(
    () => (isTeacher ? detectTeacherReligion(teacherMasterSubject, teacherRawSchedules) : null),
    [isTeacher, teacherMasterSubject, teacherRawSchedules]
  );

  // Strict isolation: Guru can ONLY see their own schedules (+ auto-routed religion rombels for PAH/PAKP/PAKK/PAI)
  const availableConsolidatedSchedules: ConsolidatedScheduleItem[] = useMemo(() => {
    if (isTeacher) {
      const baseSchedules = getTeacherConsolidatedSchedules(schedules, currentUser, teachers);
      if (!teacherReligion) return baseSchedules;

      const scheduledClassIds = Array.from(new Set(baseSchedules.map((s) => s.classId)));
      const effectiveClassIds = getEffectiveTeacherClassIds({
        scheduledClassIds,
        teacherReligion,
        students,
        classes,
      });

      const existingClassSet = new Set(baseSchedules.map((s) => s.classId.trim().toUpperCase()));
      const resolvedSub = resolveReligionTeacherSubject(
        subjects,
        teacherReligion,
        teacherMasterSubject
      );
      const effectiveDay = (
        selectedDayName === 'Minggu' ? 'Senin' : selectedDayName
      ) as ConsolidatedScheduleItem['day'];

      const autoSlots: ConsolidatedScheduleItem[] = effectiveClassIds
        .filter((cid) => !existingClassSet.has(cid.trim().toUpperCase()))
        .map((cid) => {
          const autoId = `AUTO_REL_${teacherReligion.toUpperCase()}_${cid}`;
          return {
            id: autoId,
            day: effectiveDay,
            period: 1,
            startTime: '07:00',
            endTime: '23:59',
            timeDisplay: '07:00 - 23:59',
            classId: cid,
            subjectCode: resolvedSub.code,
            subjectName: resolvedSub.name,
            teacherCode: teacherCode || currentUser?.username || 'GURU',
            teacherName: teacherName || currentUser?.name || 'Guru Agama',
            academicYear: settings.activeAcademicYear,
            semester: settings.activeSemester,
            allScheduleIds: [autoId],
            periodDisplay: `Rombel Agama ${teacherReligion}`,
            periodCount: 1,
            rawPeriods: [1],
          };
        });

      return [...baseSchedules, ...autoSlots];
    }

    if (adminTeacherFilter !== 'all') {
      const filtered = schedules.filter((s) => s.teacherCode.toLowerCase() === adminTeacherFilter.toLowerCase());
      return consolidateScheduleItems(filtered);
    }
    return consolidateScheduleItems(schedules);
  }, [
    schedules,
    isTeacher,
    currentUser,
    teachers,
    adminTeacherFilter,
    teacherReligion,
    students,
    classes,
    subjects,
    teacherMasterSubject,
    selectedDayName,
    teacherCode,
    teacherName,
    settings.activeAcademicYear,
    settings.activeSemester,
  ]);

  const taughtSubjects = useMemo(() => {
    const map = new Map<string, { code: string; name: string }>();
    availableConsolidatedSchedules.forEach((s) => {
      if (!map.has(s.subjectCode)) {
        map.set(s.subjectCode, { code: s.subjectCode, name: s.subjectName });
      }
    });
    if (map.size === 0 && teacherMasterSubject) {
      map.set(teacherMasterSubject, { code: teacherMasterSubject, name: teacherMasterSubject });
    }
    return Array.from(map.values());
  }, [availableConsolidatedSchedules, teacherMasterSubject]);

  const primarySubjectName = useMemo(() => {
    if (taughtSubjects.length > 0) return taughtSubjects[0].name;
    return teacherMasterSubject || 'Mata Pelajaran';
  }, [taughtSubjects, teacherMasterSubject]);

  const taughtClassIds = useMemo(() => {
    return Array.from(new Set(availableConsolidatedSchedules.map((s) => s.classId))).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );
  }, [availableConsolidatedSchedules]);

  const filteredConsolidatedSchedules = useMemo(() => {
    return availableConsolidatedSchedules.filter((s) => {
      if (selectedSubjectFilter !== 'all' && s.subjectCode !== selectedSubjectFilter) return false;
      return true;
    });
  }, [availableConsolidatedSchedules, selectedSubjectFilter]);

  const schedulesOnSelectedDay = useMemo(() => {
    return filteredConsolidatedSchedules.filter((s) => s.day === selectedDayName);
  }, [filteredConsolidatedSchedules, selectedDayName]);

  const [selectedScheduleId, setSelectedScheduleId] = useState<string>(() => {
    try {
      const storedTarget = sessionStorage.getItem('SIMANTAP_targetScheduleId');
      if (storedTarget) {
        sessionStorage.removeItem('SIMANTAP_targetScheduleId');
        return storedTarget;
      }
    } catch {}
    return '';
  });

  useEffect(() => {
    if (availableConsolidatedSchedules.length === 0) {
      setSelectedScheduleId('');
      return;
    }
    const isCurrentlyValid = availableConsolidatedSchedules.some((s) => s.id === selectedScheduleId);
    if (!isCurrentlyValid || schedulesOnSelectedDay.length > 0) {
      const matchForDay =
        schedulesOnSelectedDay.find((s) => s.id === selectedScheduleId) || schedulesOnSelectedDay[0];
      if (matchForDay) {
        setSelectedScheduleId(matchForDay.id);
        return;
      }
    }
    if (!isCurrentlyValid) {
      setSelectedScheduleId(availableConsolidatedSchedules[0]?.id || '');
    }
  }, [availableConsolidatedSchedules, schedulesOnSelectedDay, selectedScheduleId]);

  const [activeTab, setActiveTab] = useState<'input' | 'recap'>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const [topic, setTopic] = useState('Pendalaman Materi dan Diskusi Kelompok');
  const [notes, setNotes] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [recordedViolationAlerts, setRecordedViolationAlerts] = useState<string[]>([]);
  const [savedAlpaCount, setSavedAlpaCount] = useState(0);

  const currentSchedule = availableConsolidatedSchedules.find((s) => s.id === selectedScheduleId);

  const currentSubjectReligion = useMemo(() => {
    if (!currentSchedule) return teacherReligion;
    return detectSubjectReligion(currentSchedule.subjectCode, currentSchedule.subjectName) || teacherReligion;
  }, [currentSchedule, teacherReligion]);

  const classStudents = useMemo(() => {
    if (!currentSchedule) return [];
    return filterStudentsForSubjectClass(students, currentSchedule.classId, currentSubjectReligion, {
      activeOnly: true,
    });
  }, [currentSchedule, students, currentSubjectReligion]);

  // Semua Guru Mapel (Jam Ke-1, Ke-2, Ke-3, dst) bebas menandai Tanpa Keterangan (Alpa)
  // untuk siswa yang belum berstatus Sakit/Izin dari Wali Kelas (misal saat Jam Ke-1 dispensasi/kegiatan).

  // Resolve the corresponding Wali Kelas daily attendance slot (Senin-Kamis 'pagi'; Jumat Sesi 1 / Sesi 2)
  const correspondingWalasSlot = useMemo(() => {
    if (!currentSchedule) return 'pagi' as const;
    return getWalasSlotForLesson(selectedDayName, currentSchedule.period || 1);
  }, [currentSchedule, selectedDayName]);

  // Authoritative daily attendance from Wali Kelas + Period-1 Guru Mapel Alpa
  const classDailyResolution = useMemo(() => {
    if (!currentSchedule) {
      return {
        walasSession: undefined,
        fallbackMorningWalasSession: undefined,
        byStudentId: {},
        hasAuthoritativeRecord: false,
      };
    }
    return resolveClassDailyAttendance(
      classStudents,
      attendanceSessions,
      currentSchedule.classId,
      selectedDate,
      correspondingWalasSlot
    );
  }, [currentSchedule, classStudents, attendanceSessions, selectedDate, correspondingWalasSlot]);

  // Existing KBM session for this consolidated schedule & date
  const existingSession = useMemo(() => {
    if (!currentSchedule) return undefined;
    return findAttendanceForConsolidated(attendanceSessions, currentSchedule, selectedDate);
  }, [currentSchedule, attendanceSessions, selectedDate]);

  // Evaluate lesson time window against live application clock
  const currentWindowEval = useMemo(() => {
    if (!currentSchedule) return null;
    return evaluateAttendanceWindow(
      currentSchedule,
      selectedDate,
      Boolean(existingSession),
      now
    );
  }, [currentSchedule, selectedDate, existingSession, now]);

  const isExpiredMissed = Boolean(currentWindowEval?.isExpiredMissed);
  const isFormLocked =
    Boolean(currentWindowEval?.isInputLocked) &&
    !(activeRole === 'admin_operator' && adminUnlockOverride);

  useEffect(() => {
    setAdminUnlockOverride(false);
  }, [selectedScheduleId, selectedDate]);

  const todayDayName = useMemo(() => getDayName(today), [today]);
  const todayMissedSessions = useMemo(() => {
    return availableConsolidatedSchedules
      .filter((s) => s.day === todayDayName)
      .map((sch) => {
        const ses = findAttendanceForConsolidated(attendanceSessions, sch, today);
        const ev = evaluateAttendanceWindow(sch, today, Boolean(ses), now);
        return { schedule: sch, evaluation: ev };
      })
      .filter((item) => item.evaluation.isExpiredMissed);
  }, [availableConsolidatedSchedules, attendanceSessions, today, todayDayName, now]);

  // Guru Mapel local Alpa overrides (editable on ANY period for students NOT locked as Sakit/Izin by Wali Kelas)
  const [alpaToggle, setAlpaToggle] = useState<Record<string, boolean>>({});
  // Classroom violation description per student (e.g., membolos, keluar tanpa izin, mengganggu KBM)
  const [studentViolationNotes, setStudentViolationNotes] = useState<Record<string, string>>({});

  // Sync form state whenever schedule, date, existing KBM session, or Wali Kelas daily attendance changes
  useEffect(() => {
    const initAlpa: Record<string, boolean> = {};
    const initNotes: Record<string, string> = {};

    classStudents.forEach((st) => {
      const resolved = classDailyResolution.byStudentId[st.id];
      const existingStatus = existingSession?.records?.[st.id];
      const isAlpaActive =
        resolved?.status === 'Alpa' ||
        (!resolved?.isLockedByWalas && existingStatus === 'Alpa');
      initAlpa[st.id] = Boolean(isAlpaActive);
      initNotes[st.id] = existingSession?.studentNotes?.[st.id] || '';
    });

    setAlpaToggle(initAlpa);
    setStudentViolationNotes(initNotes);

    if (existingSession) {
      setTopic(existingSession.topic || 'Pendalaman Materi dan Diskusi Kelompok');
      setNotes(existingSession.notes || '');
    } else {
      setTopic('Pendalaman Materi dan Diskusi Kelompok');
      setNotes('');
    }
    setSaveSuccess(false);
    setRecordedViolationAlerts([]);
    setSavedAlpaCount(0);
  }, [selectedScheduleId, selectedDate, existingSession, classStudents, classDailyResolution]);

  // Compute effective attendance status per student for display & saving
  const effectiveRecords = useMemo(() => {
    const map: Record<string, AttendanceStatus> = {};
    classStudents.forEach((st) => {
      const resolved = classDailyResolution.byStudentId[st.id];
      // 1. Wali Kelas Sakit / Izin is ALWAYS authoritative & locked
      if (resolved?.isLockedByWalas) {
        map[st.id] = resolved.status;
        return;
      }
      // 2. Guru Mapel on ANY period (Jam Ke-1, Ke-2, Ke-3, dst) can mark Tanpa Keterangan (Alpa) vs Hadir
      map[st.id] = alpaToggle[st.id] ? 'Alpa' : 'Hadir';
    });
    return map;
  }, [classStudents, classDailyResolution, alpaToggle]);

  const handleToggleAlpa = (studentId: string, markAlpa: boolean) => {
    if (isFormLocked) return;
    const resolved = classDailyResolution.byStudentId[studentId];
    if (resolved?.isLockedByWalas) return; // Never allow changing Wali Kelas Sakit/Izin
    setAlpaToggle((prev) => ({
      ...prev,
      [studentId]: markAlpa,
    }));
  };

  const handleStudentNoteChange = (studentId: string, text: string) => {
    if (isFormLocked) return;
    setStudentViolationNotes((prev) => ({
      ...prev,
      [studentId]: text,
    }));
  };

  const classifyClassroomViolation = (noteText: string): {
    category: 'Ringan' | 'Sedang' | 'Berat';
    points: number;
    violationType: string;
    violationName: string;
  } => {
    if (/membolos|bolos/i.test(noteText)) {
      return {
        category: 'Sedang',
        points: 15,
        violationType: 'Membolos Jam Pelajaran',
        violationName: `Membolos pada jam pelajaran ${currentSchedule?.subjectName || 'KBM'}`,
      };
    }
    if (/keluar.*tanpa.*izin|kabur/i.test(noteText)) {
      return {
        category: 'Sedang',
        points: 10,
        violationType: 'Keluar Kelas Tanpa Izin',
        violationName: `Keluar kelas tanpa izin saat ${currentSchedule?.subjectName || 'KBM'}`,
      };
    }
    if (/berkelahi|merokok|kasar|melawan|pornografi/i.test(noteText)) {
      return {
        category: 'Berat',
        points: 25,
        violationType: 'Pelanggaran Berat Saat KBM',
        violationName: `Pelanggaran berat saat pembelajaran ${currentSchedule?.subjectName || 'KBM'}`,
      };
    }
    return {
      category: 'Ringan',
      points: 5,
      violationType: 'Pelanggaran Tata Tertib KBM',
      violationName: `Pelanggaran kelas saat ${currentSchedule?.subjectName || 'KBM'}`,
    };
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSchedule || isFormLocked) return;

    const cleanStudentNotes: Record<string, string> = {};
    Object.entries(studentViolationNotes).forEach(([stId, txt]) => {
      const trimmed = (txt || '').trim();
      if (trimmed) cleanStudentNotes[stId] = trimmed;
    });

    // 1. Save KBM Journal session (if Jam Ke-1, SchoolContext auto-syncs Alpa + default Hadir to Wali Kelas & later periods!)
    saveAttendanceSession({
      scheduleId: currentSchedule.id,
      date: selectedDate,
      classId: currentSchedule.classId,
      subjectCode: currentSchedule.subjectCode,
      subjectName: currentSchedule.subjectName,
      teacherCode: currentSchedule.teacherCode,
      teacherName: currentSchedule.teacherName,
      period: currentSchedule.period,
      topic: topic.trim() || 'Pembelajaran Reguler',
      records: effectiveRecords,
      studentNotes: cleanStudentNotes,
      notes: notes.trim(),
      sessionKind: 'kbm_journal',
    });

    // 2. Sync classroom violation notes to ViolationRecord (duplicate-safe so re-saving never double-counts points)
    const syncedViolations: string[] = [];
    classStudents.forEach((st) => {
      const note = (cleanStudentNotes[st.id] || '').trim();
      if (!note) return;

      const classified = classifyClassroomViolation(note);
      const descriptionText = `[${currentSchedule.subjectName} · ${currentSchedule.periodDisplay}] ${note}`;

      const alreadyExists = violations.some(
        (v) =>
          v.studentId === st.id &&
          v.date === selectedDate &&
          (v.description === descriptionText ||
            (v.violationName === classified.violationName &&
              v.description.includes(note)))
      );

      if (!alreadyExists) {
        addViolation({
          studentId: st.id,
          studentName: st.name,
          classId: currentSchedule.classId,
          date: selectedDate,
          category: classified.category,
          violationType: classified.violationType,
          violationName: classified.violationName,
          description: descriptionText,
          points: classified.points,
          reporterCode: currentSchedule.teacherCode,
          reporterName: `${currentSchedule.teacherName} (Guru Mapel)`,
          reportedBy: `${currentSchedule.teacherName} (Guru Mapel)`,
          status: 'Terverifikasi',
          followUp: `Laporan pelanggaran KBM (${currentSchedule.subjectName} · ${currentSchedule.periodDisplay}): "${note}".`,
          notes: `Laporan pelanggaran KBM: "${note}". Otomatis tersinkron ke Wali Kelas, BK & Kepala Sekolah.`,
        });
      }
      syncedViolations.push(`${st.name} (${classified.violationType} +${classified.points} poin)`);
    });

    const totalAlpaMarked = Object.values(effectiveRecords).filter((s) => s === 'Alpa').length;

    setSavedAlpaCount(totalAlpaMarked);
    setRecordedViolationAlerts(syncedViolations);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 6000);
  };

  // Metrics for current class
  const totalCount = classStudents.length;
  const hadirCount = Object.values(effectiveRecords).filter((s) => s === 'Hadir').length;
  const sakitCount = Object.values(effectiveRecords).filter((s) => s === 'Sakit').length;
  const izinCount = Object.values(effectiveRecords).filter((s) => s === 'Izin').length;
  const alpaCount = Object.values(effectiveRecords).filter((s) => s === 'Alpa').length;
  const violationNotesCount = Object.values(studentViolationNotes).filter((n) => n.trim().length > 0).length;

  // Filter KBM Journal sessions for Recap tab (exclude walas_daily records!)
  const filteredSessions = useMemo(() => {
    const kbmOnly = attendanceSessions.filter((ses) => isKbmJournalSession(ses));
    if (isTeacher) {
      const validCodes = new Set<string>();
      if (teacherCode) validCodes.add(teacherCode.trim().toLowerCase());
      if (teacherProfile.teacher?.teacherCode) validCodes.add(teacherProfile.teacher.teacherCode.trim().toLowerCase());

      const validNames = new Set<string>();
      if (teacherName) validNames.add(teacherName.trim().toLowerCase());
      if (teacherProfile.teacher?.name) validNames.add(teacherProfile.teacher.name.trim().toLowerCase());

      const validNormNames = new Set<string>();
      if (teacherName) validNormNames.add(normalizePersonName(teacherName));
      if (teacherProfile.teacher?.name) validNormNames.add(normalizePersonName(teacherProfile.teacher.name));

      const validUsernames = new Set<string>();
      if (currentUser?.username) validUsernames.add(currentUser.username.trim().toLowerCase());

      return kbmOnly.filter((ses) => {
        const sCode = (ses.teacherCode || '').trim().toLowerCase();
        const sName = (ses.teacherName || '').trim().toLowerCase();
        const normS = normalizePersonName(sName);
        const hasRealName = Boolean(sName) && !/^guru\s+g?\d+$/i.test(sName) && !/^g\d+$/i.test(sName);

        if (hasRealName) {
          if (validNames.has(sName)) return true;
          if (normS.length >= 3 && validNormNames.has(normS)) return true;
          if (validNormNames.size > 0 && normS.length >= 3) return false;
        }
        if (sCode && validCodes.has(sCode)) return true;
        if (sCode && validUsernames.has(sCode)) return true;
        return false;
      });
    }

    if (adminTeacherFilter !== 'all') {
      return kbmOnly.filter(
        (ses) => ses.teacherCode.toLowerCase() === adminTeacherFilter.toLowerCase()
      );
    }
    return kbmOnly;
  }, [attendanceSessions, isTeacher, teacherCode, teacherName, teacherProfile, currentUser, adminTeacherFilter]);

  const handleExportRecap = async () => {
    const recapRows = filteredSessions.map((ses, idx) => {
      const recs = Object.values(ses.records);
      const h = recs.filter((s) => s === 'Hadir').length;
      const s = recs.filter((st) => st === 'Sakit').length;
      const i = recs.filter((st) => st === 'Izin').length;
      const a = recs.filter((st) => st === 'Alpa').length;
      const rate = recs.length > 0 ? `${Math.round((h / recs.length) * 100)}%` : '0%';
      return {
        no: idx + 1,
        tanggal: ses.date,
        kelas: ses.classId,
        mapel: ses.subjectName,
        guru: ses.teacherName,
        materi: ses.topic || '-',
        total: recs.length,
        hadir: h,
        sakit: s,
        izin: i,
        alpa: a,
        rate,
      };
    });

    await exportOfficialStyledExcel({
      settings,
      sheetName: 'Rekap Jurnal KBM',
      filename: `Rekap_Jurnal_KBM_${teacherCode || 'Guru'}_${new Date().toISOString().slice(0, 10)}.xlsx`,
      documentTitle: 'REKAPITULASI JURNAL KEGIATAN BELAJAR MENGAJAR (KBM) & KEHADIRAN',
      metaRows: [
        { label: 'Guru Pengampu', value: isTeacher ? `${teacherName} (${teacherCode || '-'})` : adminTeacherFilter === 'all' ? 'Semua Guru Mata Pelajaran' : adminTeacherFilter },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
        { label: 'Mata Pelajaran', value: isTeacher ? primarySubjectName : 'Semua Mata Pelajaran' },
        { label: 'Total Sesi KBM', value: `${recapRows.length} Pertemuan Tercatat` },
      ],
      theme: 'blue',
      orientation: 'landscape',
      columns: [
        { header: 'No', key: 'no', width: 5, align: 'center' },
        { header: 'Tanggal', key: 'tanggal', width: 12, align: 'center' },
        { header: 'Kelas', key: 'kelas', width: 8, align: 'center', bold: true },
        { header: 'Mata Pelajaran', key: 'mapel', width: 22, align: 'left' },
        { header: 'Guru Pengampu', key: 'guru', width: 24, align: 'left', bold: true },
        { header: 'Materi / Topik KBM', key: 'materi', width: 34, align: 'left' },
        { header: 'Total', key: 'total', width: 8, align: 'center' },
        { header: 'Hadir', key: 'hadir', width: 8, align: 'center' },
        { header: 'Sakit', key: 'sakit', width: 8, align: 'center' },
        { header: 'Izin', key: 'izin', width: 8, align: 'center' },
        { header: 'Alpa', key: 'alpa', width: 8, align: 'center' },
        { header: 'Kehadiran (%)', key: 'rate', width: 13, align: 'center', bold: true },
      ],
      rows: recapRows,
      signature: {
        rightTitle: isTeacher ? 'Guru Mata Pelajaran' : 'Admin Operator Sekolah',
        rightName: isTeacher ? teacherName || currentUser?.name || 'Guru Pengampu' : currentUser?.name || 'Administrator',
        rightNip: isTeacher ? teacherProfile.teacher?.nip || '-' : '-',
      },
    });
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">
              {isTeacher ? 'Jurnal KBM, Pelanggaran Kelas & Status Kehadiran' : 'Modul Jurnal KBM & Kehadiran Terpadu'}
            </h2>
            {isTeacher && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                Tersinkron dengan Wali Kelas
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {isTeacher
              ? `Status Sakit & Izin otomatis tampil & terkunci dari Wali Kelas. Guru Mapel di jam ke berapa pun (Jam Ke-1, Ke-2, dst) dapat mengisi Jurnal KBM, mencatat pelanggaran/membolos, serta menandai siswa Tanpa Keterangan (Alpa).`
              : 'Monitoring Jurnal KBM seluruh guru pengampu yang terintegrasi otomatis dengan data absensi Wali Kelas.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab('input')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'input'
                ? 'bg-blue-700 text-white shadow-2xs'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            Form Jurnal KBM
          </button>
          <button
            onClick={() => setActiveTab('recap')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'recap'
                ? 'bg-blue-700 text-white shadow-2xs'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            Riwayat Jurnal Saya
          </button>
        </div>
      </div>

      {/* Teacher Mapel Context Card */}
      <div className="bg-gradient-to-r from-blue-900 via-slate-900 to-indigo-950 rounded-xl p-4 text-white shadow-xs border border-slate-800">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600/30 border border-blue-400/40 flex items-center justify-center text-blue-200 shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-300">
                  {isTeacher ? 'Mapel Yang Diampu Anda' : 'Pengawasan Jadwal KBM'}
                </span>
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded font-mono font-bold">
                  {availableConsolidatedSchedules.length} Sesi Terjadwal
                </span>
              </div>
              <h3 className="text-base font-bold text-white mt-0.5">
                {isTeacher ? primarySubjectName : 'Portal Jurnal KBM Satuan Pendidikan'}
              </h3>
              <p className="text-xs text-slate-300 mt-0.5 flex flex-wrap items-center gap-2 font-mono">
                <span>Pengampu: <strong className="text-white font-sans">{isTeacher ? teacherName : (currentUser?.name || 'Administrator')}</strong></span>
                {teacherCode && <span>· Kode Guru: <strong className="text-blue-300">{teacherCode}</strong></span>}
                <span>· Rombel: <strong className="text-emerald-300">{taughtClassIds.join(', ') || 'Belum ada'}</strong></span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isTeacher && taughtSubjects.length > 1 && (
              <div className="flex items-center gap-1.5 bg-slate-800/80 p-1 rounded-lg border border-slate-700 text-xs">
                <span className="text-slate-400 text-[11px] px-1 font-semibold">Pilih Mapel:</span>
                {taughtSubjects.map((sub) => (
                  <button
                    key={sub.code}
                    onClick={() => setSelectedSubjectFilter(selectedSubjectFilter === sub.code ? 'all' : sub.code)}
                    className={`px-2 py-1 rounded text-xs font-semibold cursor-pointer transition-all ${
                      selectedSubjectFilter === sub.code
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {sub.name}
                  </button>
                ))}
              </div>
            )}

            {!isTeacher && (
              <div className="flex items-center gap-2 bg-slate-800/80 p-1.5 rounded-lg border border-slate-700 text-xs">
                <span className="text-slate-300 text-xs font-semibold">Filter Guru:</span>
                <select
                  value={adminTeacherFilter}
                  onChange={(e) => setAdminTeacherFilter(e.target.value)}
                  className="bg-slate-900 border border-slate-600 text-white rounded px-2 py-1 text-xs focus:outline-none"
                >
                  <option value="all">Semua Guru Pengampu ({teachers.length})</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.teacherCode}>
                      {t.name} ({t.subject} - {t.teacherCode})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      </div>

      {activeTab === 'input' ? (
        <>
          {availableConsolidatedSchedules.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center shadow-xs">
              <CalendarDays className="w-12 h-12 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-800">
                Tidak Ada Jadwal Mengajar Yang Ditemukan
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-lg mx-auto leading-relaxed">
                Akun Anda ({teacherName} - {teacherCode || 'Guru'}) tidak memiliki jadwal KBM yang terdaftar dalam sistem.
              </p>
            </div>
          ) : (
            <>
              {/* Schedule & Date Selector Card */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-4">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-slate-700">
                        Tanggal Pembelajaran
                      </label>
                      <span className="text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.2 rounded font-mono">
                        Hari {selectedDayName}
                      </span>
                    </div>
                    <div className="relative">
                      <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="date"
                        value={selectedDate}
                        onChange={(e) => setSelectedDate(e.target.value)}
                        className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 font-mono text-slate-900"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-8">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-slate-700">
                        Pilih Sesi Mengajar Mapel Anda (Hari {selectedDayName})
                      </label>
                      <span className="text-[11px] text-blue-700 font-semibold font-mono">
                        {schedulesOnSelectedDay.length} Sesi Terjadwal
                      </span>
                    </div>

                    {schedulesOnSelectedDay.length === 0 ? (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                        <div className="flex items-center gap-1.5 font-bold">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>Tidak ada jadwal mengajar untuk Anda pada hari {selectedDayName}</span>
                        </div>
                        {availableConsolidatedSchedules.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-amber-200/80 flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-semibold text-amber-900">Pilih Hari Mengajar:</span>
                            {Array.from(new Set(availableConsolidatedSchedules.map((s) => s.day))).map((day) => {
                              const dayCount = availableConsolidatedSchedules.filter((s) => s.day === day).length;
                              return (
                                <button
                                  key={day}
                                  type="button"
                                  onClick={() => {
                                    const daysIndexMap: Record<string, number> = {
                                      Minggu: 0, Senin: 1, Selasa: 2, Rabu: 3, Kamis: 4, Jumat: 5, Sabtu: 6,
                                    };
                                    const targetDayIdx = daysIndexMap[day] ?? 1;
                                    const currentD = new Date(selectedDate + 'T00:00:00');
                                    let diff = targetDayIdx - currentD.getDay();
                                    if (diff < 0) diff += 7;
                                    currentD.setDate(currentD.getDate() + diff);
                                    setSelectedDate(getLocalISODate(currentD));
                                  }}
                                  className="px-2.5 py-1 bg-white border border-amber-300 hover:border-blue-500 hover:bg-blue-50 text-slate-800 rounded text-xs font-semibold cursor-pointer transition-colors"
                                >
                                  {day} ({dayCount} sesi)
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ) : schedulesOnSelectedDay.length === 1 ? (
                      (() => {
                        const onlySch = schedulesOnSelectedDay[0];
                        const isSub = Boolean(findAttendanceForConsolidated(attendanceSessions, onlySch, selectedDate));
                        const ev = evaluateAttendanceWindow(onlySch, selectedDate, isSub, now);
                        return (
                          <div
                            className={`p-2.5 border rounded-lg flex flex-wrap items-center justify-between gap-2 ${
                              ev.isExpiredMissed ? 'bg-rose-50/90 border-rose-300' : 'bg-blue-50/80 border-blue-200'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`px-2.5 py-1 rounded text-white font-bold text-xs ${ev.isExpiredMissed ? 'bg-rose-700' : 'bg-blue-700'}`}>
                                Kelas {onlySch.classId}
                              </span>
                              <span className="font-bold text-xs text-slate-900">{onlySch.subjectName}</span>
                              <span className="text-xs text-slate-600 font-mono">
                                ({onlySch.periodDisplay} · {ev.startTime} - {ev.endTime} WIB)
                              </span>
                              <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-bold">
                                Jurnal KBM &amp; Input Alpa Aktif
                              </span>
                            </div>
                            {isSub ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                Jurnal Tersimpan
                              </span>
                            ) : ev.isExpiredMissed ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-800 bg-rose-100 border border-rose-300 px-2 py-0.5 rounded">
                                <Lock className="w-3.5 h-3.5 text-rose-600" />
                                TIDAK ADA DATA (Lewat Jam)
                              </span>
                            ) : ev.status === 'ongoing' ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded">
                                <Clock className="w-3.5 h-3.5 text-amber-600" />
                                Berlangsung · Sisa {ev.remainingMinutes ?? 0} mnt
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-800 bg-blue-100 border border-blue-300 px-2 py-0.5 rounded">
                                <AlertCircle className="w-3.5 h-3.5 text-blue-600" />
                                Belum Diisi (Batas {ev.endTime} WIB)
                              </span>
                            )}
                          </div>
                        );
                      })()
                    ) : (
                      <div className="space-y-2">
                        <select
                          value={selectedScheduleId}
                          onChange={(e) => setSelectedScheduleId(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 bg-white font-medium text-slate-900"
                        >
                          {schedulesOnSelectedDay.map((s) => {
                            const isSubmitted = Boolean(findAttendanceForConsolidated(attendanceSessions, s, selectedDate));
                            const ev = evaluateAttendanceWindow(s, selectedDate, isSubmitted, now);
                            const statusSuffix = isSubmitted
                              ? '✓ Tersimpan'
                              : ev.isExpiredMissed
                              ? '🔒 TIDAK ADA DATA'
                              : `Batas ${ev.endTime} WIB`;
                            return (
                              <option key={s.id} value={s.id}>
                                Kelas {s.classId} · {s.subjectName} ({s.periodDisplay} · {ev.startTime}-{ev.endTime}) [Jurnal KBM &amp; Input Alpa] · {statusSuffix}
                              </option>
                            );
                          })}
                        </select>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {schedulesOnSelectedDay.map((s) => {
                            const isSelected = s.id === selectedScheduleId;
                            const isSubmitted = Boolean(findAttendanceForConsolidated(attendanceSessions, s, selectedDate));
                            const ev = evaluateAttendanceWindow(s, selectedDate, isSubmitted, now);
                            return (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => setSelectedScheduleId(s.id)}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                                  isSelected
                                    ? ev.isExpiredMissed
                                      ? 'bg-rose-700 text-white shadow-xs font-bold'
                                      : 'bg-blue-700 text-white shadow-xs font-bold'
                                    : ev.isExpiredMissed
                                    ? 'bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200'
                                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                }`}
                              >
                                {ev.isExpiredMissed && <Lock className="w-3 h-3 shrink-0" />}
                                <span>Kelas {s.classId}</span>
                                <span className={`text-[10px] font-mono ${isSelected ? 'opacity-85' : 'text-slate-500'}`}>
                                  ({s.periodDisplay})
                                </span>
                                {isSubmitted ? (
                                  <span className="w-2 h-2 rounded-full bg-emerald-400" title="Sudah diisi" />
                                ) : ev.isExpiredMissed ? (
                                  <span className="w-2 h-2 rounded-full bg-rose-500" title="TIDAK ADA DATA" />
                                ) : (
                                  <span className="w-2 h-2 rounded-full bg-amber-400" title="Belum diisi" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Session Details Bar */}
                {currentSchedule && currentWindowEval && (
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs bg-slate-50/70 p-3 rounded-lg">
                    <div className="flex flex-wrap items-center gap-3 text-slate-600">
                      <span>
                        Kelas: <strong className="text-blue-700 font-bold text-sm">Kelas {currentSchedule.classId}</strong>
                      </span>
                      <span>·</span>
                      <span>
                        Mapel: <strong className="text-slate-900 font-bold">{currentSchedule.subjectName}</strong>
                      </span>
                      <span>·</span>
                      <span>
                        Waktu Sesi:{' '}
                        <strong className={isExpiredMissed ? 'text-rose-700 font-bold' : 'text-emerald-700 font-semibold'}>
                          {currentSchedule.periodDisplay} ({currentWindowEval.startTime} - {currentWindowEval.endTime} WIB)
                        </strong>
                      </span>
                      <span>·</span>
                      <span>
                        Jam Aplikasi: <strong className="font-mono text-slate-900">{currentClockLabel} WIB</strong>
                      </span>
                    </div>

                    <div className="font-mono text-[11px]">
                      {existingSession ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-100 text-emerald-800 font-bold border border-emerald-200">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          Tersimpan: {new Date(existingSession.submittedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB
                        </span>
                      ) : isExpiredMissed ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-100 text-rose-800 font-bold border border-rose-300">
                          <Lock className="w-3.5 h-3.5 text-rose-600" />
                          TIDAK ADA DATA · Lewat {currentWindowEval.endTime} WIB
                        </span>
                      ) : currentWindowEval.status === 'ongoing' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-100 text-amber-800 font-bold border border-amber-200">
                          <Clock className="w-3.5 h-3.5 text-amber-600" />
                          Sisa {currentWindowEval.remainingMinutes ?? 0} mnt s/d {currentWindowEval.endTime} WIB
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-100 text-blue-800 font-bold border border-blue-200">
                          <AlertCircle className="w-3.5 h-3.5 text-blue-600" />
                          Batas input: {currentWindowEval.endTime} WIB
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* ROLE POLICY INFO BANNER: Universal Alpa Across All Periods */}
              {currentSchedule && (
                <div className="rounded-xl p-3.5 border text-xs flex items-start gap-3 bg-indigo-50 border-indigo-200 text-indigo-950">
                  <Info className="w-4 h-4 shrink-0 mt-0.5 text-indigo-600" />
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="font-bold">
                        Ketentuan Guru Mapel ({currentSchedule.periodDisplay}) — Jurnal KBM, Pelanggaran, &amp; Input Tanpa Keterangan (Alpa)
                      </strong>
                      <span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-indigo-700 text-white">
                        INPUT ALPA BEBAS SEMUA JAM
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed opacity-90">
                      Status <strong>Sakit</strong> &amp; <strong>Izin</strong> berasal dari input resmi <strong>Wali Kelas</strong> (terkunci). Jika di jam sebelumnya belum ada inputan Alpa (misal guru Jam Ke-1 dispensasi/kegiatan) atau ada siswa <strong>tidak hadir di kelas tanpa kabar</strong>, Guru Mapel di <strong>jam ke berapa pun</strong> dapat menandainya sebagai{' '}
                      <strong className="text-rose-700">Tanpa Keterangan (Alpa)</strong> — status otomatis terekap ke data <strong>Wali Kelas</strong> dan terbawa ke seluruh jam pelajaran selanjutnya.
                    </p>
                    {classDailyResolution.walasSession ? (
                      <p className="text-[11px] text-emerald-800 font-semibold">
                        ✓ Data absensi Wali Kelas {currentSchedule.classId} untuk tanggal {selectedDate} sudah tersinkron ({sakitCount} Sakit, {izinCount} Izin, {alpaCount} Alpa, {hadirCount} Hadir).
                      </p>
                    ) : (
                      <p className="text-[11px] text-slate-600">
                        ℹ Belum ada catatan Sakit/Izin dari Wali Kelas {currentSchedule.classId} untuk tanggal ini — seluruh siswa tanpa keterangan otomatis berstatus <strong>Hadir</strong>.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* AUTOMATIC RELIGION FILTER BANNER */}
              {currentSchedule && currentSubjectReligion && (
                <div
                  className={`rounded-xl px-4 py-3 border text-xs flex items-start gap-2.5 ${
                    classStudents.length > 0
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                  }`}
                >
                  <ShieldCheck
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      classStudents.length > 0 ? 'text-emerald-600' : 'text-amber-600'
                    }`}
                  />
                  <div>
                    <strong className="font-bold">
                      Filter Otomatis {RELIGION_SUBJECT_LABEL[currentSubjectReligion]}
                    </strong>
                    <p className="text-[11px] opacity-90 mt-0.5 leading-relaxed">
                      {classStudents.length > 0 ? (
                        <>
                          Menampilkan otomatis <strong>{classStudents.length} siswa aktif</strong> beragama{' '}
                          <strong>{currentSubjectReligion}</strong> pada Kelas <strong>{currentSchedule.classId}</strong>.
                        </>
                      ) : (
                        <>
                          Belum ada siswa beragama <strong>{currentSubjectReligion}</strong> yang tercatat pada kelas ini. Minta Admin melengkapi kolom <strong>Agama</strong> di Data Master Siswa agar daftar siswa muncul otomatis.
                        </>
                      )}
                    </p>
                  </div>
                </div>
              )}

              {/* LOCK BANNER WHEN LESSON TIME HAS PASSED */}
              {currentSchedule && currentWindowEval && isFormLocked && (
                <div
                  className={`rounded-xl p-4 border-2 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                    isExpiredMissed
                      ? 'bg-rose-50 border-rose-300 text-rose-950'
                      : 'bg-slate-100 border-slate-300 text-slate-900'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isExpiredMissed ? 'bg-rose-600 text-white' : 'bg-slate-700 text-white'
                      }`}
                    >
                      <Lock className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-extrabold tracking-tight">
                          {isExpiredMissed
                            ? 'Input Jurnal KBM Terkunci — Lewat Jam Pembelajaran (TIDAK ADA DATA)'
                            : 'Jam Pembelajaran Telah Berakhir — Jurnal KBM Terkunci (Sudah Tersimpan)'}
                        </h3>
                        {isExpiredMissed && (
                          <span className="px-2 py-0.5 rounded bg-rose-700 text-white font-mono text-[10px] font-bold uppercase tracking-wider">
                            TIDAK ADA DATA
                          </span>
                        )}
                      </div>
                      <p className="text-xs leading-relaxed opacity-90">
                        {isExpiredMissed ? (
                          <>
                            Batas waktu sesi <strong>Kelas {currentSchedule.classId} ({currentSchedule.subjectName})</strong> pada{' '}
                            <strong className="font-mono">{selectedDate}</strong> ({currentSchedule.periodDisplay}, pukul{' '}
                            <strong className="font-mono">{currentWindowEval.startTime} - {currentWindowEval.endTime} WIB</strong>) telah terlewati. Status sesi tercatat{' '}
                            <strong className="underline">TIDAK ADA DATA</strong> dan terpantau langsung oleh <strong>Kepala Sekolah</strong>.
                          </>
                        ) : (
                          <>
                            Jurnal KBM untuk sesi <strong>Kelas {currentSchedule.classId} ({currentSchedule.subjectName})</strong> telah tersimpan sebelum batas pukul{' '}
                            <strong className="font-mono">{currentWindowEval.endTime} WIB</strong> dan kini dikunci otomatis.
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  {activeRole === 'admin_operator' && (
                    <button
                      type="button"
                      onClick={() => setAdminUnlockOverride(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg text-xs font-bold shrink-0 cursor-pointer shadow-2xs"
                    >
                      <Unlock className="w-3.5 h-3.5 text-amber-600" />
                      <span>Koreksi Darurat (Admin)</span>
                    </button>
                  )}
                </div>
              )}

              {currentSchedule && activeRole === 'admin_operator' && adminUnlockOverride && currentWindowEval?.isInputLocked && (
                <div className="rounded-xl p-3 bg-amber-50 border border-amber-300 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold">
                    <Unlock className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Mode Koreksi Darurat Admin aktif ({currentWindowEval.endTime} WIB).</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAdminUnlockOverride(false)}
                    className="px-2.5 py-1 bg-amber-200 hover:bg-amber-300 text-amber-950 rounded font-bold text-[11px] cursor-pointer"
                  >
                    Kunci Kembali
                  </button>
                </div>
              )}

              {currentSchedule && (
                <form onSubmit={handleSave} className="space-y-4">
                  {/* KPI Strip (Live status from Wali Kelas + Period-1 Alpa + Violations) */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-xl shadow-2xs">
                      <span className="text-[10px] font-semibold uppercase text-emerald-700">Hadir di Kelas</span>
                      <p className="text-2xl font-bold font-mono text-emerald-800 mt-0.5 tabular-nums">
                        {hadirCount} <span className="text-xs font-normal text-emerald-600">/ {totalCount}</span>
                      </p>
                    </div>
                    <div className="bg-blue-50 border border-blue-200 p-3 rounded-xl shadow-2xs">
                      <span className="text-[10px] font-semibold uppercase text-blue-700">Sakit (Walas)</span>
                      <p className="text-2xl font-bold font-mono text-blue-800 mt-0.5 tabular-nums">{sakitCount}</p>
                    </div>
                    <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl shadow-2xs">
                      <span className="text-[10px] font-semibold uppercase text-amber-700">Izin (Walas)</span>
                      <p className="text-2xl font-bold font-mono text-amber-800 mt-0.5 tabular-nums">{izinCount}</p>
                    </div>
                    <div className="bg-rose-50 border border-rose-200 p-3 rounded-xl shadow-2xs">
                      <span className="text-[10px] font-semibold uppercase text-rose-700">Tanpa Ket / Alpa</span>
                      <p className="text-2xl font-bold font-mono text-rose-800 mt-0.5 tabular-nums">{alpaCount}</p>
                    </div>
                    <div className="bg-purple-50 border border-purple-200 p-3 rounded-xl shadow-2xs col-span-2 sm:col-span-1">
                      <span className="text-[10px] font-semibold uppercase text-purple-700">Pelanggaran KBM</span>
                      <p className="text-2xl font-bold font-mono text-purple-800 mt-0.5 tabular-nums">{violationNotesCount}</p>
                    </div>
                  </div>

                  {/* Jurnal KBM Input Card */}
                  <div className={`bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3 ${isFormLocked ? 'opacity-75' : ''}`}>
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                      <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <BookOpen className="w-4 h-4 text-blue-600" />
                        <span>Input Jurnal Kegiatan Belajar Mengajar (KBM)</span>
                      </h3>
                      <span className="text-[11px] font-mono text-slate-500">
                        Kelas {currentSchedule.classId} · {currentSchedule.periodDisplay}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Materi / Topik Pembelajaran Hari Ini <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={topic}
                          disabled={isFormLocked}
                          onChange={(e) => setTopic(e.target.value)}
                          placeholder="Contoh: Bab 4 Persamaan Linier & Asesmen Formatif"
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Catatan Kejadian / Pelaksanaan KBM
                        </label>
                        <input
                          type="text"
                          value={notes}
                          disabled={isFormLocked}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Contoh: Pembelajaran berjalan kondusif, tugas praktik selesai"
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                      <span className="text-[11px] text-slate-500">
                        Simpan Jurnal KBM, pelanggaran siswa di kelas, serta status Tanpa Keterangan (Alpa) untuk {currentSchedule.periodDisplay}.
                      </span>

                      <button
                        type="submit"
                        disabled={isFormLocked}
                        className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold shadow-xs transition-colors ${
                          isFormLocked
                            ? 'bg-rose-100 text-rose-700 border border-rose-300 cursor-not-allowed'
                            : 'bg-blue-700 hover:bg-blue-800 text-white cursor-pointer'
                        }`}
                      >
                        {isFormLocked ? <Lock className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                        <span>
                          {isExpiredMissed
                            ? 'Terkunci · TIDAK ADA DATA (Lewat Jam)'
                            : isFormLocked
                            ? 'Terkunci · Jam Pelajaran Selesai'
                            : `Simpan Jurnal KBM Kelas ${currentSchedule.classId}`}
                        </span>
                      </button>
                    </div>
                  </div>

                  {saveSuccess && (
                    <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs space-y-1.5">
                      <div className="flex items-center gap-2 font-bold">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>
                          Jurnal KBM Kelas {currentSchedule.classId} ({currentSchedule.subjectName}) berhasil disimpan!
                        </span>
                      </div>
                      {savedAlpaCount > 0 && (
                        <div className="pl-6 text-rose-800 font-semibold">
                          • {savedAlpaCount} siswa tercatat <strong>Tanpa Keterangan (Alpa)</strong> pada {currentSchedule.periodDisplay} — otomatis terbawa ke seluruh jam pelajaran selanjutnya dan langsung terekap di data Wali Kelas {currentSchedule.classId}.
                        </div>
                      )}
                      {recordedViolationAlerts.length > 0 && (
                        <div className="pl-6 text-rose-900 font-medium">
                          • <strong>Laporan Pelanggaran KBM Tersinkron:</strong> {recordedViolationAlerts.join('; ')}. Otomatis masuk ke Wali Kelas, Guru BK, dan Kepala Sekolah.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Student Status & Classroom Violation Table */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                    <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800 flex items-center gap-2">
                        <span>Daftar Siswa Kelas {currentSchedule.classId}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-blue-100 text-blue-800">
                          {classStudents.length} Siswa
                        </span>
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Sakit/Izin terkunci dari Wali Kelas · Tandai Tanpa Ket. (Alpa) di jam mana saja jika siswa tidak hadir tanpa kabar · Catat pelanggaran KBM
                      </span>
                    </div>

                    {/* Mobile Vertical Layout */}
                    <div className="md:hidden divide-y divide-slate-200">
                      {classStudents.map((st, idx) => {
                        const resolved = classDailyResolution.byStudentId[st.id];
                        const status = effectiveRecords[st.id] || 'Hadir';
                        const isLockedWalas = Boolean(resolved?.isLockedByWalas);
                        const violationNote = studentViolationNotes[st.id] || '';
                        const hasViolation = violationNote.trim().length > 0;

                        return (
                          <div
                            key={st.id}
                            className={`p-3.5 space-y-2.5 text-xs ${
                              hasViolation
                                ? 'bg-rose-50/70 border-l-4 border-rose-500'
                                : status === 'Sakit'
                                ? 'bg-blue-50/30'
                                : status === 'Izin'
                                ? 'bg-amber-50/30'
                                : status === 'Alpa'
                                ? 'bg-rose-50/30'
                                : 'bg-white'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <span className="font-bold text-slate-900 block">
                                  {idx + 1}. {st.name}
                                </span>
                                <span className="text-[11px] font-mono text-slate-500">
                                  NIS: {st.nis} · {st.gender}
                                </span>
                                {resolved?.walasNote && (
                                  <span className="block text-[10px] text-blue-700 font-medium mt-0.5">
                                    Ket. Walas: "{resolved.walasNote}"
                                  </span>
                                )}
                              </div>

                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-bold border shrink-0 ${
                                  status === 'Hadir'
                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                    : status === 'Sakit'
                                    ? 'bg-blue-100 text-blue-800 border-blue-300'
                                    : status === 'Izin'
                                    ? 'bg-amber-100 text-amber-800 border-amber-300'
                                    : 'bg-rose-100 text-rose-800 border-rose-300'
                                }`}
                              >
                                {status === 'Alpa' ? 'Tanpa Ket.' : status}
                              </span>
                            </div>

                            {/* Status control: Available on ANY period for students NOT locked as Sakit/Izin by Wali Kelas */}
                            {!isLockedWalas ? (
                              <div className="space-y-1">
                                <div className="grid grid-cols-2 gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isFormLocked}
                                    onClick={() => handleToggleAlpa(st.id, false)}
                                    className={`py-1.5 px-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 ${
                                      status === 'Hadir'
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-slate-100 text-slate-700 border-slate-200'
                                    }`}
                                  >
                                    <UserCheck className="w-3.5 h-3.5" />
                                    <span>Hadir</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isFormLocked}
                                    onClick={() => handleToggleAlpa(st.id, true)}
                                    className={`py-1.5 px-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 ${
                                      status === 'Alpa'
                                        ? 'bg-rose-600 text-white border-rose-600'
                                        : 'bg-slate-100 text-slate-700 border-slate-200'
                                    }`}
                                  >
                                    <UserX className="w-3.5 h-3.5" />
                                    <span>Tanpa Ket. (Alpa)</span>
                                  </button>
                                </div>
                                {status === 'Alpa' && (
                                  <span className="block text-[10px] text-rose-700 font-semibold">
                                    {resolved?.period1AlpaMeta
                                      ? `Ditandai di Jam Ke-${resolved.period1AlpaMeta.period || 1} (${resolved.period1AlpaMeta.teacherName}) · Tersinkron ke Walas`
                                      : 'Otomatis terekap ke Walas & jam selanjutnya'}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-md inline-flex items-center gap-1">
                                <Lock className="w-3 h-3 shrink-0" />
                                <span>{resolved?.sourceLabel || 'Status Otomatis Wali Kelas'}</span>
                              </div>
                            )}

                            {/* Classroom Violation Description Input */}
                            <div className="space-y-1.5 pt-1">
                              <input
                                type="text"
                                disabled={isFormLocked}
                                value={violationNote}
                                onChange={(e) => handleStudentNoteChange(st.id, e.target.value)}
                                placeholder="Deskripsi pelanggaran di kelas (misal: Membolos di jam ini)..."
                                className={`w-full px-3 py-1.5 text-xs border rounded-lg focus:outline-none focus:ring-1 disabled:bg-slate-100 disabled:text-slate-500 ${
                                  hasViolation
                                    ? 'border-rose-400 bg-rose-50/80 text-rose-900 focus:ring-rose-500 font-medium'
                                    : 'border-slate-300 bg-slate-50/60 text-slate-900 focus:ring-blue-600'
                                }`}
                              />
                              {!isFormLocked && status === 'Hadir' && (
                                <div className="flex flex-wrap gap-1">
                                  {QUICK_VIOLATION_CHIPS.map((chip) => (
                                    <button
                                      key={chip.label}
                                      type="button"
                                      onClick={() => handleStudentNoteChange(st.id, chip.text)}
                                      className="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-semibold cursor-pointer"
                                    >
                                      + {chip.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                            <th className="py-2.5 px-3 w-10 text-center">No</th>
                            <th className="py-2.5 px-3 w-20">NIS</th>
                            <th className="py-2.5 px-3">Nama Siswa</th>
                            <th className="py-2.5 px-2 w-12 text-center">L/P</th>
                            <th className="py-2.5 px-4 text-center w-64">
                              Status Kehadiran (Walas / Input Alpa)
                            </th>
                            <th className="py-2.5 px-4 min-w-[320px]">
                              Deskripsi Pelanggaran Siswa di Kelas (Membolos / Tata Tertib KBM)
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {classStudents.map((st, idx) => {
                            const resolved = classDailyResolution.byStudentId[st.id];
                            const status = effectiveRecords[st.id] || 'Hadir';
                            const isLockedWalas = Boolean(resolved?.isLockedByWalas);
                            const violationNote = studentViolationNotes[st.id] || '';
                            const hasViolation = violationNote.trim().length > 0;

                            return (
                              <tr
                                key={st.id}
                                className={
                                  hasViolation
                                    ? 'bg-rose-50/50 hover:bg-rose-50/80'
                                    : status === 'Sakit'
                                    ? 'bg-blue-50/25'
                                    : status === 'Izin'
                                    ? 'bg-amber-50/25'
                                    : status === 'Alpa'
                                    ? 'bg-rose-50/25'
                                    : 'hover:bg-slate-50/80'
                                }
                              >
                                <td className="py-2 px-3 text-center font-mono text-slate-400">{idx + 1}</td>
                                <td className="py-2 px-3 font-mono font-medium text-slate-700">{st.nis}</td>
                                <td className="py-2 px-3">
                                  <span className="font-semibold text-slate-900 block">{st.name}</span>
                                  {resolved?.walasNote && (
                                    <span className="text-[10px] text-blue-700 font-medium">
                                      Ket. Walas: "{resolved.walasNote}"
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-2 text-center text-slate-500 font-mono">{st.gender}</td>
                                <td className="py-2 px-4 text-center">
                                  {!isLockedWalas ? (
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-center gap-1.5">
                                        <button
                                          type="button"
                                          disabled={isFormLocked}
                                          onClick={() => handleToggleAlpa(st.id, false)}
                                          className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer ${
                                            status === 'Hadir'
                                              ? 'bg-emerald-600 text-white font-bold shadow-2xs'
                                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                          }`}
                                        >
                                          Hadir
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isFormLocked}
                                          onClick={() => handleToggleAlpa(st.id, true)}
                                          className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer ${
                                            status === 'Alpa'
                                              ? 'bg-rose-600 text-white font-bold shadow-2xs'
                                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                          }`}
                                        >
                                          Tanpa Ket. (Alpa)
                                        </button>
                                      </div>
                                      {status === 'Alpa' && (
                                        <span className="block text-[10px] text-rose-700 font-semibold">
                                          {resolved?.period1AlpaMeta
                                            ? `Ditandai Jam Ke-${resolved.period1AlpaMeta.period || 1} (${resolved.period1AlpaMeta.teacherName})`
                                            : 'Otomatis terekap ke Walas & jam selanjutnya'}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="space-y-0.5">
                                      <span
                                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded border text-[11px] font-bold ${
                                          status === 'Sakit'
                                            ? 'bg-blue-100 text-blue-800 border-blue-300'
                                            : 'bg-amber-100 text-amber-800 border-amber-300'
                                        }`}
                                      >
                                        <Lock className="w-3 h-3 shrink-0 opacity-75" />
                                        <span>{status}</span>
                                      </span>
                                      <span className="block text-[10px] text-slate-500">
                                        {resolved?.sourceLabel || 'Input Wali Kelas'}
                                      </span>
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-4">
                                  <div className="space-y-1">
                                    <input
                                      type="text"
                                      disabled={isFormLocked}
                                      value={violationNote}
                                      onChange={(e) => handleStudentNoteChange(st.id, e.target.value)}
                                      placeholder={
                                        isExpiredMissed
                                          ? 'Terkunci — sesi lewat jam pelajaran (TIDAK ADA DATA)'
                                          : 'Tulis pelanggaran di kelas (misal: Membolos jam pelajaran, keluar tanpa izin)...'
                                      }
                                      className={`w-full px-2.5 py-1 text-xs border rounded-lg focus:outline-none focus:ring-1 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed ${
                                        hasViolation
                                          ? 'border-rose-400 bg-rose-50/70 text-rose-900 focus:ring-rose-500 font-medium'
                                          : 'border-slate-300 bg-white text-slate-900 focus:ring-blue-600'
                                      }`}
                                    />
                                    {!isFormLocked && status === 'Hadir' && !hasViolation && (
                                      <div className="flex flex-wrap gap-1">
                                        {QUICK_VIOLATION_CHIPS.map((chip) => (
                                          <button
                                            key={chip.label}
                                            type="button"
                                            onClick={() => handleStudentNoteChange(st.id, chip.text)}
                                            className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-800 border border-slate-200 hover:border-rose-200 text-[10px] font-medium cursor-pointer transition-colors"
                                          >
                                            + {chip.label}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                    {hasViolation && (
                                      <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-rose-700 bg-rose-100/90 border border-rose-300 px-2 py-0.5 rounded">
                                        <span className="flex items-center gap-1">
                                          <AlertTriangle className="w-3 h-3 shrink-0" />
                                          <span>Tercatat sbg Pelanggaran KBM (tersinkron ke Walas, BK &amp; Kepsek saat disimpan)</span>
                                        </span>
                                        {!isFormLocked && (
                                          <button
                                            type="button"
                                            onClick={() => handleStudentNoteChange(st.id, '')}
                                            className="underline text-rose-900 cursor-pointer shrink-0"
                                          >
                                            Hapus
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </form>
              )}
            </>
          )}
        </>
      ) : (
        /* ==================== RECAP TAB (JURNAL KBM GURU MAPEL) ==================== */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold text-slate-800">
                {isTeacher
                  ? `Riwayat Jurnal KBM Anda (${filteredSessions.length} Sesi Terdata)`
                  : `Riwayat Jurnal KBM Seluruh Guru (${filteredSessions.length} Sesi Terdata)`}
              </span>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Menampilkan rekaman jurnal pembelajaran &amp; status kehadiran per sesi KBM.
              </p>
            </div>

            {activeRole === 'admin_operator' ? (
              <button
                onClick={handleExportRecap}
                disabled={filteredSessions.length === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-lg text-xs font-semibold transition-colors shadow-2xs cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                <span>Ekspor Rekap Excel</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-semibold">
                <span>Terintegrasi ke Admin · Cetak Khusus Menu Admin</span>
              </div>
            )}
          </div>

          {todayMissedSessions.length > 0 && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 space-y-2 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-rose-900 font-bold text-xs">
                  <Lock className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>
                    Sesi Lewat Jam Pelajaran Hari Ini — Tercatat TIDAK ADA DATA ({todayMissedSessions.length} Sesi)
                  </span>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-rose-700 text-white">
                  TERPANTAU KEPSEK
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {todayMissedSessions.map(({ schedule, evaluation }) => (
                  <div
                    key={schedule.id}
                    className="p-2.5 rounded-lg bg-white border border-rose-200 text-xs flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">
                        Kelas {schedule.classId} · {schedule.subjectName}
                      </p>
                      <p className="text-[11px] text-slate-600 font-mono truncate">
                        {schedule.periodDisplay} ({evaluation.startTime}-{evaluation.endTime} WIB)
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 font-mono text-[10px] font-extrabold shrink-0">
                      TIDAK ADA DATA
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            {filteredSessions.length === 0 ? (
              <div className="p-8 text-center">
                <BookOpen className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-700">Belum Ada Riwayat Jurnal KBM Tersimpan</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Setelah Anda menyimpan Jurnal KBM pada Form Jurnal KBM, datanya akan tampil di sini.
                </p>
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-200">
                  {filteredSessions.map((ses) => {
                    const recs = Object.values(ses.records);
                    const h = recs.filter((s) => s === 'Hadir').length;
                    const s = recs.filter((st) => st === 'Sakit').length;
                    const i = recs.filter((st) => st === 'Izin').length;
                    const a = recs.filter((st) => st === 'Alpa').length;
                    const rate = recs.length > 0 ? Math.round((h / recs.length) * 100) : 0;

                    return (
                      <div key={ses.id} className="p-3.5 space-y-2 bg-white">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-sm text-blue-900 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                            Kelas {ses.classId} · Jam {ses.period}
                          </span>
                          <span className="text-xs font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            {rate}% Hadir
                          </span>
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900">{ses.subjectName}</p>
                          <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                            Tanggal: {ses.date} · Pengampu: {ses.teacherName}
                          </p>
                          {ses.topic && (
                            <p className="text-[11px] text-slate-600 mt-1 italic bg-slate-50 p-1.5 rounded">
                              Materi: {ses.topic}
                            </p>
                          )}
                        </div>
                        <div className="grid grid-cols-4 gap-1.5 text-center font-mono text-xs pt-1.5 border-t border-slate-100">
                          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded py-1">
                            <span className="text-[10px] text-emerald-600 block">H</span>
                            <strong>{h}</strong>
                          </div>
                          <div className="bg-blue-50 border border-blue-200 text-blue-800 rounded py-1">
                            <span className="text-[10px] text-blue-600 block">S</span>
                            <strong>{s}</strong>
                          </div>
                          <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded py-1">
                            <span className="text-[10px] text-amber-600 block">I</span>
                            <strong>{i}</strong>
                          </div>
                          <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded py-1">
                            <span className="text-[10px] text-rose-600 block">A</span>
                            <strong>{a}</strong>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                        <th className="py-2.5 px-3">Tanggal</th>
                        <th className="py-2.5 px-3">Kelas</th>
                        <th className="py-2.5 px-4">Mata Pelajaran</th>
                        <th className="py-2.5 px-4">Guru Pengampu</th>
                        <th className="py-2.5 px-4">Materi / Topik KBM</th>
                        <th className="py-2.5 px-3 text-center">H</th>
                        <th className="py-2.5 px-3 text-center">S</th>
                        <th className="py-2.5 px-3 text-center">I</th>
                        <th className="py-2.5 px-3 text-center">A</th>
                        <th className="py-2.5 px-4 text-right">Hadir (%)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSessions.map((ses) => {
                        const recs = Object.values(ses.records);
                        const h = recs.filter((s) => s === 'Hadir').length;
                        const s = recs.filter((st) => st === 'Sakit').length;
                        const i = recs.filter((st) => st === 'Izin').length;
                        const a = recs.filter((st) => st === 'Alpa').length;
                        const rate = recs.length > 0 ? Math.round((h / recs.length) * 100) : 0;

                        return (
                          <tr key={ses.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-mono text-slate-600">{ses.date}</td>
                            <td className="py-2 px-3 font-bold text-blue-700">{ses.classId}</td>
                            <td className="py-2 px-4 font-semibold text-slate-900">
                              {ses.subjectName} <span className="text-[10px] font-mono text-slate-400">(Jam {ses.period})</span>
                            </td>
                            <td className="py-2 px-4 text-slate-700">{ses.teacherName}</td>
                            <td className="py-2 px-4 text-slate-600 max-w-xs truncate">{ses.topic}</td>
                            <td className="py-2 px-3 text-center font-mono text-emerald-700 font-semibold">{h}</td>
                            <td className="py-2 px-3 text-center font-mono text-blue-700">{s}</td>
                            <td className="py-2 px-3 text-center font-mono text-amber-700">{i}</td>
                            <td className="py-2 px-3 text-center font-mono text-rose-700 font-bold">{a}</td>
                            <td className="py-2 px-4 text-right font-mono font-bold text-slate-900 tabular-nums">
                              {rate}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
