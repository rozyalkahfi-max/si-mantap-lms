import React, { useState, useMemo } from 'react';
import {
  Calendar,
  Download,
  Printer,
  Info,
  BookOpen,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { AttendanceStatus } from '../../types';
import { exportOfficialStyledExcel } from '../../utils/officialExcelExport';
import { PrintReportModal } from '../common/PrintReportModal';
import { resolveTeacherProfile } from '../../utils/teacherScheduleHelper';

export const WaliAttendanceView: React.FC = () => {
  const { students, teachers, classes, attendanceSessions, settings } = useSchool();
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

  // Date selection
  const today = new Date().toISOString().split('T')[0];
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  // Filter attendance sessions submitted by subject teachers for this class on selected date
  const classSessionsToday = useMemo(() => {
    if (!myClassId) return [];
    return attendanceSessions.filter((s) => s.classId === myClassId && s.date === selectedDate);
  }, [attendanceSessions, myClassId, selectedDate]);

  // All attendance sessions for this class (all dates)
  const allClassSessions = useMemo(() => {
    if (!myClassId) return [];
    return attendanceSessions.filter((s) => s.classId === myClassId);
  }, [attendanceSessions, myClassId]);

  // Aggregate real student attendance status for the selected date & cumulative semester
  const studentDailyStatus = useMemo(() => {
    const statusMap: Record<
      string,
      {
        status: AttendanceStatus | null;
        notes: string[];
        subjectDetails: { subject: string; teacher: string; status: AttendanceStatus; note?: string }[];
        cumulative: { hadir: number; sakit: number; izin: number; alpa: number };
      }
    > = {};

    classStudents.forEach((st) => {
      const notesList: string[] = [];
      const subDetails: { subject: string; teacher: string; status: AttendanceStatus; note?: string }[] = [];
      let finalStatus: AttendanceStatus | null = null;

      classSessionsToday.forEach((ses) => {
        const stStatus = ses.records[st.id];
        if (!stStatus) return;
        const stNote = ses.studentNotes?.[st.id];
        if (stNote) {
          notesList.push(`${ses.subjectName}: "${stNote}"`);
        }
        subDetails.push({
          subject: ses.subjectName,
          teacher: ses.teacherName,
          status: stStatus,
          note: stNote,
        });

        if (stStatus === 'Alpa') {
          finalStatus = 'Alpa';
        } else if (stStatus === 'Sakit' && finalStatus !== 'Alpa') {
          finalStatus = 'Sakit';
        } else if (stStatus === 'Izin' && finalStatus !== 'Alpa' && finalStatus !== 'Sakit') {
          finalStatus = 'Izin';
        } else if (finalStatus === null) {
          finalStatus = 'Hadir';
        }
      });

      let cHadir = 0;
      let cSakit = 0;
      let cIzin = 0;
      let cAlpa = 0;

      allClassSessions.forEach((ses) => {
        const s = ses.records[st.id];
        if (s === 'Hadir') cHadir++;
        else if (s === 'Sakit') cSakit++;
        else if (s === 'Izin') cIzin++;
        else if (s === 'Alpa') cAlpa++;
      });

      statusMap[st.id] = {
        status: finalStatus,
        notes: notesList,
        subjectDetails: subDetails,
        cumulative: { hadir: cHadir, sakit: cSakit, izin: cIzin, alpa: cAlpa },
      };
    });

    return statusMap;
  }, [classStudents, classSessionsToday, allClassSessions]);

  // Aggregate metrics (only counted when sessions exist for selectedDate)
  const totalStudentsCount = classStudents.length;
  let countH = 0;
  let countS = 0;
  let countI = 0;
  let countA = 0;
  let recordedToday = 0;

  Object.values(studentDailyStatus).forEach((item) => {
    if (!item.status) return;
    recordedToday++;
    if (item.status === 'Hadir') countH++;
    else if (item.status === 'Sakit') countS++;
    else if (item.status === 'Izin') countI++;
    else if (item.status === 'Alpa') countA++;
  });

  const dailyAttendanceRate =
    recordedToday > 0 ? Math.round((countH / recordedToday) * 100) : null;

  const handleExportExcel = async () => {
    const rows = classStudents.map((st, idx) => {
      const data = studentDailyStatus[st.id];
      return {
        no: idx + 1,
        nis: st.nis,
        nisn: st.nisn,
        nama: st.name,
        gender: st.gender,
        kelas: st.classId,
        tanggal: selectedDate,
        status: data?.status || 'Belum Ada Sesi',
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
      documentTitle: `REKAPITULASI PRESENSI HARIAN & AKUMULASI SEMESTER — KELAS ${myClassId}`,
      metaRows: [
        { label: 'Rombongan Belajar', value: `Kelas ${myClassId}` },
        { label: 'Tanggal Rekap', value: selectedDate },
        { label: 'Wali Kelas', value: myClassRoom?.homeroomTeacherName || currentUser?.name || '-' },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
      ],
      summaryText: `Ringkasan Harian (${selectedDate}): ${countH} Hadir · ${countS} Sakit · ${countI} Izin · ${countA} Alpa · Tingkat Kehadiran: ${dailyAttendanceRate !== null ? `${dailyAttendanceRate}%` : '-'}`,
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
        { header: 'Status Hari Ini', key: 'status', width: 16, align: 'center', bold: true },
        { header: 'Catatan Guru Mapel', key: 'catatan', width: 28, align: 'left' },
        { header: 'Hadir (Sem)', key: 'hadir', width: 11, align: 'center' },
        { header: 'Sakit (Sem)', key: 'sakit', width: 11, align: 'center' },
        { header: 'Izin (Sem)', key: 'izin', width: 10, align: 'center' },
        { header: 'Alpa (Sem)', key: 'alpa', width: 10, align: 'center' },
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
      <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-blue-950 rounded-2xl p-5 sm:p-6 text-white shadow-lg border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-indigo-400 uppercase tracking-widest">
              Laporan Wali Kelas
            </span>
            <span className="text-[10px] bg-indigo-500/20 text-indigo-200 px-2 py-0.5 rounded font-mono font-bold">
              Rombel: {myClassId}
            </span>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-white mt-1">
            Rekap Kehadiran Siswa Kelas {myClassId}
          </h2>
          <p className="text-xs text-slate-300 mt-1 max-w-xl leading-relaxed">
            Rekapitulasi otomatis presensi harian seluruh peserta didik berdasarkan data kiriman guru mata pelajaran setiap sesi KBM berjalan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeRole === 'admin_operator' ? (
            <>
              <button
                onClick={handleExportExcel}
                className="flex items-center gap-1.5 px-3 py-2 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer border border-white/20"
              >
                <Download className="w-3.5 h-3.5 text-slate-200" />
                <span>Ekspor Excel</span>
              </button>
              <button
                onClick={() => setIsPrintModalOpen(true)}
                className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Download Rekap PDF</span>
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

      {/* Date Filter & Subject Submissions Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Calendar className="w-4 h-4 text-indigo-600 shrink-0" />
            <div>
              <label className="block text-[11px] font-semibold text-slate-500">
                Pilih Tanggal Rekap Kehadiran
              </label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="mt-0.5 px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-600 font-mono font-medium text-slate-900 bg-slate-50"
              />
            </div>
          </div>

          <div className="text-xs text-slate-600">
            <span className="font-semibold block text-slate-800">
              Sesi Pembelajaran Diterima Tanggal Ini: {classSessionsToday.length} Sesi
            </span>
            <div className="flex flex-wrap gap-1.5 mt-1">
              {classSessionsToday.length === 0 ? (
                <span className="text-slate-400 text-[11px] italic">
                  Belum ada sesi KBM yang disubmit guru mapel untuk tanggal ini.
                </span>
              ) : (
                classSessionsToday.map((ses) => (
                  <span
                    key={ses.id}
                    className="inline-flex items-center gap-1 text-[10px] font-mono font-medium px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200"
                  >
                    <BookOpen className="w-3 h-3 text-blue-500" />
                    <span>{ses.subjectName} (Jam {ses.period} - {ses.teacherName.split(' ')[0]})</span>
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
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
            {countH} <span className="text-xs font-normal text-emerald-600">siswa</span>
          </p>
        </div>
        <div className="bg-blue-50 border border-blue-200 p-3 rounded-xl shadow-xs">
          <span className="text-[10px] font-semibold uppercase text-blue-700">Sakit (S)</span>
          <p className="text-2xl font-bold font-mono text-blue-800 mt-0.5 tabular-nums">
            {countS} <span className="text-xs font-normal text-blue-600">siswa</span>
          </p>
        </div>
        <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl shadow-xs">
          <span className="text-[10px] font-semibold uppercase text-amber-700">Izin (I)</span>
          <p className="text-2xl font-bold font-mono text-amber-800 mt-0.5 tabular-nums">
            {countI} <span className="text-xs font-normal text-amber-600">siswa</span>
          </p>
        </div>
        <div className="bg-rose-50 border border-rose-200 p-3 rounded-xl shadow-xs">
          <span className="text-[10px] font-semibold uppercase text-rose-700">Alpa (A)</span>
          <p className="text-2xl font-bold font-mono text-rose-800 mt-0.5 tabular-nums">
            {countA} <span className="text-xs font-normal text-rose-600">siswa</span>
          </p>
        </div>
      </div>

      {/* Attendance List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Daftar Presensi Harian Siswa Kelas {myClassId} ({classStudents.length} Siswa)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Data kiriman guru pengampu mata pelajaran untuk tanggal {selectedDate}
            </p>
          </div>
          <span className="text-xs text-indigo-700 font-semibold bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-md">
            Wali Kelas: {currentUser?.name}
          </span>
        </div>

        {/* Mobile Vertical Cards (Zero horizontal scroll) */}
        <div className="block md:hidden divide-y divide-slate-100">
          {classStudents.map((st, idx) => {
            const data = studentDailyStatus[st.id];
            const status = data?.status;
            let badge = 'bg-slate-100 text-slate-600 border-slate-200';
            if (status === 'Hadir') badge = 'bg-emerald-50 text-emerald-800 border-emerald-200';
            else if (status === 'Sakit') badge = 'bg-blue-50 text-blue-800 border-blue-200';
            else if (status === 'Izin') badge = 'bg-amber-50 text-amber-800 border-amber-200';
            else if (status === 'Alpa') badge = 'bg-rose-50 text-rose-800 border-rose-200 font-bold';

            return (
              <div key={st.id} className="p-3.5 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 block">
                      {idx + 1}. {st.name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      NIS: {st.nis} · {st.gender}
                    </span>
                  </div>
                  <span className={`shrink-0 px-2.5 py-0.5 rounded border text-[11px] font-semibold ${badge}`}>
                    {status || 'Belum Ada Sesi'}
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

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                <th className="py-2.5 px-3 text-center w-10">No</th>
                <th className="py-2.5 px-3 w-20">NIS</th>
                <th className="py-2.5 px-4">Nama Lengkap Siswa</th>
                <th className="py-2.5 px-2 text-center w-12">L/P</th>
                <th className="py-2.5 px-4 text-center">Status Tanggal Ini</th>
                <th className="py-2.5 px-4">Catatan Khusus dari Guru Mapel</th>
                <th className="py-2.5 px-4 text-center">Akumulasi Semester</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {classStudents.map((st, idx) => {
                const data = studentDailyStatus[st.id];
                const status = data?.status;

                let badge = 'bg-slate-100 text-slate-600 border-slate-200';
                if (status === 'Hadir') badge = 'bg-emerald-50 text-emerald-800 border-emerald-200';
                else if (status === 'Sakit') badge = 'bg-blue-50 text-blue-800 border-blue-200';
                else if (status === 'Izin') badge = 'bg-amber-50 text-amber-800 border-amber-200';
                else if (status === 'Alpa') badge = 'bg-rose-50 text-rose-800 border-rose-200 font-bold';

                return (
                  <tr key={st.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 text-center font-mono text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-medium text-slate-600">
                      {st.nis}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">
                      {st.name}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono text-slate-500">
                      {st.gender}
                    </td>
                    <td className="py-2.5 px-4 text-center">
                      <span className={`inline-block px-2.5 py-0.5 rounded border text-[11px] font-semibold ${badge}`}>
                        {status || 'Belum Ada Sesi'}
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
                        <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 rounded font-semibold" title="Total Hadir">
                          H:{data?.cumulative.hadir || 0}
                        </span>
                        <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 rounded" title="Total Sakit">
                          S:{data?.cumulative.sakit || 0}
                        </span>
                        <span className="px-1.5 py-0.5 bg-amber-50 text-amber-700 rounded" title="Total Izin">
                          I:{data?.cumulative.izin || 0}
                        </span>
                        <span className="px-1.5 py-0.5 bg-rose-50 text-rose-700 rounded font-bold" title="Total Alpa">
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

      {/* Official Print Report Modal for PDF Download */}
      <PrintReportModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        title={`REKAPITULASI KEHADIRAN SISWA KELAS ${myClassId}`}
        subtitle={`Tanggal: ${selectedDate} · Rombel: ${myClassRoom?.name || myClassId} · Wali Kelas: ${currentUser?.name}`}
        signeeLeftTitle={`Wali Kelas ${myClassId}`}
        signeeLeftName={currentUser?.name}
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
              <strong className="text-emerald-700 font-mono text-sm">{countH}</strong>
            </div>
            <div>
              <span className="text-slate-500 block">Sakit / Izin</span>
              <strong className="text-blue-700 font-mono text-sm">{countS + countI}</strong>
            </div>
            <div>
              <span className="text-slate-500 block">Alpa</span>
              <strong className="text-rose-700 font-mono text-sm">{countA}</strong>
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
                <th className="border border-slate-400 py-1 px-3 text-left">Catatan Guru Mapel</th>
                <th className="border border-slate-400 py-1 px-2 w-28">Rekap Semester</th>
              </tr>
            </thead>
            <tbody>
              {classStudents.map((st, idx) => {
                const data = studentDailyStatus[st.id];
                return (
                  <tr key={st.id} className="border-b border-slate-300">
                    <td className="border border-slate-300 py-1 px-2 text-center font-mono">{idx + 1}</td>
                    <td className="border border-slate-300 py-1 px-2 font-mono">{st.nis}</td>
                    <td className="border border-slate-300 py-1 px-3 font-semibold">{st.name}</td>
                    <td className="border border-slate-300 py-1 px-2 text-center font-mono">{st.gender}</td>
                    <td className="border border-slate-300 py-1 px-3 text-center font-bold">
                      {data?.status || 'Belum Ada Sesi'}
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
