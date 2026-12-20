import { ScheduleItem, AttendanceSession } from '../types';
import { getLessonPeriodTime } from './schoolBellSchedule';

export interface ConsolidatedScheduleItem extends ScheduleItem {
  allScheduleIds: string[]; // List of original ScheduleItem IDs merged together
  periodDisplay: string;    // e.g. "Jam Ke-1" or "Jam Ke-1 s/d 2"
  periodCount: number;      // e.g. 2
  rawPeriods: number[];     // e.g. [1, 2]
  timeDisplay: string;      // e.g. "07:00 - 08:35"
}

/**
 * Consolidates contiguous teaching periods for the same class + same subject + same day + same teacher
 * into a single unified session (e.g. 07:00 - 08:35, Jam Ke-1 s/d 2).
 */
export function consolidateScheduleItems(items: ScheduleItem[]): ConsolidatedScheduleItem[] {
  if (!items || items.length === 0) return [];

  // Group by day to process day-by-day in sequence
  const dayGroups: Record<string, ScheduleItem[]> = {};

  items.forEach((item) => {
    const day = item.day || 'Senin';
    if (!dayGroups[day]) dayGroups[day] = [];
    dayGroups[day].push(item);
  });

  const consolidated: ConsolidatedScheduleItem[] = [];

  const dayOrder = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

  dayOrder.forEach((day) => {
    const dayItems = dayGroups[day];
    if (!dayItems || dayItems.length === 0) return;

    // Group first by (classId + subject + teacher) so parallel schedules at identical periods
    // (e.g. Guru Agama teaching 7F & 7G simultaneously Jam 1-3) consolidate into clean multi-JP blocks
    const groupMap = new Map<string, ScheduleItem[]>();
    dayItems.forEach((item) => {
      const clsKey = (item.classId || '').trim().toUpperCase();
      const subKey = (item.subjectCode || item.subjectName || '').trim().toUpperCase();
      const rawName = (item.teacherName || '').trim().toLowerCase();
      const hasRealName =
        Boolean(rawName) && !/^guru\s+g?\d+$/i.test(rawName) && !/^g\d+$/i.test(rawName);
      const teacherKey = hasRealName
        ? rawName
        : (item.teacherCode || rawName || '').trim().toUpperCase();
      const bucketKey = `${clsKey}::${subKey}::${teacherKey}`;
      const arr = groupMap.get(bucketKey) || [];
      arr.push(item);
      groupMap.set(bucketKey, arr);
    });

    const dayConsolidated: ConsolidatedScheduleItem[] = [];

    groupMap.forEach((bucket) => {
      const sorted = [...bucket].sort((a, b) => {
        const pDiff = (a.period || 1) - (b.period || 1);
        if (pDiff !== 0) return pDiff;
        return (a.startTime || '').localeCompare(b.startTime || '');
      });

      let current: ConsolidatedScheduleItem | null = null;

      sorted.forEach((item) => {
        const fallbackSlot = getLessonPeriodTime(day, item.period || 1);
        const rawStart = (item.startTime || fallbackSlot.startTime || '07:00').trim().replace('.', ':');
        const rawEnd = (item.endTime || fallbackSlot.endTime || '07:40').trim().replace('.', ':');
        const itemStart = rawStart.length === 4 ? `0${rawStart}` : rawStart;
        const itemEnd = rawEnd.length === 4 ? `0${rawEnd}` : rawEnd;

        if (!current) {
          current = {
            ...item,
            startTime: itemStart,
            endTime: itemEnd,
            timeDisplay: `${itemStart} - ${itemEnd}`,
            allScheduleIds: [item.id],
            periodDisplay: `Jam Ke-${item.period}`,
            periodCount: 1,
            rawPeriods: [item.period],
          };
          return;
        }

        const lastPeriod = current.rawPeriods[current.rawPeriods.length - 1];
        const isSequentialPeriod = item.period === lastPeriod + 1;
        const isAdjacentTime =
          current.endTime.replace(/[:.]/g, '') === itemStart.replace(/[:.]/g, '');
        const isContiguous =
          isSequentialPeriod || isAdjacentTime || Math.abs(item.period - lastPeriod) <= 1;

        if (isContiguous) {
          current.allScheduleIds.push(item.id);
          if (!current.rawPeriods.includes(item.period)) {
            current.rawPeriods.push(item.period);
          }
          current.endTime = itemEnd;
          current.timeDisplay = `${current.startTime} - ${itemEnd}`;
          current.periodCount = current.rawPeriods.length;
          const minP = Math.min(...current.rawPeriods);
          const maxP = Math.max(...current.rawPeriods);
          current.periodDisplay = minP === maxP ? `Jam Ke-${minP}` : `Jam Ke-${minP} s/d ${maxP}`;
        } else {
          dayConsolidated.push(current);
          current = {
            ...item,
            startTime: itemStart,
            endTime: itemEnd,
            timeDisplay: `${itemStart} - ${itemEnd}`,
            allScheduleIds: [item.id],
            periodDisplay: `Jam Ke-${item.period}`,
            periodCount: 1,
            rawPeriods: [item.period],
          };
        }
      });

      if (current) {
        dayConsolidated.push(current);
      }
    });

    dayConsolidated.sort((a, b) => {
      const pDiff = (a.period || 1) - (b.period || 1);
      if (pDiff !== 0) return pDiff;
      return (a.classId || '').localeCompare(b.classId || '', undefined, { numeric: true });
    });

    consolidated.push(...dayConsolidated);
  });

  return consolidated;
}

/**
 * Filter and consolidate schedules for a specific teacher.
 */
export function getTeacherConsolidatedSchedules(
  schedules: ScheduleItem[],
  teacherCode?: string,
  teacherName?: string
): ConsolidatedScheduleItem[] {
  const cleanTargetName = (teacherName || '').trim().toLowerCase();
  const cleanTargetCode = (teacherCode || '').trim().toLowerCase();

  const teacherSchedules = schedules.filter((s) => {
    const sName = (s.teacherName || '').trim().toLowerCase();
    const sCode = (s.teacherCode || '').trim().toLowerCase();
    const hasRealScheduleName = Boolean(sName) && !/^guru\s+g?\d+$/i.test(sName) && !/^g\d+$/i.test(sName);

    if (hasRealScheduleName && cleanTargetName) {
      return sName === cleanTargetName;
    }
    if (cleanTargetCode && sCode && sCode === cleanTargetCode) {
      return true;
    }
    return false;
  });

  return consolidateScheduleItems(teacherSchedules);
}

/**
 * Checks if a consolidated schedule item has already had KBM journal submitted for a given date.
 * Ignores Wali Kelas daily attendance records (WALAS_DAILY_*).
 */
export function findAttendanceForConsolidated(
  sessions: AttendanceSession[],
  item: ConsolidatedScheduleItem,
  date: string
): AttendanceSession | undefined {
  return sessions.find(
    (ses) =>
      ses.sessionKind !== 'walas_daily' &&
      !(ses.scheduleId || '').startsWith('WALAS_DAILY_') &&
      ses.subjectCode !== 'ABSEN_WALAS' &&
      ses.date === date &&
      (ses.scheduleId === item.id ||
        item.allScheduleIds.includes(ses.scheduleId) ||
        (ses.classId === item.classId &&
          ses.subjectCode === item.subjectCode &&
          ses.period === item.period))
  );
}
