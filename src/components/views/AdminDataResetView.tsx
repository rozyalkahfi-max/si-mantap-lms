import React, { useMemo, useState } from 'react';
import {
  Trash2,
  RotateCcw,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Download,
  BookOpen,
  Award,
  CalendarDays,
  Sparkles,
  HeartHandshake,
  Bell,
  History,
  Lock,
  Search,
  Database,
  Layers,
  CheckSquare,
  Square,
  ListFilter,
  CalendarCheck2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchool, OperationalDataCategory } from '../../context/SchoolContext';
import { isCloudBackendConfigured, isCloudflareD1Active } from '../../lib/supabase';

interface CategoryMeta {
  key: OperationalDataCategory;
  label: string;
  sourceBadge: string;
  sourceColor: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

const OPERATIONAL_CATEGORIES: CategoryMeta[] = [
  {
    key: 'attendance_sessions',
    label: 'Jurnal Pembelajaran & Presensi KBM',
    sourceBadge: 'Guru Mapel',
    sourceColor: 'bg-blue-100 text-blue-800 border-blue-200',
    description: 'Semua absensi harian siswa (H/S/I/A), materi pembelajaran, dan catatan KBM yang dikirim guru mapel.',
    icon: BookOpen,
  },
  {
    key: 'grades',
    label: 'Nilai Rekap Mata Pelajaran',
    sourceBadge: 'Guru Mapel',
    sourceColor: 'bg-blue-100 text-blue-800 border-blue-200',
    description: 'Semua nilai akhir mapel (Tugas, Kuis, PH, PTS, PAS, Predikat) yang masuk ke Leger Nilai Wali Kelas.',
    icon: Award,
  },
  {
    key: 'daily_scores',
    label: 'Nilai Harian Per Tanggal',
    sourceBadge: 'Guru Mapel',
    sourceColor: 'bg-blue-100 text-blue-800 border-blue-200',
    description: 'Rincian input nilai tugas, kuis, praktik, proyek, dan ulangan harian per tanggal.',
    icon: Layers,
  },
  {
    key: 'picket_journals',
    label: 'Jurnal Piket Guru',
    sourceBadge: 'Guru Piket',
    sourceColor: 'bg-amber-100 text-amber-800 border-amber-200',
    description: 'Catatan izin keluar/pulang siswa, kejadian luar kelas, dan laporan piket harian (Master Jadwal Piket tetap aman).',
    icon: CalendarDays,
  },
  {
    key: 'attitudes',
    label: 'Penilaian Sikap & Budi Pekerti',
    sourceBadge: 'Wali Kelas & Mapel',
    sourceColor: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    description: 'Semua catatan evaluasi 7 aspek sikap & karakter siswa yang diinput Wali Kelas maupun Guru Mapel.',
    icon: Sparkles,
  },
  {
    key: 'violations',
    label: 'Catatan Pelanggaran & Poin Siswa',
    sourceBadge: 'Mapel / Walas / Piket / BK',
    sourceColor: 'bg-rose-100 text-rose-800 border-rose-200',
    description: 'Semua poin pelanggaran siswa & status tindak lanjut pembinaan (Master Aturan Pelanggaran tetap aman).',
    icon: AlertTriangle,
  },
  {
    key: 'counseling',
    label: 'Catatan & Sesi Konseling BK',
    sourceBadge: 'Guru BK',
    sourceColor: 'bg-rose-100 text-rose-800 border-rose-200',
    description: 'Semua rekam jejak layanan konseling, hasil wawancara, dan monitoring BK (Pembagian Rombel BK tetap aman).',
    icon: HeartHandshake,
  },
  {
    key: 'notifications',
    label: 'Notifikasi Peringatan & Sistem',
    sourceBadge: 'Kepala Sekolah & Sistem',
    sourceColor: 'bg-purple-100 text-purple-800 border-purple-200',
    description: 'Semua riwayat peringatan kelas dari Kepala Sekolah dan notifikasi pelanggaran otomatis.',
    icon: Bell,
  },
  {
    key: 'activity_logs',
    label: 'Riwayat Aktivitas (Audit Trail)',
    sourceBadge: 'Sistem',
    sourceColor: 'bg-slate-200 text-slate-700 border-slate-300',
    description: 'Log jejak aktivitas operasional uji coba agar halaman riwayat aktivitas juga bersih kembali ke nol.',
    icon: History,
  },
];

type InspectTab =
  | 'attendance_sessions'
  | 'picket_journals'
  | 'grades'
  | 'daily_scores'
  | 'attitudes'
  | 'violations'
  | 'counseling'
  | 'notifications';

export const AdminDataResetView: React.FC = () => {
  const { activeRole } = useAuth();
  const {
    // Master data (preserved)
    students,
    teachers,
    classes,
    subjects,
    schedules,
    picketSchedules,
    gatePicketSchedules,
    bkAssignments,
    violationRules,
    settings,
    // Operational submitted data
    attendanceSessions,
    grades,
    dailyScores,
    picketJournals,
    attitudes,
    violations,
    counselingRecords,
    notifications,
    activityLogs,
    // Actions
    deleteAttendanceSession,
    deleteGrade,
    deleteDailyScore,
    deletePicketJournal,
    deleteAttitude,
    deleteViolation,
    deleteCounselingRecord,
    deleteNotification,
    resetOperationalData,
    exportDataBackup,
  } = useSchool();

  const isAdmin = activeRole === 'admin_operator';

  const [viewMode, setViewMode] = useState<'batch_reset' | 'inspect_rows'>('batch_reset');
  const [selectedCategories, setSelectedCategories] = useState<OperationalDataCategory[]>([
    'attendance_sessions',
    'grades',
    'daily_scores',
    'picket_journals',
    'attitudes',
    'violations',
    'counseling',
    'notifications',
    'activity_logs',
  ]);

  // Confirmation modal state
  const [modalCategories, setModalCategories] = useState<OperationalDataCategory[] | null>(null);
  const [modalTitle, setModalTitle] = useState<string>('');
  const [confirmInput, setConfirmInput] = useState<string>('');
  const [switchToGenap, setSwitchToGenap] = useState<boolean>(false);
  const [targetAcademicYear, setTargetAcademicYear] = useState<string>(settings.activeAcademicYear || '2026/2027');

  // Inspect & single-row delete state
  const [inspectTab, setInspectTab] = useState<InspectTab>('attendance_sessions');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [pendingDeleteRowId, setPendingDeleteRowId] = useState<string | null>(null);

  // Toast / Result banner
  const [resultBanner, setResultBanner] = useState<{ title: string; detail: string } | null>(null);

  const countsByKey: Record<OperationalDataCategory, number> = useMemo(
    () => ({
      attendance_sessions: attendanceSessions.length,
      grades: grades.length,
      daily_scores: dailyScores.length,
      picket_journals: picketJournals.length,
      attitudes: attitudes.length,
      violations: violations.length,
      counseling: counselingRecords.length,
      notifications: notifications.length,
      activity_logs: activityLogs.length,
    }),
    [
      attendanceSessions.length,
      grades.length,
      dailyScores.length,
      picketJournals.length,
      attitudes.length,
      violations.length,
      counselingRecords.length,
      notifications.length,
      activityLogs.length,
    ]
  );

  const totalOperationalRecords = useMemo(
    () => Object.values(countsByKey).reduce((acc, n) => acc + n, 0),
    [countsByKey]
  );

  const selectedTotalRecords = useMemo(
    () => selectedCategories.reduce((acc, key) => acc + (countsByKey[key] || 0), 0),
    [selectedCategories, countsByKey]
  );

  const sortedClasses = useMemo(
    () => [...classes].sort((a, b) => a.classId.localeCompare(b.classId, 'id', { numeric: true })),
    [classes]
  );

  if (!isAdmin) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center max-w-xl mx-auto mt-8 shadow-sm">
        <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-4">
          <Lock className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">Menu Khusus Admin Operator</h2>
        <p className="text-sm text-slate-600 mt-2">
          Penghapusan dan reset data serahan transaksi hanya dapat dilakukan oleh akun <strong>Admin Operator</strong>.
        </p>
      </div>
    );
  }

  const toggleCategory = (key: OperationalDataCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const applyPreset = (preset: 'all' | 'mapel' | 'walas_bk' | 'none') => {
    if (preset === 'all') {
      setSelectedCategories(OPERATIONAL_CATEGORIES.map((c) => c.key));
    } else if (preset === 'mapel') {
      setSelectedCategories(['attendance_sessions', 'grades', 'daily_scores', 'picket_journals']);
    } else if (preset === 'walas_bk') {
      setSelectedCategories(['attitudes', 'violations', 'counseling']);
    } else {
      setSelectedCategories([]);
    }
  };

  const openResetModal = (categories: OperationalDataCategory[], title: string, defaultSwitchGenap = false) => {
    if (categories.length === 0) return;
    setModalCategories(categories);
    setModalTitle(title);
    setConfirmInput('');
    setSwitchToGenap(defaultSwitchGenap);
    setTargetAcademicYear(settings.activeAcademicYear || '2026/2027');
  };

  const handleConfirmReset = () => {
    if (!modalCategories || confirmInput.trim().toUpperCase() !== 'RESET') return;

    const result = resetOperationalData(
      modalCategories,
      switchToGenap
        ? { switchToSemester: 'Genap', academicYear: targetAcademicYear.trim() || '2026/2027' }
        : undefined
    );

    const semesterNote = switchToGenap
      ? ` Periode aktif juga telah diubah ke Semester Genap TA ${targetAcademicYear.trim() || '2026/2027'}.`
      : '';

    setResultBanner({
      title: `Berhasil Reset ${result.totalCleared} Data Serahan ke Nol (0)`,
      detail: `${modalCategories.length} kategori data transaksi telah dikosongkan dan langsung tersinkronisasi${
        isCloudBackendConfigured()
          ? isCloudflareD1Active()
            ? ' ke database cloud (Cloudflare D1) & seluruh perangkat guru'
            : ' ke database cloud (Supabase) & seluruh perangkat guru'
          : ' ke penyimpanan lokal'
      }. Seluruh Data Master tetap aman 100%.${semesterNote}`,
    });

    setModalCategories(null);
    setConfirmInput('');
    setSwitchToGenap(false);
  };

  const handleDeleteRow = (type: InspectTab, id: string, label: string) => {
    switch (type) {
      case 'attendance_sessions':
        deleteAttendanceSession(id);
        break;
      case 'picket_journals':
        deletePicketJournal(id);
        break;
      case 'grades':
        deleteGrade(id);
        break;
      case 'daily_scores':
        deleteDailyScore(id);
        break;
      case 'attitudes':
        deleteAttitude(id);
        break;
      case 'violations':
        deleteViolation(id);
        break;
      case 'counseling':
        deleteCounselingRecord(id);
        break;
      case 'notifications':
        deleteNotification(id);
        break;
    }
    setPendingDeleteRowId(null);
    setResultBanner({
      title: '1 Data Berhasil Dihapus',
      detail: `Entri "${label}" telah dihapus dan langsung tersinkronisasi.`,
    });
  };

  // Filtered rows for Inspect & Delete Tab
  const q = searchQuery.trim().toLowerCase();

  const filteredInspectRows = useMemo(() => {
    if (inspectTab === 'attendance_sessions') {
      return [...attendanceSessions]
        .filter((s) => (classFilter === 'ALL' || s.classId === classFilter))
        .filter((s) => !q || `${s.teacherName} ${s.classId} ${s.subjectName} ${s.topic} ${s.date}`.toLowerCase().includes(q))
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((s) => ({
          id: s.id,
          date: `${s.date} · Jam ${s.period}`,
          roleBadge: 'Guru Mapel',
          actor: s.teacherName,
          target: `Kelas ${s.classId} · ${s.subjectName || s.subjectCode}`,
          detail: s.topic || s.notes || 'Sesi presensi KBM',
        }));
    }
    if (inspectTab === 'picket_journals') {
      return [...picketJournals]
        .filter((j) => (classFilter === 'ALL' || !j.classId || j.classId === classFilter))
        .filter((j) => !q || `${j.teacherName} ${j.studentName || ''} ${j.classId || ''} ${j.description} ${j.date}`.toLowerCase().includes(q))
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((j) => ({
          id: j.id,
          date: `${j.date} · ${j.incidentTime}`,
          roleBadge: 'Guru Piket',
          actor: j.teacherName,
          target: j.studentName ? `${j.studentName} (${j.classId || '-'})` : 'Kejadian Umum',
          detail: j.description || j.leaveReason || j.violationType || '-',
        }));
    }
    if (inspectTab === 'grades') {
      return [...grades]
        .filter((g) => (classFilter === 'ALL' || g.classId === classFilter))
        .filter((g) => !q || `${g.studentName} ${g.classId} ${g.subjectName} ${g.teacherCode}`.toLowerCase().includes(q))
        .map((g) => ({
          id: g.id,
          date: g.date || `${g.academicYear} (${g.semester})`,
          roleBadge: 'Guru Mapel',
          actor: `Kode Guru: ${g.teacherCode || '-'}`,
          target: `${g.studentName} (${g.classId}) · ${g.subjectName || g.subjectCode}`,
          detail: `Nilai Akhir: ${g.finalScore} (${g.letterGrade}) · ${g.status}`,
        }));
    }
    if (inspectTab === 'daily_scores') {
      return [...dailyScores]
        .filter((d) => (classFilter === 'ALL' || d.classId === classFilter))
        .filter((d) => !q || `${d.studentName || ''} ${d.classId} ${d.subjectCode} ${d.assessmentType} ${d.topic || ''}`.toLowerCase().includes(q))
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((d) => ({
          id: d.id,
          date: d.date,
          roleBadge: 'Guru Mapel',
          actor: d.subjectCode,
          target: `${d.studentName || d.studentId} (${d.classId})`,
          detail: `${d.assessmentType}${d.topic ? ` — ${d.topic}` : ''}: Nilai ${d.score}`,
        }));
    }
    if (inspectTab === 'attitudes') {
      return [...attitudes]
        .filter((a) => (classFilter === 'ALL' || a.classId === classFilter))
        .filter((a) => !q || `${a.studentName} ${a.classId} ${a.evaluatorName} ${a.notes}`.toLowerCase().includes(q))
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((a) => ({
          id: a.id,
          date: a.date,
          roleBadge: a.evaluatorRole,
          actor: a.evaluatorName,
          target: `${a.studentName} (${a.classId})`,
          detail: `Dis:${a.discipline} TJ:${a.responsibility} Jjr:${a.honesty} KS:${a.cooperation} Snt:${a.politeness} — ${a.notes || '-'}`,
        }));
    }
    if (inspectTab === 'violations') {
      return [...violations]
        .filter((v) => (classFilter === 'ALL' || v.classId === classFilter))
        .filter((v) => !q || `${v.studentName} ${v.classId} ${v.violationType} ${v.reporterName} ${v.date}`.toLowerCase().includes(q))
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((v) => ({
          id: v.id,
          date: v.date,
          roleBadge: 'Pelanggaran',
          actor: v.reporterName,
          target: `${v.studentName} (${v.classId})`,
          detail: `[${v.category} +${v.points} Poin] ${v.violationType || v.violationName || '-'}`,
        }));
    }
    if (inspectTab === 'counseling') {
      return [...counselingRecords]
        .filter((c) => (classFilter === 'ALL' || c.classId === classFilter))
        .filter((c) => !q || `${c.studentName} ${c.classId} ${c.counselorName} ${c.identifiedProblem}`.toLowerCase().includes(q))
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((c) => ({
          id: c.id,
          date: c.date,
          roleBadge: 'Guru BK',
          actor: c.counselorName,
          target: `${c.studentName} (${c.classId}) · ${c.totalPoints} Poin`,
          detail: `${c.identifiedProblem} (${c.status})`,
        }));
    }
    return [...notifications]
      .filter((n) => !q || `${n.title} ${n.message} ${n.senderName || ''}`.toLowerCase().includes(q))
      .map((n) => ({
        id: n.id,
        date: n.createdAt.slice(0, 16).replace('T', ' '),
        roleBadge: n.urgent ? 'Peringatan' : 'Sistem',
        actor: n.senderName || 'Sistem',
        target: n.targetTeacherName || (n.targetClassId ? `Kelas ${n.targetClassId}` : n.targetRoles.join(', ')),
        detail: `${n.title} — ${n.message}`,
      }));
  }, [
    inspectTab,
    attendanceSessions,
    picketJournals,
    grades,
    dailyScores,
    attitudes,
    violations,
    counselingRecords,
    notifications,
    classFilter,
    q,
  ]);

  const modalTotalCount = useMemo(
    () => (modalCategories || []).reduce((acc, k) => acc + (countsByKey[k] || 0), 0),
    [modalCategories, countsByKey]
  );

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-rose-950 to-slate-900 rounded-2xl p-6 text-white shadow-lg border border-rose-900/40">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-500/20 border border-rose-400/30 text-rose-200 text-xs font-semibold mb-2">
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Manajemen Reset Uji Coba &amp; Persiapan Semester Genap 2026/2027</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              Hapus &amp; Reset Data Serahan (Guru Mapel, Walas &amp; BK)
            </h1>
            <p className="text-slate-300 text-sm mt-1 max-w-2xl leading-relaxed">
              Gunakan menu ini setelah uji coba hari Kamis untuk mengosongkan kembali seluruh data kiriman operasional (Jurnal KBM, Nilai, Piket, Sikap, Pelanggaran, Konseling BK) menjadi <strong>nol (0)</strong> tanpa menghapus satu pun Data Master sekolah.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={exportDataBackup}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>1. Cadangkan Arsip (JSON)</span>
            </button>
            <button
              type="button"
              disabled={totalOperationalRecords === 0}
              onClick={() =>
                openResetModal(
                  OPERATIONAL_CATEGORIES.map((c) => c.key),
                  'Reset Semua Data Uji Coba / Serahan ke Nol (0)',
                  false
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold shadow-md transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>2. Reset Semua Serahan ke 0 ({totalOperationalRecords})</span>
            </button>
          </div>
        </div>

        {/* Active Semester & Readiness Strip */}
        <div className="mt-5 pt-4 border-t border-white/10 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="bg-white/5 border border-white/10 rounded-xl p-3 flex items-center gap-3">
            <CalendarCheck2 className="w-5 h-5 text-amber-300 shrink-0" />
            <div>
              <p className="text-[11px] text-slate-300">Periode Aktif Saat Ini</p>
              <p className="font-bold text-white">
                TA {settings.activeAcademicYear} · Semester {settings.activeSemester}
              </p>
            </div>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-xl p-3 flex items-center gap-3">
            <Database className="w-5 h-5 text-rose-300 shrink-0" />
            <div>
              <p className="text-[11px] text-slate-300">Total Data Serahan Aktif</p>
              <p className="font-bold text-white">
                {totalOperationalRecords === 0 ? '0 Data (Sudah Bersih / Siap Pakai)' : `${totalOperationalRecords} Data Terkirim`}
              </p>
            </div>
          </div>
          <div className="bg-emerald-500/10 border border-emerald-400/30 rounded-xl p-3 flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-300 shrink-0" />
            <div>
              <p className="text-[11px] text-emerald-200">Status Data Master &amp; Pengaturan</p>
              <p className="font-bold text-white">100% Aman &amp; Tidak Ikut Terhapus</p>
            </div>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {resultBanner && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-start justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-emerald-950">{resultBanner.title}</h3>
              <p className="text-xs text-emerald-800 mt-0.5 leading-relaxed">{resultBanner.detail}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setResultBanner(null)}
            className="text-xs font-semibold text-emerald-700 hover:underline shrink-0 cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Protected Master Data Guarantee Box */}
      <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4">
        <div className="flex items-center gap-2 text-emerald-900 font-bold text-xs mb-2.5">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>Data Master &amp; Konfigurasi Sekolah yang TETAP AMAN (Tidak Akan Dihapus):</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-[11px]">
          {[
            { label: 'Siswa', val: students.length },
            { label: 'Guru', val: teachers.length },
            { label: 'Kelas', val: classes.length },
            { label: 'Mapel', val: subjects.length },
            { label: 'Jadwal KBM', val: schedules.length },
            { label: 'Master Piket', val: picketSchedules.length + gatePicketSchedules.length },
            { label: 'Plot BK', val: bkAssignments.length },
            { label: 'Aturan Poin', val: violationRules.length },
          ].map((m) => (
            <div
              key={m.label}
              className="bg-white border border-emerald-200/80 rounded-lg px-2.5 py-2 text-center"
            >
              <div className="font-bold text-emerald-800 text-sm tabular-nums">{m.val}</div>
              <div className="text-slate-600 font-medium">{m.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Mode Switcher Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-4 pt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setViewMode('batch_reset')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-bold rounded-t-xl border-b-2 transition-colors cursor-pointer ${
                viewMode === 'batch_reset'
                  ? 'border-rose-600 text-rose-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reset Massal / Per Kategori ke Nol (0)</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('inspect_rows')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-bold rounded-t-xl border-b-2 transition-colors cursor-pointer ${
                viewMode === 'inspect_rows'
                  ? 'border-blue-600 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <ListFilter className="w-4 h-4" />
              <span>Inspeksi &amp; Hapus Per Baris ({totalOperationalRecords - activityLogs.length})</span>
            </button>
          </div>
        </div>

        {/* ================================================================= */}
        {/* MODE 1: BATCH & PER-CATEGORY RESET TO ZERO                        */}
        {/* ================================================================= */}
        {viewMode === 'batch_reset' && (
          <div className="p-5 space-y-5">
            {/* Quick Presets */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-600">Pilih Cepat:</span>
                <button
                  type="button"
                  onClick={() => applyPreset('all')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
                >
                  Semua Kategori ({totalOperationalRecords})
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('mapel')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 cursor-pointer"
                >
                  Serahan Guru Mapel &amp; Piket
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('walas_bk')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100 cursor-pointer"
                >
                  Serahan Walas &amp; BK
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('none')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-slate-600 border border-slate-200 hover:bg-slate-100 cursor-pointer"
                >
                  Kosongkan Pilihan
                </button>
              </div>

              <button
                type="button"
                disabled={selectedCategories.length === 0 || selectedTotalRecords === 0}
                onClick={() =>
                  openResetModal(
                    selectedCategories,
                    `Reset ${selectedCategories.length} Kategori Terpilih ke Nol (0)`,
                    false
                  )
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>
                  Hapus Kategori Terpilih ({selectedTotalRecords} Data → 0)
                </span>
              </button>
            </div>

            {/* Category Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {OPERATIONAL_CATEGORIES.map((cat) => {
                const Icon = cat.icon;
                const count = countsByKey[cat.key];
                const isSelected = selectedCategories.includes(cat.key);
                const isEmpty = count === 0;

                return (
                  <div
                    key={cat.key}
                    className={`rounded-xl border p-4 transition-all flex flex-col justify-between gap-3 ${
                      isSelected
                        ? 'border-rose-300 bg-rose-50/30 ring-1 ring-rose-200'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleCategory(cat.key)}
                          className="flex items-start gap-2.5 text-left cursor-pointer"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <div className="flex items-center gap-1.5">
                              <Icon className="w-4 h-4 text-slate-700 shrink-0" />
                              <h3 className="text-xs font-bold text-slate-900 leading-snug">
                                {cat.label}
                              </h3>
                            </div>
                            <span
                              className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${cat.sourceColor}`}
                            >
                              {cat.sourceBadge}
                            </span>
                          </div>
                        </button>

                        <span
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums shrink-0 ${
                            isEmpty
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {count}
                        </span>
                      </div>

                      <p className="text-[11px] text-slate-600 mt-2.5 leading-relaxed">
                        {cat.description}
                      </p>
                    </div>

                    <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                      <span
                        className={`text-[11px] font-semibold ${
                          isEmpty ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {isEmpty ? 'Sudah Nol (0)' : `${count} data aktif`}
                      </span>
                      <button
                        type="button"
                        disabled={isEmpty}
                        onClick={() => openResetModal([cat.key], `Reset ${cat.label} ke Nol (0)`, false)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Reset ke 0</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Dedicated Semester 2 Launch Card */}
            <div className="bg-gradient-to-r from-indigo-50 to-blue-50 border border-indigo-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-indigo-950">
                  Tombol Cepat: Bersihkan Data Uji Coba &amp; Mulai Operasi Penuh Semester Genap (TA 2026/2027)
                </h3>
                <p className="text-xs text-indigo-800 mt-1 max-w-2xl leading-relaxed">
                  Setelah uji coba hari Kamis selesai, klik tombol ini untuk mereset seluruh 9 kategori serahan ke <strong>nol (0)</strong> sekaligus mengubah periode aktif menjadi <strong>Semester Genap · Tahun Ajaran 2026/2027</strong>. Seluruh data siswa, guru, rombel, jadwal KBM, jadwal piket, dan kop surat tetap utuh.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  openResetModal(
                    OPERATIONAL_CATEGORIES.map((c) => c.key),
                    'Reset Uji Coba ke Nol & Aktifkan Semester Genap 2026/2027',
                    true
                  )
                }
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm shrink-0 cursor-pointer"
              >
                <CalendarCheck2 className="w-4 h-4" />
                <span>Reset ke 0 &amp; Masuk Semester 2</span>
              </button>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* MODE 2: INSPECT & DELETE INDIVIDUAL SUBMITTED ROWS                */}
        {/* ================================================================= */}
        {viewMode === 'inspect_rows' && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'attendance_sessions', label: `Jurnal KBM (${attendanceSessions.length})` },
                  { id: 'picket_journals', label: `Jurnal Piket (${picketJournals.length})` },
                  { id: 'grades', label: `Nilai Mapel (${grades.length})` },
                  { id: 'daily_scores', label: `Nilai Harian (${dailyScores.length})` },
                  { id: 'attitudes', label: `Sikap (${attitudes.length})` },
                  { id: 'violations', label: `Pelanggaran (${violations.length})` },
                  { id: 'counseling', label: `Konseling BK (${counselingRecords.length})` },
                  { id: 'notifications', label: `Notifikasi (${notifications.length})` },
                ] as Array<{ id: InspectTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setInspectTab(tab.id);
                    setPendingDeleteRowId(null);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    inspectTab === tab.id
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                {inspectTab !== 'notifications' && (
                  <select
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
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
                <div className="relative flex-1 min-w-[200px] max-w-md">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama guru, siswa, tanggal, atau keterangan..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={countsByKey[inspectTab] === 0}
                onClick={() => {
                  const meta = OPERATIONAL_CATEGORIES.find((c) => c.key === inspectTab);
                  openResetModal([inspectTab], `Reset Semua ${meta?.label || inspectTab} ke Nol (0)`, false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Kosongkan Tab Ini ke 0</span>
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-900 text-white">
                  <tr>
                    <th className="px-3 py-2.5 text-center w-10">No</th>
                    <th className="px-3 py-2.5">Tanggal / Waktu</th>
                    <th className="px-3 py-2.5">Pengirim</th>
                    <th className="px-3 py-2.5">Sasaran / Kelas</th>
                    <th className="px-3 py-2.5">Ringkasan Data</th>
                    <th className="px-3 py-2.5 text-center w-36">Aksi Hapus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInspectRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                        Tidak ada data pada tab ini (0 data).
                      </td>
                    </tr>
                  ) : (
                    filteredInspectRows.slice(0, 120).map((row, idx) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 text-center text-slate-500">{idx + 1}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-slate-700">
                          {row.date}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-800">{row.actor}</div>
                          <span className="text-[10px] text-slate-500">{row.roleBadge}</span>
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-800">{row.target}</td>
                        <td className="px-3 py-2.5 text-slate-600 max-w-md">{row.detail}</td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          {pendingDeleteRowId === row.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDeleteRow(inspectTab, row.id, `${row.actor} — ${row.target}`)}
                                className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                              >
                                Ya, Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDeleteRowId(null)}
                                className="px-2 py-1 rounded-md bg-slate-200 hover:bg-slate-300 text-slate-700 text-[11px] font-semibold cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPendingDeleteRowId(row.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Hapus</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              {filteredInspectRows.length > 120 && (
                <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-xs text-slate-500">
                  Menampilkan 120 dari {filteredInspectRows.length} data. Gunakan filter pencarian atau tombol &quot;Kosongkan Tab Ini ke 0&quot; untuk menghapus semuanya sekaligus.
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Strict In-App Confirmation Modal */}
      {modalCategories && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full p-6 text-xs space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">{modalTitle}</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Total <strong>{modalTotalCount} data serahan</strong> pada {modalCategories.length} kategori akan dihapus permanen menjadi <strong>0</strong> di perangkat ini dan database server.
                </p>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">
              <p className="font-bold text-slate-700 text-[11px] uppercase tracking-wider">
                Rincian Kategori yang Akan Direset ke 0:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {modalCategories.map((key) => {
                  const meta = OPERATIONAL_CATEGORIES.find((c) => c.key === key);
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-slate-200"
                    >
                      <span className="text-slate-700 font-medium truncate pr-2">
                        {meta?.label || key}
                      </span>
                      <span className="font-bold text-rose-700 tabular-nums shrink-0">
                        {countsByKey[key]} → 0
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-emerald-900 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                <strong>Data Master Aman:</strong> Data Siswa ({students.length}), Guru ({teachers.length}), Kelas ({classes.length}), Mapel ({subjects.length}), Jadwal KBM ({schedules.length}), Jadwal Piket &amp; Gerbang ({picketSchedules.length + gatePicketSchedules.length}), Pembagian BK ({bkAssignments.length}), Logo &amp; Identitas Sekolah <strong>tidak akan terhapus</strong>.
              </span>
            </div>

            {/* Optional Semester 2 Transition Switch */}
            <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 space-y-2">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={switchToGenap}
                  onChange={(e) => setSwitchToGenap(e.target.checked)}
                  className="mt-0.5 rounded border-indigo-300 text-indigo-600"
                />
                <span className="text-indigo-950 font-semibold leading-snug">
                  Sekaligus aktifkan periode operasional <strong>Semester Genap (Semester 2)</strong>
                </span>
              </label>
              {switchToGenap && (
                <div className="pl-6 flex items-center gap-2">
                  <label className="text-[11px] text-indigo-800 font-semibold">Tahun Ajaran:</label>
                  <input
                    type="text"
                    value={targetAcademicYear}
                    onChange={(e) => setTargetAcademicYear(e.target.value)}
                    placeholder="2026/2027"
                    className="px-2.5 py-1 text-xs border border-indigo-300 rounded-lg bg-white font-mono text-slate-900 w-32"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Ketik <span className="font-mono text-rose-600">RESET</span> untuk mengonfirmasi penghapusan ke nol:
              </label>
              <input
                type="text"
                value={confirmInput}
                onChange={(e) => setConfirmInput(e.target.value)}
                placeholder="Ketik RESET"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase focus:outline-none focus:ring-2 focus:ring-rose-500 text-slate-900"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setModalCategories(null);
                  setConfirmInput('');
                }}
                className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
              >
                Batalkan
              </button>
              <button
                type="button"
                disabled={confirmInput.trim().toUpperCase() !== 'RESET'}
                onClick={handleConfirmReset}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg font-bold cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Ya, Reset ke Nol (0)</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
