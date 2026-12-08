import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  CounselingRecord,
  SchoolSettings,
  Student,
  ViolationRecord,
} from '../types';

export interface GuidanceEntryRow {
  id: string;
  date: string;
  student: Student;
  violation: ViolationRecord;
  cumulativePoints: number;
  guidanceBy: 'Wali Kelas' | 'Guru BK' | 'Wali Kelas & Guru BK' | 'Belum Dibina';
  guidanceOfficerName: string;
  guidanceDetail: string;
  narrativeText: string;
  isGuided: boolean;
}

export interface AccumulatedStudentGuidance {
  student: Student;
  violations: ViolationRecord[];
  counselings: CounselingRecord[];
  totalViolations: number;
  totalPoints: number;
  walasGuidedCount: number;
  bkGuidedCount: number;
  guidanceByLabel: 'Wali Kelas' | 'Guru BK' | 'Wali Kelas & Guru BK' | 'Belum Dibina';
  statusLabel: string;
  homeroomTeacherName: string;
}

export interface GuidancePdfPayload {
  roleType: 'wali_kelas' | 'guru_bk';
  reportMode: 'accumulated' | 'individual';
  settings: SchoolSettings;
  scopeLabel: string;
  periodLabel: string;
  officerTitle: string;
  officerName: string;
  officerNip: string;
  studentSummaries: AccumulatedStudentGuidance[];
  chronologicalEntries: GuidanceEntryRow[];
  counselingSessions: CounselingRecord[];
  targetStudent?: Student | null;
}

export const formatIndonesianDate = (dateStr?: string): string => {
  if (!dateStr) return '-';
  const clean = dateStr.trim();
  const parsed = new Date(clean.includes('T') ? clean : `${clean}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return clean;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parsed);
};

export const buildGuidanceNarrative = (params: {
  date: string;
  studentName: string;
  classId: string;
  violationType: string;
  category: string;
  points: number;
  guidanceBy: 'Wali Kelas' | 'Guru BK' | 'Wali Kelas & Guru BK' | 'Belum Dibina';
  guidanceOfficerName: string;
  guidanceDetail: string;
}): string => {
  const formattedDate = formatIndonesianDate(params.date);
  const base = `Pada tanggal ${formattedDate}, ${params.studentName} (Kelas ${params.classId}) melakukan pelanggaran "${params.violationType}" (Kategori ${params.category}, +${params.points} poin)`;

  if (params.guidanceBy === 'Belum Dibina') {
    return `${base}. Status: Menunggu tindak lanjut pembinaan.`;
  }

  const officerSuffix = params.guidanceOfficerName
    ? ` (${params.guidanceOfficerName})`
    : '';
  const detailSuffix = params.guidanceDetail
    ? ` — ${params.guidanceDetail}`
    : '';

  return `${base} dengan pembinaan oleh ${params.guidanceBy}${officerSuffix}${detailSuffix}.`;
};

const getAutoTableFinalY = (doc: jsPDF, fallbackY: number): number => {
  const last = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
  return typeof last?.finalY === 'number' ? last.finalY : fallbackY;
};

const sanitizeFileName = (text: string): string =>
  text
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');

export const downloadGuidanceReportPdf = (payload: GuidancePdfPayload): string => {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  const isWalas = payload.roleType === 'wali_kelas';
  const todayStr = formatIndonesianDate(new Date().toISOString().slice(0, 10));

  // === 1. KOP SURAT RESMI ===
  let y = 13;

  // Emblem Box Left
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(marginX, y - 2, 16, 16, 2, 2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('SMP', marginX + 8, y + 7.5, { align: 'center' });

  // Center School Header
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('DINAS PENDIDIKAN DAN KEBUDAYAAN', pageWidth / 2 + 5, y + 1, { align: 'center' });

  doc.setFontSize(12.5);
  doc.setTextColor(15, 23, 42);
  doc.text((payload.settings.schoolName || 'SMP NEGERI 1 MANTAP UNGGULAN').toUpperCase(), pageWidth / 2 + 5, y + 6.8, {
    align: 'center',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  const addressLine = `${payload.settings.address || '-'} · Telp: ${payload.settings.phone || '-'}`;
  doc.text(addressLine, pageWidth / 2 + 5, y + 11.2, { align: 'center', maxWidth: contentWidth - 22 });

  const metaLine = `NPSN: ${payload.settings.npsn || '-'} · Akreditasi: ${payload.settings.accreditation || '-'} · Email: ${payload.settings.email || '-'}`;
  doc.text(metaLine, pageWidth / 2 + 5, y + 15, { align: 'center', maxWidth: contentWidth - 22 });

  // Double border Kop Surat
  y += 18.5;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.8);
  doc.line(marginX, y, pageWidth - marginX, y);
  doc.setLineWidth(0.25);
  doc.line(marginX, y + 1.2, pageWidth - marginX, y + 1.2);

  // === 2. JUDUL DOKUMEN ===
  y += 8;
  const docTitle =
    payload.reportMode === 'individual' && payload.targetStudent
      ? isWalas
        ? 'LAPORAN PEMBINAAN INDIVIDU SISWA MELANGGAR (WALI KELAS)'
        : 'LAPORAN PEMBINAAN & KONSELING INDIVIDU SISWA (GURU BK)'
      : isWalas
      ? 'LAPORAN AKUMULASI BINAAN SISWA MELANGGAR (WALI KELAS)'
      : 'LAPORAN AKUMULASI PEMBINAAN & KONSELING SISWA (GURU BK)';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(docTitle, pageWidth / 2, y, { align: 'center' });

  const titleWidth = Math.min(doc.getTextWidth(docTitle), contentWidth);
  doc.setLineWidth(0.35);
  doc.line(pageWidth / 2 - titleWidth / 2, y + 1.2, pageWidth / 2 + titleWidth / 2, y + 1.2);

  y += 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${payload.scopeLabel} · Periode: ${payload.periodLabel}`,
    pageWidth / 2,
    y,
    { align: 'center' }
  );

  y += 4.2;
  doc.text(
    `Tahun Pelajaran ${payload.settings.activeAcademicYear} · Semester ${payload.settings.activeSemester}`,
    pageWidth / 2,
    y,
    { align: 'center' }
  );

  // === 3. IDENTITAS / RINGKASAN EKSEKUTIF ===
  y += 6;
  const totalStudents = payload.studentSummaries.length;
  const totalCases = payload.chronologicalEntries.length;
  const totalPoints = payload.chronologicalEntries.reduce((acc, item) => acc + item.violation.points, 0);
  const guidedCases = payload.chronologicalEntries.filter((item) => item.isGuided).length;
  const priorityCount = payload.studentSummaries.filter((s) => s.totalPoints > 30).length;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);

  if (payload.reportMode === 'individual' && payload.targetStudent) {
    const summary = payload.studentSummaries[0];
    doc.roundedRect(marginX, y, contentWidth, 22, 1.5, 1.5, 'FD');

    doc.setFontSize(8.3);
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.text('Identitas Peserta Didik:', marginX + 4, y + 5.5);

    doc.setFont('helvetica', 'normal');
    doc.text(`Nama Lengkap : ${payload.targetStudent.name}`, marginX + 4, y + 10.5);
    doc.text(`NIS / NISN     : ${payload.targetStudent.nis} / ${payload.targetStudent.nisn || '-'}`, marginX + 4, y + 15);
    doc.text(`Kelas / Rombel : ${payload.targetStudent.classId}`, marginX + 4, y + 19.5);

    const rightColX = marginX + contentWidth / 2 + 4;
    doc.text(`Total Pelanggaran : ${totalCases} kejadian`, rightColX, y + 10.5);
    doc.text(`Akumulasi Poin    : ${totalPoints} poin`, rightColX, y + 15);
    doc.text(
      `Status Pembinaan  : ${summary?.guidanceByLabel || 'Belum Dibina'} (${summary?.statusLabel || '-'})`,
      rightColX,
      y + 19.5
    );

    y += 27;
  } else {
    doc.roundedRect(marginX, y, contentWidth, 16, 1.5, 1.5, 'FD');
    const statItems = [
      { label: 'Siswa Melanggar', value: `${totalStudents} Siswa` },
      { label: 'Total Kejadian', value: `${totalCases} Kasus` },
      { label: 'Akumulasi Poin', value: `${totalPoints} Poin` },
      { label: 'Sudah Dibina', value: `${guidedCases}/${totalCases} Kasus` },
      { label: 'Prioritas BK (>30)', value: `${priorityCount} Siswa` },
    ];
    const colW = contentWidth / statItems.length;
    statItems.forEach((stat, idx) => {
      const cx = marginX + colW * idx + colW / 2;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(100, 116, 139);
      doc.text(stat.label, cx, y + 5.5, { align: 'center' });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(stat.value, cx, y + 11.8, { align: 'center' });
    });

    y += 21;
  }

  // === 4. BAGIAN A: REKAPITULASI AKUMULASI PER SISWA ===
  if (payload.reportMode === 'accumulated') {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(15, 23, 42);
    doc.text('A. Rekapitulasi Akumulasi Pelanggaran & Status Pembinaan Per Siswa', marginX, y);
    y += 2.5;

    const summaryRows =
      payload.studentSummaries.length > 0
        ? payload.studentSummaries.map((item, idx) => [
            String(idx + 1),
            item.student.nis,
            item.student.name,
            item.student.classId,
            `${item.totalViolations}x`,
            `${item.totalPoints} Poin`,
            item.guidanceByLabel,
            item.statusLabel,
          ])
        : [['-', '-', 'Tidak ada data siswa melanggar pada filter terpilih', '-', '-', '-', '-', '-']];

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [['No', 'NIS', 'Nama Siswa', 'Kelas', 'Kasus', 'Akumulasi', 'Pembina', 'Status Binaan']],
      body: summaryRows,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.8,
        cellPadding: 2.2,
        textColor: [30, 41, 59],
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: isWalas ? [30, 58, 138] : [136, 19, 55],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'center',
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 9 },
        1: { halign: 'center', cellWidth: 18 },
        2: { cellWidth: 42 },
        3: { halign: 'center', cellWidth: 14 },
        4: { halign: 'center', cellWidth: 13 },
        5: { halign: 'center', cellWidth: 20, fontStyle: 'bold' },
        6: { halign: 'center', cellWidth: 32 },
        7: { cellWidth: 34 },
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
    });

    y = getAutoTableFinalY(doc, y + 10) + 7;
  }

  // === 5. BAGIAN B: URAIAN KRONOLOGIS PELANGGARAN & PEMBINAAN ===
  if (y > pageHeight - 45) {
    doc.addPage();
    y = 18;
  }

  const sectionBTitle =
    payload.reportMode === 'accumulated'
      ? 'B. Uraian Kronologis Laporan Binaan Siswa Melanggar (Walas & BK)'
      : 'A. Uraian Kronologis Pelanggaran & Pembinaan Siswa';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(sectionBTitle, marginX, y);
  y += 2.5;

  const chronoRows =
    payload.chronologicalEntries.length > 0
      ? payload.chronologicalEntries.map((entry, idx) => [
          String(idx + 1),
          formatIndonesianDate(entry.date),
          `${entry.student.name}\n(Kelas ${entry.student.classId} · NIS ${entry.student.nis})`,
          entry.narrativeText,
          `${entry.guidanceBy}${entry.guidanceOfficerName ? `\n(${entry.guidanceOfficerName})` : ''}`,
          `+${entry.violation.points}\n(Total: ${entry.cumulativePoints})`,
        ])
      : [['-', '-', '-', 'Belum terdapat catatan pelanggaran pada periode dan filter yang dipilih.', '-', '-']];

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [['No', 'Tanggal', 'Siswa', 'Uraian Pelanggaran & Pembinaan', 'Pembina', 'Poin']],
    body: chronoRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.6,
      cellPadding: 2.3,
      valign: 'top',
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      1: { cellWidth: 23 },
      2: { cellWidth: 31 },
      3: { cellWidth: 74 },
      4: { cellWidth: 28 },
      5: { halign: 'center', cellWidth: 18, fontStyle: 'bold' },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  y = getAutoTableFinalY(doc, y + 10) + 7;

  // === 6. BAGIAN C: RIWAYAT SESI KONSELING BK (JIKA ADA) ===
  if (payload.counselingSessions.length > 0) {
    if (y > pageHeight - 45) {
      doc.addPage();
      y = 18;
    }

    const sectionCTitle =
      payload.reportMode === 'accumulated'
        ? 'C. Rekapitulasi Sesi Bimbingan & Konseling Guru BK'
        : 'B. Rekapitulasi Sesi Bimbingan & Konseling Guru BK';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(15, 23, 42);
    doc.text(sectionCTitle, marginX, y);
    y += 2.5;

    const bkRows = payload.counselingSessions.map((c, idx) => [
      String(idx + 1),
      formatIndonesianDate(c.date),
      `${c.studentName} (${c.classId})`,
      c.counselorName,
      `${c.identifiedProblem}\nMetode: ${c.counselingMethod}\nHasil: ${c.counselingResult || '-'}\nRencana: ${c.actionPlan || '-'}`,
      c.status,
    ]);

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [['No', 'Tanggal', 'Siswa', 'Guru BK', 'Uraian Pembinaan & Hasil Konseling', 'Status']],
      body: bkRows,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.5,
        cellPadding: 2.2,
        valign: 'top',
        textColor: [30, 41, 59],
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [159, 18, 57],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'center',
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        1: { cellWidth: 23 },
        2: { cellWidth: 30 },
        3: { cellWidth: 27 },
        4: { cellWidth: 72 },
        5: { halign: 'center', cellWidth: 22, fontStyle: 'bold' },
      },
      alternateRowStyles: {
        fillColor: [255, 241, 242],
      },
    });

    y = getAutoTableFinalY(doc, y + 10) + 8;
  }

  // === 7. LEMBAR PENGESAHAN / TANDA TANGAN RESMI ===
  const signatureBlockHeight = 42;
  if (y + signatureBlockHeight > pageHeight - 14) {
    doc.addPage();
    y = 22;
  } else {
    y += 4;
  }

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 7;

  const leftSignX = marginX + 6;
  const rightSignX = pageWidth - marginX - 64;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text('Mengetahui,', leftSignX, y);
  doc.text(`Dicetak pada, ${todayStr}`, rightSignX, y);

  y += 4.5;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('Kepala Sekolah', leftSignX, y);
  doc.text(payload.officerTitle, rightSignX, y);

  y += 20;
  doc.setFont('helvetica', 'bold');
  doc.text(payload.settings.principalName || 'Kepala Sekolah', leftSignX, y);
  doc.text(payload.officerName || payload.officerTitle, rightSignX, y);

  // Underlines under names
  doc.setLineWidth(0.3);
  doc.setDrawColor(15, 23, 42);
  doc.line(leftSignX, y + 1, leftSignX + Math.max(40, doc.getTextWidth(payload.settings.principalName || 'Kepala Sekolah')), y + 1);
  doc.line(rightSignX, y + 1, rightSignX + Math.max(40, doc.getTextWidth(payload.officerName || payload.officerTitle)), y + 1);

  y += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text(`NIP. ${payload.settings.principalNip || '-'}`, leftSignX, y);
  doc.text(`NIP. ${payload.officerNip || '-'}`, rightSignX, y);

  // === 8. FOOTER HALAMAN DI SETIAP LEMBAR ===
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Dokumen Resmi ${payload.settings.appName || 'SI MANTAP LMS'} · ${payload.settings.schoolName || ''}`,
      marginX,
      pageHeight - 7
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - marginX, pageHeight - 7, {
      align: 'right',
    });
  }

  // === 9. DIRECT DOWNLOAD FILE PDF ===
  const dateStamp = new Date().toISOString().slice(0, 10);
  const prefix = isWalas ? 'Laporan_Binaan_Walas' : 'Laporan_Binaan_BK';
  const targetSlug =
    payload.reportMode === 'individual' && payload.targetStudent
      ? sanitizeFileName(`${payload.targetStudent.classId}_${payload.targetStudent.name}`)
      : sanitizeFileName(payload.scopeLabel);
  const fileName = `${prefix}_${targetSlug}_${dateStamp}.pdf`;

  doc.save(fileName);
  return fileName;
};
