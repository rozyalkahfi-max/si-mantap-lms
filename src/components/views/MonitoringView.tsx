import React, { useState, useMemo, useEffect } from 'react';
import {
  Clock,
  CheckCircle2,
  AlertTriangle,
  Bell,
  Search,
  LayoutGrid,
  List,
  DoorClosed,
  Send,
  Layers,
  ChevronRight,
  Lock,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { getTeacherSchedules, normalizePersonName } from '../../utils/teacherScheduleHelper';
import {
  ConsolidatedScheduleItem,
  consolidateScheduleItems,
  findAttendanceForConsolidated,
} from '../../utils/scheduleConsolidator';
import {
  evaluateAttendanceWindow,
  formatClockHHMM,
  getIndonesianDayFromDate,
  getLocalISODate,
} from '../../utils/attendanceDeadlineHelper';

const extractGradeFromClassId = (
  classId: string,
  fallbackLevel?: string | number
): '7' | '8' | '9' | 'OTHER' => {
  const clean = (classId || '').trim().toUpperCase();
  if (clean.startsWith('7') || (clean.startsWith('VII') && !clean.startsWith('VIII'))) return '7';
  if (clean.startsWith('8') || clean.startsWith('VIII')) return '8';
  if (clean.startsWith('9') || clean.startsWith('IX')) return '9';
  const lvl = String(fallbackLevel || '').trim().toUpperCase();
  if (lvl === '7' || lvl === 'VII') return '7';
  if (lvl === '8' || lvl === 'VIII') return '8';
  if (lvl === '9' || lvl === 'IX') return '9';
  return 'OTHER';
};

export const MonitoringView: React.FC = () => {
  const { schedules, classes, attendanceSessions, teachers, addNotification } = useSchool();
  const { activeRole, currentUser } = useAuth();
  const isGuru = activeRole === 'guru_mapel';

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);

  const today = getLocalISODate(now);
  const currentClockLabel = formatClockHHMM(now);
  const actualTodayDayName = getIndonesianDayFromDate(now);
  const defaultDay = actualTodayDayName === 'Minggu' ? 'Senin' : actualTodayDayName;

  const [gradeFilter, setGradeFilter] = useState<'ALL' | '7' | '8' | '9'>('ALL');
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'classes' | 'sessions'>(isGuru ? 'sessions' : 'classes');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedDay, setSelectedDay] = useState<string>(defaultDay);
  const [notifiedSessions, setNotifiedSessions] = useState<Record<string, string>>({});
  const [notificationToast, setNotificationToast] = useState<string | null>(null);

  const isViewingToday = selectedDay === actualTodayDayName;

  // Scope base schedules strictly by role (Guru Mapel sees only their own schedules)
  const scopedSchedules = useMemo(() => {
    if (isGuru) {
      return getTeacherSchedules(schedules, currentUser, teachers);
    }
    return schedules;
  }, [isGuru, schedules, currentUser, teachers]);

  // All distinct classes sorted naturally (combining Master Classes + Schedule classIds)
  const allClassRooms = useMemo(() => {
    const map = new Map<
      string,
      { classId: string; grade: '7' | '8' | '9' | 'OTHER'; homeroomTeacherName?: string }
    >();
    classes.forEach((c) => {
      const cid = c.classId.toUpperCase();
      map.set(cid, {
        classId: cid,
        grade: extractGradeFromClassId(cid, c.gradeLevel),
        homeroomTeacherName: c.homeroomTeacherName,
      });
    });
    scopedSchedules.forEach((s) => {
      const cid = s.classId.toUpperCase();
      if (!map.has(cid)) {
        map.set(cid, {
          classId: cid,
          grade: extractGradeFromClassId(cid),
        });
      }
    });
    return Array.from(map.values()).sort((a, b) =>
      a.classId.localeCompare(b.classId, undefined, { numeric: true })
    );
  }, [classes, scopedSchedules]);

  // Class counts per grade for clean filter tabs
  const gradeCounts = useMemo(() => {
    return {
      ALL: allClassRooms.length,
      '7': allClassRooms.filter((c) => c.grade === '7').length,
      '8': allClassRooms.filter((c) => c.grade === '8').length,
      '9': allClassRooms.filter((c) => c.grade === '9').length,
    };
  }, [allClassRooms]);

  // Classes matching active grade filter
  const gradeFilteredClasses = useMemo(() => {
    if (gradeFilter === 'ALL') return allClassRooms;
    return allClassRooms.filter((c) => c.grade === gradeFilter);
  }, [allClassRooms, gradeFilter]);

  const todaysSchedules = useMemo(() => {
    const dayRaw = scopedSchedules.filter((s) => {
      if (s.day !== selectedDay) return false;
      if (!isGuru && gradeFilter !== 'ALL') {
        const g = extractGradeFromClassId(s.classId);
        if (g !== gradeFilter) return false;
      }
      if (!isGuru && selectedClassFilter !== 'ALL') {
        if (s.classId.toUpperCase() !== selectedClassFilter.toUpperCase()) return false;
      }
      return true;
    });

    return consolidateScheduleItems(dayRaw).sort((a, b) => {
      const clsCmp = a.classId.localeCompare(b.classId, undefined, { numeric: true });
      if (clsCmp !== 0) return clsCmp;
      return a.period - b.period;
    });
  }, [scopedSchedules, selectedDay, isGuru, gradeFilter, selectedClassFilter]);

  const visibleRows = useMemo(() => {
    return todaysSchedules.map((sch) => {
      const ses = isViewingToday
        ? findAttendanceForConsolidated(attendanceSessions, sch, today)
        : undefined;
      const isCompleted = Boolean(ses);

      // Only evaluate deadline expiration against live clock when viewing today's actual weekday
      const evaluation = evaluateAttendanceWindow(
        sch,
        isViewingToday ? today : '9999-12-31',
        isCompleted,
        now
      );

      let statusType: 'completed' | 'ongoing' | 'missed' | 'upcoming' = 'upcoming';
      if (evaluation.status === 'submitted') statusType = 'completed';
      else if (evaluation.status === 'ongoing') statusType = 'ongoing';
      else if (evaluation.status === 'expired_missed') statusType = 'missed';

      return {
        schedule: sch,
        session: ses,
        evaluation,
        statusType,
        isCompleted,
      };
    });
  }, [todaysSchedules, attendanceSessions, today, isViewingToday, now]);

  const filteredRows = useMemo(() => {
    return visibleRows.filter((r) => {
      if (filterStatus !== 'ALL' && r.statusType !== filterStatus) return false;
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        return (
          r.schedule.classId.toLowerCase().includes(term) ||
          r.schedule.teacherName.toLowerCase().includes(term) ||
          r.schedule.subjectName.toLowerCase().includes(term)
        );
      }
      return true;
    });
  }, [visibleRows, filterStatus, searchTerm]);

  // Per-class executive cards for Principal & Admin (keeps all classes super clean and scannable)
  const classSummaries = useMemo(() => {
    const classPool =
      selectedClassFilter !== 'ALL'
        ? gradeFilteredClasses.filter((c) => c.classId === selectedClassFilter)
        : gradeFilteredClasses;

    return classPool
      .map((cls) => {
        const rows = visibleRows.filter(
          (r) => r.schedule.classId.toUpperCase() === cls.classId.toUpperCase()
        );
        const total = rows.length;
        const completed = rows.filter((r) => r.statusType === 'completed').length;
        const ongoing = rows.filter((r) => r.statusType === 'ongoing');
        const missed = rows.filter((r) => r.statusType === 'missed');
        const upcoming = rows.filter((r) => r.statusType === 'upcoming');

        // Pick primary focus session: missed (TIDAK ADA DATA) first, then ongoing, then upcoming, then latest completed
        const focusRow = missed[0] || ongoing[0] || upcoming[0] || rows[rows.length - 1] || null;

        let classStatus: 'completed' | 'ongoing' | 'missed' | 'upcoming' | 'empty' = 'empty';
        if (total === 0) classStatus = 'empty';
        else if (missed.length > 0) classStatus = 'missed';
        else if (ongoing.length > 0) classStatus = 'ongoing';
        else if (completed === total) classStatus = 'completed';
        else classStatus = 'upcoming';

        return {
          ...cls,
          rows,
          total,
          completed,
          ongoingCount: ongoing.length,
          missedCount: missed.length,
          upcomingCount: upcoming.length,
          focusRow,
          classStatus,
        };
      })
      .filter((item) => {
        if (filterStatus !== 'ALL' && item.classStatus !== filterStatus) return false;
        if (searchTerm.trim()) {
          const q = searchTerm.toLowerCase();
          return (
            item.classId.toLowerCase().includes(q) ||
            (item.homeroomTeacherName || '').toLowerCase().includes(q) ||
            item.rows.some(
              (r) =>
                r.schedule.teacherName.toLowerCase().includes(q) ||
                r.schedule.subjectName.toLowerCase().includes(q)
            )
          );
        }
        return true;
      });
  }, [gradeFilteredClasses, selectedClassFilter, visibleRows, filterStatus, searchTerm]);

  // Integrated Principal -> Subject Teacher warning dispatch (reaches teacher account + Chrome mobile notification)
  const handleSendReminder = (schedule: ConsolidatedScheduleItem, isMissed?: boolean) => {
    const normTarget = normalizePersonName(schedule.teacherName || '');
    const matchedTeacher =
      teachers.find(
        (t) =>
          (schedule.teacherCode &&
            t.teacherCode &&
            t.teacherCode.trim().toLowerCase() === schedule.teacherCode.trim().toLowerCase()) ||
          (normTarget.length >= 3 && normalizePersonName(t.name) === normTarget)
      ) || null;

    const resolvedName = matchedTeacher?.name || schedule.teacherName;
    const resolvedCode = matchedTeacher?.teacherCode || schedule.teacherCode || '';
    const resolvedUsername = matchedTeacher?.username || '';
    const senderLabel = currentUser?.name
      ? `${currentUser.name} (${activeRole === 'kepala_sekolah' ? 'Kepala Sekolah' : 'Admin'})`
      : 'Kepala Sekolah';

    const key = `${schedule.id}_${schedule.classId}`;
    const sentAt = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    setNotifiedSessions((prev) => ({ ...prev, [key]: sentAt }));

    const title = isMissed
      ? `Teguran Kepala Sekolah (TIDAK ADA DATA): Kelas ${schedule.classId} (${schedule.periodDisplay})`
      : `Peringatan Kepala Sekolah: Kelas ${schedule.classId} (${schedule.periodDisplay})`;

    const message = isMissed
      ? `Yth. ${resolvedName}, sesi mapel ${schedule.subjectName} di Kelas ${schedule.classId} (${schedule.periodDisplay}, ${schedule.startTime}-${schedule.endTime} WIB) telah melewati jam pelajaran tanpa input presensi dan terbaca TIDAK ADA DATA pada pemantauan Kepala Sekolah & Absensi Kelas.`
      : `Yth. ${resolvedName}, mohon segera masuk ke Kelas ${schedule.classId} dan melengkapi presensi serta jurnal KBM mapel ${schedule.subjectName} (${schedule.startTime}-${schedule.endTime} WIB) sebelum batas jam pelajaran berakhir.`;

    addNotification({
      title,
      message,
      type: 'warning',
      targetRoles: ['guru_mapel', 'wali_kelas', 'guru_bk'],
      targetClassId: schedule.classId,
      targetTeacherCode: resolvedCode || undefined,
      targetTeacherUsername: resolvedUsername || undefined,
      targetTeacherName: resolvedName,
      senderName: senderLabel,
      urgent: true,
      actionLink: 'attendance',
    });

    setNotificationToast(
      `Peringatan terkirim ke akun ${resolvedName}${resolvedUsername ? ` (@${resolvedUsername})` : ''} — notifikasi langsung tampil di aplikasi & Google Chrome HP guru.`
    );
    setTimeout(() => setNotificationToast(null), 5000);
  };

  // Counters strictly computed from visibleRows
  const completedCount = visibleRows.filter((r) => r.statusType === 'completed').length;
  const ongoingCount = visibleRows.filter((r) => r.statusType === 'ongoing').length;
  const missedCount = visibleRows.filter((r) => r.statusType === 'missed').length;
  const upcomingCount = visibleRows.filter((r) => r.statusType === 'upcoming').length;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            {isGuru
              ? 'Riwayat Pembelajaran & Sesi Kelas Saya'
              : 'Monitoring Kelas Hari Ini'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isGuru
              ? 'Menampilkan status pengisian presensi dan sesi yang melewati jam pelajaran (TIDAK ADA DATA)'
              : 'Pantau seluruh kelas secara real-time, deteksi otomatis sesi lewat jam tanpa input (TIDAK ADA DATA), dan kirim peringatan langsung ke HP guru mapel.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
          <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700">
            Tanggal: <strong className="text-slate-900">{today}</strong>
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-blue-600" />
            <span>Jam Aplikasi: <strong>{currentClockLabel} WIB</strong></span>
          </span>
        </div>
      </div>

      {notificationToast && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs flex items-center justify-between gap-2 shadow-xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-medium">{notificationToast}</span>
          </div>
          <button
            onClick={() => setNotificationToast(null)}
            className="text-emerald-700 font-bold hover:text-emerald-950 text-xs px-2 cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {/* Principal / Admin Alert Banner for Expired Unsubmitted Attendance (TIDAK ADA DATA) */}
      {isViewingToday && missedCount > 0 && (
        <div className="p-3.5 bg-rose-50 border border-rose-300 text-rose-900 rounded-xl text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-rose-950">
                Terdeteksi {missedCount} Sesi Lewat Jam Pelajaran — Status: TIDAK ADA DATA
              </p>
              <p className="text-[11px] text-rose-800 mt-0.5">
                {isGuru
                  ? 'Sesi yang melewati jam pelajaran sudah terkunci otomatis dan terbaca TIDAK ADA DATA di absensi kelas serta terpantau oleh Kepala Sekolah.'
                  : 'Input presensi pada akun guru pengampu sudah dikunci otomatis karena melewati jam pelajaran. Data absensi kelas terbaca TIDAK ADA DATA.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFilterStatus(filterStatus === 'missed' ? 'ALL' : 'missed')}
            className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold shrink-0 cursor-pointer"
          >
            {filterStatus === 'missed' ? 'Tampilkan Semua' : `Filter ${missedCount} TIDAK ADA DATA`}
          </button>
        </div>
      )}

      {/* Principal / Admin Grade Level Selector (Semua Kelas | Kelas 7 | Kelas 8 | Kelas 9) */}
      {!isGuru && (
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-blue-600" />
                <span>Tingkat Rombel:</span>
              </span>
              {(
                [
                  { id: 'ALL', label: 'Semua Kelas', count: gradeCounts.ALL },
                  { id: '7', label: 'Kelas 7', count: gradeCounts['7'] },
                  { id: '8', label: 'Kelas 8', count: gradeCounts['8'] },
                  { id: '9', label: 'Kelas 9', count: gradeCounts['9'] },
                ] as const
              ).map((tab) => {
                const active = gradeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setGradeFilter(tab.id);
                      setSelectedClassFilter('ALL');
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-slate-900 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded text-[10px] font-mono tabular-nums ${
                        active ? 'bg-slate-700 text-slate-100' : 'bg-white text-slate-600'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedClassFilter}
                onChange={(e) => setSelectedClassFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 font-semibold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="ALL">
                  Semua Rombel {gradeFilter === 'ALL' ? '' : `Kelas ${gradeFilter}`} (
                  {gradeFilteredClasses.length})
                </option>
                {gradeFilteredClasses.map((c) => (
                  <option key={c.classId} value={c.classId}>
                    Kelas {c.classId}
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center bg-slate-100 border border-slate-200 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('classes')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                    viewMode === 'classes'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Per Kelas</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('sessions')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                    viewMode === 'sessions'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>Detail Sesi</span>
                </button>
              </div>
            </div>
          </div>

          {/* Day Selector */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100">
            {['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'].map((day) => {
              const dayRaw = scopedSchedules.filter((s) => {
                if (s.day !== day) return false;
                if (gradeFilter !== 'ALL' && extractGradeFromClassId(s.classId) !== gradeFilter)
                  return false;
                return true;
              });
              const count = consolidateScheduleItems(dayRaw).length;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => setSelectedDay(day)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    selectedDay === day
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {day} {day === actualTodayDayName ? '• Hari Ini' : ''}{' '}
                  <span className="font-mono opacity-80">({count})</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Day Selector for Guru Mapel */}
      {isGuru && (
        <div className="flex flex-wrap items-center gap-1.5">
          {['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'].map((day) => {
            const count = consolidateScheduleItems(
              scopedSchedules.filter((s) => s.day === day)
            ).length;
            return (
              <button
                key={day}
                type="button"
                onClick={() => setSelectedDay(day)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  selectedDay === day
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {day} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* 4-State Status Counters Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          onClick={() => setFilterStatus(filterStatus === 'completed' ? 'ALL' : 'completed')}
          className={`p-4 rounded-xl border transition-colors cursor-pointer ${
            filterStatus === 'completed'
              ? 'bg-emerald-50 border-emerald-500 shadow-xs'
              : 'bg-white border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-800">Sudah Absensi</span>
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
          </div>
          <p className="text-2xl font-bold font-mono text-emerald-900 mt-1 tabular-nums">
            {completedCount} Sesi
          </p>
          <span className="text-[11px] text-emerald-600">Jurnal administrasi terisi lengkap</span>
        </div>

        <div
          onClick={() => setFilterStatus(filterStatus === 'ongoing' ? 'ALL' : 'ongoing')}
          className={`p-4 rounded-xl border transition-colors cursor-pointer ${
            filterStatus === 'ongoing'
              ? 'bg-amber-50 border-amber-500 shadow-xs'
              : 'bg-white border-slate-200 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-800">Sedang Berlangsung</span>
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
          </div>
          <p className="text-2xl font-bold font-mono text-amber-900 mt-1 tabular-nums">
            {ongoingCount} Sesi
          </p>
          <span className="text-[11px] text-amber-600">KBM aktif sesuai jam aplikasi</span>
        </div>

        <div
          onClick={() => setFilterStatus(filterStatus === 'missed' ? 'ALL' : 'missed')}
          className={`p-4 rounded-xl border transition-colors cursor-pointer ${
            filterStatus === 'missed'
              ? 'bg-rose-100 border-rose-600 shadow-xs'
              : missedCount > 0
              ? 'bg-rose-50/70 border-rose-300 hover:border-rose-500'
              : 'bg-white border-slate-200 hover:border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-rose-900 flex items-center gap-1">
              <Lock className="w-3 h-3 text-rose-600" />
              <span>TIDAK ADA DATA</span>
            </span>
            <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
          </div>
          <p className="text-2xl font-bold font-mono text-rose-900 mt-1 tabular-nums">
            {missedCount} Sesi
          </p>
          <span className="text-[11px] text-rose-700 font-medium">
            Lewat jam pelajaran · Tidak terinput
          </span>
        </div>

        <div
          onClick={() => setFilterStatus(filterStatus === 'upcoming' ? 'ALL' : 'upcoming')}
          className={`p-4 rounded-xl border transition-colors cursor-pointer ${
            filterStatus === 'upcoming'
              ? 'bg-slate-100 border-slate-500 shadow-xs'
              : 'bg-white border-slate-200 hover:border-slate-400'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700">Menunggu Jadwal</span>
            <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
          </div>
          <p className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
            {upcomingCount} Sesi
          </p>
          <span className="text-[11px] text-slate-500">
            {isViewingToday ? 'Belum memasuki jam pelajaran' : `Jadwal hari ${selectedDay}`}
          </span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 max-w-sm w-full">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari kelas, nama guru, atau mapel..."
            className="w-full text-xs border-none focus:outline-none text-slate-900 placeholder-slate-400"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setFilterStatus('ALL');
              setSelectedClassFilter('ALL');
              setSearchTerm('');
            }}
            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              filterStatus === 'ALL' && selectedClassFilter === 'ALL'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Tampilkan Semua ({viewMode === 'classes' && !isGuru ? `${classSummaries.length} Kelas` : `${visibleRows.length} Sesi`})
          </button>
        </div>
      </div>

      {/* ==================== VIEW 1: RINGKASAN PER KELAS (KEPSEK & ADMIN) ==================== */}
      {!isGuru && viewMode === 'classes' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {classSummaries.length === 0 ? (
            <div className="col-span-full bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center text-xs text-slate-400">
              Tidak ada rombel kelas yang sesuai dengan filter tingkat/status saat ini.
            </div>
          ) : (
            classSummaries.map((cls) => {
              const pct = cls.total > 0 ? Math.round((cls.completed / cls.total) * 100) : 0;
              const focus = cls.focusRow;
              const reminderKey = focus ? `${focus.schedule.id}_${focus.schedule.classId}` : '';
              const sentAt = reminderKey ? notifiedSessions[reminderKey] : undefined;

              return (
                <div
                  key={cls.classId}
                  className={`bg-white border rounded-xl p-4 shadow-2xs flex flex-col justify-between gap-3 transition-colors ${
                    cls.classStatus === 'missed'
                      ? 'border-rose-300 hover:border-rose-400'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="space-y-3">
                    {/* Top Row: Class ID & Status */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl font-mono font-bold text-sm flex items-center justify-center shrink-0 ${
                            cls.classStatus === 'missed'
                              ? 'bg-rose-700 text-white'
                              : 'bg-slate-900 text-white'
                          }`}
                        >
                          {cls.classId}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-slate-900 truncate">
                            Kelas {cls.classId}
                          </h3>
                          <p className="text-[11px] text-slate-500 truncate">
                            {cls.homeroomTeacherName
                              ? `Walas: ${cls.homeroomTeacherName}`
                              : `Tingkat Kelas ${cls.grade}`}
                          </p>
                        </div>
                      </div>

                      {cls.classStatus === 'completed' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 font-semibold text-[10px] shrink-0">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          Lengkap
                        </span>
                      )}
                      {cls.classStatus === 'ongoing' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-800 font-semibold text-[10px] shrink-0">
                          <Clock className="w-3 h-3 text-amber-600" />
                          Berlangsung
                        </span>
                      )}
                      {cls.classStatus === 'missed' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-300 bg-rose-100 text-rose-900 font-bold text-[10px] shrink-0">
                          <Lock className="w-3 h-3 text-rose-700" />
                          TIDAK ADA DATA ({cls.missedCount})
                        </span>
                      )}
                      {cls.classStatus === 'upcoming' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 bg-slate-100 text-slate-600 font-semibold text-[10px] shrink-0">
                          <Clock className="w-3 h-3 text-slate-500" />
                          Menunggu
                        </span>
                      )}
                      {cls.classStatus === 'empty' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-500 font-semibold text-[10px] shrink-0">
                          Kosong
                        </span>
                      )}
                    </div>

                    {/* Progress Bar */}
                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="text-slate-500 font-medium">Progres Presensi ({selectedDay})</span>
                        <span className="font-mono font-bold text-slate-800 tabular-nums">
                          {cls.completed}/{cls.total} Sesi ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            pct === 100 && cls.total > 0
                              ? 'bg-emerald-500'
                              : cls.missedCount > 0
                              ? 'bg-rose-600'
                              : 'bg-blue-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {/* Highlighted Active / Missed / Pending Teacher Session */}
                    {focus ? (
                      <div
                        className={`p-3 rounded-xl border text-xs space-y-1 ${
                          focus.statusType === 'completed'
                            ? 'bg-emerald-50/50 border-emerald-200/80'
                            : focus.statusType === 'ongoing'
                            ? 'bg-amber-50/60 border-amber-200'
                            : focus.statusType === 'missed'
                            ? 'bg-rose-50 border-rose-300'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 truncate">
                            {focus.schedule.subjectName}
                          </span>
                          <span className="font-mono text-[10px] font-semibold text-slate-600 shrink-0">
                            {focus.schedule.periodDisplay} · {focus.evaluation.startTime}-{focus.evaluation.endTime}
                          </span>
                        </div>
                        <p className="text-slate-700 font-medium truncate">
                          Guru: {focus.schedule.teacherName}
                        </p>
                        {focus.statusType === 'missed' && (
                          <p className="text-[10px] font-bold text-rose-700">
                            Lewat jam pelajaran ({focus.evaluation.endTime} WIB) · TIDAK ADA DATA
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="p-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 text-[11px] text-slate-400 flex items-center gap-1.5">
                        <DoorClosed className="w-3.5 h-3.5" />
                        <span>Tidak ada jadwal KBM hari {selectedDay}</span>
                      </div>
                    )}
                  </div>

                  {/* Card Footer Actions */}
                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedClassFilter(cls.classId);
                        setViewMode('sessions');
                      }}
                      className="text-[11px] font-semibold text-blue-700 hover:text-blue-900 flex items-center gap-0.5 cursor-pointer"
                    >
                      <span>Detail {cls.total} Sesi</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>

                    {focus && !focus.isCompleted && (focus.statusType === 'missed' || focus.statusType === 'ongoing') && (
                      <button
                        type="button"
                        onClick={() => handleSendReminder(focus.schedule, focus.statusType === 'missed')}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                          sentAt
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                            : 'bg-rose-600 hover:bg-rose-700 text-white shadow-2xs'
                        }`}
                        title="Kirim peringatan langsung ke akun & Google Chrome HP guru pengampu"
                      >
                        {sentAt ? <CheckCircle2 className="w-3 h-3" /> : <Send className="w-3 h-3" />}
                        <span>{sentAt ? `Terkirim (${sentAt})` : 'Kirim Peringatan'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ==================== VIEW 2: DETAIL SESI (MOBILE CARDS + DESKTOP TABLE) ==================== */}
      {(isGuru || viewMode === 'sessions') && (
        <>
          {/* Mobile Vertical Card List (< md) */}
          <div className="block md:hidden space-y-2.5">
            {filteredRows.length === 0 ? (
              <div className="bg-white border border-dashed border-slate-200 rounded-xl p-8 text-center text-xs text-slate-400">
                Tidak ada sesi pembelajaran untuk filter saat ini.
              </div>
            ) : (
              filteredRows.map(({ schedule, evaluation, statusType, isCompleted }) => {
                const reminderKey = `${schedule.id}_${schedule.classId}`;
                const sentAt = notifiedSessions[reminderKey];
                return (
                  <div
                    key={schedule.id}
                    className={`border rounded-xl p-3.5 space-y-2 text-xs shadow-2xs ${
                      statusType === 'missed'
                        ? 'bg-rose-50/40 border-rose-300'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-blue-700">
                        Kelas {schedule.classId} · {schedule.subjectName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {schedule.periodDisplay}
                      </span>
                    </div>
                    <div className="text-slate-700">
                      <span className="font-medium">{schedule.teacherName}</span>
                      <span className="text-slate-400 font-mono text-[10px] ml-1.5">
                        ({evaluation.startTime} - {evaluation.endTime})
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                      {statusType === 'completed' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 font-semibold text-[11px]">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          <span>Selesai · Jurnal Terisi</span>
                        </span>
                      )}
                      {statusType === 'ongoing' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-800 font-semibold text-[11px]">
                          <Clock className="w-3 h-3 text-amber-600" />
                          <span>Sedang Berlangsung</span>
                        </span>
                      )}
                      {statusType === 'missed' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-300 bg-rose-100 text-rose-900 font-bold text-[11px]">
                          <Lock className="w-3 h-3 text-rose-700" />
                          <span>TIDAK ADA DATA (Lewat {evaluation.endTime})</span>
                        </span>
                      )}
                      {statusType === 'upcoming' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 bg-slate-100 text-slate-600 font-semibold text-[11px]">
                          <Clock className="w-3 h-3 text-slate-500" />
                          <span>Menunggu Jadwal</span>
                        </span>
                      )}

                      {!isGuru && !isCompleted && (statusType === 'missed' || statusType === 'ongoing') && (
                        <button
                          type="button"
                          onClick={() => handleSendReminder(schedule, statusType === 'missed')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                            sentAt
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-rose-600 text-white hover:bg-rose-700'
                          }`}
                        >
                          <Bell className="w-3 h-3" />
                          <span>{sentAt ? `Terkirim (${sentAt})` : 'Kirim Peringatan'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Monitoring Grid Table (>= md) */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-x-auto shadow-xs">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                  <th className="py-2.5 px-3">Kelas</th>
                  <th className="py-2.5 px-4">Mata Pelajaran</th>
                  <th className="py-2.5 px-4">Guru Pengampu</th>
                  <th className="py-2.5 px-3">Jam Ke-</th>
                  <th className="py-2.5 px-3">Alokasi Waktu</th>
                  <th className="py-2.5 px-4 text-center">Status Presensi</th>
                  <th className="py-2.5 px-4 text-center">Administrasi KBM</th>
                  {!isGuru && <th className="py-2.5 px-4 text-right">Peringatan HP Guru</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={isGuru ? 7 : 8} className="py-10 text-center text-slate-400">
                      Tidak ada sesi pembelajaran untuk hari {selectedDay} pada filter ini.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map(({ schedule, evaluation, statusType, isCompleted }) => {
                    const reminderKey = `${schedule.id}_${schedule.classId}`;
                    const sentAt = notifiedSessions[reminderKey];

                    return (
                      <tr
                        key={schedule.id}
                        className={statusType === 'missed' ? 'bg-rose-50/40 hover:bg-rose-50/75' : 'hover:bg-slate-50'}
                      >
                        <td className="py-2.5 px-3 font-bold text-blue-700">{schedule.classId}</td>
                        <td className="py-2.5 px-4 font-semibold text-slate-900">
                          {schedule.subjectName}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="text-slate-800 block font-medium">
                            {schedule.teacherName}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            Kode: {schedule.teacherCode || '-'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-medium text-slate-600">
                          {schedule.periodDisplay}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-500 tabular-nums">
                          {evaluation.startTime} - {evaluation.endTime}
                        </td>

                        <td className="py-2.5 px-4 text-center">
                          {statusType === 'completed' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 font-semibold text-[11px]">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Selesai</span>
                            </span>
                          )}
                          {statusType === 'ongoing' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-800 font-semibold text-[11px]">
                              <Clock className="w-3.5 h-3.5 text-amber-600" />
                              <span>Sedang Berlangsung</span>
                            </span>
                          )}
                          {statusType === 'missed' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border border-rose-300 bg-rose-100 text-rose-900 font-bold text-[11px]">
                              <Lock className="w-3.5 h-3.5 text-rose-700" />
                              <span>TIDAK ADA DATA</span>
                            </span>
                          )}
                          {statusType === 'upcoming' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border border-slate-200 bg-slate-100 text-slate-600 font-semibold text-[11px]">
                              <Clock className="w-3.5 h-3.5 text-slate-500" />
                              <span>Menunggu Jadwal</span>
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-4 text-center">
                          {isCompleted ? (
                            <span className="text-emerald-700 font-semibold text-[11px]">
                              ✓ Jurnal Terisi
                            </span>
                          ) : statusType === 'missed' ? (
                            <span className="text-rose-700 font-bold text-[11px]">
                              TIDAK ADA DATA
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[11px]">
                              {statusType === 'ongoing' ? 'Menunggu Submit' : 'Belum Mulai'}
                            </span>
                          )}
                        </td>

                        {!isGuru && (
                          <td className="py-2.5 px-4 text-right">
                            {!isCompleted && (statusType === 'missed' || statusType === 'ongoing') ? (
                              <button
                                type="button"
                                onClick={() => handleSendReminder(schedule, statusType === 'missed')}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                  sentAt
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                                    : 'bg-rose-600 text-white hover:bg-rose-700 shadow-2xs'
                                }`}
                              >
                                <Bell className="w-3 h-3" />
                                <span>{sentAt ? `Terkirim (${sentAt})` : 'Kirim Peringatan'}</span>
                              </button>
                            ) : (
                              <span className="text-slate-400 text-[11px]">-</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};

