import React, { useState, useMemo } from 'react';
import { Clock, CheckCircle2, AlertCircle, Bell, Search } from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { getTeacherSchedules } from '../../utils/teacherScheduleHelper';

const parseTimeToMin = (t?: string) => {
  if (!t || !t.includes(':')) return -1;
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

export const MonitoringView: React.FC = () => {
  const { schedules, attendanceSessions, teachers, addNotification } = useSchool();
  const { activeRole, currentUser } = useAuth();
  const isGuru = activeRole === 'guru_mapel';

  const [now] = useState(() => new Date());
  const today = now.toISOString().split('T')[0];
  const todayDayName = useMemo(() => {
    const idDays = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const name = idDays[now.getDay()];
    return name === 'Minggu' ? 'Senin' : name;
  }, [now]);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedDay, setSelectedDay] = useState<string>(todayDayName);
  const [notifiedTeachers, setNotifiedTeachers] = useState<Set<string>>(new Set());
  const [notificationToast, setNotificationToast] = useState<string | null>(null);

  // Scope base schedules strictly by role (Guru Mapel sees only their own schedules)
  const scopedSchedules = useMemo(() => {
    if (isGuru) {
      return getTeacherSchedules(schedules, currentUser, teachers);
    }
    return schedules;
  }, [isGuru, schedules, currentUser, teachers]);

  const todaysSchedules = useMemo(
    () => scopedSchedules.filter((s) => s.day === selectedDay).sort((a, b) => a.period - b.period),
    [scopedSchedules, selectedDay]
  );

  const visibleRows = useMemo(() => {
    return todaysSchedules.map((sch) => {
      const ses = attendanceSessions.find(
        (s) =>
          s.date === today &&
          (s.scheduleId === sch.id ||
            (s.classId === sch.classId && s.subjectCode === sch.subjectCode && s.period === sch.period))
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
      if (searchTerm) {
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

  const handleSendReminder = (teacherCode: string, teacherName: string, classId: string, subjectName: string) => {
    setNotifiedTeachers((prev) => new Set(prev).add(`${teacherCode}_${classId}`));
    addNotification({
      title: `Pengingat Presensi KBM: Kelas ${classId}`,
      message: `Mohon Bapak/Ibu ${teacherName} segera melengkapi presensi dan jurnal KBM mata pelajaran ${subjectName} di Kelas ${classId} (${today}).`,
      type: 'warning',
      targetRoles: ['guru_mapel'],
      targetClassId: classId,
      targetTeacherCode: teacherCode,
      actionLink: 'attendance',
    });
    setNotificationToast(`Pengingat berhasil dikirimkan ke guru ${teacherName} (${teacherCode}) via sistem notifikasi internal.`);
    setTimeout(() => setNotificationToast(null), 4000);
  };

  // Counters strictly computed from visibleRows (never leaks school-wide counts to Guru Mapel)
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
              : 'Monitoring Pembelajaran & Presensi Kelas Hari Ini'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isGuru
              ? 'Menampilkan status pengisian presensi dan jurnal sesi pembelajaran Anda'
              : 'Pengawasan eksekutif terhadap kehadiran guru, ketertiban absensi, dan administrasi jurnal KBM'}
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono">
          <span>Tanggal: <strong className="text-slate-900">{today}</strong></span>
        </div>
      </div>

      {notificationToast && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{notificationToast}</span>
          </div>
          <button onClick={() => setNotificationToast(null)} className="text-emerald-600 font-bold hover:text-emerald-900 text-xs px-2 cursor-pointer">✕</button>
        </div>
      )}

      {/* Day Selector (wraps cleanly on mobile — no horizontal scroll) */}
      <div className="flex flex-wrap items-center gap-1.5">
        {['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'].map((day) => {
          const count = scopedSchedules.filter((s) => s.day === day).length;
          return (
            <button
              key={day}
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

      {/* Status Counters Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div
          onClick={() => setFilterStatus('completed')}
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
          onClick={() => setFilterStatus('ongoing')}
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
          onClick={() => setFilterStatus('late')}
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
            {isGuru ? 'Menunggu pengisian presensi Anda' : 'Memerlukan pengawasan kepala sekolah'}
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
            onClick={() => setFilterStatus('ALL')}
            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              filterStatus === 'ALL'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Tampilkan Semua ({visibleRows.length})
          </button>
        </div>
      </div>

      {/* Mobile Vertical Card List (< md) */}
      <div className="block md:hidden space-y-2.5">
        {filteredRows.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-200 rounded-xl p-8 text-center text-xs text-slate-400">
            Tidak ada sesi pembelajaran untuk filter saat ini.
          </div>
        ) : (
          filteredRows.map(({ schedule, statusType, isCompleted }) => {
            const reminderKey = `${schedule.teacherCode}_${schedule.classId}`;
            const isNotified = notifiedTeachers.has(reminderKey);
            return (
              <div key={schedule.id} className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-blue-700">Kelas {schedule.classId} · {schedule.subjectName}</span>
                  <span className="font-mono text-[11px] text-slate-500">Jam {schedule.period}</span>
                </div>
                <div className="text-slate-700">
                  <span className="font-medium">{schedule.teacherName}</span>
                  <span className="text-slate-400 font-mono text-[10px] ml-1.5">({schedule.startTime} - {schedule.endTime})</span>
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

                  {!isGuru && statusType === 'late' && !isCompleted && (
                    <button
                      onClick={() => handleSendReminder(schedule.teacherCode, schedule.teacherName, schedule.classId, schedule.subjectName)}
                      disabled={isNotified}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                        isNotified
                          ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                          : 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 cursor-pointer'
                      }`}
                    >
                      <Bell className="w-3 h-3" />
                      <span>{isNotified ? 'Terkirim' : 'Ingatkan'}</span>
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
              {!isGuru && <th className="py-2.5 px-4 text-right">Tindakan</th>}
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
                const reminderKey = `${schedule.teacherCode}_${schedule.classId}`;
                const isNotified = notifiedTeachers.has(reminderKey);

                return (
                  <tr key={schedule.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-bold text-blue-700">{schedule.classId}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{schedule.subjectName}</td>
                    <td className="py-2.5 px-4">
                      <span className="text-slate-800 block font-medium">{schedule.teacherName}</span>
                      <span className="text-[10px] text-slate-400 font-mono">Kode: {schedule.teacherCode}</span>
                    </td>
                    <td className="py-2.5 px-3 font-mono font-medium text-slate-600">Jam {schedule.period}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-500">{schedule.startTime} - {schedule.endTime}</td>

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
                        <span className="text-emerald-700 font-semibold text-[11px]">✓ Jurnal Terisi</span>
                      ) : (
                        <span className="text-slate-400 text-[11px]">Belum Submit</span>
                      )}
                    </td>

                    {!isGuru && (
                      <td className="py-2.5 px-4 text-right">
                        {statusType === 'late' ? (
                          <button
                            onClick={() => handleSendReminder(schedule.teacherCode, schedule.teacherName, schedule.classId, schedule.subjectName)}
                            disabled={isNotified}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold transition-colors ${
                              isNotified
                                ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                : 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 cursor-pointer'
                            }`}
                          >
                            <Bell className="w-3 h-3" />
                            <span>{isNotified ? 'Terkirim' : 'Kirim Peringatan'}</span>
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
    </div>
  );
};
