import React, { useState, useEffect } from 'react';
import {
  Bell,
  LogOut,
  ChevronDown,
  Layers,
  School,
  Menu,
  ShieldCheck,
  CheckCircle2,
  Clock,
  BellRing,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchool } from '../../context/SchoolContext';
import { UserRole } from '../../types';
import {
  BrowserNotifPermission,
  getNotificationPermissionStatus,
  requestBrowserNotificationPermission,
  showChromeNotification,
} from '../../utils/browserNotification';

interface HeaderProps {
  currentMenuTitle: string;
  mobileMenuTitle?: string;
  onToggleSidebar: () => void;
  onNavigateToNotifications?: () => void;
  onNavigateToMenu: (menuId: string) => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentMenuTitle,
  mobileMenuTitle,
  onToggleSidebar,
  onNavigateToMenu,
}) => {
  const { currentUser, activeRole, switchRole, logout, setShowPortalSelector } = useAuth();
  const { settings, visibleNotifications, unreadNotificationCount, markNotificationRead } = useSchool();

  // Live ticking clock based on network/system timezone
  const [currentTime, setCurrentTime] = useState<Date>(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const [showRoleMenu, setShowRoleMenu] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showNotifMenu, setShowNotifMenu] = useState(false);
  const [browserNotifPerm, setBrowserNotifPerm] = useState<BrowserNotifPermission>(() =>
    getNotificationPermissionStatus()
  );

  useEffect(() => {
    const syncPerm = () => setBrowserNotifPerm(getNotificationPermissionStatus());
    window.addEventListener('SIMANTAP_NOTIF_PERM_CHANGED', syncPerm);
    return () => window.removeEventListener('SIMANTAP_NOTIF_PERM_CHANGED', syncPerm);
  }, []);

  const handleEnableChromeNotif = async () => {
    const result = await requestBrowserNotificationPermission();
    setBrowserNotifPerm(result);
    window.dispatchEvent(new Event('SIMANTAP_NOTIF_PERM_CHANGED'));
    if (result === 'granted') {
      showChromeNotification({
        title: `${settings.appName || 'SI MANTAP'} — Notifikasi Aktif`,
        body: 'Peringatan Kepala Sekolah & info presensi kini langsung tampil di notifikasi Chrome Anda.',
        tag: 'simantap_header_notif_active',
        icon: settings.logoDashboardUrl || settings.logoAppUrl || undefined,
      });
    }
  };

  // Live clock formatted strings
  const dayName = currentTime.toLocaleDateString('id-ID', { weekday: 'long' });
  const dateFormatted = currentTime.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const timeFormatted = currentTime.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const timeZoneName = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  let tzLabel = 'WIB';
  const offsetMin = -currentTime.getTimezoneOffset();
  const offsetHr = offsetMin / 60;
  if (timeZoneName.includes('Jayapura') || offsetHr === 9) {
    tzLabel = 'WIT';
  } else if (timeZoneName.includes('Makassar') || timeZoneName.includes('Bali') || offsetHr === 8) {
    tzLabel = 'WITA';
  } else if (timeZoneName.includes('Jakarta') || timeZoneName.includes('Pontianak') || offsetHr === 7) {
    tzLabel = 'WIB';
  } else {
    tzLabel = `GMT${offsetHr >= 0 ? '+' : ''}${offsetHr}`;
  }

  const roleLabels: Record<UserRole, string> = {
    admin_operator: 'Admin Operator',
    kepala_sekolah: 'Kepala Sekolah',
    guru_mapel: 'Guru Mata Pelajaran',
    wali_kelas: 'Wali Kelas',
    guru_bk: 'Guru BK (Konselor)',
  };

  const roleColors: Record<UserRole, string> = {
    admin_operator: 'bg-purple-100 text-purple-800 border-purple-200',
    kepala_sekolah: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    guru_mapel: 'bg-blue-100 text-blue-800 border-blue-200',
    wali_kelas: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    guru_bk: 'bg-amber-100 text-amber-800 border-amber-200',
  };

  return (
    <header className="bg-white/95 sm:bg-white backdrop-blur-md sm:backdrop-blur-none border-b border-slate-200 sticky top-0 z-30 h-14 sm:h-auto px-2.5 sm:px-6 sm:py-2 flex items-center justify-between gap-2 sm:gap-3 shadow-2xs no-print">
      {/* Zone 1: Brand & Sidebar Toggle */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 sm:shrink-0">
        <button
          onClick={onToggleSidebar}
          className="w-9 h-9 flex items-center justify-center rounded-xl text-slate-700 hover:text-slate-900 hover:bg-slate-100 active:bg-slate-200/70 lg:hidden shrink-0 cursor-pointer"
          title="Buka Menu"
          aria-label="Buka Menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Mobile Compact Active Title & Role */}
        <div className="flex flex-col min-w-0 sm:hidden">
          <span className="text-[13px] font-bold text-slate-900 tracking-tight truncate leading-tight">
            {mobileMenuTitle || currentMenuTitle}
          </span>
          <span className="text-[10px] font-medium text-slate-500 truncate leading-tight mt-0.5">
            {roleLabels[activeRole]}
          </span>
        </div>

        {/* Tablet & Desktop Brand Logo */}
        <div className="hidden sm:flex items-center gap-2">
          {settings.logoDashboardUrl || settings.logoAppUrl || settings.logoSchoolUrl ? (
            <div className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-200/80 p-1 flex items-center justify-center shadow-2xs shrink-0">
              <img
                src={settings.logoDashboardUrl || settings.logoAppUrl || settings.logoSchoolUrl}
                alt={settings.appName || 'Logo Aplikasi'}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-8 h-8 rounded-lg bg-blue-900 flex items-center justify-center text-white font-bold text-sm tracking-wider shadow-xs shrink-0">
              SMP
            </div>
          )}
          <div>
            <span className="font-bold text-slate-900 text-sm tracking-tight whitespace-nowrap block">
              {settings.appName}
            </span>
            <span className="text-[10px] text-slate-500 font-medium whitespace-nowrap block -mt-0.5">
              {settings.schoolName}
            </span>
          </div>
        </div>

        <div className="hidden lg:flex items-center text-xs text-slate-400 pl-3 border-l border-slate-200">
          <span className="font-semibold text-slate-700">{currentMenuTitle}</span>
        </div>
      </div>

      {/* Zone 2: Live Time & Date Display (Tablet & Desktop only to keep mobile header uncluttered) */}
      <div className="hidden sm:flex items-center gap-2.5">
        <div className="flex items-center gap-2 bg-gradient-to-r from-slate-50 via-blue-50/40 to-slate-50 border border-slate-200/90 rounded-lg px-2.5 sm:px-3 py-1 shadow-2xs">
          <div className="flex items-center gap-1.5 text-slate-500">
            <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span className="text-xs font-semibold text-slate-800 capitalize hidden md:inline">
              {dayName},
            </span>
            <span className="text-xs text-slate-600 font-medium hidden sm:inline">
              {dateFormatted}
            </span>
          </div>

          <span className="text-slate-300 hidden sm:inline">|</span>

          {/* Time & Timezone Badge */}
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs sm:text-sm font-bold text-blue-900 tracking-wide">
              {timeFormatted}
            </span>
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-600 text-white shadow-2xs">
              {tzLabel}
            </span>
          </div>
        </div>

        {/* Academic Period Indicator */}
        <div className="hidden 2xl:flex items-center gap-1.5 text-[11px] text-slate-500 font-medium bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-lg">
          <span className="text-slate-400">TP:</span>
          <span className="font-mono font-bold text-slate-800">{settings.activeAcademicYear}</span>
          <span className="text-slate-300">·</span>
          <span className="font-semibold text-blue-700">{settings.activeSemester}</span>
        </div>
      </div>

      {/* Zone 3: Actions & Profile */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        {/* Multi-Role Switcher (if current user has >= 2 available roles) */}
        {currentUser && currentUser.availableRoles.length > 1 && (
          <div className="relative">
            <button
              onClick={() => {
                setShowRoleMenu(!showRoleMenu);
                setShowNotifMenu(false);
                setShowUserMenu(false);
              }}
              className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 h-9 sm:h-auto sm:py-1.5 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-xl sm:rounded-lg transition-colors cursor-pointer shrink-0"
              title="Beralih peran tugas (Multi-Role)"
            >
              <Layers className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
              <span className="hidden sm:inline">{roleLabels[activeRole]}</span>
              <span className="sm:hidden font-bold text-[11px]">Peran</span>
              <ChevronDown className="w-3 h-3 text-indigo-600 shrink-0" />
            </button>

            {showRoleMenu && (
              <div className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-xl border border-slate-200 p-2 z-50 text-xs">
                <div className="px-2 py-1 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Beralih Hak Akses
                </div>
                {currentUser.availableRoles.map((r) => (
                  <button
                    key={r}
                    onClick={() => {
                      switchRole(r);
                      setShowRoleMenu(false);
                    }}
                    className={`w-full text-left px-3 py-2.5 sm:py-2 rounded-lg font-medium transition-colors flex items-center justify-between ${
                      activeRole === r
                        ? 'bg-indigo-50 text-indigo-900 font-bold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{roleLabels[r]}</span>
                    {activeRole === r && <CheckCircle2 className="w-4 h-4 text-indigo-700" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Notification Bell */}
        <div className="relative">
          <button
            onClick={() => {
              setShowNotifMenu(!showNotifMenu);
              setShowRoleMenu(false);
              setShowUserMenu(false);
            }}
            className="w-9 h-9 sm:w-auto sm:h-auto sm:p-2 flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl sm:rounded-lg relative transition-colors cursor-pointer"
            title="Notifikasi Sistem"
            aria-label="Notifikasi Sistem"
          >
            <Bell className="w-[18px] h-[18px] sm:w-4 sm:h-4" />
            {unreadNotificationCount > 0 && (
              <span className="absolute top-2 right-2 sm:top-1.5 sm:right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white" />
            )}
          </button>

          {showNotifMenu && (
            <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-16 sm:top-auto sm:mt-2 sm:w-96 bg-white rounded-2xl sm:rounded-xl shadow-xl border border-slate-200 p-3 z-50 text-xs max-h-[70dvh] sm:max-h-96 overflow-y-auto">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 mb-2">
                <span className="font-bold text-slate-900">Notifikasi Sistem</span>
                <span className="text-[10px] text-slate-500 font-mono">
                  {unreadNotificationCount} belum dibaca
                </span>
              </div>

              {/* Chrome Mobile Notification Status / Enable Bar */}
              {browserNotifPerm !== 'unsupported' && (
                <div
                  className={`mb-2.5 p-2 rounded-lg border flex items-center justify-between gap-2 text-[11px] ${
                    browserNotifPerm === 'granted'
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
                      : browserNotifPerm === 'denied'
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-blue-50 border-blue-200 text-blue-900'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <BellRing className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate font-medium">
                      {browserNotifPerm === 'granted'
                        ? 'Notifikasi Chrome HP Aktif'
                        : browserNotifPerm === 'denied'
                        ? 'Notifikasi diblokir di setelan situs Chrome'
                        : 'Aktifkan notifikasi layar HP Chrome'}
                    </span>
                  </div>
                  {browserNotifPerm === 'default' && (
                    <button
                      type="button"
                      onClick={handleEnableChromeNotif}
                      className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white font-bold text-[10px] shrink-0 cursor-pointer"
                    >
                      Izinkan
                    </button>
                  )}
                </div>
              )}

              {visibleNotifications.length === 0 ? (
                <p className="text-center py-6 text-slate-400">Tidak ada notifikasi untuk peran Anda saat ini.</p>
              ) : (
                <div className="space-y-2">
                  {visibleNotifications.slice(0, 8).map((n) => (
                    <div
                      key={n.id}
                      onClick={() => {
                        markNotificationRead(n.id);
                        if (n.actionLink) {
                          onNavigateToMenu(n.actionLink);
                          setShowNotifMenu(false);
                        }
                      }}
                      className={`p-2.5 rounded-lg border transition-colors cursor-pointer ${
                        !n.read
                          ? 'bg-blue-50/60 border-blue-200'
                          : 'bg-white border-slate-100 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 truncate">{n.title}</span>
                        <span className="text-[10px] text-slate-400 font-mono shrink-0">
                          {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-slate-600 mt-1 line-clamp-2">{n.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* User Profile Menu */}
        <div className="relative">
          <button
            onClick={() => {
              setShowUserMenu(!showUserMenu);
              setShowRoleMenu(false);
              setShowNotifMenu(false);
            }}
            className="flex items-center gap-2 p-1 sm:pl-2 hover:bg-slate-100 rounded-xl sm:rounded-lg transition-colors cursor-pointer"
            aria-label="Menu Akun"
          >
            <div className="w-8 h-8 sm:w-7 sm:h-7 rounded-full bg-slate-800 text-white flex items-center justify-center font-bold text-xs uppercase">
              {currentUser?.name?.charAt(0) || 'U'}
            </div>
            <div className="text-left hidden lg:block">
              <p className="text-xs font-semibold text-slate-900 leading-tight truncate max-w-[140px]">
                {currentUser?.name || 'Pengguna'}
              </p>
              <p className="text-[10px] text-slate-500 leading-tight">
                {roleLabels[activeRole]}
              </p>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
          </button>

          {showUserMenu && (
            <div className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-xl border border-slate-200 p-2 z-50 text-xs">
              <div className="px-3 py-2 border-b border-slate-100">
                <p className="font-bold text-slate-900 truncate">{currentUser?.name}</p>
                <p className="text-slate-500 font-mono text-[11px] truncate">{currentUser?.username}</p>
                <span className={`inline-block mt-1 text-[10px] px-2 py-0.5 rounded border font-semibold ${roleColors[activeRole]}`}>
                  {roleLabels[activeRole]}
                </span>
              </div>

              <div className="py-1">
                {/* Ganti Portal Akses (Khusus Guru Multi-Role) */}
                {currentUser?.availableRoles && currentUser.availableRoles.length > 1 && (
                  <button
                    onClick={() => {
                      setShowPortalSelector(true);
                      setShowUserMenu(false);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-indigo-50 rounded text-indigo-700 font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    <Layers className="w-4 h-4 text-indigo-600" />
                    <span>Pilih / Ganti Portal Masuk</span>
                  </button>
                )}

                {/* Identitas & Pengaturan - Strictly Admin Operator Only */}
                {activeRole === 'admin_operator' && (
                  <button
                    onClick={() => {
                      onNavigateToMenu('settings');
                      setShowUserMenu(false);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 rounded text-slate-700 flex items-center gap-2"
                  >
                    <School className="w-4 h-4 text-slate-400" />
                    <span>Identitas & Pengaturan</span>
                  </button>
                )}

                <button
                  onClick={() => {
                    onNavigateToMenu('activity');
                    setShowUserMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 rounded text-slate-700 flex items-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4 text-slate-400" />
                  <span>Riwayat Aktivitas</span>
                </button>
              </div>

              <div className="pt-1 border-t border-slate-100">
                <button
                  onClick={logout}
                  className="w-full text-left px-3 py-2 hover:bg-rose-50 rounded text-rose-600 font-semibold flex items-center gap-2"
                >
                  <LogOut className="w-4 h-4 text-rose-600" />
                  <span>Keluar (Logout)</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
