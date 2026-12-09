import { PicketDay } from '../types';

export interface BellSlot {
  id: string;
  type: 'lesson' | 'break';
  periodNumber?: number; // 1..9 (Senin-Kamis), 1..7 (Jumat)
  label: string; // Exact Jam Ke value: '1', '2', ..., 'Istirahat 1', 'Istirahat 2', 'Istirahat 3'
  displayLabel: string; // Human-friendly: 'Jam Ke-1', 'Istirahat 1', etc.
  startTime: string; // HH:MM (colon)
  endTime: string; // HH:MM (colon)
  pukul: string; // HH.MM-HH.MM (dot format matching school schedule)
  hasPicketDuty: boolean;
  note?: string;
}

const SENIN_SLOTS: BellSlot[] = [
  { id: 'SEN_1', type: 'lesson', periodNumber: 1, label: '1', displayLabel: 'Jam Ke-1', startTime: '07:00', endTime: '07:40', pukul: '07.00-07.40', hasPicketDuty: true },
  { id: 'SEN_2', type: 'lesson', periodNumber: 2, label: '2', displayLabel: 'Jam Ke-2', startTime: '07:40', endTime: '08:35', pukul: '07.40-08.35', hasPicketDuty: true },
  { id: 'SEN_3', type: 'lesson', periodNumber: 3, label: '3', displayLabel: 'Jam Ke-3', startTime: '08:35', endTime: '09:15', pukul: '08.35-09.15', hasPicketDuty: true },
  { id: 'SEN_BRK1', type: 'break', label: 'Istirahat 1', displayLabel: 'Istirahat 1', startTime: '09:15', endTime: '09:30', pukul: '09.15-09.30', hasPicketDuty: true, note: 'Ada Guru Piket' },
  { id: 'SEN_4', type: 'lesson', periodNumber: 4, label: '4', displayLabel: 'Jam Ke-4', startTime: '09:30', endTime: '10:10', pukul: '09.30-10.10', hasPicketDuty: true },
  { id: 'SEN_5', type: 'lesson', periodNumber: 5, label: '5', displayLabel: 'Jam Ke-5', startTime: '10:10', endTime: '10:50', pukul: '10.10-10.50', hasPicketDuty: true },
  { id: 'SEN_BRK2', type: 'break', label: 'Istirahat 2', displayLabel: 'Istirahat 2', startTime: '10:50', endTime: '11:05', pukul: '10.50-11.05', hasPicketDuty: true, note: 'Ada Guru Piket' },
  { id: 'SEN_6', type: 'lesson', periodNumber: 6, label: '6', displayLabel: 'Jam Ke-6', startTime: '11:05', endTime: '11:45', pukul: '11.05-11.45', hasPicketDuty: true },
  { id: 'SEN_7', type: 'lesson', periodNumber: 7, label: '7', displayLabel: 'Jam Ke-7', startTime: '11:45', endTime: '12:25', pukul: '11.45-12.25', hasPicketDuty: true },
  { id: 'SEN_BRK3', type: 'break', label: 'Istirahat 3', displayLabel: 'Istirahat 3', startTime: '12:25', endTime: '13:25', pukul: '12.25-13.25', hasPicketDuty: true, note: 'Istirahat Siang / ISHOMA' },
  { id: 'SEN_8', type: 'lesson', periodNumber: 8, label: '8', displayLabel: 'Jam Ke-8', startTime: '13:25', endTime: '14:05', pukul: '13.25-14.05', hasPicketDuty: true },
  { id: 'SEN_9', type: 'lesson', periodNumber: 9, label: '9', displayLabel: 'Jam Ke-9', startTime: '14:05', endTime: '14:45', pukul: '14.05-14.45', hasPicketDuty: true },
];

const SELASA_KAMIS_SLOTS: BellSlot[] = [
  { id: 'SK_1', type: 'lesson', periodNumber: 1, label: '1', displayLabel: 'Jam Ke-1', startTime: '07:00', endTime: '07:55', pukul: '07.00-07.55', hasPicketDuty: true },
  { id: 'SK_2', type: 'lesson', periodNumber: 2, label: '2', displayLabel: 'Jam Ke-2', startTime: '07:55', endTime: '08:35', pukul: '07.55-08.35', hasPicketDuty: true },
  { id: 'SK_3', type: 'lesson', periodNumber: 3, label: '3', displayLabel: 'Jam Ke-3', startTime: '08:35', endTime: '09:15', pukul: '08.35-09.15', hasPicketDuty: true },
  { id: 'SK_BRK1', type: 'break', label: 'Istirahat 1', displayLabel: 'Istirahat 1', startTime: '09:15', endTime: '09:30', pukul: '09.15-09.30', hasPicketDuty: true, note: 'Ada Guru Piket' },
  { id: 'SK_4', type: 'lesson', periodNumber: 4, label: '4', displayLabel: 'Jam Ke-4', startTime: '09:30', endTime: '10:10', pukul: '09.30-10.10', hasPicketDuty: true },
  { id: 'SK_5', type: 'lesson', periodNumber: 5, label: '5', displayLabel: 'Jam Ke-5', startTime: '10:10', endTime: '10:50', pukul: '10.10-10.50', hasPicketDuty: true },
  { id: 'SK_BRK2', type: 'break', label: 'Istirahat 2', displayLabel: 'Istirahat 2', startTime: '10:50', endTime: '11:05', pukul: '10.50-11.05', hasPicketDuty: true, note: 'Ada Guru Piket' },
  { id: 'SK_6', type: 'lesson', periodNumber: 6, label: '6', displayLabel: 'Jam Ke-6', startTime: '11:05', endTime: '11:45', pukul: '11.05-11.45', hasPicketDuty: true },
  { id: 'SK_7', type: 'lesson', periodNumber: 7, label: '7', displayLabel: 'Jam Ke-7', startTime: '11:45', endTime: '12:25', pukul: '11.45-12.25', hasPicketDuty: true },
  { id: 'SK_BRK3', type: 'break', label: 'Istirahat 3', displayLabel: 'Istirahat 3', startTime: '12:25', endTime: '13:25', pukul: '12.25-13.25', hasPicketDuty: true, note: 'Istirahat Siang / ISHOMA' },
  { id: 'SK_8', type: 'lesson', periodNumber: 8, label: '8', displayLabel: 'Jam Ke-8', startTime: '13:25', endTime: '14:05', pukul: '13.25-14.05', hasPicketDuty: true },
  { id: 'SK_9', type: 'lesson', periodNumber: 9, label: '9', displayLabel: 'Jam Ke-9', startTime: '14:05', endTime: '14:45', pukul: '14.05-14.45', hasPicketDuty: true },
];

const JUMAT_SLOTS: BellSlot[] = [
  { id: 'JUM_1', type: 'lesson', periodNumber: 1, label: '1', displayLabel: 'Jam Ke-1', startTime: '07:00', endTime: '07:40', pukul: '07.00-07.40', hasPicketDuty: true },
  { id: 'JUM_2', type: 'lesson', periodNumber: 2, label: '2', displayLabel: 'Jam Ke-2', startTime: '07:40', endTime: '08:20', pukul: '07.40-08.20', hasPicketDuty: true },
  { id: 'JUM_3', type: 'lesson', periodNumber: 3, label: '3', displayLabel: 'Jam Ke-3', startTime: '08:20', endTime: '08:50', pukul: '08.20-08.50', hasPicketDuty: true },
  { id: 'JUM_BRK1', type: 'break', label: 'Istirahat 1', displayLabel: 'Istirahat 1', startTime: '08:50', endTime: '09:05', pukul: '08.50-09.05', hasPicketDuty: true, note: 'Ada Guru Piket' },
  { id: 'JUM_4', type: 'lesson', periodNumber: 4, label: '4', displayLabel: 'Jam Ke-4', startTime: '09:05', endTime: '09:45', pukul: '09.05-09.45', hasPicketDuty: true },
  { id: 'JUM_5', type: 'lesson', periodNumber: 5, label: '5', displayLabel: 'Jam Ke-5', startTime: '09:45', endTime: '10:25', pukul: '09.45-10.25', hasPicketDuty: true },
  { id: 'JUM_BRK2', type: 'break', label: 'Istirahat 2', displayLabel: 'Istirahat 2 (Sholat Jumat)', startTime: '10:25', endTime: '13:30', pukul: '10.25-13.30', hasPicketDuty: true, note: 'Istirahat & Sholat Jumat' },
  { id: 'JUM_6', type: 'lesson', periodNumber: 6, label: '6', displayLabel: 'Jam Ke-6', startTime: '13:30', endTime: '14:10', pukul: '13.30-14.10', hasPicketDuty: true },
  { id: 'JUM_7', type: 'lesson', periodNumber: 7, label: '7', displayLabel: 'Jam Ke-7', startTime: '14:10', endTime: '14:50', pukul: '14.10-14.50', hasPicketDuty: true },
];

export const SCHOOL_DAYS: PicketDay[] = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'];

/**
 * Returns the full chronological bell schedule (lessons + breaks) for a given day.
 * - Senin: 9 JP + 3 Istirahat
 * - Selasa–Kamis: 9 JP + 3 Istirahat
 * - Jumat: 7 JP + 2 Istirahat (07.00-10.25 & 13.30-14.50)
 */
export function getBellSlotsForDay(day: string): BellSlot[] {
  const clean = (day || '').trim().toLowerCase();
  if (clean === 'senin') return SENIN_SLOTS;
  if (clean === 'jumat' || clean === 'jumaat') return JUMAT_SLOTS;
  return SELASA_KAMIS_SLOTS;
}

/**
 * Returns only lesson periods for a given day (1..9 on Senin-Kamis, 1..7 on Jumat).
 */
export function getLessonSlotsForDay(day: string): BellSlot[] {
  return getBellSlotsForDay(day).filter((s) => s.type === 'lesson');
}

/**
 * Normalizes a Jam Ke string (e.g., "istirahat 1" -> "Istirahat 1", "Jam Ke-3" -> "3").
 */
export function normalizePicketPeriodLabel(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase().replace(/\s+/g, ' ');

  if (lower.includes('istirahat')) {
    if (lower.includes('3') || lower.includes('tiga') || lower.includes('ketiga') || lower.includes('siang') || lower.includes('ishoma')) {
      return 'Istirahat 3';
    }
    if (lower.includes('2') || lower.includes('dua') || lower.includes('kedua') || lower.includes('jumat') || lower.includes('sholat')) {
      return 'Istirahat 2';
    }
    return 'Istirahat 1';
  }

  const cleaned = trimmed.replace(/^jam\s*ke[-\s]*/i, '').replace(/^jam\s*/i, '').trim();
  return cleaned;
}

/**
 * Finds the matching BellSlot for a given day and period label ('1'..'9' or 'Istirahat 1'..'Istirahat 3').
 */
export function getBellSlotByLabel(day: string, periodLabel: string): BellSlot | undefined {
  const norm = normalizePicketPeriodLabel(periodLabel).toLowerCase();
  if (!norm) return undefined;
  const slots = getBellSlotsForDay(day);
  return slots.find((s) => s.label.toLowerCase() === norm || s.displayLabel.toLowerCase() === norm);
}

/**
 * Returns exact time info for a lesson period number (1..9 on Senin-Kamis, 1..7 on Jumat).
 */
export function getLessonPeriodTime(
  day: string,
  periodNumber: number
): { startTime: string; endTime: string; pukul: string } {
  const slots = getLessonSlotsForDay(day);
  const found = slots.find((s) => s.periodNumber === periodNumber) || slots[0];
  return {
    startTime: found.startTime,
    endTime: found.endTime,
    pukul: found.pukul,
  };
}

/**
 * Formats a Jam Ke label cleanly for UI display:
 * "1" -> "Jam Ke-1", "Istirahat 1" -> "Istirahat 1".
 */
export function formatJamKeDisplay(periodLabel: string): string {
  const norm = normalizePicketPeriodLabel(periodLabel);
  if (!norm) return '-';
  if (norm.toLowerCase().startsWith('istirahat')) return norm;
  return `Jam Ke-${norm}`;
}

/**
 * Returns chronological sort index of a period label on a given day.
 */
export function getSlotSortOrder(day: string, periodLabel: string): number {
  const norm = normalizePicketPeriodLabel(periodLabel).toLowerCase();
  const slots = getBellSlotsForDay(day);
  const idx = slots.findIndex((s) => s.label.toLowerCase() === norm);
  if (idx >= 0) return idx;
  const numMatch = norm.match(/\d+/);
  return numMatch ? parseInt(numMatch[0], 10) * 10 : 999;
}

/**
 * Formats HH:MM to HH.MM dot format (e.g., "07:00" -> "07.00").
 */
export function formatDotTime(t: string): string {
  return (t || '').trim().replace(/:/g, '.');
}
