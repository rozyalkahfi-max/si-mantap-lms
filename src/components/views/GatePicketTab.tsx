import React, { useState, useMemo, useRef } from 'react';
import {
  DoorOpen,
  CalendarDays,
  Clock,
  Users,
  Upload,
  Download,
  FileSpreadsheet,
  Plus,
  Trash2,
  Edit2,
  Search,
  Sparkles,
  Copy,
  CheckCircle2,
  AlertTriangle,
  X,
  UserCheck,
  RotateCcw,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { GatePicketScheduleItem } from '../../types';
import {
  getTeacherGatePicketSchedules,
  getIndonesianDayName,
  getSchoolDaysInMonth,
  buildGatePicketGroups,
  GatePicketGroupingMode,
  generateMonthlyGatePicketRotation,
  normalizePersonName,
} from '../../utils/teacherScheduleHelper';
import {
  parseExcelFile,
  generateGatePicketTemplate,
  exportGatePicketScheduleMaster,
  validateGatePicketImport,
  MAX_GATE_PICKET_PER_MONTH,
  GatePicketImportValidatedRow,
  ValidationSummary,
} from '../../utils/excel';

interface GatePicketTabProps {
  isAdmin: boolean;
  isKepsek: boolean;
  isTeacherRole: boolean;
  showToast: (type: 'success' | 'error', text: string) => void;
  onDownloadUnifiedTemplate?: () => void;
  onTriggerUnifiedUpload?: () => void;
  onDownloadUnifiedMaster?: () => void;
}

const MONTH_NAMES_ID = [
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

const getTodayISO = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
};

const getCurrentMonthKey = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const formatMonthKeyID = (monthKey: string): string => {
  const [yStr, mStr] = (monthKey || '').split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m || m < 1 || m > 12) return monthKey;
  return `${MONTH_NAMES_ID[m - 1]} ${y}`;
};

const formatDateLongID = (dateISO: string): string => {
  const [yStr, mStr, dStr] = (dateISO || '').split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!y || !m || !d) return dateISO;
  return `${d} ${MONTH_NAMES_ID[m - 1]} ${y}`;
};

const getNextMonthKey = (monthKey: string): string => {
  const [yStr, mStr] = monthKey.split('-');
  const dt = new Date(Number(yStr), Number(mStr), 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
};

export const GatePicketTab: React.FC<GatePicketTabProps> = ({
  isAdmin,
  isKepsek,
  isTeacherRole,
  showToast,
  onDownloadUnifiedTemplate,
  onTriggerUnifiedUpload,
  onDownloadUnifiedMaster,
}) => {
  const {
    gatePicketSchedules,
    teachers,
    settings,
    addGatePicketSchedule,
    updateGatePicketSchedule,
    deleteGatePicketSchedule,
    deleteGatePicketSchedulesByMonth,
    deleteAllGatePicketSchedules,
    importGatePicketSchedulesBatch,
  } = useSchool();
  const { currentUser } = useAuth();

  const todayISO = getTodayISO();
  const currentMonthKey = getCurrentMonthKey();

  const [teacherScope, setTeacherScope] = useState<'mine' | 'all'>('mine');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Standalone Excel Upload Preview State (fallback if unified upload callback not passed)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] =
    useState<ValidationSummary<GatePicketImportValidatedRow> | null>(null);
  const [importMode, setImportMode] = useState<'replace_months' | 'replace' | 'append'>(
    'replace_months'
  );

  // Auto-Generate Monthly Rotation Modal (2 & 3 Petugas/Hari · 1–4x Sebulan)
  const [isGenerateModalOpen, setIsGenerateModalOpen] = useState(false);
  const [genStartMonth, setGenStartMonth] = useState<string>(currentMonthKey);
  const [genMonthCount, setGenMonthCount] = useState<number>(6);
  const [genTimeRange, setGenTimeRange] = useState<string>('06.30-07.15');
  const [genIncludeSaturday, setGenIncludeSaturday] = useState<boolean>(false);
  const [genFillAllSchoolDays, setGenFillAllSchoolDays] = useState<boolean>(true);
  const [genGroupingMode, setGenGroupingMode] = useState<GatePicketGroupingMode>('auto_fit');

  // Add / Edit Manual Entry Modal (Petugas 1, Petugas 2, dan opsional Petugas 3)
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<GatePicketScheduleItem | null>(null);
  const [formState, setFormState] = useState<{
    date: string;
    timeRange: string;
    teacher1Selection: string;
    teacher1Custom: string;
    teacher2Selection: string;
    teacher2Custom: string;
    teacher3Selection: string; // '__none__' | teacherId | '__custom__'
    teacher3Custom: string;
    notes: string;
  }>({
    date: todayISO,
    timeRange: '06.30-07.15',
    teacher1Selection: '',
    teacher1Custom: '',
    teacher2Selection: '',
    teacher2Custom: '',
    teacher3Selection: '__none__',
    teacher3Custom: '',
    notes: 'Penjagaan Piket Gerbang Sekolah (Pagi)',
  });

  // Inline Delete Confirmations
  const [confirmClearMode, setConfirmClearMode] = useState<'none' | 'month' | 'all'>('none');

  const activeTeachers = useMemo(
    () =>
      [...teachers]
        .filter((t) => t.status === 'Aktif' && t.name)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [teachers]
  );

  // Personal Gate Picket dates for the logged-in teacher (matches Petugas 1, 2, OR 3)
  const myGateSchedules = useMemo(
    () => getTeacherGatePicketSchedules(gatePicketSchedules, currentUser, teachers),
    [gatePicketSchedules, currentUser, teachers]
  );

  const myGateIdSet = useMemo(() => new Set(myGateSchedules.map((g) => g.id)), [myGateSchedules]);

  const myNextGateDuty = useMemo(
    () => myGateSchedules.find((g) => g.date >= todayISO) || myGateSchedules[0] || null,
    [myGateSchedules, todayISO]
  );

  // Available months in master data
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    gatePicketSchedules.forEach((g) => {
      const mk = g.monthKey || (g.date ? g.date.slice(0, 7) : '');
      if (mk) set.add(mk);
    });
    return Array.from(set).sort();
  }, [gatePicketSchedules]);

  // Displayed list filtered by role scope, month, and search
  const filteredRows = useMemo(() => {
    const base =
      isTeacherRole && teacherScope === 'mine' ? myGateSchedules : gatePicketSchedules;

    return [...base]
      .filter((item) => {
        const mk = item.monthKey || item.date.slice(0, 7);
        if (monthFilter !== 'ALL' && mk !== monthFilter) return false;
        if (searchTerm.trim()) {
          const q = searchTerm.toLowerCase();
          return (
            item.teacher1Name.toLowerCase().includes(q) ||
            item.teacher2Name.toLowerCase().includes(q) ||
            (item.teacher3Name || '').toLowerCase().includes(q) ||
            item.date.toLowerCase().includes(q) ||
            item.day.toLowerCase().includes(q) ||
            (item.notes || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [isTeacherRole, teacherScope, myGateSchedules, gatePicketSchedules, monthFilter, searchTerm]);

  // Today's gate picket duty team (2 or 3 officers)
  const todayGateDuty = useMemo(
    () => gatePicketSchedules.find((g) => g.date === todayISO) || null,
    [gatePicketSchedules, todayISO]
  );

  const startMonthDaysCount = useMemo(
    () => getSchoolDaysInMonth(genStartMonth, genIncludeSaturday).length || 20,
    [genStartMonth, genIncludeSaturday]
  );

  // Preview groups (2 and/or 3 officers/day) for Auto-Generate modal
  const autoGeneratedGroupsPreview = useMemo(
    () => buildGatePicketGroups(activeTeachers, genGroupingMode, startMonthDaysCount),
    [activeTeachers, genGroupingMode, startMonthDaysCount]
  );

  const countTwoGroups = autoGeneratedGroupsPreview.filter((g) => !g.teacher3).length;
  const countThreeGroups = autoGeneratedGroupsPreview.filter((g) => Boolean(g.teacher3)).length;

  // Standalone Excel Upload Handler
  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rawRows = await parseExcelFile(file);
      if (!rawRows || rawRows.length === 0) {
        showToast('error', 'Berkas Excel kosong atau tidak memiliki baris data.');
        return;
      }
      const summary = validateGatePicketImport(rawRows, teachers);
      setImportPreview(summary);
      setImportMode('replace_months');
    } catch (err: any) {
      showToast('error', err?.message || 'Gagal membaca berkas Excel Piket Gerbang.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmImport = () => {
    if (!importPreview) return;
    const validItems = importPreview.items
      .filter((it) => it.isValid)
      .map((it) => ({
        date: it.data.date,
        day: it.data.day,
        monthKey: it.data.monthKey,
        slotOrder: it.data.slotOrder,
        timeRange: it.data.timeRange,
        teacher1Id: it.data.teacher1Id,
        teacher1Code: it.data.teacher1Code,
        teacher1Username: it.data.teacher1Username,
        teacher1Name: it.data.teacher1Name,
        teacher2Id: it.data.teacher2Id,
        teacher2Code: it.data.teacher2Code,
        teacher2Username: it.data.teacher2Username,
        teacher2Name: it.data.teacher2Name,
        teacher3Id: it.data.teacher3Id,
        teacher3Code: it.data.teacher3Code,
        teacher3Username: it.data.teacher3Username,
        teacher3Name: it.data.teacher3Name,
        notes: it.data.notes,
        academicYear: settings.activeAcademicYear,
        semester: settings.activeSemester,
      }));

    if (validItems.length === 0) {
      showToast('error', 'Tidak ada baris valid untuk diimpor.');
      return;
    }

    const res = importGatePicketSchedulesBatch(validItems, importMode);
    setImportPreview(null);
    showToast(
      'success',
      `Berhasil mengimpor ${res.added} jadwal Piket Gerbang (2–3 petugas/hari) dan tersinkron ke semua akun guru.`
    );
  };

  const handleConfirmGenerateRotation = () => {
    if (autoGeneratedGroupsPreview.length === 0) {
      showToast(
        'error',
        'Minimal dibutuhkan 2 guru aktif di Data Master Guru untuk membentuk kelompok piket gerbang.'
      );
      return;
    }

    const generated = generateMonthlyGatePicketRotation({
      pairs: autoGeneratedGroupsPreview.map((g) => ({
        teacher1: g.teacher1,
        teacher2: g.teacher2,
        teacher3: g.teacher3,
        notes: g.notes,
      })),
      startMonthKey: genStartMonth,
      monthCount: genMonthCount,
      timeRange: genTimeRange.trim() || '06.30-07.15',
      includeSaturday: genIncludeSaturday,
      fillAllSchoolDays: genFillAllSchoolDays,
      maxPerMonth: MAX_GATE_PICKET_PER_MONTH,
      academicYear: settings.activeAcademicYear,
      semester: settings.activeSemester,
    });

    if (generated.length === 0) {
      showToast('error', 'Gagal membentuk rotasi bulanan. Periksa pilihan bulan awal.');
      return;
    }

    importGatePicketSchedulesBatch(generated, 'replace_months');
    setIsGenerateModalOpen(false);
    setMonthFilter(genStartMonth);
    showToast(
      'success',
      `Rotasi Piket Gerbang berhasil dibuat untuk ${genMonthCount} bulan (${generated.length} hari tugas · 2 & 3 petugas · aturan 1–${MAX_GATE_PICKET_PER_MONTH}x per bulan).`
    );
  };

  const handleCopyMonthToNext = () => {
    if (monthFilter === 'ALL') {
      showToast(
        'error',
        'Pilih salah satu bulan terlebih dahulu untuk disalin rotasinya ke bulan berikutnya.'
      );
      return;
    }
    const sourceRows = gatePicketSchedules
      .filter((g) => (g.monthKey || g.date.slice(0, 7)) === monthFilter)
      .sort((a, b) => a.date.localeCompare(b.date));

    if (sourceRows.length === 0) {
      showToast('error', 'Tidak ada jadwal pada bulan yang dipilih untuk disalin.');
      return;
    }

    const nextMk = getNextMonthKey(monthFilter);
    const groups = sourceRows.map((row) => ({
      teacher1: {
        id: row.teacher1Id,
        code: row.teacher1Code,
        username: row.teacher1Username,
        name: row.teacher1Name,
      },
      teacher2: {
        id: row.teacher2Id,
        code: row.teacher2Code,
        username: row.teacher2Username,
        name: row.teacher2Name,
      },
      teacher3: row.teacher3Name
        ? {
            id: row.teacher3Id,
            code: row.teacher3Code,
            username: row.teacher3Username,
            name: row.teacher3Name,
          }
        : undefined,
      notes: row.notes || 'Penjagaan Piket Gerbang Sekolah (Pagi)',
    }));

    const generated = generateMonthlyGatePicketRotation({
      pairs: groups,
      startMonthKey: nextMk,
      monthCount: 1,
      timeRange: sourceRows[0]?.timeRange || '06.30-07.15',
      includeSaturday: sourceRows.some((r) => r.day === 'Sabtu'),
      fillAllSchoolDays: false,
      maxPerMonth: MAX_GATE_PICKET_PER_MONTH,
      academicYear: settings.activeAcademicYear,
      semester: settings.activeSemester,
    });

    importGatePicketSchedulesBatch(generated, 'replace_months');
    setMonthFilter(nextMk);
    showToast(
      'success',
      `Rotasi ${formatMonthKeyID(monthFilter)} berhasil disalin ke ${formatMonthKeyID(nextMk)} (${generated.length} hari tugas, aturan 1–${MAX_GATE_PICKET_PER_MONTH}x sebulan).`
    );
  };

  const openAddModal = () => {
    setEditingItem(null);
    setFormState({
      date: monthFilter !== 'ALL' ? `${monthFilter}-01` : todayISO,
      timeRange: '06.30-07.15',
      teacher1Selection: activeTeachers[0]?.id || '__custom__',
      teacher1Custom: '',
      teacher2Selection: activeTeachers[1]?.id || '__custom__',
      teacher2Custom: '',
      teacher3Selection: '__none__',
      teacher3Custom: '',
      notes: 'Penjagaan Piket Gerbang Sekolah (Pagi)',
    });
    setIsFormModalOpen(true);
  };

  const openEditModal = (item: GatePicketScheduleItem) => {
    setEditingItem(item);
    const t1 = activeTeachers.find(
      (t) =>
        t.id === item.teacher1Id ||
        normalizePersonName(t.name) === normalizePersonName(item.teacher1Name)
    );
    const t2 = activeTeachers.find(
      (t) =>
        t.id === item.teacher2Id ||
        normalizePersonName(t.name) === normalizePersonName(item.teacher2Name)
    );
    const t3 = item.teacher3Name
      ? activeTeachers.find(
          (t) =>
            t.id === item.teacher3Id ||
            normalizePersonName(t.name) === normalizePersonName(item.teacher3Name || '')
        )
      : undefined;

    setFormState({
      date: item.date,
      timeRange: item.timeRange || '06.30-07.15',
      teacher1Selection: t1 ? t1.id : '__custom__',
      teacher1Custom: t1 ? '' : item.teacher1Name,
      teacher2Selection: t2 ? t2.id : '__custom__',
      teacher2Custom: t2 ? '' : item.teacher2Name,
      teacher3Selection: !item.teacher3Name ? '__none__' : t3 ? t3.id : '__custom__',
      teacher3Custom: item.teacher3Name && !t3 ? item.teacher3Name : '',
      notes: item.notes || 'Penjagaan Piket Gerbang Sekolah (Pagi)',
    });
    setIsFormModalOpen(true);
  };

  const handleSaveManualForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.date) {
      showToast('error', 'Tanggal piket gerbang wajib diisi.');
      return;
    }

    const t1Obj =
      formState.teacher1Selection !== '__custom__'
        ? teachers.find((t) => t.id === formState.teacher1Selection)
        : undefined;
    const t2Obj =
      formState.teacher2Selection !== '__custom__'
        ? teachers.find((t) => t.id === formState.teacher2Selection)
        : undefined;
    const t3Obj =
      formState.teacher3Selection !== '__none__' && formState.teacher3Selection !== '__custom__'
        ? teachers.find((t) => t.id === formState.teacher3Selection)
        : undefined;

    const name1 = (t1Obj?.name || formState.teacher1Custom).trim();
    const name2 = (t2Obj?.name || formState.teacher2Custom).trim();
    const name3 =
      formState.teacher3Selection === '__none__'
        ? ''
        : (t3Obj?.name || formState.teacher3Custom).trim();

    if (!name1 || !name2) {
      showToast('error', 'Minimal Petugas 1 dan Petugas 2 wajib diisi (2 atau 3 petugas per hari).');
      return;
    }

    const norm1 = normalizePersonName(name1) || name1.toLowerCase();
    const norm2 = normalizePersonName(name2) || name2.toLowerCase();
    const norm3 = name3 ? normalizePersonName(name3) || name3.toLowerCase() : '';

    if (norm1 === norm2) {
      showToast('error', 'Petugas 1 dan Petugas 2 harus dua guru yang berbeda.');
      return;
    }
    if (norm3 && (norm3 === norm1 || norm3 === norm2)) {
      showToast('error', 'Petugas 3 tidak boleh sama dengan Petugas 1 atau Petugas 2.');
      return;
    }

    const monthKey = formState.date.slice(0, 7);
    const dayName = getIndonesianDayName(formState.date);

    // Enforce unique date & 1-4x/month rule across Petugas 1, 2, and optional 3
    const othersInMonth = gatePicketSchedules.filter(
      (g) => (g.monthKey || g.date.slice(0, 7)) === monthKey && g.id !== editingItem?.id
    );
    const dupDate = othersInMonth.find((g) => g.date === formState.date);
    if (dupDate) {
      showToast('error', `Tanggal ${formatDateLongID(formState.date)} sudah memiliki petugas piket gerbang.`);
      return;
    }

    const teacherMonthCount = new Map<string, number>();
    othersInMonth.forEach((g) => {
      const existingNorms = [
        normalizePersonName(g.teacher1Name) || g.teacher1Name.trim().toLowerCase(),
        normalizePersonName(g.teacher2Name) || g.teacher2Name.trim().toLowerCase(),
        g.teacher3Name
          ? normalizePersonName(g.teacher3Name) || g.teacher3Name.trim().toLowerCase()
          : '',
      ].filter(Boolean);
      existingNorms.forEach((en) => {
        teacherMonthCount.set(en, (teacherMonthCount.get(en) || 0) + 1);
      });
    });

    const candidateChecks: Array<{ norm: string; label: string }> = [
      { norm: norm1, label: name1 },
      { norm: norm2, label: name2 },
      ...(norm3 ? [{ norm: norm3, label: name3 }] : []),
    ];
    for (const cand of candidateChecks) {
      const existingCount = teacherMonthCount.get(cand.norm) || 0;
      if (existingCount >= MAX_GATE_PICKET_PER_MONTH) {
        showToast(
          'error',
          `Guru '${cand.label}' sudah terjadwal ${existingCount} kali di bulan ${formatMonthKeyID(monthKey)}. Batas maksimal ${MAX_GATE_PICKET_PER_MONTH} kali per bulan (aturan: 1–${MAX_GATE_PICKET_PER_MONTH}x sebulan).`
        );
        return;
      }
    }

    const payload: Omit<GatePicketScheduleItem, 'id'> = {
      date: formState.date,
      day: dayName,
      monthKey,
      slotOrder: editingItem?.slotOrder || othersInMonth.length + 1,
      timeRange: formState.timeRange.trim() || '06.30-07.15',
      teacher1Id: t1Obj?.id,
      teacher1Code: t1Obj?.teacherCode,
      teacher1Username: t1Obj?.username,
      teacher1Name: name1,
      teacher2Id: t2Obj?.id,
      teacher2Code: t2Obj?.teacherCode,
      teacher2Username: t2Obj?.username,
      teacher2Name: name2,
      teacher3Id: name3 ? t3Obj?.id : undefined,
      teacher3Code: name3 ? t3Obj?.teacherCode : undefined,
      teacher3Username: name3 ? t3Obj?.username : undefined,
      teacher3Name: name3 || undefined,
      notes:
        formState.notes.trim() ||
        `Penjagaan Piket Gerbang Sekolah (${name3 ? '3 Petugas' : '2 Petugas'})`,
      academicYear: settings.activeAcademicYear,
      semester: settings.activeSemester,
    };

    if (editingItem) {
      updateGatePicketSchedule(editingItem.id, payload);
      showToast('success', `Jadwal Piket Gerbang ${formatDateLongID(formState.date)} berhasil diperbarui.`);
    } else {
      addGatePicketSchedule(payload);
      showToast(
        'success',
        `Jadwal Piket Gerbang ${formatDateLongID(formState.date)} (${name3 ? '3 Petugas' : '2 Petugas'}) ditambahkan & tersinkron ke akun guru.`
      );
    }
    setIsFormModalOpen(false);
  };

  return (
    <div className="space-y-4">
      {/* Hidden Standalone Excel File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleExcelFileChange}
        className="hidden"
      />

      {/* Teacher Personal Gate Picket Highlight Banner */}
      {isTeacherRole && (
        <div
          className={`rounded-2xl p-4 sm:p-5 border shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4 ${
            myNextGateDuty?.date === todayISO
              ? 'bg-emerald-50 border-emerald-300'
              : myNextGateDuty
              ? 'bg-indigo-50/70 border-indigo-200'
              : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                myNextGateDuty?.date === todayISO
                  ? 'bg-emerald-600 text-white'
                  : 'bg-indigo-600 text-white'
              }`}
            >
              <DoorOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Jadwal Piket Gerbang Sekolah Saya (1–4x / Bulan)
                </h3>
                {myNextGateDuty?.date === todayISO && (
                  <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                    Bertugas Hari Ini
                  </span>
                )}
                {myNextGateDuty && (
                  <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                    Tim {myNextGateDuty.officerCount} Petugas
                  </span>
                )}
              </div>
              {myNextGateDuty ? (
                <div className="text-xs text-slate-700 mt-1 space-y-1">
                  <p>
                    Jadwal terdekat Anda:{' '}
                    <strong className="text-indigo-950 font-semibold">
                      {myNextGateDuty.day}, {formatDateLongID(myNextGateDuty.date)}
                    </strong>{' '}
                    · Pukul{' '}
                    <span className="font-mono font-bold">
                      {myNextGateDuty.timeRange || '06.30-07.15'} WIB
                    </span>
                  </p>
                  <p className="text-slate-600">
                    Rekan Piket Gerbang:{' '}
                    <strong className="text-slate-900">{myNextGateDuty.partnerName}</strong> · Total{' '}
                    <strong className="font-mono">{myGateSchedules.length}</strong> tanggal terjadwal.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500 mt-1">
                  Tanggal piket gerbang Anda belum tercantum di Master Piket Gerbang Admin. Data akan muncul otomatis begitu Admin mengunggah atau membuat rotasi bulanan.
                </p>
              )}
            </div>
          </div>

          <div className="inline-flex items-center bg-white border border-slate-200 rounded-lg p-1 shrink-0 self-start md:self-center">
            <button
              type="button"
              onClick={() => setTeacherScope('mine')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                teacherScope === 'mine'
                  ? 'bg-indigo-700 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tanggal Saya ({myGateSchedules.length})
            </button>
            <button
              type="button"
              onClick={() => setTeacherScope('all')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                teacherScope === 'all'
                  ? 'bg-indigo-700 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua Master ({gatePicketSchedules.length})
            </button>
          </div>
        </div>
      )}

      {/* Admin & Kepsek Summary Strip + Today's Gate Officers */}
      {(isAdmin || isKepsek) && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <DoorOpen className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Master Penjagaan Piket Gerbang Sekolah (2 atau 3 Petugas / Hari · 1–4x Sebulan)
              </h3>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed max-w-3xl">
              Setiap tanggal piket gerbang dapat diisi oleh <strong>2 orang atau 3 orang guru</strong> (kolom Petugas 3 bersifat opsional), dengan aturan setiap guru bertugas <strong>minimal 1 kali dan maksimal 4 kali dalam sebulan</strong>. Urutan kelompok bulan pertama dapat berulang di bulan berikutnya dan langsung tampil di akun setiap guru.
            </p>
          </div>

          <div className="px-3.5 py-2.5 rounded-xl bg-indigo-50/80 border border-indigo-200 text-xs shrink-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 block">
              Petugas Gerbang Hari Ini ({formatDateLongID(todayISO)})
            </span>
            {todayGateDuty ? (
              <p className="font-bold text-indigo-950 mt-0.5">
                {[
                  todayGateDuty.teacher1Name,
                  todayGateDuty.teacher2Name,
                  todayGateDuty.teacher3Name,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : (
              <p className="text-slate-500 italic mt-0.5">Belum terjadwal untuk tanggal hari ini</p>
            )}
          </div>
        </div>
      )}

      {/* Admin Action Toolbar */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2.5 shadow-2xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsGenerateModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Generate Rotasi (2 &amp; 3 Petugas · 1–4x/Bulan)</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onDownloadUnifiedTemplate
                  ? onDownloadUnifiedTemplate()
                  : generateGatePicketTemplate(teachers)
              }
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              title="Template Excel terpadu berisi Sheet 1: Jadwal Piket Guru & Sheet 2: Piket Gerbang (Petugas 1, 2, & 3 Opsional)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Template Terpadu</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onTriggerUnifiedUpload
                  ? onTriggerUnifiedUpload()
                  : fileInputRef.current?.click()
              }
              className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
              title="Upload Master Excel Terpadu (Piket Guru & Piket Gerbang sekaligus)"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Master Terpadu</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onDownloadUnifiedMaster
                  ? onDownloadUnifiedMaster()
                  : exportGatePicketScheduleMaster(
                      monthFilter === 'ALL' ? gatePicketSchedules : filteredRows,
                      monthFilter === 'ALL' ? 'Semua_Bulan' : monthFilter
                    )
              }
              disabled={gatePicketSchedules.length === 0 && !onDownloadUnifiedMaster}
              className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-lg text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
              title="Unduh Master Piket Terpadu (Sheet 1: Jadwal Piket Guru & Sheet 2: Piket Gerbang Sekolah)"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Master</span>
            </button>

            <button
              type="button"
              onClick={openAddModal}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Manual</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {monthFilter !== 'ALL' && filteredRows.length > 0 && (
              <button
                type="button"
                onClick={handleCopyMonthToNext}
                className="flex items-center gap-1.5 px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                title={`Salin urutan kelompok bulan ${formatMonthKeyID(monthFilter)} ke ${formatMonthKeyID(getNextMonthKey(monthFilter))}`}
              >
                <Copy className="w-3.5 h-3.5 text-amber-700" />
                <span>Salin ke {formatMonthKeyID(getNextMonthKey(monthFilter))}</span>
              </button>
            )}

            {gatePicketSchedules.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearMode(monthFilter !== 'ALL' ? 'month' : 'all')}
                className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{monthFilter !== 'ALL' ? 'Hapus Bulan Ini' : 'Kosongkan Semua'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Inline Clear Confirmation */}
      {isAdmin && confirmClearMode !== 'none' && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-rose-900">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              {confirmClearMode === 'month'
                ? `Hapus seluruh jadwal piket gerbang pada bulan ${formatMonthKeyID(monthFilter)}?`
                : `Hapus seluruh ${gatePicketSchedules.length} jadwal piket gerbang dari sistem?`}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmClearMode('none')}
              className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-700 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => {
                if (confirmClearMode === 'month' && monthFilter !== 'ALL') {
                  deleteGatePicketSchedulesByMonth(monthFilter);
                  showToast(
                    'success',
                    `Jadwal Piket Gerbang bulan ${formatMonthKeyID(monthFilter)} berhasil dihapus.`
                  );
                  setMonthFilter('ALL');
                } else {
                  deleteAllGatePicketSchedules();
                  showToast('success', 'Seluruh Master Piket Gerbang berhasil dikosongkan.');
                }
                setConfirmClearMode('none');
              }}
              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold cursor-pointer"
            >
              Ya, Hapus
            </button>
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600 flex items-center gap-1">
            <CalendarDays className="w-3.5 h-3.5 text-indigo-600" />
            <span>Filter Bulan:</span>
          </span>
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 font-semibold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ALL">Semua Bulan ({gatePicketSchedules.length})</option>
            {availableMonths.map((mk) => {
              const cnt = gatePicketSchedules.filter(
                (g) => (g.monthKey || g.date.slice(0, 7)) === mk
              ).length;
              return (
                <option key={mk} value={mk}>
                  {formatMonthKeyID(mk)} ({cnt} hari)
                </option>
              );
            })}
          </select>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari nama petugas atau tanggal..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      {/* Empty State */}
      {filteredRows.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center space-y-2">
          <DoorOpen className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-700">
            {gatePicketSchedules.length === 0
              ? 'Belum Ada Master Jadwal Piket Gerbang'
              : isTeacherRole && teacherScope === 'mine'
              ? 'Belum Ada Tanggal Piket Gerbang Untuk Akun Anda'
              : 'Tidak Ada Jadwal yang Cocok dengan Filter'}
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {isAdmin
              ? 'Gunakan tombol "Generate Rotasi (2 & 3 Petugas)" atau unggah Template Master Terpadu (Sheet 2: Piket Gerbang Sekolah dengan kolom Petugas 1, Petugas 2, dan Petugas 3 Opsional).'
              : 'Tanggal tugas piket gerbang Anda akan tampil otomatis di sini segera setelah Admin mengunggah atau membuat jadwal master.'}
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Vertical Cards (< md) */}
          <div className="block md:hidden space-y-2.5">
            {filteredRows.map((row) => {
              const isToday = row.date === todayISO;
              const isMine = myGateIdSet.has(row.id);
              const hasThird = Boolean(row.teacher3Name);
              return (
                <div
                  key={row.id}
                  className={`rounded-xl border p-3.5 space-y-2 text-xs shadow-2xs ${
                    isToday
                      ? 'bg-emerald-50/70 border-emerald-300'
                      : isMine
                      ? 'bg-indigo-50/60 border-indigo-200'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-900">
                        {row.day}, {formatDateLongID(row.date)}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          hasThird
                            ? 'bg-purple-100 text-purple-800'
                            : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {hasThird ? '3 Petugas' : '2 Petugas'}
                      </span>
                      {isToday && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                          Hari Ini
                        </span>
                      )}
                      {isMine && !isToday && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold">
                          Jadwal Saya
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-slate-600 flex items-center gap-1 shrink-0">
                      <Clock className="w-3 h-3 text-slate-400" />
                      {row.timeRange || '06.30-07.15'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-1.5 pt-1 border-t border-slate-200/70">
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px] shrink-0">
                        Petugas 1
                      </span>
                      <span className="font-semibold text-slate-900">{row.teacher1Name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold text-[10px] shrink-0">
                        Petugas 2
                      </span>
                      <span className="font-semibold text-slate-900">{row.teacher2Name}</span>
                    </div>
                    {hasThird && (
                      <div className="flex items-center gap-2">
                        <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 font-bold text-[10px] shrink-0">
                          Petugas 3
                        </span>
                        <span className="font-semibold text-slate-900">{row.teacher3Name}</span>
                      </div>
                    )}
                  </div>

                  {row.notes && <p className="text-[11px] text-slate-500">{row.notes}</p>}

                  {isAdmin && (
                    <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-slate-200/70">
                      <button
                        type="button"
                        onClick={() => openEditModal(row)}
                        className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] cursor-pointer flex items-center gap-1"
                      >
                        <Edit2 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          deleteGatePicketSchedule(row.id);
                          showToast('success', 'Jadwal piket gerbang dihapus.');
                        }}
                        className="px-2.5 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-[11px] cursor-pointer flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Clean Table (>= md) */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                  <th className="py-2.5 px-3 w-10">No</th>
                  <th className="py-2.5 px-3">Hari &amp; Tanggal</th>
                  <th className="py-2.5 px-3">Tim</th>
                  <th className="py-2.5 px-3">Waktu</th>
                  <th className="py-2.5 px-3">Petugas 1</th>
                  <th className="py-2.5 px-3">Petugas 2</th>
                  <th className="py-2.5 px-3">Petugas 3 (Opsional)</th>
                  <th className="py-2.5 px-3">Keterangan</th>
                  {isAdmin && <th className="py-2.5 px-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row, idx) => {
                  const isToday = row.date === todayISO;
                  const isMine = myGateIdSet.has(row.id);
                  const hasThird = Boolean(row.teacher3Name);
                  return (
                    <tr
                      key={row.id}
                      className={
                        isToday
                          ? 'bg-emerald-50/60 hover:bg-emerald-50'
                          : isMine
                          ? 'bg-indigo-50/40 hover:bg-indigo-50/70'
                          : 'hover:bg-slate-50'
                      }
                    >
                      <td className="py-2.5 px-3 font-mono text-slate-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-900">
                            {row.day}, {formatDateLongID(row.date)}
                          </span>
                          {isToday && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                              Hari Ini
                            </span>
                          )}
                          {isMine && !isToday && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold">
                              Jadwal Saya
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] font-mono text-slate-400">{row.date}</span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                            hasThird
                              ? 'bg-purple-100 text-purple-800 border border-purple-200'
                              : 'bg-blue-50 text-blue-800 border border-blue-200'
                          }`}
                        >
                          {hasThird ? '3 Orang' : '2 Orang'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {row.timeRange || '06.30-07.15'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-semibold text-slate-900 block">
                          {row.teacher1Name}
                        </span>
                        {row.teacher1Username && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700">
                            <UserCheck className="w-3 h-3" />
                            Tersinkron
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-semibold text-slate-900 block">
                          {row.teacher2Name}
                        </span>
                        {row.teacher2Username && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700">
                            <UserCheck className="w-3 h-3" />
                            Tersinkron
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {hasThird ? (
                          <>
                            <span className="font-semibold text-slate-900 block">
                              {row.teacher3Name}
                            </span>
                            {row.teacher3Username && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700">
                                <UserCheck className="w-3 h-3" />
                                Tersinkron
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-300 font-mono">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">
                        {row.notes || 'Penjagaan Piket Gerbang Sekolah'}
                      </td>
                      {isAdmin && (
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(row)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 cursor-pointer"
                              title="Edit"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                deleteGatePicketSchedule(row.id);
                                showToast('success', 'Jadwal piket gerbang berhasil dihapus.');
                              }}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                              title="Hapus"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Modal 1: Auto-Generate Monthly Rotation (2 & 3 Guru/Hari · 1–4x Sebulan) */}
      {isAdmin && isGenerateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-indigo-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Generator Rotasi Piket Gerbang (2 &amp; 3 Petugas / Hari)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Minimal 1x, maksimal 4x per bulan per guru · Pembagian otomatis 2 &amp; 3 petugas · Berulang di bulan berikutnya
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsGenerateModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Bulan Mulai</label>
                  <input
                    type="month"
                    value={genStartMonth}
                    onChange={(e) => setGenStartMonth(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Jumlah Bulan Rotasi
                  </label>
                  <select
                    value={genMonthCount}
                    onChange={(e) => setGenMonthCount(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value={1}>1 Bulan ({formatMonthKeyID(genStartMonth)})</option>
                    <option value={2}>2 Bulan (Ulang di bulan ke-2)</option>
                    <option value={3}>3 Bulan (1 Triwulan)</option>
                    <option value={6}>6 Bulan (1 Semester)</option>
                    <option value={12}>12 Bulan (1 Tahun Penuh)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jam Tugas Gerbang</label>
                  <input
                    type="text"
                    value={genTimeRange}
                    onChange={(e) => setGenTimeRange(e.target.value)}
                    placeholder="06.30-07.15"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Pola Komposisi Tim (2 &amp; 3 Petugas per Hari)
                </label>
                <select
                  value={genGroupingMode}
                  onChange={(e) => setGenGroupingMode(e.target.value as GatePicketGroupingMode)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="auto_fit">
                    Otomatis Pas 1 Bulan — Gabungan 2 &amp; 3 Petugas agar semua {activeTeachers.length} guru masuk ({startMonthDaysCount} hari kerja)
                  </option>
                  <option value="prefer_two">
                    Utamakan 2 Petugas / Hari (sisa ganjil otomatis jadi 3 petugas)
                  </option>
                  <option value="prefer_three">
                    Utamakan 3 Petugas / Hari (sisa otomatis jadi 2 petugas)
                  </option>
                </select>
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={genFillAllSchoolDays}
                    onChange={(e) => setGenFillAllSchoolDays(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>
                    Isi seluruh hari kerja dalam sebulan (mengulang kelompok secara merata, maksimal 4x/bulan per guru)
                  </span>
                </label>

                <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={genIncludeSaturday}
                    onChange={(e) => setGenIncludeSaturday(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Sertakan Hari Sabtu sebagai hari aktif piket gerbang (default: Senin–Jumat)</span>
                </label>
              </div>

              <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                  <span className="flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-indigo-600" />
                    Pratinjau Pembagian Tim ({activeTeachers.length} Guru Aktif)
                  </span>
                  <span className="font-mono text-[11px]">
                    {countTwoGroups} Hari (2 Orang) · {countThreeGroups} Hari (3 Orang)
                  </span>
                </div>
                <p className="text-[11px] text-indigo-800">
                  Kelompok #1 bertugas di hari kerja ke-1 pada {formatMonthKeyID(genStartMonth)}, lalu kembali bertugas di hari kerja ke-1 pada {formatMonthKeyID(getNextMonthKey(genStartMonth))}, dst.
                </p>
              </div>

              <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                {autoGeneratedGroupsPreview.length === 0 ? (
                  <p className="p-4 text-center text-slate-400">
                    Belum ada cukup data guru aktif di Master Guru.
                  </p>
                ) : (
                  autoGeneratedGroupsPreview.map((g) => (
                    <div
                      key={g.slot}
                      className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold text-indigo-700">
                          Hari #{g.slot}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            g.teacher3
                              ? 'bg-purple-100 text-purple-800'
                              : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {g.teacher3 ? '3 Orang' : '2 Orang'}
                        </span>
                      </div>
                      <span className="flex-1 text-slate-800 font-medium truncate text-right">
                        {[g.teacher1.name, g.teacher2.name, g.teacher3?.name]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsGenerateModalOpen(false)}
                className="px-4 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmGenerateRotation}
                disabled={autoGeneratedGroupsPreview.length === 0}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Terapkan &amp; Sinkronkan ke Guru</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Manual Add / Edit Entry (Petugas 1, Petugas 2, & Opsional Petugas 3) */}
      {isAdmin && isFormModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveManualForm}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {editingItem
                  ? 'Edit Jadwal Piket Gerbang'
                  : 'Tambah Jadwal Piket Gerbang (2 atau 3 Petugas)'}
              </h3>
              <button
                type="button"
                onClick={() => setIsFormModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tanggal Tugas *</label>
                  <input
                    type="date"
                    required
                    value={formState.date}
                    onChange={(e) => setFormState({ ...formState, date: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {formState.date && (
                    <span className="text-[10px] text-indigo-700 font-semibold mt-0.5 block">
                      Hari: {getIndonesianDayName(formState.date)}
                    </span>
                  )}
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jam Tugas</label>
                  <input
                    type="text"
                    value={formState.timeRange}
                    onChange={(e) => setFormState({ ...formState, timeRange: e.target.value })}
                    placeholder="06.30-07.15"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Petugas 1 (Master Guru) *
                </label>
                <select
                  value={formState.teacher1Selection}
                  onChange={(e) =>
                    setFormState({ ...formState, teacher1Selection: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {activeTeachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.teacherCode || t.username})
                    </option>
                  ))}
                  <option value="__custom__">-- Ketik Nama Manual --</option>
                </select>
                {formState.teacher1Selection === '__custom__' && (
                  <input
                    type="text"
                    value={formState.teacher1Custom}
                    onChange={(e) => setFormState({ ...formState, teacher1Custom: e.target.value })}
                    placeholder="Masukkan nama lengkap Petugas 1..."
                    className="w-full mt-2 px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Petugas 2 (Master Guru) *
                </label>
                <select
                  value={formState.teacher2Selection}
                  onChange={(e) =>
                    setFormState({ ...formState, teacher2Selection: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {activeTeachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.teacherCode || t.username})
                    </option>
                  ))}
                  <option value="__custom__">-- Ketik Nama Manual --</option>
                </select>
                {formState.teacher2Selection === '__custom__' && (
                  <input
                    type="text"
                    value={formState.teacher2Custom}
                    onChange={(e) => setFormState({ ...formState, teacher2Custom: e.target.value })}
                    placeholder="Masukkan nama lengkap Petugas 2..."
                    className="w-full mt-2 px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Petugas 3 <span className="text-slate-400 font-normal">(Opsional — pilih jika hari ini 3 petugas)</span>
                </label>
                <select
                  value={formState.teacher3Selection}
                  onChange={(e) =>
                    setFormState({ ...formState, teacher3Selection: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
                >
                  <option value="__none__">-- Tidak Ada (2 Petugas Saja) --</option>
                  {activeTeachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.teacherCode || t.username})
                    </option>
                  ))}
                  <option value="__custom__">-- Ketik Nama Manual --</option>
                </select>
                {formState.teacher3Selection === '__custom__' && (
                  <input
                    type="text"
                    value={formState.teacher3Custom}
                    onChange={(e) => setFormState({ ...formState, teacher3Custom: e.target.value })}
                    placeholder="Masukkan nama lengkap Petugas 3..."
                    className="w-full mt-2 px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Keterangan / Pos</label>
                <input
                  type="text"
                  value={formState.notes}
                  onChange={(e) => setFormState({ ...formState, notes: e.target.value })}
                  placeholder="Misal: Penjagaan Piket Gerbang Utama"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <p className="text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2">
                Aturan frekuensi: setiap guru dapat dijadwalkan <strong>minimal 1 kali dan maksimal {MAX_GATE_PICKET_PER_MONTH} kali dalam 1 bulan</strong>.
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsFormModalOpen(false)}
                className="px-4 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold cursor-pointer"
              >
                Simpan Jadwal Gerbang
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 3: Standalone Excel Import Preview (fallback) */}
      {isAdmin && importPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Pratinjau Import Master Piket Gerbang (2–3 Petugas)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Valid: <strong className="text-emerald-700">{importPreview.validRows}</strong> ·
                  Tidak Valid: <strong className="text-rose-700">{importPreview.invalidRows}</strong> ·
                  Total: {importPreview.totalRows} baris
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-100 bg-slate-50 flex flex-wrap items-center gap-3 text-xs">
              <span className="font-semibold text-slate-700">Mode Simpan:</span>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={importMode === 'replace_months'}
                  onChange={() => setImportMode('replace_months')}
                />
                <span>Timpa Bulan yang Ada di File (Disarankan)</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={importMode === 'append'}
                  onChange={() => setImportMode('append')}
                />
                <span>Tambahkan / Gabungkan</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={importMode === 'replace'}
                  onChange={() => setImportMode('replace')}
                />
                <span>Ganti Semua Master</span>
              </label>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                    <th className="py-2 px-2">Baris</th>
                    <th className="py-2 px-2">Tanggal</th>
                    <th className="py-2 px-2">Petugas 1</th>
                    <th className="py-2 px-2">Petugas 2</th>
                    <th className="py-2 px-2">Petugas 3</th>
                    <th className="py-2 px-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {importPreview.items.map((item) => (
                    <tr
                      key={item.rowNumber}
                      className={item.isValid ? 'bg-white' : 'bg-rose-50/70'}
                    >
                      <td className="py-2 px-2 font-mono text-slate-400">#{item.rowNumber}</td>
                      <td className="py-2 px-2 font-mono font-semibold">
                        {item.data.date || '-'} ({item.data.day})
                      </td>
                      <td className="py-2 px-2">
                        <span>{item.data.teacher1Name || '-'}</span>
                        {item.data.matchedMaster1 && (
                          <span className="ml-1 text-[10px] text-emerald-700 font-bold">✓</span>
                        )}
                      </td>
                      <td className="py-2 px-2">
                        <span>{item.data.teacher2Name || '-'}</span>
                        {item.data.matchedMaster2 && (
                          <span className="ml-1 text-[10px] text-emerald-700 font-bold">✓</span>
                        )}
                      </td>
                      <td className="py-2 px-2">
                        {item.data.teacher3Name ? (
                          <>
                            <span>{item.data.teacher3Name}</span>
                            {item.data.matchedMaster3 && (
                              <span className="ml-1 text-[10px] text-emerald-700 font-bold">✓</span>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="py-2 px-2">
                        {item.isValid ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Valid
                          </span>
                        ) : (
                          <span className="text-rose-700 font-medium">
                            {item.errors.join('; ')}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="px-4 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={importPreview.validRows === 0}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white rounded-lg text-xs font-bold cursor-pointer"
              >
                Import {importPreview.validRows} Baris Valid
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
