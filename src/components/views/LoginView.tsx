import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Eye,
  EyeOff,
  Lock,
  User,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  X,
  LogIn,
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

  const [isLoginOpen, setIsLoginOpen] = useState<boolean>(false);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [setupName, setSetupName] = useState('Admin Operator Sekolah');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const identifierInputRef = useRef<HTMLInputElement | null>(null);

  // Auto-open sidebar only when first-run Cloudflare Admin setup is required
  useEffect(() => {
    if (needsCloudflareAdminSetup) {
      setIsLoginOpen(true);
    }
  }, [needsCloudflareAdminSetup]);

  // Focus input smoothly when login sidebar opens and support Escape key to close
  useEffect(() => {
    if (!isLoginOpen) return;
    const focusTimer = setTimeout(() => {
      identifierInputRef.current?.focus();
    }, 220);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !needsCloudflareAdminSetup) {
        setIsLoginOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isLoginOpen, needsCloudflareAdminSetup]);

  // Live clock & full Indonesian date (Jam, Hari, Tanggal, Bulan, Tahun)
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Multi-photo background slideshow state
  const bgPhotos = useMemo(
    () =>
      Array.isArray(settings.loginBackgroundPhotos)
        ? settings.loginBackgroundPhotos.filter(Boolean)
        : [],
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

  // Measured edge scrim so the uploaded school photo stays crisp and clear in the center
  const shadowSetting = Math.min(92, Math.max(40, settings.loginBackgroundShadow ?? 74));
  const bottomScrimAlpha = Math.min(0.92, Math.max(0.68, shadowSetting / 100 + 0.12)).toFixed(2);
  const topScrimAlpha = Math.min(0.65, Math.max(0.32, (shadowSetting / 100) * 0.58)).toFixed(2);
  const centerVeilAlpha = bgPhotos.length > 0 ? '0.08' : '0.45';

  const brandLogo = settings.logoAppUrl || settings.logoSchoolUrl || settings.logoDashboardUrl;
  const displaySchoolName = settings.schoolName?.trim() || 'SMPN 1 SUKAMARA';
  const displayAppName = settings.appName?.trim() || 'SI MANTAP';

  const handlePrevPhoto = () => {
    if (bgPhotos.length <= 1) return;
    setActivePhotoIndex((prev) => (prev - 1 + bgPhotos.length) % bgPhotos.length);
  };

  const handleNextPhoto = () => {
    if (bgPhotos.length <= 1) return;
    setActivePhotoIndex((prev) => (prev + 1) % bgPhotos.length);
  };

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
    <div className="min-h-[100dvh] relative overflow-hidden bg-[#061333] text-white flex flex-col justify-between select-none">
      {/* ==================== FULL-BLEED SCHOOL PHOTO CANVAS ==================== */}
      <div className="absolute inset-0 z-0 pointer-events-none overflow-hidden">
        {/* Clean deep institutional backdrop when no photo is uploaded */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 72% 28%, #133c94 0%, #091d52 48%, #040d26 100%)',
          }}
        />

        {/* Uploaded School Background Photos (Unobstructed Center Stage) */}
        {bgPhotos.map((photoUrl, index) => {
          const isActive = index === activePhotoIndex;
          return (
            <img
              key={`${index}-${photoUrl.slice(0, 24)}`}
              src={photoUrl}
              alt={`Dokumentasi ${displaySchoolName} ${index + 1}`}
              referrerPolicy="no-referrer"
              className={`absolute inset-0 w-full h-full object-cover object-center transition-all duration-1000 ease-out motion-reduce:transition-none ${
                isActive ? 'opacity-100 scale-100' : 'opacity-0 scale-[1.03]'
              }`}
            />
          );
        })}

        {/* Directional Editorial Scrim: Clear Center Photo + High-Contrast Top & Bottom Edges */}
        <div
          className="absolute inset-0"
          style={{
            background: `linear-gradient(180deg, rgba(4, 13, 38, ${topScrimAlpha}) 0%, rgba(4, 13, 38, ${centerVeilAlpha}) 38%, rgba(4, 13, 38, ${centerVeilAlpha}) 54%, rgba(4, 13, 38, ${bottomScrimAlpha}) 100%)`,
          }}
        />

        {/* Subtle Bottom-Left Reading Support Scrim for Desktop Welcome Copy */}
        <div
          className="hidden md:block absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(4, 13, 38, 0.72) 0%, rgba(4, 13, 38, 0.28) 44%, rgba(4, 13, 38, 0) 72%)',
          }}
        />
      </div>

      {/* ==================== TOP BAR (CLEAN, UNOBTRUSIVE, SINGLE-ROW) ==================== */}
      <header className="relative z-20 w-full px-5 sm:px-8 lg:px-12 py-4 sm:py-6 flex items-center justify-between gap-4">
        {/* Brand Identity */}
        <div className="flex items-center gap-3 min-w-0">
          {brandLogo ? (
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-white/95 p-1.5 shadow-md flex items-center justify-center shrink-0">
              <img
                src={brandLogo}
                alt={`Logo ${displaySchoolName}`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#1254f5] text-white font-bold text-sm flex items-center justify-center shadow-md shrink-0">
              SM
            </div>
          )}
          <span className="text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap truncate drop-shadow-sm">
            {displayAppName}
          </span>
        </div>

        {/* Live Date/Time + Top-Right Masuk Portal Trigger */}
        <div className="flex items-center gap-4 sm:gap-6 shrink-0">
          <div className="hidden md:flex items-center gap-2.5 text-sm text-white/90 drop-shadow-sm">
            <span className="font-mono tabular-nums font-semibold tracking-wide text-white">
              {timeString}
            </span>
            <span className="text-white/45" aria-hidden="true">
              ·
            </span>
            <span className="font-medium whitespace-nowrap text-white/85">{fullDateString}</span>
          </div>

          <button
            type="button"
            onClick={() => setIsLoginOpen(true)}
            className="min-h-[42px] px-4 sm:px-5 py-2 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/25 text-white text-xs sm:text-sm font-semibold tracking-wide transition-colors duration-200 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <LogIn className="w-4 h-4 shrink-0" />
            <span>Masuk Portal</span>
          </button>
        </div>
      </header>

      {/* ==================== HERO WELCOME SHOWCASE (BOTTOM-ANCHORED SO PHOTO STAYS CLEAR) ==================== */}
      <main
        className={`relative z-10 w-full px-5 sm:px-8 lg:px-12 pb-7 sm:pb-10 lg:pb-12 pt-16 transition-transform duration-300 ease-out motion-reduce:transition-none ${
          isLoginOpen ? 'lg:-translate-x-8' : 'translate-x-0'
        }`}
      >
        <div className="w-full max-w-[1360px] mx-auto flex flex-col md:flex-row md:items-end justify-between gap-6">
          {/* Welcome Headline & Primary Masuk Portal Action */}
          <div className="max-w-2xl space-y-3.5 sm:space-y-4">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-blue-100/90 font-medium tracking-wide drop-shadow-sm">
              <span>Portal Akademik Terpadu</span>
              <span className="text-white/45" aria-hidden="true">
                ·
              </span>
              <span>
                Tahun Pelajaran {settings.activeAcademicYear || '2026/2027'}
              </span>
              <span className="text-white/45" aria-hidden="true">
                ·
              </span>
              <span>Semester {settings.activeSemester || 'Ganjil'}</span>
            </div>

            <h1
              className="font-extrabold tracking-tight text-white leading-[1.12] text-balance drop-shadow-[0_4px_24px_rgba(2,8,28,0.55)]"
              style={{ fontSize: 'clamp(1.85rem, 4vw, 3.35rem)' }}
            >
              Selamat Datang di SIMANTAP{' '}
              <span className="block text-sky-300 mt-1">{displaySchoolName}</span>
            </h1>

            <p className="text-sm sm:text-base text-slate-200/95 leading-relaxed max-w-xl drop-shadow-sm">
              {settings.appSubtitle ||
                'Sistem Informasi Manajemen Absensi, Penilaian Akademik, dan Pembinaan Siswa Terintegrasi.'}
            </p>

            {/* Primary CTA Button */}
            <div className="pt-2 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => setIsLoginOpen(true)}
                className="min-h-[48px] px-6 sm:px-7 py-3 rounded-xl bg-[#1254f5] hover:bg-[#0d44cc] active:scale-[0.99] text-white font-semibold text-sm sm:text-base shadow-[0_14px_34px_rgba(18,84,245,0.45)] transition-all duration-200 flex items-center gap-2.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#040d26]"
              >
                <span>Masuk Portal</span>
                <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              </button>

              {/* Mobile Live Clock & Date */}
              <div className="flex md:hidden items-center gap-2 text-xs text-white/85">
                <span className="font-mono tabular-nums font-semibold text-white">
                  {timeString}
                </span>
                <span className="text-white/45" aria-hidden="true">
                  ·
                </span>
                <span className="whitespace-nowrap">{fullDateString}</span>
              </div>
            </div>
          </div>

          {/* Right Bottom: Clean Slideshow Controls (only when multiple photos uploaded) */}
          {bgPhotos.length > 1 && (
            <div className="flex items-center gap-3 self-start md:self-end shrink-0">
              <div
                className="flex items-center gap-1.5"
                role="tablist"
                aria-label="Pilih foto sekolah"
              >
                {bgPhotos.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    role="tab"
                    aria-selected={idx === activePhotoIndex}
                    onClick={() => setActivePhotoIndex(idx)}
                    aria-label={`Tampilkan foto ${idx + 1}`}
                    className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                      idx === activePhotoIndex
                        ? 'w-7 bg-white'
                        : 'w-2 bg-white/35 hover:bg-white/65'
                    }`}
                  />
                ))}
              </div>

              <div className="flex items-center gap-1.5 ml-1">
                <button
                  type="button"
                  onClick={handlePrevPhoto}
                  aria-label="Foto sebelumnya"
                  className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleNextPhoto}
                  aria-label="Foto berikutnya"
                  className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* ==================== BACKDROP WHEN LOGIN SIDEBAR IS OPEN ==================== */}
      <div
        aria-hidden={!isLoginOpen}
        onClick={() => {
          if (!needsCloudflareAdminSetup) setIsLoginOpen(false);
        }}
        className={`fixed inset-0 z-30 bg-[#040d26]/45 backdrop-blur-[2px] transition-opacity duration-300 motion-reduce:transition-none ${
          isLoginOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* ==================== RIGHT SLIDE-OVER LOGIN SIDEBAR ==================== */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={needsCloudflareAdminSetup ? 'Aktifkan Akun Admin' : 'Panel Masuk Portal'}
        aria-hidden={!isLoginOpen}
        className={`fixed top-0 right-0 bottom-0 z-40 w-full sm:w-[430px] md:w-[460px] bg-white text-slate-900 shadow-[-24px_0_72px_rgba(2,8,28,0.45)] flex flex-col justify-between overflow-y-auto select-text transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
          isLoginOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Sidebar Top Header */}
        <div className="px-6 sm:px-8 pt-6 pb-5 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {brandLogo ? (
              <div className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-200/80 p-1.5 flex items-center justify-center shrink-0">
                <img
                  src={brandLogo}
                  alt={displayAppName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
            ) : (
              <div className="w-10 h-10 rounded-xl bg-[#1254f5] text-white font-bold text-xs flex items-center justify-center shrink-0">
                SM
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 truncate leading-tight">
                {displayAppName}
              </p>
              <p className="text-xs text-slate-500 truncate mt-0.5">{displaySchoolName}</p>
            </div>
          </div>

          {!needsCloudflareAdminSetup && (
            <button
              type="button"
              onClick={() => setIsLoginOpen(false)}
              aria-label="Tutup panel masuk"
              className="w-10 h-10 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/30"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Sidebar Body: Authentic Login Form */}
        <div className="flex-1 px-6 sm:px-8 py-7 sm:py-9 flex flex-col justify-center">
          <div className="w-full">
            <div className="mb-6">
              <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                {needsCloudflareAdminSetup ? 'Aktifkan Akun Admin' : 'Masuk ke Portal'}
              </h2>
              <p className="text-sm text-slate-500 mt-1.5 leading-relaxed">
                {needsCloudflareAdminSetup
                  ? 'Buat akun Admin utama sekali saja untuk mulai mengelola sistem dan memulihkan cadangan data.'
                  : 'Gunakan email atau username resmi yang terdaftar oleh Administrator Sekolah.'}
              </p>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs leading-relaxed"
              >
                {errorMessage}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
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
                      className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-slate-900 placeholder:text-slate-400 transition-colors"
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
                    ref={identifierInputRef}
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
                    className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-slate-900 placeholder:text-slate-400 transition-colors"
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
                    className="w-full min-h-[46px] pl-10 pr-12 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-slate-900 placeholder:text-slate-400 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg"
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
                      className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-slate-900 placeholder:text-slate-400 transition-colors"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-[48px] py-3 px-5 mt-2 bg-[#1254f5] hover:bg-[#0d44cc] active:scale-[0.99] text-white font-semibold text-sm rounded-xl transition-all shadow-lg shadow-blue-600/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 focus-visible:ring-offset-2"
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
          </div>
        </div>

        {/* Sidebar Quiet Institutional Footer */}
        <div className="px-6 sm:px-8 py-5 border-t border-slate-100 bg-slate-50/70 text-xs text-slate-500 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-600 font-medium">
            <span>TP {settings.activeAcademicYear || '2026/2027'}</span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>Semester {settings.activeSemester || 'Ganjil'}</span>
          </div>
          {settings.principalName && (
            <p className="text-[11px] text-slate-500">Kepala Sekolah: {settings.principalName}</p>
          )}
          <p className="text-[11px] text-slate-400 pt-1">
            Akses dan pengelolaan akun ditangani oleh Administrator Sekolah.
          </p>
        </div>
      </aside>
    </div>
  );
};
