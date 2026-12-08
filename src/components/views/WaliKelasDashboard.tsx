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
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { StatCard } from '../common/StatCard';
import { resolveTeacherProfile } from '../../utils/teacherScheduleHelper';

export const WaliKelasDashboard: React.FC<{ onNavigate: (menuId: string) => void }> = ({ onNavigate }) => {
  const { students, teachers, classes, attendanceSessions, grades, getStudentPoints } = useSchool();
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

  // Gender breakdown
  const maleCount = classStudents.filter((s) => s.gender === 'L').length;
  const femaleCount = classStudents.filter((s) => s.gender === 'P').length;

  // Attendance stats for this class (real data only)
  const classSessions = myClassId ? attendanceSessions.filter((s) => s.classId === myClassId) : [];
  let totalH = 0;
  let totalA = 0;
  let totalAll = 0;

  classSessions.forEach((ses) => {
    Object.values(ses.records).forEach((st) => {
      totalAll++;
      if (st === 'Hadir') totalH++;
      if (st === 'Alpa') totalA++;
    });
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
    <div className="space-y-6">
      {/* Banner */}
      <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-blue-900 rounded-2xl p-5 sm:p-6 text-white shadow-lg border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-semibold text-indigo-400 uppercase tracking-widest">
            Portal Wali Kelas
          </span>
          <h2 className="text-xl font-bold tracking-tight text-white mt-1">
            Dashboard Wali Kelas {myClassId}
          </h2>
          <p className="text-xs text-slate-300 mt-1 max-w-xl leading-relaxed">
            Wali Kelas: <strong className="text-white">{currentUser?.name}</strong> · Mengelola perkembangan akademik, kehadiran, kedisiplinan, dan budi pekerti {classStudents.length} peserta didik.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => onNavigate('wali_attendance')}
            className="flex items-center gap-1.5 px-3 py-2 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer border border-white/20"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>Rekap Kehadiran</span>
          </button>
          <button
            onClick={() => onNavigate('wali_binaan_report')}
            className="flex items-center gap-1.5 px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>Laporan Binaan PDF</span>
          </button>
          <button
            onClick={() => onNavigate('wali_class_reports')}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Cetak Laporan Kelas</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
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
    </div>
  );
};
