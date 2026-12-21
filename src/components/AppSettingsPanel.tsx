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
  Globe,
  Server,
  Rocket,
  Download,
  Terminal,
  AlertTriangle,
  KeyRound,
  BookOpen
} from 'lucide-react';
import { AppActivityLogItem, AppSettingsPublic, UserLoginLogItem } from '../types';
import {
  buildApiUrl,
  DEFAULT_ONLINE_BACKEND_URL,
  getSavedApiBaseUrl,
  isAiStudioPreviewHost,
  normalizeApiBaseUrl
} from '../utils/apiClient';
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

  // Direct Deploy / Push Sync ke Server Debian states
  const isFromAiStudio = useMemo(() => isAiStudioPreviewHost(), []);
  const [debianTargetUrl, setDebianTargetUrl] = useState<string>(
    () => getSavedApiBaseUrl() || DEFAULT_ONLINE_BACKEND_URL
  );
  const [deploySecretInput, setDeploySecretInput] = useState('');
  const [deployNoteInput, setDeployNoteInput] = useState(
    'Update pembaruan aplikasi dari Google AI Studio'
  );
  const [autoRestartDebian, setAutoRestartDebian] = useState(true);
  const [isCheckingTarget, setIsCheckingTarget] = useState(false);
  const [targetDeployInfo, setTargetDeployInfo] = useState<{
    checked: boolean;
    ready: boolean;
    message: string;
    cwd?: string;
    pm2Managed?: boolean;
    nodeEnv?: string;
    deploySecretRequired?: boolean;
  } | null>(null);
  const [isPushingDeploy, setIsPushingDeploy] = useState(false);
  const [deployProgressPct, setDeployProgressPct] = useState(0);
  const [deployStageText, setDeployStageText] = useState('');
  const [deployErrorMsg, setDeployErrorMsg] = useState('');
  const [deployResultLogs, setDeployResultLogs] = useState<string[]>([]);
  const [isDownloadingArchive, setIsDownloadingArchive] = useState(false);
  const [showDeployGuide, setShowDeployGuide] = useState(false);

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

  const getSourceEndpointUrl = (apiSubPath: string) => {
    const clean = apiSubPath.replace(/^\/+/, '');
    if (isFromAiStudio && typeof window !== 'undefined') {
      return `${window.location.origin}/${clean}`;
    }
    return buildApiUrl(clean);
  };

  const parseDeployJsonSafely = async (res: Response, stageLabel: string) => {
    const rawText = await res.text();
    let data: any = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = null;
    }
    if (!data || typeof data !== 'object') {
      const looksHtml = /^\s*</.test(rawText);
      if (res.status === 404) {
        return {
          ok: false,
          status: 404,
          data: null,
          error:
            `Endpoint Push Sync belum ditemukan di server target (HTTP 404 saat ${stageLabel}). Pastikan paket .tar.gz terbaru sudah diekstrak 1x di server Debian lalu jalankan npm run build & restart PM2.`
        };
      }
      if (res.status === 502 || res.status === 504) {
        return {
          ok: false,
          status: res.status,
          data: null,
          error: `Server proxy Debian mengembalikan HTTP ${res.status} saat ${stageLabel}. Pastikan proses Node.js / PM2 sedang aktif di port 3000.`
        };
      }
      if (looksHtml) {
        return {
          ok: false,
          status: res.status,
          data: null,
          error: `Server mengembalikan halaman HTML, bukan API JSON (HTTP ${res.status} saat ${stageLabel}). Periksa konfigurasi Nginx /api proxy atau pastikan URL Target benar.`
        };
      }
      return {
        ok: false,
        status: res.status,
        data: null,
        error: `Respons server tidak valid (HTTP ${res.status} saat ${stageLabel}).`
      };
    }
    return {
      ok: res.ok && data.success !== false,
      status: res.status,
      data,
      error: data.message || (res.ok ? '' : `HTTP ${res.status} saat ${stageLabel}`)
    };
  };

  const handleCheckDebianTarget = async () => {
    const parsedTarget = normalizeApiBaseUrl(debianTargetUrl);
    if (!parsedTarget.valid || !parsedTarget.value) {
      onNotify('URL Server Tidak Valid', parsedTarget.error || 'Masukkan URL server Debian.', 'warning');
      return;
    }

    setIsCheckingTarget(true);
    setTargetDeployInfo(null);
    setDeployErrorMsg('');
    try {
      const res = await fetch(buildApiUrl('api/admin/deploy/status', parsedTarget.value), {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const parsed = await parseDeployJsonSafely(res, 'cek kesiapan Debian');

      if (!parsed.ok || !parsed.data) {
        if (parsed.status === 404) {
          setShowDeployGuide(true);
        }
        setTargetDeployInfo({
          checked: true,
          ready: false,
          message: parsed.error || `Server mengembalikan HTTP ${parsed.status}.`
        });
        return;
      }

      const data = parsed.data;
      setTargetDeployInfo({
        checked: true,
        ready: Boolean(data.deployCapable),
        cwd: data.cwd,
        pm2Managed: Boolean(data.pm2Managed),
        nodeEnv: data.nodeEnv,
        deploySecretRequired: Boolean(data.deploySecretRequired),
        message: `Server Debian siap menerima Push Sync (${data.pm2Managed ? 'PM2 Aktif' : data.nodeEnv || 'Node.js'} · ${data.cwd}${data.deploySecretRequired ? ' · DEPLOY_SYNC_SECRET aktif' : ''}).`
      });
    } catch (err: any) {
      setTargetDeployInfo({
        checked: true,
        ready: false,
        message:
          err?.message === 'Failed to fetch'
            ? `Tidak dapat terhubung ke ${parsedTarget.value} (Failed to fetch / CORS atau server offline). Pastikan HTTPS aktif & CORS server Debian sudah mendukung domain ini.`
            : err?.message || 'Gagal menghubungi server target Debian.'
      });
    } finally {
      setIsCheckingTarget(false);
    }
  };

  const handleDownloadSourceArchive = async () => {
    setIsDownloadingArchive(true);
    try {
      const res = await fetch(getSourceEndpointUrl('api/deploy/source-archive'), {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      if (!res.ok) {
        let msg = `Gagal mengunduh paket (HTTP ${res.status}).`;
        try {
          const errJson = await res.json();
          if (errJson?.message) msg = errJson.message;
        } catch {
          // ignore
        }
        onNotify('Gagal Mengunduh Paket', msg, 'warning');
        return;
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `hyperboost-keuangan-update-${new Date().toISOString().slice(0, 10)}.tar.gz`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
      onNotify('Paket Update Diunduh', 'Arsip .tar.gz berhasil diunduh (tanpa .env & node_modules).', 'success');
    } catch (err: any) {
      onNotify('Kendala Unduhan', err?.message || 'Gagal mengunduh arsip update.', 'warning');
    } finally {
      setIsDownloadingArchive(false);
    }
  };

  const handlePushDeployToDebian = async () => {
    const parsedTarget = normalizeApiBaseUrl(debianTargetUrl);
    if (!parsedTarget.valid || !parsedTarget.value) {
      onNotify('URL Target Kosong', parsedTarget.error || 'Isi URL server Debian tujuan.', 'warning');
      return;
    }

    const targetBase = parsedTarget.value;
    setIsPushingDeploy(true);
    setDeployProgressPct(5);
    setDeployStageText('Mengambil kode pembaruan terbaru dari Google AI Studio...');
    setDeployErrorMsg('');
    setDeployResultLogs([]);

    try {
      // Step 1: Collect source package from AI Studio / current origin
      const srcEndpoint = getSourceEndpointUrl('api/deploy/source-package');
      const srcRes = await fetch(srcEndpoint, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const srcParsed = await parseDeployJsonSafely(srcRes, 'mengambil paket source');
      if (!srcParsed.ok || !srcParsed.data || !Array.isArray(srcParsed.data.files)) {
        throw new Error(srcParsed.error || 'Gagal membaca berkas source dari server sumber.');
      }

      const srcData = srcParsed.data;
      const sourceFiles: Array<{ path: string; contentBase64: string }> = srcData.files;
      setDeployProgressPct(18);
      setDeployStageText(
        `Terbaca ${sourceFiles.length} berkas (${Math.round((srcData.totalBytes || 0) / 1024)} KB). Membuka sesi deploy di Debian...`
      );

      // Step 2: Begin deploy session on Debian target (send deploySecret in JSON body to avoid custom-header CORS blocks)
      const requestHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`
      };

      const beginRes = await fetch(buildApiUrl('api/admin/deploy/begin', targetBase), {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify({
          deployNote: deployNoteInput.trim() || 'Push Sync pembaruan dari Google AI Studio',
          deploySecret: deploySecretInput.trim() || undefined
        })
      });

      const beginParsed = await parseDeployJsonSafely(beginRes, 'membuka sesi deploy di Debian');
      if (beginParsed.status === 404) {
        setShowDeployGuide(true);
      }
      if (!beginParsed.ok || !beginParsed.data?.deployId) {
        throw new Error(beginParsed.error || 'Server Debian menolak memulai sesi deploy.');
      }

      const deployId: string = beginParsed.data.deployId;

      // Step 3: Split files into chunks <= 300 KB base64 to safely stay under Nginx default 1MB limit
      const MAX_PART_CHARS = 300_000;
      const chunkItems: Array<{ path: string; partIndex: number; totalParts: number; data: string }> = [];

      for (const f of sourceFiles) {
        const b64 = String(f.contentBase64 || '');
        if (b64.length <= MAX_PART_CHARS) {
          chunkItems.push({ path: f.path, partIndex: 0, totalParts: 1, data: b64 });
        } else {
          const totalParts = Math.ceil(b64.length / MAX_PART_CHARS);
          for (let i = 0; i < totalParts; i++) {
            chunkItems.push({
              path: f.path,
              partIndex: i,
              totalParts,
              data: b64.slice(i * MAX_PART_CHARS, (i + 1) * MAX_PART_CHARS)
            });
          }
        }
      }

      const batches: Array<typeof chunkItems> = [];
      let currentBatch: typeof chunkItems = [];
      let currentSize = 0;
      for (const item of chunkItems) {
        if (currentBatch.length > 0 && (currentSize + item.data.length > MAX_PART_CHARS || currentBatch.length >= 20)) {
          batches.push(currentBatch);
          currentBatch = [];
          currentSize = 0;
        }
        currentBatch.push(item);
        currentSize += item.data.length;
      }
      if (currentBatch.length > 0) batches.push(currentBatch);

      for (let i = 0; i < batches.length; i++) {
        const pct = 20 + Math.round(((i + 1) / batches.length) * 55);
        setDeployProgressPct(pct);
        setDeployStageText(`Mengunggah berkas pembaruan ke Debian (batch ${i + 1}/${batches.length})...`);

        const chunkRes = await fetch(buildApiUrl('api/admin/deploy/chunk', targetBase), {
          method: 'POST',
          headers: requestHeaders,
          body: JSON.stringify({
            deployId,
            deploySecret: deploySecretInput.trim() || undefined,
            items: batches[i]
          })
        });
        const chunkParsed = await parseDeployJsonSafely(chunkRes, `mengunggah batch ke-${i + 1}`);
        if (!chunkParsed.ok) {
          throw new Error(chunkParsed.error || `Gagal mengunggah batch ke-${i + 1}.`);
        }
      }

      // Step 4: Commit & build (supports async background job polling to prevent Nginx 60s 504 timeout)
      setDeployProgressPct(82);
      setDeployStageText('Menyimpan berkas & memulai build produksi di Debian...');

      const commitRes = await fetch(buildApiUrl('api/admin/deploy/commit', targetBase), {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify({
          deployId,
          autoRestart: autoRestartDebian,
          deploySecret: deploySecretInput.trim() || undefined
        })
      });
      const commitParsed = await parseDeployJsonSafely(commitRes, 'commit & build di Debian');
      if (!commitParsed.ok || !commitParsed.data) {
        throw new Error(commitParsed.error || 'Build/Commit deploy di server Debian gagal.');
      }

      const commitData = commitParsed.data;
      if (Array.isArray(commitData.logs)) {
        setDeployResultLogs(commitData.logs);
      }

      let finalMessage = commitData.message || `${commitData.updatedCount} berkas berhasil di-deploy & di-build di Debian.`;
      let finalSettings = commitData.settings || null;

      if (commitData.asyncJob && commitData.jobId) {
        const jobId = String(commitData.jobId);
        const deadline = Date.now() + 5 * 60 * 1000;
        let finished = false;
        let transientMisses = 0;

        while (!finished && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 1800));
          try {
            const jobRes = await fetch(buildApiUrl(`api/admin/deploy/job/${encodeURIComponent(jobId)}`, targetBase), {
              headers: { Authorization: `Bearer ${authToken}` },
              cache: 'no-store'
            });
            if (jobRes.status === 404 || jobRes.status === 502 || jobRes.status === 503) {
              // Server might have restarted right after completing build! Probe /api/health to confirm
              transientMisses++;
              if (transientMisses >= 2) {
                const healthCheck = await fetch(buildApiUrl('api/health', targetBase), { cache: 'no-store' }).catch(
                  () => null
                );
                if (healthCheck && healthCheck.ok) {
                  finalMessage = `Deploy ${commitData.updatedCount} berkas & rebuild sukses! Server Debian sudah aktif kembali.`;
                  finished = true;
                  break;
                }
              }
              if (transientMisses > 12) {
                throw new Error('Kehilangan status job build di Debian. Periksa log PM2 di server Debian.');
              }
              continue;
            }

            const jobParsed = await parseDeployJsonSafely(jobRes, 'memantau proses build Debian');
            if (!jobParsed.ok || !jobParsed.data?.job) {
              throw new Error(jobParsed.error || 'Gagal membaca status build di Debian.');
            }
            transientMisses = 0;
            const job = jobParsed.data.job;
            if (Array.isArray(job.logs)) setDeployResultLogs(job.logs);
            if (typeof job.progressPct === 'number') setDeployProgressPct(job.progressPct);
            if (job.stage) setDeployStageText(job.stage);

            if (job.status === 'failed') {
              throw new Error(job.error || 'Proses npm install / npm run build di server Debian gagal.');
            }
            if (job.status === 'completed') {
              finalMessage = job.message || finalMessage;
              if (job.settings) finalSettings = job.settings;
              finished = true;
              break;
            }
          } catch (pollErr: any) {
            if (pollErr?.message && !/Failed to fetch/i.test(pollErr.message)) {
              throw pollErr;
            }
            transientMisses++;
            if (transientMisses > 15) {
              throw new Error('Koneksi ke Debian terputus terlalu lama saat proses build/restart.');
            }
          }
        }
      }

      setDeployProgressPct(100);
      setDeployStageText(finalMessage);
      if (finalSettings) {
        onSettingsUpdated(finalSettings);
      }
      onNotify('Deploy ke Debian Berhasil!', finalMessage, 'success');

      setTimeout(() => {
        void loadSettingsAndLogs();
      }, 2500);
    } catch (err: any) {
      const msg =
        err?.message === 'Failed to fetch'
          ? `Gagal terhubung ke ${targetBase} (Failed to fetch). Kemungkinan penyebab: (1) Server Debian belum di-update 1x via .tar.gz sehingga CORS/endpoint belum mendukung, atau (2) Koneksi ke server terputus.`
          : err?.message || 'Terjadi kesalahan saat deploy ke Debian.';
      setDeployProgressPct(0);
      setDeployStageText('');
      setDeployErrorMsg(msg);
      onNotify('Push Sync Debian Gagal', msg, 'error');
    } finally {
      setIsPushingDeploy(false);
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

      {/* Row 1.5: Direct Deploy / Push Sync ke Server Debian */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Rocket className="w-4 h-4 text-[#5b16f5] dark:text-indigo-400" />
              <span>Deploy &amp; Push Sync Langsung ke Server Debian</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Kirim pembaruan kode dari Google AI Studio langsung ke server Debian, otomatis backup,{' '}
              <code className="font-mono">npm run build</code>, dan restart layanan tanpa menyentuh file{' '}
              <code className="font-mono">.env</code>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowDeployGuide((prev) => !prev)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#5b16f5] dark:text-indigo-400" />
              <span>{showDeployGuide ? 'Tutup Panduan' : 'Langkah Deploy Debian'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadSourceArchive()}
              disabled={isDownloadingArchive || isPushingDeploy}
              className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isDownloadingArchive ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>Download Paket (.tar.gz)</span>
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-4 text-xs">
          {!isFromAiStudio && (
            <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-blue-800 dark:text-blue-200 flex items-start gap-2">
              <Server className="w-4 h-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
              <span>
                Anda sedang mengakses dari domain produksi/lokal. Untuk mendorong pembaruan baru langsung dari{' '}
                <strong>Google AI Studio</strong>, buka URL Preview Google AI Studio lalu jalankan tombol{' '}
                <strong>Push &amp; Auto-Deploy ke Debian</strong> dari halaman ini.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                URL Server Target Debian *
              </label>
              <input
                type="url"
                value={debianTargetUrl}
                onChange={(e) => setDebianTargetUrl(e.target.value)}
                placeholder={DEFAULT_ONLINE_BACKEND_URL}
                className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-mono text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                <span>Deploy Sync Secret (Opsional)</span>
              </label>
              <input
                type="password"
                value={deploySecretInput}
                onChange={(e) => setDeploySecretInput(e.target.value)}
                placeholder="Isi jika DEPLOY_SYNC_SECRET diatur di .env Debian"
                className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                Catatan Rilis / Update
              </label>
              <input
                type="text"
                value={deployNoteInput}
                onChange={(e) => setDeployNoteInput(e.target.value)}
                placeholder="Contoh: Update Role Monitoring & UI"
                className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none text-slate-700 dark:text-slate-300 font-medium">
              <input
                type="checkbox"
                checked={autoRestartDebian}
                onChange={(e) => setAutoRestartDebian(e.target.checked)}
                className="rounded border-slate-300 text-[#5b16f5] w-4 h-4 cursor-pointer"
              />
              <span>Auto-restart layanan PM2 / Systemd Debian setelah build selesai</span>
            </label>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleCheckDebianTarget()}
                disabled={isCheckingTarget || isPushingDeploy}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isCheckingTarget ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Server className="w-4 h-4 text-blue-600" />
                )}
                <span>Cek Kesiapan Debian</span>
              </button>

              <button
                type="button"
                onClick={() => void handlePushDeployToDebian()}
                disabled={isPushingDeploy}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white font-semibold inline-flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-50"
              >
                {isPushingDeploy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Rocket className="w-4 h-4" />
                )}
                <span>Push &amp; Auto-Deploy ke Debian</span>
              </button>
            </div>
          </div>

          {targetDeployInfo?.checked && (
            <div
              className={`p-3 rounded-xl border flex items-start gap-2 ${
                targetDeployInfo.ready
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
              }`}
            >
              {targetDeployInfo.ready ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              )}
              <span>{targetDeployInfo.message}</span>
            </div>
          )}

          {deployErrorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200 space-y-1.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-rose-900 dark:text-rose-100">Push &amp; Auto-Deploy ke Debian Gagal</p>
                  <p className="mt-0.5 leading-relaxed break-words">{deployErrorMsg}</p>
                </div>
              </div>
              {deployResultLogs.length > 0 && (
                <div className="mt-2 p-2.5 rounded-lg bg-slate-900 text-rose-300 font-mono text-[11px] space-y-1 max-h-36 overflow-y-auto">
                  {deployResultLogs.map((line, i) => (
                    <div key={i} className="whitespace-pre-wrap break-all">
                      $ {line}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {(isPushingDeploy || deployProgressPct > 0) && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">{deployStageText}</span>
                <span className="font-mono font-bold text-[#5b16f5] dark:text-indigo-400">
                  {deployProgressPct}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#5b16f5] transition-all duration-300"
                  style={{ width: `${deployProgressPct}%` }}
                />
              </div>
              {deployResultLogs.length > 0 && (
                <div className="mt-2 p-3 rounded-lg bg-slate-900 text-emerald-300 font-mono text-[11px] space-y-1 max-h-40 overflow-y-auto">
                  {deployResultLogs.map((line, i) => (
                    <div key={i} className="whitespace-pre-wrap break-all">
                      $ {line}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {showDeployGuide && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                <Terminal className="w-4 h-4 text-[#5b16f5] dark:text-indigo-400" />
                <span>Panduan Deploy &amp; Push Sync Server Debian</span>
              </div>
              <ol className="list-decimal list-inside space-y-1.5 text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>
                  <strong>Setup Awal 1 Kali di Debian (agar Debian menerima Push Sync):</strong> Klik tombol{' '}
                  <strong>Download Paket (.tar.gz)</strong> di atas, unggah ke folder aplikasi Debian (misal{' '}
                  <code className="font-mono">/var/www/html/keuangan</code>), lalu jalankan di SSH Debian:{' '}
                  <code className="font-mono bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                    tar -xzf hyperboost-keuangan-update.tar.gz &amp;&amp; npm install &amp;&amp; npm run build &amp;&amp; pm2 restart all
                  </code>
                </li>
                <li>
                  <strong>Opsional Keamanan Tambahan:</strong> Tambahkan baris{' '}
                  <code className="font-mono bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                    DEPLOY_SYNC_SECRET=kata_sandi_rahasia
                  </code>{' '}
                  di file <code className="font-mono">.env</code> Debian dan restart PM2 sekali.
                </li>
                <li>
                  <strong>Update Berikutnya Langsung 1-Klik dari Google AI Studio:</strong> Buka Preview Google AI
                  Studio, login sebagai <strong>Superadmin</strong> ke server Debian (<code className="font-mono">https://hyperboost.my.id/keuangan</code>), masuk ke{' '}
                  <strong>Setting Aplikasi</strong>, lalu klik <strong>Push &amp; Auto-Deploy ke Debian</strong>. Kode
                  baru akan dikirim per bagian kecil (aman dari limit Nginx 1MB), di-backup, di-build, dan PM2 otomatis
                  restart.
                </li>
              </ol>
            </div>
          )}
        </div>
      </section>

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
