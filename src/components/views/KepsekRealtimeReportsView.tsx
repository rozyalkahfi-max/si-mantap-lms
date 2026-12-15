import React, { useState, useMemo, useEffect } from 'react';
import {
  FileText,
  Clock,
  CheckCircle2,
  AlertTriangle,
  HeartHandshake,
  BookOpen,
  GraduationCap,
  Search,
  Eye,
  X,
  Lock,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import {
  formatClockHHMM,
  getExpiredMissedSchedules,
  getLocalISODate,
} from '../../utils/attendanceDeadlineHelper';
import { isWalasDailySession } from '../../utils/attendancePolicyHelper';

interface RealtimeReportItem {
  id: string;
  sourceType: 'tidak_ada_data' | 'guru_mapel' | 'wali_kelas' | 'guru_bk' | 'pelanggaran';
  senderName: string;
  senderRoleTitle: string;
  senderCode?: string;
  targetClass?: string;
  targetStudent?: string;
  timestamp: string;
  title: string;
  summary: string;
  details: string;
  points?: number;
  status: 'Baru Masuk' | 'Terpantau Kepsek' | 'Ditindaklanjuti';
  urgency: 'Normal' | 'Perhatian' | 'Prioritas Tinggi';
}

export const KepsekRealtimeReportsView: React.FC = () => {
  const {
    schedules,
    attendanceSessions,
    violations,
    counselingRecords,
    attitudes,
    classes,
  } = useSchool();

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);

  const todayISO = getLocalISODate(now);
  const currentClockLabel = formatClockHHMM(now);

  const [activeTab, setActiveTab] = useState<
    'all' | 'tidak_ada_data' | 'guru_mapel' | 'wali_kelas' | 'guru_bk' | 'pelanggaran'
  >('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedReport, setSelectedReport] = useState<RealtimeReportItem | null>(null);

  // Compile real-time incoming reports strictly from live system records
  const incomingReports = useMemo(() => {
    const list: RealtimeReportItem[] = [];

    // 0. HIGH-PRIORITY LIVE ALERTS: Expired unsubmitted lesson attendance ("TIDAK ADA DATA")
    const missedToday = getExpiredMissedSchedules(schedules, attendanceSessions, todayISO, now);
    missedToday.forEach(({ schedule: sch, evaluation: ev }) => {
      list.push({
        id: `REP_MISSED_${todayISO}_${sch.id}`,
        sourceType: 'tidak_ada_data',
        senderName: sch.teacherName,
        senderRoleTitle: 'TIDAK ADA DATA · Lewat Jam',
        senderCode: sch.teacherCode,
        targetClass: sch.classId,
        timestamp: `${todayISO} (Batas ${ev.endTime} WIB)`,
        title: `Absensi Tidak Terinput (TIDAK ADA DATA): ${sch.subjectName} (Kelas ${sch.classId})`,
        summary: `Sesi ${sch.periodDisplay} (${ev.startTime} - ${ev.endTime} WIB) telah berakhir tanpa input presensi dari ${sch.teacherName}. Data absensi kelas terbaca TIDAK ADA DATA.`,
        details: `PERINGATAN OTOMATIS SISTEM PRESENSI:\n\n• Kelas / Mapel: Kelas ${sch.classId} — ${sch.subjectName}\n• Guru Pengampu: ${sch.teacherName}${sch.teacherCode ? ` (Kode: ${sch.teacherCode})` : ''}\n• Jadwal Sesi: ${sch.periodDisplay} (${ev.startTime} - ${ev.endTime} WIB)\n• Status Akun Guru: Input presensi terkunci otomatis karena melewati jam pelajaran sesuai jam aplikasi.\n• Status Data Absensi Kelas: TIDAK ADA DATA (Terpantau Kepala Sekolah).`,
        status: 'Terpantau Kepsek',
        urgency: 'Prioritas Tinggi',
      });
    });

    // 1. Reports from Wali Kelas (Absensi Harian Resmi) & Guru Mapel (Jurnal KBM)
    attendanceSessions.forEach((ses) => {
      let hadir = 0;
      let sakit = 0;
      let izin = 0;
      let alpa = 0;
      Object.values(ses.records).forEach((st) => {
        if (st === 'Hadir') hadir++;
        else if (st === 'Sakit') sakit++;
        else if (st === 'Izin') izin++;
        else if (st === 'Alpa') alpa++;
      });

      const submittedLabel = ses.submittedAt
        ? `${ses.date} ${new Date(ses.submittedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`
        : ses.date;

      if (isWalasDailySession(ses)) {
        list.push({
          id: `REP_WALAS_ATT_${ses.id}`,
          sourceType: 'wali_kelas',
          senderName: ses.teacherName,
          senderRoleTitle: `Wali Kelas ${ses.classId}`,
          senderCode: ses.teacherCode,
          targetClass: ses.classId,
          timestamp: submittedLabel,
          title: `Absensi Harian Wali Kelas: Kelas ${ses.classId}`,
          summary: `${ses.subjectName} · ${hadir} Hadir, ${sakit} Sakit, ${izin} Izin, ${alpa} Tanpa Keterangan (Alpa).`,
          details: `Wali Kelas ${ses.teacherName} menyimpan absensi resmi harian Kelas ${ses.classId} (${ses.subjectName}).\nRincian: ${hadir} Hadir, ${sakit} Sakit, ${izin} Izin, ${alpa} Alpa.${ses.notes ? `\nCatatan: ${ses.notes}` : ''}`,
          status: 'Terpantau Kepsek',
          urgency: alpa > 0 ? 'Perhatian' : 'Normal',
        });
      } else {
        list.push({
          id: `REP_KBM_${ses.id}`,
          sourceType: 'guru_mapel',
          senderName: ses.teacherName,
          senderRoleTitle: 'Guru Mata Pelajaran',
          senderCode: ses.teacherCode,
          targetClass: ses.classId,
          timestamp: submittedLabel,
          title: `Jurnal KBM Guru Mapel: ${ses.subjectName} (Kelas ${ses.classId})`,
          summary: `Sesi Jam Ke-${ses.period} selesai. Materi: "${ses.topic || 'Pembelajaran reguler'}". (${hadir} H, ${sakit} S, ${izin} I, ${alpa} A)`,
          details: `Guru pengampu ${ses.teacherName} telah mengisi Jurnal KBM "${ses.topic || 'Pembelajaran reguler'}" di Kelas ${ses.classId} (Jam Ke-${ses.period}).${ses.notes ? `\nCatatan KBM: ${ses.notes}` : ''}`,
          status: 'Terpantau Kepsek',
          urgency: alpa > 0 ? 'Perhatian' : 'Normal',
        });
      }
    });

    // 2. Reports from Guru Pencatat Pelanggaran (Kedisiplinan)
    violations.forEach((v) => {
      const isHighPriority = v.points >= 25;
      list.push({
        id: `REP_VIO_${v.id}`,
        sourceType: 'pelanggaran',
        senderName: v.reporterName,
        senderRoleTitle: 'Guru Pencatat Pelanggaran',
        senderCode: v.reporterCode,
        targetClass: v.classId,
        targetStudent: v.studentName,
        timestamp: v.date,
        title: `Laporan Pelanggaran Tata Tertib: ${v.studentName} (Kelas ${v.classId})`,
        summary: `${v.violationType} (${v.category}) · Bobot Sanksi +${v.points} Poin.`,
        details: `Insiden dilaporkan oleh ${v.reporterName}. Kronologi: ${v.description || v.violationType}. Catatan: ${v.notes || 'Telah dicatat dalam sistem kedisiplinan dan diteruskan ke Walas & BK.'}`,
        points: v.points,
        status: 'Terpantau Kepsek',
        urgency: isHighPriority ? 'Prioritas Tinggi' : 'Perhatian',
      });

      // Real Wali Kelas follow-up reports (when Wali Kelas logged guidance on a violation)
      if (v.followUp && v.followUp.toLowerCase().includes('wali kelas')) {
        const walasName = classes.find((c) => c.classId === v.classId)?.homeroomTeacherName || `Wali Kelas ${v.classId}`;
        list.push({
          id: `REP_WALAS_VIO_${v.id}`,
          sourceType: 'wali_kelas',
          senderName: walasName,
          senderRoleTitle: `Wali Kelas ${v.classId}`,
          targetClass: v.classId,
          targetStudent: v.studentName,
          timestamp: v.date,
          title: `Tindak Lanjut Pembinaan Walas: ${v.studentName} (Kelas ${v.classId})`,
          summary: v.followUp,
          details: `Wali kelas ${walasName} menindaklanjuti pelanggaran "${v.violationType}" (+${v.points} poin) atas nama ${v.studentName}.\n\n${v.followUp}`,
          status: 'Ditindaklanjuti',
          urgency: 'Normal',
        });
      }
    });

    // 3. Real Reports from Wali Kelas / Guru Mapel (Penilaian Sikap & Budi Pekerti)
    attitudes.forEach((att) => {
      const walasName = classes.find((c) => c.classId === att.classId)?.homeroomTeacherName || `Wali Kelas ${att.classId}`;
      const isGuruMapelEval = att.evaluatorRole === 'Guru Mapel';
      const sender = att.evaluatorName || walasName;
      list.push({
        id: `REP_ATT_${att.id}`,
        sourceType: isGuruMapelEval ? 'guru_mapel' : 'wali_kelas',
        senderName: sender,
        senderRoleTitle: isGuruMapelEval ? 'Guru Mata Pelajaran' : `Wali Kelas ${att.classId}`,
        targetClass: att.classId,
        targetStudent: att.studentName,
        timestamp: att.date,
        title: `Penilaian Sikap & Karakter: ${att.studentName} (Kelas ${att.classId})`,
        summary: `Disiplin: ${att.discipline}, Tanggung Jawab: ${att.responsibility}, Sopan Santun: ${att.politeness}.`,
        details: `Evaluasi sikap oleh ${sender} (${att.evaluatorRole}) pada ${att.date}.\nCatatan perkembangan: ${att.notes || 'Perkembangan sikap tercatat baik.'}`,
        status: 'Terpantau Kepsek',
        urgency: 'Normal',
      });
    });

    // 4. Reports from Guru BK (Penanganan Kasus & Konseling >30 Poin)
    counselingRecords.forEach((c) => {
      list.push({
        id: `REP_BK_${c.id}`,
        sourceType: 'guru_bk',
        senderName: c.counselorName,
        senderRoleTitle: 'Guru Bimbingan Konseling (BK)',
        targetClass: c.classId,
        targetStudent: c.studentName,
        timestamp: c.date,
        title: `Laporan Penanganan Kasus Konseling BK: ${c.studentName} (Kelas ${c.classId})`,
        summary: `Kasus Prioritas BK (${c.totalPoints} Poin). Metode: ${c.counselingMethod}. Status: ${c.status}.`,
        details: `Konselor BK ${c.counselorName} telah menindaklanjuti eskalasi pelanggaran di atas 30 poin. Masalah teridentifikasi: "${c.identifiedProblem}". Hasil konseling: "${c.counselingResult}". Rencana aksi: "${c.actionPlan}".`,
        points: c.totalPoints,
        status: c.status === 'Selesai' ? 'Ditindaklanjuti' : 'Terpantau Kepsek',
        urgency: 'Prioritas Tinggi',
      });
    });

    return list;
  }, [schedules, attendanceSessions, violations, counselingRecords, attitudes, classes, todayISO, now]);

  const filteredReports = useMemo(() => {
    return incomingReports.filter((rep) => {
      if (activeTab !== 'all' && rep.sourceType !== activeTab) return false;

      if (searchTerm) {
        const term = searchTerm.toLowerCase();
        return (
          rep.title.toLowerCase().includes(term) ||
          rep.senderName.toLowerCase().includes(term) ||
          (rep.targetStudent && rep.targetStudent.toLowerCase().includes(term)) ||
          (rep.targetClass && rep.targetClass.toLowerCase().includes(term)) ||
          rep.summary.toLowerCase().includes(term)
        );
      }
      return true;
    });
  }, [incomingReports, activeTab, searchTerm]);

  const countMissed = incomingReports.filter((r) => r.sourceType === 'tidak_ada_data').length;
  const countMapel = incomingReports.filter((r) => r.sourceType === 'guru_mapel').length;
  const countWalas = incomingReports.filter((r) => r.sourceType === 'wali_kelas').length;
  const countBK = incomingReports.filter((r) => r.sourceType === 'guru_bk').length;
  const countPelanggaran = incomingReports.filter((r) => r.sourceType === 'pelanggaran').length;

  return (
    <div className="space-y-5">
      {/* Executive Header Banner */}
      <div className="bg-gradient-to-r from-blue-950 via-slate-900 to-indigo-950 rounded-2xl p-6 text-white shadow-lg border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-emerald-400 uppercase tracking-widest flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              Layanan Pemantauan Realtime
            </span>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-white mt-1">
            Laporan Realtime Masuk dari Guru, Walas &amp; Guru BK
          </h2>
          <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
            Pusat penerimaan laporan langsung dari seluruh tenaga pendidik beserta deteksi otomatis sesi pelajaran yang melewati jam tanpa input presensi (TIDAK ADA DATA).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 text-xs bg-white/10 px-3 py-2 rounded-xl border border-white/10 font-mono text-slate-200">
            <Clock className="w-3.5 h-3.5 text-emerald-400" />
            <span>Jam: <strong className="text-white">{currentClockLabel} WIB</strong></span>
          </div>
          <div className="flex items-center gap-2 text-xs bg-white/10 px-3.5 py-2 rounded-xl border border-white/10 font-mono text-slate-200">
            <span>Total Laporan: <strong className="text-white font-bold">{incomingReports.length} Laporan</strong></span>
          </div>
        </div>
      </div>

      {/* 5 Summary Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div
          onClick={() => setActiveTab(activeTab === 'tidak_ada_data' ? 'all' : 'tidak_ada_data')}
          className={`border rounded-xl p-4 shadow-xs cursor-pointer transition-colors ${
            countMissed > 0
              ? 'bg-rose-50 border-rose-300 hover:border-rose-500'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-rose-800">TIDAK ADA DATA</span>
            <Lock className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-bold font-mono text-rose-900 mt-1">{countMissed}</p>
          <span className="text-[10px] text-rose-700 font-semibold">Lewat Jam · Tidak Terinput</span>
        </div>

        <div
          onClick={() => setActiveTab(activeTab === 'guru_mapel' ? 'all' : 'guru_mapel')}
          className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs cursor-pointer hover:border-blue-300 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">KBM Guru Mapel</span>
            <BookOpen className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-2xl font-bold font-mono text-slate-900 mt-1">{countMapel}</p>
          <span className="text-[10px] text-emerald-600 font-medium">Presensi &amp; Administrasi</span>
        </div>

        <div
          onClick={() => setActiveTab(activeTab === 'wali_kelas' ? 'all' : 'wali_kelas')}
          className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs cursor-pointer hover:border-indigo-300 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Binaan Wali Kelas</span>
            <GraduationCap className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-bold font-mono text-slate-900 mt-1">{countWalas}</p>
          <span className="text-[10px] text-indigo-600 font-medium">Pembinaan Disiplin &lt;30 Poin</span>
        </div>

        <div
          onClick={() => setActiveTab(activeTab === 'guru_bk' ? 'all' : 'guru_bk')}
          className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs cursor-pointer hover:border-rose-300 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Kasus Guru BK</span>
            <HeartHandshake className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-bold font-mono text-slate-900 mt-1">{countBK}</p>
          <span className="text-[10px] text-rose-600 font-medium">Konseling Khusus &gt;30 Poin</span>
        </div>

        <div
          onClick={() => setActiveTab(activeTab === 'pelanggaran' ? 'all' : 'pelanggaran')}
          className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs cursor-pointer hover:border-amber-300 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Laporan Pelanggaran</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold font-mono text-amber-700 mt-1">{countPelanggaran}</p>
          <span className="text-[10px] text-amber-600 font-medium">Catatan Kedisiplinan Siswa</span>
        </div>
      </div>

      {/* Tabs Filter & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        {/* Source Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'all'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Semua Laporan ({incomingReports.length})
          </button>

          <button
            onClick={() => setActiveTab('tidak_ada_data')}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'tidak_ada_data'
                ? 'bg-rose-700 text-white shadow-2xs'
                : 'bg-rose-100 text-rose-900 hover:bg-rose-200 border border-rose-200'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>TIDAK ADA DATA ({countMissed})</span>
          </button>

          <button
            onClick={() => setActiveTab('guru_mapel')}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'guru_mapel'
                ? 'bg-blue-700 text-white shadow-2xs'
                : 'bg-blue-50 text-blue-800 hover:bg-blue-100'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Guru Mapel ({countMapel})</span>
          </button>

          <button
            onClick={() => setActiveTab('wali_kelas')}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'wali_kelas'
                ? 'bg-indigo-700 text-white shadow-2xs'
                : 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5" />
            <span>Wali Kelas ({countWalas})</span>
          </button>

          <button
            onClick={() => setActiveTab('pelanggaran')}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'pelanggaran'
                ? 'bg-amber-600 text-white shadow-2xs'
                : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Pelanggaran ({countPelanggaran})</span>
          </button>

          <button
            onClick={() => setActiveTab('guru_bk')}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'guru_bk'
                ? 'bg-rose-700 text-white shadow-2xs'
                : 'bg-rose-50 text-rose-800 hover:bg-rose-100'
            }`}
          >
            <HeartHandshake className="w-3.5 h-3.5" />
            <span>Guru BK ({countBK})</span>
          </button>
        </div>

        {/* Search Input */}
        <div className="flex items-center gap-2 max-w-xs w-full">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari guru, siswa, kelas, isi..."
            className="w-full text-xs px-2 py-1 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-600"
          />
        </div>
      </div>

      {/* Reports Feed List */}
      <div className="space-y-3">
        {filteredReports.length === 0 ? (
          <div className="text-center py-12 bg-white rounded-xl border border-dashed border-slate-200">
            <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-xs font-bold text-slate-700">Tidak ada laporan yang sesuai kriteria pencarian</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Silakan ganti kata kunci atau pilih tab lainnya.</p>
          </div>
        ) : (
          filteredReports.map((item) => {
            const isMissedAlert = item.sourceType === 'tidak_ada_data';
            let badgeBg = 'bg-blue-50 text-blue-800 border-blue-200';
            if (isMissedAlert) badgeBg = 'bg-rose-100 text-rose-900 border-rose-300 font-bold';
            else if (item.sourceType === 'wali_kelas') badgeBg = 'bg-indigo-50 text-indigo-800 border-indigo-200';
            else if (item.sourceType === 'guru_bk') badgeBg = 'bg-rose-50 text-rose-800 border-rose-200 font-bold';
            else if (item.sourceType === 'pelanggaran') badgeBg = 'bg-amber-50 text-amber-800 border-amber-200';

            return (
              <div
                key={item.id}
                className={`p-4 rounded-xl border hover:shadow-xs transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs ${
                  isMissedAlert
                    ? 'border-rose-300 bg-rose-50/40 hover:border-rose-500'
                    : 'border-slate-200 bg-white hover:border-blue-400'
                }`}
              >
                <div className="space-y-1.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${badgeBg}`}>
                      {isMissedAlert && <Lock className="w-3 h-3 text-rose-700" />}
                      <span>{item.senderRoleTitle}</span>
                    </span>
                    {item.targetClass && (
                      <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                        Kelas {item.targetClass}
                      </span>
                    )}
                    {isMissedAlert ? (
                      <span className="px-1.5 py-0.2 rounded bg-rose-700 text-white font-bold text-[9px] uppercase tracking-wider">
                        TIDAK ADA DATA
                      </span>
                    ) : (
                      item.urgency === 'Prioritas Tinggi' && (
                        <span className="px-1.5 py-0.2 rounded bg-rose-600 text-white font-bold text-[9px] uppercase tracking-wider">
                          Prioritas BK
                        </span>
                      )
                    )}
                    <span className="text-[11px] text-slate-400 font-mono flex items-center gap-1 ml-auto sm:ml-0">
                      <Clock className="w-3 h-3 text-slate-400" />
                      <span>{item.timestamp}</span>
                    </span>
                  </div>

                  <h4 className={`font-bold text-sm ${isMissedAlert ? 'text-rose-950' : 'text-slate-900'}`}>
                    {item.title}
                  </h4>

                  <p className={`leading-relaxed text-xs ${isMissedAlert ? 'text-rose-900' : 'text-slate-600'}`}>
                    {item.summary}
                  </p>

                  <div className="flex items-center gap-3 text-[11px] text-slate-500 pt-0.5">
                    <span>
                      {isMissedAlert ? 'Guru Pengampu:' : 'Pelapor:'}{' '}
                      <strong className="text-slate-700">{item.senderName}</strong>
                    </span>
                    {item.targetStudent && (
                      <>
                        <span>·</span>
                        <span>
                          Siswa: <strong className="text-blue-700">{item.targetStudent}</strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2 shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100">
                  {isMissedAlert ? (
                    <span className="flex items-center gap-1 text-[11px] font-bold text-rose-800 bg-rose-100 border border-rose-300 px-2.5 py-1 rounded-lg">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-700" />
                      <span>Terpantau Kepsek</span>
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Terpantau Kepsek</span>
                    </span>
                  )}

                  <button
                    onClick={() => setSelectedReport(item)}
                    className="flex items-center gap-1 text-xs text-blue-700 hover:text-blue-900 hover:underline font-semibold cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Detail Laporan</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Detail Modal */}
      {selectedReport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-lg w-full p-6 text-xs animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                    selectedReport.sourceType === 'tidak_ada_data'
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-blue-50 text-blue-700'
                  }`}
                >
                  {selectedReport.sourceType === 'tidak_ada_data' ? (
                    <Lock className="w-4 h-4" />
                  ) : (
                    <FileText className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {selectedReport.sourceType === 'tidak_ada_data'
                      ? 'Detail Pemantauan Absensi (TIDAK ADA DATA)'
                      : 'Detail Laporan Realtime'}
                  </h3>
                  <p className="text-[10px] text-slate-400 font-mono">{selectedReport.timestamp}</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedReport(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Judul Laporan
                </span>
                <p className="font-bold text-slate-900 text-sm mt-0.5">{selectedReport.title}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-100">
                <div>
                  <span className="text-[10px] text-slate-500 block">
                    {selectedReport.sourceType === 'tidak_ada_data' ? 'Guru Pengampu' : 'Guru Pelapor'}
                  </span>
                  <p className="font-semibold text-slate-800">{selectedReport.senderName}</p>
                  <p
                    className={`text-[10px] font-medium ${
                      selectedReport.sourceType === 'tidak_ada_data' ? 'text-rose-700 font-bold' : 'text-blue-700'
                    }`}
                  >
                    {selectedReport.senderRoleTitle}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">Target / Kelas</span>
                  <p className="font-semibold text-slate-800">
                    {selectedReport.targetClass ? `Kelas ${selectedReport.targetClass}` : '-'}
                  </p>
                  {selectedReport.targetStudent && (
                    <p className="text-[10px] text-slate-600 font-medium">{selectedReport.targetStudent}</p>
                  )}
                </div>
              </div>

              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Uraian Lengkap Laporan
                </span>
                <p className="text-slate-700 leading-relaxed mt-1 text-xs whitespace-pre-line bg-slate-50/60 p-3 rounded-lg border border-slate-200">
                  {selectedReport.details}
                </p>
              </div>

              {selectedReport.sourceType === 'tidak_ada_data' ? (
                <div className="p-3 bg-rose-50 rounded-xl border border-rose-200 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span className="font-bold text-rose-900">
                      Status: Lewat Jam Pelajaran · Terbaca TIDAK ADA DATA &amp; Terpantau Kepala Sekolah
                    </span>
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="font-semibold text-emerald-900">
                      Status: Laporan Telah Diterima &amp; Terpantau Kepala Sekolah
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-4 border-t border-slate-100 mt-4">
              <button
                type="button"
                onClick={() => setSelectedReport(null)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold text-xs transition-colors cursor-pointer"
              >
                Tutup Pratinjau
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

