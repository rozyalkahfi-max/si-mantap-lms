import React, { useState, useMemo, useEffect } from 'react';
import {
  Plus,
  Calendar,
  AlertTriangle,
  Clock,
  Trash2,
  X,
  Check,
  Filter,
  FileSpreadsheet,
  RotateCcw,
  LayoutGrid,
  Layers,
  Table as TableIcon,
  Search,
  CalendarDays,
  CheckCircle2,
  BookOpen,
  User,
  Coffee,
  Shield,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { ScheduleItem } from '../../types';
import {
  resolveTeacherProfile,
  getTeacherConsolidatedSchedules,
  getTeacherPicketSchedules,
} from '../../utils/teacherScheduleHelper';
import {
  getBellSlotsForDay,
  getLessonSlotsForDay,
  getLessonPeriodTime,
  normalizePicketPeriodLabel,
} from '../../utils/schoolBellSchedule';

export const ScheduleView: React.FC<{ onNavigate?: (menuId: string) => void }> = ({ onNavigate }) => {
  const {
    schedules,
    picketSchedules,
    classes,
    teachers,
    subjects,
    settings,
    addSchedule,
    deleteSchedule,
    deleteSchedulesByClass,
    deleteAllSchedules,
    resetDefaultSchedules,
    checkScheduleConflict,
  } = useSchool();
  const { currentUser, activeRole } = useAuth();

  // Strict Policy:
  // - Guru Mapel (and non-executive teachers) can ONLY view their own teaching schedule.
  // - ONLY Kepala Sekolah (and Admin Operator) can view all learning schedules across the school.
  const isKepsek = activeRole === 'kepala_sekolah';
  const isAdmin = activeRole === 'admin_operator';
  const canViewAllSchedules = isKepsek || isAdmin;
  const isTeacher = !canViewAllSchedules;

  // High-precision teacher resolution (never defaults to G01)
  const teacherProfile = useMemo(() => {
    return resolveTeacherProfile(currentUser, teachers);
  }, [currentUser, teachers]);

  const teacherCode = teacherProfile.teacherCode;
  const teacherName = teacherProfile.teacherName || currentUser?.name || 'Bapak/Ibu Guru';
  const teacherSubject = teacherProfile.subject || currentUser?.subject || '';

  // Current day mapping
  const daysMap: Record<number, 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat'> = {
    1: 'Senin',
    2: 'Selasa',
    3: 'Rabu',
    4: 'Kamis',
    5: 'Jumat',
  };
  const todayDayName: 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat' =
    daysMap[new Date().getDay()] || 'Senin';

  // For teachers: default is today only; button can toggle full weekly schedule
  const [showWeeklyForTeacher, setShowWeeklyForTeacher] = useState(false);

  const [viewMode, setViewMode] = useState<'menyeluruh' | 'matrix' | 'table'>('menyeluruh');

  // Enforce viewMode strictly to 'menyeluruh' for teachers so they cannot view matrix or table of other classes/teachers
  useEffect(() => {
    if (isTeacher && viewMode !== 'menyeluruh') {
      setViewMode('menyeluruh');
    }
  }, [isTeacher, viewMode]);
  const [selectedDayFilter, setSelectedDayFilter] = useState<string>('Semua');
  const [selectedClass, setSelectedClass] = useState<string>('7A');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [conflictWarning, setConflictWarning] = useState<string | null>(null);

  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    confirmText: string;
    action: () => void;
  } | null>(null);

  const [notification, setNotification] = useState<string | null>(null);

  const showNotify = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3500);
  };

  const days: ('Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat')[] = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'];

  const myPicketSchedules = useMemo(
    () => getTeacherPicketSchedules(picketSchedules, currentUser, teachers),
    [picketSchedules, currentUser, teachers]
  );

  const initialBell = getLessonPeriodTime('Senin', 1);
  const [formData, setFormData] = useState({
    day: 'Senin' as 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat',
    period: 1,
    startTime: initialBell.startTime,
    endTime: initialBell.endTime,
    classId: '7A',
    teacherCode: 'G01',
    subjectCode: 'BIN',
    academicYear: settings.activeAcademicYear,
    semester: settings.activeSemester,
  });

  const handleOpenAdd = () => {
    setConflictWarning(null);
    const targetDay = (selectedDayFilter !== 'Semua' ? selectedDayFilter : 'Senin') as
      | 'Senin'
      | 'Selasa'
      | 'Rabu'
      | 'Kamis'
      | 'Jumat';
    const bell = getLessonPeriodTime(targetDay, 1);
    setFormData({
      day: targetDay,
      period: 1,
      startTime: bell.startTime,
      endTime: bell.endTime,
      classId: selectedClass || classes[0]?.classId || '7A',
      teacherCode: teachers[0]?.teacherCode || 'G01',
      subjectCode: subjects[0]?.code || 'BIN',
      academicYear: settings.activeAcademicYear,
      semester: settings.activeSemester,
    });
    setIsModalOpen(true);
  };

  const handleTeacherChange = (code: string) => {
    const t = teachers.find((tc) => tc.teacherCode === code);
    const matchedSub = subjects.find((s) => t?.subject.toLowerCase().includes(s.name.toLowerCase()));
    setFormData({
      ...formData,
      teacherCode: code,
      subjectCode: matchedSub ? matchedSub.code : formData.subjectCode,
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = teachers.find((tc) => tc.teacherCode === formData.teacherCode);
    const sub = subjects.find((s) => s.code === formData.subjectCode);

    const payload = {
      ...formData,
      teacherName: t?.name || formData.teacherCode,
      subjectName: sub?.name || formData.subjectCode,
    };

    const conflict = checkScheduleConflict(payload);
    if (conflict.hasConflict) {
      setConflictWarning(conflict.message || 'Jadwal bertabrakan!');
      return;
    }

    const res = addSchedule(payload);
    if (!res.success) {
      setConflictWarning(res.conflict || 'Gagal menyimpan');
      return;
    }

    showNotify(`Jadwal ${payload.subjectName} (${payload.classId}) berhasil disimpan.`);
    setIsModalOpen(false);
  };

  // Delete handlers with confirmations
  const handleConfirmDeleteSingle = (item: ScheduleItem) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Hapus Sesi Jadwal',
      description: `Apakah Anda yakin ingin menghapus jadwal ${item.subjectName} (${item.classId}) hari ${item.day} Jam ke-${item.period} (${item.teacherName})?`,
      confirmText: 'Ya, Hapus Sesi',
      action: () => {
        deleteSchedule(item.id);
        showNotify(`Jadwal ${item.subjectName} (${item.classId}) berhasil dihapus.`);
      },
    });
  };

  const handleConfirmDeleteByClass = (classIdToDelete: string) => {
    const classSchedules = schedules.filter((s) => s.classId.toUpperCase() === classIdToDelete.toUpperCase());
    if (classSchedules.length === 0) {
      showNotify(`Tidak ada jadwal pembelajaran yang terdaftar untuk kelas ${classIdToDelete}.`);
      return;
    }

    setConfirmDialog({
      isOpen: true,
      title: `Hapus Seluruh Jadwal Kelas ${classIdToDelete}`,
      description: `PERHATIAN: Anda akan menghapus seluruh data jadwal (${classSchedules.length} sesi) untuk Kelas ${classIdToDelete}. Tindakan ini tidak dapat dibatalkan.`,
      confirmText: `Hapus ${classSchedules.length} Jadwal Kelas ${classIdToDelete}`,
      action: () => {
        const deleted = deleteSchedulesByClass(classIdToDelete);
        showNotify(`Berhasil menghapus seluruh jadwal (${deleted} sesi) untuk kelas ${classIdToDelete}.`);
      },
    });
  };

  const handleConfirmDeleteAll = () => {
    if (schedules.length === 0) {
      showNotify('Data jadwal pembelajaran sudah kosong.');
      return;
    }

    setConfirmDialog({
      isOpen: true,
      title: 'Hapus Seluruh Data Jadwal Pembelajaran',
      description: `PERINGATAN KRUSIAL: Anda akan menghapus SEMUA data jadwal (${schedules.length} sesi pembelajaran di seluruh kelas). Jadwal akan dikosongkan secara total.`,
      confirmText: 'Hapus Seluruh Jadwal Sekolah',
      action: () => {
        deleteAllSchedules();
        showNotify('Seluruh jadwal pembelajaran sekolah berhasil dikosongkan.');
      },
    });
  };

  const handleConfirmResetDefault = () => {
    setConfirmDialog({
      isOpen: true,
      title: 'Pulihkan Jadwal Pembelajaran Standar',
      description: 'Sistem akan memulihkan data matriks jadwal pembelajaran standar untuk 24 rombongan belajar.',
      confirmText: 'Pulihkan Jadwal Default',
      action: () => {
        resetDefaultSchedules();
        showNotify('Berhasil memulihkan jadwal pembelajaran standar.');
      },
    });
  };

  // In teacher mode, isolate strictly to teacher's own schedule and consolidate contiguous periods
  const effectiveSchedules = useMemo(() => {
    if (canViewAllSchedules) return schedules;
    return getTeacherConsolidatedSchedules(schedules, currentUser, teachers);
  }, [schedules, canViewAllSchedules, currentUser, teachers]);

  // Filtered schedules for Menyeluruh View
  const displayDays = useMemo(() => {
    if (isTeacher) {
      if (!showWeeklyForTeacher) {
        return [todayDayName];
      }
      if (selectedDayFilter !== 'Semua') {
        return [selectedDayFilter as any];
      }
      return days;
    }
    if (selectedDayFilter === 'Semua') return days;
    return days.filter((d) => d === selectedDayFilter);
  }, [selectedDayFilter, isTeacher, showWeeklyForTeacher, todayDayName]);

  const searchedSchedules = useMemo(() => {
    let list = effectiveSchedules;
    if (isTeacher && !showWeeklyForTeacher) {
      list = list.filter((s) => s.day === todayDayName);
    }
    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase();
    return list.filter(
      (s) =>
        s.classId.toLowerCase().includes(q) ||
        s.subjectName.toLowerCase().includes(q) ||
        s.subjectCode.toLowerCase().includes(q) ||
        s.teacherName.toLowerCase().includes(q) ||
        s.teacherCode.toLowerCase().includes(q) ||
        s.day.toLowerCase().includes(q)
    );
  }, [effectiveSchedules, isTeacher, showWeeklyForTeacher, todayDayName, searchQuery]);

  const filteredClassSchedules = useMemo(() => {
    let list = effectiveSchedules.filter((s) => s.classId === selectedClass);
    if (isTeacher && !showWeeklyForTeacher) {
      list = list.filter((s) => s.day === todayDayName);
    }
    return list;
  }, [effectiveSchedules, selectedClass, isTeacher, showWeeklyForTeacher, todayDayName]);

  const getGradeBadgeColor = (classId: string) => {
    const firstChar = classId.charAt(0);
    if (firstChar === '7') return 'bg-blue-100 text-blue-800 border-blue-200';
    if (firstChar === '8') return 'bg-indigo-100 text-indigo-800 border-indigo-200';
    return 'bg-purple-100 text-purple-800 border-purple-200';
  };

  return (
    <div className="space-y-4">
      {/* Toast Notification */}
      {notification && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl flex items-center gap-2 text-xs font-semibold shadow-xs animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{notification}</span>
        </div>
      )}

      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">
              {isTeacher
                ? 'Jadwal Mengajar Saya'
                : isKepsek
                ? 'Semua Jadwal Pembelajaran Sekolah'
                : 'Jadwal Pembelajaran Terpadu'}
            </h2>
            {isTeacher && (
              <span className="text-[10px] font-bold px-2.5 py-0.5 bg-blue-100 text-blue-800 rounded-full border border-blue-200">
                Jadwal Pribadi: {teacherName} ({teacherCode || 'G01'})
              </span>
            )}
            {isKepsek && (
              <span className="text-[10px] font-bold px-2.5 py-0.5 bg-emerald-100 text-emerald-800 rounded-full border border-emerald-200">
                Supervisi Eksekutif Kepala Sekolah
              </span>
            )}
            {isAdmin && (
              <span className="text-[10px] font-bold px-2.5 py-0.5 bg-purple-100 text-purple-800 rounded-full border border-purple-200">
                Mode Admin Operator
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {isTeacher
              ? `Mata Pelajaran: ${teacherSubject || 'Guru Pengampu'} · Menampilkan jadwal KBM pribadi Anda (${effectiveSchedules.length} sesi per minggu). Guru Mapel hanya dapat mengakses jadwal mengajar sendiri.`
              : isKepsek
              ? `Monitoring seluruh 24 rombongan belajar (Kelas 7A - 9H) dan alokasi mengajar 50 guru SMPN 1 Mantap Unggulan.`
              : 'Penyusunan jadwal KBM menyeluruh per hari, matriks rombel, serta pengelolaan import & hapus data fleksibel.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Toggle for Teacher: Hari Ini vs Mingguan (STRICTLY PERSONAL) */}
          {isTeacher ? (
            <button
              onClick={() => setShowWeeklyForTeacher(!showWeeklyForTeacher)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
            >
              <CalendarDays className="w-4 h-4" />
              <span>
                {showWeeklyForTeacher
                  ? `Tampilkan Jadwal Hari Ini Saja (${todayDayName})`
                  : 'Tampilkan Semua Jadwal Mengajar Mingguan'}
              </span>
            </button>
          ) : (
            <>
              {/* View Modes for Kepala Sekolah & Admin */}
              <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg text-xs font-semibold">
                <button
                  onClick={() => setViewMode('menyeluruh')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                    viewMode === 'menyeluruh' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Menyeluruh per Hari</span>
                </button>
                <button
                  onClick={() => setViewMode('matrix')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                    viewMode === 'matrix' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Matriks Rombel</span>
                </button>
                <button
                  onClick={() => setViewMode('table')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                    viewMode === 'table' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <TableIcon className="w-3.5 h-3.5" />
                  <span>Daftar Tabel</span>
                </button>
              </div>

              {isAdmin && onNavigate && (
                <button
                  onClick={() => onNavigate('import_excel')}
                  className="flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer shrink-0"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                  <span>Import Jadwal (.xlsx)</span>
                </button>
              )}

              {isAdmin && (
                <button
                  onClick={handleOpenAdd}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Jadwal</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Action Strip: Management, Day Filter & Delete Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        {/* Left side: View specific controls */}
        {viewMode === 'menyeluruh' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-600 mr-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-blue-600" />
              <span>{isTeacher ? 'Filter Hari Mengajar:' : 'Filter Hari:'}</span>
            </span>
            {['Semua', ...days].map((dayName) => {
              const count = dayName === 'Semua' ? effectiveSchedules.length : effectiveSchedules.filter((s) => s.day === dayName).length;
              const isActive = (isTeacher && !showWeeklyForTeacher) ? (dayName === todayDayName) : (selectedDayFilter === dayName);
              return (
                <button
                  key={dayName}
                  onClick={() => {
                    if (isTeacher) {
                      setShowWeeklyForTeacher(true);
                    }
                    setSelectedDayFilter(dayName);
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-blue-700 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span>{dayName}</span>
                  <span className={`ml-1.5 text-[10px] px-1.5 py-0.2 rounded-full font-mono ${isActive ? 'bg-blue-800 text-blue-100' : 'bg-slate-200 text-slate-600'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        ) : viewMode === 'matrix' ? (
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-600">Pilih Rombel / Kelas:</span>
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-xs font-bold text-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-600 cursor-pointer"
            >
              {classes.map((c) => (
                <option key={c.classId} value={c.classId}>
                  Kelas {c.classId} ({effectiveSchedules.filter((s) => s.classId === c.classId).length} Sesi)
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="relative max-w-xs w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Cari kelas, mapel, atau guru..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
          </div>
        )}

        {/* Right side: Role specific status / management */}
        {isTeacher && (
          <div className="flex items-center gap-2 text-xs text-slate-600 bg-blue-50/60 px-3 py-1.5 rounded-lg border border-blue-100 font-medium">
            <span className="w-2 h-2 rounded-full bg-blue-600" />
            <span>
              Total Beban Mengajar:{' '}
              <strong className="text-blue-900 font-bold">{effectiveSchedules.length} Sesi</strong> (
              {effectiveSchedules.reduce((sum, s) => {
                const toMin = (t?: string) => {
                  if (!t || !t.includes(':')) return 0;
                  const [h, m] = t.split(':').map(Number);
                  return (h || 0) * 60 + (m || 0);
                };
                const diff = toMin(s.endTime) - toMin(s.startTime);
                return sum + (diff >= 40 ? Math.max(1, Math.round(diff / 45)) : 1);
              }, 0)}{' '}
              JP/Minggu)
            </span>
          </div>
        )}

        {isKepsek && (
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>Supervisi Terpadu: {classes.length} Rombel • {teachers.length} Guru • {schedules.length} Sesi KBM</span>
          </div>
        )}

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            {/* Hapus per Kelas */}
            <button
              onClick={() => handleConfirmDeleteByClass(selectedClass)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              title={`Hapus seluruh jadwal kelas ${selectedClass}`}
            >
              <Trash2 className="w-3.5 h-3.5 text-amber-600" />
              <span>Hapus Jadwal Kelas {selectedClass}</span>
            </button>

            {/* Hapus Seluruh Data */}
            <button
              onClick={handleConfirmDeleteAll}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              title="Hapus seluruh data jadwal di semua kelas"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-600" />
              <span>Hapus Semua Jadwal ({schedules.length})</span>
            </button>

            {/* Pulihkan Default */}
            <button
              onClick={handleConfirmResetDefault}
              className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              title="Pulihkan jadwal standar 24 rombel"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden sm:inline">Reset Default</span>
            </button>
          </div>
        )}
      </div>

      {/* VIEW 1: Menyeluruh Per Keterangan Hari */}
      {viewMode === 'menyeluruh' && (
        <div className="space-y-6">
          {displayDays.map((dayName) => {
            const daySchedules = effectiveSchedules
              .filter((s) => s.day === dayName)
              .sort((a, b) => a.period - b.period || a.classId.localeCompare(b.classId));
            const dayBellSlots = getBellSlotsForDay(dayName);
            const totalLessonSlots = dayName === 'Jumat' ? 7 : 9;
            const totalBreakSlots = dayName === 'Jumat' ? 2 : 3;

            return (
              <div key={dayName} className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                {/* Day Header Banner */}
                <div className="bg-gradient-to-r from-slate-900 to-blue-950 px-5 py-3 text-white flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <CalendarDays className="w-4 h-4 text-blue-400" />
                    <h3 className="font-bold text-sm tracking-wide">
                      Hari {dayName}
                    </h3>
                    <span className="text-[11px] bg-blue-500/20 text-blue-200 border border-blue-400/30 px-2 py-0.5 rounded-full font-mono">
                      {totalLessonSlots} JP + {totalBreakSlots} Istirahat
                    </span>
                    <span className="text-[11px] bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 px-2 py-0.5 rounded-full font-mono">
                      {daySchedules.length} Sesi Terjadwal
                    </span>
                  </div>

                  <span className="text-xs text-slate-400 font-mono hidden sm:inline">
                    {settings.schoolName} · TP {settings.activeAcademicYear} ({settings.activeSemester})
                  </span>
                </div>

                <div className="p-4 space-y-3">
                  {isTeacher ? (
                    /* TEACHER FULL CHRONOLOGICAL TIMELINE (9 JP + 3 Istirahat Senin-Kamis; 7 JP + 2 Istirahat Jumat) */
                    <div className="space-y-2">
                      {dayBellSlots.map((slot) => {
                        const picketShift = myPicketSchedules.find(
                          (p) =>
                            p.day === dayName &&
                            normalizePicketPeriodLabel(p.period).toLowerCase() === slot.label.toLowerCase()
                        );

                        if (slot.type === 'break') {
                          return (
                            <div
                              key={slot.id}
                              className={`px-3.5 py-2.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                                picketShift
                                  ? 'bg-amber-100/80 border-amber-400 text-amber-950'
                                  : 'bg-amber-50/70 border-amber-200 text-amber-900'
                              }`}
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1.5 font-bold">
                                  <Coffee className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                  <span>{slot.displayLabel}</span>
                                </span>
                                <span className="font-mono font-bold text-[11px] bg-white/80 border border-amber-300/80 px-2 py-0.5 rounded text-amber-900">
                                  {slot.pukul} WIB
                                </span>
                                {slot.note && (
                                  <span className="text-[11px] text-amber-800/90">· {slot.note}</span>
                                )}
                              </div>

                              {picketShift && (
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-bold">
                                    <Shield className="w-3 h-3" />
                                    <span>Tugas Piket Anda</span>
                                  </span>
                                  {onNavigate && (
                                    <button
                                      onClick={() => {
                                        try {
                                          window.sessionStorage.setItem('SIMANTAP_PICKET_TAB', 'jurnal');
                                        } catch {}
                                        onNavigate('piket');
                                      }}
                                      className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-semibold cursor-pointer"
                                    >
                                      Isi Jurnal Piket
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        }

                        const matchedItem = daySchedules.find(
                          (item: any) =>
                            slot.periodNumber !== undefined &&
                            (item.period === slot.periodNumber ||
                              (Array.isArray(item.rawPeriods) && item.rawPeriods.includes(slot.periodNumber)))
                        ) as any;

                        if (matchedItem) {
                          return (
                            <div
                              key={slot.id}
                              className="p-3.5 bg-gradient-to-r from-white to-blue-50/40 border border-blue-200 hover:border-blue-400 rounded-xl text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-24 sm:w-28 shrink-0 px-2.5 py-2 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-center">
                                  <span className="block text-[11px] font-bold">{slot.displayLabel}</span>
                                  <span className="block text-[10px] font-mono text-blue-700 mt-0.5">
                                    {slot.pukul}
                                  </span>
                                </div>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`px-2 py-0.5 rounded font-mono font-bold text-[11px] border ${getGradeBadgeColor(
                                        matchedItem.classId
                                      )}`}
                                    >
                                      Kelas {matchedItem.classId}
                                    </span>
                                    <span className="font-bold text-slate-900 text-sm">
                                      {matchedItem.subjectName}
                                    </span>
                                    <span className="font-mono text-[10px] font-bold text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded">
                                      {matchedItem.subjectCode}
                                    </span>
                                    {matchedItem.periodCount > 1 && (
                                      <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                                        {matchedItem.periodDisplay}
                                      </span>
                                    )}
                                    {picketShift && (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                                        <Shield className="w-3 h-3" />
                                        <span>Piket</span>
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-slate-600 text-[11px] mt-1">
                                    <User className="w-3 h-3 text-slate-400 shrink-0" />
                                    <span>{matchedItem.teacherName}</span>
                                  </div>
                                </div>
                              </div>

                              {onNavigate && (
                                <button
                                  onClick={() => {
                                    try {
                                      sessionStorage.setItem('SIMANTAP_targetScheduleId', matchedItem.id);
                                    } catch {}
                                    onNavigate('attendance');
                                  }}
                                  className="px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold shadow-2xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Input Presensi</span>
                                </button>
                              )}
                            </div>
                          );
                        }

                        return (
                          <div
                            key={slot.id}
                            className={`px-3.5 py-2 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                              picketShift
                                ? 'bg-amber-50/70 border-amber-300'
                                : 'bg-slate-50/70 border-slate-200/80'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`w-24 sm:w-28 shrink-0 px-2.5 py-1.5 rounded-lg text-center border ${
                                  picketShift
                                    ? 'bg-amber-100 border-amber-300 text-amber-950'
                                    : 'bg-white border-slate-200 text-slate-600'
                                }`}
                              >
                                <span className="block text-[11px] font-bold">{slot.displayLabel}</span>
                                <span className="block text-[10px] font-mono opacity-80">{slot.pukul}</span>
                              </div>
                              {picketShift ? (
                                <span className="inline-flex items-center gap-1.5 font-bold text-amber-950">
                                  <Shield className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                  <span>Tugas Piket Guru (Di Luar Kelas)</span>
                                </span>
                              ) : (
                                <span className="text-[11px] text-slate-400 italic flex items-center gap-1.5">
                                  <BookOpen className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                                  <span>Jam Kosong / Tidak Mengajar</span>
                                </span>
                              )}
                            </div>

                            {picketShift && onNavigate && (
                              <button
                                onClick={() => {
                                  try {
                                    window.sessionStorage.setItem('SIMANTAP_PICKET_TAB', 'jurnal');
                                  } catch {}
                                  onNavigate('piket');
                                }}
                                className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-bold cursor-pointer shrink-0"
                              >
                                Isi Jurnal Piket
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : daySchedules.length === 0 ? (
                    <div className="text-center py-8 text-slate-400 text-xs">
                      Tidak ada jadwal pembelajaran pada hari {dayName}.
                    </div>
                  ) : (
                    /* ADMIN / KEPSEK CHRONOLOGICAL PER-PERIOD VIEW (9 JP + 3 Istirahat; Jumat 7 JP + 2 Istirahat) */
                    <div className="space-y-4">
                      {dayBellSlots.map((slot) => {
                        if (slot.type === 'break') {
                          return (
                            <div
                              key={slot.id}
                              className="px-3.5 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-2"
                            >
                              <span className="font-bold flex items-center gap-1.5">
                                <Coffee className="w-3.5 h-3.5 text-amber-600" />
                                <span>{slot.displayLabel}</span>
                              </span>
                              <span className="font-mono font-bold text-[11px]">
                                {slot.pukul} WIB {slot.note ? `· ${slot.note}` : ''}
                              </span>
                            </div>
                          );
                        }

                        const slotSchedules = daySchedules.filter((s) => s.period === slot.periodNumber);
                        return (
                          <div key={slot.id}>
                            <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-slate-100">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`w-2 h-2 rounded-full ${
                                    slotSchedules.length > 0 ? 'bg-blue-600' : 'bg-slate-300'
                                  }`}
                                />
                                <h4 className="text-xs font-bold text-slate-900">{slot.displayLabel}</h4>
                                <span className="text-[11px] font-mono text-slate-500">({slot.pukul} WIB)</span>
                              </div>
                              <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-100">
                                {slotSchedules.length} Kelas
                              </span>
                            </div>

                            {slotSchedules.length === 0 ? (
                              <p className="text-[11px] text-slate-400 italic pl-4 py-1">
                                Belum ada kelas terjadwal pada {slot.displayLabel}.
                              </p>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                                {slotSchedules.map((item) => (
                                  <div
                                    key={item.id}
                                    className="p-3 bg-slate-50 hover:bg-blue-50/50 border border-slate-200 hover:border-blue-300 rounded-lg text-xs flex flex-col justify-between transition-all group"
                                  >
                                    <div>
                                      <div className="flex items-center justify-between mb-1.5">
                                        <span
                                          className={`px-2 py-0.5 rounded font-mono font-bold text-[11px] border ${getGradeBadgeColor(
                                            item.classId
                                          )}`}
                                        >
                                          Kelas {item.classId}
                                        </span>
                                        <span className="font-mono text-[10px] font-bold text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded">
                                          {item.subjectCode}
                                        </span>
                                      </div>
                                      <h5 className="font-bold text-slate-900 line-clamp-1">
                                        {item.subjectName}
                                      </h5>
                                      <div className="flex items-center gap-1.5 text-slate-600 text-[11px] mt-1">
                                        <User className="w-3 h-3 text-slate-400 shrink-0" />
                                        <span className="line-clamp-1">{item.teacherName}</span>
                                      </div>
                                    </div>

                                    <div className="flex items-center justify-between pt-2 mt-2 border-t border-slate-200/60 text-[10px] text-slate-500 font-mono">
                                      <span className="font-semibold text-blue-700 bg-blue-100/80 px-1.5 py-0.5 rounded flex items-center gap-1">
                                        <Clock className="w-3 h-3 text-blue-600" />
                                        {item.startTime} - {item.endTime}
                                      </span>
                                      <span>Kode: {item.teacherCode}</span>
                                      {isAdmin && (
                                        <button
                                          onClick={() => handleConfirmDeleteSingle(item)}
                                          className="text-slate-400 hover:text-rose-600 p-1 transition-colors cursor-pointer rounded hover:bg-rose-50"
                                          title="Hapus sesi ini"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW 2: Matriks Mingguan per Rombel (Full 9 JP + 3 Istirahat Senin-Kamis; 7 JP + 2 Istirahat Jumat) */}
      {viewMode === 'matrix' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          {/* Mobile Vertical Day-by-Day Matrix (Zero horizontal scroll) */}
          <div className="block md:hidden space-y-3">
            {days.map((day) => {
              const slots = getBellSlotsForDay(day);
              return (
                <div key={day} className="border border-slate-200 rounded-xl overflow-hidden text-xs">
                  <div className="bg-slate-900 text-white px-3 py-2 font-bold flex items-center justify-between">
                    <span>{day}</span>
                    <span className="text-[10px] font-mono text-slate-300">
                      {day === 'Jumat' ? '7 JP + 2 Istirahat' : '9 JP + 3 Istirahat'}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {slots.map((slot) => {
                      if (slot.type === 'break') {
                        return (
                          <div
                            key={slot.id}
                            className="px-3 py-2 bg-amber-50 text-amber-900 flex items-center justify-between text-[11px] font-semibold"
                          >
                            <span>☕ {slot.displayLabel}</span>
                            <span className="font-mono">{slot.pukul}</span>
                          </div>
                        );
                      }
                      const item = filteredClassSchedules.find(
                        (s) => s.day === day && s.period === slot.periodNumber
                      );
                      return (
                        <div key={slot.id} className="p-3 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-[10px] font-bold text-blue-700 font-mono">
                              {slot.displayLabel} · {slot.pukul}
                            </span>
                            {item ? (
                              <>
                                <p className="font-bold text-slate-900 mt-0.5">
                                  {item.subjectName} ({item.subjectCode})
                                </p>
                                <p className="text-[11px] text-slate-600">
                                  {item.teacherName} · {item.teacherCode}
                                </p>
                              </>
                            ) : (
                              <p className="text-slate-400 italic mt-0.5">Kosong</p>
                            )}
                          </div>
                          {item && isAdmin && (
                            <button
                              onClick={() => handleConfirmDeleteSingle(item)}
                              className="text-slate-400 hover:text-rose-600 p-1 shrink-0"
                              title="Hapus sesi ini"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop 6-Column Matrix (All 9 JP + 3 Istirahat) */}
          <div className="hidden md:block overflow-x-auto">
            <div className="min-w-[820px] grid grid-cols-6 gap-2">
              <div className="text-center font-bold text-xs text-slate-500 py-2 bg-slate-50 rounded">
                Jam Pelajaran
              </div>
              {days.map((day) => (
                <div
                  key={day}
                  className="text-center font-bold text-xs text-slate-800 py-2 bg-slate-100/70 rounded"
                >
                  {day}
                  <span className="block text-[10px] font-normal text-slate-500 font-mono">
                    {day === 'Jumat' ? '7 JP (07.00–14.50)' : '9 JP (07.00–14.45)'}
                  </span>
                </div>
              ))}

              {getBellSlotsForDay('Senin').map((seninSlot) => {
                if (seninSlot.type === 'break') {
                  const jumatBreak =
                    seninSlot.label === 'Istirahat 1'
                      ? 'Jumat: 08.50-09.05'
                      : seninSlot.label === 'Istirahat 2'
                      ? 'Jumat: Istirahat 2 / Sholat Jumat 10.25-13.30'
                      : 'Senin–Kamis: 12.25-13.25';
                  return (
                    <div
                      key={seninSlot.id}
                      className="col-span-6 py-1.5 px-3 text-center bg-amber-50 border border-amber-200/80 rounded text-[11px] font-semibold text-amber-900 flex flex-wrap items-center justify-center gap-2"
                    >
                      <span>☕ {seninSlot.displayLabel}</span>
                      <span className="font-mono">({seninSlot.pukul})</span>
                      {seninSlot.note && <span className="text-amber-800">· {seninSlot.note}</span>}
                      <span className="text-[10px] text-amber-700 font-mono">[{jumatBreak}]</span>
                    </div>
                  );
                }

                const periodNum = seninSlot.periodNumber!;
                const selKamSlot = getBellSlotsForDay('Selasa').find((s) => s.periodNumber === periodNum);
                const jumatSlot = getBellSlotsForDay('Jumat').find((s) => s.periodNumber === periodNum);

                return (
                  <React.Fragment key={seninSlot.id}>
                    <div className="p-2.5 bg-slate-50 rounded flex flex-col justify-center items-center text-center border border-slate-100">
                      <span className="text-xs font-bold text-slate-800">{seninSlot.displayLabel}</span>
                      <span className="text-[10px] text-slate-500 font-mono mt-0.5">
                        Sen: {seninSlot.pukul}
                      </span>
                      {selKamSlot && selKamSlot.pukul !== seninSlot.pukul && (
                        <span className="text-[10px] text-slate-500 font-mono">
                          Sel–Kam: {selKamSlot.pukul}
                        </span>
                      )}
                      {jumatSlot ? (
                        <span className="text-[10px] text-blue-700 font-mono">
                          Jum: {jumatSlot.pukul}
                        </span>
                      ) : (
                        <span className="text-[9px] text-slate-400 italic">Jumat s/d Jam 7</span>
                      )}
                    </div>

                    {days.map((day) => {
                      const isDisabledFriday = day === 'Jumat' && periodNum > 7;
                      if (isDisabledFriday) {
                        return (
                          <div
                            key={`${day}-${periodNum}`}
                            className="p-2.5 rounded-lg border border-dashed border-slate-200 bg-slate-100/60 flex items-center justify-center text-[10px] text-slate-400 italic text-center"
                          >
                            Jumat 7 JP (Selesai 14.50)
                          </div>
                        );
                      }

                      const item = filteredClassSchedules.find(
                        (s) => s.day === day && s.period === periodNum
                      );
                      return (
                        <div
                          key={`${day}-${periodNum}`}
                          className={`p-2.5 rounded-lg border text-xs flex flex-col justify-between transition-all ${
                            item
                              ? 'bg-blue-50/50 border-blue-200 hover:border-blue-300'
                              : 'bg-slate-50/40 border-dashed border-slate-200'
                          }`}
                        >
                          {item ? (
                            <div>
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-bold text-blue-900 line-clamp-1">{item.subjectName}</span>
                                <span className="text-[10px] font-mono text-blue-700 bg-blue-100 px-1 rounded shrink-0">
                                  {item.subjectCode}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-1">
                                {item.teacherName}
                              </p>
                              <span className="text-[10px] text-slate-400 font-mono block mt-0.5">
                                {item.teacherCode}
                              </span>
                            </div>
                          ) : (
                            <div className="text-center text-slate-300 py-3 text-[11px]">Kosong</div>
                          )}

                          {item && isAdmin && (
                            <button
                              onClick={() => handleConfirmDeleteSingle(item)}
                              className="self-end mt-1 text-slate-400 hover:text-rose-600 p-1 cursor-pointer transition-colors"
                              title="Hapus sesi ini"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 3: Table View */}
      {viewMode === 'table' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          {/* Mobile Vertical Cards */}
          <div className="block md:hidden divide-y divide-slate-100">
            {searchedSchedules.map((s) => (
              <div key={s.id} className="p-3.5 text-xs space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 block">{s.subjectName}</span>
                    <span className="text-[11px] text-slate-600">{s.teacherName} ({s.teacherCode})</span>
                  </div>
                  <span className={`shrink-0 px-2 py-0.5 rounded font-mono font-bold text-[11px] border ${getGradeBadgeColor(s.classId)}`}>
                    {s.classId}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                  <span>{s.day} · Jam {s.period} ({s.startTime} - {s.endTime})</span>
                  {isAdmin && (
                    <button
                      onClick={() => handleConfirmDeleteSingle(s)}
                      className="p-1 text-slate-400 hover:text-rose-600 rounded"
                      title="Hapus sesi ini"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                <th className="py-2.5 px-4">Hari</th>
                <th className="py-2.5 px-4">Kelas</th>
                <th className="py-2.5 px-4">Jam Pelajaran</th>
                <th className="py-2.5 px-4">Waktu</th>
                <th className="py-2.5 px-4">Mata Pelajaran</th>
                <th className="py-2.5 px-4">Guru Pengampu</th>
                <th className="py-2.5 px-4">Kode Guru</th>
                {isAdmin && <th className="py-2.5 px-4 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {searchedSchedules.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-semibold text-slate-900">{s.day}</td>
                  <td className="py-2.5 px-4">
                    <span className={`px-2 py-0.5 rounded font-mono font-bold text-[11px] border ${getGradeBadgeColor(s.classId)}`}>
                      {s.classId}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 font-mono font-bold text-blue-700">Jam {s.period}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-500">{s.startTime} - {s.endTime}</td>
                  <td className="py-2.5 px-4 font-semibold text-slate-800">{s.subjectName}</td>
                  <td className="py-2.5 px-4">{s.teacherName}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-600 font-bold">{s.teacherCode}</td>
                  {isAdmin && (
                    <td className="py-2.5 px-4 text-right">
                      <button
                        onClick={() => handleConfirmDeleteSingle(s)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                        title="Hapus sesi ini"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmDialog && confirmDialog.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-md w-full p-6 text-xs space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-full bg-rose-50 text-rose-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {confirmDialog.title}
                </h3>
                <p className="text-slate-600 mt-1 leading-relaxed text-[11px]">
                  {confirmDialog.description}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                onClick={() => setConfirmDialog(null)}
                className="px-3.5 py-1.5 border border-slate-300 rounded-lg text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                onClick={() => {
                  confirmDialog.action();
                  setConfirmDialog(null);
                }}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-semibold transition-colors cursor-pointer shadow-xs"
              >
                {confirmDialog.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Schedule Modal with live conflict check */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-lg w-full p-6 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-sm font-bold text-slate-900">
                Penyusunan Jadwal Pembelajaran Baru
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {conflictWarning && (
              <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-2 text-rose-800">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Konflik Jadwal Ditemukan:</span>
                  <p className="mt-0.5 text-[11px] leading-relaxed">{conflictWarning}</p>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Rombel / Kelas</label>
                  <select
                    value={formData.classId}
                    onChange={(e) => setFormData({ ...formData, classId: e.target.value })}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-bold text-blue-700 bg-white"
                  >
                    {classes.map((c) => (
                      <option key={c.classId} value={c.classId}>
                        Kelas {c.classId}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Hari</label>
                  <select
                    value={formData.day}
                    onChange={(e) => {
                      const nextDay = e.target.value as 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat';
                      const maxP = nextDay === 'Jumat' ? 7 : 9;
                      const nextPeriod = Math.min(formData.period, maxP);
                      const bell = getLessonPeriodTime(nextDay, nextPeriod);
                      setFormData({
                        ...formData,
                        day: nextDay,
                        period: nextPeriod,
                        startTime: bell.startTime,
                        endTime: bell.endTime,
                      });
                    }}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-900"
                  >
                    {days.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jam Pelajaran Ke-</label>
                  <select
                    value={formData.period}
                    onChange={(e) => {
                      const p = Number(e.target.value);
                      const bell = getLessonPeriodTime(formData.day, p);
                      setFormData({
                        ...formData,
                        period: p,
                        startTime: bell.startTime,
                        endTime: bell.endTime,
                      });
                    }}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono font-bold text-slate-900"
                  >
                    {getLessonSlotsForDay(formData.day).map((slot) => (
                      <option key={slot.id} value={slot.periodNumber}>
                        {slot.displayLabel} ({slot.pukul})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jam Mulai</label>
                  <input
                    type="time"
                    value={formData.startTime}
                    onChange={(e) => setFormData({ ...formData, startTime: e.target.value })}
                    required
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-slate-900"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jam Selesai</label>
                  <input
                    type="time"
                    value={formData.endTime}
                    onChange={(e) => setFormData({ ...formData, endTime: e.target.value })}
                    required
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Guru Pengampu (Kode Guru Mapel)
                </label>
                <select
                  value={formData.teacherCode}
                  onChange={(e) => handleTeacherChange(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-900"
                >
                  {teachers.map((t) => (
                    <option key={t.id} value={t.teacherCode}>
                      {t.name} ({t.teacherCode} - {t.subject})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Mata Pelajaran</label>
                <select
                  value={formData.subjectCode}
                  onChange={(e) => setFormData({ ...formData, subjectCode: e.target.value })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-900 font-semibold"
                >
                  {subjects.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 mt-4">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg font-semibold transition-colors shadow-2xs cursor-pointer"
                >
                  Simpan Jadwal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
