import React, { useState, useMemo, useEffect } from 'react';
import {
  Printer,
  Download,
  Users,
  Award,
  AlertTriangle,
  HeartHandshake,
  FileText,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { exportOfficialStyledExcel } from '../../utils/officialExcelExport';
import { PrintReportModal } from '../common/PrintReportModal';
import { computeDeduplicatedStudentAttendance } from '../../utils/attendancePolicyHelper';

export const ReportsView: React.FC = () => {
  const {
    students,
    teachers,
    classes,
    attendanceSessions,
    grades,
    violations,
    counselingRecords,
    settings,
    getStudentPoints,
    getBKAssignedClasses,
  } = useSchool();
  const { currentUser, activeRole } = useAuth();
  const isGuruBk = activeRole === 'guru_bk';

  // For Guru BK: only show violations and counseling reports
  const reportTypes = useMemo(
    () =>
      isGuruBk
        ? [
            {
              id: 'violations',
              title: 'Rekapitulasi Pelanggaran Tata Tertib',
              icon: AlertTriangle,
              desc: 'Akumulasi poin kedisiplinan dan kategori pelanggaran peserta didik',
            },
            {
              id: 'counseling',
              title: 'Laporan Bimbingan Konseling (BK)',
              icon: HeartHandshake,
              desc: 'Rekam jejak penanganan kasus pembinaan siswa >30 poin',
            },
          ]
        : [
            {
              id: 'attendance',
              title: 'Rekapitulasi Kehadiran Siswa',
              icon: Users,
              desc: 'Daftar presensi, sakit, izin, dan alpa per kelas',
            },
            {
              id: 'leger',
              title: 'Leger Nilai Hasil Belajar',
              icon: Award,
              desc: 'Rekapitulasi seluruh nilai mata pelajaran dan rata-rata',
            },
            {
              id: 'violations',
              title: 'Rekapitulasi Pelanggaran Tata Tertib',
              icon: AlertTriangle,
              desc: 'Akumulasi poin kedisiplinan dan kategori pelanggaran',
            },
            {
              id: 'counseling',
              title: 'Laporan Bimbingan Konseling (BK)',
              icon: HeartHandshake,
              desc: 'Rekam jejak penanganan kasus pembinaan siswa',
            },
          ],
    [isGuruBk]
  );

  const bkAssignedClasses = useMemo(() => {
    if (!isGuruBk || !currentUser) return [];
    return getBKAssignedClasses(currentUser.teacherCode || currentUser.username || currentUser.id);
  }, [isGuruBk, currentUser, getBKAssignedClasses]);

  const availableClasses = useMemo(() => {
    if (isGuruBk && bkAssignedClasses.length > 0) {
      return classes.filter((c) => bkAssignedClasses.includes(c.classId));
    }
    return classes;
  }, [classes, isGuruBk, bkAssignedClasses]);

  const [selectedReportType, setSelectedReportType] = useState<string>(() =>
    isGuruBk ? 'violations' : 'attendance'
  );
  const [selectedClass, setSelectedClass] = useState<string>(() => availableClasses[0]?.classId || '');
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  // Sync selectedReportType when switching roles (e.g. Admin -> Guru BK)
  useEffect(() => {
    if (!reportTypes.some((r) => r.id === selectedReportType)) {
      setSelectedReportType(reportTypes[0]?.id || 'violations');
    }
  }, [reportTypes, selectedReportType]);

  // Sync selectedClass when classes list changes
  useEffect(() => {
    if (availableClasses.length > 0 && !availableClasses.some((c) => c.classId === selectedClass)) {
      setSelectedClass(availableClasses[0].classId);
    }
  }, [availableClasses, selectedClass]);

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

  const classStudents = useMemo(
    () => (selectedClass ? students.filter((s) => s.classId === selectedClass) : []),
    [students, selectedClass]
  );

  // Real computed rows per student for the selected report type
  const reportRows = useMemo(() => {
    const classSessions = attendanceSessions.filter((s) => s.classId === selectedClass);
    return classStudents.map((st, idx) => {
      // Attendance (deduplicated per day/slot across Walas + Jam Ke-1 Alpa)
      const agg = computeDeduplicatedStudentAttendance(st.id, classSessions);
      const h = agg.hadir;
      const s = agg.sakit;
      const i = agg.izin;
      const a = agg.alpa;
      const totalAtt = agg.totalDays;
      const attPct = totalAtt > 0 ? `${Math.round((h / totalAtt) * 100)}%` : '-';

      // Grades
      const stGrades = grades.filter((g) => g.studentId === st.id);
      const avgGrade =
        stGrades.length > 0
          ? Number((stGrades.reduce((acc, g) => acc + g.finalScore, 0) / stGrades.length).toFixed(1))
          : null;

      // Violations & Counseling
      const stViolations = violations.filter((v) => v.studentId === st.id);
      const totalPts = getStudentPoints(st.id);
      const stCounseling = counselingRecords.filter((c) => c.studentId === st.id);
      const latestCounseling = stCounseling[0];

      let detailText = '';
      let badgeText = 'Terdata';
      let badgeTone: 'emerald' | 'amber' | 'rose' | 'slate' = 'slate';

      if (selectedReportType === 'attendance') {
        detailText =
          totalAtt > 0
            ? `H:${h} · S:${s} · I:${i} · A:${a} (${attPct})`
            : 'Belum ada sesi presensi tercatat';
        badgeText = totalAtt === 0 ? 'Belum Ada Data' : a >= 3 ? 'Perlu Perhatian' : 'Tercatat';
        badgeTone = totalAtt === 0 ? 'slate' : a >= 3 ? 'rose' : 'emerald';
      } else if (selectedReportType === 'leger') {
        detailText =
          avgGrade !== null
            ? `Rata-Rata: ${avgGrade} (${stGrades.length} Mapel)`
            : 'Belum ada nilai masuk';
        badgeText = avgGrade === null ? 'Belum Dinilai' : avgGrade >= 75 ? 'Tuntas KKM' : 'Remedial';
        badgeTone = avgGrade === null ? 'slate' : avgGrade >= 75 ? 'emerald' : 'rose';
      } else if (selectedReportType === 'violations') {
        detailText =
          stViolations.length > 0
            ? `${stViolations.length} Pelanggaran · Akumulasi ${totalPts} Poin`
            : '0 Poin (Tertib)';
        badgeText = totalPts > 30 ? 'Prioritas BK' : totalPts >= 15 ? 'Pembinaan' : 'Tertib';
        badgeTone = totalPts > 30 ? 'rose' : totalPts >= 15 ? 'amber' : 'emerald';
      } else {
        detailText = latestCounseling
          ? `${stCounseling.length} Sesi BK · Terakhir: ${latestCounseling.status} (${latestCounseling.date})`
          : totalPts > 30
          ? `Menunggu Penanganan BK (${totalPts} Poin)`
          : 'Tidak ada catatan konseling';
        badgeText = latestCounseling
          ? latestCounseling.status
          : totalPts > 30
          ? 'Perlu Sesi BK'
          : 'Normal';
        badgeTone =
          latestCounseling?.status === 'Selesai'
            ? 'emerald'
            : latestCounseling || totalPts > 30
            ? 'amber'
            : 'slate';
      }

      return {
        no: idx + 1,
        student: st,
        hadir: h,
        sakit: s,
        izin: i,
        alpa: a,
        attPct,
        avgGrade,
        subjectCount: stGrades.length,
        totalPts,
        violationCount: stViolations.length,
        counselingCount: stCounseling.length,
        detailText,
        badgeText,
        badgeTone,
      };
    });
  }, [
    classStudents,
    attendanceSessions,
    selectedClass,
    grades,
    violations,
    counselingRecords,
    selectedReportType,
    getStudentPoints,
  ]);

  const handleExportExcel = async () => {
    const walasName = currentClassRoom?.homeroomTeacherName || homeroomTeacher?.name || 'Wali Kelas';
    const walasNip = homeroomTeacher?.nip || '-';
    const todayIso = new Date().toISOString().slice(0, 10);

    if (selectedReportType === 'attendance') {
      const data = reportRows.map((r) => ({
        no: r.no,
        nis: r.student.nis,
        nisn: r.student.nisn,
        nama: r.student.name,
        kelas: r.student.classId,
        hadir: r.hadir,
        sakit: r.sakit,
        izin: r.izin,
        alpa: r.alpa,
        pct: r.attPct,
      }));
      await exportOfficialStyledExcel({
        settings,
        sheetName: `Presensi ${selectedClass}`,
        filename: `Laporan_Kehadiran_Kelas_${selectedClass}_${todayIso}.xlsx`,
        documentTitle: `REKAPITULASI KEHADIRAN PESERTA DIDIK — KELAS ${selectedClass}`,
        metaRows: [
          { label: 'Rombongan Belajar', value: `Kelas ${selectedClass}` },
          { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
          { label: 'Wali Kelas', value: walasName },
          { label: 'Jumlah Peserta Didik', value: `${data.length} Siswa` },
        ],
        theme: 'blue',
        orientation: 'portrait',
        columns: [
          { header: 'No', key: 'no', width: 5, align: 'center' },
          { header: 'NIS', key: 'nis', width: 12, align: 'center' },
          { header: 'NISN', key: 'nisn', width: 14, align: 'center' },
          { header: 'Nama Peserta Didik', key: 'nama', width: 28, align: 'left', bold: true },
          { header: 'Kelas', key: 'kelas', width: 8, align: 'center' },
          { header: 'Hadir', key: 'hadir', width: 8, align: 'center' },
          { header: 'Sakit', key: 'sakit', width: 8, align: 'center' },
          { header: 'Izin', key: 'izin', width: 8, align: 'center' },
          { header: 'Alpa', key: 'alpa', width: 8, align: 'center' },
          { header: 'Kehadiran (%)', key: 'pct', width: 13, align: 'center', bold: true },
        ],
        rows: data,
        signature: {
          rightTitle: `Wali Kelas ${selectedClass}`,
          rightName: walasName,
          rightNip: walasNip,
        },
      });
    } else if (selectedReportType === 'violations') {
      const classVio = violations.filter((v) => v.classId === selectedClass);
      const data = classVio.map((v, idx) => ({
        no: idx + 1,
        tanggal: v.date,
        nama: v.studentName,
        kelas: v.classId,
        kategori: v.category,
        jenis: v.violationType || v.violationName || '-',
        poin: v.points,
        pelapor: v.reporterName,
        status: v.status || 'Tercatat',
      }));
      await exportOfficialStyledExcel({
        settings,
        sheetName: `Pelanggaran ${selectedClass}`,
        filename: `Laporan_Pelanggaran_${selectedClass}_${todayIso}.xlsx`,
        documentTitle: `REKAPITULASI PELANGGARAN TATA TERTIB — KELAS ${selectedClass}`,
        metaRows: [
          { label: 'Rombongan Belajar', value: `Kelas ${selectedClass}` },
          { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
          { label: 'Wali Kelas', value: walasName },
          { label: 'Total Kasus', value: `${data.length} Pelanggaran` },
        ],
        theme: 'rose',
        orientation: 'landscape',
        columns: [
          { header: 'No', key: 'no', width: 5, align: 'center' },
          { header: 'Tanggal', key: 'tanggal', width: 12, align: 'center' },
          { header: 'Nama Siswa', key: 'nama', width: 25, align: 'left', bold: true },
          { header: 'Kelas', key: 'kelas', width: 8, align: 'center' },
          { header: 'Kategori', key: 'kategori', width: 12, align: 'center' },
          { header: 'Jenis Pelanggaran', key: 'jenis', width: 32, align: 'left' },
          { header: 'Poin', key: 'poin', width: 8, align: 'center', bold: true },
          { header: 'Pelapor', key: 'pelapor', width: 22, align: 'left' },
          { header: 'Status', key: 'status', width: 14, align: 'center' },
        ],
        rows: data,
        signature: {
          rightTitle: isGuruBk ? 'Guru Bimbingan Konseling (BK)' : `Wali Kelas ${selectedClass}`,
          rightName: isGuruBk ? currentUser?.name || 'Guru BK' : walasName,
          rightNip: isGuruBk ? '-' : walasNip,
        },
      });
    } else if (selectedReportType === 'counseling') {
      const classCounseling = counselingRecords.filter((c) => c.classId === selectedClass);
      const data = classCounseling.map((c, idx) => ({
        no: idx + 1,
        tanggal: c.date,
        nama: c.studentName,
        kelas: c.classId,
        guruBk: c.counselorName,
        masalah: c.identifiedProblem || '-',
        metode: c.counselingMethod || '-',
        tindakLanjut: c.followUp || c.actionPlan || '-',
        status: c.status,
      }));
      await exportOfficialStyledExcel({
        settings,
        sheetName: `Laporan BK ${selectedClass}`,
        filename: `Laporan_Pembinaan_BK_${selectedClass}_${todayIso}.xlsx`,
        documentTitle: `LAPORAN BIMBINGAN & KONSELING (BK) — KELAS ${selectedClass}`,
        metaRows: [
          { label: 'Rombongan Belajar', value: `Kelas ${selectedClass}` },
          { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
          { label: 'Penanggung Jawab', value: isGuruBk ? currentUser?.name || 'Guru BK' : walasName },
          { label: 'Total Layanan', value: `${data.length} Sesi Konseling` },
        ],
        theme: 'rose',
        orientation: 'landscape',
        columns: [
          { header: 'No', key: 'no', width: 5, align: 'center' },
          { header: 'Tanggal', key: 'tanggal', width: 12, align: 'center' },
          { header: 'Nama Siswa', key: 'nama', width: 24, align: 'left', bold: true },
          { header: 'Kelas', key: 'kelas', width: 8, align: 'center' },
          { header: 'Guru BK', key: 'guruBk', width: 22, align: 'left' },
          { header: 'Topik / Permasalahan', key: 'masalah', width: 28, align: 'left' },
          { header: 'Tindakan / Metode', key: 'metode', width: 22, align: 'left' },
          { header: 'Tindak Lanjut', key: 'tindakLanjut', width: 26, align: 'left' },
          { header: 'Status', key: 'status', width: 14, align: 'center', bold: true },
        ],
        rows: data,
        signature: {
          rightTitle: 'Guru Bimbingan Konseling (BK)',
          rightName: classCounseling[0]?.counselorName || currentUser?.name || 'Guru BK',
          rightNip: '-',
        },
      });
    } else {
      const ranked = [...reportRows].sort((a, b) => (b.avgGrade ?? -1) - (a.avgGrade ?? -1));
      const leger = ranked.map((r, idx) => ({
        peringkat: r.avgGrade !== null ? idx + 1 : '-',
        nis: r.student.nis,
        nama: r.student.name,
        kelas: r.student.classId,
        mapelTernilai: r.subjectCount,
        rataRata: r.avgGrade ?? '-',
        status: r.badgeText,
      }));
      await exportOfficialStyledExcel({
        settings,
        sheetName: `Leger ${selectedClass}`,
        filename: `Leger_Nilai_${selectedClass}_${todayIso}.xlsx`,
        documentTitle: `LEGER RINGKASAN NILAI HASIL BELAJAR — KELAS ${selectedClass}`,
        metaRows: [
          { label: 'Rombongan Belajar', value: `Kelas ${selectedClass}` },
          { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
          { label: 'Wali Kelas', value: walasName },
          { label: 'Jumlah Peserta Didik', value: `${leger.length} Siswa` },
        ],
        theme: 'navy',
        orientation: 'portrait',
        columns: [
          { header: 'Peringkat', key: 'peringkat', width: 11, align: 'center', bold: true },
          { header: 'NIS', key: 'nis', width: 13, align: 'center' },
          { header: 'Nama Peserta Didik', key: 'nama', width: 28, align: 'left', bold: true },
          { header: 'Kelas', key: 'kelas', width: 9, align: 'center' },
          { header: 'Mapel Ternilai', key: 'mapelTernilai', width: 14, align: 'center' },
          { header: 'Rata-Rata Nilai', key: 'rataRata', width: 15, align: 'center', bold: true },
          { header: 'Status', key: 'status', width: 16, align: 'center', bold: true },
        ],
        rows: leger,
        signature: {
          rightTitle: `Wali Kelas ${selectedClass}`,
          rightName: walasName,
          rightNip: walasNip,
        },
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            {isGuruBk ? 'Laporan Konseling BK & Kedisiplinan' : 'Pusat Laporan & Ekspor Dokumen Resmi'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isGuruBk
              ? 'Rekapitulasi pelanggaran tata tertib peserta didik dan rekam jejak penanganan kasus bimbingan konseling'
              : 'Penyusunan berkas evaluasi sekolah, leger nilai, presensi, dan rekam jejak bimbingan konseling'}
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
                <span>Ekspor Excel (.xlsx)</span>
              </button>
              <button
                onClick={() => setIsPrintModalOpen(true)}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak Format PDF</span>
              </button>
            </>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-semibold">
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>Terintegrasi ke Admin · Cetak PDF Khusus Menu Admin</span>
            </div>
          )}
        </div>
      </div>

      {/* Report Types Grid */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${isGuruBk ? 'lg:grid-cols-2' : 'lg:grid-cols-4'} gap-3`}>
        {reportTypes.map((rep) => {
          const Icon = rep.icon;
          const isSelected = selectedReportType === rep.id;
          return (
            <div
              key={rep.id}
              onClick={() => setSelectedReportType(rep.id)}
              className={`p-4 rounded-xl border transition-all cursor-pointer ${
                isSelected
                  ? 'bg-blue-50/70 border-blue-600 shadow-xs'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center mb-2 ${
                  isSelected ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <h3 className="text-xs font-bold text-slate-900">{rep.title}</h3>
              <p className="text-[11px] text-slate-500 mt-1">{rep.desc}</p>
            </div>
          );
        })}
      </div>

      {/* Filter Ribbon */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-600">Pilih Rombel / Kelas:</span>
          <select
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded px-3 py-1.5 font-bold text-blue-700"
          >
            {availableClasses.map((c) => (
              <option key={c.classId} value={c.classId}>
                {c.classId} ({c.studentCount} Siswa)
              </option>
            ))}
          </select>
        </div>

        <div className="text-slate-500 font-mono">
          Periode: <strong className="text-slate-900">{settings.activeSemester} {settings.activeAcademicYear}</strong>
        </div>
      </div>

      {/* Report Preview Container */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 p-4 border-b border-slate-100">
          <span className="text-xs font-bold text-slate-800">
            Pratinjau Data Laporan ({selectedClass || '-'})
          </span>
          <span className="text-[11px] text-slate-500 font-mono">
            {classStudents.length} Peserta Didik Terdata
          </span>
        </div>

        {/* Mobile Vertical Cards (Zero horizontal scroll) */}
        <div className="block md:hidden divide-y divide-slate-100">
          {reportRows.map((row) => {
            const badgeCls =
              row.badgeTone === 'emerald'
                ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                : row.badgeTone === 'amber'
                ? 'text-amber-700 bg-amber-50 border-amber-200'
                : row.badgeTone === 'rose'
                ? 'text-rose-700 bg-rose-50 border-rose-200'
                : 'text-slate-600 bg-slate-100 border-slate-200';
            return (
              <div key={row.student.id} className="p-3.5 space-y-1.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 block">
                      {row.no}. {row.student.name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      NIS: {row.student.nis} · Kelas {row.student.classId}
                    </span>
                  </div>
                  <span className={`shrink-0 px-2 py-0.5 rounded border text-[10px] font-semibold ${badgeCls}`}>
                    {row.badgeText}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600">{row.detailText}</p>
              </div>
            );
          })}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                <th className="py-2.5 px-3 w-10 text-center">No</th>
                <th className="py-2.5 px-3 w-20">NIS</th>
                <th className="py-2.5 px-4">Nama Siswa</th>
                <th className="py-2.5 px-3 text-center">Kelas</th>
                <th className="py-2.5 px-4">Ringkasan Data Aktual</th>
                <th className="py-2.5 px-4 text-right">Status Evaluasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportRows.map((row) => {
                const badgeCls =
                  row.badgeTone === 'emerald'
                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                    : row.badgeTone === 'amber'
                    ? 'text-amber-700 bg-amber-50 border-amber-200'
                    : row.badgeTone === 'rose'
                    ? 'text-rose-700 bg-rose-50 border-rose-200'
                    : 'text-slate-600 bg-slate-100 border-slate-200';
                return (
                  <tr key={row.student.id} className="hover:bg-slate-50">
                    <td className="py-2 px-3 text-center font-mono text-slate-400">{row.no}</td>
                    <td className="py-2 px-3 font-mono font-medium text-slate-600">{row.student.nis}</td>
                    <td className="py-2 px-4 font-semibold text-slate-900">{row.student.name}</td>
                    <td className="py-2 px-3 text-center font-bold text-blue-700">{row.student.classId}</td>
                    <td className="py-2 px-4 text-slate-600 text-[11px]">{row.detailText}</td>
                    <td className="py-2 px-4 text-right">
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${badgeCls}`}>
                        {row.badgeText}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Official Print Modal with Kop Surat */}
      <PrintReportModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        title={`LAPORAN RESMI ${(reportTypes.find((r) => r.id === selectedReportType)?.title || 'SEKOLAH').toUpperCase()}`}
        subtitle={`Rombongan Belajar: ${currentClassRoom?.name || selectedClass} · Wali Kelas: ${currentClassRoom?.homeroomTeacherName || '-'}`}
        signeeLeftTitle={isGuruBk ? 'Guru Bimbingan Konseling' : `Wali Kelas ${selectedClass}`}
        signeeLeftName={isGuruBk ? currentUser?.name : currentClassRoom?.homeroomTeacherName || '-'}
        signeeLeftNip={
          isGuruBk
            ? teachers.find((t) => t.teacherCode === currentUser?.teacherCode || t.name === currentUser?.name)?.nip || '-'
            : homeroomTeacher?.nip || '-'
        }
      >
        <div className="space-y-4">
          <table className="w-full text-left border-collapse border border-slate-400 text-xs">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-400 font-bold text-center">
                <th className="border border-slate-400 py-1.5 px-2 w-10">No</th>
                <th className="border border-slate-400 py-1.5 px-3 w-24">NIS</th>
                <th className="border border-slate-400 py-1.5 px-4 text-left">Nama Lengkap Siswa</th>
                <th className="border border-slate-400 py-1.5 px-3 w-16">Kelas</th>
                <th className="border border-slate-400 py-1.5 px-4 text-left">Ringkasan Data Aktual</th>
                <th className="border border-slate-400 py-1.5 px-3 w-28">Status</th>
              </tr>
            </thead>
            <tbody>
              {reportRows.map((row) => (
                <tr key={row.student.id} className="border-b border-slate-300">
                  <td className="border border-slate-300 py-1.5 px-2 text-center font-mono">{row.no}</td>
                  <td className="border border-slate-300 py-1.5 px-3 font-mono">{row.student.nis}</td>
                  <td className="border border-slate-300 py-1.5 px-4 font-semibold">{row.student.name}</td>
                  <td className="border border-slate-300 py-1.5 px-3 text-center">{row.student.classId}</td>
                  <td className="border border-slate-300 py-1.5 px-4 text-slate-700">{row.detailText}</td>
                  <td className="border border-slate-300 py-1.5 px-3 text-center font-semibold">{row.badgeText}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </PrintReportModal>
    </div>
  );
};
