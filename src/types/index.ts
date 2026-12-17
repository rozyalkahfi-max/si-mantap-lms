export type UserRole = 'admin_operator' | 'kepala_sekolah' | 'guru_mapel' | 'wali_kelas' | 'guru_bk';

export interface UserAccount {
  id: string;
  username: string;
  email?: string;
  name: string;
  role: UserRole; // primary role
  availableRoles: UserRole[]; // for multi-role guru (e.g. ['guru_mapel', 'wali_kelas'])
  classId?: string; // assigned homeroom if wali_kelas
  bkClasses?: string[]; // assigned classes for Guru BK (e.g. ['7A', '7B', '7C'])
  teacherCode?: string; // kode guru mapel (e.g. G01)
  subject?: string; // mata pelajaran utama
  avatar?: string;
  isActive: boolean;
  lastLogin?: string;
  passwordHash?: string;
  password?: string;
  authProvider?: 'supabase' | 'cloudflare' | 'local';
}

export type StudentReligion =
  | 'Islam'
  | 'Kristen'
  | 'Katolik'
  | 'Hindu'
  | 'Buddha'
  | 'Konghucu';

export interface Student {
  id: string; // Unique student ID, e.g. STD001
  nis: string; // Nomor Induk Siswa (e.g. 24001)
  nisn: string; // 10-digit national student ID
  name: string;
  classId: string; // e.g. '7A', '8B', '9C'
  gender: 'L' | 'P';
  religion?: StudentReligion; // Agama siswa: Islam, Kristen, Katolik, Hindu, Buddha, Konghucu
  status: 'Aktif' | 'Mutasi' | 'Lulus' | 'Nonaktif';
}

export interface Teacher {
  id: string;
  username: string;
  name: string;
  nip?: string;
  role: UserRole;
  isBK?: boolean;
  code?: string;
  classId?: string; // assigned homeroom if wali kelas
  bkClasses?: string[]; // assigned classes for Guru BK (e.g. ['7A', '7B', '7C'])
  teacherCode: string; // Kode Guru Mapel, e.g. "G01", "G02"
  subject: string; // Mata pelajaran yang diampu
  status: 'Aktif' | 'Cuti' | 'Nonaktif';
  phone?: string;
  email?: string;
}

export interface BKAssignment {
  id: string;
  counselorId: string; // teacherCode or username e.g. "G15" or "guru.bambangbk"
  counselorName: string; // e.g. "Drs. Bambang Irawan, M.Pd"
  classId: string; // e.g. "7A"
  studentId?: string; // optional ID siswa
  studentName?: string; // nama siswa
  nis?: string;
  assignedAt?: string;
}

export interface BKImportRow {
  studentName?: string;
  classId: string;
  counselorName: string;
  counselorId?: string;
}

export interface ClassRoom {
  classId: string; // e.g. "7A", "7B", ..., "9H"
  name: string; // e.g. "Kelas 7A"
  gradeLevel: '7' | '8' | '9';
  homeroomTeacherId?: string; // teacherCode or username of wali kelas
  homeroomTeacherName?: string;
  homeroomTeacher?: string;
  studentCount: number;
  academicYear: string;
  status: 'Aktif' | 'Nonaktif';
}

export interface WaliKelasImportRow {
  username: string;
  password?: string;
  classId: string;
  academicYear?: string;
}

export interface Subject {
  code: string; // Id Mapel / Kode Mapel, e.g. "BIN", "MAT", "IPA"
  name: string; // Nama Mata Pelajaran
  group?: 'Muatan Nasional' | 'Muatan Kewilayahan' | 'Muatan Lokal' | string;
  hoursPerWeek: number; // Jam Mapel Per Minggu
  weeklyHours?: number; // Alias for hoursPerWeek
  passingGrade?: number; // KKM (opsional)
  status: 'Aktif' | 'Nonaktif';
}

export interface ViolationRule {
  id: string;
  code: string; // Kode Pelanggaran
  category: 'Ringan' | 'Sedang' | 'Berat';
  name: string; // Nama Pelanggaran
  points: number; // Poin Pelanggaran
  description: string; // Keterangan
}

export interface ScheduleItem {
  id: string;
  day: 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat' | 'Sabtu';
  period: number; // Jam ke 1 - 9 (Senin-Kamis), 1 - 7 (Jumat)
  startTime: string; // e.g. "07:00"
  endTime: string; // e.g. "08:50"
  classId: string; // e.g. "7A"
  teacherCode: string; // e.g. "G01"
  teacherName: string;
  subjectCode: string; // e.g. "BIN"
  subjectName: string;
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
}

export type PicketDay = 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat' | 'Sabtu';

export interface PicketScheduleItem {
  id: string;
  teacherId?: string;
  teacherCode?: string;
  teacherUsername?: string;
  teacherName: string; // Kolom Excel: Nama
  day: PicketDay; // Kolom Excel: Hari
  period: string; // Kolom Excel: Jam Ke (e.g. "1", "2", "Istirahat 1", "4", ..., "9")
  timeRange?: string; // Kolom Excel: Pukul (e.g. "07.00-07.40", "09.15-09.30")
  academicYear?: string;
  semester?: 'Ganjil' | 'Genap';
}

export interface GatePicketScheduleItem {
  id: string;
  date: string; // YYYY-MM-DD (Tanggal piket gerbang aktual)
  day: PicketDay; // Hari otomatis dari tanggal
  monthKey: string; // YYYY-MM (contoh: '2026-01')
  slotOrder?: number; // Urutan kelompok dalam bulan (1, 2, 3, ...)
  timeRange?: string; // Jam tugas gerbang (default '06.30-07.15')
  teacher1Id?: string;
  teacher1Code?: string;
  teacher1Username?: string;
  teacher1Name: string; // Petugas 1 (Wajib)
  teacher2Id?: string;
  teacher2Code?: string;
  teacher2Username?: string;
  teacher2Name: string; // Petugas 2 (Wajib)
  teacher3Id?: string;
  teacher3Code?: string;
  teacher3Username?: string;
  teacher3Name?: string; // Petugas 3 (Opsional — untuk hari dengan 3 petugas)
  notes?: string;
  academicYear?: string;
  semester?: 'Ganjil' | 'Genap';
}

export type PicketJournalCategory = 'kejadian_umum' | 'izin_siswa' | 'pelanggaran_siswa';

export type PicketLeaveType =
  | 'Sakit (Tidak Masuk / Surat)'
  | 'Izin (Tidak Masuk / Surat)'
  | 'Sakit (Pulang)'
  | 'Izin Pulang Cepat'
  | 'Izin Keluar Sementara'
  | 'Keperluan Keluarga'
  | 'Lainnya';

export interface PicketJournalEntry {
  id: string;
  date: string; // YYYY-MM-DD
  day: PicketDay;
  incidentTime: string; // HH:MM
  picketPeriod: string; // Jam Ke piket (e.g. "1-4")
  teacherId?: string;
  teacherCode: string;
  teacherUsername: string;
  teacherName: string;
  category: PicketJournalCategory;
  studentId?: string;
  studentName?: string;
  classId?: string;
  leaveType?: PicketLeaveType;
  leaveReason?: string;
  escortInfo?: string;
  /** Otomatis sinkron ke status absensi Wali Kelas & Guru Mapel ('Sakit' | 'Izin' | 'none') */
  syncedAttendanceStatus?: 'Sakit' | 'Izin' | 'none';
  returnStatus?: 'Belum Kembali' | 'Sudah Kembali' | 'Pulang';
  returnedAt?: string;
  violationId?: string;
  violationType?: string;
  violationPoints?: number;
  violationCategory?: ViolationRecord['category'];
  description: string;
  followUp?: string;
  createdAt: string;
}

export type AttendanceStatus = 'Hadir' | 'Sakit' | 'Izin' | 'Alpa';

export interface AttendanceRecord {
  id: string;
  scheduleId?: string;
  date: string; // YYYY-MM-DD
  classId: string;
  subjectCode: string;
  teacherCode: string;
  period: number;
  studentId: string;
  studentName: string;
  status: AttendanceStatus;
  notes?: string;
}

export type AttendanceSessionKind = 'walas_daily' | 'kbm_journal';
export type WalasAttendanceSlot = 'pagi' | 'jumat_sesi_1' | 'jumat_sesi_2';

export interface Period1AlpaMeta {
  teacherName: string;
  teacherCode: string;
  subjectName: string;
  period?: number;
  markedAt: string;
  note?: string;
}

export interface AttendanceSession {
  id: string;
  scheduleId: string;
  date: string; // YYYY-MM-DD
  classId: string;
  subjectCode: string;
  subjectName: string;
  teacherCode: string;
  teacherName: string;
  period: number;
  topic: string;
  submittedAt: string;
  records: Record<string, AttendanceStatus>; // studentId -> status
  notes?: string;
  studentNotes?: Record<string, string>; // studentId -> specific note e.g. 'Membolos jam ke-2'
  /** 'walas_daily' = Absensi Resmi Harian oleh Wali Kelas; 'kbm_journal' (default) = Jurnal KBM Guru Mapel */
  sessionKind?: AttendanceSessionKind;
  /** Slot waktu absensi Wali Kelas (Senin-Kamis 'pagi'; Jumat 'jumat_sesi_1' / 'jumat_sesi_2') */
  walasSlot?: WalasAttendanceSlot;
  /** Keterangan Sakit/Izin per siswa dari Wali Kelas (misal dari chat pribadi siswa/orang tua) */
  walasNotes?: Record<string, string>;
  /** Metadata siswa yang ditandai Tanpa Keterangan (Alpa) oleh Guru Mapel Jam Ke-1 */
  period1AlpaByTeacher?: Record<string, Period1AlpaMeta>;
}

export interface DailyScoreRecord {
  id: string;
  date: string;
  studentId: string;
  studentName?: string;
  classId: string;
  subjectCode: string;
  assessmentType: 'Tugas' | 'Kuis' | 'Praktik' | 'Proyek' | 'PH' | 'PTS' | 'PAS' | 'tugas' | 'kuis' | 'praktik' | 'proyek' | 'ph' | 'pts' | 'pas' | string;
  topic?: string;
  title?: string;
  score: number;
}

export interface GradeComponent {
  id: string;
  name: string;
  code: 'Tugas' | 'Kuis' | 'Praktik' | 'Proyek' | 'PH' | 'PTS' | 'PAS';
  weight: number; // percentage (e.g. 15, 10, etc. sum = 100)
}

export interface StudentGrade {
  id: string;
  studentId: string;
  studentName: string;
  classId: string;
  subjectCode: string;
  subjectName: string;
  teacherCode: string;
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  scores: {
    tugas: number;
    kuis: number;
    praktik: number;
    proyek: number;
    ph: number;
    pts: number;
    pas: number;
  };
  finalScore: number;
  letterGrade: 'A' | 'B' | 'C' | 'D';
  status: 'Tuntas' | 'Belum Tuntas';
  date?: string;
}

export interface AttitudeAssessment {
  id: string;
  studentId: string;
  studentName: string;
  classId: string;
  evaluatorId: string;
  evaluatorName: string;
  evaluatorRole: 'Guru Mapel' | 'Wali Kelas';
  date: string;
  discipline: 'A' | 'B' | 'C' | 'D';
  responsibility: 'A' | 'B' | 'C' | 'D';
  honesty: 'A' | 'B' | 'C' | 'D';
  cooperation: 'A' | 'B' | 'C' | 'D';
  politeness: 'A' | 'B' | 'C' | 'D';
  care: 'A' | 'B' | 'C' | 'D';
  activeness: 'A' | 'B' | 'C' | 'D';
  notes: string;
  recommendation?: string;
}

export interface ViolationRecord {
  id: string;
  studentId: string;
  studentName: string;
  classId: string;
  date: string;
  category: 'Ringan' | 'Sedang' | 'Berat' | 'Kedisiplinan' | 'Ketertiban' | 'Kerapian' | 'Sikap & Etika';
  violationType: string;
  violationName?: string;
  description: string;
  points: number;
  reporterCode: string;
  reporterName: string;
  reportedBy?: string;
  status?: string;
  followUp?: string;
  notes?: string;
}

export type CounselingStatus = 'Belum Ditangani' | 'Sedang Dalam Pembinaan' | 'Monitoring' | 'Selesai';

export interface CounselingRecord {
  id: string;
  studentId: string;
  studentName: string;
  classId: string;
  counselorId: string;
  counselorName: string;
  date: string;
  totalPoints: number;
  identifiedProblem: string;
  counselingMethod: string; // e.g. "Wawancara Konseling Individu & Pemanggilan Orang Tua"
  counselingResult: string;
  actionPlan: string;
  progressNotes: string;
  status: CounselingStatus;
  confidential: boolean; // default true (hanya BK & Kepsek)
  followUp?: string;
}

export interface SchoolSettings {
  schoolName: string;
  npsn: string;
  accreditation: string;
  appName: string;
  appSubtitle: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  activeAcademicYear: string; // e.g. "2026/2027"
  activeSemester: 'Ganjil' | 'Genap';
  principalName: string;
  principalNip: string;
  logoSchoolUrl: string;
  logoAppUrl: string;
  logoDashboardUrl?: string;
  logoKabupatenUrl?: string;
  logoPdfSchoolUrl?: string;
  loginBackgroundPhotos?: string[];
  loginBackgroundShadow?: number;
  loginSlideshowSeconds?: number;
}

export interface SystemNotification {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'alert' | 'success';
  targetRoles: UserRole[];
  targetClassId?: string;
  targetTeacherCode?: string;
  targetTeacherUsername?: string;
  targetTeacherName?: string;
  senderName?: string;
  urgent?: boolean;
  createdAt: string;
  read: boolean;
  actionLink?: string;
}

export interface ActivityLog {
  id: string;
  timestamp: string;
  userName: string;
  userRole: UserRole;
  action: string;
  category: 'Absensi' | 'Nilai' | 'Pelanggaran' | 'BK' | 'Master' | 'Import' | 'Pengaturan' | 'Piket';
  details: string;
}
