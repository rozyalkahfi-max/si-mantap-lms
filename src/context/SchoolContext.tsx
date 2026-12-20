import React, { createContext, useContext, useState, useEffect, useMemo, useRef } from 'react';
import {
  Student,
  StudentReligion,
  Teacher,
  ClassRoom,
  Subject,
  ScheduleItem,
  AttendanceSession,
  AttendanceStatus,
  Period1AlpaMeta,
  WalasAttendanceSlot,
  StudentGrade,
  DailyScoreRecord,
  AttitudeAssessment,
  ViolationRecord,
  ViolationRule,
  CounselingRecord,
  SchoolSettings,
  SystemNotification,
  ActivityLog,
  WaliKelasImportRow,
  UserRole,
  BKAssignment,
  BKImportRow,
  PicketScheduleItem,
  PicketJournalEntry,
  GatePicketScheduleItem,
} from '../types';
import { SchoolStorage, CLASS_IDS, isTeacherBK, sanitizeScheduleItem, FullBackupPayload } from '../utils/storage';
import { useAuth } from './AuthContext';
import {
  isCloudBackendConfigured,
  isCloudflareD1Active,
  fetchAllSchoolCollections,
  fetchSelectedSchoolCollections,
  hasNonEmptyCloudPayload,
  hasPendingCollectionSync,
  markCollectionSynced,
  scheduleCollectionSync,
  subscribeToSchoolStore,
  SchoolCollectionKey,
} from '../lib/supabase';
import { generateUniqueRecordId } from '../utils/collectionMergeEngine';
import { normalizePersonName, resolveTeacherProfile } from '../utils/teacherScheduleHelper';
import {
  showChromeNotification,
  playNotificationChime,
  registerNotificationServiceWorker,
} from '../utils/browserNotification';
import {
  getWalasDailyScheduleId,
  getWalasSlotForLesson,
  isKbmJournalSession,
  isWalasDailySession,
} from '../utils/attendancePolicyHelper';
import { getIndonesianDayFromDate } from '../utils/attendanceDeadlineHelper';
import { detectSubjectReligion } from '../utils/religionHelper';

interface ScheduleConflict {
  hasConflict: boolean;
  message?: string;
  conflictType?: 'class_conflict' | 'teacher_conflict' | 'time_conflict';
}

export type OperationalDataCategory =
  | 'attendance_sessions'
  | 'grades'
  | 'daily_scores'
  | 'picket_journals'
  | 'attitudes'
  | 'violations'
  | 'counseling'
  | 'notifications'
  | 'activity_logs';

interface SchoolContextType {
  settings: SchoolSettings;
  updateSettings: (newSettings: Partial<SchoolSettings>) => void;
  exportDataBackup: () => void;
  restoreDataBackup: (jsonContent: string) => { success: boolean; message: string; counts?: Record<string, number> };
  isDataProtected: boolean;
  setIsDataProtected: (protectedMode: boolean) => void;

  students: Student[];
  addStudent: (student: Omit<Student, 'id'>) => Student;
  updateStudent: (id: string, updates: Partial<Student>) => void;
  deleteStudent: (id: string) => void;
  deleteStudentsBatch: (ids: string[]) => void;
  deleteStudentsByGrade: (grade: string) => number;
  deleteAllStudents: () => void;
  resetDefaultStudents: () => void;
  updateStudentsReligionBatch: (ids: string[], religion: StudentReligion) => number;
  importStudentsBatch: (newStudents: Partial<Student>[]) => { added: number; updated: number; skipped: number };

  teachers: Teacher[];
  addTeacher: (teacher: Omit<Teacher, 'id'>) => Teacher;
  updateTeacher: (id: string, updates: Partial<Teacher>) => void;
  deleteTeacher: (id: string) => void;
  deleteTeachersBatch: (ids: string[]) => void;
  deleteAllTeachers: () => void;
  resetDefaultTeachers: () => void;
  importTeachersBatch: (newTeachers: any[]) => { added: number; merged: number };
  importWaliKelasBatch: (rows: WaliKelasImportRow[]) => { added: number; updated: number; total: number };

  classes: ClassRoom[];
  addClass: (c: ClassRoom) => void;
  updateClass: (classId: string, updates: Partial<ClassRoom>) => void;
  deleteClass: (classId: string) => void;
  resetDefaultClasses: () => void;
  importClassesBatch: (newClasses: Partial<ClassRoom>[]) => { added: number; updated: number };

  subjects: Subject[];
  addSubject: (subject: Subject) => void;
  updateSubject: (code: string, updates: Partial<Subject>) => void;
  deleteSubject: (code: string) => void;
  deleteSubjectsBatch: (codes: string[]) => void;
  deleteAllSubjects: () => void;
  resetDefaultSubjects: () => void;
  importSubjectsBatch: (newSubjects: Subject[]) => { added: number };

  schedules: ScheduleItem[];
  addSchedule: (item: Omit<ScheduleItem, 'id'>) => { success: boolean; conflict?: string };
  addSchedulesBatch: (
    items: Omit<ScheduleItem, 'id'>[],
    options?: { replaceIds?: string[]; skipConflicts?: boolean }
  ) => { added: number; skipped: number; conflicts: string[] };
  updateSchedule: (id: string, updates: Partial<ScheduleItem>) => { success: boolean; conflict?: string };
  deleteSchedule: (id: string) => void;
  deleteSchedulesBatch: (ids: string[]) => number;
  deleteSchedulesByClass: (classId: string) => number;
  deleteAllSchedules: () => void;
  resetDefaultSchedules: () => void;
  checkScheduleConflict: (item: Omit<ScheduleItem, 'id'>, excludeId?: string) => ScheduleConflict;
  importSchedulesBatch: (newSchedules: any[]) => { added: number };

  attendanceSessions: AttendanceSession[];
  saveAttendanceSession: (session: Omit<AttendanceSession, 'id' | 'submittedAt'>) => void;
  saveWalasDailyAttendance: (params: {
    classId: string;
    date: string;
    slot: WalasAttendanceSlot;
    walasCode: string;
    walasName: string;
    records: Record<string, AttendanceStatus>;
    walasNotes?: Record<string, string>;
    notes?: string;
  }) => void;
  deleteAttendanceSession: (id: string) => void;
  getAttendanceForSchedule: (scheduleId: string, date: string) => AttendanceSession | undefined;

  grades: StudentGrade[];
  saveStudentGrade: (grade: Omit<StudentGrade, 'id' | 'finalScore' | 'letterGrade' | 'status'>) => void;
  saveBatchGrades: (gradesList: Partial<StudentGrade>[]) => void;
  deleteGrade: (id: string) => void;
  dailyScores: DailyScoreRecord[];
  saveDailyScoreBatch: (scores: DailyScoreRecord[]) => void;
  deleteDailyScore: (id: string) => void;

  violations: ViolationRecord[];
  addViolation: (record: Omit<ViolationRecord, 'id'>) => void;
  updateViolation: (id: string, updates: Partial<ViolationRecord>) => void;
  deleteViolation: (id: string) => void;
  getStudentPoints: (studentId: string) => number;
  getStudentViolationCategory: (points: number) => { label: string; color: string; badge: string };

  violationRules: ViolationRule[];
  addViolationRule: (rule: ViolationRule) => void;
  updateViolationRule: (id: string, updates: Partial<ViolationRule>) => void;
  deleteViolationRule: (id: string) => void;
  resetDefaultViolationRules: () => void;
  importViolationRulesBatch: (rules: ViolationRule[]) => { added: number };

  counselingRecords: CounselingRecord[];
  addCounselingRecord: (record: Omit<CounselingRecord, 'id'>) => void;
  updateCounselingRecord: (id: string, updates: Partial<CounselingRecord>) => void;
  deleteCounselingRecord: (id: string) => void;
  priorityBkStudents: { student: Student; totalPoints: number; violations: ViolationRecord[]; latestCounseling?: CounselingRecord }[];

  bkAssignments: BKAssignment[];
  assignClassesToBK: (counselorIdentifier: string, classIds: string[]) => void;
  assignStudentToBK: (studentId: string, counselorIdentifier: string) => void;
  importBKAssignmentsBatch: (rows: BKImportRow[]) => { added: number; updated: number; total: number };
  getBKForClass: (classId: string) => Teacher | undefined;
  getBKForStudent: (studentId: string, classId: string) => Teacher | undefined;
  getBKAssignedClasses: (counselorIdentifier: string) => string[];
  getBKAssignedStudents: (counselorIdentifier: string) => Student[];

  attitudes: AttitudeAssessment[];
  saveAttitude: (attitude: Omit<AttitudeAssessment, 'id'>) => void;
  deleteAttitude: (id: string) => void;

  notifications: SystemNotification[];
  visibleNotifications: SystemNotification[];
  addNotification: (notif: Omit<SystemNotification, 'id' | 'createdAt' | 'read'>) => void;
  markNotificationRead: (id: string) => void;
  deleteNotification: (id: string) => void;
  unreadNotificationCount: number;
  latestIncomingAlert: SystemNotification | null;
  dismissIncomingAlert: () => void;

  picketSchedules: PicketScheduleItem[];
  addPicketSchedule: (item: Omit<PicketScheduleItem, 'id'>) => void;
  updatePicketSchedule: (id: string, updates: Partial<PicketScheduleItem>) => void;
  deletePicketSchedule: (id: string) => void;
  deleteAllPicketSchedules: () => void;
  importPicketSchedulesBatch: (
    items: Omit<PicketScheduleItem, 'id'>[],
    mode?: 'replace' | 'append'
  ) => { added: number };

  picketJournals: PicketJournalEntry[];
  addPicketJournal: (
    entry: Omit<PicketJournalEntry, 'id' | 'createdAt'>,
    linkedViolation?: Omit<ViolationRecord, 'id'>
  ) => PicketJournalEntry;
  updatePicketJournal: (id: string, updates: Partial<PicketJournalEntry>) => void;
  deletePicketJournal: (id: string) => void;

  gatePicketSchedules: GatePicketScheduleItem[];
  addGatePicketSchedule: (item: Omit<GatePicketScheduleItem, 'id'>) => void;
  updateGatePicketSchedule: (id: string, updates: Partial<GatePicketScheduleItem>) => void;
  deleteGatePicketSchedule: (id: string) => void;
  deleteGatePicketSchedulesByMonth: (monthKey: string) => number;
  deleteAllGatePicketSchedules: () => void;
  importGatePicketSchedulesBatch: (
    items: Omit<GatePicketScheduleItem, 'id'>[],
    mode?: 'replace' | 'append' | 'replace_months'
  ) => { added: number };

  activityLogs: ActivityLog[];
  logAction: (action: string, category: any, details: string) => void;
  resetOperationalData: (
    categories: OperationalDataCategory[],
    options?: { switchToSemester?: 'Ganjil' | 'Genap'; academicYear?: string }
  ) => { clearedCounts: Record<OperationalDataCategory, number>; totalCleared: number };
  clearAllExceptAdmin: () => void;
}

const SchoolContext = createContext<SchoolContextType | undefined>(undefined);

export const SchoolProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, activeRole, isAuthInitializing, createUser, allUsers, updateUser, replaceAllUsers } = useAuth();

  const [settings, setSettings] = useState<SchoolSettings>(() => SchoolStorage.getSettings());
  const [students, setStudents] = useState<Student[]>(() => SchoolStorage.getStudents());
  const [teachers, setTeachers] = useState<Teacher[]>(() => {
    const raw = SchoolStorage.getTeachers();
    let hasDirty = false;
    const cleaned = raw.map((t) => {
      // Teachers without BK role/subject should never have isBK or bkClasses
      if (!isTeacherBK(t) && (t.isBK || (t.bkClasses && t.bkClasses.length > 0))) {
        hasDirty = true;
        return { ...t, isBK: false, bkClasses: [] };
      }
      return t;
    });
    if (hasDirty) {
      SchoolStorage.saveTeachers(cleaned);
    }
    return cleaned;
  });
  const [classes, setClasses] = useState<ClassRoom[]>(() => SchoolStorage.getClasses());
  const [subjects, setSubjects] = useState<Subject[]>(() => SchoolStorage.getSubjects());
  const [schedules, setSchedules] = useState<ScheduleItem[]>(() => SchoolStorage.getSchedules());
  const [attendanceSessions, setAttendanceSessions] = useState<AttendanceSession[]>(() => SchoolStorage.getAttendanceSessions());
  const [grades, setGrades] = useState<StudentGrade[]>(() => SchoolStorage.getGrades());
  const [violations, setViolations] = useState<ViolationRecord[]>(() => SchoolStorage.getViolations());
  const [violationRules, setViolationRules] = useState<ViolationRule[]>(() => SchoolStorage.getViolationRules());
  const [dailyScores, setDailyScores] = useState<DailyScoreRecord[]>(() => SchoolStorage.getDailyScores());
  const [counselingRecords, setCounselingRecords] = useState<CounselingRecord[]>(() => SchoolStorage.getCounselingRecords());
  const [bkAssignments, setBkAssignments] = useState<BKAssignment[]>(() => {
    const saved = SchoolStorage.getBKAssignments();
    const currentTeachers = SchoolStorage.getTeachers();
    const nonBkTeacherIds = new Set(
      currentTeachers.filter((t) => !isTeacherBK(t)).map((t) => t.id)
    );
    const nonBkTeacherNames = new Set(
      currentTeachers.filter((t) => !isTeacherBK(t)).map((t) => t.name.toLowerCase().trim())
    );

    if (saved && saved.length > 0) {
      // Purge any corrupted assignments linked to non-BK teachers (e.g. from previous hardcoded G15/G16 codes)
      const filtered = saved.filter(
        (a) =>
          !nonBkTeacherIds.has(a.counselorId) &&
          !nonBkTeacherNames.has((a.counselorName || '').toLowerCase().trim())
      );
      if (filtered.length !== saved.length) {
        SchoolStorage.saveBKAssignments(filtered);
      }
      return filtered;
    }

    // Default setup: only map to genuine BK teachers
    const realBKs = currentTeachers.filter(isTeacherBK);
    const defaultList: BKAssignment[] = [];
    if (realBKs.length > 0) {
      const g1 = realBKs[0];
      ['7A', '7B', '7C', '7D', '7E', '7F'].forEach((cid) => {
        defaultList.push({
          id: `BKA_INIT_${cid}`,
          counselorId: g1.id,
          counselorName: g1.name,
          classId: cid,
          assignedAt: new Date().toISOString(),
        });
      });
      if (realBKs.length > 1) {
        const g2 = realBKs[1];
        ['7G', '7H', '8A', '8B', '8C', '8D'].forEach((cid) => {
          defaultList.push({
            id: `BKA_INIT_${cid}`,
            counselorId: g2.id,
            counselorName: g2.name,
            classId: cid,
            assignedAt: new Date().toISOString(),
          });
        });
      }
    }
    return defaultList;
  });
  const [attitudes, setAttitudes] = useState<AttitudeAssessment[]>(() => SchoolStorage.getAttitudes());
  const [notifications, setNotifications] = useState<SystemNotification[]>(() => SchoolStorage.getNotifications());
  const [picketSchedules, setPicketSchedules] = useState<PicketScheduleItem[]>(() => SchoolStorage.getPicketSchedules());
  const [picketJournals, setPicketJournals] = useState<PicketJournalEntry[]>(() => SchoolStorage.getPicketJournals());
  const [gatePicketSchedules, setGatePicketSchedules] = useState<GatePicketScheduleItem[]>(() =>
    SchoolStorage.getGatePicketSchedules()
  );
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>(() => SchoolStorage.getActivityLogs());
  const [latestIncomingAlert, setLatestIncomingAlert] = useState<SystemNotification | null>(null);

  const cloudReadyRef = useRef<boolean>(false);
  const initialLocalSnapshotRef = useRef({
    settings,
    students,
    teachers,
    classes,
    subjects,
    schedules,
    attendance_sessions: attendanceSessions,
    grades,
    violations,
    violation_rules: violationRules,
    daily_scores: dailyScores,
    counseling: counselingRecords,
    bk_assignments: bkAssignments,
    attitudes,
    notifications,
    picket_schedules: picketSchedules,
    picket_journals: picketJournals,
    gate_picket_schedules: gatePicketSchedules,
    activity_logs: activityLogs,
  });

  const applyRemoteCollection = (key: SchoolCollectionKey, payload: unknown) => {
    switch (key) {
      case 'settings':
        if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
          setSettings((prev) => ({ ...prev, ...(payload as Partial<SchoolSettings>) }));
        }
        break;
      case 'students':
        if (Array.isArray(payload)) setStudents(payload as Student[]);
        break;
      case 'teachers':
        if (Array.isArray(payload)) {
          setTeachers(payload as Teacher[]);
        }
        break;
      case 'classes':
        if (Array.isArray(payload)) setClasses(payload as ClassRoom[]);
        break;
      case 'subjects':
        if (Array.isArray(payload)) setSubjects(payload as Subject[]);
        break;
      case 'schedules':
        if (Array.isArray(payload)) setSchedules((payload as ScheduleItem[]).map(sanitizeScheduleItem));
        break;
      case 'attendance_sessions':
        if (Array.isArray(payload)) setAttendanceSessions(payload as AttendanceSession[]);
        break;
      case 'grades':
        if (Array.isArray(payload)) setGrades(payload as StudentGrade[]);
        break;
      case 'daily_scores':
        if (Array.isArray(payload)) setDailyScores(payload as DailyScoreRecord[]);
        break;
      case 'violations':
        if (Array.isArray(payload)) setViolations(payload as ViolationRecord[]);
        break;
      case 'violation_rules':
        if (Array.isArray(payload)) setViolationRules(payload as ViolationRule[]);
        break;
      case 'counseling':
        if (Array.isArray(payload)) setCounselingRecords(payload as CounselingRecord[]);
        break;
      case 'bk_assignments':
        if (Array.isArray(payload)) setBkAssignments(payload as BKAssignment[]);
        break;
      case 'attitudes':
        if (Array.isArray(payload)) setAttitudes(payload as AttitudeAssessment[]);
        break;
      case 'notifications':
        if (Array.isArray(payload)) setNotifications(payload as SystemNotification[]);
        break;
      case 'picket_schedules':
        if (Array.isArray(payload)) setPicketSchedules(payload as PicketScheduleItem[]);
        break;
      case 'picket_journals':
        if (Array.isArray(payload)) setPicketJournals(payload as PicketJournalEntry[]);
        break;
      case 'gate_picket_schedules':
        if (Array.isArray(payload)) setGatePicketSchedules(payload as GatePicketScheduleItem[]);
        break;
      case 'activity_logs':
        if (Array.isArray(payload)) setActivityLogs(payload as ActivityLog[]);
        break;
      default:
        break;
    }
  };

  const buildWarmCacheMap = (
    keys: SchoolCollectionKey[]
  ): Partial<Record<SchoolCollectionKey, boolean>> => {
    const map: Partial<Record<SchoolCollectionKey, boolean>> = {};
    if (typeof window === 'undefined') return map;
    keys.forEach((k) => {
      try {
        map[k] = window.localStorage.getItem(`SIMANTAP_LMS_${k}`) !== null;
      } catch {
        map[k] = false;
      }
    });
    return map;
  };

  // STAGE 1 (Pre-Login): Ultra-lightweight version-checked fetch of public branding (`settings`)
  // On Cloudflare D1: fetches ONLY `settings` (auth happens securely on server).
  // On Supabase fallback: shares deduplicated `['settings', 'users']` check.
  useEffect(() => {
    if (isAuthInitializing) return;
    if (!isCloudBackendConfigured()) {
      cloudReadyRef.current = true;
      return;
    }
    if (currentUser) return;

    let cancelled = false;
    (async () => {
      const preLoginKeys: SchoolCollectionKey[] = isCloudflareD1Active()
        ? ['settings']
        : ['settings', 'users'];
      const boot = await fetchSelectedSchoolCollections(preLoginKeys, {
        cachedKeys: buildWarmCacheMap(preLoginKeys),
      });
      if (cancelled || !boot) return;
      if ('settings' in boot && hasNonEmptyCloudPayload('settings', boot.settings)) {
        markCollectionSynced('settings', boot.settings);
        applyRemoteCollection('settings', boot.settings);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, isAuthInitializing]);

  // STAGE 2 (Post-Login): Version-checked delta hydration + filtered low-egress Realtime channel
  useEffect(() => {
    if (isAuthInitializing) return;
    if (!isCloudBackendConfigured()) {
      cloudReadyRef.current = true;
      return;
    }
    if (!currentUser) return;

    let cancelled = false;
    let linkedSyncTimer: ReturnType<typeof setTimeout> | null = null;

    const allKeys: (keyof typeof initialLocalSnapshotRef.current)[] = [
      'settings',
      'students',
      'teachers',
      'classes',
      'subjects',
      'schedules',
      'attendance_sessions',
      'grades',
      'daily_scores',
      'violations',
      'violation_rules',
      'counseling',
      'bk_assignments',
      'attitudes',
      'notifications',
      'picket_schedules',
      'picket_journals',
      'gate_picket_schedules',
      'activity_logs',
    ];

    const hydrateAll = async () => {
      // Spread simultaneous logins cleanly while rendering cached local data immediately in 0ms
      const hasWarmCache = initialLocalSnapshotRef.current.students.length > 0;
      const staggerMs = hasWarmCache
        ? 120 + Math.floor(Math.random() * 780)
        : 40 + Math.floor(Math.random() * 260);
      await new Promise((resolve) => setTimeout(resolve, staggerMs));
      if (cancelled) return;

      // Checks lightweight `updated_by` tokens first (~1.2 KB), then downloads ONLY collections that actually changed!
      const cloudCollections = await fetchAllSchoolCollections({
        cachedKeys: buildWarmCacheMap(allKeys),
      });
      if (cancelled) return;

      const localSnap = initialLocalSnapshotRef.current;

      if (cloudCollections) {
        allKeys.forEach((key) => {
          const localVal = localSnap[key];
          if (!(key in cloudCollections)) {
            markCollectionSynced(key, localVal);
            return;
          }

          const cloudVal = cloudCollections[key];
          if (key === 'settings') {
            if (hasNonEmptyCloudPayload('settings', cloudVal)) {
              markCollectionSynced('settings', cloudVal);
              applyRemoteCollection('settings', cloudVal);
            } else {
              markCollectionSynced('settings', localVal);
            }
          } else if (Array.isArray(cloudVal)) {
            markCollectionSynced(key, cloudVal);
            applyRemoteCollection(key, cloudVal);
          } else {
            markCollectionSynced(key, localVal);
          }
        });
      }

      cloudReadyRef.current = true;
    };

    void hydrateAll();

    // Filtered Realtime listens strictly to lightweight `notifications` (Supabase fallback).
    const unsubscribe = subscribeToSchoolStore((key, payload) => {
      if (key === 'users') return;
      applyRemoteCollection(key, payload);

      if (key === 'notifications') {
        if (linkedSyncTimer) clearTimeout(linkedSyncTimer);
        linkedSyncTimer = setTimeout(async () => {
          if (cancelled) return;
          const linkedKeys: SchoolCollectionKey[] = [
            'attendance_sessions',
            'violations',
            'picket_journals',
            'counseling',
          ];
          const updates = await fetchSelectedSchoolCollections(linkedKeys, {
            cachedKeys: buildWarmCacheMap(linkedKeys),
          });
          if (cancelled || !updates) return;
          linkedKeys.forEach((lk) => {
            if (lk in updates && Array.isArray(updates[lk])) {
              markCollectionSynced(lk, updates[lk]);
              applyRemoteCollection(lk, updates[lk]);
            }
          });
        }, 1200);
      }
    });

    return () => {
      cancelled = true;
      if (linkedSyncTimer) clearTimeout(linkedSyncTimer);
      unsubscribe();
    };
  }, [currentUser?.id, isAuthInitializing]);

  const syncActor = currentUser?.username || 'system';

  // Sync to localStorage & Supabase cloud database
  useEffect(() => {
    SchoolStorage.saveSettings(settings);
    if (cloudReadyRef.current) scheduleCollectionSync('settings', settings, syncActor);
  }, [settings]);
  useEffect(() => {
    SchoolStorage.saveStudents(students);
    if (cloudReadyRef.current) scheduleCollectionSync('students', students, syncActor);
  }, [students]);
  useEffect(() => {
    SchoolStorage.saveTeachers(teachers);
    if (cloudReadyRef.current) scheduleCollectionSync('teachers', teachers, syncActor);
  }, [teachers]);
  useEffect(() => {
    SchoolStorage.saveClasses(classes);
    if (cloudReadyRef.current) scheduleCollectionSync('classes', classes, syncActor);
  }, [classes]);
  useEffect(() => {
    SchoolStorage.saveSubjects(subjects);
    if (cloudReadyRef.current) scheduleCollectionSync('subjects', subjects, syncActor);
  }, [subjects]);
  useEffect(() => {
    SchoolStorage.saveSchedules(schedules);
    if (cloudReadyRef.current) scheduleCollectionSync('schedules', schedules, syncActor);
  }, [schedules]);
  useEffect(() => {
    SchoolStorage.saveAttendanceSessions(attendanceSessions);
    if (cloudReadyRef.current) scheduleCollectionSync('attendance_sessions', attendanceSessions, syncActor);
  }, [attendanceSessions]);
  useEffect(() => {
    SchoolStorage.saveGrades(grades);
    if (cloudReadyRef.current) scheduleCollectionSync('grades', grades, syncActor);
  }, [grades]);
  useEffect(() => {
    SchoolStorage.saveViolations(violations);
    if (cloudReadyRef.current) scheduleCollectionSync('violations', violations, syncActor);
  }, [violations]);
  useEffect(() => {
    SchoolStorage.saveViolationRules(violationRules);
    if (cloudReadyRef.current) scheduleCollectionSync('violation_rules', violationRules, syncActor);
  }, [violationRules]);
  useEffect(() => {
    SchoolStorage.saveDailyScores(dailyScores);
    if (cloudReadyRef.current) scheduleCollectionSync('daily_scores', dailyScores, syncActor);
  }, [dailyScores]);
  useEffect(() => {
    SchoolStorage.saveCounselingRecords(counselingRecords);
    if (cloudReadyRef.current) scheduleCollectionSync('counseling', counselingRecords, syncActor);
  }, [counselingRecords]);
  useEffect(() => {
    SchoolStorage.saveBKAssignments(bkAssignments);
    if (cloudReadyRef.current) scheduleCollectionSync('bk_assignments', bkAssignments, syncActor);
  }, [bkAssignments]);
  useEffect(() => {
    SchoolStorage.saveAttitudes(attitudes);
    if (cloudReadyRef.current) scheduleCollectionSync('attitudes', attitudes, syncActor);
  }, [attitudes]);
  useEffect(() => {
    SchoolStorage.saveNotifications(notifications);
    if (cloudReadyRef.current) scheduleCollectionSync('notifications', notifications, syncActor);
  }, [notifications]);
  useEffect(() => {
    SchoolStorage.savePicketSchedules(picketSchedules);
    if (cloudReadyRef.current) scheduleCollectionSync('picket_schedules', picketSchedules, syncActor);
  }, [picketSchedules]);
  useEffect(() => {
    SchoolStorage.savePicketJournals(picketJournals);
    if (cloudReadyRef.current) scheduleCollectionSync('picket_journals', picketJournals, syncActor);
  }, [picketJournals]);
  useEffect(() => {
    SchoolStorage.saveGatePicketSchedules(gatePicketSchedules);
    if (cloudReadyRef.current) scheduleCollectionSync('gate_picket_schedules', gatePicketSchedules, syncActor);
  }, [gatePicketSchedules]);
  useEffect(() => {
    SchoolStorage.saveActivityLogs(activityLogs);
    if (cloudReadyRef.current) scheduleCollectionSync('activity_logs', activityLogs, syncActor);
  }, [activityLogs]);

  // Register Service Worker for Chrome notifications & run ultra-low-egress version-checked background sync
  useEffect(() => {
    if (!currentUser || isAuthInitializing) return;
    void registerNotificationServiceWorker();

    if (!isCloudBackendConfigured()) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let notifTimer: ReturnType<typeof setTimeout> | null = null;
    let lastCheckAt = Date.now();

    const isSupervisorRole = activeRole === 'kepala_sekolah' || activeRole === 'admin_operator';
    const watchedKeys: SchoolCollectionKey[] = isSupervisorRole
      ? [
          'attendance_sessions',
          'picket_journals',
          'violations',
          'counseling',
          'grades',
          'daily_scores',
          'attitudes',
          'notifications',
          'activity_logs',
        ]
      : [
          'attendance_sessions',
          'picket_journals',
          'violations',
          'counseling',
          'grades',
          'daily_scores',
          'attitudes',
          'notifications',
        ];

    const runDeltaCheck = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      lastCheckAt = Date.now();

      const updates = await fetchSelectedSchoolCollections(watchedKeys, {
        cachedKeys: buildWarmCacheMap(watchedKeys),
      });
      if (cancelled || !updates) return;

      watchedKeys.forEach((k) => {
        if (hasPendingCollectionSync(k)) return;
        if (k in updates && Array.isArray(updates[k])) {
          markCollectionSynced(k, updates[k]);
          applyRemoteCollection(k, updates[k]);
        }
      });
    };

    const scheduleNext = () => {
      if (cancelled) return;
      const baseMs = isSupervisorRole ? 60000 : isCloudflareD1Active() ? 120000 : 180000;
      const jitterMs = Math.floor(Math.random() * 20000);
      timer = setTimeout(async () => {
        await runDeltaCheck();
        scheduleNext();
      }, baseMs + jitterMs);
    };

    // On Cloudflare D1 (no WebSocket), gently check lightweight `notifications` version (~150 bytes) every ~30s
    const scheduleNotifVersionCheck = () => {
      if (cancelled || !isCloudflareD1Active()) return;
      notifTimer = setTimeout(async () => {
        if (!cancelled && (typeof document === 'undefined' || document.visibilityState === 'visible')) {
          const updates = await fetchSelectedSchoolCollections(['notifications'], {
            cachedKeys: buildWarmCacheMap(['notifications']),
          });
          if (
            !cancelled &&
            !hasPendingCollectionSync('notifications') &&
            updates &&
            'notifications' in updates &&
            Array.isArray(updates.notifications)
          ) {
            markCollectionSynced('notifications', updates.notifications);
            applyRemoteCollection('notifications', updates.notifications);
          }
        }
        scheduleNotifVersionCheck();
      }, 30000 + Math.floor(Math.random() * 8000));
    };

    const handleVisibilityReturn = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheckAt > 20000) {
        void runDeltaCheck();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityReturn);
    scheduleNext();
    scheduleNotifVersionCheck();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityReturn);
      if (timer) clearTimeout(timer);
      if (notifTimer) clearTimeout(notifTimer);
    };
  }, [currentUser?.id, activeRole, isAuthInitializing]);

  // Self-healing check: purge any non-BK teachers from bkAssignments (Admin only to avoid 51-user mount write storms)
  useEffect(() => {
    if (activeRole !== 'admin_operator' || !cloudReadyRef.current) return;

    let teachersNeedUpdate = false;
    const sanitizedTeachers = teachers.map((t) => {
      if (!isTeacherBK(t) && (t.isBK || (t.bkClasses && t.bkClasses.length > 0))) {
        teachersNeedUpdate = true;
        return { ...t, isBK: false, bkClasses: [] };
      }
      return t;
    });

    if (teachersNeedUpdate) {
      setTeachers(sanitizedTeachers);
    }

    const nonBkTeacherIds = new Set(
      teachers.filter((t) => !isTeacherBK(t)).map((t) => t.id)
    );
    const nonBkTeacherNames = new Set(
      teachers.filter((t) => !isTeacherBK(t)).map((t) => t.name.toLowerCase().trim())
    );

    const hasInvalid = bkAssignments.some(
      (a) =>
        nonBkTeacherIds.has(a.counselorId) ||
        nonBkTeacherNames.has((a.counselorName || '').toLowerCase().trim())
    );

    if (hasInvalid) {
      const cleanedAssignments = bkAssignments.filter(
        (a) =>
          !nonBkTeacherIds.has(a.counselorId) &&
          !nonBkTeacherNames.has((a.counselorName || '').toLowerCase().trim())
      );
      setBkAssignments(cleanedAssignments);
    }
  }, [activeRole, teachers, bkAssignments]);

  const logAction = (action: string, category: any, details: string) => {
    const userName = currentUser?.name || 'Sistem';
    const userRole = activeRole || 'admin_operator';
    const newLog: ActivityLog = {
      id: generateUniqueRecordId('LOG'),
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
      userName,
      userRole,
      action,
      category,
      details,
    };
    setActivityLogs((prev) => [newLog, ...prev.slice(0, 59)]);
  };

  const updateSettings = (newSettings: Partial<SchoolSettings>) => {
    setSettings((prev) => {
      const updated = { ...prev, ...newSettings };
      logAction('Perbarui Pengaturan Sekolah', 'Pengaturan', `Memperbarui identitas sekolah: ${updated.schoolName}`);
      return updated;
    });
  };

  // Student methods
  const addStudent = (studentData: Omit<Student, 'id'>): Student => {
    const maxNum = students.reduce((max, s) => {
      const m = /^STD(\d+)$/i.exec(s.id);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, students.length);
    const newId = `STD${String(maxNum + 1).padStart(4, '0')}`;
    const newStudent: Student = { ...studentData, id: newId };
    setStudents((prev) => [...prev, newStudent]);
    logAction('Tambah Siswa', 'Master', `Menambahkan siswa baru ${newStudent.name} (NIS: ${newStudent.nis}) ke kelas ${newStudent.classId}`);
    return newStudent;
  };

  const updateStudent = (id: string, updates: Partial<Student>) => {
    setStudents((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...updates } : s))
    );
    logAction('Ubah Data Siswa', 'Master', `Memperbarui data siswa ID ${id}`);
  };

  const deleteStudent = (id: string) => {
    const target = students.find((s) => s.id === id);
    setStudents((prev) => prev.filter((s) => s.id !== id));
    logAction('Hapus Siswa', 'Master', `Menghapus siswa ${target?.name || id}`);
  };

  const deleteStudentsBatch = (ids: string[]) => {
    const idSet = new Set(ids);
    setStudents((prev) => prev.filter((s) => !idSet.has(s.id)));
    logAction('Hapus Siswa Terpilih', 'Master', `Menghapus massal ${ids.length} data siswa terpilih.`);
  };

  const deleteStudentsByGrade = (grade: string) => {
    const toDelete = students.filter((s) => s.classId.startsWith(grade));
    setStudents((prev) => prev.filter((s) => !s.classId.startsWith(grade)));
    logAction(`Hapus Siswa Tingkat ${grade}`, 'Master', `Menghapus seluruh siswa kelas ${grade} (${toDelete.length} siswa).`);
    return toDelete.length;
  };

  const deleteAllStudents = () => {
    const total = students.length;
    setStudents([]);
    scheduleCollectionSync('students', [], syncActor, { immediate: true, replaceAll: true });
    logAction('Hapus Seluruh Data Siswa', 'Master', `Mengosongkan seluruh basis data siswa (${total} siswa dihapus).`);
  };

  const resetDefaultStudents = () => {
    const fresh = SchoolStorage.getFreshDefaultStudents();
    setStudents(fresh);
    SchoolStorage.saveStudents(fresh);
    scheduleCollectionSync('students', fresh, syncActor, { immediate: true, replaceAll: true });
    logAction('Reset Siswa Default', 'Master', `Memulihkan kembali 708 data siswa awal sistem.`);
  };

  const updateStudentsReligionBatch = (ids: string[], religion: StudentReligion): number => {
    const idSet = new Set(ids);
    if (idSet.size === 0) return 0;
    setStudents((prev) =>
      prev.map((s) => (idSet.has(s.id) ? { ...s, religion } : s))
    );
    logAction(
      'Atur Agama Siswa Massal',
      'Master',
      `Mengatur agama menjadi ${religion} untuk ${idSet.size} siswa terpilih.`
    );
    return idSet.size;
  };

  const importStudentsBatch = (newStudents: Partial<Student>[]) => {
    let added = 0;
    let updated = 0;

    const existingById = new Map<string, Student>();
    const existingByNis = new Map<string, Student>();
    students.forEach((s) => {
      existingById.set(s.id.toLowerCase(), s);
      if (s.nis) existingByNis.set(s.nis.toLowerCase(), s);
    });

    const updatesMap = new Map<string, Partial<Student>>();
    const toAdd: Student[] = [];
    const batchAddedIds = new Set<string>();

    newStudents.forEach((st) => {
      const cleanId = (st.id || '').trim();
      const cleanNis = (st.nis || '').trim();
      const matchedExisting =
        (cleanId && existingById.get(cleanId.toLowerCase())) ||
        (cleanNis && existingByNis.get(cleanNis.toLowerCase())) ||
        undefined;

      if (matchedExisting) {
        updatesMap.set(matchedExisting.id, {
          nis: cleanNis || matchedExisting.nis,
          nisn: st.nisn && st.nisn !== '-' ? st.nisn : matchedExisting.nisn,
          name: st.name?.trim() || matchedExisting.name,
          classId: st.classId?.trim().toUpperCase() || matchedExisting.classId,
          gender: st.gender || matchedExisting.gender,
          religion: st.religion ?? matchedExisting.religion,
          status: st.status || matchedExisting.status,
        });
        updated++;
      } else if (cleanId && !batchAddedIds.has(cleanId.toLowerCase()) && st.name && cleanNis && st.classId) {
        toAdd.push({
          id: cleanId,
          nis: cleanNis,
          nisn: st.nisn || '-',
          name: st.name.trim(),
          classId: st.classId.trim().toUpperCase(),
          gender: st.gender || 'L',
          religion: st.religion,
          status: st.status || 'Aktif',
        });
        batchAddedIds.add(cleanId.toLowerCase());
        added++;
      }
    });

    if (toAdd.length > 0 || updatesMap.size > 0) {
      setStudents((prev) => {
        const merged = prev.map((s) => {
          const patch = updatesMap.get(s.id);
          return patch ? { ...s, ...patch } : s;
        });
        return [...merged, ...toAdd];
      });

      // Automatically register any new class IDs encountered during import
      const referencedClasses = Array.from(
        new Set([
          ...toAdd.map((s) => s.classId),
          ...Array.from(updatesMap.values())
            .map((u) => u.classId)
            .filter((cid): cid is string => Boolean(cid)),
        ])
      );
      setClasses((prev) => {
        const existingClassMap = new Set(prev.map((c) => c.classId));
        const missingClasses: ClassRoom[] = referencedClasses
          .filter((cid) => !existingClassMap.has(cid))
          .map((cid) => {
            const gradeChar = cid.charAt(0);
            const gradeLevel: '7' | '8' | '9' =
              gradeChar === '7' || gradeChar === '8' || gradeChar === '9' ? gradeChar : '7';
            return {
              classId: cid,
              name: `Kelas ${cid}`,
              gradeLevel,
              studentCount: toAdd.filter((s) => s.classId === cid).length,
              academicYear: settings.activeAcademicYear || '2026/2027',
              status: 'Aktif',
            };
          });
        return [...prev, ...missingClasses];
      });

      logAction(
        'Import Siswa Excel Massal',
        'Import',
        `Berhasil memproses data siswa Excel: ${added} siswa baru ditambahkan, ${updated} siswa diperbarui (termasuk data agama).`
      );
    }
    return { added, updated, skipped: Math.max(0, newStudents.length - added - updated) };
  };

  // Teacher methods
  const addTeacher = (teacherData: Omit<Teacher, 'id'>): Teacher => {
    const maxNum = teachers.reduce((max, t) => {
      const m = /^TCH(\d+)$/i.exec(t.id);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, teachers.length);
    const newId = `TCH${String(maxNum + 1).padStart(3, '0')}`;
    const newTeacher: Teacher = { ...teacherData, id: newId };
    setTeachers((prev) => [...prev, newTeacher]);

    // Check if user account already exists, if not create user
    const existingUser = allUsers.find((u) => u.username === newTeacher.username);
    if (!existingUser) {
      createUser({
        username: newTeacher.username,
        name: newTeacher.name,
        role: newTeacher.role,
        availableRoles: newTeacher.role === 'wali_kelas' ? ['guru_mapel', 'wali_kelas'] : [newTeacher.role],
        classId: newTeacher.classId,
        teacherCode: newTeacher.teacherCode,
        subject: newTeacher.subject,
        isActive: true,
        email: newTeacher.email,
      });
    }

    // Automatically sync wali kelas to class if assigned
    if (newTeacher.classId) {
      setClasses((prev) =>
        prev.map((c) =>
          c.classId.toUpperCase() === newTeacher.classId?.toUpperCase()
            ? {
                ...c,
                homeroomTeacherName: newTeacher.name,
                homeroomTeacherId: newTeacher.teacherCode || newTeacher.username,
              }
            : c
        )
      );
    }

    logAction('Tambah Data Guru', 'Master', `Menambahkan guru baru ${newTeacher.name} (Kode: ${newTeacher.teacherCode})`);
    return newTeacher;
  };

  const updateTeacher = (id: string, updates: Partial<Teacher>) => {
    const current = teachers.find((t) => t.id === id);
    const updatedTeacher = current ? { ...current, ...updates } : undefined;

    setTeachers((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ...updates } : t))
    );

    // Sync wali kelas assignment cleanly (clear old class if changed or removed)
    if (current && ('classId' in updates || 'name' in updates || 'teacherCode' in updates)) {
      const oldClass = current.classId?.toUpperCase();
      const newClass = ('classId' in updates ? updates.classId : current.classId)?.toUpperCase();
      const targetName = updates.name || current.name;
      const targetCode = updates.teacherCode || current.teacherCode || current.username;

      setClasses((prev) =>
        prev.map((c) => {
          const cid = c.classId.toUpperCase();
          if (newClass && cid === newClass) {
            return {
              ...c,
              homeroomTeacherName: targetName,
              homeroomTeacherId: targetCode,
            };
          }
          if (oldClass && cid === oldClass && oldClass !== newClass) {
            return {
              ...c,
              homeroomTeacherName: undefined,
              homeroomTeacherId: undefined,
            };
          }
          return c;
        })
      );
    }

    // Sync matching UserAccount in AuthContext (including availableRoles for Wali Kelas / BK changes)
    if (updatedTeacher) {
      const matchedUser = allUsers.find(
        (u) =>
          u.username.toLowerCase() === updatedTeacher.username.toLowerCase() ||
          u.id === `USR_${updatedTeacher.id}`
      );
      if (matchedUser) {
        const nextRoles = new Set<UserRole>(matchedUser.availableRoles);
        if (updatedTeacher.role === 'admin_operator') {
          nextRoles.clear();
          nextRoles.add('admin_operator');
        } else if (updatedTeacher.role === 'kepala_sekolah') {
          nextRoles.clear();
          nextRoles.add('kepala_sekolah');
        } else {
          if (updatedTeacher.classId) {
            nextRoles.add('wali_kelas');
          } else {
            nextRoles.delete('wali_kelas');
          }
          if (isTeacherBK(updatedTeacher)) {
            nextRoles.add('guru_bk');
          } else {
            nextRoles.delete('guru_bk');
          }
          if (nextRoles.size === 0) {
            nextRoles.add(updatedTeacher.role || 'guru_mapel');
          }
        }
        const rolesArr = Array.from(nextRoles);
        updateUser(matchedUser.id, {
          name: updatedTeacher.name,
          role: rolesArr.includes(updatedTeacher.role) ? updatedTeacher.role : rolesArr[0],
          availableRoles: rolesArr,
          classId: updatedTeacher.classId || undefined,
          teacherCode: updatedTeacher.teacherCode,
          subject: updatedTeacher.subject,
          isActive: updatedTeacher.status === 'Aktif',
        });
      }
    }

    logAction('Ubah Data Guru', 'Master', `Memperbarui data guru ${updatedTeacher?.name || id}`);
  };

  const deleteTeacher = (id: string) => {
    const target = teachers.find((t) => t.id === id);
    if (target && (target.role === 'admin_operator' || target.username === 'admin')) {
      return; // Protect primary admin account
    }
    setTeachers((prev) => prev.filter((t) => t.id !== id));
    if (target) {
      const targetUserLower = target.username.trim().toLowerCase();
      replaceAllUsers(
        allUsers.filter((u) => u.username.trim().toLowerCase() !== targetUserLower)
      );
    }
    if (target?.classId) {
      setClasses((prev) =>
        prev.map((c) =>
          c.classId.toUpperCase() === target.classId?.toUpperCase()
            ? { ...c, homeroomTeacherName: undefined, homeroomTeacherId: undefined }
            : c
        )
      );
    }
    logAction('Hapus Data Guru', 'Master', `Menghapus guru ${target?.name || id}`);
  };

  const deleteTeachersBatch = (ids: string[]) => {
    const idSet = new Set(ids);
    const removable = teachers.filter(
      (t) => idSet.has(t.id) && t.role !== 'admin_operator' && t.username !== 'admin'
    );
    const removableIds = new Set(removable.map((t) => t.id));
    const removableUsernames = new Set(removable.map((t) => t.username.trim().toLowerCase()));
    setTeachers((prev) => prev.filter((t) => !removableIds.has(t.id)));
    if (removableUsernames.size > 0) {
      replaceAllUsers(
        allUsers.filter((u) => !removableUsernames.has(u.username.trim().toLowerCase()))
      );
    }
    logAction('Hapus Guru Terpilih', 'Master', `Menghapus massal ${removableIds.size} data guru terpilih.`);
  };

  const deleteAllTeachers = () => {
    const removableCount = teachers.length;
    setTeachers([]);
    scheduleCollectionSync('teachers', [], syncActor, { immediate: true, replaceAll: true });
    replaceAllUsers([]);
    logAction('Hapus Seluruh Data Guru', 'Master', `Menghapus seluruh data guru (${removableCount} tenaga pendidik).`);
  };

  const resetDefaultTeachers = () => {
    const fresh = SchoolStorage.getFreshDefaultTeachers();
    setTeachers(fresh);
    SchoolStorage.saveTeachers(fresh);
    scheduleCollectionSync('teachers', fresh, syncActor, { immediate: true, replaceAll: true });
    logAction('Reset Guru Default', 'Master', `Memulihkan kembali ${fresh.length} data guru standar.`);
  };

  const importTeachersBatch = (newTeachers: any[]) => {
    let added = 0;
    let merged = 0;
    const existingMap = new Map<string, Teacher>();
    teachers.forEach((t) => existingMap.set(t.username.toLowerCase(), t));

    const updatedList = [...teachers];
    const homeroomUpdates = new Map<string, { name: string; teacherCode: string }>();

    newTeachers.forEach((row) => {
      const lowerUser = row.username.toLowerCase();
      if (row.classId) {
        homeroomUpdates.set(row.classId.toUpperCase(), {
          name: row.name,
          teacherCode: row.teacherCode || row.username,
        });
      }

      if (existingMap.has(lowerUser)) {
        // Multi-assignment merge + sync account password if supplied in Excel
        const t = existingMap.get(lowerUser)!;
        if (row.classId && !t.classId) t.classId = row.classId;
        if (row.nip && !t.nip) t.nip = row.nip;
        if (row.role === 'wali_kelas') t.role = 'wali_kelas';
        createUser(
          {
            username: t.username,
            name: t.name,
            role: t.role,
            availableRoles: t.role === 'wali_kelas' ? ['guru_mapel', 'wali_kelas'] : [t.role],
            classId: t.classId,
            teacherCode: t.teacherCode,
            subject: t.subject,
            isActive: t.status === 'Aktif',
            email: t.email,
          },
          row.password || undefined
        );
        merged++;
      } else {
        const newT: Teacher = {
          id: `TCH${String(updatedList.length + 1).padStart(3, '0')}`,
          username: row.username,
          name: row.name,
          nip: row.nip || undefined,
          role: row.role,
          classId: row.classId || undefined,
          teacherCode: row.teacherCode,
          subject: row.subject,
          status: 'Aktif',
          email: `${row.username}@smpn1mantap.sch.id`,
        };
        updatedList.push(newT);
        existingMap.set(lowerUser, newT);
        added++;

        // Auto-create user account with hashed initial password from Excel row
        createUser(
          {
            username: newT.username,
            name: newT.name,
            role: newT.role,
            availableRoles: newT.role === 'wali_kelas' ? ['guru_mapel', 'wali_kelas'] : [newT.role],
            classId: newT.classId,
            teacherCode: newT.teacherCode,
            subject: newT.subject,
            isActive: true,
            email: newT.email,
          },
          row.password || undefined
        );
      }
    });

    setTeachers(updatedList);

    // Sync wali kelas automatically into classes so it shows in data kelas
    if (homeroomUpdates.size > 0) {
      setClasses((prev) =>
        prev.map((c) => {
          const match = homeroomUpdates.get(c.classId.toUpperCase());
          if (match) {
            return {
              ...c,
              homeroomTeacherName: match.name,
              homeroomTeacherId: match.teacherCode,
            };
          }
          return c;
        })
      );
    }

    logAction('Import Guru Excel Massal', 'Import', `Import guru selesai: ${added} akun baru dibuat, ${merged} penugasan digabungkan, wali kelas disinkronkan ke rombel.`);
    return { added, merged };
  };

  const importWaliKelasBatch = (rows: WaliKelasImportRow[]) => {
    let added = 0;
    let updated = 0;

    const classUpdates = new Map<string, { homeroomTeacherName: string; homeroomTeacherId: string; academicYear?: string }>();
    const updatedTeachers = [...teachers];

    rows.forEach((row) => {
      const uname = row.username.trim().toLowerCase();
      const targetClass = row.classId.trim().toUpperCase();
      const academicYear = row.academicYear?.trim() || settings.activeAcademicYear;

      // 1. Find teacher or user
      const existingTeacher = updatedTeachers.find((t) => t.username.toLowerCase() === uname);
      const existingUser = allUsers.find((u) => u.username.toLowerCase() === uname);

      const teacherName = existingTeacher?.name || existingUser?.name || row.username;
      const teacherCode = existingTeacher?.teacherCode || existingTeacher?.username || row.username;

      // Record for updating class
      classUpdates.set(targetClass, {
        homeroomTeacherName: teacherName,
        homeroomTeacherId: teacherCode,
        academicYear,
      });

      // 2. Update Teacher record
      if (existingTeacher) {
        existingTeacher.classId = targetClass;
        existingTeacher.role = 'wali_kelas';
        updated++;
      }

      // 3. Update or Create User Account
      if (existingUser) {
        const roles = new Set(existingUser.availableRoles);
        roles.add('guru_mapel');
        roles.add('wali_kelas');
        updateUser(existingUser.id, {
          classId: targetClass,
          role: 'wali_kelas',
          availableRoles: Array.from(roles) as UserRole[],
          ...(row.password ? { password: row.password } : {}),
        });
      } else {
        // Create new account if didn't exist
        createUser(
          {
            username: row.username,
            name: teacherName,
            role: 'wali_kelas',
            availableRoles: ['guru_mapel', 'wali_kelas'],
            classId: targetClass,
            teacherCode: targetClass ? `W_${targetClass}` : undefined,
            isActive: true,
            email: `${row.username}@smpn1mantap.sch.id`,
          },
          row.password || undefined
        );
        added++;
      }
    });

    setTeachers(updatedTeachers);

    // 4. Update Classes homeroom teacher
    if (classUpdates.size > 0) {
      setClasses((prev) =>
        prev.map((c) => {
          const match = classUpdates.get(c.classId.toUpperCase());
          if (match) {
            return {
              ...c,
              homeroomTeacherName: match.homeroomTeacherName,
              homeroomTeacherId: match.homeroomTeacherId,
              academicYear: match.academicYear || c.academicYear,
            };
          }
          return c;
        })
      );
    }

    logAction(
      'Import Wali Kelas Excel Massal',
      'Import',
      `Berhasil mengimpor penugasan Wali Kelas: ${rows.length} rombel terhubung dengan akun guru & wali kelas.`
    );

    return { added, updated, total: rows.length };
  };

  // Class methods
  const addClass = (c: ClassRoom) => {
    setClasses((prev) => [...prev, c]);
    logAction('Tambah Kelas Baru', 'Master', `Menambahkan rombel kelas ${c.classId}`);
  };

  const updateClass = (classId: string, updates: Partial<ClassRoom>) => {
    setClasses((prev) =>
      prev.map((c) => (c.classId === classId ? { ...c, ...updates } : c))
    );

    // Sync homeroom teacher assignment back to teachers & users when edited from ClassMasterView
    if ('homeroomTeacherId' in updates || 'homeroomTeacherName' in updates) {
      const newTeacherKey = (updates.homeroomTeacherId || '').toLowerCase();
      const newTeacherName = (updates.homeroomTeacherName || '').toLowerCase().trim();
      const newWalasTeacher = teachers.find(
        (t) =>
          (newTeacherKey &&
            (t.teacherCode?.toLowerCase() === newTeacherKey ||
              t.username.toLowerCase() === newTeacherKey ||
              t.id.toLowerCase() === newTeacherKey)) ||
          (newTeacherName && t.name.toLowerCase().trim() === newTeacherName)
      );
      const prevWalasTeacher = teachers.find(
        (t) => t.classId?.toUpperCase() === classId.toUpperCase() && t.id !== newWalasTeacher?.id
      );

      setTeachers((prev) =>
        prev.map((t) => {
          if (newWalasTeacher && t.id === newWalasTeacher.id) {
            return {
              ...t,
              classId,
              role: t.role === 'guru_mapel' ? 'wali_kelas' : t.role,
            };
          }
          // Clear previous homeroom teacher of this class
          if (t.classId?.toUpperCase() === classId.toUpperCase()) {
            return {
              ...t,
              classId: undefined,
              role: t.role === 'wali_kelas' ? 'guru_mapel' : t.role,
            };
          }
          return t;
        })
      );

      // Sync UserAccount records in AuthContext immediately
      if (newWalasTeacher) {
        const matchedNewUser = allUsers.find(
          (u) =>
            u.username.toLowerCase() === newWalasTeacher.username.toLowerCase() ||
            u.id === `USR_${newWalasTeacher.id}`
        );
        if (matchedNewUser) {
          const roles = Array.from(new Set([...matchedNewUser.availableRoles, 'wali_kelas'])) as UserRole[];
          updateUser(matchedNewUser.id, { classId, availableRoles: roles });
        }
      }
      if (prevWalasTeacher) {
        const matchedOldUser = allUsers.find(
          (u) =>
            u.username.toLowerCase() === prevWalasTeacher.username.toLowerCase() ||
            u.id === `USR_${prevWalasTeacher.id}`
        );
        if (matchedOldUser) {
          const roles = matchedOldUser.availableRoles.filter((r) => r !== 'wali_kelas');
          const safeRoles: UserRole[] = roles.length > 0 ? roles : ['guru_mapel'];
          updateUser(matchedOldUser.id, {
            classId: undefined,
            role: safeRoles.includes(matchedOldUser.role) ? matchedOldUser.role : safeRoles[0],
            availableRoles: safeRoles,
          });
        }
      }
    }

    logAction('Ubah Data Kelas', 'Master', `Memperbarui konfigurasi kelas ${classId}`);
  };

  const deleteClass = (classId: string) => {
    setClasses((prev) => prev.filter((c) => c.classId !== classId));
    logAction('Hapus Kelas', 'Master', `Menghapus rombel kelas ${classId}`);
  };

  const resetDefaultClasses = () => {
    const fresh = SchoolStorage.getFreshDefaultClasses();
    setClasses(fresh);
    SchoolStorage.saveClasses(fresh);
    logAction('Reset Kelas Default', 'Master', `Memulihkan kembali 24 rombel kelas standar 7A-9H.`);
  };

  const importClassesBatch = (newClasses: Partial<ClassRoom>[]) => {
    let added = 0;
    let updated = 0;
    const existingMap = new Map<string, ClassRoom>();
    classes.forEach((c) => existingMap.set(c.classId.toUpperCase(), c));

    const updatedClasses = [...classes];

    newClasses.forEach((row) => {
      if (!row.classId) return;
      const key = row.classId.toUpperCase();
      if (existingMap.has(key)) {
        const existing = existingMap.get(key)!;
        if (row.gradeLevel) existing.gradeLevel = row.gradeLevel;
        if (row.academicYear) existing.academicYear = row.academicYear;
        updated++;
      } else {
        const gradeLevel = (row.gradeLevel || (['7', '8', '9'].includes(key.charAt(0)) ? key.charAt(0) : '7')) as '7' | '8' | '9';
        const matchedTeacher = teachers.find((t) => t.classId?.toUpperCase() === key);
        const newClass: ClassRoom = {
          classId: key,
          name: row.name || `Kelas ${key}`,
          gradeLevel,
          academicYear: row.academicYear || settings.activeAcademicYear,
          studentCount: 0,
          status: 'Aktif',
          homeroomTeacherName: row.homeroomTeacherName || matchedTeacher?.name,
          homeroomTeacherId: row.homeroomTeacherId || matchedTeacher?.teacherCode || matchedTeacher?.username,
        };
        updatedClasses.push(newClass);
        existingMap.set(key, newClass);
        added++;
      }
    });

    setClasses(updatedClasses);
    logAction('Import Kelas Excel Massal', 'Import', `Import kelas selesai: ${added} rombel baru, ${updated} rombel diperbarui.`);
    return { added, updated };
  };

  // Subject methods
  const addSubject = (subject: Subject) => {
    setSubjects((prev) => [...prev, subject]);
    logAction('Tambah Mata Pelajaran', 'Master', `Menambahkan mata pelajaran ${subject.name} (${subject.code})`);
  };

  const updateSubject = (code: string, updates: Partial<Subject>) => {
    setSubjects((prev) =>
      prev.map((s) => (s.code === code ? { ...s, ...updates } : s))
    );
    logAction('Ubah Mata Pelajaran', 'Master', `Memperbarui mata pelajaran ${code}`);
  };

  const deleteSubject = (code: string) => {
    setSubjects((prev) => prev.filter((s) => s.code !== code));
    logAction('Hapus Mata Pelajaran', 'Master', `Menghapus mata pelajaran ${code}`);
  };

  const deleteSubjectsBatch = (codes: string[]) => {
    const codeSet = new Set(codes.map((c) => c.toLowerCase()));
    setSubjects((prev) => prev.filter((s) => !codeSet.has(s.code.toLowerCase())));
    logAction('Hapus Mapel Terpilih', 'Master', `Menghapus ${codes.length} mata pelajaran.`);
  };

  const deleteAllSubjects = () => {
    const total = subjects.length;
    setSubjects([]);
    scheduleCollectionSync('subjects', [], syncActor, { immediate: true, replaceAll: true });
    logAction('Hapus Seluruh Mata Pelajaran', 'Master', `Menghapus seluruh ${total} mata pelajaran.`);
  };

  const resetDefaultSubjects = () => {
    const fresh = SchoolStorage.getFreshDefaultSubjects();
    setSubjects(fresh);
    SchoolStorage.saveSubjects(fresh);
    logAction('Reset Mapel Default', 'Master', `Memulihkan kembali 12 mata pelajaran standar.`);
  };

  const importSubjectsBatch = (newSubjects: Subject[]) => {
    let added = 0;
    const existingCodes = new Set(subjects.map((s) => s.code.toLowerCase()));
    const toAdd: Subject[] = [];

    newSubjects.forEach((sub) => {
      if (!existingCodes.has(sub.code.toLowerCase())) {
        toAdd.push(sub);
        existingCodes.add(sub.code.toLowerCase());
        added++;
      }
    });

    if (toAdd.length > 0) {
      setSubjects((prev) => [...prev, ...toAdd]);
      logAction('Import Mata Pelajaran Excel', 'Import', `Berhasil menambahkan ${added} mata pelajaran.`);
    }
    return { added };
  };

  // Schedule conflict checking (with parallel religious education support: PAI + PAH + PAKP + PAKK)
  const checkScheduleConflictAgainst = (
    pool: ScheduleItem[],
    item: Omit<ScheduleItem, 'id'>,
    excludeIds?: Set<string>
  ): ScheduleConflict => {
    const itemRel = detectSubjectReligion(item.subjectCode, item.subjectName);
    const itemClassNorm = (item.classId || '').trim().toUpperCase();
    const itemTeacherNorm = (item.teacherCode || '').trim().toUpperCase();

    for (const s of pool) {
      if (excludeIds && excludeIds.has(s.id)) continue;
      if (s.day !== item.day) continue;
      if (s.semester !== item.semester || s.academicYear !== item.academicYear) continue;

      if (s.period === item.period) {
        const existingRel = detectSubjectReligion(s.subjectCode, s.subjectName);
        const existingClassNorm = (s.classId || '').trim().toUpperCase();
        const existingTeacherNorm = (s.teacherCode || '').trim().toUpperCase();

        // 1. Same class already has a schedule in this period
        if (existingClassNorm === itemClassNorm) {
          // Parallel religion lessons of DIFFERENT religions (e.g. PAI + PAKP + PAKK + PAH) are explicitly allowed!
          const isParallelDifferentReligion =
            Boolean(itemRel) && Boolean(existingRel) && itemRel !== existingRel;
          if (!isParallelDifferentReligion) {
            return {
              hasConflict: true,
              conflictType: 'class_conflict',
              message: `Bentrok: Kelas ${item.classId} pada hari ${item.day} Jam ke-${item.period} sudah diisi oleh Guru ${s.teacherName} (${s.subjectName}).`,
            };
          }
        }

        // 2. Same teacher cannot teach 2 classes simultaneously —
        // EXCEPT minority religion teachers (Hindu/Kristen/Katolik/Buddha/Konghucu) who may
        // legitimately teach students from 2+ classes in one combined religion room during the same period.
        if (itemTeacherNorm && existingTeacherNorm === itemTeacherNorm) {
          const isMinorityReligionCombinedSlot =
            Boolean(itemRel) &&
            itemRel !== 'Islam' &&
            existingRel === itemRel &&
            existingClassNorm !== itemClassNorm;
          if (!isMinorityReligionCombinedSlot) {
            return {
              hasConflict: true,
              conflictType: 'teacher_conflict',
              message: `Bentrok: Guru ${item.teacherName} pada hari ${item.day} Jam ke-${item.period} sedang mengajar di Kelas ${s.classId}.`,
            };
          }
        }
      }
    }
    return { hasConflict: false };
  };

  const checkScheduleConflict = (item: Omit<ScheduleItem, 'id'>, excludeId?: string): ScheduleConflict => {
    return checkScheduleConflictAgainst(schedules, item, excludeId ? new Set([excludeId]) : undefined);
  };

  const addSchedule = (item: Omit<ScheduleItem, 'id'>) => {
    const sanitizedItem = sanitizeScheduleItem({ ...item, id: 'TEMP' });
    const { id: _, ...cleaned } = sanitizedItem;
    const conflict = checkScheduleConflict(cleaned);
    if (conflict.hasConflict) {
      return { success: false, conflict: conflict.message };
    }
    const maxNum = schedules.reduce((max, s) => {
      const m = /^SCH(\d+)$/i.exec(s.id);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, schedules.length);
    const newId = `SCH${String(maxNum + 1).padStart(4, '0')}`;
    const newSchedule: ScheduleItem = { ...cleaned, id: newId };
    setSchedules((prev) => [...prev, newSchedule]);
    logAction('Tambah Jadwal Pembelajaran', 'Master', `Jadwal baru Kelas ${cleaned.classId} - ${cleaned.subjectName} (${cleaned.day} Jam ${cleaned.period})`);
    return { success: true };
  };

  const addSchedulesBatch = (
    items: Omit<ScheduleItem, 'id'>[],
    options?: { replaceIds?: string[]; skipConflicts?: boolean }
  ): { added: number; skipped: number; conflicts: string[] } => {
    const replaceSet = new Set(options?.replaceIds || []);
    const basePool = replaceSet.size > 0
      ? schedules.filter((s) => !replaceSet.has(s.id))
      : [...schedules];

    const workingPool: ScheduleItem[] = [...basePool];
    const toAdd: ScheduleItem[] = [];
    const conflicts: string[] = [];
    let skipped = 0;

    let maxNum = workingPool.reduce((max, s) => {
      const m = /^SCH(\d+)$/i.exec(s.id);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, workingPool.length);

    items.forEach((raw) => {
      const sanitizedItem = sanitizeScheduleItem({ ...raw, id: 'TEMP' });
      const { id: _, ...cleaned } = sanitizedItem;
      const conflict = checkScheduleConflictAgainst(workingPool, cleaned);
      if (conflict.hasConflict) {
        if (conflict.message) conflicts.push(conflict.message);
        skipped++;
        return;
      }
      maxNum++;
      const created: ScheduleItem = {
        ...cleaned,
        id: `SCH${String(maxNum).padStart(4, '0')}`,
      };
      workingPool.push(created);
      toAdd.push(created);
    });

    if (toAdd.length === 0 && conflicts.length > 0 && !options?.skipConflicts) {
      return { added: 0, skipped, conflicts };
    }

    if (toAdd.length > 0 || replaceSet.size > 0) {
      setSchedules(workingPool);
      const summarySubject = toAdd[0]?.subjectName || 'Jadwal Khusus';
      logAction(
        replaceSet.size > 0 ? 'Perbarui Jadwal Khusus Agama' : 'Tambah Jadwal Khusus Agama',
        'Master',
        `Menyimpan ${toAdd.length} slot jam pelajaran (${summarySubject}).`
      );
    }

    return { added: toAdd.length, skipped, conflicts };
  };

  const updateSchedule = (id: string, updates: Partial<ScheduleItem>) => {
    const current = schedules.find((s) => s.id === id);
    if (!current) return { success: false, conflict: 'Jadwal tidak ditemukan' };
    const merged = sanitizeScheduleItem({ ...current, ...updates });
    const conflict = checkScheduleConflict(merged, id);
    if (conflict.hasConflict) {
      return { success: false, conflict: conflict.message };
    }
    setSchedules((prev) => prev.map((s) => (s.id === id ? merged : s)));
    logAction('Ubah Jadwal Pembelajaran', 'Master', `Memperbarui jadwal ID ${id}`);
    return { success: true };
  };

  const deleteSchedule = (id: string) => {
    setSchedules((prev) => prev.filter((s) => s.id !== id));
    logAction('Hapus Jadwal Pembelajaran', 'Master', `Menghapus jadwal ID ${id}`);
  };

  const deleteSchedulesBatch = (ids: string[]) => {
    const idSet = new Set(ids);
    if (idSet.size === 0) return 0;
    const countBefore = schedules.length;
    const remaining = schedules.filter((s) => !idSet.has(s.id));
    const deletedCount = countBefore - remaining.length;
    if (deletedCount > 0) {
      setSchedules(remaining);
      logAction('Hapus Sesi Jadwal', 'Master', `Menghapus ${deletedCount} slot jadwal pembelajaran.`);
    }
    return deletedCount;
  };

  const deleteSchedulesByClass = (classId: string) => {
    const targetClass = classId.toUpperCase();
    const countBefore = schedules.length;
    const remaining = schedules.filter((s) => s.classId.toUpperCase() !== targetClass);
    const deletedCount = countBefore - remaining.length;
    setSchedules(remaining);
    logAction('Hapus Jadwal per Kelas', 'Master', `Menghapus seluruh jadwal (${deletedCount} sesi) untuk kelas ${classId}.`);
    return deletedCount;
  };

  const deleteAllSchedules = () => {
    const total = schedules.length;
    setSchedules([]);
    scheduleCollectionSync('schedules', [], syncActor, { immediate: true, replaceAll: true });
    logAction('Hapus Seluruh Jadwal', 'Master', `Menghapus seluruh jadwal pembelajaran (${total} sesi).`);
  };

  const resetDefaultSchedules = () => {
    const fresh = SchoolStorage.getFreshDefaultSchedules();
    setSchedules(fresh);
    SchoolStorage.saveSchedules(fresh);
    scheduleCollectionSync('schedules', fresh, syncActor, { immediate: true, replaceAll: true });
    logAction('Reset Jadwal Default', 'Master', `Memulihkan jadwal pembelajaran standar (${fresh.length} sesi).`);
  };

  const importSchedulesBatch = (newSchedules: any[]) => {
    let added = 0;
    const toAdd: ScheduleItem[] = [];
    newSchedules.forEach((sch, idx) => {
      const sanitized = sanitizeScheduleItem({
        id: `SCH_IMP_${Date.now()}_${idx}`,
        day: sch.day,
        period: sch.period || 1,
        startTime: sch.startTime,
        endTime: sch.endTime,
        classId: sch.classId,
        teacherCode: sch.teacherCode,
        teacherName: sch.teacherName,
        subjectCode: sch.subjectCode,
        subjectName: sch.subjectName,
        academicYear: sch.academicYear || settings.activeAcademicYear,
        semester: sch.semester || settings.activeSemester,
      });
      toAdd.push(sanitized);
      added++;
    });
    if (toAdd.length > 0) {
      setSchedules((prev) => [...prev, ...toAdd]);
      logAction('Import Jadwal Excel Massal', 'Import', `Berhasil mengimpor ${added} jadwal pembelajaran ke sistem.`);
    }
    return { added };
  };

  // Wali Kelas Daily Attendance (Sakit/Izin from personal chat; unmarked students auto-saved as Hadir)
  const saveWalasDailyAttendance = (params: {
    classId: string;
    date: string;
    slot: WalasAttendanceSlot;
    walasCode: string;
    walasName: string;
    records: Record<string, AttendanceStatus>;
    walasNotes?: Record<string, string>;
    notes?: string;
  }) => {
    const now = new Date().toISOString();
    const cleanClass = params.classId.trim().toUpperCase();
    const cleanDate = params.date.trim().slice(0, 10);
    const scheduleId = getWalasDailyScheduleId(cleanClass, params.slot);
    const slotTitle =
      params.slot === 'jumat_sesi_2'
        ? 'Absensi Harian Wali Kelas (Jumat Sesi 2 · 13.00-15.00)'
        : params.slot === 'jumat_sesi_1'
        ? 'Absensi Harian Wali Kelas (Jumat Sesi 1 · 06.00-10.00)'
        : 'Absensi Harian Wali Kelas (06.00-12.00)';

    const classStudentsList = students.filter(
      (s) => s.classId.trim().toUpperCase() === cleanClass
    );

    setAttendanceSessions((prev) => {
      const existingIdx = prev.findIndex(
        (a) => a.scheduleId === scheduleId && a.date === cleanDate
      );
      const existing = existingIdx >= 0 ? prev[existingIdx] : undefined;

      // Ensure every student in the class has an explicit status (default = Hadir)
      const normalizedRecords: Record<string, AttendanceStatus> = {};
      const nextP1Meta: Record<string, Period1AlpaMeta> = {
        ...(existing?.period1AlpaByTeacher || {}),
      };

      classStudentsList.forEach((st) => {
        const chosen = params.records[st.id] || 'Hadir';
        normalizedRecords[st.id] = chosen;
        // If Wali Kelas updates student to Sakit, Izin, or Hadir, clear any earlier Guru Mapel Alpa badge
        if (chosen !== 'Alpa' && nextP1Meta[st.id]) {
          delete nextP1Meta[st.id];
        }
      });

      // Preserve any extra student keys passed in params.records
      Object.entries(params.records).forEach(([stId, stt]) => {
        if (!normalizedRecords[stId]) {
          normalizedRecords[stId] = stt || 'Hadir';
        }
      });

      const cleanWalasNotes: Record<string, string> = {};
      if (params.walasNotes) {
        Object.entries(params.walasNotes).forEach(([stId, txt]) => {
          const trimmed = (txt || '').trim();
          if (trimmed) cleanWalasNotes[stId] = trimmed;
        });
      }

      const walasSessionPayload: AttendanceSession = {
        id: existing?.id || generateUniqueRecordId('WALAS_ATT'),
        scheduleId,
        date: cleanDate,
        classId: cleanClass,
        subjectCode: 'ABSEN_WALAS',
        subjectName: slotTitle,
        teacherCode: params.walasCode || 'WALAS',
        teacherName: params.walasName || 'Wali Kelas',
        period: params.slot === 'jumat_sesi_2' ? 6 : 0,
        topic: slotTitle,
        submittedAt: now,
        records: normalizedRecords,
        notes: params.notes || '',
        studentNotes: cleanWalasNotes,
        walasNotes: cleanWalasNotes,
        sessionKind: 'walas_daily',
        walasSlot: params.slot,
        period1AlpaByTeacher:
          Object.keys(nextP1Meta).length > 0 ? nextP1Meta : undefined,
      };

      const nextList = [...prev];
      if (existingIdx >= 0) {
        nextList[existingIdx] = walasSessionPayload;
      } else {
        nextList.unshift(walasSessionPayload);
      }

      // Propagate updated Wali Kelas Sakit/Izin/Hadir into any existing KBM sessions for the same class, date, & slot
      const dayName = getIndonesianDayFromDate(cleanDate);
      return nextList.map((ses) => {
        if (
          !isKbmJournalSession(ses) ||
          ses.classId.trim().toUpperCase() !== cleanClass ||
          ses.date.trim().slice(0, 10) !== cleanDate
        ) {
          return ses;
        }
        const sesSlot = getWalasSlotForLesson(dayName, ses.period || 1);
        if (sesSlot !== params.slot) return ses;

        const mergedRecords = { ...ses.records };
        Object.entries(normalizedRecords).forEach(([stId, stt]) => {
          if (stt === 'Sakit' || stt === 'Izin' || stt === 'Alpa') {
            mergedRecords[stId] = stt;
          } else if (stt === 'Hadir' && !nextP1Meta[stId]) {
            mergedRecords[stId] = 'Hadir';
          }
        });
        return {
          ...ses,
          records: mergedRecords,
        };
      });
    });

    const countS = Object.values(params.records).filter((v) => v === 'Sakit').length;
    const countI = Object.values(params.records).filter((v) => v === 'Izin').length;
    const countA = Object.values(params.records).filter((v) => v === 'Alpa').length;
    logAction(
      'Simpan Absensi Harian Wali Kelas',
      'Absensi',
      `Wali Kelas ${cleanClass} (${params.walasName}) menyimpan absensi ${cleanDate}: ${countS} Sakit, ${countI} Izin, ${countA} Alpa (lainnya otomatis Hadir).`
    );
  };

  // Attendance / Jurnal KBM (functional updater + collision-proof ID + automatic Alpa sync from ANY period to Wali Kelas & subsequent periods)
  const saveAttendanceSession = (sessionData: Omit<AttendanceSession, 'id' | 'submittedAt'>) => {
    const now = new Date().toISOString();
    const cleanClass = sessionData.classId.trim().toUpperCase();
    const cleanDate = sessionData.date.trim().slice(0, 10);
    const isKbm = !isWalasDailySession(sessionData as AttendanceSession);
    const dayName = getIndonesianDayFromDate(cleanDate);
    const targetSlot = getWalasSlotForLesson(dayName, sessionData.period || 1);
    const walasScheduleId = getWalasDailyScheduleId(cleanClass, targetSlot);
    const classStudentsList = students.filter(
      (s) => s.classId.trim().toUpperCase() === cleanClass
    );
    const matchedClass = classes.find(
      (c) => c.classId.trim().toUpperCase() === cleanClass
    );

    setAttendanceSessions((prev) => {
      const nextList = [...prev];
      const existingIdx = nextList.findIndex(
        (a) => a.scheduleId === sessionData.scheduleId && a.date === cleanDate
      );

      const walasExisting = nextList.find(
        (a) => a.scheduleId === walasScheduleId && a.date === cleanDate
      );

      // Build Guru Mapel Alpa metadata map for any student marked Tanpa Keterangan (Alpa) in this session
      let guruAlpaMetaForSession: Record<string, Period1AlpaMeta> | undefined =
        sessionData.period1AlpaByTeacher;

      if (isKbm) {
        const computedMeta: Record<string, Period1AlpaMeta> = {};
        Object.entries(sessionData.records || {}).forEach(([stId, stt]) => {
          const walasStt = walasExisting?.records?.[stId];
          // Only tag as Guru Mapel Alpa if student is NOT Sakit/Izin from Wali Kelas
          if (stt === 'Alpa' && walasStt !== 'Sakit' && walasStt !== 'Izin') {
            computedMeta[stId] =
              walasExisting?.period1AlpaByTeacher?.[stId] ||
              sessionData.period1AlpaByTeacher?.[stId] || {
                teacherName: sessionData.teacherName,
                teacherCode: sessionData.teacherCode,
                subjectName: sessionData.subjectName,
                period: sessionData.period || 1,
                markedAt: now,
                note:
                  sessionData.studentNotes?.[stId] ||
                  `Tanpa Keterangan di Jam Ke-${sessionData.period || 1}`,
              };
          }
        });
        guruAlpaMetaForSession =
          Object.keys(computedMeta).length > 0 ? computedMeta : undefined;
      }

      const savedKbmSession: AttendanceSession =
        existingIdx >= 0
          ? {
              ...nextList[existingIdx],
              ...sessionData,
              date: cleanDate,
              classId: cleanClass,
              sessionKind: sessionData.sessionKind || 'kbm_journal',
              period1AlpaByTeacher: guruAlpaMetaForSession,
              submittedAt: now,
            }
          : {
              ...sessionData,
              date: cleanDate,
              classId: cleanClass,
              sessionKind: sessionData.sessionKind || 'kbm_journal',
              period1AlpaByTeacher: guruAlpaMetaForSession,
              id: generateUniqueRecordId('ATT_SES'),
              submittedAt: now,
            };

      if (existingIdx >= 0) {
        nextList[existingIdx] = savedKbmSession;
      } else {
        nextList.unshift(savedKbmSession);
      }

      // Sync Guru Mapel Alpa (Tanpa Keterangan) from ANY period (Jam Ke-1, Ke-2, dst) into Wali Kelas daily record
      // AND propagate Alpa to all subsequent KBM sessions of this class on this date & slot!
      if (isKbm) {
        const walasIdx = nextList.findIndex(
          (a) => a.scheduleId === walasScheduleId && a.date === cleanDate
        );
        const existingWalas = walasIdx >= 0 ? nextList[walasIdx] : undefined;

        const mergedWalasRecords: Record<string, AttendanceStatus> = {
          ...(existingWalas?.records || {}),
        };
        const mergedWalasAlpaMeta: Record<string, Period1AlpaMeta> = {
          ...(existingWalas?.period1AlpaByTeacher || {}),
        };

        // Ensure every student in the class has a baseline status in Wali Kelas data (default Hadir)
        classStudentsList.forEach((st) => {
          const existingWalasStatus = existingWalas?.records?.[st.id];
          // Never override Wali Kelas Sakit / Izin
          if (existingWalasStatus === 'Sakit' || existingWalasStatus === 'Izin') {
            mergedWalasRecords[st.id] = existingWalasStatus;
            delete mergedWalasAlpaMeta[st.id];
            return;
          }

          const guruStatus = sessionData.records?.[st.id];
          if (guruStatus === 'Alpa') {
            mergedWalasRecords[st.id] = 'Alpa';
            if (!mergedWalasAlpaMeta[st.id]) {
              mergedWalasAlpaMeta[st.id] = guruAlpaMetaForSession?.[st.id] || {
                teacherName: sessionData.teacherName,
                teacherCode: sessionData.teacherCode,
                subjectName: sessionData.subjectName,
                period: sessionData.period || 1,
                markedAt: now,
                note:
                  sessionData.studentNotes?.[st.id] ||
                  `Tanpa Keterangan di Jam Ke-${sessionData.period || 1}`,
              };
            }
          } else if (guruStatus === 'Hadir') {
            // If previously marked Alpa by a Guru Mapel and explicitly corrected back to Hadir
            if (mergedWalasAlpaMeta[st.id]) {
              delete mergedWalasAlpaMeta[st.id];
              mergedWalasRecords[st.id] = 'Hadir';
            } else if (!mergedWalasRecords[st.id]) {
              mergedWalasRecords[st.id] = 'Hadir';
            }
          } else if (!mergedWalasRecords[st.id]) {
            mergedWalasRecords[st.id] = 'Hadir';
          }
        });

        const slotTitle =
          targetSlot === 'jumat_sesi_2'
            ? 'Absensi Harian Wali Kelas (Jumat Sesi 2 · 13.00-15.00)'
            : targetSlot === 'jumat_sesi_1'
            ? 'Absensi Harian Wali Kelas (Jumat Sesi 1 · 06.00-10.00)'
            : 'Absensi Harian Wali Kelas (06.00-12.00)';

        const updatedWalasSession: AttendanceSession = existingWalas
          ? {
              ...existingWalas,
              records: mergedWalasRecords,
              period1AlpaByTeacher:
                Object.keys(mergedWalasAlpaMeta).length > 0 ? mergedWalasAlpaMeta : undefined,
              submittedAt: existingWalas.submittedAt || now,
            }
          : {
              id: generateUniqueRecordId('WALAS_ATT'),
              scheduleId: walasScheduleId,
              date: cleanDate,
              classId: cleanClass,
              subjectCode: 'ABSEN_WALAS',
              subjectName: slotTitle,
              teacherCode: matchedClass?.homeroomTeacherId || 'WALAS',
              teacherName:
                matchedClass?.homeroomTeacherName || `Wali Kelas ${cleanClass}`,
              period: targetSlot === 'jumat_sesi_2' ? 6 : 0,
              topic: `${slotTitle} (Otomatis Hadir & Sinkron Guru Mapel)`,
              submittedAt: now,
              records: mergedWalasRecords,
              notes: `Otomatis terekap dari kehadiran kelas & verifikasi Jam Ke-${sessionData.period || 1}.`,
              studentNotes: {},
              walasNotes: {},
              sessionKind: 'walas_daily',
              walasSlot: targetSlot,
              period1AlpaByTeacher:
                Object.keys(mergedWalasAlpaMeta).length > 0 ? mergedWalasAlpaMeta : undefined,
            };

        if (walasIdx >= 0) {
          nextList[walasIdx] = updatedWalasSession;
        } else {
          nextList.unshift(updatedWalasSession);
        }

        // Propagate updated Alpa status to any already-submitted later KBM sessions on the same class, date, & slot
        for (let i = 0; i < nextList.length; i++) {
          const ses = nextList[i];
          if (
            isKbmJournalSession(ses) &&
            ses.id !== savedKbmSession.id &&
            ses.classId.trim().toUpperCase() === cleanClass &&
            ses.date.trim().slice(0, 10) === cleanDate &&
            (ses.period || 1) > (sessionData.period || 1)
          ) {
            const sesSlot = getWalasSlotForLesson(dayName, ses.period || 1);
            if (sesSlot !== targetSlot) continue;

            const propagatedRecords = { ...ses.records };
            Object.entries(mergedWalasRecords).forEach(([stId, stt]) => {
              if (stt === 'Sakit' || stt === 'Izin' || stt === 'Alpa') {
                propagatedRecords[stId] = stt;
              } else if (stt === 'Hadir' && propagatedRecords[stId] === 'Alpa') {
                propagatedRecords[stId] = 'Hadir';
              }
            });
            nextList[i] = { ...ses, records: propagatedRecords };
          }
        }
      }

      return nextList;
    });

    logAction(
      'Simpan Jurnal KBM & Kehadiran',
      'Absensi',
      `Jurnal KBM Kelas ${cleanClass} (${sessionData.subjectName} · Jam Ke-${sessionData.period}) tanggal ${cleanDate} berhasil disimpan.`
    );
  };

  const getAttendanceForSchedule = (scheduleId: string, date: string) => {
    return attendanceSessions.find((s) => s.scheduleId === scheduleId && s.date === date);
  };

  // Grades (functional updater + collision-proof ID)
  const saveStudentGrade = (gradeData: Omit<StudentGrade, 'id' | 'finalScore' | 'letterGrade' | 'status'>) => {
    const sc = gradeData.scores;
    // Default standard weights: Tugas 15%, Kuis 10%, Praktik 15%, Proyek 15%, PH 15%, PTS 15%, PAS 15% = 100%
    const finalScore = Math.round(
      sc.tugas * 0.15 +
      sc.kuis * 0.10 +
      sc.praktik * 0.15 +
      sc.proyek * 0.15 +
      sc.ph * 0.15 +
      sc.pts * 0.15 +
      sc.pas * 0.15
    );

    let letterGrade: 'A' | 'B' | 'C' | 'D' = 'B';
    if (finalScore >= 90) letterGrade = 'A';
    else if (finalScore >= 80) letterGrade = 'B';
    else if (finalScore >= 70) letterGrade = 'C';
    else letterGrade = 'D';

    const status: 'Tuntas' | 'Belum Tuntas' = finalScore >= 75 ? 'Tuntas' : 'Belum Tuntas';

    setGrades((prev) => {
      const existingIdx = prev.findIndex(
        (g) =>
          g.studentId === gradeData.studentId &&
          g.subjectCode === gradeData.subjectCode &&
          g.semester === gradeData.semester &&
          g.academicYear === gradeData.academicYear
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          ...gradeData,
          finalScore,
          letterGrade,
          status,
        };
        return next;
      }
      const newGrade: StudentGrade = {
        ...gradeData,
        id: generateUniqueRecordId('GRD'),
        finalScore,
        letterGrade,
        status,
      };
      return [...prev, newGrade];
    });

    logAction('Simpan Nilai Siswa', 'Nilai', `Nilai ${gradeData.studentName} Mapel ${gradeData.subjectCode}: Akhir ${finalScore} (${letterGrade})`);
  };

  const saveBatchGrades = (gradesList: Partial<StudentGrade>[]) => {
    setGrades((prev) => {
      const next = [...prev];
      gradesList.forEach((g) => {
        if (!g.studentId || !g.subjectCode || !g.scores) return;
        const sc = g.scores;
        const finalScore = Math.round(
          (sc.tugas || 0) * 0.15 +
          (sc.kuis || 0) * 0.10 +
          (sc.praktik || 0) * 0.15 +
          (sc.proyek || 0) * 0.15 +
          (sc.ph || 0) * 0.15 +
          (sc.pts || 0) * 0.15 +
          (sc.pas || 0) * 0.15
        );
        let letterGrade: 'A' | 'B' | 'C' | 'D' = 'B';
        if (finalScore >= 90) letterGrade = 'A';
        else if (finalScore >= 80) letterGrade = 'B';
        else if (finalScore >= 70) letterGrade = 'C';
        else letterGrade = 'D';

        const status: 'Tuntas' | 'Belum Tuntas' = finalScore >= 75 ? 'Tuntas' : 'Belum Tuntas';

        const targetSemester = g.semester || settings.activeSemester;
        const targetYear = g.academicYear || settings.activeAcademicYear;
        const idx = next.findIndex(
          (item) =>
            item.studentId === g.studentId &&
            item.subjectCode === g.subjectCode &&
            item.semester === targetSemester &&
            item.academicYear === targetYear
        );

        if (idx >= 0) {
          next[idx] = { ...next[idx], ...g, scores: sc, finalScore, letterGrade, status } as StudentGrade;
        } else {
          next.push({
            id: generateUniqueRecordId('GRD'),
            studentId: g.studentId,
            studentName: g.studentName || '',
            classId: g.classId || '',
            subjectCode: g.subjectCode,
            subjectName: g.subjectName || '',
            teacherCode: g.teacherCode || '',
            academicYear: g.academicYear || settings.activeAcademicYear,
            semester: g.semester || settings.activeSemester,
            scores: sc,
            finalScore,
            letterGrade,
            status,
          });
        }
      });
      return next;
    });

    logAction('Simpan Nilai Massal', 'Nilai', `Memperbarui nilai massal untuk ${gradesList.length} entri siswa.`);
  };

  // Daily Scores per date tracking
  const saveDailyScoreBatch = (newScores: DailyScoreRecord[]) => {
    setDailyScores((prev) => {
      const next = [...prev];
      newScores.forEach((item) => {
        const idx = next.findIndex(
          (d) =>
            d.studentId === item.studentId &&
            d.subjectCode === item.subjectCode &&
            d.date === item.date &&
            d.assessmentType === item.assessmentType
        );
        if (idx >= 0) {
          next[idx] = item;
        } else {
          next.push(item);
        }
      });
      return next;
    });
  };

  // Counselor (Guru BK) helper lookup & assignments - strictly verifies isTeacherBK
  const findCounselor = (identifier: string): Teacher | undefined => {
    if (!identifier) return undefined;
    const trimmed = identifier.trim();
    const strippedId = trimmed.replace(/^USR_/, '');
    const lower = trimmed.toLowerCase();
    return teachers.find(
      (t) =>
        isTeacherBK(t) &&
        (t.id === trimmed ||
          t.id === strippedId ||
          t.code === trimmed ||
          t.teacherCode === trimmed ||
          t.name.toLowerCase() === lower ||
          t.username.toLowerCase() === lower)
    );
  };

  const getBKAssignedClasses = (counselorIdentifier: string): string[] => {
    const counselor = findCounselor(counselorIdentifier);
    const assignedSet = new Set<string>();

    if (counselor?.bkClasses) {
      counselor.bkClasses.forEach((cid) => assignedSet.add(cid));
    }

    const isMatchingAssignment = (a: BKAssignment) => {
      const aIdLower = (a.counselorId || '').toLowerCase();
      const aNameLower = (a.counselorName || '').toLowerCase();
      const identLower = counselorIdentifier.toLowerCase();
      if (counselor) {
        if (
          a.counselorId === counselor.id ||
          (counselor.teacherCode && aIdLower === counselor.teacherCode.toLowerCase()) ||
          (counselor.username && aIdLower === counselor.username.toLowerCase()) ||
          aNameLower === counselor.name.toLowerCase()
        ) {
          return true;
        }
      }
      return aIdLower === identLower || aNameLower === identLower;
    };

    bkAssignments.forEach((a) => {
      if (isMatchingAssignment(a) && a.classId) {
        assignedSet.add(a.classId);
      }
    });

    return Array.from(assignedSet);
  };

  const getBKAssignedStudents = (counselorIdentifier: string): Student[] => {
    const counselor = findCounselor(counselorIdentifier);
    const assignedClasses = new Set(getBKAssignedClasses(counselorIdentifier));

    const directStudentIds = new Set<string>();
    const identLower = counselorIdentifier.toLowerCase();
    bkAssignments.forEach((a) => {
      const aIdLower = (a.counselorId || '').toLowerCase();
      const aNameLower = (a.counselorName || '').toLowerCase();
      const matches =
        (counselor &&
          (a.counselorId === counselor.id ||
            (counselor.teacherCode && aIdLower === counselor.teacherCode.toLowerCase()) ||
            (counselor.username && aIdLower === counselor.username.toLowerCase()) ||
            aNameLower === counselor.name.toLowerCase())) ||
        aIdLower === identLower ||
        aNameLower === identLower;
      if (matches && a.studentId) {
        directStudentIds.add(a.studentId);
      }
    });

    return students.filter((s) => directStudentIds.has(s.id) || assignedClasses.has(s.classId));
  };

  const getBKForClass = (classId: string): Teacher | undefined => {
    const assignment = bkAssignments.find((a) => a.classId === classId);
    if (assignment) {
      const match = findCounselor(assignment.counselorId) || findCounselor(assignment.counselorName);
      if (match) return match;
    }
    const teacherMatch = teachers.find((t) => isTeacherBK(t) && t.bkClasses?.includes(classId));
    if (teacherMatch) return teacherMatch;

    return undefined;
  };

  const getBKForStudent = (studentId: string, classId: string): Teacher | undefined => {
    const direct = bkAssignments.find((a) => a.studentId === studentId);
    if (direct) {
      const match = findCounselor(direct.counselorId) || findCounselor(direct.counselorName);
      if (match) return match;
    }
    return getBKForClass(classId);
  };

  const assignClassesToBK = (counselorIdentifier: string, classIds: string[]) => {
    const counselor = findCounselor(counselorIdentifier);
    if (!counselor) return;

    setTeachers((prev) =>
      prev.map((t) => (t.id === counselor.id ? { ...t, isBK: true, bkClasses: classIds } : t))
    );

    setBkAssignments((prev) => {
      // Remove assignments for classes being reassigned AND remove this counselor's previously assigned classes that were unchecked
      const filtered = prev.filter(
        (a) =>
          !classIds.includes(a.classId) &&
          !(a.counselorId === counselor.id || a.counselorName.toLowerCase() === counselor.name.toLowerCase())
      );
      const newItems: BKAssignment[] = [];

      classIds.forEach((cid) => {
        const classStudents = students.filter((s) => s.classId === cid);
        if (classStudents.length > 0) {
          classStudents.forEach((st) => {
            newItems.push({
              id: `BKA_${Date.now()}_${st.id}`,
              counselorId: counselor.id,
              counselorName: counselor.name,
              classId: cid,
              studentId: st.id,
              studentName: st.name,
              nis: st.nis,
              assignedAt: new Date().toISOString(),
            });
          });
        } else {
          newItems.push({
            id: `BKA_CLS_${Date.now()}_${cid}`,
            counselorId: counselor.id,
            counselorName: counselor.name,
            classId: cid,
            assignedAt: new Date().toISOString(),
          });
        }
      });

      return [...filtered, ...newItems];
    });

    logAction(
      'Pembagian Rombel Guru BK',
      'Master',
      `Menugaskan Guru BK ${counselor.name} untuk membina kelas: ${classIds.join(', ')}.`
    );
  };

  const assignStudentToBK = (studentId: string, counselorIdentifier: string) => {
    const counselor = findCounselor(counselorIdentifier);
    const student = students.find((s) => s.id === studentId);
    if (!counselor || !student) return;

    setBkAssignments((prev) => {
      const filtered = prev.filter((a) => a.studentId !== studentId);
      const newItem: BKAssignment = {
        id: `BKA_${Date.now()}_${student.id}`,
        counselorId: counselor.id,
        counselorName: counselor.name,
        classId: student.classId,
        studentId: student.id,
        studentName: student.name,
        nis: student.nis,
        assignedAt: new Date().toISOString(),
      };
      return [...filtered, newItem];
    });

    logAction(
      'Penugasan Siswa Guru BK',
      'BK',
      `Menugaskan siswa ${student.name} (${student.classId}) kepada Guru BK ${counselor.name}.`
    );
  };

  const importBKAssignmentsBatch = (rows: BKImportRow[]) => {
    let added = 0;
    let updated = 0;
    const teacherClassMap = new Map<string, Set<string>>();

    setBkAssignments((prev) => {
      const map = new Map<string, BKAssignment>();
      prev.forEach((item) => {
        const key = item.studentId ? `ST_${item.studentId}` : `CLS_${item.classId}`;
        map.set(key, item);
      });

      rows.forEach((row) => {
        const counselor = findCounselor(row.counselorName) || (row.counselorId ? findCounselor(row.counselorId) : undefined);
        const counselorId = counselor?.id || row.counselorId || `BK_${row.counselorName.replace(/\s+/g, '')}`;
        const counselorName = counselor?.name || row.counselorName;

        if (counselor) {
          const clsSet = teacherClassMap.get(counselor.id) || new Set<string>();
          clsSet.add(row.classId);
          teacherClassMap.set(counselor.id, clsSet);
        }

        if (row.studentName) {
          const matchedStudent = students.find(
            (s) =>
              s.classId === row.classId &&
              (s.name.toLowerCase() === row.studentName!.toLowerCase() ||
                s.name.toLowerCase().includes(row.studentName!.toLowerCase()))
          );

          const key = matchedStudent ? `ST_${matchedStudent.id}` : `ST_ROW_${row.classId}_${row.studentName}`;
          const existing = map.get(key);
          if (existing) updated++;
          else added++;

          map.set(key, {
            id: existing?.id || `BKA_IMP_${Date.now()}_${Math.random()}`,
            counselorId,
            counselorName,
            classId: row.classId,
            studentId: matchedStudent?.id,
            studentName: matchedStudent?.name || row.studentName,
            nis: matchedStudent?.nis,
            assignedAt: new Date().toISOString(),
          });
        } else {
          const key = `CLS_${row.classId}`;
          const existing = map.get(key);
          if (existing) updated++;
          else added++;

          map.set(key, {
            id: existing?.id || `BKA_CLS_${Date.now()}_${row.classId}`,
            counselorId,
            counselorName,
            classId: row.classId,
            assignedAt: new Date().toISOString(),
          });

          students.filter((s) => s.classId === row.classId).forEach((st) => {
            const stKey = `ST_${st.id}`;
            map.set(stKey, {
              id: `BKA_IMP_${Date.now()}_${st.id}`,
              counselorId,
              counselorName,
              classId: row.classId,
              studentId: st.id,
              studentName: st.name,
              nis: st.nis,
              assignedAt: new Date().toISOString(),
            });
          });
        }
      });

      return Array.from(map.values());
    });

    if (teacherClassMap.size > 0) {
      setTeachers((prev) =>
        prev.map((t) => {
          const newClasses = teacherClassMap.get(t.id);
          if (newClasses) {
            const merged = Array.from(new Set([...(t.bkClasses || []), ...Array.from(newClasses)]));
            return { ...t, isBK: true, bkClasses: merged };
          }
          return t;
        })
      );
    }

    logAction(
      'Import Pembagian Siswa BK',
      'Import',
      `Berhasil mengimpor ${added + updated} pembagian siswa & rombel binaan Guru BK (${added} baru, ${updated} diperbarui).`
    );

    return { added, updated, total: rows.length };
  };

  // Violations & Tiered Guidance/Notification Flow:
  // - 15 points: Early guidance by Wali Kelas
  // - 25 points: System notification to assigned Guru BK
  // - > 30 points: Severe violation alert to Kepala Sekolah (and BK/Walas)
  const getStudentPoints = (studentId: string): number => {
    return violations
      .filter((v) => v.studentId === studentId)
      .reduce((sum, v) => sum + v.points, 0);
  };

  const getStudentViolationCategory = (points: number) => {
    if (points < 15) return { label: 'Normal (0–14 Poin)', color: 'text-emerald-700 bg-emerald-50 border-emerald-200', badge: 'Normal' };
    if (points < 25) return { label: 'Bimbingan Wali Kelas (15–24 Poin)', color: 'text-amber-700 bg-amber-50 border-amber-200 font-medium', badge: 'Bimbingan Walas' };
    if (points <= 30) return { label: 'Peringatan Guru BK (25–30 Poin)', color: 'text-orange-700 bg-orange-50 border-orange-200 font-semibold', badge: 'Perhatian BK' };
    return { label: 'Pelanggaran Parah / Kasus Khusus (> 30 Poin)', color: 'text-rose-700 bg-rose-50 border-rose-200 font-bold', badge: 'Kasus Parah' };
  };

  const addViolation = (recordData: Omit<ViolationRecord, 'id'>) => {
    const newId = generateUniqueRecordId('VIO');
    const newViolation: ViolationRecord = { ...recordData, id: newId };
    setViolations((prev) => [newViolation, ...prev]);

    // Calculate new total points for this student
    const newTotal = [newViolation, ...violations]
      .filter((v) => v.studentId === recordData.studentId)
      .reduce((sum, v) => sum + v.points, 0);

    const assignedBK = getBKForStudent(recordData.studentId, recordData.classId);
    const assignedWalas = classes.find((c) => c.classId === recordData.classId)?.homeroomTeacherName;
    const violationLabel = recordData.violationType || 'Pelanggaran Tata Tertib';

    logAction(
      'Catat Pelanggaran Siswa',
      'Pelanggaran',
      `Pelanggaran dicatat: ${recordData.studentName} - ${violationLabel} (${recordData.points} poin) - Total akumulasi: ${newTotal} poin. Wali Kelas: ${assignedWalas || '-'}, Guru BK: ${assignedBK?.name || '-'}.`
    );

    const nowIso = new Date().toISOString();
    const directNotif: SystemNotification = {
      id: `NOTIF_VIO_${newId}`,
      title: `Pelanggaran Siswa: ${recordData.studentName} (${recordData.classId})`,
      message: `Laporan baru "${violationLabel}" (+${recordData.points} poin) dilaporkan oleh ${recordData.reporterName}. Rombel binaan Walas ${assignedWalas || '-'} & Guru BK ${assignedBK?.name || 'terkait'}. Akumulasi saat ini: ${newTotal} poin.`,
      type: newTotal > 30 ? 'alert' : newTotal >= 25 ? 'warning' : 'info',
      targetRoles: ['guru_bk', 'wali_kelas'],
      targetClassId: recordData.classId,
      createdAt: nowIso,
      read: false,
      actionLink: 'violations',
    };

    setNotifications((prev) => {
      const batch: SystemNotification[] = [directNotif];

      // Tier 1: Walas guidance alert (>= 15 points)
      if (newTotal >= 15 && newTotal < 25) {
        const notifId = `NOTIF_WALAS_${recordData.studentId}_15`;
        if (!prev.some((n) => n.id === notifId)) {
          batch.unshift({
            id: notifId,
            title: `Bimbingan Awal Wali Kelas: ${recordData.studentName}`,
            message: `Siswa ${recordData.studentName} (Kelas ${recordData.classId}) mencapai ${newTotal} poin pelanggaran (>= 15 poin). Mohon dilakukan pembimbingan tahap awal oleh Wali Kelas.`,
            type: 'warning',
            targetRoles: ['wali_kelas'],
            targetClassId: recordData.classId,
            createdAt: nowIso,
            read: false,
            actionLink: 'violations',
          });
        }
      }

      // Tier 2: Guru BK critical intervention alert (25..30 points)
      if (newTotal >= 25 && newTotal <= 30) {
        const notifId = `NOTIF_BK_${recordData.studentId}_25`;
        if (!prev.some((n) => n.id === notifId)) {
          batch.unshift({
            id: notifId,
            title: `Peringatan Kritis Guru BK: ${recordData.studentName}`,
            message: `Siswa ${recordData.studentName} (Kelas ${recordData.classId}) mendekati ambang batas kritis dengan ${newTotal} poin pelanggaran (>= 25 poin). Diperlukan pendampingan dan pembinaan konseling Guru BK ${assignedBK?.name || ''}.`,
            type: 'warning',
            targetRoles: ['guru_bk', 'wali_kelas'],
            targetClassId: recordData.classId,
            createdAt: nowIso,
            read: false,
            actionLink: 'counseling',
          });
        }
      }

      // Tier 3: Pelanggaran Parah (> 30 points) -> Automatic Kepsek & BK notification
      if (newTotal > 30) {
        const notifId = `NOTIF_KEPSEK_SEVERE_${recordData.studentId}`;
        if (!prev.some((n) => n.id === notifId)) {
          batch.unshift({
            id: notifId,
            title: `Pelanggaran Parah (> 30 Poin): ${recordData.studentName}`,
            message: `Siswa ${recordData.studentName} (Kelas ${recordData.classId}) mencapai ${newTotal} poin pelanggaran. Sistem mengirim laporan prioritas tinggi ke Kepala Sekolah untuk tindak lanjut koordinasi pimpinan.`,
            type: 'alert',
            targetRoles: ['kepala_sekolah', 'guru_bk', 'wali_kelas'],
            targetClassId: recordData.classId,
            createdAt: nowIso,
            read: false,
            actionLink: 'counseling',
          });
        }
      }

      return [...batch, ...prev];
    });
  };

  const updateViolation = (id: string, updates: Partial<ViolationRecord>) => {
    setViolations((prev) =>
      prev.map((v) => (v.id === id ? { ...v, ...updates } : v))
    );
    const target = violations.find((v) => v.id === id);
    logAction(
      'Tindak Lanjut Pembinaan',
      'Pelanggaran',
      `Memperbarui tindak lanjut pembinaan siswa ${target?.studentName || id}`
    );
  };

  const deleteViolation = (id: string) => {
    const target = violations.find((v) => v.id === id);
    setViolations((prev) => {
      const next = prev.filter((v) => v.id !== id);
      SchoolStorage.saveViolations(next);
      scheduleCollectionSync('violations', next, syncActor, true);
      return next;
    });
    logAction('Hapus Data Pelanggaran', 'Pelanggaran', `Menghapus pelanggaran ID ${id} (${target?.studentName})`);
  };

  // Master Violation Rules (Kategori Poin Pelanggaran)
  const addViolationRule = (rule: ViolationRule) => {
    setViolationRules((prev) => [...prev, rule]);
    logAction('Tambah Master Pelanggaran', 'Pelanggaran', `Menambahkan master aturan: ${rule.code} - ${rule.name} (${rule.points} poin)`);
  };

  const updateViolationRule = (id: string, updates: Partial<ViolationRule>) => {
    setViolationRules((prev) => prev.map((r) => (r.id === id ? { ...r, ...updates } : r)));
    logAction('Ubah Master Pelanggaran', 'Pelanggaran', `Memperbarui master aturan ID ${id}`);
  };

  const deleteViolationRule = (id: string) => {
    const target = violationRules.find((r) => r.id === id);
    setViolationRules((prev) => prev.filter((r) => r.id !== id));
    logAction('Hapus Master Pelanggaran', 'Pelanggaran', `Menghapus master aturan ${target?.name || id}`);
  };

  const resetDefaultViolationRules = () => {
    const fresh = SchoolStorage.getFreshDefaultViolationRules();
    setViolationRules(fresh);
    SchoolStorage.saveViolationRules(fresh);
    logAction('Reset Master Pelanggaran', 'Pelanggaran', `Memulihkan ${fresh.length} master aturan pelanggaran standar.`);
  };

  const importViolationRulesBatch = (rules: ViolationRule[]) => {
    let added = 0;
    const existingCodes = new Set(violationRules.map((r) => r.code.toUpperCase()));
    const toAdd: ViolationRule[] = [];
    rules.forEach((r) => {
      if (!existingCodes.has(r.code.toUpperCase())) {
        toAdd.push(r);
        existingCodes.add(r.code.toUpperCase());
        added++;
      }
    });
    if (toAdd.length > 0) {
      setViolationRules((prev) => [...prev, ...toAdd]);
      logAction('Import Master Pelanggaran Excel', 'Import', `Berhasil menambahkan ${added} master aturan pelanggaran.`);
    }
    return { added };
  };

  // Counseling BK records
  // When counseling is completed ('Selesai'), automatic notification sent to Kepala Sekolah
  const addCounselingRecord = (recordData: Omit<CounselingRecord, 'id'>) => {
    const newId = generateUniqueRecordId('CSL');
    const newRecord: CounselingRecord = { ...recordData, id: newId };
    setCounselingRecords((prev) => [newRecord, ...prev]);
    logAction('Catat Pembinaan BK', 'BK', `Pencatatan pembinaan siswa ${recordData.studentName} status: ${recordData.status}`);

    if (recordData.status === 'Selesai') {
      const kepsekNotif: SystemNotification = {
        id: generateUniqueRecordId('NOTIF_KEPSEK_RESOLVED'),
        title: `Laporan Bimbingan Selesai: ${recordData.studentName}`,
        message: `Pembinaan siswa ${recordData.studentName} (Kelas ${recordData.classId}) telah diselesaikan oleh ${recordData.counselorName}. Tindak lanjut: ${recordData.followUp || 'Pemantauan berkala'}.`,
        type: 'info',
        targetRoles: ['kepala_sekolah'],
        targetClassId: recordData.classId,
        createdAt: new Date().toISOString(),
        read: false,
        actionLink: 'counseling',
      };
      setNotifications((prev) => [kepsekNotif, ...prev]);
    }
  };

  const updateCounselingRecord = (id: string, updates: Partial<CounselingRecord>) => {
    const current = counselingRecords.find((c) => c.id === id);
    setCounselingRecords((prev) =>
      prev.map((c) => (c.id === id ? { ...c, ...updates } : c))
    );
    logAction('Perbarui Pembinaan BK', 'BK', `Memperbarui tindak lanjut konseling BK ID ${id}`);

    if (updates.status === 'Selesai' && current) {
      const kepsekNotif: SystemNotification = {
        id: generateUniqueRecordId('NOTIF_KEPSEK_RESOLVED'),
        title: `Laporan Bimbingan Selesai: ${current.studentName}`,
        message: `Pembinaan siswa ${current.studentName} (Kelas ${current.classId}) telah diselesaikan oleh ${current.counselorName}. Tindak lanjut: ${updates.followUp || current.followUp || 'Selesai dan tertib'}.`,
        type: 'info',
        targetRoles: ['kepala_sekolah'],
        targetClassId: current.classId,
        createdAt: new Date().toISOString(),
        read: false,
        actionLink: 'counseling',
      };
      setNotifications((prev) => [kepsekNotif, ...prev]);
    }
  };

  // Priority BK Students list (> 30 points)
  const priorityBkStudents = useMemo(() => {
    const pointsMap = new Map<string, { total: number; list: ViolationRecord[] }>();
    violations.forEach((v) => {
      const cur = pointsMap.get(v.studentId) || { total: 0, list: [] };
      cur.total += v.points;
      cur.list.push(v);
      pointsMap.set(v.studentId, cur);
    });

    const result: { student: Student; totalPoints: number; violations: ViolationRecord[]; latestCounseling?: CounselingRecord }[] = [];

    pointsMap.forEach((val, studentId) => {
      if (val.total > 30) {
        const student = students.find((s) => s.id === studentId);
        if (student) {
          const latestCounseling = [...counselingRecords]
            .filter((c) => c.studentId === studentId)
            .sort((a, b) => b.date.localeCompare(a.date))[0];
          result.push({
            student,
            totalPoints: val.total,
            violations: val.list,
            latestCounseling,
          });
        }
      }
    });

    // Sort descending by total points
    return result.sort((a, b) => b.totalPoints - a.totalPoints);
  }, [violations, students, counselingRecords]);

  // Attitudes (upsert per student & evaluator so editing updates cleanly without duplicates)
  const saveAttitude = (data: Omit<AttitudeAssessment, 'id'>) => {
    setAttitudes((prev) => {
      const idx = prev.findIndex(
        (a) => a.studentId === data.studentId && a.evaluatorId === data.evaluatorId && a.date === data.date
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], ...data };
        return next;
      }
      const newRecord: AttitudeAssessment = {
        ...data,
        id: generateUniqueRecordId('ATT'),
      };
      return [newRecord, ...prev];
    });
    logAction('Penilaian Sikap Siswa', 'Master', `Mencatat evaluasi perkembangan sikap siswa ${data.studentName}`);
  };

  // Notifications
  const addNotification = (notif: Omit<SystemNotification, 'id' | 'createdAt' | 'read'>) => {
    const created: SystemNotification = {
      ...notif,
      id: generateUniqueRecordId('NOTIF'),
      createdAt: new Date().toISOString(),
      read: false,
    };
    setNotifications((prev) => {
      const next = [created, ...prev].slice(0, 60);
      SchoolStorage.saveNotifications(next);
      if (cloudReadyRef.current) {
        // Immediate atomic push to Supabase so teacher Chrome mobile gets warning within ~1 second
        scheduleCollectionSync('notifications', next, syncActor, { immediate: true });
      }
      return next;
    });
  };

  const markNotificationRead = (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
    setLatestIncomingAlert((prev) => (prev && prev.id === id ? null : prev));
  };

  const dismissIncomingAlert = () => setLatestIncomingAlert(null);

  const visibleNotifications = useMemo(() => {
    if (activeRole === 'admin_operator') return notifications;
    const myBkClasses =
      activeRole === 'guru_bk' && currentUser
        ? getBKAssignedClasses(currentUser.teacherCode || currentUser.username || currentUser.id || currentUser.name)
        : [];
    const resolvedWalasClassId =
      activeRole === 'wali_kelas' && currentUser
        ? currentUser.classId ||
          classes.find(
            (c) =>
              (currentUser.teacherCode && c.homeroomTeacherId?.toLowerCase() === currentUser.teacherCode.toLowerCase()) ||
              c.homeroomTeacherId?.toLowerCase() === currentUser.username.toLowerCase() ||
              c.homeroomTeacherName?.toLowerCase().trim() === currentUser.name.toLowerCase().trim()
          )?.classId ||
          ''
        : '';

    const resolvedProfile = resolveTeacherProfile(currentUser, teachers);
    const myTeacherCodes = new Set(
      [currentUser?.teacherCode, resolvedProfile.teacherCode, resolvedProfile.teacher?.teacherCode]
        .filter((v): v is string => Boolean(v))
        .map((v) => v.trim().toLowerCase())
    );
    const myUsernames = new Set(
      [currentUser?.username, resolvedProfile.teacher?.username]
        .filter((v): v is string => Boolean(v))
        .map((v) => v.trim().toLowerCase())
    );
    const myNormNames = new Set(
      [currentUser?.name, resolvedProfile.teacherName, resolvedProfile.teacher?.name]
        .map((v) => normalizePersonName(v || ''))
        .filter((v) => v.length >= 3)
    );

    const isTeacherRole =
      activeRole === 'guru_mapel' || activeRole === 'wali_kelas' || activeRole === 'guru_bk';

    return notifications.filter((n) => {
      const hasTeacherTarget = Boolean(
        n.targetTeacherUsername || n.targetTeacherName || n.targetTeacherCode
      );

      // Direct teacher-targeted alerts (e.g. Peringatan Kepala Sekolah) match the exact teacher regardless of which teacher role portal they currently have open
      if (hasTeacherTarget && isTeacherRole) {
        const matchUser =
          Boolean(n.targetTeacherUsername) &&
          myUsernames.has(n.targetTeacherUsername!.trim().toLowerCase());
        const normTargetName = normalizePersonName(n.targetTeacherName || '');
        const matchName = normTargetName.length >= 3 && myNormNames.has(normTargetName);
        const matchCode =
          Boolean(n.targetTeacherCode) &&
          (myTeacherCodes.has(n.targetTeacherCode!.trim().toLowerCase()) ||
            myUsernames.has(n.targetTeacherCode!.trim().toLowerCase()));

        if (matchUser || matchName) return true;
        // If target explicitly names a different teacher, strictly block it
        if (normTargetName.length >= 3 && myNormNames.size > 0) return false;
        return matchCode;
      }

      if (!n.targetRoles.includes(activeRole)) return false;
      if (activeRole === 'wali_kelas' && n.targetClassId) {
        if (!resolvedWalasClassId) return false;
        return n.targetClassId.toUpperCase() === resolvedWalasClassId.toUpperCase();
      }
      if (activeRole === 'guru_bk' && n.targetClassId && myBkClasses.length > 0) {
        return myBkClasses.includes(n.targetClassId);
      }
      if (activeRole === 'guru_mapel' && n.targetTeacherCode) {
        return myTeacherCodes.has(n.targetTeacherCode.toLowerCase());
      }
      return true;
    });
  }, [notifications, activeRole, currentUser, bkAssignments, teachers, classes]);

  const unreadNotificationCount = useMemo(() => {
    return visibleNotifications.filter((n) => !n.read).length;
  }, [visibleNotifications]);

  // Dispatch real Chrome Mobile / Desktop browser notifications whenever a NEW unread notification arrives for this user
  const notifInitializedRef = useRef<string | null>(null);
  const dispatchedNotifIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!currentUser) {
      notifInitializedRef.current = null;
      setLatestIncomingAlert(null);
      return;
    }

    const storageKey = `SIMANTAP_DISPATCHED_NOTIFS_${currentUser.id}`;
    if (notifInitializedRef.current !== currentUser.id) {
      // Load previously dispatched IDs from localStorage + seed existing notifications so reload never replays old alerts
      try {
        const raw = window.localStorage.getItem(storageKey);
        const savedIds: string[] = raw ? JSON.parse(raw) : [];
        dispatchedNotifIdsRef.current = new Set(savedIds);
      } catch {
        dispatchedNotifIdsRef.current = new Set();
      }

      const nowMs = Date.now();
      visibleNotifications.forEach((n) => {
        const ageMs = nowMs - new Date(n.createdAt).getTime();
        // If an unread urgent alert arrived within the last 90 seconds before login/open, still notify; older ones mark seen
        if (!(n.urgent && !n.read && ageMs >= 0 && ageMs <= 90000)) {
          dispatchedNotifIdsRef.current.add(n.id);
        }
      });
      notifInitializedRef.current = currentUser.id;
    }

    const newlyArrived = visibleNotifications.filter(
      (n) => !n.read && !dispatchedNotifIdsRef.current.has(n.id)
    );

    if (newlyArrived.length > 0) {
      newlyArrived.forEach((n) => {
        dispatchedNotifIdsRef.current.add(n.id);
        void showChromeNotification({
          title: n.title,
          body: n.message,
          tag: n.id,
          icon: settings.logoDashboardUrl || settings.logoAppUrl || settings.logoSchoolUrl || undefined,
          actionLink: n.actionLink,
          requireInteraction: Boolean(n.urgent || n.type === 'warning' || n.type === 'alert'),
        });
      });

      playNotificationChime();
      setLatestIncomingAlert(newlyArrived[0]);

      try {
        const trimmed = Array.from(dispatchedNotifIdsRef.current).slice(-250);
        window.localStorage.setItem(storageKey, JSON.stringify(trimmed));
      } catch {}
    }
  }, [visibleNotifications, currentUser, settings.logoDashboardUrl, settings.logoAppUrl, settings.logoSchoolUrl]);

  // Picket Schedules (Jadwal Piket Guru) & Picket Journals (Jurnal Piket & Izin Keluar/Pulang Siswa)
  const addPicketSchedule = (item: Omit<PicketScheduleItem, 'id'>) => {
    const newItem: PicketScheduleItem = {
      ...item,
      id: `PKT_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      academicYear: item.academicYear || settings.activeAcademicYear,
      semester: item.semester || settings.activeSemester,
    };
    setPicketSchedules((prev) => [...prev, newItem]);
    logAction(
      'Tambah Jadwal Piket',
      'Piket',
      `Menambahkan jadwal piket ${newItem.teacherName} (${newItem.day}, Jam Ke-${newItem.period}).`
    );
  };

  const updatePicketSchedule = (id: string, updates: Partial<PicketScheduleItem>) => {
    setPicketSchedules((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...updates } : item))
    );
    logAction('Ubah Jadwal Piket', 'Piket', `Memperbarui jadwal piket ID ${id}.`);
  };

  const deletePicketSchedule = (id: string) => {
    const target = picketSchedules.find((p) => p.id === id);
    setPicketSchedules((prev) => prev.filter((item) => item.id !== id));
    logAction(
      'Hapus Jadwal Piket',
      'Piket',
      `Menghapus jadwal piket ${target?.teacherName || id} (${target?.day || '-'}).`
    );
  };

  const deleteAllPicketSchedules = () => {
    const count = picketSchedules.length;
    setPicketSchedules([]);
    scheduleCollectionSync('picket_schedules', [], syncActor, { immediate: true, replaceAll: true });
    logAction('Kosongkan Jadwal Piket', 'Piket', `Menghapus seluruh ${count} entri master jadwal piket guru.`);
  };

  const importPicketSchedulesBatch = (
    items: Omit<PicketScheduleItem, 'id'>[],
    mode: 'replace' | 'append' = 'replace'
  ) => {
    const prepared: PicketScheduleItem[] = items.map((item, idx) => ({
      ...item,
      id: `${generateUniqueRecordId('PKT_IMP')}_${idx}`,
      academicYear: item.academicYear || settings.activeAcademicYear,
      semester: item.semester || settings.activeSemester,
    }));

    if (mode === 'replace') {
      setPicketSchedules(prepared);
      scheduleCollectionSync('picket_schedules', prepared, syncActor, { immediate: true, replaceAll: true });
    } else {
      setPicketSchedules((prev) => {
        const existingKeys = new Set(
          prev.map(
            (p) =>
              `${p.teacherName.trim().toLowerCase()}_${p.day.toLowerCase()}_${p.period.trim().toLowerCase()}`
          )
        );
        const nonDuplicates = prepared.filter((p) => {
          const k = `${p.teacherName.trim().toLowerCase()}_${p.day.toLowerCase()}_${p.period.trim().toLowerCase()}`;
          if (existingKeys.has(k)) return false;
          existingKeys.add(k);
          return true;
        });
        return [...prev, ...nonDuplicates];
      });
    }

    logAction(
      'Import Master Jadwal Piket',
      'Import',
      `Mengimpor ${prepared.length} jadwal piket guru (mode: ${mode === 'replace' ? 'Timpa Semua' : 'Tambah Baru'}).`
    );
    return { added: prepared.length };
  };

  const addPicketJournal = (
    entry: Omit<PicketJournalEntry, 'id' | 'createdAt'>,
    linkedViolation?: Omit<ViolationRecord, 'id'>
  ): PicketJournalEntry => {
    let createdViolationId: string | undefined = entry.violationId;

    if (linkedViolation) {
      // Automatically create an official ViolationRecord (updates points + triggers Walas/BK/Kepsek tiered alerts)
      addViolation(linkedViolation);
      createdViolationId = `PKT_VIO_${Date.now()}`;
    }

    // Resolve automatic attendance status update for Sakit / Izin reported by Guru Piket
    let resolvedSyncStatus: 'Sakit' | 'Izin' | null = null;
    if (entry.category === 'izin_siswa' && entry.studentId && entry.classId && entry.date) {
      if (entry.syncedAttendanceStatus === 'Sakit' || entry.syncedAttendanceStatus === 'Izin') {
        resolvedSyncStatus = entry.syncedAttendanceStatus;
      } else if (entry.syncedAttendanceStatus !== 'none') {
        if (entry.leaveType === 'Izin Keluar Sementara') {
          resolvedSyncStatus = null;
        } else if ((entry.leaveType || '').toLowerCase().includes('sakit')) {
          resolvedSyncStatus = 'Sakit';
        } else {
          resolvedSyncStatus = 'Izin';
        }
      }
    }

    const nowIso = new Date().toISOString();
    const newEntry: PicketJournalEntry = {
      ...entry,
      syncedAttendanceStatus:
        entry.category === 'izin_siswa'
          ? resolvedSyncStatus || 'none'
          : entry.syncedAttendanceStatus,
      id: generateUniqueRecordId('PKTJ'),
      violationId: createdViolationId,
      createdAt: nowIso,
    };

    setPicketJournals((prev) => [newEntry, ...prev]);

    // Auto-sync Sakit / Izin from Guru Piket directly into Wali Kelas daily attendance & Guru Mapel KBM sessions!
    if (resolvedSyncStatus && newEntry.studentId && newEntry.classId && newEntry.date) {
      const cleanClass = newEntry.classId.trim().toUpperCase();
      const cleanDate = newEntry.date.trim().slice(0, 10);
      const dayName = getIndonesianDayFromDate(cleanDate);
      const matchedClass = classes.find((c) => c.classId.trim().toUpperCase() === cleanClass);
      const classStudentsList = students.filter(
        (s) => s.classId.trim().toUpperCase() === cleanClass
      );

      // Determine target Wali Kelas slot(s) for this date & time
      const targetSlots: WalasAttendanceSlot[] = [];
      if (dayName === 'Jumat') {
        const isFullDayLetter =
          newEntry.leaveType === 'Sakit (Tidak Masuk / Surat)' ||
          newEntry.leaveType === 'Izin (Tidak Masuk / Surat)';
        const [hhStr, mmStr] = (newEntry.incidentTime || '07:30').split(':');
        const incidentMins = (parseInt(hhStr || '7', 10) || 7) * 60 + (parseInt(mmStr || '30', 10) || 0);
        const periodNum = parseInt(newEntry.picketPeriod || '', 10);
        if (isFullDayLetter) {
          targetSlots.push('jumat_sesi_1', 'jumat_sesi_2');
        } else if (incidentMins >= 12 * 60 + 30 || (!isNaN(periodNum) && periodNum >= 6)) {
          targetSlots.push('jumat_sesi_2');
        } else {
          targetSlots.push('jumat_sesi_1');
        }
      } else {
        targetSlots.push('pagi');
      }

      const piketNoteText = `[Guru Piket: ${newEntry.teacherName} · ${newEntry.incidentTime}] ${
        newEntry.leaveType || resolvedSyncStatus
      }: ${newEntry.leaveReason || newEntry.description}`;

      setAttendanceSessions((prev) => {
        const nextList = [...prev];

        targetSlots.forEach((slot) => {
          const walasScheduleId = getWalasDailyScheduleId(cleanClass, slot);
          const existingIdx = nextList.findIndex(
            (a) => a.scheduleId === walasScheduleId && a.date === cleanDate
          );
          const existing = existingIdx >= 0 ? nextList[existingIdx] : undefined;

          const mergedRecords: Record<string, AttendanceStatus> = {
            ...(existing?.records || {}),
          };
          classStudentsList.forEach((st) => {
            if (!mergedRecords[st.id]) mergedRecords[st.id] = 'Hadir';
          });
          mergedRecords[newEntry.studentId!] = resolvedSyncStatus!;

          const mergedWalasNotes: Record<string, string> = {
            ...(existing?.walasNotes || existing?.studentNotes || {}),
            [newEntry.studentId!]: piketNoteText,
          };

          const mergedAlpaMeta: Record<string, Period1AlpaMeta> = {
            ...(existing?.period1AlpaByTeacher || {}),
          };
          // Clear any earlier Guru Mapel Alpa tag because student now has official Sakit/Izin from Piket
          if (mergedAlpaMeta[newEntry.studentId!]) {
            delete mergedAlpaMeta[newEntry.studentId!];
          }

          const slotTitle =
            slot === 'jumat_sesi_2'
              ? 'Absensi Harian Wali Kelas (Jumat Sesi 2 · 13.00-15.00)'
              : slot === 'jumat_sesi_1'
              ? 'Absensi Harian Wali Kelas (Jumat Sesi 1 · 06.00-10.00)'
              : 'Absensi Harian Wali Kelas (06.00-12.00)';

          const updatedWalas: AttendanceSession = existing
            ? {
                ...existing,
                records: mergedRecords,
                walasNotes: mergedWalasNotes,
                studentNotes: mergedWalasNotes,
                period1AlpaByTeacher:
                  Object.keys(mergedAlpaMeta).length > 0 ? mergedAlpaMeta : undefined,
                submittedAt: existing.submittedAt || nowIso,
              }
            : {
                id: generateUniqueRecordId('WALAS_ATT'),
                scheduleId: walasScheduleId,
                date: cleanDate,
                classId: cleanClass,
                subjectCode: 'ABSEN_WALAS',
                subjectName: slotTitle,
                teacherCode: matchedClass?.homeroomTeacherId || 'WALAS',
                teacherName:
                  matchedClass?.homeroomTeacherName || `Wali Kelas ${cleanClass}`,
                period: slot === 'jumat_sesi_2' ? 6 : 0,
                topic: `${slotTitle} (Sinkron Otomatis Guru Piket)`,
                submittedAt: nowIso,
                records: mergedRecords,
                notes: `Status ${resolvedSyncStatus} ${newEntry.studentName || 'siswa'} disinkronkan otomatis dari Guru Piket (${newEntry.teacherName}).`,
                studentNotes: mergedWalasNotes,
                walasNotes: mergedWalasNotes,
                sessionKind: 'walas_daily',
                walasSlot: slot,
                period1AlpaByTeacher:
                  Object.keys(mergedAlpaMeta).length > 0 ? mergedAlpaMeta : undefined,
              };

          if (existingIdx >= 0) {
            nextList[existingIdx] = updatedWalas;
          } else {
            nextList.unshift(updatedWalas);
          }

          // Propagate updated Sakit/Izin to all already-submitted KBM sessions on this class, date & slot
          for (let i = 0; i < nextList.length; i++) {
            const ses = nextList[i];
            if (
              isKbmJournalSession(ses) &&
              ses.classId.trim().toUpperCase() === cleanClass &&
              ses.date.trim().slice(0, 10) === cleanDate
            ) {
              const sesSlot = getWalasSlotForLesson(dayName, ses.period || 1);
              if (sesSlot !== slot) continue;

              const updatedKbmRecords: Record<string, AttendanceStatus> = {
                ...ses.records,
                [newEntry.studentId!]: resolvedSyncStatus!,
              };
              const updatedKbmAlpaMeta = ses.period1AlpaByTeacher
                ? { ...ses.period1AlpaByTeacher }
                : undefined;
              if (updatedKbmAlpaMeta && updatedKbmAlpaMeta[newEntry.studentId!]) {
                delete updatedKbmAlpaMeta[newEntry.studentId!];
              }
              nextList[i] = {
                ...ses,
                records: updatedKbmRecords,
                period1AlpaByTeacher:
                  updatedKbmAlpaMeta && Object.keys(updatedKbmAlpaMeta).length > 0
                    ? updatedKbmAlpaMeta
                    : undefined,
              };
            }
          }
        });

        return nextList;
      });
    }

    const categoryLabel =
      newEntry.category === 'izin_siswa'
        ? newEntry.leaveType || 'Izin Keluar/Pulang Siswa'
        : newEntry.category === 'pelanggaran_siswa'
        ? `Pelanggaran Siswa (+${newEntry.violationPoints || 0} Poin)`
        : 'Kejadian Luar Kelas';

    logAction(
      'Input Jurnal Piket Guru',
      'Piket',
      `${newEntry.teacherName} mencatat ${categoryLabel}${
        newEntry.studentName ? ` - ${newEntry.studentName} (${newEntry.classId || '-'})` : ''
      }${resolvedSyncStatus ? ` [Absensi otomatis -> ${resolvedSyncStatus}]` : ''} pada ${newEntry.day}, ${newEntry.date} pukul ${newEntry.incidentTime}.`
    );

    // Send real-time notification to Wali Kelas (and Kepala Sekolah) whenever a student leave/incident is reported
    if (newEntry.classId && (newEntry.category === 'izin_siswa' || (newEntry.category === 'kejadian_umum' && newEntry.studentName))) {
      const walasName = classes.find((c) => c.classId === newEntry.classId)?.homeroomTeacherName;
      addNotification({
        title:
          newEntry.category === 'izin_siswa'
            ? resolvedSyncStatus
              ? `Piket → Absensi ${resolvedSyncStatus.toUpperCase()}: ${newEntry.studentName || 'Siswa'} (${newEntry.classId})`
              : `Laporan Piket (${newEntry.leaveType || 'Izin Keluar/Pulang'}): ${newEntry.studentName || 'Siswa'} (${newEntry.classId})`
            : `Laporan Kejadian Piket: ${newEntry.studentName || 'Siswa'} (${newEntry.classId})`,
        message: `${newEntry.day}, ${newEntry.date} pukul ${newEntry.incidentTime} (Piket ${
          newEntry.picketPeriod.toLowerCase().startsWith('istirahat')
            ? newEntry.picketPeriod
            : `Jam Ke-${newEntry.picketPeriod}`
        }) · Guru Piket: ${newEntry.teacherName}. Alasan/Keterangan: ${newEntry.leaveReason || newEntry.description}.${
          resolvedSyncStatus
            ? ` Status kehadiran otomatis diubah menjadi ${resolvedSyncStatus.toUpperCase()} di Absensi Wali Kelas & seluruh Guru Mapel.`
            : ''
        }${walasName ? ` Diteruskan ke Wali Kelas ${walasName}.` : ''}`,
        type: newEntry.category === 'izin_siswa' ? 'warning' : 'info',
        targetRoles: ['wali_kelas', 'kepala_sekolah', 'admin_operator'],
        targetClassId: newEntry.classId,
        actionLink: resolvedSyncStatus ? 'wali_attendance' : 'piket',
      });
    }

    return newEntry;
  };

  const updatePicketJournal = (id: string, updates: Partial<PicketJournalEntry>) => {
    setPicketJournals((prev) =>
      prev.map((entry) => (entry.id === id ? { ...entry, ...updates } : entry))
    );
    logAction('Perbarui Jurnal Piket', 'Piket', `Memperbarui catatan jurnal piket ID ${id}.`);
  };

  const deletePicketJournal = (id: string) => {
    const target = picketJournals.find((j) => j.id === id);
    setPicketJournals((prev) => {
      const next = prev.filter((entry) => entry.id !== id);
      SchoolStorage.savePicketJournals(next);
      scheduleCollectionSync('picket_journals', next, syncActor, true);
      return next;
    });
    logAction(
      'Hapus Jurnal Piket',
      'Piket',
      `Menghapus jurnal piket ${target?.teacherName || id} (${target?.date || '-'}).`
    );
  };

  // Gate Picket Schedules (Jadwal Piket Gerbang Sekolah — 2 guru/hari, 1x per bulan)
  const addGatePicketSchedule = (item: Omit<GatePicketScheduleItem, 'id'>) => {
    const newItem: GatePicketScheduleItem = {
      ...item,
      id: `GATE_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      monthKey: item.monthKey || item.date.slice(0, 7),
      academicYear: item.academicYear || settings.activeAcademicYear,
      semester: item.semester || settings.activeSemester,
    };
    setGatePicketSchedules((prev) =>
      [...prev, newItem].sort((a, b) => a.date.localeCompare(b.date))
    );
    logAction(
      'Tambah Jadwal Piket Gerbang',
      'Piket',
      `Menambahkan piket gerbang ${newItem.date} (${newItem.teacher1Name} & ${newItem.teacher2Name}).`
    );
  };

  const updateGatePicketSchedule = (id: string, updates: Partial<GatePicketScheduleItem>) => {
    setGatePicketSchedules((prev) =>
      prev
        .map((item) =>
          item.id === id
            ? {
                ...item,
                ...updates,
                monthKey: updates.date ? updates.date.slice(0, 7) : updates.monthKey || item.monthKey,
              }
            : item
        )
        .sort((a, b) => a.date.localeCompare(b.date))
    );
    logAction('Ubah Jadwal Piket Gerbang', 'Piket', `Memperbarui jadwal piket gerbang ID ${id}.`);
  };

  const deleteGatePicketSchedule = (id: string) => {
    const target = gatePicketSchedules.find((g) => g.id === id);
    setGatePicketSchedules((prev) => prev.filter((item) => item.id !== id));
    logAction(
      'Hapus Jadwal Piket Gerbang',
      'Piket',
      `Menghapus jadwal piket gerbang ${target?.date || id} (${target?.teacher1Name || '-'} & ${target?.teacher2Name || '-'}).`
    );
  };

  const deleteGatePicketSchedulesByMonth = (monthKey: string): number => {
    const removed = gatePicketSchedules.filter((g) => (g.monthKey || g.date.slice(0, 7)) === monthKey).length;
    setGatePicketSchedules((prev) =>
      prev.filter((g) => (g.monthKey || g.date.slice(0, 7)) !== monthKey)
    );
    logAction(
      'Kosongkan Piket Gerbang Bulanan',
      'Piket',
      `Menghapus ${removed} jadwal piket gerbang pada bulan ${monthKey}.`
    );
    return removed;
  };

  const deleteAllGatePicketSchedules = () => {
    const count = gatePicketSchedules.length;
    setGatePicketSchedules([]);
    scheduleCollectionSync('gate_picket_schedules', [], syncActor, { immediate: true, replaceAll: true });
    logAction(
      'Kosongkan Master Piket Gerbang',
      'Piket',
      `Menghapus seluruh ${count} entri master piket gerbang sekolah.`
    );
  };

  const importGatePicketSchedulesBatch = (
    items: Omit<GatePicketScheduleItem, 'id'>[],
    mode: 'replace' | 'append' | 'replace_months' = 'replace_months'
  ) => {
    const prepared: GatePicketScheduleItem[] = items.map((item, idx) => ({
      ...item,
      id: `${generateUniqueRecordId('GATE_IMP')}_${idx}`,
      monthKey: item.monthKey || item.date.slice(0, 7),
      academicYear: item.academicYear || settings.activeAcademicYear,
      semester: item.semester || settings.activeSemester,
    }));

    if (mode === 'replace') {
      const sorted = prepared.sort((a, b) => a.date.localeCompare(b.date));
      setGatePicketSchedules(sorted);
      scheduleCollectionSync('gate_picket_schedules', sorted, syncActor, { immediate: true, replaceAll: true });
    } else if (mode === 'replace_months') {
      const targetMonths = new Set(prepared.map((p) => p.monthKey));
      setGatePicketSchedules((prev) =>
        [...prev.filter((p) => !targetMonths.has(p.monthKey || p.date.slice(0, 7))), ...prepared].sort((a, b) =>
          a.date.localeCompare(b.date)
        )
      );
    } else {
      setGatePicketSchedules((prev) => {
        const existingDates = new Set(prev.map((p) => p.date));
        const fresh = prepared.filter((p) => !existingDates.has(p.date));
        return [...prev, ...fresh].sort((a, b) => a.date.localeCompare(b.date));
      });
    }

    logAction(
      'Import / Generate Master Piket Gerbang',
      'Import',
      `Menyimpan ${prepared.length} jadwal piket gerbang sekolah (mode: ${mode}).`
    );
    return { added: prepared.length };
  };

  const [isDataProtected, setIsDataProtected] = useState<boolean>(true);

  const exportDataBackup = () => {
    try {
      const backupData: FullBackupPayload = {
        version: '2.0.0',
        exportedAt: new Date().toISOString(),
        appName: settings.appName || 'SI MANTAP LMS',
        settings,
        teachers,
        students,
        classes,
        subjects,
        schedules,
        attendanceSessions,
        grades,
        violations,
        violationRules,
        dailyScores,
        counselingRecords,
        bkAssignments,
        attitudes,
        notifications,
        picketSchedules,
        picketJournals,
        gatePicketSchedules,
        activityLogs,
        users: allUsers,
      };

      const dateStr = new Date().toISOString().slice(0, 10);
      const safeSchoolName = (settings.schoolName || 'SMP').replace(/[^a-zA-Z0-9]/g, '_');
      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `SI_MANTAP_BACKUP_${dateStr}_${safeSchoolName}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      logAction(
        'Pencadangan Data',
        'Pengaturan',
        `Unduh berkas cadangan data sistem lengkap (${schedules.length} jadwal, ${teachers.length} guru, ${students.length} siswa, ${classes.length} rombel).`
      );
    } catch (err: any) {
      console.error('Export error:', err);
    }
  };

  const restoreDataBackup = (jsonContent: string): { success: boolean; message: string; counts?: Record<string, number> } => {
    try {
      const parsed = JSON.parse(jsonContent);
      const res = SchoolStorage.restoreFullBackup(parsed);
      if (!res.success) {
        return res;
      }

      // Update in-memory states immediately and force authoritative full-replace sync to cloud
      const syncFull = { immediate: true, replaceAll: true } as const;
      if (parsed.settings) {
        setSettings(parsed.settings);
        scheduleCollectionSync('settings', parsed.settings, syncActor, syncFull);
      }
      if (Array.isArray(parsed.teachers)) {
        setTeachers(parsed.teachers);
        scheduleCollectionSync('teachers', parsed.teachers, syncActor, syncFull);
      }
      if (Array.isArray(parsed.students)) {
        setStudents(parsed.students);
        scheduleCollectionSync('students', parsed.students, syncActor, syncFull);
      }
      if (Array.isArray(parsed.classes)) {
        setClasses(parsed.classes);
        scheduleCollectionSync('classes', parsed.classes, syncActor, syncFull);
      }
      if (Array.isArray(parsed.subjects)) {
        setSubjects(parsed.subjects);
        scheduleCollectionSync('subjects', parsed.subjects, syncActor, syncFull);
      }
      if (Array.isArray(parsed.schedules)) {
        const cleanSch = parsed.schedules.map(sanitizeScheduleItem);
        setSchedules(cleanSch);
        scheduleCollectionSync('schedules', cleanSch, syncActor, syncFull);
      }
      if (Array.isArray(parsed.attendanceSessions)) {
        setAttendanceSessions(parsed.attendanceSessions);
        scheduleCollectionSync('attendance_sessions', parsed.attendanceSessions, syncActor, syncFull);
      }
      if (Array.isArray(parsed.grades)) {
        setGrades(parsed.grades);
        scheduleCollectionSync('grades', parsed.grades, syncActor, syncFull);
      }
      if (Array.isArray(parsed.violations)) {
        setViolations(parsed.violations);
        scheduleCollectionSync('violations', parsed.violations, syncActor, syncFull);
      }
      if (Array.isArray(parsed.violationRules)) {
        setViolationRules(parsed.violationRules);
        scheduleCollectionSync('violation_rules', parsed.violationRules, syncActor, syncFull);
      }
      if (Array.isArray(parsed.dailyScores)) {
        setDailyScores(parsed.dailyScores);
        scheduleCollectionSync('daily_scores', parsed.dailyScores, syncActor, syncFull);
      }
      if (Array.isArray(parsed.counselingRecords)) {
        setCounselingRecords(parsed.counselingRecords);
        scheduleCollectionSync('counseling', parsed.counselingRecords, syncActor, syncFull);
      }
      if (Array.isArray(parsed.bkAssignments)) {
        setBkAssignments(parsed.bkAssignments);
        scheduleCollectionSync('bk_assignments', parsed.bkAssignments, syncActor, syncFull);
      }
      if (Array.isArray(parsed.attitudes)) {
        setAttitudes(parsed.attitudes);
        scheduleCollectionSync('attitudes', parsed.attitudes, syncActor, syncFull);
      }
      if (Array.isArray(parsed.notifications)) {
        setNotifications(parsed.notifications);
        scheduleCollectionSync('notifications', parsed.notifications, syncActor, syncFull);
      }
      if (Array.isArray(parsed.picketSchedules)) {
        setPicketSchedules(parsed.picketSchedules);
        scheduleCollectionSync('picket_schedules', parsed.picketSchedules, syncActor, syncFull);
      }
      if (Array.isArray(parsed.picketJournals)) {
        setPicketJournals(parsed.picketJournals);
        scheduleCollectionSync('picket_journals', parsed.picketJournals, syncActor, syncFull);
      }
      if (Array.isArray(parsed.gatePicketSchedules)) {
        setGatePicketSchedules(parsed.gatePicketSchedules);
        scheduleCollectionSync('gate_picket_schedules', parsed.gatePicketSchedules, syncActor, syncFull);
      }
      if (Array.isArray(parsed.activityLogs)) {
        setActivityLogs(parsed.activityLogs);
        scheduleCollectionSync('activity_logs', parsed.activityLogs, syncActor, syncFull);
      }
      if (Array.isArray(parsed.users)) replaceAllUsers(parsed.users);

      logAction(
        'Pemulihan Data Cadangan',
        'Pengaturan',
        `Berhasil memulihkan ${res.counts?.schedules || 0} jadwal, ${res.counts?.teachers || 0} guru, ${res.counts?.students || 0} siswa dari berkas cadangan.`
      );
      return res;
    } catch (e: any) {
      return { success: false, message: `Format berkas JSON tidak valid: ${e.message}` };
    }
  };

  const deleteAttendanceSession = (id: string) => {
    setAttendanceSessions((prev) => {
      const next = prev.filter((item) => item.id !== id);
      SchoolStorage.saveAttendanceSessions(next);
      scheduleCollectionSync('attendance_sessions', next, syncActor, true);
      return next;
    });
    logAction('Hapus Jurnal KBM / Presensi', 'Absensi', `Menghapus 1 sesi jurnal pembelajaran & presensi (${id})`);
  };

  const deleteGrade = (id: string) => {
    setGrades((prev) => {
      const next = prev.filter((item) => item.id !== id);
      SchoolStorage.saveGrades(next);
      scheduleCollectionSync('grades', next, syncActor, true);
      return next;
    });
    logAction('Hapus Data Nilai Mapel', 'Nilai', `Menghapus 1 entri nilai mata pelajaran (${id})`);
  };

  const deleteDailyScore = (id: string) => {
    setDailyScores((prev) => {
      const next = prev.filter((item) => item.id !== id);
      SchoolStorage.saveDailyScores(next);
      scheduleCollectionSync('daily_scores', next, syncActor, true);
      return next;
    });
    logAction('Hapus Nilai Harian', 'Nilai', `Menghapus 1 entri nilai harian per tanggal (${id})`);
  };

  const deleteAttitude = (id: string) => {
    setAttitudes((prev) => {
      const next = prev.filter((item) => item.id !== id);
      SchoolStorage.saveAttitudes(next);
      scheduleCollectionSync('attitudes', next, syncActor, true);
      return next;
    });
    logAction('Hapus Penilaian Sikap', 'Master', `Menghapus 1 entri penilaian sikap siswa (${id})`);
  };

  const deleteCounselingRecord = (id: string) => {
    setCounselingRecords((prev) => {
      const next = prev.filter((item) => item.id !== id);
      SchoolStorage.saveCounselingRecords(next);
      scheduleCollectionSync('counseling', next, syncActor, true);
      return next;
    });
    logAction('Hapus Catatan Konseling BK', 'BK', `Menghapus 1 sesi konseling BK (${id})`);
  };

  const deleteNotification = (id: string) => {
    setNotifications((prev) => {
      const next = prev.filter((item) => item.id !== id);
      SchoolStorage.saveNotifications(next);
      scheduleCollectionSync('notifications', next, syncActor, true);
      return next;
    });
  };

  const resetOperationalData = (
    categories: OperationalDataCategory[],
    options?: { switchToSemester?: 'Ganjil' | 'Genap'; academicYear?: string }
  ): { clearedCounts: Record<OperationalDataCategory, number>; totalCleared: number } => {
    const selected = new Set<OperationalDataCategory>(categories);
    const clearedCounts: Record<OperationalDataCategory, number> = {
      attendance_sessions: 0,
      grades: 0,
      daily_scores: 0,
      picket_journals: 0,
      attitudes: 0,
      violations: 0,
      counseling: 0,
      notifications: 0,
      activity_logs: 0,
    };

    const fullResetOpts = { immediate: true, replaceAll: true } as const;

    if (selected.has('attendance_sessions')) {
      clearedCounts.attendance_sessions = attendanceSessions.length;
      SchoolStorage.saveAttendanceSessions([]);
      setAttendanceSessions([]);
      scheduleCollectionSync('attendance_sessions', [], syncActor, fullResetOpts);
    }
    if (selected.has('grades')) {
      clearedCounts.grades = grades.length;
      SchoolStorage.saveGrades([]);
      setGrades([]);
      scheduleCollectionSync('grades', [], syncActor, fullResetOpts);
    }
    if (selected.has('daily_scores')) {
      clearedCounts.daily_scores = dailyScores.length;
      SchoolStorage.saveDailyScores([]);
      setDailyScores([]);
      scheduleCollectionSync('daily_scores', [], syncActor, fullResetOpts);
    }
    if (selected.has('picket_journals')) {
      clearedCounts.picket_journals = picketJournals.length;
      SchoolStorage.savePicketJournals([]);
      setPicketJournals([]);
      scheduleCollectionSync('picket_journals', [], syncActor, fullResetOpts);
    }
    if (selected.has('attitudes')) {
      clearedCounts.attitudes = attitudes.length;
      SchoolStorage.saveAttitudes([]);
      setAttitudes([]);
      scheduleCollectionSync('attitudes', [], syncActor, fullResetOpts);
    }
    if (selected.has('violations')) {
      clearedCounts.violations = violations.length;
      SchoolStorage.saveViolations([]);
      setViolations([]);
      scheduleCollectionSync('violations', [], syncActor, fullResetOpts);
    }
    if (selected.has('counseling')) {
      clearedCounts.counseling = counselingRecords.length;
      SchoolStorage.saveCounselingRecords([]);
      setCounselingRecords([]);
      scheduleCollectionSync('counseling', [], syncActor, fullResetOpts);
    }
    if (selected.has('notifications')) {
      clearedCounts.notifications = notifications.length;
      SchoolStorage.saveNotifications([]);
      setNotifications([]);
      scheduleCollectionSync('notifications', [], syncActor, fullResetOpts);
    }
    if (selected.has('activity_logs')) {
      clearedCounts.activity_logs = activityLogs.length;
      SchoolStorage.saveActivityLogs([]);
      setActivityLogs([]);
      scheduleCollectionSync('activity_logs', [], syncActor, fullResetOpts);
    }

    if (options?.switchToSemester || options?.academicYear) {
      setSettings((prev) => {
        const nextSettings: SchoolSettings = {
          ...prev,
          activeSemester: options.switchToSemester || prev.activeSemester,
          activeAcademicYear: options.academicYear || prev.activeAcademicYear,
        };
        SchoolStorage.saveSettings(nextSettings);
        scheduleCollectionSync('settings', nextSettings, syncActor, { immediate: true });
        return nextSettings;
      });
    }

    const totalCleared = Object.values(clearedCounts).reduce((sum, count) => sum + count, 0);

    // Only log action if activity_logs itself was NOT requested to be zeroed
    if (!selected.has('activity_logs') && selected.size > 0) {
      const labelList = Array.from(selected).join(', ');
      logAction(
        'Reset Data Serahan Transaksi',
        'Pengaturan',
        `Mengosongkan ${totalCleared} data kiriman (${labelList}). Data Master tetap aman terlindungi.`
      );
    }

    return { clearedCounts, totalCleared };
  };

  const clearAllExceptAdmin = () => {
    const fullResetOpts = { immediate: true, replaceAll: true } as const;
    SchoolStorage.clearAllDataExceptAdmin();
    setStudents([]);
    setTeachers([]);
    setClasses([]);
    setSubjects([]);
    setSchedules([]);
    setAttendanceSessions([]);
    setGrades([]);
    setViolations([]);
    setViolationRules([]);
    setDailyScores([]);
    setCounselingRecords([]);
    setBkAssignments([]);
    setAttitudes([]);
    setNotifications([]);
    setPicketSchedules([]);
    setPicketJournals([]);
    setGatePicketSchedules([]);
    replaceAllUsers([]);
    setActivityLogs([]);
    (
      [
        'students',
        'teachers',
        'classes',
        'subjects',
        'schedules',
        'attendance_sessions',
        'grades',
        'violations',
        'violation_rules',
        'daily_scores',
        'counseling',
        'bk_assignments',
        'attitudes',
        'notifications',
        'picket_schedules',
        'picket_journals',
        'gate_picket_schedules',
        'activity_logs',
      ] as SchoolCollectionKey[]
    ).forEach((k) => {
      scheduleCollectionSync(k, [], syncActor, fullResetOpts);
    });
  };

  return (
    <SchoolContext.Provider
      value={{
        clearAllExceptAdmin,
        resetOperationalData,
        settings,
        updateSettings,
        exportDataBackup,
        restoreDataBackup,
        isDataProtected,
        setIsDataProtected,
        students,
        addStudent,
        updateStudent,
        deleteStudent,
        deleteStudentsBatch,
        deleteStudentsByGrade,
        deleteAllStudents,
        resetDefaultStudents,
        updateStudentsReligionBatch,
        importStudentsBatch,
        teachers,
        addTeacher,
        updateTeacher,
        deleteTeacher,
        deleteTeachersBatch,
        deleteAllTeachers,
        resetDefaultTeachers,
        importTeachersBatch,
        importWaliKelasBatch,
        classes: classes.map((c) => ({
          ...c,
          studentCount: students.filter((s) => s.classId === c.classId).length,
        })),
        addClass,
        updateClass,
        deleteClass,
        resetDefaultClasses,
        importClassesBatch,
        subjects,
        addSubject,
        updateSubject,
        deleteSubject,
        deleteSubjectsBatch,
        deleteAllSubjects,
        resetDefaultSubjects,
        importSubjectsBatch,
        schedules,
        addSchedule,
        addSchedulesBatch,
        updateSchedule,
        deleteSchedule,
        deleteSchedulesBatch,
        deleteSchedulesByClass,
        deleteAllSchedules,
        resetDefaultSchedules,
        checkScheduleConflict,
        importSchedulesBatch,
        attendanceSessions,
        saveAttendanceSession,
        saveWalasDailyAttendance,
        deleteAttendanceSession,
        getAttendanceForSchedule,
        grades,
        saveStudentGrade,
        saveBatchGrades,
        deleteGrade,
        dailyScores,
        saveDailyScoreBatch,
        deleteDailyScore,
        violations,
        addViolation,
        updateViolation,
        deleteViolation,
        getStudentPoints,
        getStudentViolationCategory,
        violationRules,
        addViolationRule,
        updateViolationRule,
        deleteViolationRule,
        resetDefaultViolationRules,
        importViolationRulesBatch,
        counselingRecords,
        addCounselingRecord,
        updateCounselingRecord,
        deleteCounselingRecord,
        priorityBkStudents,
        bkAssignments,
        assignClassesToBK,
        assignStudentToBK,
        importBKAssignmentsBatch,
        getBKForClass,
        getBKForStudent,
        getBKAssignedClasses,
        getBKAssignedStudents,
        attitudes,
        saveAttitude,
        deleteAttitude,
        notifications,
        visibleNotifications,
        addNotification,
        markNotificationRead,
        deleteNotification,
        unreadNotificationCount,
        latestIncomingAlert,
        dismissIncomingAlert,
        picketSchedules,
        addPicketSchedule,
        updatePicketSchedule,
        deletePicketSchedule,
        deleteAllPicketSchedules,
        importPicketSchedulesBatch,
        picketJournals,
        addPicketJournal,
        updatePicketJournal,
        deletePicketJournal,
        gatePicketSchedules,
        addGatePicketSchedule,
        updateGatePicketSchedule,
        deleteGatePicketSchedule,
        deleteGatePicketSchedulesByMonth,
        deleteAllGatePicketSchedules,
        importGatePicketSchedulesBatch,
        activityLogs,
        logAction,
      }}
    >
      {children}
    </SchoolContext.Provider>
  );
};

export const useSchool = () => {
  const context = useContext(SchoolContext);
  if (!context) throw new Error('useSchool must be used within a SchoolProvider');
  return context;
};
