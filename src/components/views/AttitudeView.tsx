import React, { useState, useMemo, useEffect } from 'react';
import { Sparkles, Plus, X, Info } from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { useAuth } from '../../context/AuthContext';
import {
  getTeacherSchedules,
  getTeacherTaughtClasses,
  resolveTeacherProfile,
} from '../../utils/teacherScheduleHelper';
import {
  detectTeacherReligion,
  getEffectiveTeacherClassIds,
  filterStudentsForSubjectClass,
} from '../../utils/religionHelper';

export const AttitudeView: React.FC = () => {
  const { students, teachers, classes, schedules, attitudes, saveAttitude } = useSchool();
  const { currentUser, activeRole } = useAuth();

  const teacherProfile = useMemo(() => resolveTeacherProfile(currentUser, teachers), [currentUser, teachers]);

  const teacherSchedules = useMemo(
    () => (activeRole === 'guru_mapel' ? getTeacherSchedules(schedules, currentUser, teachers) : []),
    [activeRole, schedules, currentUser, teachers]
  );

  const teacherReligion = useMemo(
    () =>
      activeRole === 'guru_mapel'
        ? detectTeacherReligion(teacherProfile.subject || currentUser?.subject, teacherSchedules)
        : null,
    [activeRole, teacherProfile.subject, currentUser?.subject, teacherSchedules]
  );

  const taughtClassIds = useMemo(() => {
    if (activeRole !== 'guru_mapel') return [];
    const scheduled = getTeacherTaughtClasses(schedules, currentUser, teachers);
    return getEffectiveTeacherClassIds({
      scheduledClassIds: scheduled,
      teacherReligion,
      students,
      classes,
    });
  }, [activeRole, schedules, currentUser, teachers, teacherReligion, students, classes]);

  const availableClasses = useMemo(() => {
    if (activeRole === 'guru_mapel') {
      const set = new Set(taughtClassIds.map((c) => c.toUpperCase()));
      return classes.filter((c) => set.has(c.classId.toUpperCase()));
    }
    return classes;
  }, [activeRole, classes, taughtClassIds]);

  // Lock strictly to homeroom class for Wali Kelas (no fake '7A' fallback)
  const walasClassId = useMemo(() => {
    const matched =
      classes.find((c) => c.classId === currentUser?.classId) ||
      classes.find(
        (c) =>
          (teacherProfile.teacherCode && c.homeroomTeacherId === teacherProfile.teacherCode) ||
          (teacherProfile.teacher?.id && c.homeroomTeacherId === teacherProfile.teacher.id) ||
          (teacherProfile.teacherName && c.homeroomTeacherName === teacherProfile.teacherName)
      ) ||
      (teacherProfile.teacher?.classId
        ? classes.find((c) => c.classId === teacherProfile.teacher?.classId)
        : undefined);
    return matched?.classId || '';
  }, [currentUser, classes, teacherProfile]);

  const defaultClass = activeRole === 'wali_kelas' ? walasClassId : (availableClasses[0]?.classId || '');
  const [selectedClass, setSelectedClass] = useState<string>(defaultClass);
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    if (activeRole === 'wali_kelas') {
      if (selectedClass !== walasClassId) setSelectedClass(walasClassId);
    } else if (availableClasses.length === 0) {
      if (selectedClass !== '') setSelectedClass('');
    } else if (!availableClasses.some((c) => c.classId === selectedClass)) {
      setSelectedClass(availableClasses[0].classId);
    }
  }, [activeRole, walasClassId, selectedClass, availableClasses]);

  const classStudents = useMemo(
    () =>
      selectedClass
        ? filterStudentsForSubjectClass(
            students,
            selectedClass,
            activeRole === 'guru_mapel' ? teacherReligion : null
          )
        : [],
    [selectedClass, students, activeRole, teacherReligion]
  );
  const classStudentIdSet = useMemo(() => new Set(classStudents.map((s) => s.id)), [classStudents]);
  const classAttitudes = useMemo(
    () =>
      selectedClass
        ? attitudes.filter(
            (a) =>
              a.classId === selectedClass &&
              (activeRole === 'guru_mapel' && teacherReligion
                ? classStudentIdSet.has(a.studentId)
                : true)
          )
        : [],
    [selectedClass, attitudes, activeRole, teacherReligion, classStudentIdSet]
  );

  const [formData, setFormData] = useState({
    studentId: '',
    discipline: 'A' as 'A' | 'B' | 'C' | 'D',
    responsibility: 'A' as 'A' | 'B' | 'C' | 'D',
    honesty: 'A' as 'A' | 'B' | 'C' | 'D',
    cooperation: 'A' as 'A' | 'B' | 'C' | 'D',
    politeness: 'A' as 'A' | 'B' | 'C' | 'D',
    care: 'A' as 'A' | 'B' | 'C' | 'D',
    activeness: 'A' as 'A' | 'B' | 'C' | 'D',
    notes: '',
    recommendation: '',
  });

  const handleOpenAdd = (studentId?: string) => {
    const targetId = studentId || classStudents[0]?.id || '';
    const existing = classAttitudes.find((a) => a.studentId === targetId);
    setFormData({
      studentId: targetId,
      discipline: existing?.discipline || 'B',
      responsibility: existing?.responsibility || 'B',
      honesty: existing?.honesty || 'B',
      cooperation: existing?.cooperation || 'B',
      politeness: existing?.politeness || 'B',
      care: existing?.care || 'B',
      activeness: existing?.activeness || 'B',
      notes: existing?.notes || '',
      recommendation: existing?.recommendation || '',
    });
    setIsModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const st = students.find((s) => s.id === formData.studentId);
    if (!st) return;

    saveAttitude({
      studentId: st.id,
      studentName: st.name,
      classId: st.classId,
      evaluatorId: teacherProfile.teacherCode || currentUser?.username || currentUser?.id || 'SYS',
      evaluatorName: currentUser?.name || 'Guru Penilai',
      evaluatorRole: activeRole === 'wali_kelas' ? 'Wali Kelas' : 'Guru Mapel',
      date: new Date().toISOString().slice(0, 10),
      discipline: formData.discipline,
      responsibility: formData.responsibility,
      honesty: formData.honesty,
      cooperation: formData.cooperation,
      politeness: formData.politeness,
      care: formData.care,
      activeness: formData.activeness,
      notes: formData.notes,
      recommendation: formData.recommendation,
    });

    setIsModalOpen(false);
  };

  if (activeRole === 'wali_kelas' && !walasClassId) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-amber-900 space-y-2">
        <div className="flex items-center gap-2 font-bold text-sm">
          <Info className="w-5 h-5 text-amber-600 shrink-0" />
          <span>Belum Ada Kelas Binaan Ditugaskan</span>
        </div>
        <p className="text-xs text-amber-800 leading-relaxed">
          Akun <strong>{currentUser?.name}</strong> belum terhubung ke rombongan belajar mana pun. Hubungi Admin Operator untuk menetapkan kelas perwalian Anda.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            Penilaian Perkembangan Sikap & Budi Pekerti
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Evaluasi 7 aspek karakter profil pelajar Pancasila (Disiplin, Tanggung Jawab, Kejujuran, Kerja Sama, Kesantunan, Kepedulian, Keaktifan)
          </p>
        </div>

        <button
          onClick={() => handleOpenAdd()}
          disabled={classStudents.length === 0}
          className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Beri Penilaian Sikap</span>
        </button>
      </div>

      {/* Class Selector Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {activeRole === 'wali_kelas' ? (
            <div className="bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-900 flex items-center gap-2">
              <span className="text-[11px] uppercase tracking-wider text-blue-600 font-bold">Kelas Binaan Anda:</span>
              <span className="bg-blue-600 text-white font-mono font-bold px-2 py-0.5 rounded text-xs">{walasClassId}</span>
              <span className="text-slate-500 font-normal">({classStudents.length} Siswa)</span>
            </div>
          ) : (
            <>
              <span className="text-xs font-semibold text-slate-600">Rombel / Kelas:</span>
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-xs font-bold text-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-600"
              >
                {availableClasses.map((c) => {
                  const count =
                    activeRole === 'guru_mapel' && teacherReligion
                      ? filterStudentsForSubjectClass(students, c.classId, teacherReligion).length
                      : c.studentCount;
                  return (
                    <option key={c.classId} value={c.classId}>
                      {c.classId} ({count} Siswa{activeRole === 'guru_mapel' && teacherReligion ? ` ${teacherReligion}` : ''})
                    </option>
                  );
                })}
              </select>
            </>
          )}
        </div>

        <span className="text-[11px] text-slate-500 font-mono">
          Predikat: A (Sangat Baik) · B (Baik) · C (Cukup) · D (Perlu Pembinaan)
        </span>
      </div>

      {/* Student List with Attitude Status */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-800">
            Daftar Siswa Kelas {selectedClass} & Catatan Evaluasi Karakter
          </span>
          <span className="text-[11px] text-slate-500 font-mono">
            {classAttitudes.length} / {classStudents.length} Siswa Sudah Dinilai
          </span>
        </div>

        {/* Mobile Vertical Cards (Zero horizontal scroll) */}
        <div className="block md:hidden divide-y divide-slate-100">
          {classStudents.map((st, idx) => {
            const att = classAttitudes.find((a) => a.studentId === st.id);
            return (
              <div key={st.id} className="p-3.5 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 block">
                      {idx + 1}. {st.name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">NIS: {st.nis}</span>
                  </div>
                  <button
                    onClick={() => handleOpenAdd(st.id)}
                    className="shrink-0 px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-md font-semibold text-[11px] cursor-pointer"
                  >
                    {att ? 'Ubah' : 'Nilai'}
                  </button>
                </div>

                {att ? (
                  <>
                    <div className="grid grid-cols-4 gap-1 text-center font-mono text-[10px]">
                      <div className="bg-slate-50 border border-slate-100 py-1 rounded">Dis: <strong>{att.discipline}</strong></div>
                      <div className="bg-slate-50 border border-slate-100 py-1 rounded">Tgj: <strong>{att.responsibility}</strong></div>
                      <div className="bg-slate-50 border border-slate-100 py-1 rounded">Jjr: <strong>{att.honesty}</strong></div>
                      <div className="bg-slate-50 border border-slate-100 py-1 rounded">Kjs: <strong>{att.cooperation}</strong></div>
                      <div className="bg-slate-50 border border-slate-100 py-1 rounded">Snt: <strong>{att.politeness}</strong></div>
                      <div className="bg-slate-50 border border-slate-100 py-1 rounded">Pdl: <strong>{att.care}</strong></div>
                      <div className="bg-slate-50 border border-slate-100 py-1 rounded">Akt: <strong>{att.activeness}</strong></div>
                    </div>
                    <p className="text-[11px] text-slate-600 bg-slate-50 rounded p-2 border border-slate-100">
                      {att.notes}
                    </p>
                  </>
                ) : (
                  <p className="text-[11px] text-slate-400 italic">Belum ada evaluasi sikap untuk siswa ini.</p>
                )}
              </div>
            );
          })}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                <th className="py-2.5 px-3 w-10 text-center">No</th>
                <th className="py-2.5 px-3 w-20">NIS</th>
                <th className="py-2.5 px-4 min-w-[160px]">Nama Siswa</th>
                <th className="py-2.5 px-2 text-center w-14">Disiplin</th>
                <th className="py-2.5 px-2 text-center w-14">Tgjawab</th>
                <th className="py-2.5 px-2 text-center w-14">Jujur</th>
                <th className="py-2.5 px-2 text-center w-14">Kerjasama</th>
                <th className="py-2.5 px-2 text-center w-14">Santun</th>
                <th className="py-2.5 px-2 text-center w-14">Peduli</th>
                <th className="py-2.5 px-2 text-center w-14">Aktif</th>
                <th className="py-2.5 px-4 min-w-[200px]">Catatan Perkembangan</th>
                <th className="py-2.5 px-3 text-right w-16">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {classStudents.map((st, idx) => {
                const att = classAttitudes.find((a) => a.studentId === st.id);

                return (
                  <tr key={st.id} className="hover:bg-slate-50/80">
                    <td className="py-2 px-3 text-center font-mono text-slate-400">{idx + 1}</td>
                    <td className="py-2 px-3 font-mono font-medium text-slate-600">{st.nis}</td>
                    <td className="py-2 px-4 font-semibold text-slate-900 truncate max-w-[180px]">{st.name}</td>

                    <td className="py-2 px-2 text-center font-bold text-slate-800">{att ? att.discipline : <span className="text-slate-300">-</span>}</td>
                    <td className="py-2 px-2 text-center font-bold text-slate-800">{att ? att.responsibility : <span className="text-slate-300">-</span>}</td>
                    <td className="py-2 px-2 text-center font-bold text-slate-800">{att ? att.honesty : <span className="text-slate-300">-</span>}</td>
                    <td className="py-2 px-2 text-center font-bold text-slate-800">{att ? att.cooperation : <span className="text-slate-300">-</span>}</td>
                    <td className="py-2 px-2 text-center font-bold text-slate-800">{att ? att.politeness : <span className="text-slate-300">-</span>}</td>
                    <td className="py-2 px-2 text-center font-bold text-slate-800">{att ? att.care : <span className="text-slate-300">-</span>}</td>
                    <td className="py-2 px-2 text-center font-bold text-slate-800">{att ? att.activeness : <span className="text-slate-300">-</span>}</td>

                    <td className="py-2 px-4 text-slate-600 text-[11px] truncate max-w-[240px]">
                      {att ? att.notes : <span className="text-slate-400 italic">Belum dinilai</span>}
                    </td>

                    <td className="py-2 px-3 text-right">
                      <button
                        onClick={() => handleOpenAdd(st.id)}
                        className="text-blue-600 hover:underline font-semibold text-[11px] cursor-pointer"
                      >
                        {att ? 'Ubah' : 'Nilai'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Penilaian Sikap */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-lg w-full p-5 sm:p-6 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600" />
                <span>Form Penilaian Sikap & Karakter</span>
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Pilih Siswa</label>
                <select
                  value={formData.studentId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const existing = classAttitudes.find((a) => a.studentId === nextId);
                    setFormData({
                      studentId: nextId,
                      discipline: existing?.discipline || 'B',
                      responsibility: existing?.responsibility || 'B',
                      honesty: existing?.honesty || 'B',
                      cooperation: existing?.cooperation || 'B',
                      politeness: existing?.politeness || 'B',
                      care: existing?.care || 'B',
                      activeness: existing?.activeness || 'B',
                      notes: existing?.notes || '',
                      recommendation: existing?.recommendation || '',
                    });
                  }}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-900 font-semibold"
                >
                  {classStudents.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} (NIS: {st.nis})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {[
                  { key: 'discipline', label: 'Disiplin' },
                  { key: 'responsibility', label: 'Tanggung Jawab' },
                  { key: 'honesty', label: 'Kejujuran' },
                  { key: 'cooperation', label: 'Kerja Sama' },
                  { key: 'politeness', label: 'Kesantunan' },
                  { key: 'care', label: 'Kepedulian' },
                  { key: 'activeness', label: 'Keaktifan' },
                ].map((item) => (
                  <div key={item.key} className="bg-slate-50 p-2 rounded-lg border border-slate-200 text-center">
                    <label className="block text-[10px] font-semibold text-slate-600 truncate mb-1">
                      {item.label}
                    </label>
                    <select
                      value={(formData as any)[item.key]}
                      onChange={(e) => setFormData({ ...formData, [item.key]: e.target.value })}
                      className="w-full text-center font-bold text-blue-700 bg-white border border-slate-200 rounded py-0.5 text-xs"
                    >
                      <option value="A">A (Sangat Baik)</option>
                      <option value="B">B (Baik)</option>
                      <option value="C">C (Cukup)</option>
                      <option value="D">D (Kurang)</option>
                    </select>
                  </div>
                ))}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Catatan Deskripsi Perkembangan Sikap</label>
                <textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  rows={2}
                  required
                  placeholder="Deskripsi positif dan perilaku yang tampak..."
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Rekomendasi Tindak Lanjut</label>
                <input
                  type="text"
                  value={formData.recommendation}
                  onChange={(e) => setFormData({ ...formData, recommendation: e.target.value })}
                  placeholder="Contoh: Diikutsertakan dalam kepengurusan OSIS"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 mt-4">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg font-semibold transition-colors shadow-2xs cursor-pointer"
                >
                  Simpan Evaluasi Sikap
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
