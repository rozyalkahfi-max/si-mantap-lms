import { AttendanceSession, ScheduleItem } from '../types';
import { getLessonPeriodTime } from './schoolBellSchedule';
import {
  ConsolidatedScheduleItem,
  consolidateScheduleItems,
  findAttendanceForConsolidated,
} from './scheduleConsolidator';

export type AttendanceWindowStatus =
  | 'submitted'
  | 'ongoing'
  | 'upcoming'
  | 'expired_missed';

export interface AttendanceWindowEvaluation {
  status: AttendanceWindowStatus;
  /** True when targetDate is before today, OR targetDate is today and current clock > schedule endTime */
  isPastDeadline: boolean;
  /** True when lesson time has already passed AND teacher never submitted attendance -> "TIDAK ADA DATA" */
  isExpiredMissed: boolean;
  /** True when teacher input must be locked because lesson period has passed */
  isInputLocked: boolean;
  startTime: string;
  endTime: string;
  remainingMinutes: number | null;
  label: string;
  shortReason: string;
}

export interface EvaluatedScheduleSession {
  schedule: ConsolidatedScheduleItem;
  session?: AttendanceSession;
  evaluation: AttendanceWindowEvaluation;
}

const ID_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

/**
 * Returns local YYYY-MM-DD date string (safe for WIB/WITA/WIT without UTC day-shift bugs).
 */
export function getLocalISODate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Formats local clock time as HH:MM (24-hour).
 */
export function formatClockHHMM(now: Date = new Date()): string {
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

/**
 * Returns Indonesian day name ('Senin'..'Minggu') from Date or YYYY-MM-DD string.
 */
export function getIndonesianDayFromDate(dateOrIso: Date | string): string {
  if (dateOrIso instanceof Date) {
    return ID_DAYS[dateOrIso.getDay()] || 'Senin';
  }
  const clean = (dateOrIso || '').trim().slice(0, 10);
  if (!clean) return 'Senin';
  const parsed = new Date(`${clean}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return 'Senin';
  return ID_DAYS[parsed.getDay()] || 'Senin';
}

/**
 * Parses HH:MM or HH.MM string into total minutes since 00:00. Returns -1 if invalid.
 */
export function parseTimeToMinutes(timeStr?: string): number {
  if (!timeStr) return -1;
  const cleaned = timeStr.trim().replace(/\./g, ':');
  const match = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return -1;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return -1;
  }
  return h * 60 + m;
}

const normalizeHHMM = (timeStr: string): string => {
  const cleaned = timeStr.trim().replace(/\./g, ':');
  const parts = cleaned.split(':');
  if (parts.length !== 2) return cleaned;
  return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}`;
};

/**
 * Resolves exact lesson startTime & endTime from a schedule item,
 * falling back to the school bell schedule if missing or malformed.
 */
export function getScheduleTimeBounds(schedule: {
  day: string;
  period: number;
  startTime?: string;
  endTime?: string;
  rawPeriods?: number[];
}): {
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
} {
  const periods =
    schedule.rawPeriods && schedule.rawPeriods.length > 0
      ? schedule.rawPeriods
      : [schedule.period || 1];
  const minPeriod = Math.min(...periods);
  const maxPeriod = Math.max(...periods);

  const fallbackStart = getLessonPeriodTime(schedule.day, minPeriod).startTime;
  const fallbackEnd = getLessonPeriodTime(schedule.day, maxPeriod).endTime;

  const rawStart = schedule.startTime ? normalizeHHMM(schedule.startTime) : fallbackStart;
  const rawEnd = schedule.endTime ? normalizeHHMM(schedule.endTime) : fallbackEnd;

  let startMinutes = parseTimeToMinutes(rawStart);
  let endMinutes = parseTimeToMinutes(rawEnd);

  let startTime = rawStart;
  let endTime = rawEnd;

  if (startMinutes < 0) {
    startTime = fallbackStart;
    startMinutes = parseTimeToMinutes(fallbackStart);
  }
  if (endMinutes < 0 || endMinutes < startMinutes) {
    endTime = fallbackEnd;
    endMinutes = parseTimeToMinutes(fallbackEnd);
  }

  return {
    startTime,
    endTime,
    startMinutes,
    endMinutes,
  };
}

/**
 * Evaluates whether a lesson's attendance input window is open, ongoing, submitted,
 * or expired/missed ("TIDAK ADA DATA") according to the application clock & school bell schedule.
 */
export function evaluateAttendanceWindow(
  schedule: {
    day: string;
    period: number;
    startTime?: string;
    endTime?: string;
    rawPeriods?: number[];
  },
  targetDateISO: string,
  hasExistingSession: boolean,
  now: Date = new Date()
): AttendanceWindowEvaluation {
  const todayISO = getLocalISODate(now);
  const cleanTarget = (targetDateISO || todayISO).trim().slice(0, 10);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const { startTime, endTime, startMinutes, endMinutes } = getScheduleTimeBounds(schedule);

  let isPastDeadline = false;
  if (cleanTarget < todayISO) {
    isPastDeadline = true;
  } else if (cleanTarget === todayISO && endMinutes >= 0 && nowMinutes > endMinutes) {
    isPastDeadline = true;
  }

  const remainingMinutes =
    cleanTarget === todayISO && endMinutes >= 0 && !isPastDeadline
      ? Math.max(0, endMinutes - nowMinutes)
      : null;

  if (hasExistingSession) {
    return {
      status: 'submitted',
      isPastDeadline,
      isExpiredMissed: false,
      isInputLocked: isPastDeadline,
      startTime,
      endTime,
      remainingMinutes,
      label: 'Sudah Absensi',
      shortReason: isPastDeadline
        ? `Presensi tersimpan (sesi berakhir pukul ${endTime} WIB)`
        : `Presensi tersimpan`,
    };
  }

  if (isPastDeadline) {
    return {
      status: 'expired_missed',
      isPastDeadline: true,
      isExpiredMissed: true,
      isInputLocked: true,
      startTime,
      endTime,
      remainingMinutes: 0,
      label: 'TIDAK ADA DATA',
      shortReason:
        cleanTarget < todayISO
          ? `Tanggal ${cleanTarget} telah berlalu tanpa input presensi (TIDAK ADA DATA)`
          : `Jam pelajaran berakhir pukul ${endTime} WIB — tidak terinput (TIDAK ADA DATA)`,
    };
  }

  const isOngoing =
    cleanTarget === todayISO &&
    startMinutes >= 0 &&
    endMinutes >= 0 &&
    nowMinutes >= startMinutes &&
    nowMinutes <= endMinutes;

  if (isOngoing) {
    return {
      status: 'ongoing',
      isPastDeadline: false,
      isExpiredMissed: false,
      isInputLocked: false,
      startTime,
      endTime,
      remainingMinutes,
      label: 'Sedang Berlangsung',
      shortReason: `Sisa waktu input ${remainingMinutes ?? 0} menit (batas ${endTime} WIB)`,
    };
  }

  return {
    status: 'upcoming',
    isPastDeadline: false,
    isExpiredMissed: false,
    isInputLocked: false,
    startTime,
    endTime,
    remainingMinutes,
    label: 'Menunggu Jadwal',
    shortReason: `Jadwal ${startTime} - ${endTime} WIB (batas input ${endTime} WIB)`,
  };
}

/**
 * Evaluates all consolidated schedules for a given ISO date (and optional classId)
 * against submitted attendanceSessions.
 */
export function evaluateDailySchedules(
  schedules: ScheduleItem[],
  attendanceSessions: AttendanceSession[],
  targetDateISO: string,
  now: Date = new Date(),
  classIdFilter?: string
): EvaluatedScheduleSession[] {
  const dayName = getIndonesianDayFromDate(targetDateISO);
  const cleanClass = classIdFilter ? classIdFilter.trim().toUpperCase() : '';

  const dayRaw = schedules.filter((s) => {
    if ((s.day || '').trim().toLowerCase() !== dayName.toLowerCase()) return false;
    if (cleanClass && (s.classId || '').trim().toUpperCase() !== cleanClass) return false;
    return true;
  });

  const consolidated = consolidateScheduleItems(dayRaw).sort((a, b) => {
    const clsCmp = a.classId.localeCompare(b.classId, undefined, { numeric: true });
    if (clsCmp !== 0) return clsCmp;
    return (a.period || 1) - (b.period || 1);
  });

  return consolidated.map((sch) => {
    const session = findAttendanceForConsolidated(attendanceSessions, sch, targetDateISO);
    const evaluation = evaluateAttendanceWindow(sch, targetDateISO, Boolean(session), now);
    return {
      schedule: sch,
      session,
      evaluation,
    };
  });
}

/**
 * Returns only sessions that have ALREADY PASSED their lesson endTime without any attendance submitted.
 */
export function getExpiredMissedSchedules(
  schedules: ScheduleItem[],
  attendanceSessions: AttendanceSession[],
  targetDateISO: string,
  now: Date = new Date(),
  classIdFilter?: string
): EvaluatedScheduleSession[] {
  return evaluateDailySchedules(schedules, attendanceSessions, targetDateISO, now, classIdFilter).filter(
    (item) => item.evaluation.isExpiredMissed
  );
}
