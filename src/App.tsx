import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SchoolProvider, useSchool } from './context/SchoolContext';
import { Header } from './components/common/Header';
import { Sidebar } from './components/common/Sidebar';
import { LoginView } from './components/views/LoginView';
import { AdminDashboard } from './components/views/AdminDashboard';
import { KepsekDashboard } from './components/views/KepsekDashboard';
import { GuruDashboard } from './components/views/GuruDashboard';
import { WaliKelasDashboard } from './components/views/WaliKelasDashboard';
import { BKDashboard } from './components/views/BKDashboard';
import { StudentMasterView } from './components/views/StudentMasterView';
import { TeacherMasterView } from './components/views/TeacherMasterView';
import { ClassMasterView } from './components/views/ClassMasterView';
import { SubjectMasterView } from './components/views/SubjectMasterView';
import { ScheduleView } from './components/views/ScheduleView';
import { ExcelImportView } from './components/views/ExcelImportView';
import { AttendanceView } from './components/views/AttendanceView';
import { GradingView } from './components/views/GradingView';
import { LegerGradeView } from './components/views/LegerGradeView';
import { ViolationView } from './components/views/ViolationView';
import { CounselingView } from './components/views/CounselingView';
import { AttitudeView } from './components/views/AttitudeView';
import { MonitoringView } from './components/views/MonitoringView';
import { ReportsView } from './components/views/ReportsView';
import { UserManagementView } from './components/views/UserManagementView';
import { SchoolSettingsView } from './components/views/SchoolSettingsView';
import { ActivityLogView } from './components/views/ActivityLogView';
import { KepsekRealtimeReportsView } from './components/views/KepsekRealtimeReportsView';
import { AcademicAnalyticsView } from './components/views/AcademicAnalyticsView';
import { WaliAttendanceView } from './components/views/WaliAttendanceView';
import { WaliClassReportsView } from './components/views/WaliClassReportsView';
import { AdminBKAssignmentView } from './components/views/AdminBKAssignmentView';
import { GuidanceReportView } from './components/views/GuidanceReportView';
import { PicketView } from './components/views/PicketView';
import { TeacherJournalRecapView } from './components/views/TeacherJournalRecapView';
import { AdminPrintCenterView } from './components/views/AdminPrintCenterView';
import { AdminDataResetView } from './components/views/AdminDataResetView';
import { AdminReligionScheduleView } from './components/views/AdminReligionScheduleView';
import { PortalSelectionModal } from './components/common/PortalSelectionModal';
import { MobileBottomNav } from './components/common/MobileBottomNav';
import { NotificationManagerBanner } from './components/common/NotificationManagerBanner';

const MainLayout: React.FC = () => {
  const { currentUser, activeRole, isAuthInitializing, showPortalSelector, setShowPortalSelector } = useAuth();

  // Pick default menu based on role
  const getDefaultMenuForRole = (role: string) => {
    switch (role) {
      case 'admin_operator':
        return 'admin_dash';
      case 'kepala_sekolah':
        return 'kepsek_dash';
      case 'guru_mapel':
        return 'guru_dash';
      case 'wali_kelas':
        return 'wali_dash';
      case 'guru_bk':
        return 'bk_dash';
      default:
        return 'admin_dash';
    }
  };

  const [currentMenu, setCurrentMenu] = useState<string>(() => {
    try {
      const saved = window.sessionStorage.getItem('SIMANTAP_ACTIVE_MENU_V1');
      if (saved) return saved;
    } catch {}
    return getDefaultMenuForRole(activeRole);
  });
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const prevRoleRef = React.useRef<string>(activeRole);

  const prevUserIdRef = React.useRef<string | null>(currentUser?.id || null);

  // Only reset menu to default dashboard when activeRole changes or a fresh login occurs
  useEffect(() => {
    const currentId = currentUser?.id || null;
    const roleChanged = prevRoleRef.current !== activeRole;
    const freshLogin = prevUserIdRef.current !== currentId && currentId !== null;
    prevRoleRef.current = activeRole;
    prevUserIdRef.current = currentId;

    if (roleChanged || freshLogin) {
      const defaultMenu = getDefaultMenuForRole(activeRole);
      setCurrentMenu(defaultMenu);
      try {
        window.sessionStorage.setItem('SIMANTAP_ACTIVE_MENU_V1', defaultMenu);
      } catch {}
    }
  }, [activeRole, currentUser]);

  useEffect(() => {
    if (currentUser && currentMenu) {
      try {
        window.sessionStorage.setItem('SIMANTAP_ACTIVE_MENU_V1', currentMenu);
      } catch {}
    }
  }, [currentUser, currentMenu]);

  // Handle click navigation from native Chrome notifications & Service Worker
  useEffect(() => {
    const handleCustomNavigate = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail && typeof detail === 'string') {
        setCurrentMenu(detail);
      }
    };
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'NAVIGATE_MENU' && typeof event.data.menuId === 'string') {
        setCurrentMenu(event.data.menuId);
      }
    };
    window.addEventListener('SIMANTAP_NAVIGATE_MENU', handleCustomNavigate);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }
    return () => {
      window.removeEventListener('SIMANTAP_NAVIGATE_MENU', handleCustomNavigate);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, []);

  if (isAuthInitializing) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3 text-slate-300">
          <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-medium tracking-wide">Memuat portal...</p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <LoginView />;
  }

  const getMenuTitle = (menu: string) => {
    const titles: Record<string, string> = {
      admin_dash: 'Dashboard Admin',
      kepsek_dash: 'Dashboard Eksekutif Kepala Sekolah',
      guru_dash: 'Dashboard Guru Mata Pelajaran',
      wali_dash: 'Dashboard Wali Kelas',
      bk_dash: 'Dashboard Bimbingan Konseling (BK)',
      admin_bk_assignment: 'Pembagian Siswa & Rombel Binaan BK',
      students: 'Data Master Siswa',
      wali_students: 'Daftar Siswa Kelas Binaan',
      teachers: 'Data Master Guru & Penugasan',
      classes: 'Data Master Kelas',
      subjects: 'Data Master Mata Pelajaran',
      import_excel: 'Import Data Excel Massal',
      schedule:
        activeRole === 'kepala_sekolah'
          ? 'Semua Jadwal Pembelajaran Sekolah'
          : activeRole === 'admin_operator'
          ? 'Jadwal Pembelajaran Terpadu'
          : 'Jadwal Mengajar Saya',
      admin_religion_schedule: 'Jadwal Khusus Mapel Agama (Hindu, Kristen & Katolik)',
      guru_schedule: 'Jadwal Mengajar Saya',
      piket: 'Jadwal Piket Guru & Jurnal Piket',
      rekap_jurnal_guru: 'Rekap Jurnal Pembelajaran Guru',
      attendance: 'Jurnal KBM, Pelanggaran Kelas & Status Kehadiran',
      attendance_recap: 'Rekapitulasi Jurnal KBM & Kehadiran',
      wali_attendance: 'Input Absensi Harian & Rekap Kehadiran Kelas (Wali Kelas)',
      academic_analytics: 'Analisis Hasil Belajar & Capaian Akademik',
      grading: 'Input Penilaian Siswa',
      grades_recap: 'Rekap Nilai Mapel',
      leger: 'Leger Nilai Hasil Belajar Terpadu',
      violations: 'Poin Pelanggaran Siswa',
      violations_monitor: 'Monitoring Pelanggaran Siswa',
      wali_violations: 'Pelanggaran Siswa Kelas Binaan',
      counseling: 'Penanganan Kasus & Konseling BK',
      counseling_monitor: 'Monitoring Pembinaan BK',
      bk_priority: 'Daftar Siswa Prioritas BK (>30 Poin)',
      bk_sessions: 'Catatan Konseling Rahasia',
      bk_monitoring: 'Monitoring Perkembangan BK',
      attitude: 'Penilaian Sikap & Budi Pekerti',
      wali_attitude: 'Penilaian Sikap Siswa Kelas Binaan',
      monitoring: 'Monitoring Kelas Hari Ini',
      journal: 'Riwayat Pembelajaran & Jurnal KBM',
      realtime_reports: 'Laporan Realtime Masuk (Guru, Walas & BK)',
      admin_print_center: 'Pusat Cetak Resmi Terpadu (Guru Mapel, Walas & BK)',
      admin_data_reset: 'Reset & Hapus Data Serahan (Persiapan Uji Coba / Semester Baru)',
      reports: 'Pusat Laporan & Data Sekolah',
      wali_reports: 'Laporan & Evaluasi Kelas Binaan',
      wali_notes: 'Catatan & Rekap Wali Kelas',
      wali_class_reports: 'Laporan Kelas Binaan (Kehadiran & Nilai)',
      wali_binaan_report: 'Laporan Binaan Siswa Melanggar (Wali Kelas)',
      bk_binaan_report: 'Laporan Akumulasi Binaan & Konseling (Guru BK)',
      users: 'Manajemen Akun Pengguna',
      settings: 'Identitas Sekolah & Sistem',
      settings_academic: 'Pengaturan Periode Akademik',
      activity: 'Riwayat Aktivitas & Audit Trail',
    };
    return titles[menu] || 'SI MANTAP LMS';
  };

  const getMobileMenuTitle = (menu: string) => {
    const shortTitles: Record<string, string> = {
      admin_dash: 'Dashboard Admin',
      kepsek_dash: 'Dashboard Kepsek',
      guru_dash: 'Dashboard Guru',
      wali_dash: 'Dashboard Walas',
      bk_dash: 'Dashboard BK',
      admin_bk_assignment: 'Pembagian BK',
      students: 'Data Siswa',
      wali_students: 'Siswa Binaan',
      teachers: 'Data Guru',
      classes: 'Data Kelas',
      subjects: 'Mata Pelajaran',
      import_excel: 'Import Excel',
      schedule: activeRole === 'kepala_sekolah' ? 'Jadwal Sekolah' : 'Jadwal Mengajar',
      admin_religion_schedule: 'Jadwal Agama Khusus',
      guru_schedule: 'Jadwal Mengajar',
      piket: 'Jadwal Piket',
      rekap_jurnal_guru: 'Rekap Jurnal',
      attendance: 'Jurnal KBM',
      attendance_recap: 'Rekap Kehadiran',
      wali_attendance: 'Absensi Kelas',
      academic_analytics: 'Analisis Nilai',
      grading: 'Input Penilaian',
      grades_recap: 'Rekap Nilai',
      leger: 'Leger Nilai',
      violations: 'Pelanggaran',
      violations_monitor: 'Pelanggaran',
      wali_violations: 'Pelanggaran Kelas',
      counseling: 'Konseling BK',
      counseling_monitor: 'Pembinaan BK',
      bk_priority: 'Prioritas BK',
      bk_sessions: 'Catatan Rahasia',
      bk_monitoring: 'Monitoring BK',
      attitude: 'Penilaian Sikap',
      wali_attitude: 'Sikap Siswa',
      monitoring: 'Monitoring Kelas',
      journal: 'Riwayat KBM',
      realtime_reports: 'Laporan Realtime',
      admin_print_center: 'Pusat Cetak',
      admin_data_reset: 'Reset Data',
      reports: 'Laporan Sekolah',
      wali_reports: 'Laporan Walas',
      wali_notes: 'Catatan Walas',
      wali_class_reports: 'Laporan Kelas',
      wali_binaan_report: 'Laporan Binaan',
      bk_binaan_report: 'Laporan BK',
      users: 'Akun Pengguna',
      settings: 'Identitas Sekolah',
      settings_academic: 'Periode Akademik',
      activity: 'Riwayat Aktivitas',
    };
    return shortTitles[menu] || getMenuTitle(menu);
  };

  const renderDefaultDashboard = () => {
    switch (activeRole) {
      case 'kepala_sekolah':
        return <KepsekDashboard onNavigate={setCurrentMenu} />;
      case 'guru_mapel':
        return <GuruDashboard onNavigate={setCurrentMenu} />;
      case 'wali_kelas':
        return <WaliKelasDashboard onNavigate={setCurrentMenu} />;
      case 'guru_bk':
        return <BKDashboard onNavigate={setCurrentMenu} />;
      default:
        return <AdminDashboard onNavigate={setCurrentMenu} />;
    }
  };

  const renderContent = () => {
    switch (currentMenu) {
      case 'admin_dash':
        return <AdminDashboard onNavigate={setCurrentMenu} />;
      case 'kepsek_dash':
        return <KepsekDashboard onNavigate={setCurrentMenu} />;
      case 'guru_dash':
        return <GuruDashboard onNavigate={setCurrentMenu} />;
      case 'wali_dash':
        return <WaliKelasDashboard onNavigate={setCurrentMenu} />;
      case 'bk_dash':
        return <BKDashboard onNavigate={setCurrentMenu} />;

      // Master Data
      case 'students':
      case 'wali_students':
        return <StudentMasterView />;
      case 'teachers':
        return <TeacherMasterView />;
      case 'classes':
        return <ClassMasterView onNavigate={setCurrentMenu} />;
      case 'subjects':
        return <SubjectMasterView />;

      // BK Student Assignment & Import - Strictly Admin Operator Only
      case 'admin_bk_assignment':
        if (activeRole !== 'admin_operator') {
          return renderDefaultDashboard();
        }
        return <AdminBKAssignmentView />;

      // Excel Mass Import - Strictly Admin Operator Only
      case 'import_excel':
        if (activeRole !== 'admin_operator') {
          return renderDefaultDashboard();
        }
        return <ExcelImportView />;

      // Schedules & Picket
      case 'schedule':
      case 'guru_schedule':
        return <ScheduleView onNavigate={setCurrentMenu} />;
      case 'admin_religion_schedule':
        if (activeRole !== 'admin_operator') {
          return renderDefaultDashboard();
        }
        return <AdminReligionScheduleView />;
      case 'piket':
        return <PicketView />;
      case 'rekap_jurnal_guru':
        return <TeacherJournalRecapView onNavigate={setCurrentMenu} />;

      // Academic Analytics for Kepsek (and others)
      case 'academic_analytics':
        return <AcademicAnalyticsView onNavigate={setCurrentMenu} />;

      // Attendance
      case 'attendance':
        return <AttendanceView initialTab="input" />;
      case 'attendance_recap':
        if (activeRole === 'wali_kelas') {
          return <WaliAttendanceView />;
        }
        return <AttendanceView initialTab="recap" />;
      case 'wali_attendance':
        return <WaliAttendanceView />;

      // Grading & Leger
      case 'grading':
        return <GradingView initialTab="per_date" />;
      case 'grades_recap':
        return <GradingView initialTab="rekap" />;
      case 'leger':
        return <LegerGradeView />;

      // Violations & BK Counseling
      case 'violations':
      case 'violations_monitor':
      case 'wali_violations':
        return <ViolationView />;
      case 'counseling':
      case 'counseling_monitor':
        return <CounselingView initialView="cases" />;
      case 'bk_priority':
        return <CounselingView initialView="priority" />;
      case 'bk_sessions':
        return <CounselingView initialView="sessions" />;
      case 'bk_monitoring':
        return <CounselingView initialView="monitoring" />;

      // Attitudes & Behaviors
      case 'attitude':
      case 'wali_attitude':
        return <AttitudeView />;

      // Monitoring & Reports
      case 'monitoring':
      case 'journal':
        return <MonitoringView />;
      case 'realtime_reports':
        return <KepsekRealtimeReportsView />;
      case 'reports':
      case 'wali_reports':
      case 'wali_notes':
        return <ReportsView />;
      case 'wali_class_reports':
        return <WaliClassReportsView />;
      case 'admin_print_center':
        if (activeRole !== 'admin_operator') {
          return renderDefaultDashboard();
        }
        return <AdminPrintCenterView />;
      case 'admin_data_reset':
        if (activeRole !== 'admin_operator') {
          return renderDefaultDashboard();
        }
        return <AdminDataResetView />;
      case 'wali_binaan_report':
        if (activeRole !== 'wali_kelas') {
          return renderDefaultDashboard();
        }
        return <GuidanceReportView mode="wali_kelas" />;
      case 'bk_binaan_report':
        if (activeRole !== 'guru_bk') {
          return renderDefaultDashboard();
        }
        return <GuidanceReportView mode="guru_bk" />;

      // System Administration - Strictly Admin Operator Only
      case 'users':
        if (activeRole !== 'admin_operator') {
          return renderDefaultDashboard();
        }
        return <UserManagementView />;
      case 'settings':
      case 'settings_academic':
        if (activeRole !== 'admin_operator') {
          return renderDefaultDashboard();
        }
        return <SchoolSettingsView />;
      case 'activity':
        return <ActivityLogView />;

      default:
        return renderDefaultDashboard();
    }
  };

  return (
    <div className="flex h-[100dvh] bg-slate-100 overflow-hidden text-slate-900 font-sans">
      {/* Multi-role Portal Selector Modal Gate */}
      {showPortalSelector && (
        <PortalSelectionModal
          canDismiss={true}
          onClose={() => setShowPortalSelector(false)}
        />
      )}

      {/* Sidebar Navigation */}
      <Sidebar
        currentMenu={currentMenu}
        onSelectMenu={(menuId) => setCurrentMenu(menuId)}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Header
          currentMenuTitle={getMenuTitle(currentMenu)}
          mobileMenuTitle={getMobileMenuTitle(currentMenu)}
          onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
          onNavigateToMenu={(menuId) => setCurrentMenu(menuId)}
        />

        <main className="flex-1 overflow-y-auto px-3 py-3.5 sm:p-6 lg:p-8 pb-20 lg:pb-8">
          <div className="max-w-7xl mx-auto">
            <NotificationManagerBanner onNavigate={(menuId) => setCurrentMenu(menuId)} />
            {renderContent()}
          </div>
        </main>

        {/* Mobile Phone Browser Bottom Navigation Bar */}
        <MobileBottomNav
          currentMenu={currentMenu}
          onSelectMenu={(menuId) => setCurrentMenu(menuId)}
          onOpenSidebar={() => setIsSidebarOpen(true)}
        />
      </div>
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <SchoolProvider>
        <MainLayout />
      </SchoolProvider>
    </AuthProvider>
  );
}
