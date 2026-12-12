import React, { useState, useEffect, useRef } from 'react';
import {
  MessageSquare,
  Settings,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  Send,
  RefreshCw,
  Users,
  Smartphone,
  Clock,
  Info,
  Check,
  FileCode2,
  RotateCcw
} from 'lucide-react';
import {
  AccountWaConfig,
  KirimiChannel,
  KirimiDeviceInfo,
  KirimiWabaAccount,
  UserAccount,
  WaDeliveryLogItem,
  WaMessageTemplates
} from '../types';
import { buildApiUrl } from '../utils/apiClient';
import {
  DEFAULT_WA_TEMPLATES,
  renderWaTemplatePreview,
  WA_TEMPLATE_METADATA,
  WaTemplateKey
} from '../utils/waTemplates';

interface KirimiNotificationPanelProps {
  currentUser: UserAccount;
  authToken?: string;
  config: AccountWaConfig;
  onSaveConfig: (updated: AccountWaConfig) => Promise<void>;
  onSendTest: (configToTest: AccountWaConfig) => Promise<void>;
  deliveryLogs: WaDeliveryLogItem[];
  onRefreshMessageStatus: (clientMsgId: string, deviceId?: string) => Promise<void>;
  isSending: boolean;
}

interface KirimiConfigStatusResponse {
  configured: boolean;
  hasDefaultDevice: boolean;
  defaultDeviceId: string;
  deviceStatus: {
    success: boolean;
    deviceId: string;
    status: string;
    connected: boolean;
    message?: string;
  } | null;
  message?: string;
}

export function normalizeReceiverPreview(raw: string): { valid: boolean; value: string; kind: 'personal' | 'group' | 'lid'; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, value: '', kind: 'personal', error: 'Masukkan nomor WhatsApp atau ID grup.' };
  }
  if (trimmed.endsWith('@g.us')) {
    if (!/^[a-zA-Z0-9._-]+@g\.us$/.test(trimmed)) {
      return { valid: false, value: trimmed, kind: 'group', error: 'Format ID grup harus berupa <angka/id>@g.us' };
    }
    return { valid: true, value: trimmed, kind: 'group' };
  }
  if (trimmed.endsWith('@lid')) {
    if (!/^[0-9]+@lid$/.test(trimmed)) {
      return { valid: false, value: trimmed, kind: 'lid', error: 'Format LID harus <angka>@lid' };
    }
    return { valid: true, value: trimmed, kind: 'lid' };
  }
  let digits = trimmed.replace(/[\s\-()+]/g, '');
  if (!/^\d+$/.test(digits)) {
    return { valid: false, value: trimmed, kind: 'personal', error: 'Nomor hanya boleh berisi angka (cth: 6281234567890 atau 081234567890).' };
  }
  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  }
  if (digits.length < 8 || digits.length > 16) {
    return { valid: false, value: digits, kind: 'personal', error: 'Panjang nomor harus 8–16 digit.' };
  }
  return { valid: true, value: digits, kind: 'personal' };
}

function mergeTemplates(raw?: Partial<WaMessageTemplates>): WaMessageTemplates {
  return {
    createMutation: raw?.createMutation?.trim() ? raw.createMutation : DEFAULT_WA_TEMPLATES.createMutation,
    deleteMutation: raw?.deleteMutation?.trim() ? raw.deleteMutation : DEFAULT_WA_TEMPLATES.deleteMutation,
    debtMutation: raw?.debtMutation?.trim() ? raw.debtMutation : DEFAULT_WA_TEMPLATES.debtMutation,
    payslip: raw?.payslip?.trim() ? raw.payslip : DEFAULT_WA_TEMPLATES.payslip,
    plnToken: raw?.plnToken?.trim() ? raw.plnToken : DEFAULT_WA_TEMPLATES.plnToken
  };
}

export default function KirimiNotificationPanel({
  currentUser,
  authToken,
  config,
  onSaveConfig,
  onSendTest,
  deliveryLogs,
  onRefreshMessageStatus,
  isSending
}: KirimiNotificationPanelProps) {
  const [activeSection, setActiveSection] = useState<'general' | 'templates' | 'logs'>('general');
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<WaTemplateKey>('createMutation');
  const templateEditorRef = useRef<HTMLTextAreaElement | null>(null);

  const [draft, setDraft] = useState<AccountWaConfig>(() => ({
    ...config,
    templates: mergeTemplates(config.templates)
  }));
  const [targetTypeInput, setTargetTypeInput] = useState<'personal' | 'group'>('personal');
  const [newReceiverInput, setNewReceiverInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const [serverStatus, setServerStatus] = useState<KirimiConfigStatusResponse | null>(null);
  const [serverReachError, setServerReachError] = useState<string | null>(null);
  const [devices, setDevices] = useState<KirimiDeviceInfo[]>([]);
  const [wabaAccounts, setWabaAccounts] = useState<KirimiWabaAccount[]>([]);
  const [isLoadingMeta, setIsLoadingMeta] = useState(false);
  const [checkingMsgId, setCheckingMsgId] = useState<string | null>(null);

  useEffect(() => {
    setDraft({
      ...config,
      templates: mergeTemplates(config.templates)
    });
  }, [config]);

  const fetchKirimiServerInfo = async (deviceIdToCheck?: string) => {
    setIsLoadingMeta(true);
    setServerReachError(null);
    const authHeaders: Record<string, string> = authToken
      ? { Authorization: `Bearer ${authToken}` }
      : {};
    try {
      const qs = deviceIdToCheck ? `?deviceId=${encodeURIComponent(deviceIdToCheck)}` : '';
      const statusRes = await fetch(buildApiUrl(`api/kirimi/config-status${qs}`), {
        headers: authHeaders
      });
      const contentType = statusRes.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setServerStatus(null);
        setServerReachError(
          `Backend Express (server.ts) tidak aktif di /api/kirimi/* (HTTP ${statusRes.status}). Pastikan backend server.ts berjalan dan proxy /api/ mengarah ke port 3000.`
        );
        return;
      }

      const statusJson: KirimiConfigStatusResponse = await statusRes.json();
      setServerStatus(statusJson);

      if (statusJson.configured) {
        const [devRes, wabaRes] = await Promise.allSettled([
          fetch(buildApiUrl('api/kirimi/devices'), { headers: authHeaders }),
          fetch(buildApiUrl('api/kirimi/waba-accounts'), { headers: authHeaders })
        ]);

        if (devRes.status === 'fulfilled' && devRes.value.ok && (devRes.value.headers.get('content-type') || '').includes('application/json')) {
          const devJson = await devRes.value.json();
          if (devJson.success && Array.isArray(devJson.devices)) {
            setDevices(devJson.devices);
          }
        }
        if (wabaRes.status === 'fulfilled' && wabaRes.value.ok && (wabaRes.value.headers.get('content-type') || '').includes('application/json')) {
          const wabaJson = await wabaRes.value.json();
          if (wabaJson.success && Array.isArray(wabaJson.items)) {
            setWabaAccounts(wabaJson.items);
          }
        }
      }
    } catch (err: any) {
      console.error('Failed to load Kirimi server status', err);
      setServerStatus(null);
      setServerReachError(
        `Gagal menghubungi backend /api/kirimi/config-status (${err?.message || 'network error'}). Pastikan server.ts sedang berjalan.`
      );
    } finally {
      setIsLoadingMeta(false);
    }
  };

  useEffect(() => {
    fetchKirimiServerInfo(config.deviceId || undefined);
  }, [currentUser.username, currentUser.cabang, authToken]);

  const handleAddReceiver = () => {
    setInputError(null);
    let candidate = newReceiverInput.trim();
    if (!candidate) {
      setInputError('Masukkan nomor WhatsApp atau ID grup terlebih dahulu.');
      return;
    }

    if (targetTypeInput === 'group' && !candidate.endsWith('@g.us')) {
      if (/^[a-zA-Z0-9._-]+$/.test(candidate)) {
        candidate = `${candidate}@g.us`;
      }
    }

    const parsed = normalizeReceiverPreview(candidate);
    if (!parsed.valid) {
      setInputError(parsed.error || 'Format tujuan tidak valid.');
      return;
    }

    if (draft.channel === 'waba' && parsed.kind === 'group') {
      setInputError('Jalur WABA resmi tidak mendukung grup WhatsApp (@g.us). Pindahkan ke QR Scan untuk mengirim ke grup.');
      return;
    }

    if (draft.receivers.includes(parsed.value)) {
      setInputError('Tujuan ini sudah ada di daftar notifikasi akun.');
      return;
    }

    if (draft.receivers.length >= 10) {
      setInputError('Maksimal 10 nomor/grup tujuan per akun.');
      return;
    }

    setDraft((prev) => ({
      ...prev,
      receivers: [...prev.receivers, parsed.value]
    }));
    setNewReceiverInput('');
  };

  const handleRemoveReceiver = (target: string) => {
    setDraft((prev) => ({
      ...prev,
      receivers: prev.receivers.filter((r) => r !== target)
    }));
  };

  const handleChannelChange = (newChannel: KirimiChannel) => {
    setInputError(null);
    if (newChannel === 'waba' && draft.receivers.some((r) => r.endsWith('@g.us'))) {
      setInputError('Daftar tujuan mengandung grup (@g.us). Grup hanya didukung oleh Perangkat QR Scan.');
      return;
    }
    setDraft((prev) => ({ ...prev, channel: newChannel }));
  };

  const handleTemplateChange = (key: WaTemplateKey, value: string) => {
    setDraft((prev) => ({
      ...prev,
      templates: {
        ...mergeTemplates(prev.templates),
        [key]: value
      }
    }));
  };

  const handleResetTemplate = (key: WaTemplateKey) => {
    handleTemplateChange(key, DEFAULT_WA_TEMPLATES[key]);
  };

  const handleInsertPlaceholder = (token: string) => {
    const activeTemplates = mergeTemplates(draft.templates);
    const currentText = activeTemplates[selectedTemplateKey] || '';
    const textarea = templateEditorRef.current;
    if (textarea && typeof textarea.selectionStart === 'number') {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd ?? start;
      const updated = currentText.slice(0, start) + token + currentText.slice(end);
      handleTemplateChange(selectedTemplateKey, updated);
      requestAnimationFrame(() => {
        textarea.focus();
        textarea.setSelectionRange(start + token.length, start + token.length);
      });
    } else {
      handleTemplateChange(selectedTemplateKey, currentText + (currentText.endsWith('\n') || !currentText ? '' : ' ') + token);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setInputError(null);
    setSaveFeedback(null);

    if (draft.enabled && draft.receivers.length === 0) {
      setInputError('Tambahkan minimal 1 nomor WhatsApp atau ID grup (@g.us) sebelum mengaktifkan notifikasi otomatis.');
      setActiveSection('general');
      return;
    }
    if (draft.channel === 'waba' && (!draft.wabaId.trim() || !draft.wabaTemplateName.trim())) {
      setInputError('Isi WABA ID dan Nama Template APPROVED jika menggunakan jalur WABA.');
      setActiveSection('general');
      return;
    }

    const payload: AccountWaConfig = {
      ...draft,
      templates: mergeTemplates(draft.templates)
    };
    await onSaveConfig(payload);
    setSaveFeedback('Pengaturan & Template Tersimpan');
    setTimeout(() => setSaveFeedback(null), 3000);
    fetchKirimiServerInfo(draft.deviceId || undefined);
  };

  const formatRupiahShort = (val: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(val);
  };

  const effectiveDeviceId = draft.deviceId || serverStatus?.defaultDeviceId || '';
  const hasGroupTarget = config.receivers.some((r) => r.endsWith('@g.us'));
  const activeTemplates = mergeTemplates(draft.templates);
  const currentMeta = WA_TEMPLATE_METADATA.find((m) => m.key === selectedTemplateKey) || WA_TEMPLATE_METADATA[0];

  const sampleVariables: Record<string, string> =
    selectedTemplateKey === 'createMutation'
      ? {
          judul: '🟢 *BUKTI MUTASI KAS MASUK*',
          cabang: currentUser.cabang,
          status: 'UPDATE MUTASI BARU',
          tanggal: '2026-11-25',
          waktu: '25 Nov 2026, 10:15:30 WIB',
          kategori: 'Masuk',
          keterangan: 'Setoran Penjualan Harian',
          nominal: 'Rp 1.500.000',
          saldo: 'Rp 12.500.000',
          baris_saldo: draft.includeRunningBalance ? '💰 *Saldo Cabang Terkini:* *Rp 12.500.000*' : '',
          operator: `${currentUser.username} (${currentUser.role})`,
          ref: `hb_${currentUser.cabang}_sample`
        }
      : selectedTemplateKey === 'deleteMutation'
      ? {
          judul: '🗑️ *PEMBERITAHUAN HAPUS MUTASI KAS*',
          cabang: currentUser.cabang,
          status: 'DIHAPUS (1 DATA)',
          tanggal: '2026-11-25',
          waktu: '25 Nov 2026, 10:20:00 WIB',
          kategori: 'Keluar',
          keterangan: 'Penghapusan 1 catatan mutasi kas',
          nominal: 'Rp 250.000',
          jumlah_data: '1',
          rincian_hapus: '📋 *Rincian Dihapus:*\n   • [2026-11-25] Koreksi input ganda (Keluar · Rp 250.000)',
          saldo: 'Rp 12.750.000',
          baris_saldo: draft.includeRunningBalance ? '💰 *Saldo Cabang Terkini:* *Rp 12.750.000*' : '',
          operator: `${currentUser.username} (${currentUser.role})`,
          ref: `hb_${currentUser.cabang}_del`
        }
      : selectedTemplateKey === 'debtMutation'
      ? {
          judul: '🔴 *BUKTI MUTASI KAS KELUAR (BAYAR HUTANG)*',
          cabang: currentUser.cabang,
          status: 'PEMBAYARAN HUTANG',
          tanggal: '2026-11-25',
          waktu: '25 Nov 2026, 10:25:00 WIB',
          kategori: 'Keluar',
          keterangan: 'Bayar Hutang: Supplier Utama (Angsuran ke-2)',
          nominal: 'Rp 2.000.000',
          saldo: 'Rp 10.750.000',
          baris_saldo: draft.includeRunningBalance ? '💰 *Saldo Cabang Terkini:* *Rp 10.750.000*' : '',
          operator: `${currentUser.username} (${currentUser.role})`,
          ref: `hb_${currentUser.cabang}_debt`
        }
      : selectedTemplateKey === 'payslip'
      ? {
          cabang: currentUser.cabang,
          nama_karyawan: 'BUDI SANTOSO',
          jabatan: 'Teknisi Senior',
          status_karyawan: 'Karyawan Tetap',
          periode: 'November 2026',
          tanggal_bayar: '2026-11-25',
          gaji_pokok: 'Rp 4.500.000',
          tunjangan_jabatan: 'Rp 750.000',
          tunjangan_konsumsi: 'Rp 500.000',
          bonus_target: 'Rp 250.000',
          total_penghasilan: 'Rp 6.000.000',
          potongan_pph21: 'Rp 150.000',
          potongan_lain: 'Rp 100.000',
          total_potongan: 'Rp 250.000',
          penerimaan_bersih: 'Rp 5.750.000',
          nama_file: 'Slip_Gaji_Budi_Santoso_Nov2026.pdf',
          ref: `slip_${currentUser.cabang}_sample`
        }
      : {
          cabang: currentUser.cabang,
          status: 'SUKSES',
          tanggal: '2026-12-01',
          waktu: '01 Des 2026, 09:40:15 WIB',
          id_pelanggan: '53829104821',
          nominal: 'Rp 100.000',
          token: '4829-1928-3746-5501-8291',
          catatan: 'mohon segera input token ke kWh meter',
          no_wa: '6281234567890',
          keterangan: 'Token Listrik PLN · IDPEL 53829104821',
          operator: `${currentUser.username} (${currentUser.role})`,
          ref: `pln_${currentUser.cabang}_sample`
        };

  const renderedPreview = renderWaTemplatePreview(activeTemplates[selectedTemplateKey], sampleVariables);

  return (
    <div id="whatsapp-api-setting-page" className="space-y-5 sm:space-y-6">
      {/* 4 Dashboard-Aligned Gradient Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#6d28f6] via-[#5b16f5] to-[#4311cc] text-white shadow-md flex flex-col justify-between min-h-[124px]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-white/90">Status Otomasi WA</span>
            <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
              {currentUser.cabang}
            </span>
          </div>
          <div className="mt-4">
            <p className="text-[11px] text-white/75 font-medium">Akun {currentUser.username}</p>
            <p className="text-xl font-extrabold tracking-tight mt-0.5 truncate">
              {config.enabled && config.receivers.length > 0 ? 'Aktif Otomatis' : 'Nonaktif'}
            </p>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#2793fa] via-[#1279ef] to-[#085cd1] text-white shadow-md flex flex-col justify-between min-h-[124px]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-white/90">Target Penerima</span>
            <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
              Maks 10
            </span>
          </div>
          <div className="mt-4">
            <p className="text-[11px] text-white/75 font-medium">Nomor &amp; Grup Terdaftar</p>
            <p className="text-xl font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
              {draft.receivers.length} Tujuan
            </p>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fb9b43] via-[#f78223] to-[#ea6408] text-white shadow-md flex flex-col justify-between min-h-[124px]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-white/90">Koneksi Gateway Kirimi</span>
            <span className="text-[11px] font-mono font-semibold text-white/85 uppercase">
              {draft.channel === 'waba' ? 'WABA' : 'QR'}
            </span>
          </div>
          <div className="mt-4">
            <p className="text-[11px] text-white/75 font-medium">Perangkat Aktif</p>
            <p className="text-lg font-extrabold tracking-tight mt-0.5 truncate">
              {serverReachError
                ? 'Backend Terputus'
                : serverStatus === null
                ? 'Memeriksa...'
                : !serverStatus.configured
                ? 'Env Belum Diatur'
                : serverStatus.deviceStatus?.connected
                ? `Siap (${serverStatus.deviceStatus.deviceId})`
                : effectiveDeviceId
                ? `${effectiveDeviceId}`
                : hasGroupTarget
                ? 'Mode QR Grup'
                : 'Kredensial Siap'}
            </p>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fc5a5a] via-[#f64343] to-[#e02828] text-white shadow-md flex flex-col justify-between min-h-[124px]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-white/90">Log Pengiriman</span>
            <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
              Realtime
            </span>
          </div>
          <div className="mt-4">
            <p className="text-[11px] text-white/75 font-medium">Total Tercatat Sesi</p>
            <p className="text-xl font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
              {deliveryLogs.length} Pesan
            </p>
          </div>
        </div>
      </div>

      {/* Main Dedicated Panel */}
      <section
        id="kirimi-wa-notification-panel"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs overflow-hidden transition-colors"
      >
        {/* Top Bar with Section Tabs */}
        <div className="p-5 sm:p-6 border-b border-slate-200/70 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-900/50 text-[#5b16f5] dark:text-indigo-400 flex items-center justify-center shrink-0">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                Whatsapp API Setting
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Konfigurasi gateway Kirimi, penerima bukti mutasi, serta template pesan custom untuk akun {currentUser.username}
              </p>
            </div>
          </div>

          <div className="inline-flex flex-wrap p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 self-start lg:self-auto">
            <button
              type="button"
              onClick={() => setActiveSection('general')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                activeSection === 'general'
                  ? 'bg-white dark:bg-slate-800 text-[#5b16f5] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Koneksi &amp; Tujuan</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('templates')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                activeSection === 'templates'
                  ? 'bg-white dark:bg-slate-800 text-[#5b16f5] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Template Pesan</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('logs')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                activeSection === 'logs'
                  ? 'bg-white dark:bg-slate-800 text-[#5b16f5] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Riwayat Kirim ({deliveryLogs.length})</span>
            </button>
          </div>
        </div>

        {/* Form covering both General & Template tabs so one Save commits both */}
        {activeSection !== 'logs' ? (
          <form onSubmit={handleSave} className="p-5 sm:p-6 space-y-6">
            {serverReachError && (
              <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-900 dark:text-rose-200 flex items-start gap-3">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1 leading-relaxed">
                  <p className="font-bold">Layanan Proxy Backend (server.ts) Tidak Terhubung</p>
                  <p>{serverReachError}</p>
                </div>
              </div>
            )}

            {serverStatus && !serverStatus.configured && (
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-3">
                <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1 leading-relaxed">
                  <p className="font-bold">Kredensial API Kirimi Server Belum Dikonfigurasi</p>
                  <p>
                    Tambahkan <span className="font-mono font-bold">KIRIMI_USER_CODE</span>,{' '}
                    <span className="font-mono font-bold">KIRIMI_SECRET</span>, dan{' '}
                    <span className="font-mono font-bold">KIRIMI_DEVICE_ID</span> di file <span className="font-mono font-bold">.env</span> server lalu restart server.
                  </p>
                </div>
              </div>
            )}

            {activeSection === 'general' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left column: Enable toggle, target receivers, channel & device */}
                <div className="lg:col-span-7 space-y-5">
                  <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-slate-50/70 dark:bg-slate-950/50 border border-slate-200/80 dark:border-slate-800">
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Kirim Otomatis Bukti Mutasi Kas Realtime
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Berlaku khusus untuk akun <span className="font-semibold text-slate-700 dark:text-slate-200">{currentUser.username}</span> di cabang <span className="font-semibold text-slate-700 dark:text-slate-200">{currentUser.cabang}</span>.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draft.enabled}
                      onClick={() => setDraft((prev) => ({ ...prev, enabled: !prev.enabled }))}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5b16f5] ${
                        draft.enabled ? 'bg-[#5b16f5]' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                          draft.enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Destination Numbers / WhatsApp Groups */}
                  <div className="p-4 sm:p-5 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <label className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Nomor atau Grup WhatsApp Tujuan
                      </label>
                      <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200/60 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => {
                            setTargetTypeInput('personal');
                            setInputError(null);
                          }}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                            targetTypeInput === 'personal'
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                          }`}
                        >
                          <Smartphone className="w-3 h-3" />
                          Nomor WA
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTargetTypeInput('group');
                            setInputError(null);
                          }}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                            targetTypeInput === 'group'
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                          }`}
                        >
                          <Users className="w-3 h-3" />
                          Grup WA (@g.us)
                        </button>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newReceiverInput}
                        onChange={(e) => {
                          setNewReceiverInput(e.target.value);
                          if (inputError) setInputError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddReceiver();
                          }
                        }}
                        placeholder={
                          targetTypeInput === 'group'
                            ? 'Contoh: 120363000000000000@g.us'
                            : 'Contoh: 6281234567890 atau 081234567890'
                        }
                        className="flex-1 min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-xs font-mono font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#5b16f5]/30 focus:border-[#5b16f5]"
                      />
                      <button
                        type="button"
                        onClick={handleAddReceiver}
                        className="px-4 py-2 rounded-xl bg-[#1d8cf8] hover:bg-[#0b68e6] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Tambah
                      </button>
                    </div>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      {targetTypeInput === 'group'
                        ? 'ID Grup WhatsApp berakhiran @g.us (didukung jalur Perangkat QR Scan Kirimi).'
                        : 'Format internasional tanpa tanda + (contoh: 6281234567890). Awalan 0 otomatis dikonversi menjadi 62.'}
                    </p>

                    {inputError && (
                      <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
                        {inputError}
                      </p>
                    )}

                    {draft.receivers.length === 0 ? (
                      <div className="p-3 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-[11px] text-slate-400 dark:text-slate-500 font-medium">
                        Belum ada nomor atau grup WhatsApp ditambahkan untuk akun {currentUser.username}.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/70 dark:border-slate-800 rounded-xl overflow-hidden">
                        {draft.receivers.map((rcv) => {
                          const isGroup = rcv.endsWith('@g.us');
                          return (
                            <div
                              key={rcv}
                              className="flex items-center justify-between px-3.5 py-2.5 bg-slate-50/70 dark:bg-slate-950/60 text-xs"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {isGroup ? (
                                  <Users className="w-3.5 h-3.5 text-[#1d8cf8] shrink-0" />
                                ) : (
                                  <Smartphone className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                )}
                                <span className="font-mono font-bold text-slate-800 dark:text-slate-100 tabular-nums truncate">
                                  {rcv}
                                </span>
                                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                                  · {isGroup ? 'Grup WA' : 'Nomor WA'}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveReceiver(rcv)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                title="Hapus tujuan"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Kirimi Channel & Device Selection */}
                  <div className="p-4 sm:p-5 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-4">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Jalur &amp; Perangkat Kirimi
                      </label>
                      <button
                        type="button"
                        onClick={() => fetchKirimiServerInfo(draft.deviceId || undefined)}
                        disabled={isLoadingMeta}
                        className="text-[11px] font-semibold text-[#5b16f5] dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${isLoadingMeta ? 'animate-spin' : ''}`} />
                        Segarkan Perangkat
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {[
                        { id: 'qr_standard' as KirimiChannel, title: 'QR Standard', desc: 'Teks bebas & grup' },
                        { id: 'qr_fast' as KirimiChannel, title: 'QR Fast', desc: 'Kirim instan & grup' },
                        { id: 'waba' as KirimiChannel, title: 'WABA Resmi', desc: 'Template Meta (non-grup)' }
                      ].map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => handleChannelChange(ch.id)}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                            draft.channel === ch.id
                              ? 'border-[#5b16f5] bg-indigo-50/70 dark:bg-indigo-950/30 text-[#4c13e3] dark:text-indigo-200'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                          }`}
                        >
                          <p className="text-xs font-bold">{ch.title}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{ch.desc}</p>
                        </button>
                      ))}
                    </div>

                    {draft.channel !== 'waba' ? (
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                          Device ID Kirimi (QR Scan)
                        </label>
                        {devices.length > 0 ? (
                          <select
                            value={draft.deviceId}
                            onChange={(e) => setDraft((prev) => ({ ...prev, deviceId: e.target.value }))}
                            className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#5b16f5]/30"
                          >
                            <option value="">
                              Gunakan Default Server {serverStatus?.defaultDeviceId ? `(${serverStatus.defaultDeviceId})` : ''}
                            </option>
                            {devices.map((dev) => (
                              <option key={dev.device_id} value={dev.device_id}>
                                {dev.name} ({dev.device_id}) · {dev.status}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={draft.deviceId}
                            onChange={(e) => setDraft((prev) => ({ ...prev, deviceId: e.target.value }))}
                            placeholder={
                              serverStatus?.defaultDeviceId
                                ? `Kosongkan untuk pakai default server (${serverStatus.defaultDeviceId})`
                                : 'Masukkan Device ID Kirimi (mis. D-ABC123) atau atur KIRIMI_DEVICE_ID'
                            }
                            className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-xs font-mono font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#5b16f5]/30"
                          />
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">WABA ID</label>
                          {wabaAccounts.length > 0 ? (
                            <select
                              value={draft.wabaId}
                              onChange={(e) => setDraft((prev) => ({ ...prev, wabaId: e.target.value }))}
                              className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
                            >
                              <option value="">Pilih WABA</option>
                              {wabaAccounts.map((w) => (
                                <option key={w.waba_id} value={w.waba_id}>
                                  {w.name} ({w.waba_id})
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              value={draft.wabaId}
                              onChange={(e) => setDraft((prev) => ({ ...prev, wabaId: e.target.value }))}
                              placeholder="123456789012345"
                              className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-100"
                            />
                          )}
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Nama Template (APPROVED)</label>
                          <input
                            type="text"
                            value={draft.wabaTemplateName}
                            onChange={(e) => setDraft((prev) => ({ ...prev, wabaTemplateName: e.target.value }))}
                            placeholder="mutasi_kas_update"
                            className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-100"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Bahasa (Opsional)</label>
                          <input
                            type="text"
                            value={draft.wabaLanguage}
                            onChange={(e) => setDraft((prev) => ({ ...prev, wabaLanguage: e.target.value }))}
                            placeholder="id"
                            className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-100"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right column: Trigger events + Preview */}
                <div className="lg:col-span-5 space-y-5">
                  <div className="p-4 sm:p-5 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-3.5">
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Pemicu Notifikasi Otomatis
                    </p>

                    <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.notifyOnCreate}
                        onChange={(e) => setDraft((prev) => ({ ...prev, notifyOnCreate: e.target.checked }))}
                        className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-[#5b16f5] focus:ring-[#5b16f5]"
                      />
                      <span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200 block">Mutasi Kas Baru (Masuk / Keluar / Gaji)</span>
                        <span className="text-[11px] text-slate-400">Kirim bukti otomatis setiap kali transaksi baru tersimpan.</span>
                      </span>
                    </label>

                    <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.notifyOnDelete}
                        onChange={(e) => setDraft((prev) => ({ ...prev, notifyOnDelete: e.target.checked }))}
                        className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-[#5b16f5] focus:ring-[#5b16f5]"
                      />
                      <span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200 block">Penghapusan Mutasi Kas</span>
                        <span className="text-[11px] text-slate-400">Kirim notifikasi audit jika ada catatan mutasi yang dihapus.</span>
                      </span>
                    </label>

                    <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.notifyOnDebtKas}
                        onChange={(e) => setDraft((prev) => ({ ...prev, notifyOnDebtKas: e.target.checked }))}
                        className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-[#5b16f5] focus:ring-[#5b16f5]"
                      />
                      <span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200 block">Mutasi Kas dari Buku Hutang</span>
                        <span className="text-[11px] text-slate-400">Kirim bukti saat pinjaman masuk kas atau pembayaran angsuran hutang.</span>
                      </span>
                    </label>

                    <label className="flex items-start gap-2.5 text-xs cursor-pointer pt-2.5 border-t border-slate-100 dark:border-slate-800">
                      <input
                        type="checkbox"
                        checked={draft.includeRunningBalance}
                        onChange={(e) => setDraft((prev) => ({ ...prev, includeRunningBalance: e.target.checked }))}
                        className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-[#5b16f5] focus:ring-[#5b16f5]"
                      />
                      <span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200 block">Sertakan Saldo Cabang Terkini</span>
                        <span className="text-[11px] text-slate-400">Tampilkan saldo kas keseluruhan cabang pada pesan bukti mutasi.</span>
                      </span>
                    </label>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-900 text-slate-200 border border-slate-800 text-[11px] font-mono leading-relaxed whitespace-pre-wrap">
                    <p className="text-[10px] font-sans font-bold uppercase tracking-wider text-indigo-400 mb-2">
                      Pratinjau Template Aktif (Mutasi Kas Baru)
                    </p>
                    {renderWaTemplatePreview(activeTemplates.createMutation, {
                      judul: '🟢 *BUKTI MUTASI KAS MASUK*',
                      cabang: currentUser.cabang,
                      status: 'UPDATE MUTASI BARU',
                      tanggal: '2026-11-25',
                      waktu: '25 Nov 2026, 10:15:30 WIB',
                      kategori: 'Masuk',
                      keterangan: 'Setoran Penjualan Harian',
                      nominal: 'Rp 1.500.000',
                      saldo: 'Rp 12.500.000',
                      baris_saldo: draft.includeRunningBalance ? '💰 *Saldo Cabang Terkini:* *Rp 12.500.000*' : '',
                      operator: `${currentUser.username} (${currentUser.role})`,
                      ref: `hb_${currentUser.cabang}_preview`
                    })}
                  </div>
                </div>
              </div>
            )}

            {activeSection === 'templates' && (
              <div className="space-y-5">
                {/* Template Selector Pills */}
                <div className="flex flex-wrap items-center gap-2">
                  {WA_TEMPLATE_METADATA.map((meta) => {
                    const isSelected = selectedTemplateKey === meta.key;
                    return (
                      <button
                        key={meta.key}
                        type="button"
                        onClick={() => setSelectedTemplateKey(meta.key)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                          isSelected
                            ? 'bg-[#5b16f5] border-[#5b16f5] text-white shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {meta.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Editor + Placeholder Chips */}
                  <div className="lg:col-span-7 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          Edit Template: {currentMeta.label}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {currentMeta.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleResetTemplate(selectedTemplateKey)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset Bawaan</span>
                      </button>
                    </div>

                    <textarea
                      ref={templateEditorRef}
                      rows={14}
                      value={activeTemplates[selectedTemplateKey]}
                      onChange={(e) => handleTemplateChange(selectedTemplateKey, e.target.value)}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-xs font-mono leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#5b16f5]/30 focus:border-[#5b16f5]"
                      placeholder="Tulis format pesan WhatsApp..."
                    />

                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Klik variabel untuk menyisipkan ke template:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {currentMeta.placeholders.map((ph) => (
                          <button
                            key={ph.token}
                            type="button"
                            onClick={() => handleInsertPlaceholder(ph.token)}
                            title={ph.desc}
                            className="px-2.5 py-1 rounded-lg border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-[11px] font-mono font-semibold text-[#5b16f5] dark:text-indigo-300 transition-colors cursor-pointer"
                          >
                            {ph.token}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Live Preview */}
                  <div className="lg:col-span-5 space-y-3">
                    <div className="p-4 sm:p-5 rounded-2xl bg-slate-900 text-slate-100 border border-slate-800 space-y-3">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                          Pratinjau Pesan WhatsApp
                        </span>
                        <span className="text-[11px] text-slate-400">{currentMeta.label}</span>
                      </div>
                      <pre className="text-xs font-sans whitespace-pre-wrap leading-relaxed text-slate-200 break-words">
                        {renderedPreview || '(Template kosong)'}
                      </pre>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      Tip: Gunakan tanda <span className="font-mono font-bold">*teks*</span> untuk huruf tebal atau{' '}
                      <span className="font-mono font-bold">_teks_</span> untuk huruf miring di WhatsApp.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Shared Footer Actions */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isSending || draft.receivers.length === 0}
                onClick={() => onSendTest({ ...draft, templates: activeTemplates })}
                className="min-h-[42px] py-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSending ? 'Mengirim...' : 'Tes Kirim WA'}</span>
              </button>

              <button
                type="submit"
                className="min-h-[42px] py-2 px-5 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                {saveFeedback ? <Check className="w-4 h-4 text-emerald-300" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{saveFeedback || 'Simpan Pengaturan & Template WA'}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Log Pengiriman Bukti Mutasi &amp; Slip Gaji ({currentUser.username})
              </h4>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Menampilkan {deliveryLogs.length} pengiriman terakhir
              </span>
            </div>

            {deliveryLogs.length === 0 ? (
              <div className="p-8 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada notifikasi WhatsApp dikirim dari akun ini. Update mutasi kas atau klik "Tes Kirim WA" untuk melihat riwayat pengiriman realtime.
              </div>
            ) : (
              <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
                {deliveryLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-bold ${
                            log.success
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : log.state === 'processing' || log.state === 'unknown'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {log.success ? 'Terkirim' : log.state === 'unknown' ? 'Status Belum Pasti' : 'Gagal'}
                        </span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="font-mono font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                          {log.receiver}
                        </span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="font-mono font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                          {formatRupiahShort(log.nominal)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {log.ket} — {log.message}
                      </p>
                      <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500 tabular-nums">
                        {new Date(log.timestamp).toLocaleString('id-ID')} · Ref: {log.clientMsgId}
                      </p>
                    </div>

                    {log.channel !== 'waba' && log.clientMsgId && (
                      <button
                        type="button"
                        disabled={checkingMsgId === log.clientMsgId}
                        onClick={async () => {
                          setCheckingMsgId(log.clientMsgId);
                          await onRefreshMessageStatus(log.clientMsgId, log.deviceId);
                          setCheckingMsgId(null);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <RefreshCw className={`w-3 h-3 ${checkingMsgId === log.clientMsgId ? 'animate-spin' : ''}`} />
                        Cek Status
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
