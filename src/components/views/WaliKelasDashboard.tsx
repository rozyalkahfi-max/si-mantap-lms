import React from 'react';
import {
  GraduationCap,
  CheckCircle2,
  AlertTriangle,
  Award,
  HeartHandshake,
  ArrowRight,
  TrendingUp,
  CheckSquare,
  FileText,
  FileDown,
  Info,
  Shield,
  Clock,
  LogOut,
  DoorOpen,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { StatCard } from '../common/StatCard';
import {
  resolveTeacherProfile,
  getTeacherPicketSchedules,
  getTeacherGatePicketSchedules,
  getIndonesianDayName,
} from '../../utils/teacherScheduleHelper';
import { formatJamKeDisplay, getBellSlotByLabel } from '../../utils/schoolBellSchedule';
import { computeDeduplicatedStudentAttendance } from '../../utils/attendancePolicyHelper';

export const WaliKelasDashboard: React.FC<{ onNavigate: (menuId: string) => void }> = ({ onNavigate }) => {
  const {
    students,
    teachers,
    classes,
    attendanceSessions,
    grades,
    getStudentPoints,
    picketSchedules,
    gatePicketSchedules,
    picketJournals,
  } = useSchool();
  const { currentUser } = useAuth();

  const teacherProfile = resolveTeacherProfile(currentUser, teachers);
  const myClassRoom =
    classes.find((c) => c.classId === currentUser?.classId) ||
    classes.find(
      (c) =>
        (teacherProfile.teacherCode && c.homeroomTeacherId === teacherProfile.teacherCode) ||
        (teacherProfile.teacher?.id && c.homeroomTeacherId === teacherProfile.teacher.id) ||
        (teacherProfile.teacherName && c.homeroomTeacherName === teacherProfile.teacherName)
    ) ||
    (teacherProfile.teacher?.classId
      ? classes.find((c) => c.classId === teacherProfile.teacher?.classId)
      : undefined);

  const myClassId = myClassRoom?.classId || '';
  const classStudents = myClassId ? students.filter((s) => s.classId === myClassId) : [];

  // Integrated Picket Reports for students in this homeroom class (Izin Keluar/Pulang, Pelanggaran, Kejadian)
  const classPicketReports = myClassId
    ? picketJournals
        .filter((j) => (j.classId || '').toUpperCase() === myClassId.toUpperCase())
        .sort((a, b) => `${b.date} ${b.incidentTime}`.localeCompare(`${a.date} ${a.incidentTime}`))
    : [];

  // Personal picket schedule & gate picket dates synced from Master
  const myPicketSchedules = getTeacherPicketSchedules(picketSchedules, currentUser, teachers);
  const myGatePicketSchedules = getTeacherGatePicketSchedules(gatePicketSchedules, currentUser, teachers);
  const todayDayName = getIndonesianDayName();

  // Gender breakdown
  const maleCount = classStudents.filter((s) => s.gender === 'L').length;
  const femaleCount = classStudents.filter((s) => s.gender === 'P').length;

  // Attendance stats for this class (deduplicated per day/slot across Walas + Jam Ke-1 Alpa)
  const classSessions = myClassId ? attendanceSessions.filter((s) => s.classId === myClassId) : [];
  let totalH = 0;
  let totalA = 0;
  let totalAll = 0;

  classStudents.forEach((st) => {
    const agg = computeDeduplicatedStudentAttendance(st.id, classSessions);
    totalH += agg.hadir;
    totalA += agg.alpa;
    totalAll += agg.totalDays;
  });

  const attendancePercent = totalAll > 0 ? Math.round((totalH / totalAll) * 100) : null;

  // Students with violations
  const studentsWithViolations = classStudents
    .filter((s) => getStudentPoints(s.id) > 0)
    .sort((a, b) => getStudentPoints(b.id) - getStudentPoints(a.id));
  const studentsNeedingAttention = classStudents.filter((s) => getStudentPoints(s.id) >= 20);

  // Compute real averages for academic ranking (only from submitted grades)
  const studentAverages = classStudents.map((st) => {
    const sGrades = grades.filter((g) => g.studentId === st.id);
    const avg =
      sGrades.length > 0
        ? Number((sGrades.reduce((sum, g) => sum + g.finalScore, 0) / sGrades.length).toFixed(1))
        : null;

    return {
      student: st,
      avg,
      gradeCount: sGrades.length,
      violations: getStudentPoints(st.id),
    };
  });

  const gradedStudents = studentAverages.filter((item) => item.avg !== null) as Array<{
    student: (typeof classStudents)[number];
    avg: number;
    gradeCount: number;
    violations: number;
  }>;

  const classGradeAverage =
    gradedStudents.length > 0
      ? (gradedStudents.reduce((s, a) => s + a.avg, 0) / gradedStudents.length).toFixed(1)
      : '-';

  const topStudents = [...gradedStudents].sort((a, b) => b.avg - a.avg).slice(0, 5);

  if (!myClassId) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-amber-900 space-y-2">
        <div className="flex items-center gap-2 font-bold text-sm">
          <Info className="w-5 h-5 text-amber-600 shrink-0" />
          <span>Belum Ada Kelas Binaan Ditugaskan</span>
        </div>
        <p className="text-xs text-amber-800 leading-relaxed">
          Akun <strong>{currentUser?.name}</strong> saat ini belum terhubung ke rombongan belajar mana pun pada Master Kelas / Master Guru. Hubungi Admin Operator untuk menetapkan kelas perwalian Anda.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Banner */}
      <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-blue-900 rounded-2xl p-4 sm:p-6 text-white shadow-lg border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-4">
        <div>
          <span className="text-[11px] sm:text-xs font-semibold text-indigo-400 uppercase tracking-widest">
            Portal Wali Kelas
          </span>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white mt-1 leading-snug">
            Dashboard Wali Kelas {myClassId}
          </h2>
          <p className="text-[11px] sm:text-xs text-slate-300 mt-1 max-w-xl leading-relaxed line-clamp-2 sm:line-clamp-none">
            Wali Kelas: <strong className="text-white">{currentUser?.name}</strong> · Mengelola perkembangan akademik, kehadiran, kedisiplinan, dan budi pekerti {classStudents.length} peserta didik.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <button
            onClick={() => onNavigate('wali_attendance')}
            className="col-span-2 sm:col-span-1 justify-center flex items-center gap-1.5 px-3.5 py-2.5 sm:py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl sm:rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>Input Absensi Harian</span>
          </button>
          <button
            onClick={() => onNavigate('wali_binaan_report')}
            className="justify-center flex items-center gap-1.5 px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl sm:rounded-lg text-[11px] sm:text-xs font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Laporan Binaan</span>
          </button>
          <button
            onClick={() => onNavigate('wali_class_reports')}
            className="justify-center flex items-center gap-1.5 px-3 sm:px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl sm:rounded-lg text-[11px] sm:text-xs font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Laporan Kelas</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        <StatCard
          title="Total Siswa"
          value={`${classStudents.length} Siswa`}
          subtitle={`${maleCount} Laki · ${femaleCount} Perempuan`}
          icon={GraduationCap}
          accentColor="blue"
        />
        <StatCard
          title="Kehadiran Kelas"
          value={attendancePercent !== null ? `${attendancePercent}%` : '-'}
          subtitle={totalAll > 0 ? `${classSessions.length} Sesi Presensi` : 'Belum ada sesi'}
          icon={CheckCircle2}
          accentColor="emerald"
        />
        <StatCard
          title="Tanpa Keterangan"
          value={`${totalA} Kasus`}
          subtitle="Catatan Alpa Sesi"
          icon={AlertTriangle}
          accentColor="rose"
        />
        <StatCard
          title="Siswa Melanggar"
          value={`${studentsWithViolations.length} Siswa`}
          subtitle="Tercatat Poin"
          icon={AlertTriangle}
          accentColor="amber"
        />
        <StatCard
          title="Perlu Perhatian"
          value={`${studentsNeedingAttention.length} Siswa`}
          subtitle="Poin ≥ 20 (Waspada)"
          icon={HeartHandshake}
          accentColor="rose"
        />
        <StatCard
          title="Rata-Rata Nilai"
          value={classGradeAverage}
          subtitle={gradedStudents.length > 0 ? `${gradedStudents.length} Siswa Ternilai` : 'Belum ada nilai'}
          icon={TrendingUp}
          accentColor="emerald"
        />
      </div>

      {/* 2 Columns: Top Academic Performers & Attention Students */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Top 5 Performers */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Award className="w-4 h-4 text-amber-500" />
                <span>Peringkat 5 Terbaik Akademik Kelas {myClassId}</span>
              </h3>
              <p className="text-xs text-slate-500">Berdasarkan kalkulasi nilai rata-rata mapel yang sudah masuk</p>
            </div>
            <button
              onClick={() => onNavigate('leger')}
              className="text-xs text-blue-600 hover:underline font-semibold flex items-center gap-1 cursor-pointer"
            >
              <span>Leger Lengkap</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5">
            {topStudents.length === 0 ? (
              <p className="text-center py-8 text-xs text-slate-400">
                Belum ada data nilai dari guru mata pelajaran untuk kelas {myClassId}.
              </p>
            ) : (
              topStudents.map((item, idx) => (
                <div
                  key={item.student.id}
                  className="p-3 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                        idx === 0
                          ? 'bg-amber-100 text-amber-800 border border-amber-300'
                          : idx === 1
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-orange-100 text-orange-800'
                      }`}
                    >
                      #{idx + 1}
                    </div>
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900 block truncate">{item.student.name}</span>
                      <span className="text-[10px] text-slate-400 font-mono">
                        NIS: {item.student.nis} · {item.gradeCount} Mapel
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-sm font-bold font-mono text-blue-700 tabular-nums">
                      {item.avg}
                    </span>
                    <span className="text-[10px] text-slate-400 block">Rata-Rata</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Students Needing Attention */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <span>Siswa Membutuhkan Perhatian & Pembinaan</span>
              </h3>
              <p className="text-xs text-slate-500">Siswa dengan akumulasi poin pelanggaran tertinggi</p>
            </div>
            <button
              onClick={() => onNavigate('violations')}
              className="text-xs text-blue-600 hover:underline font-semibold flex items-center gap-1 cursor-pointer"
            >
              <span>Rekap Pelanggaran</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5">
            {studentsWithViolations.length === 0 ? (
              <p className="text-center py-8 text-xs text-slate-400">
                Tidak ada siswa dengan catatan pelanggaran di kelas ini.
              </p>
            ) : (
              studentsWithViolations.slice(0, 5).map((st) => {
                const pts = getStudentPoints(st.id);
                return (
                  <div
                    key={st.id}
                    className="p-3 rounded-lg bg-rose-50/40 border border-rose-100 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900 block truncate">{st.name}</span>
                      <span className="text-[10px] text-slate-500 font-mono">
                        NIS: {st.nis} · Status: {pts > 30 ? 'Prioritas BK' : pts >= 20 ? 'Peringatan' : 'Perhatian'}
                      </span>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-sm font-bold font-mono text-rose-700 bg-rose-100 px-2 py-0.5 rounded tabular-nums">
                        {pts} Poin
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Integrated Laporan Guru Piket (Izin Keluar/Pulang & Kejadian Siswa) untuk Wali Kelas */}
      <div className="bg-white border border-amber-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-100 pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <LogOut className="w-4 h-4 text-amber-600" />
              <span>Laporan Guru Piket Kelas {myClassId} (Izin Keluar / Pulang & Kejadian)</span>
              {classPicketReports.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold font-mono">
                  {classPicketReports.length} Laporan
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Terintegrasi otomatis dari jurnal guru piket beserta Hari, Tanggal, Jam, Alasan keluar/pulang, dan Petugas Piket.
            </p>
          </div>
          <button
            onClick={() => {
              try {
                window.sessionStorage.setItem('SIMANTAP_PICKET_TAB', 'walas_laporan');
              } catch {}
              onNavigate('piket');
            }}
            className="text-xs text-blue-600 hover:underline font-semibold flex items-center gap-1 cursor-pointer shrink-0"
          >
            <span>Lihat Semua Laporan Piket</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {classPicketReports.length === 0 ? (
          <p className="text-center py-6 text-xs text-slate-400">
            Belum ada laporan izin keluar/pulang atau kejadian dari guru piket untuk siswa kelas {myClassId}.
          </p>
        ) : (
          <div className="space-y-2.5">
            {classPicketReports.slice(0, 6).map((rep) => (
              <div
                key={rep.id}
                className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                        rep.category === 'izin_siswa'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : rep.category === 'pelanggaran_siswa'
                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                          : 'bg-blue-50 text-blue-800 border-blue-200'
                      }`}
                    >
                      {rep.category === 'izin_siswa'
                        ? rep.leaveType || 'Izin Keluar / Pulang'
                        : rep.category === 'pelanggaran_siswa'
                        ? `Pelanggaran (+${rep.violationPoints || 0} Poin)`
                        : 'Kejadian Piket'}
                    </span>
                    <span className="font-bold text-slate-900">{rep.studentName}</span>
                    {rep.returnStatus && (
                      <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-700">
                        {rep.returnStatus}
                        {rep.returnedAt ? ` (${rep.returnedAt})` : ''}
                      </span>
                    )}
                  </div>
                  <p className="text-slate-600 text-[11px] leading-relaxed">
                    <strong>Alasan / Ket:</strong> {rep.leaveReason || rep.description}
                    {rep.escortInfo ? ` · (${rep.escortInfo})` : ''}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    Dilaporkan oleh: <strong className="text-slate-700">{rep.teacherName}</strong> (Piket {formatJamKeDisplay(rep.picketPeriod)})
                  </p>
                </div>

                <div className="shrink-0 flex sm:flex-col sm:items-end justify-between gap-1 font-mono text-[11px]">
                  <span className="font-bold text-slate-800 bg-white border border-slate-200 px-2 py-0.5 rounded flex items-center gap-1">
                    <Clock className="w-3 h-3 text-blue-600" />
                    {rep.day}, {rep.date}
                  </span>
                  <span className="text-slate-600 font-semibold">Pukul {rep.incidentTime} WIB</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Personal Picket Schedule Card if Wali Kelas is also in Picket Master */}
      {myPicketSchedules.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5">
            <Shield className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="font-bold text-amber-950">Jadwal Piket Guru Saya</h4>
              <p className="text-amber-800 mt-0.5">
                {myPicketSchedules
                  .map((p) => {
                    const pukul = p.timeRange || getBellSlotByLabel(p.day, p.period)?.pukul;
                    return `${p.day} (${formatJamKeDisplay(p.period)}${pukul ? ` · ${pukul}` : ''})${
                      p.day === todayDayName ? ' — Hari Ini' : ''
                    }`;
                  })
                  .join(' · ')}
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              try {
                window.sessionStorage.setItem('SIMANTAP_PICKET_TAB', 'jurnal');
              } catch {}
              onNavigate('piket');
            }}
            className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold cursor-pointer shrink-0"
          >
            Buka Jurnal Piket →
          </button>
        </div>
      )}

      {/* Synced Gate Picket Schedule Card for Wali Kelas */}
      {myGatePicketSchedules.length > 0 && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5">
            <DoorOpen className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="font-bold text-indigo-950">Jadwal Piket Gerbang Sekolah Saya (1–4x / Bulan)</h4>
              <p className="text-indigo-800 mt-0.5">
                {myGatePicketSchedules
                  .slice(0, 6)
                  .map((g) => {
                    const fmt = new Date(`${g.date}T00:00:00`).toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    });
                    return `${g.day}, ${fmt} (${g.timeRange || '06.30-07.15'} · Rekan: ${g.partnerName})`;
                  })
                  .join(' · ')}
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              try {
                window.sessionStorage.setItem('SIMANTAP_PICKET_TAB', 'gerbang');
              } catch {}
              onNavigate('piket');
            }}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold cursor-pointer shrink-0"
          >
            Lihat Piket Gerbang →
          </button>
        </div>
      )}
    </div>
  );
};
