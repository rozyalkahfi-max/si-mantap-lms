import React from 'react';
import {
  LayoutDashboard,
  Users,
  GraduationCap,
  DoorClosed,
  BookOpen,
  CalendarDays,
  FileSpreadsheet,
  UserCog,
  Settings,
  History,
  Activity,
  BarChart3,
  CheckSquare,
  AlertTriangle,
  HeartHandshake,
  FileText,
  Clock,
  Award,
  Sparkles,
  ShieldAlert,
  HelpCircle,
  X,
  Layers,
  FileDown,
  Shield,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchool } from '../../context/SchoolContext';
import { UserRole } from '../../types';
import { getTeacherPicketSchedules, getIndonesianDayName } from '../../utils/teacherScheduleHelper';
import { detectSubjectReligion } from '../../utils/religionHelper';

interface SidebarProps {
  currentMenu: string;
  onSelectMenu: (menuId: string) => void;
  isOpen: boolean;
  onClose: () => void;
}

interface MenuItem {
  id: string;
  label: string;
  icon: any;
  badge?: number | string;
  badgeColor?: string;
}

interface MenuSection {
  title?: string;
  items: MenuItem[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentMenu,
  onSelectMenu,
  isOpen,
  onClose,
}) => {
  const { currentUser, activeRole, setShowPortalSelector } = useAuth();
  const {
    settings,
    priorityBkStudents,
    students,
    teachers,
    classes,
    subjects,
    schedules,
    getBKAssignedStudents,
    picketSchedules,
    picketJournals,
    attendanceSessions,
    grades,
    dailyScores,
    attitudes,
    violations,
    counselingRecords,
  } = useSchool();

  const specialReligionSlotCount = schedules.filter((s) => {
    const rel = detectSubjectReligion(s.subjectCode, s.subjectName);
    return rel === 'Hindu' || rel === 'Kristen' || rel === 'Katolik';
  }).length;

  const totalOperationalSubmissions =
    attendanceSessions.length +
    grades.length +
    dailyScores.length +
    picketJournals.length +
    attitudes.length +
    violations.length +
    counselingRecords.length;

  // Scoped BK priority count using resolved counselor identifier (works for teacherCode, username, id, or name)
  const bkIdentifier = currentUser?.teacherCode || currentUser?.username || currentUser?.id || currentUser?.name || '';
  const myBkStudentIds = new Set(getBKAssignedStudents(bkIdentifier).map((s) => s.id));
  const myPriorityCount = priorityBkStudents.filter((p) => myBkStudentIds.size === 0 || myBkStudentIds.has(p.student.id)).length;

  // Dynamic homeroom class resolution for Wali Kelas
  const resolvedWalasClassId =
    currentUser?.classId ||
    classes.find(
      (c) =>
        (currentUser?.teacherCode && c.homeroomTeacherId?.toLowerCase() === currentUser.teacherCode.toLowerCase()) ||
        (currentUser?.username && c.homeroomTeacherId?.toLowerCase() === currentUser.username.toLowerCase()) ||
        (currentUser?.name && c.homeroomTeacherName?.toLowerCase().trim() === currentUser.name.toLowerCase().trim())
    )?.classId ||
    '';

  // Connected teacher picket schedule resolution
  const myPicketSchedules = getTeacherPicketSchedules(picketSchedules, currentUser, teachers);
  const todayDay = getIndonesianDayName();
  const isPicketToday = myPicketSchedules.some((p) => p.day === todayDay);
  const walasPicketReportCount = resolvedWalasClassId
    ? picketJournals.filter(
        (j) => (j.classId || '').toUpperCase() === resolvedWalasClassId.toUpperCase()
      ).length
    : 0;

  const getMenuSections = (): MenuSection[] => {
    switch (activeRole) {
      case 'admin_operator':
        return [
          {
            items: [
              { id: 'admin_dash', label: 'Dashboard Admin', icon: LayoutDashboard },
            ],
          },
          {
            title: 'Data Master',
            items: [
              { id: 'students', label: `Data Siswa (${students.length})`, icon: GraduationCap },
              { id: 'teachers', label: `Data Guru (${teachers.length})`, icon: Users },
              { id: 'classes', label: `Data Kelas (${classes.length} Rombel)`, icon: DoorClosed },
              { id: 'subjects', label: `Mata Pelajaran (${subjects.length})`, icon: BookOpen },
            ],
          },
          {
            title: 'Pengelolaan',
            items: [
              { id: 'admin_bk_assignment', label: 'Pembagian Siswa BK', icon: ShieldAlert, badge: 'Khusus BK', badgeColor: 'bg-emerald-600 text-white' },
              { id: 'import_excel', label: 'Import Excel Massal', icon: FileSpreadsheet },
              { id: 'schedule', label: 'Jadwal Pembelajaran', icon: CalendarDays },
              {
                id: 'admin_religion_schedule',
                label: 'Jadwal Agama Khusus',
                icon: Sparkles,
                badge: specialReligionSlotCount > 0 ? `${specialReligionSlotCount} JP` : 'Baru',
                badgeColor: 'bg-indigo-600 text-white font-bold',
              },
              {
                id: 'piket',
                label: 'Jadwal Piket Guru',
                icon: Shield,
                badge: picketSchedules.length || undefined,
                badgeColor: 'bg-amber-500 text-slate-950 font-bold',
              },
              { id: 'users', label: 'Manajemen Pengguna', icon: UserCog },
            ],
          },
          {
            title: 'Cetak & Laporan Resmi',
            items: [
              {
                id: 'admin_print_center',
                label: 'Pusat Cetak Terpadu',
                icon: Printer,
                badge: 'PDF',
                badgeColor: 'bg-blue-500 text-white font-bold',
              },
            ],
          },
          {
            title: 'Sistem & Konfigurasi',
            items: [
              {
                id: 'admin_data_reset',
                label: 'Reset Data Serahan',
                icon: RotateCcw,
                badge: totalOperationalSubmissions || undefined,
                badgeColor: 'bg-rose-600 text-white font-bold',
              },
              { id: 'settings', label: 'Identitas Sekolah', icon: Settings },
              { id: 'activity', label: 'Riwayat Aktivitas', icon: History },
            ],
          },
        ];

      case 'kepala_sekolah':
        return [
          {
            items: [
              { id: 'kepsek_dash', label: 'Dashboard Eksekutif', icon: LayoutDashboard },
            ],
          },
          {
            title: 'Supervisi Jadwal & KBM',
            items: [
              { id: 'schedule', label: 'Semua Jadwal Pembelajaran', icon: CalendarDays },
              {
                id: 'piket',
                label: 'Jadwal Piket Guru',
                icon: Shield,
                badge: picketJournals.length || undefined,
                badgeColor: 'bg-amber-500 text-slate-950 font-bold',
              },
              { id: 'monitoring', label: 'Monitoring Kelas Hari Ini', icon: Activity },
              { id: 'academic_analytics', label: 'Analisis Hasil Belajar', icon: BarChart3 },
            ],
          },
          {
            title: 'Laporan Realtime Masuk',
            items: [
              { id: 'realtime_reports', label: 'Laporan Realtime Guru & BK', icon: FileText },
              { id: 'activity', label: 'Riwayat Aktivitas Guru', icon: History },
            ],
          },
        ];

      case 'guru_mapel':
        return [
          {
            items: [
              { id: 'guru_dash', label: 'Dashboard Guru', icon: LayoutDashboard },
              { id: 'guru_schedule', label: 'Jadwal Mengajar Saya', icon: CalendarDays },
              {
                id: 'piket',
                label: 'Jadwal Piket Guru',
                icon: Shield,
                badge: isPicketToday ? 'Hari Ini' : myPicketSchedules.length || undefined,
                badgeColor: isPicketToday
                  ? 'bg-amber-500 text-slate-950 font-bold'
                  : 'bg-blue-500 text-white',
              },
            ],
          },
          {
            title: 'Administrasi Pembelajaran',
            items: [
              { id: 'attendance', label: 'Jurnal KBM & Kehadiran', icon: CheckSquare },
              { id: 'rekap_jurnal_guru', label: 'Rekap Jurnal Mengajar', icon: FileText },
              { id: 'grading', label: 'Input Penilaian Siswa', icon: Award },
            ],
          },
          {
            title: 'Ketertiban & Bimbingan',
            items: [
              { id: 'violations', label: 'Poin Pelanggaran Siswa', icon: AlertTriangle },
              { id: 'journal', label: 'Riwayat Pembelajaran', icon: Clock },
            ],
          },
        ];

      case 'wali_kelas':
        return [
          {
            items: [
              { id: 'wali_dash', label: 'Dashboard Wali Kelas', icon: LayoutDashboard },
              { id: 'wali_students', label: `Data Siswa Kelas ${resolvedWalasClassId}`, icon: GraduationCap },
              {
                id: 'piket',
                label: 'Jadwal Piket Guru',
                icon: Shield,
                badge: isPicketToday
                  ? 'Hari Ini'
                  : walasPicketReportCount || myPicketSchedules.length || undefined,
                badgeColor: 'bg-amber-500 text-slate-950 font-bold',
              },
            ],
          },
          {
            title: 'Evaluasi & Nilai',
            items: [
              { id: 'leger', label: 'Leger Nilai Terpadu', icon: FileSpreadsheet },
              { id: 'wali_attendance', label: 'Input Absensi & Rekap Kelas', icon: CheckSquare },
              { id: 'attitude', label: 'Perkembangan Sikap', icon: Sparkles },
            ],
          },
          {
            title: 'Kedisiplinan & Binaan',
            items: [
              {
                id: 'violations',
                label: 'Rekap Pelanggaran Kelas',
                icon: AlertTriangle,
                badge: resolvedWalasClassId
                  ? priorityBkStudents.filter((p) => p.student.classId === resolvedWalasClassId).length || undefined
                  : undefined,
                badgeColor: 'bg-rose-100 text-rose-800',
              },
              { id: 'wali_binaan_report', label: 'Laporan Binaan Siswa', icon: FileDown },
              { id: 'wali_class_reports', label: 'Laporan Kelas Binaan', icon: FileText },
            ],
          },
        ];

      case 'guru_bk':
        return [
          {
            items: [
              { id: 'bk_dash', label: 'Dashboard BK', icon: LayoutDashboard },
              {
                id: 'piket',
                label: 'Jadwal Piket Guru',
                icon: Shield,
                badge: isPicketToday ? 'Hari Ini' : myPicketSchedules.length || undefined,
                badgeColor: isPicketToday
                  ? 'bg-amber-500 text-slate-950 font-bold'
                  : 'bg-blue-500 text-white',
              },
              {
                id: 'bk_priority',
                label: 'Siswa Prioritas (>30 Poin)',
                icon: ShieldAlert,
                badge: myPriorityCount,
                badgeColor: 'bg-rose-600 text-white font-bold',
              },
            ],
          },
          {
            title: 'Layanan Bimbingan Konseling',
            items: [
              { id: 'violations', label: 'Riwayat Pelanggaran Siswa', icon: AlertTriangle },
              { id: 'counseling', label: 'Penanganan Kasus & Konseling', icon: HeartHandshake },
              { id: 'bk_sessions', label: 'Catatan Konseling Rahasia', icon: FileText },
              { id: 'bk_monitoring', label: 'Monitoring Perkembangan', icon: Clock },
            ],
          },
          {
            title: 'Laporan Bimbingan',
            items: [
              { id: 'bk_binaan_report', label: 'Laporan Binaan BK', icon: FileDown },
              { id: 'reports', label: 'Laporan Konseling BK', icon: FileSpreadsheet },
            ],
          },
        ];

      default:
        return [];
    }
  };

  const sections = getMenuSections();

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed lg:static top-0 bottom-0 left-0 z-40 h-[100dvh] lg:h-auto w-[280px] max-w-[85vw] lg:w-64 rounded-r-2xl lg:rounded-none bg-slate-900 text-slate-300 flex flex-col shrink-0 transition-transform duration-200 ease-in-out border-r border-slate-800 shadow-2xl lg:shadow-none overflow-hidden no-print ${
          isOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Top: School Badge & Close Button on Mobile */}
        <div className="shrink-0">
          <div className="p-4 flex items-center justify-between border-b border-slate-800 bg-slate-950/60">
            <div className="flex items-center gap-2.5 min-w-0">
              {settings.logoDashboardUrl || settings.logoAppUrl || settings.logoSchoolUrl ? (
                <div className="w-9 h-9 rounded-lg bg-white/95 p-1 flex items-center justify-center shadow-sm shrink-0">
                  <img
                    src={settings.logoDashboardUrl || settings.logoAppUrl || settings.logoSchoolUrl}
                    alt={settings.appName || 'Logo Aplikasi'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center font-bold text-white text-xs tracking-wider shadow-sm shrink-0">
                  SMP
                </div>
              )}
              <div className="min-w-0">
                <h1 className="text-xs font-bold text-white tracking-wide uppercase leading-tight truncate">
                  {settings.appName || 'SI MANTAP LMS'}
                </h1>
                <p className="text-[10px] text-slate-400 font-mono leading-tight truncate">
                  {settings.schoolName || 'SMP Negeri 1 Mantap Unggulan'}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="lg:hidden w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Tutup Menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Role Indicator Banner */}
          <div className="px-4 py-2.5 bg-slate-800/60 border-b border-slate-800 text-[11px] flex items-center justify-between gap-2">
            <div className="truncate">
              <span className="text-slate-400">Akses: </span>
              <span className="font-bold text-blue-400 uppercase tracking-wider">
                {activeRole.replace('_', ' ')}
              </span>
              {resolvedWalasClassId && activeRole === 'wali_kelas' && (
                <span className="text-slate-300 ml-1 font-mono">({resolvedWalasClassId})</span>
              )}
            </div>
            {currentUser && currentUser.availableRoles.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  setShowPortalSelector(true);
                }}
                className="lg:hidden inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 hover:bg-indigo-500/30 text-[10px] font-bold shrink-0 cursor-pointer"
              >
                <Layers className="w-3 h-3" />
                <span>Ganti</span>
              </button>
            )}
          </div>
        </div>

        {/* Navigation Links (Proper Flex-1 Scrollable Area) */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {sections.map((sec, secIdx) => (
            <div key={secIdx}>
              {sec.title && (
                <div className="px-3 pb-1.5 pt-2 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                  {sec.title}
                </div>
              )}
              <div className="space-y-0.5">
                {sec.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = currentMenu === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        onSelectMenu(item.id);
                        onClose();
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 lg:py-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                        isActive
                          ? 'bg-blue-600 text-white font-semibold shadow-xs'
                          : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 truncate">
                        <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                        <span className="truncate">{item.label}</span>
                      </div>
                      {item.badge !== undefined &&
                        ((typeof item.badge === 'number' && item.badge > 0) ||
                          (typeof item.badge === 'string' && item.badge.trim().length > 0)) && (
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono tabular-nums shrink-0 ${
                            item.badgeColor || 'bg-blue-500 text-white'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Footer: User Quick Status */}
        <div className="shrink-0 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:pb-3 border-t border-slate-800 bg-slate-950/60 text-xs">
          <div className="flex items-center justify-between">
            <div className="truncate">
              <p className="font-semibold text-white truncate">{currentUser?.name}</p>
              <p className="text-[10px] text-slate-400 font-mono truncate">{currentUser?.username}</p>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
};
