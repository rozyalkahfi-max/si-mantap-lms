import React, { useState } from 'react';
import { Eye, EyeOff, Lock, User, ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchool } from '../../context/SchoolContext';

export const LoginView: React.FC = () => {
  const { login } = useAuth();
  const { settings } = useSchool();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setIsLoading(true);

    try {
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
    <div className="min-h-screen bg-slate-950 flex flex-col justify-center items-center p-4 sm:p-6 text-slate-100">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-800/70">
        {/* Left Side: Clean Institutional Branding */}
        <div className="md:col-span-5 bg-gradient-to-br from-blue-950 via-slate-900 to-blue-900 p-8 sm:p-10 flex flex-col justify-between text-white border-b md:border-b-0 md:border-r border-slate-800">
          <div>
            <div className="flex items-center gap-3">
              {settings.logoAppUrl ? (
                <img
                  src={settings.logoAppUrl}
                  alt={settings.appName}
                  className="w-11 h-11 rounded-xl object-contain bg-white/10 p-1 shadow-md"
                />
              ) : (
                <div className="w-11 h-11 rounded-xl bg-blue-600 flex items-center justify-center font-bold text-lg tracking-wider shadow-md">
                  SMP
                </div>
              )}
              <div>
                <h1 className="text-lg font-bold tracking-tight text-white">
                  {settings.appName || 'SI MANTAP LMS'}
                </h1>
                <p className="text-xs text-blue-300 font-medium">Sistem Informasi Akademik</p>
              </div>
            </div>

            <div className="mt-8 space-y-4">
              <h2 className="text-xl font-bold text-white leading-snug">
                {settings.schoolName || 'Portal Akademik Sekolah'}
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                {settings.appSubtitle ||
                  'Sistem Informasi Manajemen Absensi, Penilaian, dan Pembinaan Siswa Terpadu.'}
              </p>

              <div className="pt-3 flex flex-col gap-2.5 text-xs text-slate-300">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0" />
                  <span>Presensi & Jurnal Pembelajaran Harian</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0" />
                  <span>Penilaian Akademik & Leger Nilai Terpadu</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0" />
                  <span>Pembinaan Wali Kelas & Bimbingan Konseling</span>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-8 mt-8 border-t border-slate-800/80 text-[11px] text-slate-400 space-y-0.5">
            <p>
              Tahun Pelajaran: {settings.activeAcademicYear || '2026/2027'} (
              {settings.activeSemester || 'Ganjil'})
            </p>
            {settings.principalName && (
              <p>Kepala Sekolah: {settings.principalName}</p>
            )}
          </div>
        </div>

        {/* Right Side: Clean Production Login Form */}
        <div className="md:col-span-7 p-8 sm:p-10 flex flex-col justify-center bg-white text-slate-900">
          <div className="w-full max-w-sm mx-auto">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-xl font-bold text-slate-900 tracking-tight">Masuk ke Portal</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Silakan masuk menggunakan akun resmi sekolah Anda
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
            </div>

            {errorMessage && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs leading-relaxed">
                {errorMessage}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-identifier"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Email atau Username
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-identifier"
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    required
                    autoComplete="username"
                    placeholder="Masukkan email atau username"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent text-slate-900 placeholder:text-slate-400"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    placeholder="Masukkan kata sandi"
                    className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent text-slate-900 placeholder:text-slate-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-2.5 px-4 mt-2 bg-blue-700 hover:bg-blue-800 text-white font-semibold text-sm rounded-lg transition-colors shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <span>{isLoading ? 'Memverifikasi...' : 'Masuk'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="mt-8 pt-5 border-t border-slate-100 text-center">
              <p className="text-[11px] text-slate-400">
                Akses dan pengelolaan akun ditangani oleh Administrator Sekolah.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
