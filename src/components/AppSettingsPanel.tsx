import React, { useEffect, useMemo, useState } from 'react';
import {
  Image as ImageIcon,
  Smartphone,
  RefreshCw,
  Upload,
  RotateCcw,
  Loader2,
  Monitor,
  Activity,
  Search,
  CheckCircle2,
  Globe
} from 'lucide-react';
import { AppActivityLogItem, AppSettingsPublic, UserLoginLogItem } from '../types';
import { buildApiUrl } from '../utils/apiClient';
import HyperboostLogo from './HyperboostLogo';

interface AppSettingsPanelProps {
  authToken: string;
  appSettings: AppSettingsPublic;
  onSettingsUpdated: (next: AppSettingsPublic) => void;
  onNotify: (title: string, message: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2MB

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.readAsDataURL(file);
  });
}

export default function AppSettingsPanel({
  authToken,
  appSettings,
  onSettingsUpdated,
  onNotify
}: AppSettingsPanelProps) {
  const [loginLogs, setLoginLogs] = useState<UserLoginLogItem[]>([]);
  const [activityLogs, setActivityLogs] = useState<AppActivityLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [appNameInput, setAppNameInput] = useState(appSettings.appName || 'HYPERBOOST Finance');
  const [syncNoteInput, setSyncNoteInput] = useState(
    appSettings.syncNote || 'Sinkronisasi pembaruan sistem & tampilan ke semua perangkat'
  );
  const [isUploadingWebsite, setIsUploadingWebsite] = useState(false);
  const [isUploadingAndroid, setIsUploadingAndroid] = useState(false);
  const [isSyncingAll, setIsSyncingAll] = useState(false);

  const [loginSearch, setLoginSearch] = useState('');
  const [activitySearch, setActivitySearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('All');

  const loadSettingsAndLogs = async () => {
    setIsLoading(true);
    try {
      const res = await fetch(buildApiUrl('api/admin/app-settings'), {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Gagal Memuat Setting', data.message || 'Tidak dapat memuat pengaturan aplikasi.', 'warning');
        return;
      }
      if (data.settings) {
        onSettingsUpdated(data.settings);
        setAppNameInput(data.settings.appName || 'HYPERBOOST Finance');
        if (data.settings.syncNote) setSyncNoteInput(data.settings.syncNote);
      }
      setLoginLogs(Array.isArray(data.loginLogs) ? data.loginLogs : []);
      setActivityLogs(Array.isArray(data.activityLogs) ? data.activityLogs : []);
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal memuat pengaturan & log.', 'warning');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadSettingsAndLogs();
  }, []);

  const handleUploadLogo = async (target: 'website' | 'android', file: File | null) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(file.type.toLowerCase())) {
      onNotify('Format Tidak Didukung', 'Logo hanya boleh berformat JPG atau PNG.', 'warning');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      onNotify('Ukuran File Terlalu Besar', 'Maksimal ukuran file logo JPG/PNG adalah 2 MB.', 'warning');
      return;
    }

    const setBusy = target === 'website' ? setIsUploadingWebsite : setIsUploadingAndroid;
    setBusy(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await fetch(buildApiUrl('api/admin/app-settings/logos'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          target,
          dataUrl,
          appName: appNameInput.trim() || 'HYPERBOOST Finance'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Upload Logo Gagal', data.message || 'Gagal menyimpan logo ke MySQL.', 'warning');
        return;
      }
      if (data.settings) onSettingsUpdated(data.settings);
      onNotify(
        target === 'website' ? 'Logo Website Diperbarui' : 'Logo Android Diperbarui',
        `Logo ${target === 'website' ? 'Website' : 'Aplikasi Android'} berhasil disimpan dan disinkronkan (v${data.settings?.syncVersion || ''}).`,
        'success'
      );
      await loadSettingsAndLogs();
    } catch (err: any) {
      onNotify('Kendala Upload Logo', err?.message || 'Gagal mengunggah gambar.', 'warning');
    } finally {
      setBusy(false);
    }
  };

  const handleResetLogo = async (target: 'website' | 'android') => {
    const setBusy = target === 'website' ? setIsUploadingWebsite : setIsUploadingAndroid;
    setBusy(true);
    try {
      const res = await fetch(buildApiUrl('api/admin/app-settings/logos'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          target,
          reset: true,
          appName: appNameInput.trim() || 'HYPERBOOST Finance'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Reset Logo Gagal', data.message || 'Gagal mereset logo.', 'warning');
        return;
      }
      if (data.settings) onSettingsUpdated(data.settings);
      onNotify(
        'Logo Dikembalikan Default',
        `Logo ${target === 'website' ? 'Website' : 'Aplikasi Android'} dikembalikan ke bawaan.`,
        'info'
      );
      await loadSettingsAndLogs();
    } catch (err: any) {
      onNotify('Kendala Reset', err?.message || 'Gagal menghubungi server.', 'warning');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncToAllDevices = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSyncingAll(true);
    try {
      const res = await fetch(buildApiUrl('api/admin/app-settings/sync'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          syncNote: syncNoteInput.trim() || 'Pembaruan aplikasi disinkronkan ke seluruh perangkat',
          appName: appNameInput.trim() || 'HYPERBOOST Finance'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Sync Pembaruan Gagal', data.message || 'Gagal memicu sinkronisasi perangkat.', 'warning');
        return;
      }
      if (data.settings) onSettingsUpdated(data.settings);
      onNotify(
        'Sync Pembaruan Terkirim',
        data.message || `Semua perangkat aktif otomatis memperbarui ke versi v${data.settings?.syncVersion}.`,
        'success'
      );
      await loadSettingsAndLogs();
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal memicu sync pembaruan.', 'warning');
    } finally {
      setIsSyncingAll(false);
    }
  };

  const websitePreviewUrl =
    appSettings.hasWebsiteLogo && appSettings.websiteLogoUrl
      ? buildApiUrl(appSettings.websiteLogoUrl.replace(/^\/+/, ''))
      : null;

  const androidPreviewUrl =
    appSettings.hasAndroidLogo && appSettings.androidLogoUrl
      ? buildApiUrl(appSettings.androidLogoUrl.replace(/^\/+/, ''))
      : './pwa-192x192.png';

  const filteredLoginLogs = useMemo(() => {
    if (!loginSearch.trim()) return loginLogs;
    const q = loginSearch.toLowerCase();
    return loginLogs.filter(
      (l) =>
        l.username.toLowerCase().includes(q) ||
        l.cabang.toLowerCase().includes(q) ||
        l.ipAddress.toLowerCase().includes(q) ||
        l.deviceName.toLowerCase().includes(q)
    );
  }, [loginLogs, loginSearch]);

  const availableModules = useMemo(() => {
    return Array.from(new Set(activityLogs.map((a) => a.targetModule).filter(Boolean))).sort();
  }, [activityLogs]);

  const filteredActivityLogs = useMemo(() => {
    return activityLogs.filter((item) => {
      if (moduleFilter !== 'All' && item.targetModule !== moduleFilter) return false;
      if (activitySearch.trim() !== '') {
        const q = activitySearch.toLowerCase();
        if (
          !item.username.toLowerCase().includes(q) &&
          !item.cabang.toLowerCase().includes(q) &&
          !item.actionType.toLowerCase().includes(q) &&
          !item.description.toLowerCase().includes(q) &&
          !item.ipAddress.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [activityLogs, moduleFilter, activitySearch]);

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Row 1: Logo Website & Logo Aplikasi Android + Sync Pembaruan */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Branding Website & Android */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#5b16f5] dark:text-indigo-400" />
              <span>Branding Logo Website &amp; Aplikasi Android</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Unggah file format <strong>JPG / PNG</strong> (maks. 2 MB). Perubahan otomatis mengganti ikon web &amp; PWA Android.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Website Logo Card */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-blue-600" />
                  <span>Logo Website</span>
                </span>
                <span className="text-[11px] font-semibold text-slate-500">JPG / PNG</span>
              </div>

              <div className="h-20 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-center justify-center p-2 overflow-hidden">
                <HyperboostLogo size="md" customLogoUrl={websitePreviewUrl} alt={appNameInput} />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex-1 min-h-[36px] px-3 py-1.5 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
                  {isUploadingWebsite ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>Ubah Logo Web</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg"
                    className="hidden"
                    disabled={isUploadingWebsite}
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      void handleUploadLogo('website', f);
                      e.target.value = '';
                    }}
                  />
                </label>

                {appSettings.hasWebsiteLogo && (
                  <button
                    type="button"
                    disabled={isUploadingWebsite}
                    onClick={() => void handleResetLogo('website')}
                    title="Reset ke logo default"
                    className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Default</span>
                  </button>
                )}
              </div>
            </div>

            {/* Android App Logo Card */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Logo Aplikasi Android</span>
                </span>
                <span className="text-[11px] font-semibold text-slate-500">Icon PWA</span>
              </div>

              <div className="h-20 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-center justify-center p-2">
                <img
                  src={androidPreviewUrl}
                  alt="Icon Aplikasi Android"
                  className="w-14 h-14 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shadow-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex-1 min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
                  {isUploadingAndroid ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>Ubah Logo Android</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg"
                    className="hidden"
                    disabled={isUploadingAndroid}
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      void handleUploadLogo('android', f);
                      e.target.value = '';
                    }}
                  />
                </label>

                {appSettings.hasAndroidLogo && (
                  <button
                    type="button"
                    disabled={isUploadingAndroid}
                    onClick={() => void handleResetLogo('android')}
                    title="Reset ke icon Android default"
                    className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Default</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Sync Pembaruan ke Semua Perangkat */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs p-5 sm:p-6 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-[#5b16f5] dark:text-indigo-400" />
                  <span>Sync Pembaruan Aplikasi</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Dorong pembaruan data, logo, &amp; cache ke seluruh browser / HP Android aktif.
                </p>
              </div>
              <span className="font-mono text-xs font-extrabold text-[#5b16f5] dark:text-indigo-400 tabular-nums">
                v{appSettings.syncVersion}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
              <p className="text-slate-600 dark:text-slate-300">
                <strong>Sinkron Terakhir:</strong> {appSettings.lastSyncedAt || 'Belum pernah disinkron manual'}
              </p>
              <p className="text-slate-600 dark:text-slate-300">
                <strong>Oleh Akun:</strong> {appSettings.lastSyncedBy || '-'}
              </p>
            </div>

            <form onSubmit={handleSyncToAllDevices} className="space-y-3 text-xs">
              <div className="space-y-1">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Nama Aplikasi (Web &amp; Android)
                </label>
                <input
                  type="text"
                  value={appNameInput}
                  onChange={(e) => setAppNameInput(e.target.value)}
                  className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl font-semibold text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Catatan Pembaruan (Ditampilkan ke Perangkat)
                </label>
                <input
                  type="text"
                  value={syncNoteInput}
                  onChange={(e) => setSyncNoteInput(e.target.value)}
                  placeholder="Contoh: Pembaruan logo & sinkronisasi data terbaru"
                  className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl text-slate-900 dark:text-slate-100"
                />
              </div>

              <button
                type="submit"
                disabled={isSyncingAll}
                className="w-full min-h-[42px] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-[#5b16f5] hover:bg-slate-800 dark:hover:bg-[#4c13e3] text-white font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isSyncingAll ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>Sync Pembaruan ke Semua Perangkat</span>
              </button>
            </form>
          </div>
        </section>
      </div>

      {/* Row 2: Log User Login Aplikasi (IP Address & Nama Device) */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Monitor className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Log User Login Aplikasi (IP Address &amp; Nama Device)</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Riwayat autentikasi lengkap beserta alamat IP client, sistem operasi, browser, dan status login.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Cari user, IP, device..."
                value={loginSearch}
                onChange={(e) => setLoginSearch(e.target.value)}
                className="w-full min-h-[36px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 pl-8 pr-3 py-1.5 rounded-xl text-xs text-slate-800 dark:text-slate-200"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadSettingsAndLogs()}
              disabled={isLoading}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[760px]">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4 pl-6 font-semibold">Waktu (WIB)</th>
                <th className="py-3 px-3 font-semibold">Username</th>
                <th className="py-3 px-3 font-semibold">Role / Cabang</th>
                <th className="py-3 px-3 font-semibold">Alamat IP</th>
                <th className="py-3 px-3 font-semibold">Nama Device</th>
                <th className="py-3 px-4 pr-6 font-semibold text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    Memuat log login aplikasi...
                  </td>
                </tr>
              ) : filteredLoginLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    Belum ada log login tercatat.
                  </td>
                </tr>
              ) : (
                filteredLoginLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-950/40">
                    <td className="py-3 px-4 pl-6 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {log.createdAt}
                    </td>
                    <td className="py-3 px-3 font-bold text-slate-900 dark:text-slate-100">{log.username}</td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                      {log.role} · {log.cabang}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {log.ipAddress}
                    </td>
                    <td className="py-3 px-3 text-slate-700 dark:text-slate-300 font-medium">
                      {log.deviceName}
                    </td>
                    <td className="py-3 px-4 pr-6 text-right font-semibold whitespace-nowrap">
                      <span
                        className={
                          log.loginStatus.toLowerCase().includes('sukses')
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {log.loginStatus}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Row 3: Log Update Pembaruan & Aktivitas Semua Akun */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Log Update Pembaruan &amp; Aktivitas Semua Akun</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Jejak aktivitas pembaruan data, mutasi kas, hutang, asset, manajemen akun, dan pengaturan aplikasi seluruh cabang.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Cari aktivitas, akun, cabang..."
                value={activitySearch}
                onChange={(e) => setActivitySearch(e.target.value)}
                className="w-full min-h-[36px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 pl-8 pr-3 py-1.5 rounded-xl text-xs text-slate-800 dark:text-slate-200"
              />
            </div>

            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="min-h-[36px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <option value="All">Semua Modul</option>
              {availableModules.map((mod) => (
                <option key={mod} value={mod}>
                  {mod}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[28rem] overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[820px]">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4 pl-6 font-semibold">Waktu (WIB)</th>
                <th className="py-3 px-3 font-semibold">Akun &amp; Cabang</th>
                <th className="py-3 px-3 font-semibold">Modul</th>
                <th className="py-3 px-3 font-semibold">Aksi</th>
                <th className="py-3 px-3 font-semibold">Deskripsi Pembaruan</th>
                <th className="py-3 px-4 pr-6 font-semibold text-right">IP &amp; Device</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    Memuat log aktivitas seluruh akun...
                  </td>
                </tr>
              ) : filteredActivityLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    Belum ada log aktivitas tercatat.
                  </td>
                </tr>
              ) : (
                filteredActivityLogs.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-950/40">
                    <td className="py-3 px-4 pl-6 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {item.createdAt}
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-bold text-slate-900 dark:text-slate-100">
                        {item.username} ({item.role})
                      </p>
                      <p className="text-[11px] text-slate-400">Cabang {item.cabang}</p>
                    </td>
                    <td className="py-3 px-3 font-semibold text-[#5b16f5] dark:text-indigo-400 whitespace-nowrap">
                      {item.targetModule}
                    </td>
                    <td className="py-3 px-3 font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {item.actionType}
                    </td>
                    <td className="py-3 px-3 text-slate-700 dark:text-slate-300 max-w-md">
                      {item.description}
                    </td>
                    <td className="py-3 px-4 pr-6 text-right font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      <div>{item.ipAddress}</div>
                      <div className="font-sans">{item.deviceName}</div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
