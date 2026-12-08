import React, { useState, useEffect } from 'react';
import {
  School,
  Save,
  Upload,
  CheckCircle2,
  ShieldCheck,
  Image as ImageIcon,
  Download,
  UploadCloud,
  Database,
  Lock,
  Unlock,
  AlertCircle,
  FileJson,
  Layers,
  Calendar,
  Users,
  GraduationCap,
  BookOpen
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { SchoolSettings } from '../../types';

export const SchoolSettingsView: React.FC = () => {
  const {
    settings,
    updateSettings,
    exportDataBackup,
    restoreDataBackup,
    isDataProtected,
    setIsDataProtected,
    teachers,
    students,
    classes,
    subjects,
    schedules,
    attendanceSessions,
    grades,
    bkAssignments,
  } = useSchool();

  const [formData, setFormData] = useState<SchoolSettings>({ ...settings });
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [restoreStatus, setRestoreStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{ fileName: string; content: string } | null>(null);

  useEffect(() => {
    setFormData({ ...settings });
  }, [settings]);

  const handleChange = (field: keyof SchoolSettings, val: string) => {
    setFormData((prev) => ({ ...prev, [field]: val }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(formData);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>, field: 'logoSchoolUrl' | 'logoAppUrl') => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      setFormData((prev) => ({ ...prev, [field]: result }));
    };
    reader.readAsDataURL(file);
  };

  const handleRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      setPendingRestore({ fileName: file.name, content });
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore) return;
    setIsRestoring(true);
    setRestoreStatus(null);
    try {
      const res = restoreDataBackup(pendingRestore.content);
      if (res.success) {
        setRestoreStatus({
          type: 'success',
          message: `${res.message} (${res.counts?.schedules || 0} Jadwal, ${res.counts?.teachers || 0} Guru, ${res.counts?.students || 0} Siswa, ${res.counts?.classes || 0} Rombel, ${res.counts?.subjects || 0} Mapel).`,
        });
      } else {
        setRestoreStatus({ type: 'error', message: res.message });
      }
    } catch (err: any) {
      setRestoreStatus({ type: 'error', message: `Gagal membaca berkas cadangan: ${err.message}` });
    } finally {
      setIsRestoring(false);
      setPendingRestore(null);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            Pengaturan Identitas Sekolah & Sistem
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Konfigurasi profil institusi, tahun pelajaran aktif, semester, kop surat resmi, serta proteksi data operasional
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold shadow-xs">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Data Tersimpan & Terproteksi</span>
          </div>
        </div>
      </div>

      {saveSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>Pengaturan identitas sekolah berhasil diperbarui dan disimpan secara permanen.</span>
        </div>
      )}

      {restoreStatus && (
        <div
          className={`p-3 border rounded-xl text-xs flex items-center gap-2 ${
            restoreStatus.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {restoreStatus.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{restoreStatus.message}</span>
        </div>
      )}

      {/* Main Settings Form */}
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Academic Period Settings */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2">
            Periode Akademik Aktif
          </h3>
          <p className="text-xs text-slate-500 -mt-2">
            Seluruh data absensi, penilaian, dan jadwal terhubung langsung dengan tahun pelajaran dan semester ini.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tahun Pelajaran Aktif
              </label>
              <input
                type="text"
                value={formData.activeAcademicYear}
                onChange={(e) => handleChange('activeAcademicYear', e.target.value)}
                required
                placeholder="2026/2027"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 font-mono text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Semester Berjalan
              </label>
              <select
                value={formData.activeSemester}
                onChange={(e) => handleChange('activeSemester', e.target.value as any)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 bg-white font-semibold text-slate-900"
              >
                <option value="Ganjil">Semester Ganjil</option>
                <option value="Genap">Semester Genap</option>
              </select>
            </div>
          </div>
        </div>

        {/* School Identity */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2">
            Identitas Resmi Satuan Pendidikan
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Lengkap Sekolah
              </label>
              <input
                type="text"
                value={formData.schoolName}
                onChange={(e) => handleChange('schoolName', e.target.value)}
                required
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 text-slate-900 font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">NPSN</label>
              <input
                type="text"
                value={formData.npsn}
                onChange={(e) => handleChange('npsn', e.target.value)}
                required
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 font-mono text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status Akreditasi</label>
              <input
                type="text"
                value={formData.accreditation}
                onChange={(e) => handleChange('accreditation', e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 text-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat Lengkap</label>
              <input
                type="text"
                value={formData.address}
                onChange={(e) => handleChange('address', e.target.value)}
                required
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor Telepon</label>
              <input
                type="text"
                value={formData.phone}
                onChange={(e) => handleChange('phone', e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 font-mono text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email Resmi</label>
              <input
                type="email"
                value={formData.email}
                onChange={(e) => handleChange('email', e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 text-slate-900"
              />
            </div>
          </div>
        </div>

        {/* Principal Information */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2">
            Identitas Kepala Sekolah
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Lengkap & Gelar Kepala Sekolah
              </label>
              <input
                type="text"
                value={formData.principalName}
                onChange={(e) => handleChange('principalName', e.target.value)}
                required
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                NIP Kepala Sekolah
              </label>
              <input
                type="text"
                value={formData.principalNip}
                onChange={(e) => handleChange('principalNip', e.target.value)}
                required
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 font-mono text-slate-900"
              />
            </div>
          </div>
        </div>

        {/* Logo Settings */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2">
            Logo Sekolah & Logo Aplikasi
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 border border-slate-200 rounded-xl text-center space-y-2">
              <span className="text-xs font-semibold text-slate-800 block">Logo Resmi Sekolah</span>
              {formData.logoSchoolUrl ? (
                <img
                  src={formData.logoSchoolUrl}
                  alt="Logo Sekolah"
                  className="w-20 h-20 object-contain mx-auto rounded border"
                />
              ) : (
                <div className="w-20 h-20 bg-slate-100 rounded flex items-center justify-center mx-auto text-slate-400">
                  <ImageIcon className="w-8 h-8" />
                </div>
              )}
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-medium cursor-pointer text-slate-700">
                <Upload className="w-3.5 h-3.5" />
                <span>Unggah Logo Sekolah</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleLogoUpload(e, 'logoSchoolUrl')}
                  className="hidden"
                />
              </label>
            </div>

            <div className="p-4 border border-slate-200 rounded-xl text-center space-y-2">
              <span className="text-xs font-semibold text-slate-800 block">Logo Aplikasi LMS</span>
              {formData.logoAppUrl ? (
                <img
                  src={formData.logoAppUrl}
                  alt="Logo Aplikasi"
                  className="w-20 h-20 object-contain mx-auto rounded border"
                />
              ) : (
                <div className="w-20 h-20 bg-blue-900 text-white font-bold text-xl rounded-xl flex items-center justify-center mx-auto shadow-md">
                  SMP
                </div>
              )}
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-medium cursor-pointer text-slate-700">
                <Upload className="w-3.5 h-3.5" />
                <span>Unggah Logo Aplikasi</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleLogoUpload(e, 'logoAppUrl')}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="flex items-center gap-2 px-6 py-2.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>Simpan Semua Pengaturan</span>
          </button>
        </div>
      </form>

      {/* Dedicated Section: Pusat Pemeliharaan & Pencadangan Data Terpadu */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-850 to-slate-900 border border-slate-700/80 rounded-2xl p-6 text-white shadow-lg space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-600/20 border border-blue-500/30 rounded-xl text-blue-400">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-white tracking-tight">
                  Pusat Pemeliharaan, Cadangan & Proteksi Data
                </h3>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-full text-[10px] font-semibold">
                  <ShieldCheck className="w-3 h-3 text-emerald-400" />
                  <span>Tersimpan Permanen</span>
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Semua data Anda (jadwal KBM, guru, siswa, kelas, nilai, dan absensi) tersimpan di basis data lokal browser dan dipertahankan secara utuh tanpa reset otomatis.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsDataProtected(!isDataProtected)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border ${
              isDataProtected
                ? 'bg-emerald-950/60 border-emerald-700 text-emerald-300'
                : 'bg-amber-950/60 border-amber-700 text-amber-300'
            }`}
            title="Klik untuk mengunci/membuka status perlindungan data"
          >
            {isDataProtected ? (
              <>
                <Lock className="w-3.5 h-3.5 text-emerald-400" />
                <span>Kunci Data: Aktif</span>
              </>
            ) : (
              <>
                <Unlock className="w-3.5 h-3.5 text-amber-400" />
                <span>Kunci Data: Terbuka</span>
              </>
            )}
          </button>
        </div>

        {/* Live Stored Data Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-slate-800/80 border border-slate-700/60 rounded-xl p-3 flex items-center gap-2.5">
            <Calendar className="w-4 h-4 text-sky-400 shrink-0" />
            <div>
              <div className="text-lg font-bold font-mono text-white leading-none">{schedules.length}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Item Jadwal KBM</div>
            </div>
          </div>

          <div className="bg-slate-800/80 border border-slate-700/60 rounded-xl p-3 flex items-center gap-2.5">
            <Users className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <div className="text-lg font-bold font-mono text-white leading-none">{teachers.length}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Guru & Tendik</div>
            </div>
          </div>

          <div className="bg-slate-800/80 border border-slate-700/60 rounded-xl p-3 flex items-center gap-2.5">
            <GraduationCap className="w-4 h-4 text-indigo-400 shrink-0" />
            <div>
              <div className="text-lg font-bold font-mono text-white leading-none">{students.length}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Peserta Didik</div>
            </div>
          </div>

          <div className="bg-slate-800/80 border border-slate-700/60 rounded-xl p-3 flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-purple-400 shrink-0" />
            <div>
              <div className="text-lg font-bold font-mono text-white leading-none">{classes.length}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Rombongan Belajar</div>
            </div>
          </div>
        </div>

        {/* Action Buttons for Backup and Restore */}
        <div className="p-4 bg-slate-800/50 border border-slate-700/60 rounded-xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold text-white block">
                Cadangkan & Pulihkan Berkas Sistem Lengkap (.JSON)
              </span>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Unduh berkas JSON cadangan untuk menyimpan snapshot seluruh jadwal, akun, pengaturan, dan nilai. Berkas ini dapat dipulihkan kapan saja di komputer atau peramban mana pun.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={exportDataBackup}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh Cadangan (.JSON)</span>
              </button>

              <label className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 hover:text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer border border-slate-600">
                <UploadCloud className="w-3.5 h-3.5" />
                <span>{isRestoring ? 'Memulihkan...' : 'Pulihkan Cadangan'}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleRestoreFile}
                  disabled={isRestoring}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* In-app Restore Backup Confirmation Modal */}
      {pendingRestore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 text-xs space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <UploadCloud className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Konfirmasi Pemulihan Cadangan</h3>
                <p className="text-[11px] text-slate-500 font-mono truncate max-w-[260px]">
                  {pendingRestore.fileName}
                </p>
              </div>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Seluruh data guru, akun, siswa, rombel, jadwal, nilai, absensi, dan pengaturan saat ini akan disinkronkan dengan isi berkas cadangan JSON ini. Lanjutkan pemulihan?
            </p>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
              >
                Batalkan
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                disabled={isRestoring}
                className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg font-bold cursor-pointer"
              >
                {isRestoring ? 'Memulihkan...' : 'Ya, Pulihkan Data'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

