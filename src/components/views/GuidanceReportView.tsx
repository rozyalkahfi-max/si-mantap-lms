import React, { useMemo, useState } from 'react';
import {
  FileDown,
  FileText,
  ShieldAlert,
  HeartHandshake,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  Filter,
  UserCheck,
  Users,
  Info,
  X,
  ClipboardCheck,
  Search,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { CounselingStatus, ViolationRecord } from '../../types';
import { isTeacherBK } from '../../utils/storage';
import { resolveTeacherProfile } from '../../utils/teacherScheduleHelper';
import {
  AccumulatedStudentGuidance,
  GuidanceEntryRow,
  buildGuidanceNarrative,
  downloadGuidanceReportPdf,
  formatIndonesianDate,
} from '../../utils/guidanceReportPdf';

interface GuidanceReportViewProps {
  mode: 'wali_kelas' | 'guru_bk';
}

export const GuidanceReportView: React.FC<GuidanceReportViewProps> = ({ mode }) => {
  const {
    students,
    teachers,
    classes,
    violations,
    counselingRecords,
    settings,
    updateViolation,
    addCounselingRecord,
    getBKAssignedClasses,
    getBKAssignedStudents,
  } = useSchool();
  const { currentUser, activeRole } = useAuth();
  const isAdmin = activeRole === 'admin_operator';

  const isWalas = mode === 'wali_kelas';

  // Resolve Wali Kelas class strictly
  const teacherProfile = useMemo(
    () => resolveTeacherProfile(currentUser, teachers),
    [currentUser, teachers]
  );

  const walasClassRoom = useMemo(() => {
    if (!isWalas) return undefined;
    return (
      classes.find((c) => c.classId === currentUser?.classId) ||
      classes.find(
        (c) =>
          (teacherProfile.teacherCode && c.homeroomTeacherId === teacherProfile.teacherCode) ||
          (teacherProfile.teacher?.id && c.homeroomTeacherId === teacherProfile.teacher.id) ||
          (currentUser?.username && c.homeroomTeacherId === currentUser.username) ||
          (teacherProfile.teacherName &&
            c.homeroomTeacherName?.toLowerCase().trim() ===
              teacherProfile.teacherName.toLowerCase().trim())
      ) ||
      (teacherProfile.teacher?.classId
        ? classes.find((c) => c.classId === teacherProfile.teacher?.classId)
        : undefined)
    );
  }, [isWalas, classes, currentUser, teacherProfile]);

  const walasClassId = walasClassRoom?.classId || '';

  // Resolve Guru BK assigned classes & students strictly
  const currentCounselor = useMemo(() => {
    if (isWalas) return undefined;
    const strippedId = (currentUser?.id || '').replace(/^USR_/, '');
    return teachers.find(
      (t) =>
        isTeacherBK(t) &&
        (t.name.toLowerCase() === currentUser?.name.toLowerCase() ||
          t.username.toLowerCase() === currentUser?.username.toLowerCase() ||
          t.id === currentUser?.id ||
          t.id === strippedId ||
          (currentUser?.teacherCode &&
            (t.teacherCode === currentUser.teacherCode || t.code === currentUser.teacherCode)))
    );
  }, [isWalas, teachers, currentUser]);

  const bkIdentifier =
    currentCounselor?.id ||
    currentUser?.teacherCode ||
    currentUser?.username ||
    currentUser?.name ||
    '';

  const myBkClasses = useMemo(
    () => (!isWalas ? getBKAssignedClasses(bkIdentifier) : []),
    [isWalas, getBKAssignedClasses, bkIdentifier]
  );
  const myBkStudents = useMemo(
    () => (!isWalas ? getBKAssignedStudents(bkIdentifier) : []),
    [isWalas, getBKAssignedStudents, bkIdentifier]
  );

  // Filters
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('ALL');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'GUIDED' | 'UNGUIDED' | 'PRIORITY_BK'
  >('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'chronological' | 'accumulated'>('chronological');

  // Toast / notification banner
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4500);
  };

  // Quick guidance recording modal (directly synced to SchoolContext)
  const [guidanceModalViolation, setGuidanceModalViolation] = useState<ViolationRecord | null>(
    null
  );
  const [walasApproach, setWalasApproach] = useState(
    'Pembinaan Pribadi & Pengarahan Tata Tertib'
  );
  const [guidanceNotes, setGuidanceNotes] = useState('');
  const [bkMethod, setBkMethod] = useState(
    'Konseling Individual & Kontrak Perilaku'
  );
  const [bkResult, setBkResult] = useState('');
  const [bkActionPlan, setBkActionPlan] = useState('');
  const [bkStatus, setBkStatus] = useState<CounselingStatus>('Sedang Dalam Pembinaan');

  // Scoped students list
  const scopedStudents = useMemo(() => {
    if (isWalas) {
      return walasClassId ? students.filter((s) => s.classId === walasClassId) : [];
    }
    if (myBkStudents.length > 0) {
      return myBkStudents;
    }
    if (myBkClasses.length > 0) {
      const clsSet = new Set(myBkClasses);
      return students.filter((s) => clsSet.has(s.classId));
    }
    return students;
  }, [isWalas, walasClassId, students, myBkStudents, myBkClasses]);

  const scopedStudentMap = useMemo(() => {
    const map = new Map<string, (typeof scopedStudents)[number]>();
    scopedStudents.forEach((s) => map.set(s.id, s));
    return map;
  }, [scopedStudents]);

  const bkAvailableClasses = useMemo(() => {
    if (isWalas) return [];
    if (myBkClasses.length > 0) {
      return classes.filter((c) => myBkClasses.includes(c.classId));
    }
    return classes;
  }, [isWalas, myBkClasses, classes]);

  // Helper to get homeroom teacher name for a class
  const getHomeroomName = (classId: string): string => {
    const cls = classes.find((c) => c.classId === classId);
    return cls?.homeroomTeacherName || cls?.homeroomTeacher || 'Wali Kelas';
  };

  // Build full chronological entries & student accumulated summaries within role scope
  const { allViolatingStudents, filteredStudentSummaries, filteredChronologicalEntries, filteredCounselingSessions } =
    useMemo(() => {
      // 1. Filter violations strictly to role scope
      const scopedViolations = violations.filter((v) => {
        if (!scopedStudentMap.has(v.studentId)) return false;
        if (!isWalas && selectedClassFilter !== 'ALL' && v.classId !== selectedClassFilter) {
          return false;
        }
        return true;
      });

      // Students in scope who have at least 1 violation (for student dropdown)
      const violatingIds = new Set(scopedViolations.map((v) => v.studentId));
      const violatingList = scopedStudents
        .filter((s) => violatingIds.has(s.id))
        .sort((a, b) => a.name.localeCompare(b.name));

      // Apply date & student & search filters to violations
      const matchedViolations = scopedViolations
        .filter((v) => {
          if (selectedStudentId !== 'ALL' && v.studentId !== selectedStudentId) return false;
          if (dateFrom && v.date < dateFrom) return false;
          if (dateTo && v.date > dateTo) return false;
          if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            const match =
              v.studentName.toLowerCase().includes(q) ||
              v.classId.toLowerCase().includes(q) ||
              v.violationType.toLowerCase().includes(q) ||
              (v.followUp || '').toLowerCase().includes(q) ||
              (v.notes || '').toLowerCase().includes(q);
            if (!match) return false;
          }
          return true;
        })
        .sort((a, b) => a.date.localeCompare(b.date));

      // Group counseling by studentId
      const counselingByStudent = new Map<string, typeof counselingRecords>();
      counselingRecords.forEach((c) => {
        if (!scopedStudentMap.has(c.studentId)) return;
        const list = counselingByStudent.get(c.studentId) || [];
        list.push(c);
        counselingByStudent.set(c.studentId, list);
      });

      // Compute running cumulative points per student
      const runningPointsMap = new Map<string, number>();

      const rawChronoEntries: GuidanceEntryRow[] = matchedViolations.map((v) => {
        const student = scopedStudentMap.get(v.studentId)!;
        const prevPts = runningPointsMap.get(v.studentId) || 0;
        const cumulativePoints = prevPts + v.points;
        runningPointsMap.set(v.studentId, cumulativePoints);

        const stCounselings = (counselingByStudent.get(v.studentId) || []).sort((a, b) =>
          b.date.localeCompare(a.date)
        );
        const latestBk = stCounselings[0];

        const hasWalasGuidance = Boolean(
          (v.followUp && v.followUp.trim().length > 0) ||
            (v.notes && v.notes.toLowerCase().includes('binaan walas'))
        );
        const hasBkGuidance = stCounselings.length > 0;

        let guidanceBy: GuidanceEntryRow['guidanceBy'] = 'Belum Dibina';
        let guidanceOfficerName = '';
        let guidanceDetail = '';

        const homeroomName = getHomeroomName(v.classId);

        if (hasWalasGuidance && hasBkGuidance) {
          guidanceBy = 'Wali Kelas & Guru BK';
          guidanceOfficerName = `${homeroomName} & ${latestBk.counselorName}`;
          guidanceDetail = `Walas: ${v.followUp || v.notes || 'Sudah dibina'} | BK: ${latestBk.counselingMethod} (${latestBk.status})`;
        } else if (hasBkGuidance) {
          guidanceBy = 'Guru BK';
          guidanceOfficerName = latestBk.counselorName;
          guidanceDetail = `${latestBk.counselingMethod}${latestBk.counselingResult ? ` — Hasil: ${latestBk.counselingResult}` : ''} (${latestBk.status})`;
        } else if (hasWalasGuidance) {
          guidanceBy = 'Wali Kelas';
          guidanceOfficerName = homeroomName;
          guidanceDetail = v.followUp || v.notes || 'Telah dibina oleh Wali Kelas';
        }

        const narrativeText = buildGuidanceNarrative({
          date: v.date,
          studentName: student.name,
          classId: student.classId,
          violationType: v.violationType,
          category: v.category,
          points: v.points,
          guidanceBy,
          guidanceOfficerName,
          guidanceDetail,
        });

        return {
          id: v.id,
          date: v.date,
          student,
          violation: v,
          cumulativePoints,
          guidanceBy,
          guidanceOfficerName,
          guidanceDetail,
          narrativeText,
          isGuided: guidanceBy !== 'Belum Dibina',
        };
      });

      // Build accumulated per-student summary
      const byStudent = new Map<string, GuidanceEntryRow[]>();
      rawChronoEntries.forEach((entry) => {
        const list = byStudent.get(entry.student.id) || [];
        list.push(entry);
        byStudent.set(entry.student.id, list);
      });

      let summaries: AccumulatedStudentGuidance[] = Array.from(byStudent.entries()).map(
        ([sid, entries]) => {
          const student = scopedStudentMap.get(sid)!;
          const stViolations = entries.map((e) => e.violation);
          const stCounselings = counselingByStudent.get(sid) || [];
          const totalPoints = stViolations.reduce((sum, item) => sum + item.points, 0);

          const walasGuidedCount = entries.filter(
            (e) => e.guidanceBy === 'Wali Kelas' || e.guidanceBy === 'Wali Kelas & Guru BK'
          ).length;
          const bkGuidedCount = stCounselings.length;

          let guidanceByLabel: AccumulatedStudentGuidance['guidanceByLabel'] = 'Belum Dibina';
          if (walasGuidedCount > 0 && bkGuidedCount > 0) {
            guidanceByLabel = 'Wali Kelas & Guru BK';
          } else if (bkGuidedCount > 0) {
            guidanceByLabel = 'Guru BK';
          } else if (walasGuidedCount > 0) {
            guidanceByLabel = 'Wali Kelas';
          }

          let statusLabel = 'Menunggu Binaan';
          if (bkGuidedCount > 0) {
            const latest = [...stCounselings].sort((a, b) => b.date.localeCompare(a.date))[0];
            statusLabel = `BK: ${latest.status}`;
          } else if (walasGuidedCount > 0) {
            statusLabel =
              totalPoints > 30
                ? 'Dibina Walas (Perlu Eskalasi BK)'
                : walasGuidedCount === entries.length
                ? 'Tuntas Dibina Walas'
                : `Dibina Walas (${walasGuidedCount}/${entries.length} Kasus)`;
          } else if (totalPoints > 30) {
            statusLabel = 'Prioritas BK (Belum Dibina)';
          }

          return {
            student,
            violations: stViolations,
            counselings: stCounselings,
            totalViolations: stViolations.length,
            totalPoints,
            walasGuidedCount,
            bkGuidedCount,
            guidanceByLabel,
            statusLabel,
            homeroomTeacherName: getHomeroomName(student.classId),
          };
        }
      );

      // Apply status filter to both summaries and chronological entries
      let chronoFiltered = rawChronoEntries;
      if (statusFilter === 'GUIDED') {
        chronoFiltered = rawChronoEntries.filter((e) => e.isGuided);
        summaries = summaries.filter((s) => s.guidanceByLabel !== 'Belum Dibina');
      } else if (statusFilter === 'UNGUIDED') {
        chronoFiltered = rawChronoEntries.filter((e) => !e.isGuided);
        summaries = summaries.filter((s) => s.guidanceByLabel === 'Belum Dibina');
      } else if (statusFilter === 'PRIORITY_BK') {
        const prioIds = new Set(summaries.filter((s) => s.totalPoints > 30).map((s) => s.student.id));
        summaries = summaries.filter((s) => prioIds.has(s.student.id));
        chronoFiltered = rawChronoEntries.filter((e) => prioIds.has(e.student.id));
      }

      summaries.sort((a, b) => b.totalPoints - a.totalPoints);

      // Counseling sessions relevant to the filtered students
      const includedStudentIds = new Set(summaries.map((s) => s.student.id));
      const matchedCounselings = counselingRecords
        .filter((c) => {
          if (!includedStudentIds.has(c.studentId)) return false;
          if (dateFrom && c.date < dateFrom) return false;
          if (dateTo && c.date > dateTo) return false;
          return true;
        })
        .sort((a, b) => b.date.localeCompare(a.date));

      return {
        allViolatingStudents: violatingList,
        filteredStudentSummaries: summaries,
        filteredChronologicalEntries: chronoFiltered,
        filteredCounselingSessions: matchedCounselings,
      };
    }, [
      violations,
      counselingRecords,
      scopedStudentMap,
      scopedStudents,
      isWalas,
      selectedClassFilter,
      selectedStudentId,
      dateFrom,
      dateTo,
      searchQuery,
      statusFilter,
      classes,
    ]);

  // Period label for PDF header
  const periodLabel = useMemo(() => {
    if (dateFrom && dateTo) {
      return `${formatIndonesianDate(dateFrom)} s.d. ${formatIndonesianDate(dateTo)}`;
    }
    if (dateFrom) {
      return `Mulai ${formatIndonesianDate(dateFrom)}`;
    }
    if (dateTo) {
      return `Sampai ${formatIndonesianDate(dateTo)}`;
    }
    return `Semester ${settings.activeSemester} TA ${settings.activeAcademicYear}`;
  }, [dateFrom, dateTo, settings]);

  // Officer metadata for PDF signature block
  const officerInfo = useMemo(() => {
    if (isWalas) {
      const nip =
        teacherProfile.teacher?.nip ||
        teachers.find((t) => t.name === walasClassRoom?.homeroomTeacherName)?.nip ||
        '-';
      return {
        title: `Wali Kelas ${walasClassId}`,
        name: currentUser?.name || walasClassRoom?.homeroomTeacherName || 'Wali Kelas',
        nip,
        scopeLabel: `Kelas ${walasClassId}`,
      };
    }

    const nip = currentCounselor?.nip || teacherProfile.teacher?.nip || '-';
    const scopeLabel =
      selectedClassFilter !== 'ALL'
        ? `Kelas Binaan BK ${selectedClassFilter}`
        : myBkClasses.length > 0
        ? `Rombel Binaan BK (${myBkClasses.join(', ')})`
        : 'Seluruh Siswa Binaan BK';

    return {
      title: 'Guru Bimbingan Konseling (BK)',
      name: currentUser?.name || currentCounselor?.name || 'Guru BK',
      nip,
      scopeLabel,
    };
  }, [
    isWalas,
    teacherProfile,
    teachers,
    walasClassRoom,
    walasClassId,
    currentUser,
    currentCounselor,
    selectedClassFilter,
    myBkClasses,
  ]);

  // Download full accumulated PDF
  const handleDownloadAccumulatedPdf = () => {
    const selectedStudentObj =
      selectedStudentId !== 'ALL'
        ? scopedStudentMap.get(selectedStudentId) || null
        : null;

    const fileName = downloadGuidanceReportPdf({
      roleType: mode,
      reportMode: selectedStudentObj ? 'individual' : 'accumulated',
      settings,
      scopeLabel: officerInfo.scopeLabel,
      periodLabel,
      officerTitle: officerInfo.title,
      officerName: officerInfo.name,
      officerNip: officerInfo.nip,
      studentSummaries: filteredStudentSummaries,
      chronologicalEntries: filteredChronologicalEntries,
      counselingSessions: filteredCounselingSessions,
      targetStudent: selectedStudentObj,
    });

    showToast(`Laporan PDF berhasil diunduh: ${fileName}`);
  };

  // Download single-student accumulated PDF
  const handleDownloadStudentPdf = (studentSummary: AccumulatedStudentGuidance) => {
    const studentEntries = filteredChronologicalEntries.filter(
      (e) => e.student.id === studentSummary.student.id
    );
    const studentCounselings = filteredCounselingSessions.filter(
      (c) => c.studentId === studentSummary.student.id
    );

    const fileName = downloadGuidanceReportPdf({
      roleType: mode,
      reportMode: 'individual',
      settings,
      scopeLabel: `Kelas ${studentSummary.student.classId} · ${studentSummary.student.name}`,
      periodLabel,
      officerTitle: officerInfo.title,
      officerName: officerInfo.name,
      officerNip: officerInfo.nip,
      studentSummaries: [studentSummary],
      chronologicalEntries: studentEntries,
      counselingSessions: studentCounselings,
      targetStudent: studentSummary.student,
    });

    showToast(`Laporan PDF individu ${studentSummary.student.name} diunduh: ${fileName}`);
  };

  // Open quick guidance modal
  const handleOpenGuidanceModal = (entry: GuidanceEntryRow) => {
    setGuidanceModalViolation(entry.violation);
    if (isWalas) {
      setWalasApproach('Pembinaan Pribadi & Pengarahan Tata Tertib');
      setGuidanceNotes(entry.violation.followUp || '');
    } else {
      setBkMethod('Konseling Individual & Kontrak Perilaku');
      setBkResult('');
      setBkActionPlan('');
      setBkStatus('Sedang Dalam Pembinaan');
    }
  };

  const handleSaveQuickGuidance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!guidanceModalViolation) return;

    if (isWalas) {
      const noteText =
        guidanceNotes.trim() ||
        'Siswa menyadari pelanggaran dan berkomitmen menaati tata tertib sekolah.';
      updateViolation(guidanceModalViolation.id, {
        followUp: `Telah dibina oleh Wali Kelas (${walasApproach}). Catatan: "${noteText}".`,
        notes: `${
          guidanceModalViolation.notes ? guidanceModalViolation.notes + ' | ' : ''
        }Binaan Walas (${new Date().toLocaleDateString('id-ID')}): ${noteText}`,
      });
      showToast(
        `Catatan pembinaan Wali Kelas untuk ${guidanceModalViolation.studentName} berhasil disimpan.`
      );
    } else {
      const studentPts = violations
        .filter((v) => v.studentId === guidanceModalViolation.studentId)
        .reduce((sum, v) => sum + v.points, 0);

      addCounselingRecord({
        studentId: guidanceModalViolation.studentId,
        studentName: guidanceModalViolation.studentName,
        classId: guidanceModalViolation.classId,
        counselorId:
          currentUser?.teacherCode ||
          currentCounselor?.teacherCode ||
          currentCounselor?.id ||
          'G_BK',
        counselorName: currentUser?.name || 'Guru BK',
        date: new Date().toISOString().slice(0, 10),
        totalPoints: studentPts,
        identifiedProblem: `Pelanggaran: ${guidanceModalViolation.violationType} (${guidanceModalViolation.date})`,
        counselingMethod: bkMethod,
        counselingResult:
          bkResult.trim() || 'Siswa kooperatif dalam sesi konseling dan bersedia memperbaiki sikap.',
        actionPlan:
          bkActionPlan.trim() || 'Pemantauan rutin bersama Wali Kelas dan komunikasi orang tua.',
        progressNotes: `Dicatat dari Laporan Binaan BK.`,
        status: bkStatus,
        confidential: true,
      });
      showToast(
        `Sesi pembinaan BK untuk ${guidanceModalViolation.studentName} berhasil dicatat dan terakumulasi.`
      );
    }

    setGuidanceModalViolation(null);
  };

  // KPI metrics
  const totalStudentsViolating = filteredStudentSummaries.length;
  const totalCases = filteredChronologicalEntries.length;
  const totalAccumulatedPoints = filteredChronologicalEntries.reduce(
    (sum, item) => sum + item.violation.points,
    0
  );
  const guidedCasesCount = filteredChronologicalEntries.filter((e) => e.isGuided).length;

  // Empty guard for Wali Kelas without class
  if (isWalas && !walasClassId) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-amber-900 space-y-2">
        <div className="flex items-center gap-2 font-bold text-sm">
          <Info className="w-5 h-5 text-amber-600 shrink-0" />
          <span>Belum Ada Kelas Binaan Ditugaskan</span>
        </div>
        <p className="text-xs text-amber-800 leading-relaxed">
          Akun <strong>{currentUser?.name}</strong> belum terhubung ke rombongan belajar mana pun.
          Hubungi Admin Operator untuk menetapkan kelas perwalian Anda.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Notification Toast */}
      {toastMessage && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between gap-2 shadow-xs">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="break-words">{toastMessage}</span>
          </div>
          <button
            onClick={() => setToastMessage(null)}
            className="p-1 text-emerald-700 hover:bg-emerald-100 rounded cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div
        className={`rounded-2xl p-5 sm:p-6 text-white shadow-lg border flex flex-col md:flex-row md:items-center justify-between gap-4 ${
          isWalas
            ? 'bg-gradient-to-r from-indigo-950 via-slate-900 to-blue-900 border-indigo-800/70'
            : 'bg-gradient-to-r from-rose-950 via-slate-900 to-rose-900 border-rose-800/70'
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-white/75 mb-1">
            {isWalas ? (
              <UserCheck className="w-4 h-4 text-indigo-300 shrink-0" />
            ) : (
              <HeartHandshake className="w-4 h-4 text-rose-300 shrink-0" />
            )}
            <span>
              {isWalas
                ? `Menu Khusus Wali Kelas ${walasClassId}`
                : 'Menu Khusus Guru Bimbingan Konseling (BK)'}
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
            {isWalas
              ? `Laporan Binaan Siswa Melanggar — Kelas ${walasClassId}`
              : 'Laporan Akumulasi Binaan & Konseling Siswa (BK)'}
          </h2>
          <p className="text-xs text-slate-200 mt-1 max-w-2xl leading-relaxed">
            Rekapitulasi kronologi tanggal kejadian, nama siswa, jenis pelanggaran, akumulasi poin, serta catatan
            pembinaan oleh Wali Kelas maupun Guru BK yang tersinkronisasi otomatis ke akun Admin untuk pencetakan PDF resmi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAdmin ? (
            <button
              onClick={handleDownloadAccumulatedPdf}
              className={`w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold shadow-md transition-colors cursor-pointer ${
                isWalas
                  ? 'bg-indigo-500 hover:bg-indigo-600 text-white'
                  : 'bg-rose-600 hover:bg-rose-700 text-white'
              }`}
            >
              <FileDown className="w-4 h-4 shrink-0" />
              <span>
                {selectedStudentId !== 'ALL'
                  ? 'Unduh PDF Siswa Terpilih'
                  : 'Unduh Laporan PDF Terakumulasi'}
              </span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/10 border border-white/20 text-slate-100 text-[11px] font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              <span>Terintegrasi ke Admin · Cetak PDF Khusus Menu Admin</span>
            </div>
          )}
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold">
            <span>Siswa Melanggar</span>
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
            {totalStudentsViolating} <span className="text-xs font-medium text-slate-500">Siswa</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 truncate">{officerInfo.scopeLabel}</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold">
            <span>Total Kejadian</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
            {totalCases} <span className="text-xs font-medium text-slate-500">Kasus</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Terakumulasi dalam laporan</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold">
            <span>Akumulasi Poin</span>
            <ShieldAlert className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-xl font-bold text-rose-700 mt-1 tabular-nums">
            {totalAccumulatedPoints}{' '}
            <span className="text-xs font-medium text-slate-500">Poin</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {filteredStudentSummaries.filter((s) => s.totalPoints > 30).length} siswa &gt; 30 poin
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold">
            <span>Sudah Dibina</span>
            <ClipboardCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-xl font-bold text-emerald-700 mt-1 tabular-nums">
            {guidedCasesCount}
            <span className="text-xs font-medium text-slate-400"> / {totalCases}</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Binaan Walas / Guru BK</p>
        </div>
      </div>

      {/* Filter Bar (Fully vertical-friendly on mobile) */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <Filter className="w-4 h-4 text-slate-500" />
            <span>Filter Dokumen Laporan Binaan</span>
          </div>
          {(selectedClassFilter !== 'ALL' ||
            selectedStudentId !== 'ALL' ||
            statusFilter !== 'ALL' ||
            dateFrom ||
            dateTo ||
            searchQuery) && (
            <button
              onClick={() => {
                setSelectedClassFilter('ALL');
                setSelectedStudentId('ALL');
                setStatusFilter('ALL');
                setDateFrom('');
                setDateTo('');
                setSearchQuery('');
              }}
              className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
            >
              Reset Filter
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari siswa / pelanggaran..."
              className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Class filter (Guru BK only) */}
          {!isWalas && (
            <select
              value={selectedClassFilter}
              onChange={(e) => {
                setSelectedClassFilter(e.target.value);
                setSelectedStudentId('ALL');
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500"
            >
              <option value="ALL">
                Semua Kelas Binaan ({bkAvailableClasses.length})
              </option>
              {bkAvailableClasses.map((c) => (
                <option key={c.classId} value={c.classId}>
                  Kelas {c.classId}
                </option>
              ))}
            </select>
          )}

          {/* Student filter */}
          <select
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="ALL">
              Semua Siswa Melanggar ({allViolatingStudents.length})
            </option>
            {allViolatingStudents.map((st) => (
              <option key={st.id} value={st.id}>
                {st.name} ({st.classId})
              </option>
            ))}
          </select>

          {/* Guidance status filter */}
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as 'ALL' | 'GUIDED' | 'UNGUIDED' | 'PRIORITY_BK'
              )
            }
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="ALL">Semua Status Pembinaan</option>
            <option value="GUIDED">Sudah Dibina (Walas / BK)</option>
            <option value="UNGUIDED">Belum Dibina</option>
            <option value="PRIORITY_BK">Prioritas BK (&gt;30 Poin)</option>
          </select>

          {/* Date range compact */}
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              title="Dari Tanggal"
              aria-label="Dari Tanggal"
              className="w-full px-2 py-2 bg-slate-50 border border-slate-200 rounded-lg text-[11px] focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              title="Sampai Tanggal"
              aria-label="Sampai Tanggal"
              className="w-full px-2 py-2 bg-slate-50 border border-slate-200 rounded-lg text-[11px] focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
      </div>

      {/* View Switcher Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex bg-white border border-slate-200 rounded-xl p-1 shadow-2xs w-full sm:w-auto">
          <button
            onClick={() => setActiveTab('chronological')}
            className={`flex-1 sm:flex-initial px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'chronological'
                ? isWalas
                  ? 'bg-indigo-600 text-white'
                  : 'bg-rose-600 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Uraian Kronologis Binaan ({filteredChronologicalEntries.length})
          </button>
          <button
            onClick={() => setActiveTab('accumulated')}
            className={`flex-1 sm:flex-initial px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'accumulated'
                ? isWalas
                  ? 'bg-indigo-600 text-white'
                  : 'bg-rose-600 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Akumulasi Per Siswa ({filteredStudentSummaries.length})
          </button>
        </div>

        <span className="text-[11px] text-slate-500 flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5" />
          <span>Periode: {periodLabel}</span>
        </span>
      </div>

      {/* TAB 1: CHRONOLOGICAL NARRATIVE REPORT */}
      {activeTab === 'chronological' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-blue-600" />
                <span>Pratinjau Uraian Kronologis Laporan Binaan</span>
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Format uraian resmi tanggal kejadian, pelanggaran, dan pembinaan Walas/BK yang akan tercetak pada PDF.
              </p>
            </div>
          </div>

          {filteredChronologicalEntries.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="text-sm font-bold text-slate-700">
                Tidak Ada Data Pelanggaran pada Filter Ini
              </p>
              <p className="text-xs text-slate-500">
                Belum ada catatan pelanggaran siswa yang cocok dengan kriteria pencarian saat ini.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Vertical Cards (Zero horizontal slide) */}
              <div className="block md:hidden divide-y divide-slate-100">
                {filteredChronologicalEntries.map((entry, idx) => (
                  <div key={entry.id} className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] font-mono text-slate-400">
                          #{idx + 1} · {formatIndonesianDate(entry.date)}
                        </span>
                        <h4 className="font-bold text-slate-900 text-sm leading-snug">
                          {entry.student.name}
                        </h4>
                        <p className="text-[11px] text-slate-500 font-mono">
                          Kelas {entry.student.classId} · NIS {entry.student.nis}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="inline-block font-mono font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded text-[11px]">
                          +{entry.violation.points} Poin
                        </span>
                        <p className="text-[10px] font-mono text-slate-500 mt-0.5">
                          Akumulasi: {entry.cumulativePoints}
                        </p>
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200/80 rounded-lg p-3 text-slate-700 leading-relaxed">
                      {entry.narrativeText}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                          entry.guidanceBy === 'Wali Kelas & Guru BK'
                            ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                            : entry.guidanceBy === 'Guru BK'
                            ? 'bg-rose-50 text-rose-800 border-rose-200'
                            : entry.guidanceBy === 'Wali Kelas'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        Pembina: {entry.guidanceBy}
                      </span>

                      <button
                        onClick={() => handleOpenGuidanceModal(entry)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer"
                      >
                        {entry.isGuided ? 'Perbarui Binaan' : 'Catat Binaan'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                      <th className="py-3 px-3 w-10 text-center">No</th>
                      <th className="py-3 px-3 w-32">Tanggal</th>
                      <th className="py-3 px-3 w-44">Siswa</th>
                      <th className="py-3 px-4">Uraian Pelanggaran & Pembinaan</th>
                      <th className="py-3 px-3 w-36">Pelaksana Binaan</th>
                      <th className="py-3 px-3 w-24 text-center">Poin</th>
                      <th className="py-3 px-3 w-28 text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredChronologicalEntries.map((entry, idx) => (
                      <tr key={entry.id} className="hover:bg-slate-50/70 align-top">
                        <td className="py-3 px-3 text-center font-mono text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-3 font-medium text-slate-700">
                          {formatIndonesianDate(entry.date)}
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-bold text-slate-900 block">
                            {entry.student.name}
                          </span>
                          <span className="text-[11px] font-mono text-slate-500">
                            Kelas {entry.student.classId} · NIS {entry.student.nis}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-700 leading-relaxed">
                          {entry.narrativeText}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded border ${
                              entry.guidanceBy === 'Wali Kelas & Guru BK'
                                ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                : entry.guidanceBy === 'Guru BK'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : entry.guidanceBy === 'Wali Kelas'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {entry.guidanceBy}
                          </span>
                          {entry.guidanceOfficerName && (
                            <span className="block text-[10px] text-slate-500 mt-1">
                              {entry.guidanceOfficerName}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span className="font-mono font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded">
                            +{entry.violation.points}
                          </span>
                          <span className="block text-[10px] font-mono text-slate-500 mt-1">
                            Total: {entry.cumulativePoints}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <button
                            onClick={() => handleOpenGuidanceModal(entry)}
                            className="px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer"
                          >
                            {entry.isGuided ? 'Perbarui' : 'Catat Binaan'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: ACCUMULATED PER STUDENT */}
      {activeTab === 'accumulated' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-600" />
                <span>Rekap Akumulasi Pelanggaran & Binaan Per Siswa</span>
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Anda dapat mengunduh PDF akumulasi keseluruhan atau PDF khusus per individu siswa.
              </p>
            </div>
          </div>

          {filteredStudentSummaries.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="text-sm font-bold text-slate-700">Tidak Ada Siswa Melanggar</p>
              <p className="text-xs text-slate-500">
                Belum terdapat akumulasi pelanggaran siswa untuk filter yang dipilih.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Vertical Cards */}
              <div className="block md:hidden divide-y divide-slate-100">
                {filteredStudentSummaries.map((item, idx) => (
                  <div key={item.student.id} className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-bold text-slate-900 block">
                          {idx + 1}. {item.student.name}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500">
                          Kelas {item.student.classId} · NIS {item.student.nis}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 font-mono font-bold px-2 py-0.5 rounded border text-[11px] ${
                          item.totalPoints > 30
                            ? 'bg-rose-100 text-rose-800 border-rose-200'
                            : item.totalPoints >= 15
                            ? 'bg-amber-100 text-amber-800 border-amber-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {item.totalPoints} Poin ({item.totalViolations}x)
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-600 space-y-1">
                      <p>
                        <strong>Pembina:</strong> {item.guidanceByLabel}
                      </p>
                      <p>
                        <strong>Status:</strong> {item.statusLabel}
                      </p>
                    </div>

                    {isAdmin && (
                      <button
                        onClick={() => handleDownloadStudentPdf(item)}
                        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        <span>Unduh PDF Binaan Siswa Ini</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                      <th className="py-3 px-3 w-10 text-center">No</th>
                      <th className="py-3 px-3 w-24">NIS</th>
                      <th className="py-3 px-4">Nama Siswa</th>
                      <th className="py-3 px-3 text-center">Kelas</th>
                      <th className="py-3 px-3 text-center">Kasus</th>
                      <th className="py-3 px-3 text-center">Akumulasi Poin</th>
                      <th className="py-3 px-3">Pelaksana Binaan</th>
                      <th className="py-3 px-3">Status Binaan</th>
                      {isAdmin && <th className="py-3 px-4 text-right">Unduh PDF</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStudentSummaries.map((item, idx) => (
                      <tr key={item.student.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-3 text-center font-mono text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-600">{item.student.nis}</td>
                        <td className="py-3 px-4 font-bold text-slate-900">{item.student.name}</td>
                        <td className="py-3 px-3 text-center font-bold text-blue-700">
                          {item.student.classId}
                        </td>
                        <td className="py-3 px-3 text-center font-mono">{item.totalViolations}x</td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`font-mono font-bold px-2.5 py-0.5 rounded border ${
                              item.totalPoints > 30
                                ? 'bg-rose-100 text-rose-800 border-rose-200'
                                : item.totalPoints >= 15
                                ? 'bg-amber-100 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {item.totalPoints} Poin
                          </span>
                        </td>
                        <td className="py-3 px-3 font-semibold text-slate-800">
                          {item.guidanceByLabel}
                        </td>
                        <td className="py-3 px-3 text-slate-600">{item.statusLabel}</td>
                        {isAdmin && (
                          <td className="py-3 px-4 text-right">
                            <button
                              onClick={() => handleDownloadStudentPdf(item)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-semibold cursor-pointer"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                              <span>PDF Siswa</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Quick Guidance Recording Modal */}
      {guidanceModalViolation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-hidden">
            <div
              className={`px-5 py-4 text-white flex items-center justify-between ${
                isWalas ? 'bg-indigo-900' : 'bg-rose-900'
              }`}
            >
              <div>
                <h3 className="text-sm font-bold">
                  {isWalas ? 'Catat Pembinaan Wali Kelas' : 'Catat Pembinaan / Konseling Guru BK'}
                </h3>
                <p className="text-[11px] text-white/80 mt-0.5">
                  {guidanceModalViolation.studentName} (Kelas {guidanceModalViolation.classId}) ·{' '}
                  {formatIndonesianDate(guidanceModalViolation.date)}
                </p>
              </div>
              <button
                onClick={() => setGuidanceModalViolation(null)}
                className="p-1.5 rounded-lg hover:bg-white/15 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveQuickGuidance} className="p-5 space-y-4 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                <p className="font-bold text-slate-800">
                  Pelanggaran: {guidanceModalViolation.violationType} (+
                  {guidanceModalViolation.points} Poin)
                </p>
                <p className="text-slate-600">{guidanceModalViolation.description}</p>
              </div>

              {isWalas ? (
                <>
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">
                      Bentuk Pembinaan Wali Kelas
                    </label>
                    <select
                      value={walasApproach}
                      onChange={(e) => setWalasApproach(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="Pembinaan Pribadi & Pengarahan Tata Tertib">
                        Pembinaan Pribadi & Pengarahan Tata Tertib
                      </option>
                      <option value="Teguran Lisan & Surat Pernyataan Siswa">
                        Teguran Lisan & Surat Pernyataan Siswa
                      </option>
                      <option value="Komunikasi & Koordinasi Orang Tua / Wali">
                        Komunikasi & Koordinasi Orang Tua / Wali
                      </option>
                      <option value="Koordinasi Rujukan ke Guru BK">
                        Koordinasi Rujukan ke Guru BK
                      </option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">
                      Catatan Hasil Pembinaan Wali Kelas
                    </label>
                    <textarea
                      rows={3}
                      value={guidanceNotes}
                      onChange={(e) => setGuidanceNotes(e.target.value)}
                      placeholder="Tuliskan hasil binaan, komitmen siswa, atau tindak lanjut yang disepakati..."
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">
                      Metode Layanan & Binaan BK
                    </label>
                    <select
                      value={bkMethod}
                      onChange={(e) => setBkMethod(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                    >
                      <option value="Konseling Individual & Kontrak Perilaku">
                        Konseling Individual & Kontrak Perilaku
                      </option>
                      <option value="Mediasi & Pemanggilan Orang Tua/Wali">
                        Mediasi & Pemanggilan Orang Tua/Wali
                      </option>
                      <option value="Home Visit & Evaluasi Lingkungan Belajar">
                        Home Visit & Evaluasi Lingkungan Belajar
                      </option>
                      <option value="Pembinaan Karakter & Monitoring Berkala">
                        Pembinaan Karakter & Monitoring Berkala
                      </option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">
                      Hasil Pembinaan / Konseling
                    </label>
                    <textarea
                      rows={2}
                      value={bkResult}
                      onChange={(e) => setBkResult(e.target.value)}
                      placeholder="Uraikan sikap siswa dan hasil kesepakatan konseling..."
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">
                      Rencana Tindak Lanjut
                    </label>
                    <input
                      type="text"
                      value={bkActionPlan}
                      onChange={(e) => setBkActionPlan(e.target.value)}
                      placeholder="Contoh: Monitoring 2 minggu bersama Wali Kelas"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-700 block">Status Pembinaan BK</label>
                    <select
                      value={bkStatus}
                      onChange={(e) => setBkStatus(e.target.value as CounselingStatus)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                    >
                      <option value="Sedang Dalam Pembinaan">Sedang Dalam Pembinaan</option>
                      <option value="Monitoring">Monitoring</option>
                      <option value="Selesai">Selesai</option>
                    </select>
                  </div>
                </>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setGuidanceModalViolation(null)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className={`px-4 py-2 text-white rounded-lg font-bold cursor-pointer ${
                    isWalas
                      ? 'bg-indigo-600 hover:bg-indigo-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  Simpan Pembinaan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
