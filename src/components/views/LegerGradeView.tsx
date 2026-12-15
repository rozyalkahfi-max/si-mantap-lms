import React, { useState, useMemo, useEffect } from 'react';
import { Printer, Download, Info } from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { exportOfficialStyledExcel, OfficialExcelColumn } from '../../utils/officialExcelExport';
import { PrintReportModal } from '../common/PrintReportModal';
import { resolveTeacherProfile } from '../../utils/teacherScheduleHelper';

export const LegerGradeView: React.FC = () => {
  const { students, teachers, classes, subjects, grades, settings } = useSchool();
  const { currentUser, activeRole } = useAuth();

  const teacherProfile = useMemo(() => resolveTeacherProfile(currentUser, teachers), [currentUser, teachers]);

  // Lock strictly to homeroom class for Wali Kelas (no fake '7A' fallback)
  const walasClassId = useMemo(() => {
    const matched =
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
    return matched?.classId || '';
  }, [currentUser, classes, teacherProfile]);

  const defaultClass = activeRole === 'wali_kelas' ? walasClassId : (classes[0]?.classId || '');
  const [selectedClass, setSelectedClass] = useState<string>(defaultClass);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  useEffect(() => {
    if (activeRole === 'wali_kelas') {
      if (selectedClass !== walasClassId) setSelectedClass(walasClassId);
    } else if (!selectedClass && classes.length > 0) {
      setSelectedClass(classes[0].classId);
    } else if (selectedClass && classes.length > 0 && !classes.some((c) => c.classId === selectedClass)) {
      setSelectedClass(classes[0].classId);
    }
  }, [activeRole, walasClassId, selectedClass, classes]);

  const currentClassRoom = classes.find((c) => c.classId === selectedClass);
  const homeroomTeacher = useMemo(() => {
    if (!currentClassRoom) return null;
    return (
      teachers.find(
        (t) =>
          (currentClassRoom.homeroomTeacherId &&
            (t.teacherCode === currentClassRoom.homeroomTeacherId ||
              t.id === currentClassRoom.homeroomTeacherId)) ||
          (currentClassRoom.homeroomTeacherName && t.name === currentClassRoom.homeroomTeacherName)
      ) || null
    );
  }, [currentClassRoom, teachers]);

  const classStudents = selectedClass ? students.filter((s) => s.classId === selectedClass) : [];

  // Compute REAL student subject scores and averages (never fabricate scores)
  const legerData = useMemo(() => {
    return classStudents.map((st, idx) => {
      const studentGrades = grades.filter((g) => g.studentId === st.id);
      const subScores: Record<string, number | null> = {};
      let totalScore = 0;
      let countedSubs = 0;

      subjects.forEach((sub) => {
        const g = studentGrades.find((gr) => gr.subjectCode === sub.code);
        if (g) {
          subScores[sub.code] = g.finalScore;
          totalScore += g.finalScore;
          countedSubs++;
        } else {
          subScores[sub.code] = null;
        }
      });

      const average = countedSubs > 0 ? Number((totalScore / countedSubs).toFixed(1)) : null;

      return {
        no: idx + 1,
        id: st.id,
        nis: st.nis,
        nisn: st.nisn,
        name: st.name,
        subScores,
        totalScore,
        countedSubs,
        average,
      };
    });
  }, [classStudents, grades, subjects]);

  // Rank only students that have at least one grade
  const rankedData = useMemo(() => {
    const gradedSorted = legerData
      .filter((item) => item.average !== null)
      .sort((a, b) => (b.average ?? 0) - (a.average ?? 0));
    const rankMap = new Map<string, number>();
    gradedSorted.forEach((item, idx) => {
      rankMap.set(item.id, idx + 1);
    });

    return legerData.map((item) => ({
      ...item,
      rank: rankMap.get(item.id) ?? null,
    }));
  }, [legerData]);

  const handleExportExcel = async () => {
    const columns: OfficialExcelColumn[] = [
      { header: 'No', key: 'no', width: 5, align: 'center' },
      { header: 'NIS', key: 'nis', width: 12, align: 'center' },
      { header: 'NISN', key: 'nisn', width: 14, align: 'center' },
      { header: 'Nama Peserta Didik', key: 'nama', width: 28, align: 'left', bold: true },
      ...subjects.map((s): OfficialExcelColumn => ({
        header: s.code,
        key: `sub_${s.code}`,
        width: 8,
        align: 'center',
      })),
      { header: 'Total Nilai', key: 'total', width: 11, align: 'center', bold: true },
      { header: 'Rata-Rata', key: 'avg', width: 11, align: 'center', bold: true },
      { header: 'Peringkat', key: 'rank', width: 11, align: 'center', bold: true },
    ];

    const exportRows = rankedData.map((row) => {
      const obj: Record<string, string | number> = {
        no: row.no,
        nis: row.nis,
        nisn: row.nisn,
        nama: row.name,
      };
      subjects.forEach((s) => {
        obj[`sub_${s.code}`] = row.subScores[s.code] ?? '-';
      });
      obj.total = row.countedSubs > 0 ? row.totalScore : '-';
      obj.avg = row.average ?? '-';
      obj.rank = row.rank !== null ? row.rank : '-';
      return obj;
    });

    await exportOfficialStyledExcel({
      settings,
      sheetName: `Leger ${selectedClass}`,
      filename: `Leger_Nilai_Kelas_${selectedClass}_${settings.activeAcademicYear.replace('/', '_')}.xlsx`,
      documentTitle: `LEGER NILAI HASIL BELAJAR TERINTEGRASI — KELAS ${selectedClass}`,
      metaRows: [
        { label: 'Rombongan Belajar', value: `Kelas ${selectedClass}` },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
        { label: 'Wali Kelas', value: currentClassRoom?.homeroomTeacherName || homeroomTeacher?.name || '-' },
        { label: 'Jumlah Peserta Didik', value: `${rankedData.length} Siswa · ${subjects.length} Mata Pelajaran` },
      ],
      theme: 'blue',
      orientation: 'landscape',
      columns,
      rows: exportRows,
      emptyMessage: `Belum ada data nilai pada Kelas ${selectedClass}.`,
      signature: {
        rightTitle: `Wali Kelas ${selectedClass}`,
        rightName: currentClassRoom?.homeroomTeacherName || homeroomTeacher?.name || 'Wali Kelas',
        rightNip: homeroomTeacher?.nip || '-',
      },
    });
  };

  if (activeRole === 'wali_kelas' && !walasClassId) {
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
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            Leger Nilai Hasil Belajar Terintegrasi
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Kompilasi nilai akhir seluruh mata pelajaran dari guru pengampu untuk Kelas {selectedClass || '-'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeRole === 'admin_operator' ? (
            <>
              <button
                onClick={handleExportExcel}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span>Ekspor Leger (.xlsx)</span>
              </button>
              <button
                onClick={() => setIsPrintModalOpen(true)}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak Dokumen PDF</span>
              </button>
            </>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-semibold">
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>Terintegrasi ke Admin · Cetak PDF Khusus Menu Admin</span>
            </div>
          )}
        </div>
      </div>

      {/* Class Selector Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {activeRole === 'wali_kelas' ? (
            <div className="bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-900 flex items-center gap-2">
              <span className="text-[11px] uppercase tracking-wider text-blue-600 font-bold">Kelas Binaan Anda:</span>
              <span className="bg-blue-600 text-white font-mono font-bold px-2 py-0.5 rounded text-xs">{walasClassId}</span>
              <span className="text-slate-500 font-normal">({classStudents.length} Siswa)</span>
            </div>
          ) : (
            <div>
              <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                Pilih Rombel / Kelas
              </label>
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-xs font-bold text-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-600"
              >
                {classes.map((c) => (
                  <option key={c.classId} value={c.classId}>
                    {c.classId} · {c.studentCount} Siswa
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="sm:pl-4 sm:border-l border-slate-200 text-xs">
            <span className="text-slate-500">Wali Kelas:</span>{' '}
            <strong className="text-slate-900 font-semibold">
              {currentClassRoom?.homeroomTeacherName || 'Belum Ditetapkan'}
            </strong>
          </div>
        </div>

        <div className="text-xs text-slate-500 font-mono">
          TP: <strong className="text-slate-800">{settings.activeAcademicYear}</strong> · Semester: <strong className="text-slate-800">{settings.activeSemester}</strong>
        </div>
      </div>

      {/* Leger Container */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-800">
            Daftar Nilai Akhir Peserta Didik (Leger Terpadu {selectedClass})
          </span>
          <span className="text-[11px] text-slate-500 font-mono">
            {classStudents.length} Siswa Terdaftar
          </span>
        </div>

        {/* Mobile Vertical Cards (Zero horizontal scroll) */}
        <div className="block md:hidden divide-y divide-slate-100">
          {rankedData.map((row) => (
            <div key={row.id} className="p-3.5 space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-bold text-slate-900 block">
                    {row.no}. {row.name}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    NIS: {row.nis} · {row.countedSubs}/{subjects.length} Mapel Ternilai
                  </span>
                </div>
                <div className="text-right shrink-0">
                  <span className="inline-block font-mono font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                    Rata2: {row.average ?? '-'}
                  </span>
                  <span className="block text-[10px] font-mono font-bold text-amber-700 mt-0.5">
                    {row.rank !== null ? `Rank #${row.rank}` : 'Belum Rank'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {subjects.map((sub) => {
                  const score = row.subScores[sub.code];
                  const isBelowKkm = score !== null && score < (sub.passingGrade || 75);
                  return (
                    <div
                      key={sub.code}
                      className={`px-2 py-1 rounded border text-[11px] flex items-center justify-between font-mono ${
                        score === null
                          ? 'bg-slate-50 border-slate-100 text-slate-400'
                          : isBelowKkm
                          ? 'bg-rose-50 border-rose-200 text-rose-700 font-bold'
                          : 'bg-white border-slate-200 text-slate-800'
                      }`}
                    >
                      <span className="text-[10px] font-sans font-semibold text-slate-500">{sub.code}</span>
                      <span>{score ?? '-'}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Matrix Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                <th className="py-2.5 px-3 w-10 text-center">No</th>
                <th className="py-2.5 px-3 w-20">NIS</th>
                <th className="py-2.5 px-4 min-w-[180px]">Nama Siswa</th>
                {subjects.map((sub) => (
                  <th key={sub.code} className="py-2.5 px-2 text-center w-12" title={sub.name}>
                    {sub.code}
                  </th>
                ))}
                <th className="py-2.5 px-3 text-center w-16 bg-blue-50/60 font-bold text-blue-900">Total</th>
                <th className="py-2.5 px-3 text-center w-16 bg-blue-50/60 font-bold text-blue-900">Rata-Rata</th>
                <th className="py-2.5 px-3 text-center w-14 bg-amber-50/60 font-bold text-amber-900">Rank</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rankedData.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/80">
                  <td className="py-2 px-3 text-center font-mono text-slate-400">{row.no}</td>
                  <td className="py-2 px-3 font-mono font-medium text-slate-600">{row.nis}</td>
                  <td className="py-2 px-4 font-semibold text-slate-900 truncate max-w-[200px]">
                    {row.name}
                  </td>

                  {subjects.map((sub) => {
                    const score = row.subScores[sub.code];
                    const isBelowKkm = score !== null && score < (sub.passingGrade || 75);
                    return (
                      <td
                        key={sub.code}
                        className={`py-2 px-2 text-center font-mono tabular-nums ${
                          score === null
                            ? 'text-slate-300'
                            : isBelowKkm
                            ? 'text-rose-600 font-bold bg-rose-50/40'
                            : 'text-slate-800'
                        }`}
                      >
                        {score ?? '-'}
                      </td>
                    );
                  })}

                  <td className="py-2 px-3 text-center font-mono font-bold text-slate-900 bg-blue-50/20 tabular-nums">
                    {row.countedSubs > 0 ? row.totalScore : '-'}
                  </td>
                  <td className="py-2 px-3 text-center font-mono font-bold text-blue-700 bg-blue-50/30 tabular-nums">
                    {row.average ?? '-'}
                  </td>
                  <td className="py-2 px-3 text-center font-mono font-bold text-amber-800 bg-amber-50/20 tabular-nums">
                    {row.rank !== null ? `#${row.rank}` : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Official Print Report Modal with Kop Surat */}
      <PrintReportModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        title={`LEGER NILAI HASIL BELAJAR PESERTA DIDIK KELAS ${selectedClass}`}
        subtitle={`Rombongan Belajar: ${currentClassRoom?.name || selectedClass} · Wali Kelas: ${currentClassRoom?.homeroomTeacherName || '-'}`}
        signeeLeftTitle={`Wali Kelas ${selectedClass}`}
        signeeLeftName={currentClassRoom?.homeroomTeacherName || 'Wali Kelas'}
        signeeLeftNip={homeroomTeacher?.nip || '-'}
      >
        <div className="space-y-4">
          <table className="w-full text-left border-collapse border border-slate-400 text-[10px]">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-400 font-bold text-center">
                <th className="border border-slate-400 py-1 px-1 w-8">No</th>
                <th className="border border-slate-400 py-1 px-2 w-16">NIS</th>
                <th className="border border-slate-400 py-1 px-2 text-left">Nama Siswa</th>
                {subjects.map((sub) => (
                  <th key={sub.code} className="border border-slate-400 py-1 px-1 w-8">
                    {sub.code}
                  </th>
                ))}
                <th className="border border-slate-400 py-1 px-1 w-12">Total</th>
                <th className="border border-slate-400 py-1 px-1 w-12">Rata2</th>
                <th className="border border-slate-400 py-1 px-1 w-10">Rank</th>
              </tr>
            </thead>
            <tbody>
              {rankedData.map((row) => (
                <tr key={row.id} className="border-b border-slate-300">
                  <td className="border border-slate-300 py-1 px-1 text-center font-mono">{row.no}</td>
                  <td className="border border-slate-300 py-1 px-2 font-mono">{row.nis}</td>
                  <td className="border border-slate-300 py-1 px-2 font-semibold truncate max-w-[150px]">{row.name}</td>
                  {subjects.map((sub) => (
                    <td key={sub.code} className="border border-slate-300 py-1 px-1 text-center font-mono">
                      {row.subScores[sub.code] ?? '-'}
                    </td>
                  ))}
                  <td className="border border-slate-300 py-1 px-1 text-center font-mono font-bold">
                    {row.countedSubs > 0 ? row.totalScore : '-'}
                  </td>
                  <td className="border border-slate-300 py-1 px-1 text-center font-mono font-bold">
                    {row.average ?? '-'}
                  </td>
                  <td className="border border-slate-300 py-1 px-1 text-center font-mono font-bold">
                    {row.rank !== null ? `#${row.rank}` : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </PrintReportModal>
    </div>
  );
};
