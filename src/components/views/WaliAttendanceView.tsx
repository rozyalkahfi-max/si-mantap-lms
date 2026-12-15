import React, { useState, useMemo, useEffect } from 'react';
import {
  Calendar,
  Download,
  Printer,
  Info,
  BookOpen,
  Lock,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Save,
  UserCheck,
  ShieldCheck,
  Search,
  ClipboardList,
  MessageSquare,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { AttendanceStatus, WalasAttendanceSlot } from '../../types';
import { exportOfficialStyledExcel } from '../../utils/officialExcelExport';
import { PrintReportModal } from '../common/PrintReportModal';
import { resolveTeacherProfile } from '../../utils/teacherScheduleHelper';
import {
  evaluateDailySchedules,
  formatClockHHMM,
  getIndonesianDayFromDate,
  getLocalISODate,
} from '../../utils/attendanceDeadlineHelper';
import {
  computeDeduplicatedStudentAttendance,
  evaluateWalasAttendanceWindow,
  getDefaultWalasSlotForDate,
  isKbmJournalSession,
  resolveClassDailyAttendance,
} from '../../utils/attendancePolicyHelper';

export const WaliAttendanceView: React.FC = () => {
  const {
    students,
    teachers,
    classes,
    schedules,
    attendanceSessions,
    saveWalasDailyAttendance,
    settings,
  } = useSchool();
  const { currentUser, activeRole } = useAuth();

  const teacherProfile = useMemo(() => resolveTeacherProfile(currentUser, teachers), [currentUser, teachers]);

  const myClassRoom = useMemo(() => {
    return (
      classes.find((c) => c.classId === currentUser?.classId) ||
      classes.find(
        (c) =>
          (teacherProfile.teacherCode && c.homeroomTeacherId === teacherProfile.teacherCode) ||
          (teacherProfile.teacher?.id && c.homeroomTeacherId === teacherProfile.teacher.id) ||
          (teacherProfile.teacherName && c.homeroomTeacherName === teacherProfile.teacherName)
      ) ||
      (teacherProfile.teacher?.classId
        ? classes.find((c) => c.classId === teacherProfile.teacher?.classId)
        : undefined)
    );
  }, [currentUser, classes, teacherProfile]);

  const myClassId = myClassRoom?.classId || '';
  const walasNip = teacherProfile.teacher?.nip || '-';
  const walasCode = teacherProfile.teacherCode || currentUser?.teacherCode || currentUser?.username || 'WALAS';
  const walasName = teacherProfile.teacherName || currentUser?.name || `Wali Kelas ${myClassId}`;

  const classStudents = useMemo(() => {
    return myClassId
      ? students
          .filter((s) => s.classId === myClassId && s.status === 'Aktif')
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];
  }, [students, myClassId]);

  // Live app clock (ticks every 15s for real-time window enforcement)
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  // View tab: Wali Kelas defaults to 'input' (Input Absensi Harian)
  const [activeTab, setActiveTab] = useState<'input' | 'recap'>('input');

  // Date & Friday session slot selection
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalISODate(new Date()));
  const selectedDayName = useMemo(() => getIndonesianDayFromDate(selectedDate), [selectedDate]);
  const isFriday = selectedDayName === 'Jumat';

  const [selectedSlot, setSelectedSlot] = useState<WalasAttendanceSlot>(() =>
    getDefaultWalasSlotForDate(getLocalISODate(new Date()), new Date())
  );

  // Automatically sync valid slot when selectedDate changes (Senin-Kamis -> 'pagi'; Jumat -> sesi 1/2)
  useEffect(() => {
    const day = getIndonesianDayFromDate(selectedDate);
    if (day === 'Jumat') {
      setSelectedSlot((prev) =>
        prev === 'jumat_sesi_1' || prev === 'jumat_sesi_2'
          ? prev
          : getDefaultWalasSlotForDate(selectedDate, now)
      );
    } else {
      setSelectedSlot('pagi');
    }
  }, [selectedDate]);

  const effectiveSlot: WalasAttendanceSlot = isFriday
    ? selectedSlot === 'jumat_sesi_2'
      ? 'jumat_sesi_2'
      : 'jumat_sesi_1'
    : 'pagi';

  // Evaluate strict Wali Kelas time window
  const windowEval = useMemo(
    () => evaluateWalasAttendanceWindow(selectedDate, effectiveSlot, now),
    [selectedDate, effectiveSlot, now]
  );

  const fridaySlot1Eval = useMemo(
    () => (isFriday ? evaluateWalasAttendanceWindow(selectedDate, 'jumat_sesi_1', now) : null),
    [isFriday, selectedDate, now]
  );
  const fridaySlot2Eval = useMemo(
    () => (isFriday ? evaluateWalasAttendanceWindow(selectedDate, 'jumat_sesi_2', now) : null),
    [isFriday, selectedDate, now]
  );

  // Only Wali Kelas can input attendance, and strictly inside the allowed time window
  const isWalasInputLocked = activeRole !== 'wali_kelas' || !windowEval.isOpen;

  // Authoritative daily attendance resolution (Wali Kelas + Period-1 Guru Mapel Alpa + default Hadir)
  const dailyResolution = useMemo(() => {
    if (!myClassId) {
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
      myClassId,
      selectedDate,
      effectiveSlot
    );
  }, [classStudents, attendanceSessions, myClassId, selectedDate, effectiveSlot]);

  // Local editable form state for Input Absensi Harian
  const [draftRecords, setDraftRecords] = useState<Record<string, AttendanceStatus>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [generalNote, setGeneralNote] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  // Hydrate draft form whenever date, slot, class, or saved Wali Kelas / Period-1 Alpa data changes
  useEffect(() => {
    const nextRecs: Record<string, AttendanceStatus> = {};
    const nextNotes: Record<string, string> = {};
    classStudents.forEach((st) => {
      const resolved = dailyResolution.byStudentId[st.id];
      nextRecs[st.id] = resolved?.status || 'Hadir';
      nextNotes[st.id] = resolved?.walasNote || '';
    });
    setDraftRecords(nextRecs);
    setDraftNotes(nextNotes);
    setGeneralNote(dailyResolution.walasSession?.notes || '');
    setSaveSuccess(false);
  }, [selectedDate, effectiveSlot, myClassId, classStudents, dailyResolution]);

  const handleSetStatus = (studentId: string, status: AttendanceStatus) => {
    if (isWalasInputLocked) return;
    setDraftRecords((prev) => ({
      ...prev,
      [studentId]: status,
    }));
  };

  const handleSetNote = (studentId: string, text: string) => {
    if (isWalasInputLocked) return;
    setDraftNotes((prev) => ({
      ...prev,
      [studentId]: text,
    }));
  };

  const handleMarkAllHadir = () => {
    if (isWalasInputLocked) return;
    const allH: Record<string, AttendanceStatus> = {};
    classStudents.forEach((st) => {
      allH[st.id] = 'Hadir';
    });
    setDraftRecords(allH);
  };

  const handleSaveWalasAttendance = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!myClassId || isWalasInputLocked) return;

    saveWalasDailyAttendance({
      classId: myClassId,
      date: selectedDate,
      slot: effectiveSlot,
      walasCode,
      walasName,
      records: draftRecords,
      walasNotes: draftNotes,
      notes: generalNote,
    });

    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 5000);
  };

  // Filtered student list for search box
  const filteredClassStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return classStudents;
    return classStudents.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q) ||
        (draftRecords[s.id] || 'Hadir').toLowerCase().includes(q)
    );
  }, [classStudents, searchTerm, draftRecords]);

  // Live form KPI counters (Input tab)
  const draftCounts = useMemo(() => {
    let hadir = 0;
    let sakit = 0;
    let izin = 0;
    let alpa = 0;
    classStudents.forEach((st) => {
      const s = draftRecords[st.id] || 'Hadir';
      if (s === 'Hadir') hadir++;
      else if (s === 'Sakit') sakit++;
      else if (s === 'Izin') izin++;
      else if (s === 'Alpa') alpa++;
    });
    return { hadir, sakit, izin, alpa };
  }, [classStudents, draftRecords]);

  // Evaluate all scheduled KBM sessions for this class on selectedDate against live clock
  const classScheduleEvaluations = useMemo(() => {
    if (!myClassId) return [];
    return evaluateDailySchedules(schedules, attendanceSessions, selectedDate, now, myClassId);
  }, [schedules, attendanceSessions, selectedDate, now, myClassId]);

  const missedClassSessionsToday = useMemo(
    () => classScheduleEvaluations.filter((item) => item.evaluation.isExpiredMissed),
    [classScheduleEvaluations]
  );

  // KBM sessions submitted by subject teachers for this class on selectedDate
  const classKbmSessionsToday = useMemo(() => {
    if (!myClassId) return [];
    return attendanceSessions.filter(
      (s) => isKbmJournalSession(s) && s.classId === myClassId && s.date === selectedDate
    );
  }, [attendanceSessions, myClassId, selectedDate]);

  // All attendance sessions for this class (all dates) for cumulative semester counts
  const allClassSessions = useMemo(() => {
    if (!myClassId) return [];
    return attendanceSessions.filter((s) => s.classId === myClassId);
  }, [attendanceSessions, myClassId]);

  // Authoritative daily + cumulative status per student for Recap, Excel, and PDF
  const studentRecapMap = useMemo(() => {
    const map: Record<
      string,
      {
        status: AttendanceStatus;
        sourceLabel: string;
        notes: string[];
        cumulative: { hadir: number; sakit: number; izin: number; alpa: number; totalDays: number };
      }
    > = {};

    classStudents.forEach((st) => {
      const resolved = dailyResolution.byStudentId[st.id];
      const notesList: string[] = [];

      if (resolved?.walasNote) {
        notesList.push(`Wali Kelas: "${resolved.walasNote}"`);
      }
      if (resolved?.period1AlpaMeta) {
        const jamStr = resolved.period1AlpaMeta.period ? `Jam Ke-${resolved.period1AlpaMeta.period}` : 'Guru Mapel';
        notesList.push(
          `${jamStr} (${resolved.period1AlpaMeta.subjectName} · ${resolved.period1AlpaMeta.teacherName}): Tanpa Keterangan${
            resolved.period1AlpaMeta.note ? ` — "${resolved.period1AlpaMeta.note}"` : ''
          }`
        );
      }

      classKbmSessionsToday.forEach((ses) => {
        const stNote = (ses.studentNotes?.[st.id] || '').trim();
        if (stNote) {
          notesList.push(`${ses.subjectName} (Jam ${ses.period}): "${stNote}"`);
        }
      });

      const cumulative = computeDeduplicatedStudentAttendance(st.id, allClassSessions);

      map[st.id] = {
        status: resolved?.status || 'Hadir',
        sourceLabel: resolved?.sourceLabel || 'Hadir (Otomatis)',
        notes: notesList,
        cumulative,
      };
    });

    return map;
  }, [classStudents, dailyResolution, classKbmSessionsToday, allClassSessions]);

  // Recap daily metrics
  const totalStudentsCount = classStudents.length;
  let recapH = 0;
  let recapS = 0;
  let recapI = 0;
  let recapA = 0;
  Object.values(studentRecapMap).forEach((item) => {
    if (item.status === 'Hadir') recapH++;
    else if (item.status === 'Sakit') recapS++;
    else if (item.status === 'Izin') recapI++;
    else if (item.status === 'Alpa') recapA++;
  });
  const dailyAttendanceRate =
    totalStudentsCount > 0 ? Math.round((recapH / totalStudentsCount) * 100) : null;

  const period1AlpaCount = useMemo(
    () =>
      Object.values(dailyResolution.byStudentId).filter(
        (r) => r.source === 'guru_jam_1_alpa'
      ).length,
    [dailyResolution]
  );

  const handleExportExcel = async () => {
    const missedText =
      missedClassSessionsToday.length > 0
        ? ` · Jurnal KBM Belum Terinput (${missedClassSessionsToday.length} Sesi: ${missedClassSessionsToday
            .map((m) => `${m.schedule.subjectName} ${m.schedule.periodDisplay}`)
            .join(', ')})`
        : '';

    const rows = classStudents.map((st, idx) => {
      const data = studentRecapMap[st.id];
      return {
        no: idx + 1,
        nis: st.nis,
        nisn: st.nisn,
        nama: st.name,
        gender: st.gender,
        kelas: st.classId,
        tanggal: selectedDate,
        status: data?.status || 'Hadir',
        sumber: data?.sourceLabel || 'Hadir (Otomatis)',
        catatan: data?.notes.join('; ') || '-',
        hadir: data?.cumulative.hadir || 0,
        sakit: data?.cumulative.sakit || 0,
        izin: data?.cumulative.izin || 0,
        alpa: data?.cumulative.alpa || 0,
      };
    });

    await exportOfficialStyledExcel({
      settings,
      sheetName: `Kehadiran ${myClassId}`,
      filename: `Rekap_Presensi_Harian_Kelas_${myClassId}_${selectedDate}.xlsx`,
      documentTitle: `REKAPITULASI PRESENSI HARIAN WALI KELAS & AKUMULASI SEMESTER — KELAS ${myClassId}`,
      metaRows: [
        { label: 'Rombongan Belajar', value: `Kelas ${myClassId}` },
        { label: 'Tanggal & Sesi', value: `${selectedDate} (${selectedDayName}) · ${windowEval.slotLabel}` },
        { label: 'Wali Kelas', value: walasName },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
      ],
      summaryText: `Ringkasan Harian (${selectedDate}): ${recapH} Hadir · ${recapS} Sakit · ${recapI} Izin · ${recapA} Alpa · Kehadiran: ${dailyAttendanceRate !== null ? `${dailyAttendanceRate}%` : '-'}${missedText}`,
      theme: 'blue',
      orientation: 'landscape',
      columns: [
        { header: 'No', key: 'no', width: 5, align: 'center' },
        { header: 'NIS', key: 'nis', width: 12, align: 'center' },
        { header: 'NISN', key: 'nisn', width: 14, align: 'center' },
        { header: 'Nama Peserta Didik', key: 'nama', width: 26, align: 'left', bold: true },
        { header: 'L/P', key: 'gender', width: 6, align: 'center' },
        { header: 'Kelas', key: 'kelas', width: 8, align: 'center' },
        { header: 'Tanggal', key: 'tanggal', width: 12, align: 'center' },
        { header: 'Status', key: 'status', width: 12, align: 'center', bold: true },
        { header: 'Sumber Status', key: 'sumber', width: 24, align: 'left' },
        { header: 'Catatan Walas / Pelanggaran KBM', key: 'catatan', width: 30, align: 'left' },
        { header: 'Hadir (Sem)', key: 'hadir', width: 11, align: 'center' },
        { header: 'Sakit (Sem)', key: 'sakit', width: 11, align: 'center' },
        { header: 'Izin (Sem)', key: 'izin', width: 10, align: 'center' },
        { header: 'Alpa (Sem)', key: 'alpa', width: 10, align: 'center' },
      ],
      rows,
      signature: {
        rightTitle: `Wali Kelas ${myClassId}`,
        rightName: walasName,
        rightNip: walasNip,
      },
    });
  };

  if (!myClassId) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-amber-900 space-y-2">
        <div className="flex items-center gap-2 font-bold text-sm">
          <Info className="w-5 h-5 text-amber-600 shrink-0" />
          <span>Belum Ada Kelas Binaan Ditugaskan</span>
        </div>
        <p className="text-xs text-amber-800 leading-relaxed">
          Akun <strong>{currentUser?.name}</strong> belum terhubung ke rombongan belajar mana pun. Hubungi Admin Operator untuk menetapkan kelas perwalian Anda.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-blue-950 rounded-2xl p-5 sm:p-6 text-white shadow-lg border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-indigo-400 uppercase tracking-widest">
              Absensi Resmi Wali Kelas
            </span>
            <span className="text-[10px] bg-indigo-500/20 text-indigo-200 px-2 py-0.5 rounded font-mono font-bold">
              Kelas {myClassId} · {classStudents.length} Siswa
            </span>
            <span className="text-[10px] bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 px-2 py-0.5 rounded font-mono font-bold">
              Jam: {formatClockHHMM(now)} WIB
            </span>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-white mt-1">
            Input Absensi & Rekap Kehadiran Kelas {myClassId}
          </h2>
          <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
            Input Sakit & Izin siswa langsung oleh Wali Kelas (siswa tanpa keterangan otomatis tersimpan{' '}
            <strong className="text-emerald-300">Hadir</strong>). Status langsung tampil otomatis di akun seluruh Guru Mapel dan menyatu dengan laporan{' '}
            <strong className="text-rose-300">Tanpa Keterangan (Alpa) dari Guru Mapel</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('input')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'input'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-white/10 hover:bg-white/20 text-white border border-white/20'
            }`}
          >
            <UserCheck className="w-4 h-4" />
            <span>Input Absensi Harian</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('recap')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'recap'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-white/10 hover:bg-white/20 text-white border border-white/20'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            <span>Rekap & Sesi KBM</span>
          </button>

          {activeRole === 'admin_operator' && (
            <>
              <button
                type="button"
                onClick={handleExportExcel}
                className="flex items-center gap-1.5 px-3 py-2 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer border border-white/20"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Excel</span>
              </button>
              <button
                type="button"
                onClick={() => setIsPrintModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak PDF</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Policy & Schedule Rule Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2.5">
              <Calendar className="w-4 h-4 text-indigo-600 shrink-0" />
              <div>
                <label className="block text-[11px] font-semibold text-slate-500">
                  Tanggal Absensi ({selectedDayName})
                </label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="mt-0.5 px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-600 font-mono font-semibold text-slate-900 bg-slate-50"
                />
              </div>
            </div>

            {/* Friday dual-session switcher */}
            {isFriday && (
              <div className="flex flex-wrap items-center gap-2 pl-0 sm:pl-3 sm:border-l border-slate-200">
                <span className="text-[11px] font-bold text-indigo-900">Khusus Hari Jumat:</span>
                <button
                  type="button"
                  onClick={() => setSelectedSlot('jumat_sesi_1')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                    effectiveSlot === 'jumat_sesi_1'
                      ? 'bg-indigo-700 text-white border-indigo-700 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Jam Pertama (06:00–10:00)</span>
                  {fridaySlot1Eval?.isOpen && (
                    <span className="w-2 h-2 rounded-full bg-emerald-400" title="Sedang dibuka" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSlot('jumat_sesi_2')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                    effectiveSlot === 'jumat_sesi_2'
                      ? 'bg-indigo-700 text-white border-indigo-700 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Jam Kedua (13:00–15:00)</span>
                  {fridaySlot2Eval?.isOpen && (
                    <span className="w-2 h-2 rounded-full bg-emerald-400" title="Sedang dibuka" />
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Allowed schedule badge */}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-semibold">
              Senin–Kamis: <strong className="font-mono text-slate-900">06:00–12:00 WIB</strong>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 font-semibold">
              Jumat: <strong className="font-mono">06:00–10:00</strong> &{' '}
              <strong className="font-mono">13:00–15:00 WIB</strong>
            </span>
          </div>
        </div>

        {/* Window Status Banner */}
        <div
          className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
            windowEval.isOpen
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-rose-50 border-rose-200 text-rose-950'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {windowEval.isOpen ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <Lock className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <div>
              <span className="font-bold block">
                {windowEval.isOpen
                  ? `Akses Input Absensi DIBUKA — ${windowEval.slotLabel}`
                  : `Akses Input Absensi TERKUNCI — ${windowEval.slotLabel}`}
              </span>
              <span className="text-[11px] opacity-90">{windowEval.reason}</span>
            </div>
          </div>

          <div className="shrink-0 flex items-center gap-2">
            {windowEval.isOpen && windowEval.remainingMinutes !== null && (
              <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-mono text-[11px] font-bold">
                Sisa {windowEval.remainingMinutes} menit
              </span>
            )}
            {dailyResolution.walasSession && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 font-mono text-[11px] font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Tersimpan{' '}
                {new Date(dailyResolution.walasSession.submittedAt).toLocaleTimeString('id-ID', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}{' '}
                WIB
              </span>
            )}
          </div>
        </div>

        {/* Notification if Guru Mapel flagged Alpa students */}
        {period1AlpaCount > 0 && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong className="block">
                {period1AlpaCount} Siswa Ditandai TANPA KETERANGAN (Alpa) oleh Guru Mapel
              </strong>
              <span className="text-[11px] text-amber-900">
                Status Alpa otomatis terekap di data Wali Kelas dan terbawa ke seluruh jam pelajaran selanjutnya hari ini. Jika siswa tersebut ternyata mengirim chat Sakit/Izin kepada Anda, silakan perbarui statusnya selama jam input masih dibuka.
              </span>
            </div>
          </div>
        )}
      </div>

      {activeTab === 'input' ? (
        /* ==================== TAB 1: INPUT ABSENSI HARIAN WALI KELAS ==================== */
        <form onSubmit={handleSaveWalasAttendance} className="space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-xs col-span-2 sm:col-span-1">
              <span className="text-[10px] font-semibold uppercase text-slate-500">Total Siswa</span>
              <p className="text-2xl font-bold font-mono text-slate-900 mt-0.5 tabular-nums">
                {classStudents.length}
              </p>
            </div>
            <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-xl shadow-xs">
              <span className="text-[10px] font-semibold uppercase text-emerald-700">Hadir (Otomatis)</span>
              <p className="text-2xl font-bold font-mono text-emerald-800 mt-0.5 tabular-nums">
                {draftCounts.hadir}
              </p>
            </div>
            <div className="bg-blue-50 border border-blue-200 p-3 rounded-xl shadow-xs">
              <span className="text-[10px] font-semibold uppercase text-blue-700">Sakit (S)</span>
              <p className="text-2xl font-bold font-mono text-blue-800 mt-0.5 tabular-nums">
                {draftCounts.sakit}
              </p>
            </div>
            <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl shadow-xs">
              <span className="text-[10px] font-semibold uppercase text-amber-700">Izin (I)</span>
              <p className="text-2xl font-bold font-mono text-amber-800 mt-0.5 tabular-nums">
                {draftCounts.izin}
              </p>
            </div>
            <div className="bg-rose-50 border border-rose-200 p-3 rounded-xl shadow-xs">
              <span className="text-[10px] font-semibold uppercase text-rose-700">Tanpa Ket / Alpa</span>
              <p className="text-2xl font-bold font-mono text-rose-800 mt-0.5 tabular-nums">
                {draftCounts.alpa}
              </p>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari nama siswa / NIS untuk input Sakit atau Izin..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-600 text-slate-900"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isWalasInputLocked}
                  onClick={handleMarkAllHadir}
                  className="px-3 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  Reset Semua Hadir
                </button>
                <button
                  type="submit"
                  disabled={isWalasInputLocked}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold shadow-xs transition-colors ${
                    isWalasInputLocked
                      ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                      : 'bg-indigo-700 hover:bg-indigo-800 text-white cursor-pointer'
                  }`}
                >
                  {isWalasInputLocked ? <Lock className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                  <span>
                    {isWalasInputLocked
                      ? `Terkunci (${windowEval.startTime}–${windowEval.endTime} WIB)`
                      : `Simpan Absensi Kelas ${myClassId}`}
                  </span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Catatan Umum Wali Kelas Hari Ini (Opsional)
              </label>
              <input
                type="text"
                disabled={isWalasInputLocked}
                value={generalNote}
                onChange={(e) => setGeneralNote(e.target.value)}
                placeholder="Contoh: Seluruh siswa hadir kecuali yang melaporkan sakit/izin via WhatsApp orang tua"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-600 text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            {saveSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg text-xs flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Absensi harian Kelas {myClassId} berhasil disimpan! Siswa Sakit & Izin langsung tampil otomatis di akun seluruh Guru Mapel, dan siswa tanpa keterangan otomatis tersimpan sebagai Hadir.
                </span>
              </div>
            )}
          </div>

          {/* Student List for Wali Kelas Input */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">
                Daftar Siswa Kelas {myClassId} ({filteredClassStudents.length} dari {classStudents.length} Siswa)
              </span>
              <span className="text-[11px] text-slate-500">
                Default semua siswa <strong className="text-emerald-700">Hadir</strong> — cukup ubah siswa yang <strong>Sakit</strong> / <strong>Izin</strong>
              </span>
            </div>

            {/* Mobile Vertical Cards */}
            <div className="block md:hidden divide-y divide-slate-200">
              {filteredClassStudents.map((st, idx) => {
                const status = draftRecords[st.id] || 'Hadir';
                const note = draftNotes[st.id] || '';
                const p1Meta = dailyResolution.byStudentId[st.id]?.period1AlpaMeta;

                return (
                  <div
                    key={st.id}
                    className={`p-3.5 space-y-2.5 text-xs ${
                      status === 'Sakit'
                        ? 'bg-blue-50/40'
                        : status === 'Izin'
                        ? 'bg-amber-50/40'
                        : status === 'Alpa'
                        ? 'bg-rose-50/40'
                        : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-bold text-slate-900 block">
                          {idx + 1}. {st.name}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500">
                          NIS: {st.nis} · {st.gender}
                        </span>
                        {p1Meta && (
                          <span className="mt-1 inline-block text-[10px] font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200">
                            Alpa Jam Ke-{p1Meta.period || 1} oleh {p1Meta.teacherName} ({p1Meta.subjectName})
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

                    <div className="grid grid-cols-4 gap-1.5">
                      {(['Hadir', 'Sakit', 'Izin', 'Alpa'] as AttendanceStatus[]).map((stt) => {
                        const isSel = status === stt;
                        let cls = 'bg-slate-100 text-slate-700 border-slate-200';
                        if (isSel) {
                          if (stt === 'Hadir') cls = 'bg-emerald-600 text-white border-emerald-600 font-bold';
                          else if (stt === 'Sakit') cls = 'bg-blue-600 text-white border-blue-600 font-bold';
                          else if (stt === 'Izin') cls = 'bg-amber-600 text-white border-amber-600 font-bold';
                          else cls = 'bg-rose-600 text-white border-rose-600 font-bold';
                        }
                        return (
                          <button
                            key={stt}
                            type="button"
                            disabled={isWalasInputLocked}
                            onClick={() => handleSetStatus(st.id, stt)}
                            className={`py-1.5 rounded-lg border text-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${cls}`}
                          >
                            {stt === 'Alpa' ? 'Alpa' : stt}
                          </button>
                        );
                      })}
                    </div>

                    <input
                      type="text"
                      disabled={isWalasInputLocked}
                      value={note}
                      onChange={(e) => handleSetNote(st.id, e.target.value)}
                      placeholder="Keterangan dari chat siswa/orang tua (misal: Demam, Izin keluarga)..."
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-600 bg-white disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                    <th className="py-2.5 px-3 text-center w-10">No</th>
                    <th className="py-2.5 px-3 w-24">NIS</th>
                    <th className="py-2.5 px-4">Nama Peserta Didik</th>
                    <th className="py-2.5 px-2 text-center w-12">L/P</th>
                    <th className="py-2.5 px-4 text-center w-80">Status Kehadiran (Input Wali Kelas)</th>
                    <th className="py-2.5 px-4 min-w-[260px]">Keterangan Chat Sakit / Izin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredClassStudents.map((st, idx) => {
                    const status = draftRecords[st.id] || 'Hadir';
                    const note = draftNotes[st.id] || '';
                    const p1Meta = dailyResolution.byStudentId[st.id]?.period1AlpaMeta;

                    return (
                      <tr
                        key={st.id}
                        className={
                          status === 'Sakit'
                            ? 'bg-blue-50/40'
                            : status === 'Izin'
                            ? 'bg-amber-50/40'
                            : status === 'Alpa'
                            ? 'bg-rose-50/40'
                            : 'hover:bg-slate-50'
                        }
                      >
                        <td className="py-2.5 px-3 text-center font-mono text-slate-400">{idx + 1}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-600">{st.nis}</td>
                        <td className="py-2.5 px-4">
                          <span className="font-semibold text-slate-900 block">{st.name}</span>
                          {p1Meta && (
                            <span className="inline-flex items-center gap-1 mt-0.5 text-[10px] font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200">
                              Ditandai Alpa Jam Ke-{p1Meta.period || 1} oleh {p1Meta.teacherName} ({p1Meta.subjectName})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono text-slate-500">{st.gender}</td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center justify-center gap-1.5">
                            {(['Hadir', 'Sakit', 'Izin', 'Alpa'] as AttendanceStatus[]).map((stt) => {
                              const isSel = status === stt;
                              let cls = 'bg-slate-100 text-slate-600 hover:bg-slate-200';
                              if (isSel) {
                                if (stt === 'Hadir') cls = 'bg-emerald-600 text-white font-bold shadow-2xs';
                                else if (stt === 'Sakit') cls = 'bg-blue-600 text-white font-bold shadow-2xs';
                                else if (stt === 'Izin') cls = 'bg-amber-600 text-white font-bold shadow-2xs';
                                else cls = 'bg-rose-600 text-white font-bold shadow-2xs';
                              }
                              return (
                                <button
                                  key={stt}
                                  type="button"
                                  disabled={isWalasInputLocked}
                                  onClick={() => handleSetStatus(st.id, stt)}
                                  className={`px-2.5 py-1 rounded text-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${cls}`}
                                >
                                  {stt === 'Hadir'
                                    ? 'Hadir (H)'
                                    : stt === 'Sakit'
                                    ? 'Sakit (S)'
                                    : stt === 'Izin'
                                    ? 'Izin (I)'
                                    : 'Alpa (A)'}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="relative">
                            <MessageSquare className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              disabled={isWalasInputLocked}
                              value={note}
                              onChange={(e) => handleSetNote(st.id, e.target.value)}
                              placeholder={
                                status === 'Sakit' || status === 'Izin'
                                  ? 'Tulis alasan dari chat siswa/orang tua...'
                                  : 'Opsional (diisi jika Sakit/Izin)...'
                              }
                              className="w-full pl-8 pr-2.5 py-1 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-600 bg-white disabled:bg-slate-100 disabled:text-slate-500"
                            />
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
      ) : (
        /* ==================== TAB 2: REKAP KEHADIRAN & SESI KBM ==================== */
        <div className="space-y-4">
          {/* KBM Sessions Status Card */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">
                Status Jurnal KBM Guru Mapel Kelas {myClassId} ({selectedDate} · {selectedDayName}):{' '}
                {classKbmSessionsToday.length} Terinput
                {missedClassSessionsToday.length > 0 && (
                  <span className="ml-2 text-rose-700 font-bold">
                    · {missedClassSessionsToday.length} TIDAK ADA DATA (Lewat Jam)
                  </span>
                )}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {classScheduleEvaluations.length > 0 ? (
                classScheduleEvaluations.map(({ schedule, evaluation }) => {
                  if (evaluation.status === 'submitted') {
                    return (
                      <span
                        key={schedule.id}
                        className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200"
                      >
                        <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                        <span>
                          {schedule.subjectName} ({schedule.periodDisplay} · {schedule.teacherName.split(' ')[0]})
                        </span>
                      </span>
                    );
                  }
                  if (evaluation.isExpiredMissed) {
                    return (
                      <span
                        key={schedule.id}
                        className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-900 border border-rose-300"
                        title={evaluation.shortReason}
                      >
                        <Lock className="w-3 h-3 text-rose-600 shrink-0" />
                        <span>
                          TIDAK ADA DATA · {schedule.subjectName} ({schedule.periodDisplay} / {evaluation.endTime} WIB · {schedule.teacherName.split(' ')[0]})
                        </span>
                      </span>
                    );
                  }
                  if (evaluation.status === 'ongoing') {
                    return (
                      <span
                        key={schedule.id}
                        className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200"
                      >
                        <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                        <span>
                          Berlangsung · {schedule.subjectName} ({schedule.periodDisplay})
                        </span>
                      </span>
                    );
                  }
                  return (
                    <span
                      key={schedule.id}
                      className="inline-flex items-center gap-1 text-[10px] font-mono font-medium px-2 py-0.5 rounded bg-slate-50 text-slate-600 border border-slate-200"
                    >
                      <BookOpen className="w-3 h-3 text-slate-400 shrink-0" />
                      <span>
                        Menunggu · {schedule.subjectName} ({schedule.periodDisplay} · {evaluation.startTime} WIB)
                      </span>
                    </span>
                  );
                })
              ) : (
                <span className="text-slate-400 text-[11px] italic">
                  Tidak ada jadwal KBM terjadwal untuk hari {selectedDayName}.
                </span>
              )}
            </div>

            {missedClassSessionsToday.length > 0 && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-950 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-rose-900">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>
                      {missedClassSessionsToday.length} Sesi KBM Terlewat Tanpa Jurnal — Keterangan: TIDAK ADA DATA
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-rose-700 text-white font-mono text-[10px] font-bold">
                    TERPANTAU KEPALA SEKOLAH
                  </span>
                </div>
                <p className="text-[11px] text-rose-800 leading-relaxed">
                  {missedClassSessionsToday
                    .map(
                      (m) =>
                        `${m.schedule.subjectName} (${m.schedule.periodDisplay}, ${m.evaluation.startTime}-${m.evaluation.endTime} WIB, Guru: ${m.schedule.teacherName})`
                    )
                    .join(' · ')}
                </p>
              </div>
            )}
          </div>

          {/* Daily Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-xs col-span-2 sm:col-span-1">
              <span className="text-[10px] font-semibold uppercase text-slate-500">Kehadiran Tanggal Ini</span>
              <p className="text-2xl font-bold font-mono text-indigo-700 mt-0.5 tabular-nums">
                {dailyAttendanceRate !== null ? `${dailyAttendanceRate}%` : '-'}
              </p>
            </div>
            <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-xl shadow-xs">
              <span className="text-[10px] font-semibold uppercase text-emerald-700">Hadir (H)</span>
              <p className="text-2xl font-bold font-mono text-emerald-800 mt-0.5 tabular-nums">
                {recapH} <span className="text-xs font-normal text-emerald-600">siswa</span>
              </p>
            </div>
            <div className="bg-blue-50 border border-blue-200 p-3 rounded-xl shadow-xs">
              <span className="text-[10px] font-semibold uppercase text-blue-700">Sakit (S)</span>
              <p className="text-2xl font-bold font-mono text-blue-800 mt-0.5 tabular-nums">
                {recapS} <span className="text-xs font-normal text-blue-600">siswa</span>
              </p>
            </div>
            <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl shadow-xs">
              <span className="text-[10px] font-semibold uppercase text-amber-700">Izin (I)</span>
              <p className="text-2xl font-bold font-mono text-amber-800 mt-0.5 tabular-nums">
                {recapI} <span className="text-xs font-normal text-amber-600">siswa</span>
              </p>
            </div>
            <div className="bg-rose-50 border border-rose-200 p-3 rounded-xl shadow-xs">
              <span className="text-[10px] font-semibold uppercase text-rose-700">Alpa / Tanpa Ket</span>
              <p className="text-2xl font-bold font-mono text-rose-800 mt-0.5 tabular-nums">
                {recapA} <span className="text-xs font-normal text-rose-600">siswa</span>
              </p>
            </div>
          </div>

          {/* Recap Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Rekap Kehadiran Terpadu Kelas {myClassId} ({classStudents.length} Siswa)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Gabungan otomatis Input Wali Kelas + Tanpa Keterangan (Alpa) Guru Mapel + Catatan Pelanggaran KBM ({selectedDate})
                </p>
              </div>
              {activeRole !== 'admin_operator' && (
                <span className="text-[11px] text-indigo-700 font-semibold bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-md">
                  Terintegrasi ke Admin · Cetak Resmi di Menu Admin
                </span>
              )}
            </div>

            {/* Mobile Recap Cards */}
            <div className="block md:hidden divide-y divide-slate-100">
              {classStudents.map((st, idx) => {
                const data = studentRecapMap[st.id];
                const status = data?.status || 'Hadir';
                const badge =
                  status === 'Hadir'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : status === 'Sakit'
                    ? 'bg-blue-50 text-blue-800 border-blue-200'
                    : status === 'Izin'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-rose-50 text-rose-800 border-rose-200 font-bold';

                return (
                  <div key={st.id} className="p-3.5 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-bold text-slate-900 block">
                          {idx + 1}. {st.name}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500">
                          NIS: {st.nis} · {data?.sourceLabel}
                        </span>
                      </div>
                      <span className={`shrink-0 px-2.5 py-0.5 rounded border text-[11px] font-semibold ${badge}`}>
                        {status === 'Alpa' ? 'Tanpa Ket.' : status}
                      </span>
                    </div>

                    {data?.notes && data.notes.length > 0 && (
                      <div className="p-2 rounded-lg bg-slate-50 border border-slate-100 text-[11px] text-slate-700 space-y-0.5">
                        {data.notes.map((n, nIdx) => (
                          <span key={nIdx} className="block">• {n}</span>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                      <span className="text-slate-500">Akumulasi Semester:</span>
                      <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 rounded font-semibold">
                        H:{data?.cumulative.hadir || 0}
                      </span>
                      <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 rounded">
                        S:{data?.cumulative.sakit || 0}
                      </span>
                      <span className="px-1.5 py-0.5 bg-amber-50 text-amber-700 rounded">
                        I:{data?.cumulative.izin || 0}
                      </span>
                      <span className="px-1.5 py-0.5 bg-rose-50 text-rose-700 rounded font-bold">
                        A:{data?.cumulative.alpa || 0}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Recap Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                    <th className="py-2.5 px-3 text-center w-10">No</th>
                    <th className="py-2.5 px-3 w-20">NIS</th>
                    <th className="py-2.5 px-4">Nama Lengkap Siswa</th>
                    <th className="py-2.5 px-2 text-center w-12">L/P</th>
                    <th className="py-2.5 px-4 text-center">Status & Sumber Data</th>
                    <th className="py-2.5 px-4">Catatan Walas / Pelanggaran KBM</th>
                    <th className="py-2.5 px-4 text-center">Akumulasi Semester</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {classStudents.map((st, idx) => {
                    const data = studentRecapMap[st.id];
                    const status = data?.status || 'Hadir';
                    const badge =
                      status === 'Hadir'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : status === 'Sakit'
                        ? 'bg-blue-50 text-blue-800 border-blue-200'
                        : status === 'Izin'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-rose-50 text-rose-800 border-rose-200 font-bold';

                    return (
                      <tr key={st.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 text-center font-mono text-slate-400">{idx + 1}</td>
                        <td className="py-2.5 px-3 font-mono font-medium text-slate-600">{st.nis}</td>
                        <td className="py-2.5 px-4 font-semibold text-slate-900">{st.name}</td>
                        <td className="py-2.5 px-2 text-center font-mono text-slate-500">{st.gender}</td>
                        <td className="py-2.5 px-4 text-center">
                          <span className={`inline-block px-2.5 py-0.5 rounded border text-[11px] font-semibold ${badge}`}>
                            {status === 'Alpa' ? 'Tanpa Keterangan (Alpa)' : status}
                          </span>
                          <span className="block text-[10px] text-slate-500 mt-0.5">
                            {data?.sourceLabel}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 text-[11px]">
                          {data?.notes && data.notes.length > 0 ? (
                            <div className="space-y-0.5">
                              {data.notes.map((n, nIdx) => (
                                <span key={nIdx} className="block text-slate-800 font-medium">
                                  • {n}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <div className="flex items-center justify-center gap-1.5 font-mono text-[10px]">
                            <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 rounded font-semibold">
                              H:{data?.cumulative.hadir || 0}
                            </span>
                            <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 rounded">
                              S:{data?.cumulative.sakit || 0}
                            </span>
                            <span className="px-1.5 py-0.5 bg-amber-50 text-amber-700 rounded">
                              I:{data?.cumulative.izin || 0}
                            </span>
                            <span className="px-1.5 py-0.5 bg-rose-50 text-rose-700 rounded font-bold">
                              A:{data?.cumulative.alpa || 0}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Official Print Report Modal (Admin Only) */}
      <PrintReportModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        title={`REKAPITULASI KEHADIRAN SISWA KELAS ${myClassId}`}
        subtitle={`Tanggal: ${selectedDate} (${selectedDayName}) · Rombel: ${myClassRoom?.name || myClassId} · Wali Kelas: ${walasName}`}
        signeeLeftTitle={`Wali Kelas ${myClassId}`}
        signeeLeftName={walasName}
        signeeLeftNip={walasNip}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-4 gap-2 text-center text-[11px] mb-3 p-2 bg-slate-50 border border-slate-300 rounded">
            <div>
              <span className="text-slate-500 block">Total Siswa</span>
              <strong className="text-slate-900 font-mono text-sm">{totalStudentsCount}</strong>
            </div>
            <div>
              <span className="text-slate-500 block">Hadir</span>
              <strong className="text-emerald-700 font-mono text-sm">{recapH}</strong>
            </div>
            <div>
              <span className="text-slate-500 block">Sakit / Izin</span>
              <strong className="text-blue-700 font-mono text-sm">{recapS + recapI}</strong>
            </div>
            <div>
              <span className="text-slate-500 block">Alpa</span>
              <strong className="text-rose-700 font-mono text-sm">{recapA}</strong>
            </div>
          </div>

          <table className="w-full text-left border-collapse border border-slate-400 text-xs">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-400 font-bold text-center">
                <th className="border border-slate-400 py-1 px-2 w-8">No</th>
                <th className="border border-slate-400 py-1 px-2 w-20">NIS</th>
                <th className="border border-slate-400 py-1 px-3 text-left">Nama Siswa</th>
                <th className="border border-slate-400 py-1 px-2 w-10">L/P</th>
                <th className="border border-slate-400 py-1 px-3 w-24">Status</th>
                <th className="border border-slate-400 py-1 px-3 text-left">Catatan Walas / KBM</th>
                <th className="border border-slate-400 py-1 px-2 w-28">Rekap Semester</th>
              </tr>
            </thead>
            <tbody>
              {classStudents.map((st, idx) => {
                const data = studentRecapMap[st.id];
                return (
                  <tr key={st.id} className="border-b border-slate-300">
                    <td className="border border-slate-300 py-1 px-2 text-center font-mono">{idx + 1}</td>
                    <td className="border border-slate-300 py-1 px-2 font-mono">{st.nis}</td>
                    <td className="border border-slate-300 py-1 px-3 font-semibold">{st.name}</td>
                    <td className="border border-slate-300 py-1 px-2 text-center font-mono">{st.gender}</td>
                    <td className="border border-slate-300 py-1 px-3 text-center font-bold">
                      {data?.status || 'Hadir'}
                    </td>
                    <td className="border border-slate-300 py-1 px-3 text-slate-700 text-[11px]">
                      {data?.notes && data.notes.length > 0 ? data.notes.join('; ') : '-'}
                    </td>
                    <td className="border border-slate-300 py-1 px-2 text-center font-mono text-[10px]">
                      H:{data?.cumulative.hadir || 0} S:{data?.cumulative.sakit || 0} I:{data?.cumulative.izin || 0} A:{data?.cumulative.alpa || 0}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </PrintReportModal>
    </div>
  );
};
