// Shared Cloudflare Pages Functions types & security utilities (server-side only)

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<{ success: boolean; meta: { changes: number } }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
}

export interface CfPagesEnv {
  DB?: D1Database;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  ADMIN_NAME?: string;
  AUTH_SECRET?: string;
}

export interface CfPagesContext {
  request: Request;
  env: CfPagesEnv;
}

export interface AuthTokenPayload {
  sub: string;
  username: string;
  email?: string;
  name: string;
  role: string;
  exp: number;
}

export const SYSTEM_ADMIN_KEY = '__system_admin_auth__';
export const SYSTEM_SECRET_KEY = '__system_auth_secret__';

export const ALLOWED_COLLECTION_KEYS = new Set<string>([
  'settings',
  'users',
  'teachers',
  'students',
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
  'activity_logs',
  'picket_schedules',
  'picket_journals',
  'gate_picket_schedules',
]);

export const ADMIN_ONLY_WRITE_KEYS = new Set<string>([
  'settings',
  'users',
  'teachers',
  'students',
  'classes',
  'subjects',
  'schedules',
  'violation_rules',
  'bk_assignments',
  'picket_schedules',
  'gate_picket_schedules',
]);

export const SESSION_COOKIE_NAME = 'simantap_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 hari

export function buildSessionCookieHeader(
  token: string,
  request: Request,
  maxAgeSeconds = SESSION_TTL_SECONDS
): string {
  const isHttps = request.url.startsWith('https://');
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookieHeader(request: Request): string {
  const isHttps = request.url.startsWith('https://');
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

function getCookieValue(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get('Cookie');
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      const rawVal = pair.slice(idx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

export function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(extraHeaders || {}),
    },
  });
}

let tableEnsured = false;

export async function ensureStoreTable(db: D1Database): Promise<void> {
  if (tableEnsured) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS school_app_store (
        collection_key TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        updated_by TEXT,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS school_app_items (
        collection_key TEXT NOT NULL,
        item_key TEXT NOT NULL,
        payload TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (collection_key, item_key)
      )`
    ),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_school_app_items_col_sort
       ON school_app_items (collection_key, sort_order)`
    ),
  ]);
  tableEnsured = true;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim();
  const out = new Uint8Array(new ArrayBuffer(Math.floor(clean.length / 2)));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function toBase64Url(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ba.length, bb.length);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

export async function hashPasswordPBKDF2(password: string, saltHex?: string): Promise<string> {
  const saltBytes = saltHex
    ? hexToBytes(saltHex)
    : crypto.getRandomValues(new Uint8Array(16));
  const iterations = 100000;
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2$${iterations}$${bytesToHex(saltBytes)}$${bytesToHex(new Uint8Array(derivedBits))}`;
}

export async function verifyPasswordPBKDF2(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || iterations < 10000 || !saltHex || !expectedHex) {
    return false;
  }
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return timingSafeEqualStrings(bytesToHex(new Uint8Array(derivedBits)), expectedHex);
}

const LEGACY_PASSWORD_SALT = 'simantap_lms_v1::';

export async function verifyLegacyStaffSha256(password: string, expectedHash: string): Promise<boolean> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${LEGACY_PASSWORD_SALT}${password}`)
  );
  const actualHex = bytesToHex(new Uint8Array(digest));
  return timingSafeEqualStrings(actualHex, expectedHash.trim().toLowerCase());
}

let cachedFallbackSecret: string | null = null;

export async function getSigningSecret(env: CfPagesEnv): Promise<string> {
  const envSecret = (env.AUTH_SECRET || '').trim();
  if (envSecret.length >= 16) return envSecret;

  if (cachedFallbackSecret) return cachedFallbackSecret;

  if (env.DB) {
    await ensureStoreTable(env.DB);
    const existing = await env.DB.prepare(
      'SELECT payload FROM school_app_store WHERE collection_key = ?'
    )
      .bind(SYSTEM_SECRET_KEY)
      .first<{ payload: string }>();

    if (existing?.payload && existing.payload.length >= 32) {
      cachedFallbackSecret = existing.payload;
      return cachedFallbackSecret;
    }

    const generated = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
    await env.DB.prepare(
      'INSERT OR IGNORE INTO school_app_store (collection_key, payload, updated_by) VALUES (?, ?, ?)'
    )
      .bind(SYSTEM_SECRET_KEY, generated, 'system')
      .run();

    const persisted = await env.DB.prepare(
      'SELECT payload FROM school_app_store WHERE collection_key = ?'
    )
      .bind(SYSTEM_SECRET_KEY)
      .first<{ payload: string }>();

    cachedFallbackSecret = persisted?.payload || generated;
    return cachedFallbackSecret;
  }

  cachedFallbackSecret = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  return cachedFallbackSecret;
}

export async function signSessionToken(
  payload: Omit<AuthTokenPayload, 'exp'>,
  secret: string,
  ttlSeconds = SESSION_TTL_SECONDS
): Promise<string> {
  const headerB64 = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body: AuthTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const bodyB64 = toBase64Url(JSON.stringify(body));
  const signingInput = `${headerB64}.${bodyB64}`;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingInput));
  return `${signingInput}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifySessionToken(
  token: string,
  secret: string
): Promise<AuthTokenPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, bodyB64, sigB64] = parts;
  const signingInput = `${headerB64}.${bodyB64}`;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const expectedSig = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(signingInput)
  );
  const expectedB64 = toBase64Url(new Uint8Array(expectedSig));
  if (!timingSafeEqualStrings(sigB64, expectedB64)) return null;

  try {
    const jsonText = new TextDecoder().decode(fromBase64Url(bodyB64));
    const parsed = JSON.parse(jsonText) as AuthTokenPayload;
    if (!parsed || typeof parsed.exp !== 'number') return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function requireAuth(
  request: Request,
  env: CfPagesEnv
): Promise<AuthTokenPayload | null> {
  const authHeader = request.headers.get('Authorization') || '';
  let token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    token = (getCookieValue(request, SESSION_COOKIE_NAME) || '').trim();
  }
  if (!token) return null;
  const secret = await getSigningSecret(env);
  return verifySessionToken(token, secret);
}
