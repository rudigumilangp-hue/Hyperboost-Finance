import AsyncStorage from '@react-native-async-storage/async-storage';
import type {
  MobileDebt,
  MobileEmployee,
  MobileMikrotikRealtime,
  MobilePayslipDetails,
  MobilePlnTokenDetails,
  MobileTransaction,
  MobileUser,
  TransactionJenis
} from './types';

const STORAGE_KEYS = {
  serverUrl: '@hyperboost_server_url',
  token: '@hyperboost_auth_token',
  user: '@hyperboost_user'
};

export const DEFAULT_SERVER_URL = 'https://hyperboost.my.id/keuangan';

export function normalizeBaseUrl(raw: string): string {
  return String(raw || DEFAULT_SERVER_URL)
    .trim()
    .replace(/\/+$/, '');
}

export function normalizeWaNumber(raw: string): {
  valid: boolean;
  value: string;
  error?: string;
} {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) {
    return { valid: false, value: '', error: 'Nomor WhatsApp wajib diisi.' };
  }
  let normalized = digits;
  if (normalized.startsWith('0')) {
    normalized = `62${normalized.slice(1)}`;
  } else if (normalized.startsWith('8')) {
    normalized = `62${normalized}`;
  }
  if (normalized.length < 10 || normalized.length > 15) {
    return {
      valid: false,
      value: normalized,
      error: 'Nomor WA harus 10–15 digit (contoh: 081234567890).'
    };
  }
  return { valid: true, value: normalized };
}

export async function getSavedServerUrl(): Promise<string> {
  const saved = await AsyncStorage.getItem(STORAGE_KEYS.serverUrl);
  return saved ? normalizeBaseUrl(saved) : DEFAULT_SERVER_URL;
}

export async function saveServerUrl(url: string): Promise<string> {
  const clean = normalizeBaseUrl(url);
  await AsyncStorage.setItem(STORAGE_KEYS.serverUrl, clean);
  return clean;
}

export async function getSavedSession(): Promise<{
  token: string | null;
  user: MobileUser | null;
  serverUrl: string;
}> {
  const [token, userJson, serverUrl] = await Promise.all([
    AsyncStorage.getItem(STORAGE_KEYS.token),
    AsyncStorage.getItem(STORAGE_KEYS.user),
    getSavedServerUrl()
  ]);
  let user: MobileUser | null = null;
  if (userJson) {
    try {
      user = JSON.parse(userJson) as MobileUser;
    } catch {
      user = null;
    }
  }
  return { token, user, serverUrl };
}

export async function saveSession(token: string, user: MobileUser): Promise<void> {
  await Promise.all([
    AsyncStorage.setItem(STORAGE_KEYS.token, token),
    AsyncStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user))
  ]);
}

export async function clearSession(): Promise<void> {
  await Promise.all([
    AsyncStorage.removeItem(STORAGE_KEYS.token),
    AsyncStorage.removeItem(STORAGE_KEYS.user)
  ]);
}

async function apiRequest<T = any>(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const cleanBase = normalizeBaseUrl(baseUrl);
  const cleanPath = path.replace(/^\/+/, '');
  const headers: Record<string, string> = {
    Accept: 'application/json'
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(`${cleanBase}/${cleanPath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    throw new Error(`Respons server tidak valid (HTTP ${res.status}).`);
  }

  if (res.status === 401) {
    const err: any = new Error(data?.message || 'Sesi telah berakhir. Silakan login kembali.');
    err.status = 401;
    throw err;
  }

  if (!res.ok || data?.success === false) {
    throw new Error(data?.message || `Permintaan gagal (HTTP ${res.status}).`);
  }

  return data as T;
}

export async function loginApi(baseUrl: string, username: string, password: string) {
  return apiRequest<{
    success: boolean;
    token: string;
    user: MobileUser;
    transactions: MobileTransaction[];
    employees: MobileEmployee[];
    debts: MobileDebt[];
  }>(baseUrl, 'api/auth/login', {
    method: 'POST',
    body: { username: username.trim(), password }
  });
}

export async function fetchFinanceSnapshotApi(baseUrl: string, token: string) {
  return apiRequest<{
    success: boolean;
    transactions: MobileTransaction[];
    employees: MobileEmployee[];
    debts: MobileDebt[];
  }>(baseUrl, 'api/finance/snapshot', { token });
}

export async function createTransactionApi(
  baseUrl: string,
  token: string,
  payload: {
    tanggal: string;
    ket: string;
    jenis: TransactionJenis;
    nominal: number;
    isEncrypted?: boolean;
    payslipDetails?: MobilePayslipDetails;
    sendPayslipWa?: boolean;
    updatedEmployeeWa?: { nama: string; cabang: string; noWa: string };
    plnDetails?: MobilePlnTokenDetails;
    sendPlnWa?: boolean;
  }
) {
  return apiRequest<{
    success: boolean;
    id?: string;
    saldoAkhir?: number;
    message?: string;
  }>(baseUrl, 'api/transactions', {
    method: 'POST',
    token,
    body: payload
  });
}

export async function sendPlnTokenWaApi(
  baseUrl: string,
  token: string,
  payload: {
    receiver: string;
    tanggal: string;
    keterangan: string;
    plnDetails: MobilePlnTokenDetails;
  }
) {
  return apiRequest<{
    success: boolean;
    message?: string;
  }>(baseUrl, 'api/kirimi/send-pln-token', {
    method: 'POST',
    token,
    body: {
      receiver: payload.receiver,
      channel: 'qr_standard',
      tanggal: payload.tanggal,
      keterangan: payload.keterangan,
      plnDetails: payload.plnDetails
    }
  });
}

export async function saveEmployeeApi(
  baseUrl: string,
  token: string,
  payload: {
    id?: number;
    originalNama?: string;
    nama: string;
    jabatan: string;
    noWa: string;
    status: string;
  }
) {
  return apiRequest<{
    success: boolean;
    status?: string;
    employee?: MobileEmployee;
    message?: string;
  }>(baseUrl, 'api/employees', {
    method: 'POST',
    token,
    body: payload
  });
}

export async function fetchMikrotikRealtimeApi(baseUrl: string, token: string) {
  return apiRequest<MobileMikrotikRealtime>(baseUrl, 'api/mikrotik/realtime', { token });
}

export async function toggleMikrotikRouterApi(
  baseUrl: string,
  token: string,
  routerId: number,
  isEnabled: boolean
) {
  return apiRequest<{ success: boolean; isEnabled: boolean }>(
    baseUrl,
    `api/mikrotik/routers/${routerId}/toggle`,
    {
      method: 'POST',
      token,
      body: { isEnabled }
    }
  );
}
