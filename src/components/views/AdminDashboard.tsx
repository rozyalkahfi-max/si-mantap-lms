import React, { useState } from 'react';
import {
  Users,
  GraduationCap,
  DoorClosed,
  BookOpen,
  CalendarDays,
  UserCog,
  CheckCircle2,
  TrendingUp,
  FileSpreadsheet,
  ArrowRight,
  ShieldCheck,
  RotateCcw,
  Download,
  Settings,
  Lock,
  Shield,
  Printer,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { isTeacherBK } from '../../utils/storage';
import { StatCard } from '../common/StatCard';
import { InteractiveBarChart, DonutChart } from '../common/InteractiveCharts';

export const AdminDashboard: React.FC<{ onNavigate: (menuId: string) => void }> = ({ onNavigate }) => {
  const {
    students,
    teachers,
    classes,
    subjects,
    schedules,
    picketSchedules,
    attendanceSessions,
    grades,
    dailyScores,
    attitudes,
    violations,
    counselingRecords,
    picketJournals,
    activityLogs,
    clearAllExceptAdmin,
    exportDataBackup,
    isDataProtected,
  } = useSchool();

  const { allUsers } = useAuth();
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');

  const totalStudents = students.length;
  const activeStudents = students.filter((s) => s.status === 'Aktif').length;
  const totalTeachers = teachers.length;
  const activeTeachers = teachers.filter((t) => t.status === 'Aktif').length;
  const totalClasses = classes.length;
  const totalSubjects = subjects.length;
  const totalSchedules = schedules.length;

  // Grade breakdown: Kelas 7, 8, 9
  const grade7Count = students.filter((s) => s.classId.startsWith('7')).length;
  const grade8Count = students.filter((s) => s.classId.startsWith('8')).length;
  const grade9Count = students.filter((s) => s.classId.startsWith('9')).length;

  const barData = [
    { label: 'Tingkat 7 (7A–7H)', value: grade7Count, color: '#1d4ed8' },
    { label: 'Tingkat 8 (8A–8H)', value: grade8Count, color: '#2563eb' },
    { label: 'Tingkat 9 (9A–9H)', value: grade9Count, color: '#3b82f6' },
  ];

  const managementCount = teachers.filter(
    (t) => t.role === 'kepala_sekolah' || t.role === 'admin_operator'
  ).length;

  const roleDonut = [
    { label: 'Wali Kelas', value: teachers.filter((t) => t.classId).length, color: '#4f46e5' },
    { label: 'Guru Mapel', value: teachers.filter((t) => !t.classId && !isTeacherBK(t) && t.role === 'guru_mapel').length, color: '#0284c7' },
    { label: 'Guru BK', value: teachers.filter(isTeacherBK).length, color: '#d97706' },
    { label: 'Manajemen', value: managementCount, color: '#059669' },
  ];

  const handleProtectedReset = () => {
    setResetConfirmText('');
    setIsResetModalOpen(true);
  };

  const handleConfirmReset = () => {
    if (isDataProtected && resetConfirmText.trim().toUpperCase() !== 'RESET') {
      return;
    }
    clearAllExceptAdmin();
    setIsResetModalOpen(false);
    setResetConfirmText('');
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Welcome Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 rounded-2xl p-4 sm:p-6 text-white shadow-lg border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="text-[11px] sm:text-xs font-semibold text-blue-400 uppercase tracking-widest">
              Portal Administrasi Terpadu
            </span>
            <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full font-semibold flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>Data Terlindungi</span>
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white mt-1 leading-snug">
            Dashboard Admin Operator IT
          </h2>
          <p className="text-[11px] sm:text-xs text-slate-300 mt-1 max-w-xl leading-relaxed line-clamp-2 sm:line-clamp-none">
            Seluruh data operasional (jadwal mengajar, guru, rombel, nilai, dan absensi) tersimpan aktif dan diproteksi dari pembersihan otomatis. Anda dapat mengunduh salinan cadangan kapan saja.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0 sm:flex-wrap">
          <button
            onClick={() => onNavigate('admin_print_center')}
            className="col-span-2 sm:col-span-1 justify-center flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl sm:rounded-lg text-xs font-bold shadow-sm transition-colors cursor-pointer"
            title="Cetak seluruh data serahan Guru Mapel, Wali Kelas, dan BK"
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span>Pusat Cetak Terpadu (PDF)</span>
          </button>
          <button
            onClick={exportDataBackup}
            className="justify-center flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-2 sm:py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl sm:rounded-lg text-[11px] sm:text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            title="Unduh seluruh data dan pengaturan sebagai berkas JSON cadangan"
          >
            <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="truncate">Cadangkan Data</span>
          </button>
          <button
            onClick={() => onNavigate('import_excel')}
            className="justify-center flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl sm:rounded-lg text-[11px] sm:text-xs font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="truncate">Import Excel</span>
          </button>
          <button
            onClick={() => onNavigate('settings')}
            className="justify-center flex items-center gap-1.5 px-3 py-2 sm:py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-xl sm:rounded-lg text-[11px] sm:text-xs font-medium transition-colors cursor-pointer"
            title="Buka Pengaturan Sekolah & Cadangan Data"
          >
            <Settings className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Pengaturan</span>
          </button>
          <button
            onClick={handleProtectedReset}
            className="justify-center flex items-center gap-1.5 px-3 py-2 sm:py-2.5 bg-slate-800/80 hover:bg-rose-950/60 hover:text-rose-300 hover:border-rose-700 border border-slate-700 text-slate-400 rounded-xl sm:rounded-lg text-[11px] sm:text-xs font-medium transition-colors cursor-pointer"
            title="Pengosongan seluruh data termasuk Data Master dengan konfirmasi ketat"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Reset Total</span>
          </button>
        </div>
      </div>


      {/* KPI Cards Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        <StatCard
          title="Total Siswa"
          value={totalStudents}
          subtitle={`${activeStudents} Siswa Aktif`}
          icon={GraduationCap}
          accentColor="blue"
        />
        <StatCard
          title="Tenaga Pendidik"
          value={totalTeachers}
          subtitle={`${activeTeachers} Guru Aktif`}
          icon={Users}
          accentColor="purple"
        />
        <StatCard
          title="Rombongan Belajar"
          value={`${totalClasses} Rombel`}
          subtitle="Tingkat 7, 8, dan 9"
          icon={DoorClosed}
          accentColor="emerald"
        />
        <StatCard
          title="Mata Pelajaran"
          value={totalSubjects}
          subtitle="Kurikulum Merdeka"
          icon={BookOpen}
          accentColor="blue"
        />
        <StatCard
          title="Jadwal Sesi"
          value={totalSchedules}
          subtitle="Sesi Mingguan"
          icon={CalendarDays}
          accentColor="blue"
        />
        <StatCard
          title="Akun Pengguna"
          value={allUsers.length}
          subtitle="RBAC Multi-Role"
          icon={UserCog}
          accentColor="purple"
        />
      </div>

      {/* Charts Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7">
          <InteractiveBarChart
            title="Distribusi Siswa per Jenjang Tingkat"
            subtitle={`Sebaran ${totalStudents} peserta didik dalam ${totalClasses} rombel aktif`}
            data={barData}
            primaryLabel="Jumlah Siswa"
            valueSuffix=" Siswa"
          />
        </div>

        <div className="lg:col-span-5">
          <DonutChart
            title="Komposisi Penugasan Tenaga Pendidik"
            subtitle={`Distribusi tanggung jawab ${totalTeachers} guru & tendik`}
            data={roleDonut}
            centerLabel="Guru"
            centerValue={totalTeachers}
          />
        </div>
      </div>

      {/* Recent Activity Log & Quick Admin Shortcuts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Activity Log */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Aktivitas Administrasi Terbaru</h3>
              <p className="text-xs text-slate-500">Log sinkronisasi dan pengelolaan sistem terkini</p>
            </div>
            <button
              onClick={() => onNavigate('activity')}
              className="text-xs text-blue-600 hover:underline font-semibold flex items-center gap-1 cursor-pointer"
            >
              <span>Lihat Semua</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-3">
            {activityLogs.slice(0, 5).map((log) => (
              <div
                key={log.id}
                className="p-3 rounded-lg bg-slate-50 border border-slate-100 flex items-start justify-between gap-3 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">{log.action}</span>
                    <span className="text-[10px] text-slate-400 font-mono">({log.timestamp})</span>
                    <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200">
                      {log.category}
                    </span>
                  </div>
                  <p className="text-slate-600 text-[11px] mt-1">{log.details}</p>
                </div>
                <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
                  {log.userName}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Quick Shortcuts */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
          <h3 className="text-sm font-bold text-slate-900 mb-1">Aksi Cepat Pengelolaan</h3>
          <p className="text-xs text-slate-500 mb-4">Navigasi langsung ke modul utama operator</p>

          <button
            onClick={() => onNavigate('admin_print_center')}
            className="w-full p-3 rounded-lg border border-blue-300 bg-blue-50/70 hover:border-blue-600 hover:bg-blue-50 text-left transition-colors flex items-center justify-between text-xs group"
          >
            <div className="flex items-center gap-2.5">
              <Printer className="w-4 h-4 text-blue-700" />
              <div>
                <span className="font-bold text-blue-950 block group-hover:text-blue-700">
                  Pusat Cetak Terpadu (PDF &amp; Excel)
                </span>
                <span className="text-[10px] text-blue-700">
                  {attendanceSessions.length} KBM · {grades.length} Nilai · {attitudes.length} Sikap · {violations.length + counselingRecords.length} BK · {picketJournals.length} Piket
                </span>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-blue-600 group-hover:text-blue-800" />
          </button>

          <button
            onClick={() => onNavigate('admin_data_reset')}
            className="w-full p-3 rounded-lg border border-rose-200 bg-rose-50/60 hover:border-rose-500 hover:bg-rose-50 text-left transition-colors flex items-center justify-between text-xs group"
          >
            <div className="flex items-center gap-2.5">
              <RotateCcw className="w-4 h-4 text-rose-600" />
              <div>
                <span className="font-bold text-rose-950 block group-hover:text-rose-700">
                  Reset Data Serahan Uji Coba → 0
                </span>
                <span className="text-[10px] text-rose-700">
                  {attendanceSessions.length + grades.length + dailyScores.length + picketJournals.length + attitudes.length + violations.length + counselingRecords.length} kiriman guru/walas/BK · Data Master aman
                </span>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-rose-500 group-hover:text-rose-700" />
          </button>

          <button
            onClick={() => onNavigate('admin_bk_assignment')}
            className="w-full p-3 rounded-lg border border-emerald-200 bg-emerald-50/50 hover:border-emerald-500 hover:bg-emerald-50 text-left transition-colors flex items-center justify-between text-xs group"
          >
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <div>
                <span className="font-semibold text-emerald-900 block group-hover:text-emerald-700">
                  Pembagian Siswa BK & Rombel
                </span>
                <span className="text-[10px] text-emerald-600">Plotting rombel & import Excel BK</span>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-emerald-500 group-hover:text-emerald-700" />
          </button>

          <button
            onClick={() => onNavigate('import_excel')}
            className="w-full p-3 rounded-lg border border-slate-200 hover:border-blue-500 hover:bg-blue-50/40 text-left transition-colors flex items-center justify-between text-xs group"
          >
            <div className="flex items-center gap-2.5">
              <FileSpreadsheet className="w-4 h-4 text-blue-600" />
              <div>
                <span className="font-semibold text-slate-900 block group-hover:text-blue-700">
                  Import Data Excel
                </span>
                <span className="text-[10px] text-slate-500">Unduh & unggah data massal</span>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600" />
          </button>

          <button
            onClick={() => onNavigate('students')}
            className="w-full p-3 rounded-lg border border-slate-200 hover:border-blue-500 hover:bg-blue-50/40 text-left transition-colors flex items-center justify-between text-xs group"
          >
            <div className="flex items-center gap-2.5">
              <GraduationCap className="w-4 h-4 text-blue-600" />
              <div>
                <span className="font-semibold text-slate-900 block group-hover:text-blue-700">
                  Master Siswa ({totalStudents})
                </span>
                <span className="text-[10px] text-slate-500">Kelola NIS, NISN, dan rombel</span>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600" />
          </button>

          <button
            onClick={() => onNavigate('schedule')}
            className="w-full p-3 rounded-lg border border-slate-200 hover:border-blue-500 hover:bg-blue-50/40 text-left transition-colors flex items-center justify-between text-xs group"
          >
            <div className="flex items-center gap-2.5">
              <CalendarDays className="w-4 h-4 text-blue-600" />
              <div>
                <span className="font-semibold text-slate-900 block group-hover:text-blue-700">
                  Jadwal Pembelajaran
                </span>
                <span className="text-[10px] text-slate-500">Penyusunan matriks anti-bentrok</span>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600" />
          </button>

          <button
            onClick={() => onNavigate('piket')}
            className="w-full p-3 rounded-lg border border-amber-200 bg-amber-50/40 hover:border-amber-500 hover:bg-amber-50 text-left transition-colors flex items-center justify-between text-xs group"
          >
            <div className="flex items-center gap-2.5">
              <Shield className="w-4 h-4 text-amber-600" />
              <div>
                <span className="font-semibold text-amber-950 block group-hover:text-amber-700">
                  Jadwal Piket Guru ({picketSchedules.length})
                </span>
                <span className="text-[10px] text-amber-700">Upload/Download master & jurnal piket</span>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-amber-500 group-hover:text-amber-700" />
          </button>

          <button
            onClick={() => onNavigate('settings')}
            className="w-full p-3 rounded-lg border border-slate-200 hover:border-blue-500 hover:bg-blue-50/40 text-left transition-colors flex items-center justify-between text-xs group"
          >
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              <div>
                <span className="font-semibold text-slate-900 block group-hover:text-blue-700">
                  Identitas & Logo Sekolah
                </span>
                <span className="text-[10px] text-slate-500">Pengaturan profil dan semester</span>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600" />
          </button>
        </div>
      </div>

      {/* In-app Reset Confirmation Modal */}
      {isResetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 text-xs space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Konfirmasi Reset Data Operasional</h3>
                <p className="text-[11px] text-slate-500">
                  {isDataProtected
                    ? 'Perlindungan data sedang aktif. Ketik RESET untuk melanjutkan.'
                    : 'Seluruh data selain akun admin akan dikosongkan.'}
                </p>
              </div>
            </div>

            <p className="text-slate-600 leading-relaxed">
              Tindakan ini akan mengosongkan data siswa, guru non-admin, rombel, jadwal, absensi, nilai, dan pelanggaran agar sistem siap untuk import data baru.
            </p>

            {isDataProtected && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Ketik <span className="font-mono text-rose-600 font-bold">RESET</span> untuk konfirmasi:
                </label>
                <input
                  type="text"
                  value={resetConfirmText}
                  onChange={(e) => setResetConfirmText(e.target.value)}
                  placeholder="RESET"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase focus:outline-none focus:ring-2 focus:ring-rose-500 text-slate-900"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsResetModalOpen(false)}
                className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
              >
                Batalkan
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                disabled={isDataProtected && resetConfirmText.trim().toUpperCase() !== 'RESET'}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white rounded-lg font-bold cursor-pointer"
              >
                Ya, Kosongkan Data
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
