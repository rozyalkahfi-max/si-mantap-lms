import React, { useState, useEffect } from 'react';
import { BellRing, AlertTriangle, X, CheckCircle2, Smartphone, ArrowRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchool } from '../../context/SchoolContext';
import {
  BrowserNotifPermission,
  getNotificationPermissionStatus,
  requestBrowserNotificationPermission,
  showChromeNotification,
  playNotificationChime,
} from '../../utils/browserNotification';

interface NotificationManagerBannerProps {
  onNavigate: (menuId: string) => void;
}

export const NotificationManagerBanner: React.FC<NotificationManagerBannerProps> = ({
  onNavigate,
}) => {
  const { currentUser } = useAuth();
  const { latestIncomingAlert, dismissIncomingAlert, markNotificationRead, settings } = useSchool();

  const [permission, setPermission] = useState<BrowserNotifPermission>(() =>
    getNotificationPermissionStatus()
  );
  const [promptDismissed, setPromptDismissed] = useState<boolean>(false);
  const [isRequesting, setIsRequesting] = useState<boolean>(false);
  const [justGrantedMsg, setJustGrantedMsg] = useState<boolean>(false);

  useEffect(() => {
    setPermission(getNotificationPermissionStatus());
    if (currentUser?.id) {
      try {
        const dismissed =
          window.sessionStorage.getItem(`SIMANTAP_NOTIF_DISMISSED_${currentUser.id}`) === '1';
        setPromptDismissed(dismissed);
      } catch {
        setPromptDismissed(false);
      }
    }
  }, [currentUser?.id]);

  // Listen for custom refresh event when Header triggers permission change
  useEffect(() => {
    const syncPerm = () => setPermission(getNotificationPermissionStatus());
    window.addEventListener('SIMANTAP_NOTIF_PERM_CHANGED', syncPerm);
    window.addEventListener('focus', syncPerm);
    return () => {
      window.removeEventListener('SIMANTAP_NOTIF_PERM_CHANGED', syncPerm);
      window.removeEventListener('focus', syncPerm);
    };
  }, []);

  if (!currentUser) return null;

  const handleRequestPermission = async () => {
    setIsRequesting(true);
    try {
      const result = await requestBrowserNotificationPermission();
      setPermission(result);
      window.dispatchEvent(new Event('SIMANTAP_NOTIF_PERM_CHANGED'));

      if (result === 'granted') {
        playNotificationChime();
        setJustGrantedMsg(true);
        showChromeNotification({
          title: `${settings.appName || 'SI MANTAP'} — Notifikasi Aktif`,
          body: `Halo ${currentUser.name}, peringatan Kepala Sekolah & pengingat kelas akan langsung muncul di layar Chrome HP Anda.`,
          tag: 'simantap_welcome_notif',
          icon: settings.logoDashboardUrl || settings.logoAppUrl || undefined,
        });
        setTimeout(() => setJustGrantedMsg(false), 5000);
      }
    } finally {
      setIsRequesting(false);
    }
  };

  const handleDismissPrompt = () => {
    setPromptDismissed(true);
    try {
      window.sessionStorage.setItem(`SIMANTAP_NOTIF_DISMISSED_${currentUser.id}`, '1');
    } catch {}
  };

  const showPermissionPrompt = permission === 'default' && !promptDismissed;

  return (
    <>
      {/* 1. First-Login Chrome Mobile / Browser Notification Permission Prompt */}
      {showPermissionPrompt && (
        <div className="mb-3 sm:mb-4 bg-gradient-to-r from-blue-950 via-slate-900 to-indigo-950 text-white rounded-xl sm:rounded-2xl p-3 sm:p-4 shadow-md border border-blue-800/70 flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-3.5 no-print">
          <div className="flex items-start gap-2.5 sm:gap-3">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-blue-500/20 border border-blue-400/40 text-blue-300 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-xs sm:text-sm font-bold text-white leading-snug">
                  Izinkan Notifikasi Google Chrome di HP Anda
                </h4>
                <span className="hidden sm:inline-block px-2 py-0.5 rounded bg-amber-400/20 text-amber-200 border border-amber-400/30 text-[10px] font-bold">
                  Disarankan untuk Guru
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-300 leading-relaxed max-w-2xl line-clamp-2 sm:line-clamp-none">
                Aktifkan izin notifikasi browser agar peringatan dari Kepala Sekolah saat Anda belum masuk kelas atau belum mengisi presensi langsung muncul di layar HP Google Chrome Anda secara realtime.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0 sm:self-end md:self-center">
            <button
              type="button"
              onClick={handleDismissPrompt}
              className="px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-lg text-[11px] sm:text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              Nanti
            </button>
            <button
              type="button"
              onClick={handleRequestPermission}
              disabled={isRequesting}
              className="flex items-center gap-1.5 px-3 py-1.5 sm:px-4 sm:py-2 bg-blue-500 hover:bg-blue-400 disabled:opacity-60 text-white rounded-lg text-[11px] sm:text-xs font-bold shadow-sm transition-colors cursor-pointer"
            >
              <BellRing className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>{isRequesting ? 'Meminta Izin...' : 'Izinkan Notifikasi'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Confirmation pill right after granting permission */}
      {justGrantedMsg && (
        <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2 shadow-2xs no-print">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Notifikasi Google Chrome berhasil diaktifkan! Peringatan Kepala Sekolah kini akan tampil langsung di HP Anda.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setJustGrantedMsg(false)}
            className="p-1 text-emerald-700 hover:text-emerald-950 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 2. Urgent Floating Alert Banner when Kepala Sekolah sends a warning */}
      {latestIncomingAlert && (
        <div className="fixed top-4 right-4 left-4 sm:left-auto sm:w-[420px] z-[70] bg-white border-2 border-rose-500 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-3 no-print">
          <div className="bg-rose-600 text-white px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="text-xs font-bold tracking-wide uppercase">
                {latestIncomingAlert.senderName
                  ? `Peringatan · ${latestIncomingAlert.senderName}`
                  : 'Peringatan Kepala Sekolah'}
              </span>
            </div>
            <button
              type="button"
              onClick={dismissIncomingAlert}
              className="p-1 rounded hover:bg-rose-700 text-white/90 cursor-pointer"
              title="Tutup"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900">{latestIncomingAlert.title}</h4>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {latestIncomingAlert.message}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  markNotificationRead(latestIncomingAlert.id);
                  dismissIncomingAlert();
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Tandai Dibaca
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = latestIncomingAlert.actionLink || 'attendance';
                  markNotificationRead(latestIncomingAlert.id);
                  dismissIncomingAlert();
                  onNavigate(target);
                }}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                <span>Buka Presensi Sekarang</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
