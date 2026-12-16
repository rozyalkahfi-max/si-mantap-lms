import React, { useState, useMemo, useRef } from 'react';
import {
  Shield,
  CalendarDays,
  Clock,
  Upload,
  Download,
  FileSpreadsheet,
  Plus,
  Trash2,
  Edit2,
  Search,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  FileText,
  X,
  UserCheck,
  RotateCcw,
  ClipboardList,
  Info,
  FileDown,
  DoorOpen,
} from 'lucide-react';
import { GatePicketTab } from './GatePicketTab';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import {
  PicketDay,
  PicketJournalCategory,
  PicketJournalEntry,
  PicketLeaveType,
  PicketScheduleItem,
  ViolationRecord,
} from '../../types';
import {
  resolveTeacherProfile,
  getTeacherPicketSchedules,
  getTeacherGatePicketSchedules,
  getTeacherPicketJournals,
  getIndonesianDayName,
  normalizePersonName,
} from '../../utils/teacherScheduleHelper';
import {
  parseUnifiedPicketExcelFile,
  generatePicketScheduleTemplate,
  exportPicketScheduleMaster,
  validatePicketScheduleImport,
  validateGatePicketImport,
  PicketImportValidatedRow,
  GatePicketImportValidatedRow,
  ValidationSummary,
} from '../../utils/excel';
import {
  getBellSlotsForDay,
  getBellSlotByLabel,
  formatJamKeDisplay,
  getSlotSortOrder,
  normalizePicketPeriodLabel,
  SCHOOL_DAYS,
} from '../../utils/schoolBellSchedule';
import {
  JournalPeriodMode,
  getCurrentMonthISO,
  getWeekBounds,
  matchesJournalPeriod,
  getPeriodDisplayLabel,
  getPeriodFileSuffix,
  exportPicketJournalsExcelFile,
  exportPicketJournalsPdf,
} from '../../utils/journalExportPdf';

const PICKET_DAYS: PicketDay[] = SCHOOL_DAYS;

const LEAVE_TYPES: PicketLeaveType[] = [
  'Sakit (Tidak Masuk / Surat)',
  'Izin (Tidak Masuk / Surat)',
  'Sakit (Pulang)',
  'Izin Pulang Cepat',
  'Izin Keluar Sementara',
  'Keperluan Keluarga',
  'Lainnya',
];

const getDefaultSyncedAttendance = (lt: PicketLeaveType): 'Sakit' | 'Izin' | 'none' => {
  if (lt === 'Izin Keluar Sementara') return 'none';
  if (lt.toLowerCase().includes('sakit')) return 'Sakit';
  return 'Izin';
};

const QUICK_PICKET_VIOLATIONS: Array<{
  label: string;
  type: string;
  category: ViolationRecord['category'];
  points: number;
  desc: string;
}> = [
  {
    label: 'Siswa Membolos (+15)',
    type: 'Membolos Jam Pelajaran',
    category: 'Sedang',
    points: 15,
    desc: 'Siswa dilaporkan membolos / tidak mengikuti jam pelajaran di kelas.',
  },
  {
    label: 'Keluar Tanpa Izin (+10)',
    type: 'Keluar Lingkungan Sekolah Tanpa Izin',
    category: 'Sedang',
    points: 10,
    desc: 'Siswa kedapatan keluar kelas / lingkungan sekolah tanpa izin guru piket.',
  },
  {
    label: 'Terlambat (+5)',
    type: 'Terlambat Masuk Sekolah',
    category: 'Ringan',
    points: 5,
    desc: 'Siswa datang terlambat melewati batas jam masuk sekolah.',
  },
];

const getCurrentTimeHHMM = (): string => {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
};

const getTodayISO = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const PicketView: React.FC = () => {
  const {
    teachers,
    students,
    classes,
    violationRules,
    picketSchedules,
    gatePicketSchedules,
    addPicketSchedule,
    updatePicketSchedule,
    deletePicketSchedule,
    deleteAllPicketSchedules,
    importPicketSchedulesBatch,
    importGatePicketSchedulesBatch,
    picketJournals,
    addPicketJournal,
    updatePicketJournal,
    deletePicketJournal,
    getStudentPoints,
    settings,
  } = useSchool();
  const { currentUser, activeRole } = useAuth();

  const isAdmin = activeRole === 'admin_operator';
  const isKepsek = activeRole === 'kepala_sekolah';
  const isWaliKelas = activeRole === 'wali_kelas';
  const isTeacherRole =
    activeRole === 'guru_mapel' || activeRole === 'wali_kelas' || activeRole === 'guru_bk';

  const todayISO = getTodayISO();
  const todayDay = getIndonesianDayName(todayISO);

  const teacherProfile = useMemo(
    () => resolveTeacherProfile(currentUser, teachers),
    [currentUser, teachers]
  );

  // Resolve Wali Kelas homeroom class safely
  const myWalasClassId = useMemo(() => {
    if (!isWaliKelas || !currentUser) return '';
    if (currentUser.classId) return currentUser.classId;
    const normName = normalizePersonName(teacherProfile.teacherName || currentUser.name || '');
    const matched = classes.find((c) => {
      const normClassWalas = normalizePersonName(c.homeroomTeacherName || '');
      if (normClassWalas.length >= 3 && normName.length >= 3) {
        return normClassWalas === normName;
      }
      return (
        c.homeroomTeacherId?.toLowerCase() === currentUser.username.toLowerCase() ||
        (teacherProfile.teacherCode &&
          c.homeroomTeacherId?.toLowerCase() === teacherProfile.teacherCode.toLowerCase())
      );
    });
    return matched?.classId || teacherProfile.teacher?.classId || '';
  }, [isWaliKelas, currentUser, classes, teacherProfile]);

  // Strict teacher picket shifts
  const myPicketSchedules = useMemo(
    () => getTeacherPicketSchedules(picketSchedules, currentUser, teachers),
    [picketSchedules, currentUser, teachers]
  );

  const hasMyPicket = myPicketSchedules.length > 0;

  // Strict teacher gate picket schedules (2 guru/hari, 1x sebulan)
  const myGatePicketSchedules = useMemo(
    () => getTeacherGatePicketSchedules(gatePicketSchedules, currentUser, teachers),
    [gatePicketSchedules, currentUser, teachers]
  );

  // Strict teacher own picket journals
  const myPicketJournals = useMemo(
    () => getTeacherPicketJournals(picketJournals, currentUser, teachers),
    [picketJournals, currentUser, teachers]
  );

  // Wali Kelas integrated class picket reports (all duty teachers' reports involving students of myWalasClassId)
  const myClassPicketReports = useMemo(() => {
    if (!myWalasClassId) return [];
    return picketJournals
      .filter((j) => (j.classId || '').toUpperCase() === myWalasClassId.toUpperCase())
      .sort((a, b) => `${b.date} ${b.incidentTime}`.localeCompare(`${a.date} ${a.incidentTime}`));
  }, [picketJournals, myWalasClassId]);

  const initialDefaultTab = (): 'jadwal' | 'gerbang' | 'jurnal' | 'walas_laporan' => {
    try {
      const requested = window.sessionStorage.getItem('SIMANTAP_PICKET_TAB');
      if (requested) {
        window.sessionStorage.removeItem('SIMANTAP_PICKET_TAB');
        if (
          requested === 'jurnal' ||
          requested === 'jadwal' ||
          requested === 'gerbang' ||
          requested === 'walas_laporan'
        ) {
          return requested;
        }
      }
    } catch {}
    return 'jadwal';
  };

  const [activeTab, setActiveTab] = useState<'jadwal' | 'gerbang' | 'jurnal' | 'walas_laporan'>(
    initialDefaultTab
  );
  const [teacherScheduleScope, setTeacherScheduleScope] = useState<'mine' | 'master'>('mine');
  const [dayFilter, setDayFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [journalCategoryFilter, setJournalCategoryFilter] = useState<string>('ALL');
  const [journalPeriodMode, setJournalPeriodMode] = useState<JournalPeriodMode>('semua');
  const [journalSelectedDay, setJournalSelectedDay] = useState<string>(todayISO);
  const [journalSelectedWeek, setJournalSelectedWeek] = useState<string>(todayISO);
  const [journalSelectedMonth, setJournalSelectedMonth] = useState<string>(getCurrentMonthISO());
  const [toastMsg, setToastMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Admin: Add/Edit Picket Schedule Modal
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<PicketScheduleItem | null>(null);
  const [showBellReference, setShowBellReference] = useState(false);
  const [scheduleForm, setScheduleForm] = useState<{
    teacherSelection: string;
    customTeacherName: string;
    day: PicketDay;
    period: string;
    timeRange: string;
  }>({
    teacherSelection: '',
    customTeacherName: '',
    day: 'Senin',
    period: '1',
    timeRange: '07.00-07.40',
  });

  // Admin: Unified Excel Upload Modal (Jadwal Piket Guru + Piket Gerbang Sekolah)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] = useState<{
    picket: ValidationSummary<PicketImportValidatedRow> | null;
    gate: ValidationSummary<GatePicketImportValidatedRow> | null;
    picketSheetName?: string;
    gateSheetName?: string;
  } | null>(null);
  const [importPreviewTab, setImportPreviewTab] = useState<'picket' | 'gate'>('picket');
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);

  // Teacher/Admin: Input Jurnal Piket Modal
  const [isJournalModalOpen, setIsJournalModalOpen] = useState(false);
  const [journalForm, setJournalForm] = useState<{
    date: string;
    incidentTime: string;
    picketPeriod: string;
    category: PicketJournalCategory;
    classId: string;
    studentId: string;
    leaveType: PicketLeaveType;
    leaveReason: string;
    escortInfo: string;
    syncedAttendanceStatus: 'Sakit' | 'Izin' | 'none';
    violationRuleId: string;
    violationType: string;
    violationCategory: ViolationRecord['category'];
    violationPoints: number;
    description: string;
    followUp: string;
  }>({
    date: todayISO,
    incidentTime: getCurrentTimeHHMM(),
    picketPeriod: '',
    category: 'izin_siswa',
    classId: '',
    studentId: '',
    leaveType: 'Sakit (Tidak Masuk / Surat)',
    leaveReason: '',
    escortInfo: '',
    syncedAttendanceStatus: 'Sakit',
    violationRuleId: '',
    violationType: '',
    violationCategory: 'Ringan',
    violationPoints: 5,
    description: '',
    followUp: '',
  });

  const showToast = (type: 'success' | 'error', text: string) => {
    setToastMsg({ type, text });
    setTimeout(() => setToastMsg(null), 4500);
  };

  // Determine default picket period for a given date based on logged-in teacher's shifts
  const getDefaultPicketPeriodForDate = (dateStr: string): string => {
    const dayName = getIndonesianDayName(dateStr);
    const shiftOnDay = myPicketSchedules.find((p) => p.day === dayName);
    if (shiftOnDay) return shiftOnDay.period;
    if (myPicketSchedules.length > 0) return myPicketSchedules[0].period;
    return '1';
  };

  const openJournalModal = (presetCategory: PicketJournalCategory = 'izin_siswa', presetPeriod?: string) => {
    const d = getTodayISO();
    setJournalForm({
      date: d,
      incidentTime: getCurrentTimeHHMM(),
      picketPeriod: presetPeriod || getDefaultPicketPeriodForDate(d),
      category: presetCategory,
      classId: classes[0]?.classId || '',
      studentId: '',
      leaveType: 'Sakit (Tidak Masuk / Surat)',
      leaveReason: '',
      escortInfo: '',
      syncedAttendanceStatus: 'Sakit',
      violationRuleId: '',
      violationType: '',
      violationCategory: 'Ringan',
      violationPoints: 5,
      description: '',
      followUp: '',
    });
    setIsJournalModalOpen(true);
  };

  // Students filtered by selected class inside Journal Modal
  const modalClassStudents = useMemo(() => {
    if (!journalForm.classId) return [];
    return students
      .filter((s) => s.classId.toUpperCase() === journalForm.classId.toUpperCase() && s.status === 'Aktif')
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [students, journalForm.classId]);

  const handleOpenAddSchedule = () => {
    setEditingSchedule(null);
    const firstSlot = getBellSlotsForDay('Senin')[0];
    setScheduleForm({
      teacherSelection: teachers[0]?.id || 'CUSTOM',
      customTeacherName: '',
      day: 'Senin',
      period: firstSlot.label,
      timeRange: firstSlot.pukul,
    });
    setIsScheduleModalOpen(true);
  };

  const handleOpenEditSchedule = (item: PicketScheduleItem) => {
    setEditingSchedule(item);
    const matched = teachers.find(
      (t) =>
        (item.teacherId && t.id === item.teacherId) ||
        normalizePersonName(t.name) === normalizePersonName(item.teacherName)
    );
    const normPeriod = normalizePicketPeriodLabel(item.period) || item.period;
    const bellSlot = getBellSlotByLabel(item.day, normPeriod);
    setScheduleForm({
      teacherSelection: matched ? matched.id : 'CUSTOM',
      customTeacherName: matched ? '' : item.teacherName,
      day: item.day,
      period: normPeriod,
      timeRange: item.timeRange || bellSlot?.pukul || '',
    });
    setIsScheduleModalOpen(true);
  };

  const handleSaveSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    const matchedTeacher = teachers.find((t) => t.id === scheduleForm.teacherSelection);
    const finalName = matchedTeacher ? matchedTeacher.name : scheduleForm.customTeacherName.trim();
    const cleanedPeriod = normalizePicketPeriodLabel(scheduleForm.period);
    const autoBell = getBellSlotByLabel(scheduleForm.day, cleanedPeriod);
    const finalTimeRange = scheduleForm.timeRange.trim() || autoBell?.pukul || '';

    if (!finalName || !cleanedPeriod) {
      showToast('error', 'Nama guru dan Jam Ke wajib diisi.');
      return;
    }

    const payload: Omit<PicketScheduleItem, 'id'> = {
      teacherId: matchedTeacher?.id,
      teacherCode: matchedTeacher?.teacherCode,
      teacherUsername: matchedTeacher?.username,
      teacherName: finalName,
      day: scheduleForm.day,
      period: cleanedPeriod,
      timeRange: finalTimeRange,
      academicYear: settings.activeAcademicYear,
      semester: settings.activeSemester,
    };

    if (editingSchedule) {
      updatePicketSchedule(editingSchedule.id, payload);
      showToast('success', `Jadwal piket ${finalName} berhasil diperbarui.`);
    } else {
      addPicketSchedule(payload);
      showToast(
        'success',
        `Jadwal piket ${finalName} (${scheduleForm.day}, ${formatJamKeDisplay(cleanedPeriod)}${
          finalTimeRange ? ` · ${finalTimeRange}` : ''
        }) ditambahkan.`
      );
    }
    setIsScheduleModalOpen(false);
  };

  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseUnifiedPicketExcelFile(file);
      if (parsed.picketRows.length === 0 && parsed.gateRows.length === 0) {
        showToast(
          'error',
          'File Excel kosong atau tidak memiliki sheet Jadwal Piket Guru maupun Piket Gerbang Sekolah.'
        );
        return;
      }

      const picketSummary =
        parsed.picketRows.length > 0
          ? validatePicketScheduleImport(parsed.picketRows, teachers)
          : null;
      const gateSummary =
        parsed.gateRows.length > 0
          ? validateGatePicketImport(parsed.gateRows, teachers)
          : null;

      setImportPreview({
        picket: picketSummary,
        gate: gateSummary,
        picketSheetName: parsed.detectedPicketSheet,
        gateSheetName: parsed.detectedGateSheet,
      });
      setImportPreviewTab(picketSummary ? 'picket' : 'gate');
    } catch (err: any) {
      showToast('error', `Gagal membaca file Excel: ${err?.message || 'Format tidak didukung'}`);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmImport = () => {
    if (!importPreview) return;

    const validPicketItems = (importPreview.picket?.items || [])
      .filter((item) => item.isValid)
      .map((item) => ({
        teacherId: item.data.teacherId,
        teacherCode: item.data.teacherCode,
        teacherUsername: item.data.teacherUsername,
        teacherName: item.data.teacherName,
        day: item.data.day,
        period: item.data.period,
        timeRange: item.data.timeRange,
        academicYear: settings.activeAcademicYear,
        semester: settings.activeSemester,
      }));

    const validGateItems = (importPreview.gate?.items || [])
      .filter((item) => item.isValid)
      .map((item) => ({
        date: item.data.date,
        day: item.data.day,
        monthKey: item.data.monthKey,
        slotOrder: item.data.slotOrder,
        timeRange: item.data.timeRange,
        teacher1Id: item.data.teacher1Id,
        teacher1Code: item.data.teacher1Code,
        teacher1Username: item.data.teacher1Username,
        teacher1Name: item.data.teacher1Name,
        teacher2Id: item.data.teacher2Id,
        teacher2Code: item.data.teacher2Code,
        teacher2Username: item.data.teacher2Username,
        teacher2Name: item.data.teacher2Name,
        teacher3Id: item.data.teacher3Id,
        teacher3Code: item.data.teacher3Code,
        teacher3Username: item.data.teacher3Username,
        teacher3Name: item.data.teacher3Name,
        notes: item.data.notes,
        academicYear: settings.activeAcademicYear,
        semester: settings.activeSemester,
      }));

    if (validPicketItems.length === 0 && validGateItems.length === 0) {
      showToast('error', 'Tidak ada baris valid untuk diimpor.');
      return;
    }

    const parts: string[] = [];
    if (validPicketItems.length > 0) {
      const res = importPicketSchedulesBatch(validPicketItems, importMode);
      parts.push(`${res.added} jadwal piket guru`);
    }
    if (validGateItems.length > 0) {
      const gateMode = importMode === 'replace' ? 'replace_months' : 'append';
      const resGate = importGatePicketSchedulesBatch(validGateItems, gateMode);
      parts.push(`${resGate.added} jadwal piket gerbang`);
    }

    setImportPreview(null);
    showToast(
      'success',
      `Berhasil mengimpor & menyinkronkan ${parts.join(' + ')} ke semua akun guru.`
    );
  };

  const handleRuleSelect = (ruleId: string) => {
    const rule = violationRules.find((r) => r.id === ruleId);
    if (rule) {
      setJournalForm((prev) => ({
        ...prev,
        violationRuleId: ruleId,
        violationType: rule.name,
        violationCategory: rule.category,
        violationPoints: rule.points,
      }));
    } else {
      setJournalForm((prev) => ({
        ...prev,
        violationRuleId: '',
      }));
    }
  };

  const handleSubmitJournal = (e: React.FormEvent) => {
    e.preventDefault();
    const dayName = getIndonesianDayName(journalForm.date);
    const selectedStudent = students.find((s) => s.id === journalForm.studentId);

    if (journalForm.category === 'izin_siswa') {
      if (!journalForm.classId || !selectedStudent) {
        showToast('error', 'Pilih Kelas dan Nama Siswa untuk laporan izin keluar/pulang.');
        return;
      }
      if (!journalForm.leaveReason.trim()) {
        showToast('error', 'Alasan izin keluar / pulang wajib diisi.');
        return;
      }
    } else if (journalForm.category === 'pelanggaran_siswa') {
      if (!journalForm.classId || !selectedStudent) {
        showToast('error', 'Pilih Kelas dan Nama Siswa yang melanggar.');
        return;
      }
      if (!journalForm.violationType.trim() || Number(journalForm.violationPoints) <= 0) {
        showToast('error', 'Jenis pelanggaran dan poin pelanggaran (> 0) wajib diisi.');
        return;
      }
      if (!journalForm.description.trim()) {
        showToast('error', 'Kronologi kejadian pelanggaran wajib diisi.');
        return;
      }
    } else {
      if (!journalForm.description.trim()) {
        showToast('error', 'Deskripsi kejadian di luar kelas wajib diisi.');
        return;
      }
    }

    const actorName = teacherProfile.teacherName || currentUser?.name || 'Guru Piket';
    const actorCode = teacherProfile.teacherCode || currentUser?.teacherCode || currentUser?.username || 'PIKET';
    const actorUsername = teacherProfile.teacher?.username || currentUser?.username || '';
    const periodLabel = journalForm.picketPeriod.trim() || getDefaultPicketPeriodForDate(journalForm.date);

    const isTemporaryOut =
      journalForm.category === 'izin_siswa' && journalForm.leaveType === 'Izin Keluar Sementara';
    const isNotAttendingLetter =
      journalForm.category === 'izin_siswa' &&
      (journalForm.leaveType === 'Sakit (Tidak Masuk / Surat)' ||
        journalForm.leaveType === 'Izin (Tidak Masuk / Surat)');

    const entryPayload: Omit<PicketJournalEntry, 'id' | 'createdAt'> = {
      date: journalForm.date,
      day: dayName,
      incidentTime: journalForm.incidentTime || getCurrentTimeHHMM(),
      picketPeriod: periodLabel,
      teacherId: teacherProfile.teacher?.id || currentUser?.id,
      teacherCode: actorCode,
      teacherUsername: actorUsername,
      teacherName: actorName,
      category: journalForm.category,
      studentId: selectedStudent?.id,
      studentName: selectedStudent?.name,
      classId: selectedStudent?.classId || (journalForm.classId || undefined),
      leaveType: journalForm.category === 'izin_siswa' ? journalForm.leaveType : undefined,
      leaveReason: journalForm.category === 'izin_siswa' ? journalForm.leaveReason.trim() : undefined,
      escortInfo: journalForm.category === 'izin_siswa' ? journalForm.escortInfo.trim() || undefined : undefined,
      syncedAttendanceStatus:
        journalForm.category === 'izin_siswa' ? journalForm.syncedAttendanceStatus : undefined,
      returnStatus:
        journalForm.category === 'izin_siswa'
          ? isTemporaryOut
            ? 'Belum Kembali'
            : isNotAttendingLetter
            ? undefined
            : 'Pulang'
          : undefined,
      violationType:
        journalForm.category === 'pelanggaran_siswa' ? journalForm.violationType.trim() : undefined,
      violationPoints:
        journalForm.category === 'pelanggaran_siswa' ? Number(journalForm.violationPoints) : undefined,
      violationCategory:
        journalForm.category === 'pelanggaran_siswa' ? journalForm.violationCategory : undefined,
      description:
        journalForm.category === 'izin_siswa'
          ? journalForm.description.trim() || journalForm.leaveReason.trim()
          : journalForm.description.trim(),
      followUp: journalForm.followUp.trim() || undefined,
    };

    const linkedViolation: Omit<ViolationRecord, 'id'> | undefined =
      journalForm.category === 'pelanggaran_siswa' && selectedStudent
        ? {
            studentId: selectedStudent.id,
            studentName: selectedStudent.name,
            classId: selectedStudent.classId,
            date: journalForm.date,
            category: journalForm.violationCategory,
            violationType: journalForm.violationType.trim(),
            violationName: journalForm.violationType.trim(),
            description: `[Jurnal Piket ${dayName}, ${formatJamKeDisplay(periodLabel)} · Pukul ${entryPayload.incidentTime}] ${journalForm.description.trim()}`,
            points: Number(journalForm.violationPoints),
            reporterCode: actorCode,
            reporterName: `${actorName} (Guru Piket)`,
            reportedBy: `${actorName} (Guru Piket)`,
            status: 'Pending',
            followUp: journalForm.followUp.trim() || undefined,
          }
        : undefined;

    addPicketJournal(entryPayload, linkedViolation);
    setIsJournalModalOpen(false);
    setActiveTab('jurnal');

    if (journalForm.category === 'pelanggaran_siswa') {
      showToast(
        'success',
        `Jurnal piket & +${journalForm.violationPoints} poin pelanggaran untuk ${selectedStudent?.name} tersimpan dan terintegrasi ke Wali Kelas & BK.`
      );
    } else if (journalForm.category === 'izin_siswa') {
      const syncMsg =
        journalForm.syncedAttendanceStatus === 'Sakit' || journalForm.syncedAttendanceStatus === 'Izin'
          ? ` Status absensi otomatis diubah menjadi ${journalForm.syncedAttendanceStatus.toUpperCase()} di Wali Kelas & seluruh Guru Mapel.`
          : '';
      showToast(
        'success',
        `Laporan ${journalForm.leaveType} untuk ${selectedStudent?.name} (${selectedStudent?.classId}) tersimpan.${syncMsg}`
      );
    } else {
      showToast('success', 'Jurnal kejadian piket berhasil disimpan ke Supabase.');
    }
  };

  // Filtered picket schedules for display (Admin/Kepsek see all; Teachers can switch between personal shifts and uploaded Master Admin)
  const visibleSchedules = useMemo(() => {
    const base =
      isAdmin || isKepsek
        ? picketSchedules
        : teacherScheduleScope === 'master'
        ? picketSchedules
        : myPicketSchedules;
    const dayOrder: Record<string, number> = {
      Senin: 1,
      Selasa: 2,
      Rabu: 3,
      Kamis: 4,
      Jumat: 5,
      Sabtu: 6,
    };
    return base
      .filter((item) => {
        if (dayFilter !== 'ALL' && item.day !== dayFilter) return false;
        if (searchTerm.trim()) {
          const q = searchTerm.trim().toLowerCase();
          return (
            item.teacherName.toLowerCase().includes(q) ||
            item.day.toLowerCase().includes(q) ||
            item.period.toLowerCase().includes(q) ||
            (item.timeRange || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        const dDiff = (dayOrder[a.day] || 99) - (dayOrder[b.day] || 99);
        if (dDiff !== 0) return dDiff;
        return getSlotSortOrder(a.day, a.period) - getSlotSortOrder(b.day, b.period);
      });
  }, [isAdmin, isKepsek, teacherScheduleScope, picketSchedules, myPicketSchedules, dayFilter, searchTerm]);

  // Team on duty today (useful for teachers to know colleagues on picket today)
  const todayDutyTeam = useMemo(
    () =>
      picketSchedules
        .filter((p) => p.day === todayDay)
        .sort((a, b) => getSlotSortOrder(a.day, a.period) - getSlotSortOrder(b.day, b.period)),
    [picketSchedules, todayDay]
  );

  // Filtered Journals (Admin/Kepsek see all; Teachers see their own journals) with Harian/Mingguan/Bulanan/Semua filter
  const visibleJournals = useMemo(() => {
    const base = isAdmin || isKepsek ? picketJournals : myPicketJournals;
    return base
      .filter((j) => {
        if (journalCategoryFilter !== 'ALL' && j.category !== journalCategoryFilter) return false;
        if (
          !matchesJournalPeriod(
            j.date,
            journalPeriodMode,
            journalSelectedDay,
            journalSelectedWeek,
            journalSelectedMonth
          )
        ) {
          return false;
        }
        if (searchTerm.trim()) {
          const q = searchTerm.trim().toLowerCase();
          return (
            (j.studentName || '').toLowerCase().includes(q) ||
            (j.classId || '').toLowerCase().includes(q) ||
            j.teacherName.toLowerCase().includes(q) ||
            j.description.toLowerCase().includes(q) ||
            (j.leaveReason || '').toLowerCase().includes(q) ||
            (j.violationType || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => `${b.date} ${b.incidentTime}`.localeCompare(`${a.date} ${a.incidentTime}`));
  }, [
    isAdmin,
    isKepsek,
    picketJournals,
    myPicketJournals,
    journalCategoryFilter,
    journalPeriodMode,
    journalSelectedDay,
    journalSelectedWeek,
    journalSelectedMonth,
    searchTerm,
  ]);

  // Filtered Wali Kelas Class Reports by Period (Harian/Mingguan/Bulanan/Semua)
  const filteredWalasPicketReports = useMemo(() => {
    return myClassPicketReports.filter((j) =>
      matchesJournalPeriod(
        j.date,
        journalPeriodMode,
        journalSelectedDay,
        journalSelectedWeek,
        journalSelectedMonth
      )
    );
  }, [
    myClassPicketReports,
    journalPeriodMode,
    journalSelectedDay,
    journalSelectedWeek,
    journalSelectedMonth,
  ]);

  const activePeriodLabel = getPeriodDisplayLabel(
    journalPeriodMode,
    journalSelectedDay,
    journalSelectedWeek,
    journalSelectedMonth
  );
  const activePeriodSuffix = getPeriodFileSuffix(
    journalPeriodMode,
    journalSelectedDay,
    journalSelectedWeek,
    journalSelectedMonth
  );
  const activeWeekBounds = getWeekBounds(journalSelectedWeek);

  const handleDownloadPicketJournals = (
    entries: PicketJournalEntry[],
    format: 'excel' | 'pdf',
    scopeTitle: string,
    filenamePrefix: string,
    officerLabel: string
  ) => {
    const filename = `${filenamePrefix}_${activePeriodSuffix}`;
    if (format === 'excel') {
      exportPicketJournalsExcelFile({
        entries,
        settings,
        scopeTitle,
        periodLabel: activePeriodLabel,
        filename,
      });
    } else {
      exportPicketJournalsPdf({
        entries,
        settings,
        scopeTitle,
        periodLabel: activePeriodLabel,
        officerLabel,
        officerName: teacherProfile.teacherName || currentUser?.name || 'Petugas Piket',
        filename,
      });
    }
    showToast(
      'success',
      `Berhasil mengunduh ${format === 'excel' ? 'Excel (.xlsx)' : 'PDF (.pdf)'} — ${activePeriodLabel} (${entries.length} catatan).`
    );
  };

  const renderPeriodDownloadToolbar = (
    entries: PicketJournalEntry[],
    scopeTitle: string,
    filenamePrefix: string,
    officerLabel: string
  ) => {
    const periodModes: { id: JournalPeriodMode; label: string }[] = [
      { id: 'harian', label: 'Harian' },
      { id: 'mingguan', label: 'Mingguan' },
      { id: 'bulanan', label: 'Bulanan' },
      { id: 'semua', label: 'Semua' },
    ];
    return (
      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
              <CalendarDays className="w-3.5 h-3.5 text-blue-600" />
              <span>Periode Jurnal:</span>
            </span>
            <div className="inline-flex items-center bg-white border border-slate-200 rounded-lg p-0.5">
              {periodModes.map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setJournalPeriodMode(pm.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                    journalPeriodMode === pm.id
                      ? 'bg-blue-700 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {pm.label}
                </button>
              ))}
            </div>

            {journalPeriodMode === 'harian' && (
              <input
                type="date"
                value={journalSelectedDay}
                onChange={(e) => setJournalSelectedDay(e.target.value)}
                className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            )}
            {journalPeriodMode === 'mingguan' && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={journalSelectedWeek}
                  onChange={(e) => setJournalSelectedWeek(e.target.value)}
                  className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  title="Pilih tanggal dalam minggu yang diinginkan"
                />
                <span className="text-[11px] font-mono font-semibold text-blue-800 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                  {activeWeekBounds.start} s/d {activeWeekBounds.end}
                </span>
              </div>
            )}
            {journalPeriodMode === 'bulanan' && (
              <input
                type="month"
                value={journalSelectedMonth}
                onChange={(e) => setJournalSelectedMonth(e.target.value)}
                className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {activeRole === 'admin_operator' ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadPicketJournals(entries, 'excel', scopeTitle, filenamePrefix, officerLabel)
                  }
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 shadow-2xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    Download Excel (
                    {journalPeriodMode === 'semua'
                      ? 'Semua'
                      : journalPeriodMode.charAt(0).toUpperCase() + journalPeriodMode.slice(1)}
                    )
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadPicketJournals(entries, 'pdf', scopeTitle, filenamePrefix, officerLabel)
                  }
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 shadow-2xs"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>
                    Download PDF (
                    {journalPeriodMode === 'semua'
                      ? 'Semua'
                      : journalPeriodMode.charAt(0).toUpperCase() + journalPeriodMode.slice(1)}
                    )
                  </span>
                </button>
              </>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-semibold">
                <span>Terintegrasi ke Admin · Cetak PDF Khusus Menu Admin</span>
              </div>
            )}
          </div>
        </div>
        <div className="text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
          <span>
            Aktif: <strong className="text-slate-900">{activePeriodLabel}</strong>
          </span>
          <span className="font-mono font-bold text-blue-800">{entries.length} Catatan Ditemukan</span>
        </div>
      </div>
    );
  };

  const renderCategoryBadge = (entry: PicketJournalEntry) => {
    if (entry.category === 'izin_siswa') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
          <LogOut className="w-3 h-3" />
          {entry.leaveType || 'Izin Keluar / Pulang'}
        </span>
      );
    }
    if (entry.category === 'pelanggaran_siswa') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
          <AlertTriangle className="w-3 h-3" />
          Pelanggaran (+{entry.violationPoints || 0} Poin)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
        <ClipboardList className="w-3 h-3" />
        Kejadian Luar Kelas
      </span>
    );
  };

  const myTodayShifts = myPicketSchedules.filter((p) => p.day === todayDay);

  return (
    <div className="space-y-5">
      {/* Hidden Excel File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleExcelFileChange}
        className="hidden"
      />

      {/* Toast Notification */}
      {toastMsg && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 shadow-xs ${
            toastMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {toastMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            )}
            <span>{toastMsg.text}</span>
          </div>
          <button onClick={() => setToastMsg(null)} className="p-1 hover:opacity-70 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-5 sm:p-6 text-white shadow-lg border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-amber-300">
              <Shield className="w-3.5 h-3.5" />
              Sistem Piket & Ketertiban Luar Kelas
            </span>
            <span className="px-2 py-0.5 rounded bg-white/10 border border-white/15 text-[10px] font-mono text-slate-200">
              Hari Ini: {todayDay}, {todayISO}
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight mt-1">
            Jadwal Piket Guru & Jurnal Piket Terpadu
          </h2>
          <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
            {isAdmin
              ? 'Kelola Master Piket Terpadu dalam 1 file Excel (Sheet 1: Jadwal Piket Guru & Sheet 2: Piket Gerbang Sekolah), otomatis tersinkron ke semua akun guru, plus jurnal kejadian luar kelas dan izin siswa.'
              : isKepsek
              ? 'Supervisi langsung petugas piket harian, piket gerbang sekolah, jurnal kejadian di luar kelas, serta laporan izin keluar/pulang dan pelanggaran siswa secara realtime.'
              : 'Lihat jadwal piket harian & tanggal piket gerbang sekolah Anda, serta catat kejadian luar kelas, izin keluar/pulang siswa (terhubung ke Wali Kelas), dan poin pelanggaran.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAdmin && (
            <>
              <button
                onClick={() => generatePicketScheduleTemplate(teachers)}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                title="Unduh 1 Template Excel Terpadu (Sheet 1: Jadwal Piket Guru + Sheet 2: Piket Gerbang Sekolah)"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                <span>Template Master Terpadu</span>
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                title="Upload Master Excel Terpadu (otomatis membaca Jadwal Piket Guru & Piket Gerbang Sekolah)"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Master Piket</span>
              </button>
              <button
                onClick={() => exportPicketScheduleMaster(picketSchedules, gatePicketSchedules)}
                disabled={picketSchedules.length === 0 && gatePicketSchedules.length === 0}
                className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                title="Unduh semua data Master Jadwal Piket Guru & Piket Gerbang dalam 1 file Excel"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Master</span>
              </button>
              <button
                onClick={handleOpenAddSchedule}
                className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Piket</span>
              </button>
            </>
          )}

          {(hasMyPicket || isAdmin) && (
            <button
              onClick={() => openJournalModal('izin_siswa')}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Input Jurnal Piket</span>
            </button>
          )}
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <span className="text-[11px] font-semibold text-slate-500">
            {isAdmin || isKepsek ? 'Total Jadwal Piket' : 'Jadwal Piket Saya'}
          </span>
          <p className="text-xl font-bold font-mono text-slate-900 mt-1">
            {isAdmin || isKepsek ? picketSchedules.length : myPicketSchedules.length}{' '}
            <span className="text-xs font-sans font-medium text-slate-500">Shift</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {isAdmin || isKepsek
              ? `${todayDutyTeam.length} petugas piket hari ${todayDay}`
              : myTodayShifts.length > 0
              ? `Piket hari ini: ${myTodayShifts.map((s) => formatJamKeDisplay(s.period)).join(', ')}`
              : `Tidak ada piket hari ${todayDay}`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <span className="text-[11px] font-semibold text-slate-500">Izin Keluar / Pulang</span>
          <p className="text-xl font-bold font-mono text-amber-700 mt-1">
            {(isAdmin || isKepsek ? picketJournals : myPicketJournals).filter(
              (j) => j.category === 'izin_siswa'
            ).length}{' '}
            <span className="text-xs font-sans font-medium text-slate-500">Laporan</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Otomatis terhubung ke Wali Kelas</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <span className="text-[11px] font-semibold text-slate-500">Pelanggaran Jam Piket</span>
          <p className="text-xl font-bold font-mono text-rose-700 mt-1">
            {(isAdmin || isKepsek ? picketJournals : myPicketJournals).filter(
              (j) => j.category === 'pelanggaran_siswa'
            ).length}{' '}
            <span className="text-xs font-sans font-medium text-slate-500">Kasus</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Terintegrasi poin Walas & BK</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <span className="text-[11px] font-semibold text-slate-500">
            {isWaliKelas && myWalasClassId ? `Laporan Piket Kelas ${myWalasClassId}` : 'Kejadian Umum'}
          </span>
          <p className="text-xl font-bold font-mono text-indigo-700 mt-1">
            {isWaliKelas && myWalasClassId
              ? myClassPicketReports.length
              : (isAdmin || isKepsek ? picketJournals : myPicketJournals).filter(
                  (j) => j.category === 'kejadian_umum'
                ).length}{' '}
            <span className="text-xs font-sans font-medium text-slate-500">Catatan</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {isWaliKelas && myWalasClassId ? 'Izin & kejadian siswa kelas binaan' : 'Catatan ketertiban sekolah'}
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setActiveTab('jadwal')}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            activeTab === 'jadwal'
              ? 'bg-blue-700 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <CalendarDays className="w-3.5 h-3.5" />
          <span>{isAdmin || isKepsek ? 'Master Jadwal Piket' : 'Jadwal Piket Guru'}</span>
          <span
            className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
              activeTab === 'jadwal' ? 'bg-blue-800 text-blue-100' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {isAdmin || isKepsek ? picketSchedules.length : myPicketSchedules.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('gerbang')}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            activeTab === 'gerbang'
              ? 'bg-indigo-700 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <DoorOpen className="w-3.5 h-3.5" />
          <span>Piket Gerbang Sekolah</span>
          <span
            className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
              activeTab === 'gerbang' ? 'bg-indigo-800 text-indigo-100' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {isAdmin || isKepsek ? gatePicketSchedules.length : myGatePicketSchedules.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('jurnal')}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            activeTab === 'jurnal'
              ? 'bg-blue-700 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <ClipboardList className="w-3.5 h-3.5" />
          <span>{isAdmin || isKepsek ? 'Semua Jurnal Piket' : 'Jurnal Piket Saya'}</span>
          <span
            className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
              activeTab === 'jurnal' ? 'bg-blue-800 text-blue-100' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {isAdmin || isKepsek ? picketJournals.length : myPicketJournals.length}
          </span>
        </button>

        {isWaliKelas && myWalasClassId && (
          <button
            onClick={() => setActiveTab('walas_laporan')}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'walas_laporan'
                ? 'bg-indigo-700 text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Laporan Piket Kelas {myWalasClassId}</span>
            <span
              className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                activeTab === 'walas_laporan'
                  ? 'bg-indigo-800 text-indigo-100'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {myClassPicketReports.length}
            </span>
          </button>
        )}
      </div>

      {/* ==================== TAB GERBANG: PIKET GERBANG SEKOLAH ==================== */}
      {activeTab === 'gerbang' && (
        <GatePicketTab
          isAdmin={isAdmin}
          isKepsek={isKepsek}
          isTeacherRole={isTeacherRole}
          showToast={showToast}
          onDownloadUnifiedTemplate={() => generatePicketScheduleTemplate(teachers)}
          onTriggerUnifiedUpload={() => fileInputRef.current?.click()}
          onDownloadUnifiedMaster={() =>
            exportPicketScheduleMaster(picketSchedules, gatePicketSchedules)
          }
        />
      )}

      {/* ==================== TAB 1: JADWAL PIKET ==================== */}
      {activeTab === 'jadwal' && (
        <div className="space-y-4">
          {/* Teacher Today's Duty Callout */}
          {isTeacherRole && myTodayShifts.length > 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-bold text-amber-950">
                    Anda Bertugas Piket Hari Ini ({todayDay}, {todayISO})
                  </h3>
                  <p className="text-xs text-amber-800 mt-0.5">
                    Shift Piket:{' '}
                    <strong className="font-mono">
                      {myTodayShifts
                        .map((s) => {
                          const pukul = s.timeRange || getBellSlotByLabel(s.day, s.period)?.pukul;
                          return `${formatJamKeDisplay(s.period)}${pukul ? ` (${pukul})` : ''}`;
                        })
                        .join(', ')}
                    </strong>
                    . Catat seluruh kejadian luar kelas, izin keluar/pulang siswa, maupun pelanggaran siswa pada jurnal piket.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  onClick={() => openJournalModal('izin_siswa', myTodayShifts[0]?.period)}
                  className="px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold cursor-pointer"
                >
                  + Izin Keluar / Pulang
                </button>
                <button
                  onClick={() => openJournalModal('pelanggaran_siswa', myTodayShifts[0]?.period)}
                  className="px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold cursor-pointer"
                >
                  + Poin Pelanggaran
                </button>
              </div>
            </div>
          )}

          {/* Filter & Search Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-3">
            {/* Teacher Scope Switcher: Jadwal Piket Saya vs Semua Master Jadwal Piket Admin */}
            {isTeacherRole && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTeacherScheduleScope('mine')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      teacherScheduleScope === 'mine'
                        ? 'bg-blue-700 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Jadwal Piket Saya ({myPicketSchedules.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeacherScheduleScope('master')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      teacherScheduleScope === 'master'
                        ? 'bg-slate-900 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Master Jadwal Piket Sekolah ({picketSchedules.length})
                  </button>
                </div>
                <span className="text-[11px] text-slate-500">
                  {hasMyPicket
                    ? `Akun Anda terhubung dengan ${myPicketSchedules.length} shift piket dari Master Admin.`
                    : 'Menampilkan jadwal sesuai Master Jadwal Piket yang diunggah Admin.'}
                </span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => setDayFilter('ALL')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    dayFilter === 'ALL'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Semua Hari
                </button>
                {PICKET_DAYS.map((day) => (
                  <button
                    key={day}
                    onClick={() => setDayFilter(day)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1 ${
                      dayFilter === day
                        ? 'bg-blue-700 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <span>{day}</span>
                    {day === todayDay && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          dayFilter === day ? 'bg-emerald-300' : 'bg-emerald-500'
                        }`}
                      />
                    )}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1 sm:w-56">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Cari nama guru / hari..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                {isAdmin && picketSchedules.length > 0 && (
                  <button
                    onClick={() => setIsClearConfirmOpen(true)}
                    className="px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg cursor-pointer shrink-0 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Kosongkan</span>
                  </button>
                )}
              </div>
            </div>

            {/* Format Reminder & School Bell Reference Toggle */}
            <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-[11px] text-blue-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>
                  Format 4 Kolom Master Piket: <strong className="font-mono">Nama</strong> |{' '}
                  <strong className="font-mono">Hari</strong> | <strong className="font-mono">Jam Ke</strong> (per jam tunggal: 1–9, Istirahat 1–3) |{' '}
                  <strong className="font-mono">Pukul</strong> (otomatis mengikuti jam sekolah Senin–Kamis 9 JP &amp; Jumat 7 JP).
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowBellReference((v) => !v)}
                className="px-2.5 py-1 rounded-md bg-white hover:bg-blue-100 border border-blue-300 text-blue-800 font-semibold text-[11px] shrink-0 cursor-pointer flex items-center gap-1"
              >
                <Clock className="w-3 h-3" />
                <span>{showBellReference ? 'Tutup Referensi Jam' : 'Lihat Jam Sekolah & Istirahat'}</span>
              </button>
            </div>

            {showBellReference && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px]">
                {[
                  { title: 'Senin (9 JP + 3 Istirahat)', day: 'Senin' },
                  { title: 'Selasa – Kamis (9 JP + 3 Istirahat)', day: 'Selasa' },
                  { title: 'Jumat (7 JP + 2 Istirahat)', day: 'Jumat' },
                ].map((group) => (
                  <div key={group.title} className="bg-white rounded-lg border border-slate-200 overflow-hidden">
                    <div className="px-3 py-2 bg-slate-900 text-white font-bold text-[11px]">
                      {group.title}
                    </div>
                    <div className="divide-y divide-slate-100">
                      {getBellSlotsForDay(group.day).map((slot) => (
                        <div
                          key={slot.id}
                          className={`px-3 py-1.5 flex items-center justify-between gap-2 ${
                            slot.type === 'break' ? 'bg-amber-50/90 text-amber-950 font-semibold' : 'text-slate-700'
                          }`}
                        >
                          <span>{slot.displayLabel}</span>
                          <span className="font-mono font-bold">{slot.pukul}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Schedule List */}
            {visibleSchedules.length === 0 ? (
              <div className="text-center py-10 px-4 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                <Shield className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-700">
                  {picketSchedules.length === 0
                    ? 'Master Jadwal Piket Guru Belum Diisi'
                    : 'Tidak ada jadwal piket sesuai filter'}
                </p>
                <p className="text-[11px] text-slate-500 mt-1 max-w-md mx-auto">
                  {isAdmin
                    ? 'Unduh Template Excel (kolom: Nama - Hari - Jam Ke - Pukul), lengkapi nama guru, lalu klik Upload Master Piket.'
                    : isTeacherRole && teacherScheduleScope === 'mine' && picketSchedules.length > 0
                    ? 'Nama Anda belum tercantum di Master Jadwal Piket Admin. Anda tetap dapat melihat seluruh Master Jadwal Piket Sekolah.'
                    : 'Hubungi Admin Operator untuk mengunggah jadwal piket guru.'}
                </p>
                {isTeacherRole && teacherScheduleScope === 'mine' && picketSchedules.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTeacherScheduleScope('master')}
                    className="mt-3 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                  >
                    Lihat Master Jadwal Piket Sekolah ({picketSchedules.length})
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Mobile Vertical Cards (< md) */}
                <div className="block md:hidden space-y-2.5">
                  {visibleSchedules.map((item) => {
                    const isLinked = Boolean(
                      item.teacherUsername ||
                        teachers.some(
                          (t) => normalizePersonName(t.name) === normalizePersonName(item.teacherName)
                        )
                    );
                    const isToday = item.day === todayDay;
                    const resolvedPukul =
                      item.timeRange || getBellSlotByLabel(item.day, item.period)?.pukul || '-';
                    const isBreakSlot = item.period.toLowerCase().includes('istirahat');
                    return (
                      <div
                        key={item.id}
                        className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                          isToday ? 'bg-amber-50/50 border-amber-300' : 'bg-slate-50/60 border-slate-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-slate-900">{item.teacherName}</p>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px]">
                                {item.day}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] ${
                                  isBreakSlot
                                    ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                    : 'bg-slate-200 text-slate-800'
                                }`}
                              >
                                {formatJamKeDisplay(item.period)}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 font-mono text-[10px] font-semibold">
                                {resolvedPukul}
                              </span>
                              {isToday && (
                                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                                  Hari Ini
                                </span>
                              )}
                            </div>
                          </div>
                          {isAdmin && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => handleOpenEditSchedule(item)}
                                className="p-1.5 rounded-lg text-slate-600 hover:bg-white border border-slate-200 cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => deletePicketSchedule(item.id)}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 border border-rose-200 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/70">
                          <span
                            className={`text-[10px] font-semibold flex items-center gap-1 ${
                              isLinked ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            <UserCheck className="w-3 h-3" />
                            {isLinked ? 'Terkoneksi ke Akun Guru' : 'Belum Cocok Master Guru'}
                          </span>
                          {isTeacherRole &&
                            (myPicketSchedules.some((m) => m.id === item.id) ? (
                              <button
                                onClick={() => openJournalModal('izin_siswa', item.period)}
                                className="px-2.5 py-1 bg-blue-700 text-white rounded-lg text-[11px] font-semibold cursor-pointer"
                              >
                                Isi Jurnal Piket
                              </button>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-semibold">
                                Jadwal Rekan
                              </span>
                            ))}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table (>= md) */}
                <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="px-4 py-3 w-12">No</th>
                        <th className="px-4 py-3">Nama</th>
                        <th className="px-4 py-3">Hari</th>
                        <th className="px-4 py-3">Jam Ke</th>
                        <th className="px-4 py-3">Pukul</th>
                        <th className="px-4 py-3">Status Koneksi Akun</th>
                        <th className="px-4 py-3 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleSchedules.map((item, idx) => {
                        const matchedTeacher = teachers.find(
                          (t) =>
                            (item.teacherId && t.id === item.teacherId) ||
                            normalizePersonName(t.name) === normalizePersonName(item.teacherName)
                        );
                        const isToday = item.day === todayDay;
                        const resolvedPukul =
                          item.timeRange || getBellSlotByLabel(item.day, item.period)?.pukul || '-';
                        const isBreakSlot = item.period.toLowerCase().includes('istirahat');
                        return (
                          <tr
                            key={item.id}
                            className={
                              isBreakSlot
                                ? 'bg-amber-50/60 hover:bg-amber-50'
                                : isToday
                                ? 'bg-blue-50/30 hover:bg-blue-50/60'
                                : 'hover:bg-slate-50'
                            }
                          >
                            <td className="px-4 py-2.5 font-mono text-slate-400">{idx + 1}</td>
                            <td className="px-4 py-2.5">
                              <span className="font-bold text-slate-900">{item.teacherName}</span>
                              {matchedTeacher?.subject && (
                                <span className="block text-[10px] text-slate-500">
                                  {matchedTeacher.subject} · {matchedTeacher.teacherCode}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5">
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 font-bold text-[11px]">
                                {item.day}
                                {isToday && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title="Hari Ini" />
                                )}
                              </span>
                            </td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded font-mono font-bold text-[11px] ${
                                  isBreakSlot
                                    ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                    : 'text-slate-800 bg-slate-100'
                                }`}
                              >
                                {formatJamKeDisplay(item.period)}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 font-mono font-semibold text-slate-700 whitespace-nowrap">
                              {resolvedPukul}
                            </td>
                            <td className="px-4 py-2.5">
                              {matchedTeacher ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Terkoneksi ({matchedTeacher.username})
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                                  <AlertTriangle className="w-3 h-3" />
                                  Nama belum ada di Master Guru
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {isAdmin ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    onClick={() => handleOpenEditSchedule(item)}
                                    className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 font-semibold cursor-pointer inline-flex items-center gap-1"
                                  >
                                    <Edit2 className="w-3 h-3" />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    onClick={() => deletePicketSchedule(item.id)}
                                    className="px-2.5 py-1 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold cursor-pointer inline-flex items-center gap-1"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>Hapus</span>
                                  </button>
                                </div>
                              ) : isTeacherRole ? (
                                myPicketSchedules.some((m) => m.id === item.id) ? (
                                  <button
                                    onClick={() => openJournalModal('izin_siswa', item.period)}
                                    className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold text-xs cursor-pointer"
                                  >
                                    + Input Jurnal Piket
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-slate-400 font-medium">
                                    Jadwal Rekan
                                  </span>
                                )
                              ) : (
                                <span className="text-[11px] text-slate-400">Monitoring</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* Colleagues on Duty Today (for Teachers) */}
          {isTeacherRole && todayDutyTeam.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
              <h4 className="text-xs font-bold text-slate-800 mb-2.5 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-blue-600" />
                <span>Tim Guru Piket Hari Ini ({todayDay})</span>
              </h4>
              <div className="flex flex-wrap gap-2">
                {todayDutyTeam.map((t) => {
                  const pukul = t.timeRange || getBellSlotByLabel(t.day, t.period)?.pukul;
                  return (
                    <div
                      key={t.id}
                      className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs flex items-center gap-2"
                    >
                      <span className="font-semibold text-slate-800">{t.teacherName}</span>
                      <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
                        {formatJamKeDisplay(t.period)}
                      </span>
                      {pukul && (
                        <span className="font-mono text-[10px] text-slate-500">{pukul}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: JURNAL PIKET ==================== */}
      {activeTab === 'jurnal' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isAdmin || isKepsek
                  ? 'Log Jurnal Piket Seluruh Guru'
                  : `Jurnal Piket Pribadi — ${teacherProfile.teacherName || currentUser?.name}`}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Catatan kejadian luar kelas, izin keluar/pulang siswa, serta pelanggaran selama jam piket.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(hasMyPicket || isAdmin) && (
                <>
                  <button
                    onClick={() => openJournalModal('izin_siswa')}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>+ Izin Keluar/Pulang</span>
                  </button>
                  <button
                    onClick={() => openJournalModal('pelanggaran_siswa')}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>+ Pelanggaran Siswa</span>
                  </button>
                  <button
                    onClick={() => openJournalModal('kejadian_umum')}
                    className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Kejadian Umum</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Period Filter & Download Toolbar (Harian, Mingguan, Bulanan, Semua) */}
          {renderPeriodDownloadToolbar(
            visibleJournals,
            isAdmin || isKepsek
              ? 'Rekapitulasi Jurnal Piket Seluruh Guru'
              : `Jurnal Piket Guru — ${teacherProfile.teacherName || currentUser?.name}`,
            'Jurnal_Piket_Guru',
            isAdmin || isKepsek ? 'Koordinator Piket / Operator' : 'Guru Piket'
          )}

          {/* Category & Search Row */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <select
              value={journalCategoryFilter}
              onChange={(e) => setJournalCategoryFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="ALL">Semua Kategori</option>
              <option value="izin_siswa">Izin Keluar / Pulang Siswa</option>
              <option value="pelanggaran_siswa">Kasus Pelanggaran Siswa</option>
              <option value="kejadian_umum">Kejadian Umum Luar Kelas</option>
            </select>

            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari siswa, kelas, alasan, atau keterangan..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Journal Entries List */}
          {visibleJournals.length === 0 ? (
            <div className="text-center py-10 px-4 bg-slate-50 rounded-xl border border-dashed border-slate-200">
              <ClipboardList className="w-9 h-9 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-700">Belum Ada Catatan Jurnal Piket</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Klik tombol Input Jurnal Piket untuk mencatat izin keluar/pulang siswa, pelanggaran di jam piket, atau kejadian luar kelas.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleJournals.map((entry) => (
                <div
                  key={entry.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/40 hover:border-blue-300 transition-colors space-y-2.5 text-xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {renderCategoryBadge(entry)}
                        <span className="font-mono font-bold text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded text-[10px]">
                          {entry.day}, {entry.date} · {entry.incidentTime} WIB
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                          Piket {formatJamKeDisplay(entry.picketPeriod)}
                        </span>
                      </div>

                      {entry.studentName && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <span className="font-bold text-slate-900 text-sm">{entry.studentName}</span>
                          {entry.classId && (
                            <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold text-[10px] font-mono">
                              Kelas {entry.classId}
                            </span>
                          )}
                          {entry.category === 'izin_siswa' &&
                            (entry.syncedAttendanceStatus === 'Sakit' ||
                              entry.syncedAttendanceStatus === 'Izin') && (
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                  entry.syncedAttendanceStatus === 'Sakit'
                                    ? 'bg-blue-100 text-blue-800 border-blue-300'
                                    : 'bg-amber-100 text-amber-800 border-amber-300'
                                }`}
                              >
                                Absensi Walas → {entry.syncedAttendanceStatus}
                              </span>
                            )}
                          {entry.category === 'izin_siswa' && entry.returnStatus && (
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                entry.returnStatus === 'Sudah Kembali'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : entry.returnStatus === 'Belum Kembali'
                                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                                  : 'bg-slate-100 text-slate-700 border-slate-300'
                              }`}
                            >
                              {entry.returnStatus}
                              {entry.returnedAt ? ` (${entry.returnedAt} WIB)` : ''}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {entry.category === 'izin_siswa' &&
                        entry.returnStatus === 'Belum Kembali' &&
                        (isAdmin || isTeacherRole) && (
                          <button
                            onClick={() => {
                              updatePicketJournal(entry.id, {
                                returnStatus: 'Sudah Kembali',
                                returnedAt: getCurrentTimeHHMM(),
                              });
                              showToast('success', `${entry.studentName} ditandai sudah kembali ke sekolah.`);
                            }}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-semibold cursor-pointer"
                          >
                            Tandai Kembali
                          </button>
                        )}
                      {(isAdmin || !isKepsek) && (
                        <button
                          onClick={() => deletePicketJournal(entry.id)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg border border-transparent hover:border-rose-200 cursor-pointer"
                          title="Hapus catatan jurnal"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {entry.category === 'izin_siswa' && (
                    <div className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200/80 space-y-1">
                      <p className="text-amber-950">
                        <strong>Alasan Keluar / Pulang:</strong> {entry.leaveReason || entry.description}
                      </p>
                      {entry.escortInfo && (
                        <p className="text-[11px] text-amber-800">
                          <strong>Penjemput / Keterangan:</strong> {entry.escortInfo}
                        </p>
                      )}
                    </div>
                  )}

                  {entry.category === 'pelanggaran_siswa' && (
                    <div className="p-2.5 rounded-lg bg-rose-50/70 border border-rose-200/80 space-y-1">
                      <p className="text-rose-950 font-semibold">
                        Jenis Pelanggaran: {entry.violationType} ({entry.violationCategory} · +{entry.violationPoints} Poin)
                      </p>
                      <p className="text-rose-900">{entry.description}</p>
                    </div>
                  )}

                  {entry.category === 'kejadian_umum' && (
                    <p className="text-slate-700 leading-relaxed bg-white p-2.5 rounded-lg border border-slate-200/80">
                      {entry.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1 border-t border-slate-200/60">
                    <span>
                      Guru Piket Pelapor: <strong className="text-slate-700">{entry.teacherName}</strong>
                    </span>
                    {entry.followUp && (
                      <span>
                        Tindak Lanjut: <strong className="text-slate-700">{entry.followUp}</strong>
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: LAPORAN PIKET KELAS (WALI KELAS) ==================== */}
      {activeTab === 'walas_laporan' && isWaliKelas && myWalasClassId && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-indigo-600" />
                <span>Laporan Guru Piket untuk Kelas {myWalasClassId}</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Seluruh laporan izin keluar/pulang cepat, sakit pulang, serta kejadian & pelanggaran siswa kelas {myWalasClassId} dari semua guru piket (lengkap dengan Hari, Tanggal, dan Jam).
              </p>
            </div>
          </div>

          {/* Period Filter & Download Toolbar for Wali Kelas Class Picket Reports */}
          {renderPeriodDownloadToolbar(
            filteredWalasPicketReports,
            `Laporan Guru Piket untuk Kelas ${myWalasClassId}`,
            `Laporan_Piket_Kelas_${myWalasClassId}`,
            `Wali Kelas ${myWalasClassId}`
          )}

          {filteredWalasPicketReports.length === 0 ? (
            <div className="text-center py-10 px-4 bg-slate-50 rounded-xl border border-dashed border-slate-200">
              <CheckCircle2 className="w-9 h-9 text-emerald-400 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-700">
                Belum Ada Laporan Piket untuk Siswa Kelas {myWalasClassId} pada Periode Ini
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Apabila guru piket mencatat izin keluar/pulang atau kejadian siswa kelas {myWalasClassId}, laporannya akan langsung muncul di sini secara realtime.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredWalasPicketReports.map((entry) => (
                <div
                  key={entry.id}
                  className="p-4 rounded-xl border border-indigo-100 bg-indigo-50/30 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {renderCategoryBadge(entry)}
                      <span className="font-bold text-slate-900 text-sm">{entry.studentName}</span>
                      <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-mono font-bold text-[10px]">
                        Kelas {entry.classId}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-slate-700 bg-white border border-slate-200 px-2.5 py-0.5 rounded text-[11px]">
                      {entry.day}, {entry.date} · Pukul {entry.incidentTime} WIB
                    </span>
                  </div>

                  <p className="text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200/80">
                    <strong>
                      {entry.category === 'izin_siswa'
                        ? 'Alasan Keluar / Pulang:'
                        : entry.category === 'pelanggaran_siswa'
                        ? `Pelanggaran (${entry.violationType}):`
                        : 'Keterangan:'}
                    </strong>{' '}
                    {entry.leaveReason || entry.description}
                    {entry.escortInfo ? ` · Penjemput: ${entry.escortInfo}` : ''}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      Dilaporkan oleh Guru Piket: <strong className="text-slate-800">{entry.teacherName}</strong> ({formatJamKeDisplay(entry.picketPeriod)})
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {(entry.syncedAttendanceStatus === 'Sakit' ||
                        entry.syncedAttendanceStatus === 'Izin') && (
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                            entry.syncedAttendanceStatus === 'Sakit'
                              ? 'bg-blue-100 text-blue-800 border-blue-300'
                              : 'bg-amber-100 text-amber-800 border-amber-300'
                          }`}
                        >
                          Status Absensi → {entry.syncedAttendanceStatus}
                        </span>
                      )}
                      {entry.returnStatus && (
                        <span className="font-semibold text-indigo-800">
                          Status: {entry.returnStatus}
                          {entry.returnedAt ? ` (${entry.returnedAt} WIB)` : ''}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== MODAL: TAMBAH / EDIT JADWAL PIKET (ADMIN) ==================== */}
      {isScheduleModalOpen && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-5 sm:p-6 text-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                {editingSchedule ? 'Edit Jadwal Piket Guru' : 'Tambah Jadwal Piket Guru'}
              </h3>
              <button
                onClick={() => setIsScheduleModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSchedule} className="space-y-3.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Guru</label>
                <select
                  value={scheduleForm.teacherSelection}
                  onChange={(e) =>
                    setScheduleForm({ ...scheduleForm, teacherSelection: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.teacherCode} - {t.subject})
                    </option>
                  ))}
                  <option value="CUSTOM">-- Input Nama Guru Manual --</option>
                </select>
              </div>

              {scheduleForm.teacherSelection === 'CUSTOM' && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Nama Guru (Manual)</label>
                  <input
                    type="text"
                    required
                    value={scheduleForm.customTeacherName}
                    onChange={(e) =>
                      setScheduleForm({ ...scheduleForm, customTeacherName: e.target.value })
                    }
                    placeholder="Contoh: Budi Hermawan, S.Pd"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Hari</label>
                  <select
                    value={scheduleForm.day}
                    onChange={(e) => {
                      const nextDay = e.target.value as PicketDay;
                      const daySlots = getBellSlotsForDay(nextDay);
                      const matching = daySlots.find((s) => s.label === scheduleForm.period) || daySlots[0];
                      setScheduleForm({
                        ...scheduleForm,
                        day: nextDay,
                        period: matching.label,
                        timeRange: matching.pukul,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {PICKET_DAYS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jam Ke</label>
                  <select
                    value={scheduleForm.period}
                    onChange={(e) => {
                      const nextPeriod = e.target.value;
                      const matched = getBellSlotByLabel(scheduleForm.day, nextPeriod);
                      setScheduleForm({
                        ...scheduleForm,
                        period: nextPeriod,
                        timeRange: matched ? matched.pukul : scheduleForm.timeRange,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {getBellSlotsForDay(scheduleForm.day).map((slot) => (
                      <option key={slot.id} value={slot.label}>
                        {slot.displayLabel} ({slot.pukul})
                      </option>
                    ))}
                    {!getBellSlotByLabel(scheduleForm.day, scheduleForm.period) && scheduleForm.period && (
                      <option value={scheduleForm.period}>{formatJamKeDisplay(scheduleForm.period)}</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Pukul</label>
                  <input
                    type="text"
                    required
                    value={scheduleForm.timeRange}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, timeRange: e.target.value })}
                    placeholder="07.00-07.40"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsScheduleModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg font-bold cursor-pointer"
                >
                  Simpan Jadwal Piket
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: PREVIEW IMPORT EXCEL MASTER PIKET TERPADU (ADMIN) ==================== */}
      {importPreview && isAdmin && (() => {
        const picketValid = importPreview.picket?.validRows || 0;
        const gateValid = importPreview.gate?.validRows || 0;
        const totalValidAll = picketValid + gateValid;
        const activeTabKey: 'picket' | 'gate' =
          importPreviewTab === 'picket' && importPreview.picket
            ? 'picket'
            : importPreview.gate
            ? 'gate'
            : 'picket';

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-3xl w-full max-h-[88vh] flex flex-col text-xs">
              <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Pratinjau Import Master Piket Terpadu (Piket Guru &amp; Piket Gerbang)
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Piket Guru:{' '}
                    <strong className="text-emerald-700">{picketValid} Valid</strong>
                    {importPreview.picket && importPreview.picket.invalidRows > 0 && (
                      <span className="text-rose-700"> ({importPreview.picket.invalidRows} bermasalah)</span>
                    )}{' '}
                    · Piket Gerbang:{' '}
                    <strong className="text-indigo-700">{gateValid} Valid</strong>
                    {importPreview.gate && importPreview.gate.invalidRows > 0 && (
                      <span className="text-rose-700"> ({importPreview.gate.invalidRows} bermasalah)</span>
                    )}
                  </p>
                </div>
                <button
                  onClick={() => setImportPreview(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Sheet Tabs */}
              <div className="px-4 pt-3 pb-2 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
                <div className="flex items-center gap-2">
                  {importPreview.picket && (
                    <button
                      type="button"
                      onClick={() => setImportPreviewTab('picket')}
                      className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer flex items-center gap-1.5 ${
                        activeTabKey === 'picket'
                          ? 'bg-blue-700 text-white shadow-2xs'
                          : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>Sheet 1: Jadwal Piket Guru</span>
                      <span className="font-mono text-[10px] opacity-90">
                        ({importPreview.picket.validRows}/{importPreview.picket.totalRows})
                      </span>
                    </button>
                  )}
                  {importPreview.gate && (
                    <button
                      type="button"
                      onClick={() => setImportPreviewTab('gate')}
                      className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer flex items-center gap-1.5 ${
                        activeTabKey === 'gate'
                          ? 'bg-indigo-700 text-white shadow-2xs'
                          : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>Sheet 2: Piket Gerbang Sekolah</span>
                      <span className="font-mono text-[10px] opacity-90">
                        ({importPreview.gate.validRows}/{importPreview.gate.totalRows})
                      </span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setImportMode('replace')}
                    className={`px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer text-[11px] ${
                      importMode === 'replace'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-300 text-slate-700'
                    }`}
                  >
                    Timpa Data Lama
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('append')}
                    className={`px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer text-[11px] ${
                      importMode === 'append'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-300 text-slate-700'
                    }`}
                  >
                    Tambahkan
                  </button>
                </div>
              </div>

              {/* Rows Preview */}
              <div className="p-4 overflow-y-auto flex-1 space-y-2">
                {activeTabKey === 'picket' &&
                  importPreview.picket?.items.map((row) => (
                    <div
                      key={`p_${row.rowNumber}`}
                      className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                        row.isValid
                          ? 'bg-white border-slate-200'
                          : 'bg-rose-50/70 border-rose-200'
                      }`}
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] text-slate-400">Baris #{row.rowNumber}</span>
                          <span className="font-bold text-slate-900">{row.data.teacherName || '-'}</span>
                          <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 font-bold text-[10px]">
                            {row.data.day}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-mono font-bold text-[10px]">
                            {formatJamKeDisplay(row.data.period)}
                          </span>
                          {row.data.timeRange && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 font-mono text-[10px] font-semibold">
                              {row.data.timeRange}
                            </span>
                          )}
                        </div>
                        {!row.isValid && (
                          <p className="text-[11px] text-rose-700 mt-1">{row.errors.join(' · ')}</p>
                        )}
                      </div>
                      <div className="shrink-0">
                        {row.isValid ? (
                          row.data.matchedMaster ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                              ✓ Cocok Master Guru
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                              Nama Belum di Master
                            </span>
                          )
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                            Dilewati
                          </span>
                        )}
                      </div>
                    </div>
                  ))}

                {activeTabKey === 'gate' &&
                  importPreview.gate?.items.map((row) => {
                    const hasThird = Boolean(row.data.teacher3Name);
                    const allSynced =
                      row.data.matchedMaster1 &&
                      row.data.matchedMaster2 &&
                      (!hasThird || row.data.matchedMaster3);
                    return (
                      <div
                        key={`g_${row.rowNumber}`}
                        className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                          row.isValid
                            ? 'bg-white border-slate-200'
                            : 'bg-rose-50/70 border-rose-200'
                        }`}
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] text-slate-400">
                              Baris #{row.rowNumber}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 font-mono font-bold text-[10px]">
                              {row.data.date || '-'} ({row.data.day})
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                                hasThird
                                  ? 'bg-purple-100 text-purple-800'
                                  : 'bg-blue-100 text-blue-800'
                              }`}
                            >
                              {hasThird ? '3 Petugas' : '2 Petugas'}
                            </span>
                            <span className="font-bold text-slate-900">
                              {[row.data.teacher1Name, row.data.teacher2Name, row.data.teacher3Name]
                                .filter(Boolean)
                                .join(' · ') || '-'}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                              {row.data.timeRange}
                            </span>
                          </div>
                          {!row.isValid && (
                            <p className="text-[11px] text-rose-700 mt-1">{row.errors.join(' · ')}</p>
                          )}
                        </div>
                        <div className="shrink-0">
                          {row.isValid ? (
                            allSynced ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                                ✓ {hasThird ? '3/3' : '2/2'} Petugas Tersinkron
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                                Sebagian Belum di Master
                              </span>
                            )
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                              Dilewati
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>

              <div className="p-4 border-t border-slate-100 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  Data akan langsung tersinkron ke Menu Piket Guru, Piket Gerbang &amp; seluruh akun guru.
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => setImportPreview(null)}
                    className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    onClick={handleConfirmImport}
                    disabled={totalValidAll === 0}
                    className="px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-40 text-white rounded-lg font-bold cursor-pointer"
                  >
                    Impor &amp; Sinkronkan ({totalValidAll} Baris)
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ==================== MODAL: KONFIRMASI KOSONGKAN PIKET ==================== */}
      {isClearConfirmOpen && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-sm w-full p-5 text-xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Kosongkan Master Jadwal Piket?</h3>
            <p className="text-slate-600 leading-relaxed">
              Seluruh {picketSchedules.length} entri master jadwal piket guru akan dihapus. Catatan jurnal piket yang sudah tersimpan tetap aman.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setIsClearConfirmOpen(false)}
                className="px-3.5 py-2 border border-slate-300 rounded-lg font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                onClick={() => {
                  deleteAllPicketSchedules();
                  setIsClearConfirmOpen(false);
                  showToast('success', 'Master jadwal piket telah dikosongkan.');
                }}
                className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold cursor-pointer"
              >
                Ya, Kosongkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: INPUT JURNAL PIKET ==================== */}
      {isJournalModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full max-h-[90vh] flex flex-col text-xs">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Input Jurnal Piket Guru</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Petugas Piket: <strong>{teacherProfile.teacherName || currentUser?.name}</strong>
                </p>
              </div>
              <button
                onClick={() => setIsJournalModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitJournal} className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Report Type Switcher */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">Jenis Laporan Piket</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setJournalForm({ ...journalForm, category: 'izin_siswa' })}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      journalForm.category === 'izin_siswa'
                        ? 'bg-amber-50 border-amber-500 text-amber-950 ring-1 ring-amber-400'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <LogOut className="w-4 h-4 text-amber-600 mb-1" />
                    <span className="font-bold block">Sakit / Izin Siswa</span>
                    <span className="text-[10px] opacity-80">Otomatis ubah absensi Walas</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setJournalForm({ ...journalForm, category: 'pelanggaran_siswa' })}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      journalForm.category === 'pelanggaran_siswa'
                        ? 'bg-rose-50 border-rose-500 text-rose-950 ring-1 ring-rose-400'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-600 mb-1" />
                    <span className="font-bold block">Pelanggaran Siswa</span>
                    <span className="text-[10px] opacity-80">Input Poin Walas & BK</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setJournalForm({ ...journalForm, category: 'kejadian_umum' })}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      journalForm.category === 'kejadian_umum'
                        ? 'bg-blue-50 border-blue-500 text-blue-950 ring-1 ring-blue-400'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <ClipboardList className="w-4 h-4 text-blue-600 mb-1" />
                    <span className="font-bold block">Kejadian Umum</span>
                    <span className="text-[10px] opacity-80">Situasi luar kelas</span>
                  </button>
                </div>
              </div>

              {/* Date, Time, Jam Ke Piket */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Tanggal ({getIndonesianDayName(journalForm.date)})
                  </label>
                  <input
                    type="date"
                    required
                    value={journalForm.date}
                    onChange={(e) =>
                      setJournalForm({
                        ...journalForm,
                        date: e.target.value,
                        picketPeriod: getDefaultPicketPeriodForDate(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jam Kejadian (WIB)</label>
                  <input
                    type="time"
                    required
                    value={journalForm.incidentTime}
                    onChange={(e) => setJournalForm({ ...journalForm, incidentTime: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jam Ke Piket</label>
                  <select
                    required
                    value={journalForm.picketPeriod}
                    onChange={(e) => setJournalForm({ ...journalForm, picketPeriod: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {getBellSlotsForDay(getIndonesianDayName(journalForm.date)).map((slot) => (
                      <option key={slot.id} value={slot.label}>
                        {slot.displayLabel} ({slot.pukul})
                      </option>
                    ))}
                    {journalForm.picketPeriod &&
                      !getBellSlotByLabel(getIndonesianDayName(journalForm.date), journalForm.picketPeriod) && (
                        <option value={journalForm.picketPeriod}>
                          {formatJamKeDisplay(journalForm.picketPeriod)}
                        </option>
                      )}
                  </select>
                </div>
              </div>

              {/* Class & Student Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Kelas {journalForm.category === 'kejadian_umum' ? '(Opsional)' : '*'}
                  </label>
                  <select
                    required={journalForm.category !== 'kejadian_umum'}
                    value={journalForm.classId}
                    onChange={(e) =>
                      setJournalForm({ ...journalForm, classId: e.target.value, studentId: '' })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">-- Pilih Kelas --</option>
                    {classes.map((c) => (
                      <option key={c.classId} value={c.classId}>
                        Kelas {c.classId} {c.homeroomTeacherName ? `(Walas: ${c.homeroomTeacherName})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nama Siswa {journalForm.category === 'kejadian_umum' ? '(Opsional)' : '*'}
                  </label>
                  <select
                    required={journalForm.category !== 'kejadian_umum'}
                    disabled={!journalForm.classId}
                    value={journalForm.studentId}
                    onChange={(e) => setJournalForm({ ...journalForm, studentId: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">
                      {journalForm.classId ? '-- Pilih Siswa --' : '-- Pilih Kelas Dulu --'}
                    </option>
                    {modalClassStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} (NIS: {s.nis} · {getStudentPoints(s.id)} Poin)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Conditional Section: Sakit / Izin Siswa */}
              {journalForm.category === 'izin_siswa' && (
                <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-amber-950 mb-1">Jenis Sakit / Izin *</label>
                      <select
                        value={journalForm.leaveType}
                        onChange={(e) => {
                          const nextLeave = e.target.value as PicketLeaveType;
                          setJournalForm({
                            ...journalForm,
                            leaveType: nextLeave,
                            syncedAttendanceStatus: getDefaultSyncedAttendance(nextLeave),
                          });
                        }}
                        className="w-full px-3 py-2 bg-white border border-amber-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                      >
                        {LEAVE_TYPES.map((lt) => (
                          <option key={lt} value={lt}>
                            {lt}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-amber-950 mb-1">
                        Penjemput / Bukti Surat (Opsional)
                      </label>
                      <input
                        type="text"
                        value={journalForm.escortInfo}
                        onChange={(e) => setJournalForm({ ...journalForm, escortInfo: e.target.value })}
                        placeholder="Misal: Surat dokter / dijemput orang tua / info WA"
                        className="w-full px-3 py-2 bg-white border border-amber-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-amber-950 mb-1.5">
                      Sinkronisasi Otomatis Status Absensi Wali Kelas &amp; Guru Mapel
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setJournalForm({ ...journalForm, syncedAttendanceStatus: 'Sakit' })
                        }
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                          journalForm.syncedAttendanceStatus === 'Sakit'
                            ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-blue-50'
                        }`}
                      >
                        Ubah Absensi → Sakit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setJournalForm({ ...journalForm, syncedAttendanceStatus: 'Izin' })
                        }
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                          journalForm.syncedAttendanceStatus === 'Izin'
                            ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-amber-50'
                        }`}
                      >
                        Ubah Absensi → Izin
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setJournalForm({ ...journalForm, syncedAttendanceStatus: 'none' })
                        }
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                          journalForm.syncedAttendanceStatus === 'none'
                            ? 'bg-slate-700 text-white border-slate-700 shadow-2xs'
                            : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        Tetap Hadir (Keluar Sebentar)
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-amber-950 mb-1">
                      Alasan Sakit / Izin *
                    </label>
                    <textarea
                      rows={2}
                      required
                      value={journalForm.leaveReason}
                      onChange={(e) => setJournalForm({ ...journalForm, leaveReason: e.target.value })}
                      placeholder="Tuliskan alasan lengkap siswa sakit, izin tidak masuk, atau pulang lebih awal..."
                      className="w-full px-3 py-2 bg-white border border-amber-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <p className="text-[10px] text-amber-900 leading-relaxed">
                    {journalForm.syncedAttendanceStatus === 'Sakit' ||
                    journalForm.syncedAttendanceStatus === 'Izin' ? (
                      <>
                        ✓ Laporan ini otomatis terkirim ke <strong>Wali Kelas {journalForm.classId || 'terkait'}</strong> dan <strong>langsung mengubah status kehadiran siswa menjadi {journalForm.syncedAttendanceStatus.toUpperCase()}</strong> di Absensi Wali Kelas serta seluruh Guru Mapel hari ini.
                      </>
                    ) : (
                      <>
                        Laporan ini otomatis terkirim ke Dashboard &amp; Notifikasi <strong>Wali Kelas {journalForm.classId || 'terkait'}</strong> tanpa mengubah status hadir harian siswa.
                      </>
                    )}
                  </p>
                </div>
              )}

              {/* Conditional Section: Pelanggaran Siswa */}
              {journalForm.category === 'pelanggaran_siswa' && (
                <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200 space-y-3">
                  <div>
                    <label className="block font-semibold text-rose-950 mb-1.5">
                      Isi Cepat Laporan Piket (Membolos / Pelanggaran)
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_PICKET_VIOLATIONS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            setJournalForm((prev) => ({
                              ...prev,
                              violationRuleId: '',
                              violationType: preset.type,
                              violationCategory: preset.category,
                              violationPoints: preset.points,
                              description: prev.description.trim() ? prev.description : preset.desc,
                            }))
                          }
                          className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-100 text-rose-800 border border-rose-300 text-[11px] font-bold cursor-pointer transition-colors"
                        >
                          + {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {violationRules.length > 0 && (
                    <div>
                      <label className="block font-semibold text-rose-950 mb-1">
                        Pilih dari Master Aturan Pelanggaran (Opsional)
                      </label>
                      <select
                        value={journalForm.violationRuleId}
                        onChange={(e) => handleRuleSelect(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-rose-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                      >
                        <option value="">-- Input Manual / Pilih Aturan --</option>
                        {violationRules.map((r) => (
                          <option key={r.id} value={r.id}>
                            [{r.category}] {r.name} (+{r.points} Poin)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-6">
                      <label className="block font-semibold text-rose-950 mb-1">Jenis Pelanggaran *</label>
                      <input
                        type="text"
                        required
                        value={journalForm.violationType}
                        onChange={(e) => setJournalForm({ ...journalForm, violationType: e.target.value })}
                        placeholder="Misal: Keluar lingkungan sekolah tanpa izin"
                        className="w-full px-3 py-2 bg-white border border-rose-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block font-semibold text-rose-950 mb-1">Kategori</label>
                      <select
                        value={journalForm.violationCategory}
                        onChange={(e) =>
                          setJournalForm({
                            ...journalForm,
                            violationCategory: e.target.value as ViolationRecord['category'],
                          })
                        }
                        className="w-full px-3 py-2 bg-white border border-rose-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                      >
                        <option value="Ringan">Ringan</option>
                        <option value="Sedang">Sedang</option>
                        <option value="Berat">Berat</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block font-semibold text-rose-950 mb-1">Poin *</label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        required
                        value={journalForm.violationPoints}
                        onChange={(e) =>
                          setJournalForm({ ...journalForm, violationPoints: Number(e.target.value) || 0 })
                        }
                        className="w-full px-3 py-2 bg-white border border-rose-300 rounded-lg font-mono font-bold text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500"
                      />
                    </div>
                  </div>
                  <p className="text-[10px] text-rose-800">
                    Poin pelanggaran akan otomatis masuk ke rekap resmi siswa dan mengirimkan notifikasi berjenjang ke <strong>Wali Kelas & Guru BK</strong>.
                  </p>
                </div>
              )}

              {/* Description & Follow-up */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {journalForm.category === 'izin_siswa'
                    ? 'Catatan Tambahan (Opsional)'
                    : 'Kronologi / Deskripsi Kejadian *'}
                </label>
                <textarea
                  rows={3}
                  required={journalForm.category !== 'izin_siswa'}
                  value={journalForm.description}
                  onChange={(e) => setJournalForm({ ...journalForm, description: e.target.value })}
                  placeholder={
                    journalForm.category === 'izin_siswa'
                      ? 'Catatan tambahan jika ada...'
                      : 'Jelaskan kejadian yang terjadi pada jam piket Anda...'
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Tindak Lanjut Awal (Opsional)
                </label>
                <input
                  type="text"
                  value={journalForm.followUp}
                  onChange={(e) => setJournalForm({ ...journalForm, followUp: e.target.value })}
                  placeholder="Misal: Sudah dikonfirmasi ke orang tua / diserahkan ke Wali Kelas"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsJournalModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg font-bold cursor-pointer"
                >
                  Simpan Jurnal Piket
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
