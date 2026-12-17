import React, { useState, useEffect, useMemo } from 'react';
import {
  Eye,
  EyeOff,
  Lock,
  User,
  ArrowRight,
  CheckCircle2,
  ShieldCheck,
  Clock,
  CalendarDays,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchool } from '../../context/SchoolContext';

const ID_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const ID_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export const LoginView: React.FC = () => {
  const { login, needsCloudflareAdminSetup, setupCloudflareAdmin } = useAuth();
  const { settings } = useSchool();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [setupName, setSetupName] = useState('Admin Operator Sekolah');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Live clock & full Indonesian date (Jam, Hari, Tanggal, Bulan, Tahun)
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Multi-photo background slideshow state
  const bgPhotos = useMemo(
    () => (Array.isArray(settings.loginBackgroundPhotos) ? settings.loginBackgroundPhotos.filter(Boolean) : []),
    [settings.loginBackgroundPhotos]
  );
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);

  useEffect(() => {
    setActivePhotoIndex(0);
  }, [bgPhotos.length]);

  useEffect(() => {
    if (bgPhotos.length <= 1) return;
    const intervalSec = Math.max(3, Number(settings.loginSlideshowSeconds) || 6);
    const interval = setInterval(() => {
      setActivePhotoIndex((prev) => (prev + 1) % bgPhotos.length);
    }, intervalSec * 1000);
    return () => clearInterval(interval);
  }, [bgPhotos.length, settings.loginSlideshowSeconds]);

  const timeString = useMemo(() => {
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }, [now]);

  const fullDateString = useMemo(() => {
    const dayName = ID_DAYS[now.getDay()];
    const dayNum = String(now.getDate()).padStart(2, '0');
    const monthName = ID_MONTHS[now.getMonth()];
    const year = now.getFullYear();
    return `${dayName}, ${dayNum} ${monthName} ${year}`;
  }, [now]);

  const shadowPercent = Math.min(92, Math.max(40, settings.loginBackgroundShadow ?? 74));
  const shadowAlpha = (shadowPercent / 100).toFixed(2);
  const loginCardLogo = settings.logoAppUrl || settings.logoSchoolUrl || settings.logoDashboardUrl;
  const watermarkLogo = settings.logoSchoolUrl || settings.logoAppUrl || settings.logoDashboardUrl;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setIsLoading(true);

    try {
      if (needsCloudflareAdminSetup) {
        if (password.trim().length < 8) {
          setErrorMessage('Kata sandi Admin minimal 8 karakter.');
          return;
        }
        if (password !== setupConfirmPassword) {
          setErrorMessage('Konfirmasi kata sandi tidak cocok.');
          return;
        }
        const setupRes = await setupCloudflareAdmin(identifier, password, setupName);
        if (!setupRes.success) {
          setErrorMessage(setupRes.message || 'Gagal membuat akun Admin awal.');
        }
        return;
      }

      const result = await login(identifier, password);
      if (!result.success) {
        setErrorMessage(
          result.message || 'Email/username atau kata sandi salah. Silakan periksa kembali.'
        );
      }
    } catch {
      setErrorMessage('Terjadi kesalahan saat masuk. Silakan coba beberapa saat lagi.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] relative overflow-hidden bg-[#051233] flex flex-col justify-center items-center px-3.5 py-5 sm:p-8 text-slate-100 select-none">
      {/* ==================== BACKGROUND PHOTO LAYER & ATMOSPHERIC SHADOW ==================== */}
      <div className="absolute inset-0 z-0 pointer-events-none overflow-hidden">
        {/* Base deep royal navy canvas */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 20% 20%, #0e3282 0%, #071842 46%, #040d26 100%)',
          }}
        />

        {/* Uploaded Multi-Photo Background Slideshow */}
        {bgPhotos.map((photoUrl, index) => {
          const isActive = index === activePhotoIndex;
          return (
            <img
              key={`${index}-${photoUrl.slice(0, 24)}`}
              src={photoUrl}
              alt={`Latar Sekolah ${index + 1}`}
              referrerPolicy="no-referrer"
              className={`absolute inset-0 w-full h-full object-cover object-center transition-all duration-1000 ease-out ${
                isActive ? 'opacity-100 scale-100' : 'opacity-0 scale-105'
              }`}
            />
          );
        })}

        {/* Royal-Blue Atmospheric Shadow Wash over Photos */}
        <div
          className="absolute inset-0 transition-opacity duration-500"
          style={{
            background: `linear-gradient(135deg, rgba(4, 15, 46, ${shadowAlpha}) 0%, rgba(7, 25, 74, ${(
              Number(shadowAlpha) * 0.88
            ).toFixed(2)}) 52%, rgba(12, 46, 133, ${(Number(shadowAlpha) * 0.82).toFixed(2)}) 100%)`,
          }}
        />

        {/* Deep Vignette Shadow around viewport edges */}
        <div
          className="absolute inset-0"
          style={{
            boxShadow: 'inset 0 0 150px rgba(2, 8, 28, 0.88)',
          }}
        />

        {/* Top-Left Diagonal Royal-Blue Light Ribbons (matching reference) */}
        <div
          className="absolute -top-36 -left-32 w-[420px] h-[520px] -rotate-45 opacity-45"
          style={{
            background:
              'linear-gradient(180deg, rgba(37, 99, 235, 0.55) 0%, rgba(15, 42, 118, 0.08) 100%)',
          }}
        />
        <div
          className="absolute -top-24 -left-48 w-[260px] h-[620px] -rotate-45 opacity-40"
          style={{
            background:
              'linear-gradient(180deg, rgba(59, 130, 246, 0.45) 0%, rgba(15, 42, 118, 0.05) 100%)',
          }}
        />

        {/* Bottom-Right Diagonal Royal-Blue Light Ribbons (matching reference) */}
        <div
          className="absolute -bottom-40 -right-28 w-[460px] h-[540px] -rotate-45 opacity-50"
          style={{
            background:
              'linear-gradient(0deg, rgba(37, 99, 235, 0.6) 0%, rgba(15, 42, 118, 0.08) 100%)',
          }}
        />
        <div
          className="absolute -bottom-24 -right-44 w-[240px] h-[580px] -rotate-45 opacity-40"
          style={{
            background:
              'linear-gradient(0deg, rgba(59, 130, 246, 0.5) 0%, rgba(15, 42, 118, 0.05) 100%)',
          }}
        />

        {/* Subtle Dot-Matrix Accents (Bottom-Left & Mid-Right matching reference) */}
        <div
          className="hidden md:block absolute bottom-10 left-8 w-44 h-24 opacity-45"
          style={{
            backgroundImage: 'radial-gradient(rgba(96, 165, 250, 0.55) 1.5px, transparent 1.5px)',
            backgroundSize: '18px 18px',
          }}
        />
        <div
          className="hidden md:block absolute top-[26%] right-6 w-44 h-28 opacity-40"
          style={{
            backgroundImage: 'radial-gradient(rgba(96, 165, 250, 0.5) 1.5px, transparent 1.5px)',
            backgroundSize: '18px 18px',
          }}
        />

        {/* Subtle Top-Left Institutional Crest & Name Emblem (Desktop Reference Style) */}
        <div className="hidden xl:flex flex-col items-center absolute top-14 left-10 max-w-[175px] text-center opacity-30">
          {watermarkLogo && (
            <img
              src={watermarkLogo}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="w-16 h-16 object-contain mb-2 grayscale brightness-150 opacity-70"
            />
          )}
          <span className="text-xs font-extrabold uppercase tracking-wider text-blue-200/80 leading-snug">
            {settings.schoolName || 'SMP NEGERI 1 SUKAMARA'}
          </span>
        </div>
      </div>

      {/* ==================== TOP-RIGHT LIVE CLOCK & FULL DATE BAR ==================== */}
      <div className="relative z-20 lg:absolute lg:top-6 lg:right-8 mb-3.5 sm:mb-5 lg:mb-0">
        <div className="inline-flex items-center gap-2.5 sm:gap-4 px-3.5 sm:px-5 py-1.5 sm:py-2.5 rounded-full bg-[#091d4f]/75 backdrop-blur-md border border-blue-400/25 shadow-[0_10px_32px_rgba(2,8,28,0.5)] text-white">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-200 shrink-0" />
            <span className="font-mono tabular-nums text-xs sm:text-base font-bold tracking-wider">
              {timeString}
            </span>
          </div>
          <span className="w-px h-3.5 sm:h-4 bg-blue-300/30" aria-hidden="true" />
          <div className="flex items-center gap-1.5 sm:gap-2">
            <CalendarDays className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-200 shrink-0" />
            <span className="text-[11px] sm:text-sm font-medium text-blue-50 whitespace-nowrap">
              {fullDateString}
            </span>
          </div>
        </div>
      </div>

      {/* ==================== CENTERED TWO-COLUMN PORTAL LOGIN CARD ==================== */}
      <div className="relative z-10 w-full max-w-[420px] md:max-w-[900px] grid grid-cols-1 md:grid-cols-12 bg-white rounded-2xl shadow-[0_28px_80px_-15px_rgba(2,8,28,0.85)] overflow-hidden border border-white/15 select-text">
        {/* Left Side: Deep Navy Institutional Panel (Compact header on mobile, full panel on md+ desktop) */}
        <div
          className="md:col-span-5 px-5 py-4 sm:p-6 md:p-10 flex flex-col justify-between text-white relative overflow-hidden"
          style={{
            background:
              'linear-gradient(155deg, #070f26 0%, #0b1c48 48%, #16398c 100%)',
          }}
        >
          {/* Subtle inner glow */}
          <div
            className="absolute -bottom-24 -right-24 w-64 h-64 rounded-full pointer-events-none opacity-30"
            style={{
              background: 'radial-gradient(circle, rgba(59, 130, 246, 0.55) 0%, transparent 70%)',
            }}
          />

          <div className="relative z-10">
            <div className="flex items-center gap-3">
              {loginCardLogo ? (
                <div className="w-10 h-10 md:w-11 md:h-11 rounded-xl bg-white/95 p-1.5 shadow-md flex items-center justify-center shrink-0">
                  <img
                    src={loginCardLogo}
                    alt={settings.appName || 'Logo Sekolah'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div className="w-10 h-10 md:w-11 md:h-11 rounded-xl bg-blue-600 flex items-center justify-center font-bold text-sm tracking-wider shadow-md shrink-0">
                  SMP
                </div>
              )}
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base md:text-lg font-extrabold tracking-tight text-white leading-tight truncate">
                  {settings.appName || 'SI MANTAP LMS'}
                </h1>
                <p className="text-[11px] md:hidden text-sky-200/90 font-semibold truncate mt-0.5">
                  {settings.schoolName || 'SMP NEGERI 1 SUKAMARA'}
                </p>
                <p className="hidden md:block text-xs text-sky-300/95 font-medium truncate">
                  Sistem Informasi Akademik
                </p>
              </div>
            </div>

            <div className="hidden md:block mt-8 space-y-3.5">
              <h2 className="text-lg sm:text-xl font-extrabold text-white uppercase tracking-tight leading-snug">
                {settings.schoolName || 'SMP NEGERI 1 SUKAMARA'}
              </h2>
              <p className="text-xs text-blue-100/80 leading-relaxed">
                {settings.appSubtitle ||
                  'Sistem Informasi Manajemen Absensi & Nilai Pembelajaran Terintegrasi Antar Pelajar.'}
              </p>

              <div className="pt-3 flex flex-col gap-2.5 text-xs text-blue-50/90">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-sky-300 shrink-0" />
                  <span>Presensi &amp; Jurnal Pembelajaran Harian</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-sky-300 shrink-0" />
                  <span>Penilaian Akademik &amp; Leger Nilai Terpadu</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-sky-300 shrink-0" />
                  <span>Pembinaan Wali Kelas &amp; Bimbingan Konseling</span>
                </div>
              </div>
            </div>
          </div>

          <div className="hidden md:block relative z-10 pt-6 mt-8 border-t border-white/15 text-[11px] text-blue-200/75 space-y-1">
            <p>
              Tahun Pelajaran: {settings.activeAcademicYear || '2026/2027'} (
              {settings.activeSemester || 'Ganjil'})
            </p>
            {settings.principalName && <p>Kepala Sekolah: {settings.principalName}</p>}
          </div>
        </div>

        {/* Right Side: Clean White Login Form Panel */}
        <div className="md:col-span-7 p-5 sm:p-7 md:p-11 flex flex-col justify-center bg-white text-slate-900">
          <div className="w-full max-w-[390px] mx-auto">
            <div className="flex items-center justify-between gap-3 mb-5 md:mb-7">
              <div>
                <h3 className="text-lg sm:text-xl md:text-2xl font-bold text-slate-900 tracking-tight">
                  {needsCloudflareAdminSetup ? 'Aktifkan Akun Admin' : 'Masuk ke Portal'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 md:mt-1">
                  {needsCloudflareAdminSetup
                    ? 'Buat akun Admin utama sekali saja untuk mulai memulihkan backup data'
                    : 'Masuk menggunakan akun resmi sekolah Anda'}
                </p>
              </div>
              <div className="w-10 h-10 md:w-11 md:h-11 rounded-xl bg-blue-50 border border-blue-100/90 text-blue-600 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
            </div>

            {errorMessage && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs leading-relaxed">
                {errorMessage}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5 md:space-y-4">
              {needsCloudflareAdminSetup && (
                <div>
                  <label
                    htmlFor="setup-admin-name"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Nama Admin Sekolah
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="setup-admin-name"
                      type="text"
                      value={setupName}
                      onChange={(e) => setSetupName(e.target.value)}
                      required
                      placeholder="Contoh: Admin Operator SMPN 1"
                      className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-base sm:text-sm bg-[#edf3ff]/85 border border-blue-100 hover:border-blue-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600 text-slate-900 placeholder:text-slate-400 transition-all"
                    />
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="login-identifier"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {needsCloudflareAdminSetup ? 'Email Admin Utama' : 'Email atau Username'}
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-identifier"
                    type={needsCloudflareAdminSetup ? 'email' : 'text'}
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    required
                    autoComplete="username"
                    placeholder={
                      needsCloudflareAdminSetup
                        ? 'Masukkan email Admin (mis. admin@sekolah.sch.id)'
                        : 'Masukkan email atau username'
                    }
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-base sm:text-sm bg-[#edf3ff]/85 border border-blue-100 hover:border-blue-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600 text-slate-900 placeholder:text-slate-400 transition-all"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {needsCloudflareAdminSetup ? 'Kata Sandi Admin (min. 8 karakter)' : 'Kata Sandi'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete={needsCloudflareAdminSetup ? 'new-password' : 'current-password'}
                    placeholder="Masukkan kata sandi"
                    className="w-full min-h-[44px] pl-10 pr-11 py-2.5 text-base sm:text-sm bg-[#edf3ff]/85 border border-blue-100 hover:border-blue-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600 text-slate-900 placeholder:text-slate-400 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {needsCloudflareAdminSetup && (
                <div>
                  <label
                    htmlFor="setup-confirm-password"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Ulangi Kata Sandi Admin
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="setup-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      value={setupConfirmPassword}
                      onChange={(e) => setSetupConfirmPassword(e.target.value)}
                      required
                      autoComplete="new-password"
                      placeholder="Ulangi kata sandi"
                      className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-base sm:text-sm bg-[#edf3ff]/85 border border-blue-100 hover:border-blue-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600 text-slate-900 placeholder:text-slate-400 transition-all"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-[46px] py-3 px-4 mt-1.5 md:mt-2 bg-[#1254f5] hover:bg-[#0d44cc] active:scale-[0.99] text-white font-semibold text-sm rounded-xl transition-all shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <span>
                  {isLoading
                    ? 'Memverifikasi...'
                    : needsCloudflareAdminSetup
                    ? 'Buat Akun Admin & Masuk'
                    : 'Masuk'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="mt-5 pt-4 md:mt-8 md:pt-5 border-t border-slate-100 text-center space-y-1">
              <p className="text-[11px] text-slate-400">
                Akses dan pengelolaan akun ditangani oleh Administrator Sekolah.
              </p>
              <p className="md:hidden text-[10px] text-slate-400 font-medium">
                TP {settings.activeAcademicYear || '2026/2027'} · Semester {settings.activeSemester || 'Ganjil'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Subtle Slideshow Indicators when multiple background photos are configured */}
      {bgPhotos.length > 1 && (
        <div
          className="relative z-20 mt-6 flex items-center gap-2"
          aria-label="Navigasi foto latar belakang"
        >
          {bgPhotos.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setActivePhotoIndex(idx)}
              aria-label={`Tampilkan foto latar ${idx + 1}`}
              className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                idx === activePhotoIndex
                  ? 'w-7 bg-blue-400 shadow-sm shadow-blue-400/50'
                  : 'w-2 bg-white/30 hover:bg-white/55'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
};
