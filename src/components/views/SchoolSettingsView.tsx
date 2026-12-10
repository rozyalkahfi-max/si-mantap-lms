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
  Layers,
  Calendar,
  Users,
  GraduationCap,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Monitor,
  Clock,
  Sparkles,
  FileText,
  Printer,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { useSchool } from '../../context/SchoolContext';
import { SchoolSettings } from '../../types';
import { compressImageFile } from '../../utils/imageHelper';
import { drawOfficialPdfHeader } from '../../utils/pdfHeaderHelper';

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

  const [formData, setFormData] = useState<SchoolSettings>({
    ...settings,
    loginBackgroundPhotos: settings.loginBackgroundPhotos || [],
    loginBackgroundShadow: settings.loginBackgroundShadow ?? 74,
    loginSlideshowSeconds: settings.loginSlideshowSeconds ?? 6,
    logoDashboardUrl: settings.logoDashboardUrl || '',
    logoKabupatenUrl: settings.logoKabupatenUrl || '',
    logoPdfSchoolUrl: settings.logoPdfSchoolUrl || '',
  });
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [restoreStatus, setRestoreStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{ fileName: string; content: string } | null>(null);

  useEffect(() => {
    setFormData({
      ...settings,
      loginBackgroundPhotos: settings.loginBackgroundPhotos || [],
      loginBackgroundShadow: settings.loginBackgroundShadow ?? 74,
      loginSlideshowSeconds: settings.loginSlideshowSeconds ?? 6,
      logoDashboardUrl: settings.logoDashboardUrl || '',
      logoKabupatenUrl: settings.logoKabupatenUrl || '',
      logoPdfSchoolUrl: settings.logoPdfSchoolUrl || '',
    });
  }, [settings]);

  const handleChange = (field: keyof SchoolSettings, val: string | number) => {
    setFormData((prev) => ({ ...prev, [field]: val }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(formData);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const handleSaveVisualsNow = () => {
    updateSettings(formData);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const handleLogoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field:
      | 'logoSchoolUrl'
      | 'logoAppUrl'
      | 'logoDashboardUrl'
      | 'logoKabupatenUrl'
      | 'logoPdfSchoolUrl'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsProcessingImage(true);
    setUploadNotice(null);

    try {
      const isPdfLogo = field === 'logoKabupatenUrl' || field === 'logoPdfSchoolUrl';
      const compressed = await compressImageFile(file, {
        maxWidth: isPdfLogo ? 420 : 360,
        maxHeight: isPdfLogo ? 420 : 360,
        mimeType: 'image/png',
      });
      const updated = { ...formData, [field]: compressed };
      setFormData(updated);
      updateSettings({ [field]: compressed });
      setUploadNotice({
        type: 'success',
        message:
          field === 'logoKabupatenUrl'
            ? 'Logo Kabupaten (Kiri pada PDF / Kop Surat) berhasil diunggah dan langsung aktif di semua dokumen cetak.'
            : field === 'logoPdfSchoolUrl'
            ? 'Logo SMP (Kanan pada PDF / Kop Surat) berhasil diunggah dan langsung aktif di semua dokumen cetak.'
            : field === 'logoDashboardUrl'
            ? 'Logo di dalam aplikasi (setelah login) berhasil diunggah dan langsung diterapkan.'
            : field === 'logoAppUrl'
            ? 'Logo halaman login berhasil diunggah dan langsung disimpan.'
            : 'Logo resmi sekolah berhasil diunggah dan langsung disimpan.',
      });
    } catch (err: any) {
      setUploadNotice({
        type: 'error',
        message: err?.message || 'Gagal memproses berkas logo.',
      });
    } finally {
      setIsProcessingImage(false);
      e.target.value = '';
    }
  };

  const handleRemoveLogo = (
    field:
      | 'logoSchoolUrl'
      | 'logoAppUrl'
      | 'logoDashboardUrl'
      | 'logoKabupatenUrl'
      | 'logoPdfSchoolUrl'
  ) => {
    setFormData((prev) => ({ ...prev, [field]: '' }));
    updateSettings({ [field]: '' });
    setUploadNotice({
      type: 'success',
      message: 'Logo berhasil dihapus.',
    });
  };

  const handleTestDownloadKopPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    let y = drawOfficialPdfHeader(doc, formData, { marginX: 14, startY: 10 });
    y += 12;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text('CONTOH UJI COBA KOP SURAT DOKUMEN PDF', pageWidth / 2, y, { align: 'center' });
    y += 8;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Dokumen ini menunjukkan tampilan Kop Surat Resmi dengan Logo Kabupaten (kiri) dan Logo SMP (kanan).',
      pageWidth / 2,
      y,
      { align: 'center', maxWidth: pageWidth - 32 }
    );
    doc.save('Contoh_Kop_Surat_Resmi.pdf');
  };

  const handleLoginBgPhotosUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const currentPhotos = formData.loginBackgroundPhotos || [];
    const maxPhotos = 6;
    const remainingSlots = maxPhotos - currentPhotos.length;

    if (remainingSlots <= 0) {
      setUploadNotice({
        type: 'error',
        message: `Maksimal ${maxPhotos} foto background halaman login. Hapus salah satu foto terlebih dahulu untuk menambah foto baru.`,
      });
      e.target.value = '';
      return;
    }

    const selectedFiles = files.slice(0, remainingSlots);
    setIsProcessingImage(true);
    setUploadNotice(null);

    try {
      const compressedList: string[] = [];
      for (const file of selectedFiles) {
        const dataUrl = await compressImageFile(file, {
          maxWidth: 1440,
          maxHeight: 900,
          quality: 0.78,
          mimeType: 'image/jpeg',
        });
        compressedList.push(dataUrl);
      }

      const nextPhotos = [...currentPhotos, ...compressedList];
      setFormData((prev) => ({ ...prev, loginBackgroundPhotos: nextPhotos }));
      updateSettings({ loginBackgroundPhotos: nextPhotos });
      setUploadNotice({
        type: 'success',
        message: `${compressedList.length} foto background halaman login berhasil diunggah & tersimpan (total ${nextPhotos.length}/${maxPhotos} foto).`,
      });
    } catch (err: any) {
      setUploadNotice({
        type: 'error',
        message: err?.message || 'Gagal memproses foto background.',
      });
    } finally {
      setIsProcessingImage(false);
      e.target.value = '';
    }
  };

  const handleRemoveBgPhoto = (index: number) => {
    const nextPhotos = (formData.loginBackgroundPhotos || []).filter((_, i) => i !== index);
    setFormData((prev) => ({ ...prev, loginBackgroundPhotos: nextPhotos }));
    updateSettings({ loginBackgroundPhotos: nextPhotos });
  };

  const handleMoveBgPhoto = (index: number, direction: -1 | 1) => {
    const list = [...(formData.loginBackgroundPhotos || [])];
    const target = index + direction;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    setFormData((prev) => ({ ...prev, loginBackgroundPhotos: list }));
    updateSettings({ loginBackgroundPhotos: list });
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

        {uploadNotice && (
          <div
            className={`p-3 rounded-xl text-xs border flex items-center gap-2 ${
              uploadNotice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {uploadNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{uploadNotice.message}</span>
          </div>
        )}

        {/* DEDICATED MENU: Pengaturan Logo Cetak Dokumen PDF & Kop Surat Resmi (2 Logo: Kiri Kabupaten, Kanan SMP) */}
        <div className="bg-white border-2 border-indigo-200 rounded-xl p-5 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-indigo-100 pb-3.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Printer className="w-4 h-4 text-indigo-700" />
                <span>Pengaturan Logo Cetak Dokumen &amp; Kop Surat PDF (2 Logo)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Unggah khusus <strong>Logo Kabupaten (Sebelah Kiri)</strong> dan <strong>Logo SMP (Sebelah Kanan)</strong> agar otomatis tampil tajam di seluruh dokumen PDF &amp; cetak laporan.
              </p>
            </div>
            <button
              type="button"
              onClick={handleTestDownloadKopPdf}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-indigo-700 hover:bg-indigo-800 text-white rounded-lg text-xs font-semibold shadow-2xs transition-colors cursor-pointer shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Tes Unduh PDF Kop Surat</span>
            </button>
          </div>

          {/* Live Official Kop Surat Preview */}
          <div className="rounded-xl border border-slate-300 bg-slate-50 p-3 sm:p-4">
            <p className="text-[11px] font-semibold text-slate-500 mb-2">
              Pratinjau Langsung Kop Surat pada Cetak / Unduh PDF (Font Arial · Hitam Pekat):
            </p>
            <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5 shadow-2xs font-[Arial,Helvetica,sans-serif] text-black">
              <div className="flex items-center justify-between gap-3 pb-3 border-b-[3px] border-black">
                {/* Left: Logo Kabupaten */}
                <div className="w-16 h-16 sm:w-[72px] sm:h-[72px] shrink-0 flex items-center justify-center">
                  {formData.logoKabupatenUrl ? (
                    <img
                      src={formData.logoKabupatenUrl}
                      alt="Logo Kabupaten"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="w-full h-full rounded-lg border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-[9px] text-slate-400 text-center px-1">
                      Logo Kabupaten
                    </div>
                  )}
                </div>

                {/* Center: Mandatory Text (Arial, seimbang, hitam pekat, jarak lega) */}
                <div className="flex-1 text-center px-2 space-y-1">
                  <p className="text-sm sm:text-base font-bold uppercase text-black leading-snug">
                    DINAS PENDIDIKAN DAN KEBUDAYAAN
                  </p>
                  <p className="text-sm sm:text-base font-bold uppercase text-black leading-snug">
                    KABUPATEN SUKAMARA
                  </p>
                  <p className="text-base sm:text-lg font-bold uppercase text-black leading-snug">
                    {formData.schoolName || 'SMP NEGERI 1 SUKAMARA'}
                  </p>
                  {(formData.address || formData.phone) && (
                    <p className="text-[11px] text-black font-normal pt-1 leading-relaxed">
                      {[formData.address, formData.phone ? `Telp: ${formData.phone}` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {(formData.npsn || formData.accreditation || formData.email) && (
                    <p className="text-[10.5px] text-black font-normal leading-relaxed">
                      {[
                        formData.npsn ? `NPSN: ${formData.npsn}` : '',
                        formData.accreditation ? `Akreditasi: ${formData.accreditation}` : '',
                        formData.email ? `Email: ${formData.email}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>

                {/* Right: Logo SMP */}
                <div className="w-16 h-16 sm:w-[72px] sm:h-[72px] shrink-0 flex items-center justify-center">
                  {formData.logoPdfSchoolUrl || formData.logoSchoolUrl ? (
                    <img
                      src={formData.logoPdfSchoolUrl || formData.logoSchoolUrl}
                      alt="Logo SMP"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="w-full h-full rounded-lg border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-[9px] text-slate-400 text-center px-1">
                      Logo SMP
                    </div>
                  )}
                </div>
              </div>
              <div className="border-b border-black mt-0.5" />
            </div>
          </div>

          {/* 2 Upload Slots: Left Kabupaten & Right SMP */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Slot Kiri: Logo Kabupaten */}
            <div className="p-4 border border-indigo-200 bg-indigo-50/30 rounded-xl flex flex-col justify-between gap-3 text-center">
              <div className="space-y-1">
                <span className="inline-block px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold uppercase tracking-wide">
                  Posisi Sebelah Kiri PDF
                </span>
                <span className="text-xs font-bold text-slate-900 block">
                  Logo Kabupaten Sukamara
                </span>
                <span className="text-[11px] text-slate-500 block">
                  Format PNG transparan atau JPG (otomatis dikonversi agar tampil tajam di PDF)
                </span>
              </div>

              {formData.logoKabupatenUrl ? (
                <img
                  src={formData.logoKabupatenUrl}
                  alt="Logo Kabupaten Sukamara"
                  referrerPolicy="no-referrer"
                  className="w-24 h-24 object-contain mx-auto rounded-xl border border-slate-200 bg-white p-2 shadow-2xs"
                />
              ) : (
                <div className="w-24 h-24 bg-white rounded-xl flex flex-col items-center justify-center mx-auto text-slate-400 border border-dashed border-slate-300 gap-1">
                  <ImageIcon className="w-7 h-7" />
                  <span className="text-[10px]">Belum diunggah</span>
                </div>
              )}

              <div className="flex items-center justify-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-700 hover:bg-indigo-800 rounded-lg text-xs font-semibold cursor-pointer text-white shadow-2xs transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Unggah Logo Kabupaten</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleLogoUpload(e, 'logoKabupatenUrl')}
                    disabled={isProcessingImage}
                    className="hidden"
                  />
                </label>
                {formData.logoKabupatenUrl && (
                  <button
                    type="button"
                    onClick={() => handleRemoveLogo('logoKabupatenUrl')}
                    className="p-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer border border-rose-200"
                    title="Hapus Logo Kabupaten"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Slot Kanan: Logo SMP */}
            <div className="p-4 border border-emerald-200 bg-emerald-50/30 rounded-xl flex flex-col justify-between gap-3 text-center">
              <div className="space-y-1">
                <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase tracking-wide">
                  Posisi Sebelah Kanan PDF
                </span>
                <span className="text-xs font-bold text-slate-900 block">
                  Logo SMP / Sekolah (Cetak Dokumen)
                </span>
                <span className="text-[11px] text-slate-500 block">
                  Logo khusus untuk kop surat sebelah kanan PDF (jika kosong otomatis memakai Logo Resmi Sekolah)
                </span>
              </div>

              {formData.logoPdfSchoolUrl || formData.logoSchoolUrl ? (
                <div className="relative mx-auto">
                  <img
                    src={formData.logoPdfSchoolUrl || formData.logoSchoolUrl}
                    alt="Logo SMP Cetak PDF"
                    referrerPolicy="no-referrer"
                    className="w-24 h-24 object-contain mx-auto rounded-xl border border-slate-200 bg-white p-2 shadow-2xs"
                  />
                  {!formData.logoPdfSchoolUrl && formData.logoSchoolUrl && (
                    <span className="text-[10px] text-slate-500 block mt-1">
                      Menggunakan Logo Resmi Sekolah
                    </span>
                  )}
                </div>
              ) : (
                <div className="w-24 h-24 bg-white rounded-xl flex flex-col items-center justify-center mx-auto text-slate-400 border border-dashed border-slate-300 gap-1">
                  <ImageIcon className="w-7 h-7" />
                  <span className="text-[10px]">Belum diunggah</span>
                </div>
              )}

              <div className="flex items-center justify-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 rounded-lg text-xs font-semibold cursor-pointer text-white shadow-2xs transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Unggah Logo SMP</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleLogoUpload(e, 'logoPdfSchoolUrl')}
                    disabled={isProcessingImage}
                    className="hidden"
                  />
                </label>
                {formData.logoPdfSchoolUrl && (
                  <button
                    type="button"
                    onClick={() => handleRemoveLogo('logoPdfSchoolUrl')}
                    className="p-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer border border-rose-200"
                    title="Hapus Logo SMP Khusus PDF"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Logo Settings: Logo Sekolah, Logo Halaman Login, dan Logo Khusus Di Dalam Aplikasi (Setelah Login) */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Pengaturan Logo Sekolah, Halaman Login &amp; Di Dalam Aplikasi
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Unggah logo khusus untuk tampilan setelah login agar menggantikan ikon teks &quot;SMP&quot; di Sidebar, Header, dan Portal.
              </p>
            </div>
            {isProcessingImage && (
              <span className="text-[11px] font-semibold text-blue-700">Memproses gambar...</span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* 1. Logo Resmi Sekolah */}
            <div className="p-4 border border-slate-200 rounded-xl text-center flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <span className="text-xs font-bold text-slate-800 block">
                  Logo Resmi Sekolah
                </span>
                <span className="text-[11px] text-slate-500 block">
                  Digunakan pada Kop Surat, Laporan Cetak &amp; Watermark Login
                </span>
              </div>
              {formData.logoSchoolUrl ? (
                <img
                  src={formData.logoSchoolUrl}
                  alt="Logo Resmi Sekolah"
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 object-contain mx-auto rounded-lg border border-slate-200 bg-slate-50 p-1.5"
                />
              ) : (
                <div className="w-20 h-20 bg-slate-100 rounded-xl flex items-center justify-center mx-auto text-slate-400 border border-dashed border-slate-300">
                  <ImageIcon className="w-8 h-8" />
                </div>
              )}
              <div className="flex items-center justify-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-semibold cursor-pointer text-slate-700 transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Unggah</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleLogoUpload(e, 'logoSchoolUrl')}
                    className="hidden"
                  />
                </label>
                {formData.logoSchoolUrl && (
                  <button
                    type="button"
                    onClick={() => handleRemoveLogo('logoSchoolUrl')}
                    className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                    title="Hapus Logo Resmi Sekolah"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* 2. Logo Halaman Login */}
            <div className="p-4 border border-slate-200 rounded-xl text-center flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <span className="text-xs font-bold text-slate-800 block">
                  Logo Halaman Login
                </span>
                <span className="text-[11px] text-slate-500 block">
                  Ditampilkan di kartu masuk portal sebelum login
                </span>
              </div>
              {formData.logoAppUrl ? (
                <img
                  src={formData.logoAppUrl}
                  alt="Logo Halaman Login"
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 object-contain mx-auto rounded-lg border border-slate-200 bg-slate-50 p-1.5"
                />
              ) : (
                <div className="w-20 h-20 bg-blue-900 text-white font-bold text-lg rounded-xl flex items-center justify-center mx-auto shadow-xs">
                  SMP
                </div>
              )}
              <div className="flex items-center justify-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-semibold cursor-pointer text-slate-700 transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Unggah</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleLogoUpload(e, 'logoAppUrl')}
                    className="hidden"
                  />
                </label>
                {formData.logoAppUrl && (
                  <button
                    type="button"
                    onClick={() => handleRemoveLogo('logoAppUrl')}
                    className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                    title="Hapus Logo Halaman Login"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* 3. NEW: Logo Khusus Di Dalam Aplikasi (Setelah Login) */}
            <div className="p-4 border-2 border-blue-200 bg-blue-50/30 rounded-xl text-center flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <span className="text-xs font-bold text-blue-900 block">
                  Logo Di Dalam Aplikasi (Setelah Login)
                </span>
                <span className="text-[11px] text-slate-600 block">
                  Menggantikan logo teks &quot;SMP&quot; pada Sidebar, Header &amp; Portal
                </span>
              </div>

              {/* Dual Preview: Sidebar Dark + Header Light */}
              <div className="flex items-center justify-center gap-3">
                <div
                  className="p-2 rounded-xl bg-slate-900 border border-slate-700 flex flex-col items-center gap-1"
                  title="Pratinjau di Sidebar Gelap"
                >
                  {formData.logoDashboardUrl ? (
                    <img
                      src={formData.logoDashboardUrl}
                      alt="Logo Dalam Aplikasi"
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 object-contain rounded-lg bg-white/95 p-1"
                    />
                  ) : (
                    <div className="w-12 h-12 bg-blue-600 text-white font-bold text-xs rounded-lg flex items-center justify-center">
                      SMP
                    </div>
                  )}
                  <span className="text-[9px] text-slate-400">Sidebar</span>
                </div>

                <div
                  className="p-2 rounded-xl bg-white border border-slate-200 flex flex-col items-center gap-1"
                  title="Pratinjau di Header Terang"
                >
                  {formData.logoDashboardUrl ? (
                    <img
                      src={formData.logoDashboardUrl}
                      alt="Logo Dalam Aplikasi"
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 object-contain rounded-lg p-0.5"
                    />
                  ) : (
                    <div className="w-12 h-12 bg-blue-900 text-white font-bold text-xs rounded-lg flex items-center justify-center">
                      SMP
                    </div>
                  )}
                  <span className="text-[9px] text-slate-500">Header</span>
                </div>
              </div>

              <div className="flex items-center justify-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-700 hover:bg-blue-800 rounded-lg text-xs font-semibold cursor-pointer text-white shadow-2xs transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Unggah Logo Aplikasi</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleLogoUpload(e, 'logoDashboardUrl')}
                    className="hidden"
                  />
                </label>
                {formData.logoDashboardUrl && (
                  <button
                    type="button"
                    onClick={() => handleRemoveLogo('logoDashboardUrl')}
                    className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer border border-rose-200"
                    title="Hapus Logo Di Dalam Aplikasi"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Multi-Photo Login Background & Shadow Settings */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Monitor className="w-4 h-4 text-blue-700" />
                <span>Foto Background Halaman Login (Multi-Foto &amp; Efek Shadow)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Unggah beberapa foto sekolah/kegiatan (maksimal 6 foto) untuk latar belakang halaman masuk dengan shadow biru elegan dan jam-tanggal otomatis.
              </p>
            </div>
            <label className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-bold cursor-pointer shadow-xs shrink-0 transition-colors">
              <UploadCloud className="w-4 h-4" />
              <span>
                Unggah Foto Background ({(formData.loginBackgroundPhotos || []).length}/6)
              </span>
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={handleLoginBgPhotosUpload}
                disabled={isProcessingImage}
                className="hidden"
              />
            </label>
          </div>

          {/* Live Mini-Preview of Login Page Style */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-7">
              <p className="text-[11px] font-semibold text-slate-600 mb-2">
                Pratinjau Tampilan Halaman Login:
              </p>
              <div className="relative h-52 sm:h-56 rounded-xl overflow-hidden bg-[#061438] border border-slate-800 shadow-inner flex items-center justify-center p-4">
                {(formData.loginBackgroundPhotos || [])[0] && (
                  <img
                    src={(formData.loginBackgroundPhotos || [])[0]}
                    alt="Pratinjau Background Login"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                )}
                <div
                  className="absolute inset-0"
                  style={{
                    background: `linear-gradient(135deg, rgba(4,15,46,${(
                      (formData.loginBackgroundShadow ?? 74) / 100
                    ).toFixed(2)}) 0%, rgba(12,46,133,${(
                      ((formData.loginBackgroundShadow ?? 74) / 100) * 0.84
                    ).toFixed(2)}) 100%)`,
                  }}
                />
                {/* Mini Top-Right Clock Pill */}
                <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-[#091d4f]/80 border border-blue-400/30 text-[9px] text-white font-mono flex items-center gap-1.5">
                  <Clock className="w-2.5 h-2.5 text-blue-200" />
                  <span>07:30:00</span>
                  <span className="opacity-40">|</span>
                  <span className="font-sans">Senin, 08 Des 2026</span>
                </div>
                {/* Mini Split Login Card */}
                <div className="relative z-10 w-64 h-32 rounded-lg overflow-hidden shadow-2xl border border-white/15 grid grid-cols-12 bg-white">
                  <div className="col-span-5 bg-gradient-to-br from-[#070f26] to-[#16398c] p-2.5 flex flex-col justify-between text-white">
                    <div className="flex items-center gap-1.5">
                      {formData.logoAppUrl || formData.logoSchoolUrl || formData.logoDashboardUrl ? (
                        <img
                          src={
                            formData.logoAppUrl ||
                            formData.logoSchoolUrl ||
                            formData.logoDashboardUrl
                          }
                          alt=""
                          className="w-4 h-4 rounded bg-white p-0.5 object-contain"
                        />
                      ) : (
                        <div className="w-4 h-4 rounded bg-blue-600 text-[6px] font-bold flex items-center justify-center">
                          SMP
                        </div>
                      )}
                      <span className="text-[7px] font-bold truncate">
                        {formData.appName || 'SI MANTAP'}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[7px] font-extrabold uppercase leading-tight line-clamp-2">
                        {formData.schoolName || 'SMP NEGERI 1 SUKAMARA'}
                      </div>
                      <div className="w-12 h-1 rounded bg-blue-300/40" />
                      <div className="w-10 h-1 rounded bg-blue-300/30" />
                    </div>
                  </div>
                  <div className="col-span-7 p-3 flex flex-col justify-center gap-1.5">
                    <div className="text-[8px] font-bold text-slate-900">Masuk ke Portal</div>
                    <div className="h-4 rounded bg-blue-50 border border-blue-100" />
                    <div className="h-4 rounded bg-blue-50 border border-blue-100" />
                    <div className="h-4 rounded bg-blue-600 mt-0.5" />
                  </div>
                </div>
              </div>
            </div>

            {/* Shadow & Slideshow Controls */}
            <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1.5">
                    <span className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                      Ketebalan Shadow Background
                    </span>
                    <span className="font-mono font-bold text-blue-700">
                      {formData.loginBackgroundShadow ?? 74}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={45}
                    max={90}
                    step={1}
                    value={formData.loginBackgroundShadow ?? 74}
                    onChange={(e) =>
                      handleChange('loginBackgroundShadow', Number(e.target.value))
                    }
                    className="w-full accent-blue-700 cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400 mt-0.5">
                    <span>Foto Lebih Terang (45%)</span>
                    <span>Shadow Lebih Pekat (90%)</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Durasi Pergantian Foto Otomatis (Slideshow)
                  </label>
                  <select
                    value={formData.loginSlideshowSeconds ?? 6}
                    onChange={(e) =>
                      handleChange('loginSlideshowSeconds', Number(e.target.value))
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 font-semibold focus:outline-none focus:ring-1 focus:ring-blue-600"
                  >
                    <option value={4}>Setiap 4 Detik</option>
                    <option value={6}>Setiap 6 Detik (Disarankan)</option>
                    <option value={8}>Setiap 8 Detik</option>
                    <option value={12}>Setiap 12 Detik</option>
                  </select>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSaveVisualsNow}
                className="w-full py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Terapkan Shadow &amp; Tampilan Login</span>
              </button>
            </div>
          </div>

          {/* Uploaded Photos Grid */}
          {(formData.loginBackgroundPhotos || []).length === 0 ? (
            <div className="p-6 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center space-y-1.5">
              <ImageIcon className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-slate-700">
                Belum Ada Foto Background yang Diunggah
              </p>
              <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                Klik tombol &quot;Unggah Foto Background&quot; di atas untuk memilih 1 hingga 6 foto gedung sekolah atau kegiatan siswa. Foto otomatis disesuaikan dengan shadow biru modern.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {(formData.loginBackgroundPhotos || []).map((photo, idx, arr) => (
                <div
                  key={`${idx}-${photo.slice(0, 24)}`}
                  className="group relative rounded-xl overflow-hidden border border-slate-200 bg-slate-900 shadow-2xs"
                >
                  <div className="relative aspect-[16/10] w-full overflow-hidden">
                    <img
                      src={photo}
                      alt={`Foto Background ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background: `linear-gradient(135deg, rgba(4,15,46,${(
                          (formData.loginBackgroundShadow ?? 74) / 140
                        ).toFixed(2)}) 0%, rgba(12,46,133,${(
                          (formData.loginBackgroundShadow ?? 74) / 180
                        ).toFixed(2)}) 100%)`,
                      }}
                    />
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-slate-950/75 text-white text-[10px] font-mono font-bold">
                      Foto #{idx + 1}
                    </span>
                  </div>
                  <div className="px-2.5 py-2 bg-white flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveBgPhoto(idx, -1)}
                        className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                        title="Geser ke kiri"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === arr.length - 1}
                        onClick={() => handleMoveBgPhoto(idx, 1)}
                        className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                        title="Geser ke kanan"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveBgPhoto(idx)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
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

