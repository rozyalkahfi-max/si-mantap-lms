import React, { useMemo, useState } from 'react';
import {
  Printer,
  FileSpreadsheet,
  FileDown,
  Search,
  BookOpen,
  UserCheck,
  ShieldAlert,
  Layers,
  CheckCircle2,
  Lock,
  Filter,
  Users,
  ClipboardCheck,
  Award,
  HeartHandshake,
  AlertTriangle,
  CalendarDays,
  Building2,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { Student, ViolationRecord } from '../../types';
import { exportOfficialStyledExcel, OfficialExcelColumn } from '../../utils/officialExcelExport';
import { isTeacherBK } from '../../utils/storage';
import {
  JournalPeriodMode,
  getTodayISODate,
  getCurrentMonthISO,
  matchesJournalPeriod,
  getPeriodDisplayLabel,
  getPeriodFileSuffix,
  summarizeAttendanceSession,
  exportTeacherJournalsPdf,
  exportTeacherJournalsExcel,
  exportPicketJournalsPdf,
  exportPicketJournalsExcelFile,
} from '../../utils/journalExportPdf';
import {
  AccumulatedStudentGuidance,
  GuidanceEntryRow,
  buildGuidanceNarrative,
  downloadGuidanceReportPdf,
} from '../../utils/guidanceReportPdf';
import {
  exportAdminTeacherGradesPdf,
  exportAdminClassLegerPdf,
  exportAdminClassAttendancePdf,
  exportAdminAttitudeReportPdf,
  exportAdminViolationsPdf,
  exportAdminCounselingPdf,
  exportAdminSchoolSummaryPdf,
} from '../../utils/adminIntegratedPdf';
import {
  computeDeduplicatedStudentAttendance,
  isKbmJournalSession,
} from '../../utils/attendancePolicyHelper';

type MainTab = 'guru_mapel' | 'wali_kelas' | 'guru_bk' | 'rekap_sekolah';
type MapelSubTab = 'kbm' | 'nilai' | 'piket';
type WalasSubTab = 'leger' | 'kehadiran' | 'sikap' | 'binaan_walas';
type BkSubTab = 'binaan_bk' | 'konseling' | 'pelanggaran';

export const AdminPrintCenterView: React.FC = () => {
  const { currentUser, activeRole } = useAuth();
  const {
    students,
    teachers,
    classes,
    subjects,
    attendanceSessions,
    grades,
    dailyScores,
    attitudes,
    violations,
    counselingRecords,
    picketJournals,
    priorityBkStudents,
    settings,
    getStudentPoints,
    getBKAssignedClasses,
  } = useSchool();

  // Primary & Sub Navigation
  const [mainTab, setMainTab] = useState<MainTab>('guru_mapel');
  const [mapelSubTab, setMapelSubTab] = useState<MapelSubTab>('kbm');
  const [walasSubTab, setWalasSubTab] = useState<WalasSubTab>('leger');
  const [bkSubTab, setBkSubTab] = useState<BkSubTab>('binaan_bk');

  // Shared & Scoped Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('ALL');
  const [selectedClassId, setSelectedClassId] = useState<string>('ALL');
  const [selectedWalasClassId, setSelectedWalasClassId] = useState<string>(() => classes[0]?.classId || '7A');
  const [selectedSubjectCode, setSelectedSubjectCode] = useState<string>('ALL');
  const [selectedPicketCategory, setSelectedPicketCategory] = useState<string>('ALL');
  const [selectedBkCounselorId, setSelectedBkCounselorId] = useState<string>('ALL');
  const [selectedBkStatus, setSelectedBkStatus] = useState<string>('ALL');
  const [selectedViolationCategory, setSelectedViolationCategory] = useState<string>('ALL');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('ALL');
  const [onlyPriorityBk, setOnlyPriorityBk] = useState<boolean>(false);
  const [selectedGradeFilter, setSelectedGradeFilter] = useState<'ALL' | '7' | '8' | '9'>('ALL');

  // Period filter (for KBM, Piket, Kehadiran)
  const [periodMode, setPeriodMode] = useState<JournalPeriodMode>('semua');
  const [selectedDay, setSelectedDay] = useState<string>(getTodayISODate());
  const [selectedWeekAnchor, setSelectedWeekAnchor] = useState<string>(getTodayISODate());
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthISO());

  // Feedback toast
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  // Defense-in-depth strict role guard: ONLY Admin Operator can access this center
  const isAdmin = activeRole === 'admin_operator';

  const activeStudents = useMemo(
    () => students.filter((s) => s.status === 'Aktif'),
    [students]
  );

  const sortedClasses = useMemo(
    () => [...classes].sort((a, b) => a.classId.localeCompare(b.classId, 'id', { numeric: true })),
    [classes]
  );

  const bkTeachers = useMemo(
    () => teachers.filter((t) => isTeacherBK(t)),
    [teachers]
  );

  const effectiveWalasClassId = useMemo(() => {
    if (sortedClasses.some((c) => c.classId === selectedWalasClassId)) {
      return selectedWalasClassId;
    }
    return sortedClasses[0]?.classId || '7A';
  }, [sortedClasses, selectedWalasClassId]);

  const currentWalasClass = useMemo(
    () => sortedClasses.find((c) => c.classId === effectiveWalasClassId) || null,
    [sortedClasses, effectiveWalasClassId]
  );

  const currentWalasTeacher = useMemo(() => {
    if (!currentWalasClass) return null;
    return (
      teachers.find(
        (t) =>
          t.classId === currentWalasClass.classId ||
          (currentWalasClass.homeroomTeacherId &&
            (t.teacherCode === currentWalasClass.homeroomTeacherId ||
              t.username === currentWalasClass.homeroomTeacherId ||
              t.id === currentWalasClass.homeroomTeacherId)) ||
          (currentWalasClass.homeroomTeacherName &&
            t.name.toLowerCase() === currentWalasClass.homeroomTeacherName.toLowerCase())
      ) || null
    );
  }, [currentWalasClass, teachers]);

  const periodLabel = useMemo(
    () => getPeriodDisplayLabel(periodMode, selectedDay, selectedWeekAnchor, selectedMonth),
    [periodMode, selectedDay, selectedWeekAnchor, selectedMonth]
  );

  const periodSuffix = useMemo(
    () => getPeriodFileSuffix(periodMode, selectedDay, selectedWeekAnchor, selectedMonth),
    [periodMode, selectedDay, selectedWeekAnchor, selectedMonth]
  );

  // =========================================================================
  // 1. GURU MAPEL DATA (KBM, NILAI, PIKET)
  // =========================================================================
  const selectedTeacherObj = useMemo(
    () => teachers.find((t) => t.id === selectedTeacherId || t.teacherCode === selectedTeacherId) || null,
    [teachers, selectedTeacherId]
  );

  const filteredKbmSessions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...attendanceSessions]
      .filter((ses) => {
        if (!isKbmJournalSession(ses)) return false;
        if (selectedTeacherObj) {
          const matchCode =
            ses.teacherCode &&
            selectedTeacherObj.teacherCode &&
            ses.teacherCode.toLowerCase() === selectedTeacherObj.teacherCode.toLowerCase();
          const matchName =
            ses.teacherName &&
            ses.teacherName.toLowerCase() === selectedTeacherObj.name.toLowerCase();
          if (!matchCode && !matchName) return false;
        }
        if (selectedClassId !== 'ALL' && ses.classId !== selectedClassId) return false;
        if (!matchesJournalPeriod(ses.date, periodMode, selectedDay, selectedWeekAnchor, selectedMonth)) {
          return false;
        }
        if (q) {
          const hay = `${ses.teacherName} ${ses.teacherCode} ${ses.classId} ${ses.subjectName} ${ses.topic} ${ses.notes || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.date + String(b.period)).localeCompare(a.date + String(a.period)));
  }, [attendanceSessions, selectedTeacherObj, selectedClassId, periodMode, selectedDay, selectedWeekAnchor, selectedMonth, searchTerm]);

  const filteredMapelGrades = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...grades]
      .filter((g) => {
        if (selectedTeacherObj) {
          if (
            g.teacherCode &&
            selectedTeacherObj.teacherCode &&
            g.teacherCode.toLowerCase() !== selectedTeacherObj.teacherCode.toLowerCase()
          ) {
            return false;
          }
        }
        if (selectedClassId !== 'ALL' && g.classId !== selectedClassId) return false;
        if (selectedSubjectCode !== 'ALL' && g.subjectCode !== selectedSubjectCode) return false;
        if (q) {
          const hay = `${g.studentName} ${g.classId} ${g.subjectName} ${g.subjectCode} ${g.teacherCode}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.classId.localeCompare(b.classId) || a.studentName.localeCompare(b.studentName));
  }, [grades, selectedTeacherObj, selectedClassId, selectedSubjectCode, searchTerm]);

  const filteredPicketJournals = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...picketJournals]
      .filter((p) => {
        if (selectedTeacherObj) {
          const matchCode =
            p.teacherCode &&
            selectedTeacherObj.teacherCode &&
            p.teacherCode.toLowerCase() === selectedTeacherObj.teacherCode.toLowerCase();
          const matchName =
            p.teacherName &&
            p.teacherName.toLowerCase() === selectedTeacherObj.name.toLowerCase();
          if (!matchCode && !matchName) return false;
        }
        if (selectedPicketCategory !== 'ALL' && p.category !== selectedPicketCategory) return false;
        if (!matchesJournalPeriod(p.date, periodMode, selectedDay, selectedWeekAnchor, selectedMonth)) {
          return false;
        }
        if (q) {
          const hay = `${p.teacherName} ${p.studentName || ''} ${p.classId || ''} ${p.description} ${p.violationType || ''} ${p.leaveReason || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.date + b.incidentTime).localeCompare(a.date + a.incidentTime));
  }, [picketJournals, selectedTeacherObj, selectedPicketCategory, periodMode, selectedDay, selectedWeekAnchor, selectedMonth, searchTerm]);

  // =========================================================================
  // 2. WALI KELAS DATA (LEGER, KEHADIRAN, SIKAP, BINAAN WALAS)
  // =========================================================================
  const walasClassStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeStudents
      .filter((s) => s.classId === effectiveWalasClassId)
      .filter((s) => !q || s.name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [activeStudents, effectiveWalasClassId, searchTerm]);

  const legerDisplaySubjects = useMemo(() => {
    const gradedCodes = new Set(
      grades.filter((g) => g.classId === effectiveWalasClassId).map((g) => g.subjectCode)
    );
    if (gradedCodes.size > 0) {
      return subjects.filter((s) => gradedCodes.has(s.code));
    }
    return subjects.slice(0, 8);
  }, [grades, subjects, effectiveWalasClassId]);

  const legerRows = useMemo(() => {
    const allClassStudents = activeStudents
      .filter((s) => s.classId === effectiveWalasClassId)
      .sort((a, b) => a.name.localeCompare(b.name));

    const computed = allClassStudents.map((st) => {
      const stGrades = grades.filter((g) => g.studentId === st.id);
      const scoreByCode: Record<string, number> = {};
      stGrades.forEach((g) => {
        scoreByCode[g.subjectCode] = g.finalScore;
      });
      const vals = Object.values(scoreByCode);
      const total = vals.reduce((acc, v) => acc + v, 0);
      const avg = vals.length > 0 ? Number((total / vals.length).toFixed(1)) : null;
      return { student: st, scoreByCode, total, avg, subjectCount: vals.length };
    });

    const ranked = [...computed].sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1));
    const rankMap = new Map<string, number>();
    ranked.forEach((item, idx) => {
      if (item.avg !== null) rankMap.set(item.student.id, idx + 1);
    });

    const q = searchTerm.trim().toLowerCase();
    return computed
      .map((item) => ({ ...item, rank: rankMap.get(item.student.id) ?? null }))
      .filter((item) => !q || item.student.name.toLowerCase().includes(q) || item.student.nis.toLowerCase().includes(q));
  }, [activeStudents, grades, effectiveWalasClassId, searchTerm]);

  const walasAttendanceSessions = useMemo(() => {
    return attendanceSessions.filter(
      (ses) =>
        ses.classId === effectiveWalasClassId &&
        matchesJournalPeriod(ses.date, periodMode, selectedDay, selectedWeekAnchor, selectedMonth)
    );
  }, [attendanceSessions, effectiveWalasClassId, periodMode, selectedDay, selectedWeekAnchor, selectedMonth]);

  const walasAttendanceRows = useMemo(() => {
    return walasClassStudents.map((st) => {
      const agg = computeDeduplicatedStudentAttendance(st.id, walasAttendanceSessions);
      const total = agg.totalDays;
      const pct = total > 0 ? Math.round((agg.hadir / total) * 100) : null;
      return {
        student: st,
        hadir: agg.hadir,
        sakit: agg.sakit,
        izin: agg.izin,
        alpa: agg.alpa,
        total,
        pct,
      };
    });
  }, [walasClassStudents, walasAttendanceSessions]);

  const filteredAttitudes = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...attitudes]
      .filter((a) => {
        if (selectedClassId !== 'ALL' && a.classId !== selectedClassId) return false;
        if (q) {
          const hay = `${a.studentName} ${a.classId} ${a.evaluatorName} ${a.notes}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [attitudes, selectedClassId, searchTerm]);

  // =========================================================================
  // HELPER: BUILD ACCUMULATED GUIDANCE DATA (FOR BINAAN WALAS & BINAAN BK)
  // =========================================================================
  const buildGuidanceBundle = (options: {
    allowedClassIds: string[] | null;
    classFilter: string;
    studentFilter: string;
    onlyPriority: boolean;
    query: string;
  }) => {
    const q = options.query.trim().toLowerCase();
    const studentMap = new Map<string, Student>();
    students.forEach((s) => studentMap.set(s.id, s));

    // Group violations by student
    const vioByStudent = new Map<string, ViolationRecord[]>();
    violations.forEach((v) => {
      if (options.allowedClassIds && !options.allowedClassIds.includes(v.classId)) return;
      if (options.classFilter !== 'ALL' && v.classId !== options.classFilter) return;
      if (options.studentFilter !== 'ALL' && v.studentId !== options.studentFilter) return;
      const list = vioByStudent.get(v.studentId) || [];
      list.push(v);
      vioByStudent.set(v.studentId, list);
    });

    const summaries: AccumulatedStudentGuidance[] = [];
    const chronologicalEntries: GuidanceEntryRow[] = [];
    const includedStudentIds = new Set<string>();

    vioByStudent.forEach((stViolations, stId) => {
      const studentObj: Student = studentMap.get(stId) || {
        id: stId,
        nis: '-',
        nisn: '-',
        name: stViolations[0]?.studentName || 'Siswa',
        classId: stViolations[0]?.classId || '-',
        gender: 'L',
        status: 'Aktif',
      };

      const totalPoints = stViolations.reduce((acc, v) => acc + (v.points || 0), 0);
      if (options.onlyPriority && totalPoints <= 30) return;

      if (q) {
        const hay = `${studentObj.name} ${studentObj.nis} ${studentObj.classId} ${stViolations.map((v) => v.violationType).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return;
      }

      includedStudentIds.add(stId);

      const stCounselings = counselingRecords
        .filter((c) => c.studentId === stId)
        .sort((a, b) => b.date.localeCompare(a.date));

      const classObj = classes.find((c) => c.classId === studentObj.classId);
      const homeroomName = classObj?.homeroomTeacherName || '-';

      let walasGuidedCount = 0;
      const bkGuidedCount = stCounselings.length;

      const sortedVioAsc = [...stViolations].sort((a, b) => a.date.localeCompare(b.date));
      let runningPoints = 0;

      sortedVioAsc.forEach((v) => {
        runningPoints += v.points || 0;
        const hasWalasFollowUp = Boolean(
          v.followUp && v.followUp.trim().length > 0 && v.followUp.trim().toLowerCase() !== 'belum ditindaklanjuti'
        );
        if (hasWalasFollowUp) walasGuidedCount++;

        const hasBk = bkGuidedCount > 0;
        let guidanceBy: GuidanceEntryRow['guidanceBy'] = 'Belum Dibina';
        let officerName = '';
        let guidanceDetail = '';

        if (hasWalasFollowUp && hasBk) {
          guidanceBy = 'Wali Kelas & Guru BK';
          officerName = `${homeroomName} / ${stCounselings[0]?.counselorName || 'Guru BK'}`;
          guidanceDetail = `Walas: ${v.followUp} | BK: ${stCounselings[0]?.counselingResult || stCounselings[0]?.counselingMethod}`;
        } else if (hasWalasFollowUp) {
          guidanceBy = 'Wali Kelas';
          officerName = homeroomName;
          guidanceDetail = v.followUp || '';
        } else if (hasBk) {
          guidanceBy = 'Guru BK';
          officerName = stCounselings[0]?.counselorName || 'Guru BK';
          guidanceDetail = stCounselings[0]?.counselingResult || stCounselings[0]?.counselingMethod || '';
        }

        chronologicalEntries.push({
          id: v.id,
          date: v.date,
          student: studentObj,
          violation: v,
          cumulativePoints: runningPoints,
          guidanceBy,
          guidanceOfficerName: officerName,
          guidanceDetail,
          narrativeText: buildGuidanceNarrative({
            date: v.date,
            studentName: studentObj.name,
            classId: studentObj.classId,
            violationType: v.violationType || v.violationName || 'Pelanggaran Tata Tertib',
            category: v.category,
            points: v.points || 0,
            guidanceBy,
            guidanceOfficerName: officerName,
            guidanceDetail,
          }),
          isGuided: guidanceBy !== 'Belum Dibina',
        });
      });

      const guidanceByLabel: AccumulatedStudentGuidance['guidanceByLabel'] =
        walasGuidedCount > 0 && bkGuidedCount > 0
          ? 'Wali Kelas & Guru BK'
          : walasGuidedCount > 0
          ? 'Wali Kelas'
          : bkGuidedCount > 0
          ? 'Guru BK'
          : 'Belum Dibina';

      const statusLabel =
        stCounselings[0]?.status ||
        (totalPoints > 30
          ? 'Prioritas BK (>30 Poin)'
          : walasGuidedCount > 0
          ? 'Sudah Dibina Walas'
          : 'Menunggu Pembinaan');

      summaries.push({
        student: studentObj,
        violations: sortedVioAsc,
        counselings: stCounselings,
        totalViolations: sortedVioAsc.length,
        totalPoints,
        walasGuidedCount,
        bkGuidedCount,
        guidanceByLabel,
        statusLabel,
        homeroomTeacherName: homeroomName,
      });
    });

    summaries.sort((a, b) => b.totalPoints - a.totalPoints || a.student.name.localeCompare(b.student.name));
    chronologicalEntries.sort((a, b) => b.date.localeCompare(a.date));

    const scopedCounselings = counselingRecords
      .filter((c) => includedStudentIds.has(c.studentId))
      .sort((a, b) => b.date.localeCompare(a.date));

    return { summaries, chronologicalEntries, counselingSessions: scopedCounselings };
  };

  const walasGuidanceBundle = useMemo(
    () =>
      buildGuidanceBundle({
        allowedClassIds: null,
        classFilter: selectedClassId,
        studentFilter: selectedStudentId,
        onlyPriority: false,
        query: searchTerm,
      }),
    [students, violations, counselingRecords, classes, selectedClassId, selectedStudentId, searchTerm]
  );

  // =========================================================================
  // 3. GURU BK DATA (BINAAN BK, KONSELING, PELANGGARAN)
  // =========================================================================
  const selectedBkCounselorObj = useMemo(
    () => bkTeachers.find((t) => t.id === selectedBkCounselorId || t.teacherCode === selectedBkCounselorId) || null,
    [bkTeachers, selectedBkCounselorId]
  );

  const selectedBkAssignedClasses = useMemo(() => {
    if (!selectedBkCounselorObj) return null;
    const assigned = getBKAssignedClasses(selectedBkCounselorObj.teacherCode || selectedBkCounselorObj.username);
    return assigned.length > 0 ? assigned : null;
  }, [selectedBkCounselorObj, getBKAssignedClasses]);

  const bkGuidanceBundle = useMemo(
    () =>
      buildGuidanceBundle({
        allowedClassIds: selectedBkAssignedClasses,
        classFilter: selectedClassId,
        studentFilter: selectedStudentId,
        onlyPriority: onlyPriorityBk,
        query: searchTerm,
      }),
    [students, violations, counselingRecords, classes, selectedBkAssignedClasses, selectedClassId, selectedStudentId, onlyPriorityBk, searchTerm]
  );

  const filteredCounselingRecords = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...counselingRecords]
      .filter((c) => {
        if (selectedBkCounselorObj) {
          const matchId =
            c.counselorId &&
            (c.counselorId === selectedBkCounselorObj.teacherCode ||
              c.counselorId === selectedBkCounselorObj.id ||
              c.counselorId === selectedBkCounselorObj.username);
          const matchName = c.counselorName.toLowerCase() === selectedBkCounselorObj.name.toLowerCase();
          if (!matchId && !matchName) return false;
        }
        if (selectedClassId !== 'ALL' && c.classId !== selectedClassId) return false;
        if (selectedBkStatus !== 'ALL' && c.status !== selectedBkStatus) return false;
        if (q) {
          const hay = `${c.studentName} ${c.classId} ${c.counselorName} ${c.identifiedProblem} ${c.counselingResult}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [counselingRecords, selectedBkCounselorObj, selectedClassId, selectedBkStatus, searchTerm]);

  const filteredViolations = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...violations]
      .filter((v) => {
        if (selectedBkAssignedClasses && !selectedBkAssignedClasses.includes(v.classId)) return false;
        if (selectedClassId !== 'ALL' && v.classId !== selectedClassId) return false;
        if (selectedViolationCategory !== 'ALL' && v.category !== selectedViolationCategory) return false;
        if (onlyPriorityBk && getStudentPoints(v.studentId) <= 30) return false;
        if (q) {
          const hay = `${v.studentName} ${v.classId} ${v.violationType} ${v.category} ${v.reporterName} ${v.followUp || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [violations, selectedBkAssignedClasses, selectedClassId, selectedViolationCategory, onlyPriorityBk, getStudentPoints, searchTerm]);

  // =========================================================================
  // 4. REKAP INTEGRASI SEKOLAH (SEMUA ROLE PER ROMBEL)
  // =========================================================================
  const schoolSummaryMatrix = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return sortedClasses
      .filter((c) => selectedGradeFilter === 'ALL' || c.gradeLevel === selectedGradeFilter)
      .filter((c) => !q || c.classId.toLowerCase().includes(q) || (c.homeroomTeacherName || '').toLowerCase().includes(q))
      .map((c) => {
        const stCount = activeStudents.filter((s) => s.classId === c.classId).length;
        const kbmCount = attendanceSessions.filter((s) => s.classId === c.classId).length;
        const gradeCount = grades.filter((g) => g.classId === c.classId).length;
        const attitudeCount = attitudes.filter((a) => a.classId === c.classId).length;
        const violationCount = violations.filter((v) => v.classId === c.classId).length;
        const priorityCount = priorityBkStudents.filter((p) => p.student.classId === c.classId).length;
        const counselingCount = counselingRecords.filter((r) => r.classId === c.classId).length;
        const picketCount = picketJournals.filter((p) => p.classId === c.classId).length;

        return {
          classId: c.classId,
          gradeLevel: c.gradeLevel,
          homeroomTeacher: c.homeroomTeacherName || '-',
          studentCount: stCount,
          kbmSessions: kbmCount,
          gradedEntries: gradeCount,
          attitudeCount,
          violationCount,
          priorityBkCount: priorityCount,
          counselingCount,
          picketReportCount: picketCount,
        };
      });
  }, [
    sortedClasses,
    selectedGradeFilter,
    searchTerm,
    activeStudents,
    attendanceSessions,
    grades,
    attitudes,
    violations,
    priorityBkStudents,
    counselingRecords,
    picketJournals,
  ]);

  const schoolTotals = useMemo(
    () => ({
      students: activeStudents.length,
      kbmSessions: attendanceSessions.length,
      grades: grades.length,
      attitudes: attitudes.length,
      violations: violations.length,
      priorityBk: priorityBkStudents.length,
      counselings: counselingRecords.length,
      picketJournals: picketJournals.length,
    }),
    [activeStudents, attendanceSessions, grades, attitudes, violations, priorityBkStudents, counselingRecords, picketJournals]
  );

  // =========================================================================
  // PRINT / EXPORT HANDLERS
  // =========================================================================
  const handlePrintSchoolSummaryPdf = () => {
    exportAdminSchoolSummaryPdf({
      rows: schoolSummaryMatrix,
      totals: schoolTotals,
      settings,
      adminName: currentUser?.name || 'Administrator Sekolah',
      filename: `Rekap_Terpadu_Serahan_Sekolah_${getTodayISODate()}.pdf`,
    });
    showToast('PDF Rekap Terpadu Seluruh Serahan (Guru Mapel, Walas & BK) berhasil diunduh.');
  };

  const handlePrintSchoolSummaryExcel = async () => {
    const rows = schoolSummaryMatrix.map((r, idx) => ({
      no: idx + 1,
      kelas: r.classId,
      waliKelas: r.homeroomTeacher,
      siswa: r.studentCount,
      kbm: r.kbmSessions,
      nilai: r.gradedEntries,
      sikap: r.attitudeCount,
      pelanggaran: r.violationCount,
      prioritasBk: r.priorityBkCount,
      konseling: r.counselingCount,
      piket: r.picketReportCount,
    }));
    await exportOfficialStyledExcel({
      settings,
      sheetName: 'Rekap Terpadu',
      filename: `Rekap_Terpadu_Serahan_Sekolah_${getTodayISODate()}.xlsx`,
      documentTitle: 'LAPORAN REKAPITULASI TERPADU SERAHAN DATA GURU MAPEL, WALI KELAS & GURU BK',
      metaRows: [
        { label: 'Cakupan Laporan', value: `Seluruh Rombongan Belajar (${schoolSummaryMatrix.length} Kelas)` },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
        { label: 'Administrator', value: currentUser?.name || 'Admin Operator Sekolah' },
        { label: 'Total Peserta Didik', value: `${schoolTotals.students} Siswa Aktif` },
      ],
      summaryText: `Total Serahan Terpadu: ${schoolTotals.kbmSessions} Jurnal KBM · ${schoolTotals.grades} Nilai Mapel · ${schoolTotals.attitudes} Penilaian Sikap · ${schoolTotals.violations} Pelanggaran (${schoolTotals.priorityBk} Prioritas BK) · ${schoolTotals.counselings} Sesi Konseling · ${schoolTotals.picketJournals} Jurnal Piket`,
      theme: 'navy',
      orientation: 'landscape',
      columns: [
        { header: 'No', key: 'no', width: 5, align: 'center' },
        { header: 'Kelas', key: 'kelas', width: 9, align: 'center', bold: true },
        { header: 'Wali Kelas', key: 'waliKelas', width: 26, align: 'left', bold: true },
        { header: 'Jumlah Siswa', key: 'siswa', width: 12, align: 'center' },
        { header: 'Jurnal KBM (Mapel)', key: 'kbm', width: 14, align: 'center' },
        { header: 'Nilai Masuk (Mapel)', key: 'nilai', width: 14, align: 'center' },
        { header: 'Sikap (Walas)', key: 'sikap', width: 13, align: 'center' },
        { header: 'Pelanggaran', key: 'pelanggaran', width: 13, align: 'center' },
        { header: 'Prioritas BK (>30)', key: 'prioritasBk', width: 14, align: 'center' },
        { header: 'Konseling (BK)', key: 'konseling', width: 13, align: 'center' },
        { header: 'Laporan Piket', key: 'piket', width: 13, align: 'center' },
      ],
      rows,
      signature: {
        rightTitle: 'Admin Operator Sekolah',
        rightName: currentUser?.name || 'Administrator Sekolah',
        rightNip: '-',
      },
    });
    showToast('Excel Rekap Terpadu Sekolah (dengan Kop & 2 Logo Resmi) berhasil diunduh.');
  };

  // Guru Mapel Handlers
  const handlePrintKbmPdf = () => {
    exportTeacherJournalsPdf({
      sessions: filteredKbmSessions,
      settings,
      teacherName: selectedTeacherObj?.name || 'Semua Guru Mapel',
      teacherNip: selectedTeacherObj?.nip,
      teacherCode: selectedTeacherObj?.teacherCode || 'ALL',
      teacherSubject: selectedTeacherObj?.subject || (selectedClassId !== 'ALL' ? `Kelas ${selectedClassId}` : 'Semua Mata Pelajaran'),
      periodLabel,
      filename: `Admin_Jurnal_KBM_${selectedTeacherObj?.teacherCode || 'SemuaGuru'}_${periodSuffix}.pdf`,
    });
    showToast(`PDF Jurnal KBM (${filteredKbmSessions.length} sesi) berhasil diunduh.`);
  };

  const handlePrintKbmExcel = async () => {
    await exportTeacherJournalsExcel({
      sessions: filteredKbmSessions,
      settings,
      teacherName: selectedTeacherObj?.name || 'Semua Guru Mapel',
      teacherNip: selectedTeacherObj?.nip,
      teacherCode: selectedTeacherObj?.teacherCode || 'ALL',
      teacherSubject: selectedTeacherObj?.subject || (selectedClassId !== 'ALL' ? `Kelas ${selectedClassId}` : 'Semua Mata Pelajaran'),
      periodLabel,
      filename: `Admin_Jurnal_KBM_${selectedTeacherObj?.teacherCode || 'SemuaGuru'}_${periodSuffix}.xlsx`,
    });
    showToast(`Excel Jurnal KBM (${filteredKbmSessions.length} sesi) dengan Kop Resmi berhasil diunduh.`);
  };

  const handlePrintMapelGradesPdf = () => {
    const filterParts = [
      selectedTeacherObj ? `Guru: ${selectedTeacherObj.name}` : 'Semua Guru Mapel',
      selectedClassId !== 'ALL' ? `Kelas ${selectedClassId}` : 'Semua Kelas',
      selectedSubjectCode !== 'ALL' ? `Mapel ${selectedSubjectCode}` : 'Semua Mapel',
    ];
    exportAdminTeacherGradesPdf({
      grades: filteredMapelGrades,
      dailyScores,
      settings,
      filterLabel: filterParts.join(' · '),
      teacherName: selectedTeacherObj?.name || 'Semua Guru Mapel',
      teacherNip: selectedTeacherObj?.nip,
      filename: `Admin_Nilai_Mapel_${selectedClassId}_${selectedSubjectCode}_${getTodayISODate()}.pdf`,
    });
    showToast(`PDF Rekap Nilai Mapel (${filteredMapelGrades.length} data) berhasil diunduh.`);
  };

  const handlePrintMapelGradesExcel = async () => {
    const rows = filteredMapelGrades.map((g, idx) => ({
      no: idx + 1,
      kelas: g.classId,
      namaSiswa: g.studentName,
      mapel: g.subjectName || g.subjectCode,
      kodeGuru: g.teacherCode,
      tugas: g.scores?.tugas ?? 0,
      kuis: g.scores?.kuis ?? 0,
      praktik: g.scores?.praktik ?? 0,
      proyek: g.scores?.proyek ?? 0,
      ph: g.scores?.ph ?? 0,
      pts: g.scores?.pts ?? 0,
      pas: g.scores?.pas ?? 0,
      nilaiAkhir: g.finalScore,
      predikat: g.letterGrade,
      status: g.status,
    }));

    const avgFinal =
      filteredMapelGrades.length > 0
        ? (
            filteredMapelGrades.reduce((sum, g) => sum + (g.finalScore || 0), 0) /
            filteredMapelGrades.length
          ).toFixed(1)
        : '0';
    const tuntasCount = filteredMapelGrades.filter((g) => (g.finalScore || 0) >= 75).length;
    const tuntasPct =
      filteredMapelGrades.length > 0
        ? Math.round((tuntasCount / filteredMapelGrades.length) * 100)
        : 0;

    await exportOfficialStyledExcel({
      settings,
      sheetName: 'Nilai Mapel',
      filename: `Admin_Nilai_Mapel_${selectedClassId}_${getTodayISODate()}.xlsx`,
      documentTitle: 'REKAPITULASI NILAI MATA PELAJARAN (SERAHAN GURU MAPEL)',
      metaRows: [
        { label: 'Guru Mata Pelajaran', value: selectedTeacherObj ? `${selectedTeacherObj.name} (${selectedTeacherObj.teacherCode})` : 'Semua Guru Mata Pelajaran' },
        { label: 'Kelas / Rombel', value: selectedClassId !== 'ALL' ? `Kelas ${selectedClassId}` : 'Semua Kelas' },
        { label: 'Mata Pelajaran', value: selectedSubjectCode !== 'ALL' ? selectedSubjectCode : 'Semua Mata Pelajaran' },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
      ],
      summaryText: `Ringkasan Nilai: ${filteredMapelGrades.length} Entri Nilai · Rata-Rata Akhir: ${avgFinal} · Ketuntasan (KKM 75): ${tuntasCount} Siswa (${tuntasPct}%)`,
      theme: 'navy',
      orientation: 'landscape',
      columns: [
        { header: 'No', key: 'no', width: 5, align: 'center' },
        { header: 'Kelas', key: 'kelas', width: 8, align: 'center', bold: true },
        { header: 'Nama Siswa', key: 'namaSiswa', width: 26, align: 'left', bold: true },
        { header: 'Mata Pelajaran', key: 'mapel', width: 22, align: 'left' },
        { header: 'Kode Guru', key: 'kodeGuru', width: 10, align: 'center' },
        { header: 'Tugas', key: 'tugas', width: 8, align: 'center' },
        { header: 'Kuis', key: 'kuis', width: 8, align: 'center' },
        { header: 'Praktik', key: 'praktik', width: 8, align: 'center' },
        { header: 'Proyek', key: 'proyek', width: 8, align: 'center' },
        { header: 'PH', key: 'ph', width: 7, align: 'center' },
        { header: 'PTS', key: 'pts', width: 7, align: 'center' },
        { header: 'PAS', key: 'pas', width: 7, align: 'center' },
        { header: 'Nilai Akhir', key: 'nilaiAkhir', width: 11, align: 'center', bold: true },
        { header: 'Predikat', key: 'predikat', width: 10, align: 'center', bold: true },
        { header: 'Status', key: 'status', width: 14, align: 'center' },
      ],
      rows,
      emptyMessage: 'Belum ada data nilai mata pelajaran yang diserahkan pada filter ini.',
      signature: {
        rightTitle: selectedTeacherObj ? 'Guru Mata Pelajaran' : 'Admin Operator Sekolah',
        rightName: selectedTeacherObj?.name || currentUser?.name || 'Administrator',
        rightNip: selectedTeacherObj?.nip || '-',
      },
    });
    showToast(`Excel Rekap Nilai Mapel (${rows.length} baris) dengan Kop Resmi berhasil diunduh.`);
  };

  const handlePrintPicketPdf = () => {
    exportPicketJournalsPdf({
      entries: filteredPicketJournals,
      settings,
      scopeTitle: selectedTeacherObj
        ? `REKAPITULASI JURNAL PIKET GURU — ${selectedTeacherObj.name}`
        : 'REKAPITULASI JURNAL PIKET GURU (TERINTEGRASI ADMIN)',
      periodLabel,
      officerLabel: selectedTeacherObj ? 'Guru Piket' : 'Admin Operator Sekolah',
      officerName: selectedTeacherObj?.name || currentUser?.name || 'Administrator',
      filename: `Admin_Jurnal_Piket_${periodSuffix}.pdf`,
    });
    showToast(`PDF Jurnal Piket (${filteredPicketJournals.length} catatan) berhasil diunduh.`);
  };

  const handlePrintPicketExcel = async () => {
    await exportPicketJournalsExcelFile({
      entries: filteredPicketJournals,
      settings,
      scopeTitle: selectedTeacherObj
        ? `REKAPITULASI JURNAL PIKET GURU — ${selectedTeacherObj.name}`
        : 'REKAPITULASI JURNAL PIKET GURU (TERINTEGRASI ADMIN)',
      periodLabel,
      officerLabel: selectedTeacherObj ? 'Guru Piket' : 'Admin Operator Sekolah',
      officerName: selectedTeacherObj?.name || currentUser?.name || 'Administrator',
      officerNip: selectedTeacherObj?.nip || '-',
      filename: `Admin_Jurnal_Piket_${periodSuffix}.xlsx`,
    });
    showToast(`Excel Jurnal Piket (${filteredPicketJournals.length} catatan) dengan Kop Resmi berhasil diunduh.`);
  };

  // Wali Kelas Handlers
  const handlePrintWalasLegerPdf = () => {
    if (!currentWalasClass) return;
    const allClassStudents = activeStudents
      .filter((s) => s.classId === effectiveWalasClassId)
      .sort((a, b) => a.name.localeCompare(b.name));
    exportAdminClassLegerPdf({
      classRoom: currentWalasClass,
      students: allClassStudents,
      subjects,
      grades: grades.filter((g) => g.classId === effectiveWalasClassId),
      settings,
      homeroomTeacher: currentWalasTeacher,
      filename: `Admin_Leger_Nilai_Kelas_${effectiveWalasClassId}_${getTodayISODate()}.pdf`,
    });
    showToast(`PDF Leger Nilai Resmi Kelas ${effectiveWalasClassId} berhasil diunduh.`);
  };

  const handlePrintWalasLegerExcel = async () => {
    const columns: OfficialExcelColumn[] = [
      { header: 'No', key: 'no', width: 5, align: 'center' },
      { header: 'NIS', key: 'nis', width: 12, align: 'center' },
      { header: 'Nama Peserta Didik', key: 'nama', width: 28, align: 'left', bold: true },
      ...legerDisplaySubjects.map((s): OfficialExcelColumn => ({
        header: s.code,
        key: `sub_${s.code}`,
        width: 8,
        align: 'center',
      })),
      { header: 'Jumlah', key: 'jumlah', width: 10, align: 'center', bold: true },
      { header: 'Rata-Rata', key: 'rataRata', width: 11, align: 'center', bold: true },
      { header: 'Peringkat', key: 'peringkat', width: 11, align: 'center', bold: true },
    ];

    const rows = legerRows.map((r, idx) => {
      const base: Record<string, string | number> = {
        no: idx + 1,
        nis: r.student.nis,
        nama: r.student.name,
      };
      legerDisplaySubjects.forEach((s) => {
        base[`sub_${s.code}`] = r.scoreByCode[s.code] ?? '-';
      });
      base.jumlah = r.subjectCount > 0 ? r.total : '-';
      base.rataRata = r.avg !== null ? r.avg : '-';
      base.peringkat = r.rank !== null ? r.rank : '-';
      return base;
    });

    await exportOfficialStyledExcel({
      settings,
      sheetName: `Leger ${effectiveWalasClassId}`,
      filename: `Admin_Leger_Nilai_Kelas_${effectiveWalasClassId}_${getTodayISODate()}.xlsx`,
      documentTitle: `LEGER NILAI HASIL BELAJAR TERPADU — KELAS ${effectiveWalasClassId}`,
      metaRows: [
        { label: 'Rombongan Belajar', value: `Kelas ${effectiveWalasClassId}` },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
        { label: 'Wali Kelas', value: currentWalasClass?.homeroomTeacherName || currentWalasTeacher?.name || '-' },
        { label: 'Jumlah Peserta Didik', value: `${legerRows.length} Siswa · ${legerDisplaySubjects.length} Mata Pelajaran` },
      ],
      theme: 'blue',
      orientation: 'landscape',
      columns,
      rows,
      emptyMessage: `Belum ada data peserta didik atau nilai pada Kelas ${effectiveWalasClassId}.`,
      signature: {
        rightTitle: `Wali Kelas ${effectiveWalasClassId}`,
        rightName: currentWalasClass?.homeroomTeacherName || currentWalasTeacher?.name || 'Wali Kelas',
        rightNip: currentWalasTeacher?.nip || '-',
      },
    });
    showToast(`Excel Leger Nilai Kelas ${effectiveWalasClassId} (dengan Kop & 2 Logo Resmi) berhasil diunduh.`);
  };

  const handlePrintWalasAttendancePdf = () => {
    if (!currentWalasClass) return;
    const allClassStudents = activeStudents
      .filter((s) => s.classId === effectiveWalasClassId)
      .sort((a, b) => a.name.localeCompare(b.name));
    exportAdminClassAttendancePdf({
      classRoom: currentWalasClass,
      students: allClassStudents,
      sessions: walasAttendanceSessions,
      settings,
      homeroomTeacher: currentWalasTeacher,
      periodLabel,
      filename: `Admin_Rekap_Kehadiran_Kelas_${effectiveWalasClassId}_${periodSuffix}.pdf`,
    });
    showToast(`PDF Rekap Kehadiran Kelas ${effectiveWalasClassId} berhasil diunduh.`);
  };

  const handlePrintWalasAttendanceExcel = async () => {
    const rows = walasAttendanceRows.map((r, idx) => ({
      no: idx + 1,
      nis: r.student.nis,
      nama: r.student.name,
      kelas: effectiveWalasClassId,
      hadir: r.hadir,
      sakit: r.sakit,
      izin: r.izin,
      alpa: r.alpa,
      total: r.total,
      pct: r.pct !== null ? `${r.pct}%` : '-',
    }));

    await exportOfficialStyledExcel({
      settings,
      sheetName: `Kehadiran ${effectiveWalasClassId}`,
      filename: `Admin_Rekap_Kehadiran_Kelas_${effectiveWalasClassId}_${periodSuffix}.xlsx`,
      documentTitle: `REKAPITULASI KEHADIRAN PESERTA DIDIK — KELAS ${effectiveWalasClassId}`,
      documentSubtitle: `Periode: ${periodLabel} · Tahun Pelajaran ${settings.activeAcademicYear} (${settings.activeSemester})`,
      metaRows: [
        { label: 'Rombongan Belajar', value: `Kelas ${effectiveWalasClassId}` },
        { label: 'Periode Rekap', value: periodLabel },
        { label: 'Wali Kelas', value: currentWalasClass?.homeroomTeacherName || currentWalasTeacher?.name || '-' },
        { label: 'Total Sesi KBM', value: `${walasAttendanceSessions.length} Sesi Presensi` },
      ],
      theme: 'blue',
      orientation: 'portrait',
      columns: [
        { header: 'No', key: 'no', width: 5, align: 'center' },
        { header: 'NIS', key: 'nis', width: 13, align: 'center' },
        { header: 'Nama Peserta Didik', key: 'nama', width: 28, align: 'left', bold: true },
        { header: 'Kelas', key: 'kelas', width: 8, align: 'center' },
        { header: 'Hadir', key: 'hadir', width: 8, align: 'center' },
        { header: 'Sakit', key: 'sakit', width: 8, align: 'center' },
        { header: 'Izin', key: 'izin', width: 8, align: 'center' },
        { header: 'Alpa', key: 'alpa', width: 8, align: 'center' },
        { header: 'Total Sesi', key: 'total', width: 10, align: 'center' },
        { header: 'Kehadiran (%)', key: 'pct', width: 13, align: 'center', bold: true },
      ],
      rows,
      emptyMessage: `Belum ada catatan kehadiran untuk Kelas ${effectiveWalasClassId} pada periode ini.`,
      signature: {
        rightTitle: `Wali Kelas ${effectiveWalasClassId}`,
        rightName: currentWalasClass?.homeroomTeacherName || currentWalasTeacher?.name || 'Wali Kelas',
        rightNip: currentWalasTeacher?.nip || '-',
      },
    });
    showToast(`Excel Rekap Kehadiran Kelas ${effectiveWalasClassId} dengan Kop Resmi berhasil diunduh.`);
  };

  const handlePrintAttitudesPdf = () => {
    const clsObj = selectedClassId !== 'ALL' ? classes.find((c) => c.classId === selectedClassId) : null;
    const walasTeacher = clsObj
      ? teachers.find((t) => t.classId === clsObj.classId || t.name === clsObj.homeroomTeacherName)
      : null;
    exportAdminAttitudeReportPdf({
      attitudes: filteredAttitudes,
      settings,
      scopeLabel: selectedClassId !== 'ALL' ? `Kelas ${selectedClassId}` : 'Seluruh Rombel',
      signeeTitle: clsObj ? `Wali Kelas ${clsObj.classId}` : 'Admin Operator Sekolah',
      signeeName: clsObj?.homeroomTeacherName || currentUser?.name || 'Administrator',
      signeeNip: walasTeacher?.nip || '-',
      filename: `Admin_Penilaian_Sikap_${selectedClassId}_${getTodayISODate()}.pdf`,
    });
    showToast(`PDF Penilaian Sikap (${filteredAttitudes.length} data) berhasil diunduh.`);
  };

  const handlePrintAttitudesExcel = async () => {
    const clsObj = selectedClassId !== 'ALL' ? classes.find((c) => c.classId === selectedClassId) : null;
    const walasTeacher = clsObj
      ? teachers.find((t) => t.classId === clsObj.classId || t.name === clsObj.homeroomTeacherName)
      : null;

    const rows = filteredAttitudes.map((a, idx) => ({
      no: idx + 1,
      tanggal: a.date,
      kelas: a.classId,
      namaSiswa: a.studentName,
      penilai: `${a.evaluatorName} (${a.evaluatorRole})`,
      disiplin: a.discipline,
      tanggungJawab: a.responsibility,
      kejujuran: a.honesty,
      kerjaSama: a.cooperation,
      santun: a.politeness,
      peduli: a.care,
      keaktifan: a.activeness,
      catatan: a.notes || '-',
    }));

    await exportOfficialStyledExcel({
      settings,
      sheetName: 'Penilaian Sikap',
      filename: `Admin_Penilaian_Sikap_${selectedClassId}_${getTodayISODate()}.xlsx`,
      documentTitle: 'LAPORAN PENILAIAN SIKAP & BUDI PEKERTI PESERTA DIDIK',
      metaRows: [
        { label: 'Cakupan Kelas', value: selectedClassId !== 'ALL' ? `Kelas ${selectedClassId}` : 'Seluruh Rombongan Belajar' },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
        { label: 'Penanggung Jawab', value: clsObj?.homeroomTeacherName || currentUser?.name || 'Administrator Sekolah' },
        { label: 'Total Penilaian', value: `${rows.length} Catatan Sikap` },
      ],
      theme: 'indigo',
      orientation: 'landscape',
      columns: [
        { header: 'No', key: 'no', width: 5, align: 'center' },
        { header: 'Tanggal', key: 'tanggal', width: 12, align: 'center' },
        { header: 'Kelas', key: 'kelas', width: 8, align: 'center', bold: true },
        { header: 'Nama Siswa', key: 'namaSiswa', width: 24, align: 'left', bold: true },
        { header: 'Penilai', key: 'penilai', width: 22, align: 'left' },
        { header: 'Disiplin', key: 'disiplin', width: 9, align: 'center' },
        { header: 'Tanggung Jawab', key: 'tanggungJawab', width: 11, align: 'center' },
        { header: 'Kejujuran', key: 'kejujuran', width: 10, align: 'center' },
        { header: 'Kerja Sama', key: 'kerjaSama', width: 10, align: 'center' },
        { header: 'Santun', key: 'santun', width: 9, align: 'center' },
        { header: 'Peduli', key: 'peduli', width: 9, align: 'center' },
        { header: 'Keaktifan', key: 'keaktifan', width: 10, align: 'center' },
        { header: 'Catatan Pembinaan', key: 'catatan', width: 32, align: 'left' },
      ],
      rows,
      emptyMessage: 'Belum ada data penilaian sikap yang diserahkan pada filter ini.',
      signature: {
        rightTitle: clsObj ? `Wali Kelas ${clsObj.classId}` : 'Admin Operator Sekolah',
        rightName: clsObj?.homeroomTeacherName || currentUser?.name || 'Administrator',
        rightNip: walasTeacher?.nip || '-',
      },
    });
    showToast(`Excel Penilaian Sikap (${rows.length} data) dengan Kop Resmi berhasil diunduh.`);
  };

  const handlePrintGuidancePdf = (roleType: 'wali_kelas' | 'guru_bk', targetStudent?: Student | null) => {
    const isWalas = roleType === 'wali_kelas';
    const bundle = isWalas ? walasGuidanceBundle : bkGuidanceBundle;

    const studentSummaries = targetStudent
      ? bundle.summaries.filter((s) => s.student.id === targetStudent.id)
      : bundle.summaries;
    const chronologicalEntries = targetStudent
      ? bundle.chronologicalEntries.filter((e) => e.student.id === targetStudent.id)
      : bundle.chronologicalEntries;
    const counselingSessions = targetStudent
      ? bundle.counselingSessions.filter((c) => c.studentId === targetStudent.id)
      : bundle.counselingSessions;

    const clsObj = selectedClassId !== 'ALL' ? classes.find((c) => c.classId === selectedClassId) : null;
    const walasObj = clsObj ? teachers.find((t) => t.classId === clsObj.classId) : null;

    const officerTitle = isWalas
      ? clsObj
        ? `Wali Kelas ${clsObj.classId}`
        : 'Koordinator Wali Kelas / Admin'
      : selectedBkCounselorObj
      ? 'Guru Bimbingan Konseling (BK)'
      : 'Koordinator Bimbingan Konseling (BK)';

    const officerName = isWalas
      ? clsObj?.homeroomTeacherName || currentUser?.name || 'Administrator'
      : selectedBkCounselorObj?.name || bkTeachers[0]?.name || currentUser?.name || 'Guru BK';

    const officerNip = isWalas
      ? walasObj?.nip || '-'
      : selectedBkCounselorObj?.nip || bkTeachers[0]?.nip || '-';

    const scopeLabel = targetStudent
      ? `Kelas ${targetStudent.classId} — ${targetStudent.name}`
      : selectedClassId !== 'ALL'
      ? `Kelas ${selectedClassId}`
      : isWalas
      ? 'Seluruh Kelas (Rekap Wali Kelas)'
      : selectedBkCounselorObj
      ? `Binaan ${selectedBkCounselorObj.name}`
      : 'Seluruh Kelas (Rekap Guru BK)';

    const fileName = downloadGuidanceReportPdf({
      roleType,
      reportMode: targetStudent ? 'individual' : 'accumulated',
      settings,
      scopeLabel,
      periodLabel: `Semester ${settings.activeSemester} TA ${settings.activeAcademicYear}`,
      officerTitle,
      officerName,
      officerNip,
      studentSummaries,
      chronologicalEntries,
      counselingSessions,
      targetStudent: targetStudent || null,
    });
    showToast(`PDF ${fileName} berhasil diunduh dengan Kop Surat resmi.`);
  };

  const handlePrintGuidanceExcel = async (roleType: 'wali_kelas' | 'guru_bk') => {
    const isWalas = roleType === 'wali_kelas';
    const bundle = isWalas ? walasGuidanceBundle : bkGuidanceBundle;
    const clsObj = selectedClassId !== 'ALL' ? classes.find((c) => c.classId === selectedClassId) : null;
    const walasObj = clsObj ? teachers.find((t) => t.classId === clsObj.classId) : null;

    const officerTitle = isWalas
      ? clsObj
        ? `Wali Kelas ${clsObj.classId}`
        : 'Koordinator Wali Kelas / Admin'
      : selectedBkCounselorObj
      ? 'Guru Bimbingan Konseling (BK)'
      : 'Koordinator Bimbingan Konseling (BK)';

    const officerName = isWalas
      ? clsObj?.homeroomTeacherName || currentUser?.name || 'Administrator'
      : selectedBkCounselorObj?.name || bkTeachers[0]?.name || currentUser?.name || 'Guru BK';

    const officerNip = isWalas
      ? walasObj?.nip || '-'
      : selectedBkCounselorObj?.nip || bkTeachers[0]?.nip || '-';

    const rows = bundle.summaries.map((s, idx) => ({
      no: idx + 1,
      nis: s.student.nis,
      namaSiswa: s.student.name,
      kelas: s.student.classId,
      waliKelas: s.homeroomTeacherName,
      jmlPelanggaran: s.totalViolations,
      akumulasiPoin: s.totalPoints,
      binaanWalas: s.walasGuidedCount,
      sesiBk: s.bkGuidedCount,
      pembina: s.guidanceByLabel,
      status: s.statusLabel,
    }));

    const totalPointsAll = bundle.summaries.reduce((sum, s) => sum + s.totalPoints, 0);
    const prefix = isWalas ? 'Admin_Binaan_Walas' : 'Admin_Binaan_BK';

    await exportOfficialStyledExcel({
      settings,
      sheetName: isWalas ? 'Binaan Wali Kelas' : 'Binaan Guru BK',
      filename: `${prefix}_${selectedClassId}_${getTodayISODate()}.xlsx`,
      documentTitle: isWalas
        ? 'LAPORAN AKUMULASI BINAAN SISWA MELANGGAR (WALI KELAS)'
        : 'LAPORAN AKUMULASI BINAAN & PEMBINAAN SISWA (GURU BK)',
      metaRows: [
        { label: 'Cakupan Data', value: selectedClassId !== 'ALL' ? `Kelas ${selectedClassId}` : isWalas ? 'Seluruh Kelas (Rekap Wali Kelas)' : selectedBkCounselorObj ? `Binaan ${selectedBkCounselorObj.name}` : 'Seluruh Kelas (Rekap Guru BK)' },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
        { label: 'Pejabat Pembina', value: `${officerName} (${officerTitle})` },
        { label: 'Total Siswa Binaan', value: `${rows.length} Siswa · Akumulasi ${totalPointsAll} Poin` },
      ],
      theme: isWalas ? 'blue' : 'rose',
      orientation: 'landscape',
      columns: [
        { header: 'No', key: 'no', width: 5, align: 'center' },
        { header: 'NIS', key: 'nis', width: 12, align: 'center' },
        { header: 'Nama Peserta Didik', key: 'namaSiswa', width: 25, align: 'left', bold: true },
        { header: 'Kelas', key: 'kelas', width: 8, align: 'center', bold: true },
        { header: 'Wali Kelas', key: 'waliKelas', width: 22, align: 'left' },
        { header: 'Jml Pelanggaran', key: 'jmlPelanggaran', width: 12, align: 'center' },
        { header: 'Akumulasi Poin', key: 'akumulasiPoin', width: 12, align: 'center', bold: true },
        { header: 'Binaan Walas', key: 'binaanWalas', width: 12, align: 'center' },
        { header: 'Sesi BK', key: 'sesiBk', width: 10, align: 'center' },
        { header: 'Pembina', key: 'pembina', width: 22, align: 'left' },
        { header: 'Status Pembinaan', key: 'status', width: 18, align: 'center', bold: true },
      ],
      rows,
      emptyMessage: 'Belum ada data siswa binaan yang tercatat pada filter ini.',
      signature: {
        rightTitle: officerTitle,
        rightName: officerName,
        rightNip: officerNip,
      },
    });
    showToast(`Excel Laporan Binaan (${rows.length} siswa) dengan Kop Resmi berhasil diunduh.`);
  };

  // Guru BK Counseling & Violations Handlers
  const handlePrintCounselingPdf = () => {
    exportAdminCounselingPdf({
      records: filteredCounselingRecords,
      settings,
      scopeLabel: `${selectedBkCounselorObj ? selectedBkCounselorObj.name : 'Semua Guru BK'} · ${selectedClassId !== 'ALL' ? `Kelas ${selectedClassId}` : 'Semua Kelas'}`,
      counselorName: selectedBkCounselorObj?.name || 'Semua Guru BK',
      counselorNip: selectedBkCounselorObj?.nip,
      filename: `Admin_Sesi_Konseling_BK_${selectedClassId}_${getTodayISODate()}.pdf`,
    });
    showToast(`PDF Rekap Sesi Konseling BK (${filteredCounselingRecords.length} sesi) berhasil diunduh.`);
  };

  const handlePrintCounselingExcel = async () => {
    const rows = filteredCounselingRecords.map((c, idx) => ({
      no: idx + 1,
      tanggal: c.date,
      kelas: c.classId,
      namaSiswa: c.studentName,
      totalPoin: c.totalPoints,
      guruBk: c.counselorName,
      masalah: c.identifiedProblem || '-',
      metode: c.counselingMethod || '-',
      hasil: c.counselingResult || '-',
      tindakLanjut: c.actionPlan || '-',
      status: c.status,
    }));

    const counselorName = selectedBkCounselorObj?.name || bkTeachers[0]?.name || currentUser?.name || 'Guru BK';
    const counselorNip = selectedBkCounselorObj?.nip || bkTeachers[0]?.nip || '-';

    await exportOfficialStyledExcel({
      settings,
      sheetName: 'Konseling BK',
      filename: `Admin_Sesi_Konseling_BK_${getTodayISODate()}.xlsx`,
      documentTitle: 'REKAPITULASI SESI BIMBINGAN & KONSELING (SERAHAN GURU BK)',
      metaRows: [
        { label: 'Guru Pembimbing (BK)', value: selectedBkCounselorObj ? selectedBkCounselorObj.name : 'Semua Guru Bimbingan Konseling' },
        { label: 'Cakupan Kelas', value: selectedClassId !== 'ALL' ? `Kelas ${selectedClassId}` : 'Semua Kelas' },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
        { label: 'Total Layanan', value: `${rows.length} Sesi Konseling` },
      ],
      theme: 'rose',
      orientation: 'landscape',
      columns: [
        { header: 'No', key: 'no', width: 5, align: 'center' },
        { header: 'Tanggal', key: 'tanggal', width: 12, align: 'center' },
        { header: 'Kelas', key: 'kelas', width: 8, align: 'center', bold: true },
        { header: 'Nama Siswa', key: 'namaSiswa', width: 22, align: 'left', bold: true },
        { header: 'Total Poin', key: 'totalPoin', width: 10, align: 'center', bold: true },
        { header: 'Guru BK', key: 'guruBk', width: 20, align: 'left' },
        { header: 'Identifikasi Masalah', key: 'masalah', width: 26, align: 'left' },
        { header: 'Metode Layanan', key: 'metode', width: 20, align: 'left' },
        { header: 'Hasil Konseling', key: 'hasil', width: 26, align: 'left' },
        { header: 'Rencana Tindak Lanjut', key: 'tindakLanjut', width: 24, align: 'left' },
        { header: 'Status', key: 'status', width: 14, align: 'center', bold: true },
      ],
      rows,
      emptyMessage: 'Belum ada sesi bimbingan dan konseling yang diserahkan pada filter ini.',
      signature: {
        rightTitle: 'Guru Bimbingan Konseling (BK)',
        rightName: counselorName,
        rightNip: counselorNip,
      },
    });
    showToast(`Excel Sesi Konseling BK (${rows.length} sesi) dengan Kop Resmi berhasil diunduh.`);
  };

  const handlePrintViolationsPdf = () => {
    exportAdminViolationsPdf({
      violations: filteredViolations,
      settings,
      scopeLabel: `${selectedClassId !== 'ALL' ? `Kelas ${selectedClassId}` : 'Semua Kelas'}${onlyPriorityBk ? ' · Prioritas BK (>30 Poin)' : ''}`,
      signeeTitle: selectedBkCounselorObj ? 'Guru Bimbingan Konseling (BK)' : 'Koordinator Kesiswaan / Guru BK',
      signeeName: selectedBkCounselorObj?.name || bkTeachers[0]?.name || currentUser?.name || 'Guru BK',
      signeeNip: selectedBkCounselorObj?.nip || bkTeachers[0]?.nip || '-',
      filename: `Admin_Rekap_Pelanggaran_${selectedClassId}_${getTodayISODate()}.pdf`,
    });
    showToast(`PDF Rekap Pelanggaran (${filteredViolations.length} kasus) berhasil diunduh.`);
  };

  const handlePrintViolationsExcel = async () => {
    const rows = filteredViolations.map((v, idx) => ({
      no: idx + 1,
      tanggal: v.date,
      kelas: v.classId,
      namaSiswa: v.studentName,
      kategori: v.category,
      jenis: v.violationType || v.violationName || '-',
      poin: v.points,
      totalPoin: getStudentPoints(v.studentId),
      pelapor: v.reporterName,
      tindakLanjut: v.followUp || '-',
      status: v.status || 'Tercatat',
    }));

    const totalPoinKasus = filteredViolations.reduce((sum, v) => sum + (v.points || 0), 0);
    const signeeTitle = selectedBkCounselorObj ? 'Guru Bimbingan Konseling (BK)' : 'Koordinator Kesiswaan / Guru BK';
    const signeeName = selectedBkCounselorObj?.name || bkTeachers[0]?.name || currentUser?.name || 'Guru BK';
    const signeeNip = selectedBkCounselorObj?.nip || bkTeachers[0]?.nip || '-';

    await exportOfficialStyledExcel({
      settings,
      sheetName: 'Rekap Pelanggaran',
      filename: `Admin_Rekap_Pelanggaran_${selectedClassId}_${getTodayISODate()}.xlsx`,
      documentTitle: 'REKAPITULASI PELANGGARAN TATA TERTIB & KEDISIPLINAN SISWA',
      metaRows: [
        { label: 'Cakupan Data', value: `${selectedClassId !== 'ALL' ? `Kelas ${selectedClassId}` : 'Semua Kelas'}${onlyPriorityBk ? ' · Prioritas BK (>30 Poin)' : ''}` },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
        { label: 'Penanggung Jawab', value: `${signeeName} (${signeeTitle})` },
        { label: 'Total Kasus', value: `${rows.length} Pelanggaran · Akumulasi +${totalPoinKasus} Poin` },
      ],
      theme: 'rose',
      orientation: 'landscape',
      columns: [
        { header: 'No', key: 'no', width: 5, align: 'center' },
        { header: 'Tanggal', key: 'tanggal', width: 12, align: 'center' },
        { header: 'Kelas', key: 'kelas', width: 8, align: 'center', bold: true },
        { header: 'Nama Siswa', key: 'namaSiswa', width: 24, align: 'left', bold: true },
        { header: 'Kategori', key: 'kategori', width: 11, align: 'center' },
        { header: 'Jenis Pelanggaran', key: 'jenis', width: 30, align: 'left' },
        { header: 'Poin', key: 'poin', width: 8, align: 'center', bold: true },
        { header: 'Total Poin Siswa', key: 'totalPoin', width: 12, align: 'center', bold: true },
        { header: 'Pelapor', key: 'pelapor', width: 22, align: 'left' },
        { header: 'Tindak Lanjut', key: 'tindakLanjut', width: 26, align: 'left' },
        { header: 'Status', key: 'status', width: 14, align: 'center' },
      ],
      rows,
      emptyMessage: 'Belum ada catatan pelanggaran tata tertib pada filter ini.',
      signature: {
        rightTitle: signeeTitle,
        rightName: signeeName,
        rightNip: signeeNip,
      },
    });
    showToast(`Excel Rekap Pelanggaran (${rows.length} kasus) dengan Kop Resmi berhasil diunduh.`);
  };

  // Period filter widget (reused for KBM, Piket, Kehadiran)
  const renderPeriodControls = () => (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex items-center bg-slate-100 rounded-lg p-0.5 border border-slate-200">
        {(['semua', 'harian', 'mingguan', 'bulanan'] as JournalPeriodMode[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setPeriodMode(m)}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md capitalize transition-colors ${
              periodMode === m
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {m}
          </button>
        ))}
      </div>
      {periodMode === 'harian' && (
        <input
          type="date"
          value={selectedDay}
          onChange={(e) => setSelectedDay(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
        />
      )}
      {periodMode === 'mingguan' && (
        <input
          type="date"
          value={selectedWeekAnchor}
          onChange={(e) => setSelectedWeekAnchor(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
        />
      )}
      {periodMode === 'bulanan' && (
        <input
          type="month"
          value={selectedMonth}
          onChange={(e) => setSelectedMonth(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
        />
      )}
    </div>
  );

  if (!isAdmin) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center max-w-xl mx-auto mt-8 shadow-sm">
        <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-4">
          <Lock className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">Akses Cetak Dokumen Khusus Admin Operator</h2>
        <p className="text-sm text-slate-600 mt-2">
          Seluruh data yang Anda input telah tersinkronisasi secara otomatis ke akun Admin Operator.
          Pencetakan dokumen resmi (PDF/Excel) hanya dapat dilakukan melalui menu <strong>Pusat Cetak Terpadu</strong> pada akun Admin.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Toast Feedback */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-xl border border-slate-700 flex items-center gap-2.5 text-sm font-medium max-w-md">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Executive Hero Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-950 rounded-2xl p-6 text-white shadow-lg border border-slate-800">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 border border-blue-400/30 text-blue-200 text-xs font-semibold mb-2">
              <Printer className="w-3.5 h-3.5" />
              <span>Otoritas Cetak Tunggal · Khusus Menu Admin Operator</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              Pusat Cetak Resmi Terpadu (Guru Mapel, Wali Kelas &amp; BK)
            </h1>
            <p className="text-slate-300 text-sm mt-1 max-w-2xl">
              Seluruh serahan data Jurnal KBM, Nilai, Piket, Leger Kelas, Kehadiran, Sikap, Pembinaan Walas, dan Konseling BK terintegrasi otomatis di sini dan siap dicetak dengan Kop Surat resmi 2 logo.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handlePrintSchoolSummaryExcel}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 text-sm font-semibold transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-300" />
              Rekap Sekolah (.xlsx)
            </button>
            <button
              type="button"
              onClick={handlePrintSchoolSummaryPdf}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold shadow-md transition-colors"
            >
              <FileDown className="w-4 h-4" />
              Cetak Rekap Sekolah (PDF)
            </button>
          </div>
        </div>

        {/* Live Sync KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
          <button
            type="button"
            onClick={() => setMainTab('guru_mapel')}
            className={`text-left p-3.5 rounded-xl border transition-all ${
              mainTab === 'guru_mapel'
                ? 'bg-white/15 border-blue-400/60 ring-1 ring-blue-400/40'
                : 'bg-white/5 border-white/10 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-blue-200 font-semibold">
              <span>Serahan Guru Mapel</span>
              <BookOpen className="w-4 h-4" />
            </div>
            <p className="text-xl font-bold mt-1">
              {schoolTotals.kbmSessions + schoolTotals.grades + schoolTotals.picketJournals}
              <span className="text-xs font-normal text-slate-300 ml-1.5">berkas</span>
            </p>
            <p className="text-[11px] text-slate-300 mt-0.5">
              {schoolTotals.kbmSessions} KBM · {schoolTotals.grades} Nilai · {schoolTotals.picketJournals} Piket
            </p>
          </button>

          <button
            type="button"
            onClick={() => setMainTab('wali_kelas')}
            className={`text-left p-3.5 rounded-xl border transition-all ${
              mainTab === 'wali_kelas'
                ? 'bg-white/15 border-emerald-400/60 ring-1 ring-emerald-400/40'
                : 'bg-white/5 border-white/10 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-emerald-200 font-semibold">
              <span>Serahan Wali Kelas</span>
              <UserCheck className="w-4 h-4" />
            </div>
            <p className="text-xl font-bold mt-1">
              {sortedClasses.length}
              <span className="text-xs font-normal text-slate-300 ml-1.5">rombel</span>
            </p>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Leger · Absensi · {schoolTotals.attitudes} Sikap · Binaan
            </p>
          </button>

          <button
            type="button"
            onClick={() => setMainTab('guru_bk')}
            className={`text-left p-3.5 rounded-xl border transition-all ${
              mainTab === 'guru_bk'
                ? 'bg-white/15 border-rose-400/60 ring-1 ring-rose-400/40'
                : 'bg-white/5 border-white/10 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-rose-200 font-semibold">
              <span>Serahan Guru BK</span>
              <ShieldAlert className="w-4 h-4" />
            </div>
            <p className="text-xl font-bold mt-1">
              {schoolTotals.counselings + schoolTotals.violations}
              <span className="text-xs font-normal text-slate-300 ml-1.5">rekam</span>
            </p>
            <p className="text-[11px] text-slate-300 mt-0.5">
              {schoolTotals.counselings} Konseling · {schoolTotals.priorityBk} Prioritas (&gt;30)
            </p>
          </button>

          <button
            type="button"
            onClick={() => setMainTab('rekap_sekolah')}
            className={`text-left p-3.5 rounded-xl border transition-all ${
              mainTab === 'rekap_sekolah'
                ? 'bg-white/15 border-amber-400/60 ring-1 ring-amber-400/40'
                : 'bg-white/5 border-white/10 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-amber-200 font-semibold">
              <span>Rekap Semua Role</span>
              <Layers className="w-4 h-4" />
            </div>
            <p className="text-xl font-bold mt-1">
              {schoolTotals.students}
              <span className="text-xs font-normal text-slate-300 ml-1.5">siswa aktif</span>
            </p>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Matriks serahan lengkap {sortedClasses.length} kelas
            </p>
          </button>
        </div>
      </div>

      {/* Main Role Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50/80 px-4 pt-3 flex flex-wrap gap-1.5">
          {[
            { id: 'guru_mapel' as MainTab, label: 'Serahan Guru Mapel', icon: BookOpen, activeColor: 'border-blue-600 text-blue-700 bg-white' },
            { id: 'wali_kelas' as MainTab, label: 'Serahan Wali Kelas', icon: UserCheck, activeColor: 'border-emerald-600 text-emerald-700 bg-white' },
            { id: 'guru_bk' as MainTab, label: 'Serahan Guru BK', icon: ShieldAlert, activeColor: 'border-rose-600 text-rose-700 bg-white' },
            { id: 'rekap_sekolah' as MainTab, label: 'Rekap Terpadu Sekolah', icon: Building2, activeColor: 'border-slate-800 text-slate-900 bg-white' },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = mainTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMainTab(tab.id);
                  setSearchTerm('');
                  setSelectedStudentId('ALL');
                }}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-t-xl border-b-2 transition-colors ${
                  active
                    ? tab.activeColor
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* =================================================================== */}
        {/* TAB 1: SERAHAN GURU MAPEL                                           */}
        {/* =================================================================== */}
        {mainTab === 'guru_mapel' && (
          <div className="p-5 space-y-5">
            {/* Sub-tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'kbm' as MapelSubTab, label: `Jurnal KBM & Presensi (${attendanceSessions.length})`, icon: ClipboardCheck },
                  { id: 'nilai' as MapelSubTab, label: `Nilai Mata Pelajaran (${grades.length})`, icon: Award },
                  { id: 'piket' as MapelSubTab, label: `Jurnal Piket Guru (${picketJournals.length})`, icon: CalendarDays },
                ].map((sub) => {
                  const Icon = sub.icon;
                  const active = mapelSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setMapelSubTab(sub.id)}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
                        active
                          ? 'bg-blue-50 border-blue-300 text-blue-800 shadow-xs'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {sub.label}
                    </button>
                  );
                })}
              </div>

              {/* Action Buttons per sub-tab */}
              <div className="flex flex-wrap items-center gap-2">
                {mapelSubTab === 'kbm' && (
                  <>
                    <button
                      type="button"
                      onClick={handlePrintKbmExcel}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Unduh Excel
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintKbmPdf}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm"
                    >
                      <Printer className="w-4 h-4" />
                      Cetak PDF Jurnal KBM
                    </button>
                  </>
                )}
                {mapelSubTab === 'nilai' && (
                  <>
                    <button
                      type="button"
                      onClick={handlePrintMapelGradesExcel}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Unduh Excel
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintMapelGradesPdf}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm"
                    >
                      <Printer className="w-4 h-4" />
                      Cetak PDF Nilai Mapel
                    </button>
                  </>
                )}
                {mapelSubTab === 'piket' && (
                  <>
                    <button
                      type="button"
                      onClick={handlePrintPicketExcel}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Unduh Excel
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintPicketPdf}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm"
                    >
                      <Printer className="w-4 h-4" />
                      Cetak PDF Jurnal Piket
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Filter Bar */}
            <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <Filter className="w-3.5 h-3.5" />
                <span>Filter:</span>
              </div>
              <select
                value={selectedTeacherId}
                onChange={(e) => setSelectedTeacherId(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 max-w-[220px]"
              >
                <option value="ALL">Semua Guru ({teachers.length})</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.teacherCode ? `[${t.teacherCode}] ` : ''}{t.name}
                  </option>
                ))}
              </select>

              {mapelSubTab !== 'piket' && (
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
                >
                  <option value="ALL">Semua Kelas</option>
                  {sortedClasses.map((c) => (
                    <option key={c.classId} value={c.classId}>
                      Kelas {c.classId}
                    </option>
                  ))}
                </select>
              )}

              {mapelSubTab === 'nilai' && (
                <select
                  value={selectedSubjectCode}
                  onChange={(e) => setSelectedSubjectCode(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 max-w-[200px]"
                >
                  <option value="ALL">Semua Mapel</option>
                  {subjects.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              )}

              {mapelSubTab === 'piket' && (
                <select
                  value={selectedPicketCategory}
                  onChange={(e) => setSelectedPicketCategory(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
                >
                  <option value="ALL">Semua Kategori Piket</option>
                  <option value="izin_siswa">Izin Keluar / Pulang</option>
                  <option value="pelanggaran_siswa">Pelanggaran Siswa</option>
                  <option value="kejadian_umum">Kejadian Umum</option>
                </select>
              )}

              {(mapelSubTab === 'kbm' || mapelSubTab === 'piket') && renderPeriodControls()}

              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari nama guru, siswa, materi, atau catatan..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>
            </div>

            {/* Table Content: KBM */}
            {mapelSubTab === 'kbm' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-900 text-white">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-10">No</th>
                      <th className="px-3 py-2.5">Tanggal &amp; Jam</th>
                      <th className="px-3 py-2.5">Guru Pengampu</th>
                      <th className="px-3 py-2.5 text-center">Kelas</th>
                      <th className="px-3 py-2.5">Mata Pelajaran</th>
                      <th className="px-3 py-2.5">Materi / Topik KBM</th>
                      <th className="px-3 py-2.5 text-center">Kehadiran (H/S/I/A)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredKbmSessions.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                          Belum ada serahan Jurnal KBM guru pada filter yang dipilih.
                        </td>
                      </tr>
                    ) : (
                      filteredKbmSessions.slice(0, 100).map((ses, idx) => {
                        const stat = summarizeAttendanceSession(ses);
                        return (
                          <tr key={ses.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2.5 text-center text-slate-500">{idx + 1}</td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <div className="font-semibold text-slate-800">{ses.date}</div>
                              <div className="text-[11px] text-slate-500">Jam Ke-{ses.period}</div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-medium text-slate-800">{ses.teacherName}</div>
                              <div className="text-[11px] text-slate-500">{ses.teacherCode}</div>
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-bold">
                                {ses.classId}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 font-medium text-slate-700">
                              {ses.subjectName || ses.subjectCode}
                            </td>
                            <td className="px-3 py-2.5 max-w-xs">
                              <div className="text-slate-800 line-clamp-2">{ses.topic || '-'}</div>
                              {ses.notes && (
                                <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                                  Catatan: {ses.notes}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center whitespace-nowrap">
                              <span className="font-semibold text-emerald-700">H:{stat.hadir}</span>{' '}
                              <span className="text-amber-600">S:{stat.sakit}</span>{' '}
                              <span className="text-blue-600">I:{stat.izin}</span>{' '}
                              <span className="text-rose-600">A:{stat.alpa}</span>
                              <div className="text-[11px] text-slate-500 font-semibold">{stat.pct}% Hadir</div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
                {filteredKbmSessions.length > 100 && (
                  <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-xs text-slate-500">
                    Menampilkan 100 dari {filteredKbmSessions.length} sesi. Seluruh {filteredKbmSessions.length} sesi akan tercetak lengkap di PDF/Excel.
                  </div>
                )}
              </div>
            )}

            {/* Table Content: Nilai Mapel */}
            {mapelSubTab === 'nilai' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-900 text-white">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-10">No</th>
                      <th className="px-3 py-2.5 text-center">Kelas</th>
                      <th className="px-3 py-2.5">Nama Siswa</th>
                      <th className="px-3 py-2.5">Mata Pelajaran</th>
                      <th className="px-3 py-2.5 text-center">Guru</th>
                      <th className="px-3 py-2.5 text-center">Tugas</th>
                      <th className="px-3 py-2.5 text-center">PH</th>
                      <th className="px-3 py-2.5 text-center">PTS</th>
                      <th className="px-3 py-2.5 text-center">PAS</th>
                      <th className="px-3 py-2.5 text-center">Akhir</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMapelGrades.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="px-4 py-10 text-center text-slate-500">
                          Belum ada serahan nilai mata pelajaran pada filter yang dipilih.
                        </td>
                      </tr>
                    ) : (
                      filteredMapelGrades.slice(0, 100).map((g, idx) => (
                        <tr key={g.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 text-center text-slate-500">{idx + 1}</td>
                          <td className="px-3 py-2 text-center font-bold text-blue-700">{g.classId}</td>
                          <td className="px-3 py-2 font-medium text-slate-800">{g.studentName}</td>
                          <td className="px-3 py-2 text-slate-700">{g.subjectName || g.subjectCode}</td>
                          <td className="px-3 py-2 text-center text-slate-500">{g.teacherCode || '-'}</td>
                          <td className="px-3 py-2 text-center">{g.scores?.tugas ?? '-'}</td>
                          <td className="px-3 py-2 text-center">{g.scores?.ph ?? '-'}</td>
                          <td className="px-3 py-2 text-center">{g.scores?.pts ?? '-'}</td>
                          <td className="px-3 py-2 text-center">{g.scores?.pas ?? '-'}</td>
                          <td className="px-3 py-2 text-center font-bold text-slate-900">
                            {g.finalScore} ({g.letterGrade})
                          </td>
                          <td className="px-3 py-2 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                g.status === 'Tuntas'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {g.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                {filteredMapelGrades.length > 100 && (
                  <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-xs text-slate-500">
                    Menampilkan 100 dari {filteredMapelGrades.length} nilai. Semua data akan tercetak lengkap di PDF/Excel.
                  </div>
                )}
              </div>
            )}

            {/* Table Content: Piket */}
            {mapelSubTab === 'piket' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-900 text-white">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-10">No</th>
                      <th className="px-3 py-2.5">Tanggal &amp; Jam</th>
                      <th className="px-3 py-2.5">Guru Piket</th>
                      <th className="px-3 py-2.5">Kategori</th>
                      <th className="px-3 py-2.5">Siswa &amp; Kelas</th>
                      <th className="px-3 py-2.5">Uraian &amp; Tindak Lanjut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPicketJournals.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                          Belum ada serahan catatan Jurnal Piket pada filter yang dipilih.
                        </td>
                      </tr>
                    ) : (
                      filteredPicketJournals.slice(0, 100).map((j, idx) => (
                        <tr key={j.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 text-center text-slate-500">{idx + 1}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <div className="font-semibold text-slate-800">{j.day}, {j.date}</div>
                            <div className="text-[11px] text-slate-500">{j.incidentTime} WIB · Shift {j.picketPeriod}</div>
                          </td>
                          <td className="px-3 py-2.5 font-medium text-slate-800">{j.teacherName}</td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                j.category === 'pelanggaran_siswa'
                                  ? 'bg-rose-50 text-rose-700'
                                  : j.category === 'izin_siswa'
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-blue-50 text-blue-700'
                              }`}
                            >
                              {j.category === 'izin_siswa'
                                ? j.leaveType || 'Izin Siswa'
                                : j.category === 'pelanggaran_siswa'
                                ? `Pelanggaran (+${j.violationPoints || 0})`
                                : 'Kejadian Umum'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            {j.studentName ? (
                              <div>
                                <div className="font-medium text-slate-800">{j.studentName}</div>
                                <div className="text-[11px] text-slate-500">Kelas {j.classId || '-'}</div>
                              </div>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 max-w-md">
                            <div className="text-slate-800">{j.description || j.leaveReason || j.violationType || '-'}</div>
                            {j.followUp && (
                              <div className="text-[11px] text-emerald-700 mt-0.5">
                                Tindak Lanjut: {j.followUp}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* TAB 2: SERAHAN WALI KELAS                                           */}
        {/* =================================================================== */}
        {mainTab === 'wali_kelas' && (
          <div className="p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'leger' as WalasSubTab, label: 'Leger Nilai Kelas', icon: Award },
                  { id: 'kehadiran' as WalasSubTab, label: 'Rekap Kehadiran Kelas', icon: ClipboardCheck },
                  { id: 'sikap' as WalasSubTab, label: `Penilaian Sikap (${attitudes.length})`, icon: Users },
                  { id: 'binaan_walas' as WalasSubTab, label: `Laporan Binaan Walas (${walasGuidanceBundle.summaries.length})`, icon: HeartHandshake },
                ].map((sub) => {
                  const Icon = sub.icon;
                  const active = walasSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setWalasSubTab(sub.id)}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
                        active
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800 shadow-xs'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {sub.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {walasSubTab === 'leger' && (
                  <>
                    <button
                      type="button"
                      onClick={handlePrintWalasLegerExcel}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Unduh Excel
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintWalasLegerPdf}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
                    >
                      <Printer className="w-4 h-4" />
                      Cetak PDF Leger {effectiveWalasClassId}
                    </button>
                  </>
                )}
                {walasSubTab === 'kehadiran' && (
                  <>
                    <button
                      type="button"
                      onClick={handlePrintWalasAttendanceExcel}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Unduh Excel
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintWalasAttendancePdf}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
                    >
                      <Printer className="w-4 h-4" />
                      Cetak PDF Kehadiran {effectiveWalasClassId}
                    </button>
                  </>
                )}
                {walasSubTab === 'sikap' && (
                  <>
                    <button
                      type="button"
                      onClick={handlePrintAttitudesExcel}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Unduh Excel
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintAttitudesPdf}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
                    >
                      <Printer className="w-4 h-4" />
                      Cetak PDF Penilaian Sikap
                    </button>
                  </>
                )}
                {walasSubTab === 'binaan_walas' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handlePrintGuidanceExcel('wali_kelas')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Unduh Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrintGuidancePdf('wali_kelas', null)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
                    >
                      <Printer className="w-4 h-4" />
                      Cetak PDF Binaan Walas
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Filter Bar Wali Kelas */}
            <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <Filter className="w-3.5 h-3.5" />
                <span>Filter:</span>
              </div>

              {(walasSubTab === 'leger' || walasSubTab === 'kehadiran') ? (
                <>
                  <select
                    value={effectiveWalasClassId}
                    onChange={(e) => setSelectedWalasClassId(e.target.value)}
                    className="px-3 py-1.5 text-xs font-semibold border border-emerald-300 rounded-lg bg-white text-slate-800"
                  >
                    {sortedClasses.map((c) => (
                      <option key={c.classId} value={c.classId}>
                        Kelas {c.classId} — Walas: {c.homeroomTeacherName || '-'}
                      </option>
                    ))}
                  </select>
                  {walasSubTab === 'kehadiran' && renderPeriodControls()}
                </>
              ) : (
                <select
                  value={selectedClassId}
                  onChange={(e) => {
                    setSelectedClassId(e.target.value);
                    setSelectedStudentId('ALL');
                  }}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
                >
                  <option value="ALL">Semua Kelas</option>
                  {sortedClasses.map((c) => (
                    <option key={c.classId} value={c.classId}>
                      Kelas {c.classId} ({c.homeroomTeacherName || '-'})
                    </option>
                  ))}
                </select>
              )}

              {walasSubTab === 'binaan_walas' && (
                <select
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 max-w-[220px]"
                >
                  <option value="ALL">Semua Siswa Melanggar</option>
                  {walasGuidanceBundle.summaries.map((s) => (
                    <option key={s.student.id} value={s.student.id}>
                      {s.student.name} ({s.student.classId} · {s.totalPoints} Poin)
                    </option>
                  ))}
                </select>
              )}

              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari nama siswa atau NIS..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>
            </div>

            {/* Wali Kelas: Leger */}
            {walasSubTab === 'leger' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-blue-950 text-white">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-10">No</th>
                      <th className="px-3 py-2.5 text-center">NIS</th>
                      <th className="px-3 py-2.5">Nama Siswa</th>
                      {legerDisplaySubjects.map((s) => (
                        <th key={s.code} className="px-2 py-2.5 text-center" title={s.name}>
                          {s.code}
                        </th>
                      ))}
                      <th className="px-3 py-2.5 text-center">Jumlah</th>
                      <th className="px-3 py-2.5 text-center">Rata-Rata</th>
                      <th className="px-3 py-2.5 text-center">Rank</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {legerRows.length === 0 ? (
                      <tr>
                        <td colSpan={legerDisplaySubjects.length + 6} className="px-4 py-10 text-center text-slate-500">
                          Belum ada data siswa pada kelas {effectiveWalasClassId}.
                        </td>
                      </tr>
                    ) : (
                      legerRows.map((row, idx) => (
                        <tr key={row.student.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 text-center text-slate-500">{idx + 1}</td>
                          <td className="px-3 py-2 text-center text-slate-600">{row.student.nis}</td>
                          <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">{row.student.name}</td>
                          {legerDisplaySubjects.map((s) => (
                            <td key={s.code} className="px-2 py-2 text-center text-slate-700">
                              {row.scoreByCode[s.code] ?? '-'}
                            </td>
                          ))}
                          <td className="px-3 py-2 text-center font-semibold text-slate-800">
                            {row.subjectCount > 0 ? row.total : '-'}
                          </td>
                          <td className="px-3 py-2 text-center font-bold text-blue-700">
                            {row.avg !== null ? row.avg : '-'}
                          </td>
                          <td className="px-3 py-2 text-center font-bold text-emerald-700">
                            {row.rank !== null ? `#${row.rank}` : '-'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Wali Kelas: Rekap Kehadiran */}
            {walasSubTab === 'kehadiran' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-blue-950 text-white">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-10">No</th>
                      <th className="px-3 py-2.5 text-center">NIS</th>
                      <th className="px-3 py-2.5">Nama Siswa</th>
                      <th className="px-3 py-2.5 text-center">Hadir</th>
                      <th className="px-3 py-2.5 text-center">Sakit</th>
                      <th className="px-3 py-2.5 text-center">Izin</th>
                      <th className="px-3 py-2.5 text-center">Alpa</th>
                      <th className="px-3 py-2.5 text-center">Persentase</th>
                      <th className="px-3 py-2.5 text-center">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {walasAttendanceRows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                          Belum ada data siswa pada kelas {effectiveWalasClassId}.
                        </td>
                      </tr>
                    ) : (
                      walasAttendanceRows.map((row, idx) => (
                        <tr key={row.student.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 text-center text-slate-500">{idx + 1}</td>
                          <td className="px-3 py-2 text-center text-slate-600">{row.student.nis}</td>
                          <td className="px-3 py-2 font-medium text-slate-800">{row.student.name}</td>
                          <td className="px-3 py-2 text-center font-semibold text-emerald-700">{row.hadir}</td>
                          <td className="px-3 py-2 text-center text-amber-700">{row.sakit}</td>
                          <td className="px-3 py-2 text-center text-blue-700">{row.izin}</td>
                          <td className="px-3 py-2 text-center font-semibold text-rose-700">{row.alpa}</td>
                          <td className="px-3 py-2 text-center font-bold text-slate-900">
                            {row.pct !== null ? `${row.pct}%` : '-'}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                row.total === 0
                                  ? 'bg-slate-100 text-slate-500'
                                  : row.alpa >= 3
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {row.total === 0 ? 'Belum Ada Sesi' : row.alpa >= 3 ? 'Perlu Pembinaan' : 'Baik'}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Wali Kelas: Penilaian Sikap */}
            {walasSubTab === 'sikap' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-indigo-950 text-white">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-10">No</th>
                      <th className="px-3 py-2.5">Tanggal</th>
                      <th className="px-3 py-2.5 text-center">Kelas</th>
                      <th className="px-3 py-2.5">Nama Siswa</th>
                      <th className="px-3 py-2.5">Penilai</th>
                      <th className="px-2 py-2.5 text-center">Dis</th>
                      <th className="px-2 py-2.5 text-center">TJ</th>
                      <th className="px-2 py-2.5 text-center">Jjr</th>
                      <th className="px-2 py-2.5 text-center">KS</th>
                      <th className="px-2 py-2.5 text-center">Snt</th>
                      <th className="px-2 py-2.5 text-center">Pdl</th>
                      <th className="px-2 py-2.5 text-center">Akt</th>
                      <th className="px-3 py-2.5">Catatan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAttitudes.length === 0 ? (
                      <tr>
                        <td colSpan={13} className="px-4 py-10 text-center text-slate-500">
                          Belum ada serahan penilaian sikap pada filter yang dipilih.
                        </td>
                      </tr>
                    ) : (
                      filteredAttitudes.map((a, idx) => (
                        <tr key={a.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 text-center text-slate-500">{idx + 1}</td>
                          <td className="px-3 py-2 whitespace-nowrap text-slate-600">{a.date}</td>
                          <td className="px-3 py-2 text-center font-bold text-indigo-700">{a.classId}</td>
                          <td className="px-3 py-2 font-medium text-slate-800">{a.studentName}</td>
                          <td className="px-3 py-2 text-slate-600">
                            <div>{a.evaluatorName}</div>
                            <div className="text-[11px] text-slate-400">{a.evaluatorRole}</div>
                          </td>
                          <td className="px-2 py-2 text-center font-bold">{a.discipline}</td>
                          <td className="px-2 py-2 text-center font-bold">{a.responsibility}</td>
                          <td className="px-2 py-2 text-center font-bold">{a.honesty}</td>
                          <td className="px-2 py-2 text-center font-bold">{a.cooperation}</td>
                          <td className="px-2 py-2 text-center font-bold">{a.politeness}</td>
                          <td className="px-2 py-2 text-center font-bold">{a.care}</td>
                          <td className="px-2 py-2 text-center font-bold">{a.activeness}</td>
                          <td className="px-3 py-2 max-w-xs text-slate-600">{a.notes || '-'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Wali Kelas: Laporan Binaan Walas */}
            {walasSubTab === 'binaan_walas' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-blue-950 text-white">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-10">No</th>
                      <th className="px-3 py-2.5">Siswa &amp; NIS</th>
                      <th className="px-3 py-2.5 text-center">Kelas</th>
                      <th className="px-3 py-2.5">Wali Kelas</th>
                      <th className="px-3 py-2.5 text-center">Kasus</th>
                      <th className="px-3 py-2.5 text-center">Total Poin</th>
                      <th className="px-3 py-2.5 text-center">Pembina</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-center">Cetak Individu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {walasGuidanceBundle.summaries.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                          Tidak ada data siswa binaan pelanggaran pada filter yang dipilih.
                        </td>
                      </tr>
                    ) : (
                      walasGuidanceBundle.summaries.map((item, idx) => (
                        <tr key={item.student.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 text-center text-slate-500">{idx + 1}</td>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-slate-800">{item.student.name}</div>
                            <div className="text-[11px] text-slate-500">NIS: {item.student.nis}</div>
                          </td>
                          <td className="px-3 py-2.5 text-center font-bold text-blue-700">{item.student.classId}</td>
                          <td className="px-3 py-2.5 text-slate-700">{item.homeroomTeacherName}</td>
                          <td className="px-3 py-2.5 text-center font-semibold">{item.totalViolations}x</td>
                          <td className="px-3 py-2.5 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full font-bold ${
                                item.totalPoints > 30
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {item.totalPoints} Poin
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-center font-medium text-slate-700">
                            {item.guidanceByLabel}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">{item.statusLabel}</td>
                          <td className="px-3 py-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => handlePrintGuidancePdf('wali_kelas', item.student)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                              PDF
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* TAB 3: SERAHAN GURU BK                                              */}
        {/* =================================================================== */}
        {mainTab === 'guru_bk' && (
          <div className="p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'binaan_bk' as BkSubTab, label: `Akumulasi Binaan BK (${bkGuidanceBundle.summaries.length})`, icon: HeartHandshake },
                  { id: 'konseling' as BkSubTab, label: `Sesi Konseling BK (${counselingRecords.length})`, icon: ShieldAlert },
                  { id: 'pelanggaran' as BkSubTab, label: `Pelanggaran & Prioritas (${violations.length})`, icon: AlertTriangle },
                ].map((sub) => {
                  const Icon = sub.icon;
                  const active = bkSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setBkSubTab(sub.id)}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
                        active
                          ? 'bg-rose-50 border-rose-300 text-rose-800 shadow-xs'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {sub.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {bkSubTab === 'binaan_bk' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handlePrintGuidanceExcel('guru_bk')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Unduh Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrintGuidancePdf('guru_bk', null)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-sm"
                    >
                      <Printer className="w-4 h-4" />
                      Cetak PDF Binaan BK
                    </button>
                  </>
                )}
                {bkSubTab === 'konseling' && (
                  <>
                    <button
                      type="button"
                      onClick={handlePrintCounselingExcel}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Unduh Excel
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintCounselingPdf}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-sm"
                    >
                      <Printer className="w-4 h-4" />
                      Cetak PDF Konseling BK
                    </button>
                  </>
                )}
                {bkSubTab === 'pelanggaran' && (
                  <>
                    <button
                      type="button"
                      onClick={handlePrintViolationsExcel}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Unduh Excel
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintViolationsPdf}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-sm"
                    >
                      <Printer className="w-4 h-4" />
                      Cetak PDF Pelanggaran
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Filter Bar Guru BK */}
            <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <Filter className="w-3.5 h-3.5" />
                <span>Filter:</span>
              </div>

              <select
                value={selectedBkCounselorId}
                onChange={(e) => setSelectedBkCounselorId(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 max-w-[220px]"
              >
                <option value="ALL">Semua Guru BK ({bkTeachers.length})</option>
                {bkTeachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>

              <select
                value={selectedClassId}
                onChange={(e) => {
                  setSelectedClassId(e.target.value);
                  setSelectedStudentId('ALL');
                }}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
              >
                <option value="ALL">Semua Kelas</option>
                {sortedClasses.map((c) => (
                  <option key={c.classId} value={c.classId}>
                    Kelas {c.classId}
                  </option>
                ))}
              </select>

              {bkSubTab === 'konseling' && (
                <select
                  value={selectedBkStatus}
                  onChange={(e) => setSelectedBkStatus(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
                >
                  <option value="ALL">Semua Status</option>
                  <option value="Belum Ditangani">Belum Ditangani</option>
                  <option value="Sedang Dalam Pembinaan">Sedang Dalam Pembinaan</option>
                  <option value="Monitoring">Monitoring</option>
                  <option value="Selesai">Selesai</option>
                </select>
              )}

              {bkSubTab === 'pelanggaran' && (
                <select
                  value={selectedViolationCategory}
                  onChange={(e) => setSelectedViolationCategory(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
                >
                  <option value="ALL">Semua Kategori</option>
                  <option value="Ringan">Ringan</option>
                  <option value="Sedang">Sedang</option>
                  <option value="Berat">Berat</option>
                </select>
              )}

              {(bkSubTab === 'binaan_bk' || bkSubTab === 'pelanggaran') && (
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyPriorityBk}
                    onChange={(e) => setOnlyPriorityBk(e.target.checked)}
                    className="rounded border-rose-300 text-rose-600"
                  />
                  Prioritas BK (&gt;30 Poin)
                </label>
              )}

              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari nama siswa, masalah, atau guru BK..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-rose-500/30"
                />
              </div>
            </div>

            {/* BK: Akumulasi Binaan BK */}
            {bkSubTab === 'binaan_bk' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-rose-950 text-white">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-10">No</th>
                      <th className="px-3 py-2.5">Siswa &amp; NIS</th>
                      <th className="px-3 py-2.5 text-center">Kelas</th>
                      <th className="px-3 py-2.5 text-center">Kasus</th>
                      <th className="px-3 py-2.5 text-center">Akumulasi Poin</th>
                      <th className="px-3 py-2.5 text-center">Sesi BK</th>
                      <th className="px-3 py-2.5 text-center">Pembina</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-center">Cetak Individu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bkGuidanceBundle.summaries.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                          Tidak ada data binaan BK pada filter yang dipilih.
                        </td>
                      </tr>
                    ) : (
                      bkGuidanceBundle.summaries.map((item, idx) => (
                        <tr key={item.student.id} className="hover:bg-rose-50/40">
                          <td className="px-3 py-2.5 text-center text-slate-500">{idx + 1}</td>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-slate-800">{item.student.name}</div>
                            <div className="text-[11px] text-slate-500">NIS: {item.student.nis}</div>
                          </td>
                          <td className="px-3 py-2.5 text-center font-bold text-rose-700">{item.student.classId}</td>
                          <td className="px-3 py-2.5 text-center font-semibold">{item.totalViolations}x</td>
                          <td className="px-3 py-2.5 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full font-bold ${
                                item.totalPoints > 30
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {item.totalPoints} Poin
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-center font-semibold text-slate-700">
                            {item.bkGuidedCount} sesi
                          </td>
                          <td className="px-3 py-2.5 text-center text-slate-700">{item.guidanceByLabel}</td>
                          <td className="px-3 py-2.5 text-slate-600">{item.statusLabel}</td>
                          <td className="px-3 py-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => handlePrintGuidancePdf('guru_bk', item.student)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                              PDF
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* BK: Sesi Konseling */}
            {bkSubTab === 'konseling' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-rose-950 text-white">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-10">No</th>
                      <th className="px-3 py-2.5">Tanggal</th>
                      <th className="px-3 py-2.5">Siswa &amp; Poin</th>
                      <th className="px-3 py-2.5">Guru BK</th>
                      <th className="px-3 py-2.5">Identifikasi Masalah</th>
                      <th className="px-3 py-2.5">Metode &amp; Hasil</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredCounselingRecords.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                          Belum ada serahan sesi konseling BK pada filter yang dipilih.
                        </td>
                      </tr>
                    ) : (
                      filteredCounselingRecords.map((c, idx) => (
                        <tr key={c.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 text-center text-slate-500">{idx + 1}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">{c.date}</td>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-slate-800">{c.studentName}</div>
                            <div className="text-[11px] text-rose-600 font-semibold">
                              Kelas {c.classId} · {c.totalPoints} Poin
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">{c.counselorName}</td>
                          <td className="px-3 py-2.5 max-w-xs text-slate-700">{c.identifiedProblem}</td>
                          <td className="px-3 py-2.5 max-w-sm">
                            <div className="font-medium text-slate-800">{c.counselingMethod}</div>
                            <div className="text-[11px] text-slate-600 mt-0.5">{c.counselingResult}</div>
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                c.status === 'Selesai'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : c.status === 'Sedang Dalam Pembinaan'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {c.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* BK: Pelanggaran */}
            {bkSubTab === 'pelanggaran' && (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-rose-950 text-white">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-10">No</th>
                      <th className="px-3 py-2.5">Tanggal</th>
                      <th className="px-3 py-2.5 text-center">Kelas</th>
                      <th className="px-3 py-2.5">Nama Siswa</th>
                      <th className="px-3 py-2.5 text-center">Kategori</th>
                      <th className="px-3 py-2.5">Jenis Pelanggaran</th>
                      <th className="px-3 py-2.5 text-center">Poin</th>
                      <th className="px-3 py-2.5">Pelapor</th>
                      <th className="px-3 py-2.5">Tindak Lanjut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredViolations.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                          Tidak ada catatan pelanggaran pada filter yang dipilih.
                        </td>
                      </tr>
                    ) : (
                      filteredViolations.map((v, idx) => (
                        <tr key={v.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 text-center text-slate-500">{idx + 1}</td>
                          <td className="px-3 py-2 whitespace-nowrap text-slate-600">{v.date}</td>
                          <td className="px-3 py-2 text-center font-bold text-rose-700">{v.classId}</td>
                          <td className="px-3 py-2 font-medium text-slate-800">{v.studentName}</td>
                          <td className="px-3 py-2 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                v.category === 'Berat'
                                  ? 'bg-rose-100 text-rose-700'
                                  : v.category === 'Sedang'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {v.category}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-800">{v.violationType || v.violationName}</td>
                          <td className="px-3 py-2 text-center font-bold text-rose-700">+{v.points}</td>
                          <td className="px-3 py-2 text-slate-600">{v.reporterName}</td>
                          <td className="px-3 py-2 text-slate-600 max-w-xs">{v.followUp || v.status || 'Tercatat'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* TAB 4: REKAP TERPADU SEKOLAH                                        */}
        {/* =================================================================== */}
        {mainTab === 'rekap_sekolah' && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(['ALL', '7', '8', '9'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setSelectedGradeFilter(lvl)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                      selectedGradeFilter === lvl
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {lvl === 'ALL' ? 'Semua Rombel' : `Kelas ${lvl}`}
                  </button>
                ))}
                <div className="relative min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Cari kelas atau wali kelas..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintSchoolSummaryExcel}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Unduh Excel
                </button>
                <button
                  type="button"
                  onClick={handlePrintSchoolSummaryPdf}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-sm"
                >
                  <Printer className="w-4 h-4" />
                  Cetak PDF Rekap Sekolah
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-900 text-white">
                  <tr>
                    <th className="px-3 py-2.5 text-center w-10">No</th>
                    <th className="px-3 py-2.5 text-center">Kelas</th>
                    <th className="px-3 py-2.5">Wali Kelas</th>
                    <th className="px-3 py-2.5 text-center">Siswa</th>
                    <th className="px-3 py-2.5 text-center">Jurnal KBM</th>
                    <th className="px-3 py-2.5 text-center">Nilai Mapel</th>
                    <th className="px-3 py-2.5 text-center">Sikap</th>
                    <th className="px-3 py-2.5 text-center">Pelanggaran</th>
                    <th className="px-3 py-2.5 text-center">Prioritas BK</th>
                    <th className="px-3 py-2.5 text-center">Konseling BK</th>
                    <th className="px-3 py-2.5 text-center">Piket</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {schoolSummaryMatrix.map((row, idx) => (
                    <tr key={row.classId} className="hover:bg-slate-50">
                      <td className="px-3 py-2 text-center text-slate-500">{idx + 1}</td>
                      <td className="px-3 py-2 text-center font-bold text-blue-800">{row.classId}</td>
                      <td className="px-3 py-2 font-medium text-slate-800">{row.homeroomTeacher}</td>
                      <td className="px-3 py-2 text-center font-semibold">{row.studentCount}</td>
                      <td className="px-3 py-2 text-center text-blue-700 font-semibold">{row.kbmSessions}</td>
                      <td className="px-3 py-2 text-center text-indigo-700 font-semibold">{row.gradedEntries}</td>
                      <td className="px-3 py-2 text-center text-emerald-700 font-semibold">{row.attitudeCount}</td>
                      <td className="px-3 py-2 text-center text-amber-700 font-semibold">{row.violationCount}</td>
                      <td className="px-3 py-2 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold ${
                            row.priorityBkCount > 0 ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {row.priorityBkCount}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-center text-rose-700 font-semibold">{row.counselingCount}</td>
                      <td className="px-3 py-2 text-center text-slate-700">{row.picketReportCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
