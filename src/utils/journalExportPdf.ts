import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AttendanceSession,
  PicketJournalEntry,
  SchoolSettings,
} from '../types';
import { formatJamKeDisplay, getLessonPeriodTime } from './schoolBellSchedule';
import { getIndonesianDayName } from './teacherScheduleHelper';
import { drawOfficialPdfHeader } from './pdfHeaderHelper';
import { exportOfficialStyledExcel } from './officialExcelExport';

export type JournalPeriodMode = 'harian' | 'mingguan' | 'bulanan' | 'semua';

export const getTodayISODate = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const getCurrentMonthISO = (): string => {
  return getTodayISODate().slice(0, 7);
};

export const formatIndoDate = (dateStr?: string): string => {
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

export const formatIndoMonth = (monthStr?: string): string => {
  if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return monthStr || '-';
  const parsed = new Date(`${monthStr}-01T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return monthStr;
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
  }).format(parsed);
};

/**
 * Given any YYYY-MM-DD date, returns the Monday..Sunday ISO date bounds of that week.
 */
export const getWeekBounds = (anchorDateStr: string): { start: string; end: string } => {
  const safe = anchorDateStr || getTodayISODate();
  const parsed = new Date(`${safe}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return { start: safe, end: safe };
  }
  const day = parsed.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(parsed);
  monday.setDate(parsed.getDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const toISO = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  return {
    start: toISO(monday),
    end: toISO(sunday),
  };
};

export const matchesJournalPeriod = (
  entryDate: string,
  mode: JournalPeriodMode,
  selectedDay: string,
  selectedWeekAnchor: string,
  selectedMonth: string
): boolean => {
  if (!entryDate) return mode === 'semua';
  const cleanDate = entryDate.slice(0, 10);
  if (mode === 'semua') return true;
  if (mode === 'harian') return cleanDate === selectedDay;
  if (mode === 'mingguan') {
    const { start, end } = getWeekBounds(selectedWeekAnchor);
    return cleanDate >= start && cleanDate <= end;
  }
  if (mode === 'bulanan') {
    return cleanDate.slice(0, 7) === selectedMonth;
  }
  return true;
};

export const getPeriodDisplayLabel = (
  mode: JournalPeriodMode,
  selectedDay: string,
  selectedWeekAnchor: string,
  selectedMonth: string
): string => {
  if (mode === 'harian') {
    return `Harian (${getIndonesianDayName(selectedDay)}, ${formatIndoDate(selectedDay)})`;
  }
  if (mode === 'mingguan') {
    const { start, end } = getWeekBounds(selectedWeekAnchor);
    return `Mingguan (${formatIndoDate(start)} s/d ${formatIndoDate(end)})`;
  }
  if (mode === 'bulanan') {
    return `Bulanan (${formatIndoMonth(selectedMonth)})`;
  }
  return 'Semua Periode';
};

export const getPeriodFileSuffix = (
  mode: JournalPeriodMode,
  selectedDay: string,
  selectedWeekAnchor: string,
  selectedMonth: string
): string => {
  if (mode === 'harian') return `Harian_${selectedDay}`;
  if (mode === 'mingguan') {
    const { start, end } = getWeekBounds(selectedWeekAnchor);
    return `Mingguan_${start}_sd_${end}`;
  }
  if (mode === 'bulanan') return `Bulanan_${selectedMonth}`;
  return `Semua_${getTodayISODate()}`;
};

const getAutoTableFinalY = (doc: jsPDF, fallbackY: number): number => {
  const last = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
  return typeof last?.finalY === 'number' ? last.finalY : fallbackY;
};

/**
 * Exports Picket Journals (Harian / Mingguan / Bulanan / Semua) to Excel (.xlsx)
 */
export async function exportPicketJournalsExcelFile(params: {
  entries: PicketJournalEntry[];
  settings: SchoolSettings;
  scopeTitle: string;
  periodLabel: string;
  filename: string;
  officerLabel?: string;
  officerName?: string;
  officerNip?: string;
}) {
  const {
    entries,
    settings,
    scopeTitle,
    periodLabel,
    filename,
    officerLabel = 'Guru Piket / Admin Operator',
    officerName = 'Tim Piket Sekolah',
    officerNip = '-',
  } = params;

  const izinCount = entries.filter((e) => e.category === 'izin_siswa').length;
  const vioCount = entries.filter((e) => e.category === 'pelanggaran_siswa').length;
  const umumCount = entries.filter((e) => e.category === 'kejadian_umum').length;

  const rows = entries.map((j, idx) => ({
    no: idx + 1,
    hari: j.day,
    tanggal: j.date,
    jam: `${j.incidentTime} WIB`,
    shift: formatJamKeDisplay(j.picketPeriod),
    guruPiket: j.teacherName,
    kategori:
      j.category === 'izin_siswa'
        ? j.leaveType || 'Izin Keluar / Pulang'
        : j.category === 'pelanggaran_siswa'
        ? 'Pelanggaran Siswa'
        : 'Kejadian Luar Kelas',
    siswa: j.studentName || '-',
    kelas: j.classId || '-',
    alasan:
      j.category === 'izin_siswa'
        ? j.leaveReason || '-'
        : j.category === 'pelanggaran_siswa'
        ? `${j.violationType || '-'} (+${j.violationPoints || 0} Poin)`
        : '-',
    statusKembali:
      j.category === 'izin_siswa'
        ? `${j.returnStatus || '-'}${j.returnedAt ? ` (${j.returnedAt})` : ''}${j.escortInfo ? ` · ${j.escortInfo}` : ''}`
        : '-',
    kronologi: j.description || '-',
    tindakLanjut: j.followUp || '-',
  }));

  await exportOfficialStyledExcel({
    settings,
    sheetName: 'Jurnal Piket',
    filename,
    documentTitle: scopeTitle,
    documentSubtitle: `Periode: ${periodLabel} · Tahun Pelajaran ${settings.activeAcademicYear} (${settings.activeSemester})`,
    metaRows: [
      { label: 'Periode Laporan', value: periodLabel },
      { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
      { label: 'Penanggung Jawab', value: `${officerName} (${officerLabel})` },
      { label: 'Total Catatan', value: `${entries.length} Laporan Piket` },
    ],
    summaryText: `Ringkasan Jurnal Piket: ${entries.length} Total Catatan · ${izinCount} Izin Keluar/Pulang · ${vioCount} Pelanggaran Siswa · ${umumCount} Kejadian Umum`,
    theme: 'emerald',
    orientation: 'landscape',
    columns: [
      { header: 'No', key: 'no', width: 5, align: 'center' },
      { header: 'Hari', key: 'hari', width: 10, align: 'center' },
      { header: 'Tanggal', key: 'tanggal', width: 12, align: 'center' },
      { header: 'Jam Kejadian', key: 'jam', width: 12, align: 'center' },
      { header: 'Shift Piket', key: 'shift', width: 14, align: 'center' },
      { header: 'Guru Piket', key: 'guruPiket', width: 22, align: 'left', bold: true },
      { header: 'Kategori', key: 'kategori', width: 20, align: 'left' },
      { header: 'Nama Siswa', key: 'siswa', width: 22, align: 'left' },
      { header: 'Kelas', key: 'kelas', width: 8, align: 'center' },
      { header: 'Alasan / Jenis Pelanggaran', key: 'alasan', width: 26, align: 'left' },
      { header: 'Status Kembali / Penjemput', key: 'statusKembali', width: 24, align: 'left' },
      { header: 'Kronologi / Keterangan', key: 'kronologi', width: 34, align: 'left' },
      { header: 'Tindak Lanjut', key: 'tindakLanjut', width: 24, align: 'left' },
    ],
    rows,
    emptyMessage: 'Tidak ada catatan jurnal piket pada periode yang dipilih.',
    signature: {
      rightTitle: officerLabel,
      rightName: officerName,
      rightNip: officerNip,
    },
  });
}

/**
 * Exports Picket Journals (Harian / Mingguan / Bulanan / Semua) to Landscape A4 PDF
 */
export function exportPicketJournalsPdf(params: {
  entries: PicketJournalEntry[];
  settings: SchoolSettings;
  scopeTitle: string;
  periodLabel: string;
  officerLabel: string;
  officerName: string;
  filename: string;
}) {
  const { entries, settings, scopeTitle, periodLabel, officerLabel, officerName, filename } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Official 2-Logo Kop Surat (Kabupaten Kiri + SMP Kanan)
  let y = drawOfficialPdfHeader(doc, settings, { marginX: 14, startY: 9 });

  y += 6.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(scopeTitle.toUpperCase(), pageWidth / 2, y, { align: 'center' });

  y += 6.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text(`Periode: ${periodLabel}`, 14, y);
  doc.text(
    `Tahun Pelajaran: ${settings.activeAcademicYear} (${settings.activeSemester})`,
    pageWidth - 14,
    y,
    { align: 'right' }
  );

  const izinCount = entries.filter((e) => e.category === 'izin_siswa').length;
  const vioCount = entries.filter((e) => e.category === 'pelanggaran_siswa').length;
  const umumCount = entries.filter((e) => e.category === 'kejadian_umum').length;

  y += 5;
  doc.text(
    `Ringkasan: ${entries.length} Total Catatan · ${izinCount} Izin Keluar/Pulang · ${vioCount} Pelanggaran Siswa · ${umumCount} Kejadian Umum`,
    14,
    y
  );

  const tableRows = entries.map((j, idx) => {
    const catLabel =
      j.category === 'izin_siswa'
        ? j.leaveType || 'Izin Keluar / Pulang'
        : j.category === 'pelanggaran_siswa'
        ? `Pelanggaran (+${j.violationPoints || 0} Poin)`
        : 'Kejadian Umum';

    const detailLines: string[] = [];
    if (j.category === 'izin_siswa') {
      if (j.leaveReason) detailLines.push(`Alasan: ${j.leaveReason}`);
      if (j.escortInfo) detailLines.push(`Penjemput: ${j.escortInfo}`);
      if (j.returnStatus) {
        detailLines.push(`Status: ${j.returnStatus}${j.returnedAt ? ` (${j.returnedAt})` : ''}`);
      }
    } else if (j.category === 'pelanggaran_siswa') {
      if (j.violationType) detailLines.push(`Kasus: ${j.violationType}`);
      if (j.description) detailLines.push(j.description);
    } else {
      detailLines.push(j.description);
    }
    if (j.followUp) detailLines.push(`Tindak Lanjut: ${j.followUp}`);

    return [
      String(idx + 1),
      `${j.day}\n${j.date}`,
      `${j.incidentTime} WIB\n${formatJamKeDisplay(j.picketPeriod)}`,
      catLabel,
      j.studentName ? `${j.studentName}${j.classId ? `\nKelas ${j.classId}` : ''}` : '-',
      detailLines.join('\n'),
      j.teacherName,
    ];
  });

  autoTable(doc, {
    startY: y + 4,
    head: [['No', 'Hari / Tgl', 'Jam & Shift', 'Kategori', 'Siswa & Kelas', 'Uraian Kejadian / Alasan / Tindak Lanjut', 'Guru Piket']],
    body:
      tableRows.length > 0
        ? tableRows
        : [['-', '-', '-', '-', '-', 'Tidak ada catatan jurnal piket pada periode ini.', '-']],
    styles: { fontSize: 8, cellPadding: 2.2, valign: 'top' },
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 26 },
      2: { cellWidth: 26 },
      3: { cellWidth: 34 },
      4: { cellWidth: 42 },
      5: { cellWidth: 'auto' },
      6: { cellWidth: 38 },
    },
    margin: { left: 14, right: 14 },
  });

  // Signature block
  const finalY = getAutoTableFinalY(doc, 60);
  let signY = finalY + 12;
  if (signY > doc.internal.pageSize.getHeight() - 36) {
    doc.addPage();
    signY = 24;
  }

  doc.setFontSize(9);
  doc.text('Mengetahui,', 34, signY);
  doc.text('Kepala Sekolah', 34, signY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(settings.principalName || '........................................', 34, signY + 23);
  doc.setFont('helvetica', 'normal');
  if (settings.principalNip) {
    doc.text(`NIP. ${settings.principalNip}`, 34, signY + 28);
  }

  const rightX = pageWidth - 85;
  doc.text(`Dicetak, ${formatIndoDate(getTodayISODate())}`, rightX, signY);
  doc.text(officerLabel, rightX, signY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(officerName || '........................................', rightX, signY + 23);

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

/**
 * Helper to count H/S/I/A from AttendanceSession
 */
export const summarizeAttendanceSession = (session: AttendanceSession) => {
  const values = Object.values(session.records || {});
  let hadir = 0;
  let sakit = 0;
  let izin = 0;
  let alpa = 0;
  values.forEach((st) => {
    if (st === 'Hadir') hadir++;
    else if (st === 'Sakit') sakit++;
    else if (st === 'Izin') izin++;
    else if (st === 'Alpa') alpa++;
  });
  const total = values.length;
  const pct = total > 0 ? Math.round((hadir / total) * 100) : 0;
  return { hadir, sakit, izin, alpa, total, pct };
};

/**
 * Exports Teacher Learning Journal Recap (Rekap Jurnal Mengajar Guru) to Excel (.xlsx)
 */
export async function exportTeacherJournalsExcel(params: {
  sessions: AttendanceSession[];
  settings: SchoolSettings;
  teacherName: string;
  teacherNip?: string;
  teacherCode: string;
  teacherSubject: string;
  periodLabel: string;
  filename: string;
}) {
  const {
    sessions,
    settings,
    teacherName,
    teacherNip,
    teacherCode,
    teacherSubject,
    periodLabel,
    filename,
  } = params;

  let totalHadir = 0;
  let totalAll = 0;

  const rows = sessions.map((ses, idx) => {
    const dayName = getIndonesianDayName(ses.date);
    const bell = getLessonPeriodTime(dayName, ses.period || 1);
    const stat = summarizeAttendanceSession(ses);
    totalHadir += stat.hadir;
    totalAll += stat.total;
    return {
      no: idx + 1,
      hari: dayName,
      tanggal: ses.date,
      jamKe: `Jam Ke-${ses.period}`,
      pukul: bell.pukul,
      kelas: ses.classId,
      mapel: ses.subjectName || ses.subjectCode,
      materi: ses.topic || '-',
      catatan: ses.notes || '-',
      hadir: stat.hadir,
      sakit: stat.sakit,
      izin: stat.izin,
      alpa: stat.alpa,
      total: stat.total,
      pct: `${stat.pct}%`,
    };
  });

  const avgPct = totalAll > 0 ? Math.round((totalHadir / totalAll) * 100) : 0;

  await exportOfficialStyledExcel({
    settings,
    sheetName: 'Rekap Jurnal Mengajar',
    filename,
    documentTitle: 'REKAPITULASI JURNAL PEMBELAJARAN & PRESENSI GURU',
    documentSubtitle: `Periode: ${periodLabel} · Tahun Pelajaran ${settings.activeAcademicYear} (${settings.activeSemester})`,
    metaRows: [
      { label: 'Guru Pengampu', value: `${teacherName} (${teacherCode || '-'})` },
      { label: 'Periode Laporan', value: periodLabel },
      { label: 'Mata Pelajaran', value: teacherSubject || '-' },
      { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
    ],
    summaryText: `Ringkasan KBM: ${sessions.length} Sesi Pembelajaran Tercatat · Rata-Rata Kehadiran Siswa: ${avgPct}%`,
    theme: 'blue',
    orientation: 'landscape',
    columns: [
      { header: 'No', key: 'no', width: 5, align: 'center' },
      { header: 'Hari', key: 'hari', width: 10, align: 'center' },
      { header: 'Tanggal', key: 'tanggal', width: 12, align: 'center' },
      { header: 'Jam Ke', key: 'jamKe', width: 11, align: 'center' },
      { header: 'Pukul', key: 'pukul', width: 13, align: 'center' },
      { header: 'Kelas', key: 'kelas', width: 8, align: 'center', bold: true },
      { header: 'Mata Pelajaran', key: 'mapel', width: 22, align: 'left' },
      { header: 'Materi / Topik Pembelajaran', key: 'materi', width: 34, align: 'left' },
      { header: 'Catatan Pembelajaran', key: 'catatan', width: 28, align: 'left' },
      { header: 'Hadir', key: 'hadir', width: 7, align: 'center' },
      { header: 'Sakit', key: 'sakit', width: 7, align: 'center' },
      { header: 'Izin', key: 'izin', width: 7, align: 'center' },
      { header: 'Alpa', key: 'alpa', width: 7, align: 'center' },
      { header: 'Total', key: 'total', width: 8, align: 'center' },
      { header: 'Hadir (%)', key: 'pct', width: 10, align: 'center', bold: true },
    ],
    rows,
    emptyMessage: 'Belum ada jurnal pembelajaran yang diserahkan pada periode ini.',
    signature: {
      rightTitle: 'Guru Mata Pelajaran',
      rightName: teacherName,
      rightNip: teacherNip || '-',
    },
  });
}

/**
 * Exports Teacher Learning Journal Recap (Rekap Jurnal Mengajar Guru) to Landscape A4 PDF
 */
export function exportTeacherJournalsPdf(params: {
  sessions: AttendanceSession[];
  settings: SchoolSettings;
  teacherName: string;
  teacherNip?: string;
  teacherCode: string;
  teacherSubject: string;
  periodLabel: string;
  filename: string;
}) {
  const {
    sessions,
    settings,
    teacherName,
    teacherNip,
    teacherCode,
    teacherSubject,
    periodLabel,
    filename,
  } = params;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Official 2-Logo Kop Surat (Kabupaten Kiri + SMP Kanan)
  let y = drawOfficialPdfHeader(doc, settings, { marginX: 14, startY: 9 });

  y += 6.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('REKAPITULASI JURNAL PEMBELAJARAN GURU', pageWidth / 2, y, { align: 'center' });

  y += 6.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text(`Guru Pengampu: ${teacherName} (${teacherCode || '-'})`, 14, y);
  doc.text(`Periode: ${periodLabel}`, pageWidth - 14, y, { align: 'right' });

  y += 5;
  doc.text(`Mata Pelajaran: ${teacherSubject || '-'}`, 14, y);
  doc.text(
    `Tahun Pelajaran: ${settings.activeAcademicYear} (${settings.activeSemester})`,
    pageWidth - 14,
    y,
    { align: 'right' }
  );

  const tableRows = sessions.map((ses, idx) => {
    const dayName = getIndonesianDayName(ses.date);
    const bell = getLessonPeriodTime(dayName, ses.period || 1);
    const stat = summarizeAttendanceSession(ses);
    return [
      String(idx + 1),
      `${dayName}\n${ses.date}`,
      `Jam Ke-${ses.period}\n${bell.pukul}`,
      ses.classId,
      ses.subjectName || ses.subjectCode,
      ses.topic || '-',
      ses.notes || '-',
      `H:${stat.hadir} S:${stat.sakit}\nI:${stat.izin} A:${stat.alpa} (${stat.pct}%)`,
    ];
  });

  autoTable(doc, {
    startY: y + 4.5,
    head: [['No', 'Hari / Tgl', 'Jam & Pukul', 'Kelas', 'Mata Pelajaran', 'Materi / Topik Pembelajaran', 'Catatan KBM', 'Kehadiran']],
    body:
      tableRows.length > 0
        ? tableRows
        : [['-', '-', '-', '-', '-', 'Belum ada jurnal pembelajaran pada periode ini.', '-', '-']],
    styles: { fontSize: 8, cellPadding: 2.2, valign: 'top' },
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 26 },
      2: { cellWidth: 26 },
      3: { cellWidth: 16, halign: 'center' },
      4: { cellWidth: 34 },
      5: { cellWidth: 'auto' },
      6: { cellWidth: 46 },
      7: { cellWidth: 32 },
    },
    margin: { left: 14, right: 14 },
  });

  const finalY = getAutoTableFinalY(doc, 60);
  let signY = finalY + 12;
  if (signY > doc.internal.pageSize.getHeight() - 36) {
    doc.addPage();
    signY = 24;
  }

  doc.setFontSize(9);
  doc.text('Mengetahui,', 34, signY);
  doc.text('Kepala Sekolah', 34, signY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(settings.principalName || '........................................', 34, signY + 23);
  doc.setFont('helvetica', 'normal');
  if (settings.principalNip) {
    doc.text(`NIP. ${settings.principalNip}`, 34, signY + 28);
  }

  const rightX = pageWidth - 85;
  doc.text(`Dicetak, ${formatIndoDate(getTodayISODate())}`, rightX, signY);
  doc.text('Guru Mata Pelajaran', rightX, signY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(teacherName || '........................................', rightX, signY + 23);
  doc.setFont('helvetica', 'normal');
  if (teacherNip) {
    doc.text(`NIP. ${teacherNip}`, rightX, signY + 28);
  }

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}
