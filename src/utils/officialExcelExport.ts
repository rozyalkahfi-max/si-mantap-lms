import ExcelJS from 'exceljs';
import { SchoolSettings } from '../types';

export type ExcelThemeColor = 'navy' | 'blue' | 'indigo' | 'rose' | 'emerald';

const THEME_HEADER_ARGB: Record<ExcelThemeColor, string> = {
  navy: 'FF0F172A',
  blue: 'FF1E3A8A',
  indigo: 'FF312E81',
  rose: 'FF881337',
  emerald: 'FF065F46',
};

const THEME_TITLE_BG_ARGB: Record<ExcelThemeColor, string> = {
  navy: 'FFF1F5F9',
  blue: 'FFEFF6FF',
  indigo: 'FFEEF2FF',
  rose: 'FFFFF1F2',
  emerald: 'FFECFDF5',
};

export interface OfficialExcelColumn {
  header: string;
  key: string;
  width?: number;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  wrapText?: boolean;
}

export interface OfficialExcelMetaItem {
  label: string;
  value: string;
}

export interface OfficialExcelExportOptions {
  settings: SchoolSettings;
  sheetName: string;
  filename: string;
  documentTitle: string;
  documentSubtitle?: string;
  metaRows?: OfficialExcelMetaItem[];
  summaryText?: string;
  columns: OfficialExcelColumn[];
  rows: Array<Record<string, string | number | null | undefined>>;
  emptyMessage?: string;
  theme?: ExcelThemeColor;
  orientation?: 'landscape' | 'portrait';
  signature?: {
    leftTitle?: string;
    leftName?: string;
    leftNip?: string;
    rightTitle: string;
    rightName: string;
    rightNip?: string;
  };
}

interface NormalizedExcelImage {
  base64: string;
  extension: 'png' | 'jpeg';
  width: number;
  height: number;
}

const formatIndoToday = (): string => {
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
};

/**
 * Loads any data URL or image URL onto an offscreen canvas and converts it to a crisp PNG
 * along with its natural pixel dimensions so ExcelJS renders both logos sharply with proper aspect ratio.
 */
const loadImageForExcel = (src?: string): Promise<NormalizedExcelImage | null> => {
  return new Promise((resolve) => {
    if (!src || typeof src !== 'string' || !src.trim()) {
      resolve(null);
      return;
    }

    const trimmed = src.trim();

    const fallbackRaw = () => {
      if (/^data:image\/png;base64,/i.test(trimmed)) {
        resolve({ base64: trimmed, extension: 'png', width: 200, height: 200 });
        return;
      }
      if (/^data:image\/jpe?g;base64,/i.test(trimmed)) {
        resolve({ base64: trimmed, extension: 'jpeg', width: 200, height: 200 });
        return;
      }
      resolve(null);
    };

    if (typeof window === 'undefined' || typeof Image === 'undefined') {
      fallbackRaw();
      return;
    }

    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const natW = img.naturalWidth || img.width || 200;
          const natH = img.naturalHeight || img.height || 200;
          const maxDim = 320;
          const scale = Math.min(1, maxDim / Math.max(natW, natH));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(natW * scale));
          canvas.height = Math.max(1, Math.round(natH * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            fallbackRaw();
            return;
          }
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const pngDataUrl = canvas.toDataURL('image/png');
          resolve({
            base64: pngDataUrl,
            extension: 'png',
            width: natW,
            height: natH,
          });
        } catch {
          fallbackRaw();
        }
      };
      img.onerror = () => fallbackRaw();
      img.src = trimmed;
    } catch {
      fallbackRaw();
    }
  });
};

/**
 * Estimates Excel column pixel width from ExcelJS character width.
 */
const excelWidthToPx = (w: number): number => Math.max(36, Math.round(w * 7.2 + 5));

/**
 * Converts a target horizontal pixel offset from the left edge of the sheet
 * into an ExcelJS fractional column coordinate.
 */
const pxToFractionalCol = (targetPx: number, colWidths: number[]): number => {
  let acc = 0;
  for (let i = 0; i < colWidths.length; i++) {
    const colPx = excelWidthToPx(colWidths[i]);
    if (targetPx <= acc + colPx) {
      return i + Math.max(0, (targetPx - acc) / colPx);
    }
    acc += colPx;
  }
  return Math.max(0, colWidths.length - 0.5);
};

const sanitizeSheetName = (name: string): string => {
  const cleaned = (name || 'Laporan')
    .replace(/[\\/*?:[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'Laporan').slice(0, 31);
};

/**
 * Exports an official, executive-styled Excel (.xlsx) report with:
 * - Official 2-Logo Kop Surat (Left: Logo Kabupaten Sukamara, Right: Logo SMP)
 * - Arial Bold Dinas Pendidikan & Kebudayaan / Kabupaten Sukamara / Nama SMP + Jet-Black Address & NPSN
 * - Double bottom Kop Surat border
 * - Centered Document Title & Identity Metadata Strip
 * - Colored header table, zebra rows, crisp borders, auto-wrapped heights
 * - Dual Signature Block (Kepala Sekolah + Pejabat/Guru Pengampu)
 * - Print-ready A4 Fit-to-1-Page-Wide setup
 *
 * NOTE: Strictly for operational submissions (Guru Mapel, Wali Kelas, Guru BK) — NOT Master Data templates.
 */
export async function exportOfficialStyledExcel(options: OfficialExcelExportOptions): Promise<void> {
  const {
    settings,
    sheetName,
    filename,
    documentTitle,
    documentSubtitle,
    metaRows = [],
    summaryText,
    columns,
    rows,
    emptyMessage = 'Belum ada data yang diserahkan pada filter yang dipilih.',
    theme = 'navy',
    orientation = 'landscape',
    signature,
  } = options;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.appName || 'SI MANTAP LMS';
  workbook.created = new Date();
  workbook.modified = new Date();

  const ws = workbook.addWorksheet(sanitizeSheetName(sheetName), {
    views: [{ showGridLines: true }],
    pageSetup: {
      paperSize: 9, // A4
      orientation,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: {
        left: 0.35,
        right: 0.35,
        top: 0.4,
        bottom: 0.4,
        header: 0.2,
        footer: 0.2,
      },
    },
  });

  // Compute smart column widths
  const safeColumns: OfficialExcelColumn[] =
    columns.length > 0 ? columns : [{ header: 'Keterangan', key: 'info', width: 50 }];

  const computedWidths = safeColumns.map((col) => {
    if (col.width && col.width > 0) return col.width;
    let maxLen = col.header.length;
    rows.slice(0, 100).forEach((r) => {
      const val = r[col.key];
      const str = val === null || val === undefined ? '' : String(val);
      const firstLine = str.split('\n')[0] || '';
      if (firstLine.length > maxLen) maxLen = firstLine.length;
    });
    return Math.min(44, Math.max(10, maxLen + 4));
  });

  // Guarantee minimum total pixel width so 2 logos never crowd center Kop Surat text
  const currentTotalPx = computedWidths.reduce((sum, w) => sum + excelWidthToPx(w), 0);
  if (currentTotalPx < 780 && computedWidths.length > 0) {
    const extraChars = Math.ceil((780 - currentTotalPx) / 7.2 / computedWidths.length);
    for (let i = 0; i < computedWidths.length; i++) {
      computedWidths[i] += extraChars;
    }
  }

  ws.columns = safeColumns.map((col, idx) => ({
    key: col.key,
    width: computedWidths[idx],
  }));

  const totalCols = safeColumns.length;
  const totalPx = computedWidths.reduce((sum, w) => sum + excelWidthToPx(w), 0);

  // =========================================================================
  // 1. KOP SURAT RESMI (ROWS 1 - 5) + 2 LOGO (KABUPATEN KIRI & SMP KANAN)
  // =========================================================================
  const addressParts: string[] = [];
  if (settings.address?.trim()) addressParts.push(settings.address.trim());
  if (settings.phone?.trim()) addressParts.push(`Telp: ${settings.phone.trim()}`);
  const addressLine = addressParts.join(' · ');

  const metaParts: string[] = [];
  if (settings.npsn?.trim()) metaParts.push(`NPSN: ${settings.npsn.trim()}`);
  if (settings.accreditation?.trim()) metaParts.push(`Akreditasi: ${settings.accreditation.trim()}`);
  if (settings.email?.trim()) metaParts.push(`Email: ${settings.email.trim()}`);
  const metaLine = metaParts.join(' · ');

  const wrapKopLine = (text: string, maxChars: number): { text: string; lines: number } => {
    const clean = text.trim();
    if (!clean) return { text: ' ', lines: 1 };
    if (clean.length <= maxChars) return { text: clean, lines: 1 };
    const mid = Math.floor(clean.length / 2);
    let splitIdx = -1;
    for (let offset = 0; offset <= 24; offset++) {
      const right = mid + offset;
      const left = mid - offset;
      if (right < clean.length - 8 && (clean[right] === ',' || clean[right] === '·')) {
        splitIdx = right + 1;
        break;
      }
      if (left > 8 && (clean[left] === ',' || clean[left] === '·')) {
        splitIdx = left + 1;
        break;
      }
    }
    if (splitIdx === -1) {
      splitIdx = clean.lastIndexOf(' ', maxChars);
      if (splitIdx <= 0) splitIdx = maxChars;
    }
    const first = clean.slice(0, splitIdx).trim();
    const second = clean.slice(splitIdx).trim();
    if (!second) return { text: first, lines: 1 };
    return { text: `${first}\n${second}`, lines: 2 };
  };

  const wrappedAddress = wrapKopLine(addressLine, 70);
  const wrappedMeta = wrapKopLine(metaLine, 76);

  const kopLines: Array<{ text: string; size: number; bold: boolean; height: number }> = [
    { text: 'DINAS PENDIDIKAN DAN KEBUDAYAAN', size: 13.5, bold: true, height: 21 },
    { text: 'KABUPATEN SUKAMARA', size: 13.5, bold: true, height: 21 },
    { text: (settings.schoolName || 'SMP NEGERI 1 SUKAMARA').toUpperCase(), size: 14.5, bold: true, height: 23 },
    {
      text: wrappedAddress.text,
      size: 9.5,
      bold: false,
      height: wrappedAddress.lines > 1 ? 30 : 18,
    },
    {
      text: wrappedMeta.text,
      size: 9,
      bold: false,
      height: wrappedMeta.lines > 1 ? 28 : 19,
    },
  ];

  kopLines.forEach((line, idx) => {
    const rowNumber = idx + 1;
    ws.mergeCells(rowNumber, 1, rowNumber, totalCols);
    const cell = ws.getCell(rowNumber, 1);
    cell.value = line.text;
    cell.font = {
      name: 'Arial',
      size: line.size,
      bold: line.bold,
      color: { argb: 'FF000000' },
    };
    cell.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: true,
    };
    ws.getRow(rowNumber).height = line.height;
  });

  // Double black border across the bottom of Row 5 (exact Indonesian Kop Surat line)
  for (let c = 1; c <= totalCols; c++) {
    ws.getCell(5, c).border = {
      bottom: { style: 'double', color: { argb: 'FF000000' } },
    };
  }

  // Embed Left Logo (Kabupaten) & Right Logo (SMP)
  const [leftLogo, rightLogo] = await Promise.all([
    loadImageForExcel(settings.logoKabupatenUrl),
    loadImageForExcel(settings.logoPdfSchoolUrl || settings.logoSchoolUrl),
  ]);

  const logoBoxPx = 88;
  const totalHeaderPx = kopLines.reduce((sum, l) => sum + Math.round(l.height * 1.333), 0);

  if (leftLogo) {
    try {
      const scale = Math.min(logoBoxPx / leftLogo.width, logoBoxPx / leftLogo.height);
      const drawW = Math.round(leftLogo.width * scale);
      const drawH = Math.round(leftLogo.height * scale);
      const imgId = workbook.addImage({
        base64: leftLogo.base64,
        extension: leftLogo.extension,
      });
      const leftPadPx = 10 + Math.round((logoBoxPx - drawW) / 2);
      const topRatio = Math.max(0.12, ((totalHeaderPx - drawH) / 2) / (kopLines[0].height * 1.333));
      ws.addImage(imgId, {
        tl: { col: pxToFractionalCol(leftPadPx, computedWidths), row: Math.min(0.6, topRatio) } as ExcelJS.Anchor,
        ext: { width: drawW, height: drawH },
      });
    } catch (err) {
      console.warn('[OfficialExcel] Gagal menyematkan Logo Kabupaten:', err);
    }
  }

  if (rightLogo) {
    try {
      const scale = Math.min(logoBoxPx / rightLogo.width, logoBoxPx / rightLogo.height);
      const drawW = Math.round(rightLogo.width * scale);
      const drawH = Math.round(rightLogo.height * scale);
      const imgId = workbook.addImage({
        base64: rightLogo.base64,
        extension: rightLogo.extension,
      });
      const rightStartPx = Math.max(0, totalPx - 10 - logoBoxPx + Math.round((logoBoxPx - drawW) / 2));
      const topRatio = Math.max(0.12, ((totalHeaderPx - drawH) / 2) / (kopLines[0].height * 1.333));
      ws.addImage(imgId, {
        tl: { col: pxToFractionalCol(rightStartPx, computedWidths), row: Math.min(0.6, topRatio) } as ExcelJS.Anchor,
        ext: { width: drawW, height: drawH },
      });
    } catch (err) {
      console.warn('[OfficialExcel] Gagal menyematkan Logo SMP:', err);
    }
  }

  // =========================================================================
  // 2. JUDUL DOKUMEN & BLOK IDENTITAS LAPORAN
  // =========================================================================
  let cursorRow = 6;
  ws.getRow(cursorRow).height = 8; // Spacer
  cursorRow++;

  // Title Row
  ws.mergeCells(cursorRow, 1, cursorRow, totalCols);
  const titleCell = ws.getCell(cursorRow, 1);
  titleCell.value = documentTitle.toUpperCase();
  titleCell.font = {
    name: 'Arial',
    size: 11.5,
    bold: true,
    color: { argb: 'FF0F172A' },
  };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: THEME_TITLE_BG_ARGB[theme] },
  };
  for (let c = 1; c <= totalCols; c++) {
    ws.getCell(cursorRow, c).border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: c === 1 ? { style: 'thin', color: { argb: 'FFCBD5E1' } } : undefined,
      right: c === totalCols ? { style: 'thin', color: { argb: 'FFCBD5E1' } } : undefined,
    };
  }
  ws.getRow(cursorRow).height = 24;
  cursorRow++;

  // Subtitle Row (Academic Year & Semester)
  ws.mergeCells(cursorRow, 1, cursorRow, totalCols);
  const subCell = ws.getCell(cursorRow, 1);
  subCell.value =
    documentSubtitle ||
    `Tahun Pelajaran ${settings.activeAcademicYear} · Semester ${settings.activeSemester} · Dicetak: ${formatIndoToday()}`;
  subCell.font = {
    name: 'Arial',
    size: 9.5,
    italic: false,
    color: { argb: 'FF334155' },
  };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(cursorRow).height = 18;
  cursorRow++;

  // Identity / Metadata Rows (2 items per row cleanly paired Left & Right)
  if (metaRows.length > 0) {
    const midCol = Math.max(1, Math.floor(totalCols / 2));
    for (let i = 0; i < metaRows.length; i += 2) {
      const leftItem = metaRows[i];
      const rightItem = metaRows[i + 1];

      if (rightItem && totalCols >= 4) {
        ws.mergeCells(cursorRow, 1, cursorRow, midCol);
        ws.mergeCells(cursorRow, midCol + 1, cursorRow, totalCols);

        const leftCell = ws.getCell(cursorRow, 1);
        leftCell.value = `${leftItem.label}: ${leftItem.value}`;
        leftCell.font = { name: 'Arial', size: 9.5, bold: false, color: { argb: 'FF0F172A' } };
        leftCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

        const rightCell = ws.getCell(cursorRow, midCol + 1);
        rightCell.value = `${rightItem.label}: ${rightItem.value}`;
        rightCell.font = { name: 'Arial', size: 9.5, bold: false, color: { argb: 'FF0F172A' } };
        rightCell.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true };
      } else {
        ws.mergeCells(cursorRow, 1, cursorRow, totalCols);
        const fullCell = ws.getCell(cursorRow, 1);
        fullCell.value = rightItem
          ? `${leftItem.label}: ${leftItem.value}   |   ${rightItem.label}: ${rightItem.value}`
          : `${leftItem.label}: ${leftItem.value}`;
        fullCell.font = { name: 'Arial', size: 9.5, bold: false, color: { argb: 'FF0F172A' } };
        fullCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      }

      for (let c = 1; c <= totalCols; c++) {
        ws.getCell(cursorRow, c).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
        ws.getCell(cursorRow, c).border = {
          top: i === 0 ? { style: 'thin', color: { argb: 'FFE2E8F0' } } : undefined,
          bottom: i + 2 >= metaRows.length ? { style: 'thin', color: { argb: 'FFE2E8F0' } } : undefined,
          left: c === 1 ? { style: 'thin', color: { argb: 'FFE2E8F0' } } : undefined,
          right: c === totalCols ? { style: 'thin', color: { argb: 'FFE2E8F0' } } : undefined,
        };
      }
      ws.getRow(cursorRow).height = 19;
      cursorRow++;
    }
  }

  // Optional Executive Summary Strip
  if (summaryText) {
    ws.mergeCells(cursorRow, 1, cursorRow, totalCols);
    const sumCell = ws.getCell(cursorRow, 1);
    sumCell.value = summaryText;
    sumCell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF1E293B' } };
    sumCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    sumCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: THEME_TITLE_BG_ARGB[theme] },
    };
    for (let c = 1; c <= totalCols; c++) {
      ws.getCell(cursorRow, c).border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: c === 1 ? { style: 'thin', color: { argb: 'FFCBD5E1' } } : undefined,
        right: c === totalCols ? { style: 'thin', color: { argb: 'FFCBD5E1' } } : undefined,
      };
    }
    ws.getRow(cursorRow).height = 20;
    cursorRow++;
  }

  // Spacer before table header
  ws.getRow(cursorRow).height = 8;
  cursorRow++;

  // =========================================================================
  // 3. TABEL DATA RESMI (HEADER BERWARNA + ZEBRA STRIPING + BORDER RAPI)
  // =========================================================================
  const tableHeaderRowNum = cursorRow;
  const headerRow = ws.getRow(tableHeaderRowNum);
  headerRow.height = 28;

  safeColumns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.header;
    cell.font = {
      name: 'Arial',
      size: 9.5,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: THEME_HEADER_ARGB[theme] },
    };
    cell.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: THEME_HEADER_ARGB[theme] } },
      bottom: { style: 'medium', color: { argb: 'FF000000' } },
      left: { style: 'thin', color: { argb: 'FF64748B' } },
      right: { style: 'thin', color: { argb: 'FF64748B' } },
    };
  });

  // Repeat table header row automatically when printed across multiple pages
  ws.pageSetup.printTitlesRow = `${tableHeaderRowNum}:${tableHeaderRowNum}`;
  cursorRow++;

  if (rows.length === 0) {
    ws.mergeCells(cursorRow, 1, cursorRow, totalCols);
    const emptyCell = ws.getCell(cursorRow, 1);
    emptyCell.value = emptyMessage;
    emptyCell.font = { name: 'Arial', size: 9.5, italic: true, color: { argb: 'FF64748B' } };
    emptyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    for (let c = 1; c <= totalCols; c++) {
      ws.getCell(cursorRow, c).border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    }
    ws.getRow(cursorRow).height = 26;
    cursorRow++;
  } else {
    rows.forEach((rowObj, rowIdx) => {
      const excelRow = ws.getRow(cursorRow);
      const isAlt = rowIdx % 2 === 1;
      let maxLinesInRow = 1;

      safeColumns.forEach((col, colIdx) => {
        const rawVal = rowObj[col.key];
        const cell = excelRow.getCell(colIdx + 1);
        cell.value = rawVal === null || rawVal === undefined || rawVal === '' ? '-' : rawVal;

        const strVal = String(cell.value);
        const colW = computedWidths[colIdx] || 15;
        const explicitLines = strVal.split('\n');
        const estimatedLines = explicitLines.reduce(
          (acc, ln) => acc + Math.max(1, Math.ceil(ln.length / Math.max(8, colW - 2))),
          0
        );
        if (estimatedLines > maxLinesInRow) maxLinesInRow = estimatedLines;

        cell.font = {
          name: 'Arial',
          size: 9.2,
          bold: Boolean(col.bold),
          color: { argb: 'FF000000' },
        };
        cell.alignment = {
          horizontal: col.align || (colIdx === 0 ? 'center' : 'left'),
          vertical: 'middle',
          wrapText: col.wrapText !== false,
        };
        if (isAlt) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFF8FAFC' },
          };
        }
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
      });

      excelRow.height = Math.min(90, Math.max(20, maxLinesInRow * 14.5 + 5));
      cursorRow++;
    });
  }

  // =========================================================================
  // 4. LEMBAR PENGESAHAN / TANDA TANGAN RESMI (KEPALA SEKOLAH & PEJABAT)
  // =========================================================================
  if (signature) {
    cursorRow += 2;

    const leftStart = 1;
    const leftEnd = Math.max(1, Math.min(totalCols - 1, Math.floor(totalCols * 0.42)));
    const rightStart = Math.max(leftEnd + 1, Math.ceil(totalCols * 0.58));
    const rightEnd = totalCols;

    const writeSignLine = (
      rNum: number,
      leftText: string,
      rightText: string,
      style: { bold?: boolean; underline?: boolean; size?: number } = {}
    ) => {
      if (totalCols >= 3 && rightStart > leftEnd) {
        ws.mergeCells(rNum, leftStart, rNum, leftEnd);
        ws.mergeCells(rNum, rightStart, rNum, rightEnd);

        const lc = ws.getCell(rNum, leftStart);
        lc.value = leftText;
        lc.font = {
          name: 'Arial',
          size: style.size || 9.5,
          bold: Boolean(style.bold),
          underline: Boolean(style.underline),
          color: { argb: 'FF000000' },
        };
        lc.alignment = { horizontal: 'center', vertical: 'middle' };

        const rc = ws.getCell(rNum, rightStart);
        rc.value = rightText;
        rc.font = {
          name: 'Arial',
          size: style.size || 9.5,
          bold: Boolean(style.bold),
          underline: Boolean(style.underline),
          color: { argb: 'FF000000' },
        };
        rc.alignment = { horizontal: 'center', vertical: 'middle' };
      } else {
        ws.mergeCells(rNum, 1, rNum, totalCols);
        const c = ws.getCell(rNum, 1);
        c.value = `${leftText}          |          ${rightText}`;
        c.font = {
          name: 'Arial',
          size: style.size || 9.5,
          bold: Boolean(style.bold),
          color: { argb: 'FF000000' },
        };
        c.alignment = { horizontal: 'center', vertical: 'middle' };
      }
      ws.getRow(rNum).height = 17;
    };

    writeSignLine(cursorRow, 'Mengetahui,', `Sukamara, ${formatIndoToday()}`);
    cursorRow++;
    writeSignLine(cursorRow, signature.leftTitle || 'Kepala Sekolah', signature.rightTitle, { bold: true });
    cursorRow++;

    // Signature space
    ws.getRow(cursorRow).height = 18;
    ws.getRow(cursorRow + 1).height = 18;
    ws.getRow(cursorRow + 2).height = 18;
    cursorRow += 3;

    writeSignLine(
      cursorRow,
      signature.leftName || settings.principalName || '........................................',
      signature.rightName || '........................................',
      { bold: true, underline: true }
    );
    cursorRow++;
    writeSignLine(
      cursorRow,
      `NIP. ${signature.leftNip ?? settings.principalNip ?? '-'}`,
      `NIP. ${signature.rightNip || '-'}`,
      { size: 8.8 }
    );
    cursorRow += 2;
  } else {
    cursorRow += 1;
  }

  // Subtle official document footer
  ws.mergeCells(cursorRow, 1, cursorRow, totalCols);
  const footCell = ws.getCell(cursorRow, 1);
  footCell.value = `Dokumen Resmi ${settings.appName || 'SI MANTAP LMS'} · ${settings.schoolName || 'SMP NEGERI 1 SUKAMARA'} · Dicetak pada ${formatIndoToday()}`;
  footCell.font = { name: 'Arial', size: 8, italic: true, color: { argb: 'FF64748B' } };
  footCell.alignment = { horizontal: 'left', vertical: 'middle' };
  ws.getRow(cursorRow).height = 16;

  // Generate & trigger browser download
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
