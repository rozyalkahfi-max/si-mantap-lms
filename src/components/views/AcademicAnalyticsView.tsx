import React from 'react';
import {
  BarChart3,
  TrendingUp,
  Award,
  CheckCircle2,
  AlertTriangle,
  GraduationCap,
  BookOpen,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { StatCard } from '../common/StatCard';
import { InteractiveBarChart } from '../common/InteractiveCharts';

export const AcademicAnalyticsView: React.FC<{ onNavigate?: (menuId: string) => void }> = () => {
  const { students, subjects, classes, grades, settings } = useSchool();

  const totalGrades = grades.length;
  const kkm = 75;

  const overallAvg =
    totalGrades > 0
      ? (grades.reduce((sum, g) => sum + g.finalScore, 0) / totalGrades).toFixed(1)
      : '-';

  const passedGrades = grades.filter((g) => g.finalScore >= kkm).length;
  const kkmPassRate = totalGrades > 0 ? Math.round((passedGrades / totalGrades) * 100) : 0;

  // Real average per subject
  const subjectStats = subjects.map((sub) => {
    const subGrades = grades.filter((g) => g.subjectCode === sub.code);
    const avg =
      subGrades.length > 0
        ? subGrades.reduce((sum, g) => sum + g.finalScore, 0) / subGrades.length
        : 0;
    const subPass =
      subGrades.length > 0
        ? Math.round((subGrades.filter((g) => g.finalScore >= kkm).length / subGrades.length) * 100)
        : 0;

    return {
      code: sub.code,
      name: sub.name,
      avg: Number(avg.toFixed(1)),
      count: subGrades.length,
      passRate: subGrades.length > 0 ? `${subPass}%` : '-',
    };
  });

  const gradedSubjects = subjectStats.filter((s) => s.count > 0).sort((a, b) => b.avg - a.avg);
  const highestSubject = gradedSubjects[0];
  const lowestSubject = gradedSubjects[gradedSubjects.length - 1];

  const chartData = [...subjectStats]
    .sort((a, b) => b.avg - a.avg)
    .slice(0, 10)
    .map((s) => ({
      label: s.code,
      value: Math.round(s.avg),
      color: s.avg >= 82 ? '#10b981' : s.avg >= 75 ? '#3b82f6' : s.avg > 0 ? '#f59e0b' : '#cbd5e1',
    }));

  // Real grade level breakdown (Tingkat 7, 8, 9)
  const getLevelStats = (prefix: string) => {
    const levelClasses = classes.filter((c) => c.classId.startsWith(prefix) || c.gradeLevel === prefix);
    const levelStudents = students.filter((s) => s.classId.startsWith(prefix));
    const levelStudentIds = new Set(levelStudents.map((s) => s.id));
    const levelGrades = grades.filter((g) => levelStudentIds.has(g.studentId));
    const avg =
      levelGrades.length > 0
        ? (levelGrades.reduce((sum, g) => sum + g.finalScore, 0) / levelGrades.length).toFixed(1)
        : '-';
    return {
      classCount: levelClasses.length,
      studentCount: levelStudents.length,
      avg,
      gradeCount: levelGrades.length,
    };
  };

  const lvl7 = getLevelStats('7');
  const lvl8 = getLevelStats('8');
  const lvl9 = getLevelStats('9');

  // Class rankings strictly from real grades
  const classAverages = classes
    .map((c) => {
      const cStudents = students.filter((s) => s.classId === c.classId);
      const cStudentIds = new Set(cStudents.map((s) => s.id));
      const cGrades = grades.filter((g) => cStudentIds.has(g.studentId));
      const avg =
        cGrades.length > 0
          ? Number((cGrades.reduce((sum, g) => sum + g.finalScore, 0) / cGrades.length).toFixed(1))
          : 0;
      const passRate =
        cGrades.length > 0
          ? Math.round((cGrades.filter((g) => g.finalScore >= kkm).length / cGrades.length) * 100)
          : null;

      return {
        classId: c.classId,
        name: c.name,
        homeroom: c.homeroomTeacherName || '-',
        studentCount: cStudents.length,
        gradeCount: cGrades.length,
        avg,
        passRate,
      };
    })
    .sort((a, b) => b.avg - a.avg || a.classId.localeCompare(b.classId));

  const schoolEvalLabel =
    totalGrades === 0
      ? 'Menunggu Input Nilai'
      : kkmPassRate >= 90
      ? 'Sangat Memuaskan'
      : kkmPassRate >= 75
      ? 'Baik'
      : 'Perlu Remedial';

  return (
    <div className="space-y-6">
      {/* Executive Header Banner */}
      <div className="bg-gradient-to-r from-blue-950 via-slate-900 to-indigo-950 rounded-2xl p-6 text-white shadow-lg border border-slate-800">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-blue-400 uppercase tracking-widest">
                Pengawasan Mutu Akademik
              </span>
              <span className="text-[10px] bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded font-mono">
                KKM Standar: {kkm}
              </span>
            </div>
            <h2 className="text-xl font-bold tracking-tight text-white mt-1">
              Analisis Hasil Belajar & Capaian Akademik Sekolah
            </h2>
            <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
              Laporan evaluasi komprehensif nilai rapor, capaian per mata pelajaran, ketuntasan kurikulum, dan distribusi prestasi seluruh rombel siswa {settings.schoolName}.
            </p>
          </div>

          <div className="flex items-center gap-2 bg-white/10 px-4 py-2.5 rounded-xl border border-white/10 text-xs">
            <div>
              <span className="text-slate-400 block text-[10px]">Tahun Ajaran Aktif</span>
              <strong className="text-white font-mono">{settings.activeAcademicYear} ({settings.activeSemester})</strong>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Cards Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <StatCard
          title="Rata-Rata Nilai"
          value={overallAvg}
          subtitle={totalGrades > 0 ? `${totalGrades} entri nilai` : 'Belum ada nilai'}
          icon={TrendingUp}
          accentColor="blue"
        />
        <StatCard
          title="Ketuntasan KKM"
          value={totalGrades > 0 ? `${kkmPassRate}%` : '-'}
          subtitle={`Nilai ≥ ${kkm}`}
          icon={CheckCircle2}
          accentColor="emerald"
        />
        <StatCard
          title="Mapel Tertinggi"
          value={highestSubject?.code || '-'}
          subtitle={highestSubject ? `Rata-rata: ${highestSubject.avg}` : 'Belum ada data'}
          icon={Award}
          accentColor="emerald"
        />
        <StatCard
          title="Mapel Terendah"
          value={lowestSubject?.code || '-'}
          subtitle={lowestSubject ? `Rata-rata: ${lowestSubject.avg}` : 'Belum ada data'}
          icon={AlertTriangle}
          accentColor="amber"
        />
        <StatCard
          title="Capaian Kls 7"
          value={lvl7.avg}
          subtitle={`${lvl7.classCount} Rombel · ${lvl7.studentCount} Siswa`}
          icon={GraduationCap}
          accentColor="blue"
        />
        <StatCard
          title="Capaian Kls 9"
          value={lvl9.avg}
          subtitle={`${lvl9.classCount} Rombel · ${lvl9.studentCount} Siswa`}
          icon={GraduationCap}
          accentColor="purple"
        />
      </div>

      {/* Charts & Subject Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8">
          <InteractiveBarChart
            title="Perbandingan Rata-Rata Capaian per Mata Pelajaran"
            subtitle="Grafik evaluasi nilai rata-rata peserta didik berdasarkan data nilai tersimpan (KKM = 75)"
            data={chartData}
            primaryLabel="Rata-Rata Nilai"
            valueSuffix=" Poin"
          />
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 shadow-xs flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-1">
              <BookOpen className="w-4 h-4 text-blue-600" />
              <span>Capaian per Jenjang Tingkat</span>
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Perbandingan rerata akademik antar tingkat rombel
            </p>

            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-blue-50/60 border border-blue-200 flex items-center justify-between">
                <div>
                  <span className="font-bold text-slate-900 text-xs">Tingkat 7 (Fase D Awal)</span>
                  <span className="text-[10px] text-slate-500 block">{lvl7.classCount} Rombel · {lvl7.studentCount} Siswa</span>
                </div>
                <span className="text-base font-bold font-mono text-blue-700">{lvl7.avg}</span>
              </div>

              <div className="p-3 rounded-lg bg-indigo-50/60 border border-indigo-200 flex items-center justify-between">
                <div>
                  <span className="font-bold text-slate-900 text-xs">Tingkat 8 (Fase D Tengah)</span>
                  <span className="text-[10px] text-slate-500 block">{lvl8.classCount} Rombel · {lvl8.studentCount} Siswa</span>
                </div>
                <span className="text-base font-bold font-mono text-indigo-700">{lvl8.avg}</span>
              </div>

              <div className="p-3 rounded-lg bg-purple-50/60 border border-purple-200 flex items-center justify-between">
                <div>
                  <span className="font-bold text-slate-900 text-xs">Tingkat 9 (Kesiapan Ujian)</span>
                  <span className="text-[10px] text-slate-500 block">{lvl9.classCount} Rombel · {lvl9.studentCount} Siswa</span>
                </div>
                <span className="text-base font-bold font-mono text-purple-700">{lvl9.avg}</span>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500 flex items-center justify-between">
            <span>Status Evaluasi Sekolah:</span>
            <span className="font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
              {schoolEvalLabel}
            </span>
          </div>
        </div>
      </div>

      {/* Class Academic Performance */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-blue-600" />
              <span>Peringkat Capaian Akademik per Rombongan Belajar ({classes.length} Rombel)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Urutan rata-rata capaian belajar kelas beserta wali kelas pengampu
            </p>
          </div>
        </div>

        {/* Mobile Vertical Cards (< md) */}
        <div className="block md:hidden space-y-2.5">
          {classAverages.length === 0 ? (
            <p className="text-center py-6 text-xs text-slate-400">Belum ada data rombel kelas.</p>
          ) : (
            classAverages.map((cls, idx) => (
              <div key={cls.classId} className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">
                    #{idx + 1} · <span className="text-blue-700 font-mono">{cls.classId}</span> ({cls.studentCount} Siswa)
                  </span>
                  <span className="font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                    {cls.gradeCount > 0 ? cls.avg : '-'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600">Wali Kelas: {cls.homeroom}</p>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[10px] text-slate-400">{cls.gradeCount} entri nilai</span>
                  {cls.passRate !== null ? (
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                      cls.passRate >= 75
                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                        : 'text-amber-700 bg-amber-50 border-amber-200'
                    }`}>
                      Tuntas KKM ({cls.passRate}%)
                    </span>
                  ) : (
                    <span className="text-[10px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                      Belum Ada Nilai
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                <th className="py-2.5 px-3 text-center w-12">Peringkat</th>
                <th className="py-2.5 px-3">Rombel</th>
                <th className="py-2.5 px-4">Nama Kelas</th>
                <th className="py-2.5 px-4">Wali Kelas</th>
                <th className="py-2.5 px-3 text-center">Jumlah Siswa</th>
                <th className="py-2.5 px-4 text-center">Rata-Rata Nilai</th>
                <th className="py-2.5 px-4 text-right">Status KKM</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {classAverages.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Belum ada data rombel kelas.
                  </td>
                </tr>
              ) : (
                classAverages.map((cls, idx) => (
                  <tr key={cls.classId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-600">
                      <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-[11px] ${
                        idx === 0 ? 'bg-amber-100 text-amber-800 font-bold border border-amber-300' :
                        idx === 1 ? 'bg-slate-200 text-slate-700' :
                        idx === 2 ? 'bg-orange-100 text-orange-800' : 'text-slate-500'
                      }`}>
                        #{idx + 1}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-bold text-blue-700 font-mono">{cls.classId}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{cls.name}</td>
                    <td className="py-2.5 px-4 text-slate-700">{cls.homeroom}</td>
                    <td className="py-2.5 px-3 text-center font-mono text-slate-600">{cls.studentCount}</td>
                    <td className="py-2.5 px-4 text-center">
                      <span className="font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                        {cls.gradeCount > 0 ? cls.avg : '-'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {cls.passRate !== null ? (
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                          cls.passRate >= 75
                            ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                            : 'text-amber-700 bg-amber-50 border-amber-200'
                        }`}>
                          Tuntas KKM ({cls.passRate}%)
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                          Belum Ada Nilai
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
