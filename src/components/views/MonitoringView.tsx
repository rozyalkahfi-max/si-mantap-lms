import React, { useState, useMemo } from 'react';
import {
  Clock,
  CheckCircle2,
  AlertCircle,
  Bell,
  Search,
  LayoutGrid,
  List,
  DoorClosed,
  Send,
  Layers,
  ChevronRight,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { ScheduleItem } from '../../types';
import { getTeacherSchedules, normalizePersonName } from '../../utils/teacherScheduleHelper';

const parseTimeToMin = (t?: string) => {
  if (!t || !t.includes(':')) return -1;
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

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

  const [now] = useState(() => new Date());
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const todayDayName = useMemo(() => {
    const idDays = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const name = idDays[now.getDay()];
    return name === 'Minggu' ? 'Senin' : name;
  }, [now]);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const [gradeFilter, setGradeFilter] = useState<'ALL' | '7' | '8' | '9'>('ALL');
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'classes' | 'sessions'>(isGuru ? 'sessions' : 'classes');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedDay, setSelectedDay] = useState<string>(todayDayName);
  const [notifiedSessions, setNotifiedSessions] = useState<Record<string, string>>({});
  const [notificationToast, setNotificationToast] = useState<string | null>(null);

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
    return scopedSchedules
      .filter((s) => {
        if (s.day !== selectedDay) return false;
        if (!isGuru && gradeFilter !== 'ALL') {
          const g = extractGradeFromClassId(s.classId);
          if (g !== gradeFilter) return false;
        }
        if (!isGuru && selectedClassFilter !== 'ALL') {
          if (s.classId.toUpperCase() !== selectedClassFilter.toUpperCase()) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const clsCmp = a.classId.localeCompare(b.classId, undefined, { numeric: true });
        if (clsCmp !== 0) return clsCmp;
        return a.period - b.period;
      });
  }, [scopedSchedules, selectedDay, isGuru, gradeFilter, selectedClassFilter]);

  const visibleRows = useMemo(() => {
    return todaysSchedules.map((sch) => {
      const ses = attendanceSessions.find(
        (s) =>
          s.date === today &&
          (s.scheduleId === sch.id ||
            (s.classId.toUpperCase() === sch.classId.toUpperCase() &&
              s.subjectCode === sch.subjectCode &&
              s.period === sch.period))
      );
      const isCompleted = !!ses;
      const startM = parseTimeToMin(sch.startTime);
      const endM = parseTimeToMin(sch.endTime);
      const isOngoing =
        !isCompleted &&
        selectedDay === todayDayName &&
        startM >= 0 &&
        endM >= 0 &&
        nowMinutes >= startM &&
        nowMinutes <= endM;

      let statusType: 'completed' | 'ongoing' | 'late' = 'late';
      if (isCompleted) statusType = 'completed';
      else if (isOngoing) statusType = 'ongoing';

      return {
        schedule: sch,
        session: ses,
        statusType,
        isCompleted,
      };
    });
  }, [todaysSchedules, attendanceSessions, today, selectedDay, todayDayName, nowMinutes]);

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
        const late = rows.filter((r) => r.statusType === 'late');

        // Pick primary focus session: ongoing first, then earliest late, then latest completed
        const focusRow = ongoing[0] || late[0] || rows[rows.length - 1] || null;

        let classStatus: 'completed' | 'ongoing' | 'late' | 'empty' = 'empty';
        if (total === 0) classStatus = 'empty';
        else if (ongoing.length > 0) classStatus = 'ongoing';
        else if (late.length > 0) classStatus = 'late';
        else classStatus = 'completed';

        return {
          ...cls,
          rows,
          total,
          completed,
          ongoingCount: ongoing.length,
          lateCount: late.length,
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
  const handleSendReminder = (schedule: ScheduleItem) => {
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

    addNotification({
      title: `Peringatan Kepala Sekolah: Kelas ${schedule.classId} (Jam Ke-${schedule.period})`,
      message: `Yth. ${resolvedName}, mohon segera masuk ke Kelas ${schedule.classId} dan melengkapi presensi serta jurnal KBM mapel ${schedule.subjectName} (${schedule.startTime}-${schedule.endTime}).`,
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
  const lateCount = visibleRows.filter((r) => r.statusType === 'late').length;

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
              ? 'Menampilkan status pengisian presensi dan jurnal sesi pembelajaran Anda'
              : 'Pantau seluruh kelas atau filter khusus Kelas 7, 8, dan 9 serta kirim peringatan langsung ke HP guru mapel.'}
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono">
          <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700">
            Tanggal: <strong className="text-slate-900">{today}</strong>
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
              const count = scopedSchedules.filter((s) => {
                if (s.day !== day) return false;
                if (gradeFilter !== 'ALL' && extractGradeFromClassId(s.classId) !== gradeFilter)
                  return false;
                return true;
              }).length;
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
                  {day} <span className="font-mono opacity-80">({count})</span>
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
            const count = scopedSchedules.filter((s) => s.day === day).length;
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

      {/* Status Counters Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div
          onClick={() => setFilterStatus(filterStatus === 'completed' ? 'ALL' : 'completed')}
          className={`p-4 rounded-xl border transition-colors cursor-pointer ${
            filterStatus === 'completed'
              ? 'bg-emerald-50 border-emerald-500 shadow-xs'
              : 'bg-white border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-800">Sudah Absensi / Selesai</span>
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
          <span className="text-[11px] text-amber-600">KBM aktif sesuai jam sekarang</span>
        </div>

        <div
          onClick={() => setFilterStatus(filterStatus === 'late' ? 'ALL' : 'late')}
          className={`p-4 rounded-xl border transition-colors cursor-pointer ${
            filterStatus === 'late'
              ? 'bg-rose-50 border-rose-500 shadow-xs'
              : 'bg-white border-slate-200 hover:border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-rose-800">Belum Absensi</span>
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
          </div>
          <p className="text-2xl font-bold font-mono text-rose-900 mt-1 tabular-nums">
            {lateCount} Sesi
          </p>
          <span className="text-[11px] text-rose-600">
            {isGuru ? 'Menunggu pengisian presensi Anda' : 'Klik Kirim Peringatan ke HP guru mapel'}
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
                  className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs flex flex-col justify-between gap-3 hover:border-slate-300 transition-colors"
                >
                  <div className="space-y-3">
                    {/* Top Row: Class ID & Status */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-slate-900 text-white font-mono font-bold text-sm flex items-center justify-center shrink-0">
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
                      {cls.classStatus === 'late' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-200 bg-rose-50 text-rose-800 font-semibold text-[10px] shrink-0">
                          <AlertCircle className="w-3 h-3 text-rose-600" />
                          Belum Absen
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
                              : cls.lateCount > 0
                              ? 'bg-rose-500'
                              : 'bg-blue-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {/* Highlighted Active / Pending Teacher Session */}
                    {focus ? (
                      <div
                        className={`p-3 rounded-xl border text-xs space-y-1 ${
                          focus.statusType === 'completed'
                            ? 'bg-emerald-50/50 border-emerald-200/80'
                            : focus.statusType === 'ongoing'
                            ? 'bg-amber-50/60 border-amber-200'
                            : 'bg-rose-50/60 border-rose-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 truncate">
                            {focus.schedule.subjectName}
                          </span>
                          <span className="font-mono text-[10px] font-semibold text-slate-600 shrink-0">
                            Jam {focus.schedule.period} · {focus.schedule.startTime}-{focus.schedule.endTime}
                          </span>
                        </div>
                        <p className="text-slate-700 font-medium truncate">
                          Guru: {focus.schedule.teacherName}
                        </p>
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

                    {focus && !focus.isCompleted && (
                      <button
                        type="button"
                        onClick={() => handleSendReminder(focus.schedule)}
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
              filteredRows.map(({ schedule, statusType, isCompleted }) => {
                const reminderKey = `${schedule.id}_${schedule.classId}`;
                const sentAt = notifiedSessions[reminderKey];
                return (
                  <div
                    key={schedule.id}
                    className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs shadow-2xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-blue-700">
                        Kelas {schedule.classId} · {schedule.subjectName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        Jam {schedule.period}
                      </span>
                    </div>
                    <div className="text-slate-700">
                      <span className="font-medium">{schedule.teacherName}</span>
                      <span className="text-slate-400 font-mono text-[10px] ml-1.5">
                        ({schedule.startTime} - {schedule.endTime})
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
                      {statusType === 'late' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-200 bg-rose-50 text-rose-800 font-semibold text-[11px]">
                          <AlertCircle className="w-3 h-3 text-rose-600" />
                          <span>Belum Absensi</span>
                        </span>
                      )}

                      {!isGuru && !isCompleted && (
                        <button
                          type="button"
                          onClick={() => handleSendReminder(schedule)}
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
                  filteredRows.map(({ schedule, statusType, isCompleted }) => {
                    const reminderKey = `${schedule.id}_${schedule.classId}`;
                    const sentAt = notifiedSessions[reminderKey];

                    return (
                      <tr key={schedule.id} className="hover:bg-slate-50">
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
                          Jam {schedule.period}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-500 tabular-nums">
                          {schedule.startTime} - {schedule.endTime}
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
                          {statusType === 'late' && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border border-rose-200 bg-rose-50 text-rose-800 font-semibold text-[11px]">
                              <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                              <span>Belum Absensi</span>
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-4 text-center">
                          {isCompleted ? (
                            <span className="text-emerald-700 font-semibold text-[11px]">
                              ✓ Jurnal Terisi
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[11px]">Belum Submit</span>
                          )}
                        </td>

                        {!isGuru && (
                          <td className="py-2.5 px-4 text-right">
                            {!isCompleted ? (
                              <button
                                type="button"
                                onClick={() => handleSendReminder(schedule)}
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
