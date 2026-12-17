import * as XLSX from 'xlsx';
import {
  Student,
  Teacher,
  ClassRoom,
  Subject,
  ViolationRule,
  UserRole,
  WaliKelasImportRow,
  BKImportRow,
  PicketScheduleItem,
  PicketDay,
  GatePicketScheduleItem,
} from '../types';
import { CLASS_IDS } from './storage';
import { normalizePersonName, getIndonesianDayName } from './teacherScheduleHelper';
import { normalizeStudentReligion } from './religionHelper';
import {
  getBellSlotsForDay,
  getBellSlotByLabel,
  getLessonPeriodTime,
  normalizePicketPeriodLabel,
  formatJamKeDisplay,
  getSlotSortOrder,
  formatDotTime,
} from './schoolBellSchedule';

/**
 * Downloads a worksheet as a real .xlsx file
 */
export function downloadWorkbook(wb: XLSX.WorkBook, filename: string) {
  XLSX.writeFile(wb, filename);
}

/**
 * Generates Template_Import_Wali_Kelas.xlsx
 * Columns: No, Username, Password, Kelas ID, Tahun Ajaran
 */
export function generateWaliKelasTemplate() {
  const headers = ['No', 'Username', 'Password', 'Kelas ID', 'Tahun Ajaran'];
  const sampleData = [
    [1, 'guru.sitirahmawati', 'password123', '7A', '2026/2027'],
    [2, 'guru.budihermawan', 'password123', '7B', '2026/2027'],
    [3, 'guru.nurulfaizah', 'password123', '7C', '2026/2027'],
    [4, 'guru.ahmadfauzi', 'password123', '7D', '2026/2027'],
    [5, 'guru.dewilestari', 'password123', '7E', '2026/2027'],
    [6, 'guru.hendrowibowo', 'password123', '7F', '2026/2027'],
  ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleData]);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 24 },
    { wch: 18 },
    { wch: 12 },
    { wch: 16 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data Wali Kelas');
  downloadWorkbook(wb, 'Template_Import_Wali_Kelas.xlsx');
}

/**
 * Generates Template_Import_Siswa.xlsx with Agama column.
 * If existingStudents is provided and non-empty, exports all existing students
 * so the Admin can directly fill in the Agama column and re-upload to update them.
 */
export function generateStudentTemplate(existingStudents?: Student[]) {
  const headers = ['No', 'ID', 'NIS', 'NISN', 'Nama', 'Kelas', 'Jenis Kelamin', 'Agama'];

  const rows: (string | number)[][] =
    Array.isArray(existingStudents) && existingStudents.length > 0
      ? [...existingStudents]
          .sort((a, b) => a.classId.localeCompare(b.classId, undefined, { numeric: true }) || a.name.localeCompare(b.name))
          .map((s, idx) => [
            idx + 1,
            s.id,
            s.nis,
            s.nisn || '-',
            s.name,
            s.classId,
            s.gender || 'L',
            s.religion || '',
          ])
      : [
          [1, 'STD001', '24001', '0081234567', 'Ahmad Rizky Pratama', '7A', 'L', 'Islam'],
          [2, 'STD002', '24002', '0081234568', 'Anindya Putri Kirana', '7A', 'P', 'Kristen'],
          [3, 'STD003', '24003', '0081234569', 'I Made Bagus Prasetyo', '7A', 'L', 'Hindu'],
          [4, 'STD004', '24004', '0081234570', 'Maria Cantika Lestari', '7B', 'P', 'Katolik'],
          [5, 'STD005', '24005', '0081234571', 'Daffa Arya Nugraha', '7B', 'L', 'Islam'],
          [6, 'STD006', '24006', '0081234572', 'Ni Luh Ayu Kartika', '8A', 'P', 'Hindu'],
        ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 12 },
    { wch: 12 },
    { wch: 15 },
    { wch: 30 },
    { wch: 10 },
    { wch: 15 },
    { wch: 14 },
  ];

  const guideWs = XLSX.utils.aoa_to_sheet([
    ['Nilai Agama Valid', 'Kode Mapel Otomatis', 'Keterangan'],
    ['Islam', 'PAI', 'Siswa otomatis masuk ke rombel Guru Agama Islam (PAI)'],
    ['Kristen', 'PAKP', 'Siswa otomatis masuk ke rombel Guru Agama Kristen Protestan (PAKP)'],
    ['Katolik', 'PAKK', 'Siswa otomatis masuk ke rombel Guru Agama Katolik (PAKK)'],
    ['Hindu', 'PAH', 'Siswa otomatis masuk ke rombel Guru Agama Hindu (PAH)'],
    ['Buddha', 'PAB', 'Siswa otomatis masuk ke rombel Guru Agama Buddha (PAB)'],
    ['Konghucu', 'PAKH', 'Siswa otomatis masuk ke rombel Guru Agama Konghucu (PAKH)'],
  ]);
  guideWs['!cols'] = [{ wch: 18 }, { wch: 22 }, { wch: 62 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data Siswa');
  XLSX.utils.book_append_sheet(wb, guideWs, 'Panduan Agama');
  const filename =
    Array.isArray(existingStudents) && existingStudents.length > 0
      ? 'Template_Update_Agama_Siswa.xlsx'
      : 'Template_Import_Siswa.xlsx';
  downloadWorkbook(wb, filename);
}

/**
 * Generates Template_Import_Guru.xlsx
 * Columns: No, Username, Password, NIP, Nama, Jabatan, Mata Pelajaran, Wali Kelas
 */
export function generateTeacherTemplate() {
  const headers = ['No', 'Username', 'Password', 'NIP', 'Nama', 'Jabatan', 'Mata Pelajaran', 'Wali Kelas'];
  const sampleData = [
    [1, 'guru.sitirahmawati', 'Rahma2026!', '19750821 200003 2 001', 'Dra. Hj. Siti Rahmawati, M.Pd', 'Wali Kelas', 'Bahasa Indonesia', '7A'],
    [2, 'guru.budihermawan', 'Budi2026!', '19810312 200604 1 008', 'Budi Hermawan, S.Pd', 'Wali Kelas', 'Matematika', '7B'],
    [3, 'guru.nurulfaizah', 'Nurul2026!', '19850614 200902 2 003', 'Nurul Faizah, S.Pd., M.Si', 'Guru Mapel', 'Ilmu Pengetahuan Alam', ''],
    [4, 'guru.bambangbk', 'BK2026!Mantap', '19740915 199903 1 003', 'Drs. Bambang Irawan, M.Pd', 'Guru BK', 'Bimbingan Konseling', ''],
    [5, 'kepsek.mulyono', 'Kepsek2026!', '19720415 199803 1 004', 'Dr. H. Mulyono, M.Pd', 'Kepala Sekolah', 'Manajemen Sekolah', ''],
  ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleData]);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 22 },
    { wch: 14 },
    { wch: 24 },
    { wch: 32 },
    { wch: 16 },
    { wch: 26 },
    { wch: 12 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data Guru & Akun');
  downloadWorkbook(wb, 'Template_Import_Guru.xlsx');
}

/**
 * Generates Template_Import_Kelas.xlsx
 * Columns: No, Kelas, Tingkat, Tahun Ajaran
 */
export function generateClassTemplate() {
  const headers = ['No', 'Kelas', 'Tingkat', 'Tahun Ajaran'];
  const sampleData = [
    [1, '7A', '7', '2026/2027'],
    [2, '7B', '7', '2026/2027'],
    [3, '7C', '7', '2026/2027'],
    [4, '8A', '8', '2026/2027'],
    [5, '8B', '8', '2026/2027'],
    [6, '9A', '9', '2026/2027'],
    [7, '9B', '9', '2026/2027'],
  ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleData]);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 12 },
    { wch: 10 },
    { wch: 16 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data Kelas');
  downloadWorkbook(wb, 'Template_Import_Kelas.xlsx');
}

/**
 * Generates Template_Import_Jadwal.xlsx
 * Columns: No, Nama Guru, Kode Guru, Mata Pelajaran, Kelas, Hari, Jam Ke-, Pukul
 */
export function generateScheduleTemplate() {
  const headers = ['No', 'Nama Guru', 'Kode Guru', 'Mata Pelajaran', 'Kelas', 'Hari', 'Jam Ke-', 'Pukul'];
  const sampleData = [
    [1, 'Dra. Hj. Siti Rahmawati, M.Pd', 'G01', 'Bahasa Indonesia', '7A', 'Senin', 1, '07:00 - 09:15'],
    [2, 'Budi Hermawan, S.Pd', 'G02', 'Matematika', '7A', 'Senin', 4, '09:45 - 12:00'],
    [3, 'Nurul Faizah, S.Pd., M.Si', 'G03', 'Ilmu Pengetahuan Alam', '7B', 'Senin', 1, '07:00 - 09:15'],
    [4, 'Dra. Hj. Siti Rahmawati, M.Pd', 'G01', 'Bahasa Indonesia', '7B', 'Selasa', 1, '07:00 - 09:15'],
    [5, 'Dewi Lestari, S.Pd', 'G05', 'Bahasa Inggris', '7A', 'Rabu', 1, '07:00 - 09:15'],
  ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleData]);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 32 },
    { wch: 12 },
    { wch: 26 },
    { wch: 10 },
    { wch: 12 },
    { wch: 10 },
    { wch: 16 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Jadwal Pembelajaran');
  downloadWorkbook(wb, 'Template_Import_Jadwal.xlsx');
}

/**
 * Generates Template_Import_Mapel.xlsx
 * Columns: Id Mapel, Nama Mapel, Jam Mapel Per Minggu
 */
export function generateSubjectTemplate() {
  const headers = ['No', 'Id Mapel', 'Nama Mapel', 'Jam Mapel Per Minggu'];
  const sampleData = [
    [1, 'PAI', 'Pendidikan Agama dan Budi Pekerti', 3],
    [2, 'PPKN', 'Pendidikan Pancasila dan Kewarganegaraan', 3],
    [3, 'BIN', 'Bahasa Indonesia', 6],
    [4, 'MAT', 'Matematika', 5],
    [5, 'IPA', 'Ilmu Pengetahuan Alam', 5],
    [6, 'IPS', 'Ilmu Pengetahuan Sosial', 4],
    [7, 'BIG', 'Bahasa Inggris', 4],
    [8, 'INF', 'Informatika', 2],
  ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleData]);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 14 },
    { wch: 36 },
    { wch: 22 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data Mata Pelajaran');
  downloadWorkbook(wb, 'Template_Import_Mapel.xlsx');
}

/**
 * Generates Template_Import_Kategori_Pelanggaran.xlsx
 * Columns: No, Kode, Kategori, Nama Pelanggaran, Poin, Keterangan
 */
export function generateViolationRuleTemplate() {
  const headers = ['No', 'Kode', 'Kategori', 'Nama Pelanggaran', 'Poin', 'Keterangan'];
  const sampleData = [
    [1, 'PLG01', 'Ringan', 'Terlambat masuk sekolah > 15 menit', 5, 'Tiba setelah bel dibunyikan'],
    [2, 'PLG02', 'Ringan', 'Seragam tidak sesuai ketentuan atribut', 5, 'Tidak memakai atribut lengkap'],
    [3, 'PLG03', 'Ringan', 'Rambut panjang / tidak rapi (siswa putra)', 8, 'Melebihi kerah kemeja'],
    [4, 'PLG04', 'Sedang', 'Meninggalkan kelas saat jam pelajaran (Membolos Jam Pelajaran)', 15, 'Keluar kelas tanpa izin guru saat KBM'],
    [5, 'PLG05', 'Sedang', 'Membawa gawai tanpa izin saat ujian/KBM', 15, 'Mengaktifkan smartphone saat KBM'],
    [6, 'PLG06', 'Sedang', 'Merusak fasilitas / sarana prasarana sekolah', 20, 'Vandalisme sarpras sekolah'],
    [7, 'PLG07', 'Berat', 'Terlibat perkelahian / pertengkaran fisik', 25, 'Kontak fisik mengganggu ketertiban'],
    [8, 'PLG08', 'Berat', 'Melakukan tindakan perundungan (Bullying)', 35, 'Intimidasi fisik/psikis siswa lain'],
    [9, 'PLG09', 'Berat', 'Membawa barang terlarang ke lingkungan sekolah', 50, 'Membawa benda berbahaya/terlarang'],
  ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleData]);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 12 },
    { wch: 12 },
    { wch: 42 },
    { wch: 8 },
    { wch: 35 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Kategori Pelanggaran');
  downloadWorkbook(wb, 'Template_Import_Kategori_Pelanggaran.xlsx');
}

/**
 * Parse an uploaded file into raw rows
 */
export async function parseExcelFile(file: File): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = e.target?.result;
        const workbook = XLSX.read(data, { type: 'binary' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const json = XLSX.utils.sheet_to_json(worksheet, { defval: '' });
        resolve(json);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = (error) => reject(error);
    reader.readAsBinaryString(file);
  });
}

export interface UnifiedPicketExcelParseResult {
  picketRows: Record<string, any>[];
  gateRows: Record<string, any>[];
  detectedPicketSheet?: string;
  detectedGateSheet?: string;
}

/**
 * Parses a unified Master Piket workbook (containing Sheet 1: Jadwal Piket Guru
 * and/or Sheet 2: Piket Gerbang Sekolah). Also stays 100% compatible with
 * single-sheet files containing only one of the two.
 */
export async function parseUnifiedPicketExcelFile(
  file: File
): Promise<UnifiedPicketExcelParseResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = e.target?.result;
        const workbook = XLSX.read(data, { type: 'binary' });

        let picketRows: Record<string, any>[] = [];
        let gateRows: Record<string, any>[] = [];
        let detectedPicketSheet: string | undefined;
        let detectedGateSheet: string | undefined;

        for (const sheetName of workbook.SheetNames) {
          const lowerName = sheetName.toLowerCase();
          if (
            lowerName.includes('panduan') ||
            lowerName.includes('referensi') ||
            lowerName.includes('petunjuk') ||
            lowerName.includes('guide')
          ) {
            continue;
          }

          const ws = workbook.Sheets[sheetName];
          const rawJson = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });
          const nonEmptyRows = rawJson.filter((row) =>
            Object.values(row).some((v) => String(v ?? '').trim() !== '')
          );
          if (nonEmptyRows.length === 0) continue;

          const headerKeys = Object.keys(nonEmptyRows[0]).map((k) =>
            k.toLowerCase().replace(/[\s_-]+/g, '')
          );

          const looksLikeGate =
            lowerName.includes('gerbang') ||
            headerKeys.some((k) =>
              [
                'petugas1',
                'petugas2',
                'petugas3',
                'petugas3opsional',
                'guru1',
                'guru2',
                'guru3',
                'nama1',
                'nama2',
                'nama3',
              ].includes(k)
            );

          const looksLikePicket =
            !looksLikeGate &&
            (lowerName.includes('piket') ||
              headerKeys.some((k) => ['jamke', 'jam', 'jampiket', 'shift'].includes(k)) ||
              (headerKeys.includes('nama') && headerKeys.includes('hari')));

          if (looksLikeGate && gateRows.length === 0) {
            gateRows = nonEmptyRows;
            detectedGateSheet = sheetName;
          } else if (looksLikePicket && picketRows.length === 0) {
            picketRows = nonEmptyRows;
            detectedPicketSheet = sheetName;
          }
        }

        resolve({
          picketRows,
          gateRows,
          detectedPicketSheet,
          detectedGateSheet,
        });
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = (error) => reject(error);
    reader.readAsBinaryString(file);
  });
}

export interface ValidationItemResult<T> {
  rowNumber: number;
  data: T;
  isValid: boolean;
  errors: string[];
  isDuplicate: boolean;
}

export type ValidationItem<T> = ValidationItemResult<T>;

export function findFieldValue(row: Record<string, any>, candidateKeys: string[]): any {
  if (!row || typeof row !== 'object') return undefined;
  const rowKeys = Object.keys(row);
  for (const candidate of candidateKeys) {
    const candidateNormalized = candidate.toLowerCase().replace(/[\s_-]+/g, '');
    for (const key of rowKeys) {
      const keyNormalized = key.toLowerCase().replace(/[\s_-]+/g, '');
      if (keyNormalized === candidateNormalized) {
        return row[key];
      }
    }
  }
  return undefined;
}

export interface ValidationSummary<T> {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  items: ValidationItemResult<T>[];
}

/**
 * Validates Student rows against constraints and current database.
 * Supports Smart Upsert: rows matching existing ID or NIS are marked valid for update
 * (so Admin can re-upload the student sheet with the Agama column filled in seamlessly).
 */
export function validateStudentsImport(
  rawRows: any[],
  existingStudents: Student[],
  availableClasses: string[]
): ValidationSummary<Partial<Student> & { isUpdate?: boolean }> {
  const existingById = new Map<string, Student>();
  const existingByNis = new Map<string, Student>();
  existingStudents.forEach((s) => {
    existingById.set(s.id.toLowerCase(), s);
    if (s.nis) existingByNis.set(s.nis.toLowerCase(), s);
  });

  const batchIds = new Set<string>();
  const batchNis = new Set<string>();

  const items: ValidationItemResult<Partial<Student> & { isUpdate?: boolean }>[] = [];
  let validCount = 0;
  let invalidCount = 0;
  let dupCount = 0;

  rawRows.forEach((row, idx) => {
    const rowNum = idx + 2; // header is row 1
    const rawId = findFieldValue(row, ['ID', 'ID Siswa', 'id_siswa']);
    const rawNis = findFieldValue(row, ['NIS', 'No Induk']);
    const rawNisn = findFieldValue(row, ['NISN']);
    const rawName = findFieldValue(row, ['Nama', 'Nama Siswa', 'Nama Lengkap', 'Name']);
    const rawClass = findFieldValue(row, ['Kelas', 'Rombel', 'Class', 'Kelas ID']);
    const rawGender = findFieldValue(row, ['Jenis Kelamin', 'L/P', 'JK', 'Gender', 'Kelamin']);
    const rawAgama = findFieldValue(row, ['Agama', 'Religion', 'Keyakinan', 'Mapel Agama']);

    const id = String(rawId ?? '').trim();
    const nis = String(rawNis ?? '').trim();
    const nisn = String(rawNisn ?? '').trim();
    const name = String(rawName ?? '').trim();
    const classId = String(rawClass ?? '').trim().toUpperCase();
    const genderStr = String(rawGender ?? '').trim().toUpperCase();
    const agamaRawStr = String(rawAgama ?? '').trim();

    const errors: string[] = [];
    let isDuplicate = false;

    const matchedExisting =
      (id && existingById.get(id.toLowerCase())) ||
      (nis && existingByNis.get(nis.toLowerCase())) ||
      undefined;

    const effectiveId = id || matchedExisting?.id || (nis ? `STD_${nis}` : '');

    if (!effectiveId) errors.push('ID atau NIS siswa wajib diisi');
    if (!nis && !matchedExisting?.nis) errors.push('NIS wajib diisi');
    if (!name && !matchedExisting?.name) errors.push('Nama siswa wajib diisi');
    const upperAvailableClasses = availableClasses.map((c) => c.trim().toUpperCase());
    if (!classId && !matchedExisting?.classId) errors.push('Kelas wajib diisi');
    else if (classId && upperAvailableClasses.length > 0 && !upperAvailableClasses.includes(classId)) {
      errors.push(`Kelas '${classId}' belum terdaftar di master kelas (Tersedia: ${availableClasses.join(', ')})`);
    }

    // Parse & validate Agama column when provided
    const parsedReligion = agamaRawStr ? normalizeStudentReligion(agamaRawStr) : undefined;
    if (agamaRawStr && !parsedReligion) {
      errors.push(
        `Agama '${agamaRawStr}' tidak dikenali. Gunakan: Islam, Kristen, Katolik, Hindu, Buddha, atau Konghucu.`
      );
    }

    // Parse Jenis Kelamin cleanly
    let parsedGender: 'L' | 'P' | undefined;
    if (genderStr) {
      if (genderStr.startsWith('P') || genderStr.includes('WANITA') || genderStr.includes('PEREMPUAN')) {
        parsedGender = 'P';
      } else if (genderStr.startsWith('L') || genderStr.includes('PRIA') || genderStr.includes('LAKI')) {
        parsedGender = 'L';
      }
    }

    // Detect duplicates strictly within the SAME uploaded Excel file
    if (effectiveId) {
      const lowerId = effectiveId.toLowerCase();
      if (batchIds.has(lowerId)) {
        errors.push(`ID '${effectiveId}' duplikat di dalam file Excel ini`);
        isDuplicate = true;
      } else {
        batchIds.add(lowerId);
      }
    }

    if (nis) {
      const lowerNis = nis.toLowerCase();
      if (batchNis.has(lowerNis)) {
        errors.push(`NIS '${nis}' duplikat di dalam file Excel ini`);
        isDuplicate = true;
      } else {
        batchNis.add(lowerNis);
      }
    }

    const isValid = errors.length === 0;
    if (isValid) validCount++;
    else invalidCount++;
    if (isDuplicate) dupCount++;

    items.push({
      rowNumber: rowNum,
      data: {
        id: effectiveId,
        nis: nis || matchedExisting?.nis || '',
        nisn: nisn || matchedExisting?.nisn || '-',
        name: name || matchedExisting?.name || '',
        classId: classId || matchedExisting?.classId || '',
        gender: parsedGender || matchedExisting?.gender || 'L',
        religion: parsedReligion ?? matchedExisting?.religion,
        status: matchedExisting?.status || 'Aktif',
        isUpdate: Boolean(matchedExisting),
      },
      isValid,
      errors,
      isDuplicate,
    });
  });

  return {
    totalRows: rawRows.length,
    validRows: validCount,
    invalidRows: invalidCount,
    duplicateRows: dupCount,
    items,
  };
}

/**
 * Validates Class rows with format: Kelas, Tingkat, Tahun Ajaran
 */
export function validateClassesImport(
  rawRows: any[],
  existingClasses: ClassRoom[]
): ValidationSummary<Partial<ClassRoom>> {
  const seenClassIds = new Set<string>(existingClasses.map((c) => c.classId.toUpperCase()));
  const batchClassIds = new Set<string>();

  const items: ValidationItemResult<Partial<ClassRoom>>[] = [];
  let validCount = 0;
  let invalidCount = 0;
  let dupCount = 0;

  rawRows.forEach((row, idx) => {
    const rowNum = idx + 2;
    const kelas = String(row['Kelas'] || row['kelas'] || row['Nama Kelas'] || row['Rombel'] || '').trim().toUpperCase();
    const rawTingkat = String(row['Tingkat'] || row['tingkat'] || row['Grade'] || '').trim();
    const rawTahun = String(row['Tahun Ajaran'] || row['tahun ajaran'] || row['tahun_ajaran'] || row['TahunAjaran'] || '').trim();

    const errors: string[] = [];
    let isDuplicate = false;

    if (!kelas) {
      errors.push('Nama/Kode Kelas wajib diisi (Contoh: 7A, 8B, 9C)');
    }

    // Auto extract grade level if not provided (e.g. '7' from '7A')
    let gradeLevel: '7' | '8' | '9' = '7';
    if (rawTingkat === '7' || rawTingkat === '8' || rawTingkat === '9') {
      gradeLevel = rawTingkat;
    } else if (kelas && ['7', '8', '9'].includes(kelas.charAt(0))) {
      gradeLevel = kelas.charAt(0) as '7' | '8' | '9';
    } else if (rawTingkat) {
      errors.push(`Tingkat '${rawTingkat}' tidak valid (hanya mendukung jenjang SMP: 7, 8, atau 9)`);
    }

    const academicYear = rawTahun || '2026/2027';

    if (kelas) {
      if (batchClassIds.has(kelas)) {
        errors.push(`Kelas '${kelas}' tercatat lebih dari satu kali dalam file Excel (duplikasi batch)`);
        isDuplicate = true;
      } else {
        batchClassIds.add(kelas);
      }

      if (seenClassIds.has(kelas)) {
        // Warning or duplicate flag
        isDuplicate = true;
      }
    }

    const isValid = errors.length === 0;
    if (isValid) validCount++;
    else invalidCount++;
    if (isDuplicate) dupCount++;

    items.push({
      rowNumber: rowNum,
      data: {
        classId: kelas,
        name: `Kelas ${kelas}`,
        gradeLevel,
        academicYear,
        studentCount: 0,
        status: 'Aktif',
      },
      isValid,
      errors,
      isDuplicate,
    });
  });

  return {
    totalRows: rawRows.length,
    validRows: validCount,
    invalidRows: invalidCount,
    duplicateRows: dupCount,
    items,
  };
}

/**
 * Validates Teacher rows with revised columns:
 * Username, Password, NIP, Nama, Jabatan, Mata Pelajaran, Wali Kelas
 */
export function validateTeachersImport(
  rawRows: any[],
  existingTeachers: Teacher[],
  availableClasses: string[],
  availableSubjects: Subject[]
): ValidationSummary<any> {
  const seenUsernames = new Set<string>(existingTeachers.map((t) => t.username.toLowerCase()));
  const batchUsernames = new Map<string, any>();

  const items: ValidationItemResult<any>[] = [];
  let validCount = 0;
  let invalidCount = 0;
  let dupCount = 0;

  // Compute max numeric Gxx code currently in use to avoid ever colliding with existing teacher codes
  const usedCodes = new Set(existingTeachers.map((t) => (t.teacherCode || '').trim().toUpperCase()));
  let nextCodeNum = existingTeachers.reduce((max, t) => {
    const m = /^G(\d+)$/i.exec((t.teacherCode || '').trim());
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, 0);

  rawRows.forEach((row, idx) => {
    const rowNum = idx + 2;
    const username = String(row['Username'] || row['username'] || '').trim().toLowerCase();
    const password = String(row['Password'] || row['password'] || '').trim();
    const nip = String(row['NIP'] || row['nip'] || row['Nip'] || '').trim();
    const name = String(row['Nama'] || row['nama'] || row['name'] || '').trim();
    const jabatanRaw = String(row['Jabatan'] || row['jabatan'] || row['role'] || '').trim();
    const mapel = String(row['Mata Pelajaran'] || row['mata pelajaran'] || row['mata_pelajaran'] || row['Mapel'] || '').trim();
    const waliKelas = String(
      row['Wali Kelas'] ||
      row['wali kelas'] ||
      row['wali_kelas'] ||
      row['WaliKelas'] ||
      row['Kelas'] ||
      row['kelas'] ||
      ''
    ).trim().toUpperCase();

    // Determine normalized role from Jabatan or Wali Kelas assignment
    let role: UserRole = 'guru_mapel';
    const jLow = jabatanRaw.toLowerCase();
    if (waliKelas || jLow.includes('wali')) {
      role = 'wali_kelas';
    } else if (jLow.includes('kepala') || jLow.includes('kepsek')) {
      role = 'kepala_sekolah';
    } else if (jLow.includes('bk') || jLow.includes('konsel')) {
      role = 'guru_bk';
    } else if (jLow.includes('admin') || jLow.includes('operator')) {
      role = 'admin_operator';
    } else {
      role = 'guru_mapel';
    }

    const errors: string[] = [];
    let isDuplicate = false;

    if (!username) errors.push('Username wajib diisi');
    if (!password) errors.push('Password awal wajib diisi');
    if (!name) errors.push('Nama guru wajib diisi');
    if (!jabatanRaw && !waliKelas) {
      errors.push('Jabatan guru wajib diisi (Contoh: Guru Mapel, Wali Kelas, Kepala Sekolah, Guru BK)');
    }

    if (role === 'wali_kelas' && !waliKelas) {
      errors.push('Kolom Wali Kelas wajib diisi untuk jabatan Wali Kelas (Contoh: 7A, 8B)');
    } else if (waliKelas && availableClasses.length > 0 && !availableClasses.includes(waliKelas)) {
      errors.push(`Wali Kelas '${waliKelas}' tidak terdaftar dalam data kelas sekolah (Tersedia: ${availableClasses.slice(0, 8).join(', ')}...)`);
    }

    // Lookup existing teacher code, explicit Excel Kode Guru column, or allocate next unused Gxx
    const explicitCode = String(
      row['Kode Guru'] || row['kode guru'] || row['kode_guru'] || row['Kode'] || row['teacherCode'] || ''
    )
      .trim()
      .toUpperCase();

    let teacherCode = 'G99';
    const matchExisting = existingTeachers.find((t) => t.username.toLowerCase() === username);
    if (matchExisting) {
      teacherCode = explicitCode || matchExisting.teacherCode;
    } else if (explicitCode && !usedCodes.has(explicitCode)) {
      teacherCode = explicitCode;
      usedCodes.add(explicitCode);
    } else {
      do {
        nextCodeNum += 1;
        teacherCode = `G${String(nextCodeNum).padStart(2, '0')}`;
      } while (usedCodes.has(teacherCode));
      usedCodes.add(teacherCode);
    }

    // Check duplicate username
    if (username) {
      if (batchUsernames.has(username)) {
        const prev = batchUsernames.get(username);
        if (prev.name !== name) {
          errors.push(`Username '${username}' berbeda identitas antardata (nama: '${name}' vs '${prev.name}'). Penggabungan ditolak.`);
          isDuplicate = true;
        }
      } else if (seenUsernames.has(username)) {
        isDuplicate = true;
      }
      batchUsernames.set(username, { name, password, nip, role, classId: waliKelas, teacherCode, mapel });
    }

    const isValid = errors.length === 0;
    if (isValid) validCount++;
    else invalidCount++;
    if (isDuplicate) dupCount++;

    items.push({
      rowNumber: rowNum,
      data: {
        username,
        password,
        nip: nip || undefined,
        name,
        role,
        classId: waliKelas || undefined,
        teacherCode,
        subject: mapel || (role === 'guru_bk' ? 'Bimbingan Konseling' : 'Umum'),
      },
      isValid,
      errors,
      isDuplicate,
    });
  });

  return {
    totalRows: rawRows.length,
    validRows: validCount,
    invalidRows: invalidCount,
    duplicateRows: dupCount,
    items,
  };
}

/**
 * Validates Schedule rows with columns:
 * No, Nama Guru, Kode Guru, Mata Pelajaran, Kelas, Hari, Jam Ke-, Pukul
 */
export function validateScheduleImport(
  rawRows: any[],
  existingTeachers: Teacher[],
  existingSubjects: Subject[],
  availableClasses: string[],
  existingSchedules: any[]
): ValidationSummary<any> {
  const validDays = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const items: ValidationItemResult<any>[] = [];
  let validCount = 0;
  let invalidCount = 0;
  let dupCount = 0;

  // Track conflicts in batch: (teacherCode + day + period) and (classId + day + period)
  const batchTeacherOccupied = new Set<string>();
  const batchClassOccupied = new Set<string>();

  rawRows.forEach((row, idx) => {
    const rowNum = idx + 2;
    const rawTeacherName = String(row['Nama Guru'] || row['nama_guru'] || row['Nama'] || '').trim();
    const rawTeacherCode = String(row['Kode Guru'] || row['kode_guru'] || row['Kode'] || '').trim().toUpperCase();
    const mapel = String(row['Mata Pelajaran'] || row['mata_pelajaran'] || row['Mapel'] || '').trim();
    const classId = String(row['Kelas'] || row['kelas'] || row['Class'] || '').trim().toUpperCase();
    const hariRaw = String(row['Hari'] || row['hari'] || '').trim();
    // Robust extraction of Jam Ke- (support numbers or strings like "1-3", "Jam 1", "1 s/d 3")
    const rawJamKeStr = String(
      findFieldValue(row, ['jam ke-', 'jam_ke', 'jam ke', 'jam', 'sesi', 'jam pelajaran', 'period']) || '1'
    ).trim();
    const digitMatch = rawJamKeStr.match(/\d+/);
    let jamKeRaw = digitMatch ? parseInt(digitMatch[0], 10) : 1;

    // Robust extraction of Pukul / Waktu / Jam Masuk
    const pukulField = String(
      findFieldValue(row, [
        'pukul',
        'waktu',
        'jam masuk',
        'jam_masuk',
        'waktu masuk',
        'waktu kbm',
        'jam belajar',
        'jam mulai',
        'sesi waktu',
        'pukul / waktu',
      ]) || ''
    ).trim();

    // Check separate Jam Selesai / Jam Pulang / Jam Keluar if exists
    const jamSelesaiField = String(
      findFieldValue(row, [
        'jam selesai',
        'jam_selesai',
        'jam keluar',
        'jam pulang',
        'waktu selesai',
        'sampai',
        'hingga',
      ]) || ''
    ).trim();

    // Standardize capitalized day
    const hari = hariRaw.charAt(0).toUpperCase() + hariRaw.slice(1).toLowerCase();

    // Helper to normalize time format: "07.00" -> "07:00", "7:00" -> "07:00"
    const normalizeTime = (tStr: string): string => {
      if (!tStr) return '';
      const clean = tStr.trim().replace('.', ':');
      const parts = clean.split(':');
      if (parts.length >= 2) {
        return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}`;
      }
      return clean;
    };

    // Parse start & end time from Pukul (fallback to exact day-specific school bell schedule)
    const defaultBell = getLessonPeriodTime(hari, jamKeRaw || 1);
    let startTime = defaultBell.startTime;
    let endTime = defaultBell.endTime;

    if (pukulField) {
      const delimiterRegex = /[-–—]|hingga|s\/d|s\.d\.|s\.d|sampai|to/i;
      if (delimiterRegex.test(pukulField)) {
        const parts = pukulField.split(delimiterRegex).map((p) => p.trim());
        if (parts[0]) startTime = normalizeTime(parts[0]) || startTime;
        if (parts[1]) endTime = normalizeTime(parts[1]) || endTime;
      } else {
        const singleTime = normalizeTime(pukulField);
        if (singleTime) startTime = singleTime;
      }
    }

    if (jamSelesaiField) {
      const normEnd = normalizeTime(jamSelesaiField);
      if (normEnd) endTime = normEnd;
    }

    // Only auto-detect period from startTime if Jam Ke column was completely blank
    if (!digitMatch && startTime) {
      const matchedSlot = getBellSlotsForDay(hari).find(
        (slot) => slot.type === 'lesson' && slot.startTime === startTime
      );
      if (matchedSlot?.periodNumber) {
        jamKeRaw = matchedSlot.periodNumber;
      }
    }

    const errors: string[] = [];
    let isDuplicate = false;

    if (!mapel) errors.push('Mata Pelajaran wajib diisi');
    if (!classId) errors.push('Kelas wajib diisi');
    else if (!availableClasses.includes(classId)) {
      errors.push(`Kelas '${classId}' tidak terdaftar di sistem`);
    }

    if (!hari || !validDays.includes(hari)) {
      errors.push(`Hari '${hari}' tidak valid. Pilihan: ${validDays.join(', ')}`);
    }

    const maxPeriodForDay = hari === 'Jumat' ? 7 : 9;
    if (!jamKeRaw || jamKeRaw < 1 || jamKeRaw > maxPeriodForDay) {
      errors.push(
        `Jam Ke- hari ${hari || 'ini'} harus bernilai antara 1 sampai ${maxPeriodForDay} (ditemukan: ${jamKeRaw})`
      );
    }

    // Resolve teacher safely: exact normalized name match first so shifted codes never bind wrong teacher
    const normalizeNameForMatch = (n: string) =>
      n
        .toLowerCase()
        .replace(/\b(dr|dra|drs|ir|hj|h|prof|apt)\.?\b/gi, '')
        .replace(/,\s*[a-z0-9\.\s]+/gi, '')
        .replace(/[^\w\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const normRawName = rawTeacherName ? normalizeNameForMatch(rawTeacherName) : '';
    let resolvedTeacher =
      (normRawName.length >= 3
        ? existingTeachers.find((t) => normalizeNameForMatch(t.name) === normRawName)
        : undefined) ||
      (rawTeacherName
        ? existingTeachers.find(
            (t) => t.name.toLowerCase().trim() === rawTeacherName.toLowerCase().trim()
          )
        : undefined) ||
      (rawTeacherCode
        ? existingTeachers.find(
            (t) =>
              t.teacherCode.toUpperCase() === rawTeacherCode.toUpperCase() &&
              (!normRawName ||
                normRawName.length < 3 ||
                normalizeNameForMatch(t.name) === normRawName)
          )
        : undefined) ||
      (normRawName.length >= 3
        ? existingTeachers.find((t) => normalizeNameForMatch(t.name).includes(normRawName))
        : undefined);

    const teacherCode = resolvedTeacher
      ? resolvedTeacher.teacherCode
      : rawTeacherCode || `G${String(idx + 1).padStart(2, '0')}`;
    const teacherName = resolvedTeacher
      ? resolvedTeacher.name
      : rawTeacherName || `Guru ${teacherCode}`;

    // Resolve subject code
    let resolvedSubject = existingSubjects.find(
      (s) => s.name.toLowerCase() === mapel.toLowerCase() || s.code.toLowerCase() === mapel.toLowerCase()
    );
    const subjectCode = resolvedSubject ? resolvedSubject.code : mapel.substring(0, 3).toUpperCase();
    const subjectName = resolvedSubject ? resolvedSubject.name : mapel;

    // Conflict Check 1: Teacher conflict
    const teacherKey = `${teacherCode}_${hari}_${jamKeRaw}`;
    if (batchTeacherOccupied.has(teacherKey)) {
      errors.push(`Bentrok Guru: ${teacherName} (${teacherCode}) sudah dijadwalkan di kelas lain pada hari ${hari} Jam ke-${jamKeRaw}`);
      isDuplicate = true;
    } else {
      // Check against existing database schedules
      const conflictExisting = existingSchedules.find(
        (s) => s.teacherCode === teacherCode && s.day === hari && s.period === jamKeRaw
      );
      if (conflictExisting) {
        errors.push(`Bentrok Guru: ${teacherName} sedang mengajar di Kelas ${conflictExisting.classId} pada hari ${hari} Jam ke-${jamKeRaw}`);
        isDuplicate = true;
      } else {
        batchTeacherOccupied.add(teacherKey);
      }
    }

    // Conflict Check 2: Class conflict
    const classKey = `${classId}_${hari}_${jamKeRaw}`;
    if (batchClassOccupied.has(classKey)) {
      errors.push(`Bentrok Kelas: Kelas ${classId} sudah memiliki jadwal pada hari ${hari} Jam ke-${jamKeRaw}`);
      isDuplicate = true;
    } else {
      const conflictExistingClass = existingSchedules.find(
        (s) => s.classId === classId && s.day === hari && s.period === jamKeRaw
      );
      if (conflictExistingClass) {
        errors.push(`Bentrok Kelas: Kelas ${classId} sudah diisi oleh Guru ${conflictExistingClass.teacherName} pada hari ${hari} Jam ke-${jamKeRaw}`);
        isDuplicate = true;
      } else {
        batchClassOccupied.add(classKey);
      }
    }

    const isValid = errors.length === 0;
    if (isValid) validCount++;
    else invalidCount++;
    if (isDuplicate) dupCount++;

    items.push({
      rowNumber: rowNum,
      data: {
        day: hari,
        period: jamKeRaw,
        startTime,
        endTime,
        classId,
        teacherCode,
        teacherName,
        subjectCode,
        subjectName,
        pukulDisplay: pukulField || `${startTime} - ${endTime}`,
        academicYear: '2026/2027',
        semester: 'Ganjil',
      },
      isValid,
      errors,
      isDuplicate,
    });
  });

  return {
    totalRows: rawRows.length,
    validRows: validCount,
    invalidRows: invalidCount,
    duplicateRows: dupCount,
    items,
  };
}

/**
 * Downloads error report as an Excel file
 */
export function downloadErrorReport(errorsList: { row: number; identifier: string; errors: string[] }[]) {
  const headers = ['Baris Excel', 'Identitas / Data', 'Daftar Kesalahan'];
  const data = errorsList.map((e) => [e.row, e.identifier, e.errors.join('; ')]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
  ws['!cols'] = [{ wch: 14 }, { wch: 30 }, { wch: 60 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Laporan Kesalahan');
  downloadWorkbook(wb, `Laporan_Kesalahan_Import_${Date.now()}.xlsx`);
}

/**
 * Export generic dataset to Excel file
 */
export function exportToExcel(data: any[], sheetName: string, fileName: string) {
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  downloadWorkbook(wb, `${fileName}.xlsx`);
}

/**
 * Validates Subject rows with columns:
 * Id Mapel, Nama Mapel, Jam Mapel Per Minggu
 */
export function validateSubjectsImport(
  rawRows: any[],
  existingSubjects: Subject[]
): ValidationSummary<Subject> {
  const seenCodes = new Set<string>(existingSubjects.map((s) => s.code.toUpperCase()));
  const batchCodes = new Set<string>();

  const items: ValidationItemResult<Subject>[] = [];
  let validCount = 0;
  let invalidCount = 0;
  let dupCount = 0;

  rawRows.forEach((row, idx) => {
    const rowNum = idx + 2;
    const code = String(row['Id Mapel'] || row['id_mapel'] || row['ID Mapel'] || row['Kode'] || row['Code'] || '').trim().toUpperCase();
    const name = String(row['Nama Mapel'] || row['nama_mapel'] || row['Nama'] || row['Mata Pelajaran'] || '').trim();
    const rawHours = row['Jam Mapel Per Minggu'] || row['jam_mapel_per_minggu'] || row['Jam Mapel'] || row['Jam'] || row['JP'] || 2;
    const weeklyHours = Number(rawHours) || 2;

    const errors: string[] = [];
    let isDuplicate = false;

    if (!code) errors.push('Id Mapel / Kode wajib diisi');
    if (!name) errors.push('Nama Mapel wajib diisi');
    if (weeklyHours <= 0) errors.push('Jam Mapel Per Minggu harus bernilai lebih dari 0');

    if (code) {
      if (batchCodes.has(code)) {
        errors.push(`Id Mapel '${code}' tercatat duplikat di dalam berkas Excel`);
        isDuplicate = true;
      } else {
        batchCodes.add(code);
      }

      if (seenCodes.has(code)) {
        isDuplicate = true;
      }
    }

    const isValid = errors.length === 0;
    if (isValid) validCount++;
    else invalidCount++;
    if (isDuplicate) dupCount++;

    items.push({
      rowNumber: rowNum,
      data: {
        code,
        name,
        hoursPerWeek: weeklyHours,
        weeklyHours,
        status: 'Aktif',
      },
      isValid,
      errors,
      isDuplicate,
    });
  });

  return {
    totalRows: rawRows.length,
    validRows: validCount,
    invalidRows: invalidCount,
    duplicateRows: dupCount,
    items,
  };
}

/**
 * Validates Violation Rule rows with columns:
 * Kode, Kategori, Nama Pelanggaran, Poin, Keterangan
 */
export function validateViolationRulesImport(
  rawRows: any[],
  existingRules: ViolationRule[]
): ValidationSummary<ViolationRule> {
  const seenCodes = new Set<string>(existingRules.map((r) => r.code.toUpperCase()));
  const batchCodes = new Set<string>();

  const items: ValidationItemResult<ViolationRule>[] = [];
  let validCount = 0;
  let invalidCount = 0;
  let dupCount = 0;

  rawRows.forEach((row, idx) => {
    const rowNum = idx + 2;
    const code = String(row['Kode'] || row['kode'] || row['Kode Pelanggaran'] || '').trim().toUpperCase();
    const categoryRaw = String(row['Kategori'] || row['kategori'] || '').trim().toLowerCase();
    const name = String(row['Nama Pelanggaran'] || row['nama_pelanggaran'] || row['Pelanggaran'] || row['Nama'] || '').trim();
    const rawPoints = row['Poin'] || row['poin'] || row['Point'] || row['Bobot'] || 5;
    const points = Number(rawPoints) || 5;
    const description = String(row['Keterangan'] || row['keterangan'] || row['Deskripsi'] || '').trim();

    let category: 'Ringan' | 'Sedang' | 'Berat' = 'Ringan';
    if (categoryRaw.includes('berat')) {
      category = 'Berat';
    } else if (categoryRaw.includes('sedang')) {
      category = 'Sedang';
    } else {
      category = 'Ringan';
    }

    const errors: string[] = [];
    let isDuplicate = false;

    if (!code) errors.push('Kode Pelanggaran wajib diisi');
    if (!name) errors.push('Nama Pelanggaran wajib diisi');
    if (points <= 0) errors.push('Poin pelanggaran harus lebih dari 0');

    if (code) {
      if (batchCodes.has(code)) {
        errors.push(`Kode '${code}' tercatat duplikat di dalam berkas Excel`);
        isDuplicate = true;
      } else {
        batchCodes.add(code);
      }

      if (seenCodes.has(code)) {
        isDuplicate = true;
      }
    }

    const isValid = errors.length === 0;
    if (isValid) validCount++;
    else invalidCount++;
    if (isDuplicate) dupCount++;

    items.push({
      rowNumber: rowNum,
      data: {
        id: `rule_${Date.now()}_${idx}`,
        code,
        category,
        name,
        points,
        description: description || name,
      },
      isValid,
      errors,
      isDuplicate,
    });
  });

  return {
    totalRows: rawRows.length,
    validRows: validCount,
    invalidRows: invalidCount,
    duplicateRows: dupCount,
    items,
  };
}

/**
 * Validates Excel rows for Wali Kelas import
 * Columns: Username, Password, Kelas ID, Tahun Ajaran
 */
export function validateWaliKelasImport(
  rawRows: Record<string, any>[],
  existingTeachers: Teacher[],
  availableClasses: ClassRoom[]
): ValidationSummary<WaliKelasImportRow> {
  const items: ValidationItem<WaliKelasImportRow>[] = [];
  const validClassSet = new Set(availableClasses.map((c) => c.classId.toUpperCase()));
  const batchUsers = new Set<string>();
  const batchClasses = new Set<string>();

  let validCount = 0;
  let invalidCount = 0;
  let dupCount = 0;

  rawRows.forEach((row, idx) => {
    const rowNum = idx + 2;
    const username = String(
      findFieldValue(row, ['username', 'user', 'nama pengguna', 'akun']) || ''
    ).trim();

    const password = String(
      findFieldValue(row, ['password', 'sandi', 'pass', 'kata sandi']) || 'password123'
    ).trim();

    const classIdRaw = String(
      findFieldValue(row, ['kelas id', 'kelas_id', 'kelas', 'rombel', 'id kelas']) || ''
    ).trim();
    const classId = classIdRaw.toUpperCase();

    const academicYear = String(
      findFieldValue(row, ['tahun ajaran', 'tahun_ajaran', 'ta', 'tp', 'periode']) || '2026/2027'
    ).trim();

    const errors: string[] = [];
    let isDuplicate = false;

    if (!username) errors.push('Username wali kelas wajib diisi');
    if (!classId) errors.push('Kelas ID wajib diisi');
    else if (!validClassSet.has(classId) && !CLASS_IDS.includes(classId)) {
      errors.push(`Kelas ID '${classId}' tidak terdaftar dalam rombel sekolah (7A–9H)`);
    }

    if (username) {
      const lower = username.toLowerCase();
      if (batchUsers.has(lower)) {
        errors.push(`Username '${username}' duplikat di dalam berkas Excel ini`);
        isDuplicate = true;
      } else {
        batchUsers.add(lower);
      }
    }

    if (classId) {
      if (batchClasses.has(classId)) {
        errors.push(`Kelas ID '${classId}' ditugaskan ke lebih dari satu wali kelas di berkas Excel ini`);
        isDuplicate = true;
      } else {
        batchClasses.add(classId);
      }
    }

    const isValid = errors.length === 0;
    if (isValid) validCount++;
    else invalidCount++;
    if (isDuplicate) dupCount++;

    items.push({
      rowNumber: rowNum,
      data: {
        username,
        password,
        classId,
        academicYear,
      },
      isValid,
      errors,
      isDuplicate,
    });
  });

  return {
    totalRows: rawRows.length,
    validRows: validCount,
    invalidRows: invalidCount,
    duplicateRows: dupCount,
    items,
  };
}

/**
 * Generates Template_Import_Siswa_Guru_BK.xlsx
 * Columns: No, Nama Siswa, Kelas, Guru BK
 */
export function generateBKAssignmentTemplate() {
  const headers = ['No', 'Nama Siswa', 'Kelas', 'Guru BK'];
  const sampleData = [
    [1, 'Ahmad Rizky Pratama', '7A', 'Drs. Bambang Irawan, M.Pd'],
    [2, 'Anindya Putri Kirana', '7A', 'Drs. Bambang Irawan, M.Pd'],
    [3, 'Bagus Prasetyo', '7B', 'Drs. Bambang Irawan, M.Pd'],
    [4, 'Cantika Dewi', '7C', 'Drs. Bambang Irawan, M.Pd'],
    [5, 'Daffa Arya Nugraha', '7D', 'Drs. Bambang Irawan, M.Pd'],
    [6, 'Eka Safitri', '7E', 'Drs. Bambang Irawan, M.Pd'],
    [7, 'Fahmi Reza', '7F', 'Drs. Bambang Irawan, M.Pd'],
    [8, 'Galih Pratama', '7G', 'Siti Aminah, S.Pd'],
    [9, 'Hafiz Alfarizi', '7H', 'Siti Aminah, S.Pd'],
    [10, 'Intan Permata', '8A', 'Siti Aminah, S.Pd'],
    [11, 'Joko Susanto', '8B', 'Siti Aminah, S.Pd'],
    [12, 'Kirana Larasati', '8C', 'Siti Aminah, S.Pd'],
  ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleData]);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 28 },
    { wch: 10 },
    { wch: 30 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Pembagian Siswa BK');
  downloadWorkbook(wb, 'Template_Import_Siswa_Guru_BK.xlsx');
}

/**
 * Validates BK Assignment import rows with format:
 * Nama Siswa, Kelas, Guru BK
 */
export function validateBKAssignmentImport(
  rawRows: any[],
  existingTeachers: Teacher[],
  availableClasses: string[],
  existingStudents: Student[]
): ValidationSummary<BKImportRow> {
  const items: ValidationItemResult<BKImportRow>[] = [];
  let validCount = 0;
  let invalidCount = 0;
  let dupCount = 0;

  const validClassSet = new Set(availableClasses.map((c) => c.toUpperCase()));
  const seenStudentClass = new Set<string>();

  rawRows.forEach((row, idx) => {
    const rowNum = idx + 2;

    const studentName = String(
      findFieldValue(row, ['nama siswa', 'nama_siswa', 'nama', 'peserta didik', 'nama peserta didik']) || ''
    ).trim();

    const classIdRaw = String(
      findFieldValue(row, ['kelas', 'kelas id', 'kelas_id', 'rombel', 'class']) || ''
    ).trim();
    const classId = classIdRaw.toUpperCase();

    const counselorName = String(
      findFieldValue(row, ['guru bk', 'guru_bk', 'konselor', 'nama guru bk', 'guru', 'bk']) || ''
    ).trim();

    const errors: string[] = [];
    let isDuplicate = false;

    if (!classId) errors.push('Kolom Kelas wajib diisi (Contoh: 7A, 8B)');
    else if (!validClassSet.has(classId) && !CLASS_IDS.includes(classId)) {
      errors.push(`Kelas '${classId}' tidak terdaftar dalam rombel sekolah (7A–9H)`);
    }

    if (!counselorName) {
      errors.push('Nama Guru BK wajib diisi');
    }

    const key = `${studentName.toLowerCase()}_${classId}`;
    if (studentName) {
      if (seenStudentClass.has(key)) {
        errors.push(`Siswa '${studentName}' di kelas '${classId}' muncul lebih dari sekali di berkas ini`);
        isDuplicate = true;
      } else {
        seenStudentClass.add(key);
      }
    }

    const isValid = errors.length === 0;
    if (isValid) validCount++;
    else invalidCount++;
    if (isDuplicate) dupCount++;

    items.push({
      rowNumber: rowNum,
      data: {
        studentName: studentName || undefined,
        classId,
        counselorName,
      },
      isValid,
      errors,
      isDuplicate,
    });
  });

  return {
    totalRows: rawRows.length,
    validRows: validCount,
    invalidRows: invalidCount,
    duplicateRows: dupCount,
    items,
  };
}

export interface PicketImportValidatedRow {
  teacherId?: string;
  teacherCode?: string;
  teacherUsername?: string;
  teacherName: string;
  day: PicketDay;
  period: string;
  timeRange: string;
  matchedMaster: boolean;
}

const VALID_PICKET_DAYS: PicketDay[] = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

/**
 * Downloads Template_Master_Piket_Terpadu.xlsx combining BOTH:
 * - Sheet 1: Jadwal Piket Guru (Nama | Hari | Jam Ke | Pukul)
 * - Sheet 2: Piket Gerbang Sekolah (Tanggal | Hari | Petugas 1 | Petugas 2 | Petugas 3 (Opsional) | Waktu | Keterangan)
 * - Sheet 3: Referensi & Panduan (Bell schedule + 2–3 petugas/hari, 1–4x/bulan rules)
 */
export function generatePicketScheduleTemplate(sampleTeachers: Teacher[] = []) {
  const activeTeachers = sampleTeachers.filter((t) => t.status === 'Aktif' && t.name);
  const teacherPool = activeTeachers.length > 0 ? activeTeachers : sampleTeachers;
  const sampleNames =
    teacherPool.length >= 3
      ? teacherPool.slice(0, 12).map((t) => t.name)
      : ['TRI', 'DWI', 'SRI', 'TIO', 'TUI', 'BUDI', 'SITI', 'NURUL', 'AHMAD', 'DEWI', 'HENDRO', 'RINA'];

  const pickName = (idx: number) => sampleNames[idx % sampleNames.length];

  // Sheet 1: Jadwal Piket Guru
  const headers = ['Nama', 'Hari', 'Jam Ke', 'Pukul'];
  const seninRows = getBellSlotsForDay('Senin').map((slot, i) => [
    pickName(i),
    'Senin',
    slot.label,
    slot.pukul,
  ]);
  const selasaRows = getBellSlotsForDay('Selasa')
    .slice(0, 5)
    .map((slot, i) => [pickName(i), 'Selasa', slot.label, slot.pukul]);
  const jumatRows = getBellSlotsForDay('Jumat').map((slot, i) => [
    pickName(i),
    'Jumat',
    slot.label,
    slot.pukul,
  ]);

  const wsPicket = XLSX.utils.aoa_to_sheet([headers, ...seninRows, ...selasaRows, ...jumatRows]);
  wsPicket['!cols'] = [{ wch: 32 }, { wch: 12 }, { wch: 14 }, { wch: 16 }];

  // Sheet 2: Piket Gerbang Sekolah (2 atau 3 Guru/Hari · 1x Sebulan · Rotasi Jan -> Feb)
  const gateHeaders = [
    'Tanggal',
    'Hari',
    'Petugas 1',
    'Petugas 2',
    'Petugas 3 (Opsional)',
    'Waktu',
    'Keterangan',
  ];
  const g = (idx: number, fallback: string) => sampleNames[idx] || fallback;
  const year = new Date().getFullYear();
  const gateSampleRows = [
    [`${year}-01-05`, 'Senin', g(0, 'Nama Guru 1'), g(1, 'Nama Guru 2'), '', '06.30-07.15', 'Piket Gerbang Utama (2 Petugas · Kelompok #1 · Jan)'],
    [`${year}-01-06`, 'Selasa', g(2, 'Nama Guru 3'), g(3, 'Nama Guru 4'), g(4, 'Nama Guru 5'), '06.30-07.15', 'Piket Gerbang Utama (3 Petugas · Kelompok #2 · Jan)'],
    [`${year}-01-07`, 'Rabu', g(5, 'Nama Guru 6'), g(6, 'Nama Guru 7'), '', '06.30-07.15', 'Piket Gerbang Utama (2 Petugas · Kelompok #3 · Jan)'],
    [`${year}-01-08`, 'Kamis', g(7, 'Nama Guru 8'), g(8, 'Nama Guru 9'), g(9, 'Nama Guru 10'), '06.30-07.15', 'Piket Gerbang Utama (3 Petugas · Kelompok #4 · Jan)'],
    [`${year}-02-02`, 'Senin', g(0, 'Nama Guru 1'), g(1, 'Nama Guru 2'), '', '06.30-07.15', 'Piket Gerbang Utama (2 Petugas · Kelompok #1 · Feb)'],
    [`${year}-02-03`, 'Selasa', g(2, 'Nama Guru 3'), g(3, 'Nama Guru 4'), g(4, 'Nama Guru 5'), '06.30-07.15', 'Piket Gerbang Utama (3 Petugas · Kelompok #2 · Feb)'],
    [`${year}-02-04`, 'Rabu', g(5, 'Nama Guru 6'), g(6, 'Nama Guru 7'), '', '06.30-07.15', 'Piket Gerbang Utama (2 Petugas · Kelompok #3 · Feb)'],
    [`${year}-02-05`, 'Kamis', g(7, 'Nama Guru 8'), g(8, 'Nama Guru 9'), g(9, 'Nama Guru 10'), '06.30-07.15', 'Piket Gerbang Utama (3 Petugas · Kelompok #4 · Feb)'],
  ];
  const wsGate = XLSX.utils.aoa_to_sheet([gateHeaders, ...gateSampleRows]);
  wsGate['!cols'] = [
    { wch: 14 },
    { wch: 12 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 15 },
    { wch: 44 },
  ];

  // Sheet 3: Referensi Jam Sekolah & Panduan Terpadu
  const refRows: string[][] = [
    ['PANDUAN TEMPLATE MASTER PIKET TERPADU (JADWAL PIKET GURU + PIKET GERBANG SEKOLAH)'],
    [''],
    ['SHEET 1: Jadwal Piket Guru', 'Kolom: Nama | Hari | Jam Ke | Pukul (sesuai Master Guru agar sinkron otomatis)'],
    ['SHEET 2: Piket Gerbang Sekolah', 'Kolom: Tanggal | Hari | Petugas 1 | Petugas 2 | Petugas 3 (Opsional) | Waktu | Keterangan'],
    ['ATURAN PIKET GERBANG (2-3 ORANG)', '1 hari boleh diisi 2 petugas (kosongkan Petugas 3) ATAU 3 petugas (isi Petugas 1, 2, dan 3).'],
    ['ATURAN FREKUENSI BULANAN (1-4x)', 'Setiap guru dijadwalkan minimal 1 kali dan maksimal 4 kali piket gerbang dalam 1 bulan. Urutan kelompok dapat berulang di bulan berikutnya.'],
    [''],
    ['REFERENSI JAM PELAJARAN & ISTIRAHAT SEKOLAH'],
    ['Hari', 'Jam Ke', 'Pukul', 'Keterangan'],
    ...getBellSlotsForDay('Senin').map((s) => [
      'Senin',
      s.label,
      s.pukul,
      s.type === 'break' ? s.note || 'Istirahat' : 'Jam Pelajaran',
    ]),
    ...getBellSlotsForDay('Selasa').map((s) => [
      'Selasa - Kamis',
      s.label,
      s.pukul,
      s.type === 'break' ? s.note || 'Istirahat' : 'Jam Pelajaran',
    ]),
    ...getBellSlotsForDay('Jumat').map((s) => [
      'Jumat',
      s.label,
      s.pukul,
      s.type === 'break' ? s.note || 'Istirahat' : 'Jam Pelajaran',
    ]),
  ];
  const wsRef = XLSX.utils.aoa_to_sheet(refRows);
  wsRef['!cols'] = [{ wch: 32 }, { wch: 24 }, { wch: 20 }, { wch: 52 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsPicket, 'Jadwal Piket Guru');
  XLSX.utils.book_append_sheet(wb, wsGate, 'Piket Gerbang Sekolah');
  XLSX.utils.book_append_sheet(wb, wsRef, 'Referensi & Panduan');
  downloadWorkbook(wb, 'Template_Master_Piket_Terpadu.xlsx');
}

/**
 * Exports current Master Jadwal Piket Guru AND Piket Gerbang Sekolah into a single unified workbook:
 * - Sheet 1: Jadwal Piket Guru (Nama | Hari | Jam Ke | Pukul)
 * - Sheet 2: Piket Gerbang Sekolah (Tanggal | Hari | Petugas 1 | Petugas 2 | Petugas 3 (Opsional) | Waktu | Keterangan)
 */
export function exportPicketScheduleMaster(
  picketSchedules: PicketScheduleItem[],
  gateSchedules: GatePicketScheduleItem[] = []
) {
  const headers = ['Nama', 'Hari', 'Jam Ke', 'Pukul'];
  const dayOrder: Record<string, number> = {
    Senin: 1,
    Selasa: 2,
    Rabu: 3,
    Kamis: 4,
    Jumat: 5,
    Sabtu: 6,
  };
  const sorted = [...picketSchedules].sort((a, b) => {
    const dDiff = (dayOrder[a.day] || 99) - (dayOrder[b.day] || 99);
    if (dDiff !== 0) return dDiff;
    return getSlotSortOrder(a.day, a.period) - getSlotSortOrder(b.day, b.period);
  });

  const rows = sorted.map((p) => [
    p.teacherName,
    p.day,
    p.period,
    p.timeRange || getBellSlotByLabel(p.day, p.period)?.pukul || '',
  ]);
  const wsPicket = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  wsPicket['!cols'] = [{ wch: 32 }, { wch: 12 }, { wch: 14 }, { wch: 16 }];

  // Sheet 2: Piket Gerbang Sekolah (2 atau 3 Petugas)
  const gateHeaders = [
    'Tanggal',
    'Hari',
    'Petugas 1',
    'Petugas 2',
    'Petugas 3 (Opsional)',
    'Waktu',
    'Keterangan',
  ];
  const sortedGate = [...gateSchedules].sort((a, b) => a.date.localeCompare(b.date));
  const gateRows = sortedGate.map((g) => [
    g.date,
    g.day,
    g.teacher1Name,
    g.teacher2Name,
    g.teacher3Name || '',
    g.timeRange || '06.30-07.15',
    g.notes || `Penjagaan Piket Gerbang Sekolah (${g.teacher3Name ? '3 Petugas' : '2 Petugas'})`,
  ]);
  const wsGate = XLSX.utils.aoa_to_sheet([gateHeaders, ...gateRows]);
  wsGate['!cols'] = [
    { wch: 14 },
    { wch: 12 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 15 },
    { wch: 40 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsPicket, 'Jadwal Piket Guru');
  XLSX.utils.book_append_sheet(wb, wsGate, 'Piket Gerbang Sekolah');
  downloadWorkbook(wb, `Master_Piket_Terpadu_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * Validates Excel rows for Jadwal Piket Guru import.
 * Expected 4 columns (in order): Nama | Hari | Jam Ke | Pukul
 * - Supports blank Hari carry-over from previous valid row (e.g. merged Excel day blocks).
 * - Automatically fills Pukul from school bell schedule when left empty.
 */
export function validatePicketScheduleImport(
  rawRows: Record<string, any>[],
  existingTeachers: Teacher[]
): ValidationSummary<PicketImportValidatedRow> {
  const items: ValidationItemResult<PicketImportValidatedRow>[] = [];
  const seenKeys = new Set<string>();
  let validCount = 0;
  let invalidCount = 0;
  let dupCount = 0;
  let lastValidDay: PicketDay | '' = '';

  rawRows.forEach((row, idx) => {
    const rowNum = idx + 2;

    const rawName = String(
      findFieldValue(row, ['nama', 'nama guru', 'nama_guru', 'guru', 'guru piket', 'petugas piket']) || ''
    ).trim();

    const rawHari = String(
      findFieldValue(row, ['hari', 'day', 'hari piket']) || ''
    ).trim();

    const rawJamKe = String(
      findFieldValue(row, ['jam ke', 'jam_ke', 'jam ke-', 'jam', 'jp', 'sesi', 'shift']) ?? ''
    ).trim();

    const rawPukul = String(
      findFieldValue(row, ['pukul', 'waktu', 'jam pukul', 'jam_pukul', 'time', 'jam waktu', 'rentang waktu']) || ''
    ).trim();

    const errors: string[] = [];
    let isDuplicate = false;

    if (!rawName) {
      errors.push('Kolom Nama wajib diisi');
    }

    // Normalize Hari (supports carry-over if blank cell under previous day row)
    const hariLower = rawHari.toLowerCase().replace(/[^a-z]/g, '');
    let normalizedDay: PicketDay = 'Senin';
    const dayLookup: Record<string, PicketDay> = {
      senin: 'Senin',
      selasa: 'Selasa',
      rabu: 'Rabu',
      kamis: 'Kamis',
      jumat: 'Jumat',
      jumaat: 'Jumat',
      sabtu: 'Sabtu',
    };
    if (!rawHari) {
      if (lastValidDay) {
        normalizedDay = lastValidDay;
      } else {
        errors.push('Kolom Hari wajib diisi (Senin–Jumat)');
      }
    } else if (dayLookup[hariLower]) {
      normalizedDay = dayLookup[hariLower];
      lastValidDay = normalizedDay;
    } else {
      const partial = VALID_PICKET_DAYS.find((d) => d.toLowerCase().startsWith(hariLower.slice(0, 3)));
      if (partial) {
        normalizedDay = partial;
        lastValidDay = normalizedDay;
      } else {
        errors.push(`Hari '${rawHari}' tidak valid (gunakan Senin, Selasa, Rabu, Kamis, atau Jumat)`);
      }
    }

    // Clean & normalize Jam Ke (supports '1'..'9', 'Istirahat 1', 'Istirahat 2', 'Istirahat 3')
    const cleanedPeriod = normalizePicketPeriodLabel(rawJamKe);
    if (!cleanedPeriod) {
      errors.push('Kolom Jam Ke wajib diisi (contoh: 1, 2, 3, Istirahat 1, 4, dst.)');
    }

    // Normalize Pukul or auto-fill from exact school bell schedule
    const matchedBell = cleanedPeriod ? getBellSlotByLabel(normalizedDay, cleanedPeriod) : undefined;
    let resolvedTimeRange = '';
    if (rawPukul) {
      resolvedTimeRange = formatDotTime(rawPukul)
        .replace(/\s*[-–—]\s*/g, '-')
        .replace(/\s+/g, ' ')
        .trim();
    } else if (matchedBell) {
      resolvedTimeRange = matchedBell.pukul;
    }

    // Match against Master Teachers (normalized person name FIRST)
    const normInputName = normalizePersonName(rawName);
    let matchedTeacher: Teacher | undefined;
    if (rawName) {
      matchedTeacher =
        existingTeachers.find((t) => t.name.trim().toLowerCase() === rawName.toLowerCase()) ||
        (normInputName.length >= 3
          ? existingTeachers.find((t) => {
              const normT = normalizePersonName(t.name);
              return normT === normInputName && normT.length >= 3;
            })
          : undefined) ||
        existingTeachers.find((t) => t.username.trim().toLowerCase() === rawName.toLowerCase());
    }

    const finalTeacherName = matchedTeacher?.name || rawName;
    const dedupKey = `${normalizePersonName(finalTeacherName) || finalTeacherName.toLowerCase()}_${normalizedDay}_${cleanedPeriod.toLowerCase()}`;
    if (finalTeacherName && cleanedPeriod && errors.length === 0) {
      if (seenKeys.has(dedupKey)) {
        errors.push(
          `Jadwal piket duplikat dalam file (${finalTeacherName}, ${normalizedDay} ${formatJamKeDisplay(cleanedPeriod)})`
        );
        isDuplicate = true;
      } else {
        seenKeys.add(dedupKey);
      }
    }

    const isValid = errors.length === 0;
    if (isValid) validCount++;
    else invalidCount++;
    if (isDuplicate) dupCount++;

    items.push({
      rowNumber: rowNum,
      data: {
        teacherId: matchedTeacher?.id,
        teacherCode: matchedTeacher?.teacherCode,
        teacherUsername: matchedTeacher?.username,
        teacherName: finalTeacherName,
        day: normalizedDay,
        period: cleanedPeriod,
        timeRange: resolvedTimeRange,
        matchedMaster: Boolean(matchedTeacher),
      },
      isValid,
      errors,
      isDuplicate,
    });
  });

  return {
    totalRows: rawRows.length,
    validRows: validCount,
    invalidRows: invalidCount,
    duplicateRows: dupCount,
    items,
  };
}

// ==================== MASTER JADWAL PIKET GERBANG SEKOLAH (2 ATAU 3 GURU / HARI · 1x SEBULAN) ====================

export interface GatePicketImportValidatedRow {
  date: string; // YYYY-MM-DD
  day: PicketDay;
  monthKey: string; // YYYY-MM
  slotOrder: number;
  timeRange: string;
  teacher1Id?: string;
  teacher1Code?: string;
  teacher1Username?: string;
  teacher1Name: string;
  teacher2Id?: string;
  teacher2Code?: string;
  teacher2Username?: string;
  teacher2Name: string;
  teacher3Id?: string;
  teacher3Code?: string;
  teacher3Username?: string;
  teacher3Name?: string;
  notes?: string;
  matchedMaster1: boolean;
  matchedMaster2: boolean;
  matchedMaster3: boolean;
}

/**
 * Parses Excel date values (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, or Excel serial numbers) into YYYY-MM-DD.
 */
const parseExcelDateToISO = (raw: unknown): string => {
  if (raw === null || raw === undefined || raw === '') return '';

  // Excel numeric serial date
  if (typeof raw === 'number' && raw > 20000 && raw < 80000) {
    const excelEpoch = new Date(Date.UTC(1899, 11, 30));
    const dt = new Date(excelEpoch.getTime() + Math.round(raw) * 86400000);
    if (!Number.isNaN(dt.getTime())) {
      return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
        dt.getUTCDate()
      ).padStart(2, '0')}`;
    }
  }

  const str = String(raw).trim();
  if (!str) return '';

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Fallback JS Date parse
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(
      parsed.getDate()
    ).padStart(2, '0')}`;
  }

  return '';
};

/**
 * Generates Template_Master_Piket_Gerbang_Sekolah.xlsx (delegates to unified columns with Petugas 1, 2, 3 Opsional)
 */
export function generateGatePicketTemplate(existingTeachers: Teacher[] = []) {
  generatePicketScheduleTemplate(existingTeachers);
}

/**
 * Exports current Master Jadwal Piket Gerbang Sekolah to Excel (.xlsx) with 2–3 officer columns.
 */
export function exportGatePicketScheduleMaster(
  gateSchedules: GatePicketScheduleItem[],
  monthLabel?: string
) {
  const headers = [
    'Tanggal',
    'Hari',
    'Petugas 1',
    'Petugas 2',
    'Petugas 3 (Opsional)',
    'Waktu',
    'Keterangan',
  ];
  const sorted = [...gateSchedules].sort((a, b) => a.date.localeCompare(b.date));
  const rows = sorted.map((g) => [
    g.date,
    g.day,
    g.teacher1Name,
    g.teacher2Name,
    g.teacher3Name || '',
    g.timeRange || '06.30-07.15',
    g.notes || `Penjagaan Piket Gerbang Sekolah (${g.teacher3Name ? '3 Petugas' : '2 Petugas'})`,
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [
    { wch: 14 },
    { wch: 12 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 15 },
    { wch: 40 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Piket Gerbang Sekolah');
  const suffix = monthLabel ? `_${monthLabel}` : `_${new Date().toISOString().slice(0, 10)}`;
  downloadWorkbook(wb, `Master_Piket_Gerbang_Sekolah${suffix}.xlsx`);
}

export const MAX_GATE_PICKET_PER_MONTH = 4;

/**
 * Validates Excel rows for Master Jadwal Piket Gerbang Sekolah import.
 * Supports 2 OR 3 distinct teachers per date (Petugas 1, Petugas 2, optional Petugas 3)
 * and enforces min 1x and max 4x per month per teacher.
 */
export function validateGatePicketImport(
  rawRows: Record<string, any>[],
  existingTeachers: Teacher[]
): ValidationSummary<GatePicketImportValidatedRow> {
  const items: ValidationItemResult<GatePicketImportValidatedRow>[] = [];
  const seenDates = new Set<string>();
  const teacherMonthCount = new Map<string, number>(); // `${monthKey}::${normTeacherName}` -> count (max 4)
  const monthSlotCounter: Record<string, number> = {};

  let validCount = 0;
  let invalidCount = 0;
  let dupCount = 0;

  const findTeacher = (name: string): Teacher | undefined => {
    const clean = name.trim();
    if (!clean) return undefined;
    const norm = normalizePersonName(clean);
    return (
      existingTeachers.find((t) => t.name.trim().toLowerCase() === clean.toLowerCase()) ||
      (norm.length >= 3
        ? existingTeachers.find((t) => {
            const normT = normalizePersonName(t.name);
            return normT === norm && normT.length >= 3;
          })
        : undefined) ||
      existingTeachers.find((t) => t.username.trim().toLowerCase() === clean.toLowerCase())
    );
  };

  rawRows.forEach((row, idx) => {
    const rowNum = idx + 2;
    const rawDate = findFieldValue(row, ['tanggal', 'tgl', 'date', 'tanggal piket']);
    const rawT1 = String(
      findFieldValue(row, ['petugas 1', 'petugas_1', 'guru 1', 'guru_1', 'nama 1', 'petugas pertama']) || ''
    ).trim();
    const rawT2 = String(
      findFieldValue(row, ['petugas 2', 'petugas_2', 'guru 2', 'guru_2', 'nama 2', 'petugas kedua']) || ''
    ).trim();
    const rawT3 = String(
      findFieldValue(row, [
        'petugas 3',
        'petugas 3 (opsional)',
        'petugas_3',
        'guru 3',
        'guru_3',
        'nama 3',
        'petugas ketiga',
      ]) || ''
    ).trim();
    const rawTime = String(
      findFieldValue(row, ['waktu', 'pukul', 'jam', 'jam piket']) || '06.30-07.15'
    ).trim();
    const rawNotes = String(
      findFieldValue(row, ['keterangan', 'catatan', 'pos', 'lokasi', 'notes']) || ''
    ).trim();

    const errors: string[] = [];
    let isDuplicate = false;

    const dateISO = parseExcelDateToISO(rawDate);
    if (!dateISO) {
      errors.push('Kolom Tanggal tidak valid (gunakan YYYY-MM-DD atau DD/MM/YYYY)');
    }
    if (!rawT1) {
      errors.push('Kolom Petugas 1 wajib diisi');
    }
    if (!rawT2) {
      errors.push('Kolom Petugas 2 wajib diisi (minimal 2 petugas per tanggal)');
    }

    const matched1 = findTeacher(rawT1);
    const matched2 = findTeacher(rawT2);
    const matched3 = rawT3 ? findTeacher(rawT3) : undefined;
    const name1 = matched1?.name || rawT1;
    const name2 = matched2?.name || rawT2;
    const name3 = rawT3 ? matched3?.name || rawT3 : '';
    const norm1 = normalizePersonName(name1) || name1.toLowerCase();
    const norm2 = normalizePersonName(name2) || name2.toLowerCase();
    const norm3 = name3 ? normalizePersonName(name3) || name3.toLowerCase() : '';

    if (norm1 && norm2 && norm1 === norm2) {
      errors.push('Petugas 1 dan Petugas 2 tidak boleh orang yang sama');
    }
    if (norm3 && ((norm1 && norm3 === norm1) || (norm2 && norm3 === norm2))) {
      errors.push('Petugas 3 tidak boleh sama dengan Petugas 1 atau Petugas 2');
    }

    const monthKey = dateISO ? dateISO.slice(0, 7) : '';
    const dayName: PicketDay = dateISO ? getIndonesianDayName(dateISO) : 'Senin';

    if (dateISO) {
      if (seenDates.has(dateISO)) {
        errors.push(`Tanggal ${dateISO} duplikat di dalam berkas Excel`);
        isDuplicate = true;
      } else {
        seenDates.add(dateISO);
      }
    }

    const checkMonthQuota = (normVal: string, labelName: string) => {
      if (!monthKey || !normVal) return;
      const k = `${monthKey}::${normVal}`;
      const existingCount = teacherMonthCount.get(k) || 0;
      if (existingCount >= MAX_GATE_PICKET_PER_MONTH) {
        errors.push(
          `Guru '${labelName}' melebihi batas maksimal ${MAX_GATE_PICKET_PER_MONTH} kali pada bulan ${monthKey} (aturan: 1–${MAX_GATE_PICKET_PER_MONTH}x sebulan)`
        );
        isDuplicate = true;
      }
    };

    checkMonthQuota(norm1, name1);
    checkMonthQuota(norm2, name2);
    if (norm3) checkMonthQuota(norm3, name3);

    const isValid = errors.length === 0;
    if (isValid) {
      validCount++;
      monthSlotCounter[monthKey] = (monthSlotCounter[monthKey] || 0) + 1;
      if (monthKey && norm1) {
        const k1 = `${monthKey}::${norm1}`;
        teacherMonthCount.set(k1, (teacherMonthCount.get(k1) || 0) + 1);
      }
      if (monthKey && norm2) {
        const k2 = `${monthKey}::${norm2}`;
        teacherMonthCount.set(k2, (teacherMonthCount.get(k2) || 0) + 1);
      }
      if (monthKey && norm3) {
        const k3 = `${monthKey}::${norm3}`;
        teacherMonthCount.set(k3, (teacherMonthCount.get(k3) || 0) + 1);
      }
    } else {
      invalidCount++;
    }
    if (isDuplicate) dupCount++;

    items.push({
      rowNumber: rowNum,
      data: {
        date: dateISO,
        day: dayName,
        monthKey,
        slotOrder: monthSlotCounter[monthKey] || idx + 1,
        timeRange: rawTime || '06.30-07.15',
        teacher1Id: matched1?.id,
        teacher1Code: matched1?.teacherCode,
        teacher1Username: matched1?.username,
        teacher1Name: name1,
        teacher2Id: matched2?.id,
        teacher2Code: matched2?.teacherCode,
        teacher2Username: matched2?.username,
        teacher2Name: name2,
        teacher3Id: name3 ? matched3?.id : undefined,
        teacher3Code: name3 ? matched3?.teacherCode : undefined,
        teacher3Username: name3 ? matched3?.username : undefined,
        teacher3Name: name3 || undefined,
        notes:
          rawNotes ||
          `Penjagaan Piket Gerbang Sekolah (${name3 ? '3 Petugas' : '2 Petugas'})`,
        matchedMaster1: Boolean(matched1),
        matchedMaster2: Boolean(matched2),
        matchedMaster3: name3 ? Boolean(matched3) : true,
      },
      isValid,
      errors,
      isDuplicate,
    });
  });

  return {
    totalRows: rawRows.length,
    validRows: validCount,
    invalidRows: invalidCount,
    duplicateRows: dupCount,
    items,
  };
}

