import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import http from 'http';
import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import {
  DbUserRow,
  ensureMysqlSchema,
  formatSqlNowWib,
  getDbConfig,
  getMysqlPool,
  hashPasswordScrypt,
  isMysqlConfigured,
  normalizeSqlDate,
  rebuildBranchLedger,
  safeJsonParse,
  timingSafeEqualText,
  verifyPasswordScrypt
} from './server/mysql';
import {
  isMonitoringUser,
  isSuperadminUser,
  resolveAccountPermissions
} from './src/utils/permissions';
import type { AccountActionPermissions, AccountPermissions } from './src/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from project root regardless of process.cwd() (helpful for PM2/systemd on Debian)
dotenv.config({ path: path.resolve(__dirname, '.env') });

const SESSION_SECRET = (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_SEC = 60 * 60 * 12; // 12 hours

const KIRIMI_BASE_URL = 'https://api.kirimi.id';
const KIRIMI_TIMEOUT_MS = 120_000; // Per Kirimi docs: minimum 120s HTTP timeout for send-message
const KIRIMI_META_TIMEOUT_MS = 15_000; // Faster timeout for device-status / list-devices checks

interface KirimiApiEnvelope<T = any> {
  success?: boolean;
  data?: T;
  message?: string;
  code?: string;
}

interface NormalizedReceiverResult {
  valid: boolean;
  receiver: string;
  targetKind: 'personal' | 'group' | 'lid';
  error?: string;
}

// In-memory store for per-account WA settings & delivery logs (keyed by username::cabang)
const accountSettingsStore = new Map<string, any>();
const deliveryLogsStore = new Map<string, any[]>();

function getKirimiCredentials() {
  const userCode = (process.env.KIRIMI_USER_CODE || '').trim();
  const secret = (process.env.KIRIMI_SECRET || '').trim();
  const defaultDeviceId = (process.env.KIRIMI_DEVICE_ID || '').trim();
  return { userCode, secret, defaultDeviceId };
}

function normalizeKirimiReceiver(raw: string): NormalizedReceiverResult {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { valid: false, receiver: '', targetKind: 'personal', error: 'Nomor atau ID grup tujuan kosong.' };
  }

  if (trimmed.endsWith('@g.us')) {
    if (!/^[a-zA-Z0-9._-]+@g\.us$/.test(trimmed)) {
      return { valid: false, receiver: '', targetKind: 'group', error: `Format ID grup tidak valid: ${trimmed}` };
    }
    return { valid: true, receiver: trimmed, targetKind: 'group' };
  }

  if (trimmed.endsWith('@lid')) {
    if (!/^[0-9]+@lid$/.test(trimmed)) {
      return { valid: false, receiver: '', targetKind: 'lid', error: `Format LID tidak valid: ${trimmed}` };
    }
    return { valid: true, receiver: trimmed, targetKind: 'lid' };
  }

  // Strip spaces, dashes, plus sign, parentheses for standard phone numbers
  let digits = trimmed.replace(/[\s\-()+]/g, '');
  if (!/^\d+$/.test(digits)) {
    return {
      valid: false,
      receiver: '',
      targetKind: 'personal',
      error: `Nomor tujuan "${trimmed}" harus berupa angka (contoh: 6281234567890) atau ID grup (@g.us).`
    };
  }

  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  }

  if (digits.length < 8 || digits.length > 16) {
    return {
      valid: false,
      receiver: '',
      targetKind: 'personal',
      error: `Panjang nomor "${digits}" tidak valid (harus 8-16 digit dengan kode negara, mis. 6281234567890).`
    };
  }

  return { valid: true, receiver: digits, targetKind: 'personal' };
}

function formatRupiahServer(amount: number): string {
  const val = Number(amount) || 0;
  const hasDecimal = val % 1 !== 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: hasDecimal ? 2 : 0,
    maximumFractionDigits: 2
  }).format(val);
}

function formatWibTimestamp(): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(new Date()) + ' WIB';
  } catch {
    return new Date().toISOString();
  }
}

function sanitizeClientMsgId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._:-]/g, '_').slice(0, 128);
}

const DEFAULT_SERVER_WA_TEMPLATES = {
  createMutation: [
    '{{judul}}',
    'HYPERBOOST FINANCE · Cabang *{{cabang}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '📌 *Status:* {{status}}',
    '📅 *Tgl Transaksi:* {{tanggal}}',
    '🕒 *Waktu Kirim:* {{waktu}}',
    '🏷️ *Kategori:* {{kategori}}',
    '📝 *Keterangan:* {{keterangan}}',
    '💵 *Nominal:* *{{nominal}}*',
    '{{baris_saldo}}',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '👤 *Operator:* {{operator}}',
    '🆔 *Ref:* {{ref}}',
    '_Notifikasi bukti mutasi kas otomatis via Kirimi WhatsApp API._'
  ].join('\n'),
  deleteMutation: [
    '{{judul}}',
    'HYPERBOOST FINANCE · Cabang *{{cabang}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '📌 *Status:* {{status}}',
    '📅 *Tgl Hapus:* {{tanggal}}',
    '🕒 *Waktu Kirim:* {{waktu}}',
    '🏷️ *Kategori:* {{kategori}}',
    '📝 *Keterangan:* {{keterangan}}',
    '💵 *Nominal Dihapus:* *{{nominal}}*',
    '{{rincian_hapus}}',
    '{{baris_saldo}}',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '👤 *Operator:* {{operator}}',
    '🆔 *Ref:* {{ref}}',
    '_Audit penghapusan mutasi kas otomatis via Kirimi WhatsApp API._'
  ].join('\n'),
  debtMutation: [
    '{{judul}}',
    'HYPERBOOST FINANCE · Cabang *{{cabang}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '📌 *Status:* {{status}}',
    '📅 *Tgl Transaksi:* {{tanggal}}',
    '🕒 *Waktu Kirim:* {{waktu}}',
    '🏷️ *Kategori:* {{kategori}}',
    '📝 *Keterangan:* {{keterangan}}',
    '💵 *Nominal:* *{{nominal}}*',
    '{{baris_saldo}}',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '👤 *Operator:* {{operator}}',
    '🆔 *Ref:* {{ref}}',
    '_Notifikasi mutasi buku hutang otomatis via Kirimi WhatsApp API._'
  ].join('\n'),
  payslip: [
    '📄 *SLIP GAJI KARYAWAN*',
    'HYPERBOOST FINANCE · Cabang *{{cabang}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '👤 *Nama:* {{nama_karyawan}}',
    '💼 *Jabatan:* {{jabatan}}',
    '🗓️ *Periode:* {{periode}}',
    '📅 *Tgl Bayar:* {{tanggal_bayar}}',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '➕ *Total Penghasilan (A):* {{total_penghasilan}}',
    '➖ *Total Potongan (B):* {{total_potongan}}',
    '💵 *Penerimaan Bersih:* *{{penerimaan_bersih}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '📎 Terlampir berkas resmi PDF: *{{nama_file}}*',
    '🆔 *Ref:* {{ref}}',
    '_Slip gaji digital dikirim otomatis via Kirimi WhatsApp API._'
  ].join('\n'),
  plnToken: [
    '⚡ *STRUK TOKEN LISTRIK PLN*',
    'HYPERBOOST FINANCE · Cabang *{{cabang}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '📌 *Status:* {{status}}',
    '📅 *Tanggal:* {{tanggal}}',
    '🕒 *Waktu Kirim:* {{waktu}}',
    '🔌 *ID Pelanggan PLN:* *{{id_pelanggan}}*',
    '💵 *Nominal Token:* *{{nominal}}*',
    '🔑 *Token / Stroom:*',
    '*{{token}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '📝 *Note:* {{catatan}}',
    '🆔 *Ref:* {{ref}}',
    '_Terima kasih telah bertransaksi bersama HYPERBOOST._'
  ].join('\n')
};

function renderWaTemplateServer(template: string, variables: Record<string, string>): string {
  const rendered = String(template || '').replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_match, rawKey) => {
    const key = String(rawKey || '').toLowerCase();
    return Object.prototype.hasOwnProperty.call(variables, key) ? variables[key] : '';
  });
  return rendered.replace(/\n{3,}/g, '\n\n').trim();
}

async function resolveAccountWaTemplates(accountKey: string, overrideTemplates?: any) {
  let storedSettings = accountSettingsStore.get(accountKey) || null;
  if (!storedSettings && isMysqlConfigured()) {
    try {
      await ensureMysqlSchema();
      const [rows] = await getMysqlPool().execute<RowDataPacket[]>(
        `SELECT wa_config_json FROM \`user_accounts\` WHERE \`account_key\` = ? LIMIT 1`,
        [accountKey]
      );
      if (rows[0]?.wa_config_json) {
        storedSettings = safeJsonParse(rows[0].wa_config_json);
        if (storedSettings) {
          accountSettingsStore.set(accountKey, storedSettings);
        }
      }
    } catch {
      // Fallback to default templates
    }
  }
  const storedTpl = storedSettings?.templates && typeof storedSettings.templates === 'object' ? storedSettings.templates : {};
  const bodyTpl = overrideTemplates && typeof overrideTemplates === 'object' ? overrideTemplates : {};
  return {
    createMutation: String(bodyTpl.createMutation || storedTpl.createMutation || DEFAULT_SERVER_WA_TEMPLATES.createMutation),
    deleteMutation: String(bodyTpl.deleteMutation || storedTpl.deleteMutation || DEFAULT_SERVER_WA_TEMPLATES.deleteMutation),
    debtMutation: String(bodyTpl.debtMutation || storedTpl.debtMutation || DEFAULT_SERVER_WA_TEMPLATES.debtMutation),
    payslip: String(bodyTpl.payslip || storedTpl.payslip || DEFAULT_SERVER_WA_TEMPLATES.payslip),
    plnToken: String(bodyTpl.plnToken || storedTpl.plnToken || DEFAULT_SERVER_WA_TEMPLATES.plnToken)
  };
}

function buildMutationReceiptMessage(params: {
  eventType: string;
  account: { username: string; role: string; cabang: string };
  mutation: {
    id?: string;
    tanggal: string;
    ket: string;
    jenis: string;
    nominal: number;
    saldoSetelah?: number;
    count?: number;
    itemsSummary?: string[];
  };
  includeRunningBalance: boolean;
  refId: string;
  templates?: Partial<typeof DEFAULT_SERVER_WA_TEMPLATES>;
}): string {
  const { eventType, account, mutation, includeRunningBalance, refId, templates } = params;
  const waktuKirim = formatWibTimestamp();

  let headerTitle = '🔔 *BUKTI MUTASI KAS REALTIME*';
  let statusBadge = 'TERCATAT';
  if (eventType === 'create') {
    headerTitle = mutation.jenis === 'Masuk'
      ? '🟢 *BUKTI MUTASI KAS MASUK*'
      : mutation.jenis === 'Gaji Karyawan'
      ? '👤 *BUKTI MUTASI GAJI KARYAWAN*'
      : mutation.jenis === 'Kirim Token Listrik PLN'
      ? '⚡ *BUKTI MUTASI TOKEN LISTRIK PLN*'
      : '🔴 *BUKTI MUTASI KAS KELUAR*';
    statusBadge = 'UPDATE MUTASI BARU';
  } else if (eventType === 'delete') {
    headerTitle = '🗑️ *PEMBERITAHUAN HAPUS MUTASI KAS*';
    statusBadge = `DIHAPUS (${mutation.count || 1} DATA)`;
  } else if (eventType === 'debt_inflow') {
    headerTitle = '🟢 *BUKTI MUTASI KAS MASUK (PINJAMAN)*';
    statusBadge = 'DANA PINJAMAN MASUK KAS';
  } else if (eventType === 'debt_payment') {
    headerTitle = '🔴 *BUKTI MUTASI KAS KELUAR (BAYAR HUTANG)*';
    statusBadge = 'PEMBAYARAN HUTANG';
  } else if (eventType === 'manual_resend') {
    headerTitle = '📄 *SALINAN BUKTI MUTASI KAS*';
    statusBadge = 'KIRIM ULANG BUKTI';
  } else if (eventType === 'test') {
    headerTitle = '✅ *UJI KONEKSI NOTIFIKASI MUTASI WA*';
    statusBadge = 'TES REALTIME KIRIMI';
  }

  let rincianHapus = '';
  if (eventType === 'delete' && Array.isArray(mutation.itemsSummary) && mutation.itemsSummary.length > 0) {
    const deleteLines = ['📋 *Rincian Dihapus:*'];
    mutation.itemsSummary.slice(0, 5).forEach((item) => {
      deleteLines.push(`   • ${item}`);
    });
    if (mutation.itemsSummary.length > 5) {
      deleteLines.push(`   • ...dan ${mutation.itemsSummary.length - 5} mutasi lainnya`);
    }
    rincianHapus = deleteLines.join('\n');
  }

  const saldoFormatted = typeof mutation.saldoSetelah === 'number' ? formatRupiahServer(mutation.saldoSetelah) : '-';
  const barisSaldo =
    includeRunningBalance && typeof mutation.saldoSetelah === 'number'
      ? `💰 *Saldo Cabang Terkini:* *${saldoFormatted}*`
      : '';

  const templateText =
    eventType === 'delete'
      ? templates?.deleteMutation || DEFAULT_SERVER_WA_TEMPLATES.deleteMutation
      : eventType === 'debt_inflow' || eventType === 'debt_payment'
      ? templates?.debtMutation || DEFAULT_SERVER_WA_TEMPLATES.debtMutation
      : templates?.createMutation || DEFAULT_SERVER_WA_TEMPLATES.createMutation;

  return renderWaTemplateServer(templateText, {
    judul: headerTitle,
    cabang: account.cabang,
    status: statusBadge,
    tanggal: mutation.tanggal,
    waktu: waktuKirim,
    kategori: mutation.jenis,
    keterangan: mutation.ket,
    nominal: formatRupiahServer(mutation.nominal),
    baris_saldo: barisSaldo,
    saldo: saldoFormatted,
    rincian_hapus: rincianHapus,
    operator: `${account.username} (${account.role})`,
    ref: refId
  });
}

async function postToKirimi<T = any>(
  endpointPath: string,
  payload: Record<string, any>,
  extraHeaders: Record<string, string> = {},
  timeoutMs: number = KIRIMI_TIMEOUT_MS
): Promise<{ httpStatus: number; body: KirimiApiEnvelope<T> }> {
  const response = await fetch(`${KIRIMI_BASE_URL}${endpointPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...extraHeaders
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs)
  });

  const rawText = await response.text();
  let parsed: KirimiApiEnvelope<T>;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = {
      success: false,
      message: rawText || `Respons tidak valid dari Kirimi (HTTP ${response.status})`
    };
  }

  return { httpStatus: response.status, body: parsed };
}

async function postMultipartToKirimi<T = any>(
  endpointPath: string,
  formData: FormData,
  extraHeaders: Record<string, string> = {},
  timeoutMs: number = KIRIMI_TIMEOUT_MS
): Promise<{ httpStatus: number; body: KirimiApiEnvelope<T> }> {
  const response = await fetch(`${KIRIMI_BASE_URL}${endpointPath}`, {
    method: 'POST',
    headers: {
      ...extraHeaders
    },
    body: formData,
    signal: AbortSignal.timeout(timeoutMs)
  });

  const rawText = await response.text();
  let parsed: KirimiApiEnvelope<T>;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = {
      success: false,
      message: rawText || `Respons tidak valid dari Kirimi (HTTP ${response.status})`
    };
  }

  return { httpStatus: response.status, body: parsed };
}

async function resolveQrDeviceId(
  preferredDeviceId: string,
  userCode: string,
  secret: string,
  defaultDeviceId: string
): Promise<string> {
  const explicit = (preferredDeviceId || defaultDeviceId || '').trim();
  if (explicit) return explicit;
  if (!userCode || !secret) return '';

  try {
    const { body } = await postToKirimi(
      '/v1/list-devices',
      { user_code: userCode, secret, page: 1, limit: 20 },
      {},
      KIRIMI_META_TIMEOUT_MS
    );
    const rawDevices = Array.isArray(body.data)
      ? body.data
      : Array.isArray(body.data?.devices)
      ? body.data.devices
      : Array.isArray(body.data?.items)
      ? body.data.items
      : [];
    const connected = rawDevices.find((d: any) => {
      const s = String(d?.status || d?.connection_status || '').toLowerCase();
      return s === 'connected' || s === 'open' || s === 'ready';
    });
    const chosen = connected || rawDevices[0];
    return chosen ? String(chosen.device_id || chosen.id || '').trim() : '';
  } catch {
    return '';
  }
}

function appendDeliveryLog(accountKey: string, entry: any) {
  const existing = deliveryLogsStore.get(accountKey) || [];
  const updated = [entry, ...existing].slice(0, 60);
  deliveryLogsStore.set(accountKey, updated);
}

interface AuthSessionPayload {
  userId: number;
  accountKey: string;
  username: string;
  role: string;
  cabang: string;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  auth?: AuthSessionPayload;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function signAuthToken(user: {
  id: number;
  accountKey: string;
  username: string;
  role: string;
  cabang: string;
}): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadObj: AuthSessionPayload = {
    userId: user.id,
    accountKey: user.accountKey,
    username: user.username,
    role: user.role,
    cabang: user.cabang,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC
  };
  const payload = base64UrlEncode(JSON.stringify(payloadObj));
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', SESSION_SECRET).update(`${header}.${payload}`).digest()
  );
  return `${header}.${payload}.${sig}`;
}

function verifyAuthToken(token: string): AuthSessionPayload | null {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  if (!header || !payload || !sig) return null;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', SESSION_SECRET).update(`${header}.${payload}`).digest()
  );
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(payload).toString('utf8')) as AuthSessionPayload;
    if (!parsed || typeof parsed.username !== 'string' || typeof parsed.cabang !== 'string') {
      return null;
    }
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = String(req.headers.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({
      success: false,
      code: 'AUTH_REQUIRED',
      message: 'Sesi login tidak ditemukan atau telah kedaluwarsa. Silakan masuk kembali.'
    });
  }
  const session = verifyAuthToken(match[1]);
  if (!session) {
    return res.status(401).json({
      success: false,
      code: 'AUTH_INVALID',
      message: 'Token sesi tidak valid atau sudah kedaluwarsa. Silakan masuk kembali.'
    });
  }
  req.auth = session;
  return next();
}

function extractClientIp(req: Request): string {
  const xff = String(req.headers['x-forwarded-for'] || '').trim();
  const realIp = String(req.headers['x-real-ip'] || '').trim();
  const cfIp = String(req.headers['cf-connecting-ip'] || '').trim();
  const raw = cfIp || realIp || (xff ? xff.split(',')[0].trim() : '') || req.ip || req.socket?.remoteAddress || '-';
  return raw.replace(/^::ffff:/i, '').slice(0, 120) || '-';
}

function parseDeviceName(userAgentRaw: string, deviceHintRaw?: string): string {
  const ua = String(userAgentRaw || '').trim();
  const hint = String(deviceHintRaw || '').trim();

  let os = 'Perangkat Lain';
  if (/android/i.test(ua)) {
    const modelMatch = ua.match(/Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/|;|\))/i);
    const model = modelMatch?.[1] && !/wv|mobile/i.test(modelMatch[1]) ? ` (${modelMatch[1].trim()})` : '';
    os = `Android${model}`;
  } else if (/iphone/i.test(ua)) {
    os = 'iPhone (iOS)';
  } else if (/ipad/i.test(ua)) {
    os = 'iPad (iPadOS)';
  } else if (/windows nt 10\.0/i.test(ua)) {
    os = 'Windows 10/11 Desktop';
  } else if (/windows/i.test(ua)) {
    os = 'Windows Desktop';
  } else if (/macintosh|mac os x/i.test(ua)) {
    os = 'macOS Desktop';
  } else if (/linux/i.test(ua)) {
    os = 'Linux Desktop';
  }

  let browser = 'Browser';
  if (/edg\//i.test(ua)) browser = 'Edge';
  else if (/opr\/|opera/i.test(ua)) browser = 'Opera';
  else if (/chrome|crios/i.test(ua)) browser = 'Chrome';
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
  else if (/safari/i.test(ua)) browser = 'Safari';
  else if (/curl|postman|insomnia/i.test(ua)) browser = 'API Client';

  const base = `${browser} · ${os}`;
  if (hint) {
    return `${base} [${hint.slice(0, 60)}]`.slice(0, 195);
  }
  return base.slice(0, 195);
}

async function recordLoginLog(params: {
  username: string;
  role: string;
  cabang: string;
  ipAddress: string;
  deviceName: string;
  userAgent: string;
  loginStatus: string;
}) {
  if (!isMysqlConfigured()) return;
  try {
    await ensureMysqlSchema();
    await getMysqlPool().execute(
      `INSERT INTO \`user_login_logs\`
       (\`username\`, \`role\`, \`cabang\`, \`ip_address\`, \`device_name\`, \`user_agent\`, \`login_status\`, \`created_at\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        params.username.slice(0, 100),
        params.role.slice(0, 60),
        params.cabang.slice(0, 100),
        params.ipAddress.slice(0, 120),
        params.deviceName.slice(0, 200),
        params.userAgent.slice(0, 500),
        params.loginStatus.slice(0, 40),
        formatSqlNowWib()
      ]
    );
  } catch {
    // non-fatal audit logging
  }
}

async function recordActivityLog(params: {
  username: string;
  role: string;
  cabang: string;
  actionType: string;
  targetModule: string;
  description: string;
  req?: Request;
}) {
  if (!isMysqlConfigured()) return;
  try {
    await ensureMysqlSchema();
    const ipAddress = params.req ? extractClientIp(params.req) : '-';
    const ua = params.req ? String(params.req.headers['user-agent'] || '') : '';
    const deviceName = params.req ? parseDeviceName(ua) : 'Server';
    await getMysqlPool().execute(
      `INSERT INTO \`app_activity_logs\`
       (\`username\`, \`role\`, \`cabang\`, \`action_type\`, \`target_module\`, \`description\`, \`ip_address\`, \`device_name\`, \`created_at\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        params.username.slice(0, 100),
        params.role.slice(0, 60),
        params.cabang.slice(0, 100),
        params.actionType.slice(0, 80),
        params.targetModule.slice(0, 80),
        params.description.slice(0, 1000),
        ipAddress,
        deviceName,
        formatSqlNowWib()
      ]
    );
  } catch {
    // non-fatal audit logging
  }
}

async function getLiveUserPermissionsAndStatus(userId: number, fallbackRole: string): Promise<{
  found: boolean;
  isActive: boolean;
  role: string;
  cabang: string;
  permissions: AccountPermissions;
}> {
  await ensureMysqlSchema();
  const [rows] = await getMysqlPool().execute<DbUserRow[]>(
    `SELECT id, role, cabang, permissions_json, is_active FROM \`user_accounts\` WHERE \`id\` = ? LIMIT 1`,
    [userId]
  );
  const row = rows[0];
  if (!row) {
    return {
      found: false,
      isActive: false,
      role: fallbackRole,
      cabang: 'Default',
      permissions: resolveAccountPermissions(fallbackRole, null)
    };
  }
  const role = String(row.role || fallbackRole || 'User');
  const parsedPerms = safeJsonParse<Partial<AccountPermissions>>(row.permissions_json);
  return {
    found: true,
    isActive: row.is_active === null || row.is_active === undefined ? true : Boolean(Number(row.is_active)),
    role,
    cabang: String(row.cabang || 'Default'),
    permissions: resolveAccountPermissions(role, parsedPerms)
  };
}

function requireSuperadmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.auth || !isSuperadminUser({ role: req.auth.role })) {
    return res.status(403).json({
      success: false,
      message: 'Akses ditolak. Fitur ini hanya tersedia untuk akun ber-role Superadmin.'
    });
  }
  return next();
}

async function ensureUserActionAllowed(
  req: AuthenticatedRequest,
  res: Response,
  actionKey: keyof AccountActionPermissions,
  deniedMessage: string
): Promise<boolean> {
  const auth = req.auth!;
  if (isSuperadminUser({ role: auth.role })) return true;
  const status = await getLiveUserPermissionsAndStatus(auth.userId, auth.role);
  if (!status.found || !status.isActive) {
    res.status(403).json({ success: false, message: 'Akun Anda tidak aktif atau tidak ditemukan.' });
    return false;
  }
  if (!status.permissions.actions[actionKey]) {
    res.status(403).json({ success: false, status: 'error', message: deniedMessage });
    return false;
  }
  return true;
}

function mapTransactionRow(row: RowDataPacket) {
  const validJenis =
    row.jenis === 'Masuk' ||
    row.jenis === 'Gaji Karyawan' ||
    row.jenis === 'Kirim Token Listrik PLN'
      ? row.jenis
      : 'Keluar';
  return {
    id: row.legacy_id ? String(row.legacy_id) : String(row.id),
    dbId: Number(row.id),
    tanggal: normalizeSqlDate(String(row.tanggal || '')),
    ket: String(row.keterangan || ''),
    jenis: validJenis as 'Masuk' | 'Keluar' | 'Gaji Karyawan' | 'Kirim Token Listrik PLN',
    nominal: Number(row.nominal) || 0,
    cabang: String(row.cabang || 'Default'),
    isEncrypted: Boolean(row.is_encrypted),
    payslipDetails: safeJsonParse(row.payslip_details_json) || undefined,
    plnDetails: safeJsonParse(row.pln_details_json) || undefined
  };
}

function mapEmployeeRow(row: RowDataPacket) {
  return {
    id: Number(row.id),
    nama: String(row.nama || ''),
    jabatan: String(row.jabatan || ''),
    noWa: row.no_wa ? String(row.no_wa) : '',
    status: row.status ? String(row.status) : 'Karyawan Tetap',
    gapok: Number(row.gapok) || 0,
    komisi: Number(row.komisi) || 0,
    cabang: String(row.cabang || 'Default'),
    isEncrypted: Boolean(row.is_encrypted)
  };
}

function mapDebtRow(row: RowDataPacket) {
  return {
    id: row.legacy_id ? String(row.legacy_id) : `debt_${row.id}`,
    dbId: Number(row.id),
    tanggal: normalizeSqlDate(String(row.tanggal || '')),
    pemberiPinjaman: String(row.pemberi_pinjaman || ''),
    keterangan: String(row.keterangan || ''),
    jumlah: Number(row.jumlah_pokok) || 0,
    terbayar: Number(row.terbayar) || 0,
    cabang: String(row.cabang || 'Default')
  };
}

function mapAssetRow(row: RowDataPacket) {
  const qtyTerpakai = Math.max(0, Number(row.qty_terpakai) || 0);
  const qtyBelumTerpakai = Math.max(0, Number(row.qty_belum_terpakai) || 0);
  const hargaSatuan = Math.max(0, Number(row.harga_satuan) || 0);
  const totalHarga = Number(row.total_harga) || (qtyTerpakai + qtyBelumTerpakai) * hargaSatuan;

  return {
    id: row.legacy_id ? String(row.legacy_id) : `ast_${row.id}`,
    dbId: Number(row.id),
    cabang: String(row.cabang || 'Default'),
    namaAsset: String(row.nama_asset || ''),
    kategori: String(row.kategori || 'Perangkat Jaringan'),
    macAddress: row.mac_address ? String(row.mac_address) : '',
    kondisi: (row.kondisi === 'Rusak' ? 'Rusak' : 'Normal') as 'Normal' | 'Rusak',
    qtyTerpakai,
    qtyBelumTerpakai,
    hargaSatuan,
    totalHarga,
    disposalStatus: (row.disposal_status === 'Dijual' || row.disposal_status === 'Dimusnahkan'
      ? row.disposal_status
      : 'Aktif') as 'Aktif' | 'Dijual' | 'Dimusnahkan',
    disposalNominal: Number(row.disposal_nominal) || 0,
    disposalDate: row.disposal_date ? normalizeSqlDate(String(row.disposal_date)) : null,
    disposalNote: row.disposal_note ? String(row.disposal_note) : '',
    catatan: row.catatan ? String(row.catatan) : '',
    createdBy: row.created_by ? String(row.created_by) : '',
    updatedAt: row.updated_at ? String(row.updated_at) : ''
  };
}

function mapAssetCustomerUsageRow(row: RowDataPacket) {
  const qty = Math.max(1, Number(row.qty) || 1);
  const hargaSatuan = Math.max(0, Number(row.harga_satuan) || 0);
  const totalNominal = Number(row.total_nominal) || qty * hargaSatuan;
  return {
    id: row.legacy_id ? String(row.legacy_id) : `acu_${row.id}`,
    dbId: Number(row.id),
    cabang: String(row.cabang || 'Default'),
    assetId: row.asset_legacy_id ? String(row.asset_legacy_id) : `ast_${row.asset_id}`,
    assetDbId: Number(row.asset_id),
    namaAsset: String(row.nama_asset || ''),
    namaPelanggan: String(row.nama_pelanggan || ''),
    macAddress: row.mac_address ? String(row.mac_address) : '',
    qty,
    hargaSatuan,
    totalNominal,
    tanggalPasang: normalizeSqlDate(String(row.tanggal_pasang || '')),
    kondisi: (row.kondisi === 'Rusak' ? 'Rusak' : 'Normal') as 'Normal' | 'Rusak',
    replacementStatus: (row.replacement_status === 'Diganti' ? 'Diganti' : 'Aktif') as 'Aktif' | 'Diganti',
    disposalStatus: (
      row.disposal_status === 'Menunggu' ||
      row.disposal_status === 'Dijual' ||
      row.disposal_status === 'Dimusnahkan'
        ? row.disposal_status
        : 'None'
    ) as 'None' | 'Menunggu' | 'Dijual' | 'Dimusnahkan',
    disposalNominal: Number(row.disposal_nominal) || 0,
    disposalDate: row.disposal_date ? normalizeSqlDate(String(row.disposal_date)) : null,
    disposalNote: row.disposal_note ? String(row.disposal_note) : '',
    catatan: row.catatan ? String(row.catatan) : '',
    createdBy: row.created_by ? String(row.created_by) : '',
    updatedAt: row.updated_at ? String(row.updated_at) : ''
  };
}

function mapAssetReplacementRow(row: RowDataPacket) {
  return {
    id: row.legacy_id ? String(row.legacy_id) : `arl_${row.id}`,
    dbId: Number(row.id),
    cabang: String(row.cabang || 'Default'),
    namaPelanggan: String(row.nama_pelanggan || ''),
    oldUsageId: row.old_usage_id ? String(row.old_usage_id) : null,
    oldAssetId: row.old_asset_id ? String(row.old_asset_id) : null,
    oldNamaAsset: String(row.old_nama_asset || ''),
    oldMacAddress: row.old_mac_address ? String(row.old_mac_address) : '',
    newUsageId: row.new_usage_id ? String(row.new_usage_id) : null,
    newAssetId: row.new_asset_id ? String(row.new_asset_id) : null,
    newNamaAsset: String(row.new_nama_asset || ''),
    newMacAddress: row.new_mac_address ? String(row.new_mac_address) : '',
    qty: Math.max(1, Number(row.qty) || 1),
    nominalRusak: Math.max(0, Number(row.nominal_rusak) || 0),
    tanggalGanti: normalizeSqlDate(String(row.tanggal_ganti || '')),
    alasan: row.alasan ? String(row.alasan) : '',
    disposalStatus: (
      row.disposal_status === 'Dijual' || row.disposal_status === 'Dimusnahkan'
        ? row.disposal_status
        : 'Menunggu'
    ) as 'Menunggu' | 'Dijual' | 'Dimusnahkan',
    disposalNominal: Number(row.disposal_nominal) || 0,
    disposalDate: row.disposal_date ? normalizeSqlDate(String(row.disposal_date)) : null,
    disposalNote: row.disposal_note ? String(row.disposal_note) : '',
    createdBy: row.created_by ? String(row.created_by) : '',
    createdAt: row.created_at ? String(row.created_at) : ''
  };
}

async function fetchAppSettingsPublicSummary() {
  if (!isMysqlConfigured()) {
    return {
      appName: 'HYPERBOOST Finance',
      hasWebsiteLogo: false,
      hasAndroidLogo: false,
      websiteLogoUrl: null,
      androidLogoUrl: null,
      syncVersion: 1,
      syncNote: 'Konfigurasi awal sistem',
      lastSyncedBy: 'System',
      lastSyncedAt: null
    };
  }
  try {
    await ensureMysqlSchema();
    const [rows] = await getMysqlPool().execute<RowDataPacket[]>(
      `SELECT app_name,
              (website_logo_data IS NOT NULL AND website_logo_data <> '') AS has_website_logo,
              (android_logo_data IS NOT NULL AND android_logo_data <> '') AS has_android_logo,
              sync_version, sync_note, last_synced_by, last_synced_at
       FROM \`app_settings\` WHERE \`id\` = 1 LIMIT 1`
    );
    const row = rows[0];
    const syncVersion = Number(row?.sync_version) || 1;
    const hasWebsiteLogo = Boolean(row?.has_website_logo);
    const hasAndroidLogo = Boolean(row?.has_android_logo);
    return {
      appName: row?.app_name ? String(row.app_name) : 'HYPERBOOST Finance',
      hasWebsiteLogo,
      hasAndroidLogo,
      websiteLogoUrl: hasWebsiteLogo ? `api/app-settings/logo/website?v=${syncVersion}` : null,
      androidLogoUrl: hasAndroidLogo ? `api/app-settings/logo/android?v=${syncVersion}` : null,
      syncVersion,
      syncNote: row?.sync_note ? String(row.sync_note) : '',
      lastSyncedBy: row?.last_synced_by ? String(row.last_synced_by) : '',
      lastSyncedAt: row?.last_synced_at ? String(row.last_synced_at) : null
    };
  } catch {
    return {
      appName: 'HYPERBOOST Finance',
      hasWebsiteLogo: false,
      hasAndroidLogo: false,
      websiteLogoUrl: null,
      androidLogoUrl: null,
      syncVersion: 1,
      syncNote: '',
      lastSyncedBy: '',
      lastSyncedAt: null
    };
  }
}

function validateAndDecodeImageUpload(dataUrlRaw: string): {
  valid: boolean;
  mime?: 'image/png' | 'image/jpeg';
  base64?: string;
  error?: string;
} {
  const raw = String(dataUrlRaw || '').trim();
  const match = raw.match(/^data:(image\/(?:png|jpeg|jpg));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    return { valid: false, error: 'Format gambar harus JPG atau PNG.' };
  }
  const mimeRaw = match[1].toLowerCase();
  const mime: 'image/png' | 'image/jpeg' = mimeRaw === 'image/png' ? 'image/png' : 'image/jpeg';
  const base64 = match[2];
  const buf = Buffer.from(base64, 'base64');
  if (!buf.length || buf.length > 2 * 1024 * 1024) {
    return { valid: false, error: 'Ukuran logo maksimal 2 MB.' };
  }

  if (mime === 'image/png') {
    const isPng = buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    if (!isPng) {
      return { valid: false, error: 'Berkas bukan gambar PNG yang valid.' };
    }
  } else {
    const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (!isJpeg) {
      return { valid: false, error: 'Berkas bukan gambar JPG/JPEG yang valid.' };
    }
  }

  return { valid: true, mime, base64 };
}

async function fetchBranchFinanceSnapshot(cabang: string) {
  await ensureMysqlSchema();
  const db = getMysqlPool();
  const [trxRows] = await db.execute<RowDataPacket[]>(
    `SELECT id, legacy_id, tanggal, keterangan, jenis, nominal, cabang, is_encrypted, payslip_details_json, pln_details_json
     FROM \`transactions\`
     WHERE \`cabang\` = ?
     ORDER BY \`tanggal\` DESC, \`id\` DESC`,
    [cabang]
  );
  const [empRows] = await db.execute<RowDataPacket[]>(
    `SELECT id, nama, jabatan, no_wa, status, gapok, komisi, cabang, is_encrypted
     FROM \`employees\`
     WHERE \`cabang\` = ?
     ORDER BY \`nama\` ASC, \`id\` ASC`,
    [cabang]
  );
  const [debtRows] = await db.execute<RowDataPacket[]>(
    `SELECT id, legacy_id, tanggal, pemberi_pinjaman, keterangan, jumlah_pokok, terbayar, cabang
     FROM \`debts\`
     WHERE \`cabang\` = ?
     ORDER BY \`tanggal\` DESC, \`id\` DESC`,
    [cabang]
  );
  const [assetRows] = await db.execute<RowDataPacket[]>(
    `SELECT id, legacy_id, cabang, nama_asset, kategori, mac_address, kondisi,
            qty_terpakai, qty_belum_terpakai, harga_satuan, total_harga,
            disposal_status, disposal_nominal, disposal_date, disposal_note, catatan, created_by, updated_at
     FROM \`assets\`
     WHERE \`cabang\` = ?
     ORDER BY \`id\` DESC`,
    [cabang]
  );
  const [usageRows] = await db.execute<RowDataPacket[]>(
    `SELECT * FROM \`asset_customer_usages\`
     WHERE \`cabang\` = ?
     ORDER BY \`tanggal_pasang\` DESC, \`id\` DESC`,
    [cabang]
  );
  const [replacementRows] = await db.execute<RowDataPacket[]>(
    `SELECT * FROM \`asset_replacement_logs\`
     WHERE \`cabang\` = ?
     ORDER BY \`tanggal_ganti\` DESC, \`id\` DESC`,
    [cabang]
  );

  const transactions = trxRows.map(mapTransactionRow);
  const payslipSnapshots: Record<string, any> = {};
  transactions.forEach((t) => {
    if (t.payslipDetails) {
      if (t.id) payslipSnapshots[`id:${t.id}`] = t.payslipDetails;
      const key = `${t.tanggal}|${t.ket}|${t.jenis}|${t.nominal}`;
      payslipSnapshots[`key:${key}`] = t.payslipDetails;
    }
  });

  return {
    transactions: transactions.map(({ dbId: _dbId, payslipDetails: _pd, ...rest }) => rest),
    employees: empRows.map(mapEmployeeRow),
    debts: debtRows.map(mapDebtRow),
    assets: assetRows.map(mapAssetRow),
    assetUsages: usageRows.map(mapAssetCustomerUsageRow),
    assetReplacements: replacementRows.map(mapAssetReplacementRow),
    payslipSnapshots
  };
}

async function verifyUserPasswordAndUpgrade(
  userRow: DbUserRow,
  submittedPassword: string
): Promise<boolean> {
  if (userRow.password_hash) {
    return verifyPasswordScrypt(submittedPassword, String(userRow.password_hash));
  }
  if (userRow.password_legacy && timingSafeEqualText(submittedPassword, String(userRow.password_legacy))) {
    // Upgrade legacy plaintext password to scrypt hash on first successful login
    const upgradedHash = hashPasswordScrypt(submittedPassword);
    const db = getMysqlPool();
    await db.execute(
      `UPDATE \`user_accounts\` SET \`password_hash\` = ?, \`password_legacy\` = NULL WHERE \`id\` = ?`,
      [upgradedHash, userRow.id]
    );
    return true;
  }
  return false;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', true);

  // Allow cross-origin requests from AI Studio previews (*.run.app), hyperboost.my.id, and localhost
  const extraCorsOrigins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const isAllowedOrigin = (origin: string): boolean => {
    if (!origin) return false;
    if (extraCorsOrigins.includes(origin)) return true;
    return (
      /^https:\/\/ais-(?:dev|pre)-[a-z0-9-]+\.[a-z0-9.-]+\.run\.app$/i.test(origin) ||
      /^https:\/\/hyperboost\.my\.id$/i.test(origin) ||
      /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin)
    );
  };

  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = String(req.headers.origin || '').trim();
    if (origin && isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Max-Age', '86400');
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  });

  app.use(express.json({ limit: '8mb' }));

  // Support subpath reverse-proxy deployments (e.g. /keuangan/api/...) without stripping prefix
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const subpathApiMatch = req.url.match(/^\/[^/]+(\/api(?:\/.*|\?.*)?)$/);
    if (subpathApiMatch) {
      req.url = subpathApiMatch[1];
    }
    next();
  });

  app.get('/api/health', async (_req: Request, res: Response) => {
    const { userCode, secret, defaultDeviceId } = getKirimiCredentials();
    const mysqlConfigured = isMysqlConfigured();
    let mysqlConnected = false;
    if (mysqlConfigured) {
      try {
        await getMysqlPool().query('SELECT 1');
        mysqlConnected = true;
      } catch {
        mysqlConnected = false;
      }
    }
    const appSettings = mysqlConnected ? await fetchAppSettingsPublicSummary() : null;
    return res.json({
      ok: true,
      serverTimeMs: Date.now(),
      kirimiConfigured: Boolean(userCode && secret),
      hasDefaultDevice: Boolean(defaultDeviceId),
      mysqlConfigured,
      mysqlConnected,
      appSyncVersion: appSettings?.syncVersion || 1
    });
  });

  // 0a. Check whether MySQL is connected & whether initial Superadmin setup is needed (empty user_accounts)
  app.get('/api/auth/bootstrap-status', async (_req: Request, res: Response) => {
    if (!isMysqlConfigured()) {
      return res.json({
        serverTimeMs: Date.now(),
        mysqlConfigured: false,
        mysqlConnected: false,
        needsBootstrap: false,
        message: 'Variabel MySQL (DB_HOST, DB_USER, DB_PASSWORD, DB_NAME) belum diatur di .env server.'
      });
    }
    try {
      await ensureMysqlSchema();
      const [rows] = await getMysqlPool().execute<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt FROM \`user_accounts\``
      );
      const count = Number(rows[0]?.cnt) || 0;
      return res.json({
        serverTimeMs: Date.now(),
        mysqlConfigured: true,
        mysqlConnected: true,
        needsBootstrap: count === 0
      });
    } catch (err: any) {
      const cfg = getDbConfig();
      return res.json({
        serverTimeMs: Date.now(),
        mysqlConfigured: true,
        mysqlConnected: false,
        needsBootstrap: false,
        message: `Gagal terhubung ke MySQL (${cfg.host}:${cfg.port}): ${err?.message || 'error koneksi database'}`
      });
    }
  });

  // 0b. First-run atomic Superadmin setup when user_accounts is completely empty
  app.post('/api/auth/bootstrap', async (req: Request, res: Response) => {
    if (!isMysqlConfigured()) {
      return res.status(503).json({
        success: false,
        message: 'Konfigurasi MySQL di .env server belum lengkap.'
      });
    }

    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const cabang = String(req.body?.cabang || 'Pusat').trim() || 'Pusat';

    if (username.length < 3 || username.length > 80) {
      return res.status(400).json({
        success: false,
        message: 'Username minimal 3 karakter.'
      });
    }
    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password minimal 6 karakter.'
      });
    }

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const conn = await db.getConnection();
      let createdUserId = 0;
      const accountKey = `${username}::${cabang}`.toLowerCase();
      try {
        await conn.beginTransaction();
        const [countRows] = await conn.execute<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt FROM \`user_accounts\` FOR UPDATE`
        );
        if ((Number(countRows[0]?.cnt) || 0) > 0) {
          await conn.rollback();
          return res.status(409).json({
            success: false,
            message: 'Akun sudah tersedia di database. Silakan login dengan akun yang ada.'
          });
        }

        const passwordHash = hashPasswordScrypt(password);
        const nowSql = formatSqlNowWib();
        const [insertRes] = await conn.execute<ResultSetHeader>(
          `INSERT INTO \`user_accounts\`
           (\`account_key\`, \`username\`, \`password_legacy\`, \`password_hash\`, \`role\`, \`cabang\`, \`exported_at\`)
           VALUES (?, ?, NULL, ?, 'Superadmin', ?, ?)`,
          [accountKey, username, passwordHash, cabang, nowSql]
        );
        createdUserId = insertRes.insertId;
        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }

      const permissions = resolveAccountPermissions('Superadmin', null);
      const token = signAuthToken({
        id: createdUserId,
        accountKey,
        username,
        role: 'Superadmin',
        cabang
      });
      const ipAddress = extractClientIp(req);
      const userAgent = String(req.headers['user-agent'] || '');
      const deviceName = parseDeviceName(userAgent, String(req.body?.deviceHint || ''));
      await recordLoginLog({
        username,
        role: 'Superadmin',
        cabang,
        ipAddress,
        deviceName,
        userAgent,
        loginStatus: 'Bootstrap Sukses'
      });
      await recordActivityLog({
        username,
        role: 'Superadmin',
        cabang,
        actionType: 'Bootstrap Superadmin',
        targetModule: 'Autentikasi',
        description: `Membuat akun Superadmin awal "${username}" untuk cabang ${cabang}`,
        req
      });
      const snapshot = await fetchBranchFinanceSnapshot(cabang);
      const appSettings = await fetchAppSettingsPublicSummary();

      return res.json({
        success: true,
        serverTimeMs: Date.now(),
        token,
        user: { id: createdUserId, username, role: 'Superadmin', cabang, permissions, isActive: true },
        waSettings: null,
        waLogs: deliveryLogsStore.get(accountKey) || [],
        appSettings,
        ...snapshot
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal membuat akun Superadmin pertama di MySQL.'
      });
    }
  });

  // 0c. Authenticate user against MySQL user_accounts
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    if (!isMysqlConfigured()) {
      return res.status(503).json({
        success: false,
        code: 'MYSQL_NOT_CONFIGURED',
        message: 'Database MySQL belum dikonfigurasi di .env server (DB_HOST, DB_USER, DB_PASSWORD, DB_NAME).'
      });
    }

    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const deviceHint = String(req.body?.deviceHint || '').trim();

    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: 'Username dan password wajib diisi.'
      });
    }

    const ipAddress = extractClientIp(req);
    const userAgent = String(req.headers['user-agent'] || '');
    const deviceName = parseDeviceName(userAgent, deviceHint);

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const [rows] = await db.execute<DbUserRow[]>(
        `SELECT id, account_key, username, password_legacy, password_hash, role, cabang,
                default_wa_receiver, wa_config_json, permissions_json, is_active, last_login_at
         FROM \`user_accounts\`
         WHERE LOWER(\`username\`) = LOWER(?)`,
        [username]
      );

      let matchedRow: DbUserRow | null = null;
      for (const candidate of rows) {
        const ok = await verifyUserPasswordAndUpgrade(candidate, password);
        if (ok) {
          matchedRow = candidate;
          break;
        }
      }

      if (!matchedRow) {
        await recordLoginLog({
          username,
          role: rows[0]?.role ? String(rows[0].role) : '-',
          cabang: rows[0]?.cabang ? String(rows[0].cabang) : '-',
          ipAddress,
          deviceName,
          userAgent,
          loginStatus: 'Gagal (Password/User)'
        });
        return res.status(401).json({
          success: false,
          message: 'Username atau password salah! Periksa tabel user_accounts di MySQL.'
        });
      }

      const isActive =
        matchedRow.is_active === null || matchedRow.is_active === undefined
          ? true
          : Boolean(Number(matchedRow.is_active));

      if (!isActive) {
        await recordLoginLog({
          username: String(matchedRow.username),
          role: String(matchedRow.role || 'User'),
          cabang: String(matchedRow.cabang || 'Default'),
          ipAddress,
          deviceName,
          userAgent,
          loginStatus: 'Ditolak (Akun Nonaktif)'
        });
        return res.status(403).json({
          success: false,
          message: 'Akun ini sedang dinonaktifkan oleh Superadmin.'
        });
      }

      const accountKey = String(
        matchedRow.account_key || `${matchedRow.username}::${matchedRow.cabang}`
      ).toLowerCase();
      const userRole = String(matchedRow.role || 'User');
      const userCabang = String(matchedRow.cabang || 'Default');
      const permissions = resolveAccountPermissions(
        userRole,
        safeJsonParse<Partial<AccountPermissions>>(matchedRow.permissions_json)
      );

      await db.execute(`UPDATE \`user_accounts\` SET \`last_login_at\` = ? WHERE \`id\` = ?`, [
        formatSqlNowWib(),
        matchedRow.id
      ]);

      await recordLoginLog({
        username: String(matchedRow.username),
        role: userRole,
        cabang: userCabang,
        ipAddress,
        deviceName,
        userAgent,
        loginStatus: 'Sukses'
      });

      const token = signAuthToken({
        id: Number(matchedRow.id),
        accountKey,
        username: String(matchedRow.username),
        role: userRole,
        cabang: userCabang
      });

      const waSettings = safeJsonParse(matchedRow.wa_config_json) || accountSettingsStore.get(accountKey) || null;
      if (waSettings) {
        accountSettingsStore.set(accountKey, waSettings);
      }

      const snapshot = await fetchBranchFinanceSnapshot(userCabang);
      const appSettings = await fetchAppSettingsPublicSummary();

      return res.json({
        success: true,
        serverTimeMs: Date.now(),
        token,
        user: {
          id: Number(matchedRow.id),
          username: String(matchedRow.username),
          role: userRole,
          cabang: userCabang,
          defaultWaReceiver: matchedRow.default_wa_receiver ? String(matchedRow.default_wa_receiver) : undefined,
          permissions,
          isActive: true
        },
        waSettings,
        waLogs: deliveryLogsStore.get(accountKey) || [],
        appSettings,
        ...snapshot
      });
    } catch (err: any) {
      const cfg = getDbConfig();
      return res.status(502).json({
        success: false,
        message: `Gagal terhubung ke MySQL (${cfg.host}:${cfg.port}): ${err?.message || 'error koneksi database'}`
      });
    }
  });

  // 0c-2. Restore active session on page reload / browser refresh
  app.get('/api/auth/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const [rows] = await db.execute<DbUserRow[]>(
        `SELECT id, account_key, username, role, cabang, default_wa_receiver, wa_config_json, permissions_json, is_active
         FROM \`user_accounts\`
         WHERE \`id\` = ? LIMIT 1`,
        [auth.userId]
      );
      const userRow = rows[0];
      if (!userRow) {
        return res.status(401).json({
          success: false,
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Akun sesi tidak lagi terdaftar di MySQL. Silakan masuk kembali.'
        });
      }

      const isActive =
        userRow.is_active === null || userRow.is_active === undefined ? true : Boolean(Number(userRow.is_active));
      if (!isActive) {
        return res.status(403).json({
          success: false,
          code: 'ACCOUNT_DISABLED',
          message: 'Akun Anda telah dinonaktifkan oleh Superadmin.'
        });
      }

      const accountKey = String(
        userRow.account_key || `${userRow.username}::${userRow.cabang}`
      ).toLowerCase();
      const cabang = String(userRow.cabang || auth.cabang || 'Default');
      const role = String(userRow.role || 'User');
      const permissions = resolveAccountPermissions(
        role,
        safeJsonParse<Partial<AccountPermissions>>(userRow.permissions_json)
      );
      const waSettings = safeJsonParse(userRow.wa_config_json) || accountSettingsStore.get(accountKey) || null;
      if (waSettings) {
        accountSettingsStore.set(accountKey, waSettings);
      }

      const snapshot = await fetchBranchFinanceSnapshot(cabang);
      const appSettings = await fetchAppSettingsPublicSummary();

      return res.json({
        success: true,
        serverTimeMs: Date.now(),
        user: {
          id: Number(userRow.id),
          username: String(userRow.username),
          role,
          cabang,
          defaultWaReceiver: userRow.default_wa_receiver ? String(userRow.default_wa_receiver) : undefined,
          permissions,
          isActive: true
        },
        waSettings,
        waLogs: deliveryLogsStore.get(accountKey) || [],
        appSettings,
        ...snapshot
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memulihkan sesi akun dari MySQL.'
      });
    }
  });

  // 0c-3. Change account password securely (verifies current password, stores scrypt hash, clears legacy)
  app.post('/api/auth/change-password', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const confirmPassword = String(req.body?.confirmPassword || '');

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Password saat ini dan password baru wajib diisi.'
      });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password baru minimal harus 6 karakter.'
      });
    }
    if (confirmPassword && newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Konfirmasi password baru tidak cocok.'
      });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({
        success: false,
        message: 'Password baru harus berbeda dari password saat ini.'
      });
    }

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const [rows] = await db.execute<DbUserRow[]>(
        `SELECT id, account_key, username, password_legacy, password_hash, role, cabang
         FROM \`user_accounts\`
         WHERE \`id\` = ? LIMIT 1`,
        [auth.userId]
      );
      const userRow = rows[0];
      if (!userRow) {
        return res.status(404).json({
          success: false,
          message: 'Akun pengguna tidak ditemukan di database MySQL.'
        });
      }

      const currentOk = await verifyUserPasswordAndUpgrade(userRow, currentPassword);
      if (!currentOk) {
        return res.status(403).json({
          success: false,
          message: 'Password saat ini salah.'
        });
      }

      const nextHash = hashPasswordScrypt(newPassword);
      await db.execute(
        `UPDATE \`user_accounts\` SET \`password_hash\` = ?, \`password_legacy\` = NULL WHERE \`id\` = ?`,
        [nextHash, userRow.id]
      );

      await recordActivityLog({
        username: String(userRow.username),
        role: String(userRow.role || auth.role),
        cabang: String(userRow.cabang || auth.cabang),
        actionType: 'Ganti Password',
        targetModule: 'Keamanan Akun',
        description: `Akun ${userRow.username} memperbarui kata sandi login`,
        req
      });

      return res.json({
        success: true,
        message: `Password akun ${userRow.username} berhasil diperbarui di MySQL.`
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memperbarui password akun di MySQL.'
      });
    }
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    return res.json({ success: true });
  });

  // 0d. Fetch branch snapshot (transactions, employees, debts, payslip snapshots)
  app.get('/api/finance/snapshot', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const cabang = req.auth!.cabang;
      const snapshot = await fetchBranchFinanceSnapshot(cabang);
      return res.json({ success: true, serverTimeMs: Date.now(), ...snapshot });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memuat data keuangan dari MySQL.'
      });
    }
  });

  // 0e. Fetch dataset for MySQL Migration Export modal (Superadmin gets all branches, others get own branch only)
  app.get('/api/migration/snapshot', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const auth = req.auth!;
      const isSuperadmin = auth.role.toLowerCase() === 'superadmin';

      const [trxRows] = isSuperadmin
        ? await db.execute<RowDataPacket[]>(
            `SELECT id, legacy_id, tanggal, keterangan, jenis, nominal, cabang, is_encrypted FROM \`transactions\` ORDER BY \`tanggal\` DESC, \`id\` DESC`
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT id, legacy_id, tanggal, keterangan, jenis, nominal, cabang, is_encrypted FROM \`transactions\` WHERE \`cabang\` = ? ORDER BY \`tanggal\` DESC, \`id\` DESC`,
            [auth.cabang]
          );

      const [empRows] = isSuperadmin
        ? await db.execute<RowDataPacket[]>(
            `SELECT id, nama, jabatan, no_wa, status, gapok, komisi, cabang, is_encrypted FROM \`employees\` ORDER BY \`cabang\` ASC, \`nama\` ASC`
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT id, nama, jabatan, no_wa, status, gapok, komisi, cabang, is_encrypted FROM \`employees\` WHERE \`cabang\` = ? ORDER BY \`nama\` ASC`,
            [auth.cabang]
          );

      const [debtRows] = isSuperadmin
        ? await db.execute<RowDataPacket[]>(
            `SELECT id, legacy_id, tanggal, pemberi_pinjaman, keterangan, jumlah_pokok, terbayar, cabang FROM \`debts\` ORDER BY \`tanggal\` DESC, \`id\` DESC`
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT id, legacy_id, tanggal, pemberi_pinjaman, keterangan, jumlah_pokok, terbayar, cabang FROM \`debts\` WHERE \`cabang\` = ? ORDER BY \`tanggal\` DESC, \`id\` DESC`,
            [auth.cabang]
          );

      const [userRows] = isSuperadmin
        ? await db.execute<RowDataPacket[]>(
            `SELECT username, role, cabang, default_wa_receiver, wa_config_json FROM \`user_accounts\` ORDER BY \`cabang\` ASC, \`username\` ASC`
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT username, role, cabang, default_wa_receiver, wa_config_json FROM \`user_accounts\` WHERE \`account_key\` = ? LIMIT 1`,
            [auth.accountKey]
          );

      return res.json({
        success: true,
        transactions: trxRows.map(mapTransactionRow),
        employees: empRows.map(mapEmployeeRow),
        debts: debtRows.map(mapDebtRow),
        userAccounts: userRows.map((u) => ({
          username: String(u.username),
          role: String(u.role || 'User'),
          cabang: String(u.cabang || 'Default'),
          defaultWaReceiver: u.default_wa_receiver ? String(u.default_wa_receiver) : undefined,
          waConfig: safeJsonParse(u.wa_config_json)
        }))
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memuat snapshot migrasi dari MySQL.'
      });
    }
  });

  // 0f. Create Transaction in MySQL + rebuild cash_mutations & branch_balances
  app.post('/api/transactions', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'createTransaction', 'Akun Anda tidak memiliki izin mencatat transaksi kas.'))) {
      return;
    }
    const body = req.body || {};
    const tanggal = normalizeSqlDate(String(body.tanggal || ''));
    const ket = String(body.ket || body.keterangan || '').trim();
    const jenisRaw = String(body.jenis || '').trim();
    const jenis =
      jenisRaw === 'Masuk' ||
      jenisRaw === 'Keluar' ||
      jenisRaw === 'Gaji Karyawan' ||
      jenisRaw === 'Kirim Token Listrik PLN'
        ? jenisRaw
        : null;
    const nominal = Number(body.nominal);
    const isEncrypted = Boolean(body.isEncrypted);
    const payslipDetails =
      body.payslipDetails && typeof body.payslipDetails === 'object' ? body.payslipDetails : null;
    const plnDetails =
      body.plnDetails && typeof body.plnDetails === 'object' ? body.plnDetails : null;
    const updatedEmployeeWa =
      body.updatedEmployeeWa && typeof body.updatedEmployeeWa === 'object'
        ? body.updatedEmployeeWa
        : null;

    if (!ket || !jenis || !Number.isFinite(nominal) || nominal <= 0) {
      return res.status(400).json({
        success: false,
        status: 'error',
        message: 'Tanggal, keterangan, jenis valid, dan nominal > 0 wajib diisi.'
      });
    }

    const legacyId = String(body.id || `${Date.now()}${Math.floor(Math.random() * 1000)}`);
    const nowSql = formatSqlNowWib();

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const conn = await db.getConnection();
      let saldoAkhir = 0;

      try {
        await conn.beginTransaction();

        if (updatedEmployeeWa?.nama && updatedEmployeeWa?.noWa) {
          await conn.execute(
            `UPDATE \`employees\` SET \`no_wa\` = ? WHERE \`cabang\` = ? AND LOWER(\`nama\`) = LOWER(?)`,
            [String(updatedEmployeeWa.noWa).trim(), auth.cabang, String(updatedEmployeeWa.nama).trim()]
          );
        }

        await conn.execute(
          `INSERT INTO \`transactions\`
           (\`legacy_id\`, \`tanggal\`, \`keterangan\`, \`jenis\`, \`nominal\`, \`cabang\`, \`is_encrypted\`, \`payslip_details_json\`, \`pln_details_json\`, \`exported_at\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            legacyId,
            tanggal,
            ket,
            jenis,
            nominal.toFixed(2),
            auth.cabang,
            isEncrypted ? 1 : 0,
            payslipDetails ? JSON.stringify(payslipDetails) : null,
            plnDetails ? JSON.stringify(plnDetails) : null,
            nowSql
          ]
        );

        saldoAkhir = await rebuildBranchLedger(conn, auth.cabang);
        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: `Tambah ${jenis}`,
        targetModule: 'Mutasi Kas',
        description: `Mencatat mutasi ${jenis}: "${ket}" senilai ${formatRupiahServer(nominal)} (Saldo akhir: ${formatRupiahServer(saldoAkhir)})`,
        req
      });

      return res.json({
        success: true,
        status: 'success',
        id: legacyId,
        saldoAkhir
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        status: 'error',
        message: err?.message || 'Gagal menyimpan transaksi ke MySQL.'
      });
    }
  });

  // 0g. Delete selected transactions (requires verified admin delete passcode or user's own MySQL password)
  app.post('/api/transactions/delete', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'deleteTransaction', 'Akun Anda tidak memiliki izin menghapus mutasi kas.'))) {
      return;
    }
    const body = req.body || {};
    const authPasscode = String(body.authPasscode || '');
    const items: any[] = Array.isArray(body.transaksi) ? body.transaksi : [];

    if (!authPasscode) {
      return res.status(400).json({
        success: false,
        message: 'Kata sandi otoritas wajib diisi.'
      });
    }
    if (items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Tidak ada mutasi terpilih untuk dihapus.'
      });
    }

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();

      const configuredPasscode = (process.env.DELETE_AUTH_PASSCODE || '').trim();
      let authorized = false;

      if (configuredPasscode) {
        authorized = timingSafeEqualText(authPasscode, configuredPasscode);
      } else {
        const [userRows] = await db.execute<DbUserRow[]>(
          `SELECT id, account_key, username, password_legacy, password_hash, role, cabang
           FROM \`user_accounts\`
           WHERE \`id\` = ? LIMIT 1`,
          [auth.userId]
        );
        if (userRows[0]) {
          authorized = await verifyUserPasswordAndUpgrade(userRows[0], authPasscode);
        }
      }

      if (!authorized) {
        return res.status(403).json({
          success: false,
          message: configuredPasscode
            ? 'Kata sandi otoritas salah. Mutasi diamankan dari penghapusan.'
            : 'Kata sandi akun tidak cocok. Masukkan password login akun Anda untuk menghapus mutasi.'
        });
      }

      const conn = await db.getConnection();
      let deletedCount = 0;

      try {
        await conn.beginTransaction();

        for (const item of items) {
          const legacyId = item?.id ? String(item.id).trim() : '';
          if (legacyId) {
            const [resById] = await conn.execute<ResultSetHeader>(
              `DELETE FROM \`transactions\` WHERE \`cabang\` = ? AND (\`legacy_id\` = ? OR \`id\` = ?) LIMIT 1`,
              [auth.cabang, legacyId, /^\d+$/.test(legacyId) ? Number(legacyId) : -1]
            );
            if (resById.affectedRows > 0) {
              deletedCount += resById.affectedRows;
              continue;
            }
          }

          const tanggal = normalizeSqlDate(String(item?.tanggal || ''));
          const ket = String(item?.ket || item?.keterangan || '');
          const jenis = String(item?.jenis || '');
          const nominal = Number(item?.nominal);
          if (ket && jenis && Number.isFinite(nominal)) {
            const [resByFields] = await conn.execute<ResultSetHeader>(
              `DELETE FROM \`transactions\`
               WHERE \`cabang\` = ? AND \`tanggal\` = ? AND \`keterangan\` = ? AND \`jenis\` = ? AND \`nominal\` = ?
               LIMIT 1`,
              [auth.cabang, tanggal, ket, jenis, nominal.toFixed(2)]
            );
            deletedCount += resByFields.affectedRows;
          }
        }

        await rebuildBranchLedger(conn, auth.cabang);
        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: 'Hapus Mutasi',
        targetModule: 'Mutasi Kas',
        description: `Menghapus ${deletedCount} data mutasi kas di cabang ${auth.cabang}`,
        req
      });

      return res.json({
        success: true,
        status: 'success',
        deletedCount
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal menghapus mutasi di MySQL.'
      });
    }
  });

  // 0h. Create employee (Superadmin or permitted account)
  app.post('/api/employees', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'manageEmployees', 'Akun Anda tidak memiliki izin mendaftarkan karyawan baru.'))) {
      return;
    }

    const body = req.body || {};
    const nama = String(body.nama || '').trim();
    const jabatan = String(body.jabatan || '').trim();
    const noWa = String(body.noWa || body.no_wa || '').trim();
    const status = String(body.status || 'Karyawan Tetap').trim() || 'Karyawan Tetap';

    if (!nama || !jabatan || !noWa) {
      return res.status(400).json({
        success: false,
        status: 'error',
        message: 'Nama karyawan, jabatan, dan nomor WA wajib diisi.'
      });
    }

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const nowSql = formatSqlNowWib();

      const [existing] = await db.execute<RowDataPacket[]>(
        `SELECT id FROM \`employees\` WHERE \`cabang\` = ? AND LOWER(\`nama\`) = LOWER(?) LIMIT 1`,
        [auth.cabang, nama]
      );

      if (existing[0]) {
        await db.execute(
          `UPDATE \`employees\` SET \`jabatan\` = ?, \`no_wa\` = ?, \`status\` = ?, \`exported_at\` = ? WHERE \`id\` = ?`,
          [jabatan, noWa, status, nowSql, existing[0].id]
        );
      } else {
        await db.execute(
          `INSERT INTO \`employees\` (\`nama\`, \`jabatan\`, \`no_wa\`, \`status\`, \`gapok\`, \`komisi\`, \`cabang\`, \`is_encrypted\`, \`exported_at\`)
           VALUES (?, ?, ?, ?, 0.00, 0.00, ?, 0, ?)`,
          [nama, jabatan, noWa, status, auth.cabang, nowSql]
        );
      }

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: existing[0] ? 'Update Karyawan' : 'Tambah Karyawan',
        targetModule: 'Data Karyawan',
        description: `${existing[0] ? 'Memperbarui' : 'Mendaftarkan'} karyawan "${nama}" (${jabatan})`,
        req
      });

      return res.json({
        success: true,
        status: 'success',
        employee: { nama, jabatan, noWa, status, gapok: 0, komisi: 0, cabang: auth.cabang }
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        status: 'error',
        message: err?.message || 'Gagal menyimpan data karyawan ke MySQL.'
      });
    }
  });

  // 0i. Update employee WA number
  app.patch('/api/employees/wa', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'manageEmployees', 'Akun Anda tidak memiliki izin mengubah nomor WA karyawan.'))) {
      return;
    }
    const nama = String(req.body?.nama || '').trim();
    const noWa = String(req.body?.noWa || '').trim();
    const status = req.body?.status ? String(req.body.status).trim() : null;

    if (!nama || !noWa) {
      return res.status(400).json({
        success: false,
        message: 'Nama karyawan dan nomor WA wajib diisi.'
      });
    }

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      if (status) {
        await db.execute(
          `UPDATE \`employees\` SET \`no_wa\` = ?, \`status\` = ? WHERE \`cabang\` = ? AND LOWER(\`nama\`) = LOWER(?)`,
          [noWa, status, auth.cabang, nama]
        );
      } else {
        await db.execute(
          `UPDATE \`employees\` SET \`no_wa\` = ? WHERE \`cabang\` = ? AND LOWER(\`nama\`) = LOWER(?)`,
          [noWa, auth.cabang, nama]
        );
      }
      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: 'Update WA Karyawan',
        targetModule: 'Data Karyawan',
        description: `Memperbarui nomor WA karyawan "${nama}" menjadi ${noWa}`,
        req
      });
      return res.json({ success: true });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memperbarui nomor WA karyawan di MySQL.'
      });
    }
  });

  // 0j. Create new debt (optionally recording Masuk transaction atomically)
  app.post('/api/debts', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'manageDebts', 'Akun Anda tidak memiliki izin mencatat data hutang.'))) {
      return;
    }
    const body = req.body || {};
    const tanggal = normalizeSqlDate(String(body.tanggal || ''));
    const pemberiPinjaman = String(body.pemberiPinjaman || '').trim();
    const keterangan = String(body.keterangan || '').trim();
    const jumlah = Number(body.jumlah);
    const addToCashInflow = Boolean(body.addToCashInflow);

    if (!pemberiPinjaman || !Number.isFinite(jumlah) || jumlah <= 0) {
      return res.status(400).json({
        success: false,
        status: 'error',
        message: 'Pemberi pinjaman dan nominal hutang > 0 wajib diisi.'
      });
    }

    const legacyId = `debt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const nowSql = formatSqlNowWib();

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const conn = await db.getConnection();
      let saldoAkhir = 0;

      try {
        await conn.beginTransaction();

        await conn.execute(
          `INSERT INTO \`debts\`
           (\`legacy_id\`, \`tanggal\`, \`pemberi_pinjaman\`, \`keterangan\`, \`jumlah_pokok\`, \`terbayar\`, \`sisa_hutang\`, \`status\`, \`cabang\`, \`exported_at\`)
           VALUES (?, ?, ?, ?, ?, 0.00, ?, 'Belum Lunas', ?, ?)`,
          [legacyId, tanggal, pemberiPinjaman, keterangan, jumlah.toFixed(2), jumlah.toFixed(2), auth.cabang, nowSql]
        );

        if (addToCashInflow) {
          const trxLegacyId = String(Date.now() + Math.floor(Math.random() * 1000));
          await conn.execute(
            `INSERT INTO \`transactions\`
             (\`legacy_id\`, \`tanggal\`, \`keterangan\`, \`jenis\`, \`nominal\`, \`cabang\`, \`is_encrypted\`, \`exported_at\`)
             VALUES (?, ?, ?, 'Masuk', ?, ?, 0, ?)`,
            [
              trxLegacyId,
              tanggal,
              `Hutang: ${pemberiPinjaman} - ${keterangan}`,
              jumlah.toFixed(2),
              auth.cabang,
              nowSql
            ]
          );
        }

        saldoAkhir = await rebuildBranchLedger(conn, auth.cabang);
        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: 'Catat Hutang',
        targetModule: 'Buku Hutang',
        description: `Mencatat hutang kepada "${pemberiPinjaman}" senilai ${formatRupiahServer(jumlah)}${addToCashInflow ? ' (masuk saldo kas)' : ''}`,
        req
      });

      return res.json({
        success: true,
        status: 'success',
        debt: {
          id: legacyId,
          tanggal,
          pemberiPinjaman,
          keterangan,
          jumlah,
          terbayar: 0,
          cabang: auth.cabang
        },
        saldoAkhir
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        status: 'error',
        message: err?.message || 'Gagal mencatat hutang ke MySQL.'
      });
    }
  });

  // 0k. Pay existing debt + record matching Keluar transaction atomically
  app.post('/api/debts/pay', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'manageDebts', 'Akun Anda tidak memiliki izin melakukan pembayaran hutang.'))) {
      return;
    }
    const debtId = String(req.body?.debtId || '').trim();
    const amount = Number(req.body?.amount);
    const date = normalizeSqlDate(String(req.body?.date || ''));

    if (!debtId || !Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({
        success: false,
        status: 'error',
        message: 'ID hutang dan nominal pembayaran > 0 wajib diisi.'
      });
    }

    const nowSql = formatSqlNowWib();

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const conn = await db.getConnection();
      let saldoAkhir = 0;

      try {
        await conn.beginTransaction();

        const numericId = debtId.startsWith('debt_') && /^\d+$/.test(debtId.slice(5))
          ? Number(debtId.slice(5))
          : /^\d+$/.test(debtId)
          ? Number(debtId)
          : -1;

        const [debtRows] = await conn.execute<RowDataPacket[]>(
          `SELECT id, legacy_id, pemberi_pinjaman, keterangan, jumlah_pokok, terbayar
           FROM \`debts\`
           WHERE \`cabang\` = ? AND (\`legacy_id\` = ? OR \`id\` = ?)
           LIMIT 1 FOR UPDATE`,
          [auth.cabang, debtId, numericId]
        );

        const targetDebt = debtRows[0];
        if (!targetDebt) {
          await conn.rollback();
          return res.status(404).json({
            success: false,
            status: 'error',
            message: 'Data hutang tidak ditemukan pada cabang aktif.'
          });
        }

        const jumlahPokok = Number(targetDebt.jumlah_pokok) || 0;
        const nextTerbayar = (Number(targetDebt.terbayar) || 0) + amount;
        const sisa = Math.max(0, jumlahPokok - nextTerbayar);
        const nextStatus = sisa <= 0 ? 'Lunas' : nextTerbayar > 0 ? 'Sebagian' : 'Belum Lunas';

        await conn.execute(
          `UPDATE \`debts\`
           SET \`terbayar\` = ?, \`sisa_hutang\` = ?, \`status\` = ?, \`exported_at\` = ?
           WHERE \`id\` = ?`,
          [nextTerbayar.toFixed(2), sisa.toFixed(2), nextStatus, nowSql, targetDebt.id]
        );

        const trxLegacyId = String(Date.now() + Math.floor(Math.random() * 1000));
        await conn.execute(
          `INSERT INTO \`transactions\`
           (\`legacy_id\`, \`tanggal\`, \`keterangan\`, \`jenis\`, \`nominal\`, \`cabang\`, \`is_encrypted\`, \`exported_at\`)
           VALUES (?, ?, ?, 'Keluar', ?, ?, 0, ?)`,
          [
            trxLegacyId,
            date,
            `Bayar Hutang [${String(targetDebt.pemberi_pinjaman)}]: ${String(targetDebt.keterangan || '')}`,
            amount.toFixed(2),
            auth.cabang,
            nowSql
          ]
        );

        saldoAkhir = await rebuildBranchLedger(conn, auth.cabang);
        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: 'Bayar Hutang',
        targetModule: 'Buku Hutang',
        description: `Membayar cicilan hutang senilai ${formatRupiahServer(amount)} (Saldo akhir: ${formatRupiahServer(saldoAkhir)})`,
        req
      });

      return res.json({
        success: true,
        status: 'success',
        saldoAkhir
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        status: 'error',
        message: err?.message || 'Gagal memproses pembayaran hutang ke MySQL.'
      });
    }
  });

  // 1. Check Kirimi server configuration & optional device status
  app.get('/api/kirimi/config-status', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const { userCode, secret, defaultDeviceId } = getKirimiCredentials();
    const requestedDeviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId.trim() : '';
    const activeDeviceId = requestedDeviceId || defaultDeviceId;

    if (!userCode || !secret) {
      return res.json({
        configured: false,
        hasDefaultDevice: Boolean(defaultDeviceId),
        defaultDeviceId,
        deviceStatus: null,
        message: 'KIRIMI_USER_CODE dan KIRIMI_SECRET belum dikonfigurasi di environment server.'
      });
    }

    let deviceStatus: any = null;
    if (activeDeviceId) {
      try {
        const { body } = await postToKirimi('/v1/device-status', {
          user_code: userCode,
          secret,
          device_id: activeDeviceId
        }, {}, KIRIMI_META_TIMEOUT_MS);
        deviceStatus = {
          success: Boolean(body.success),
          deviceId: activeDeviceId,
          status: (body.data && (body.data.status || body.data.connection_status)) || (body.success ? 'connected' : 'unknown'),
          connected: Boolean(
            body.success &&
            (body.data?.connected === true ||
              String(body.data?.status || '').toLowerCase() === 'connected' ||
              String(body.data?.connection_status || '').toLowerCase() === 'connected')
          ),
          message: body.message || '',
          raw: body.data || null
        };
      } catch (err: any) {
        deviceStatus = {
          success: false,
          deviceId: activeDeviceId,
          connected: false,
          status: 'unreachable',
          message: err?.message || 'Gagal memeriksa status perangkat Kirimi'
        };
      }
    }

    return res.json({
      configured: true,
      hasDefaultDevice: Boolean(defaultDeviceId),
      defaultDeviceId,
      deviceStatus
    });
  });

  // 2. List registered Kirimi QR devices (credentials stay strictly on server)
  app.get('/api/kirimi/devices', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    const { userCode, secret } = getKirimiCredentials();
    if (!userCode || !secret) {
      return res.status(503).json({
        success: false,
        code: 'KIRIMI_NOT_CONFIGURED',
        message: 'KIRIMI_USER_CODE dan KIRIMI_SECRET belum diatur di server.'
      });
    }

    try {
      const { httpStatus, body } = await postToKirimi('/v1/list-devices', {
        user_code: userCode,
        secret,
        page: 1,
        limit: 50
      }, {}, KIRIMI_META_TIMEOUT_MS);

      if (!body.success) {
        return res.status(httpStatus >= 400 ? httpStatus : 400).json({
          success: false,
          message: body.message || 'Gagal mengambil daftar perangkat Kirimi.'
        });
      }

      const rawDevices = Array.isArray(body.data)
        ? body.data
        : Array.isArray(body.data?.devices)
        ? body.data.devices
        : Array.isArray(body.data?.items)
        ? body.data.items
        : [];

      const devices = rawDevices.map((d: any) => ({
        device_id: String(d.device_id || d.id || ''),
        name: String(d.name || d.device_name || d.label || d.device_id || 'Perangkat Kirimi'),
        phone: String(d.phone || d.number || d.phone_number || ''),
        status: String(d.status || d.connection_status || 'unknown'),
        engine: String(d.engine || d.engine_version || '')
      }));

      return res.json({ success: true, devices });
    } catch (err: any) {
      return res.status(502).json({
        success: false,
        message: err?.message || 'Gagal menghubungi server Kirimi.'
      });
    }
  });

  // 3. List WABA accounts if user wants WABA template mode
  app.get('/api/kirimi/waba-accounts', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    const { userCode, secret } = getKirimiCredentials();
    if (!userCode || !secret) {
      return res.status(503).json({
        success: false,
        code: 'KIRIMI_NOT_CONFIGURED',
        message: 'KIRIMI_USER_CODE dan KIRIMI_SECRET belum diatur di server.'
      });
    }

    try {
      const { httpStatus, body } = await postToKirimi('/v1/waba/accounts', {
        user_code: userCode,
        secret
      }, {}, KIRIMI_META_TIMEOUT_MS);

      if (!body.success) {
        return res.status(httpStatus >= 400 ? httpStatus : 400).json({
          success: false,
          message: body.message || 'Gagal mengambil daftar akun WABA Kirimi.'
        });
      }

      const items = Array.isArray(body.data?.items) ? body.data.items : Array.isArray(body.data) ? body.data : [];
      return res.json({ success: true, items });
    } catch (err: any) {
      return res.status(502).json({
        success: false,
        message: err?.message || 'Gagal menghubungi server Kirimi.'
      });
    }
  });

  // 4. Per-account settings persistence (backed by MySQL user_accounts.wa_config_json + memory)
  app.get('/api/wa-settings/:accountKey', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const accountKey = String(req.params.accountKey || '').toLowerCase().slice(0, 120);
    const auth = req.auth!;
    if (!accountKey) {
      return res.status(400).json({ success: false, message: 'Account key diperlukan.' });
    }
    if (accountKey !== auth.accountKey && auth.role.toLowerCase() !== 'superadmin') {
      return res.status(403).json({ success: false, message: 'Akses pengaturan WA akun lain ditolak.' });
    }

    let settings = accountSettingsStore.get(accountKey) || null;
    if (!settings && isMysqlConfigured()) {
      try {
        await ensureMysqlSchema();
        const [rows] = await getMysqlPool().execute<RowDataPacket[]>(
          `SELECT wa_config_json FROM \`user_accounts\` WHERE \`account_key\` = ? LIMIT 1`,
          [accountKey]
        );
        if (rows[0]?.wa_config_json) {
          settings = safeJsonParse(rows[0].wa_config_json);
          if (settings) accountSettingsStore.set(accountKey, settings);
        }
      } catch {
        // Fallback to memory store
      }
    }

    return res.json({
      success: true,
      settings,
      logs: deliveryLogsStore.get(accountKey) || []
    });
  });

  app.put('/api/wa-settings/:accountKey', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const accountKey = String(req.params.accountKey || '').toLowerCase().slice(0, 120);
    const auth = req.auth!;
    if (!accountKey || !req.body || typeof req.body !== 'object') {
      return res.status(400).json({ success: false, message: 'Data pengaturan tidak valid.' });
    }
    if (accountKey !== auth.accountKey && auth.role.toLowerCase() !== 'superadmin') {
      return res.status(403).json({ success: false, message: 'Akses perubahan pengaturan WA akun lain ditolak.' });
    }

    accountSettingsStore.set(accountKey, req.body);
    if (isMysqlConfigured()) {
      try {
        await ensureMysqlSchema();
        await getMysqlPool().execute(
          `UPDATE \`user_accounts\` SET \`wa_config_json\` = ? WHERE \`account_key\` = ?`,
          [JSON.stringify(req.body), accountKey]
        );
      } catch {
        // Keep in-memory store updated even if DB update fails
      }
    }

    await recordActivityLog({
      username: auth.username,
      role: auth.role,
      cabang: auth.cabang,
      actionType: 'Update WA Setting',
      targetModule: 'Whatsapp API Setting',
      description: `Memperbarui konfigurasi notifikasi & template pesan WhatsApp (${accountKey})`,
      req
    });

    return res.json({ success: true, settings: req.body });
  });

  // 5. Send realtime mutation receipt via Kirimi WhatsApp API
  app.post('/api/kirimi/send-mutation-receipt', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const { userCode, secret, defaultDeviceId } = getKirimiCredentials();
    if (!userCode || !secret) {
      return res.status(503).json({
        success: false,
        code: 'KIRIMI_NOT_CONFIGURED',
        message: 'KIRIMI_USER_CODE dan KIRIMI_SECRET belum diatur pada Secrets / environment server.'
      });
    }

    const body = req.body || {};
    const receiversRaw: string[] = Array.isArray(body.receivers) ? body.receivers : [];
    const channel: 'qr_standard' | 'qr_fast' | 'waba' =
      body.channel === 'qr_fast' || body.channel === 'waba' ? body.channel : 'qr_standard';
    const rawDeviceId = String(body.deviceId || defaultDeviceId || '').trim();
    const deviceId = channel === 'waba'
      ? rawDeviceId
      : await resolveQrDeviceId(rawDeviceId, userCode, secret, defaultDeviceId);
    const wabaId = String(body.wabaId || '').trim();
    const wabaTemplateName = String(body.wabaTemplateName || '').trim();
    const wabaLanguage = String(body.wabaLanguage || '').trim();
    const account = {
      username: req.auth!.username,
      role: req.auth!.role,
      cabang: req.auth!.cabang
    };
    const eventType = String(body.eventType || 'create');
    const includeRunningBalance = body.includeRunningBalance !== false;
    const enableTypingEffect = body.enableTypingEffect === true;
    const mutation = body.mutation && typeof body.mutation === 'object'
      ? {
          id: body.mutation.id ? String(body.mutation.id) : undefined,
          tanggal: String(body.mutation.tanggal || ''),
          ket: String(body.mutation.ket || ''),
          jenis: String(body.mutation.jenis || 'Masuk'),
          nominal: Number(body.mutation.nominal) || 0,
          saldoSetelah: typeof body.mutation.saldoSetelah === 'number' ? body.mutation.saldoSetelah : undefined,
          count: typeof body.mutation.count === 'number' ? body.mutation.count : undefined,
          itemsSummary: Array.isArray(body.mutation.itemsSummary) ? body.mutation.itemsSummary.map(String) : undefined
        }
      : null;

    if (!mutation) {
      return res.status(400).json({ success: false, message: 'Data mutasi tidak ditemukan.' });
    }

    if (receiversRaw.length === 0) {
      return res.status(400).json({ success: false, message: 'Belum ada nomor atau ID grup WhatsApp tujuan.' });
    }

    if (receiversRaw.length > 10) {
      return res.status(400).json({ success: false, message: 'Maksimal 10 tujuan notifikasi per mutasi.' });
    }

    // Validate and normalize every receiver
    const normalizedReceivers: NormalizedReceiverResult[] = receiversRaw.map(normalizeKirimiReceiver);
    const invalidReceiver = normalizedReceivers.find((r) => !r.valid);
    if (invalidReceiver) {
      return res.status(400).json({
        success: false,
        message: invalidReceiver.error || 'Format nomor/grup WhatsApp tujuan tidak valid.'
      });
    }

    // Channel validation per Kirimi rules
    if (channel === 'waba') {
      const hasGroup = normalizedReceivers.some((r) => r.targetKind === 'group');
      if (hasGroup) {
        return res.status(400).json({
          success: false,
          message: 'Sesuai aturan Kirimi, jalur WABA / Cloud API tidak dapat mengirim ke Grup WhatsApp (@g.us). Gunakan Perangkat QR Scan.'
        });
      }
      if (!wabaId || !wabaTemplateName) {
        return res.status(400).json({
          success: false,
          message: 'Jalur WABA memerlukan waba_id dan template_name yang berstatus APPROVED.'
        });
      }
    } else if (!deviceId) {
      return res.status(400).json({
        success: false,
        code: 'DEVICE_ID_MISSING',
        message: 'Device ID Kirimi belum diatur atau tidak ada perangkat QR aktif. Pilih perangkat QR Scan atau isi KIRIMI_DEVICE_ID di server.'
      });
    }

    const accountKey = req.auth!.accountKey || `${account.username}::${account.cabang}`.toLowerCase();
    const resolvedTemplates = await resolveAccountWaTemplates(accountKey, body.templates);

    // If sending to multiple recipients via QR, verify device status first per Kirimi practical guidelines
    if (channel !== 'waba' && normalizedReceivers.length > 1) {
      try {
        const statusRes = await postToKirimi('/v1/device-status', {
          user_code: userCode,
          secret,
          device_id: deviceId
        }, {}, KIRIMI_META_TIMEOUT_MS);
        const statusLower = String(statusRes.body?.data?.status || statusRes.body?.data?.connection_status || '').toLowerCase();
        if (statusRes.body?.success === false || statusLower === 'disconnected') {
          return res.status(409).json({
            success: false,
            code: 'SESSION_NOT_CONNECTED',
            message: statusRes.body?.message || `Perangkat ${deviceId} tidak terhubung ke WhatsApp.`
          });
        }
      } catch {
        // Continue to direct send attempt if status pre-check is transient
      }
    }

    const results: any[] = [];
    let abortedDueToDisconnect = false;

    for (let idx = 0; idx < normalizedReceivers.length; idx++) {
      const target = normalizedReceivers[idx];
      if (abortedDueToDisconnect) {
        results.push({
          receiver: target.receiver,
          targetKind: target.targetKind,
          success: false,
          state: 'aborted',
          message: 'Pengiriman dihentikan karena perangkat terputus.'
        });
        continue;
      }

      const clientMsgId = sanitizeClientMsgId(
        body.clientMsgId && normalizedReceivers.length === 1
          ? String(body.clientMsgId)
          : `hb_${account.cabang}_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`
      );

      const messageText = buildMutationReceiptMessage({
        eventType,
        account,
        mutation,
        includeRunningBalance,
        refId: clientMsgId,
        templates: resolvedTemplates
      });

      try {
        if (channel === 'waba') {
          const wabaPayload: Record<string, any> = {
            user_code: userCode,
            secret,
            waba_id: wabaId,
            to: target.receiver,
            template_name: wabaTemplateName,
            variables: [
              account.cabang,
              mutation.jenis,
              formatRupiahServer(mutation.nominal),
              mutation.ket,
              mutation.tanggal,
              typeof mutation.saldoSetelah === 'number' ? formatRupiahServer(mutation.saldoSetelah) : '-'
            ]
          };
          if (wabaLanguage) {
            wabaPayload.language = wabaLanguage;
          }

          const { httpStatus, body: kirimiRes } = await postToKirimi('/v1/waba/send-message', wabaPayload);
          const ok = Boolean(kirimiRes.success);
          const deliveryStatus = (kirimiRes.data as any)?.delivery_status || (ok ? 'accepted' : 'failed');
          const messageId = (kirimiRes.data as any)?.message_id || null;

          const resultItem = {
            receiver: target.receiver,
            targetKind: target.targetKind,
            channel,
            success: ok,
            httpStatus,
            state: ok ? deliveryStatus : 'failed',
            messageId,
            clientMsgId,
            message: kirimiRes.message || (ok ? 'Diterima Meta untuk pengiriman.' : 'Gagal mengirim via WABA.')
          };
          results.push(resultItem);
          appendDeliveryLog(accountKey, {
            id: clientMsgId,
            timestamp: new Date().toISOString(),
            eventType,
            ket: mutation.ket,
            nominal: mutation.nominal,
            jenis: mutation.jenis,
            ...resultItem
          });
        } else {
          const endpoint = channel === 'qr_fast' ? '/v1/send-message-fast' : '/v1/send-message';
          const qrPayload: Record<string, any> = {
            user_code: userCode,
            secret,
            device_id: deviceId,
            receiver: target.receiver,
            message: messageText,
            clientMsgId
          };
          if (channel === 'qr_standard') {
            qrPayload.enableTypingEffect = enableTypingEffect;
          }

          const { httpStatus, body: kirimiRes } = await postToKirimi(endpoint, qrPayload, {
            'Idempotency-Key': clientMsgId
          });

          const code = (kirimiRes.data as any)?.code || kirimiRes.code || '';
          const ok = Boolean(kirimiRes.success);
          const state = ok
            ? 'sent'
            : httpStatus === 409 && code === 'DELIVERY_UNKNOWN'
            ? 'unknown'
            : httpStatus === 409 && code === 'IDEMPOTENCY_IN_PROGRESS'
            ? 'processing'
            : 'failed';

          if (code === 'SESSION_NOT_CONNECTED') {
            abortedDueToDisconnect = true;
          }

          const resultItem = {
            receiver: target.receiver,
            targetKind: target.targetKind,
            channel,
            deviceId,
            success: ok,
            httpStatus,
            code,
            state,
            messageId: (kirimiRes.data as any)?.message_id || (kirimiRes.data as any)?.msgId || null,
            clientMsgId,
            message: kirimiRes.message || (ok ? 'Bukti mutasi terkirim via Kirimi.' : 'Gagal mengirim pesan WhatsApp.')
          };
          results.push(resultItem);
          appendDeliveryLog(accountKey, {
            id: clientMsgId,
            timestamp: new Date().toISOString(),
            eventType,
            ket: mutation.ket,
            nominal: mutation.nominal,
            jenis: mutation.jenis,
            ...resultItem
          });
        }
      } catch (err: any) {
        const resultItem = {
          receiver: target.receiver,
          targetKind: target.targetKind,
          channel,
          deviceId,
          success: false,
          state: 'failed',
          clientMsgId,
          message: err?.name === 'TimeoutError'
            ? 'Timeout 120s menghubungi Kirimi. Cek status pesan menggunakan clientMsgId.'
            : err?.message || 'Koneksi ke API Kirimi gagal.'
        };
        results.push(resultItem);
        appendDeliveryLog(accountKey, {
          id: clientMsgId,
          timestamp: new Date().toISOString(),
          eventType,
          ket: mutation.ket,
          nominal: mutation.nominal,
          jenis: mutation.jenis,
          ...resultItem
        });
      }

      // Gentle spacing between multiple recipients per Kirimi guidelines
      if (idx < normalizedReceivers.length - 1 && !abortedDueToDisconnect) {
        await new Promise((r) => setTimeout(r, 800));
      }
    }

    const allSuccess = results.every((r) => r.success);
    const anySuccess = results.some((r) => r.success);
    const firstError = results.find((r) => !r.success)?.message;

    return res.status(anySuccess ? 200 : 400).json({
      success: allSuccess,
      partialSuccess: anySuccess && !allSuccess,
      message: allSuccess
        ? `Bukti mutasi WhatsApp berhasil dikirim ke ${results.length} tujuan.`
        : anySuccess
        ? `Sebagian bukti mutasi terkirim, kendala: ${firstError}`
        : firstError || 'Gagal mengirim bukti mutasi WhatsApp via Kirimi.',
      results,
      logs: deliveryLogsStore.get(accountKey) || []
    });
  });

  // 5b. Send employee payslip PDF directly via Kirimi /v1/send-message-file
  app.post('/api/kirimi/send-payslip', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const { userCode, secret, defaultDeviceId } = getKirimiCredentials();
    if (!userCode || !secret) {
      return res.status(503).json({
        success: false,
        code: 'KIRIMI_NOT_CONFIGURED',
        message: 'KIRIMI_USER_CODE dan KIRIMI_SECRET belum diatur pada Secrets / environment server.'
      });
    }

    const body = req.body || {};
    const rawReceiver = String(body.receiver || body.payslip?.noWa || '').trim();
    const normalized = normalizeKirimiReceiver(rawReceiver);
    if (!normalized.valid) {
      return res.status(400).json({
        success: false,
        message: normalized.error || 'Nomor WhatsApp karyawan tidak valid.'
      });
    }
    if (normalized.targetKind === 'group') {
      return res.status(400).json({
        success: false,
        message: 'Slip gaji pribadi harus dikirim ke nomor WhatsApp karyawan, bukan ID grup.'
      });
    }

    const pdfBase64Raw = String(body.pdfBase64 || '').trim();
    if (!pdfBase64Raw) {
      return res.status(400).json({
        success: false,
        message: 'File PDF slip gaji belum terbentuk (pdfBase64 kosong).'
      });
    }

    const cleanBase64 = pdfBase64Raw.replace(/^data:application\/pdf;base64,/i, '');
    const pdfBuffer = Buffer.from(cleanBase64, 'base64');
    if (!pdfBuffer.length) {
      return res.status(400).json({
        success: false,
        message: 'Data PDF slip gaji tidak valid.'
      });
    }

    const resolvedDeviceId = await resolveQrDeviceId(
      String(body.deviceId || ''),
      userCode,
      secret,
      defaultDeviceId
    );
    if (!resolvedDeviceId) {
      return res.status(400).json({
        success: false,
        code: 'DEVICE_ID_MISSING',
        message: 'Tidak ada perangkat Kirimi QR Scan yang aktif/terpilih untuk mengirim lampiran PDF slip gaji. Atur Device ID atau hubungkan perangkat QR Kirimi.'
      });
    }

    const account = {
      username: req.auth!.username,
      role: req.auth!.role,
      cabang: req.auth!.cabang
    };

    const p = body.payslip && typeof body.payslip === 'object' ? body.payslip : {};
    const namaKaryawan = String(p.namaKaryawan || 'Karyawan').trim();
    const jabatan = String(p.jabatan || '-').trim();
    const periode = String(p.periode || '-').trim();
    const tanggalBayar = String(p.tanggalBayar || '').trim();
    const cabang = String(p.cabang || account.cabang).trim();
    const gapok = Number(p.gapok) || 0;
    const tjJabatan = Number(p.tunjanganJabatan) || 0;
    const tjKonsumsi = Number(p.tunjanganKonsumsi) || 0;
    const bonusTarget = Number(p.bonusTarget) || 0;
    const pph21 = Number(p.potonganPph21) || 0;
    const potLain = Number(p.potonganLain) || 0;
    const totalPenghasilan = gapok + tjJabatan + tjKonsumsi + bonusTarget;
    const totalPotongan = pph21 + potLain;
    const penerimaanBersih =
      typeof p.penerimaanBersih === 'number' && !isNaN(p.penerimaanBersih)
        ? p.penerimaanBersih
        : totalPenghasilan - totalPotongan;

    const rawFileName = String(body.fileName || `Slip_Gaji_${namaKaryawan}_${periode}.pdf`).trim();
    const safeFileName = (rawFileName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_{2,}/g, '_')) || 'Slip_Gaji.pdf';
    const finalFileName = safeFileName.toLowerCase().endsWith('.pdf') ? safeFileName : `${safeFileName}.pdf`;

    const clientMsgId = sanitizeClientMsgId(
      body.clientMsgId
        ? String(body.clientMsgId)
        : `slip_${cabang}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    );

    const statusKaryawan = String(p.statusKaryawan || 'Karyawan Tetap').trim();
    const accountKey = req.auth!.accountKey || `${account.username}::${account.cabang}`.toLowerCase();
    const resolvedTemplates = await resolveAccountWaTemplates(accountKey, body.templates);
    const captionText = renderWaTemplateServer(
      resolvedTemplates.payslip || DEFAULT_SERVER_WA_TEMPLATES.payslip,
      {
        cabang,
        nama_karyawan: namaKaryawan.toUpperCase(),
        jabatan,
        status_karyawan: statusKaryawan,
        periode,
        tanggal_bayar: tanggalBayar || '-',
        gaji_pokok: formatRupiahServer(gapok),
        tunjangan_jabatan: formatRupiahServer(tjJabatan),
        tunjangan_konsumsi: formatRupiahServer(tjKonsumsi),
        bonus_target: formatRupiahServer(bonusTarget),
        total_penghasilan: formatRupiahServer(totalPenghasilan),
        potongan_pph21: formatRupiahServer(pph21),
        potongan_lain: formatRupiahServer(potLain),
        total_potongan: formatRupiahServer(totalPotongan),
        penerimaan_bersih: formatRupiahServer(penerimaanBersih),
        nama_file: finalFileName,
        ref: clientMsgId
      }
    );

    try {
      const formData = new FormData();
      formData.append('user_code', userCode);
      formData.append('secret', secret);
      formData.append('device_id', resolvedDeviceId);
      formData.append('receiver', normalized.receiver);
      formData.append('message', captionText);
      formData.append('fileName', finalFileName);
      formData.append('clientMsgId', clientMsgId);
      formData.append('file', new Blob([pdfBuffer], { type: 'application/pdf' }), finalFileName);

      const { httpStatus, body: kirimiRes } = await postMultipartToKirimi(
        '/v1/send-message-file',
        formData,
        { 'Idempotency-Key': clientMsgId }
      );

      const code = (kirimiRes.data as any)?.code || kirimiRes.code || '';
      const ok = Boolean(kirimiRes.success);
      const state = ok
        ? 'sent'
        : httpStatus === 409 && code === 'DELIVERY_UNKNOWN'
        ? 'unknown'
        : httpStatus === 409 && code === 'IDEMPOTENCY_IN_PROGRESS'
        ? 'processing'
        : 'failed';

      const logEntry = {
        id: clientMsgId,
        timestamp: new Date().toISOString(),
        eventType: 'payslip_pdf',
        ket: `Slip Gaji PDF: ${namaKaryawan} (${periode})`,
        nominal: penerimaanBersih,
        jenis: 'Gaji Karyawan',
        receiver: normalized.receiver,
        targetKind: normalized.targetKind,
        channel: 'qr_standard' as const,
        deviceId: resolvedDeviceId,
        success: ok,
        httpStatus,
        code,
        state,
        messageId: (kirimiRes.data as any)?.message_id || (kirimiRes.data as any)?.msgId || null,
        clientMsgId,
        message: kirimiRes.message || (ok ? `Slip gaji PDF terkirim ke ${namaKaryawan}.` : 'Gagal mengirim PDF slip gaji.')
      };

      appendDeliveryLog(accountKey, logEntry);

      return res.status(ok ? 200 : httpStatus >= 400 ? httpStatus : 400).json({
        success: ok,
        message: ok
          ? `Slip gaji PDF berhasil dikirim ke WhatsApp ${namaKaryawan} (${normalized.receiver}).`
          : kirimiRes.message || 'Gagal mengirim lampiran PDF slip gaji via Kirimi.',
        result: logEntry,
        logs: deliveryLogsStore.get(accountKey) || []
      });
    } catch (err: any) {
      const logEntry = {
        id: clientMsgId,
        timestamp: new Date().toISOString(),
        eventType: 'payslip_pdf',
        ket: `Slip Gaji PDF: ${namaKaryawan} (${periode})`,
        nominal: penerimaanBersih,
        jenis: 'Gaji Karyawan',
        receiver: normalized.receiver,
        targetKind: normalized.targetKind,
        channel: 'qr_standard' as const,
        deviceId: resolvedDeviceId,
        success: false,
        state: 'failed',
        clientMsgId,
        message:
          err?.name === 'TimeoutError'
            ? 'Timeout 120s mengirim PDF slip gaji ke Kirimi. Cek status pesan via clientMsgId.'
            : err?.message || 'Koneksi ke API Kirimi gagal.'
      };
      appendDeliveryLog(accountKey, logEntry);

      return res.status(502).json({
        success: false,
        message: logEntry.message,
        result: logEntry,
        logs: deliveryLogsStore.get(accountKey) || []
      });
    }
  });

  // 5c. Send PLN electricity token receipt directly via Kirimi WhatsApp API
  app.post('/api/kirimi/send-pln-token', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const { userCode, secret, defaultDeviceId } = getKirimiCredentials();
    if (!userCode || !secret) {
      return res.status(503).json({
        success: false,
        code: 'KIRIMI_NOT_CONFIGURED',
        message: 'KIRIMI_USER_CODE dan KIRIMI_SECRET belum diatur pada Secrets / environment server.'
      });
    }

    const body = req.body || {};
    const pln = body.plnDetails && typeof body.plnDetails === 'object' ? body.plnDetails : {};
    const rawReceiver = String(body.receiver || pln.noWa || '').trim();
    const normalized = normalizeKirimiReceiver(rawReceiver);
    if (!normalized.valid) {
      return res.status(400).json({
        success: false,
        message: normalized.error || 'Nomor WhatsApp penerima token PLN tidak valid.'
      });
    }

    const channel: 'qr_standard' | 'qr_fast' = body.channel === 'qr_fast' ? 'qr_fast' : 'qr_standard';
    const resolvedDeviceId = await resolveQrDeviceId(
      String(body.deviceId || ''),
      userCode,
      secret,
      defaultDeviceId
    );
    if (!resolvedDeviceId) {
      return res.status(400).json({
        success: false,
        code: 'DEVICE_ID_MISSING',
        message: 'Tidak ada perangkat Kirimi QR Scan yang aktif/terpilih untuk mengirim Token Listrik PLN.'
      });
    }

    const account = {
      username: req.auth!.username,
      role: req.auth!.role,
      cabang: req.auth!.cabang
    };
    const accountKey = req.auth!.accountKey || `${account.username}::${account.cabang}`.toLowerCase();
    const idPelanggan = String(pln.idPelanggan || '-').trim();
    const nominalToken = Number(pln.nominalToken) || Number(body.nominal) || 0;
    const tokenStroom = String(pln.tokenStroom || '-').trim();
    const statusText = String(pln.status || 'SUKSES').trim() || 'SUKSES';
    const noteText = String(pln.note || 'mohon segera input token ke kWh meter').trim();
    const tanggal = String(body.tanggal || pln.tanggal || formatSqlNowWib().slice(0, 10)).trim();
    const keterangan = String(body.keterangan || `Token Listrik PLN · IDPEL ${idPelanggan} (${statusText})`).trim();

    const clientMsgId = sanitizeClientMsgId(
      body.clientMsgId
        ? String(body.clientMsgId)
        : `pln_${account.cabang}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    );

    const resolvedTemplates = await resolveAccountWaTemplates(accountKey, body.templates);
    const messageText = renderWaTemplateServer(
      resolvedTemplates.plnToken || DEFAULT_SERVER_WA_TEMPLATES.plnToken,
      {
        cabang: account.cabang,
        status: statusText,
        tanggal,
        waktu: formatWibTimestamp(),
        id_pelanggan: idPelanggan,
        nominal: formatRupiahServer(nominalToken),
        token: tokenStroom,
        catatan: noteText,
        no_wa: normalized.receiver,
        keterangan,
        operator: `${account.username} (${account.role})`,
        ref: clientMsgId
      }
    );

    try {
      const endpoint = channel === 'qr_fast' ? '/v1/send-message-fast' : '/v1/send-message';
      const qrPayload: Record<string, any> = {
        user_code: userCode,
        secret,
        device_id: resolvedDeviceId,
        receiver: normalized.receiver,
        message: messageText,
        clientMsgId
      };
      if (channel === 'qr_standard') {
        qrPayload.enableTypingEffect = false;
      }

      const { httpStatus, body: kirimiRes } = await postToKirimi(endpoint, qrPayload, {
        'Idempotency-Key': clientMsgId
      });

      const code = (kirimiRes.data as any)?.code || kirimiRes.code || '';
      const ok = Boolean(kirimiRes.success);
      const state = ok
        ? 'sent'
        : httpStatus === 409 && code === 'DELIVERY_UNKNOWN'
        ? 'unknown'
        : httpStatus === 409 && code === 'IDEMPOTENCY_IN_PROGRESS'
        ? 'processing'
        : 'failed';

      const logEntry = {
        id: clientMsgId,
        timestamp: new Date().toISOString(),
        eventType: 'pln_token',
        ket: `Token PLN IDPEL ${idPelanggan} (${statusText})`,
        nominal: nominalToken,
        jenis: 'Kirim Token Listrik PLN',
        receiver: normalized.receiver,
        targetKind: normalized.targetKind,
        channel,
        deviceId: resolvedDeviceId,
        success: ok,
        httpStatus,
        code,
        state,
        messageId: (kirimiRes.data as any)?.message_id || (kirimiRes.data as any)?.msgId || null,
        clientMsgId,
        message:
          kirimiRes.message ||
          (ok ? `Token PLN (${idPelanggan}) terkirim ke ${normalized.receiver}.` : 'Gagal mengirim Token PLN via Kirimi.')
      };

      appendDeliveryLog(accountKey, logEntry);

      return res.status(ok ? 200 : httpStatus >= 400 ? httpStatus : 400).json({
        success: ok,
        message: ok
          ? `Token Listrik PLN untuk IDPEL ${idPelanggan} berhasil dikirim ke WhatsApp ${normalized.receiver}.`
          : kirimiRes.message || 'Gagal mengirim Token Listrik PLN via Kirimi.',
        result: logEntry,
        logs: deliveryLogsStore.get(accountKey) || []
      });
    } catch (err: any) {
      const logEntry = {
        id: clientMsgId,
        timestamp: new Date().toISOString(),
        eventType: 'pln_token',
        ket: `Token PLN IDPEL ${idPelanggan} (${statusText})`,
        nominal: nominalToken,
        jenis: 'Kirim Token Listrik PLN',
        receiver: normalized.receiver,
        targetKind: normalized.targetKind,
        channel,
        deviceId: resolvedDeviceId,
        success: false,
        state: 'failed',
        clientMsgId,
        message:
          err?.name === 'TimeoutError'
            ? 'Timeout 120s mengirim Token PLN ke Kirimi. Cek status pesan via clientMsgId.'
            : err?.message || 'Koneksi ke API Kirimi gagal.'
      };
      appendDeliveryLog(accountKey, logEntry);

      return res.status(502).json({
        success: false,
        message: logEntry.message,
        result: logEntry,
        logs: deliveryLogsStore.get(accountKey) || []
      });
    }
  });

  // 6. Check message status via clientMsgId (Kirimi /v1/message-status)
  app.post('/api/kirimi/message-status', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const { userCode, secret, defaultDeviceId } = getKirimiCredentials();
    if (!userCode || !secret) {
      return res.status(503).json({
        success: false,
        message: 'KIRIMI_USER_CODE dan KIRIMI_SECRET belum diatur di server.'
      });
    }

    const clientMsgId = String(req.body?.clientMsgId || '').trim();
    const deviceId = String(req.body?.deviceId || defaultDeviceId || '').trim();
    const accountKey = req.auth!.accountKey;

    if (!clientMsgId || !deviceId) {
      return res.status(400).json({
        success: false,
        message: 'clientMsgId dan deviceId wajib diisi untuk memeriksa status pesan.'
      });
    }

    try {
      const { httpStatus, body } = await postToKirimi('/v1/message-status', {
        user_code: userCode,
        secret,
        device_id: deviceId,
        clientMsgId
      });

      if (body.success && body.data && accountKey) {
        const logs = deliveryLogsStore.get(accountKey) || [];
        const updatedLogs = logs.map((item) =>
          item.clientMsgId === clientMsgId
            ? {
                ...item,
                state: body.data.state || item.state,
                success: body.data.state === 'sent' ? true : body.data.state === 'failed' ? false : item.success,
                messageId: body.data.message_id || item.messageId,
                deliveredAt: body.data.delivered_at || item.deliveredAt,
                readAt: body.data.read_at || item.readAt,
                message: body.data.error_message || item.message
              }
            : item
        );
        deliveryLogsStore.set(accountKey, updatedLogs);
      }

      return res.status(httpStatus >= 400 ? httpStatus : 200).json(body);
    } catch (err: any) {
      return res.status(502).json({
        success: false,
        message: err?.message || 'Gagal memeriksa status pesan di Kirimi.'
      });
    }
  });

  // ============================================================================
  // 7. ASSET BARANG (INVENTARIS PERANGKAT, FIBER OPTIK, RUSAK -> DIJUAL / MUSNAHKAN & WA PDF)
  // ============================================================================
  app.get('/api/assets', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT id, legacy_id, cabang, nama_asset, kategori, mac_address, kondisi,
                qty_terpakai, qty_belum_terpakai, harga_satuan, total_harga,
                disposal_status, disposal_nominal, disposal_date, disposal_note, catatan, created_by, updated_at
         FROM \`assets\`
         WHERE \`cabang\` = ?
         ORDER BY \`id\` DESC`,
        [req.auth!.cabang]
      );
      const [usageRows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`asset_customer_usages\`
         WHERE \`cabang\` = ?
         ORDER BY \`tanggal_pasang\` DESC, \`id\` DESC`,
        [req.auth!.cabang]
      );
      const [replacementRows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`asset_replacement_logs\`
         WHERE \`cabang\` = ?
         ORDER BY \`tanggal_ganti\` DESC, \`id\` DESC`,
        [req.auth!.cabang]
      );
      return res.json({
        success: true,
        assets: rows.map(mapAssetRow),
        usages: usageRows.map(mapAssetCustomerUsageRow),
        replacements: replacementRows.map(mapAssetReplacementRow)
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memuat data asset barang dari MySQL.'
      });
    }
  });

  app.post('/api/assets', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'manageAssets', 'Akun Anda tidak memiliki izin menambah data asset barang.'))) {
      return;
    }

    const body = req.body || {};
    const namaAsset = String(body.namaAsset || '').trim();
    const kategori = String(body.kategori || 'Perangkat Jaringan').trim() || 'Perangkat Jaringan';
    const macAddress = String(body.macAddress || '').trim();
    const kondisi: 'Normal' | 'Rusak' = body.kondisi === 'Rusak' ? 'Rusak' : 'Normal';
    const qtyTerpakai = Math.max(0, Math.floor(Number(body.qtyTerpakai) || 0));
    const qtyBelumTerpakai = Math.max(0, Math.floor(Number(body.qtyBelumTerpakai) || 0));
    const hargaSatuan = Math.max(0, Number(body.hargaSatuan) || 0);
    const catatan = String(body.catatan || '').trim();

    if (!namaAsset) {
      return res.status(400).json({ success: false, message: 'Nama asset barang wajib diisi.' });
    }
    if (qtyTerpakai + qtyBelumTerpakai <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Minimal salah satu jumlah (Asset Terpakai atau Belum Terpakai) harus lebih dari 0 PCS.'
      });
    }

    const totalHarga = (qtyTerpakai + qtyBelumTerpakai) * hargaSatuan;
    const legacyId = `ast_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const nowSql = formatSqlNowWib();

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const [insertRes] = await db.execute<ResultSetHeader>(
        `INSERT INTO \`assets\`
         (\`legacy_id\`, \`cabang\`, \`nama_asset\`, \`kategori\`, \`mac_address\`, \`kondisi\`,
          \`qty_terpakai\`, \`qty_belum_terpakai\`, \`harga_satuan\`, \`total_harga\`,
          \`disposal_status\`, \`disposal_nominal\`, \`catatan\`, \`created_by\`, \`updated_at\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Aktif', 0.00, ?, ?, ?)`,
        [
          legacyId,
          auth.cabang,
          namaAsset,
          kategori,
          macAddress || null,
          kondisi,
          qtyTerpakai,
          qtyBelumTerpakai,
          hargaSatuan.toFixed(2),
          totalHarga.toFixed(2),
          catatan || null,
          auth.username,
          nowSql
        ]
      );

      const [rows] = await db.execute<RowDataPacket[]>(`SELECT * FROM \`assets\` WHERE \`id\` = ? LIMIT 1`, [
        insertRes.insertId
      ]);

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: 'Tambah Asset Barang',
        targetModule: 'Asset Barang',
        description: `Menambah asset "${namaAsset}" (${kondisi}, ${qtyTerpakai + qtyBelumTerpakai} PCS, Total ${formatRupiahServer(totalHarga)})`,
        req
      });

      return res.json({
        success: true,
        asset: rows[0] ? mapAssetRow(rows[0]) : null
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal menyimpan data asset barang ke MySQL.'
      });
    }
  });

  app.put('/api/assets/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'manageAssets', 'Akun Anda tidak memiliki izin mengubah data asset barang.'))) {
      return;
    }

    const assetParam = String(req.params.id || '').trim();
    const numericId = assetParam.startsWith('ast_') && /^\d+$/.test(assetParam.slice(4))
      ? Number(assetParam.slice(4))
      : /^\d+$/.test(assetParam)
      ? Number(assetParam)
      : -1;

    const body = req.body || {};
    const namaAsset = String(body.namaAsset || '').trim();
    const kategori = String(body.kategori || 'Perangkat Jaringan').trim() || 'Perangkat Jaringan';
    const macAddress = String(body.macAddress || '').trim();
    const kondisi: 'Normal' | 'Rusak' = body.kondisi === 'Rusak' ? 'Rusak' : 'Normal';
    const qtyTerpakai = Math.max(0, Math.floor(Number(body.qtyTerpakai) || 0));
    const qtyBelumTerpakai = Math.max(0, Math.floor(Number(body.qtyBelumTerpakai) || 0));
    const hargaSatuan = Math.max(0, Number(body.hargaSatuan) || 0);
    const catatan = String(body.catatan || '').trim();

    if (!namaAsset) {
      return res.status(400).json({ success: false, message: 'Nama asset barang wajib diisi.' });
    }
    if (qtyTerpakai + qtyBelumTerpakai <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Total unit asset (Terpakai + Belum Terpakai) harus minimal 1 PCS.'
      });
    }

    const totalHarga = (qtyTerpakai + qtyBelumTerpakai) * hargaSatuan;
    const nowSql = formatSqlNowWib();

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const [existingRows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`assets\` WHERE \`cabang\` = ? AND (\`legacy_id\` = ? OR \`id\` = ?) LIMIT 1`,
        [auth.cabang, assetParam, numericId]
      );
      const existing = existingRows[0];
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Data asset barang tidak ditemukan.' });
      }

      // If condition switches back to Normal, reset disposal status to Aktif
      const nextDisposalStatus = kondisi === 'Normal' ? 'Aktif' : existing.disposal_status;
      const nextDisposalNominal = kondisi === 'Normal' ? 0 : Number(existing.disposal_nominal) || 0;
      const nextDisposalDate = kondisi === 'Normal' ? null : existing.disposal_date;
      const nextDisposalNote = kondisi === 'Normal' ? null : existing.disposal_note;

      await db.execute(
        `UPDATE \`assets\`
         SET \`nama_asset\` = ?, \`kategori\` = ?, \`mac_address\` = ?, \`kondisi\` = ?,
             \`qty_terpakai\` = ?, \`qty_belum_terpakai\` = ?, \`harga_satuan\` = ?, \`total_harga\` = ?,
             \`disposal_status\` = ?, \`disposal_nominal\` = ?, \`disposal_date\` = ?, \`disposal_note\` = ?,
             \`catatan\` = ?, \`updated_at\` = ?
         WHERE \`id\` = ? AND \`cabang\` = ?`,
        [
          namaAsset,
          kategori,
          macAddress || null,
          kondisi,
          qtyTerpakai,
          qtyBelumTerpakai,
          hargaSatuan.toFixed(2),
          totalHarga.toFixed(2),
          nextDisposalStatus,
          nextDisposalNominal.toFixed(2),
          nextDisposalDate,
          nextDisposalNote,
          catatan || null,
          nowSql,
          existing.id,
          auth.cabang
        ]
      );

      const [updatedRows] = await db.execute<RowDataPacket[]>(`SELECT * FROM \`assets\` WHERE \`id\` = ? LIMIT 1`, [
        existing.id
      ]);

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: 'Edit Asset Barang',
        targetModule: 'Asset Barang',
        description: `Memperbarui asset "${namaAsset}" (${kondisi}, ${qtyTerpakai + qtyBelumTerpakai} PCS, Total ${formatRupiahServer(totalHarga)})`,
        req
      });

      return res.json({
        success: true,
        asset: updatedRows[0] ? mapAssetRow(updatedRows[0]) : null
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memperbarui data asset barang di MySQL.'
      });
    }
  });

  app.post('/api/assets/:id/dispose', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'disposeAssets', 'Akun Anda tidak memiliki izin menindaklanjuti barang rusak.'))) {
      return;
    }

    const assetParam = String(req.params.id || '').trim();
    const numericId = assetParam.startsWith('ast_') && /^\d+$/.test(assetParam.slice(4))
      ? Number(assetParam.slice(4))
      : /^\d+$/.test(assetParam)
      ? Number(assetParam)
      : -1;

    const action = req.body?.action === 'Dijual' ? 'Dijual' : req.body?.action === 'Dimusnahkan' ? 'Dimusnahkan' : null;
    const nominalPenjualan = Math.max(0, Number(req.body?.nominal) || 0);
    const tanggal = normalizeSqlDate(String(req.body?.tanggal || ''));
    const disposalNote = String(req.body?.note || '').trim();

    if (!action) {
      return res.status(400).json({
        success: false,
        message: 'Pilih aksi penanganan barang rusak: Dijual atau Dimusnahkan.'
      });
    }
    if (action === 'Dijual' && (!Number.isFinite(nominalPenjualan) || nominalPenjualan <= 0)) {
      return res.status(400).json({
        success: false,
        message: 'Nominal penjualan asset rusak wajib lebih dari Rp 0 untuk masuk ke saldo kas.'
      });
    }

    const nowSql = formatSqlNowWib();

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const conn = await db.getConnection();
      let saldoAkhir: number | null = null;
      let updatedAsset: any = null;

      try {
        await conn.beginTransaction();

        const [rows] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`assets\` WHERE \`cabang\` = ? AND (\`legacy_id\` = ? OR \`id\` = ?) LIMIT 1 FOR UPDATE`,
          [auth.cabang, assetParam, numericId]
        );
        const target = rows[0];
        if (!target) {
          await conn.rollback();
          return res.status(404).json({ success: false, message: 'Data asset barang tidak ditemukan.' });
        }
        if (target.kondisi !== 'Rusak') {
          await conn.rollback();
          return res.status(400).json({
            success: false,
            message: 'Penanganan Dijual / Dimusnahkan hanya berlaku untuk asset berkondisi Rusak.'
          });
        }
        if (target.disposal_status !== 'Aktif') {
          await conn.rollback();
          return res.status(409).json({
            success: false,
            message: `Asset rusak ini sudah ditindaklanjuti (${target.disposal_status}).`
          });
        }

        const totalQty = (Number(target.qty_terpakai) || 0) + (Number(target.qty_belum_terpakai) || 0);
        const appliedNominal = action === 'Dijual' ? nominalPenjualan : 0;

        await conn.execute(
          `UPDATE \`assets\`
           SET \`disposal_status\` = ?, \`disposal_nominal\` = ?, \`disposal_date\` = ?, \`disposal_note\` = ?, \`updated_at\` = ?
           WHERE \`id\` = ?`,
          [action, appliedNominal.toFixed(2), tanggal, disposalNote || null, nowSql, target.id]
        );

        if (action === 'Dijual') {
          const trxLegacyId = String(Date.now() + Math.floor(Math.random() * 1000));
          const ket = `Penjualan Asset Rusak: ${String(target.nama_asset)} (${totalQty} PCS)${disposalNote ? ` - ${disposalNote}` : ''}`;
          await conn.execute(
            `INSERT INTO \`transactions\`
             (\`legacy_id\`, \`tanggal\`, \`keterangan\`, \`jenis\`, \`nominal\`, \`cabang\`, \`is_encrypted\`, \`exported_at\`)
             VALUES (?, ?, ?, 'Masuk', ?, ?, 0, ?)`,
            [trxLegacyId, tanggal, ket, appliedNominal.toFixed(2), auth.cabang, nowSql]
          );
          saldoAkhir = await rebuildBranchLedger(conn, auth.cabang);
        }

        const [afterRows] = await conn.execute<RowDataPacket[]>(`SELECT * FROM \`assets\` WHERE \`id\` = ? LIMIT 1`, [
          target.id
        ]);
        updatedAsset = afterRows[0] ? mapAssetRow(afterRows[0]) : null;
        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: action === 'Dijual' ? 'Jual Asset Rusak' : 'Musnahkan Asset Rusak',
        targetModule: 'Asset Barang',
        description:
          action === 'Dijual'
            ? `Menjual asset rusak "${updatedAsset?.namaAsset || assetParam}" senilai ${formatRupiahServer(nominalPenjualan)} masuk saldo kas cabang ${auth.cabang}`
            : `Memusnahkan asset rusak "${updatedAsset?.namaAsset || assetParam}" (tidak masuk saldo kas)`,
        req
      });

      return res.json({
        success: true,
        asset: updatedAsset,
        saldoAkhir
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memproses tindak lanjut asset rusak.'
      });
    }
  });

  app.delete('/api/assets/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'manageAssets', 'Akun Anda tidak memiliki izin menghapus data asset barang.'))) {
      return;
    }

    const assetParam = String(req.params.id || '').trim();
    const numericId = assetParam.startsWith('ast_') && /^\d+$/.test(assetParam.slice(4))
      ? Number(assetParam.slice(4))
      : /^\d+$/.test(assetParam)
      ? Number(assetParam)
      : -1;

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT id, nama_asset FROM \`assets\` WHERE \`cabang\` = ? AND (\`legacy_id\` = ? OR \`id\` = ?) LIMIT 1`,
        [auth.cabang, assetParam, numericId]
      );
      if (!rows[0]) {
        return res.status(404).json({ success: false, message: 'Data asset barang tidak ditemukan.' });
      }
      const [activeUsageRows] = await db.execute<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt FROM \`asset_customer_usages\`
         WHERE \`cabang\` = ? AND \`asset_id\` = ? AND \`replacement_status\` = 'Aktif'`,
        [auth.cabang, rows[0].id]
      );
      if (Number(activeUsageRows[0]?.cnt || 0) > 0) {
        return res.status(409).json({
          success: false,
          message: 'Asset ini masih terpasang aktif pada pelanggan. Lakukan pergantian atau selesaikan data pemakaian pelanggan terlebih dahulu.'
        });
      }

      await db.execute(`DELETE FROM \`assets\` WHERE \`id\` = ? AND \`cabang\` = ? LIMIT 1`, [
        rows[0].id,
        auth.cabang
      ]);

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: 'Hapus Asset Barang',
        targetModule: 'Asset Barang',
        description: `Menghapus data asset "${String(rows[0].nama_asset)}" dari cabang ${auth.cabang}`,
        req
      });

      return res.json({ success: true });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal menghapus data asset dari MySQL.'
      });
    }
  });

  // 7a-1. Assign / Pasang stok Asset Belum Terpakai ke Pelanggan (menambah Asset Terpakai & mencatat Nama Pelanggan)
  app.post('/api/assets/:id/assign-customer', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'manageAssets', 'Akun Anda tidak memiliki izin mendata pemakaian asset pelanggan.'))) {
      return;
    }

    const assetParam = String(req.params.id || '').trim();
    const numericId = assetParam.startsWith('ast_') && /^\d+$/.test(assetParam.slice(4))
      ? Number(assetParam.slice(4))
      : /^\d+$/.test(assetParam)
      ? Number(assetParam)
      : -1;

    const namaPelanggan = String(req.body?.namaPelanggan || '').trim();
    const qty = Math.floor(Number(req.body?.qty) || 1);
    const macAddress = String(req.body?.macAddress || '').trim();
    const tanggalPasang = normalizeSqlDate(String(req.body?.tanggalPasang || ''));
    const catatan = String(req.body?.catatan || '').trim();

    if (!namaPelanggan) {
      return res.status(400).json({ success: false, message: 'Nama pelanggan wajib diisi.' });
    }
    if (!Number.isFinite(qty) || qty < 1) {
      return res.status(400).json({ success: false, message: 'Jumlah unit (PCS) harus minimal 1.' });
    }

    const nowSql = formatSqlNowWib();
    const usageLegacyId = `acu_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const conn = await db.getConnection();
      let updatedAsset: any = null;
      let createdUsage: any = null;

      try {
        await conn.beginTransaction();

        const [assetRows] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`assets\` WHERE \`cabang\` = ? AND (\`legacy_id\` = ? OR \`id\` = ?) LIMIT 1 FOR UPDATE`,
          [auth.cabang, assetParam, numericId]
        );
        const target = assetRows[0];
        if (!target) {
          await conn.rollback();
          return res.status(404).json({ success: false, message: 'Data asset barang tidak ditemukan.' });
        }
        if (target.kondisi !== 'Normal') {
          await conn.rollback();
          return res.status(400).json({
            success: false,
            message: 'Hanya asset berkondisi Normal yang dapat dipasang ke pelanggan.'
          });
        }

        const currentBelum = Math.max(0, Number(target.qty_belum_terpakai) || 0);
        const currentTerpakai = Math.max(0, Number(target.qty_terpakai) || 0);
        if (currentBelum < qty) {
          await conn.rollback();
          return res.status(400).json({
            success: false,
            message: `Stok belum terpakai tidak mencukupi (tersedia ${currentBelum} PCS, diminta ${qty} PCS).`
          });
        }

        const nextTerpakai = currentTerpakai + qty;
        const nextBelum = currentBelum - qty;
        const hargaSatuan = Math.max(0, Number(target.harga_satuan) || 0);
        const totalAssetHarga = (nextTerpakai + nextBelum) * hargaSatuan;
        const totalNominalUsage = qty * hargaSatuan;

        await conn.execute(
          `UPDATE \`assets\`
           SET \`qty_terpakai\` = ?, \`qty_belum_terpakai\` = ?, \`total_harga\` = ?, \`updated_at\` = ?
           WHERE \`id\` = ?`,
          [nextTerpakai, nextBelum, totalAssetHarga.toFixed(2), nowSql, target.id]
        );

        const [insertRes] = await conn.execute<ResultSetHeader>(
          `INSERT INTO \`asset_customer_usages\`
           (\`legacy_id\`, \`cabang\`, \`asset_id\`, \`asset_legacy_id\`, \`nama_asset\`, \`nama_pelanggan\`,
            \`mac_address\`, \`qty\`, \`harga_satuan\`, \`total_nominal\`, \`tanggal_pasang\`,
            \`kondisi\`, \`replacement_status\`, \`disposal_status\`, \`disposal_nominal\`,
            \`catatan\`, \`created_by\`, \`updated_at\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Normal', 'Aktif', 'None', 0.00, ?, ?, ?)`,
          [
            usageLegacyId,
            auth.cabang,
            target.id,
            target.legacy_id || `ast_${target.id}`,
            String(target.nama_asset),
            namaPelanggan,
            macAddress || (target.mac_address ? String(target.mac_address) : null),
            qty,
            hargaSatuan.toFixed(2),
            totalNominalUsage.toFixed(2),
            tanggalPasang,
            catatan || null,
            auth.username,
            nowSql
          ]
        );

        const [afterAssetRows] = await conn.execute<RowDataPacket[]>(`SELECT * FROM \`assets\` WHERE \`id\` = ? LIMIT 1`, [
          target.id
        ]);
        const [afterUsageRows] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`asset_customer_usages\` WHERE \`id\` = ? LIMIT 1`,
          [insertRes.insertId]
        );

        updatedAsset = afterAssetRows[0] ? mapAssetRow(afterAssetRows[0]) : null;
        createdUsage = afterUsageRows[0] ? mapAssetCustomerUsageRow(afterUsageRows[0]) : null;

        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: 'Pasang Asset ke Pelanggan',
        targetModule: 'Asset Barang',
        description: `Memasang ${qty} PCS "${updatedAsset?.namaAsset || assetParam}" untuk pelanggan ${namaPelanggan}`,
        req
      });

      return res.json({
        success: true,
        asset: updatedAsset,
        usage: createdUsage
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal mencatat pemakaian asset pelanggan ke MySQL.'
      });
    }
  });

  // 7a-2. Ganti Asset Pelanggan yang Rusak dengan Asset Baru/Normal (mencatat Riwayat Pergantian & Nominal Barang Rusak)
  app.post('/api/asset-usages/:id/replace', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'manageAssets', 'Akun Anda tidak memiliki izin melakukan pergantian asset rusak pelanggan.'))) {
      return;
    }

    const usageParam = String(req.params.id || '').trim();
    const usageNumericId = usageParam.startsWith('acu_') && /^\d+$/.test(usageParam.slice(4))
      ? Number(usageParam.slice(4))
      : /^\d+$/.test(usageParam)
      ? Number(usageParam)
      : -1;

    const newAssetParam = String(req.body?.newAssetId || '').trim();
    const newAssetNumericId = newAssetParam.startsWith('ast_') && /^\d+$/.test(newAssetParam.slice(4))
      ? Number(newAssetParam.slice(4))
      : /^\d+$/.test(newAssetParam)
      ? Number(newAssetParam)
      : -1;

    const requestedQty = Math.floor(Number(req.body?.replaceQty) || 0);
    const newMacAddress = String(req.body?.newMacAddress || '').trim();
    const tanggalGanti = normalizeSqlDate(String(req.body?.tanggalGanti || ''));
    const alasan = String(req.body?.alasan || '').trim() || 'Pergantian perangkat/asset pelanggan yang rusak';

    if (!newAssetParam) {
      return res.status(400).json({
        success: false,
        message: 'Pilih asset pengganti (kondisi Normal dengan stok tersedia).'
      });
    }

    const nowSql = formatSqlNowWib();
    const replacementLegacyId = `arl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const newUsageLegacyId = `acu_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const conn = await db.getConnection();
      let replacement: any = null;
      let newUsage: any = null;
      let assetsSnapshot: any[] = [];
      let usagesSnapshot: any[] = [];
      let replacementsSnapshot: any[] = [];

      try {
        await conn.beginTransaction();

        const [oldUsageRows] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`asset_customer_usages\` WHERE \`cabang\` = ? AND (\`legacy_id\` = ? OR \`id\` = ?) LIMIT 1 FOR UPDATE`,
          [auth.cabang, usageParam, usageNumericId]
        );
        const oldUsage = oldUsageRows[0];
        if (!oldUsage) {
          await conn.rollback();
          return res.status(404).json({ success: false, message: 'Data pemakaian asset pelanggan tidak ditemukan.' });
        }
        if (oldUsage.replacement_status !== 'Aktif' || oldUsage.kondisi !== 'Normal') {
          await conn.rollback();
          return res.status(409).json({
            success: false,
            message: 'Asset pelanggan ini sudah pernah diganti atau sudah berstatus Rusak.'
          });
        }

        const oldQty = Math.max(1, Number(oldUsage.qty) || 1);
        const replaceQty = requestedQty > 0 ? requestedQty : oldQty;
        if (replaceQty < 1 || replaceQty > oldQty) {
          await conn.rollback();
          return res.status(400).json({
            success: false,
            message: `Jumlah asset yang diganti harus antara 1 s/d ${oldQty} PCS.`
          });
        }

        const [oldAssetRows] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`assets\` WHERE \`cabang\` = ? AND \`id\` = ? LIMIT 1 FOR UPDATE`,
          [auth.cabang, oldUsage.asset_id]
        );
        const oldAsset = oldAssetRows[0];

        const [newAssetRows] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`assets\` WHERE \`cabang\` = ? AND (\`legacy_id\` = ? OR \`id\` = ?) LIMIT 1 FOR UPDATE`,
          [auth.cabang, newAssetParam, newAssetNumericId]
        );
        const newAsset = newAssetRows[0];
        if (!newAsset) {
          await conn.rollback();
          return res.status(404).json({ success: false, message: 'Asset pengganti tidak ditemukan di cabang ini.' });
        }
        if (newAsset.kondisi !== 'Normal') {
          await conn.rollback();
          return res.status(400).json({ success: false, message: 'Asset pengganti harus berkondisi Normal.' });
        }
        const availBelum = Math.max(0, Number(newAsset.qty_belum_terpakai) || 0);
        if (availBelum < replaceQty) {
          await conn.rollback();
          return res.status(400).json({
            success: false,
            message: `Stok belum terpakai untuk "${newAsset.nama_asset}" hanya ${availBelum} PCS (dibutuhkan ${replaceQty} PCS).`
          });
        }

        // Update stock counters cleanly without double counting
        const isSameAsset = oldAsset && Number(oldAsset.id) === Number(newAsset.id);
        if (isSameAsset) {
          // Old broken unit leaves qty_terpakai (-replaceQty) while replacement enters qty_terpakai (+replaceQty)
          // and leaves qty_belum_terpakai (-replaceQty)
          const nextBelum = availBelum - replaceQty;
          const nextTerpakai = Math.max(0, Number(newAsset.qty_terpakai) || 0);
          const hargaNew = Math.max(0, Number(newAsset.harga_satuan) || 0);
          const nextTotalHarga = (nextTerpakai + nextBelum) * hargaNew;
          await conn.execute(
            `UPDATE \`assets\` SET \`qty_belum_terpakai\` = ?, \`total_harga\` = ?, \`updated_at\` = ? WHERE \`id\` = ?`,
            [nextBelum, nextTotalHarga.toFixed(2), nowSql, newAsset.id]
          );
        } else {
          if (oldAsset) {
            const oldTerpakaiNext = Math.max(0, (Number(oldAsset.qty_terpakai) || 0) - replaceQty);
            const oldBelum = Math.max(0, Number(oldAsset.qty_belum_terpakai) || 0);
            const hargaOld = Math.max(0, Number(oldAsset.harga_satuan) || 0);
            const oldTotalHargaNext = (oldTerpakaiNext + oldBelum) * hargaOld;
            await conn.execute(
              `UPDATE \`assets\` SET \`qty_terpakai\` = ?, \`total_harga\` = ?, \`updated_at\` = ? WHERE \`id\` = ?`,
              [oldTerpakaiNext, oldTotalHargaNext.toFixed(2), nowSql, oldAsset.id]
            );
          }

          const newTerpakaiNext = Math.max(0, Number(newAsset.qty_terpakai) || 0) + replaceQty;
          const newBelumNext = availBelum - replaceQty;
          const hargaNew = Math.max(0, Number(newAsset.harga_satuan) || 0);
          const newTotalHargaNext = (newTerpakaiNext + newBelumNext) * hargaNew;
          await conn.execute(
            `UPDATE \`assets\` SET \`qty_terpakai\` = ?, \`qty_belum_terpakai\` = ?, \`total_harga\` = ?, \`updated_at\` = ? WHERE \`id\` = ?`,
            [newTerpakaiNext, newBelumNext, newTotalHargaNext.toFixed(2), nowSql, newAsset.id]
          );
        }

        const oldHargaSatuan = Math.max(0, Number(oldUsage.harga_satuan) || 0);
        const nominalRusak = replaceQty * oldHargaSatuan;

        if (replaceQty === oldQty) {
          await conn.execute(
            `UPDATE \`asset_customer_usages\`
             SET \`kondisi\` = 'Rusak', \`replacement_status\` = 'Diganti', \`disposal_status\` = 'Menunggu', \`updated_at\` = ?
             WHERE \`id\` = ?`,
            [nowSql, oldUsage.id]
          );
        } else {
          const remainQty = oldQty - replaceQty;
          const remainNominal = remainQty * oldHargaSatuan;
          await conn.execute(
            `UPDATE \`asset_customer_usages\`
             SET \`qty\` = ?, \`total_nominal\` = ?, \`updated_at\` = ?
             WHERE \`id\` = ?`,
            [remainQty, remainNominal.toFixed(2), nowSql, oldUsage.id]
          );
        }

        const newHargaSatuan = Math.max(0, Number(newAsset.harga_satuan) || 0);
        const newUsageNominal = replaceQty * newHargaSatuan;
        const [newUsageRes] = await conn.execute<ResultSetHeader>(
          `INSERT INTO \`asset_customer_usages\`
           (\`legacy_id\`, \`cabang\`, \`asset_id\`, \`asset_legacy_id\`, \`nama_asset\`, \`nama_pelanggan\`,
            \`mac_address\`, \`qty\`, \`harga_satuan\`, \`total_nominal\`, \`tanggal_pasang\`,
            \`kondisi\`, \`replacement_status\`, \`disposal_status\`, \`disposal_nominal\`,
            \`catatan\`, \`created_by\`, \`updated_at\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Normal', 'Aktif', 'None', 0.00, ?, ?, ?)`,
          [
            newUsageLegacyId,
            auth.cabang,
            newAsset.id,
            newAsset.legacy_id || `ast_${newAsset.id}`,
            String(newAsset.nama_asset),
            String(oldUsage.nama_pelanggan),
            newMacAddress || (newAsset.mac_address ? String(newAsset.mac_address) : null),
            replaceQty,
            newHargaSatuan.toFixed(2),
            newUsageNominal.toFixed(2),
            tanggalGanti,
            `Pengganti asset rusak: ${String(oldUsage.nama_asset)}`,
            auth.username,
            nowSql
          ]
        );

        const [repRes] = await conn.execute<ResultSetHeader>(
          `INSERT INTO \`asset_replacement_logs\`
           (\`legacy_id\`, \`cabang\`, \`nama_pelanggan\`, \`old_usage_id\`, \`old_asset_id\`, \`old_nama_asset\`, \`old_mac_address\`,
            \`new_usage_id\`, \`new_asset_id\`, \`new_nama_asset\`, \`new_mac_address\`,
            \`qty\`, \`nominal_rusak\`, \`tanggal_ganti\`, \`alasan\`, \`disposal_status\`, \`disposal_nominal\`,
            \`created_by\`, \`updated_at\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Menunggu', 0.00, ?, ?)`,
          [
            replacementLegacyId,
            auth.cabang,
            String(oldUsage.nama_pelanggan),
            oldUsage.id,
            oldUsage.asset_id,
            String(oldUsage.nama_asset),
            oldUsage.mac_address || null,
            newUsageRes.insertId,
            newAsset.id,
            String(newAsset.nama_asset),
            newMacAddress || (newAsset.mac_address ? String(newAsset.mac_address) : null),
            replaceQty,
            nominalRusak.toFixed(2),
            tanggalGanti,
            alasan,
            auth.username,
            nowSql
          ]
        );

        const [repRows] = await conn.execute<RowDataPacket[]>(`SELECT * FROM \`asset_replacement_logs\` WHERE \`id\` = ? LIMIT 1`, [
          repRes.insertId
        ]);
        const [newU] = await conn.execute<RowDataPacket[]>(`SELECT * FROM \`asset_customer_usages\` WHERE \`id\` = ? LIMIT 1`, [
          newUsageRes.insertId
        ]);
        const [allAssets] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`assets\` WHERE \`cabang\` = ? ORDER BY \`id\` DESC`,
          [auth.cabang]
        );
        const [allUsages] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`asset_customer_usages\` WHERE \`cabang\` = ? ORDER BY \`tanggal_pasang\` DESC, \`id\` DESC`,
          [auth.cabang]
        );
        const [allReps] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`asset_replacement_logs\` WHERE \`cabang\` = ? ORDER BY \`tanggal_ganti\` DESC, \`id\` DESC`,
          [auth.cabang]
        );

        replacement = repRows[0] ? mapAssetReplacementRow(repRows[0]) : null;
        newUsage = newU[0] ? mapAssetCustomerUsageRow(newU[0]) : null;
        assetsSnapshot = allAssets.map(mapAssetRow);
        usagesSnapshot = allUsages.map(mapAssetCustomerUsageRow);
        replacementsSnapshot = allReps.map(mapAssetReplacementRow);

        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: 'Ganti Asset Rusak Pelanggan',
        targetModule: 'Asset Barang',
        description: `Mengganti ${replacement?.qty || 1} PCS "${replacement?.oldNamaAsset}" rusak milik ${replacement?.namaPelanggan} dengan "${replacement?.newNamaAsset}" (Nilai rusak: ${formatRupiahServer(replacement?.nominalRusak || 0)})`,
        req
      });

      return res.json({
        success: true,
        replacement,
        newUsage,
        assets: assetsSnapshot,
        usages: usagesSnapshot,
        replacements: replacementsSnapshot
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memproses pergantian asset pelanggan di MySQL.'
      });
    }
  });

  // 7a-3. Tindak Lanjut Barang Rusak dari Riwayat Pergantian Pelanggan (Dijual -> Masuk Saldo Kas, atau Dimusnahkan)
  app.post('/api/asset-replacements/:id/dispose', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'disposeAssets', 'Akun Anda tidak memiliki izin menindaklanjuti barang rusak.'))) {
      return;
    }

    const repParam = String(req.params.id || '').trim();
    const repNumericId = repParam.startsWith('arl_') && /^\d+$/.test(repParam.slice(4))
      ? Number(repParam.slice(4))
      : /^\d+$/.test(repParam)
      ? Number(repParam)
      : -1;

    const action = req.body?.action === 'Dijual' ? 'Dijual' : req.body?.action === 'Dimusnahkan' ? 'Dimusnahkan' : null;
    const nominalPenjualan = Math.max(0, Number(req.body?.nominal) || 0);
    const tanggal = normalizeSqlDate(String(req.body?.tanggal || ''));
    const disposalNote = String(req.body?.note || '').trim();

    if (!action) {
      return res.status(400).json({
        success: false,
        message: 'Pilih aksi penanganan barang rusak: Dijual atau Dimusnahkan.'
      });
    }
    if (action === 'Dijual' && (!Number.isFinite(nominalPenjualan) || nominalPenjualan <= 0)) {
      return res.status(400).json({
        success: false,
        message: 'Nominal harga jual barang rusak wajib lebih dari Rp 0 untuk masuk ke kas saldo utama.'
      });
    }

    const nowSql = formatSqlNowWib();

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const conn = await db.getConnection();
      let saldoAkhir: number | null = null;
      let updatedReplacement: any = null;

      try {
        await conn.beginTransaction();

        const [rows] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`asset_replacement_logs\` WHERE \`cabang\` = ? AND (\`legacy_id\` = ? OR \`id\` = ?) LIMIT 1 FOR UPDATE`,
          [auth.cabang, repParam, repNumericId]
        );
        const target = rows[0];
        if (!target) {
          await conn.rollback();
          return res.status(404).json({ success: false, message: 'Data riwayat asset rusak tidak ditemukan.' });
        }
        if (target.disposal_status !== 'Menunggu') {
          await conn.rollback();
          return res.status(409).json({
            success: false,
            message: `Asset rusak ini sudah ditindaklanjuti (${target.disposal_status}).`
          });
        }

        const appliedNominal = action === 'Dijual' ? nominalPenjualan : 0;

        await conn.execute(
          `UPDATE \`asset_replacement_logs\`
           SET \`disposal_status\` = ?, \`disposal_nominal\` = ?, \`disposal_date\` = ?, \`disposal_note\` = ?, \`updated_at\` = ?
           WHERE \`id\` = ?`,
          [action, appliedNominal.toFixed(2), tanggal, disposalNote || null, nowSql, target.id]
        );

        if (target.old_usage_id) {
          await conn.execute(
            `UPDATE \`asset_customer_usages\`
             SET \`disposal_status\` = ?, \`disposal_nominal\` = ?, \`disposal_date\` = ?, \`disposal_note\` = ?, \`updated_at\` = ?
             WHERE \`id\` = ? AND \`replacement_status\` = 'Diganti'`,
            [action, appliedNominal.toFixed(2), tanggal, disposalNote || null, nowSql, target.old_usage_id]
          );
        }

        if (action === 'Dijual') {
          const trxLegacyId = String(Date.now() + Math.floor(Math.random() * 1000));
          const qty = Math.max(1, Number(target.qty) || 1);
          const ket = `Penjualan Asset Rusak (${String(target.nama_pelanggan)}): ${String(target.old_nama_asset)} (${qty} PCS)${disposalNote ? ` - ${disposalNote}` : ''}`;
          await conn.execute(
            `INSERT INTO \`transactions\`
             (\`legacy_id\`, \`tanggal\`, \`keterangan\`, \`jenis\`, \`nominal\`, \`cabang\`, \`is_encrypted\`, \`exported_at\`)
             VALUES (?, ?, ?, 'Masuk', ?, ?, 0, ?)`,
            [trxLegacyId, tanggal, ket, appliedNominal.toFixed(2), auth.cabang, nowSql]
          );
          saldoAkhir = await rebuildBranchLedger(conn, auth.cabang);
        }

        const [afterRows] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`asset_replacement_logs\` WHERE \`id\` = ? LIMIT 1`,
          [target.id]
        );
        updatedReplacement = afterRows[0] ? mapAssetReplacementRow(afterRows[0]) : null;
        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: action === 'Dijual' ? 'Jual Asset Rusak Pelanggan' : 'Musnahkan Asset Rusak Pelanggan',
        targetModule: 'Asset Barang',
        description:
          action === 'Dijual'
            ? `Menjual asset rusak eks-pelanggan ${updatedReplacement?.namaPelanggan || ''} ("${updatedReplacement?.oldNamaAsset || repParam}") senilai ${formatRupiahServer(nominalPenjualan)} masuk saldo kas cabang ${auth.cabang}`
            : `Memusnahkan asset rusak eks-pelanggan ${updatedReplacement?.namaPelanggan || ''} ("${updatedReplacement?.oldNamaAsset || repParam}") (tidak masuk saldo kas)`,
        req
      });

      return res.json({
        success: true,
        replacement: updatedReplacement,
        saldoAkhir
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memproses tindak lanjut asset rusak.'
      });
    }
  });

  // 7a-4. Hapus Pelanggan Tidak Aktif dari Daftar Asset Terpakai Pelanggan (mengembalikan qty ke Belum Terpakai)
  app.delete('/api/asset-usages/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    if (!(await ensureUserActionAllowed(req, res, 'manageAssets', 'Akun Anda tidak memiliki izin menghapus data pemakaian asset pelanggan.'))) {
      return;
    }

    const usageParam = String(req.params.id || '').trim();
    const usageNumericId = usageParam.startsWith('acu_') && /^\d+$/.test(usageParam.slice(4))
      ? Number(usageParam.slice(4))
      : /^\d+$/.test(usageParam)
      ? Number(usageParam)
      : -1;

    const nowSql = formatSqlNowWib();

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const conn = await db.getConnection();
      let deletedUsage: any = null;
      let returnedQty = 0;
      let assetsSnapshot: any[] = [];
      let usagesSnapshot: any[] = [];

      try {
        await conn.beginTransaction();

        const [usageRows] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`asset_customer_usages\` WHERE \`cabang\` = ? AND (\`legacy_id\` = ? OR \`id\` = ?) LIMIT 1 FOR UPDATE`,
          [auth.cabang, usageParam, usageNumericId]
        );
        const target = usageRows[0];
        if (!target) {
          await conn.rollback();
          return res.status(404).json({ success: false, message: 'Data pemakaian asset pelanggan tidak ditemukan.' });
        }

        deletedUsage = mapAssetCustomerUsageRow(target);

        if (target.replacement_status === 'Aktif') {
          const [assetRows] = await conn.execute<RowDataPacket[]>(
            `SELECT * FROM \`assets\` WHERE \`cabang\` = ? AND \`id\` = ? LIMIT 1 FOR UPDATE`,
            [auth.cabang, target.asset_id]
          );
          const parentAsset = assetRows[0];
          if (parentAsset) {
            const qtyToReturn = Math.max(1, Number(target.qty) || 1);
            const currTerpakai = Math.max(0, Number(parentAsset.qty_terpakai) || 0);
            const actualDecrement = Math.min(currTerpakai, qtyToReturn);
            const nextTerpakai = Math.max(0, currTerpakai - actualDecrement);
            const nextBelum = Math.max(0, Number(parentAsset.qty_belum_terpakai) || 0) + qtyToReturn;
            const hargaSatuan = Math.max(0, Number(parentAsset.harga_satuan) || 0);
            const nextTotalHarga = (nextTerpakai + nextBelum) * hargaSatuan;
            returnedQty = qtyToReturn;

            await conn.execute(
              `UPDATE \`assets\`
               SET \`qty_terpakai\` = ?, \`qty_belum_terpakai\` = ?, \`total_harga\` = ?, \`updated_at\` = ?
               WHERE \`id\` = ?`,
              [nextTerpakai, nextBelum, nextTotalHarga.toFixed(2), nowSql, parentAsset.id]
            );
          }
        }

        await conn.execute(
          `UPDATE \`asset_replacement_logs\` SET \`old_usage_id\` = NULL WHERE \`cabang\` = ? AND \`old_usage_id\` = ?`,
          [auth.cabang, target.id]
        );
        await conn.execute(
          `UPDATE \`asset_replacement_logs\` SET \`new_usage_id\` = NULL WHERE \`cabang\` = ? AND \`new_usage_id\` = ?`,
          [auth.cabang, target.id]
        );

        await conn.execute(
          `DELETE FROM \`asset_customer_usages\` WHERE \`id\` = ? AND \`cabang\` = ? LIMIT 1`,
          [target.id, auth.cabang]
        );

        const [allAssets] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`assets\` WHERE \`cabang\` = ? ORDER BY \`id\` DESC`,
          [auth.cabang]
        );
        const [allUsages] = await conn.execute<RowDataPacket[]>(
          `SELECT * FROM \`asset_customer_usages\` WHERE \`cabang\` = ? ORDER BY \`tanggal_pasang\` DESC, \`id\` DESC`,
          [auth.cabang]
        );
        assetsSnapshot = allAssets.map(mapAssetRow);
        usagesSnapshot = allUsages.map(mapAssetCustomerUsageRow);

        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: 'Hapus Pelanggan Asset Non-Aktif',
        targetModule: 'Asset Barang',
        description: `Menghapus data asset pelanggan tidak aktif "${deletedUsage?.namaPelanggan}" (${deletedUsage?.qty || 1} PCS "${deletedUsage?.namaAsset}", kembali ke stok: ${returnedQty} PCS)`,
        req
      });

      return res.json({
        success: true,
        returnedQty,
        assets: assetsSnapshot,
        usages: usagesSnapshot
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal menghapus data pemakaian asset pelanggan dari MySQL.'
      });
    }
  });

  // 7b. Send Asset Barang PDF Report via Kirimi WhatsApp API (/v1/send-message-file)
  app.post('/api/kirimi/send-asset-report', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const { userCode, secret, defaultDeviceId } = getKirimiCredentials();
    if (!userCode || !secret) {
      return res.status(503).json({
        success: false,
        code: 'KIRIMI_NOT_CONFIGURED',
        message: 'KIRIMI_USER_CODE dan KIRIMI_SECRET belum diatur pada Secrets / environment server.'
      });
    }

    const body = req.body || {};
    const rawReceiver = String(body.receiver || '').trim();
    const normalized = normalizeKirimiReceiver(rawReceiver);
    if (!normalized.valid) {
      return res.status(400).json({
        success: false,
        message: normalized.error || 'Nomor atau ID grup WhatsApp tujuan tidak valid.'
      });
    }

    const pdfBase64Raw = String(body.pdfBase64 || '').trim();
    if (!pdfBase64Raw) {
      return res.status(400).json({
        success: false,
        message: 'File PDF laporan asset belum terbentuk (pdfBase64 kosong).'
      });
    }
    const cleanBase64 = pdfBase64Raw.replace(/^data:application\/pdf;base64,/i, '');
    const pdfBuffer = Buffer.from(cleanBase64, 'base64');
    if (!pdfBuffer.length) {
      return res.status(400).json({ success: false, message: 'Data PDF laporan asset tidak valid.' });
    }

    const resolvedDeviceId = await resolveQrDeviceId(
      String(body.deviceId || ''),
      userCode,
      secret,
      defaultDeviceId
    );
    if (!resolvedDeviceId) {
      return res.status(400).json({
        success: false,
        code: 'DEVICE_ID_MISSING',
        message: 'Tidak ada perangkat Kirimi QR Scan aktif untuk mengirim lampiran PDF laporan asset.'
      });
    }

    const auth = req.auth!;
    const summary = body.summary && typeof body.summary === 'object' ? body.summary : {};
    const rawFileName = String(body.fileName || `Laporan_Asset_HYPERBOOST_${auth.cabang}.pdf`).trim();
    const safeFileName = (rawFileName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_{2,}/g, '_')) || 'Laporan_Asset.pdf';
    const finalFileName = safeFileName.toLowerCase().endsWith('.pdf') ? safeFileName : `${safeFileName}.pdf`;
    const clientMsgId = sanitizeClientMsgId(
      `astpdf_${auth.cabang}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    );

    const captionLines = [
      '📦 *LAPORAN INVENTARIS ASSET BARANG*',
      `HYPERBOOST · Cabang *${auth.cabang}*`,
      '━━━━━━━━━━━━━━━━━━━━━━',
      `🕒 *Waktu Kirim:* ${formatWibTimestamp()}`,
      `📋 *Total Jenis Asset:* ${Number(summary.totalItems) || 0} Item`,
      `🔌 *Terpakai / Belum:* ${Number(summary.totalQtyTerpakai) || 0} / ${Number(summary.totalQtyBelumTerpakai) || 0} PCS`,
      `💰 *Total Nilai Asset:* *${formatRupiahServer(Number(summary.totalAssetValue) || 0)}*`,
      `⚠️ *Nominal Rusak Aktif:* ${formatRupiahServer(Number(summary.totalRusakAktifValue) || 0)}`,
      `💵 *Hasil Jual Rusak (Kas):* ${formatRupiahServer(Number(summary.totalDijualMasukKas) || 0)}`,
      '━━━━━━━━━━━━━━━━━━━━━━',
      `📎 Terlampir berkas PDF: *${finalFileName}*`,
      `👤 *Pengirim:* ${auth.username} (${auth.role})`,
      `🆔 *Ref:* ${clientMsgId}`
    ];
    const captionText = captionLines.join('\n');

    try {
      const formData = new FormData();
      formData.append('user_code', userCode);
      formData.append('secret', secret);
      formData.append('device_id', resolvedDeviceId);
      formData.append('receiver', normalized.receiver);
      formData.append('message', captionText);
      formData.append('fileName', finalFileName);
      formData.append('clientMsgId', clientMsgId);
      formData.append('file', new Blob([pdfBuffer], { type: 'application/pdf' }), finalFileName);

      const { httpStatus, body: kirimiRes } = await postMultipartToKirimi(
        '/v1/send-message-file',
        formData,
        { 'Idempotency-Key': clientMsgId }
      );

      const ok = Boolean(kirimiRes.success);
      const code = (kirimiRes.data as any)?.code || kirimiRes.code || '';
      const logEntry = {
        id: clientMsgId,
        timestamp: new Date().toISOString(),
        eventType: 'asset_report_pdf',
        ket: `Report PDF Asset Barang (${auth.cabang})`,
        nominal: Number(summary.totalAssetValue) || 0,
        jenis: 'Asset Barang',
        receiver: normalized.receiver,
        targetKind: normalized.targetKind,
        channel: 'qr_standard' as const,
        deviceId: resolvedDeviceId,
        success: ok,
        httpStatus,
        code,
        state: ok ? 'sent' : 'failed',
        messageId: (kirimiRes.data as any)?.message_id || (kirimiRes.data as any)?.msgId || null,
        clientMsgId,
        message: kirimiRes.message || (ok ? `Report PDF Asset terkirim ke ${normalized.receiver}.` : 'Gagal mengirim Report PDF Asset.')
      };

      appendDeliveryLog(auth.accountKey, logEntry);

      if (ok) {
        await recordActivityLog({
          username: auth.username,
          role: auth.role,
          cabang: auth.cabang,
          actionType: 'Kirim PDF Asset WA',
          targetModule: 'Asset Barang',
          description: `Mengirim laporan PDF asset cabang ${auth.cabang} ke WhatsApp ${normalized.receiver}`,
          req
        });
      }

      return res.status(ok ? 200 : httpStatus >= 400 ? httpStatus : 400).json({
        success: ok,
        message: ok
          ? `Laporan PDF Asset Barang berhasil dikirim ke WhatsApp ${normalized.receiver}.`
          : kirimiRes.message || 'Gagal mengirim laporan PDF Asset Barang via Kirimi.',
        result: logEntry,
        logs: deliveryLogsStore.get(auth.accountKey) || []
      });
    } catch (err: any) {
      return res.status(502).json({
        success: false,
        message: err?.message || 'Gagal menghubungi server Kirimi untuk mengirim PDF Asset.'
      });
    }
  });

  // ============================================================================
  // 8. MANAGEMENT ACCOUNT & CABANG (SUPERADMIN ONLY - EXISTING ACCOUNTS PRESERVED)
  // ============================================================================
  app.get('/api/admin/accounts', requireAuth, requireSuperadmin, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const [rows] = await db.execute<DbUserRow[]>(
        `SELECT id, account_key, username, role, cabang, default_wa_receiver, permissions_json, is_active, last_login_at, created_at
         FROM \`user_accounts\`
         ORDER BY \`cabang\` ASC, \`role\` ASC, \`username\` ASC`
      );
      const accounts = rows.map((r) => {
        const role = String(r.role || 'User');
        const permissions = resolveAccountPermissions(
          role,
          safeJsonParse<Partial<AccountPermissions>>(r.permissions_json)
        );
        return {
          id: Number(r.id),
          accountKey: String(r.account_key),
          username: String(r.username),
          role,
          cabang: String(r.cabang || 'Default'),
          defaultWaReceiver: r.default_wa_receiver ? String(r.default_wa_receiver) : '',
          permissions,
          isActive: r.is_active === null || r.is_active === undefined ? true : Boolean(Number(r.is_active)),
          lastLoginAt: r.last_login_at ? String(r.last_login_at) : null,
          createdAt: r.created_at ? String(r.created_at) : null
        };
      });
      const branches = Array.from(new Set(accounts.map((a) => a.cabang).filter(Boolean))).sort();
      return res.json({ success: true, accounts, branches });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memuat daftar akun cabang dari MySQL.'
      });
    }
  });

  app.post('/api/admin/accounts', requireAuth, requireSuperadmin, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    const body = req.body || {};
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const roleRaw = String(body.role || 'Admin').trim();
    const role =
      roleRaw === 'Superadmin' || roleRaw === 'Admin' || roleRaw === 'User' || roleRaw === 'Monitoring'
        ? roleRaw
        : null;
    const cabang = String(body.cabang || '').trim();
    const defaultWaReceiver = String(body.defaultWaReceiver || '').trim();
    const isActive = body.isActive !== false;

    if (username.length < 3 || username.length > 80) {
      return res.status(400).json({ success: false, message: 'Username minimal 3 karakter (maks. 80).' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password minimal 6 karakter.' });
    }
    if (!role) {
      return res.status(400).json({
        success: false,
        message: 'Role harus Superadmin, Admin, User, atau Monitoring.'
      });
    }
    if (!cabang || cabang.length > 100) {
      return res.status(400).json({ success: false, message: 'Nama cabang wajib diisi.' });
    }

    const accountKey = `${username}::${cabang}`.toLowerCase();
    const permissions = resolveAccountPermissions(
      role,
      body.permissions && typeof body.permissions === 'object' ? body.permissions : null
    );

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const [dupRows] = await db.execute<RowDataPacket[]>(
        `SELECT id, username, cabang FROM \`user_accounts\`
         WHERE LOWER(\`username\`) = LOWER(?) OR \`account_key\` = ? LIMIT 1`,
        [username, accountKey]
      );
      if (dupRows[0]) {
        return res.status(409).json({
          success: false,
          message: `Username "${username}" sudah digunakan di sistem (Cabang ${dupRows[0].cabang}). Gunakan username unik.`
        });
      }

      const passwordHash = hashPasswordScrypt(password);
      const nowSql = formatSqlNowWib();
      const [insertRes] = await db.execute<ResultSetHeader>(
        `INSERT INTO \`user_accounts\`
         (\`account_key\`, \`username\`, \`password_legacy\`, \`password_hash\`, \`role\`, \`cabang\`, \`default_wa_receiver\`, \`permissions_json\`, \`is_active\`, \`exported_at\`)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
        [
          accountKey,
          username,
          passwordHash,
          role,
          cabang,
          defaultWaReceiver || null,
          JSON.stringify(permissions),
          isActive ? 1 : 0,
          nowSql
        ]
      );

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: 'Buat Akun Cabang',
        targetModule: 'Management Account',
        description: `Membuat akun baru "${username}" (Role: ${role}, Cabang: ${cabang})`,
        req
      });

      return res.json({
        success: true,
        account: {
          id: insertRes.insertId,
          accountKey,
          username,
          role,
          cabang,
          defaultWaReceiver,
          permissions,
          isActive
        }
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal membuat akun cabang baru di MySQL.'
      });
    }
  });

  app.put('/api/admin/accounts/:id', requireAuth, requireSuperadmin, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    const targetId = Number(req.params.id);
    if (!Number.isFinite(targetId) || targetId <= 0) {
      return res.status(400).json({ success: false, message: 'ID akun tidak valid.' });
    }

    const body = req.body || {};
    const roleRaw = String(body.role || '').trim();
    const role =
      roleRaw === 'Superadmin' || roleRaw === 'Admin' || roleRaw === 'User' || roleRaw === 'Monitoring'
        ? roleRaw
        : null;
    const cabang = String(body.cabang || '').trim();
    const defaultWaReceiver = String(body.defaultWaReceiver || '').trim();
    const newPassword = String(body.newPassword || '');
    const isActive = typeof body.isActive === 'boolean' ? body.isActive : undefined;

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const [rows] = await db.execute<DbUserRow[]>(
        `SELECT * FROM \`user_accounts\` WHERE \`id\` = ? LIMIT 1`,
        [targetId]
      );
      const existing = rows[0];
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Akun tidak ditemukan di MySQL.' });
      }

      if (targetId === auth.userId && isActive === false) {
        return res.status(400).json({
          success: false,
          message: 'Anda tidak dapat menonaktifkan akun Superadmin yang sedang digunakan.'
        });
      }

      const nextRole = role || String(existing.role || 'User');
      const nextCabang = cabang || String(existing.cabang || 'Default');
      const nextActive =
        typeof isActive === 'boolean'
          ? isActive
          : existing.is_active === null || existing.is_active === undefined
          ? true
          : Boolean(Number(existing.is_active));
      const nextPermissions = resolveAccountPermissions(
        nextRole,
        body.permissions && typeof body.permissions === 'object'
          ? body.permissions
          : safeJsonParse<Partial<AccountPermissions>>(existing.permissions_json)
      );

      if (newPassword && newPassword.length < 6) {
        return res.status(400).json({ success: false, message: 'Password baru minimal 6 karakter.' });
      }

      if (newPassword) {
        const nextHash = hashPasswordScrypt(newPassword);
        await db.execute(
          `UPDATE \`user_accounts\`
           SET \`role\` = ?, \`cabang\` = ?, \`default_wa_receiver\` = ?, \`permissions_json\` = ?, \`is_active\` = ?, \`password_hash\` = ?, \`password_legacy\` = NULL
           WHERE \`id\` = ?`,
          [
            nextRole,
            nextCabang,
            defaultWaReceiver || null,
            JSON.stringify(nextPermissions),
            nextActive ? 1 : 0,
            nextHash,
            targetId
          ]
        );
      } else {
        await db.execute(
          `UPDATE \`user_accounts\`
           SET \`role\` = ?, \`cabang\` = ?, \`default_wa_receiver\` = ?, \`permissions_json\` = ?, \`is_active\` = ?
           WHERE \`id\` = ?`,
          [
            nextRole,
            nextCabang,
            defaultWaReceiver || null,
            JSON.stringify(nextPermissions),
            nextActive ? 1 : 0,
            targetId
          ]
        );
      }

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: 'Update Hak Akses Akun',
        targetModule: 'Management Account',
        description: `Memperbarui akun "${existing.username}" (Role: ${nextRole}, Cabang: ${nextCabang}, Status: ${nextActive ? 'Aktif' : 'Nonaktif'}${newPassword ? ', Password direset' : ''})`,
        req
      });

      return res.json({
        success: true,
        account: {
          id: targetId,
          accountKey: String(existing.account_key),
          username: String(existing.username),
          role: nextRole,
          cabang: nextCabang,
          defaultWaReceiver,
          permissions: nextPermissions,
          isActive: nextActive
        }
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memperbarui akun di MySQL.'
      });
    }
  });

  app.delete('/api/admin/accounts/:id', requireAuth, requireSuperadmin, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    const targetId = Number(req.params.id);
    if (!Number.isFinite(targetId) || targetId <= 0) {
      return res.status(400).json({ success: false, message: 'ID akun tidak valid.' });
    }
    if (targetId === auth.userId) {
      return res.status(400).json({ success: false, message: 'Tidak dapat menghapus akun yang sedang login.' });
    }

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT id, username, role, cabang FROM \`user_accounts\` WHERE \`id\` = ? LIMIT 1`,
        [targetId]
      );
      if (!rows[0]) {
        return res.status(404).json({ success: false, message: 'Akun tidak ditemukan.' });
      }
      await db.execute(`DELETE FROM \`user_accounts\` WHERE \`id\` = ? LIMIT 1`, [targetId]);

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: 'Hapus Akun Cabang',
        targetModule: 'Management Account',
        description: `Menghapus akun "${String(rows[0].username)}" (${String(rows[0].role)} - Cabang ${String(rows[0].cabang)})`,
        req
      });

      return res.json({ success: true });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal menghapus akun di MySQL.'
      });
    }
  });

  // ============================================================================
  // 9. SETTING APLIKASI (LOGO WEBSITE, LOGO ANDROID, SYNC UPDATE, LOGIN IP/DEVICE LOGS, ACTIVITY LOGS)
  // ============================================================================
  app.get('/api/app-settings/public', async (_req: Request, res: Response) => {
    const summary = await fetchAppSettingsPublicSummary();
    return res.json({ success: true, settings: summary });
  });

  app.get('/api/app-settings/logo/:kind', async (req: Request, res: Response) => {
    const kind = req.params.kind === 'android' ? 'android' : req.params.kind === 'website' ? 'website' : null;
    if (!kind) {
      return res.status(404).end();
    }
    if (!isMysqlConfigured()) {
      return res.status(404).end();
    }
    try {
      await ensureMysqlSchema();
      const dataCol = kind === 'android' ? 'android_logo_data' : 'website_logo_data';
      const mimeCol = kind === 'android' ? 'android_logo_mime' : 'website_logo_mime';
      const [rows] = await getMysqlPool().execute<RowDataPacket[]>(
        `SELECT \`${dataCol}\` AS img_data, \`${mimeCol}\` AS img_mime FROM \`app_settings\` WHERE \`id\` = 1 LIMIT 1`
      );
      const rawData = rows[0]?.img_data ? String(rows[0].img_data) : '';
      const rawMime = rows[0]?.img_mime ? String(rows[0].img_mime) : 'image/png';
      if (!rawData) {
        return res.status(404).end();
      }
      const safeMime = rawMime === 'image/jpeg' ? 'image/jpeg' : 'image/png';
      const buf = Buffer.from(rawData, 'base64');
      res.setHeader('Content-Type', safeMime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.send(buf);
    } catch {
      return res.status(404).end();
    }
  });

  app.get('/api/manifest.webmanifest', async (_req: Request, res: Response) => {
    const summary = await fetchAppSettingsPublicSummary();
    const icons = summary.hasAndroidLogo
      ? [
          {
            src: `./api/app-settings/logo/android?v=${summary.syncVersion}`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: `./api/app-settings/logo/android?v=${summary.syncVersion}`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: `./api/app-settings/logo/android?v=${summary.syncVersion}`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      : [
          { src: './pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: './pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: './pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ];

    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    return res.json({
      id: './',
      name: summary.appName || 'HYPERBOOST Finance',
      short_name: 'HYPERBOOST',
      description: 'Sistem Keuangan Modern HYPERBOOST untuk mutasi kas, hutang, gaji cabang, asset barang, dan WhatsApp realtime.',
      theme_color: '#0f172a',
      background_color: '#090d16',
      display: 'standalone',
      orientation: 'portrait-primary',
      start_url: './',
      scope: './',
      lang: 'id',
      icons
    });
  });

  app.get('/api/admin/app-settings', requireAuth, requireSuperadmin, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const settings = await fetchAppSettingsPublicSummary();

      const [loginRows] = await db.execute<RowDataPacket[]>(
        `SELECT id, username, role, cabang, ip_address, device_name, user_agent, login_status, created_at
         FROM \`user_login_logs\`
         ORDER BY \`id\` DESC
         LIMIT 150`
      );

      const [activityRows] = await db.execute<RowDataPacket[]>(
        `SELECT id, username, role, cabang, action_type, target_module, description, ip_address, device_name, created_at
         FROM \`app_activity_logs\`
         ORDER BY \`id\` DESC
         LIMIT 200`
      );

      return res.json({
        success: true,
        settings,
        loginLogs: loginRows.map((r) => ({
          id: Number(r.id),
          username: String(r.username || ''),
          role: String(r.role || ''),
          cabang: String(r.cabang || ''),
          ipAddress: String(r.ip_address || '-'),
          deviceName: String(r.device_name || '-'),
          userAgent: String(r.user_agent || ''),
          loginStatus: String(r.login_status || 'Sukses'),
          createdAt: String(r.created_at || '')
        })),
        activityLogs: activityRows.map((r) => ({
          id: Number(r.id),
          username: String(r.username || ''),
          role: String(r.role || ''),
          cabang: String(r.cabang || ''),
          actionType: String(r.action_type || ''),
          targetModule: String(r.target_module || ''),
          description: String(r.description || ''),
          ipAddress: String(r.ip_address || '-'),
          deviceName: String(r.device_name || '-'),
          createdAt: String(r.created_at || '')
        }))
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memuat pengaturan aplikasi dan log audit dari MySQL.'
      });
    }
  });

  app.post('/api/admin/app-settings/logos', requireAuth, requireSuperadmin, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    const target = req.body?.target === 'android' ? 'android' : req.body?.target === 'website' ? 'website' : null;
    const reset = Boolean(req.body?.reset);
    const dataUrl = String(req.body?.dataUrl || '');
    const appName = req.body?.appName ? String(req.body.appName).trim().slice(0, 120) : null;

    if (!target) {
      return res.status(400).json({ success: false, message: 'Target logo harus website atau android.' });
    }

    let validatedMime: string | null = null;
    let validatedBase64: string | null = null;

    if (!reset) {
      const check = validateAndDecodeImageUpload(dataUrl);
      if (!check.valid || !check.mime || !check.base64) {
        return res.status(400).json({ success: false, message: check.error || 'Format gambar tidak valid.' });
      }
      validatedMime = check.mime;
      validatedBase64 = check.base64;
    }

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();
      const nowSql = formatSqlNowWib();

      if (target === 'website') {
        await db.execute(
          `UPDATE \`app_settings\`
           SET \`website_logo_data\` = ?, \`website_logo_mime\` = ?,
               \`sync_version\` = \`sync_version\` + 1, \`updated_at\` = ?
               ${appName ? ', `app_name` = ?' : ''}
           WHERE \`id\` = 1`,
          appName
            ? [validatedBase64, validatedMime, nowSql, appName]
            : [validatedBase64, validatedMime, nowSql]
        );
      } else {
        await db.execute(
          `UPDATE \`app_settings\`
           SET \`android_logo_data\` = ?, \`android_logo_mime\` = ?,
               \`sync_version\` = \`sync_version\` + 1, \`updated_at\` = ?
           WHERE \`id\` = 1`,
          [validatedBase64, validatedMime, nowSql]
        );
      }

      const settings = await fetchAppSettingsPublicSummary();

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: reset ? `Reset Logo ${target}` : `Ubah Logo ${target}`,
        targetModule: 'Setting Aplikasi',
        description: reset
          ? `Mengembalikan logo ${target === 'website' ? 'Website' : 'Aplikasi Android'} ke default`
          : `Memperbarui logo ${target === 'website' ? 'Website' : 'Aplikasi Android'} (${validatedMime})`,
        req
      });

      return res.json({ success: true, settings });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal menyimpan logo aplikasi ke MySQL.'
      });
    }
  });

  app.post('/api/admin/app-settings/sync', requireAuth, requireSuperadmin, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    const syncNote = String(req.body?.syncNote || 'Sinkronisasi pembaruan aplikasi ke seluruh perangkat').trim().slice(0, 250);
    const appName = req.body?.appName ? String(req.body.appName).trim().slice(0, 120) : null;
    const nowSql = formatSqlNowWib();

    try {
      await ensureMysqlSchema();
      const db = getMysqlPool();

      await db.execute(
        `UPDATE \`app_settings\`
         SET \`sync_version\` = \`sync_version\` + 1,
             \`sync_note\` = ?,
             \`last_synced_by\` = ?,
             \`last_synced_at\` = ?,
             \`updated_at\` = ?
             ${appName ? ', `app_name` = ?' : ''}
         WHERE \`id\` = 1`,
        appName
          ? [syncNote, auth.username, nowSql, nowSql, appName]
          : [syncNote, auth.username, nowSql, nowSql]
      );

      const settings = await fetchAppSettingsPublicSummary();

      await recordActivityLog({
        username: auth.username,
        role: auth.role,
        cabang: auth.cabang,
        actionType: `Sync Aplikasi v${settings.syncVersion}`,
        targetModule: 'Setting Aplikasi',
        description: `Menyinkronkan pembaruan aplikasi versi v${settings.syncVersion} ke semua perangkat: "${syncNote}"`,
        req
      });

      return res.json({
        success: true,
        settings,
        message: `Pembaruan aplikasi v${settings.syncVersion} berhasil disinkronkan ke semua perangkat.`
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal menyinkronkan pembaruan aplikasi.'
      });
    }
  });

  // ============================================================================
  // 10. MONITORING REALTIME SEMUA CABANG (SUPERADMIN & MONITORING ROLE)
  // ============================================================================
  app.get('/api/monitoring/realtime', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    try {
      await ensureMysqlSchema();
      const status = await getLiveUserPermissionsAndStatus(auth.userId, auth.role);
      const isSuper = isSuperadminUser({ role: auth.role }) || isSuperadminUser({ role: status.role });
      const isMonRole = isMonitoringUser({ role: status.role });
      const hasMenuPerm = Boolean(status.permissions?.menus?.monitoring);

      if (!isSuper && (!status.found || !status.isActive || (!isMonRole && !hasMenuPerm))) {
        return res.status(403).json({
          success: false,
          message: 'Akses ditolak. Fitur Monitoring Realtime hanya tersedia untuk role Monitoring atau Superadmin.'
        });
      }

      const rawSinceTrxId = Number(req.query.sinceTrxId || 0);
      const sinceTrxId = Number.isFinite(rawSinceTrxId) && rawSinceTrxId > 0 ? Math.floor(rawSinceTrxId) : 0;
      const rawSinceActId = Number(req.query.sinceActivityId || 0);
      const sinceActivityId = Number.isFinite(rawSinceActId) && rawSinceActId > 0 ? Math.floor(rawSinceActId) : 0;

      const todayDateWib = formatSqlNowWib().slice(0, 10);
      const db = getMysqlPool();

      const [branchNameRows] = await db.execute<RowDataPacket[]>(
        `SELECT DISTINCT cabang FROM (
           SELECT cabang FROM \`user_accounts\` WHERE cabang IS NOT NULL AND TRIM(cabang) <> '' AND LOWER(TRIM(cabang)) <> 'semua cabang'
           UNION
           SELECT cabang FROM \`transactions\` WHERE cabang IS NOT NULL AND TRIM(cabang) <> ''
           UNION
           SELECT cabang FROM \`debts\` WHERE cabang IS NOT NULL AND TRIM(cabang) <> ''
           UNION
           SELECT cabang FROM \`branch_balances\` WHERE cabang IS NOT NULL AND TRIM(cabang) <> ''
         ) AS all_branches
         ORDER BY cabang ASC`
      );

      const [trxAggRows] = await db.execute<RowDataPacket[]>(
        `SELECT
           cabang,
           COALESCE(SUM(CASE WHEN jenis = 'Masuk' THEN nominal ELSE 0 END), 0) AS total_masuk,
           COALESCE(SUM(CASE WHEN jenis = 'Keluar' THEN nominal ELSE 0 END), 0) AS total_keluar_operasional,
           COALESCE(SUM(CASE WHEN jenis = 'Gaji Karyawan' THEN nominal ELSE 0 END), 0) AS total_gaji_karyawan,
           COALESCE(SUM(CASE WHEN jenis = 'Kirim Token Listrik PLN' THEN nominal ELSE 0 END), 0) AS total_token_pln,
           COALESCE(SUM(CASE WHEN jenis <> 'Masuk' THEN nominal ELSE 0 END), 0) AS total_keluar_all,
           COUNT(*) AS total_transaksi,
           COALESCE(SUM(CASE WHEN tanggal = ? AND jenis = 'Masuk' THEN nominal ELSE 0 END), 0) AS today_masuk,
           COALESCE(SUM(CASE WHEN tanggal = ? AND jenis <> 'Masuk' THEN nominal ELSE 0 END), 0) AS today_keluar,
           MAX(id) AS last_trx_id,
           MAX(DATE_FORMAT(COALESCE(created_at, exported_at), '%Y-%m-%d %H:%i:%s')) AS last_trx_at
         FROM \`transactions\`
         GROUP BY \`cabang\``,
        [todayDateWib, todayDateWib]
      );

      const [debtAggRows] = await db.execute<RowDataPacket[]>(
        `SELECT
           cabang,
           COALESCE(SUM(jumlah_pokok), 0) AS total_hutang,
           COALESCE(SUM(terbayar), 0) AS total_hutang_terbayar
         FROM \`debts\`
         GROUP BY \`cabang\``
      );

      const trxAggMap = new Map<string, RowDataPacket>();
      trxAggRows.forEach((r) => {
        trxAggMap.set(String(r.cabang || 'Default'), r);
      });

      const debtAggMap = new Map<string, RowDataPacket>();
      debtAggRows.forEach((r) => {
        debtAggMap.set(String(r.cabang || 'Default'), r);
      });

      const branches = branchNameRows
        .map((row) => {
          const cabang = String(row.cabang || 'Default').trim() || 'Default';
          const trxAgg = trxAggMap.get(cabang);
          const debtAgg = debtAggMap.get(cabang);

          const totalMasuk = Number(trxAgg?.total_masuk) || 0;
          const totalKeluarOperasional = Number(trxAgg?.total_keluar_operasional) || 0;
          const totalGajiKaryawan = Number(trxAgg?.total_gaji_karyawan) || 0;
          const totalTokenPln = Number(trxAgg?.total_token_pln) || 0;
          const totalKeluar = Number(trxAgg?.total_keluar_all) || 0;
          const saldoAkhir = totalMasuk - totalKeluar;
          const totalTransaksi = Number(trxAgg?.total_transaksi) || 0;
          const todayMasuk = Number(trxAgg?.today_masuk) || 0;
          const todayKeluar = Number(trxAgg?.today_keluar) || 0;

          const totalHutang = Number(debtAgg?.total_hutang) || 0;
          const totalHutangTerbayar = Number(debtAgg?.total_hutang_terbayar) || 0;
          const sisaHutangAktif = Math.max(0, totalHutang - totalHutangTerbayar);

          return {
            cabang,
            totalMasuk,
            totalKeluar,
            totalKeluarOperasional,
            totalGajiKaryawan,
            totalTokenPln,
            saldoAkhir,
            totalTransaksi,
            todayMasuk,
            todayKeluar,
            totalHutang,
            totalHutangTerbayar,
            sisaHutangAktif,
            lastTransactionId: Number(trxAgg?.last_trx_id) || 0,
            lastTransactionAt: trxAgg?.last_trx_at ? String(trxAgg.last_trx_at) : null
          };
        })
        .sort((a, b) => {
          if (b.lastTransactionId !== a.lastTransactionId) {
            return b.lastTransactionId - a.lastTransactionId;
          }
          return a.cabang.localeCompare(b.cabang);
        });

      const totals = branches.reduce(
        (acc, br) => {
          acc.globalSaldo += br.saldoAkhir;
          acc.globalMasuk += br.totalMasuk;
          acc.globalKeluar += br.totalKeluar;
          acc.globalTodayMasuk += br.todayMasuk;
          acc.globalTodayKeluar += br.todayKeluar;
          acc.globalTotalTransaksi += br.totalTransaksi;
          acc.globalSisaHutang += br.sisaHutangAktif;
          return acc;
        },
        {
          totalBranches: branches.length,
          globalSaldo: 0,
          globalMasuk: 0,
          globalKeluar: 0,
          globalTodayMasuk: 0,
          globalTodayKeluar: 0,
          globalTotalTransaksi: 0,
          globalSisaHutang: 0
        }
      );

      const mapMonitoringTrx = (r: RowDataPacket) => {
        const mapped = mapTransactionRow(r);
        return {
          id: Number(r.id),
          legacyId: mapped.id,
          tanggal: mapped.tanggal,
          ket: mapped.ket,
          jenis: mapped.jenis,
          nominal: mapped.nominal,
          cabang: mapped.cabang,
          createdAt: r.created_at_str ? String(r.created_at_str) : mapped.tanggal
        };
      };

      const [latestTrxRows] = await db.execute<RowDataPacket[]>(
        `SELECT id, legacy_id, tanggal, keterangan, jenis, nominal, cabang, is_encrypted, payslip_details_json, pln_details_json,
                DATE_FORMAT(COALESCE(created_at, exported_at), '%Y-%m-%d %H:%i:%s') AS created_at_str
         FROM \`transactions\`
         ORDER BY \`id\` DESC
         LIMIT 80`
      );

      const [maxTrxRows] = await db.execute<RowDataPacket[]>(
        `SELECT COALESCE(MAX(id), 0) AS max_id FROM \`transactions\``
      );
      const maxTransactionId = Number(maxTrxRows[0]?.max_id) || 0;

      let newMutations: any[] = [];
      if (sinceTrxId > 0) {
        const [newTrxRows] = await db.execute<RowDataPacket[]>(
          `SELECT id, legacy_id, tanggal, keterangan, jenis, nominal, cabang, is_encrypted, payslip_details_json, pln_details_json,
                  DATE_FORMAT(COALESCE(created_at, exported_at), '%Y-%m-%d %H:%i:%s') AS created_at_str
           FROM \`transactions\`
           WHERE \`id\` > ?
           ORDER BY \`id\` ASC
           LIMIT 50`,
          [sinceTrxId]
        );
        newMutations = newTrxRows.map(mapMonitoringTrx);
      }

      const mapMonitoringActivity = (r: RowDataPacket) => ({
        id: Number(r.id),
        username: String(r.username || ''),
        role: String(r.role || ''),
        cabang: String(r.cabang || 'Default'),
        actionType: String(r.action_type || ''),
        targetModule: String(r.target_module || ''),
        description: String(r.description || ''),
        createdAt: r.created_at_str ? String(r.created_at_str) : ''
      });

      const [latestActivityRows] = await db.execute<RowDataPacket[]>(
        `SELECT id, username, role, cabang, action_type, target_module, description,
                DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at_str
         FROM \`app_activity_logs\`
         ORDER BY \`id\` DESC
         LIMIT 40`
      );

      const [maxActRows] = await db.execute<RowDataPacket[]>(
        `SELECT COALESCE(MAX(id), 0) AS max_id FROM \`app_activity_logs\``
      );
      const maxActivityId = Number(maxActRows[0]?.max_id) || 0;

      let newActivities: any[] = [];
      if (sinceActivityId > 0) {
        const [newActRows] = await db.execute<RowDataPacket[]>(
          `SELECT id, username, role, cabang, action_type, target_module, description,
                  DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at_str
           FROM \`app_activity_logs\`
           WHERE \`id\` > ?
           ORDER BY \`id\` ASC
           LIMIT 50`,
          [sinceActivityId]
        );
        newActivities = newActRows.map(mapMonitoringActivity);
      }

      return res.json({
        success: true,
        serverTimeMs: Date.now(),
        todayDateWib,
        maxTransactionId,
        maxActivityId,
        totals,
        branches,
        mutations: latestTrxRows.map(mapMonitoringTrx),
        newMutations,
        activities: latestActivityRows.map(mapMonitoringActivity),
        newActivities
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Gagal memuat data monitoring realtime semua cabang dari MySQL.'
      });
    }
  });

  // Ensure unknown /api/* routes return JSON 404 rather than SPA HTML
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ success: false, message: 'Endpoint API tidak ditemukan.' });
  });

  // Vite dev middleware vs static production serve
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer }
      },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.endsWith('sw.js') || filePath.endsWith('registerSW.js')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        }
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`HYPERBOOST Finance server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
