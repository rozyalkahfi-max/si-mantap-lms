import React, { useState, useEffect, useMemo } from 'react';
import {
  CheckSquare,
  Users,
  Calendar,
  Save,
  CheckCircle2,
  Clock,
  Sparkles,
  BookOpen,
  AlertCircle,
  FileSpreadsheet,
  Filter,
  Check,
  CalendarDays,
  ShieldCheck,
  ChevronRight,
  Info,
  UserCheck,
  Lock,
  Unlock,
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
  getTeacherConsolidatedSchedules,
  getTeacherTaughtClasses,
  normalizePersonName,
} from '../../utils/teacherScheduleHelper';
import {
  evaluateAttendanceWindow,
  formatClockHHMM,
  getLocalISODate,
} from '../../utils/attendanceDeadlineHelper';

export const AttendanceView: React.FC<{ initialTab?: 'input' | 'recap' }> = ({ initialTab = 'input' }) => {
  const {
    schedules,
    students,
    classes,
    teachers,
    subjects,
    attendanceSessions,
    saveAttendanceSession,
    addViolation,
    settings,
  } = useSchool();
  const { currentUser, activeRole } = useAuth();

  // Determine user mode
  const isAdminOrKepsek = activeRole === 'admin_operator' || activeRole === 'kepala_sekolah';
  const isTeacher = !isAdminOrKepsek;

  // High-precision teacher resolution (never defaults to G01)
  const teacherProfile = useMemo(() => {
    return resolveTeacherProfile(currentUser, teachers);
  }, [currentUser, teachers]);

  const teacherCode = teacherProfile.teacherCode;
  const teacherName = teacherProfile.teacherName || currentUser?.name || '';
  const teacherMasterSubject = teacherProfile.subject || currentUser?.subject || '';

  // Admin filter state: allow admin/kepsek to filter by teacher or view all
  const [adminTeacherFilter, setAdminTeacherFilter] = useState<string>('all');

  // Strict isolation: Guru can ONLY see their own schedules from system data
  const availableConsolidatedSchedules: ConsolidatedScheduleItem[] = useMemo(() => {
    if (isTeacher) {
      return getTeacherConsolidatedSchedules(schedules, currentUser, teachers);
    }

    // Admin / Kepsek view
    if (adminTeacherFilter !== 'all') {
      const filtered = schedules.filter((s) => s.teacherCode.toLowerCase() === adminTeacherFilter.toLowerCase());
      return consolidateScheduleItems(filtered);
    }
    return consolidateScheduleItems(schedules);
  }, [schedules, isTeacher, currentUser, teachers, adminTeacherFilter]);

  // List of taught subjects for the active teacher (strictly their own subjects!)
  const taughtSubjects = useMemo(() => {
    const map = new Map<string, { code: string; name: string }>();
    availableConsolidatedSchedules.forEach((s) => {
      if (!map.has(s.subjectCode)) {
        map.set(s.subjectCode, { code: s.subjectCode, name: s.subjectName });
      }
    });
    // Fallback to master subject if schedule not populated yet
    if (map.size === 0 && teacherMasterSubject) {
      map.set(teacherMasterSubject, { code: teacherMasterSubject, name: teacherMasterSubject });
    }
    return Array.from(map.values());
  }, [availableConsolidatedSchedules, teacherMasterSubject]);

  // Auto-selected primary subject
  const primarySubjectName = useMemo(() => {
    if (taughtSubjects.length > 0) {
      return taughtSubjects[0].name;
    }
    return teacherMasterSubject || 'Mata Pelajaran';
  }, [taughtSubjects, teacherMasterSubject]);

  // Unique classes taught by this teacher
  const taughtClassIds = useMemo(() => {
    return Array.from(new Set(availableConsolidatedSchedules.map((s) => s.classId))).sort();
  }, [availableConsolidatedSchedules]);

  // Live app clock (ticks every 15s so deadline lock triggers automatically when lesson ends)
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  // Date selection: check for target date from dashboard or default to today (local timezone)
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

  // Calculate day name in Indonesian from selectedDate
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

  // Subject filter (for teachers with multiple subjects, defaults to 'all' or single subject)
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('all');
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('all');

  // Filter schedules matching the current subject and class filters
  const filteredConsolidatedSchedules = useMemo(() => {
    return availableConsolidatedSchedules.filter((s) => {
      if (selectedSubjectFilter !== 'all' && s.subjectCode !== selectedSubjectFilter) return false;
      if (selectedClassFilter !== 'all' && s.classId !== selectedClassFilter) return false;
      return true;
    });
  }, [availableConsolidatedSchedules, selectedSubjectFilter, selectedClassFilter]);

  // Schedules that match the selected day (e.g. Senin)
  const schedulesOnSelectedDay = useMemo(() => {
    return filteredConsolidatedSchedules.filter((s) => s.day === selectedDayName);
  }, [filteredConsolidatedSchedules, selectedDayName]);

  // Schedule ID selection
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

  // Intelligent auto-selection:
  // 1. If stored target schedule exists in available list, pick it.
  // 2. Otherwise pick schedule matching the selected day.
  // 3. Otherwise pick first available schedule.
  useEffect(() => {
    if (availableConsolidatedSchedules.length === 0) {
      setSelectedScheduleId('');
      return;
    }

    // Check if current selectedScheduleId is still valid in availableConsolidatedSchedules
    const isCurrentlyValid = availableConsolidatedSchedules.some((s) => s.id === selectedScheduleId);

    // If day changed or current selection is invalid, attempt auto-selection for selected day
    if (!isCurrentlyValid || schedulesOnSelectedDay.length > 0) {
      const matchForDay = schedulesOnSelectedDay.find((s) => s.id === selectedScheduleId) || schedulesOnSelectedDay[0];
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
  const [truantAlerts, setTruantAlerts] = useState<string[]>([]);

  // Currently active consolidated schedule
  const currentSchedule = availableConsolidatedSchedules.find((s) => s.id === selectedScheduleId);

  // Students belonging to the current class
  const classStudents = useMemo(() => {
    if (!currentSchedule) return [];
    return students.filter((s) => s.classId === currentSchedule.classId);
  }, [currentSchedule, students]);

  // Existing session for this consolidated schedule & date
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

  // Reset admin emergency override whenever schedule or date changes
  useEffect(() => {
    setAdminUnlockOverride(false);
  }, [selectedScheduleId, selectedDate]);

  // Today's expired missed sessions for this teacher (or filtered view) to surface in Recap tab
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

  // Attendance state for students
  const [records, setRecords] = useState<Record<string, AttendanceStatus>>({});
  const [studentNotes, setStudentNotes] = useState<Record<string, string>>({});

  // Sync with existing session or initialize all as Hadir
  useEffect(() => {
    if (existingSession) {
      setRecords(existingSession.records);
      setStudentNotes(existingSession.studentNotes || {});
      setTopic(existingSession.topic);
      setNotes(existingSession.notes || '');
    } else {
      const initialRecords: Record<string, AttendanceStatus> = {};
      const initialNotes: Record<string, string> = {};
      classStudents.forEach((st) => {
        initialRecords[st.id] = 'Hadir';
        initialNotes[st.id] = '';
      });
      setRecords(initialRecords);
      setStudentNotes(initialNotes);
    }
    setSaveSuccess(false);
    setTruantAlerts([]);
  }, [selectedScheduleId, selectedDate, existingSession, classStudents]);

  const handleStatusChange = (studentId: string, status: AttendanceStatus) => {
    if (isFormLocked) return;
    setRecords((prev) => ({
      ...prev,
      [studentId]: status,
    }));
  };

  const handleStudentNoteChange = (studentId: string, text: string) => {
    if (isFormLocked) return;
    setStudentNotes((prev) => ({
      ...prev,
      [studentId]: text,
    }));
  };

  const handleMarkAll = (status: AttendanceStatus) => {
    if (isFormLocked) return;
    const updated: Record<string, AttendanceStatus> = {};
    classStudents.forEach((st) => {
      updated[st.id] = status;
    });
    setRecords(updated);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSchedule || isFormLocked) return;

    // 1. Save attendance session including studentNotes
    saveAttendanceSession({
      scheduleId: currentSchedule.id,
      date: selectedDate,
      classId: currentSchedule.classId,
      subjectCode: currentSchedule.subjectCode,
      subjectName: currentSchedule.subjectName,
      teacherCode: currentSchedule.teacherCode,
      teacherName: currentSchedule.teacherName,
      period: currentSchedule.period,
      topic,
      records,
      studentNotes,
      notes,
    });

    // 2. Auto-sync truant violations (+15 points) if teacher enters "membolos" or "bolos"
    const detectedTruants: string[] = [];
    classStudents.forEach((st) => {
      const note = (studentNotes[st.id] || '').trim();
      if (/membolos|bolos/i.test(note)) {
        detectedTruants.push(st.name);
        addViolation({
          studentId: st.id,
          studentName: st.name,
          classId: currentSchedule.classId,
          date: selectedDate,
          category: 'Sedang',
          violationType: 'Ketidakhadiran / Disiplin KBM',
          violationName: `Meninggalkan kelas saat KBM (Membolos Jam Pelajaran - ${currentSchedule.subjectName})`,
          description: `Siswa membolos pada jam pelajaran ${currentSchedule.subjectName}. Catatan guru: "${note}".`,
          points: 15,
          reporterCode: currentSchedule.teacherCode,
          reporterName: `${currentSchedule.teacherName} (Guru Mapel)`,
          reportedBy: `${currentSchedule.teacherName} (Guru Mapel)`,
          status: 'Terverifikasi',
          followUp: `Keterangan Absensi: "${note}". Poin otomatis tersinkron dari modul absensi KBM.`,
          notes: `Keterangan Absensi: "${note}". Poin otomatis tersinkron dari modul absensi KBM.`,
        });
      }
    });

    setTruantAlerts(detectedTruants);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 5000);
  };

  // Metrics
  const totalCount = classStudents.length;
  const hadirCount = Object.values(records).filter((s) => s === 'Hadir').length;
  const sakitCount = Object.values(records).filter((s) => s === 'Sakit').length;
  const izinCount = Object.values(records).filter((s) => s === 'Izin').length;
  const alpaCount = Object.values(records).filter((s) => s === 'Alpa').length;
  const attendanceRate = totalCount > 0 ? Math.round((hadirCount / totalCount) * 100) : 0;

  // Filter sessions for recap tab (STRICT: Teacher ONLY sees their own records!)
  const filteredSessions = useMemo(() => {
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

      return attendanceSessions.filter((ses) => {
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
      return attendanceSessions.filter(
        (ses) => ses.teacherCode.toLowerCase() === adminTeacherFilter.toLowerCase()
      );
    }
    return attendanceSessions;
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
      sheetName: 'Rekap Presensi KBM',
      filename: `Rekap_Presensi_${teacherCode || 'Guru'}_${new Date().toISOString().slice(0, 10)}.xlsx`,
      documentTitle: 'REKAPITULASI PRESENSI & JURNAL KEGIATAN BELAJAR MENGAJAR (KBM)',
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
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">
              {isTeacher ? 'Presensi Pembelajaran Mata Pelajaran' : 'Modul Absensi Siswa Terintegrasi'}
            </h2>
            {isTeacher && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                Otomatis Sesuai Mapel Anda
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {isTeacher
              ? `Presensi pembelajaran terpadu untuk ${teacherName} (${primarySubjectName}). Jadwal guru lain disembunyikan.`
              : 'Presensi KBM seluruh guru pengampu berdasarkan jadwal harian, otomatis terhubung ke jurnal mengajar dan wali kelas.'}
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
            Form Absensi Sesi
          </button>
          <button
            onClick={() => setActiveTab('recap')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'recap'
                ? 'bg-blue-700 text-white shadow-2xs'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            Riwayat & Rekap Saya
          </button>
        </div>
      </div>

      {/* Teacher Mapel Context Card (Guarantees user knows exact subject & no other teachers) */}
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
                {isTeacher ? primarySubjectName : 'Portal Absensi KBM Satuan Pendidikan'}
              </h3>
              <p className="text-xs text-slate-300 mt-0.5 flex flex-wrap items-center gap-2 font-mono">
                <span>Pengampu: <strong className="text-white font-sans">{isTeacher ? teacherName : (currentUser?.name || 'Administrator')}</strong></span>
                {teacherCode && <span>· Kode Guru: <strong className="text-blue-300">{teacherCode}</strong></span>}
                <span>· Rombel: <strong className="text-emerald-300">{taughtClassIds.join(', ') || 'Belum ada'}</strong></span>
              </p>
            </div>
          </div>

          {/* Teacher Multiple Subject or Admin Teacher Filter */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isTeacher && taughtSubjects.length > 1 && (
              <div className="flex items-center gap-1.5 bg-slate-800/80 p-1 rounded-lg border border-slate-700 text-xs">
                <span className="text-slate-400 text-[11px] px-1 font-semibold">Pilih Mapel Anda:</span>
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
                Sesuai kebijakan keamanan, jadwal mengajar milik guru lain tidak ditampilkan pada akun Anda.
              </p>
              <div className="mt-4 p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-xs max-w-md mx-auto flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>Silakan hubungi Waka Kurikulum atau Operator Admin untuk penugasan jam mengajar mapel Anda.</span>
              </div>
            </div>
          ) : (
            <>
              {/* Schedule & Date Selector Card */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  {/* Date Input */}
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

                  {/* Schedule Selector - STRICTLY filtered to this teacher's teaching schedule for this day */}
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
                        <p className="text-[11px] text-amber-800 mt-1">
                          Sesuai data sistem, Anda hanya dapat menginput presensi pada kelas dan hari yang Anda ampu.
                        </p>
                        {availableConsolidatedSchedules.length > 0 && (
                          <div className="mt-2.5 pt-2 border-t border-amber-200/80 flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-semibold text-amber-900">
                              Pilih Hari Mengajar Anda:
                            </span>
                            {Array.from(new Set(availableConsolidatedSchedules.map((s) => s.day))).map((day) => {
                              const dayCount = availableConsolidatedSchedules.filter((s) => s.day === day).length;
                              return (
                                <button
                                  key={day}
                                  type="button"
                                  onClick={() => {
                                    const daysIndexMap: Record<string, number> = {
                                      Minggu: 0,
                                      Senin: 1,
                                      Selasa: 2,
                                      Rabu: 3,
                                      Kamis: 4,
                                      Jumat: 5,
                                      Sabtu: 6,
                                    };
                                    const targetDayIdx = daysIndexMap[day] ?? 1;
                                    const currentD = new Date(selectedDate + 'T00:00:00');
                                    const currentDayIdx = currentD.getDay();
                                    let diff = targetDayIdx - currentDayIdx;
                                    if (diff < 0) diff += 7;
                                    currentD.setDate(currentD.getDate() + diff);
                                    setSelectedDate(currentD.toISOString().split('T')[0]);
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
                      /* Single session: clean prominent card */
                      (() => {
                        const onlySch = schedulesOnSelectedDay[0];
                        const isSub = Boolean(findAttendanceForConsolidated(attendanceSessions, onlySch, selectedDate));
                        const ev = evaluateAttendanceWindow(onlySch, selectedDate, isSub, now);
                        return (
                          <div
                            className={`p-2.5 border rounded-lg flex flex-wrap items-center justify-between gap-2 ${
                              ev.isExpiredMissed
                                ? 'bg-rose-50/90 border-rose-300'
                                : 'bg-blue-50/80 border-blue-200'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2.5 py-1 rounded text-white font-bold text-xs ${
                                  ev.isExpiredMissed ? 'bg-rose-700' : 'bg-blue-700'
                                }`}
                              >
                                Kelas {onlySch.classId}
                              </span>
                              <span className="font-bold text-xs text-slate-900">
                                {onlySch.subjectName}
                              </span>
                              <span className="text-xs text-slate-600 font-mono">
                                ({onlySch.periodDisplay} · {ev.startTime} - {ev.endTime} WIB)
                              </span>
                            </div>
                            {isSub ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                Presensi Tersimpan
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
                                Belum Diabsen (Batas {ev.endTime} WIB)
                              </span>
                            )}
                          </div>
                        );
                      })()
                    ) : (
                      /* Multiple sessions for today: select dropdown and quick buttons */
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
                              ? '✓ Sudah Disimpan'
                              : ev.isExpiredMissed
                              ? '🔒 TIDAK ADA DATA (Lewat Jam)'
                              : ev.status === 'ongoing'
                              ? `⏱ Berlangsung (Batas ${ev.endTime} WIB)`
                              : `⚠ Belum Diabsen (Batas ${ev.endTime} WIB)`;
                            return (
                              <option key={s.id} value={s.id}>
                                Kelas {s.classId} · {s.subjectName} ({s.periodDisplay} - {ev.startTime} s/d {ev.endTime} WIB) {statusSuffix}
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
                                <span
                                  className={`text-[10px] font-mono ${
                                    isSelected
                                      ? ev.isExpiredMissed
                                        ? 'text-rose-200'
                                        : 'text-blue-200'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  ({s.periodDisplay})
                                </span>
                                {isSubmitted ? (
                                  <span className="w-2 h-2 rounded-full bg-emerald-400" title="Sudah diabsen" />
                                ) : ev.isExpiredMissed ? (
                                  <span className="w-2 h-2 rounded-full bg-rose-500" title="TIDAK ADA DATA (Lewat Jam)" />
                                ) : (
                                  <span className="w-2 h-2 rounded-full bg-amber-400" title="Belum diabsen" />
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
                        Mapel: <strong className="text-slate-900 font-bold">{currentSchedule.subjectName}</strong> ({currentSchedule.subjectCode})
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
                          Sudah disimpan: {new Date(existingSession.submittedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB
                        </span>
                      ) : isExpiredMissed ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-100 text-rose-800 font-bold border border-rose-300">
                          <Lock className="w-3.5 h-3.5 text-rose-600" />
                          TIDAK ADA DATA · Lewat Batas {currentWindowEval.endTime} WIB
                        </span>
                      ) : currentWindowEval.status === 'ongoing' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-100 text-amber-800 font-bold border border-amber-200">
                          <Clock className="w-3.5 h-3.5 text-amber-600" />
                          Sisa {currentWindowEval.remainingMinutes ?? 0} menit s/d {currentWindowEval.endTime} WIB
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
                        isExpiredMissed
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-700 text-white'
                      }`}
                    >
                      <Lock className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-extrabold tracking-tight">
                          {isExpiredMissed
                            ? 'Input Absensi Terkunci — Lewat Jam Pembelajaran (TIDAK ADA DATA)'
                            : 'Jam Pembelajaran Telah Berakhir — Presensi Terkunci (Sudah Tersimpan)'}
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
                            <strong className="font-mono">{currentWindowEval.startTime} - {currentWindowEval.endTime} WIB</strong>) telah terlewati
                            (jam aplikasi: <strong className="font-mono">{currentClockLabel} WIB</strong>). Input absensi tidak dapat dilakukan lagi, data absensi kelas otomatis tercatat{' '}
                            <strong className="underline">TIDAK ADA DATA</strong>, dan status ini terpantau langsung oleh <strong>Kepala Sekolah</strong>.
                          </>
                        ) : (
                          <>
                            Presensi untuk sesi <strong>Kelas {currentSchedule.classId} ({currentSchedule.subjectName})</strong> telah tersimpan sebelum batas pukul{' '}
                            <strong className="font-mono">{currentWindowEval.endTime} WIB</strong> dan kini dikunci otomatis karena jam pelajaran telah selesai.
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
                    <span>Mode Koreksi Darurat Admin aktif — sesi ini sebenarnya telah melewati jam pelajaran ({currentWindowEval.endTime} WIB).</span>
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
                <>
                  {/* KPI Strip for Current Session */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-2xs">
                  <span className="text-[10px] font-semibold uppercase text-slate-500">Tingkat Kehadiran</span>
                  <p className="text-2xl font-bold font-mono text-blue-700 mt-0.5 tabular-nums">
                    {attendanceRate}%
                  </p>
                </div>
                <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-xl shadow-2xs">
                  <span className="text-[10px] font-semibold uppercase text-emerald-700">Hadir (H)</span>
                  <p className="text-2xl font-bold font-mono text-emerald-800 mt-0.5 tabular-nums">
                    {hadirCount} <span className="text-xs font-normal text-emerald-600">siswa</span>
                  </p>
                </div>
                <div className="bg-blue-50 border border-blue-200 p-3 rounded-xl shadow-2xs">
                  <span className="text-[10px] font-semibold uppercase text-blue-700">Sakit (S)</span>
                  <p className="text-2xl font-bold font-mono text-blue-800 mt-0.5 tabular-nums">
                    {sakitCount}
                  </p>
                </div>
                <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl shadow-2xs">
                  <span className="text-[10px] font-semibold uppercase text-amber-700">Izin (I)</span>
                  <p className="text-2xl font-bold font-mono text-amber-800 mt-0.5 tabular-nums">
                    {izinCount}
                  </p>
                </div>
                <div className="bg-rose-50 border border-rose-200 p-3 rounded-xl shadow-2xs">
                  <span className="text-[10px] font-semibold uppercase text-rose-700">Alpa / Bolos (A)</span>
                  <p className="text-2xl font-bold font-mono text-rose-800 mt-0.5 tabular-nums">
                    {alpaCount}
                  </p>
                </div>
              </div>

              {/* Quick Actions & Topic Input */}
              <div className={`bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3 ${isFormLocked ? 'opacity-75' : ''}`}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Materi / Topik Pembelajaran Hari Ini
                    </label>
                    <input
                      type="text"
                      value={topic}
                      disabled={isFormLocked}
                      onChange={(e) => setTopic(e.target.value)}
                      placeholder="Contoh: Bab 4 Persamaan Linier & Asesmen Formatif"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Catatan Kejadian / Tindak Lanjut Sesi
                    </label>
                    <input
                      type="text"
                      value={notes}
                      disabled={isFormLocked}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Contoh: Siswa aktif berdiskusi kelompok, tugas mandiri diserahkan"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-600 mr-1">Tandai Cepat:</span>
                    <button
                      type="button"
                      disabled={isFormLocked}
                      onClick={() => handleMarkAll('Hadir')}
                      className="px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-45 disabled:cursor-not-allowed border border-emerald-200 rounded transition-colors cursor-pointer"
                    >
                      Semua Hadir
                    </button>
                    <button
                      type="button"
                      disabled={isFormLocked}
                      onClick={() => handleMarkAll('Sakit')}
                      className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-45 disabled:cursor-not-allowed border border-blue-200 rounded transition-colors cursor-pointer"
                    >
                      Semua Sakit
                    </button>
                    <button
                      type="button"
                      disabled={isFormLocked}
                      onClick={() => handleMarkAll('Izin')}
                      className="px-2.5 py-1 text-xs font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 disabled:opacity-45 disabled:cursor-not-allowed border border-amber-200 rounded transition-colors cursor-pointer"
                    >
                      Semua Izin
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={isFormLocked}
                    onClick={handleSave}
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
                        : `Simpan Presensi Kelas ${currentSchedule?.classId}`}
                    </span>
                  </button>
                </div>
              </div>

              {saveSuccess && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs space-y-1">
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Data presensi pembelajaran berhasil disimpan ke dalam jurnal KBM dan otomatis disinkronkan ke Wali Kelas.</span>
                  </div>
                  {truantAlerts.length > 0 && (
                    <div className="mt-1 pl-6 text-rose-800 font-medium">
                      🚨 <strong>Sanksi Otomatis (+15 Poin):</strong> Tercatat sanksi membolos jam pelajaran untuk siswa:{' '}
                      <span className="font-bold underline">{truantAlerts.join(', ')}</span>. Data telah disinkronkan ke buku pelanggaran siswa, Wali Kelas, dan Guru BK.
                    </div>
                  )}
                </div>
              )}

              {/* Student Attendance List */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-2">
                    <span>Daftar Peserta Didik Kelas {currentSchedule?.classId}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-blue-100 text-blue-800">
                      {classStudents.length} Siswa
                    </span>
                  </span>
                  <span className="text-[11px] text-slate-500 font-mono">
                    Status presensi akan tersimpan langsung ke rekapan kehadiran kelas
                  </span>
                </div>

                {/* Mobile View (< md): NO horizontal slide, pure vertical layout */}
                <div className="md:hidden divide-y divide-slate-200">
                  {classStudents.map((st, idx) => {
                    const currentStatus = records[st.id] || 'Hadir';
                    const currentNote = studentNotes[st.id] || '';
                    const isTruant = /membolos|bolos/i.test(currentNote);

                    return (
                      <div
                        key={st.id}
                        className={`p-3.5 space-y-2.5 transition-colors ${
                          isTruant ? 'bg-rose-50/70 border-l-4 border-rose-500' : 'bg-white'
                        }`}
                      >
                        {/* Format Baris 1: Nama : */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                              Nama :
                            </span>
                            <div className="flex items-baseline gap-1.5 mt-0.5">
                              <span className="text-xs font-mono font-bold text-slate-500 shrink-0">
                                {idx + 1}.
                              </span>
                              <span className="text-sm font-bold text-slate-900 break-words leading-tight">
                                {st.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500 font-mono">
                              <span>NIS: <strong className="text-slate-700">{st.nis}</strong></span>
                              <span>·</span>
                              <span>{st.gender === 'L' ? 'Laki-laki' : 'Perempuan'}</span>
                            </div>
                          </div>

                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold shrink-0 ${
                              currentStatus === 'Hadir'
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : currentStatus === 'Sakit'
                                ? 'bg-blue-100 text-blue-800 border border-blue-300'
                                : currentStatus === 'Izin'
                                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                : 'bg-rose-100 text-rose-800 border border-rose-300'
                            }`}
                          >
                            {currentStatus}
                          </span>
                        </div>

                        {/* Format Baris 2: Ket Hadir : */}
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                            Ket Hadir :
                          </span>
                          <div className="grid grid-cols-4 gap-1.5">
                            {(['Hadir', 'Sakit', 'Izin', 'Alpa'] as AttendanceStatus[]).map((stt) => {
                              const isSelected = currentStatus === stt;
                              let activeClass = 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200';
                              if (isSelected) {
                                if (stt === 'Hadir') activeClass = 'bg-emerald-600 text-white font-bold shadow-xs border-emerald-600';
                                else if (stt === 'Sakit') activeClass = 'bg-blue-600 text-white font-bold shadow-xs border-blue-600';
                                else if (stt === 'Izin') activeClass = 'bg-amber-600 text-white font-bold shadow-xs border-amber-600';
                                else activeClass = 'bg-rose-600 text-white font-bold shadow-xs border-rose-600';
                              }

                              return (
                                <button
                                  key={stt}
                                  type="button"
                                  disabled={isFormLocked}
                                  onClick={() => handleStatusChange(st.id, stt)}
                                  className={`py-1.5 sm:py-2 px-1 text-center rounded-lg text-xs font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${activeClass}`}
                                >
                                  <span className="block leading-tight">{stt}</span>
                                  <span className="text-[10px] opacity-75 font-mono">({stt[0]})</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Catatan / Keterangan Khusus Jam Pelajaran */}
                        <div className="space-y-1 pt-1">
                          <input
                            type="text"
                            disabled={isFormLocked}
                            value={currentNote}
                            onChange={(e) => handleStudentNoteChange(st.id, e.target.value)}
                            placeholder={
                              isExpiredMissed
                                ? 'Input terkunci — sesi lewat jam pembelajaran (TIDAK ADA DATA)'
                                : "Catatan siswa (Ketik 'membolos' untuk sanksi poin)..."
                            }
                            className={`w-full px-3 py-1.5 text-xs border rounded-lg focus:outline-none focus:ring-1 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed ${
                              isTruant
                                ? 'border-rose-400 bg-rose-50/80 text-rose-900 focus:ring-rose-500 font-medium'
                                : 'border-slate-300 bg-slate-50/60 text-slate-900 focus:ring-blue-600'
                            }`}
                          />
                          {isTruant && (
                            <div className="text-[10px] font-bold text-rose-700 bg-rose-100/90 border border-rose-300 px-2 py-0.5 rounded">
                              🚨 Terdeteksi 'Membolos Jam Pelajaran' (+15 Poin Otomatis Saat Simpan)
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop View (>= md): Full spreadsheet table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                        <th className="py-2.5 px-3 w-10 text-center">No</th>
                        <th className="py-2.5 px-3 w-24">NIS</th>
                        <th className="py-2.5 px-3">Nama Siswa</th>
                        <th className="py-2.5 px-2 w-16 text-center">Gender</th>
                        <th className="py-2.5 px-4 text-center w-72">Status Presensi</th>
                        <th className="py-2.5 px-4 min-w-[280px]">Keterangan Khusus / Catatan Jam Pelajaran</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {classStudents.map((st, idx) => {
                        const currentStatus = records[st.id] || 'Hadir';
                        const currentNote = studentNotes[st.id] || '';
                        const isTruant = /membolos|bolos/i.test(currentNote);

                        return (
                          <tr key={st.id} className={isTruant ? 'bg-rose-50/40 hover:bg-rose-50/70' : 'hover:bg-slate-50/80'}>
                            <td className="py-2 px-3 text-center font-mono text-slate-400">
                              {idx + 1}
                            </td>
                            <td className="py-2 px-3 font-mono font-medium text-slate-700">
                              {st.nis}
                            </td>
                            <td className="py-2 px-3 font-semibold text-slate-900">
                              {st.name}
                            </td>
                            <td className="py-2 px-2 text-center text-slate-500 font-mono">
                              {st.gender}
                            </td>
                            <td className="py-2 px-4">
                              <div className="flex items-center justify-center gap-1.5">
                                {(['Hadir', 'Sakit', 'Izin', 'Alpa'] as AttendanceStatus[]).map((stt) => {
                                  const isSelected = currentStatus === stt;
                                  let activeClass = 'bg-slate-100 text-slate-600 hover:bg-slate-200';
                                  if (isSelected) {
                                    if (stt === 'Hadir') activeClass = 'bg-emerald-600 text-white font-bold shadow-2xs';
                                    else if (stt === 'Sakit') activeClass = 'bg-blue-600 text-white font-bold shadow-2xs';
                                    else if (stt === 'Izin') activeClass = 'bg-amber-600 text-white font-bold shadow-2xs';
                                    else activeClass = 'bg-rose-600 text-white font-bold shadow-2xs';
                                  }

                                  return (
                                    <button
                                      key={stt}
                                      type="button"
                                      disabled={isFormLocked}
                                      onClick={() => handleStatusChange(st.id, stt)}
                                      className={`px-2.5 py-1 rounded text-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${activeClass}`}
                                    >
                                      {stt === 'Hadir' ? 'Hadir (H)' : stt === 'Sakit' ? 'Sakit (S)' : stt === 'Izin' ? 'Izin (I)' : 'Alpa (A)'}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                            <td className="py-2 px-4">
                              <div className="space-y-1">
                                <input
                                  type="text"
                                  disabled={isFormLocked}
                                  value={currentNote}
                                  onChange={(e) => handleStudentNoteChange(st.id, e.target.value)}
                                  placeholder={
                                    isExpiredMissed
                                      ? 'Terkunci — sesi lewat jam pelajaran (TIDAK ADA DATA)'
                                      : "Keterangan siswa (Ketik 'membolos' untuk sanksi poin otomatis)..."
                                  }
                                  className={`w-full px-2.5 py-1 text-xs border rounded-lg focus:outline-none focus:ring-1 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed ${
                                    isTruant
                                      ? 'border-rose-400 bg-rose-50/60 text-rose-900 focus:ring-rose-500 font-medium'
                                      : 'border-slate-300 bg-white text-slate-900 focus:ring-blue-600'
                                  }`}
                                />
                                {isTruant && (
                                  <div className="flex items-center gap-1.5 text-[10px] font-bold text-rose-700 bg-rose-100/90 border border-rose-300 px-2 py-0.5 rounded shadow-2xs">
                                    <span>🚨 Sistem: Terdeteksi 'Membolos Jam Pelajaran' (+15 Poin Otomatis Saat Simpan)</span>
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
            </>
          )}
        </>
      )}
    </>
  ) : (
        /* Recap Tab */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold text-slate-800">
                {isTeacher
                  ? `Riwayat Sesi Presensi Anda (${filteredSessions.length} Sesi Terdata)`
                  : `Riwayat Presensi Seluruh Guru (${filteredSessions.length} Sesi Terdata)`}
              </span>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {isTeacher
                  ? 'Menampilkan rekaman presensi pembelajaran khusus mata pelajaran dan sesi mengajar Anda.'
                  : 'Menampilkan data presensi seluruh sesi guru pengampu.'}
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

          {/* Missed / Expired Today Alert in Recap Tab */}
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
                        {schedule.periodDisplay} ({evaluation.startTime}-{evaluation.endTime} WIB) · {schedule.teacherName}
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
                <p className="text-xs font-bold text-slate-700">Belum Ada Riwayat Presensi Tersimpan</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Setelah Anda menyimpan presensi pada Form Absensi Sesi, datanya akan tampil di sini.
                </p>
              </div>
            ) : (
              <>
                {/* Mobile View (< md): Card list, no horizontal scroll */}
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
                            Kelas {ses.classId}
                          </span>
                          <span className="text-xs font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            {rate}% Kehadiran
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

                {/* Desktop View (>= md): Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                        <th className="py-2.5 px-3">Tanggal</th>
                        <th className="py-2.5 px-3">Kelas</th>
                        <th className="py-2.5 px-4">Mata Pelajaran</th>
                        <th className="py-2.5 px-4">Guru Pengampu</th>
                        <th className="py-2.5 px-4">Materi / Topik</th>
                        <th className="py-2.5 px-3 text-center">Hadir</th>
                        <th className="py-2.5 px-3 text-center">Sakit</th>
                        <th className="py-2.5 px-3 text-center">Izin</th>
                        <th className="py-2.5 px-3 text-center">Alpa</th>
                        <th className="py-2.5 px-4 text-right">Persentase</th>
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
                            <td className="py-2 px-4 font-semibold text-slate-900">{ses.subjectName}</td>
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

