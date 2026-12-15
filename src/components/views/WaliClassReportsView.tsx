import React, { useState, useMemo } from 'react';
import {
  Printer,
  Download,
  Users,
  Award,
  Info,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { exportOfficialStyledExcel } from '../../utils/officialExcelExport';
import { PrintReportModal } from '../common/PrintReportModal';
import { resolveTeacherProfile } from '../../utils/teacherScheduleHelper';

export const WaliClassReportsView: React.FC = () => {
  const { students, teachers, classes, grades, attendanceSessions, settings } = useSchool();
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

  const classStudents = useMemo(() => {
    return myClassId ? students.filter((s) => s.classId === myClassId) : [];
  }, [students, myClassId]);

  const [activeTab, setActiveTab] = useState<'attendance' | 'grades'>('attendance');
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  // Compute REAL attendance stats per student
  const attendanceData = useMemo(() => {
    const classSessions = myClassId ? attendanceSessions.filter((s) => s.classId === myClassId) : [];
    return classStudents.map((st, idx) => {
      let h = 0;
      let s = 0;
      let i = 0;
      let a = 0;

      classSessions.forEach((ses) => {
        const stt = ses.records[st.id];
        if (stt === 'Hadir') h++;
        else if (stt === 'Sakit') s++;
        else if (stt === 'Izin') i++;
        else if (stt === 'Alpa') a++;
      });

      const total = h + s + i + a;
      const rateNum = total > 0 ? Math.round((h / total) * 100) : null;
      const rate = rateNum !== null ? `${rateNum}%` : '-';

      let evaluation = 'Belum Ada Data';
      let evalTone: 'emerald' | 'amber' | 'rose' | 'slate' = 'slate';
      if (total > 0) {
        if (a >= 3 || (rateNum !== null && rateNum < 80)) {
          evaluation = 'Perlu Perhatian';
          evalTone = 'rose';
        } else if (a >= 1 || (rateNum !== null && rateNum < 90)) {
          evaluation = 'Cukup Baik';
          evalTone = 'amber';
        } else {
          evaluation = 'Disiplin Baik';
          evalTone = 'emerald';
        }
      }

      return {
        no: idx + 1,
        student: st,
        hadir: h,
        sakit: s,
        izin: i,
        alpa: a,
        total,
        rateNum,
        rate,
        evaluation,
        evalTone,
      };
    });
  }, [classStudents, attendanceSessions, myClassId]);

  const classAvgAttendance = useMemo(() => {
    const totalH = attendanceData.reduce((acc, d) => acc + d.hadir, 0);
    const totalAll = attendanceData.reduce((acc, d) => acc + d.total, 0);
    if (totalAll === 0) return '-';
    return `${((totalH / totalAll) * 100).toFixed(1)}%`;
  }, [attendanceData]);

  // Compute REAL grades stats per student
  const gradesData = useMemo(() => {
    return classStudents
      .map((st, idx) => {
        const sGrades = grades.filter((g) => g.studentId === st.id);
        if (sGrades.length === 0) {
          return {
            no: idx + 1,
            student: st,
            average: null as number | null,
            predicate: '-',
            isPassed: null as boolean | null,
            formatifAvg: null as number | null,
            sumatifAvg: null as number | null,
            subjectCount: 0,
          };
        }

        const avg = Number(
          (sGrades.reduce((sum, g) => sum + g.finalScore, 0) / sGrades.length).toFixed(1)
        );
        const formatifAvg = Number(
          (
            sGrades.reduce(
              (sum, g) =>
                sum +
                (g.scores.tugas +
                  g.scores.kuis +
                  g.scores.praktik +
                  g.scores.proyek +
                  g.scores.ph) /
                  5,
              0
            ) / sGrades.length
          ).toFixed(1)
        );
        const sumatifAvg = Number(
          (
            sGrades.reduce((sum, g) => sum + (g.scores.pts + g.scores.pas) / 2, 0) /
            sGrades.length
          ).toFixed(1)
        );

        let predicate = 'D';
        if (avg >= 90) predicate = 'A';
        else if (avg >= 80) predicate = 'B';
        else if (avg >= 75) predicate = 'C';

        return {
          no: idx + 1,
          student: st,
          average: avg,
          predicate,
          isPassed: avg >= 75,
          formatifAvg,
          sumatifAvg,
          subjectCount: sGrades.length,
        };
      })
      .sort((a, b) => (b.average ?? -1) - (a.average ?? -1));
  }, [classStudents, grades]);

  const classPassRate = useMemo(() => {
    const graded = gradesData.filter((d) => d.isPassed !== null);
    if (graded.length === 0) return '-';
    const passed = graded.filter((d) => d.isPassed).length;
    return `${Math.round((passed / graded.length) * 100)}%`;
  }, [gradesData]);

  // Export handlers
  const handleExportAttendanceExcel = async () => {
    const rows = attendanceData.map((d) => ({
      no: d.no,
      nis: d.student.nis,
      nisn: d.student.nisn,
      nama: d.student.name,
      gender: d.student.gender,
      kelas: myClassId,
      hadir: d.hadir,
      sakit: d.sakit,
      izin: d.izin,
      alpa: d.alpa,
      rate: d.rate,
      evaluation: d.evaluation,
    }));

    await exportOfficialStyledExcel({
      settings,
      sheetName: `Kehadiran ${myClassId}`,
      filename: `Laporan_Kehadiran_Siswa_${myClassId}_${new Date().toISOString().slice(0, 10)}.xlsx`,
      documentTitle: `LAPORAN REKAPITULASI KEHADIRAN PESERTA DIDIK — KELAS ${myClassId}`,
      metaRows: [
        { label: 'Rombongan Belajar', value: `Kelas ${myClassId}` },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
        { label: 'Wali Kelas', value: myClassRoom?.homeroomTeacherName || currentUser?.name || '-' },
        { label: 'Rata-Rata Kehadiran', value: `${classAvgAttendance} (${classStudents.length} Siswa)` },
      ],
      theme: 'blue',
      orientation: 'landscape',
      columns: [
        { header: 'No', key: 'no', width: 5, align: 'center' },
        { header: 'NIS', key: 'nis', width: 12, align: 'center' },
        { header: 'NISN', key: 'nisn', width: 14, align: 'center' },
        { header: 'Nama Peserta Didik', key: 'nama', width: 28, align: 'left', bold: true },
        { header: 'L/P', key: 'gender', width: 6, align: 'center' },
        { header: 'Kelas', key: 'kelas', width: 8, align: 'center' },
        { header: 'Hadir', key: 'hadir', width: 8, align: 'center' },
        { header: 'Sakit', key: 'sakit', width: 8, align: 'center' },
        { header: 'Izin', key: 'izin', width: 8, align: 'center' },
        { header: 'Alpa', key: 'alpa', width: 8, align: 'center' },
        { header: 'Kehadiran (%)', key: 'rate', width: 13, align: 'center', bold: true },
        { header: 'Status Evaluasi', key: 'evaluation', width: 18, align: 'center' },
      ],
      rows,
      signature: {
        rightTitle: `Wali Kelas ${myClassId}`,
        rightName: myClassRoom?.homeroomTeacherName || currentUser?.name || 'Wali Kelas',
        rightNip: walasNip,
      },
    });
  };

  const handleExportGradesExcel = async () => {
    const rows = gradesData.map((d, idx) => ({
      peringkat: d.average !== null ? idx + 1 : '-',
      nis: d.student.nis,
      nama: d.student.name,
      kelas: myClassId,
      jmlMapel: d.subjectCount,
      formatif: d.formatifAvg ?? '-',
      sumatif: d.sumatifAvg ?? '-',
      akhir: d.average ?? '-',
      predikat: d.predicate,
      status: d.isPassed === null ? 'BELUM DINILAI' : d.isPassed ? 'TUNTAS' : 'REMEDIAL',
    }));

    await exportOfficialStyledExcel({
      settings,
      sheetName: `Nilai ${myClassId}`,
      filename: `Laporan_Nilai_Siswa_${myClassId}_${new Date().toISOString().slice(0, 10)}.xlsx`,
      documentTitle: `LAPORAN REKAPITULASI NILAI HASIL BELAJAR — KELAS ${myClassId}`,
      metaRows: [
        { label: 'Rombongan Belajar', value: `Kelas ${myClassId}` },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
        { label: 'Wali Kelas', value: myClassRoom?.homeroomTeacherName || currentUser?.name || '-' },
        { label: 'Ketuntasan Kelas (KKM 75)', value: `${classPassRate} (${classStudents.length} Siswa)` },
      ],
      theme: 'navy',
      orientation: 'landscape',
      columns: [
        { header: 'Peringkat', key: 'peringkat', width: 10, align: 'center', bold: true },
        { header: 'NIS', key: 'nis', width: 13, align: 'center' },
        { header: 'Nama Peserta Didik', key: 'nama', width: 28, align: 'left', bold: true },
        { header: 'Kelas', key: 'kelas', width: 8, align: 'center' },
        { header: 'Jml Mapel', key: 'jmlMapel', width: 11, align: 'center' },
        { header: 'Rerata Formatif', key: 'formatif', width: 15, align: 'center' },
        { header: 'Rerata Sumatif', key: 'sumatif', width: 15, align: 'center' },
        { header: 'Nilai Akhir', key: 'akhir', width: 13, align: 'center', bold: true },
        { header: 'Predikat', key: 'predikat', width: 10, align: 'center', bold: true },
        { header: 'Status KKM (75)', key: 'status', width: 16, align: 'center', bold: true },
      ],
      rows,
      signature: {
        rightTitle: `Wali Kelas ${myClassId}`,
        rightName: myClassRoom?.homeroomTeacherName || currentUser?.name || 'Wali Kelas',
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
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-950 rounded-2xl p-5 sm:p-6 text-white shadow-lg border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-indigo-400 uppercase tracking-widest">
              Layanan Administrasi Wali Kelas
            </span>
            <span className="text-[10px] bg-indigo-500/20 text-indigo-200 px-2 py-0.5 rounded font-mono font-bold">
              Kelas: {myClassId}
            </span>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-white mt-1">
            Laporan Kelas Binaan {myClassId}
          </h2>
          <p className="text-xs text-slate-300 mt-1 max-w-xl leading-relaxed">
            Ringkasan rekapitulasi kehadiran siswa dan capaian hasil belajar (nilai siswa) kelas binaan yang terintegrasi langsung ke Pusat Cetak Admin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeRole === 'admin_operator' ? (
            <>
              <button
                onClick={activeTab === 'attendance' ? handleExportAttendanceExcel : handleExportGradesExcel}
                className="flex items-center gap-1.5 px-3 py-2 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer border border-white/20"
              >
                <Download className="w-3.5 h-3.5 text-slate-200" />
                <span>Ekspor Excel</span>
              </button>
              <button
                onClick={() => setIsPrintModalOpen(true)}
                className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Download PDF Laporan</span>
              </button>
            </>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 border border-white/20 text-indigo-100 text-[11px] font-semibold">
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>Terintegrasi ke Admin · Cetak PDF Khusus Menu Admin</span>
            </div>
          )}
        </div>
      </div>

      {/* Tabs Selector */}
      <div className="flex flex-wrap border-b border-slate-200 bg-white px-4 pt-3 rounded-t-xl gap-2">
        <button
          onClick={() => setActiveTab('attendance')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold transition-all cursor-pointer border-b-2 ${
            activeTab === 'attendance'
              ? 'border-indigo-600 text-indigo-700 bg-indigo-50/50 rounded-t-lg'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>1. Laporan Kehadiran Siswa</span>
        </button>

        <button
          onClick={() => setActiveTab('grades')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold transition-all cursor-pointer border-b-2 ${
            activeTab === 'grades'
              ? 'border-indigo-600 text-indigo-700 bg-indigo-50/50 rounded-t-lg'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Award className="w-4 h-4" />
          <span>2. Laporan Nilai Siswa</span>
        </button>
      </div>

      {/* Tab 1: Kehadiran Siswa */}
      {activeTab === 'attendance' && (
        <div className="bg-white border border-slate-200 rounded-b-xl overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Rekapitulasi Kehadiran Peserta Didik Kelas {myClassId}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Semester {settings.activeSemester} Tahun Pelajaran {settings.activeAcademicYear}
              </p>
            </div>
            <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded border border-emerald-200">
              Rata-rata Kehadiran: {classAvgAttendance}
            </span>
          </div>

          {/* Mobile Vertical Cards */}
          <div className="block md:hidden divide-y divide-slate-100">
            {attendanceData.map((d) => {
              const badgeCls =
                d.evalTone === 'emerald'
                  ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                  : d.evalTone === 'amber'
                  ? 'text-amber-700 bg-amber-50 border-amber-200'
                  : d.evalTone === 'rose'
                  ? 'text-rose-700 bg-rose-50 border-rose-200'
                  : 'text-slate-600 bg-slate-100 border-slate-200';

              return (
                <div key={d.student.id} className="p-3.5 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-bold text-slate-900 block">
                        {d.no}. {d.student.name}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        NIS: {d.student.nis} · {d.student.gender}
                      </span>
                    </div>
                    <span className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded border ${badgeCls}`}>
                      {d.evaluation}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5 text-center font-mono text-[11px]">
                    <div className="bg-emerald-50 text-emerald-700 py-1 rounded font-bold">H:{d.hadir}</div>
                    <div className="bg-blue-50 text-blue-700 py-1 rounded">S:{d.sakit}</div>
                    <div className="bg-amber-50 text-amber-700 py-1 rounded">I:{d.izin}</div>
                    <div className="bg-rose-50 text-rose-700 py-1 rounded font-bold">A:{d.alpa}</div>
                    <div className="bg-slate-100 text-slate-800 py-1 rounded font-bold">{d.rate}</div>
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
                  <th className="py-2.5 px-3 text-center w-10">No</th>
                  <th className="py-2.5 px-3 w-20">NIS</th>
                  <th className="py-2.5 px-4">Nama Siswa</th>
                  <th className="py-2.5 px-2 text-center w-10">L/P</th>
                  <th className="py-2.5 px-3 text-center">Hadir</th>
                  <th className="py-2.5 px-3 text-center">Sakit</th>
                  <th className="py-2.5 px-3 text-center">Izin</th>
                  <th className="py-2.5 px-3 text-center">Alpa</th>
                  <th className="py-2.5 px-4 text-center">Persentase</th>
                  <th className="py-2.5 px-4 text-right">Status Evaluasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attendanceData.map((d) => {
                  const badgeCls =
                    d.evalTone === 'emerald'
                      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                      : d.evalTone === 'amber'
                      ? 'text-amber-700 bg-amber-50 border-amber-200'
                      : d.evalTone === 'rose'
                      ? 'text-rose-700 bg-rose-50 border-rose-200'
                      : 'text-slate-600 bg-slate-100 border-slate-200';
                  return (
                    <tr key={d.student.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 text-center font-mono text-slate-400">{d.no}</td>
                      <td className="py-2.5 px-3 font-mono font-medium text-slate-600">{d.student.nis}</td>
                      <td className="py-2.5 px-4 font-semibold text-slate-900">{d.student.name}</td>
                      <td className="py-2.5 px-2 text-center font-mono text-slate-500">{d.student.gender}</td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-emerald-700">{d.hadir}</td>
                      <td className="py-2.5 px-3 text-center font-mono text-blue-700">{d.sakit}</td>
                      <td className="py-2.5 px-3 text-center font-mono text-amber-700">{d.izin}</td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-rose-700">{d.alpa}</td>
                      <td className="py-2.5 px-4 text-center font-mono font-bold text-slate-800">{d.rate}</td>
                      <td className="py-2.5 px-4 text-right">
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${badgeCls}`}>
                          {d.evaluation}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Nilai Siswa */}
      {activeTab === 'grades' && (
        <div className="bg-white border border-slate-200 rounded-b-xl overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Rekapitulasi Nilai Capaian Hasil Belajar Kelas {myClassId}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                KKM Sekolah: 75 · Penilaian Formatif, Sumatif & Rata-Rata Mapel yang Sudah Masuk
              </p>
            </div>
            <span className="text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-1 rounded border border-blue-200">
              Ketuntasan Kelas: {classPassRate}
            </span>
          </div>

          {/* Mobile Vertical Cards */}
          <div className="block md:hidden divide-y divide-slate-100">
            {gradesData.map((d, idx) => (
              <div key={d.student.id} className="p-3.5 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 block">
                      {d.average !== null ? `#${idx + 1} · ` : ''}{d.student.name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      NIS: {d.student.nis} · {d.subjectCount} Mapel Ternilai
                    </span>
                  </div>
                  <span
                    className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded border ${
                      d.isPassed === null
                        ? 'text-slate-600 bg-slate-100 border-slate-200'
                        : d.isPassed
                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                        : 'text-rose-700 bg-rose-50 border-rose-200'
                    }`}
                  >
                    {d.isPassed === null ? 'Belum Dinilai' : d.isPassed ? 'Tuntas KKM' : 'Remedial'}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 text-center font-mono text-[11px]">
                  <div className="bg-slate-50 border border-slate-100 py-1 rounded">
                    <span className="block text-[9px] text-slate-400">Formatif</span>
                    <strong className="text-slate-700">{d.formatifAvg ?? '-'}</strong>
                  </div>
                  <div className="bg-slate-50 border border-slate-100 py-1 rounded">
                    <span className="block text-[9px] text-slate-400">Sumatif</span>
                    <strong className="text-slate-700">{d.sumatifAvg ?? '-'}</strong>
                  </div>
                  <div className="bg-blue-50 border border-blue-100 py-1 rounded">
                    <span className="block text-[9px] text-blue-500">Akhir</span>
                    <strong className="text-blue-700">{d.average ?? '-'}</strong>
                  </div>
                  <div className="bg-slate-50 border border-slate-100 py-1 rounded">
                    <span className="block text-[9px] text-slate-400">Predikat</span>
                    <strong className="text-slate-800">{d.predicate}</strong>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                  <th className="py-2.5 px-3 text-center w-12">Peringkat</th>
                  <th className="py-2.5 px-3 w-20">NIS</th>
                  <th className="py-2.5 px-4">Nama Siswa</th>
                  <th className="py-2.5 px-3 text-center">Rerata Formatif</th>
                  <th className="py-2.5 px-3 text-center">Rerata Sumatif</th>
                  <th className="py-2.5 px-3 text-center">Nilai Akhir</th>
                  <th className="py-2.5 px-3 text-center">Predikat</th>
                  <th className="py-2.5 px-4 text-right">Status KKM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {gradesData.map((d, idx) => (
                  <tr key={d.student.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-600">
                      {d.average !== null ? (
                        <span
                          className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-[11px] ${
                            idx === 0
                              ? 'bg-amber-100 text-amber-800 border border-amber-300'
                              : idx === 1
                              ? 'bg-slate-200 text-slate-700'
                              : idx === 2
                              ? 'bg-orange-100 text-orange-800'
                              : 'text-slate-500'
                          }`}
                        >
                          #{idx + 1}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-medium text-slate-600">{d.student.nis}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{d.student.name}</td>
                    <td className="py-2.5 px-3 text-center font-mono text-slate-600">{d.formatifAvg ?? '-'}</td>
                    <td className="py-2.5 px-3 text-center font-mono text-slate-600">{d.sumatifAvg ?? '-'}</td>
                    <td className="py-2.5 px-3 text-center">
                      {d.average !== null ? (
                        <span className="font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                          {d.average}
                        </span>
                      ) : (
                        <span className="text-slate-400 font-mono">-</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-800">{d.predicate}</td>
                    <td className="py-2.5 px-4 text-right">
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                          d.isPassed === null
                            ? 'text-slate-600 bg-slate-100 border-slate-200'
                            : d.isPassed
                            ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                            : 'text-rose-700 bg-rose-50 border-rose-200'
                        }`}
                      >
                        {d.isPassed === null ? 'Belum Dinilai' : d.isPassed ? 'Tuntas KKM' : 'Remedial'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Official Print Modal (PDF Download) */}
      <PrintReportModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        title={
          activeTab === 'attendance'
            ? `LAPORAN RESMI REKAPITULASI KEHADIRAN SISWA KELAS ${myClassId}`
            : `LAPORAN RESMI CAPAIAN NILAI HASIL BELAJAR SISWA KELAS ${myClassId}`
        }
        subtitle={`Rombongan Belajar: ${myClassRoom?.name || myClassId} · Wali Kelas: ${currentUser?.name}`}
        signeeLeftTitle={`Wali Kelas ${myClassId}`}
        signeeLeftName={currentUser?.name}
        signeeLeftNip={walasNip}
      >
        <div className="space-y-4">
          {activeTab === 'attendance' ? (
            <table className="w-full text-left border-collapse border border-slate-400 text-xs">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-400 font-bold text-center">
                  <th className="border border-slate-400 py-1.5 px-2 w-8">No</th>
                  <th className="border border-slate-400 py-1.5 px-3 w-20">NIS</th>
                  <th className="border border-slate-400 py-1.5 px-4 text-left">Nama Lengkap Siswa</th>
                  <th className="border border-slate-400 py-1.5 px-2 w-10">L/P</th>
                  <th className="border border-slate-400 py-1.5 px-3 w-16">Hadir</th>
                  <th className="border border-slate-400 py-1.5 px-3 w-16">Sakit</th>
                  <th className="border border-slate-400 py-1.5 px-3 w-16">Izin</th>
                  <th className="border border-slate-400 py-1.5 px-3 w-16">Alpa</th>
                  <th className="border border-slate-400 py-1.5 px-4 text-center">Persentase</th>
                </tr>
              </thead>
              <tbody>
                {attendanceData.map((d) => (
                  <tr key={d.student.id} className="border-b border-slate-300">
                    <td className="border border-slate-300 py-1.5 px-2 text-center font-mono">{d.no}</td>
                    <td className="border border-slate-300 py-1.5 px-3 font-mono">{d.student.nis}</td>
                    <td className="border border-slate-300 py-1.5 px-4 font-semibold">{d.student.name}</td>
                    <td className="border border-slate-300 py-1.5 px-2 text-center font-mono">{d.student.gender}</td>
                    <td className="border border-slate-300 py-1.5 px-3 text-center font-mono text-emerald-700 font-bold">{d.hadir}</td>
                    <td className="border border-slate-300 py-1.5 px-3 text-center font-mono">{d.sakit}</td>
                    <td className="border border-slate-300 py-1.5 px-3 text-center font-mono">{d.izin}</td>
                    <td className="border border-slate-300 py-1.5 px-3 text-center font-mono text-rose-700 font-bold">{d.alpa}</td>
                    <td className="border border-slate-300 py-1.5 px-4 text-center font-mono font-bold">{d.rate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse border border-slate-400 text-xs">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-400 font-bold text-center">
                  <th className="border border-slate-400 py-1.5 px-2 w-10">Rank</th>
                  <th className="border border-slate-400 py-1.5 px-3 w-20">NIS</th>
                  <th className="border border-slate-400 py-1.5 px-4 text-left">Nama Siswa</th>
                  <th className="border border-slate-400 py-1.5 px-3 w-20">Formatif</th>
                  <th className="border border-slate-400 py-1.5 px-3 w-20">Sumatif</th>
                  <th className="border border-slate-400 py-1.5 px-3 w-20">Nilai Akhir</th>
                  <th className="border border-slate-400 py-1.5 px-3 w-16">Predikat</th>
                  <th className="border border-slate-400 py-1.5 px-3 text-center">Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {gradesData.map((d, idx) => (
                  <tr key={d.student.id} className="border-b border-slate-300">
                    <td className="border border-slate-300 py-1.5 px-2 text-center font-mono font-bold">
                      {d.average !== null ? `#${idx + 1}` : '-'}
                    </td>
                    <td className="border border-slate-300 py-1.5 px-3 font-mono">{d.student.nis}</td>
                    <td className="border border-slate-300 py-1.5 px-4 font-semibold">{d.student.name}</td>
                    <td className="border border-slate-300 py-1.5 px-3 text-center font-mono">{d.formatifAvg ?? '-'}</td>
                    <td className="border border-slate-300 py-1.5 px-3 text-center font-mono">{d.sumatifAvg ?? '-'}</td>
                    <td className="border border-slate-300 py-1.5 px-3 text-center font-mono font-bold text-blue-700">{d.average ?? '-'}</td>
                    <td className="border border-slate-300 py-1.5 px-3 text-center font-mono font-bold">{d.predicate}</td>
                    <td className="border border-slate-300 py-1.5 px-3 text-center font-semibold">
                      {d.isPassed === null ? 'Belum Dinilai' : d.isPassed ? 'Tuntas KKM' : 'Remedial'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </PrintReportModal>
    </div>
  );
};
