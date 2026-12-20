import React, { useState, useMemo } from 'react';
import {
  CalendarDays,
  CheckSquare,
  Award,
  Clock,
  ArrowRight,
  Sparkles,
  BookOpen,
  DoorClosed,
  AlertCircle,
  Calendar,
  CheckCircle2,
  Shield,
  ClipboardList,
  Coffee,
  FileText,
  DoorOpen,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { StatCard } from '../common/StatCard';
import {
  resolveTeacherProfile,
  getTeacherSchedules,
  getTeacherConsolidatedSchedules,
  getTeacherTaughtClasses,
  getTeacherPicketSchedules,
  getTeacherGatePicketSchedules,
  getTeacherPicketJournals,
} from '../../utils/teacherScheduleHelper';
import {
  getBellSlotsForDay,
  getBellSlotByLabel,
  formatJamKeDisplay,
  getSlotSortOrder,
  normalizePicketPeriodLabel,
  SCHOOL_DAYS,
} from '../../utils/schoolBellSchedule';
import { isKbmJournalSession } from '../../utils/attendancePolicyHelper';
import {
  detectTeacherReligion,
  getEffectiveTeacherClassIds,
  filterStudentsForSubjectClass,
  formatReligionClassLabel,
  RELIGION_SUBJECT_LABEL,
} from '../../utils/religionHelper';

const DAYS_LIST = SCHOOL_DAYS;

export const GuruDashboard: React.FC<{ onNavigate: (menuId: string) => void }> = ({ onNavigate }) => {
  const {
    schedules,
    students,
    classes,
    attendanceSessions,
    settings,
    teachers,
    picketSchedules,
    gatePicketSchedules,
    picketJournals,
  } = useSchool();
  const { currentUser } = useAuth();

  // Determine current day of week in Indonesian
  const todayDayName = useMemo(() => {
    const dayIndex = new Date().getDay(); // 0 is Sunday, 1 is Monday ...
    const idDays = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const currentName = idDays[dayIndex];
    // If weekend (Sabtu/Minggu), default to Senin for 5-day school schedule context
    return currentName === 'Minggu' || currentName === 'Sabtu' ? 'Senin' : currentName;
  }, []);

  // Selected day state defaults to today's day (e.g. Senin)
  const [selectedDay, setSelectedDay] = useState<string>(todayDayName);

  // High-precision teacher resolution (never defaults to arbitrary codes like G01)
  const teacherProfile = useMemo(() => {
    return resolveTeacherProfile(currentUser, teachers);
  }, [currentUser, teachers]);

  const teacherCode = teacherProfile.teacherCode;
  const teacherName = teacherProfile.teacherName || currentUser?.name || 'Bapak/Ibu Guru';
  const teacherSubject = teacherProfile.subject || currentUser?.subject || 'Mata Pelajaran';

  // Strict isolation: only this teacher's teaching schedules from system data
  const myRawSchedules = useMemo(() => {
    return getTeacherSchedules(schedules, currentUser, teachers);
  }, [schedules, currentUser, teachers]);

  // Consolidate contiguous periods (e.g. Jam 1-3 07:00-09:15)
  const myConsolidatedSchedules = useMemo(() => {
    return getTeacherConsolidatedSchedules(schedules, currentUser, teachers);
  }, [schedules, currentUser, teachers]);

  // Schedules for the selected day, sorted by period (Jam Ke-1, Ke-2, etc.)
  const daySchedules = useMemo(() => {
    return myConsolidatedSchedules
      .filter((s) => s.day === selectedDay)
      .sort((a, b) => a.period - b.period);
  }, [myConsolidatedSchedules, selectedDay]);

  // Detect if this teacher teaches a religious education subject (PAH, PAKP, PAKK, PAI, PAB, PAKH)
  const teacherReligion = useMemo(() => {
    return detectTeacherReligion(teacherSubject, myRawSchedules);
  }, [teacherSubject, myRawSchedules]);

  // Unique classes taught by this teacher (auto-includes matching religion rombels for PAH/PAKP/PAKK/PAI)
  const myClasses = useMemo(() => {
    const scheduled = getTeacherTaughtClasses(schedules, currentUser, teachers);
    return getEffectiveTeacherClassIds({
      scheduledClassIds: scheduled,
      teacherReligion,
      students,
      classes,
    });
  }, [schedules, currentUser, teachers, teacherReligion, students, classes]);

  const myReligionStudentCount = useMemo(() => {
    if (!teacherReligion) return 0;
    const uniqueIds = new Set<string>();
    myClasses.forEach((cid) => {
      filterStudentsForSubjectClass(students, cid, teacherReligion, { activeOnly: true }).forEach((s) =>
        uniqueIds.add(s.id)
      );
    });
    return uniqueIds.size;
  }, [teacherReligion, myClasses, students]);

  // Integrated Jadwal Piket Guru for this teacher (appears automatically if uploaded in Picket Master)
  const myPicketSchedules = useMemo(() => {
    const dayOrder: Record<string, number> = { Senin: 1, Selasa: 2, Rabu: 3, Kamis: 4, Jumat: 5, Sabtu: 6 };
    return [...getTeacherPicketSchedules(picketSchedules, currentUser, teachers)].sort((a, b) => {
      const dDiff = (dayOrder[a.day] || 99) - (dayOrder[b.day] || 99);
      if (dDiff !== 0) return dDiff;
      return getSlotSortOrder(a.day, a.period) - getSlotSortOrder(b.day, b.period);
    });
  }, [picketSchedules, currentUser, teachers]);

  const myPicketJournals = useMemo(() => {
    return getTeacherPicketJournals(picketJournals, currentUser, teachers);
  }, [picketJournals, currentUser, teachers]);

  const myTodayPicket = useMemo(() => {
    return myPicketSchedules.filter((p) => p.day === todayDayName);
  }, [myPicketSchedules, todayDayName]);

  // Integrated Piket Gerbang Sekolah (2 guru/hari, 1x per bulan) synced from Admin Master
  const myGatePicketSchedules = useMemo(() => {
    return getTeacherGatePicketSchedules(gatePicketSchedules, currentUser, teachers);
  }, [gatePicketSchedules, currentUser, teachers]);

  const selectedDayBellSlots = useMemo(() => getBellSlotsForDay(selectedDay), [selectedDay]);
  const selectedDayLessonCount = selectedDay === 'Jumat' ? 7 : 9;
  const selectedDayBreakCount = selectedDay === 'Jumat' ? 2 : 3;

  // Today's date string
  const todayDateStr = new Date().toISOString().split('T')[0];

  // Calculate accurate weekly JP based on schedule time spans (45 min per JP, min 1 JP per slot)
  const totalWeeklyJP = useMemo(() => {
    const parseMin = (t?: string) => {
      if (!t || !t.includes(':')) return 0;
      const [h, m] = t.split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    };
    return myRawSchedules.reduce((sum, s) => {
      const diff = parseMin(s.endTime) - parseMin(s.startTime);
      const jp = diff >= 40 ? Math.max(1, Math.round(diff / 45)) : 1;
      return sum + jp;
    }, 0);
  }, [myRawSchedules]);

  const pendingAttendanceCount = useMemo(() => {
    if (selectedDay !== todayDayName) return daySchedules.length;
    return daySchedules.filter((sch) => {
      const done = attendanceSessions.some(
        (ses) =>
          isKbmJournalSession(ses) &&
          ses.date === todayDateStr &&
          (ses.scheduleId === sch.id ||
            sch.allScheduleIds.includes(ses.scheduleId) ||
            (ses.classId === sch.classId &&
              ses.subjectCode === sch.subjectCode &&
              ses.period === sch.period))
      );
      return !done;
    }).length;
  }, [daySchedules, attendanceSessions, todayDateStr, selectedDay, todayDayName]);

  // Group schedules by days to show teaching summary
  const scheduleDaysSummary = useMemo(() => {
    const summary: Record<string, number> = {};
    DAYS_LIST.forEach((d) => {
      summary[d] = myConsolidatedSchedules.filter((s) => s.day === d).length;
    });
    return summary;
  }, [myConsolidatedSchedules]);

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Welcome Banner */}
      <div className="bg-gradient-to-r from-blue-900 via-slate-900 to-indigo-950 rounded-2xl p-4 sm:p-6 text-white shadow-lg border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="text-[11px] sm:text-xs font-semibold text-blue-400 uppercase tracking-widest">
              Portal Guru Pengampu
            </span>
            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-bold bg-blue-500/20 text-blue-300 border border-blue-400/30">
              Hari Ini: {todayDayName}
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white mt-1 leading-snug">
            Selamat Datang, {teacherName}
          </h2>
          <p className="text-[11px] sm:text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
            Kode Guru: <strong className="text-white font-mono">{teacherCode || '-'}</strong> · Mengampu <strong className="text-white">{teacherSubject}</strong> · Tahun Ajaran {settings.activeAcademicYear} ({settings.activeSemester})
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => onNavigate('attendance')}
            className="w-full md:w-auto justify-center flex items-center gap-2 px-4 py-2.5 sm:py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl sm:rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <CheckSquare className="w-4 h-4" />
            <span>Isi Jurnal KBM</span>
          </button>
        </div>
      </div>

      {/* Automatic Religion Routing Banner for PAH / PAKP / PAKK / PAI */}
      {teacherReligion && (
        <div
          className={`rounded-xl px-4 py-3 border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
            myReligionStudentCount > 0
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <Sparkles
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                myReligionStudentCount > 0 ? 'text-emerald-600' : 'text-amber-600'
              }`}
            />
            <div>
              <strong className="font-bold">
                Deteksi Otomatis Siswa {RELIGION_SUBJECT_LABEL[teacherReligion]}
              </strong>
              <p className="text-[11px] opacity-90 mt-0.5 leading-relaxed">
                {myReligionStudentCount > 0 ? (
                  <>
                    Sistem mendeteksi <strong>{myReligionStudentCount} siswa aktif</strong> beragama{' '}
                    <strong>{teacherReligion}</strong> di <strong>{myClasses.length} rombel</strong> ({myClasses.join(', ')}). Rombel dan siswa otomatis tampil pada Jurnal KBM, Penilaian, Sikap, dan Pelanggaran.
                  </>
                ) : (
                  <>
                    Belum ada siswa beragama <strong>{teacherReligion}</strong> yang tercatat pada kolom Agama di Data Master Siswa. Minta Admin melengkapi kolom <strong>Agama</strong> pada Master Siswa agar rombel &amp; daftar siswa Anda terisi otomatis.
                  </>
                )}
              </p>
            </div>
          </div>
          <button
            onClick={() => onNavigate('grading')}
            className="px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0 self-start sm:self-center"
          >
            Buka Penilaian ({myReligionStudentCount} Siswa)
          </button>
        </div>
      )}

      {/* KPI Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
        <StatCard
          title={`Jadwal Hari ${selectedDay}`}
          value={`${daySchedules.length} Sesi KBM`}
          subtitle={selectedDay === todayDayName ? 'Sesi tatap muka hari ini' : `Tatap muka hari ${selectedDay}`}
          icon={CalendarDays}
          accentColor="blue"
        />
        <StatCard
          title="Kelas Mengajar Saya"
          value={`${myClasses.length} Rombel`}
          subtitle={myClasses.length > 0 ? `Kelas: ${myClasses.join(', ')}` : 'Belum ada kelas'}
          icon={DoorClosed}
          accentColor="emerald"
        />
        <StatCard
          title="Presensi Belum Terisi"
          value={`${pendingAttendanceCount} Sesi`}
          subtitle={pendingAttendanceCount === 0 ? 'Semua sesi sudah dipresensi' : 'Memerlukan entri absensi'}
          icon={AlertCircle}
          accentColor={pendingAttendanceCount > 0 ? 'amber' : 'emerald'}
        />
        <StatCard
          title="Total Jam Mengajar"
          value={`${totalWeeklyJP} JP / Minggu`}
          subtitle={`${myConsolidatedSchedules.length} sesi tatap muka`}
          icon={Clock}
          accentColor="purple"
        />
      </div>

      {/* Day Selector & Daily Teaching Schedule */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 shadow-xs space-y-3.5 sm:space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 border-b border-slate-100 pb-3.5 sm:pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Jadwal KBM Hari {selectedDay}
              </h3>
              {selectedDay === todayDayName && (
                <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full border border-emerald-200">
                  Hari Aktif Sekarang
                </span>
              )}
            </div>
            <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 leading-relaxed">
              Struktur jam sekolah hari {selectedDay}: <strong className="text-slate-700">{selectedDayLessonCount} Jam Pelajaran</strong> + <strong className="text-amber-700">{selectedDayBreakCount} Istirahat</strong>. Klik jadwal mengajar Anda untuk langsung membuka lembar presensi.
            </p>
          </div>

          <button
            onClick={() => onNavigate('guru_schedule')}
            className="text-xs text-blue-600 hover:underline font-semibold flex items-center gap-1 cursor-pointer shrink-0 self-start sm:self-center"
          >
            <span>Lihat Matriks Mingguan Penuh</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Day Pills Switcher */}
        <div className="flex sm:flex-wrap items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
          <span className="text-xs font-semibold text-slate-600 mr-1 flex items-center gap-1 shrink-0">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden sm:inline">Pilih Hari:</span>
          </span>
          {DAYS_LIST.map((day) => {
            const isSelected = selectedDay === day;
            const isToday = todayDayName === day;
            const count = scheduleDaysSummary[day] || 0;

            return (
              <button
                key={day}
                onClick={() => setSelectedDay(day)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-blue-700 text-white shadow-xs font-semibold'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                <span>{day}</span>
                {isToday && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isSelected ? 'bg-emerald-300' : 'bg-emerald-500'
                    }`}
                  />
                )}
                <span
                  className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                    isSelected ? 'bg-blue-800 text-blue-200' : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Full Chronological School Bell Timeline (9 JP + 3 Istirahat Senin-Kamis; 7 JP + 2 Istirahat Jumat) */}
        <div className="space-y-2 pt-2">
          {selectedDayBellSlots.map((slot) => {
            const picketShift = myPicketSchedules.find(
              (p) =>
                p.day === selectedDay &&
                normalizePicketPeriodLabel(p.period).toLowerCase() === slot.label.toLowerCase()
            );

            if (slot.type === 'break') {
              return (
                <div
                  key={slot.id}
                  className="px-3.5 py-2.5 rounded-xl border bg-amber-50/70 border-amber-200 text-amber-900 flex flex-wrap items-center justify-between gap-2 text-xs"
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
                </div>
              );
            }

            // Lesson slot (Jam Ke-1 .. 9 or 1 .. 7 on Jumat)
            // Support multiple parallel sessions on the same period (e.g. Guru Agama teaching 7F & 7G simultaneously)
            const matchedSchedules = daySchedules.filter(
              (s) =>
                slot.periodNumber !== undefined &&
                (s.period === slot.periodNumber || s.rawPeriods.includes(slot.periodNumber))
            );

            if (matchedSchedules.length > 0) {
              return (
                <React.Fragment key={slot.id}>
                  {matchedSchedules.map((matchedSch) => {
                    const isSubmitted =
                      selectedDay === todayDayName &&
                      attendanceSessions.some(
                        (ses) =>
                          ses.date === todayDateStr &&
                          (ses.scheduleId === matchedSch.id ||
                            matchedSch.allScheduleIds.includes(ses.scheduleId) ||
                            (ses.classId === matchedSch.classId &&
                              ses.subjectCode === matchedSch.subjectCode &&
                              ses.period === matchedSch.period))
                      );

                    return (
                      <div
                        key={`${slot.id}_${matchedSch.id}`}
                        className="p-3.5 rounded-xl border border-blue-200 bg-white hover:border-blue-400 hover:shadow-xs transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-24 sm:w-28 shrink-0 px-2.5 py-2 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-center">
                            <span className="block text-[11px] font-bold">{slot.displayLabel}</span>
                            <span className="block text-[10px] font-mono text-blue-700 mt-0.5">{slot.pukul}</span>
                          </div>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded bg-blue-700 text-white font-mono font-bold text-[11px]">
                                {formatReligionClassLabel(matchedSch.classId)}
                              </span>
                              <span className="font-bold text-slate-900 text-sm">{matchedSch.subjectName}</span>
                              {matchedSch.periodCount > 1 && (
                                <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                                  {matchedSch.periodDisplay} ({matchedSch.periodCount} JP)
                                </span>
                              )}
                              {picketShift && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                                  <Shield className="w-3 h-3" />
                                  <span>Piket</span>
                                </span>
                              )}
                            </div>
                            <p className="text-slate-500 text-[11px] mt-1">
                              Kode Mapel: <strong className="font-mono text-slate-700">{matchedSch.subjectCode}</strong> · Pengajar: {matchedSch.teacherName}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isSubmitted ? (
                            <span className="flex items-center gap-1.5 text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg font-semibold text-xs">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                              <span>Presensi Selesai</span>
                            </span>
                          ) : (
                            <button
                              onClick={() => {
                                try {
                                  sessionStorage.setItem('SIMANTAP_targetScheduleId', matchedSch.id);
                                  sessionStorage.setItem('SIMANTAP_targetDate', todayDateStr);
                                } catch {}
                                onNavigate('attendance');
                              }}
                              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg font-semibold text-xs shadow-xs transition-colors cursor-pointer"
                            >
                              <CheckSquare className="w-3.5 h-3.5" />
                              <span>Buka Presensi</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </React.Fragment>
              );
            }

            // Not teaching a class in this period: either on picket duty or free slot
            return (
              <div
                key={slot.id}
                className={`px-3.5 py-2.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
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
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-1.5 font-bold text-amber-950">
                        <Shield className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>Tugas Piket Guru (Di Luar Kelas)</span>
                      </span>
                      <p className="text-[11px] text-amber-800 mt-0.5">
                        Bertugas mencatat kejadian luar kelas, izin siswa, dan pelanggaran jam piket.
                      </p>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400 italic flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                      <span>Jam Kosong / Tidak Ada Jadwal Mengajar</span>
                    </span>
                  )}
                </div>

                {picketShift && (
                  <button
                    onClick={() => {
                      try {
                        window.sessionStorage.setItem('SIMANTAP_PICKET_TAB', 'jurnal');
                      } catch {}
                      onNavigate('piket');
                    }}
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    Isi Jurnal Piket
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Integrated Jadwal Piket Guru Section (Directly Below Jadwal Pembelajaran) */}
      <div className="bg-white border border-amber-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-100 pb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Shield className="w-4 h-4 text-amber-600" />
                <span>Jadwal Piket Guru</span>
              </h3>
              {myTodayPicket.length > 0 && (
                <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full border border-amber-300">
                  Bertugas Piket Hari Ini ({todayDayName})
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {myPicketSchedules.length > 0
                ? 'Catat kejadian di luar kelas, izin keluar/pulang siswa (terhubung otomatis ke Wali Kelas), dan poin pelanggaran siswa selama jam piket.'
                : 'Jadwal piket guru tampil otomatis sesuai Master Jadwal Piket yang diunggah oleh Admin.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {myPicketSchedules.length > 0 && (
              <button
                onClick={() => {
                  try {
                    window.sessionStorage.setItem('SIMANTAP_PICKET_TAB', 'jurnal');
                  } catch {}
                  onNavigate('piket');
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Isi Jurnal Piket ({myPicketJournals.length})</span>
              </button>
            )}
            <button
              onClick={() => onNavigate('piket')}
              className="text-xs text-blue-600 hover:underline font-semibold flex items-center gap-1 cursor-pointer"
            >
              <span>Buka Menu Piket</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {myPicketSchedules.length === 0 ? (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-500 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              Belum ada shift piket pribadi yang tercantum untuk akun Anda di Master Jadwal Piket Admin.
            </span>
            <button
              onClick={() => onNavigate('piket')}
              className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-slate-700 font-semibold text-xs cursor-pointer shrink-0"
            >
              Lihat Master Piket Sekolah
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {myPicketSchedules.map((pkt) => {
              const isToday = pkt.day === todayDayName;
              const pukul = pkt.timeRange || getBellSlotByLabel(pkt.day, pkt.period)?.pukul;
              const isBreak = pkt.period.toLowerCase().includes('istirahat');
              return (
                <div
                  key={pkt.id}
                  className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs ${
                    isToday
                      ? 'bg-amber-50 border-amber-300'
                      : 'bg-slate-50/70 border-slate-200'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-900 text-sm">{pkt.day}</span>
                      <span
                        className={`font-mono font-bold text-[11px] px-2 py-0.5 rounded ${
                          isBreak
                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                            : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {formatJamKeDisplay(pkt.period)}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-600 mt-1">
                      {pukul ? `Pukul ${pukul} WIB` : pkt.teacherName}
                    </p>
                  </div>
                  {isToday ? (
                    <span className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                      Aktif Hari Ini
                    </span>
                  ) : (
                    <span className="px-2 py-1 rounded-lg bg-slate-200 text-slate-600 text-[10px] font-semibold shrink-0">
                      Terjadwal
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Synced Piket Gerbang Sekolah Strip (2–3 Guru / Hari · 1–4x Sebulan) */}
        <div className="pt-4 border-t border-amber-100 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <DoorOpen className="w-4 h-4 text-indigo-600 shrink-0" />
              <h4 className="text-xs font-bold text-slate-900">
                Jadwal Piket Gerbang Sekolah Saya (1–4x / Bulan)
              </h4>
            </div>
            <button
              onClick={() => {
                try {
                  window.sessionStorage.setItem('SIMANTAP_PICKET_TAB', 'gerbang');
                } catch {}
                onNavigate('piket');
              }}
              className="text-xs text-indigo-700 hover:underline font-semibold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>Lihat Semua Tanggal Gerbang</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {myGatePicketSchedules.length === 0 ? (
            <p className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-xl px-3.5 py-2.5">
              Belum ada tanggal piket gerbang untuk akun Anda di Master Piket Gerbang Sekolah.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {myGatePicketSchedules.slice(0, 8).map((gp) => {
                const isToday = gp.date === todayDateStr;
                const formatted = new Date(`${gp.date}T00:00:00`).toLocaleDateString('id-ID', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                });
                return (
                  <div
                    key={gp.id}
                    className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                      isToday
                        ? 'bg-emerald-50 border-emerald-300'
                        : 'bg-indigo-50/50 border-indigo-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">
                        {gp.day}, {formatted}
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5 truncate">
                        Pukul <span className="font-mono font-semibold">{gp.timeRange || '06.30-07.15'}</span> · Rekan:{' '}
                        <strong className="text-slate-800">{gp.partnerName}</strong>
                      </p>
                    </div>
                    {isToday ? (
                      <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                        Hari Ini
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-semibold shrink-0">
                        Gerbang
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Quick Action Navigation Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          onClick={() => onNavigate('rekap_jurnal_guru')}
          className="bg-white border border-slate-200 hover:border-emerald-500 rounded-xl p-4 shadow-xs transition-all cursor-pointer group"
        >
          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2">
            <FileText className="w-4 h-4" />
          </div>
          <h4 className="text-xs font-bold text-slate-900 group-hover:text-emerald-700">
            Rekap Jurnal Mengajar
          </h4>
          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
            Lihat rekap jurnal pembelajaran Harian, Mingguan, dan Bulanan serta unduh laporan Excel &amp; PDF resmi.
          </p>
        </div>

        <div
          onClick={() => onNavigate('grading')}
          className="bg-white border border-slate-200 hover:border-blue-500 rounded-xl p-4 shadow-xs transition-all cursor-pointer group"
        >
          <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center mb-2">
            <Award className="w-4 h-4" />
          </div>
          <h4 className="text-xs font-bold text-slate-900 group-hover:text-blue-700">Input Nilai Akademik Siswa</h4>
          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
            Kelola nilai Tugas, Kuis, Praktik, PH, PTS, dan PAS dengan kalkulasi tuntas otomatis (KKM 75).
          </p>
        </div>

        <div
          onClick={() => onNavigate('violations')}
          className="bg-white border border-slate-200 hover:border-rose-500 rounded-xl p-4 shadow-xs transition-all cursor-pointer group"
        >
          <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center mb-2">
            <AlertCircle className="w-4 h-4" />
          </div>
          <h4 className="text-xs font-bold text-slate-900 group-hover:text-rose-700">Catat Pelanggaran KBM</h4>
          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
            Laporkan kejadian pelanggaran tata tertib siswa. Akumulasi {'>'} 30 poin otomatis terintegrasi ke ruang Bimbingan Konseling (BK).
          </p>
        </div>

        <div
          onClick={() => onNavigate('attitude')}
          className="bg-white border border-slate-200 hover:border-purple-500 rounded-xl p-4 shadow-xs transition-all cursor-pointer group"
        >
          <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center mb-2">
            <Sparkles className="w-4 h-4" />
          </div>
          <h4 className="text-xs font-bold text-slate-900 group-hover:text-purple-700">Penilaian Sikap & Karakter</h4>
          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
            Evaluasi 7 aspek budi pekerti (Disiplin, Kejujuran, Kerja Sama, Santun, Tanggung Jawab, dll).
          </p>
        </div>
      </div>
    </div>
  );
};
