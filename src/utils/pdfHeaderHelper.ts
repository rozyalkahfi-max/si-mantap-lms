import { jsPDF } from 'jspdf';
import { SchoolSettings } from '../types';

interface ResolvedPdfImage {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
}

/**
 * Safely parses a base64 data URL into a jsPDF-compatible image descriptor.
 */
const resolvePdfImage = (src?: string): ResolvedPdfImage | null => {
  if (!src || typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed.startsWith('data:image/')) return null;

  if (/^data:image\/png;base64,/i.test(trimmed)) {
    return { dataUrl: trimmed, format: 'PNG' };
  }
  if (/^data:image\/(jpe?g);base64,/i.test(trimmed)) {
    return { dataUrl: trimmed, format: 'JPEG' };
  }
  // Fallback for other image data URLs (jsPDF may still handle PNG/JPEG payloads)
  return { dataUrl: trimmed, format: 'PNG' };
};

/**
 * Draws a logo centered inside a square bounding box (boxX, boxY, boxSize x boxSize)
 * while preserving the image's natural aspect ratio.
 */
const drawCenteredLogo = (
  doc: jsPDF,
  src: string | undefined,
  boxX: number,
  boxY: number,
  boxSize: number
): boolean => {
  const img = resolvePdfImage(src);
  if (!img) return false;

  try {
    let drawW = boxSize;
    let drawH = boxSize;

    try {
      const props = doc.getImageProperties(img.dataUrl);
      if (props && props.width > 0 && props.height > 0) {
        const scale = Math.min(boxSize / props.width, boxSize / props.height);
        drawW = props.width * scale;
        drawH = props.height * scale;
      }
    } catch {
      // Keep square fallback dimensions if image properties cannot be read
    }

    const drawX = boxX + (boxSize - drawW) / 2;
    const drawY = boxY + (boxSize - drawH) / 2;
    doc.addImage(img.dataUrl, img.format, drawX, drawY, drawW, drawH, undefined, 'FAST');
    return true;
  } catch (err) {
    console.warn('[PDF Header] Gagal menyematkan logo ke PDF:', err);
    return false;
  }
};

export interface DrawPdfKopOptions {
  marginX?: number;
  startY?: number;
}

/**
 * Draws the official 2-logo Kop Surat for all PDF documents:
 * - Left  : Logo Kabupaten (settings.logoKabupatenUrl)
 * - Right : Logo SMP / Sekolah (settings.logoPdfSchoolUrl || settings.logoSchoolUrl)
 * - Center:
 *     DINAS PENDIDIKAN DAN KEBUDAYAAN
 *     KABUPATEN SUKAMARA
 *     <NAMA SMP>
 *     <Alamat & Telp>
 *     <NPSN · Akreditasi · Email>
 *
 * Returns the Y coordinate (in mm) right below the double Kop Surat border.
 */
export const drawOfficialPdfHeader = (
  doc: jsPDF,
  settings: SchoolSettings,
  options: DrawPdfKopOptions = {}
): number => {
  const pageWidth = doc.internal.pageSize.getWidth();
  const isLandscape = pageWidth > 230;
  const marginX = options.marginX ?? 14;
  const startY = options.startY ?? 11;

  const logoSize = isLandscape ? 25 : 24;
  const centerX = pageWidth / 2;
  const textMaxWidth = pageWidth - (marginX + logoSize + 6) * 2;

  type HeaderBlock = {
    lines: string[];
    fontStyle: 'bold' | 'normal';
    fontSize: number;
    lineHeight: number;
    gapAfter: number;
  };

  const blocks: HeaderBlock[] = [];

  const pushBlock = (
    text: string,
    fontStyle: 'bold' | 'normal',
    fontSize: number,
    lineHeight: number,
    gapAfter: number
  ) => {
    const clean = text.trim();
    if (!clean) return;
    doc.setFont('helvetica', fontStyle);
    doc.setFontSize(fontSize);
    const wrapped = doc.splitTextToSize(clean, textMaxWidth) as string[];
    blocks.push({
      lines: wrapped.length > 0 ? wrapped : [clean],
      fontStyle,
      fontSize,
      lineHeight,
      gapAfter,
    });
  };

  // Baris 1 (Wajib): DINAS PENDIDIKAN DAN KEBUDAYAAN — ukuran seimbang dengan nama SMP
  pushBlock(
    'DINAS PENDIDIKAN DAN KEBUDAYAAN',
    'bold',
    isLandscape ? 13.5 : 12.5,
    isLandscape ? 5.8 : 5.4,
    isLandscape ? 1.1 : 1.0
  );

  // Baris 2 (Wajib): KABUPATEN SUKAMARA — ukuran seimbang dengan nama SMP
  pushBlock(
    'KABUPATEN SUKAMARA',
    'bold',
    isLandscape ? 13.5 : 12.5,
    isLandscape ? 5.8 : 5.4,
    isLandscape ? 1.3 : 1.2
  );

  // Baris 3: Nama SMP seperti sebelumnya
  pushBlock(
    (settings.schoolName || 'SMP NEGERI 1 SUKAMARA').toUpperCase(),
    'bold',
    isLandscape ? 14.5 : 13.5,
    isLandscape ? 6.2 : 5.8,
    isLandscape ? 2.0 : 1.8
  );

  // Baris 4: Jalan / Alamat & Telp — hitam pekat, otomatis hitung jumlah baris agar tidak tabrakan
  const addressParts: string[] = [];
  if (settings.address?.trim()) addressParts.push(settings.address.trim());
  if (settings.phone?.trim()) addressParts.push(`Telp: ${settings.phone.trim()}`);
  if (addressParts.length > 0) {
    pushBlock(
      addressParts.join(' · '),
      'normal',
      isLandscape ? 9.2 : 8.5,
      isLandscape ? 4.4 : 4.1,
      isLandscape ? 1.2 : 1.1
    );
  }

  // Baris 5: NPSN · Akreditasi · Email — hitam pekat, otomatis hitung jumlah baris
  const metaParts: string[] = [];
  if (settings.npsn?.trim()) metaParts.push(`NPSN: ${settings.npsn.trim()}`);
  if (settings.accreditation?.trim()) metaParts.push(`Akreditasi: ${settings.accreditation.trim()}`);
  if (settings.email?.trim()) metaParts.push(`Email: ${settings.email.trim()}`);
  if (metaParts.length > 0) {
    pushBlock(
      metaParts.join(' · '),
      'normal',
      isLandscape ? 8.8 : 8.2,
      isLandscape ? 4.2 : 3.9,
      0
    );
  }

  // Hitung total tinggi teks aktual agar kedua logo persis di tengah secara vertikal
  const totalTextHeight = blocks.reduce((sum, blk, idx) => {
    const h = blk.lines.length * blk.lineHeight;
    return sum + h + (idx < blocks.length - 1 ? blk.gapAfter : 0);
  }, 0);

  const headerContentHeight = Math.max(totalTextHeight, logoSize);
  const logoY = startY + (headerContentHeight - logoSize) / 2;

  // 1. Logo Sebelah Kiri: Logo Kabupaten
  const leftLogoSrc = settings.logoKabupatenUrl;
  drawCenteredLogo(doc, leftLogoSrc, marginX + 1, logoY, logoSize);

  // 2. Logo Sebelah Kanan: Logo SMP (khusus cetak PDF, fallback ke Logo Resmi Sekolah)
  const rightLogoSrc = settings.logoPdfSchoolUrl || settings.logoSchoolUrl;
  drawCenteredLogo(doc, rightLogoSrc, pageWidth - marginX - logoSize - 1, logoY, logoSize);

  // 3. Render seluruh teks Kop Surat secara rapi (warna hitam pekat #000000)
  doc.setTextColor(0, 0, 0);
  let cursorY = startY + (headerContentHeight - totalTextHeight) / 2;

  blocks.forEach((blk, blkIdx) => {
    doc.setFont('helvetica', blk.fontStyle);
    doc.setFontSize(blk.fontSize);
    doc.setTextColor(0, 0, 0);

    // Baseline baris pertama dihitung proporsional terhadap ukuran font
    const ascentOffset = blk.fontSize * 0.31;
    blk.lines.forEach((line, lineIdx) => {
      const baselineY = cursorY + ascentOffset + lineIdx * blk.lineHeight;
      doc.text(line, centerX, baselineY, { align: 'center' });
    });

    cursorY += blk.lines.length * blk.lineHeight;
    if (blkIdx < blocks.length - 1) {
      cursorY += blk.gapAfter;
    }
  });

  // 4. Garis Ganda Kop Surat Resmi (Hitam Pekat) dengan jarak lega dari baris terakhir
  const borderY = startY + headerContentHeight + 3.2;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.9);
  doc.line(marginX, borderY, pageWidth - marginX, borderY);
  doc.setLineWidth(0.3);
  doc.line(marginX, borderY + 1.3, pageWidth - marginX, borderY + 1.3);

  return borderY + 1.3;
};
