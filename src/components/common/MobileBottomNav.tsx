import React from 'react';
import {
  LayoutDashboard,
  CalendarDays,
  CheckSquare,
  Award,
  Menu,
  GraduationCap,
  FileSpreadsheet,
  Activity,
  FileText,
  Users,
  ShieldAlert,
  HeartHandshake,
  BarChart3,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface MobileBottomNavProps {
  currentMenu: string;
  onSelectMenu: (menuId: string) => void;
  onOpenSidebar: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentMenu,
  onSelectMenu,
  onOpenSidebar,
}) => {
  const { activeRole } = useAuth();

  interface NavItem {
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    isAction?: boolean;
    action?: () => void;
  }

  const getNavItems = (): NavItem[] => {
    switch (activeRole) {
      case 'guru_mapel':
        return [
          { id: 'guru_dash', label: 'Beranda', icon: LayoutDashboard },
          { id: 'guru_schedule', label: 'Jadwal', icon: CalendarDays },
          { id: 'attendance', label: 'KBM', icon: CheckSquare },
          { id: 'grading', label: 'Nilai', icon: Award },
          { id: 'sidebar', label: 'Menu', icon: Menu, isAction: true, action: onOpenSidebar },
        ];

      case 'wali_kelas':
        return [
          { id: 'wali_dash', label: 'Beranda', icon: LayoutDashboard },
          { id: 'wali_students', label: 'Siswa', icon: GraduationCap },
          { id: 'wali_attendance', label: 'Absensi', icon: CheckSquare },
          { id: 'leger', label: 'Leger', icon: FileSpreadsheet },
          { id: 'sidebar', label: 'Menu', icon: Menu, isAction: true, action: onOpenSidebar },
        ];

      case 'kepala_sekolah':
        return [
          { id: 'kepsek_dash', label: 'Beranda', icon: LayoutDashboard },
          { id: 'monitoring', label: 'Pantau', icon: Activity },
          { id: 'academic_analytics', label: 'Nilai', icon: BarChart3 },
          { id: 'realtime_reports', label: 'Laporan', icon: FileText },
          { id: 'sidebar', label: 'Menu', icon: Menu, isAction: true, action: onOpenSidebar },
        ];

      case 'admin_operator':
        return [
          { id: 'admin_dash', label: 'Beranda', icon: LayoutDashboard },
          { id: 'students', label: 'Siswa', icon: GraduationCap },
          { id: 'teachers', label: 'Guru', icon: Users },
          { id: 'import_excel', label: 'Import', icon: FileSpreadsheet },
          { id: 'sidebar', label: 'Menu', icon: Menu, isAction: true, action: onOpenSidebar },
        ];

      case 'guru_bk':
        return [
          { id: 'bk_dash', label: 'Beranda', icon: LayoutDashboard },
          { id: 'bk_priority', label: 'Prioritas', icon: ShieldAlert },
          { id: 'violations', label: 'Kasus', icon: AlertTriangle },
          { id: 'counseling', label: 'Konseling', icon: HeartHandshake },
          { id: 'sidebar', label: 'Menu', icon: Menu, isAction: true, action: onOpenSidebar },
        ];

      default:
        return [
          { id: 'admin_dash', label: 'Beranda', icon: LayoutDashboard },
          { id: 'sidebar', label: 'Menu', icon: Menu, isAction: true, action: onOpenSidebar },
        ];
    }
  };

  const navItems = getNavItems();

  return (
    <nav
      aria-label="Navigasi Utama Mobile"
      className="fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200/90 shadow-[0_-2px_10px_rgba(15,23,42,0.05)] lg:hidden pb-[env(safe-area-inset-bottom)] no-print"
    >
      <div
        className={`grid h-[58px] ${
          navItems.length === 5 ? 'grid-cols-5' : 'grid-cols-2'
        }`}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = !item.isAction && currentMenu === item.id;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.isAction && item.action) {
                  item.action();
                } else {
                  onSelectMenu(item.id);
                }
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 transition-colors active:scale-95 cursor-pointer select-none ${
                isActive ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {/* Crisp Top Active Indicator */}
              {isActive && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-0.5 rounded-b-full bg-blue-600" />
              )}
              <Icon
                className={`w-[20px] h-[20px] transition-transform ${
                  isActive ? 'text-blue-700 stroke-[2.3]' : 'text-slate-500 stroke-[1.8]'
                }`}
              />
              <span
                className={`text-[10px] leading-none truncate max-w-full px-1 ${
                  isActive ? 'font-bold text-blue-700' : 'font-medium text-slate-500'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
