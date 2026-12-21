import React, { useState, useEffect, useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Search,
  Share2,
  FileDown,
  Sun,
  Moon,
  Loader2,
  CheckCircle2,
  LogOut,
  RefreshCw,
  Calendar,
  X,
  ShieldCheck,
  AlertTriangle,
  LayoutDashboard,
  Users,
  Scale,
  Receipt,
  Clock,
  Send,
  Database,
  Bell,
  Menu,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  ArrowUpRight,
  Smartphone,
  FileText,
  Pencil,
  Check,
  KeyRound,
  MessageSquare,
  Server,
  Zap,
  Package,
  Shield,
  Sliders,
  SlidersHorizontal,
  Activity,
  PanelLeftClose,
  PanelLeftOpen,
  UserCircle2,
  Camera,
  Wifi
} from 'lucide-react';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import {
  UserAccount,
  AvatarGender,
  Transaction,
  TransactionJenis,
  Employee,
  AppNotification,
  AccountWaConfig,
  WaDeliveryLogItem,
  PayslipDetails,
  PlnTokenDetails,
  AssetItem,
  AssetCustomerUsage,
  AssetReplacementLog,
  AppSettingsPublic
} from './types';
import DashboardChart, { CashflowCompositionCard } from './components/DashboardChart';
import TransactionForm from './components/TransactionForm';
import EmployeeForm from './components/EmployeeForm';
import ConfirmDeleteModal from './components/ConfirmDeleteModal';
import KirimiNotificationPanel, { normalizeReceiverPreview } from './components/KirimiNotificationPanel';
import MySqlMigrationModal from './components/MySqlMigrationModal';
import PayslipModal from './components/PayslipModal';
import ChangePasswordModal from './components/ChangePasswordModal';
import AvatarPickerModal from './components/AvatarPickerModal';
import AccountAvatar, { normalizeAvatarGender } from './components/AccountAvatar';
import AssetManagement from './components/AssetManagement';
import AccountManagementPanel from './components/AccountManagementPanel';
import AppSettingsPanel from './components/AppSettingsPanel';
import MonitoringDashboard, { MonitoringSubTab } from './components/MonitoringDashboard';
import MikrotikSessionPanel, { MikrotikSubTab } from './components/MikrotikSessionPanel';
import type { ExportableUserAccount } from './utils/mysqlExport';
import { formatPeriodeBulan, generatePayslipPdf, normalizeEmployeeWa } from './utils/payslipPdf';
import { normalizeDate, getTodayStr } from './utils';
import { DEFAULT_WA_TEMPLATES } from './utils/waTemplates';
import { unlockMonitoringAudio } from './utils/monitoringVoice';
import {
  resolveAccountPermissions,
  isSuperadminUser,
  isMonitoringUser,
  canAccessMenu,
  canPerformAction
} from './utils/permissions';
import {
  buildApiUrl,
  DEFAULT_ONLINE_BACKEND_URL,
  getSavedApiBaseUrl,
  isAiStudioPreviewHost,
  normalizeApiBaseUrl,
  saveApiBaseUrl
} from './utils/apiClient';
import DebtManagement, { Debt } from './components/DebtManagement';
import HyperboostLogo from './components/HyperboostLogo';
import { PWAInstallButton, AndroidInstallBanner } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

const AUTH_SESSION_STORAGE_KEY = 'hyperboost_auth_session';
const ACTIVE_TAB_STORAGE_KEY = 'hyperboost_active_tab';
const SIDEBAR_HIDDEN_STORAGE_KEY = 'hyperboost_sidebar_hidden';
const IDLE_TIMEOUT_MS = 10 * 60 * 1000;

interface StoredAuthSession {
  token: string;
  user: UserAccount;
  lastActivityAt: number;
}

export default function App() {
  // Theme state
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('hyperboost_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'light';
  });

  // Auth & session states (persisted safely across page reload with 10-min idle auto-logout)
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(localStorage.getItem(AUTH_SESSION_STORAGE_KEY));
  });
  const [authToken, setAuthToken] = useState<string>('');
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [bootstrapCabangInput, setBootstrapCabangInput] = useState('Pusat');
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [authError, setAuthError] = useState('');
  const [isVerifyingAuth, setIsVerifyingAuth] = useState(false);
  const [deleteModalError, setDeleteModalError] = useState<string | null>(null);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [isAvatarPickerOpen, setIsAvatarPickerOpen] = useState(false);

  // Backend Server Connection state (supports AI Studio Preview -> https://hyperboost.my.id/keuangan)
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(() => getSavedApiBaseUrl());
  const [apiServerInput, setApiServerInput] = useState<string>(() => getSavedApiBaseUrl() || DEFAULT_ONLINE_BACKEND_URL);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverProbeStatus, setServerProbeStatus] = useState<'checking' | 'connected' | 'local-no-db' | 'error'>('checking');
  const [serverProbeDetail, setServerProbeDetail] = useState('');

  // Realtime Server Clock offset (ms difference = serverTimeMs - Date.now())
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState<number>(0);
  const [clockNowMs, setClockNowMs] = useState<number>(() => Date.now());
  const lastActivityAtRef = React.useRef<number>(Date.now());
  const lastPersistActivityRef = React.useRef<number>(0);

  // Business Data States
  const [allTransactions, setAllTransactions] = useState<Transaction[]>([]);
  const [allEmployees, setAllEmployees] = useState<Employee[]>([]);
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [assetUsages, setAssetUsages] = useState<AssetCustomerUsage[]>([]);
  const [assetReplacements, setAssetReplacements] = useState<AssetReplacementLog[]>([]);
  const [isFetchingDatabase, setIsFetchingDatabase] = useState(false);
  const [isWritingDatabase, setIsWritingDatabase] = useState(false);

  // Global App Branding & Multi-Device Sync Settings
  const DEFAULT_APP_SETTINGS_PUBLIC: AppSettingsPublic = {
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
  const [appSettingsPublic, setAppSettingsPublic] = useState<AppSettingsPublic>(DEFAULT_APP_SETTINGS_PUBLIC);
  const websiteLogoFullUrl =
    appSettingsPublic.hasWebsiteLogo && appSettingsPublic.websiteLogoUrl
      ? buildApiUrl(appSettingsPublic.websiteLogoUrl.replace(/^\/+/, ''))
      : null;
  const lastKnownSyncVersionRef = React.useRef<number>(1);

  // Debt Management State list (Requirement: input & clear debt with local cache)
  const [debts, setDebts] = useState<Debt[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('hyperboost_debts');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            return parsed;
          }
        }
      } catch (err) {
        console.log("Failed to load debts cache", err);
      }
    }
    return [];
  });

  useEffect(() => {
    localStorage.setItem('hyperboost_debts', JSON.stringify(debts));
  }, [debts]);

  // Filter & Search states
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'All' | TransactionJenis>('All');
  const [dateRange, setDateRange] = useState({ start: '', end: '' });

  // Tabbed navigation state with directional animation tracking
  const TAB_ORDER = [
    'monitoring',
    'ringkasan',
    'kas',
    'hutang',
    'staf',
    'asset',
    'mikrotik-session',
    'wa-setting',
    'account-management',
    'app-settings'
  ] as const;
  type DashboardTabId = (typeof TAB_ORDER)[number];
  const [activeDashboardTab, setActiveDashboardTab] = useState<DashboardTabId>(() => {
    if (typeof window !== 'undefined') {
      const savedTab = localStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
      if (savedTab && (TAB_ORDER as readonly string[]).includes(savedTab)) {
        return savedTab as DashboardTabId;
      }
    }
    return 'ringkasan';
  });
  const [tabDirection, setTabDirection] = useState<number>(1);
  const [monitoringSubTab, setMonitoringSubTab] = useState<MonitoringSubTab>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('hyperboost_monitoring_subtab');
      if (saved === 'dashboard' || saved === 'rules') return saved;
    }
    return 'dashboard';
  });
  const [mikrotikSubTab, setMikrotikSubTab] = useState<MikrotikSubTab>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('hyperboost_mikrotik_subtab');
      if (saved === 'monitoring' || saved === 'contacts' || saved === 'rules') return saved;
    }
    return 'monitoring';
  });
  const [expandedSidebarMenus, setExpandedSidebarMenus] = useState<Record<string, boolean>>(() => ({
    monitoring: true,
    'mikrotik-session': true
  }));

  const handleSelectMonitoringSubTab = (subTab: MonitoringSubTab) => {
    setMonitoringSubTab(subTab);
    try {
      localStorage.setItem('hyperboost_monitoring_subtab', subTab);
    } catch {
      // ignore storage errors
    }
  };

  const handleSelectMikrotikSubTab = (subTab: MikrotikSubTab) => {
    setMikrotikSubTab(subTab);
    try {
      localStorage.setItem('hyperboost_mikrotik_subtab', subTab);
    } catch {
      // ignore storage errors
    }
  };

  const handleSwitchTab = (nextTab: DashboardTabId) => {
    if (nextTab === 'monitoring' || nextTab === 'mikrotik-session') {
      setExpandedSidebarMenus((prev) => ({ ...prev, [nextTab]: true }));
    }
    if (nextTab === activeDashboardTab) return;
    const currentIdx = TAB_ORDER.indexOf(activeDashboardTab);
    const nextIdx = TAB_ORDER.indexOf(nextTab);
    setTabDirection(nextIdx >= currentIdx ? 1 : -1);
    setActiveDashboardTab(nextTab);
    try {
      localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, nextTab);
    } catch {
      // ignore storage errors
    }
  };

  // Daily statistics target date (Requirement #1)
  const [selectedDailyDate, setSelectedDailyDate] = useState(() => {
    return getTodayStr();
  });

  // Multi-delete row checkboxes (Requirement #3)
  const [selectedTrxKeys, setSelectedTrxKeys] = useState<string[]>([]);
  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);
  const [isMySqlExportOpen, setIsMySqlExportOpen] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarHidden, setIsDesktopSidebarHidden] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem(SIDEBAR_HIDDEN_STORAGE_KEY) === 'true';
    }
    return false;
  });
  const [isNotifPopoverOpen, setIsNotifPopoverOpen] = useState(false);
  const [overviewPage, setOverviewPage] = useState(1);

  const toggleDesktopSidebar = () => {
    setIsDesktopSidebarHidden((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_HIDDEN_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Per-employee WhatsApp number & status cache + payslip breakdown snapshots
  const [employeeWaMap, setEmployeeWaMap] = useState<Record<string, { noWa: string; status?: string }>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('hyperboost_employee_wa_map');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch {
        // ignore storage parse failure
      }
    }
    return {};
  });
  const [payslipSnapshots, setPayslipSnapshots] = useState<Record<string, PayslipDetails>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('hyperboost_payslip_snapshots');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch {
        // ignore storage parse failure
      }
    }
    return {};
  });
  const [payslipModalDetails, setPayslipModalDetails] = useState<PayslipDetails | null>(null);
  const [isSendingPayslipWa, setIsSendingPayslipWa] = useState(false);
  const [editingWaTarget, setEditingWaTarget] = useState<{ key: string; nama: string; cabang: string; value: string } | null>(null);

  // Track deleted transaction keys and IDs to ensure permanent deletion feedback (fallback client-side persistence)
  const [deletedTrxIdentifiers, setDeletedTrxIdentifiers] = useState<{ ids: string[], keys: string[] }>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('hyperboost_deleted_trx_identifiers');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && Array.isArray(parsed.ids) && Array.isArray(parsed.keys)) {
            return {
              ids: parsed.ids.map(String),
              keys: parsed.keys.map(String)
            };
          }
        }
      } catch (err) {
        console.error("Failed to load deleted transaction cache", err);
      }
    }
    return { ids: [], keys: [] };
  });

  // Save deleted identifiers to localStorage when they change
  useEffect(() => {
    localStorage.setItem('hyperboost_deleted_trx_identifiers', JSON.stringify(deletedTrxIdentifiers));
  }, [deletedTrxIdentifiers]);

  // Read raw storage cache directly to bypass React state closure stale limits
  const getDeletedIdentifiersFromStorage = () => {
    try {
      const saved = localStorage.getItem('hyperboost_deleted_trx_identifiers');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.ids) && Array.isArray(parsed.keys)) {
          return parsed;
        }
      }
    } catch (e) {
      console.error("Error reading localStorage", e);
    }
    return deletedTrxIdentifiers;
  };

  // Dynamic notification state
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [toastAlert, setToastAlert] = useState<{ id: string; title: string; desc: string; type: 'success' | 'info' | 'warning' } | null>(null);

  // Per-account Kirimi WhatsApp notification configuration & logs
  const DEFAULT_WA_CONFIG: AccountWaConfig = {
    enabled: false,
    receivers: [],
    channel: 'qr_standard',
    deviceId: '',
    wabaId: '',
    wabaTemplateName: '',
    wabaLanguage: 'id',
    notifyOnCreate: true,
    notifyOnDelete: true,
    notifyOnDebtKas: true,
    includeRunningBalance: true,
    templates: { ...DEFAULT_WA_TEMPLATES }
  };
  const [accountWaConfig, setAccountWaConfig] = useState<AccountWaConfig>(DEFAULT_WA_CONFIG);
  const [waDeliveryLogs, setWaDeliveryLogs] = useState<WaDeliveryLogItem[]>([]);
  const [isSendingWaNotif, setIsSendingWaNotif] = useState(false);
  const [sendingRowKey, setSendingRowKey] = useState<string | null>(null);

  const getAccountWaKey = (user: UserAccount) => {
    return `${user.username}::${user.cabang}`.toLowerCase();
  };

  const getEmployeeWaKey = (cabang: string, nama: string) => {
    return `${(cabang || 'Default').trim()}::${(nama || '').trim()}`.toLowerCase();
  };

  const readEmployeeWaMapFromStorage = (): Record<string, { noWa: string; status?: string }> => {
    try {
      const saved = localStorage.getItem('hyperboost_employee_wa_map');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore
    }
    return employeeWaMap;
  };

  const saveEmployeeWaNumber = async (nama: string, cabang: string, noWa: string, status?: string) => {
    const norm = normalizeEmployeeWa(noWa);
    const cleanWa = norm.valid ? norm.value : noWa.trim();
    const key = getEmployeeWaKey(cabang, nama);

    setEmployeeWaMap((prev) => {
      const next = {
        ...prev,
        [key]: {
          noWa: cleanWa,
          status: status || prev[key]?.status || 'Karyawan Tetap'
        }
      };
      localStorage.setItem('hyperboost_employee_wa_map', JSON.stringify(next));
      return next;
    });

    setAllEmployees((prev) =>
      prev.map((emp) =>
        emp.cabang === cabang && emp.nama.toLowerCase() === nama.toLowerCase()
          ? { ...emp, noWa: cleanWa, status: status || emp.status }
          : emp
      )
    );

    if (authToken) {
      try {
        await fetch(buildApiUrl('api/employees/wa'), {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`
          },
          body: JSON.stringify({ nama, noWa: cleanWa, status })
        });
      } catch (err) {
        console.error('Failed to sync employee WA to MySQL', err);
      }
    }
  };

  const savePayslipSnapshot = (trxId: string, trxKey: string, details: PayslipDetails) => {
    setPayslipSnapshots((prev) => {
      const next = { ...prev };
      if (trxId) next[`id:${trxId}`] = details;
      if (trxKey) next[`key:${trxKey}`] = details;
      localStorage.setItem('hyperboost_payslip_snapshots', JSON.stringify(next));
      return next;
    });
  };

  const loadAccountWaSettings = async (user: UserAccount, tokenOverride?: string) => {
    const accountKey = getAccountWaKey(user);
    const activeToken = tokenOverride || authToken;
    let resolvedConfig: AccountWaConfig | null = null;

    // 1. Check localStorage per-account store
    try {
      const savedAll = localStorage.getItem('hyperboost_wa_account_configs');
      if (savedAll) {
        const parsed = JSON.parse(savedAll);
        if (parsed && parsed[accountKey]) {
          resolvedConfig = { ...DEFAULT_WA_CONFIG, ...parsed[accountKey] };
        }
      }
    } catch (err) {
      console.error('Failed to parse WA account configs', err);
    }

    // 2. Fetch server-side settings & logs for this account from MySQL/server
    if (activeToken) {
      try {
        const res = await fetch(buildApiUrl(`api/wa-settings/${encodeURIComponent(accountKey)}`), {
          headers: { Authorization: `Bearer ${activeToken}` }
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.logs)) {
            setWaDeliveryLogs(data.logs);
          }
          if (data.settings) {
            resolvedConfig = {
              ...DEFAULT_WA_CONFIG,
              ...data.settings,
              templates: {
                ...DEFAULT_WA_TEMPLATES,
                ...(data.settings.templates || {})
              }
            };
          }
        }
      } catch (err) {
        console.error('Failed to sync server WA settings', err);
      }
    }

    // 3. Seed from MySQL user row if present and no saved config yet
    if (!resolvedConfig && user.defaultWaReceiver) {
      const rawTargets = user.defaultWaReceiver
        .split(/[,;]/)
        .map((s) => normalizeReceiverPreview(s))
        .filter((r) => r.valid)
        .map((r) => r.value);

      if (rawTargets.length > 0) {
        resolvedConfig = {
          ...DEFAULT_WA_CONFIG,
          enabled: true,
          receivers: Array.from(new Set(rawTargets))
        };
      }
    }

    setAccountWaConfig(resolvedConfig || DEFAULT_WA_CONFIG);
  };

  const handleSaveAccountWaConfig = async (updated: AccountWaConfig) => {
    if (!currentUser) return;
    const accountKey = getAccountWaKey(currentUser);
    setAccountWaConfig(updated);

    try {
      const savedAll = localStorage.getItem('hyperboost_wa_account_configs');
      const parsed = savedAll ? JSON.parse(savedAll) : {};
      parsed[accountKey] = updated;
      localStorage.setItem('hyperboost_wa_account_configs', JSON.stringify(parsed));
    } catch (err) {
      console.error('Failed to persist WA config locally', err);
    }

    try {
      await fetch(buildApiUrl(`api/wa-settings/${encodeURIComponent(accountKey)}`), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify(updated)
      });
    } catch (err) {
      console.error('Failed to sync WA config to server', err);
    }

    pushNotification(
      'Pengaturan WA Akun Tersimpan',
      updated.enabled
        ? `Notifikasi otomatis aktif untuk ${updated.receivers.length} tujuan pada akun ${currentUser.username}.`
        : `Notifikasi otomatis dinonaktifkan untuk akun ${currentUser.username}.`,
      'success'
    );
  };

  const dispatchKirimiNotification = async (params: {
    configOverride?: AccountWaConfig;
    userOverride?: UserAccount;
    eventType: 'create' | 'delete' | 'debt_inflow' | 'debt_payment' | 'manual_resend' | 'test';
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
    silentIfDisabled?: boolean;
  }) => {
    const user = params.userOverride || currentUser;
    const cfg = params.configOverride || accountWaConfig;
    if (!user) return;

    if (params.silentIfDisabled && (!cfg.enabled || cfg.receivers.length === 0)) {
      return;
    }

    if (cfg.receivers.length === 0) {
      pushNotification(
        'Tujuan WA Belum Diatur',
        'Tambahkan nomor WhatsApp atau ID grup (@g.us) di menu Alat & Sistem -> Whatsapp API Setting.',
        'warning'
      );
      return;
    }

    const requestPayload = {
      receivers: cfg.receivers,
      channel: cfg.channel,
      deviceId: cfg.deviceId,
      wabaId: cfg.wabaId,
      wabaTemplateName: cfg.wabaTemplateName,
      wabaLanguage: cfg.wabaLanguage,
      account: {
        username: user.username,
        role: user.role,
        cabang: user.cabang
      },
      eventType: params.eventType,
      mutation: params.mutation,
      includeRunningBalance: cfg.includeRunningBalance,
      enableTypingEffect: false,
      templates: cfg.templates
    };

    const sendEndpoint = buildApiUrl('api/kirimi/send-mutation-receipt');
    console.info('[Kirimi Proxy] Outgoing payload:', {
      endpoint: sendEndpoint,
      ...requestPayload,
      deviceId: requestPayload.deviceId || '(default server KIRIMI_DEVICE_ID)',
      authInjection: 'server-side (.env via server.ts)'
    });

    setIsSendingWaNotif(true);
    try {
      const res = await fetch(sendEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify(requestPayload)
      });

      const contentType = res.headers.get('content-type') || '';
      const rawText = await res.text();
      if (!contentType.includes('application/json')) {
        console.warn('[Kirimi Proxy] Non-JSON response:', {
          httpStatus: res.status,
          contentType,
          bodyPreview: rawText.slice(0, 200)
        });
        pushNotification(
          'Server Proxy API Tidak Aktif',
          `Endpoint api/kirimi/send-mutation-receipt membalas non-JSON (HTTP ${res.status}). Pastikan backend server.ts aktif & proxy mengarah ke port 3000.`,
          'warning'
        );
        return;
      }

      let data: any = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        console.warn('[Kirimi Proxy] Invalid JSON response:', { httpStatus: res.status, rawText: rawText.slice(0, 200) });
        pushNotification(
          'Respons Proxy Tidak Valid',
          `Gagal membaca JSON dari server (HTTP ${res.status}).`,
          'warning'
        );
        return;
      }

      console.info('[Kirimi Proxy] Response:', {
        httpStatus: res.status,
        success: data.success,
        message: data.message,
        results: data.results
      });

      if (Array.isArray(data.logs)) {
        setWaDeliveryLogs(data.logs);
      }

      if (res.ok && data.success) {
        pushNotification(
          'Bukti Mutasi WA Terkirim',
          data.message || `Notifikasi Kirimi terkirim ke ${cfg.receivers.join(', ')}.`,
          'success'
        );
      } else {
        pushNotification(
          'Notifikasi WA Belum Terkirim',
          data.message || `Gagal mengirim notifikasi via API Kirimi (HTTP ${res.status}).`,
          'warning'
        );
      }
    } catch (err: any) {
      console.error('Kirimi dispatch error:', err);
      pushNotification(
        'Kendala Pengiriman WA',
        `Gagal menghubungi layanan proxy Kirimi (${err?.message || 'network error'}). Pastikan server.ts aktif.`,
        'warning'
      );
    } finally {
      setIsSendingWaNotif(false);
    }
  };

  const handleRefreshKirimiMessageStatus = async (clientMsgId: string, deviceId?: string) => {
    if (!currentUser) return;
    const accountKey = getAccountWaKey(currentUser);
    try {
      const res = await fetch(buildApiUrl('api/kirimi/message-status'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify({
          clientMsgId,
          deviceId: deviceId || accountWaConfig.deviceId,
          accountKey
        })
      });
      const data = await res.json();
      if (res.ok && data.success && data.data) {
        setWaDeliveryLogs((prev) =>
          prev.map((item) =>
            item.clientMsgId === clientMsgId
              ? {
                  ...item,
                  state: data.data.state || item.state,
                  success: data.data.state === 'sent' ? true : data.data.state === 'failed' ? false : item.success,
                  messageId: data.data.message_id || item.messageId,
                  message: data.data.error_message || `Status Kirimi: ${data.data.state}`
                }
              : item
          )
        );
        pushNotification(
          'Status Pesan Diperbarui',
          `Ref ${clientMsgId}: status saat ini "${data.data.state}".`,
          data.data.state === 'failed' ? 'warning' : 'info'
        );
      } else {
        pushNotification('Cek Status Gagal', data.message || 'Tidak dapat memeriksa status pesan.', 'warning');
      }
    } catch {
      pushNotification('Cek Status Gagal', 'Gagal menghubungi server saat memeriksa status pesan.', 'warning');
    }
  };

  const handleSendTestWa = async (configToTest: AccountWaConfig) => {
    await dispatchKirimiNotification({
      configOverride: configToTest,
      eventType: 'test',
      mutation: {
        tanggal: getTodayStr(),
        ket: 'Pengujian notifikasi bukti mutasi kas realtime (Kirimi API)',
        jenis: 'Masuk',
        nominal: 100000,
        saldoSetelah: totalSaldoCabang
      }
    });
  };

  const dispatchEmployeePayslipPdf = async (details: PayslipDetails): Promise<boolean> => {
    if (!currentUser) return false;
    const normWa = normalizeEmployeeWa(details.noWa);
    if (!normWa.valid) {
      pushNotification(
        'Nomor WA Karyawan Belum Valid',
        normWa.error || 'Lengkapi nomor WhatsApp karyawan terlebih dahulu.',
        'warning'
      );
      return false;
    }

    setIsSendingPayslipWa(true);
    try {
      const { base64, fileName } = await generatePayslipPdf(
        { ...details, noWa: normWa.value },
        { websiteLogoUrl: websiteLogoFullUrl, appName: appSettingsPublic.appName }
      );
      const res = await fetch(buildApiUrl('api/kirimi/send-payslip'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify({
          receiver: normWa.value,
          deviceId: accountWaConfig.deviceId || '',
          pdfBase64: base64,
          fileName,
          payslip: { ...details, noWa: normWa.value },
          templates: accountWaConfig.templates
        })
      });

      const contentType = res.headers.get('content-type') || '';
      const rawText = await res.text();
      if (!contentType.includes('application/json')) {
        pushNotification(
          'Server Proxy API Tidak Aktif',
          `Endpoint api/kirimi/send-payslip membalas non-JSON (HTTP ${res.status}). Pastikan server.ts aktif.`,
          'warning'
        );
        return false;
      }

      const data = JSON.parse(rawText);
      if (Array.isArray(data.logs)) {
        setWaDeliveryLogs(data.logs);
      }

      if (res.ok && data.success) {
        pushNotification(
          'Slip Gaji PDF Terkirim ke WA',
          data.message || `Slip gaji PDF berhasil dikirim ke ${details.namaKaryawan} (${normWa.value}).`,
          'success'
        );
        return true;
      }

      pushNotification(
        'Pengiriman Slip Gaji WA Gagal',
        data.message || `Kirimi gagal mengirim PDF slip gaji (HTTP ${res.status}).`,
        'warning'
      );
      return false;
    } catch (err: any) {
      pushNotification(
        'Kendala Kirim Slip Gaji',
        `Gagal menghubungi server proxy Kirimi (${err?.message || 'network error'}).`,
        'warning'
      );
      return false;
    } finally {
      setIsSendingPayslipWa(false);
    }
  };

  const dispatchPlnTokenWa = async (
    plnDetails: PlnTokenDetails,
    tanggal: string,
    keterangan?: string
  ): Promise<boolean> => {
    if (!currentUser) return false;
    const normWa = normalizeEmployeeWa(plnDetails.noWa);
    if (!normWa.valid) {
      pushNotification(
        'No WhatsApp Penerima Belum Valid',
        normWa.error || 'Lengkapi nomor WhatsApp tujuan pengiriman token listrik PLN.',
        'warning'
      );
      return false;
    }

    setIsSendingWaNotif(true);
    try {
      const res = await fetch(buildApiUrl('api/kirimi/send-pln-token'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify({
          receiver: normWa.value,
          channel: accountWaConfig.channel === 'qr_fast' ? 'qr_fast' : 'qr_standard',
          deviceId: accountWaConfig.deviceId || '',
          tanggal,
          keterangan: keterangan || `Token Listrik PLN · IDPEL ${plnDetails.idPelanggan}`,
          plnDetails: {
            ...plnDetails,
            noWa: normWa.value,
            tanggal
          },
          templates: accountWaConfig.templates
        })
      });

      const contentType = res.headers.get('content-type') || '';
      const rawText = await res.text();
      if (!contentType.includes('application/json')) {
        pushNotification(
          'Server Proxy API Tidak Aktif',
          `Endpoint api/kirimi/send-pln-token membalas non-JSON (HTTP ${res.status}). Pastikan server.ts aktif.`,
          'warning'
        );
        return false;
      }

      const data = JSON.parse(rawText);
      if (Array.isArray(data.logs)) {
        setWaDeliveryLogs(data.logs);
      }

      if (res.ok && data.success) {
        pushNotification(
          'Token Listrik PLN Terkirim ke WA',
          data.message || `Kode token PLN (${plnDetails.idPelanggan}) terkirim ke ${normWa.value}.`,
          'success'
        );
        return true;
      }

      pushNotification(
        'Pengiriman Token PLN WA Gagal',
        data.message || `Kirimi gagal mengirim Token PLN (HTTP ${res.status}).`,
        'warning'
      );
      return false;
    } catch (err: any) {
      pushNotification(
        'Kendala Kirim Token PLN',
        `Gagal menghubungi server proxy Kirimi (${err?.message || 'network error'}).`,
        'warning'
      );
      return false;
    } finally {
      setIsSendingWaNotif(false);
    }
  };

  const openPayslipModalForEmployee = (emp: Employee) => {
    const cabang = emp.cabang || currentUser?.cabang || 'Default';
    const cachedWa = readEmployeeWaMapFromStorage()[getEmployeeWaKey(cabang, emp.nama)];
    const todayStr = getTodayStr();
    setPayslipModalDetails({
      periode: formatPeriodeBulan(todayStr),
      namaKaryawan: emp.nama,
      jabatan: emp.jabatan || 'Staf',
      statusKaryawan: emp.status || cachedWa?.status || 'Karyawan Tetap',
      noWa: emp.noWa || cachedWa?.noWa || '',
      gapok: 0,
      tunjanganJabatan: 0,
      tunjanganKonsumsi: 0,
      bonusTarget: 0,
      potonganPph21: 0,
      potonganLain: 0,
      penerimaanBersih: 0,
      tanggalBayar: todayStr,
      cabang,
      namaPenandatangan: currentUser?.username || 'Finance Cabang',
      jabatanPenandatangan:
        currentUser?.role === 'Superadmin' ? 'Manajer Operasional' : currentUser?.role || 'Manajer Operasional'
    });
  };

  const openPayslipModalForTransaction = (trx: Transaction) => {
    const trxKey = getTrxKey(trx);
    const snap =
      (trx.id ? payslipSnapshots[`id:${trx.id}`] : undefined) ||
      payslipSnapshots[`key:${trxKey}`];
    if (snap) {
      const empMatch = allEmployees.find(
        (e) => e.cabang === trx.cabang && e.nama.toLowerCase() === snap.namaKaryawan.toLowerCase()
      );
      setPayslipModalDetails({
        ...snap,
        noWa: snap.noWa || empMatch?.noWa || ''
      });
      return;
    }

    // Parse "Gaji: <Nama> - ..."
    const ketStr = String(trx.ket || '');
    const match = ketStr.match(/^Gaji:\s*([^-]+?)(?:\s*-\s*(.*))?$/i);
    const guessedName = match ? match[1].trim() : ketStr;
    const empMatch = allEmployees.find(
      (e) =>
        e.cabang === (trx.cabang || currentUser?.cabang) &&
        e.nama.toLowerCase() === guessedName.toLowerCase()
    );
    const cabang = trx.cabang || currentUser?.cabang || 'Default';
    const cachedWa = empMatch
      ? readEmployeeWaMapFromStorage()[getEmployeeWaKey(cabang, empMatch.nama)]
      : undefined;
    const normDate = normalizeDate(trx.tanggal) || getTodayStr();
    const nom = Number(trx.nominal) || 0;

    setPayslipModalDetails({
      periode: formatPeriodeBulan(normDate),
      namaKaryawan: empMatch?.nama || guessedName || 'Karyawan',
      jabatan: empMatch?.jabatan || 'Staf Operasional',
      statusKaryawan: empMatch?.status || cachedWa?.status || 'Karyawan Tetap',
      noWa: empMatch?.noWa || cachedWa?.noWa || '',
      gapok: nom,
      tunjanganJabatan: 0,
      tunjanganKonsumsi: 0,
      bonusTarget: 0,
      potonganPph21: 0,
      potonganLain: 0,
      penerimaanBersih: nom,
      tanggalBayar: normDate,
      cabang,
      namaPenandatangan: currentUser?.username || 'Finance Cabang',
      jabatanPenandatangan:
        currentUser?.role === 'Superadmin' ? 'Manajer Operasional' : currentUser?.role || 'Manajer Operasional'
    });
  };

  const handleManualSendRowWa = async (trx: Transaction) => {
    if (trx.jenis === 'Gaji Karyawan' && accountWaConfig.receivers.length === 0) {
      openPayslipModalForTransaction(trx);
      return;
    }

    const key = getTrxKey(trx);
    setSendingRowKey(key);
    try {
      if (trx.jenis === 'Kirim Token Listrik PLN' && trx.plnDetails?.noWa) {
        await dispatchPlnTokenWa(trx.plnDetails, normalizeDate(trx.tanggal), trx.ket);
        return;
      }

      await dispatchKirimiNotification({
        eventType: 'manual_resend',
        mutation: {
          id: trx.id,
          tanggal: normalizeDate(trx.tanggal),
          ket: trx.ket,
          jenis: trx.jenis,
          nominal: Number(trx.nominal) || 0,
          saldoSetelah: totalSaldoCabang
        }
      });
    } finally {
      setSendingRowKey(null);
    }
  };





  // Set theme class on load / change
  useEffect(() => {
    const root = window.document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('hyperboost_theme', theme);
  }, [theme]);

  // Handle Toast dismissals automatically
  useEffect(() => {
    if (toastAlert) {
      const timer = setTimeout(() => {
        setToastAlert(null);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [toastAlert]);

  // Unique identifier for each transaction raw line (Requirement #3)
  const getTrxKey = (trx: Transaction) => {
    return `${trx.tanggal}|${trx.ket}|${trx.jenis}|${trx.nominal}`;
  };

  // Trigger Toast alerts inside the app
  const pushNotification = (title: string, message: string, type: 'success' | 'warning' | 'info' | 'error' = 'info') => {
    const newNotif: AppNotification = {
      id: Math.random().toString(36).substring(4),
      title,
      message,
      timestamp: new Date(),
      type,
      isRead: false
    };

    setNotifications(prev => [newNotif, ...prev]);
    setToastAlert({
      id: newNotif.id,
      title,
      desc: message,
      type: type === 'error' ? 'warning' : type
    });
  };

  const syncServerClock = (serverTimeMs?: number) => {
    if (typeof serverTimeMs === 'number' && Number.isFinite(serverTimeMs)) {
      const offset = serverTimeMs - Date.now();
      setServerTimeOffsetMs(offset);
      setClockNowMs(Date.now() + offset);
    }
  };

  const getClientDeviceHint = () => {
    if (typeof window === 'undefined') return '';
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((window.navigator as any).standalone);
    const screenInfo = window.screen ? `${window.screen.width}x${window.screen.height}` : '';
    return [isStandalone ? 'PWA App Android' : 'Web Browser', screenInfo].filter(Boolean).join(' · ');
  };

  const applyAppSettingsPublic = (incoming?: Partial<AppSettingsPublic> | null, announceIfChanged = false) => {
    if (!incoming || typeof incoming !== 'object') return;
    const next: AppSettingsPublic = {
      appName: String(incoming.appName || 'HYPERBOOST Finance'),
      hasWebsiteLogo: Boolean(incoming.hasWebsiteLogo),
      hasAndroidLogo: Boolean(incoming.hasAndroidLogo),
      websiteLogoUrl: incoming.websiteLogoUrl || null,
      androidLogoUrl: incoming.androidLogoUrl || null,
      syncVersion: Number(incoming.syncVersion) || 1,
      syncNote: String(incoming.syncNote || ''),
      lastSyncedBy: String(incoming.lastSyncedBy || ''),
      lastSyncedAt: incoming.lastSyncedAt || null
    };

    const prevVer = lastKnownSyncVersionRef.current;
    lastKnownSyncVersionRef.current = next.syncVersion;
    setAppSettingsPublic(next);

    if (typeof document !== 'undefined') {
      if (next.appName) {
        document.title = `${next.appName} | Manajemen Keuangan Cabang`;
      }
      const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
      if (manifestLink) {
        manifestLink.href = buildApiUrl(`api/manifest.webmanifest?v=${next.syncVersion}`);
      }
      if (next.hasWebsiteLogo && next.websiteLogoUrl) {
        const iconUrl = buildApiUrl(next.websiteLogoUrl.replace(/^\/+/, ''));
        const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
        if (favicon) favicon.href = iconUrl;
      }
      if (next.hasAndroidLogo && next.androidLogoUrl) {
        const androidIconUrl = buildApiUrl(next.androidLogoUrl.replace(/^\/+/, ''));
        const appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
        if (appleIcon) appleIcon.href = androidIconUrl;
      }
    }

    if (announceIfChanged && next.syncVersion > prevVer) {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations().then((regs) => {
          regs.forEach((r) => void r.update());
        }).catch(() => {});
      }
      pushNotification(
        `Pembaruan Aplikasi v${next.syncVersion}`,
        next.syncNote || 'Pengaturan branding dan data terbaru telah disinkronkan dari Superadmin.',
        'info'
      );
    }
  };

  const persistAuthSession = (tokenVal: string, userVal: UserAccount) => {
    const now = Date.now();
    lastActivityAtRef.current = now;
    lastPersistActivityRef.current = now;
    try {
      const payload: StoredAuthSession = {
        token: tokenVal,
        user: userVal,
        lastActivityAt: now
      };
      localStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  };

  const probeServerHealth = async (targetBase: string) => {
    const healthUrl = buildApiUrl('api/health', targetBase);
    try {
      const res = await fetch(healthUrl, { cache: 'no-store' });
      const rawText = await res.text();
      let json: any = null;
      try {
        json = rawText ? JSON.parse(rawText) : null;
      } catch {
        json = null;
      }
      if (!json || typeof json !== 'object') {
        return {
          reachable: false,
          isHtml: /^\s*</.test(rawText),
          mysqlConnected: false,
          error: `Server tidak mengembalikan API JSON (HTTP ${res.status}).`
        };
      }
      syncServerClock(json.serverTimeMs);
      return {
        reachable: true,
        isHtml: false,
        mysqlConnected: Boolean(json.mysqlConnected),
        serverTimeMs: json.serverTimeMs as number | undefined
      };
    } catch (err: any) {
      return {
        reachable: false,
        isHtml: false,
        mysqlConnected: false,
        error: err?.message || 'Gagal menghubungi server.'
      };
    }
  };

  // Auto-detect Debian online backend when running inside AI Studio preview & verify bootstrap status
  useEffect(() => {
    let cancelled = false;

    const initBackendConnection = async () => {
      let activeBase = getSavedApiBaseUrl();
      setServerProbeStatus('checking');

      const initialProbe = await probeServerHealth(activeBase);
      if (cancelled) return;

      if ((!initialProbe.reachable || !initialProbe.mysqlConnected) && !activeBase && isAiStudioPreviewHost()) {
        const remoteProbe = await probeServerHealth(DEFAULT_ONLINE_BACKEND_URL);
        if (cancelled) return;
        if (remoteProbe.reachable && remoteProbe.mysqlConnected) {
          activeBase = saveApiBaseUrl(DEFAULT_ONLINE_BACKEND_URL);
          setApiBaseUrl(activeBase);
          setApiServerInput(activeBase);
          setServerProbeStatus('connected');
          setServerProbeDetail(`Terhubung otomatis ke server online (${activeBase})`);
          setShowServerConfig(false);
        } else {
          setServerProbeStatus('local-no-db');
          setServerProbeDetail(
            remoteProbe.error ||
              'Preview AI Studio belum dapat mengakses API JSON di hyperboost.my.id/keuangan (pastikan kode server.ts terbaru sudah di-deploy di Debian).'
          );
          setShowServerConfig(true);
        }
      } else if (initialProbe.reachable && initialProbe.mysqlConnected) {
        setServerProbeStatus('connected');
        setServerProbeDetail(
          activeBase ? `Terhubung ke ${activeBase}` : 'Terhubung ke server backend & MySQL aktif'
        );
        setShowServerConfig(false);
      } else if (initialProbe.reachable && !initialProbe.mysqlConnected) {
        setServerProbeStatus('local-no-db');
        setServerProbeDetail('Server aktif tetapi MySQL belum terhubung pada endpoint ini.');
        setShowServerConfig(true);
      } else {
        setServerProbeStatus('error');
        setServerProbeDetail(initialProbe.error || 'Server backend belum terjangkau.');
        setShowServerConfig(true);
      }

      if (!cancelled) {
        try {
          const sRes = await fetch(buildApiUrl('api/app-settings/public', activeBase), { cache: 'no-store' });
          if (sRes.ok) {
            const sData = await sRes.json();
            if (sData?.settings && !cancelled) {
              applyAppSettingsPublic(sData.settings, false);
            }
          }
        } catch {
          // keep default branding when public settings endpoint unavailable
        }
      }

      if (!isLoggedIn) {
        try {
          const bRes = await fetch(buildApiUrl('api/auth/bootstrap-status', activeBase));
          if (bRes.ok) {
            const bData = await bRes.json();
            syncServerClock(bData?.serverTimeMs);
            if (!cancelled) {
              setNeedsBootstrap(bData?.needsBootstrap === true);
            }
          }
        } catch {
          if (!cancelled) setNeedsBootstrap(false);
        }
      }
    };

    void initBackendConnection();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl]);

  // Restore active auth session on browser page reload / refresh
  useEffect(() => {
    let cancelled = false;

    const restoreSessionOnLoad = async () => {
      let rawStored: string | null = null;
      try {
        rawStored = localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
      } catch {
        rawStored = null;
      }

      if (!rawStored) {
        setIsRestoringSession(false);
        return;
      }

      let parsed: StoredAuthSession | null = null;
      try {
        parsed = JSON.parse(rawStored) as StoredAuthSession;
      } catch {
        parsed = null;
      }

      if (!parsed || !parsed.token || !parsed.user) {
        localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
        setIsRestoringSession(false);
        return;
      }

      const elapsedIdle = Date.now() - (Number(parsed.lastActivityAt) || 0);
      if (elapsedIdle >= IDLE_TIMEOUT_MS && !isMonitoringUser(parsed.user)) {
        localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
        setIsRestoringSession(false);
        setAuthError('Sesi berakhir otomatis karena tidak ada aktivitas selama 10 menit.');
        return;
      }

      try {
        let baseToUse = getSavedApiBaseUrl();
        if (!baseToUse && isAiStudioPreviewHost()) {
          const localCheck = await probeServerHealth('');
          if (!localCheck.reachable || !localCheck.mysqlConnected) {
            const remoteCheck = await probeServerHealth(DEFAULT_ONLINE_BACKEND_URL);
            if (remoteCheck.reachable && remoteCheck.mysqlConnected) {
              baseToUse = saveApiBaseUrl(DEFAULT_ONLINE_BACKEND_URL);
              if (!cancelled) {
                setApiBaseUrl(baseToUse);
                setApiServerInput(baseToUse);
              }
            }
          }
        }

        const res = await fetch(buildApiUrl('api/auth/me', baseToUse), {
          headers: { Authorization: `Bearer ${parsed.token}` }
        });

        if (res.status === 401) {
          localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
          if (!cancelled) setIsRestoringSession(false);
          return;
        }

        const rawText = await res.text();
        const data = rawText ? JSON.parse(rawText) : null;
        if (res.ok && data?.success && data.user && !cancelled) {
          const restoredRole = data.user.role || 'User';
          const activeToken = data.renewedToken || parsed.token;
          const restoredUser: UserAccount = {
            id: data.user.id,
            username: data.user.username,
            role: restoredRole,
            cabang: data.user.cabang || 'Default',
            defaultWaReceiver: data.user.defaultWaReceiver || undefined,
            avatarGender: normalizeAvatarGender(data.user.avatarGender),
            permissions: resolveAccountPermissions(restoredRole, data.user.permissions),
            isActive: data.user.isActive !== false
          };
          syncServerClock(data.serverTimeMs);
          if (data.appSettings) {
            applyAppSettingsPublic(data.appSettings, false);
          }
          setAuthToken(activeToken);
          setCurrentUser(restoredUser);
          setNeedsBootstrap(false);
          persistAuthSession(activeToken, restoredUser);
          await loadAccountWaSettings(restoredUser, activeToken);
          if (Array.isArray(data.waLogs)) {
            setWaDeliveryLogs(data.waLogs);
          }
          applyServerSnapshotToState(data, restoredUser.cabang);
          setIsLoggedIn(true);
        }
      } catch (err) {
        console.error('Session restore failed:', err);
      } finally {
        if (!cancelled) {
          setIsRestoringSession(false);
        }
      }
    };

    void restoreSessionOnLoad();
    return () => {
      cancelled = true;
    };
  }, []);

  // Live 1-second server-synchronized clock ticker
  useEffect(() => {
    if (!isLoggedIn) return;
    setClockNowMs(Date.now() + serverTimeOffsetMs);
    const timer = window.setInterval(() => {
      setClockNowMs(Date.now() + serverTimeOffsetMs);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isLoggedIn, serverTimeOffsetMs]);

  // 10-minute idle auto-logout watchdog + cross-tab session sync (Monitoring role stays standby ON)
  useEffect(() => {
    if (!isLoggedIn || !currentUser) return;

    const onStorageSync = (e: StorageEvent) => {
      if (e.key === AUTH_SESSION_STORAGE_KEY && !e.newValue) {
        handleLogout('manual');
      }
    };
    window.addEventListener('storage', onStorageSync);

    // Role Monitoring stays standby ON without 10-minute idle logout unless logged out by user
    if (isMonitoringUser(currentUser)) {
      const keepAliveInterval = window.setInterval(async () => {
        if (!authToken) return;
        try {
          const res = await fetch(buildApiUrl('api/auth/me'), {
            headers: { Authorization: `Bearer ${authToken}` }
          });
          if (res.status === 401) {
            handleLogout('manual');
            return;
          }
          if (res.ok) {
            const data = await res.json();
            const nextToken = data?.renewedToken || authToken;
            if (nextToken !== authToken) {
              setAuthToken(nextToken);
            }
            persistAuthSession(nextToken, currentUser);
          }
        } catch {
          // ignore transient network failure so standby monitoring stays active
        }
      }, 8 * 60 * 1000);

      return () => {
        window.removeEventListener('storage', onStorageSync);
        window.clearInterval(keepAliveInterval);
      };
    }

    const recordActivity = () => {
      const now = Date.now();
      lastActivityAtRef.current = now;
      if (now - lastPersistActivityRef.current >= 5000 && authToken && currentUser) {
        lastPersistActivityRef.current = now;
        try {
          const payload: StoredAuthSession = {
            token: authToken,
            user: currentUser,
            lastActivityAt: now
          };
          localStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(payload));
        } catch {
          // ignore storage quota errors
        }
      }
    };

    const checkIdleExpiry = () => {
      let latestActivity = lastActivityAtRef.current;
      try {
        const storedRaw = localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
        if (!storedRaw) {
          handleLogout('idle');
          return;
        }
        const stored = JSON.parse(storedRaw) as StoredAuthSession;
        if (typeof stored.lastActivityAt === 'number' && stored.lastActivityAt > latestActivity) {
          latestActivity = stored.lastActivityAt;
          lastActivityAtRef.current = latestActivity;
        }
      } catch {
        // ignore parse issues
      }
      if (Date.now() - latestActivity >= IDLE_TIMEOUT_MS) {
        handleLogout('idle');
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
      'click'
    ];
    events.forEach((evt) => window.addEventListener(evt, recordActivity, { passive: true }));
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkIdleExpiry();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const idleInterval = window.setInterval(checkIdleExpiry, 15_000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, recordActivity));
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('storage', onStorageSync);
      window.clearInterval(idleInterval);
    };
  }, [isLoggedIn, authToken, currentUser]);

  // Multi-device live sync poller for appSettings (logos + syncVersion)
  useEffect(() => {
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(buildApiUrl('api/app-settings/public'), { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.settings) {
          const remoteVer = Number(data.settings.syncVersion) || 1;
          const changed = remoteVer > lastKnownSyncVersionRef.current;
          applyAppSettingsPublic(data.settings, true);
          if (changed && isLoggedIn && authToken && currentUser) {
            void refreshDatabase(true);
          }
        }
      } catch {
        // silent network retry next tick
      }
    }, 25_000);

    return () => window.clearInterval(timer);
  }, [isLoggedIn, authToken, currentUser]);

  const handleSaveBackendUrl = async (targetRaw: string) => {
    const parsed = normalizeApiBaseUrl(targetRaw);
    if (!parsed.valid) {
      setAuthError(parsed.error || 'URL backend tidak valid.');
      return;
    }
    const saved = saveApiBaseUrl(parsed.value);
    setApiBaseUrl(saved);
    setApiServerInput(saved || '');
    setAuthError('');
    setServerProbeStatus('checking');
    const probe = await probeServerHealth(saved);
    if (probe.reachable && probe.mysqlConnected) {
      setServerProbeStatus('connected');
      setServerProbeDetail(
        saved ? `Terhubung ke ${saved}` : 'Terhubung ke server lokal'
      );
      setShowServerConfig(false);
      pushNotification('Server Backend Terhubung', `API MySQL siap diakses di ${saved || 'server lokal'}.`, 'success');
    } else {
      setServerProbeStatus('error');
      const errMsg = probe.error || 'Endpoint belum mengembalikan status MySQL aktif.';
      setServerProbeDetail(errMsg);
      setShowServerConfig(true);
      setAuthError(errMsg);
    }
  };

  const applyServerSnapshotToState = (
    data: {
      transactions?: Transaction[];
      employees?: Employee[];
      debts?: Debt[];
      assets?: AssetItem[];
      assetUsages?: AssetCustomerUsage[];
      assetReplacements?: AssetReplacementLog[];
      payslipSnapshots?: Record<string, PayslipDetails>;
      appSettings?: AppSettingsPublic;
    },
    userCabang: string
  ) => {
    const rawTrxs = Array.isArray(data.transactions) ? data.transactions : [];
    const deletedCache = getDeletedIdentifiersFromStorage();
    const filteredTrxs = rawTrxs.filter((t) => {
      if (t.id && deletedCache.ids.map(String).includes(String(t.id))) return false;
      return !deletedCache.keys.includes(getTrxKey(t));
    });
    setAllTransactions(filteredTrxs);

    const waMapSnapshot = readEmployeeWaMapFromStorage();
    const rawEmployees = Array.isArray(data.employees) ? data.employees : [];
    const mergedEmployees: Employee[] = rawEmployees.map((emp) => {
      const cabang = emp.cabang || userCabang || 'Default';
      const localEntry = waMapSnapshot[getEmployeeWaKey(cabang, emp.nama)];
      const resolvedWa = emp.noWa ? normalizeEmployeeWa(emp.noWa).value || emp.noWa : localEntry?.noWa || '';
      return {
        ...emp,
        cabang,
        noWa: resolvedWa,
        status: emp.status || localEntry?.status || 'Karyawan Tetap'
      };
    });
    setAllEmployees(mergedEmployees);

    const mappedDebts = Array.isArray(data.debts) ? data.debts : [];
    setDebts(mappedDebts);
    localStorage.setItem('hyperboost_debts', JSON.stringify(mappedDebts));

    if (Array.isArray(data.assets)) {
      setAssets(data.assets);
    }
    if (Array.isArray(data.assetUsages)) {
      setAssetUsages(data.assetUsages);
    }
    if (Array.isArray(data.assetReplacements)) {
      setAssetReplacements(data.assetReplacements);
    }

    if (data.appSettings) {
      applyAppSettingsPublic(data.appSettings, false);
    }

    if (data.payslipSnapshots && typeof data.payslipSnapshots === 'object') {
      setPayslipSnapshots((prev) => {
        const merged = { ...prev, ...data.payslipSnapshots };
        localStorage.setItem('hyperboost_payslip_snapshots', JSON.stringify(merged));
        return merged;
      });
    }
  };

  // Main login handler (MySQL backend)
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    void unlockMonitoringAudio();
    if (!usernameInput.trim() || !passwordInput) {
      setAuthError("Harap isi username dan password!");
      return;
    }

    setAuthError('');
    setIsVerifyingAuth(true);

    try {
      const endpoint = buildApiUrl(needsBootstrap ? 'api/auth/bootstrap' : 'api/auth/login');
      pushNotification(
        needsBootstrap ? "Membuat Akun Superadmin" : "Menghubungkan MySQL",
        needsBootstrap
          ? "Menyiapkan akun Superadmin pertama di database MySQL..."
          : "Memverifikasi kredensial akun ke database MySQL...",
        "info"
      );

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: usernameInput.trim(),
          password: passwordInput,
          deviceHint: getClientDeviceHint(),
          ...(needsBootstrap ? { cabang: bootstrapCabangInput.trim() || 'Pusat' } : {})
        })
      });

      const rawText = await response.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!data || typeof data !== 'object') {
        const looksLikeHtml = /^\s*</.test(rawText);
        let nonJsonMsg = `Respons server tidak valid (HTTP ${response.status}).`;
        if (response.status === 404 || response.status === 405) {
          nonJsonMsg = `Endpoint backend (${endpoint}) tidak ditemukan (HTTP ${response.status}). Pastikan server Node.js (server.ts) berjalan dan Nginx/Apache mem-proxy /api ke port 3000.`;
        } else if (response.status >= 502) {
          nonJsonMsg = `Server backend Node.js tidak merespons (HTTP ${response.status}). Pastikan proses server.ts aktif di port 3000.`;
        } else if (looksLikeHtml) {
          nonJsonMsg = `Server mengembalikan halaman HTML, bukan API JSON (HTTP ${response.status}). Hubungkan ke server online ${DEFAULT_ONLINE_BACKEND_URL} atau pastikan aplikasi dijalankan melalui server.ts.`;
          setServerProbeStatus('error');
          setServerProbeDetail(nonJsonMsg);
          setShowServerConfig(true);
        }
        setAuthError(nonJsonMsg);
        pushNotification("Server Backend Tidak Terjangkau", nonJsonMsg, "error");
        return;
      }

      if (response.ok && data.success && data.token && data.user) {
        const loggedRole = data.user.role || 'User';
        const loggedUser: UserAccount = {
          id: data.user.id,
          username: data.user.username,
          role: loggedRole,
          cabang: data.user.cabang || 'Default',
          defaultWaReceiver: data.user.defaultWaReceiver || undefined,
          avatarGender: normalizeAvatarGender(data.user.avatarGender),
          permissions: resolveAccountPermissions(loggedRole, data.user.permissions),
          isActive: data.user.isActive !== false
        };

        syncServerClock(data.serverTimeMs);
        if (data.appSettings) {
          applyAppSettingsPublic(data.appSettings, false);
        }
        setAuthToken(data.token);
        setCurrentUser(loggedUser);
        setNeedsBootstrap(false);
        persistAuthSession(data.token, loggedUser);
        await loadAccountWaSettings(loggedUser, data.token);
        if (Array.isArray(data.waLogs)) {
          setWaDeliveryLogs(data.waLogs);
        }

        applyServerSnapshotToState(data, loggedUser.cabang);
        if (isMonitoringUser(loggedUser) || !canAccessMenu(loggedUser, 'dasbor')) {
          const fallbackMenu = allDashboardTabs.find((t) => canAccessMenu(loggedUser, t.permKey));
          if (fallbackMenu) {
            handleSwitchTab(fallbackMenu.id);
          }
        }
        setIsLoggedIn(true);

        pushNotification(
          "Selamat Datang!",
          `Berhasil masuk sebagai ${loggedUser.role}${
            isMonitoringUser(loggedUser) ? ' (Semua Cabang)' : ` di Cabang ${loggedUser.cabang}`
          } (MySQL Terhubung)`,
          "success"
        );
      } else {
        const errMsg = data?.message || "Username atau password salah! Periksa data user_accounts di MySQL.";
        setAuthError(errMsg);
        pushNotification("Gagal Masuk", errMsg, "error");
      }
    } catch (err: any) {
      console.error(err);
      const detail = err?.message ? ` (${err.message})` : '';
      const msg = `Tidak dapat menghubungi server backend API${detail}. Pastikan server Node.js aktif dan CORS di server.ts mengizinkan pratinjau AI Studio.`;
      setAuthError(msg);
      setShowServerConfig(true);
      pushNotification("Kesalahan Koneksi", msg, "error");
    } finally {
      setIsVerifyingAuth(false);
    }
  };

  // Re-fetch database seamlessly from MySQL
  const refreshDatabase = async (silent = false) => {
    if (isFetchingDatabase || !authToken || !currentUser) return;
    setIsFetchingDatabase(true);
    try {
      if (!silent) {
        pushNotification("Sinkronisasi MySQL", "Mengambil data transaksi, hutang, dan karyawan terbaru dari MySQL...", "info");
      }
      const response = await fetch(buildApiUrl('api/finance/snapshot'), {
        headers: { Authorization: `Bearer ${authToken}` }
      });

      if (response.status === 401) {
        handleLogout();
        pushNotification("Sesi Kedaluwarsa", "Silakan masuk kembali untuk melanjutkan.", "warning");
        return;
      }

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Gagal memuat snapshot MySQL.');
      }

      syncServerClock(data.serverTimeMs);
      applyServerSnapshotToState(data, currentUser.cabang);
      setSelectedTrxKeys([]);

      if (!silent) {
        pushNotification("Sinkronisasi Selesai", "Data keuangan dan database karyawan paling mutakhir berhasil dimuat dari MySQL.", "success");
      }
    } catch (err: any) {
      console.error(err);
      pushNotification("Sinkronisasi Gagal", err?.message || "Gagal memuat data keuangan terbaru dari MySQL.", "error");
    } finally {
      setIsFetchingDatabase(false);
    }
  };

  // Fetch complete latest snapshot (including user accounts) for MySQL export/backup
  const fetchSnapshotForMigration = async (): Promise<ExportableUserAccount[]> => {
    if (!currentUser || !authToken) return [];
    const response = await fetch(buildApiUrl('api/migration/snapshot'), {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    if (!response.ok) {
      throw new Error('Gagal memuat snapshot migrasi dari MySQL.');
    }
    const data = await response.json();

    if (currentUser.role.toLowerCase() === 'superadmin') {
      const branchOnly = {
        transactions: (data.transactions || []).filter((t: Transaction) => t.cabang === currentUser.cabang),
        employees: (data.employees || []).filter((e: Employee) => e.cabang === currentUser.cabang),
        debts: (data.debts || []).filter((d: Debt) => d.cabang === currentUser.cabang)
      };
      applyServerSnapshotToState(branchOnly, currentUser.cabang);
    } else {
      applyServerSnapshotToState(data, currentUser.cabang);
    }

    return Array.isArray(data.userAccounts) ? data.userAccounts : [currentUser];
  };

  // Save new Transaction to MySQL
  const handleSaveTransaction = async (trxData: {
    tanggal: string;
    ket: string;
    jenis: TransactionJenis;
    nominal: number;
    isEncrypted?: boolean;
    passcodeUsed?: string;
    payslipDetails?: PayslipDetails;
    sendPayslipWa?: boolean;
    updatedEmployeeWa?: { nama: string; cabang: string; noWa: string };
    plnDetails?: PlnTokenDetails;
    sendPlnWa?: boolean;
  }) => {
    if (!currentUser || !authToken) return;
    setIsWritingDatabase(true);

    if (trxData.updatedEmployeeWa) {
      void saveEmployeeWaNumber(
        trxData.updatedEmployeeWa.nama,
        trxData.updatedEmployeeWa.cabang,
        trxData.updatedEmployeeWa.noWa
      );
    }

    const generatedId = String(Date.now() + Math.floor(Math.random() * 1000));
    const trxKey = `${trxData.tanggal}|${trxData.ket}|${trxData.jenis}|${trxData.nominal}`;
    if (trxData.payslipDetails) {
      savePayslipSnapshot(generatedId, trxKey, trxData.payslipDetails);
    }

    try {
      pushNotification("Menyimpan ke MySQL", "Mengirim mutasi dana baru ke database MySQL...", "info");
      const response = await fetch(buildApiUrl('api/transactions'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          id: generatedId,
          tanggal: trxData.tanggal,
          ket: trxData.ket,
          jenis: trxData.jenis,
          nominal: trxData.nominal,
          isEncrypted: trxData.isEncrypted,
          payslipDetails: trxData.payslipDetails,
          updatedEmployeeWa: trxData.updatedEmployeeWa,
          plnDetails: trxData.plnDetails
        })
      });

      const result = await response.json();

      if (response.ok && result.status === "success") {
        pushNotification(
          "Transaksi Tersimpan",
          `Mutasi senilai Rp. ${trxData.nominal.toLocaleString('id-ID')} tersimpan ke MySQL cabang ${currentUser.cabang}.`,
          "success"
        );
        const projectedSaldo =
          typeof result.saldoAkhir === 'number'
            ? result.saldoAkhir
            : totalSaldoCabang + (trxData.jenis === 'Masuk' ? trxData.nominal : -trxData.nominal);

        await refreshDatabase(true);

        if (trxData.jenis === 'Gaji Karyawan' && trxData.sendPayslipWa && trxData.payslipDetails?.noWa) {
          void dispatchEmployeePayslipPdf(trxData.payslipDetails);
        }

        if (trxData.jenis === 'Kirim Token Listrik PLN' && trxData.sendPlnWa && trxData.plnDetails?.noWa) {
          void dispatchPlnTokenWa(trxData.plnDetails, trxData.tanggal, trxData.ket);
        }

        if (accountWaConfig.enabled && accountWaConfig.notifyOnCreate) {
          void dispatchKirimiNotification({
            eventType: 'create',
            mutation: {
              id: generatedId,
              tanggal: trxData.tanggal,
              ket: trxData.ket,
              jenis: trxData.jenis,
              nominal: trxData.nominal,
              saldoSetelah: projectedSaldo
            },
            silentIfDisabled: true
          });
        }
      } else {
        pushNotification("Penulisan Gagal", result.message || "Gagal menyimpan transaksi ke MySQL.", "error");
      }
    } catch (err) {
      console.error(err);
      pushNotification("Penulisan Gagal", "Terjadi error jaringan saat menyimpan data ke MySQL.", "error");
    } finally {
      setIsWritingDatabase(false);
    }
  };

  // Save new Employee (staf) to MySQL
  const handleSaveEmployee = async (empData: {
    nama: string;
    jabatan: string;
    noWa: string;
    status: string;
  }) => {
    if (!currentUser || !authToken) return;
    setIsWritingDatabase(true);

    try {
      pushNotification("Menambahkan Karyawan", "Menyimpan data karyawan baru ke MySQL...", "info");
      const response = await fetch(buildApiUrl('api/employees'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify(empData)
      });

      const result = await response.json();

      if (response.ok && result.status === "success") {
        void saveEmployeeWaNumber(empData.nama, currentUser.cabang, empData.noWa, empData.status);
        pushNotification(
          "Staf Baru Bergabung",
          `Registrasi staf ${empData.nama} (WA: ${empData.noWa}) berhasil disimpan ke MySQL Cabang ${currentUser.cabang}.`,
          "success"
        );
        await refreshDatabase(true);
      } else {
        pushNotification("Pencatatan Gagal", result.message || "Gagal mendaftarkan karyawan ke MySQL.", "error");
      }
    } catch (err) {
      console.error(err);
      pushNotification("Pencatatan Gagal", "Koneksi terputus saat menyimpan karyawan ke MySQL.", "error");
    } finally {
      setIsWritingDatabase(false);
    }
  };

  // Synchronize debt records from MySQL
  const syncDebtsFromMysql = async () => {
    await refreshDatabase(false);
  };

  // Add new Debt to MySQL ledger, optionally recording Cash-Inflow atomically
  const handleAddDebt = async (debtData: Omit<Debt, 'id' | 'terbayar' | 'cabang'>, addToCashInflow: boolean) => {
    if (!currentUser || !authToken) return;

    setIsWritingDatabase(true);
    try {
      pushNotification("Mencatat Hutang", "Menyimpan rincian hutang ke database MySQL...", "info");
      const response = await fetch(buildApiUrl('api/debts'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          ...debtData,
          addToCashInflow
        })
      });
      const result = await response.json();

      if (response.ok && result.status === "success") {
        pushNotification(
          "Hutang Didaftarkan",
          `Rincian hutang ke ${debtData.pemberiPinjaman} sebesar Rp. ${debtData.jumlah.toLocaleString('id-ID')} berhasil disimpan di MySQL.`,
          "success"
        );
        await refreshDatabase(true);

        if (addToCashInflow && accountWaConfig.enabled && accountWaConfig.notifyOnDebtKas) {
          void dispatchKirimiNotification({
            eventType: 'debt_inflow',
            mutation: {
              tanggal: debtData.tanggal,
              ket: `Hutang: ${debtData.pemberiPinjaman} - ${debtData.keterangan}`,
              jenis: 'Masuk',
              nominal: debtData.jumlah,
              saldoSetelah: typeof result.saldoAkhir === 'number' ? result.saldoAkhir : totalSaldoCabang + debtData.jumlah
            },
            silentIfDisabled: true
          });
        }
      } else {
        pushNotification("Pencatatan Gagal", result.message || "Gagal menyimpan hutang ke MySQL.", "error");
      }
    } catch (err) {
      console.error(err);
      pushNotification("Pencatatan Gagal", "Koneksi gagal saat menyimpan hutang ke MySQL.", "error");
    } finally {
      setIsWritingDatabase(false);
    }
  };

  // Pay existing Debt: atomically updates debt & inserts OUTFLOW (Keluar) transaction in MySQL
  const handlePayDebt = async (debtId: string, amount: number, date: string) => {
    if (!currentUser || !authToken) return;

    const targetDebt = debts.find(d => d.id === debtId);
    if (!targetDebt) return;

    setIsWritingDatabase(true);
    try {
      pushNotification("Pembayaran Hutang", "Memproses pembayaran hutang dan mutasi kas di MySQL...", "info");
      const response = await fetch(buildApiUrl('api/debts/pay'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({ debtId, amount, date })
      });
      const result = await response.json();

      if (response.ok && result.status === "success") {
        pushNotification(
          "Pembayaran Tersinkronisasi",
          `Berhasil memotong kas sebesar Rp. ${amount.toLocaleString('id-ID')} untuk angsuran ke ${targetDebt.pemberiPinjaman}.`,
          "success"
        );
        await refreshDatabase(true);

        if (accountWaConfig.enabled && accountWaConfig.notifyOnDebtKas) {
          void dispatchKirimiNotification({
            eventType: 'debt_payment',
            mutation: {
              tanggal: date,
              ket: `Bayar Hutang [${targetDebt.pemberiPinjaman}]: ${targetDebt.keterangan}`,
              jenis: 'Keluar',
              nominal: amount,
              saldoSetelah: typeof result.saldoAkhir === 'number' ? result.saldoAkhir : totalSaldoCabang - amount
            },
            silentIfDisabled: true
          });
        }
      } else {
        pushNotification("Pembayaran Gagal", result.message || "Gagal memproses pembayaran hutang.", "error");
      }
    } catch (err) {
      console.error(err);
      pushNotification("Pembayaran Gagal", "Koneksi gagal saat memproses pembayaran hutang ke MySQL.", "error");
    } finally {
      setIsWritingDatabase(false);
    }
  };

  // Deletion logic verified on MySQL server
  const handleDeleteSelected = async (authPasscode: string) => {
    if (!currentUser || !authToken || selectedTrxKeys.length === 0) return;

    const count = selectedTrxKeys.length;
    setDeleteModalError(null);
    setIsWritingDatabase(true);

    const toDelete = filteredTransactions.filter(t => selectedTrxKeys.includes(getTrxKey(t)));

    try {
      const response = await fetch(buildApiUrl('api/transactions/delete'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          authPasscode,
          transaksi: toDelete.map(t => ({
            id: t.id,
            tanggal: t.tanggal,
            ket: t.ket,
            jenis: t.jenis,
            nominal: t.nominal
          }))
        })
      });

      const result = await response.json();

      if (!response.ok || result.status !== 'success') {
        const msg = result.message || 'Gagal menghapus mutasi di database MySQL.';
        setDeleteModalError(msg);
        pushNotification("Penghapusan Ditolak", msg, "warning");
        return;
      }

      setSelectedTrxKeys([]);
      setIsConfirmDeleteOpen(false);
      await refreshDatabase(true);

      pushNotification(
        "Mutasi Berhasil Dihapus",
        `${count} catatan mutasi keuangan berhasil dihapus permanen dari MySQL.`,
        "success"
      );

      if (accountWaConfig.enabled && accountWaConfig.notifyOnDelete) {
        const deletedTotal = toDelete.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0);
        const netDelta = toDelete.reduce(
          (acc, item) => acc + (item.jenis === 'Masuk' ? -(Number(item.nominal) || 0) : Number(item.nominal) || 0),
          0
        );
        void dispatchKirimiNotification({
          eventType: 'delete',
          mutation: {
            tanggal: getTodayStr(),
            ket: `Penghapusan ${count} catatan mutasi kas`,
            jenis: count === 1 ? toDelete[0].jenis : 'Mutasi Terpilih',
            nominal: deletedTotal,
            count,
            itemsSummary: toDelete.map(
              (item) => `[${normalizeDate(item.tanggal)}] ${item.ket} (${item.jenis} · ${formatRupiah(Number(item.nominal) || 0)})`
            ),
            saldoSetelah: totalSaldoCabang + netDelta
          },
          silentIfDisabled: true
        });
      }
    } catch (err) {
      console.error(err);
      setDeleteModalError('Gagal menghubungi server MySQL untuk menghapus data.');
    } finally {
      setIsWritingDatabase(false);
    }
  };

  const handleClearNotifications = () => {
    setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
    setToastAlert(null);
  };

  const handleReadNotification = (id: string) => {
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
  };

  const handleRenewMonitoringToken = React.useCallback(
    (nextToken: string) => {
      if (!nextToken || nextToken === authToken) return;
      setAuthToken(nextToken);
      if (currentUser) {
        persistAuthSession(nextToken, currentUser);
      }
    },
    [authToken, currentUser]
  );

  const handleAvatarGenderUpdated = (nextGender: AvatarGender) => {
    if (!currentUser) return;
    const updatedUser: UserAccount = {
      ...currentUser,
      avatarGender: normalizeAvatarGender(nextGender)
    };
    setCurrentUser(updatedUser);
    if (authToken) {
      persistAuthSession(authToken, updatedUser);
    }
    pushNotification('Avatar Profil Diperbarui', 'Icon akun Anda berhasil disesuaikan dan tersimpan.', 'success');
  };

  const handleLogout = (reason: 'manual' | 'idle' = 'manual') => {
    if (reason === 'manual' && authToken) {
      void fetch(buildApiUrl('api/auth/logout'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` }
      }).catch(() => {});
    }
    try {
      localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    setIsLoggedIn(false);
    setAuthToken('');
    setCurrentUser(null);
    setUsernameInput('');
    setPasswordInput('');
    setAllTransactions([]);
    setAllEmployees([]);
    setAssets([]);
    setAssetUsages([]);
    setAssetReplacements([]);
    setSelectedDailyDate(getTodayStr());
    setSelectedTrxKeys([]);
    setAccountWaConfig(DEFAULT_WA_CONFIG);
    setWaDeliveryLogs([]);
    setIsChangePasswordOpen(false);
    setIsAvatarPickerOpen(false);
    if (reason === 'idle') {
      setAuthError('Sesi berakhir otomatis karena tidak ada aktivitas selama 10 menit.');
      pushNotification(
        "Sesi Berakhir Otomatis",
        "Akun Anda keluar otomatis karena tidak ada aktivitas selama 10 menit.",
        "warning"
      );
    } else {
      pushNotification("Selesai Bekerja", "Berhasil keluar dari sistem keuangan HYPERBOOST.", "info");
    }
  };

  // Derived filtered Transactions for the table/chart representing the chosen branch
  const filteredTransactions = useMemo(() => {
    if (!currentUser) return [];

    let result = allTransactions.filter(t => t.cabang === currentUser.cabang);

    // Filter by type
    if (typeFilter !== 'All') {
      result = result.filter(t => t.jenis === typeFilter);
    }

    // Filter by Search Query
    if (searchTerm.trim() !== '') {
      const q = searchTerm.toLowerCase();
      result = result.filter(t => {
        const description = (t.ket || '').toLowerCase();
        const jenis = (t.jenis || '').toLowerCase();
        return description.includes(q) || jenis.includes(q);
      });
    }

    // Filter by date range
    if (dateRange.start) {
      result = result.filter(t => {
        const trxDate = normalizeDate(t.tanggal);
        return trxDate >= dateRange.start;
      });
    }
    if (dateRange.end) {
      result = result.filter(t => {
        const trxDate = normalizeDate(t.tanggal);
        return trxDate <= dateRange.end;
      });
    }

    return result;
  }, [allTransactions, currentUser, typeFilter, searchTerm, dateRange]);

  // Derived filtered Employees
  const filteredEmployees = useMemo(() => {
    if (!currentUser) return [];
    return allEmployees.filter(e => e.cabang === currentUser.cabang);
  }, [allEmployees, currentUser]);

  // Requirement #1: Daily Stats (Uang Masuk and Uang Keluar calculated and recorded per day)
  const stats = useMemo(() => {
    let totalMasuk = 0;
    let totalKeluar = 0;
    let masukCount = 0;
    let keluarCount = 0;

    // Filter transactions specifically for the chosen stats date (recorded per day) within branch,
    // synchronized with active search/filter queries (filteredTransactions)
    const dailyTrxs = filteredTransactions.filter(t => 
      normalizeDate(t.tanggal) === selectedDailyDate
    );

    dailyTrxs.forEach(t => {
      const nominalVal = Number(t.nominal) || 0;
      if (t.jenis === 'Masuk') {
        totalMasuk += nominalVal;
        masukCount++;
      } else {
        totalKeluar += nominalVal;
        keluarCount++;
      }
    });

    return {
      totalMasuk,
      totalKeluar,
      totalSaldo: totalMasuk - totalKeluar,
      count: dailyTrxs.length,
      masukCount,
      keluarCount
    };
  }, [filteredTransactions, selectedDailyDate]);

  // Calculate total balance and transaction count for the branch across ALL transactions (Requirement - Saldo Total)
  const totalSaldoCabang = useMemo(() => {
    if (!currentUser) return 0;
    let balance = 0;
    allTransactions.forEach(t => {
      if (t.cabang === currentUser.cabang) {
        const nominalVal = Number(t.nominal) || 0;
        if (t.jenis === 'Masuk') {
          balance += nominalVal;
        } else {
          balance -= nominalVal; // "Keluar" or "Gaji Karyawan"
        }
      }
    });
    return balance;
  }, [allTransactions, currentUser]);

  const totalTrxCountCabang = useMemo(() => {
    if (!currentUser) return 0;
    return allTransactions.filter(t => t.cabang === currentUser.cabang).length;
  }, [allTransactions, currentUser]);

  const totalHutangAktif = useMemo(() => {
    if (!currentUser) return 0;
    const activeCabangDebts = debts.filter(d => d.cabang === currentUser.cabang);
    const activeDebtsList = activeCabangDebts.filter(d => d.jumlah - d.terbayar > 0);
    return activeDebtsList.reduce((acc, curr) => acc + (curr.jumlah - curr.terbayar), 0);
  }, [debts, currentUser]);

  const kasSummary = useMemo(() => {
    let masukTotal = 0;
    let masukCount = 0;
    let keluarTotal = 0;
    let keluarCount = 0;
    let gajiTotal = 0;
    let gajiCount = 0;
    filteredTransactions.forEach((t) => {
      const val = Number(t.nominal) || 0;
      if (t.jenis === 'Masuk') {
        masukTotal += val;
        masukCount++;
      } else if (t.jenis === 'Gaji Karyawan') {
        gajiTotal += val;
        gajiCount++;
      } else {
        keluarTotal += val;
        keluarCount++;
      }
    });
    return { masukTotal, masukCount, keluarTotal, keluarCount, gajiTotal, gajiCount };
  }, [filteredTransactions]);

  const staffSummary = useMemo(() => {
    const total = filteredEmployees.length;
    const tetapCount = filteredEmployees.filter((e) => (e.status || 'Karyawan Tetap').toLowerCase().includes('tetap')).length;
    const waConnectedCount = filteredEmployees.filter((e) => Boolean(e.noWa && e.noWa.trim())).length;
    const totalGajiCabang = allTransactions
      .filter((t) => (!currentUser || t.cabang === currentUser.cabang) && t.jenis === 'Gaji Karyawan')
      .reduce((acc, t) => acc + (Number(t.nominal) || 0), 0);
    return { total, tetapCount, waConnectedCount, totalGajiCabang };
  }, [filteredEmployees, allTransactions, currentUser]);

  const serverClockParts = useMemo(() => {
    const dt = new Date(clockNowMs);
    try {
      const timeStr = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      })
        .format(dt)
        .replace(/\./g, ':');
      const dateStr = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      }).format(dt);
      return { timeStr: `${timeStr} WIB`, dateStr };
    } catch {
      return {
        timeStr: dt.toTimeString().slice(0, 8) + ' WIB',
        dateStr: dt.toLocaleDateString('id-ID')
      };
    }
  }, [clockNowMs]);

  // Currency utility formatting
  const formatRupiah = (val: number) => {
    const hasDecimal = val % 1 !== 0;
    return new Intl.NumberFormat('id-ID', { 
      style: 'currency', 
      currency: 'IDR', 
      minimumFractionDigits: hasDecimal ? 2 : 0,
      maximumFractionDigits: 2
    }).format(val);
  };

  // Format Date into user-friendly Indonesian format dynamically matched to the Selected Date
  const getFriendlyDailyDateLabel = (dateStr: string) => {
    if (!dateStr) return 'hari ini';
    const todayStr = getTodayStr();
    const months = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];
    let formattedDate = dateStr;
    try {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        const year = parts[0];
        const monthIdx = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        if (monthIdx >= 0 && monthIdx < 12) {
          formattedDate = `${day} ${months[monthIdx]} ${year}`;
        }
      }
    } catch (e) {}

    if (dateStr === todayStr) {
      return `hari ini (${formattedDate})`;
    }
    return `tanggal ${formattedDate}`;
  };

  // Export to clean Excel-compatible CSV file (Plaintext - Requirement #2)
  const exportToCSV = () => {
    if (filteredTransactions.length === 0) {
      pushNotification("Data Kosong", "Tidak ada data transaksi cabang untuk diekspor.", "warning");
      return;
    }

    pushNotification("Mengekspor Dokumen", "Mengompilasi berkas CSV laporan keuangan harian...", "info");

    let csvContent = "data:text/csv;charset=utf-8,";
    csvContent += "No,Tanggal,Keterangan,Jenis,Nominal (Rp),Cabang\r\n";

    filteredTransactions.forEach((t, index) => {
      const desc = t.ket || '';
      const safeDesc = desc.replace(/,/g, " / ");
      const normalizedDate = normalizeDate(t.tanggal);
      csvContent += `${index + 1},${normalizedDate},"${safeDesc}",${t.jenis},${t.nominal},${t.cabang}\r\n`;
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    const dateStr = getTodayStr();
    link.setAttribute("download", `Laporan_Keuangan_HYPERBOOST_${currentUser?.cabang}_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    pushNotification("Ekspor Berhasil", "Berkas laporan berkas terunduh di sistem lokal Anda.", "success");
  };

  // WhatsApp Laporan Builder (Plaintext - Requirement #2)
  const handleShareWhatsApp = () => {
    if (!currentUser) return;
    
    pushNotification("Membagikan Laporan", "Merakit format lapor harian untuk platform WhatsApp...", "info");

    let periodLabel = "";
    let trxsToExport = [];

    // Check if there is an active date range filter
    if (dateRange.start || dateRange.end) {
      const startLbl = dateRange.start ? new Date(dateRange.start).toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' }) : "Awal";
      const endLbl = dateRange.end ? new Date(dateRange.end).toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' }) : "Akhir";
      periodLabel = `${startLbl} - ${endLbl}`;
      
      // Use the already filtered transactions list which respects the active date range & search
      trxsToExport = filteredTransactions;
    } else {
      periodLabel = new Date(selectedDailyDate).toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
      trxsToExport = filteredTransactions.filter(t => normalizeDate(t.tanggal) === selectedDailyDate);
    }

    // Calculate sum for exported list
    const totalMasukExport = trxsToExport.filter(t => t.jenis === 'Masuk').reduce((sum, t) => sum + t.nominal, 0);
    const totalKeluarExport = trxsToExport.filter(t => t.jenis !== 'Masuk').reduce((sum, t) => sum + t.nominal, 0);

    // Calculate branch-wide remaining debt
    const activeCabangDebts = debts.filter(d => d.cabang === currentUser.cabang);
    const totalHutang = activeCabangDebts.reduce((acc, d) => acc + d.jumlah, 0);
    const totalHutangTerbayar = activeCabangDebts.reduce((acc, d) => acc + d.terbayar, 0);
    const sisaHutang = totalHutang - totalHutangTerbayar;

    let waText = "";
    waText += "📊 *MUTASI REPORT HYPERBOOST*\n";
    waText += `📍 *Cabang:* ${currentUser.cabang}\n`;
    waText += `📅 *Periode/Tanggal:* ${periodLabel}\n`;
    waText += "===================================\n";
    waText += `🟢 *Dana Masuk:* ${formatRupiah(totalMasukExport)}\n`;
    waText += `🔴 *Pengeluaran:* ${formatRupiah(totalKeluarExport)}\n`;
    waText += `💰 *SALDO KESELURUHAN CABANG:* *${formatRupiah(totalSaldoCabang)}*\n`;
    waText += `💸 *SISA HUTANG CABANG:* *${formatRupiah(sisaHutang)}*\n`;
    waText += `📊 *Banyak Transaksi:* ${trxsToExport.length} Transaksi\n`;
    waText += "===================================\n\n";
    
    waText += "📝 *Daftar Aliran Mutasi:*\n";
    if (trxsToExport.length === 0) {
      waText += "- Belum ada catatan mutasi untuk periode ini.\n";
    } else {
      trxsToExport.forEach(t => {
        const icon =
          t.jenis === 'Masuk'
            ? '✅'
            : t.jenis === 'Gaji Karyawan'
            ? '👤'
            : t.jenis === 'Kirim Token Listrik PLN'
            ? '⚡'
            : '❌';
        const tglStr = new Date(t.tanggal).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit' });
        waText += `${icon} [${tglStr}] *${t.ket}* | ${formatRupiah(t.nominal)}\n`;
      });
    }

    if (activeCabangDebts.length > 0) {
      waText += "\n===================================\n";
      waText += "📌 *Rincian Hutang Belum Lunas:*\n";
      const unpaidDebts = activeCabangDebts.filter(d => d.jumlah - d.terbayar > 0);
      if (unpaidDebts.length === 0) {
        waText += "✨ Semua hutang cabang telah lunas!\n";
      } else {
        unpaidDebts.forEach(d => {
          waText += `- *${d.pemberiPinjaman}* (${d.keterangan}): sisa *${formatRupiah(d.jumlah - d.terbayar)}* dari total ${formatRupiah(d.jumlah)}\n`;
        });
      }
    }

    waText += "\n_Pemberitahuan otomatis disalurkan oleh Sistem Administrasi Keuangan HYPERBOOST_";

    const urlWa = `https://api.whatsapp.com/send?text=${encodeURIComponent(waText)}`;
    window.open(urlWa, '_blank');
  };

  const tabPanelVariants = {
    enter: (direction: number) => ({
      opacity: 0,
      x: direction * 20,
      y: 4
    }),
    center: {
      opacity: 1,
      x: 0,
      y: 0
    },
    exit: (direction: number) => ({
      opacity: 0,
      x: direction * -20,
      y: -4
    })
  };

  const isSuperadmin = isSuperadminUser(currentUser);
  const isMonitoring = isMonitoringUser(currentUser);

  const allDashboardTabs: Array<{
    id: DashboardTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    permKey: 'monitoring' | 'dasbor' | 'mutasiKas' | 'bukuHutang' | 'dataKaryawan' | 'assetBarang' | 'mikrotikSession';
  }> = [
    { id: 'monitoring', label: 'Monitoring Cabang', icon: Activity, permKey: 'monitoring' },
    { id: 'ringkasan', label: 'Dasbor', icon: LayoutDashboard, permKey: 'dasbor' },
    { id: 'kas', label: 'Mutasi Kas', icon: Receipt, permKey: 'mutasiKas' },
    { id: 'hutang', label: 'Buku Hutang', icon: Scale, permKey: 'bukuHutang' },
    { id: 'staf', label: 'Data Karyawan', icon: Users, permKey: 'dataKaryawan' },
    { id: 'asset', label: 'Asset Barang', icon: Package, permKey: 'assetBarang' },
    { id: 'mikrotik-session', label: 'Mikrotik Session', icon: Wifi, permKey: 'mikrotikSession' }
  ];

  const dashboardTabs = allDashboardTabs.filter((tab) =>
    !currentUser ? true : canAccessMenu(currentUser, tab.permKey)
  );

  // Guard active tab if account permissions disallow the restored tab
  useEffect(() => {
    if (!isLoggedIn || !currentUser) return;
    const defaultAllowedTab = dashboardTabs[0]?.id || (isMonitoring ? 'monitoring' : 'ringkasan');
    if (
      (activeDashboardTab === 'account-management' || activeDashboardTab === 'app-settings') &&
      !isSuperadminUser(currentUser)
    ) {
      setActiveDashboardTab(defaultAllowedTab);
      return;
    }
    if (activeDashboardTab === 'wa-setting' && !canAccessMenu(currentUser, 'waSetting')) {
      setActiveDashboardTab(defaultAllowedTab);
      return;
    }
    const isMenuTab = allDashboardTabs.find((t) => t.id === activeDashboardTab);
    if (isMenuTab && !canAccessMenu(currentUser, isMenuTab.permKey)) {
      setActiveDashboardTab(defaultAllowedTab);
    }
  }, [isLoggedIn, currentUser, activeDashboardTab]);

  const unreadNotifCount = notifications.filter((n) => !n.isRead).length;
  const sortedLatestTransactions = useMemo(() => {
    return filteredTransactions
      .map((trx, idx) => ({
        trx,
        idx,
        normDate: normalizeDate(trx.tanggal),
        numericId: /^\d+$/.test(String(trx.id || '')) ? Number(trx.id) : 0
      }))
      .sort((a, b) => {
        if (a.normDate !== b.normDate) {
          return b.normDate.localeCompare(a.normDate);
        }
        if (a.numericId !== b.numericId) {
          return b.numericId - a.numericId;
        }
        return b.idx - a.idx;
      })
      .map((item) => item.trx);
  }, [filteredTransactions]);

  const overviewPageSize = 5;
  const overviewTotalPages = Math.max(1, Math.ceil(sortedLatestTransactions.length / overviewPageSize));
  const safeOverviewPage = Math.min(overviewPage, overviewTotalPages);
  const overviewRows = sortedLatestTransactions.slice(
    (safeOverviewPage - 1) * overviewPageSize,
    safeOverviewPage * overviewPageSize
  );
  const recentActivities = sortedLatestTransactions.slice(0, 4);

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex flex-col h-full justify-between px-4 py-6 text-white select-none overflow-y-auto">
      <div className="space-y-6">
        {/* Brand Header & Circular Account Avatar (clickable to change gender avatar) */}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setIsAvatarPickerOpen(true);
                if (isMobile) setIsMobileSidebarOpen(false);
              }}
              title="Klik untuk ganti icon / avatar gender akun"
              aria-label="Ganti avatar profil akun"
              className="relative group rounded-full shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <AccountAvatar
                avatarGender={currentUser?.avatarGender}
                username={currentUser?.username}
                websiteLogoUrl={websiteLogoFullUrl}
                preferLogoOnDefault
                size="sm"
                className="ring-2 ring-white/25 group-hover:ring-white/70 transition-all"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-white text-[#4c13e3] flex items-center justify-center shadow-xs opacity-90 group-hover:scale-110 transition-transform">
                <Camera className="w-2.5 h-2.5" />
              </span>
            </button>
            <div className="min-w-0">
              <p className="text-base font-extrabold tracking-tight text-white leading-none truncate">
                {appSettingsPublic.appName || 'Finance'}
              </p>
              <p className="text-[11px] font-semibold text-white/70 mt-1 truncate">
                {currentUser?.role} · {isMonitoring ? 'Semua Cabang' : currentUser?.cabang}
              </p>
            </div>
          </div>

          {isMobile ? (
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(false)}
              aria-label="Tutup menu samping"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleDesktopSidebar}
              title="Sembunyikan menu samping (Full Display)"
              aria-label="Sembunyikan menu samping"
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white/90 hover:text-white cursor-pointer shrink-0 transition-colors"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Main Navigation Menu */}
        <div className="space-y-1.5">
          <p className="px-4 text-[11px] font-semibold text-white/55 tracking-wide">
            Menu
          </p>
          <nav aria-label="Menu Utama Sidebar" className="space-y-1">
            {dashboardTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeDashboardTab === tab.id;
              const subItems: Array<{
                id: string;
                label: string;
                icon: React.ComponentType<{ className?: string }>;
                isSelected: boolean;
                onSelect: () => void;
              }> =
                tab.id === 'monitoring'
                  ? [
                      {
                        id: 'dashboard',
                        label: 'Dasbor Monitoring',
                        icon: LayoutDashboard,
                        isSelected: isActive && monitoringSubTab === 'dashboard',
                        onSelect: () => {
                          handleSelectMonitoringSubTab('dashboard');
                          handleSwitchTab('monitoring');
                          if (isMobile) setIsMobileSidebarOpen(false);
                        }
                      },
                      {
                        id: 'rules',
                        label: 'Peraturan Monitoring',
                        icon: SlidersHorizontal,
                        isSelected: isActive && monitoringSubTab === 'rules',
                        onSelect: () => {
                          handleSelectMonitoringSubTab('rules');
                          handleSwitchTab('monitoring');
                          if (isMobile) setIsMobileSidebarOpen(false);
                        }
                      }
                    ]
                  : tab.id === 'mikrotik-session'
                  ? [
                      {
                        id: 'monitoring',
                        label: 'Monitoring PPPoE',
                        icon: Activity,
                        isSelected: isActive && mikrotikSubTab === 'monitoring',
                        onSelect: () => {
                          handleSelectMikrotikSubTab('monitoring');
                          handleSwitchTab('mikrotik-session');
                          if (isMobile) setIsMobileSidebarOpen(false);
                        }
                      },
                      {
                        id: 'contacts',
                        label: 'Kontak & Import WA',
                        icon: MessageSquare,
                        isSelected: isActive && mikrotikSubTab === 'contacts',
                        onSelect: () => {
                          handleSelectMikrotikSubTab('contacts');
                          handleSwitchTab('mikrotik-session');
                          if (isMobile) setIsMobileSidebarOpen(false);
                        }
                      },
                      {
                        id: 'rules',
                        label: 'Peraturan Monitoring',
                        icon: SlidersHorizontal,
                        isSelected: isActive && mikrotikSubTab === 'rules',
                        onSelect: () => {
                          handleSelectMikrotikSubTab('rules');
                          handleSwitchTab('mikrotik-session');
                          if (isMobile) setIsMobileSidebarOpen(false);
                        }
                      }
                    ]
                  : [];
              const hasSubMenu = subItems.length > 0;
              const isExpanded = hasSubMenu && Boolean(expandedSidebarMenus[tab.id]);

              return (
                <div key={tab.id} className="space-y-1">
                  <div className="relative flex items-center">
                    <button
                      type="button"
                      onClick={() => {
                        handleSwitchTab(tab.id);
                        if (isMobile && !hasSubMenu) setIsMobileSidebarOpen(false);
                      }}
                      aria-current={isActive ? 'page' : undefined}
                      className={`relative w-full flex items-center gap-3 min-h-[44px] ${
                        hasSubMenu ? 'pl-4 pr-10' : 'px-4'
                      } py-2.5 rounded-full text-xs font-semibold transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 whitespace-nowrap ${
                        isActive ? 'text-[#4c13e3]' : 'text-white/85 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId={isMobile ? 'sidebarActivePillMobile' : 'sidebarActivePillDesktop'}
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-0 bg-white rounded-full shadow-sm -z-0"
                        />
                      )}
                      <Icon
                        className={`relative z-10 w-4 h-4 shrink-0 ${
                          isActive ? 'text-[#4c13e3]' : 'text-white/80'
                        }`}
                      />
                      <span className="relative z-10 truncate">{tab.label}</span>
                    </button>

                    {hasSubMenu && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSidebarMenus((prev) => ({
                            ...prev,
                            [tab.id]: !prev[tab.id]
                          }))
                        }
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? 'Sembunyikan' : 'Tampilkan'} sub-menu ${tab.label}`}
                        className={`absolute right-2 z-20 p-1.5 rounded-full transition-colors cursor-pointer ${
                          isActive
                            ? 'text-[#4c13e3] hover:bg-indigo-100/80'
                            : 'text-white/75 hover:text-white hover:bg-white/15'
                        }`}
                      >
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-200 ${
                            isExpanded ? 'rotate-0' : '-rotate-90'
                          }`}
                        />
                      </button>
                    )}
                  </div>

                  {hasSubMenu && isExpanded && (
                    <div className="ml-4 pl-3 border-l border-white/20 space-y-0.5 py-0.5">
                      {subItems.map((sub) => {
                        const SubIcon = sub.icon;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={sub.onSelect}
                            aria-current={sub.isSelected ? 'page' : undefined}
                            className={`w-full flex items-center gap-2.5 min-h-[36px] px-3 py-1.5 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer text-left whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                              sub.isSelected
                                ? 'bg-white/20 text-white shadow-xs'
                                : 'text-white/75 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            <SubIcon className="w-3.5 h-3.5 shrink-0 opacity-90" />
                            <span className="truncate">{sub.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        {/* System & Action Tools moved from top bar */}
        <div className="space-y-1.5 pt-3 border-t border-white/15">
          <p className="px-4 text-[11px] font-semibold text-white/55 tracking-wide">
            Alat &amp; Sistem
          </p>
          <div className="space-y-1">
            {canAccessMenu(currentUser, 'waSetting') && (
              <button
                type="button"
                onClick={() => {
                  handleSwitchTab('wa-setting');
                  if (isMobile) setIsMobileSidebarOpen(false);
                }}
                aria-current={activeDashboardTab === 'wa-setting' ? 'page' : undefined}
                className={`relative w-full flex items-center gap-3 min-h-[42px] px-4 py-2.5 rounded-full text-xs font-semibold transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                  activeDashboardTab === 'wa-setting'
                    ? 'text-[#4c13e3]'
                    : 'text-white/90 hover:text-white hover:bg-white/12'
                }`}
              >
                {activeDashboardTab === 'wa-setting' && (
                  <motion.span
                    layoutId={isMobile ? 'sidebarActivePillMobile' : 'sidebarActivePillDesktop'}
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-0 bg-white rounded-full shadow-sm -z-0"
                  />
                )}
                <MessageSquare
                  className={`relative z-10 w-4 h-4 shrink-0 ${
                    activeDashboardTab === 'wa-setting' ? 'text-[#4c13e3]' : 'text-emerald-200'
                  }`}
                />
                <span className="relative z-10 truncate">Whatsapp API Setting</span>
              </button>
            )}

            {isSuperadmin && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    handleSwitchTab('account-management');
                    if (isMobile) setIsMobileSidebarOpen(false);
                  }}
                  aria-current={activeDashboardTab === 'account-management' ? 'page' : undefined}
                  className={`relative w-full flex items-center gap-3 min-h-[42px] px-4 py-2.5 rounded-full text-xs font-semibold transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                    activeDashboardTab === 'account-management'
                      ? 'text-[#4c13e3]'
                      : 'text-white/90 hover:text-white hover:bg-white/12'
                  }`}
                >
                  {activeDashboardTab === 'account-management' && (
                    <motion.span
                      layoutId={isMobile ? 'sidebarActivePillMobile' : 'sidebarActivePillDesktop'}
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 bg-white rounded-full shadow-sm -z-0"
                    />
                  )}
                  <Shield
                    className={`relative z-10 w-4 h-4 shrink-0 ${
                      activeDashboardTab === 'account-management' ? 'text-[#4c13e3]' : 'text-sky-200'
                    }`}
                  />
                  <span className="relative z-10 truncate">Management Account</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleSwitchTab('app-settings');
                    if (isMobile) setIsMobileSidebarOpen(false);
                  }}
                  aria-current={activeDashboardTab === 'app-settings' ? 'page' : undefined}
                  className={`relative w-full flex items-center gap-3 min-h-[42px] px-4 py-2.5 rounded-full text-xs font-semibold transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                    activeDashboardTab === 'app-settings'
                      ? 'text-[#4c13e3]'
                      : 'text-white/90 hover:text-white hover:bg-white/12'
                  }`}
                >
                  {activeDashboardTab === 'app-settings' && (
                    <motion.span
                      layoutId={isMobile ? 'sidebarActivePillMobile' : 'sidebarActivePillDesktop'}
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 bg-white rounded-full shadow-sm -z-0"
                    />
                  )}
                  <Sliders
                    className={`relative z-10 w-4 h-4 shrink-0 ${
                      activeDashboardTab === 'app-settings' ? 'text-[#4c13e3]' : 'text-amber-200'
                    }`}
                  />
                  <span className="relative z-10 truncate">Setting Aplikasi</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setIsAvatarPickerOpen(true);
                if (isMobile) setIsMobileSidebarOpen(false);
              }}
              className="w-full flex items-center gap-3 min-h-[42px] px-4 py-2.5 rounded-full text-xs font-semibold text-white/90 hover:text-white hover:bg-white/12 transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <UserCircle2 className="w-4 h-4 shrink-0 text-pink-200" />
              <span className="truncate">Avatar Profil</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsChangePasswordOpen(true);
                if (isMobile) setIsMobileSidebarOpen(false);
              }}
              className="w-full flex items-center gap-3 min-h-[42px] px-4 py-2.5 rounded-full text-xs font-semibold text-white/90 hover:text-white hover:bg-white/12 transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <KeyRound className="w-4 h-4 shrink-0 text-amber-200" />
              <span className="truncate">Ganti Password</span>
            </button>

            <PWAInstallButton
              variant="sidebar"
              onAfterTrigger={() => {
                if (isMobile) setIsMobileSidebarOpen(false);
              }}
            />

            {canPerformAction(currentUser, 'exportMysql') && (
              <button
                type="button"
                onClick={() => {
                  setIsMySqlExportOpen(true);
                  if (isMobile) setIsMobileSidebarOpen(false);
                }}
                className="w-full flex items-center gap-3 min-h-[42px] px-4 py-2.5 rounded-full text-xs font-semibold text-white/90 hover:text-white hover:bg-white/12 transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              >
                <Database className="w-4 h-4 shrink-0 text-cyan-200" />
                <span className="truncate">Export MySQL</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                void refreshDatabase();
                if (isMobile) setIsMobileSidebarOpen(false);
              }}
              disabled={isFetchingDatabase}
              className="w-full flex items-center gap-3 min-h-[42px] px-4 py-2.5 rounded-full text-xs font-semibold text-white/90 hover:text-white hover:bg-white/12 transition-colors cursor-pointer text-left disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <RefreshCw className={`w-4 h-4 shrink-0 text-white/85 ${isFetchingDatabase ? 'animate-spin' : ''}`} />
              <span className="truncate">{isFetchingDatabase ? 'Menyinkronkan...' : 'Sinkron MySQL'}</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="w-full flex items-center gap-3 min-h-[42px] px-4 py-2.5 rounded-full text-xs font-semibold text-white/90 hover:text-white hover:bg-white/12 transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-4 h-4 shrink-0 text-amber-300" />
                  <span className="truncate">Mode Terang</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 shrink-0 text-indigo-200" />
                  <span className="truncate">Mode Gelap</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Logout matching reference sidebar */}
      <div className="pt-4 border-t border-white/15">
        <button
          type="button"
          onClick={() => {
            if (isMobile) setIsMobileSidebarOpen(false);
            handleLogout();
          }}
          className="w-full flex items-center gap-3 min-h-[42px] px-4 py-2.5 rounded-full text-xs font-semibold text-white/90 hover:text-white hover:bg-rose-500/25 transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`min-h-screen ${
          theme === 'dark' ? 'dark bg-[#090d16]' : 'bg-[#f4f5fa]'
        } text-slate-900 dark:text-slate-100 transition-colors duration-200 selection:bg-indigo-500/20 selection:text-indigo-900 dark:selection:text-indigo-200 font-sans leading-normal relative overflow-x-hidden`}
      >
        <OfflineIndicator />

        {/* Floating interactive in-app toast */}
        <AnimatePresence>
          {toastAlert && (
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              id="global-toast-notif"
              className="fixed bottom-5 right-5 z-[99] flex items-start gap-3 bg-slate-900/95 dark:bg-slate-950/95 backdrop-blur-md text-white border border-slate-800 p-4 rounded-2xl shadow-xl w-[calc(100vw-2.5rem)] max-w-sm cursor-pointer"
              onClick={() => setToastAlert(null)}
            >
              <div
                className={`p-2 rounded-xl shrink-0 ${
                  toastAlert.type === 'success'
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : toastAlert.type === 'warning'
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'bg-blue-500/20 text-blue-400'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div className="text-xs flex-1 min-w-0">
                <p className="font-bold text-slate-100">{toastAlert.title}</p>
                <p className="text-slate-400 mt-0.5 leading-relaxed">{toastAlert.desc}</p>
              </div>
              <button
                type="button"
                aria-label="Tutup notifikasi"
                className="text-slate-500 hover:text-slate-300 shrink-0 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* RENDER RESTORING OR LOGIN IF DEAUTHORIZED */}
        {isRestoringSession && !isLoggedIn ? (
          <div className="min-h-screen flex items-center justify-center p-6">
            <div className="bg-white dark:bg-slate-900 px-8 py-7 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col items-center gap-3 text-center max-w-xs w-full">
              <Loader2 className="w-7 h-7 animate-spin text-[#5b16f5]" />
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">Memulihkan Sesi...</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Menghubungkan kembali ke server MySQL
                </p>
              </div>
            </div>
          </div>
        ) : !isLoggedIn ? (
          <div id="login-screen-view" className="min-h-screen flex items-center justify-center p-4 sm:p-6 relative">
            <div className="bg-white dark:bg-slate-900 p-7 sm:p-9 rounded-2xl shadow-sm border border-slate-200/90 dark:border-slate-800 w-full max-w-md relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-blue-600 via-orange-500 to-blue-600" />

              <div className="text-center mb-7 mt-2">
                <div className="flex justify-center mb-3">
                  <HyperboostLogo
                    size="lg"
                    customLogoUrl={websiteLogoFullUrl}
                    alt={appSettingsPublic.appName}
                  />
                </div>
                <h1 className="text-sm font-semibold text-slate-600 dark:text-slate-400">
                  {appSettingsPublic.appName || 'Sistem Keuangan Mutasi Cabang Terpusat'}
                </h1>
              </div>

              <form onSubmit={handleLogin} className="space-y-4">
                {needsBootstrap && (
                  <div className="bg-indigo-50 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-900/50 text-indigo-800 dark:text-indigo-200 text-xs p-3.5 rounded-xl font-medium space-y-1">
                    <p className="font-bold">Setup Pertama Database MySQL</p>
                    <p className="leading-relaxed">
                      Tabel user MySQL masih kosong. Buat akun Superadmin pertama Anda untuk mulai menggunakan sistem.
                    </p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Username
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    placeholder={needsBootstrap ? 'Buat username Superadmin (min. 3 karakter)' : 'Masukkan username akun cabang'}
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 dark:focus:border-blue-500 transition-colors text-sm font-medium text-slate-900 dark:text-slate-100"
                  />
                </div>

                {needsBootstrap && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Nama Cabang Utama
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Contoh: Pusat atau Garut"
                      value={bootstrapCabangInput}
                      onChange={(e) => setBootstrapCabangInput(e.target.value)}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 dark:focus:border-blue-500 transition-colors text-sm font-medium text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete={needsBootstrap ? 'new-password' : 'current-password'}
                    placeholder={needsBootstrap ? 'Buat password minimal 6 karakter' : 'Masukkan kata sandi'}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 dark:focus:border-blue-500 transition-colors text-sm font-medium text-slate-900 dark:text-slate-100"
                  />
                </div>

                {authError && (
                  <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs p-3.5 rounded-xl font-semibold flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{authError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isVerifyingAuth}
                  className="w-full min-h-[46px] bg-slate-900 dark:bg-[#5b16f5] hover:bg-slate-800 dark:hover:bg-[#4c13e3] text-white px-4 py-3 rounded-xl font-semibold transition-colors mt-2 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 text-sm"
                >
                  {isVerifyingAuth ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-white" />
                      <span>{needsBootstrap ? 'Menyimpan Superadmin...' : 'Memeriksa Otoritas...'}</span>
                    </>
                  ) : (
                    <span>{needsBootstrap ? 'Buat Akun Superadmin & Masuk' : 'Masuk ke Dasbor'}</span>
                  )}
                </button>
              </form>

              {/* Server Backend Connection Bar: hidden when connected, visible when disconnected/error */}
              {(serverProbeStatus === 'error' || serverProbeStatus === 'local-no-db') && (
                <div className="mt-5 pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-medium truncate">
                      <Server className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                      <span className="truncate">
                        {serverProbeDetail || (apiBaseUrl ? apiBaseUrl : 'Server Backend Belum Terhubung')}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowServerConfig((prev) => !prev)}
                      className="text-[#5b16f5] dark:text-indigo-400 font-semibold hover:underline shrink-0 cursor-pointer"
                    >
                      {showServerConfig ? 'Tutup' : 'Atur Server'}
                    </button>
                  </div>

                  {showServerConfig && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        URL Server Backend Debian / Online
                      </p>
                      <input
                        type="url"
                        value={apiServerInput}
                        onChange={(e) => setApiServerInput(e.target.value)}
                        placeholder={DEFAULT_ONLINE_BACKEND_URL}
                        className="w-full min-h-[36px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#5b16f5]/30"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSaveBackendUrl(apiServerInput)}
                          className="px-3 py-1.5 rounded-lg bg-[#5b16f5] hover:bg-[#4c13e3] text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Hubungkan
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setApiServerInput(DEFAULT_ONLINE_BACKEND_URL);
                            void handleSaveBackendUrl(DEFAULT_ONLINE_BACKEND_URL);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                        >
                          Preset hyperboost.my.id
                        </button>
                        {apiBaseUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setApiServerInput('');
                              void handleSaveBackendUrl('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 text-[11px] font-semibold cursor-pointer"
                          >
                            Pakai Lokal
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <PWAInstallButton variant="subtle" />

                <button
                  type="button"
                  onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 font-semibold transition-colors cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <>
                      <Sun className="w-3.5 h-3.5 text-amber-500" />
                      <span>Terang</span>
                    </>
                  ) : (
                    <>
                      <Moon className="w-3.5 h-3.5 text-blue-600" />
                      <span>Gelap</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* DYNAMIC AUTHORIZED FINANCE BOARD WITH LEFT VIOLET SIDEBAR */
          <div id="authorized-applet-view" className="min-h-screen flex">
            {/* Desktop Fixed Violet Sidebar (Collapsible for Full Display) */}
            <aside
              aria-hidden={isDesktopSidebarHidden}
              className={`hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 z-40 bg-gradient-to-b from-[#5b16f5] via-[#4c13e3] to-[#3c0ecc] shadow-xl transition-transform duration-300 ease-out ${
                isDesktopSidebarHidden ? 'lg:-translate-x-full lg:pointer-events-none' : 'lg:translate-x-0'
              }`}
            >
              {renderSidebarContent(false)}
            </aside>

            {/* Mobile Slide-over Sidebar Drawer */}
            <AnimatePresence>
              {isMobileSidebarOpen && (
                <div className="fixed inset-0 z-[90] lg:hidden flex">
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={() => setIsMobileSidebarOpen(false)}
                    className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
                  />
                  <motion.aside
                    initial={{ x: '-100%' }}
                    animate={{ x: 0 }}
                    exit={{ x: '-100%' }}
                    transition={{ type: 'spring', stiffness: 360, damping: 34 }}
                    className="relative w-72 max-w-[82vw] h-full bg-gradient-to-b from-[#5b16f5] via-[#4c13e3] to-[#3c0ecc] shadow-2xl z-10 overflow-y-auto"
                  >
                    {renderSidebarContent(true)}
                  </motion.aside>
                </div>
              )}
            </AnimatePresence>

            {/* Main Content Shell (expands cleanly when desktop sidebar is hidden) */}
            <div
              className={`flex-1 min-w-0 flex flex-col transition-[padding] duration-300 ease-out ${
                isDesktopSidebarHidden ? 'lg:pl-0' : 'lg:pl-64'
              }`}
            >
              {/* Top Welcome + Search + Notifications Header */}
              <header className="sticky top-0 z-30 bg-[#f4f5fa]/90 dark:bg-[#090d16]/90 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/80 px-4 sm:px-6 lg:px-8 py-4">
                <div
                  className={`${
                    isDesktopSidebarHidden ? 'max-w-full' : 'max-w-7xl'
                  } mx-auto flex flex-wrap items-center justify-between gap-3`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setIsMobileSidebarOpen(true)}
                      aria-label="Buka menu navigasi"
                      className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 shadow-xs cursor-pointer shrink-0"
                    >
                      <Menu className="w-5 h-5" />
                    </button>

                    <button
                      type="button"
                      onClick={toggleDesktopSidebar}
                      title={isDesktopSidebarHidden ? 'Tampilkan menu samping' : 'Sembunyikan menu samping (Full Display)'}
                      aria-label={isDesktopSidebarHidden ? 'Tampilkan menu samping' : 'Sembunyikan menu samping'}
                      className={`hidden lg:inline-flex items-center justify-center gap-2 h-10 rounded-xl border shadow-xs cursor-pointer shrink-0 transition-colors ${
                        isDesktopSidebarHidden
                          ? 'px-3 bg-[#5b16f5] hover:bg-[#4c13e3] border-[#5b16f5] text-white text-xs font-bold'
                          : 'w-10 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:text-[#5b16f5] dark:hover:text-indigo-400'
                      }`}
                    >
                      {isDesktopSidebarHidden ? (
                        <>
                          <PanelLeftOpen className="w-4 h-4" />
                          <span>Tampilkan Menu</span>
                        </>
                      ) : (
                        <PanelLeftClose className="w-4 h-4" />
                      )}
                    </button>

                    <div className="min-w-0">
                      <h1 className="text-base sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight truncate">
                        Selamat Datang, {currentUser?.username}!
                      </h1>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex flex-wrap items-center gap-x-1.5">
                        <span>{currentUser?.role}</span>
                        <span>·</span>
                        <span>{isMonitoring ? 'Semua Cabang' : `Cabang ${currentUser?.cabang}`}</span>
                        <span>·</span>
                        <span>{serverClockParts.dateStr}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums font-semibold text-[#5b16f5] dark:text-indigo-400">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>{serverClockParts.timeStr}</span>
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Right Search + Bell + User Avatar */}
                  <div className="flex items-center gap-2.5 sm:gap-3 ml-auto">
                    {canAccessMenu(currentUser, 'mutasiKas') && (
                      <div className="relative hidden sm:block w-56 md:w-64">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          placeholder="Cari mutasi kas..."
                          value={searchTerm}
                          onChange={(e) => {
                            setSearchTerm(e.target.value);
                            setOverviewPage(1);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && activeDashboardTab !== 'kas') {
                              handleSwitchTab('kas');
                            }
                          }}
                          className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-full pl-10 pr-8 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 shadow-xs"
                        />
                        {searchTerm && (
                          <button
                            type="button"
                            onClick={() => setSearchTerm('')}
                            aria-label="Hapus pencarian"
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}

                    {/* Notification Bell Popover */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setIsNotifPopoverOpen((prev) => !prev)}
                        aria-label="Notifikasi aktivitas"
                        className="relative w-10 h-10 rounded-full bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer shadow-xs"
                      >
                        <Bell className="w-4 h-4" />
                        {unreadNotifCount > 0 && (
                          <span className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900" />
                        )}
                      </button>

                      <AnimatePresence>
                        {isNotifPopoverOpen && (
                          <motion.div
                            initial={{ opacity: 0, y: 8, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 8, scale: 0.96 }}
                            transition={{ duration: 0.15 }}
                            className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-4 z-50"
                          >
                            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
                              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                Notifikasi ({unreadNotifCount} baru)
                              </span>
                              {notifications.length > 0 && (
                                <button
                                  type="button"
                                  onClick={handleClearNotifications}
                                  className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                                >
                                  Tandai Dibaca
                                </button>
                              )}
                            </div>
                            <div className="mt-2.5 max-h-64 overflow-y-auto space-y-2">
                              {notifications.length === 0 ? (
                                <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                                  Belum ada notifikasi sesi ini.
                                </p>
                              ) : (
                                notifications.slice(0, 8).map((n) => (
                                  <button
                                    key={n.id}
                                    type="button"
                                    onClick={() => handleReadNotification(n.id)}
                                    className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                                      n.isRead
                                        ? 'bg-slate-50/60 dark:bg-slate-950/40 border-slate-100 dark:border-slate-800/70'
                                        : 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200/70 dark:border-indigo-900/50'
                                    }`}
                                  >
                                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100">{n.title}</p>
                                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                                      {n.message}
                                    </p>
                                  </button>
                                ))
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    {/* Clickable User Avatar (opens Gender Avatar Picker) */}
                    <button
                      type="button"
                      onClick={() => setIsAvatarPickerOpen(true)}
                      title={`${currentUser?.username} (${currentUser?.role}) — Klik untuk ubah avatar gender`}
                      aria-label="Ubah avatar profil akun"
                      className="rounded-full shrink-0 cursor-pointer ring-2 ring-transparent hover:ring-[#5b16f5]/50 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b16f5]"
                    >
                      <AccountAvatar
                        avatarGender={currentUser?.avatarGender}
                        username={currentUser?.username}
                        size="md"
                      />
                    </button>
                  </div>
                </div>
              </header>

              <main
                className={`flex-1 px-4 sm:px-6 lg:px-8 py-5 sm:py-6 ${
                  isDesktopSidebarHidden ? 'max-w-full' : 'max-w-7xl'
                } w-full mx-auto space-y-5 sm:space-y-6`}
              >
                <AndroidInstallBanner />

                {/* SMOOTH ANIMATED TAB PANELS */}
                <AnimatePresence mode="wait" custom={tabDirection}>
                  {activeDashboardTab === 'monitoring' && currentUser && canAccessMenu(currentUser, 'monitoring') && (
                    <motion.div
                      key="tab-monitoring"
                      custom={tabDirection}
                      variants={tabPanelVariants}
                      initial="enter"
                      animate="center"
                      exit="exit"
                      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                      id="monitoring-cabang-section"
                    >
                      <MonitoringDashboard
                        authToken={authToken}
                        activeSubTab={monitoringSubTab}
                        onChangeSubTab={handleSelectMonitoringSubTab}
                        onSessionExpired={() => {
                          handleLogout();
                          pushNotification('Sesi Kedaluwarsa', 'Silakan masuk kembali untuk melanjutkan.', 'warning');
                        }}
                        onTokenRenewed={handleRenewMonitoringToken}
                        onNotify={pushNotification}
                      />
                    </motion.div>
                  )}

                  {activeDashboardTab === 'ringkasan' && (!currentUser || canAccessMenu(currentUser, 'dasbor')) && (
                    <motion.div
                      key="tab-ringkasan"
                      custom={tabDirection}
                      variants={tabPanelVariants}
                      initial="enter"
                      animate="center"
                      exit="exit"
                      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                      className="space-y-5 sm:space-y-6"
                    >
                      {/* 4 Vibrant Gradient KPI Cards matching reference design */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                        {/* Card 1: Total Balance (Violet Gradient) */}
                        <div
                          id="balance-total-card"
                          className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#6d28f6] via-[#5b16f5] to-[#4311cc] text-white shadow-md flex flex-col justify-between min-h-[132px]"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-white/90">Saldo Cabang</span>
                            <span className="text-[11px] font-mono font-semibold text-white/85 text-right tabular-nums">
                              {totalTrxCountCabang} trx
                            </span>
                          </div>
                          <div className="flex items-end justify-between gap-2 mt-4">
                            <div className="min-w-0">
                              <p className="text-[11px] text-white/75 font-medium">Total Aktif</p>
                              <p
                                id="balance-total-text"
                                className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate"
                              >
                                {isFetchingDatabase ? 'Memuat...' : formatRupiah(totalSaldoCabang)}
                              </p>
                            </div>
                            <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
                              <path
                                d="M2 22 L12 18 L20 20 L29 12 L38 15 L47 8 L56 13 L66 5 L78 9"
                                stroke="#ffffff"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </div>
                        </div>

                        {/* Card 2: Uang Keluar Harian (Coral Red Gradient) */}
                        <div
                          id="expense-total-card"
                          className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fc5a5a] via-[#f64343] to-[#e02828] text-white shadow-md flex flex-col justify-between min-h-[132px]"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-white/90">Uang Keluar</span>
                            <span className="text-[11px] font-mono font-semibold text-white/85 text-right tabular-nums">
                              {stats.keluarCount} trx
                            </span>
                          </div>
                          <div className="flex items-end justify-between gap-2 mt-4">
                            <div className="min-w-0">
                              <p className="text-[11px] text-white/75 font-medium truncate">
                                {getFriendlyDailyDateLabel(selectedDailyDate)}
                              </p>
                              <p
                                id="expense-total-text"
                                className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate"
                              >
                                {isFetchingDatabase ? 'Memuat...' : formatRupiah(stats.totalKeluar)}
                              </p>
                            </div>
                            <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
                              <path
                                d="M2 20 L11 14 L21 18 L31 10 L42 15 L52 7 L64 11 L78 4"
                                stroke="#ffffff"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </div>
                        </div>

                        {/* Card 3: Uang Masuk Harian (Royal Blue Gradient) */}
                        <div
                          id="income-total-card"
                          className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#2793fa] via-[#1279ef] to-[#085cd1] text-white shadow-md flex flex-col justify-between min-h-[132px]"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-white/90">Uang Masuk</span>
                            <span className="text-[11px] font-mono font-semibold text-white/85 text-right tabular-nums">
                              {stats.masukCount} trx
                            </span>
                          </div>
                          <div className="flex items-end justify-between gap-2 mt-4">
                            <div className="min-w-0">
                              <p className="text-[11px] text-white/75 font-medium truncate">
                                {getFriendlyDailyDateLabel(selectedDailyDate)}
                              </p>
                              <p
                                id="income-total-text"
                                className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate"
                              >
                                {isFetchingDatabase ? 'Memuat...' : formatRupiah(stats.totalMasuk)}
                              </p>
                            </div>
                            <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
                              <path
                                d="M2 23 L14 19 L23 21 L34 11 L43 16 L54 9 L66 13 L78 6"
                                stroke="#ffffff"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </div>
                        </div>

                        {/* Card 4: Beban Hutang Aktif (Warm Orange Gradient) */}
                        <div
                          id="outstanding-debt-total-summary-card"
                          className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fb9b43] via-[#f78223] to-[#ea6408] text-white shadow-md flex flex-col justify-between min-h-[132px]"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-white/90">Beban Hutang</span>
                            <span className="text-[11px] font-semibold text-white/85 text-right">
                              Cabang {currentUser?.cabang}
                            </span>
                          </div>
                          <div className="flex items-end justify-between gap-2 mt-4">
                            <div className="min-w-0">
                              <p className="text-[11px] text-white/75 font-medium">Sisa Kewajiban</p>
                              <p
                                id="outstanding-debt-total-summary"
                                className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate"
                              >
                                {formatRupiah(totalHutangAktif)}
                              </p>
                            </div>
                            <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
                              <path
                                d="M2 18 L12 22 L24 14 L35 19 L46 11 L57 14 L67 7 L78 10"
                                stroke="#ffffff"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </div>
                        </div>
                      </div>

                      {/* Compact Daily Stats Date Filter Strip */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl shadow-xs">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                          <span className="inline-flex items-center gap-2">
                            <Calendar className="w-4 h-4 text-[#5b16f5] dark:text-indigo-400 shrink-0" />
                            <span>
                              Statistik harian:{' '}
                              <strong className="text-slate-900 dark:text-slate-100">
                                {getFriendlyDailyDateLabel(selectedDailyDate)}
                              </strong>
                            </span>
                          </span>
                          <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">|</span>
                          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-semibold text-[#5b16f5] dark:text-indigo-400">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            <span>Server: {serverClockParts.timeStr}</span>
                          </span>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <input
                            type="date"
                            value={selectedDailyDate}
                            onChange={(e) => setSelectedDailyDate(e.target.value)}
                            className="min-h-[36px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 py-1.5 px-3 rounded-xl text-xs font-semibold text-[#5b16f5] dark:text-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => setSelectedDailyDate(getTodayStr())}
                            className="min-h-[36px] py-1.5 px-3.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 text-[#5b16f5] dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-900/60 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Hari Ini
                          </button>
                        </div>
                      </div>

                      {/* Analytics Row: 8-Col Monthly Bar Chart (Jan-Dec) + 4-Col Donut Composition */}
                      <section id="interactive-chart-section" className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                        <div className="lg:col-span-8">
                          <DashboardChart transactions={filteredTransactions} theme={theme} />
                        </div>
                        <div className="lg:col-span-4">
                          <CashflowCompositionCard transactions={filteredTransactions} />
                        </div>
                      </section>

                      {/* Bottom Row: 4-Col Recent Activities + 8-Col Mutasi Kas Terbaru */}
                      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                        {/* Recent Activities Card */}
                        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between">
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-5">
                              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                                Aktivitas Terbaru
                              </h2>
                              <button
                                type="button"
                                onClick={() => handleSwitchTab('kas')}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#5b16f5] dark:text-indigo-400 hover:underline cursor-pointer"
                              >
                                <span>Semua</span>
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {recentActivities.length === 0 ? (
                              <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                                Belum ada aktivitas mutasi kas di cabang {currentUser?.cabang}.
                              </p>
                            ) : (
                              <div className="space-y-4">
                                {recentActivities.map((trx, idx) => {
                                  const isMasuk = trx.jenis === 'Masuk';
                                  const isGaji = trx.jenis === 'Gaji Karyawan';
                                  const isPln = trx.jenis === 'Kirim Token Listrik PLN';
                                  return (
                                    <div key={idx} className="flex items-center gap-3">
                                      <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 w-20 shrink-0 whitespace-nowrap">
                                        {normalizeDate(trx.tanggal)}
                                      </span>
                                      <div
                                        className={`w-9 h-9 rounded-full flex items-center justify-center text-white shrink-0 ${
                                          isMasuk
                                            ? 'bg-[#208ef8]'
                                            : isGaji
                                            ? 'bg-[#5b16f5]'
                                            : isPln
                                            ? 'bg-[#0ea5e9]'
                                            : 'bg-[#fc5a5a]'
                                        }`}
                                      >
                                        {isMasuk ? (
                                          <TrendingUp className="w-4 h-4" />
                                        ) : isGaji ? (
                                          <Users className="w-4 h-4" />
                                        ) : isPln ? (
                                          <Zap className="w-4 h-4" />
                                        ) : (
                                          <TrendingDown className="w-4 h-4" />
                                        )}
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                          {trx.ket || trx.jenis}
                                        </p>
                                        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                                          {isMasuk ? '+' : '-'} {formatRupiah(Number(trx.nominal) || 0)}
                                        </p>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Order-Status-Style Mutasi Kas Terbaru Table Card */}
                        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between">
                          <div>
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                              <div>
                                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                                  Ringkasan Mutasi Kas
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                  Cabang {currentUser?.cabang} · {filteredTransactions.length} entri aktif
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleSwitchTab('kas')}
                                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#1d8cf8] hover:bg-[#0b68e6] text-white text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>Kelola Kas</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={exportToCSV}
                                  title="Unduh CSV"
                                  className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                                >
                                  <FileDown className="w-4 h-4" />
                                </button>
                                {canPerformAction(currentUser, 'exportMysql') && (
                                  <button
                                    type="button"
                                    onClick={() => setIsMySqlExportOpen(true)}
                                    title="Export Migrasi MySQL"
                                    className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                                  >
                                    <Database className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-xs border-collapse min-w-[500px]">
                                <thead>
                                  <tr className="text-slate-400 dark:text-slate-500 border-b border-slate-100 dark:border-slate-800">
                                    <th className="py-2.5 pr-3 font-semibold">Tanggal</th>
                                    <th className="py-2.5 px-3 font-semibold">Keterangan</th>
                                    <th className="py-2.5 px-3 font-semibold text-right">Nominal</th>
                                    <th className="py-2.5 pl-3 font-semibold text-right">Kategori</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                                  {overviewRows.length === 0 ? (
                                    <tr>
                                      <td colSpan={4} className="py-8 text-center text-slate-500 dark:text-slate-400">
                                        Belum ada mutasi kas yang cocok.
                                      </td>
                                    </tr>
                                  ) : (
                                    overviewRows.map((trx, idx) => (
                                      <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-950/40 transition-colors">
                                        <td className="py-3 pr-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                          {normalizeDate(trx.tanggal)}
                                        </td>
                                        <td className="py-3 px-3 font-semibold text-slate-800 dark:text-slate-200 max-w-[240px] truncate">
                                          {trx.ket}
                                        </td>
                                        <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                          {formatRupiah(Number(trx.nominal) || 0)}
                                        </td>
                                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                                          <span
                                            className={`inline-block px-3 py-1 rounded-lg text-[11px] font-semibold text-white ${
                                              trx.jenis === 'Masuk'
                                                ? 'bg-[#5b16f5]'
                                                : trx.jenis === 'Gaji Karyawan'
                                                ? 'bg-[#f78223]'
                                                : trx.jenis === 'Kirim Token Listrik PLN'
                                                ? 'bg-[#0ea5e9]'
                                                : 'bg-[#f43f5e]'
                                            }`}
                                          >
                                            {trx.jenis}
                                          </span>
                                        </td>
                                      </tr>
                                    ))
                                  )}
                                </tbody>
                              </table>
                            </div>
                          </div>

                          {/* Pagination footer matching reference Order Status card */}
                          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                            <span className="tabular-nums">
                              Menampilkan {overviewRows.length} dari {filteredTransactions.length} entri
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={safeOverviewPage <= 1}
                                onClick={() => setOverviewPage((p) => Math.max(1, p - 1))}
                                aria-label="Halaman sebelumnya"
                                className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                              {Array.from({ length: Math.min(5, overviewTotalPages) }, (_, i) => i + 1).map((pageNum) => (
                                <button
                                  key={pageNum}
                                  type="button"
                                  onClick={() => setOverviewPage(pageNum)}
                                  className={`w-7 h-7 rounded-full text-[11px] font-bold transition-colors cursor-pointer tabular-nums ${
                                    safeOverviewPage === pageNum
                                      ? 'bg-[#fc5a5a] text-white'
                                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  {pageNum}
                                </button>
                              ))}
                              <button
                                type="button"
                                disabled={safeOverviewPage >= overviewTotalPages}
                                onClick={() => setOverviewPage((p) => Math.min(overviewTotalPages, p + 1))}
                                aria-label="Halaman berikutnya"
                                className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                              >
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </section>
                    </motion.div>
                  )}

              {activeDashboardTab === 'kas' && (
                <motion.div
                  key="tab-kas"
                  custom={tabDirection}
                  variants={tabPanelVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-5 sm:space-y-6"
                >
                  {/* 4 Vibrant Gradient KPI Cards matching Dasbor */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#6d28f6] via-[#5b16f5] to-[#4311cc] text-white shadow-md flex flex-col justify-between min-h-[132px]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-white/90">Saldo Cabang Aktif</span>
                        <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
                          {totalTrxCountCabang} trx
                        </span>
                      </div>
                      <div className="flex items-end justify-between gap-2 mt-4">
                        <div className="min-w-0">
                          <p className="text-[11px] text-white/75 font-medium truncate">Cabang {currentUser?.cabang}</p>
                          <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                            {formatRupiah(totalSaldoCabang)}
                          </p>
                        </div>
                        <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
                          <path d="M2 22 L12 18 L20 20 L29 12 L38 15 L47 8 L56 13 L66 5 L78 9" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </div>
                    </div>

                    <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#2793fa] via-[#1279ef] to-[#085cd1] text-white shadow-md flex flex-col justify-between min-h-[132px]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-white/90">Total Kas Masuk</span>
                        <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
                          {kasSummary.masukCount} trx
                        </span>
                      </div>
                      <div className="flex items-end justify-between gap-2 mt-4">
                        <div className="min-w-0">
                          <p className="text-[11px] text-white/75 font-medium truncate">Sesuai Filter Aktif</p>
                          <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                            {formatRupiah(kasSummary.masukTotal)}
                          </p>
                        </div>
                        <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
                          <path d="M2 23 L14 19 L23 21 L34 11 L43 16 L54 9 L66 13 L78 6" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </div>
                    </div>

                    <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fc5a5a] via-[#f64343] to-[#e02828] text-white shadow-md flex flex-col justify-between min-h-[132px]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-white/90">Operasional Keluar</span>
                        <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
                          {kasSummary.keluarCount} trx
                        </span>
                      </div>
                      <div className="flex items-end justify-between gap-2 mt-4">
                        <div className="min-w-0">
                          <p className="text-[11px] text-white/75 font-medium truncate">Pengeluaran Umum</p>
                          <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                            {formatRupiah(kasSummary.keluarTotal)}
                          </p>
                        </div>
                        <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
                          <path d="M2 20 L11 14 L21 18 L31 10 L42 15 L52 7 L64 11 L78 4" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </div>
                    </div>

                    <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fb9b43] via-[#f78223] to-[#ea6408] text-white shadow-md flex flex-col justify-between min-h-[132px]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-white/90">Gaji Karyawan</span>
                        <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
                          {kasSummary.gajiCount} slip
                        </span>
                      </div>
                      <div className="flex items-end justify-between gap-2 mt-4">
                        <div className="min-w-0">
                          <p className="text-[11px] text-white/75 font-medium truncate">Penggajian Cabang</p>
                          <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                            {formatRupiah(kasSummary.gajiTotal)}
                          </p>
                        </div>
                        <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
                          <path d="M2 18 L12 22 L24 14 L35 19 L46 11 L57 14 L67 7 L78 10" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </div>
                    </div>
                  </div>

                  {canPerformAction(currentUser, 'createTransaction') && currentUser && (
                    <div id="superadmin-trx-form-wrapper">
                      <TransactionForm
                        employees={allEmployees}
                        currentCabang={currentUser.cabang}
                        signerName={currentUser.username}
                        signerRole={currentUser.role}
                        onSave={handleSaveTransaction}
                        isLoading={isWritingDatabase}
                      />
                    </div>
                  )}

                  {/* Active branch financial transactions registry */}
                  <section
                    id="mutation-index-panel"
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs overflow-hidden"
                  >
                    <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 mb-5">
                        <div>
                          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                            Pembukuan Log Cabang · {currentUser?.cabang}
                          </h2>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                            Menampilkan {filteredTransactions.length} transaksi mutasi aktif
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {selectedTrxKeys.length > 0 && canPerformAction(currentUser, 'deleteTransaction') && (
                            <button
                              type="button"
                              onClick={() => setIsConfirmDeleteOpen(true)}
                              className="min-h-[38px] bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold py-2 px-3.5 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Hapus ({selectedTrxKeys.length}) Terpilih</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={exportToCSV}
                            className="min-h-[38px] bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold py-2 px-3.5 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <FileDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Unduh CSV</span>
                          </button>

                          {canPerformAction(currentUser, 'exportMysql') && (
                            <button
                              type="button"
                              onClick={() => setIsMySqlExportOpen(true)}
                              className="min-h-[38px] bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold py-2 px-3.5 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Database className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                              <span>Migrasi MySQL</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={handleShareWhatsApp}
                            className="min-h-[38px] bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold py-2 px-3.5 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>Memo WhatsApp</span>
                          </button>
                        </div>
                      </div>

                      {/* Search, Category Filter & Date Range */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="relative">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Cari keterangan mutasi..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 py-2 pr-8 pl-9 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-200"
                          />
                          {searchTerm && (
                            <button
                              type="button"
                              onClick={() => setSearchTerm('')}
                              aria-label="Hapus pencarian"
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div>
                          <select
                            value={typeFilter}
                            onChange={(e) => setTypeFilter(e.target.value as 'All' | TransactionJenis)}
                            className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
                          >
                            <option value="All">Semua Kategori Kas</option>
                            <option value="Masuk">Dana Masuk</option>
                            <option value="Keluar">Operasional (Keluar)</option>
                            <option value="Gaji Karyawan">Gaji Karyawan</option>
                            <option value="Kirim Token Listrik PLN">Kirim Token Listrik PLN</option>
                          </select>
                        </div>

                        <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl min-h-[40px]">
                          <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <p className="text-[10px] font-semibold text-slate-400 leading-none">Dari Tanggal</p>
                            <input
                              type="date"
                              value={dateRange.start}
                              onChange={(e) => setDateRange(prev => ({ ...prev, start: e.target.value }))}
                              className="bg-transparent border-none text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none w-full leading-tight p-0 mt-0.5 tabular-nums"
                            />
                          </div>
                          {dateRange.start && (
                            <button
                              type="button"
                              onClick={() => setDateRange(prev => ({ ...prev, start: '' }))}
                              aria-label="Reset tanggal awal"
                              className="text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl min-h-[40px]">
                          <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <p className="text-[10px] font-semibold text-slate-400 leading-none">Sampai Tanggal</p>
                            <input
                              type="date"
                              value={dateRange.end}
                              onChange={(e) => setDateRange(prev => ({ ...prev, end: e.target.value }))}
                              className="bg-transparent border-none text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none w-full leading-tight p-0 mt-0.5 tabular-nums"
                            />
                          </div>
                          {dateRange.end && (
                            <button
                              type="button"
                              onClick={() => setDateRange(prev => ({ ...prev, end: '' }))}
                              aria-label="Reset tanggal akhir"
                              className="text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Desktop Data Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left text-xs min-w-[750px] border-collapse">
                        <thead>
                          <tr className="bg-slate-50/80 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                            <th className="py-3.5 px-4 pl-6 w-12 text-center">
                              <input
                                type="checkbox"
                                checked={
                                  filteredTransactions.length > 0 &&
                                  filteredTransactions.every(t => selectedTrxKeys.includes(getTrxKey(t)))
                                }
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedTrxKeys(filteredTransactions.map(getTrxKey));
                                  } else {
                                    setSelectedTrxKeys([]);
                                  }
                                }}
                                aria-label="Pilih semua mutasi"
                                className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 cursor-pointer w-4 h-4"
                              />
                            </th>
                            <th className="py-3.5 px-4 font-semibold">Tanggal</th>
                            <th className="py-3.5 px-4 font-semibold">Keterangan</th>
                            <th className="py-3.5 px-4 font-semibold">Kategori</th>
                            <th className="py-3.5 px-4 font-semibold text-right">Nominal</th>
                            <th className="py-3.5 px-4 pr-6 font-semibold text-right">Bukti WA</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {filteredTransactions.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="p-10 text-center text-slate-500 dark:text-slate-400 font-medium">
                                <AlertTriangle className="w-7 h-7 opacity-25 mx-auto mb-2" />
                                Tidak ditemukan catatan mutasi yang sesuai dengan filter saat ini.
                              </td>
                            </tr>
                          ) : (
                            filteredTransactions.map((trx, idx) => {
                              const trxKey = getTrxKey(trx);
                              const isSelected = selectedTrxKeys.includes(trxKey);
                              const isSendingThisRow = sendingRowKey === trxKey;

                              return (
                                <tr
                                  key={idx}
                                  className={`transition-colors duration-150 ${
                                    isSelected
                                      ? 'bg-rose-50/50 dark:bg-rose-950/20'
                                      : 'hover:bg-slate-50/80 dark:hover:bg-slate-950/40'
                                  }`}
                                >
                                  <td className="py-3.5 px-4 pl-6 text-center w-12">
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setSelectedTrxKeys(prev => [...prev, trxKey]);
                                        } else {
                                          setSelectedTrxKeys(prev => prev.filter(k => k !== trxKey));
                                        }
                                      }}
                                      aria-label={`Pilih mutasi ${trx.ket}`}
                                      className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 cursor-pointer w-4 h-4"
                                    />
                                  </td>

                                  <td className="py-3.5 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">
                                    {normalizeDate(trx.tanggal)}
                                  </td>

                                  <td className="py-3.5 px-4 font-medium text-slate-800 dark:text-slate-200">
                                    {trx.ket}
                                  </td>

                                  <td className="py-3.5 px-4 whitespace-nowrap">
                                    <span
                                      className={`font-semibold ${
                                        trx.jenis === 'Masuk'
                                          ? 'text-emerald-600 dark:text-emerald-400'
                                          : trx.jenis === 'Gaji Karyawan'
                                          ? 'text-amber-600 dark:text-amber-400'
                                          : trx.jenis === 'Kirim Token Listrik PLN'
                                          ? 'text-sky-600 dark:text-sky-400'
                                          : 'text-rose-600 dark:text-rose-400'
                                      }`}
                                    >
                                      {trx.jenis}
                                    </span>
                                  </td>

                                  <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                    {formatRupiah(Number(trx.nominal))}
                                  </td>

                                  <td className="py-3.5 px-4 pr-6 text-right">
                                    <div className="inline-flex items-center justify-end gap-1.5">
                                      {trx.jenis === 'Gaji Karyawan' && (
                                        <button
                                          type="button"
                                          onClick={() => openPayslipModalForTransaction(trx)}
                                          title="Lihat, Unduh PDF, atau Kirim Slip Gaji ke WA Karyawan"
                                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/80 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-800 dark:text-amber-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                                        >
                                          <FileText className="w-3 h-3" />
                                          <span>Slip PDF</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        disabled={isSendingWaNotif || isSendingThisRow}
                                        onClick={() => handleManualSendRowWa(trx)}
                                        title="Kirim bukti mutasi ini ke WhatsApp akun via Kirimi"
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                      >
                                        {isSendingThisRow ? (
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                        ) : (
                                          <Send className="w-3 h-3" />
                                        )}
                                        <span>Kirim WA</span>
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile List View */}
                    <div className="block md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredTransactions.length === 0 ? (
                        <div className="p-8 text-center text-slate-500 dark:text-slate-400 font-medium text-xs">
                          <AlertTriangle className="w-7 h-7 opacity-25 mx-auto mb-2" />
                          Belum ada transaksi terdaftar.
                        </div>
                      ) : (
                        filteredTransactions.map((trx, idx) => {
                          const trxKey = getTrxKey(trx);
                          const isSelected = selectedTrxKeys.includes(trxKey);

                          return (
                            <div
                              key={idx}
                              onClick={() => {
                                if (isSelected) {
                                  setSelectedTrxKeys(prev => prev.filter(k => k !== trxKey));
                                } else {
                                  setSelectedTrxKeys(prev => [...prev, trxKey]);
                                }
                              }}
                              className={`p-4 transition-colors cursor-pointer flex items-start gap-3 ${
                                isSelected
                                  ? 'bg-rose-50/50 dark:bg-rose-950/20'
                                  : 'hover:bg-slate-50/70 dark:hover:bg-slate-950/30'
                              }`}
                            >
                              <div className="pt-0.5" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedTrxKeys(prev => [...prev, trxKey]);
                                    } else {
                                      setSelectedTrxKeys(prev => prev.filter(k => k !== trxKey));
                                    }
                                  }}
                                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 cursor-pointer w-4 h-4"
                                />
                              </div>

                              <div className="flex-1 min-w-0 space-y-1.5">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                    {normalizeDate(trx.tanggal)}
                                  </span>
                                  <span
                                    className={`font-semibold ${
                                      trx.jenis === 'Masuk'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : trx.jenis === 'Gaji Karyawan'
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : trx.jenis === 'Kirim Token Listrik PLN'
                                        ? 'text-sky-600 dark:text-sky-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                    }`}
                                  >
                                    {trx.jenis}
                                  </span>
                                </div>

                                <p className="text-slate-900 dark:text-slate-100 font-semibold text-xs leading-snug">
                                  {trx.ket}
                                </p>

                                <div className="flex justify-between items-center pt-1.5">
                                  <span
                                    className={`text-sm font-mono font-bold tabular-nums ${
                                      trx.jenis === 'Masuk'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-slate-900 dark:text-slate-100'
                                    }`}
                                  >
                                    {formatRupiah(Number(trx.nominal))}
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    {trx.jenis === 'Gaji Karyawan' && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openPayslipModalForTransaction(trx);
                                        }}
                                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-xs font-semibold cursor-pointer"
                                      >
                                        <FileText className="w-3 h-3" />
                                        <span>Slip PDF</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={isSendingWaNotif}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleManualSendRowWa(trx);
                                      }}
                                      className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                      <Send className="w-3 h-3" />
                                      <span>Kirim WA</span>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </section>
                </motion.div>
              )}

              {activeDashboardTab === 'hutang' && (
                <motion.section
                  key="tab-hutang"
                  custom={tabDirection}
                  variants={tabPanelVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  id="debt-management-section"
                >
                  <DebtManagement
                    debts={debts}
                    currentCabang={currentUser?.cabang || 'Default'}
                    totalSaldoCabang={totalSaldoCabang}
                    onAddDebt={handleAddDebt}
                    onPayDebt={handlePayDebt}
                    isLoading={isWritingDatabase}
                    onSyncDebts={syncDebtsFromMysql}
                    canManage={canPerformAction(currentUser, 'manageDebts')}
                  />
                </motion.section>
              )}

              {activeDashboardTab === 'staf' && (
                <motion.div
                  key="tab-staf"
                  custom={tabDirection}
                  variants={tabPanelVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-5 sm:space-y-6"
                >
                  {/* 4 Vibrant Gradient KPI Cards matching Dasbor */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#6d28f6] via-[#5b16f5] to-[#4311cc] text-white shadow-md flex flex-col justify-between min-h-[132px]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-white/90">Total Karyawan</span>
                        <span className="text-[11px] font-semibold text-white/85">Cabang {currentUser?.cabang}</span>
                      </div>
                      <div className="flex items-end justify-between gap-2 mt-4">
                        <div className="min-w-0">
                          <p className="text-[11px] text-white/75 font-medium">Terdaftar di MySQL</p>
                          <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                            {staffSummary.total} Staf
                          </p>
                        </div>
                        <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
                          <path d="M2 22 L12 18 L20 20 L29 12 L38 15 L47 8 L56 13 L66 5 L78 9" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </div>
                    </div>

                    <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#2793fa] via-[#1279ef] to-[#085cd1] text-white shadow-md flex flex-col justify-between min-h-[132px]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-white/90">Karyawan Tetap</span>
                        <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
                          {staffSummary.total > 0 ? Math.round((staffSummary.tetapCount / staffSummary.total) * 100) : 0}%
                        </span>
                      </div>
                      <div className="flex items-end justify-between gap-2 mt-4">
                        <div className="min-w-0">
                          <p className="text-[11px] text-white/75 font-medium">Status Tetap Aktif</p>
                          <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                            {staffSummary.tetapCount} Orang
                          </p>
                        </div>
                        <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
                          <path d="M2 23 L14 19 L23 21 L34 11 L43 16 L54 9 L66 13 L78 6" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </div>
                    </div>

                    <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fb9b43] via-[#f78223] to-[#ea6408] text-white shadow-md flex flex-col justify-between min-h-[132px]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-white/90">WA Slip Gaji Aktif</span>
                        <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
                          {staffSummary.waConnectedCount}/{staffSummary.total}
                        </span>
                      </div>
                      <div className="flex items-end justify-between gap-2 mt-4">
                        <div className="min-w-0">
                          <p className="text-[11px] text-white/75 font-medium">Siap Kirim PDF WA</p>
                          <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                            {staffSummary.waConnectedCount} Kontak
                          </p>
                        </div>
                        <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
                          <path d="M2 18 L12 22 L24 14 L35 19 L46 11 L57 14 L67 7 L78 10" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </div>
                    </div>

                    <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fc5a5a] via-[#f64343] to-[#e02828] text-white shadow-md flex flex-col justify-between min-h-[132px]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-white/90">Total Penggajian</span>
                        <span className="text-[11px] font-semibold text-white/85">Cabang {currentUser?.cabang}</span>
                      </div>
                      <div className="flex items-end justify-between gap-2 mt-4">
                        <div className="min-w-0">
                          <p className="text-[11px] text-white/75 font-medium">Akumulasi Slip Gaji</p>
                          <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                            {formatRupiah(staffSummary.totalGajiCabang)}
                          </p>
                        </div>
                        <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
                          <path d="M2 20 L11 14 L21 18 L31 10 L42 15 L52 7 L64 11 L78 4" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    {canPerformAction(currentUser, 'manageEmployees') && (
                      <div id="superadmin-employee-form-wrapper" className="lg:col-span-4">
                        <EmployeeForm onSave={handleSaveEmployee} isLoading={isWritingDatabase} />
                      </div>
                    )}

                    <div className={canPerformAction(currentUser, 'manageEmployees') ? 'lg:col-span-8 w-full' : 'lg:col-span-12 w-full'}>
                      <section
                        id="employees-grid-panel"
                        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs overflow-hidden"
                      >
                        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                        <div>
                          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                            Data Karyawan · {currentUser?.cabang}
                          </h2>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                            {filteredEmployees.length} karyawan aktif terdaftar · Nominal gaji &amp; potongan diinput manual di Mutasi Kas
                          </p>
                        </div>
                      </div>

                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left text-xs min-w-[540px] border-collapse">
                          <thead>
                            <tr className="bg-slate-50/80 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                              <th className="py-3.5 px-4 pl-6 font-semibold">Nama Karyawan</th>
                              <th className="py-3.5 px-4 font-semibold">Jabatan</th>
                              <th className="py-3.5 px-4 font-semibold">No. Telepon WA</th>
                              <th className="py-3.5 px-4 pr-6 font-semibold text-right">Slip Gaji &amp; WA</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                            {filteredEmployees.length === 0 ? (
                              <tr>
                                <td colSpan={4} className="p-8 text-center text-slate-500 dark:text-slate-400">
                                  Belum ada karyawan terdaftar di Cabang {currentUser?.cabang}.
                                </td>
                              </tr>
                            ) : (
                              filteredEmployees.map((emp, idx) => {
                                const empWaKey = getEmployeeWaKey(emp.cabang, emp.nama);
                                const isEditingWa = editingWaTarget?.key === empWaKey;

                                return (
                                  <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-slate-950/40 transition-colors">
                                    <td className="py-3.5 px-4 pl-6 font-bold text-slate-900 dark:text-slate-100">
                                      <div>{emp.nama}</div>
                                      <div className="text-[11px] font-medium text-slate-400">
                                        {emp.status || 'Karyawan Tetap'}
                                      </div>
                                    </td>
                                    <td className="py-3.5 px-4 font-medium text-slate-600 dark:text-slate-300">
                                      {emp.jabatan}
                                    </td>
                                    <td className="py-3.5 px-4">
                                      {isEditingWa ? (
                                        <div className="flex items-center gap-1.5">
                                          <input
                                            type="tel"
                                            value={editingWaTarget.value}
                                            onChange={(e) =>
                                              setEditingWaTarget((prev) =>
                                                prev ? { ...prev, value: e.target.value } : prev
                                              )
                                            }
                                            placeholder="6281234567890"
                                            className="w-36 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-emerald-400 text-xs font-mono font-bold text-slate-900 dark:text-slate-100"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const check = normalizeEmployeeWa(editingWaTarget.value);
                                              if (!check.valid) {
                                                pushNotification('Format WA Salah', check.error || 'Nomor WA tidak valid.', 'warning');
                                                return;
                                              }
                                              saveEmployeeWaNumber(emp.nama, emp.cabang, check.value, emp.status);
                                              setEditingWaTarget(null);
                                              pushNotification('Nomor WA Disimpan', `Nomor WA ${emp.nama} diperbarui: ${check.value}`, 'success');
                                            }}
                                            className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                                            title="Simpan nomor WA"
                                          >
                                            <Check className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setEditingWaTarget(null)}
                                            className="p-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                                            title="Batal"
                                          >
                                            <X className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      ) : (
                                        <div className="flex items-center gap-1.5">
                                          <Smartphone className={`w-3.5 h-3.5 shrink-0 ${emp.noWa ? 'text-emerald-500' : 'text-slate-300 dark:text-slate-600'}`} />
                                          <span className={`font-mono tabular-nums ${emp.noWa ? 'font-semibold text-slate-800 dark:text-slate-200' : 'text-slate-400 italic'}`}>
                                            {emp.noWa || 'Belum diisi'}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEditingWaTarget({
                                                key: empWaKey,
                                                nama: emp.nama,
                                                cabang: emp.cabang,
                                                value: emp.noWa || ''
                                              })
                                            }
                                            title="Ubah Nomor Telepon WA"
                                            className="p-1 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                                          >
                                            <Pencil className="w-3 h-3" />
                                          </button>
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-3.5 px-4 pr-6 text-right">
                                      <button
                                        type="button"
                                        onClick={() => openPayslipModalForEmployee(emp)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                                      >
                                        <FileText className="w-3.5 h-3.5" />
                                        <span>Slip PDF &amp; WA</span>
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>

                      <div className="block md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredEmployees.length === 0 ? (
                          <div className="p-6 text-center text-slate-500 dark:text-slate-400 text-xs">
                            Belum ada karyawan terdaftar di Cabang {currentUser?.cabang}.
                          </div>
                        ) : (
                          filteredEmployees.map((emp, idx) => (
                            <div key={idx} className="p-4 space-y-2.5">
                              <div className="flex justify-between items-center gap-2">
                                <div>
                                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100 block">
                                    {emp.nama}
                                  </span>
                                  <span className="text-[11px] text-slate-400">
                                    {emp.status || 'Karyawan Tetap'}
                                  </span>
                                </div>
                                <span className="text-xs font-medium text-orange-600 dark:text-orange-400">
                                  {emp.jabatan}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 text-xs pt-1">
                                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                  <Smartphone className={`w-3.5 h-3.5 ${emp.noWa ? 'text-emerald-500' : 'text-slate-400'}`} />
                                  {emp.noWa || 'No. WA belum diisi'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openPayslipModalForEmployee(emp)}
                                  className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold cursor-pointer"
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>Slip PDF &amp; WA</span>
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </section>
                  </div>
                  </div>
                </motion.div>
              )}

              {activeDashboardTab === 'asset' && currentUser && (
                <motion.div
                  key="tab-asset"
                  custom={tabDirection}
                  variants={tabPanelVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  id="asset-management-section"
                >
                  <AssetManagement
                    assets={assets}
                    assetUsages={assetUsages}
                    assetReplacements={assetReplacements}
                    currentUser={currentUser}
                    authToken={authToken}
                    accountWaConfig={accountWaConfig}
                    onAssetsChanged={setAssets}
                    onAssetStateChanged={(next) => {
                      if (next.assets) setAssets(next.assets);
                      if (next.usages) setAssetUsages(next.usages);
                      if (next.replacements) setAssetReplacements(next.replacements);
                    }}
                    onRefreshDatabase={refreshDatabase}
                    onNotify={pushNotification}
                  />
                </motion.div>
              )}

              {activeDashboardTab === 'mikrotik-session' && currentUser && canAccessMenu(currentUser, 'mikrotikSession') && (
                <motion.div
                  key="tab-mikrotik-session"
                  custom={tabDirection}
                  variants={tabPanelVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  id="mikrotik-session-section"
                >
                  <MikrotikSessionPanel
                    authToken={authToken}
                    currentCabang={currentUser.cabang}
                    isSuperadmin={isSuperadmin}
                    canManage={canPerformAction(currentUser, 'manageMikrotik')}
                    activeSubTab={mikrotikSubTab}
                    onChangeSubTab={handleSelectMikrotikSubTab}
                    onSessionExpired={() => {
                      handleLogout();
                      pushNotification('Sesi Kedaluwarsa', 'Silakan masuk kembali untuk melanjutkan.', 'warning');
                    }}
                    onNotify={pushNotification}
                  />
                </motion.div>
              )}

              {activeDashboardTab === 'wa-setting' && currentUser && canAccessMenu(currentUser, 'waSetting') && (
                <motion.div
                  key="tab-wa-setting"
                  custom={tabDirection}
                  variants={tabPanelVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  id="whatsapp-api-setting-section"
                >
                  <KirimiNotificationPanel
                    currentUser={currentUser}
                    authToken={authToken}
                    config={accountWaConfig}
                    onSaveConfig={handleSaveAccountWaConfig}
                    onSendTest={handleSendTestWa}
                    deliveryLogs={waDeliveryLogs}
                    onRefreshMessageStatus={handleRefreshKirimiMessageStatus}
                    isSending={isSendingWaNotif}
                  />
                </motion.div>
              )}

              {activeDashboardTab === 'account-management' && currentUser && isSuperadmin && (
                <motion.div
                  key="tab-account-management"
                  custom={tabDirection}
                  variants={tabPanelVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  id="account-management-section"
                >
                  <AccountManagementPanel
                    authToken={authToken}
                    currentUsername={currentUser.username}
                    onNotify={pushNotification}
                  />
                </motion.div>
              )}

              {activeDashboardTab === 'app-settings' && currentUser && isSuperadmin && (
                <motion.div
                  key="tab-app-settings"
                  custom={tabDirection}
                  variants={tabPanelVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  id="app-settings-section"
                >
                  <AppSettingsPanel
                    authToken={authToken}
                    appSettings={appSettingsPublic}
                    onSettingsUpdated={(next) => applyAppSettingsPublic(next, false)}
                    onNotify={pushNotification}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            <ConfirmDeleteModal
              isOpen={isConfirmDeleteOpen}
              onClose={() => {
                setDeleteModalError(null);
                setIsConfirmDeleteOpen(false);
              }}
              onConfirm={handleDeleteSelected}
              count={selectedTrxKeys.length}
              isLoading={isWritingDatabase}
              externalError={deleteModalError}
            />

            <PayslipModal
              isOpen={Boolean(payslipModalDetails)}
              initialDetails={payslipModalDetails}
              onClose={() => setPayslipModalDetails(null)}
              onSaveEmployeeWa={(nama, cabang, noWa) => saveEmployeeWaNumber(nama, cabang, noWa)}
              onSendPayslipWa={dispatchEmployeePayslipPdf}
              isSending={isSendingPayslipWa}
              websiteLogoUrl={websiteLogoFullUrl}
              appName={appSettingsPublic.appName}
            />

            {currentUser && (
              <ChangePasswordModal
                isOpen={isChangePasswordOpen}
                onClose={() => setIsChangePasswordOpen(false)}
                currentUser={currentUser}
                authToken={authToken}
                onSuccess={(msg) => pushNotification('Password Diperbarui', msg, 'success')}
              />
            )}

            {currentUser && (
              <AvatarPickerModal
                isOpen={isAvatarPickerOpen}
                onClose={() => setIsAvatarPickerOpen(false)}
                currentUser={currentUser}
                authToken={authToken}
                websiteLogoUrl={websiteLogoFullUrl}
                onUpdated={handleAvatarGenderUpdated}
              />
            )}

            {currentUser && (
              <MySqlMigrationModal
                isOpen={isMySqlExportOpen}
                onClose={() => setIsMySqlExportOpen(false)}
                currentUser={currentUser}
                accountWaConfig={accountWaConfig}
                allTransactions={allTransactions}
                allEmployees={allEmployees}
                debts={debts}
                onRefreshAccountsAndData={fetchSnapshotForMigration}
                onNotify={pushNotification}
              />
            )}
              </main>
            </div>
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
