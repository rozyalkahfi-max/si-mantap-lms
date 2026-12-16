import React, { useState, useMemo, useEffect } from 'react';
import {
  Users,
  GraduationCap,
  DoorClosed,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  AlertCircle,
  AlertTriangle,
  HeartHandshake,
  TrendingUp,
  Activity,
  Lock,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { StatCard } from '../common/StatCard';
import { InteractiveBarChart, DonutChart } from '../common/InteractiveCharts';
import {
  evaluateDailySchedules,
  formatClockHHMM,
  getIndonesianDayFromDate,
  getLocalISODate,
} from '../../utils/attendanceDeadlineHelper';
import { computeDeduplicatedStudentAttendance } from '../../utils/attendancePolicyHelper';

export const KepsekDashboard: React.FC<{ onNavigate: (menuId: string) => void }> = ({ onNavigate }) => {
  const {
    students,
    teachers,
    classes,
    subjects,
    schedules,
    attendanceSessions,
    grades,
    priorityBkStudents,
    settings,
  } = useSchool();

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);

  const today = getLocalISODate(now);
  const currentClockLabel = formatClockHHMM(now);
  const todayDayName = getIndonesianDayFromDate(now);

  // Metrics computation
  const totalStudents = students.length;
  const totalTeachers = teachers.length;
  const totalClasses = classes.length;
  const totalSubjects = subjects.length;
  const totalSchedules = schedules.length;

  // Today's attendance sessions (deduplicated per student across Walas daily + Jam Ke-1 Alpa)
  const todaysSessions = attendanceSessions.filter((s) => s.date === today);
  let totalHadir = 0;
  let totalSakit = 0;
  let totalIzin = 0;
  let totalAlpa = 0;

  if (todaysSessions.length > 0) {
    students.forEach((st) => {
      const agg = computeDeduplicatedStudentAttendance(st.id, todaysSessions);
      totalHadir += agg.hadir;
      totalSakit += agg.sakit;
      totalIzin += agg.izin;
      totalAlpa += agg.alpa;
    });
  }

  const totalAbsenEntries = totalHadir + totalSakit + totalIzin + totalAlpa;
  const studentAttendanceRate =
    totalAbsenEntries > 0 ? Math.round((totalHadir / totalAbsenEntries) * 100) : 0;

  // Evaluate today's consolidated teaching sessions against live app clock & school bell schedule
  const todayEvaluations = useMemo(
    () => evaluateDailySchedules(schedules, attendanceSessions, today, now),
    [schedules, attendanceSessions, today, now]
  );

  const scheduledCountToday = todayEvaluations.length;
  const completedTodayCount = todayEvaluations.filter(
    (e) => e.evaluation.status === 'submitted'
  ).length;
  const missedSessionsToday = useMemo(
    () => todayEvaluations.filter((e) => e.evaluation.isExpiredMissed),
    [todayEvaluations]
  );

  const teacherAttendanceRate =
    scheduledCountToday > 0
      ? Math.min(100, Math.round((completedTodayCount / scheduledCountToday) * 100))
      : 0;

  // Prioritize expired_missed -> ongoing -> upcoming -> submitted for executive visibility
  const prioritizedEvaluations = useMemo(() => {
    const rank: Record<string, number> = {
      expired_missed: 0,
      ongoing: 1,
      upcoming: 2,
      submitted: 3,
    };
    return [...todayEvaluations]
      .sort((a, b) => {
        const rDiff = (rank[a.evaluation.status] ?? 9) - (rank[b.evaluation.status] ?? 9);
        if (rDiff !== 0) return rDiff;
        const pDiff = (a.schedule.period || 1) - (b.schedule.period || 1);
        if (pDiff !== 0) return pDiff;
        return a.schedule.classId.localeCompare(b.schedule.classId, undefined, { numeric: true });
      })
      .slice(0, 15);
  }, [todayEvaluations]);

  // Average student score across all grades
  const averageGrade =
    grades.length > 0
      ? (grades.reduce((sum, g) => sum + g.finalScore, 0) / grades.length).toFixed(1)
      : '-';

  const bkPriorityCount = priorityBkStudents.length;

  // Subject Average Score Bar Chart (real grades only)
  const subjectAverages = subjects.slice(0, 8).map((sub) => {
    const subGrades = grades.filter((g) => g.subjectCode === sub.code);
    const avg =
      subGrades.length > 0
        ? Math.round(subGrades.reduce((sum, g) => sum + g.finalScore, 0) / subGrades.length)
        : 0;

    return {
      label: sub.code,
      value: avg,
      color: avg >= 80 ? '#2563eb' : avg >= 75 ? '#3b82f6' : avg > 0 ? '#f59e0b' : '#cbd5e1',
    };
  });

  // Attendance Category Donut Chart (live today data)
  const attendanceDonut = [
    { label: 'Hadir', value: totalHadir, color: '#10b981' },
    { label: 'Sakit', value: totalSakit, color: '#3b82f6' },
    { label: 'Izin', value: totalIzin, color: '#f59e0b' },
    { label: 'Alpa', value: totalAlpa, color: '#ef4444' },
  ];

  const classRangeLabel =
    classes.length > 0
      ? `${classes[0].classId} s/d ${classes[classes.length - 1].classId}`
      : 'Belum ada rombel';

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Executive Welcome Banner */}
      <div className="bg-gradient-to-r from-blue-950 via-slate-900 to-indigo-950 rounded-2xl p-4 sm:p-6 text-white shadow-lg border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-4">
        <div>
          <span className="text-[11px] sm:text-xs font-semibold text-blue-400 uppercase tracking-widest">
            Executive Leadership Console
          </span>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white mt-1 leading-snug">
            Dashboard Eksekutif Kepala Sekolah
          </h2>
          <p className="text-[11px] sm:text-xs text-slate-300 mt-1 max-w-xl leading-relaxed line-clamp-2 sm:line-clamp-none">
            Pemantauan langsung seluruh aktivitas sekolah, kehadiran real-time hari ini, absensi melewati jam pelajaran (TIDAK ADA DATA), capaian hasil belajar, dan mitigasi pelanggaran siswa {settings.schoolName}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="px-2.5 sm:px-3 py-1.5 sm:py-2 bg-white/10 rounded-xl border border-white/10 text-[11px] sm:text-xs text-slate-200 flex items-center gap-1.5 font-mono">
            <Clock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span><span className="hidden sm:inline">Jam Aplikasi: </span><strong className="text-white">{currentClockLabel} WIB</strong></span>
          </div>
          <div className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 bg-white/10 rounded-xl border border-white/10 text-[11px] sm:text-xs text-slate-200">
            <span className="hidden sm:inline">Tahun Ajaran: </span>
            <strong className="text-white font-mono">{settings.activeAcademicYear} ({settings.activeSemester})</strong>
          </div>
        </div>
      </div>

      {/* 14 Key Metrics Executive Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        <StatCard title="Total Siswa" value={totalStudents} subtitle={`${totalClasses} Rombel`} icon={GraduationCap} accentColor="blue" />
        <StatCard title="Total Guru" value={totalTeachers} subtitle="Tenaga Pendidik" icon={Users} accentColor="purple" />
        <StatCard title="Total Kelas" value={`${totalClasses} Kls`} subtitle={classRangeLabel} icon={DoorClosed} accentColor="emerald" />
        <StatCard title="Mata Pelajaran" value={totalSubjects} subtitle="Kurikulum Merdeka" icon={BookOpen} accentColor="blue" />
        <StatCard title="Jadwal Sesi" value={totalSchedules} subtitle="Sesi Mingguan" icon={CalendarDays} accentColor="blue" />
        <StatCard
          title="Kehadiran Siswa"
          value={totalAbsenEntries > 0 ? `${studentAttendanceRate}%` : '-'}
          subtitle={totalAbsenEntries > 0 ? `${totalHadir} Hadir Hari Ini` : 'Belum ada presensi'}
          icon={CheckCircle2}
          accentColor="emerald"
        />
        <StatCard
          title="Kehadiran Guru"
          value={scheduledCountToday > 0 ? `${teacherAttendanceRate}%` : '-'}
          subtitle={
            missedSessionsToday.length > 0
              ? `${completedTodayCount}/${scheduledCountToday} · ${missedSessionsToday.length} Tidak Ada Data`
              : `${completedTodayCount}/${scheduledCountToday} Sesi ${todayDayName}`
          }
          icon={Activity}
          accentColor={missedSessionsToday.length > 0 ? 'rose' : 'blue'}
        />

        <StatCard title="Siswa Sakit" value={totalSakit} subtitle="Presensi Hari Ini" icon={Clock} accentColor="blue" />
        <StatCard title="Siswa Izin" value={totalIzin} subtitle="Presensi Hari Ini" icon={Clock} accentColor="amber" />
        <StatCard title="Tanpa Keterangan" value={totalAlpa} subtitle="Perlu Penelusuran" icon={AlertCircle} accentColor="rose" />
        <StatCard title="Rata-Rata Nilai" value={averageGrade} subtitle={grades.length > 0 ? `${grades.length} Entri Nilai` : 'Belum ada nilai'} icon={TrendingUp} accentColor="emerald" />
        <StatCard
          title="Absen Lewat Jam"
          value={`${missedSessionsToday.length} Sesi`}
          subtitle={missedSessionsToday.length > 0 ? 'Status: TIDAK ADA DATA' : 'Semua Terkendali'}
          icon={Lock}
          accentColor={missedSessionsToday.length > 0 ? 'rose' : 'emerald'}
        />
        <StatCard
          title="Kasus Prioritas BK"
          value={`${bkPriorityCount} Kasus`}
          subtitle="Akumulasi >30 Poin"
          icon={HeartHandshake}
          accentColor="rose"
        />
        <div
          onClick={() => onNavigate('realtime_reports')}
          className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 sm:p-4 flex flex-col justify-between hover:bg-emerald-100/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">Laporan Realtime</span>
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          </div>
          <span className="text-lg sm:text-xl font-bold font-mono text-emerald-950 mt-1 leading-tight">Live Feed</span>
          <span className="text-[10px] text-emerald-700 underline font-semibold mt-1 truncate">Pantau Laporan →</span>
        </div>
      </div>

      {/* Prominent Principal Alert Panel when any lesson passed without attendance input */}
      {missedSessionsToday.length > 0 && (
        <div className="bg-rose-50 border-2 border-rose-300 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-rose-800">
                    Pemantauan Kepala Sekolah · Absensi Tidak Terinput
                  </span>
                  <span className="px-2 py-0.5 rounded bg-rose-700 text-white font-mono text-[10px] font-bold">
                    {missedSessionsToday.length} SESI · TIDAK ADA DATA
                  </span>
                </div>
                <p className="text-xs text-rose-800 mt-1 leading-relaxed">
                  Sesi pembelajaran berikut telah melewati batas jam pelajaran sesuai jam aplikasi (<strong>{currentClockLabel} WIB</strong>) tanpa input presensi dari guru pengampu. Input guru dikunci otomatis dan data absensi kelas terbaca <strong>TIDAK ADA DATA</strong>.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('monitoring')}
                className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white rounded-lg text-xs font-bold shadow-2xs transition-colors cursor-pointer"
              >
                Buka Monitoring Kelas →
              </button>
              <button
                type="button"
                onClick={() => onNavigate('realtime_reports')}
                className="px-3 py-1.5 bg-white hover:bg-rose-100 text-rose-800 border border-rose-300 rounded-lg text-xs font-bold transition-colors cursor-pointer"
              >
                Laporan Realtime →
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
            {missedSessionsToday.slice(0, 6).map(({ schedule, evaluation }) => (
              <div
                key={schedule.id}
                className="bg-white border border-rose-200 rounded-xl px-3 py-2.5 text-xs flex flex-col justify-between gap-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-rose-900 truncate">
                    Kelas {schedule.classId} · {schedule.subjectName}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-mono text-[10px] font-bold shrink-0">
                    TIDAK ADA DATA
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 gap-2">
                  <span className="truncate font-medium">{schedule.teacherName}</span>
                  <span className="font-mono text-rose-700 shrink-0">
                    {schedule.periodDisplay} · Batas {evaluation.endTime}
                  </span>
                </div>
              </div>
            ))}
          </div>
          {missedSessionsToday.length > 6 && (
            <p className="text-[11px] font-semibold text-rose-700">
              + {missedSessionsToday.length - 6} sesi lainnya berstatus TIDAK ADA DATA. Klik &quot;Buka Monitoring Kelas&quot; untuk rincian lengkap &amp; kirim peringatan ke guru pengampu.
            </p>
          )}
        </div>
      )}

      {/* Laporan Realtime Masuk Terkini Preview Strip */}
      <div className="bg-gradient-to-r from-slate-900 to-blue-950 rounded-xl p-5 text-white shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <span>Laporan Realtime Masuk dari Guru, Walas &amp; Guru BK</span>
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Kepala Sekolah menerima laporan administrasi KBM, pantauan absen lewat jam (TIDAK ADA DATA), pembinaan walas, dan penanganan BK secara langsung
            </p>
          </div>
          <button
            onClick={() => onNavigate('realtime_reports')}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer shrink-0"
          >
            Buka Semua Laporan Realtime →
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-1">
          <div className="bg-white/10 rounded-lg p-3 border border-white/10">
            <span className="text-[10px] uppercase font-mono text-blue-300 font-bold block">1. Guru Mapel</span>
            <p className="font-semibold text-white mt-1">Presensi KBM &amp; Pantauan Batas Jam</p>
            <p className="text-[11px] text-slate-300 mt-0.5 line-clamp-2">
              {completedTodayCount} sesi terinput hari ini ({today}).
              {missedSessionsToday.length > 0
                ? ` ${missedSessionsToday.length} sesi lewat jam pelajaran terbaca TIDAK ADA DATA.`
                : ' Belum ada sesi lewat jam yang terlewat.'}
            </p>
          </div>

          <div className="bg-white/10 rounded-lg p-3 border border-white/10">
            <span className="text-[10px] uppercase font-mono text-indigo-300 font-bold block">2. Wali Kelas</span>
            <p className="font-semibold text-white mt-1">Pembinaan Khusus Walas (&le;30 Poin)</p>
            <p className="text-[11px] text-slate-300 mt-0.5 line-clamp-2">
              Bimbingan moral, pengawasan kehadiran, dan pembinaan kedisiplinan tingkat kelas binaan aktif.
            </p>
          </div>

          <div className="bg-white/10 rounded-lg p-3 border border-white/10">
            <span className="text-[10px] uppercase font-mono text-rose-300 font-bold block">3. Guru BK</span>
            <p className="font-semibold text-white mt-1">Penanganan Kasus Prioritas (&gt;30 Poin)</p>
            <p className="text-[11px] text-slate-300 mt-0.5 line-clamp-2">
              {bkPriorityCount} siswa tereskalasi dalam penanganan konseling individual dan kontrak perilaku.
            </p>
          </div>
        </div>
      </div>

      {/* Monitoring Pembelajaran Hari Ini */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-600" />
              <span>Monitoring Pembelajaran &amp; Presensi Kelas ({todayDayName}, {today})</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Status real-time absensi berdasarkan jam aplikasi ({currentClockLabel} WIB) — sesi lewat jam tanpa input otomatis bertanda TIDAK ADA DATA
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <button
              onClick={() => onNavigate('monitoring')}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg font-semibold shadow-2xs transition-colors cursor-pointer"
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>Monitoring Lengkap</span>
            </button>
            <div className="flex flex-wrap items-center gap-2.5 sm:pl-2 sm:border-l border-slate-200">
              <span className="flex items-center gap-1.5 text-emerald-700 font-semibold text-[11px]">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                <span>Sudah Absen</span>
              </span>
              <span className="flex items-center gap-1.5 text-amber-700 font-semibold text-[11px]">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                <span>Berlangsung</span>
              </span>
              <span className="flex items-center gap-1.5 text-rose-700 font-bold text-[11px]">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
                <span>TIDAK ADA DATA</span>
              </span>
              <span className="flex items-center gap-1.5 text-slate-600 font-semibold text-[11px]">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
                <span>Menunggu</span>
              </span>
            </div>
          </div>
        </div>

        {prioritizedEvaluations.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
            Belum ada jadwal pembelajaran untuk hari {todayDayName}.
          </div>
        ) : (
          <>
            {/* Mobile Vertical Cards */}
            <div className="block md:hidden space-y-2.5">
              {prioritizedEvaluations.map(({ schedule: sch, evaluation }) => {
                const isCompleted = evaluation.status === 'submitted';
                const isExpiredMissed = evaluation.isExpiredMissed;
                const isOngoing = evaluation.status === 'ongoing';

                let statusText = 'Sudah Melakukan Absensi';
                let statusBadge = 'bg-emerald-50 text-emerald-800 border-emerald-200';
                if (isExpiredMissed) {
                  statusText = 'TIDAK ADA DATA (Lewat Jam)';
                  statusBadge = 'bg-rose-100 text-rose-900 border-rose-300 font-bold';
                } else if (isOngoing) {
                  statusText = 'Sedang Berlangsung';
                  statusBadge = 'bg-amber-50 text-amber-800 border-amber-200';
                } else if (!isCompleted) {
                  statusText = 'Menunggu Jadwal';
                  statusBadge = 'bg-slate-100 text-slate-700 border-slate-200';
                }

                return (
                  <div
                    key={sch.id}
                    className={`p-3 rounded-xl border space-y-1.5 text-xs ${
                      isExpiredMissed
                        ? 'border-rose-300 bg-rose-50/50'
                        : 'border-slate-200 bg-slate-50/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-blue-700">
                        Kelas {sch.classId} · {sch.subjectName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {sch.periodDisplay}
                      </span>
                    </div>
                    <p className="text-slate-700">
                      {sch.teacherName}{' '}
                      <span className="font-mono text-[10px] text-slate-400">
                        ({evaluation.startTime} - {evaluation.endTime})
                      </span>
                    </p>
                    <div className="flex items-center justify-between pt-1">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold ${statusBadge}`}>
                        {isExpiredMissed && <Lock className="w-2.5 h-2.5" />}
                        <span>{statusText}</span>
                      </span>
                      {isCompleted ? (
                        <span className="text-[11px] font-semibold text-emerald-700">✓ Jurnal Terisi</span>
                      ) : isExpiredMissed ? (
                        <span className="text-[11px] font-bold text-rose-700">TIDAK ADA DATA</span>
                      ) : (
                        <span className="text-[11px] font-semibold text-slate-400">
                          {isOngoing ? 'Menunggu Submit' : 'Belum Mulai'}
                        </span>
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
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                    <th className="py-2.5 px-3">Kelas</th>
                    <th className="py-2.5 px-4">Mata Pelajaran</th>
                    <th className="py-2.5 px-4">Guru Pengampu</th>
                    <th className="py-2.5 px-3">Jam Ke-</th>
                    <th className="py-2.5 px-3">Alokasi Waktu</th>
                    <th className="py-2.5 px-4 text-center">Status Presensi</th>
                    <th className="py-2.5 px-4 text-center">Administrasi KBM</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {prioritizedEvaluations.map(({ schedule: sch, evaluation }) => {
                    const isCompleted = evaluation.status === 'submitted';
                    const isExpiredMissed = evaluation.isExpiredMissed;
                    const isOngoing = evaluation.status === 'ongoing';

                    let statusText = 'Sudah Melakukan Absensi';
                    let statusBadge = 'bg-emerald-50 text-emerald-800 border-emerald-200';
                    if (isExpiredMissed) {
                      statusText = 'TIDAK ADA DATA (Lewat Jam)';
                      statusBadge = 'bg-rose-100 text-rose-900 border-rose-300 font-bold';
                    } else if (isOngoing) {
                      statusText = 'Sedang Berlangsung';
                      statusBadge = 'bg-amber-50 text-amber-800 border-amber-200';
                    } else if (!isCompleted) {
                      statusText = 'Menunggu Jadwal';
                      statusBadge = 'bg-slate-100 text-slate-700 border-slate-200';
                    }

                    return (
                      <tr
                        key={sch.id}
                        className={isExpiredMissed ? 'bg-rose-50/40 hover:bg-rose-50/80' : 'hover:bg-slate-50'}
                      >
                        <td className="py-2.5 px-3 font-bold text-blue-700">{sch.classId}</td>
                        <td className="py-2.5 px-4 font-semibold text-slate-900">{sch.subjectName}</td>
                        <td className="py-2.5 px-4 text-slate-700">{sch.teacherName}</td>
                        <td className="py-2.5 px-3 font-mono font-medium text-slate-600">{sch.periodDisplay}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-500">
                          {evaluation.startTime} - {evaluation.endTime}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded border text-[11px] font-semibold ${statusBadge}`}>
                            {isExpiredMissed && <Lock className="w-3 h-3" />}
                            <span>{statusText}</span>
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          {isCompleted ? (
                            <span className="text-emerald-700 font-semibold text-[11px] flex items-center justify-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Jurnal Terisi</span>
                            </span>
                          ) : isExpiredMissed ? (
                            <span className="text-rose-700 font-bold text-[11px]">
                              TIDAK ADA DATA
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[11px]">
                              {isOngoing ? 'Menunggu Submit' : 'Belum Mulai'}
                            </span>
                          )}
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

      {/* Interactive Charts Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7">
          <InteractiveBarChart
            title="Rata-Rata Capaian Nilai per Mata Pelajaran"
            subtitle={`Grafik analisis perbandingan rata-rata nilai siswa ${settings.schoolName}`}
            data={subjectAverages}
            primaryLabel="Rata-Rata Nilai"
            valueSuffix=" Poin"
          />
        </div>

        <div className="lg:col-span-5">
          <DonutChart
            title="Kategori Kehadiran Siswa Hari Ini"
            subtitle={`Distribusi presensi tercatat (${today})`}
            data={attendanceDonut}
            centerLabel={totalAbsenEntries > 0 ? 'Entri Presensi' : 'Total Siswa'}
            centerValue={totalAbsenEntries > 0 ? totalAbsenEntries : totalStudents}
          />
        </div>
      </div>
    </div>
  );
};

