import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BellRing,
  Building2,
  Clock,
  Pause,
  Play,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
  Volume2,
  VolumeX,
  Wallet,
  Zap,
  AlertCircle,
  CheckCircle2,
  Radio
} from 'lucide-react';
import type {
  MonitoringActivityEvent,
  MonitoringBranchSummary,
  MonitoringGlobalTotals,
  MonitoringRealtimeMutation,
  MonitoringRealtimeResponse,
  TransactionJenis
} from '../types';
import { buildApiUrl } from '../utils/apiClient';
import {
  buildActivityAnnouncement,
  buildMutationAnnouncement,
  formatRupiahDisplay,
  getMonitoringAudioState,
  MonitoringAnnouncement,
  MonitoringVoiceQueue,
  unlockMonitoringAudio
} from '../utils/monitoringVoice';

interface MonitoringDashboardProps {
  authToken: string;
  onSessionExpired: () => void;
  onNotify: (title: string, message: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

const POLL_INTERVAL_MS = 4000;

const INITIAL_TOTALS: MonitoringGlobalTotals = {
  totalBranches: 0,
  globalSaldo: 0,
  globalMasuk: 0,
  globalKeluar: 0,
  globalTodayMasuk: 0,
  globalTodayKeluar: 0,
  globalTotalTransaksi: 0,
  globalSisaHutang: 0
};

const MUTATION_ACTION_TYPES = new Set([
  'Tambah Mutasi Kas',
  'Kirim Token PLN',
  'Catat Pembayaran Gaji'
]);

export default function MonitoringDashboard({
  authToken,
  onSessionExpired,
  onNotify
}: MonitoringDashboardProps) {
  const [totals, setTotals] = useState<MonitoringGlobalTotals>(INITIAL_TOTALS);
  const [branches, setBranches] = useState<MonitoringBranchSummary[]>([]);
  const [mutations, setMutations] = useState<MonitoringRealtimeMutation[]>([]);
  const [activities, setActivities] = useState<MonitoringActivityEvent[]>([]);
  const [todayDateWib, setTodayDateWib] = useState<string>('');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string>('-');

  const [isLoadingInitial, setIsLoadingInitial] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string>('');
  const [isLivePolling, setIsLivePolling] = useState<boolean>(true);

  // Filters
  const [selectedBranch, setSelectedBranch] = useState<string>('All');
  const [jenisFilter, setJenisFilter] = useState<'All' | TransactionJenis>('All');
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Voice & Soft Bell Notification states
  const [isSoundMuted, setIsSoundMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem('hyperboost_monitoring_muted') === 'true';
    } catch {
      return false;
    }
  });
  const [announceNonMutationActivities, setAnnounceNonMutationActivities] = useState<boolean>(true);
  const [soundVolume, setSoundVolume] = useState<number>(0.9);
  const [audioContextState, setAudioContextState] = useState<'running' | 'suspended' | 'unsupported'>(() =>
    getMonitoringAudioState()
  );
  const [currentSpeaking, setCurrentSpeaking] = useState<MonitoringAnnouncement | null>(null);
  const [voiceHistory, setVoiceHistory] = useState<MonitoringAnnouncement[]>([]);
  const [highlightedBranches, setHighlightedBranches] = useState<Record<string, number>>({});
  const [highlightedMutationIds, setHighlightedMutationIds] = useState<Record<number, number>>({});

  // Refs for delta polling without triggering redundant speech on first load
  const lastTrxIdRef = useRef<number>(0);
  const lastActIdRef = useRef<number>(0);
  const hasBaselineRef = useRef<boolean>(false);
  const isFetchingRef = useRef<boolean>(false);
  const announceActivitiesRef = useRef<boolean>(announceNonMutationActivities);
  announceActivitiesRef.current = announceNonMutationActivities;

  const voiceQueueRef = useRef<MonitoringVoiceQueue | null>(null);
  if (!voiceQueueRef.current) {
    voiceQueueRef.current = new MonitoringVoiceQueue({
      onSpeakingChange: (item) => setCurrentSpeaking(item),
      onAudioBlocked: () => setAudioContextState('suspended')
    });
  }

  useEffect(() => {
    voiceQueueRef.current?.setMuted(isSoundMuted);
    try {
      localStorage.setItem('hyperboost_monitoring_muted', String(isSoundMuted));
    } catch {
      // ignore
    }
  }, [isSoundMuted]);

  useEffect(() => {
    voiceQueueRef.current?.setVolume(soundVolume);
  }, [soundVolume]);

  useEffect(() => {
    return () => {
      voiceQueueRef.current?.clear();
    };
  }, []);

  // Expire highlight badges periodically
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setHighlightedBranches((prev) => {
        const next: Record<string, number> = {};
        let changed = false;
        for (const [k, exp] of Object.entries(prev)) {
          const expNum = Number(exp) || 0;
          if (expNum > now) next[k] = expNum;
          else changed = true;
        }
        return changed ? next : prev;
      });
      setHighlightedMutationIds((prev) => {
        const next: Record<number, number> = {};
        let changed = false;
        for (const [k, exp] of Object.entries(prev)) {
          const expNum = Number(exp) || 0;
          if (expNum > now) next[Number(k)] = expNum;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 1500);
    return () => window.clearInterval(timer);
  }, []);

  const handleUnlockAudio = async () => {
    const ok = await unlockMonitoringAudio();
    setAudioContextState(getMonitoringAudioState());
    if (ok) {
      onNotify('Audio Aktif', 'Notifikasi Soft Bell dan suara mutasi realtime telah diaktifkan.', 'success');
    }
  };

  const handleTestVoiceNotification = async () => {
    await unlockMonitoringAudio();
    setAudioContextState(getMonitoringAudioState());
    if (isSoundMuted) {
      setIsSoundMuted(false);
      voiceQueueRef.current?.setMuted(false);
    }

    const sampleMutation: MonitoringRealtimeMutation = {
      id: Date.now(),
      tanggal: todayDateWib || new Date().toISOString().slice(0, 10),
      ket: 'Pengujian Notifikasi Suara Realtime',
      jenis: 'Masuk',
      nominal: 100000,
      cabang: 'Garut',
      createdAt: new Date().toLocaleTimeString('id-ID', { hour12: false })
    };
    const ann = buildMutationAnnouncement(sampleMutation);
    setVoiceHistory((prev) => [ann, ...prev].slice(0, 20));
    voiceQueueRef.current?.enqueue([ann]);
  };

  const fetchRealtimeMonitoring = useCallback(
    async (manual = false) => {
      if (!authToken || isFetchingRef.current) return;
      isFetchingRef.current = true;
      if (manual) setIsRefreshing(true);

      try {
        const qs = new URLSearchParams();
        if (hasBaselineRef.current) {
          if (lastTrxIdRef.current > 0) qs.set('sinceTrxId', String(lastTrxIdRef.current));
          if (lastActIdRef.current > 0) qs.set('sinceActivityId', String(lastActIdRef.current));
        }

        const url = buildApiUrl(`api/monitoring/realtime${qs.toString() ? `?${qs.toString()}` : ''}`);
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${authToken}` }
        });

        if (res.status === 401) {
          onSessionExpired();
          return;
        }

        const data = (await res.json()) as MonitoringRealtimeResponse & { message?: string };
        if (!res.ok || !data.success) {
          setFetchError(data.message || 'Gagal mengambil data monitoring realtime.');
          return;
        }

        setFetchError('');
        setTotals(data.totals || INITIAL_TOTALS);
        setBranches(Array.isArray(data.branches) ? data.branches : []);
        setMutations(Array.isArray(data.mutations) ? data.mutations : []);
        setActivities(Array.isArray(data.activities) ? data.activities : []);
        setTodayDateWib(data.todayDateWib || '');

        const serverDate = new Date(data.serverTimeMs || Date.now());
        setLastUpdatedAt(
          serverDate.toLocaleTimeString('id-ID', {
            timeZone: 'Asia/Jakarta',
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
          }) + ' WIB'
        );

        const nextMaxTrxId = Number(data.maxTransactionId) || 0;
        const nextMaxActId = Number(data.maxActivityId) || 0;

        if (!hasBaselineRef.current) {
          hasBaselineRef.current = true;
          lastTrxIdRef.current = nextMaxTrxId;
          lastActIdRef.current = nextMaxActId;
        } else {
          const newMuts = Array.isArray(data.newMutations)
            ? data.newMutations.filter((m) => m.id > lastTrxIdRef.current)
            : [];
          const newActs = Array.isArray(data.newActivities)
            ? data.newActivities.filter((a) => a.id > lastActIdRef.current)
            : [];

          if (nextMaxTrxId > lastTrxIdRef.current) {
            lastTrxIdRef.current = nextMaxTrxId;
          }
          if (nextMaxActId > lastActIdRef.current) {
            lastActIdRef.current = nextMaxActId;
          }

          if (newMuts.length > 0 || newActs.length > 0) {
            const nowMs = Date.now();
            const announcementsToSpeak: MonitoringAnnouncement[] = [];
            const touchedBranches = new Set<string>();

            newMuts.forEach((m) => {
              touchedBranches.add(m.cabang);
              const ann = buildMutationAnnouncement(m);
              announcementsToSpeak.push(ann);
              setHighlightedBranches((prev) => ({ ...prev, [m.cabang]: nowMs + 8500 }));
              setHighlightedMutationIds((prev) => ({ ...prev, [m.id]: nowMs + 10000 }));
              onNotify(
                m.jenis === 'Masuk' ? 'Mutasi Masuk Realtime' : 'Mutasi Keluar Realtime',
                ann.displayText,
                m.jenis === 'Masuk' ? 'success' : 'info'
              );
            });

            if (announceActivitiesRef.current) {
              newActs.forEach((act) => {
                // Skip echoing login/logout noise or activity already covered by newMuts in the same cycle
                const isRedundantMutationLog =
                  MUTATION_ACTION_TYPES.has(act.actionType) && touchedBranches.has(act.cabang);
                const isIgnoredAction = /login|logout|test kirim/i.test(act.actionType);
                if (isRedundantMutationLog || isIgnoredAction) return;

                const ann = buildActivityAnnouncement(act);
                announcementsToSpeak.push(ann);
                setHighlightedBranches((prev) => ({ ...prev, [act.cabang]: nowMs + 8500 }));
              });
            }

            if (announcementsToSpeak.length > 0) {
              setVoiceHistory((prev) => [...announcementsToSpeak.slice().reverse(), ...prev].slice(0, 20));
              voiceQueueRef.current?.enqueue(announcementsToSpeak);
            }
          }
        }
      } catch (err: any) {
        setFetchError(err?.message || 'Koneksi polling monitoring terganggu.');
      } finally {
        isFetchingRef.current = false;
        setIsLoadingInitial(false);
        setIsRefreshing(false);
      }
    },
    [authToken, onSessionExpired, onNotify]
  );

  // Initial load & live 4s polling interval
  useEffect(() => {
    void fetchRealtimeMonitoring(false);
  }, [fetchRealtimeMonitoring]);

  useEffect(() => {
    if (!isLivePolling) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchRealtimeMonitoring(false);
      }
    }, POLL_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchRealtimeMonitoring(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isLivePolling, fetchRealtimeMonitoring]);

  const filteredMutations = useMemo(() => {
    return mutations.filter((m) => {
      if (selectedBranch !== 'All' && m.cabang !== selectedBranch) return false;
      if (jenisFilter !== 'All' && m.jenis !== jenisFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        if (
          !m.cabang.toLowerCase().includes(q) &&
          !m.ket.toLowerCase().includes(q) &&
          !m.jenis.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [mutations, selectedBranch, jenisFilter, searchTerm]);

  const filteredActivities = useMemo(() => {
    return activities.filter((act) => {
      if (selectedBranch !== 'All' && act.cabang !== selectedBranch) return false;
      return true;
    });
  }, [activities, selectedBranch]);

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Live Status & Voice Controls Bar */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs p-4 sm:p-5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold ${
                isLivePolling
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
              }`}
            >
              <Radio className={`w-3.5 h-3.5 ${isLivePolling ? 'animate-pulse text-emerald-500' : ''}`} />
              <span>{isLivePolling ? 'LIVE MONITORING SEMUA CABANG' : 'MONITORING DIJEDA'}</span>
            </span>

            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-medium">
              <Clock className="w-3.5 h-3.5 text-[#5b16f5] dark:text-indigo-400" />
              <span>Update terakhir: <strong className="font-mono text-slate-800 dark:text-slate-200">{lastUpdatedAt}</strong></span>
            </span>

            {selectedBranch !== 'All' && (
              <button
                type="button"
                onClick={() => setSelectedBranch('All')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-[#5b16f5] dark:text-indigo-300 text-xs font-semibold cursor-pointer hover:bg-indigo-100 dark:hover:bg-indigo-900/40"
              >
                <span>Filter: Cabang {selectedBranch}</span>
                <span className="font-bold">×</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsSoundMuted((prev) => !prev)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                isSoundMuted
                  ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400'
                  : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {isSoundMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              <span>{isSoundMuted ? 'Suara Bisu' : 'Notif Suara Aktif'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleTestVoiceNotification()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <BellRing className="w-4 h-4" />
              <span>Test Suara Bell</span>
            </button>

            <button
              type="button"
              onClick={() => setIsLivePolling((prev) => !prev)}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {isLivePolling ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isLivePolling ? 'Jeda' : 'Lanjutkan'}</span>
            </button>

            <button
              type="button"
              onClick={() => void fetchRealtimeMonitoring(true)}
              disabled={isRefreshing}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Audio Volume & Activity Options */}
        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none text-slate-600 dark:text-slate-300 font-medium">
              <input
                type="checkbox"
                checked={announceNonMutationActivities}
                onChange={(e) => setAnnounceNonMutationActivities(e.target.checked)}
                className="rounded border-slate-300 text-[#5b16f5] w-4 h-4 cursor-pointer"
              />
              <span>Suarakan juga update aktivitas lainnya (hapus mutasi, hutang, asset)</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500 dark:text-slate-400 font-medium">Volume:</span>
            <input
              type="range"
              min={20}
              max={100}
              step={10}
              value={Math.round(soundVolume * 100)}
              onChange={(e) => setSoundVolume(Number(e.target.value) / 100)}
              className="w-24 accent-[#5b16f5] cursor-pointer"
              aria-label="Volume notifikasi suara"
            />
            <span className="font-mono text-slate-700 dark:text-slate-300 w-9 text-right">
              {Math.round(soundVolume * 100)}%
            </span>
          </div>
        </div>

        {/* Audio Context Suspended Warning Banner */}
        {audioContextState === 'suspended' && !isSoundMuted && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
              <span>
                Browser menahan audio otomatis sebelum ada klik. Klik tombol di kanan agar <strong>Soft Bell &amp; Suara Notifikasi</strong> berbunyi otomatis.
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleUnlockAudio()}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
            >
              Aktifkan Audio Sekarang
            </button>
          </div>
        )}

        {/* Active Speaking Indicator Banner */}
        {currentSpeaking && (
          <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <Volume2 className="w-4 h-4 text-[#5b16f5] dark:text-indigo-400 animate-bounce shrink-0" />
              <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                Notif Suara: &ldquo;{currentSpeaking.displayText}&rdquo;
              </span>
            </div>
            <span className="text-[11px] font-semibold text-[#5b16f5] dark:text-indigo-300 shrink-0">
              Soft Bell · Sedang Berbicara
            </span>
          </div>
        )}

        {fetchError && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
        )}
      </section>

      {/* Global Aggregate KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#6d28f6] via-[#5b16f5] to-[#4311cc] text-white shadow-md flex flex-col justify-between min-h-[126px]">
          <span className="text-xs font-semibold text-white/90">Total Saldo Semua Cabang</span>
          <div className="flex items-end justify-between mt-4 gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-white/75">{totals.totalBranches} Cabang Terpantau</p>
              <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums mt-0.5 truncate">
                {formatRupiahDisplay(totals.globalSaldo)}
              </p>
            </div>
            <Wallet className="w-8 h-8 text-white/30 shrink-0" />
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#2793fa] via-[#1279ef] to-[#085cd1] text-white shadow-md flex flex-col justify-between min-h-[126px]">
          <span className="text-xs font-semibold text-white/90">Total Pemasukan Cabang</span>
          <div className="flex items-end justify-between mt-4 gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-white/80 truncate">
                Hari ini: +{formatRupiahDisplay(totals.globalTodayMasuk)}
              </p>
              <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums mt-0.5 truncate">
                {formatRupiahDisplay(totals.globalMasuk)}
              </p>
            </div>
            <TrendingUp className="w-8 h-8 text-white/30 shrink-0" />
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fb9b43] via-[#f78223] to-[#ea6408] text-white shadow-md flex flex-col justify-between min-h-[126px]">
          <span className="text-xs font-semibold text-white/90">Total Pengeluaran Cabang</span>
          <div className="flex items-end justify-between mt-4 gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-white/80 truncate">
                Hari ini: -{formatRupiahDisplay(totals.globalTodayKeluar)}
              </p>
              <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums mt-0.5 truncate">
                {formatRupiahDisplay(totals.globalKeluar)}
              </p>
            </div>
            <TrendingDown className="w-8 h-8 text-white/30 shrink-0" />
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fc5a5a] via-[#f64343] to-[#e02828] text-white shadow-md flex flex-col justify-between min-h-[126px]">
          <span className="text-xs font-semibold text-white/90">Transaksi &amp; Sisa Hutang</span>
          <div className="flex items-end justify-between mt-4 gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-white/80 truncate">
                Sisa Hutang: {formatRupiahDisplay(totals.globalSisaHutang)}
              </p>
              <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums mt-0.5 truncate">
                {totals.globalTotalTransaksi.toLocaleString('id-ID')} Mutasi
              </p>
            </div>
            <Activity className="w-8 h-8 text-white/30 shrink-0" />
          </div>
        </div>
      </div>

      {/* Realtime Branch Balances Grid */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#5b16f5] dark:text-indigo-400" />
              <span>Saldo Cabang Realtime ({branches.length} Cabang)</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Klik kartu cabang untuk memfilter mutasi realtime &amp; log aktivitas cabang tersebut.
            </p>
          </div>
          {selectedBranch !== 'All' && (
            <button
              type="button"
              onClick={() => setSelectedBranch('All')}
              className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer self-start sm:self-auto"
            >
              Tampilkan Semua Cabang
            </button>
          )}
        </div>

        <div className="p-5">
          {isLoadingInitial && branches.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Memuat saldo realtime semua cabang...
            </div>
          ) : branches.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Belum ada data cabang terdaftar di database.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {branches.map((br) => {
                const isHighlighted = Boolean(highlightedBranches[br.cabang]);
                const isSelected = selectedBranch === br.cabang;
                return (
                  <button
                    key={br.cabang}
                    type="button"
                    onClick={() => setSelectedBranch((prev) => (prev === br.cabang ? 'All' : br.cabang))}
                    className={`text-left rounded-2xl p-4 border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-[#5b16f5] ring-2 ring-[#5b16f5]/25'
                        : isHighlighted
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400 ring-2 ring-emerald-400/30'
                        : 'bg-slate-50/70 dark:bg-slate-950/60 border-slate-200/80 dark:border-slate-800 hover:border-[#5b16f5]/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                            Cabang {br.cabang}
                          </span>
                          {isHighlighted && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500 text-white text-[10px] font-bold animate-pulse">
                              Update Baru
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {br.totalTransaksi.toLocaleString('id-ID')} transaksi · Update: {br.lastTransactionAt || '-'}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                          br.saldoAkhir >= 0
                            ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {br.saldoAkhir >= 0 ? 'Surplus' : 'Defisit'}
                      </span>
                    </div>

                    <div className="mt-3 pt-3 border-t border-slate-200/70 dark:border-slate-800">
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Saldo Kas Saat Ini</p>
                      <p
                        className={`text-lg sm:text-xl font-extrabold font-mono tabular-nums mt-0.5 ${
                          br.saldoAkhir >= 0
                            ? 'text-slate-900 dark:text-slate-100'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatRupiahDisplay(br.saldoAkhir)}
                      </p>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                      <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800">
                        <span className="text-slate-500 dark:text-slate-400 block">Total Masuk</span>
                        <span className="font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                          +{formatRupiahDisplay(br.totalMasuk)}
                        </span>
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          Hari ini: +{formatRupiahDisplay(br.todayMasuk)}
                        </span>
                      </div>
                      <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800">
                        <span className="text-slate-500 dark:text-slate-400 block">Total Keluar</span>
                        <span className="font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                          -{formatRupiahDisplay(br.totalKeluar)}
                        </span>
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          Hari ini: -{formatRupiahDisplay(br.todayKeluar)}
                        </span>
                      </div>
                    </div>

                    {br.sisaHutangAktif > 0 && (
                      <div className="mt-2 text-[11px] text-amber-700 dark:text-amber-400 font-semibold flex items-center justify-between">
                        <span>Sisa Hutang Aktif:</span>
                        <span className="font-mono">{formatRupiahDisplay(br.sisaHutangAktif)}</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Dual Realtime Streams: Transactions + Activity/Voice Feed */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Realtime Mutation Stream */}
        <section className="xl:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden flex flex-col">
          <div className="p-5 border-b border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Zap className="w-4 h-4 text-[#5b16f5] dark:text-indigo-400" />
                  <span>Transaksi Mutasi Realtime</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Menampilkan {filteredMutations.length} mutasi terbaru lintas cabang secara langsung.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Cari cabang / keterangan..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 pl-8 pr-3 py-1.5 rounded-xl text-slate-800 dark:text-slate-200"
                />
              </div>

              <select
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
                className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <option value="All">Semua Cabang ({branches.length})</option>
                {branches.map((br) => (
                  <option key={br.cabang} value={br.cabang}>
                    Cabang {br.cabang}
                  </option>
                ))}
              </select>

              <select
                value={jenisFilter}
                onChange={(e) => setJenisFilter(e.target.value as 'All' | TransactionJenis)}
                className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <option value="All">Semua Jenis</option>
                <option value="Masuk">Mutasi Masuk</option>
                <option value="Keluar">Mutasi Keluar</option>
                <option value="Gaji Karyawan">Gaji Karyawan</option>
                <option value="Kirim Token Listrik PLN">Kirim Token Listrik PLN</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto flex-1 max-h-[540px] overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[600px]">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 z-10 border-b border-slate-200/80 dark:border-slate-800">
                <tr className="text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-semibold">Waktu / Tanggal</th>
                  <th className="py-3 px-3 font-semibold">Cabang</th>
                  <th className="py-3 px-3 font-semibold">Jenis</th>
                  <th className="py-3 px-3 font-semibold">Keterangan</th>
                  <th className="py-3 px-4 font-semibold text-right">Nominal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredMutations.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-500">
                      Belum ada transaksi mutasi yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  filteredMutations.map((m) => {
                    const isMasuk = m.jenis === 'Masuk';
                    const isNewRow = Boolean(highlightedMutationIds[m.id]);
                    return (
                      <tr
                        key={m.id}
                        className={`transition-colors ${
                          isNewRow
                            ? 'bg-emerald-50/90 dark:bg-emerald-950/40'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-950/40'
                        }`}
                      >
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          <div>{m.createdAt || m.tanggal}</div>
                        </td>
                        <td className="py-3 px-3 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          Cabang {m.cabang}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md font-semibold text-[11px] ${
                              isMasuk
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : m.jenis === 'Gaji Karyawan'
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                                : m.jenis === 'Kirim Token Listrik PLN'
                                ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                                : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {m.jenis}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-slate-700 dark:text-slate-300 max-w-[240px] truncate" title={m.ket}>
                          {m.ket}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-extrabold font-mono tabular-nums whitespace-nowrap ${
                            isMasuk ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {isMasuk ? '+' : '-'}
                          {formatRupiahDisplay(m.nominal)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right: Voice Alert History + Live Activity Logs */}
        <section className="xl:col-span-5 space-y-5">
          {/* Voice Notification History */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <BellRing className="w-4 h-4 text-[#5b16f5] dark:text-indigo-400" />
                  <span>Antrean &amp; Riwayat Notif Suara</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Soft Bell otomatis diikuti pembacaan suara cabang &amp; nominal.
                </p>
              </div>
              {voiceHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => setVoiceHistory([])}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  Bersihkan
                </button>
              )}
            </div>

            <div className="p-4 max-h-[220px] overflow-y-auto space-y-2">
              {voiceHistory.length === 0 ? (
                <div className="text-center py-5 text-xs text-slate-500 dark:text-slate-400">
                  Menunggu update aktivitas baru. Klik <strong>Test Suara Bell</strong> untuk mencoba langsung.
                </div>
              ) : (
                voiceHistory.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 flex items-start justify-between gap-2 text-xs"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <CheckCircle2
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          item.jenis === 'Masuk' ? 'text-emerald-500' : 'text-[#5b16f5] dark:text-indigo-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{item.displayText}</p>
                        <p className="text-[10px] text-slate-400 font-mono mt-0.5">{item.createdAt}</p>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Realtime Activity Feed */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#5b16f5] dark:text-indigo-400" />
                <span>Log Update Aktivitas Semua Cabang</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Pantau aktivitas terbaru dari seluruh operator &amp; admin cabang.
              </p>
            </div>

            <div className="p-4 max-h-[280px] overflow-y-auto space-y-2.5">
              {filteredActivities.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-500 dark:text-slate-400">
                  Belum ada aktivitas tercatat.
                </div>
              ) : (
                filteredActivities.map((act) => (
                  <div
                    key={act.id}
                    className="p-3 rounded-xl bg-slate-50/80 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                        {act.actionType} · Cabang {act.cabang}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 shrink-0">{act.createdAt}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{act.description}</p>
                    <p className="text-[10px] text-slate-400">
                      Oleh: <strong className="text-slate-600 dark:text-slate-300">{act.username}</strong> ({act.role}) · {act.targetModule}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
