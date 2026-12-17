import React, { useState, useEffect } from 'react';
import {
  Award,
  Save,
  Download,
  Calendar,
  Layers,
  CheckCircle2,
  AlertCircle,
  Clock,
  Sparkles,
  Info,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import { StudentGrade, DailyScoreRecord } from '../../types';
import { exportOfficialStyledExcel } from '../../utils/officialExcelExport';
import { getTeacherSchedules, resolveTeacherProfile } from '../../utils/teacherScheduleHelper';
import {
  detectTeacherReligion,
  detectSubjectReligion,
  getEffectiveTeacherClassIds,
  filterStudentsForSubjectClass,
  resolveReligionTeacherSubject,
  RELIGION_SUBJECT_LABEL,
} from '../../utils/religionHelper';

export const GradingView: React.FC<{ initialTab?: 'per_date' | 'rekap' }> = ({ initialTab = 'per_date' }) => {
  const {
    students,
    classes,
    subjects,
    schedules,
    teachers,
    grades,
    saveBatchGrades,
    dailyScores,
    saveDailyScoreBatch,
    settings,
  } = useSchool();
  const { currentUser, activeRole } = useAuth();

  // Restrict classes and subjects for Guru Mapel strictly to what they actually teach in system schedules
  const isAdminOrKepsek = activeRole === 'admin_operator' || activeRole === 'kepala_sekolah';
  const isTeacher = !isAdminOrKepsek;

  const teacherProfile = React.useMemo(
    () => resolveTeacherProfile(currentUser, teachers),
    [currentUser, teachers]
  );

  const teacherSchedules = React.useMemo(() => {
    if (!isTeacher) return schedules;
    return getTeacherSchedules(schedules, currentUser, teachers);
  }, [schedules, isTeacher, currentUser, teachers]);

  const teacherReligion = React.useMemo(
    () =>
      isTeacher
        ? detectTeacherReligion(teacherProfile.subject || currentUser?.subject, teacherSchedules)
        : null,
    [isTeacher, teacherProfile.subject, currentUser?.subject, teacherSchedules]
  );

  const availableClasses = React.useMemo(() => {
    if (!isTeacher) return classes;
    const scheduledClassIds = Array.from(new Set(teacherSchedules.map((s) => s.classId)));
    const effectiveIds = getEffectiveTeacherClassIds({
      scheduledClassIds,
      teacherReligion,
      students,
      classes,
    });
    const effectiveSet = new Set(effectiveIds.map((c) => c.toUpperCase()));
    return classes.filter((c) => effectiveSet.has(c.classId.toUpperCase()));
  }, [classes, isTeacher, teacherSchedules, teacherReligion, students]);

  const availableSubjects = React.useMemo(() => {
    if (!isTeacher) return subjects;
    const taughtSubjectCodes = Array.from(new Set(teacherSchedules.map((s) => s.subjectCode)));
    const filtered = subjects.filter((s) => taughtSubjectCodes.includes(s.code));
    if (teacherReligion) {
      const religionSub = resolveReligionTeacherSubject(
        subjects,
        teacherReligion,
        teacherProfile.subject || currentUser?.subject
      );
      if (!filtered.some((s) => s.code === religionSub.code)) {
        return [...filtered, religionSub];
      }
    }
    return filtered;
  }, [subjects, isTeacher, teacherSchedules, teacherReligion, teacherProfile.subject, currentUser?.subject]);

  const [activeTab, setActiveTab] = useState<'per_date' | 'rekap'>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const [selectedClass, setSelectedClass] = useState<string>(() =>
    availableClasses[0]?.classId || (!isTeacher ? classes[0]?.classId || '' : '')
  );
  const [selectedSubjectCode, setSelectedSubjectCode] = useState<string>(() =>
    availableSubjects[0]?.code || (!isTeacher ? subjects[0]?.code || '' : '')
  );

  // Keep selectedClass and selectedSubjectCode strictly valid when available options change
  React.useEffect(() => {
    if (availableClasses.length === 0) {
      if (isTeacher && selectedClass !== '') setSelectedClass('');
      return;
    }
    if (!availableClasses.some((c) => c.classId === selectedClass)) {
      setSelectedClass(availableClasses[0].classId);
    }
  }, [availableClasses, selectedClass, isTeacher]);

  React.useEffect(() => {
    if (availableSubjects.length === 0) {
      if (isTeacher && selectedSubjectCode !== '') setSelectedSubjectCode('');
      return;
    }
    if (!availableSubjects.some((s) => s.code === selectedSubjectCode)) {
      setSelectedSubjectCode(availableSubjects[0].code);
    }
  }, [availableSubjects, selectedSubjectCode, isTeacher]);

  // Network/Local Timezone Date
  const todayStr = new Date().toISOString().split('T')[0];
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);

  type AssessmentType = 'ph' | 'pts' | 'pas' | 'tugas' | 'kuis' | 'praktik' | 'proyek';
  const [assessmentType, setAssessmentType] = useState<AssessmentType>('ph');
  const [assessmentTitle, setAssessmentTitle] = useState('Asesmen Formatif Lingkup Materi');

  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  // Daily scores input map: studentId -> number
  const [dateScores, setDateScores] = useState<Record<string, number>>({});

  // Rekap cumulative scores map: studentId -> scores object
  const [rekapScores, setRekapScores] = useState<Record<string, {
    tugas: number;
    kuis: number;
    praktik: number;
    proyek: number;
    ph: number;
    pts: number;
    pas: number;
  }>>({});

  const currentSubject =
    availableSubjects.find((s) => s.code === selectedSubjectCode) ||
    subjects.find((s) => s.code === selectedSubjectCode);
  const activeSubjectReligion = React.useMemo(
    () =>
      detectSubjectReligion(
        currentSubject?.code || selectedSubjectCode,
        currentSubject?.name || (isTeacher ? teacherProfile.subject : undefined)
      ),
    [currentSubject, selectedSubjectCode, isTeacher, teacherProfile.subject]
  );
  const classStudents = React.useMemo(
    () => filterStudentsForSubjectClass(students, selectedClass, activeSubjectReligion),
    [students, selectedClass, activeSubjectReligion]
  );
  const kkm = 75; // Standar ketuntasan SMP

  const assessmentLabels: Record<AssessmentType, string> = {
    ph: 'Penilaian Harian (PH) / Formatif',
    pts: 'Penilaian Tengah Semester (PTS)',
    pas: 'Penilaian Akhir Semester (PAS / PAT)',
    tugas: 'Tugas Terstruktur / Mandiri',
    kuis: 'Kuis & Evaluasi Cepat',
    praktik: 'Unjuk Kerja / Praktik',
    proyek: 'Tugas Proyek / Portofolio',
  };

  // Sync date-based score inputs whenever class, subject, date, or assessmentType changes
  useEffect(() => {
    const scoresMap: Record<string, number> = {};

    classStudents.forEach((st) => {
      // Look for a recorded daily score on this specific date & assessmentType
      const match = dailyScores.find(
        (d) =>
          d.studentId === st.id &&
          d.subjectCode === selectedSubjectCode &&
          d.date === selectedDate &&
          d.assessmentType === assessmentType
      );

      if (match) {
        scoresMap[st.id] = match.score;
      } else {
        // Requirement 6: "pada saat tanggal di klik sesuai zona waktu maka nilai tersebut 0 namun sudah tersimpan di sistem nilai nilai sebelumnya di rekap nilai mapel"
        scoresMap[st.id] = 0;
      }
    });

    setDateScores(scoresMap);
    setSaveSuccess(false);
  }, [selectedClass, selectedSubjectCode, selectedDate, assessmentType, dailyScores, classStudents]);

  // Sync cumulative rekap scores from stored grades
  useEffect(() => {
    const map: Record<string, any> = {};
    classStudents.forEach((st) => {
      const existing = grades.find(
        (g) => g.studentId === st.id && g.subjectCode === selectedSubjectCode
      );
      if (existing) {
        map[st.id] = { ...existing.scores };
      } else {
        map[st.id] = {
          tugas: 0,
          kuis: 0,
          praktik: 0,
          proyek: 0,
          ph: 0,
          pts: 0,
          pas: 0,
        };
      }
    });
    setRekapScores(map);
  }, [selectedClass, selectedSubjectCode, grades, classStudents]);

  const handleDateScoreChange = (studentId: string, val: string | number) => {
    const num = Math.min(100, Math.max(0, Number(val) || 0));
    setDateScores((prev) => ({
      ...prev,
      [studentId]: num,
    }));
  };

  const handleQuickFillDateScores = (scoreValue: number) => {
    const updated: Record<string, number> = {};
    classStudents.forEach((st) => {
      updated[st.id] = scoreValue;
    });
    setDateScores(updated);
  };

  // Save per-date assessments into dailyScores AND update cumulative subject recap
  const handleSaveDateAssessment = () => {
    const dateRecordsToSave: DailyScoreRecord[] = classStudents.map((st) => ({
      id: `DSC_${st.id}_${selectedSubjectCode}_${selectedDate}_${assessmentType}`,
      studentId: st.id,
      studentName: st.name,
      classId: selectedClass,
      subjectCode: selectedSubjectCode,
      assessmentType,
      date: selectedDate,
      score: dateScores[st.id] || 0,
      title: assessmentTitle,
    }));

    // 1. Save to dailyScores
    saveDailyScoreBatch(dateRecordsToSave);

    // 2. Update cumulative subject grade recap
    const batchList: Partial<StudentGrade>[] = classStudents.map((st) => {
      const existingGrade = grades.find(
        (g) => g.studentId === st.id && g.subjectCode === selectedSubjectCode
      );
      const currentScores = existingGrade?.scores || {
        tugas: 0,
        kuis: 0,
        praktik: 0,
        proyek: 0,
        ph: 0,
        pts: 0,
        pas: 0,
      };

      const updatedScores = {
        ...currentScores,
        [assessmentType]: dateScores[st.id] || 0,
      };

      return {
        studentId: st.id,
        studentName: st.name,
        classId: selectedClass,
        subjectCode: selectedSubjectCode,
        subjectName: currentSubject?.name || selectedSubjectCode,
        teacherCode: teacherProfile.teacherCode || currentUser?.teacherCode || currentUser?.username || '',
        academicYear: settings.activeAcademicYear,
        semester: settings.activeSemester,
        scores: updatedScores,
      };
    });

    saveBatchGrades(batchList);

    setSaveMessage(
      `Nilai ${assessmentLabels[assessmentType]} tanggal ${selectedDate} berhasil disimpan dan otomatis disinkronkan ke Rekap Nilai Mapel!`
    );
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 4500);
  };

  // Calculate final score
  const calculateFinal = (sc: any) => {
    if (!sc) return 0;
    return Math.round(
      (sc.tugas || 0) * 0.15 +
      (sc.kuis || 0) * 0.10 +
      (sc.praktik || 0) * 0.15 +
      (sc.proyek || 0) * 0.15 +
      (sc.ph || 0) * 0.15 +
      (sc.pts || 0) * 0.15 +
      (sc.pas || 0) * 0.15
    );
  };

  const handleExport = async () => {
    const data = classStudents.map((st, idx) => {
      const sc = rekapScores[st.id] || { tugas: 0, kuis: 0, praktik: 0, proyek: 0, ph: 0, pts: 0, pas: 0 };
      const finalScore = calculateFinal(sc);
      let letter = 'C';
      if (finalScore >= 90) letter = 'A';
      else if (finalScore >= 80) letter = 'B';
      else if (finalScore >= 70) letter = 'C';
      else letter = 'D';

      return {
        no: idx + 1,
        nis: st.nis,
        nisn: st.nisn,
        nama: st.name,
        kelas: st.classId,
        mapel: currentSubject?.name || selectedSubjectCode,
        tugas: sc.tugas,
        kuis: sc.kuis,
        praktik: sc.praktik,
        proyek: sc.proyek,
        ph: sc.ph,
        pts: sc.pts,
        pas: sc.pas,
        nilaiAkhir: finalScore,
        predikat: letter,
        ketuntasan: finalScore >= kkm ? 'Tuntas' : 'Belum Tuntas',
      };
    });

    const tuntasCount = data.filter((r) => r.nilaiAkhir >= kkm).length;
    const avgClass =
      data.length > 0
        ? (data.reduce((sum, r) => sum + r.nilaiAkhir, 0) / data.length).toFixed(1)
        : '0';

    await exportOfficialStyledExcel({
      settings,
      sheetName: `Nilai ${selectedSubjectCode}`,
      filename: `Rekap_Nilai_${selectedClass}_${selectedSubjectCode}_${new Date().toISOString().slice(0, 10)}.xlsx`,
      documentTitle: `REKAPITULASI NILAI MATA PELAJARAN — ${(currentSubject?.name || selectedSubjectCode).toUpperCase()}`,
      metaRows: [
        { label: 'Mata Pelajaran', value: `${currentSubject?.name || selectedSubjectCode} (${selectedSubjectCode})` },
        { label: 'Rombongan Belajar', value: `Kelas ${selectedClass}` },
        { label: 'Guru Pengampu', value: teacherProfile.teacherName || currentUser?.name || '-' },
        { label: 'Tahun Pelajaran', value: `${settings.activeAcademicYear} — Semester ${settings.activeSemester}` },
      ],
      summaryText: `Ringkasan Nilai Kelas ${selectedClass}: ${data.length} Siswa · Rata-Rata Kelas: ${avgClass} · Ketuntasan (KKM ${kkm}): ${tuntasCount} Siswa`,
      theme: 'navy',
      orientation: 'landscape',
      columns: [
        { header: 'No', key: 'no', width: 5, align: 'center' },
        { header: 'NIS', key: 'nis', width: 12, align: 'center' },
        { header: 'NISN', key: 'nisn', width: 14, align: 'center' },
        { header: 'Nama Peserta Didik', key: 'nama', width: 26, align: 'left', bold: true },
        { header: 'Kelas', key: 'kelas', width: 8, align: 'center' },
        { header: 'Mata Pelajaran', key: 'mapel', width: 20, align: 'left' },
        { header: 'Tugas (15%)', key: 'tugas', width: 10, align: 'center' },
        { header: 'Kuis (10%)', key: 'kuis', width: 10, align: 'center' },
        { header: 'Praktik (15%)', key: 'praktik', width: 11, align: 'center' },
        { header: 'Proyek (15%)', key: 'proyek', width: 11, align: 'center' },
        { header: 'PH (15%)', key: 'ph', width: 9, align: 'center' },
        { header: 'PTS (15%)', key: 'pts', width: 9, align: 'center' },
        { header: 'PAS (15%)', key: 'pas', width: 9, align: 'center' },
        { header: 'Nilai Akhir', key: 'nilaiAkhir', width: 11, align: 'center', bold: true },
        { header: 'Predikat', key: 'predikat', width: 10, align: 'center', bold: true },
        { header: 'Ketuntasan', key: 'ketuntasan', width: 14, align: 'center', bold: true },
      ],
      rows: data,
      signature: {
        rightTitle: 'Guru Mata Pelajaran',
        rightName: teacherProfile.teacherName || currentUser?.name || 'Guru Pengampu',
        rightNip: teacherProfile.teacher?.nip || '-',
      },
    });
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            Penilaian Hasil Belajar Peserta Didik
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Input asesmen berbasis tanggal pelaksanaan KBM dengan sinkronisasi otomatis ke rekap leger nilai
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab('per_date')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'per_date'
                ? 'bg-blue-700 text-white shadow-2xs'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Input Nilai Per Tanggal</span>
          </button>

          <button
            onClick={() => setActiveTab('rekap')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'rekap'
                ? 'bg-blue-700 text-white shadow-2xs'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Rekap Nilai Mapel</span>
          </button>
        </div>
      </div>

      {/* Global Filter: Rombel & Mapel */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Rombel / Kelas</label>
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-xs font-bold text-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-600"
            >
              {availableClasses.map((c) => {
                const count = activeSubjectReligion
                  ? filterStudentsForSubjectClass(students, c.classId, activeSubjectReligion).length
                  : c.studentCount;
                return (
                  <option key={c.classId} value={c.classId}>
                    {c.classId} ({count} Siswa{activeSubjectReligion ? ` ${activeSubjectReligion}` : ''})
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Mata Pelajaran</label>
            <select
              value={selectedSubjectCode}
              onChange={(e) => setSelectedSubjectCode(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-600"
            >
              {availableSubjects.map((s) => (
                <option key={s.code} value={s.code}>
                  [{s.code}] {s.name} · {s.hoursPerWeek} JP/Minggu
                </option>
              ))}
            </select>
          </div>
        </div>

        {activeTab === 'rekap' && (
          activeRole === 'admin_operator' ? (
            <button
              onClick={handleExport}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-slate-300" />
              <span>Ekspor Rekap Excel</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-semibold">
              <span>Terintegrasi ke Admin · Cetak Khusus Menu Admin</span>
            </div>
          )
        )}
      </div>

      {/* Automatic Religion Filter Banner */}
      {activeSubjectReligion && (
        <div
          className={`rounded-xl px-4 py-2.5 border text-xs flex items-center gap-2.5 ${
            classStudents.length > 0
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <Sparkles
            className={`w-4 h-4 shrink-0 ${
              classStudents.length > 0 ? 'text-emerald-600' : 'text-amber-600'
            }`}
          />
          <div>
            <strong>Filter Otomatis {RELIGION_SUBJECT_LABEL[activeSubjectReligion]}:</strong>{' '}
            {classStudents.length > 0 ? (
              <span>
                Menampilkan <strong>{classStudents.length} siswa</strong> beragama{' '}
                <strong>{activeSubjectReligion}</strong> pada Kelas <strong>{selectedClass}</strong>.
              </span>
            ) : (
              <span>
                Belum ada siswa beragama <strong>{activeSubjectReligion}</strong> yang tercatat pada rombel ini. Lengkapi kolom <strong>Agama</strong> di Data Master Siswa agar daftar siswa muncul otomatis.
              </span>
            )}
          </div>
        </div>
      )}

      {/* Success Notification */}
      {saveSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center gap-2 font-semibold shadow-2xs animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{saveMessage}</span>
        </div>
      )}

      {/* TAB 1: INPUT NILAI PER TANGGAL */}
      {activeTab === 'per_date' && (
        <div className="space-y-4">
          {/* Date & Assessment Type Configuration Card */}
          <div className="bg-gradient-to-r from-blue-50/70 via-slate-50 to-blue-50/40 border border-blue-200/80 rounded-xl p-4 shadow-xs space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-3">
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-blue-600" />
                  <span>Tanggal Penilaian (Sesuai Zona Jaringan)</span>
                </label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 bg-white font-mono font-semibold text-slate-900"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Jenis Asesmen
                </label>
                <select
                  value={assessmentType}
                  onChange={(e) => setAssessmentType(e.target.value as any)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 bg-white font-semibold text-slate-900"
                >
                  <option value="ph">Penilaian Harian (PH) / Formatif</option>
                  <option value="pts">Penilaian Tengah Semester (PTS)</option>
                  <option value="pas">Penilaian Akhir Semester (PAS / PAT)</option>
                  <option value="tugas">Tugas Terstruktur / Mandiri</option>
                  <option value="kuis">Kuis / Evaluasi Singkat</option>
                  <option value="praktik">Unjuk Kerja / Praktik</option>
                  <option value="proyek">Tugas Proyek / Portofolio</option>
                </select>
              </div>

              <div className="sm:col-span-5">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Judul / Lingkup Materi
                </label>
                <input
                  type="text"
                  value={assessmentTitle}
                  onChange={(e) => setAssessmentTitle(e.target.value)}
                  placeholder="Contoh: PH 1 Teks Deskripsi atau PTS Ganjil"
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600 bg-white text-slate-900"
                />
              </div>
            </div>

            {/* Explanatory Notice */}
            <div className="p-2.5 bg-white/90 border border-blue-200/60 rounded-lg flex items-start gap-2 text-[11px] text-slate-600 leading-relaxed">
              <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <strong>Aturan Nilai Per Tanggal:</strong> Ketika tanggal diklik/diubah, nilai pada formulir ini dimulai dari <strong>0</strong> jika belum pernah diinput pada tanggal tersebut. Seluruh akumulasi nilai yang diinput sebelumnya <strong>tetap tersimpan aman di Rekap Nilai Mapel</strong>.
              </div>
            </div>

            {/* Quick Actions & Save Button */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-blue-100">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-600 mr-1">Isi Cepat:</span>
                <button
                  type="button"
                  onClick={() => handleQuickFillDateScores(85)}
                  className="px-2.5 py-1 text-xs font-medium bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors"
                >
                  Semua 85
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickFillDateScores(80)}
                  className="px-2.5 py-1 text-xs font-medium bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors"
                >
                  Semua 80
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickFillDateScores(75)}
                  className="px-2.5 py-1 text-xs font-medium bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors"
                >
                  Semua 75 (KKM)
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickFillDateScores(0)}
                  className="px-2.5 py-1 text-xs font-medium text-slate-500 hover:text-slate-800 underline"
                >
                  Reset ke 0
                </button>
              </div>

              <button
                type="button"
                onClick={handleSaveDateAssessment}
                className="flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>Simpan Nilai Tanggal {selectedDate}</span>
              </button>
            </div>
          </div>

          {/* Student Scores Table for this Date */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">
                Input Nilai: {assessmentLabels[assessmentType]} · Tanggal {selectedDate} ({classStudents.length} Siswa)
              </span>
              <span className="text-[11px] text-slate-500 font-mono">
                Rentang nilai 0–100
              </span>
            </div>

            {/* Mobile View (< md): NO horizontal slide, pure vertical layout */}
            <div className="md:hidden divide-y divide-slate-200">
              {classStudents.map((st, idx) => {
                const score = dateScores[st.id] ?? 0;
                let badge = 'C';
                if (score >= 90) badge = 'A (Sangat Baik)';
                else if (score >= 80) badge = 'B (Baik)';
                else if (score >= 75) badge = 'C (Cukup)';
                else if (score > 0) badge = 'D (Kurang)';
                else badge = '-';

                return (
                  <div key={st.id} className="p-3.5 space-y-2.5 bg-white">
                    {/* Format Baris 1: Nama : */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Nama :
                        </span>
                        <div className="flex items-baseline gap-1.5 mt-0.5">
                          <span className="text-xs font-mono font-bold text-slate-500 shrink-0">
                            {idx + 1}.
                          </span>
                          <span className="text-sm font-bold text-slate-900 break-words leading-tight">
                            {st.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500 font-mono">
                          <span>NIS: <strong className="text-slate-700">{st.nis}</strong></span>
                          <span>·</span>
                          <span>{st.gender === 'L' ? 'Laki-laki' : 'Perempuan'}</span>
                        </div>
                      </div>

                      {/* Predikat & Status */}
                      <div className="text-right shrink-0">
                        <span
                          className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded ${
                            score >= 75
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : score > 0
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-slate-100 text-slate-500 border border-slate-200'
                          }`}
                        >
                          {badge}
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5">
                          {score === 0 ? 'Belum dinilai' : score >= 75 ? 'Tuntas' : 'Perlu Remedial'}
                        </span>
                      </div>
                    </div>

                    {/* Format Baris 2: Nilai : */}
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        Nilai ({assessmentType.toUpperCase()}) :
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={score === 0 ? '' : score}
                          placeholder="0"
                          onChange={(e) => handleDateScoreChange(st.id, e.target.value)}
                          className="w-24 text-center py-2 font-mono font-bold text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 bg-white text-slate-900 shadow-2xs"
                        />
                        <div className="flex items-center gap-1.5 flex-1">
                          <button
                            type="button"
                            onClick={() => handleDateScoreChange(st.id, 75)}
                            className="flex-1 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md transition-colors"
                          >
                            75
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDateScoreChange(st.id, 80)}
                            className="flex-1 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md transition-colors"
                          >
                            80
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDateScoreChange(st.id, 85)}
                            className="flex-1 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md transition-colors"
                          >
                            85
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDateScoreChange(st.id, 100)}
                            className="flex-1 py-1.5 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded-md transition-colors"
                          >
                            100
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop View (>= md): Standard table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/75 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                    <th className="py-2.5 px-3 w-12 text-center">No</th>
                    <th className="py-2.5 px-3 w-28">NIS</th>
                    <th className="py-2.5 px-4">Nama Peserta Didik</th>
                    <th className="py-2.5 px-3 w-24 text-center">Gender</th>
                    <th className="py-2.5 px-4 w-40 text-center font-bold text-blue-900 bg-blue-50/50">
                      Nilai ({assessmentType.toUpperCase()})
                    </th>
                    <th className="py-2.5 px-4 w-32 text-center">Predikat</th>
                    <th className="py-2.5 px-4 text-slate-500">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {classStudents.map((st, idx) => {
                    const score = dateScores[st.id] ?? 0;
                    let badge = 'C';
                    if (score >= 90) badge = 'A (Sangat Baik)';
                    else if (score >= 80) badge = 'B (Baik)';
                    else if (score >= 75) badge = 'C (Cukup)';
                    else if (score > 0) badge = 'D (Kurang)';
                    else badge = '-';

                    return (
                      <tr key={st.id} className="hover:bg-slate-50/80">
                        <td className="py-2 px-3 text-center font-mono text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-3 font-mono font-medium text-slate-700">
                          {st.nis}
                        </td>
                        <td className="py-2 px-4 font-semibold text-slate-900">
                          {st.name}
                        </td>
                        <td className="py-2 px-3 text-center text-slate-500 font-mono">
                          {st.gender}
                        </td>
                        <td className="py-2 px-4 text-center bg-blue-50/20">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={score === 0 ? '' : score}
                            placeholder="0"
                            onChange={(e) => handleDateScoreChange(st.id, e.target.value)}
                            className="w-24 text-center py-1 font-mono font-bold text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 bg-white text-slate-900"
                          />
                        </td>
                        <td className="py-2 px-4 text-center">
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                              score >= 75
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : score > 0
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : 'text-slate-400'
                            }`}
                          >
                            {badge}
                          </span>
                        </td>
                        <td className="py-2 px-4 text-slate-500 text-[11px]">
                          {score === 0 ? 'Belum dimasukkan / nilai 0' : score >= 75 ? 'Tuntas' : 'Perlu Remedial'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: REKAP NILAI AKUMULATIF MAPEL */}
      {activeTab === 'rekap' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs space-y-4 p-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Rekapitulasi Nilai Kumulatif Kelas {selectedClass} - {currentSubject?.name}
            </h3>
            <p className="text-xs text-slate-500">
              Seluruh asesmen (Tugas, Kuis, Praktik, Proyek, PH, PTS, PAS) yang tersimpan permanen di sistem
            </p>
          </div>

          {/* Mobile View (< md): NO horizontal slide, pure vertical layout */}
          <div className="md:hidden divide-y divide-slate-200 border-t border-slate-100">
            {classStudents.map((st, idx) => {
              const sc = rekapScores[st.id] || { tugas: 0, kuis: 0, praktik: 0, proyek: 0, ph: 0, pts: 0, pas: 0 };
              const finalScore = calculateFinal(sc);
              let letter = 'C';
              if (finalScore >= 90) letter = 'A';
              else if (finalScore >= 80) letter = 'B';
              else if (finalScore >= 70) letter = 'C';
              else letter = 'D';

              return (
                <div key={st.id} className="p-3.5 space-y-3 bg-white">
                  {/* Format Baris 1: Nama : */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Nama :
                      </span>
                      <div className="flex items-baseline gap-1.5 mt-0.5">
                        <span className="text-xs font-mono font-bold text-slate-500 shrink-0">
                          {idx + 1}.
                        </span>
                        <span className="text-sm font-bold text-slate-900 break-words leading-tight">
                          {st.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono mt-1">
                        NIS: <strong className="text-slate-700">{st.nis}</strong>
                      </div>
                    </div>

                    {/* Nilai Akhir highlight card */}
                    <div className="text-right shrink-0 bg-blue-50/80 border border-blue-200 rounded-lg px-2.5 py-1.5">
                      <span className="text-[10px] uppercase font-bold text-blue-600 block">Nilai Akhir</span>
                      <div className="flex items-baseline justify-end gap-1 font-mono font-bold">
                        <span className="text-lg text-blue-950">{finalScore}</span>
                        <span className="text-xs text-blue-700 font-sans">({letter})</span>
                      </div>
                      <span
                        className={`inline-block text-[10px] font-semibold px-1.5 py-0.2 rounded-full ${
                          finalScore >= kkm
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {finalScore >= kkm ? 'Tuntas' : 'Belum Tuntas'}
                      </span>
                    </div>
                  </div>

                  {/* Breakdown Nilai Grid (Fits 100% of mobile width, no horizontal scroll) */}
                  <div className="bg-slate-50 border border-slate-200/90 rounded-lg p-2.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                      Rincian Komponen Nilai :
                    </span>
                    <div className="grid grid-cols-4 gap-2 text-center text-xs">
                      <div className="bg-white p-1.5 rounded border border-slate-200">
                        <span className="block text-[10px] text-slate-400">Tugas (15%)</span>
                        <span className="font-mono font-bold text-slate-800">{sc.tugas}</span>
                      </div>
                      <div className="bg-white p-1.5 rounded border border-slate-200">
                        <span className="block text-[10px] text-slate-400">Kuis (10%)</span>
                        <span className="font-mono font-bold text-slate-800">{sc.kuis}</span>
                      </div>
                      <div className="bg-white p-1.5 rounded border border-slate-200">
                        <span className="block text-[10px] text-slate-400">Praktik (15%)</span>
                        <span className="font-mono font-bold text-slate-800">{sc.praktik}</span>
                      </div>
                      <div className="bg-white p-1.5 rounded border border-slate-200">
                        <span className="block text-[10px] text-slate-400">Proyek (15%)</span>
                        <span className="font-mono font-bold text-slate-800">{sc.proyek}</span>
                      </div>
                      <div className="bg-blue-50/60 p-1.5 rounded border border-blue-200">
                        <span className="block text-[10px] text-blue-600 font-semibold">PH (15%)</span>
                        <span className="font-mono font-bold text-blue-800">{sc.ph}</span>
                      </div>
                      <div className="bg-indigo-50/60 p-1.5 rounded border border-indigo-200">
                        <span className="block text-[10px] text-indigo-600 font-semibold">PTS (15%)</span>
                        <span className="font-mono font-bold text-indigo-800">{sc.pts}</span>
                      </div>
                      <div className="bg-purple-50/60 p-1.5 rounded border border-purple-200">
                        <span className="block text-[10px] text-purple-600 font-semibold">PAS (15%)</span>
                        <span className="font-mono font-bold text-purple-800">{sc.pas}</span>
                      </div>
                      <div className="bg-emerald-50 p-1.5 rounded border border-emerald-200">
                        <span className="block text-[10px] text-emerald-700 font-semibold">KKM</span>
                        <span className="font-mono font-bold text-emerald-800">{kkm}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop View (>= md): Standard table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100/75 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                  <th className="py-2.5 px-2 w-10 text-center">No</th>
                  <th className="py-2.5 px-3 w-20">NIS</th>
                  <th className="py-2.5 px-3">Nama Siswa</th>
                  <th className="py-2.5 px-2 text-center">Tugas (15%)</th>
                  <th className="py-2.5 px-2 text-center">Kuis (10%)</th>
                  <th className="py-2.5 px-2 text-center">Praktik (15%)</th>
                  <th className="py-2.5 px-2 text-center">Proyek (15%)</th>
                  <th className="py-2.5 px-2 text-center">PH (15%)</th>
                  <th className="py-2.5 px-2 text-center">PTS (15%)</th>
                  <th className="py-2.5 px-2 text-center">PAS (15%)</th>
                  <th className="py-2.5 px-2 text-center bg-blue-50 font-bold text-blue-900">Nilai Akhir</th>
                  <th className="py-2.5 px-2 text-center">Predikat</th>
                  <th className="py-2.5 px-2 text-center">Ketuntasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classStudents.map((st, idx) => {
                  const sc = rekapScores[st.id] || { tugas: 0, kuis: 0, praktik: 0, proyek: 0, ph: 0, pts: 0, pas: 0 };
                  const finalScore = calculateFinal(sc);
                  let letter = 'C';
                  if (finalScore >= 90) letter = 'A';
                  else if (finalScore >= 80) letter = 'B';
                  else if (finalScore >= 70) letter = 'C';
                  else letter = 'D';

                  return (
                    <tr key={st.id} className="hover:bg-slate-50/80">
                      <td className="py-2 px-2 text-center font-mono text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-700">
                        {st.nis}
                      </td>
                      <td className="py-2 px-3 font-semibold text-slate-900">
                        {st.name}
                      </td>
                      <td className="py-2 px-2 text-center font-mono">{sc.tugas}</td>
                      <td className="py-2 px-2 text-center font-mono">{sc.kuis}</td>
                      <td className="py-2 px-2 text-center font-mono">{sc.praktik}</td>
                      <td className="py-2 px-2 text-center font-mono">{sc.proyek}</td>
                      <td className="py-2 px-2 text-center font-mono font-semibold text-blue-700">{sc.ph}</td>
                      <td className="py-2 px-2 text-center font-mono font-semibold text-indigo-700">{sc.pts}</td>
                      <td className="py-2 px-2 text-center font-mono font-semibold text-purple-700">{sc.pas}</td>
                      <td className="py-2 px-2 text-center font-mono font-bold text-blue-950 bg-blue-50/50">
                        {finalScore}
                      </td>
                      <td className="py-2 px-2 text-center font-bold">
                        {letter}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            finalScore >= kkm
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {finalScore >= kkm ? 'Tuntas' : 'Belum Tuntas'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
