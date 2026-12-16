import React from 'react';
import {
  BookOpen,
  GraduationCap,
  ArrowRight,
  CheckCircle2,
  HeartHandshake,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchool } from '../../context/SchoolContext';
import { UserRole } from '../../types';

interface PortalSelectionModalProps {
  onClose?: () => void;
  canDismiss?: boolean;
}

export const PortalSelectionModal: React.FC<PortalSelectionModalProps> = ({
  onClose,
  canDismiss = false,
}) => {
  const { currentUser, selectPortalRole, setShowPortalSelector } = useAuth();
  const { settings } = useSchool();

  if (!currentUser) return null;

  const handleSelect = (role: UserRole) => {
    selectPortalRole(role);
    if (onClose) onClose();
  };

  const hasMapel = currentUser.availableRoles.includes('guru_mapel');
  const hasWalas = currentUser.availableRoles.includes('wali_kelas');
  const hasBK = currentUser.availableRoles.includes('guru_bk');
  const roleCount = currentUser.availableRoles.length;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6 bg-slate-950/75 backdrop-blur-sm overflow-y-auto">
      <div
        className={`w-full ${
          roleCount >= 3 ? 'md:max-w-5xl' : 'md:max-w-3xl'
        } max-w-md bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden sm:my-auto animate-in fade-in zoom-in-95 duration-200`}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden bg-slate-900 pt-2.5 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-white/25" />
        </div>

        {/* Modal Header */}
        <div className="bg-gradient-to-r from-blue-950 via-slate-900 to-indigo-950 text-white px-5 py-4 sm:p-6 relative">
          {canDismiss && (
            <button
              onClick={() => {
                setShowPortalSelector(false);
                if (onClose) onClose();
              }}
              className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              title="Tutup"
            >
              <X className="w-5 h-5" />
            </button>
          )}

          <div className="flex items-center gap-3 pr-9">
            {settings.logoDashboardUrl || settings.logoAppUrl || settings.logoSchoolUrl ? (
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-white/95 p-1.5 flex items-center justify-center shadow-sm shrink-0">
                <img
                  src={settings.logoDashboardUrl || settings.logoAppUrl || settings.logoSchoolUrl}
                  alt={settings.appName || 'Logo Aplikasi'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
            ) : (
              <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center font-bold text-base shadow-sm shrink-0">
                SMP
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-blue-300">
                  {settings.appName}
                </span>
                <span className="hidden sm:inline-block text-[10px] px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-200 font-medium border border-blue-400/30">
                  {roleCount} Hak Akses Jabatan Terdeteksi
                </span>
              </div>
              <h2 className="text-base sm:text-xl font-bold text-white mt-0.5 truncate">
                {currentUser.name}
              </h2>
              <p className="sm:hidden text-[11px] text-slate-300 mt-0.5">
                Pilih akses tugas yang ingin dibuka ({roleCount} peran):
              </p>
            </div>
          </div>

          <p className="hidden sm:block text-xs text-slate-300 mt-3 leading-relaxed">
            Akun Anda terdeteksi memiliki <span className="font-semibold text-white">{roleCount} hak akses jabatan aktif</span> di {settings.schoolName}. Silakan tentukan menu portal kerja yang ingin Anda buka saat ini:
          </p>
        </div>

        {/* Mobile Compact Tappable Portal List (< md) */}
        <div className="md:hidden p-4 bg-slate-50 space-y-2.5">
          {hasMapel && (
            <button
              type="button"
              onClick={() => handleSelect('guru_mapel')}
              className="w-full bg-white hover:bg-blue-50/40 active:scale-[0.99] rounded-2xl border border-slate-200 hover:border-blue-400 p-3.5 flex items-center justify-between gap-3 shadow-2xs transition-all text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 border border-blue-100 flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 leading-tight">
                    Guru Mata Pelajaran
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                    {currentUser.subject || 'Jurnal KBM, Presensi & Nilai'}
                  </p>
                </div>
              </div>
              <div className="w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                <ArrowRight className="w-4 h-4" />
              </div>
            </button>
          )}

          {hasWalas && (
            <button
              type="button"
              onClick={() => handleSelect('wali_kelas')}
              className="w-full bg-white hover:bg-indigo-50/40 active:scale-[0.99] rounded-2xl border border-slate-200 hover:border-indigo-400 p-3.5 flex items-center justify-between gap-3 shadow-2xs transition-all text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-100 flex items-center justify-center shrink-0">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 leading-tight">
                    Wali Kelas {currentUser.classId || ''}
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                    Absensi Harian, Leger &amp; Binaan Kelas {currentUser.classId || ''}
                  </p>
                </div>
              </div>
              <div className="w-8 h-8 rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <ArrowRight className="w-4 h-4" />
              </div>
            </button>
          )}

          {hasBK && (
            <button
              type="button"
              onClick={() => handleSelect('guru_bk')}
              className="w-full bg-white hover:bg-rose-50/40 active:scale-[0.99] rounded-2xl border border-slate-200 hover:border-rose-400 p-3.5 flex items-center justify-between gap-3 shadow-2xs transition-all text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-rose-50 text-rose-700 border border-rose-100 flex items-center justify-center shrink-0">
                  <HeartHandshake className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 leading-tight">
                    Guru Bimbingan Konseling (BK)
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                    Konseling, Kasus Prioritas &amp; Pembinaan
                  </p>
                </div>
              </div>
              <div className="w-8 h-8 rounded-full bg-rose-600 text-white flex items-center justify-center shrink-0">
                <ArrowRight className="w-4 h-4" />
              </div>
            </button>
          )}
        </div>

        {/* Desktop Dynamic Portals Grid (md+) — Preserved Identically */}
        <div className={`hidden md:grid p-6 bg-slate-50 ${roleCount >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-4`}>
          {/* Card 1: Guru Mata Pelajaran */}
          {hasMapel && (
            <div className="bg-white rounded-xl border-2 border-blue-200 hover:border-blue-600 transition-all p-5 flex flex-col justify-between shadow-xs hover:shadow-md group">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <BookOpen className="w-6 h-6" />
                  </div>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-blue-100 text-blue-800">
                    KBM &amp; Nilai Mapel
                  </span>
                </div>

                <h3 className="text-base font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                  Guru Mata Pelajaran
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Mata Pelajaran: <span className="font-semibold text-slate-800">{currentUser.subject || 'Pengampu'}</span>
                </p>

                <div className="mt-4 pt-3 border-t border-slate-100 space-y-2 text-xs text-slate-600">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <span>Isi absensi harian KBM &amp; status presensi siswa</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <span>Input nilai harian per tanggal (PH, PTS, PAS)</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <span>Jadwal mengajar harian saya (Mode Read-Only)</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <span>Catat laporan poin pelanggaran kedisiplinan</span>
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-3">
                <button
                  type="button"
                  onClick={() => handleSelect('guru_mapel')}
                  className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 text-white font-semibold text-xs rounded-xl transition-colors shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Buka Portal Guru Mapel</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </button>
              </div>
            </div>
          )}

          {/* Card 2: Wali Kelas */}
          {hasWalas && (
            <div className="bg-white rounded-xl border-2 border-indigo-200 hover:border-indigo-600 transition-all p-5 flex flex-col justify-between shadow-xs hover:shadow-md group">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <GraduationCap className="w-6 h-6" />
                  </div>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-800 font-mono">
                    Kelas {currentUser.classId || 'Binaan'}
                  </span>
                </div>

                <h3 className="text-base font-bold text-slate-900 group-hover:text-indigo-700 transition-colors">
                  Wali Kelas {currentUser.classId || ''}
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Rombongan Belajar: <span className="font-semibold text-slate-800">Kelas {currentUser.classId || 'Binaan'}</span>
                </p>

                <div className="mt-4 pt-3 border-t border-slate-100 space-y-2 text-xs text-slate-600">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                    <span>Data lengkap siswa binaan Kelas {currentUser.classId || ''}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                    <span>Leger nilai hasil belajar terpadu seluruh mapel</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                    <span>Rekapitulasi kehadiran &amp; persentase bulanan</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                    <span>Pembinaan khusus walas (&lt; 30 poin pelanggaran)</span>
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-3">
                <button
                  type="button"
                  onClick={() => handleSelect('wali_kelas')}
                  className="w-full py-2.5 px-4 bg-indigo-700 hover:bg-indigo-800 text-white font-semibold text-xs rounded-xl transition-colors shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Buka Portal Wali Kelas {currentUser.classId || ''}</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </button>
              </div>
            </div>
          )}

          {/* Card 3: Guru Bimbingan Konseling (BK) */}
          {hasBK && (
            <div className="bg-white rounded-xl border-2 border-rose-200 hover:border-rose-600 transition-all p-5 flex flex-col justify-between shadow-xs hover:shadow-md group">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="w-11 h-11 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <HeartHandshake className="w-6 h-6" />
                  </div>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-rose-100 text-rose-800">
                    Konseling &amp; Disiplin
                  </span>
                </div>

                <h3 className="text-base font-bold text-slate-900 group-hover:text-rose-700 transition-colors">
                  Guru Bimbingan Konseling (BK)
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Tanggung Jawab: <span className="font-semibold text-slate-800">Penanganan Kasus &amp; Konselor</span>
                </p>

                <div className="mt-4 pt-3 border-t border-slate-100 space-y-2 text-xs text-slate-600">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>Penanganan prioritas kasus siswa (&gt; 30–50 poin)</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>Catatan konseling rahasia &amp; mediasi restorative</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>Monitoring tindak lanjut &amp; bimbingan perilaku</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>Laporan rekap pelanggaran &amp; penanganan BK</span>
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-3">
                <button
                  type="button"
                  onClick={() => handleSelect('guru_bk')}
                  className="w-full py-2.5 px-4 bg-rose-700 hover:bg-rose-800 text-white font-semibold text-xs rounded-xl transition-colors shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Buka Portal Guru BK</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Guidance */}
        <div className="px-4 py-3 sm:px-5 sm:py-3.5 bg-white border-t border-slate-200 text-center text-[11px] sm:text-xs text-slate-500 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3.5">
          <p>
            Anda dapat beralih peran kapan saja lewat tombol <span className="font-semibold text-slate-800">Peran</span> di bilah atas.
          </p>
        </div>
      </div>
    </div>
  );
};
