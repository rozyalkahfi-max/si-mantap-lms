import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  PlusCircle,
  Search,
  Users,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchool } from '../../context/SchoolContext';
import {
  getIndonesianDayName,
  getTeacherSchedules,
  normalizePersonName,
  resolveTeacherProfile,
} from '../../utils/teacherScheduleHelper';
import { getLessonPeriodTime } from '../../utils/schoolBellSchedule';
import {
  exportTeacherJournalsExcel,
  exportTeacherJournalsPdf,
  formatIndoDate,
  getCurrentMonthISO,
  getPeriodDisplayLabel,
  getPeriodFileSuffix,
  getTodayISODate,
  getWeekBounds,
  JournalPeriodMode,
  matchesJournalPeriod,
  summarizeAttendanceSession,
} from '../../utils/journalExportPdf';
import { isKbmJournalSession } from '../../utils/attendancePolicyHelper';

interface TeacherJournalRecapViewProps {
  onNavigate?: (menuId: string) => void;
}

export const TeacherJournalRecapView: React.FC<TeacherJournalRecapViewProps> = ({
  onNavigate,
}) => {
  const { currentUser, activeRole } = useAuth();
  const { attendanceSessions, schedules, teachers, settings } = useSchool();

  const isTeacherRole =
    activeRole === 'guru_mapel' || activeRole === 'wali_kelas' || activeRole === 'guru_bk';

  const resolvedTeacher = useMemo(
    () => resolveTeacherProfile(currentUser, teachers),
    [currentUser, teachers]
  );

  const myTeacherSchedules = useMemo(
    () => getTeacherSchedules(schedules, currentUser, teachers),
    [schedules, currentUser, teachers]
  );

  // Period filter state (default Bulanan so teachers immediately see monthly recap)
  const [periodMode, setPeriodMode] = useState<JournalPeriodMode>('bulanan');
  const [selectedDay, setSelectedDay] = useState<string>(() => getTodayISODate());
  const [selectedWeekAnchor, setSelectedWeekAnchor] = useState<string>(() => getTodayISODate());
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthISO());

  // Secondary filters
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [toast, setToast] = useState<string | null>(null);

  const triggerToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  // Strictly scope attendanceSessions to KBM journal records of the logged-in teacher
  const scopedSessions = useMemo(() => {
    const sorted = [...attendanceSessions]
      .filter((ses) => isKbmJournalSession(ses))
      .sort((a, b) => {
        const dateCmp = (b.date || '').localeCompare(a.date || '');
        if (dateCmp !== 0) return dateCmp;
        return (b.period || 0) - (a.period || 0);
      });

    if (!isTeacherRole) return sorted;

    const myScheduleIds = new Set(myTeacherSchedules.map((s) => s.id));
    const validNormNames = new Set<string>();
    [resolvedTeacher.teacherName, resolvedTeacher.teacher?.name, currentUser?.name].forEach(
      (n) => {
        const norm = normalizePersonName(n || '');
        if (norm.length >= 3) validNormNames.add(norm);
      }
    );

    const validCodes = new Set<string>();
    [resolvedTeacher.teacherCode, resolvedTeacher.teacher?.teacherCode, currentUser?.teacherCode]
      .filter(Boolean)
      .forEach((c) => validCodes.add(String(c).trim().toLowerCase()));

    return sorted.filter((ses) => {
      if (ses.scheduleId && myScheduleIds.has(ses.scheduleId)) return true;

      const normSesName = normalizePersonName(ses.teacherName || '');
      if (normSesName.length >= 3 && validNormNames.size > 0) {
        return validNormNames.has(normSesName);
      }

      const sesCode = (ses.teacherCode || '').trim().toLowerCase();
      if (sesCode && validCodes.has(sesCode)) return true;

      return false;
    });
  }, [attendanceSessions, isTeacherRole, myTeacherSchedules, resolvedTeacher, currentUser]);

  // Unique classes & subjects for filter dropdowns
  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    myTeacherSchedules.forEach((s) => {
      if (s.classId) set.add(s.classId);
    });
    scopedSessions.forEach((s) => {
      if (s.classId) set.add(s.classId);
    });
    return Array.from(set).sort();
  }, [myTeacherSchedules, scopedSessions]);

  const availableSubjects = useMemo(() => {
    const set = new Set<string>();
    scopedSessions.forEach((s) => {
      const label = (s.subjectName || s.subjectCode || '').trim();
      if (label) set.add(label);
    });
    return Array.from(set).sort();
  }, [scopedSessions]);

  // Apply period + class + subject + search filters
  const filteredSessions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return scopedSessions.filter((ses) => {
      if (
        !matchesJournalPeriod(
          ses.date,
          periodMode,
          selectedDay,
          selectedWeekAnchor,
          selectedMonth
        )
      ) {
        return false;
      }
      if (classFilter !== 'ALL' && ses.classId !== classFilter) return false;
      if (subjectFilter !== 'ALL') {
        const label = (ses.subjectName || ses.subjectCode || '').trim();
        if (label !== subjectFilter) return false;
      }
      if (q) {
        const haystack = [
          ses.classId,
          ses.subjectName,
          ses.subjectCode,
          ses.topic,
          ses.notes,
          ses.date,
          getIndonesianDayName(ses.date),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    scopedSessions,
    periodMode,
    selectedDay,
    selectedWeekAnchor,
    selectedMonth,
    classFilter,
    subjectFilter,
    searchTerm,
  ]);

  // Aggregate KPI metrics for the filtered period
  const stats = useMemo(() => {
    let totalHadir = 0;
    let totalSakit = 0;
    let totalIzin = 0;
    let totalAlpa = 0;
    let totalRecords = 0;
    const uniqueClasses = new Set<string>();

    filteredSessions.forEach((ses) => {
      if (ses.classId) uniqueClasses.add(ses.classId);
      const s = summarizeAttendanceSession(ses);
      totalHadir += s.hadir;
      totalSakit += s.sakit;
      totalIzin += s.izin;
      totalAlpa += s.alpa;
      totalRecords += s.total;
    });

    const avgAttendancePct =
      totalRecords > 0 ? Math.round((totalHadir / totalRecords) * 100) : 0;

    return {
      totalMeetings: filteredSessions.length,
      uniqueClassCount: uniqueClasses.size,
      avgAttendancePct,
      totalHadir,
      totalSakit,
      totalIzin,
      totalAlpa,
    };
  }, [filteredSessions]);

  const periodLabel = getPeriodDisplayLabel(
    periodMode,
    selectedDay,
    selectedWeekAnchor,
    selectedMonth
  );
  const periodSuffix = getPeriodFileSuffix(
    periodMode,
    selectedDay,
    selectedWeekAnchor,
    selectedMonth
  );
  const weekBounds = getWeekBounds(selectedWeekAnchor);

  const exportTeacherName = resolvedTeacher.teacherName || currentUser?.name || 'Guru';
  const exportTeacherCode = resolvedTeacher.teacherCode || currentUser?.teacherCode || '-';
  const exportTeacherSubject =
    resolvedTeacher.subject ||
    availableSubjects.join(', ') ||
    currentUser?.subject ||
    '-';
  const safeTeacherSlug = exportTeacherName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 28);

  const handleDownloadExcel = () => {
    exportTeacherJournalsExcel({
      sessions: filteredSessions,
      settings,
      teacherName: exportTeacherName,
      teacherCode: exportTeacherCode,
      teacherSubject: exportTeacherSubject,
      periodLabel,
      filename: `Rekap_Jurnal_Mengajar_${safeTeacherSlug}_${periodSuffix}.xlsx`,
    });
    triggerToast(`Rekap Jurnal Mengajar (${periodLabel}) berhasil diunduh dalam format Excel.`);
  };

  const handleDownloadPdf = () => {
    exportTeacherJournalsPdf({
      sessions: filteredSessions,
      settings,
      teacherName: exportTeacherName,
      teacherNip: resolvedTeacher.teacher?.nip,
      teacherCode: exportTeacherCode,
      teacherSubject: exportTeacherSubject,
      periodLabel,
      filename: `Rekap_Jurnal_Mengajar_${safeTeacherSlug}_${periodSuffix}.pdf`,
    });
    triggerToast(`Rekap Jurnal Mengajar (${periodLabel}) berhasil diunduh dalam format PDF.`);
  };

  return (
    <div className="space-y-5">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg flex items-center gap-2.5 text-xs font-semibold border border-slate-700 max-w-sm">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-500/20 border border-blue-400/30 text-blue-200 text-[11px] font-semibold">
            <BookOpen className="w-3.5 h-3.5" />
            <span>Administrasi Pembelajaran · {settings.activeAcademicYear} ({settings.activeSemester})</span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight">
            Rekap Jurnal Pembelajaran Guru
          </h2>
          <p className="text-xs text-slate-300 max-w-2xl">
            Guru Pengampu: <strong className="text-white">{exportTeacherName}</strong>
            {exportTeacherCode && exportTeacherCode !== '-' ? ` (${exportTeacherCode})` : ''}
            {exportTeacherSubject && exportTeacherSubject !== '-'
              ? ` · Mapel: ${exportTeacherSubject}`
              : ''}
            . Rekap otomatis dari seluruh sesi presensi dan jurnal materi yang Anda input, siap diunduh per hari, minggu, maupun bulan.
          </p>
        </div>

        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shrink-0 transition-colors cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Isi Presensi &amp; Jurnal Baru</span>
          </button>
        )}
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500">Total Jurnal KBM</span>
            <BookOpen className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 font-mono">
            {stats.totalMeetings}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 truncate">
            Dari {scopedSessions.length} total jurnal tersimpan
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500">Kelas Terajar</span>
            <Users className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 font-mono">
            {stats.uniqueClassCount}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Rombel pada periode aktif</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500">Rata-rata Kehadiran</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-emerald-700 mt-1.5 font-mono">
            {stats.avgAttendancePct}%
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {stats.totalHadir} siswa hadir tercatat
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500">Ketidakhadiran (S/I/A)</span>
            <AlertCircle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="flex items-center gap-2 mt-2 text-xs font-mono font-bold">
            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800">
              S: {stats.totalSakit}
            </span>
            <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800">
              I: {stats.totalIzin}
            </span>
            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800">
              A: {stats.totalAlpa}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Akumulasi periode terpilih</p>
        </div>
      </div>

      {/* Period Selector & Download Bar (Harian / Mingguan / Bulanan / Semua) */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1 mr-1">
                <Calendar className="w-3.5 h-3.5 text-blue-600" />
                Periode Rekap:
              </span>
              {(
                [
                  { id: 'harian', label: 'Harian' },
                  { id: 'mingguan', label: 'Mingguan' },
                  { id: 'bulanan', label: 'Bulanan' },
                  { id: 'semua', label: 'Semua' },
                ] as { id: JournalPeriodMode; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPeriodMode(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    periodMode === tab.id
                      ? 'bg-blue-700 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {periodMode === 'harian' && (
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-semibold text-slate-600">
                    Pilih Tanggal:
                  </label>
                  <input
                    type="date"
                    value={selectedDay}
                    onChange={(e) => setSelectedDay(e.target.value)}
                    className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}

              {periodMode === 'mingguan' && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-[11px] font-semibold text-slate-600">
                    Tanggal Acuan Minggu:
                  </label>
                  <input
                    type="date"
                    value={selectedWeekAnchor}
                    onChange={(e) => setSelectedWeekAnchor(e.target.value)}
                    className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <span className="px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-semibold">
                    {formatIndoDate(weekBounds.start)} s/d {formatIndoDate(weekBounds.end)}
                  </span>
                </div>
              )}

              {periodMode === 'bulanan' && (
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-semibold text-slate-600">
                    Pilih Bulan:
                  </label>
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}

              {periodMode === 'semua' && (
                <span className="text-[11px] text-slate-500">
                  Menampilkan seluruh riwayat jurnal pembelajaran dari awal semester.
                </span>
              )}
            </div>
          </div>

          {/* Download Buttons (Admin Only) */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {activeRole === 'admin_operator' ? (
              <>
                <button
                  type="button"
                  onClick={handleDownloadExcel}
                  className="flex-1 sm:flex-none px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Download Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="flex-1 sm:flex-none px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>Download PDF</span>
                </button>
              </>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-semibold">
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>Terintegrasi ke Admin · Cetak PDF Khusus Menu Admin</span>
              </div>
            )}
          </div>
        </div>

        {/* Secondary Filter Bar */}
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="ALL">Semua Kelas ({availableClasses.length})</option>
                {availableClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    Kelas {cls}
                  </option>
                ))}
              </select>
            </div>

            {availableSubjects.length > 1 && (
              <select
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="ALL">Semua Mapel</option>
                {availableSubjects.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            )}

            <span className="text-[11px] text-slate-500 hidden sm:inline">
              Menampilkan <strong className="text-slate-800">{filteredSessions.length}</strong> jurnal · {periodLabel}
            </span>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari materi / topik / kelas..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
      </div>

      {/* Journal Records List */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-blue-600" />
            <h3 className="text-xs sm:text-sm font-bold text-slate-900">
              Daftar Jurnal Mengajar · {periodLabel}
            </h3>
          </div>
          <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-mono text-[11px] font-bold">
            {filteredSessions.length} Sesi
          </span>
        </div>

        {filteredSessions.length === 0 ? (
          <div className="text-center py-12 px-4">
            <BookOpen className="w-10 h-10 text-slate-300 mx-auto mb-2.5" />
            <p className="text-xs sm:text-sm font-bold text-slate-700">
              Belum Ada Jurnal Pembelajaran pada Periode Ini
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              {scopedSessions.length === 0
                ? 'Mulai input presensi dan materi pembelajaran pada menu Presensi & Jurnal KBM agar otomatis terekap di sini.'
                : 'Coba ubah periode (Harian / Mingguan / Bulanan / Semua) atau hapus filter kelas dan pencarian.'}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {scopedSessions.length > 0 && periodMode !== 'semua' && (
                <button
                  type="button"
                  onClick={() => {
                    setPeriodMode('semua');
                    setClassFilter('ALL');
                    setSubjectFilter('ALL');
                    setSearchTerm('');
                  }}
                  className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
                >
                  Tampilkan Semua Periode ({scopedSessions.length})
                </button>
              )}
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('attendance')}
                  className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>Input Presensi &amp; Jurnal KBM</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Mobile Vertical Cards (< md) */}
            <div className="block md:hidden divide-y divide-slate-100">
              {filteredSessions.map((ses) => {
                const dayName = getIndonesianDayName(ses.date);
                const bell = getLessonPeriodTime(dayName, ses.period || 1);
                const stat = summarizeAttendanceSession(ses);
                return (
                  <div key={ses.id} className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px]">
                            Kelas {ses.classId}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono font-bold text-[10px]">
                            Jam Ke-{ses.period} ({bell.pukul})
                          </span>
                        </div>
                        <p className="font-bold text-slate-900 mt-1.5">
                          {ses.subjectName || ses.subjectCode}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-bold text-slate-800 text-[11px]">{dayName}</p>
                        <p className="font-mono text-[10px] text-slate-500">{ses.date}</p>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 space-y-1">
                      <p className="text-[11px] text-slate-500 font-semibold">
                        Materi / Topik Pembelajaran:
                      </p>
                      <p className="text-xs font-semibold text-slate-800">
                        {ses.topic || 'Tidak ada catatan materi'}
                      </p>
                      {ses.notes && (
                        <p className="text-[11px] text-slate-600 pt-1 border-t border-slate-200/70">
                          Catatan: {ses.notes}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold">
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          H:{stat.hadir}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                          S:{stat.sakit}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800">
                          I:{stat.izin}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800">
                          A:{stat.alpa}
                        </span>
                      </div>
                      <span className="text-[11px] font-bold text-emerald-700 font-mono">
                        Kehadiran {stat.pct}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="px-4 py-3 w-12">No</th>
                    <th className="px-4 py-3">Hari / Tanggal</th>
                    <th className="px-4 py-3">Jam Ke &amp; Pukul</th>
                    <th className="px-4 py-3">Kelas</th>
                    <th className="px-4 py-3">Mata Pelajaran</th>
                    <th className="px-4 py-3">Materi / Topik Pembelajaran</th>
                    <th className="px-4 py-3">Catatan KBM</th>
                    <th className="px-4 py-3 text-right">Kehadiran (H/S/I/A)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSessions.map((ses, idx) => {
                    const dayName = getIndonesianDayName(ses.date);
                    const bell = getLessonPeriodTime(dayName, ses.period || 1);
                    const stat = summarizeAttendanceSession(ses);
                    return (
                      <tr key={ses.id} className="hover:bg-slate-50/80 align-top">
                        <td className="px-4 py-3 font-mono text-slate-400">{idx + 1}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="font-bold text-slate-900 block">{dayName}</span>
                          <span className="font-mono text-[11px] text-slate-500">{ses.date}</span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-mono font-bold text-[11px]">
                            <Clock className="w-3 h-3 text-blue-600" />
                            Jam Ke-{ses.period}
                          </span>
                          <span className="block font-mono text-[11px] text-slate-500 mt-1">
                            {bell.pukul}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="px-2.5 py-1 rounded-md bg-blue-50 text-blue-800 border border-blue-200 font-bold text-[11px]">
                            {ses.classId}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-800">
                          {ses.subjectName || ses.subjectCode}
                        </td>
                        <td className="px-4 py-3 max-w-xs">
                          <p className="font-medium text-slate-900 whitespace-pre-wrap">
                            {ses.topic || '-'}
                          </p>
                        </td>
                        <td className="px-4 py-3 max-w-xs text-slate-600">
                          {ses.notes || '-'}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1 font-mono text-[10px] font-bold">
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                              H:{stat.hadir}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                              S:{stat.sakit}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800">
                              I:{stat.izin}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800">
                              A:{stat.alpa}
                            </span>
                          </div>
                          <span className="block text-[11px] font-mono font-bold text-emerald-700 mt-1">
                            {stat.pct}% Hadir
                          </span>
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
  );
};
