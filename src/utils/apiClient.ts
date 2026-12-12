const BACKEND_URL_STORAGE_KEY = 'hyperboost_api_base_url';
export const DEFAULT_ONLINE_BACKEND_URL = 'https://hyperboost.my.id/keuangan';

export function normalizeApiBaseUrl(rawUrl: string): { valid: boolean; value: string; error?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: true, value: '' };
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalHost)) {
      return {
        valid: false,
        value: trimmed,
        error: 'Gunakan protokol https:// (http:// hanya diizinkan untuk localhost).'
      };
    }

    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    const normalized = `${parsed.origin}${cleanPath === '/' ? '' : cleanPath}`;
    return { valid: true, value: normalized };
  } catch {
    return {
      valid: false,
      value: trimmed,
      error: 'Format URL server tidak valid (contoh: https://hyperboost.my.id/keuangan).'
    };
  }
}

export function isAiStudioPreviewHost(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname.toLowerCase();
  return h.endsWith('.run.app') && (h.startsWith('ais-dev-') || h.startsWith('ais-pre-'));
}

export function getSavedApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  const envBase = (import.meta as any).env?.VITE_API_BASE_URL;
  if (typeof envBase === 'string' && envBase.trim()) {
    const parsed = normalizeApiBaseUrl(envBase);
    if (parsed.valid) return parsed.value;
  }
  try {
    const stored = localStorage.getItem(BACKEND_URL_STORAGE_KEY);
    if (stored !== null) {
      const parsed = normalizeApiBaseUrl(stored);
      if (parsed.valid) return parsed.value;
    }
  } catch {
    // ignore storage access issues
  }
  return '';
}

export function saveApiBaseUrl(url: string): string {
  const parsed = normalizeApiBaseUrl(url);
  if (!parsed.valid) return '';
  try {
    if (!parsed.value) {
      localStorage.removeItem(BACKEND_URL_STORAGE_KEY);
    } else {
      localStorage.setItem(BACKEND_URL_STORAGE_KEY, parsed.value);
    }
  } catch {
    // ignore storage errors
  }
  return parsed.value;
}

export function buildApiUrl(path: string, baseOverride?: string): string {
  const cleanPath = path.replace(/^\/+/, '');
  const base = baseOverride !== undefined ? baseOverride : getSavedApiBaseUrl();
  if (!base) {
    return cleanPath;
  }
  return `${base.replace(/\/+$/, '')}/${cleanPath}`;
}
