import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AttendanceSession,
  AttitudeAssessment,
  ClassRoom,
  CounselingRecord,
  DailyScoreRecord,
  SchoolSettings,
  Student,
  StudentGrade,
  Subject,
  Teacher,
  ViolationRecord,
} from '../types';
import { drawOfficialPdfHeader } from './pdfHeaderHelper';
import { formatIndoDate, getTodayISODate } from './journalExportPdf';

const getAutoTableFinalY = (doc: jsPDF, fallbackY: number): number => {
  const last = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
  return typeof last?.finalY === 'number' ? last.finalY : fallbackY;
};

const addPageFooters = (doc: jsPDF, settings: SchoolSettings) => {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Dokumen Resmi ${settings.appName || 'SI MANTAP LMS'} · ${settings.schoolName || 'SMP NEGERI 1 SUKAMARA'}`,
      14,
      pageHeight - 7
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - 14, pageHeight - 7, {
      align: 'right',
    });
  }
};

const drawSignatureBlock = (
  doc: jsPDF,
  settings: SchoolSettings,
  options: {
    rightTitle: string;
    rightName: string;
    rightNip?: string;
    leftTitle?: string;
    leftName?: string;
    leftNip?: string;
  }
) => {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const finalY = getAutoTableFinalY(doc, 70);
  let signY = finalY + 12;

  if (signY + 34 > pageHeight - 12) {
    doc.addPage();
    signY = 22;
  }

  const leftX = 24;
  const rightX = pageWidth - 82;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(0, 0, 0);
  doc.text('Mengetahui,', leftX, signY);
  doc.text(`Sukamara, ${formatIndoDate(getTodayISODate())}`, rightX, signY);

  doc.setFont('helvetica', 'bold');
  doc.text(options.leftTitle || 'Kepala Sekolah', leftX, signY + 5);
  doc.text(options.rightTitle, rightX, signY + 5);

  const leftSignName = options.leftName || settings.principalName || '........................................';
  const rightSignName = options.rightName || '........................................';

  doc.text(leftSignName, leftX, signY + 24);
  doc.text(rightSignName, rightX, signY + 24);

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(leftX, signY + 25, leftX + Math.max(42, doc.getTextWidth(leftSignName)), signY + 25);
  doc.line(rightX, signY + 25, rightX + Math.max(42, doc.getTextWidth(rightSignName)), signY + 25);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text(`NIP. ${options.leftNip ?? settings.principalNip ?? '-'}`, leftX, signY + 29.5);
  doc.text(`NIP. ${options.rightNip || '-'}`, rightX, signY + 29.5);
};

/**
 * 1. GURU MAPEL: Rekap Nilai Mata Pelajaran (PDF Landscape A4)
 */
export function exportAdminTeacherGradesPdf(params: {
  grades: StudentGrade[];
  dailyScores: DailyScoreRecord[];
  settings: SchoolSettings;
  filterLabel: string;
  teacherName: string;
  teacherNip?: string;
  filename: string;
}) {
  const { grades, settings, filterLabel, teacherName, teacherNip, filename } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  let y = drawOfficialPdfHeader(doc, settings, { marginX: 14, startY: 9 });

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text('REKAPITULASI NILAI MATA PELAJARAN (SERAHAN GURU MAPEL)', pageWidth / 2, y, {
    align: 'center',
  });

  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Cakupan Data: ${filterLabel}`, 14, y);
  doc.text(
    `Tahun Pelajaran: ${settings.activeAcademicYear} (${settings.activeSemester})`,
    pageWidth - 14,
    y,
    { align: 'right' }
  );

  const avgAll =
    grades.length > 0
      ? (grades.reduce((acc, g) => acc + g.finalScore, 0) / grades.length).toFixed(1)
      : '0.0';
  const tuntasCount = grades.filter((g) => g.status === 'Tuntas').length;

  y += 5;
  doc.text(
    `Ringkasan: ${grades.length} Data Nilai · Rata-Rata: ${avgAll} · Tuntas: ${tuntasCount} · Belum Tuntas: ${grades.length - tuntasCount}`,
    14,
    y
  );

  const rows = grades.map((g, idx) => [
    String(idx + 1),
    g.classId,
    g.studentName,
    g.subjectName || g.subjectCode,
    g.teacherCode || '-',
    String(g.scores?.tugas ?? '-'),
    String(g.scores?.kuis ?? '-'),
    String(g.scores?.ph ?? '-'),
    String(g.scores?.pts ?? '-'),
    String(g.scores?.pas ?? '-'),
    String(g.finalScore),
    g.letterGrade,
    g.status,
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14 },
    head: [
      [
        'No',
        'Kelas',
        'Nama Siswa',
        'Mata Pelajaran',
        'Kode Guru',
        'Tugas',
        'Kuis',
        'PH',
        'PTS',
        'PAS',
        'Akhir',
        'Predikat',
        'Status',
      ],
    ],
    body:
      rows.length > 0
        ? rows
        : [['-', '-', 'Belum ada data nilai mata pelajaran yang diserahkan pada filter ini.', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-']],
    theme: 'grid',
    styles: { fontSize: 7.8, cellPadding: 2, textColor: [0, 0, 0] },
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', halign: 'center' },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 14, halign: 'center' },
      2: { cellWidth: 46 },
      3: { cellWidth: 38 },
      4: { cellWidth: 18, halign: 'center' },
      5: { cellWidth: 13, halign: 'center' },
      6: { cellWidth: 13, halign: 'center' },
      7: { cellWidth: 13, halign: 'center' },
      8: { cellWidth: 13, halign: 'center' },
      9: { cellWidth: 13, halign: 'center' },
      10: { cellWidth: 15, halign: 'center', fontStyle: 'bold' },
      11: { cellWidth: 15, halign: 'center', fontStyle: 'bold' },
      12: { cellWidth: 24, halign: 'center' },
    },
  });

  drawSignatureBlock(doc, settings, {
    rightTitle: teacherName === 'Semua Guru Mapel' ? 'Admin Operator / Kurikulum' : 'Guru Mata Pelajaran',
    rightName: teacherName,
    rightNip: teacherNip || '-',
  });

  addPageFooters(doc, settings);
  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

/**
 * 2. WALI KELAS: Leger Nilai Terpadu Per Kelas (PDF Landscape A4)
 */
export function exportAdminClassLegerPdf(params: {
  classRoom: ClassRoom;
  students: Student[];
  subjects: Subject[];
  grades: StudentGrade[];
  settings: SchoolSettings;
  homeroomTeacher?: Teacher | null;
  filename: string;
}) {
  const { classRoom, students, subjects, grades, settings, homeroomTeacher, filename } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  let y = drawOfficialPdfHeader(doc, settings, { marginX: 14, startY: 9 });

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text(`LEGER NILAI HASIL BELAJAR TERPADU — KELAS ${classRoom.classId}`, pageWidth / 2, y, {
    align: 'center',
  });

  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Rombel: ${classRoom.name || classRoom.classId} · Wali Kelas: ${classRoom.homeroomTeacherName || homeroomTeacher?.name || '-'}`,
    14,
    y
  );
  doc.text(
    `Tahun Pelajaran: ${settings.activeAcademicYear} (${settings.activeSemester})`,
    pageWidth - 14,
    y,
    { align: 'right' }
  );

  // Determine active subjects that appear in grades for this class (fallback to first 10 subjects)
  const gradedSubjectCodes = new Set(
    grades.filter((g) => g.classId === classRoom.classId).map((g) => g.subjectCode)
  );
  const displaySubjects =
    gradedSubjectCodes.size > 0
      ? subjects.filter((s) => gradedSubjectCodes.has(s.code))
      : subjects.slice(0, 10);

  const studentRows = students.map((st) => {
    const stGrades = grades.filter((g) => g.studentId === st.id);
    const scoreByCode: Record<string, number> = {};
    stGrades.forEach((g) => {
      scoreByCode[g.subjectCode] = g.finalScore;
    });
    const scoresList = Object.values(scoreByCode);
    const total = scoresList.reduce((acc, v) => acc + v, 0);
    const avg = scoresList.length > 0 ? Number((total / scoresList.length).toFixed(1)) : null;
    return {
      student: st,
      scoreByCode,
      total,
      avg,
      subjectCount: scoresList.length,
    };
  });

  // Sort by average descending for ranking
  const ranked = [...studentRows].sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1));
  const rankMap = new Map<string, number>();
  ranked.forEach((r, idx) => {
    if (r.avg !== null) rankMap.set(r.student.id, idx + 1);
  });

  const headRow = [
    'No',
    'NIS',
    'Nama Siswa',
    ...displaySubjects.map((s) => s.code),
    'Jumlah',
    'Rata2',
    'Rank',
  ];

  const bodyRows = studentRows.map((row, idx) => [
    String(idx + 1),
    row.student.nis,
    row.student.name,
    ...displaySubjects.map((s) =>
      row.scoreByCode[s.code] !== undefined ? String(row.scoreByCode[s.code]) : '-'
    ),
    row.subjectCount > 0 ? String(row.total) : '-',
    row.avg !== null ? String(row.avg) : '-',
    rankMap.has(row.student.id) ? String(rankMap.get(row.student.id)) : '-',
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14 },
    head: [headRow],
    body:
      bodyRows.length > 0
        ? bodyRows
        : [[...Array(headRow.length).fill('-')]],
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 1.8, textColor: [0, 0, 0], halign: 'center' },
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', halign: 'center' },
    columnStyles: {
      0: { cellWidth: 8 },
      1: { cellWidth: 18 },
      2: { cellWidth: 46, halign: 'left' },
    },
  });

  drawSignatureBlock(doc, settings, {
    rightTitle: `Wali Kelas ${classRoom.classId}`,
    rightName: classRoom.homeroomTeacherName || homeroomTeacher?.name || '-',
    rightNip: homeroomTeacher?.nip || '-',
  });

  addPageFooters(doc, settings);
  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

/**
 * 3. WALI KELAS: Rekap Kehadiran Siswa Per Kelas (PDF Portrait A4)
 */
export function exportAdminClassAttendancePdf(params: {
  classRoom: ClassRoom;
  students: Student[];
  sessions: AttendanceSession[];
  settings: SchoolSettings;
  homeroomTeacher?: Teacher | null;
  periodLabel: string;
  filename: string;
}) {
  const { classRoom, students, sessions, settings, homeroomTeacher, periodLabel, filename } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  let y = drawOfficialPdfHeader(doc, settings, { marginX: 14, startY: 10 });

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text(`REKAPITULASI KEHADIRAN SISWA — KELAS ${classRoom.classId}`, pageWidth / 2, y, {
    align: 'center',
  });

  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.text(`Periode: ${periodLabel} · Total Sesi KBM: ${sessions.length} sesi`, 14, y);
  doc.text(
    `TA ${settings.activeAcademicYear} (${settings.activeSemester})`,
    pageWidth - 14,
    y,
    { align: 'right' }
  );

  const rows = students.map((st, idx) => {
    let h = 0;
    let s = 0;
    let i = 0;
    let a = 0;
    sessions.forEach((ses) => {
      const val = ses.records?.[st.id];
      if (val === 'Hadir') h++;
      else if (val === 'Sakit') s++;
      else if (val === 'Izin') i++;
      else if (val === 'Alpa') a++;
    });
    const tot = h + s + i + a;
    const pct = tot > 0 ? `${Math.round((h / tot) * 100)}%` : '-';
    const ket = tot === 0 ? 'Belum Ada Sesi' : a >= 3 ? 'Perlu Pembinaan' : 'Baik';
    return [String(idx + 1), st.nis, st.name, String(h), String(s), String(i), String(a), pct, ket];
  });

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14 },
    head: [['No', 'NIS', 'Nama Lengkap Siswa', 'Hadir', 'Sakit', 'Izin', 'Alpa', 'Hadir (%)', 'Keterangan']],
    body:
      rows.length > 0
        ? rows
        : [['-', '-', 'Belum ada data siswa pada kelas ini.', '-', '-', '-', '-', '-', '-']],
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.1, textColor: [0, 0, 0] },
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', halign: 'center' },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 20, halign: 'center' },
      2: { cellWidth: 56 },
      3: { cellWidth: 13, halign: 'center' },
      4: { cellWidth: 13, halign: 'center' },
      5: { cellWidth: 13, halign: 'center' },
      6: { cellWidth: 13, halign: 'center' },
      7: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
      8: { cellWidth: 27, halign: 'center' },
    },
  });

  drawSignatureBlock(doc, settings, {
    rightTitle: `Wali Kelas ${classRoom.classId}`,
    rightName: classRoom.homeroomTeacherName || homeroomTeacher?.name || '-',
    rightNip: homeroomTeacher?.nip || '-',
  });

  addPageFooters(doc, settings);
  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

/**
 * 4. WALI KELAS: Penilaian Sikap & Budi Pekerti Siswa (PDF Landscape A4)
 */
export function exportAdminAttitudeReportPdf(params: {
  attitudes: AttitudeAssessment[];
  settings: SchoolSettings;
  scopeLabel: string;
  signeeTitle: string;
  signeeName: string;
  signeeNip?: string;
  filename: string;
}) {
  const { attitudes, settings, scopeLabel, signeeTitle, signeeName, signeeNip, filename } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  let y = drawOfficialPdfHeader(doc, settings, { marginX: 14, startY: 9 });

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text('LAPORAN PENILAIAN SIKAP & BUDI PEKERTI PESERTA DIDIK', pageWidth / 2, y, {
    align: 'center',
  });

  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Cakupan: ${scopeLabel} · Total Catatan: ${attitudes.length} penilaian`, 14, y);
  doc.text(
    `Tahun Pelajaran: ${settings.activeAcademicYear} (${settings.activeSemester})`,
    pageWidth - 14,
    y,
    { align: 'right' }
  );

  const rows = attitudes.map((a, idx) => [
    String(idx + 1),
    a.date,
    a.classId,
    a.studentName,
    `${a.evaluatorName}\n(${a.evaluatorRole})`,
    a.discipline,
    a.responsibility,
    a.honesty,
    a.cooperation,
    a.politeness,
    a.care,
    a.activeness,
    a.notes || '-',
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14 },
    head: [
      [
        'No',
        'Tanggal',
        'Kelas',
        'Nama Siswa',
        'Penilai',
        'Disiplin',
        'T.Jawab',
        'Jujur',
        'K.Sama',
        'Santun',
        'Peduli',
        'Aktif',
        'Catatan Perkembangan',
      ],
    ],
    body:
      rows.length > 0
        ? rows
        : [['-', '-', '-', 'Belum ada data penilaian sikap yang diserahkan pada filter ini.', '-', '-', '-', '-', '-', '-', '-', '-', '-']],
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 2, textColor: [0, 0, 0], valign: 'top' },
    headStyles: { fillColor: [49, 46, 129], textColor: 255, fontStyle: 'bold', halign: 'center' },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 21, halign: 'center' },
      2: { cellWidth: 13, halign: 'center' },
      3: { cellWidth: 36 },
      4: { cellWidth: 34 },
      5: { cellWidth: 13, halign: 'center', fontStyle: 'bold' },
      6: { cellWidth: 13, halign: 'center', fontStyle: 'bold' },
      7: { cellWidth: 12, halign: 'center', fontStyle: 'bold' },
      8: { cellWidth: 13, halign: 'center', fontStyle: 'bold' },
      9: { cellWidth: 13, halign: 'center', fontStyle: 'bold' },
      10: { cellWidth: 12, halign: 'center', fontStyle: 'bold' },
      11: { cellWidth: 12, halign: 'center', fontStyle: 'bold' },
      12: { cellWidth: 'auto' },
    },
  });

  drawSignatureBlock(doc, settings, {
    rightTitle: signeeTitle,
    rightName: signeeName,
    rightNip: signeeNip || '-',
  });

  addPageFooters(doc, settings);
  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

/**
 * 5. GURU BK / KEDISIPLINAN: Rekap Pelanggaran & Siswa Prioritas >30 Poin (PDF Landscape A4)
 */
export function exportAdminViolationsPdf(params: {
  violations: ViolationRecord[];
  settings: SchoolSettings;
  scopeLabel: string;
  signeeTitle: string;
  signeeName: string;
  signeeNip?: string;
  filename: string;
}) {
  const { violations, settings, scopeLabel, signeeTitle, signeeName, signeeNip, filename } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  let y = drawOfficialPdfHeader(doc, settings, { marginX: 14, startY: 9 });

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text('REKAPITULASI PELANGGARAN TATA TERTIB & KEDISIPLINAN SISWA', pageWidth / 2, y, {
    align: 'center',
  });

  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const totalPts = violations.reduce((acc, v) => acc + (v.points || 0), 0);
  doc.text(`Cakupan: ${scopeLabel} · Total Kasus: ${violations.length} · Akumulasi Poin: ${totalPts}`, 14, y);
  doc.text(
    `Tahun Pelajaran: ${settings.activeAcademicYear} (${settings.activeSemester})`,
    pageWidth - 14,
    y,
    { align: 'right' }
  );

  const rows = violations.map((v, idx) => [
    String(idx + 1),
    v.date,
    v.classId,
    v.studentName,
    v.category,
    v.violationType || v.violationName || '-',
    `+${v.points}`,
    v.reporterName || '-',
    v.followUp || v.status || 'Tercatat',
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14 },
    head: [
      [
        'No',
        'Tanggal',
        'Kelas',
        'Nama Siswa',
        'Kategori',
        'Jenis Pelanggaran',
        'Poin',
        'Pelapor',
        'Tindak Lanjut / Status',
      ],
    ],
    body:
      rows.length > 0
        ? rows
        : [['-', '-', '-', 'Tidak ada data pelanggaran pada filter yang dipilih.', '-', '-', '-', '-', '-']],
    theme: 'grid',
    styles: { fontSize: 7.8, cellPadding: 2, textColor: [0, 0, 0], valign: 'top' },
    headStyles: { fillColor: [159, 18, 57], textColor: 255, fontStyle: 'bold', halign: 'center' },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 22, halign: 'center' },
      2: { cellWidth: 14, halign: 'center' },
      3: { cellWidth: 38 },
      4: { cellWidth: 22, halign: 'center' },
      5: { cellWidth: 52 },
      6: { cellWidth: 14, halign: 'center', fontStyle: 'bold' },
      7: { cellWidth: 36 },
      8: { cellWidth: 'auto' },
    },
  });

  drawSignatureBlock(doc, settings, {
    rightTitle: signeeTitle,
    rightName: signeeName,
    rightNip: signeeNip || '-',
  });

  addPageFooters(doc, settings);
  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

/**
 * 6. GURU BK: Rekapitulasi Penanganan Kasus & Sesi Konseling BK (PDF Landscape A4)
 */
export function exportAdminCounselingPdf(params: {
  records: CounselingRecord[];
  settings: SchoolSettings;
  scopeLabel: string;
  counselorName: string;
  counselorNip?: string;
  filename: string;
}) {
  const { records, settings, scopeLabel, counselorName, counselorNip, filename } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  let y = drawOfficialPdfHeader(doc, settings, { marginX: 14, startY: 9 });

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text('REKAPITULASI SESI BIMBINGAN & KONSELING (SERAHAN GURU BK)', pageWidth / 2, y, {
    align: 'center',
  });

  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Cakupan: ${scopeLabel} · Total Sesi Konseling: ${records.length} sesi`, 14, y);
  doc.text(
    `Tahun Pelajaran: ${settings.activeAcademicYear} (${settings.activeSemester})`,
    pageWidth - 14,
    y,
    { align: 'right' }
  );

  const rows = records.map((c, idx) => [
    String(idx + 1),
    c.date,
    `${c.studentName}\n(Kelas ${c.classId} · ${c.totalPoints} Poin)`,
    c.counselorName,
    c.identifiedProblem || '-',
    c.counselingMethod || '-',
    `${c.counselingResult || '-'}${c.actionPlan ? `\nRencana: ${c.actionPlan}` : ''}`,
    c.status,
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14 },
    head: [
      [
        'No',
        'Tanggal',
        'Siswa & Poin',
        'Guru BK',
        'Identifikasi Masalah',
        'Metode Layanan',
        'Hasil & Rencana Tindak Lanjut',
        'Status',
      ],
    ],
    body:
      rows.length > 0
        ? rows
        : [['-', '-', 'Belum ada data sesi konseling BK pada filter yang dipilih.', '-', '-', '-', '-', '-']],
    theme: 'grid',
    styles: { fontSize: 7.6, cellPadding: 2.1, textColor: [0, 0, 0], valign: 'top' },
    headStyles: { fillColor: [136, 19, 55], textColor: 255, fontStyle: 'bold', halign: 'center' },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 21, halign: 'center' },
      2: { cellWidth: 38 },
      3: { cellWidth: 32 },
      4: { cellWidth: 42 },
      5: { cellWidth: 34 },
      6: { cellWidth: 'auto' },
      7: { cellWidth: 26, halign: 'center', fontStyle: 'bold' },
    },
  });

  drawSignatureBlock(doc, settings, {
    rightTitle: counselorName === 'Semua Guru BK' ? 'Koordinator Bimbingan Konseling (BK)' : 'Guru Bimbingan Konseling (BK)',
    rightName: counselorName,
    rightNip: counselorNip || '-',
  });

  addPageFooters(doc, settings);
  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

/**
 * 7. REKAP TERPADU SEKOLAH: Ringkasan Seluruh Serahan Guru Mapel, Wali Kelas, dan Guru BK (PDF Landscape A4)
 */
export function exportAdminSchoolSummaryPdf(params: {
  rows: Array<{
    classId: string;
    homeroomTeacher: string;
    studentCount: number;
    kbmSessions: number;
    gradedEntries: number;
    attitudeCount: number;
    violationCount: number;
    priorityBkCount: number;
    counselingCount: number;
    picketReportCount: number;
  }>;
  totals: {
    students: number;
    kbmSessions: number;
    grades: number;
    attitudes: number;
    violations: number;
    priorityBk: number;
    counselings: number;
    picketJournals: number;
  };
  settings: SchoolSettings;
  adminName: string;
  filename: string;
}) {
  const { rows, totals, settings, adminName, filename } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  let y = drawOfficialPdfHeader(doc, settings, { marginX: 14, startY: 9 });

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text('LAPORAN REKAPITULASI TERPADU SERAHAN DATA GURU MAPEL, WALI KELAS & GURU BK', pageWidth / 2, y, {
    align: 'center',
  });

  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.text(
    `Total Keseluruhan: ${totals.students} Siswa · ${totals.kbmSessions} Jurnal KBM · ${totals.grades} Nilai · ${totals.attitudes} Sikap · ${totals.violations} Pelanggaran · ${totals.counselings} Konseling BK · ${totals.picketJournals} Jurnal Piket`,
    14,
    y
  );
  doc.text(
    `TA ${settings.activeAcademicYear} (${settings.activeSemester})`,
    pageWidth - 14,
    y,
    { align: 'right' }
  );

  const tableBody = rows.map((r, idx) => [
    String(idx + 1),
    r.classId,
    r.homeroomTeacher || '-',
    String(r.studentCount),
    String(r.kbmSessions),
    String(r.gradedEntries),
    String(r.attitudeCount),
    String(r.violationCount),
    String(r.priorityBkCount),
    String(r.counselingCount),
    String(r.picketReportCount),
  ]);

  autoTable(doc, {
    startY: y + 4,
    margin: { left: 14, right: 14 },
    head: [
      [
        'No',
        'Kelas',
        'Wali Kelas',
        'Siswa',
        'Jurnal KBM\n(Mapel)',
        'Nilai Masuk\n(Mapel)',
        'Sikap\n(Walas)',
        'Pelanggaran',
        'Prioritas BK\n(>30 Poin)',
        'Konseling\n(BK)',
        'Laporan Piket',
      ],
    ],
    body:
      tableBody.length > 0
        ? tableBody
        : [['-', '-', 'Belum ada data rombongan belajar terdaftar.', '-', '-', '-', '-', '-', '-', '-', '-']],
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.1, textColor: [0, 0, 0], halign: 'center' },
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', halign: 'center' },
    columnStyles: {
      0: { cellWidth: 10 },
      1: { cellWidth: 16, fontStyle: 'bold' },
      2: { cellWidth: 52, halign: 'left' },
    },
  });

  drawSignatureBlock(doc, settings, {
    rightTitle: 'Admin Operator Sekolah',
    rightName: adminName || 'Administrator',
    rightNip: '-',
  });

  addPageFooters(doc, settings);
  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}
