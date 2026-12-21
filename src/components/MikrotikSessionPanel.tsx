import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  HardDrive,
  Loader2,
  MessageSquare,
  Pause,
  Pencil,
  Play,
  Plus,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Router,
  Save,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X
} from 'lucide-react';
import type {
  MikrotikActiveSession,
  MikrotikBranchTrafficSeries,
  MikrotikMonitoringMode,
  MikrotikPppoeContact,
  MikrotikRealtimeResponse,
  MikrotikRealtimeTotals,
  MikrotikRouterPublic,
  MikrotikSessionEventItem,
  MikrotikStaticIpTarget,
  MikrotikTrafficSample,
  MikrotikWaDeliveryLogItem,
  MikrotikWaNotificationSettings
} from '../types';
import { buildApiUrl } from '../utils/apiClient';
import { playSoftBell, unlockMonitoringAudio } from '../utils/monitoringVoice';

function normalizeStaticIpv4Client(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\/32$/, '');
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(cleaned)) return '';
  const parts = cleaned.split('.').map((p) => Number(p));
  if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return '';
  return parts.join('.');
}

function parseBulkStaticIpsClient(rawText: string): MikrotikStaticIpTarget[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: MikrotikStaticIpTarget[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    // Support: "192.168.10.25", "192.168.10.25 - Pelanggan A", "192.168.10.25, Pelanggan A", "192.168.10.25;Pelanggan A"
    const m = line.match(/^(\d{1,3}(?:\.\d{1,3}){3}(?:\/32)?)(?:\s*(?:[-|,;:]|\s+)\s*(.+))?$/);
    if (m) {
      const ip = normalizeStaticIpv4Client(m[1]);
      if (ip && !seen.has(ip)) {
        seen.add(ip);
        parsed.push({ ip, label: (m[2] || '').trim().slice(0, 120) });
      }
      continue;
    }

    // Also handle comma/space-separated list of IPs on a single line
    const tokens = line.split(/[\s,;]+/).filter(Boolean);
    for (const tok of tokens) {
      const ip = normalizeStaticIpv4Client(tok);
      if (ip && !seen.has(ip)) {
        seen.add(ip);
        parsed.push({ ip, label: '' });
      }
    }
  }
  return parsed;
}

export type MikrotikSubTab = 'monitoring' | 'contacts' | 'rules';

interface MikrotikSessionPanelProps {
  authToken: string;
  currentCabang: string;
  isSuperadmin: boolean;
  canManage: boolean;
  activeSubTab?: MikrotikSubTab;
  onChangeSubTab?: (subTab: MikrotikSubTab) => void;
  onSessionExpired: () => void;
  onNotify: (title: string, message: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

const POLL_INTERVAL_MS = 3500;

const INITIAL_TOTALS: MikrotikRealtimeTotals = {
  totalRouters: 0,
  onlineRouters: 0,
  totalActivePppoe: 0,
  totalRxBps: 0,
  totalTxBps: 0,
  totalRxBytes: 0,
  totalTxBytes: 0,
  connectToday: 0,
  disconnectToday: 0
};

const INITIAL_WA_SETTINGS: MikrotikWaNotificationSettings = {
  waEnabled: false,
  notifyOnConnect: true,
  notifyOnDisconnect: true,
  notifyRouterDisconnect: true,
  notifyRouterReconnect: true,
  notifyCustomerEnabled: true,
  notifyNocEnabled: true,
  nocWhatsappNumbers: '',
  nocBranchNumbers: {},
  kirimiChannel: 'qr_standard',
  kirimiDeviceId: '',
  connectTemplate: '',
  disconnectTemplate: '',
  routerDisconnectTemplate: ''
};

const WA_TEMPLATE_VARIABLES: Array<{ token: string; label: string }> = [
  { token: '{{status}}', label: 'Status (Connect/Disconnect)' },
  { token: '{{nama_pelanggan}}', label: 'Nama Pelanggan' },
  { token: '{{user_pppoe}}', label: 'User PPPoE' },
  { token: '{{cabang}}', label: 'Cabang' },
  { token: '{{router}}', label: 'Nama Router' },
  { token: '{{tanggal}}', label: 'Tanggal' },
  { token: '{{waktu}}', label: 'Waktu WIB' },
  { token: '{{data_usage}}', label: 'Data Usage Terakhir' },
  { token: '{{download_usage}}', label: 'Download Usage' },
  { token: '{{upload_usage}}', label: 'Upload Usage' },
  { token: '{{uptime_terakhir}}', label: 'Total Uptime Terakhir' },
  { token: '{{ip_address}}', label: 'IP Address' },
  { token: '{{mac_address}}', label: 'MAC / Caller-ID' }
];

export function formatBitsPerSec(bpsRaw: number): string {
  const bps = Math.max(0, Number(bpsRaw) || 0);
  if (bps < 1_000) return `${Math.round(bps)} bps`;
  if (bps < 1_000_000) return `${(bps / 1_000).toFixed(1)} Kbps`;
  if (bps < 1_000_000_000) return `${(bps / 1_000_000).toFixed(2)} Mbps`;
  return `${(bps / 1_000_000_000).toFixed(2)} Gbps`;
}

export function formatDataBytes(bytesRaw: number): string {
  const bytes = Math.max(0, Number(bytesRaw) || 0);
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  const gb = mb / 1024;
  if (gb < 1024) return `${gb.toFixed(2)} GB`;
  return `${(gb / 1024).toFixed(2)} TB`;
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes(';')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

interface ParsedCsvImportRow {
  pppoeUser: string;
  customerName: string;
  whatsappNumber: string;
  routerId?: number;
  routerName?: string;
  cabang?: string;
  notifyWaEnabled: boolean;
}

function parseContactsCsvText(rawText: string): ParsedCsvImportRow[] {
  const lines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const firstLine = lines[0];
  const semicolonCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter = semicolonCount > commaCount ? ';' : ',';

  const firstCells = splitCsvLine(firstLine, delimiter).map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, '_'));
  const hasHeader = firstCells.some(
    (h) => h.includes('pppoe') || h.includes('user') || h.includes('whatsapp') || h.includes('no_wa') || h.includes('nama')
  );

  const colIndex = {
    routerId: firstCells.findIndex((h) => h === 'router_id' || h === 'id_router'),
    routerName: firstCells.findIndex((h) => h === 'router_name' || h === 'nama_router' || h === 'router'),
    cabang: firstCells.findIndex((h) => h === 'cabang' || h === 'branch'),
    pppoeUser: firstCells.findIndex((h) => h === 'pppoe_user' || h === 'user_pppoe' || h === 'username' || h === 'user'),
    customerName: firstCells.findIndex((h) => h === 'customer_name' || h === 'nama_pelanggan' || h === 'nama' || h === 'pelanggan'),
    whatsappNumber: firstCells.findIndex((h) => h === 'whatsapp_number' || h === 'no_wa' || h === 'whatsapp' || h === 'nomor_wa' || h === 'hp'),
    notifyWa: firstCells.findIndex((h) => h === 'notify_wa' || h === 'aktif_wa' || h === 'notif_wa')
  };

  const startIdx = hasHeader ? 1 : 0;
  const parsed: ParsedCsvImportRow[] = [];

  for (let i = startIdx; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], delimiter);
    if (cells.length === 0) continue;

    let pppoeUser = '';
    let customerName = '';
    let whatsappNumber = '';
    let routerId: number | undefined;
    let routerName: string | undefined;
    let cabang: string | undefined;
    let notifyWaEnabled = true;

    if (hasHeader && colIndex.pppoeUser >= 0) {
      pppoeUser = cells[colIndex.pppoeUser] || '';
      customerName = colIndex.customerName >= 0 ? cells[colIndex.customerName] || '' : '';
      whatsappNumber = colIndex.whatsappNumber >= 0 ? cells[colIndex.whatsappNumber] || '' : '';
      routerId = colIndex.routerId >= 0 ? Number(cells[colIndex.routerId]) || undefined : undefined;
      routerName = colIndex.routerName >= 0 ? cells[colIndex.routerName] || undefined : undefined;
      cabang = colIndex.cabang >= 0 ? cells[colIndex.cabang] || undefined : undefined;
      if (colIndex.notifyWa >= 0) {
        const flag = String(cells[colIndex.notifyWa] || '').toLowerCase();
        notifyWaEnabled = !(flag === '0' || flag === 'false' || flag === 'tidak' || flag === 'no' || flag === 'nonaktif');
      }
    } else if (cells.length >= 6 && /^\d+$/.test(cells[0])) {
      routerId = Number(cells[0]) || undefined;
      routerName = cells[1] || undefined;
      cabang = cells[2] || undefined;
      pppoeUser = cells[3] || '';
      customerName = cells[4] || '';
      whatsappNumber = cells[5] || '';
      if (cells[6]) {
        const flag = cells[6].toLowerCase();
        notifyWaEnabled = !(flag === '0' || flag === 'false' || flag === 'tidak' || flag === 'no');
      }
    } else if (cells.length >= 3) {
      pppoeUser = cells[0] || '';
      customerName = cells[1] || '';
      whatsappNumber = cells[2] || '';
    } else if (cells.length === 2) {
      pppoeUser = cells[0] || '';
      whatsappNumber = cells[1] || '';
    }

    if (pppoeUser.trim()) {
      parsed.push({
        pppoeUser: pppoeUser.trim(),
        customerName: customerName.trim(),
        whatsappNumber: whatsappNumber.trim(),
        routerId,
        routerName,
        cabang,
        notifyWaEnabled
      });
    }
  }

  return parsed;
}

interface BranchTrafficCardProps {
  branch: MikrotikBranchTrafficSeries;
}

function BranchTrafficCard({ branch }: BranchTrafficCardProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [lockedIdx, setLockedIdx] = useState<number | null>(null);

  const chart = useMemo(() => {
    const samples: MikrotikTrafficSample[] = branch.samples.slice(-36);
    if (samples.length === 0) {
      return {
        samples: [] as MikrotikTrafficSample[],
        maxBps: 1_000_000,
        txPts: [] as Array<{ x: number; y: number }>,
        rxPts: [] as Array<{ x: number; y: number }>,
        txPath: '',
        rxPath: '',
        txArea: '',
        rxArea: '',
        xTicks: [] as Array<{ idx: number; x: number; label: string }>
      };
    }

    const rawMax = Math.max(100_000, ...samples.map((s) => Math.max(s.totalTxBps, s.totalRxBps)));
    const maxBps = rawMax * 1.15;
    const width = 680;
    const height = 180;
    const padX = 12;
    const padY = 14;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    const toCoord = (idx: number, val: number) => {
      const x = samples.length === 1 ? padX + innerW / 2 : padX + (idx / (samples.length - 1)) * innerW;
      const y = padY + innerH - Math.min(1, Math.max(0, val / maxBps)) * innerH;
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
    };

    const txPts = samples.map((s, i) => toCoord(i, s.totalTxBps));
    const rxPts = samples.map((s, i) => toCoord(i, s.totalRxBps));

    const buildLine = (pts: Array<{ x: number; y: number }>) =>
      pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');

    const buildArea = (pts: Array<{ x: number; y: number }>) => {
      if (pts.length === 0) return '';
      const baseY = padY + innerH;
      return `${buildLine(pts)} L${pts[pts.length - 1].x},${baseY} L${pts[0].x},${baseY} Z`;
    };

    const tickIndices =
      samples.length <= 4
        ? samples.map((_, idx) => idx)
        : Array.from(
            new Set([
              0,
              Math.floor((samples.length - 1) * 0.25),
              Math.floor((samples.length - 1) * 0.5),
              Math.floor((samples.length - 1) * 0.75),
              samples.length - 1
            ])
          );

    const xTicks = tickIndices.map((idx) => ({
      idx,
      x: txPts[idx]?.x ?? padX,
      label: samples[idx]?.timeLabel || ''
    }));

    return {
      samples,
      maxBps,
      txPts,
      rxPts,
      txPath: buildLine(txPts),
      rxPath: buildLine(rxPts),
      txArea: buildArea(txPts),
      rxArea: buildArea(rxPts),
      xTicks
    };
  }, [branch.samples]);

  const activeIdx = useMemo(() => {
    if (chart.samples.length === 0) return null;
    if (hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < chart.samples.length) return hoveredIdx;
    if (lockedIdx !== null && lockedIdx >= 0 && lockedIdx < chart.samples.length) return lockedIdx;
    return chart.samples.length - 1;
  }, [chart.samples.length, hoveredIdx, lockedIdx]);

  const activeSample = activeIdx !== null ? chart.samples[activeIdx] : null;
  const activeTxPt = activeIdx !== null ? chart.txPts[activeIdx] : null;
  const activeRxPt = activeIdx !== null ? chart.rxPts[activeIdx] : null;

  const gradSuffix = useMemo(() => branch.cabang.replace(/[^a-zA-Z0-9]/g, '_'), [branch.cabang]);

  const resolveNearestIdx = (clientX: number, rect: DOMRect) => {
    if (chart.samples.length <= 1) return 0;
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Math.round(relX * (chart.samples.length - 1));
  };

  const modeHeadline = useMemo(() => {
    const hasPppoe = branch.routers.some((rt) => (rt.monitoringMode || 'pppoe') === 'pppoe');
    const hasStatic = branch.routers.some((rt) => rt.monitoringMode === 'ip_static');
    if (hasStatic && hasPppoe) return 'PPPoE & IP Static';
    if (hasStatic) return 'IP Static';
    return 'PPPoE';
  }, [branch.routers]);

  return (
    <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden flex flex-col">
      {/* Branch Card Header */}
      <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Grafik Traffic {modeHeadline} · Cabang {branch.cabang}
            </h3>
            <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-500 dark:text-slate-400">
              {branch.routers.length} Router · {branch.totalActiveUsers.toLocaleString('id-ID')} Sesi Aktif
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Arahkan kursor atau sentuh grafik untuk memeriksa detail traffic pada jam tertentu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold font-mono tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400">
            <ArrowDownLeft className="w-3.5 h-3.5" />
            <span>DL {formatBitsPerSec(branch.currentTxBps)}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>UL {formatBitsPerSec(branch.currentRxBps)}</span>
          </span>
        </div>
      </div>

      {/* Interactive Time-Stamped Traffic Chart */}
      <div className="p-4 sm:p-5 space-y-3">
        {chart.samples.length === 0 ? (
          <div className="h-[190px] rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 flex flex-col items-center justify-center text-center p-4 text-xs text-slate-500 dark:text-slate-400">
            <Activity className="w-7 h-7 text-slate-400 mb-2" />
            <p className="font-semibold text-slate-700 dark:text-slate-300">
              Menunggu sampel traffic cabang {branch.cabang}
            </p>
            <p className="mt-1">
              Data traffic dengan penanda waktu otomatis terisi saat router cabang merespons polling API.
            </p>
          </div>
        ) : (
          <div className="rounded-xl bg-slate-50/80 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-2.5">
            {/* Selected Timestamp Telemetry Readout */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <div className="flex flex-wrap items-center gap-3 text-slate-700 dark:text-slate-200">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                  <Clock className="w-3.5 h-3.5 text-[#5b16f5]" />
                  <span>{activeSample?.dateTimeLabel || activeSample?.timeLabel || '-'}</span>
                </span>
                <span className="text-blue-600 dark:text-blue-400 font-bold">
                  DL {formatBitsPerSec(activeSample?.totalTxBps || 0)}
                </span>
                <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                  UL {formatBitsPerSec(activeSample?.totalRxBps || 0)}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  {activeSample?.activeUsers || 0} User
                </span>
              </div>
              <div className="flex items-center gap-2 text-slate-400">
                <span>Puncak: {formatBitsPerSec(chart.maxBps)}</span>
                {lockedIdx !== null && (
                  <button
                    type="button"
                    onClick={() => setLockedIdx(null)}
                    className="text-[#5b16f5] dark:text-indigo-400 font-sans font-semibold hover:underline cursor-pointer"
                  >
                    Live Terkini
                  </button>
                )}
              </div>
            </div>

            <svg
              viewBox="0 0 680 202"
              className="w-full h-48 overflow-visible select-none cursor-crosshair"
              role="img"
              aria-label={`Grafik Traffic Realtime PPPoE Cabang ${branch.cabang}`}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setHoveredIdx(resolveNearestIdx(e.clientX, rect));
              }}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setLockedIdx(resolveNearestIdx(e.clientX, rect));
              }}
            >
              <defs>
                <linearGradient id={`mkTxGrad_${gradSuffix}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563eb" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#2563eb" stopOpacity="0.02" />
                </linearGradient>
                <linearGradient id={`mkRxGrad_${gradSuffix}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#16a34a" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#16a34a" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              <line x1="12" y1="50" x2="668" y2="50" stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeDasharray="4 4" />
              <line x1="12" y1="108" x2="668" y2="108" stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeDasharray="4 4" />
              <line x1="12" y1="166" x2="668" y2="166" stroke="currentColor" className="text-slate-300 dark:text-slate-700" />
              {chart.txArea && <path d={chart.txArea} fill={`url(#mkTxGrad_${gradSuffix})`} />}
              {chart.rxArea && <path d={chart.rxArea} fill={`url(#mkRxGrad_${gradSuffix})`} />}
              {chart.txPath && (
                <path
                  d={chart.txPath}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="2.4"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}
              {chart.rxPath && (
                <path
                  d={chart.rxPath}
                  fill="none"
                  stroke="#16a34a"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

              {/* Active Time Inspection Crosshair */}
              {activeTxPt && activeRxPt && (
                <g>
                  <line
                    x1={activeTxPt.x}
                    y1="14"
                    x2={activeTxPt.x}
                    y2="166"
                    stroke="#5b16f5"
                    strokeWidth="1.2"
                    strokeDasharray="3 3"
                  />
                  <circle cx={activeTxPt.x} cy={activeTxPt.y} r="4.5" fill="#2563eb" stroke="#ffffff" strokeWidth="1.5" />
                  <circle cx={activeRxPt.x} cy={activeRxPt.y} r="4" fill="#16a34a" stroke="#ffffff" strokeWidth="1.5" />
                </g>
              )}

              {/* X-Axis Time Labels */}
              {chart.xTicks.map((tk) => (
                <text
                  key={`${tk.idx}-${tk.label}`}
                  x={tk.x}
                  y="186"
                  textAnchor={tk.idx === 0 ? 'start' : tk.idx === chart.samples.length - 1 ? 'end' : 'middle'}
                  className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
                >
                  {tk.label}
                </text>
              ))}
            </svg>
          </div>
        )}

        {/* Data Usage Per Router MikroTik Cabang (Moved from top KPIs per user request) */}
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
          <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-[#f78223]" />
              <span>Data Usage per Router Cabang {branch.cabang}</span>
            </span>
            <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
              Total Cabang: {formatDataBytes(branch.totalTxBytes + branch.totalRxBytes)}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[520px]">
              <thead className="bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 px-3.5 font-semibold">Router MikroTik</th>
                  <th className="py-2 px-3 font-semibold">Status</th>
                  <th className="py-2 px-3 font-semibold text-right">User / IP Aktif</th>
                  <th className="py-2 px-3 font-semibold text-right">Download (TX)</th>
                  <th className="py-2 px-3 font-semibold text-right">Upload (RX)</th>
                  <th className="py-2 px-3.5 font-semibold text-right">Total Data Usage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {branch.routers.map((rt) => (
                  <tr key={rt.routerId} className="hover:bg-slate-50/70 dark:hover:bg-slate-950/40">
                    <td className="py-2.5 px-3.5">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 block">
                        {rt.namaRouter}
                      </span>
                      <span className="text-[10px] font-medium text-slate-400">
                        Mode: {rt.monitoringMode === 'ip_static' ? 'IP Static' : 'PPPoE'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`font-semibold text-[11px] block ${
                          rt.isEnabled === false || rt.lastStatus === 'Nonaktif'
                            ? 'text-slate-400'
                            : rt.lastStatus === 'Online'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {rt.isEnabled === false ? 'Maintenance / Off' : rt.lastStatus}
                      </span>
                      {rt.lastStatus === 'Online' && rt.monitorUptime && rt.monitorUptime !== '-' && (
                        <span className="text-[10px] font-mono tabular-nums text-slate-400 block">
                          Up: {rt.monitorUptime}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {rt.activeUsers.toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-600 dark:text-blue-400">
                      {formatDataBytes(rt.txBytes)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatDataBytes(rt.rxBytes)}
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      {formatDataBytes(rt.totalBytes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

export default function MikrotikSessionPanel({
  authToken,
  currentCabang,
  isSuperadmin,
  canManage,
  activeSubTab: controlledSubTab,
  onChangeSubTab,
  onSessionExpired,
  onNotify
}: MikrotikSessionPanelProps) {
  const [internalSubTab, setInternalSubTab] = useState<MikrotikSubTab>('monitoring');
  const activeSubTab = controlledSubTab ?? internalSubTab;
  const handleSelectSubTab = useCallback(
    (nextTab: MikrotikSubTab) => {
      setInternalSubTab(nextTab);
      onChangeSubTab?.(nextTab);
    },
    [onChangeSubTab]
  );

  const [routers, setRouters] = useState<MikrotikRouterPublic[]>([]);
  const [availableBranches, setAvailableBranches] = useState<string[]>([]);
  const [sessions, setSessions] = useState<MikrotikActiveSession[]>([]);
  const [events, setEvents] = useState<MikrotikSessionEventItem[]>([]);
  const [branchTraffic, setBranchTraffic] = useState<MikrotikBranchTrafficSeries[]>([]);
  const [totals, setTotals] = useState<MikrotikRealtimeTotals>(INITIAL_TOTALS);
  const [serverCanManage, setServerCanManage] = useState<boolean>(canManage);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string>('-');

  const [isLoadingInitial, setIsLoadingInitial] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [isLivePolling, setIsLivePolling] = useState(true);

  // Filters & sorting on Monitoring subtab
  const [selectedRouterId, setSelectedRouterId] = useState<number>(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<'traffic' | 'usage' | 'name' | 'uptime'>('traffic');
  const [eventTypeFilter, setEventTypeFilter] = useState<'All' | 'Connect' | 'Disconnect'>('All');

  // Sound notification state for PPPoE Connect/Disconnect
  const [isSoundEnabled, setIsSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('hyperboost_mikrotik_sound') !== 'false';
    } catch {
      return true;
    }
  });

  // Contacts & WhatsApp mapping subtab state
  const [contacts, setContacts] = useState<MikrotikPppoeContact[]>([]);
  const [isLoadingContacts, setIsLoadingContacts] = useState(false);
  const [contactSearch, setContactSearch] = useState('');
  const [contactRouterFilter, setContactRouterFilter] = useState<number>(0);
  const [contactStatusFilter, setContactStatusFilter] = useState<'all' | 'online' | 'offline' | 'no_wa'>('all');
  const [contactEdits, setContactEdits] = useState<
    Record<number, { customerName: string; whatsappNumber: string; notifyWaEnabled: boolean }>
  >({});
  const [savingContactId, setSavingContactId] = useState<number | null>(null);

  // CSV Import Modal state
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importCsvText, setImportCsvText] = useState('');
  const [importTargetRouterId, setImportTargetRouterId] = useState<number>(0);
  const [isImportingCsv, setIsImportingCsv] = useState(false);

  // Peraturan Monitoring (WA Notification Rules + Devices) state
  const [waSettings, setWaSettings] = useState<MikrotikWaNotificationSettings>(INITIAL_WA_SETTINGS);
  const [isWaSettingsDirty, setIsWaSettingsDirty] = useState(false);
  const [defaultConnectTemplate, setDefaultConnectTemplate] = useState('');
  const [defaultDisconnectTemplate, setDefaultDisconnectTemplate] = useState('');
  const [defaultRouterDisconnectTemplate, setDefaultRouterDisconnectTemplate] = useState('');
  const [togglingRouterId, setTogglingRouterId] = useState<number | null>(null);
  const [waLogs, setWaLogs] = useState<MikrotikWaDeliveryLogItem[]>([]);
  const [isLoadingRules, setIsLoadingRules] = useState(false);
  const [isSavingRules, setIsSavingRules] = useState(false);
  const [testWaReceiver, setTestWaReceiver] = useState('');
  const [testWaEventType, setTestWaEventType] = useState<'Connect' | 'Disconnect'>('Connect');
  const [isSendingTestWa, setIsSendingTestWa] = useState(false);

  // Router Add/Edit Modal
  const [isRouterModalOpen, setIsRouterModalOpen] = useState(false);
  const [editingRouter, setEditingRouter] = useState<MikrotikRouterPublic | null>(null);
  const [formNamaRouter, setFormNamaRouter] = useState('');
  const [formCabang, setFormCabang] = useState(currentCabang || 'Pusat');
  const [formMonitoringMode, setFormMonitoringMode] = useState<MikrotikMonitoringMode>('pppoe');
  const [formStaticIps, setFormStaticIps] = useState<MikrotikStaticIpTarget[]>([]);
  const [staticIpInput, setStaticIpInput] = useState('');
  const [staticLabelInput, setStaticLabelInput] = useState('');
  const [staticBulkText, setStaticBulkText] = useState('');
  const [showBulkStaticInput, setShowBulkStaticInput] = useState(false);
  const [formVisibleCabangs, setFormVisibleCabangs] = useState<string[]>(['Semua Cabang']);
  const [formHost, setFormHost] = useState('');
  const [formPort, setFormPort] = useState<number>(8728);
  const [formUseTls, setFormUseTls] = useState(false);
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formIsEnabled, setFormIsEnabled] = useState(true);
  const [isSavingRouter, setIsSavingRouter] = useState(false);
  const [isTestingConn, setIsTestingConn] = useState(false);
  const [testConnResult, setTestConnResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [deletingRouter, setDeletingRouter] = useState<MikrotikRouterPublic | null>(null);
  const [isDeletingRouter, setIsDeletingRouter] = useState(false);
  const [testingRouterId, setTestingRouterId] = useState<number | null>(null);

  const lastEventIdRef = useRef<number>(0);
  const hasBaselineRef = useRef<boolean>(false);
  const isFetchingRef = useRef<boolean>(false);
  const soundEnabledRef = useRef<boolean>(isSoundEnabled);
  soundEnabledRef.current = isSoundEnabled;

  // Keep parent callback refs stable so 1s clock ticks or toast updates in App.tsx
  // never re-trigger API fetches or wipe out form edits.
  const onSessionExpiredRef = useRef(onSessionExpired);
  onSessionExpiredRef.current = onSessionExpired;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const isWaSettingsDirtyRef = useRef(false);
  const hasLoadedRulesRef = useRef(false);

  const updateWaSettings = useCallback(
    (updater: (prev: MikrotikWaNotificationSettings) => MikrotikWaNotificationSettings) => {
      isWaSettingsDirtyRef.current = true;
      setIsWaSettingsDirty(true);
      setWaSettings(updater);
    },
    []
  );

  const effectiveCanManage = isSuperadmin || serverCanManage || canManage;

  useEffect(() => {
    try {
      localStorage.setItem('hyperboost_mikrotik_sound', String(isSoundEnabled));
    } catch {
      // ignore
    }
  }, [isSoundEnabled]);

  const fetchRealtime = useCallback(
    async (manual = false) => {
      if (!authToken || isFetchingRef.current) return;
      isFetchingRef.current = true;
      if (manual) setIsRefreshing(true);

      try {
        if (manual) {
          await fetch(buildApiUrl('api/mikrotik/poll-now'), {
            method: 'POST',
            headers: { Authorization: `Bearer ${authToken}` }
          }).catch(() => {});
        }

        const qs = new URLSearchParams();
        if (hasBaselineRef.current && lastEventIdRef.current > 0) {
          qs.set('sinceEventId', String(lastEventIdRef.current));
        }
        if (selectedRouterId > 0) {
          qs.set('routerId', String(selectedRouterId));
        }

        const url = buildApiUrl(`api/mikrotik/realtime${qs.toString() ? `?${qs.toString()}` : ''}`);
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${authToken}` }
        });

        if (res.status === 401) {
          onSessionExpiredRef.current();
          return;
        }

        const data = (await res.json()) as MikrotikRealtimeResponse & { message?: string };
        if (!res.ok || !data.success) {
          setFetchError(data.message || 'Gagal memuat data Mikrotik Session.');
          return;
        }

        setFetchError('');
        setServerCanManage(Boolean(data.canManage));
        setAvailableBranches(Array.isArray(data.availableBranches) ? data.availableBranches : []);
        setRouters(Array.isArray(data.routers) ? data.routers : []);
        setSessions(Array.isArray(data.sessions) ? data.sessions : []);
        setEvents(Array.isArray(data.events) ? data.events : []);
        setBranchTraffic(Array.isArray(data.branchTraffic) ? data.branchTraffic : []);
        setTotals(data.totals || INITIAL_TOTALS);

        const dt = new Date(data.serverTimeMs || Date.now());
        setLastUpdatedAt(
          dt.toLocaleTimeString('id-ID', {
            timeZone: 'Asia/Jakarta',
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
          }) + ' WIB'
        );

        const maxId = Number(data.maxEventId) || 0;
        if (!hasBaselineRef.current) {
          hasBaselineRef.current = true;
          lastEventIdRef.current = maxId;
        } else {
          const newEvs = Array.isArray(data.newEvents)
            ? data.newEvents.filter((ev) => ev.id > lastEventIdRef.current)
            : [];
          if (maxId > lastEventIdRef.current) {
            lastEventIdRef.current = maxId;
          }
          if (newEvs.length > 0) {
            if (soundEnabledRef.current) {
              void playSoftBell(0.7);
            }
            newEvs.slice(0, 4).forEach((ev) => {
              onNotifyRef.current(
                ev.eventType === 'Connect' ? 'PPPoE Connect Baru' : 'PPPoE Disconnect',
                `${ev.pppoeUser} (${ev.routerName}) · IP ${ev.ipAddress}`,
                ev.eventType === 'Connect' ? 'success' : 'warning'
              );
            });
          }
        }
      } catch (err: any) {
        setFetchError(err?.message || 'Koneksi ke server Mikrotik Session terganggu.');
      } finally {
        isFetchingRef.current = false;
        setIsLoadingInitial(false);
        setIsRefreshing(false);
      }
    },
    [authToken, selectedRouterId]
  );

  const fetchContacts = useCallback(async () => {
    if (!authToken) return;
    setIsLoadingContacts(true);
    try {
      const qs = contactRouterFilter > 0 ? `?routerId=${contactRouterFilter}` : '';
      const res = await fetch(buildApiUrl(`api/mikrotik/contacts${qs}`), {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      if (res.status === 401) {
        onSessionExpiredRef.current();
        return;
      }
      const data = await res.json();
      if (res.ok && data.success) {
        const list: MikrotikPppoeContact[] = Array.isArray(data.contacts) ? data.contacts : [];
        setContacts(list);
      } else {
        onNotifyRef.current('Gagal Memuat Kontak', data.message || 'Tidak dapat memuat kontak PPPoE.', 'warning');
      }
    } catch (err: any) {
      onNotifyRef.current('Kendala Jaringan', err?.message || 'Gagal memuat daftar kontak PPPoE.', 'warning');
    } finally {
      setIsLoadingContacts(false);
    }
  }, [authToken, contactRouterFilter]);

  const fetchNotificationRules = useCallback(
    async (forceOverwrite = false) => {
      if (!authToken) return;
      setIsLoadingRules(true);
      try {
        const res = await fetch(buildApiUrl('api/mikrotik/notification-settings'), {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        if (res.status === 401) {
          onSessionExpiredRef.current();
          return;
        }
        const data = await res.json();
        if (res.ok && data.success) {
          if (forceOverwrite || (!isWaSettingsDirtyRef.current && !hasLoadedRulesRef.current)) {
            const incoming = data.settings || {};
            setWaSettings({
              ...INITIAL_WA_SETTINGS,
              ...incoming,
              nocBranchNumbers:
                incoming.nocBranchNumbers && typeof incoming.nocBranchNumbers === 'object'
                  ? incoming.nocBranchNumbers
                  : {}
            });
            isWaSettingsDirtyRef.current = false;
            setIsWaSettingsDirty(false);
            hasLoadedRulesRef.current = true;
          }
          setWaLogs(Array.isArray(data.waLogs) ? data.waLogs : []);
          setDefaultConnectTemplate(String(data.defaultConnectTemplate || ''));
          setDefaultDisconnectTemplate(String(data.defaultDisconnectTemplate || ''));
          setDefaultRouterDisconnectTemplate(String(data.defaultRouterDisconnectTemplate || ''));
        }
      } catch {
        // ignore non-fatal fetch error
      } finally {
        setIsLoadingRules(false);
      }
    },
    [authToken]
  );

  useEffect(() => {
    void fetchRealtime(false);
  }, [fetchRealtime]);

  useEffect(() => {
    if (activeSubTab === 'contacts') {
      void fetchContacts();
    } else if (activeSubTab === 'rules') {
      void fetchNotificationRules(false);
    }
  }, [activeSubTab, fetchContacts, fetchNotificationRules]);

  useEffect(() => {
    if (!isLivePolling) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchRealtime(false);
      }
    }, POLL_INTERVAL_MS);

    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void fetchRealtime(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [isLivePolling, fetchRealtime]);

  const filteredSessions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = sessions.filter((s) => {
      if (selectedRouterId > 0 && s.routerId !== selectedRouterId) return false;
      if (!q) return true;
      return (
        s.pppoeUser.toLowerCase().includes(q) ||
        (s.customerLabel || '').toLowerCase().includes(q) ||
        s.address.toLowerCase().includes(q) ||
        s.callerId.toLowerCase().includes(q) ||
        s.routerName.toLowerCase().includes(q) ||
        s.cabang.toLowerCase().includes(q)
      );
    });

    return list.sort((a, b) => {
      if (sortBy === 'traffic') return b.totalBps - a.totalBps || b.totalBytes - a.totalBytes;
      if (sortBy === 'usage') return b.totalBytes - a.totalBytes || b.totalBps - a.totalBps;
      if (sortBy === 'uptime') return b.uptimeSeconds - a.uptimeSeconds;
      return (a.customerLabel || a.pppoeUser).localeCompare(b.customerLabel || b.pppoeUser);
    });
  }, [sessions, selectedRouterId, searchTerm, sortBy]);

  const filteredEvents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return events.filter((ev) => {
      if (selectedRouterId > 0 && ev.routerId !== selectedRouterId) return false;
      if (eventTypeFilter !== 'All' && ev.eventType !== eventTypeFilter) return false;
      if (!q) return true;
      return (
        ev.pppoeUser.toLowerCase().includes(q) ||
        ev.ipAddress.toLowerCase().includes(q) ||
        ev.callerId.toLowerCase().includes(q) ||
        ev.routerName.toLowerCase().includes(q)
      );
    });
  }, [events, selectedRouterId, eventTypeFilter, searchTerm]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    return contacts.filter((c) => {
      if (contactRouterFilter > 0 && c.routerId !== contactRouterFilter) return false;
      if (contactStatusFilter === 'online' && !c.isOnline) return false;
      if (contactStatusFilter === 'offline' && c.isOnline) return false;
      if (contactStatusFilter === 'no_wa' && c.whatsappNumber.trim() !== '') return false;
      if (!q) return true;
      return (
        c.pppoeUser.toLowerCase().includes(q) ||
        c.customerName.toLowerCase().includes(q) ||
        c.whatsappNumber.toLowerCase().includes(q) ||
        c.routerName.toLowerCase().includes(q) ||
        c.cabang.toLowerCase().includes(q) ||
        c.lastIp.toLowerCase().includes(q)
      );
    });
  }, [contacts, contactRouterFilter, contactStatusFilter, contactSearch]);

  const parsedImportPreview = useMemo(() => parseContactsCsvText(importCsvText), [importCsvText]);

  const branchOptionsForRouterModal = useMemo(() => {
    const set = new Set<string>(availableBranches);
    if (currentCabang && currentCabang.toLowerCase() !== 'semua cabang') {
      set.add(currentCabang);
    }
    if (formCabang && formCabang.toLowerCase() !== 'semua cabang') {
      set.add(formCabang);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [availableBranches, currentCabang, formCabang]);

  const hasStaticRouters = useMemo(
    () => routers.some((r) => r.monitoringMode === 'ip_static'),
    [routers]
  );
  const hasPppoeRouters = useMemo(
    () => routers.some((r) => (r.monitoringMode || 'pppoe') === 'pppoe'),
    [routers]
  );
  const monitoringScopeLabel = useMemo(() => {
    if (hasStaticRouters && hasPppoeRouters) return 'PPPoE & IP Static';
    if (hasStaticRouters && !hasPppoeRouters) return 'IP Static';
    return 'PPPoE';
  }, [hasStaticRouters, hasPppoeRouters]);

  const openAddRouterModal = () => {
    setEditingRouter(null);
    setFormNamaRouter('');
    const initBranch = availableBranches[0] || (currentCabang && currentCabang !== 'Semua Cabang' ? currentCabang : 'Pusat');
    setFormCabang(initBranch);
    setFormMonitoringMode('pppoe');
    setFormStaticIps([]);
    setStaticIpInput('');
    setStaticLabelInput('');
    setStaticBulkText('');
    setShowBulkStaticInput(false);
    setFormVisibleCabangs(isSuperadmin ? ['Semua Cabang'] : [initBranch]);
    setFormHost('');
    setFormPort(8728);
    setFormUseTls(false);
    setFormUsername('');
    setFormPassword('');
    setFormIsEnabled(true);
    setTestConnResult(null);
    setIsRouterModalOpen(true);
  };

  const openEditRouterModal = (router: MikrotikRouterPublic) => {
    setEditingRouter(router);
    setFormNamaRouter(router.namaRouter);
    setFormCabang(router.cabang);
    setFormMonitoringMode(router.monitoringMode === 'ip_static' ? 'ip_static' : 'pppoe');
    setFormStaticIps(Array.isArray(router.staticIps) ? router.staticIps : []);
    setStaticIpInput('');
    setStaticLabelInput('');
    setStaticBulkText('');
    setShowBulkStaticInput(false);
    setFormVisibleCabangs(
      Array.isArray(router.visibleCabangs) && router.visibleCabangs.length > 0
        ? router.visibleCabangs
        : [router.cabang]
    );
    setFormHost(router.host);
    setFormPort(router.port);
    setFormUseTls(router.useTls);
    setFormUsername(router.username);
    setFormPassword('');
    setFormIsEnabled(router.isEnabled);
    setTestConnResult(null);
    setIsRouterModalOpen(true);
  };

  const handleAddSingleStaticIp = () => {
    const validIp = normalizeStaticIpv4Client(staticIpInput);
    if (!validIp) {
      onNotify('Format IP Tidak Valid', 'Masukkan IPv4 static yang valid (contoh: 192.168.10.25).', 'warning');
      return;
    }
    const label = staticLabelInput.trim().slice(0, 120);
    setFormStaticIps((prev) => {
      const idx = prev.findIndex((item) => item.ip === validIp);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ip: validIp, label: label || next[idx].label };
        return next;
      }
      if (prev.length >= 200) {
        onNotify('Batas Tercapai', 'Maksimal 200 IP Static per router cabang.', 'warning');
        return prev;
      }
      return [...prev, { ip: validIp, label }];
    });
    setStaticIpInput('');
    setStaticLabelInput('');
  };

  const handleImportBulkStaticIps = () => {
    const parsed = parseBulkStaticIpsClient(staticBulkText);
    if (parsed.length === 0) {
      onNotify(
        'Belum Ada IP Terbaca',
        'Tempel daftar IP Address Static valid (mis. 192.168.10.25 - Nama Pelanggan per baris).',
        'warning'
      );
      return;
    }
    let addedCount = 0;
    setFormStaticIps((prev) => {
      const map = new Map<string, MikrotikStaticIpTarget>(prev.map((item) => [item.ip, item]));
      for (const item of parsed) {
        if (map.size >= 200 && !map.has(item.ip)) break;
        const existing = map.get(item.ip);
        if (!existing) addedCount++;
        map.set(item.ip, {
          ip: item.ip,
          label: item.label || existing?.label || ''
        });
      }
      return Array.from(map.values());
    });
    setStaticBulkText('');
    setShowBulkStaticInput(false);
    onNotify('Daftar IP Ditambahkan', `${parsed.length} entri IP Static diproses (${addedCount} IP baru).`, 'success');
  };

  const handleRemoveStaticIp = (ipToRemove: string) => {
    setFormStaticIps((prev) => prev.filter((item) => item.ip !== ipToRemove));
  };

  const toggleVisibleCabang = (branchName: string) => {
    if (branchName === 'Semua Cabang') {
      setFormVisibleCabangs((prev) =>
        prev.includes('Semua Cabang') ? [formCabang || 'Pusat'] : ['Semua Cabang']
      );
      return;
    }
    setFormVisibleCabangs((prev) => {
      const withoutAll = prev.filter((item) => item !== 'Semua Cabang');
      if (withoutAll.includes(branchName)) {
        const next = withoutAll.filter((item) => item !== branchName);
        return next.length > 0 ? next : [formCabang || 'Pusat'];
      }
      return [...withoutAll, branchName];
    });
  };

  const handleTestRouterForm = async () => {
    setIsTestingConn(true);
    setTestConnResult(null);
    try {
      const res = await fetch(buildApiUrl('api/mikrotik/test'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          routerId: editingRouter?.id || 0,
          host: formHost.trim(),
          port: formPort,
          useTls: formUseTls,
          username: formUsername.trim(),
          password: formPassword,
          monitoringMode: formMonitoringMode,
          staticIps: formStaticIps
        })
      });
      const data = await res.json();
      setTestConnResult({
        ok: Boolean(res.ok && data.success),
        message: data.message || (res.ok ? 'Koneksi API MikroTik berhasil.' : 'Gagal menghubungi MikroTik.')
      });
    } catch (err: any) {
      setTestConnResult({
        ok: false,
        message: err?.message || 'Gagal menghubungi server Debian untuk uji API MikroTik.'
      });
    } finally {
      setIsTestingConn(false);
    }
  };

  const handleTestSavedRouter = async (router: MikrotikRouterPublic) => {
    setTestingRouterId(router.id);
    try {
      const res = await fetch(buildApiUrl('api/mikrotik/test'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          routerId: router.id,
          host: router.host,
          port: router.port,
          useTls: router.useTls,
          username: router.username,
          password: '',
          monitoringMode: router.monitoringMode,
          staticIps: router.staticIps
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        onNotify('MikroTik Terhubung', data.message || `Router ${router.namaRouter} aktif.`, 'success');
      } else {
        onNotify('Koneksi MikroTik Gagal', data.message || `Router ${router.namaRouter} tidak merespons.`, 'warning');
      }
      await fetchRealtime(false);
    } catch (err: any) {
      onNotify('Koneksi MikroTik Gagal', err?.message || 'Gagal menguji koneksi router.', 'warning');
    } finally {
      setTestingRouterId(null);
    }
  };

  const handleSaveRouter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formNamaRouter.trim() || !formHost.trim() || !formUsername.trim()) {
      onNotify('Data Belum Lengkap', 'Nama router, IP lokal/host, dan username API wajib diisi.', 'warning');
      return;
    }
    if (!editingRouter && !formPassword) {
      onNotify('Password Kosong', 'Password API MikroTik wajib diisi untuk router baru.', 'warning');
      return;
    }
    if (formMonitoringMode === 'ip_static' && formStaticIps.length === 0) {
      onNotify(
        'Daftar IP Static Kosong',
        'Masukkan minimal 1 IP Address Static pelanggan sebelum menyimpan router mode IP Static.',
        'warning'
      );
      return;
    }

    setIsSavingRouter(true);
    try {
      const endpoint = editingRouter ? `api/mikrotik/routers/${editingRouter.id}` : 'api/mikrotik/routers';
      const method = editingRouter ? 'PUT' : 'POST';
      const cleanCabang = formCabang.trim() || 'Pusat';
      const cleanVisible =
        formVisibleCabangs.length > 0 ? formVisibleCabangs : [cleanCabang];

      const res = await fetch(buildApiUrl(endpoint), {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          namaRouter: formNamaRouter.trim(),
          cabang: cleanCabang,
          monitoringMode: formMonitoringMode,
          staticIps: formStaticIps,
          visibleCabangs: cleanVisible,
          host: formHost.trim(),
          port: Number(formPort) || 8728,
          useTls: formUseTls,
          username: formUsername.trim(),
          password: formPassword,
          isEnabled: formIsEnabled
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Gagal Menyimpan Router', data.message || 'Tidak dapat menyimpan konfigurasi router.', 'warning');
        return;
      }

      onNotify(
        editingRouter ? 'Router Diperbarui' : 'Router MikroTik Ditambahkan',
        `Koneksi lokal "${formNamaRouter.trim()}" (${formMonitoringMode === 'ip_static' ? `IP Static · ${formStaticIps.length} IP` : 'PPPoE'}) berhasil disimpan.`,
        'success'
      );
      setIsRouterModalOpen(false);
      await fetchRealtime(true);
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghubungi server Debian.', 'warning');
    } finally {
      setIsSavingRouter(false);
    }
  };

  const handleConfirmDeleteRouter = async () => {
    if (!deletingRouter) return;
    setIsDeletingRouter(true);
    try {
      const res = await fetch(buildApiUrl(`api/mikrotik/routers/${deletingRouter.id}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Hapus Router Gagal', data.message || 'Tidak dapat menghapus router.', 'warning');
        return;
      }
      onNotify('Router Dihapus', `Router "${deletingRouter.namaRouter}" telah dihapus.`, 'success');
      if (selectedRouterId === deletingRouter.id) {
        setSelectedRouterId(0);
      }
      setDeletingRouter(null);
      await fetchRealtime(false);
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghapus router.', 'warning');
    } finally {
      setIsDeletingRouter(false);
    }
  };

  const handleToggleRouterMaintenance = async (router: MikrotikRouterPublic) => {
    const nextEnabled = !router.isEnabled;
    setTogglingRouterId(router.id);
    try {
      const res = await fetch(buildApiUrl(`api/mikrotik/routers/${router.id}/toggle`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({ isEnabled: nextEnabled })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Gagal Ubah Status', data.message || 'Tidak dapat mengubah status maintenance router.', 'warning');
        return;
      }
      onNotify(
        nextEnabled ? 'Router Diaktifkan' : 'Router Maintenance (Off)',
        nextEnabled
          ? `Monitoring "${router.namaRouter}" diaktifkan kembali.`
          : `"${router.namaRouter}" dimatikan sementara untuk maintenance tanpa menghapus data.`,
        nextEnabled ? 'success' : 'info'
      );
      await fetchRealtime(false);
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghubungi server.', 'warning');
    } finally {
      setTogglingRouterId(null);
    }
  };

  const handleContactFieldChange = (
    contact: MikrotikPppoeContact,
    patch: Partial<{ customerName: string; whatsappNumber: string; notifyWaEnabled: boolean }>
  ) => {
    setContactEdits((prev) => {
      const current = prev[contact.id] || {
        customerName: contact.customerName,
        whatsappNumber: contact.whatsappNumber,
        notifyWaEnabled: contact.notifyWaEnabled
      };
      return {
        ...prev,
        [contact.id]: { ...current, ...patch }
      };
    });
  };

  const handleSaveContact = async (contact: MikrotikPppoeContact) => {
    const draft = contactEdits[contact.id] || {
      customerName: contact.customerName,
      whatsappNumber: contact.whatsappNumber,
      notifyWaEnabled: contact.notifyWaEnabled
    };
    setSavingContactId(contact.id);
    try {
      const res = await fetch(buildApiUrl(`api/mikrotik/contacts/${contact.id}`), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify(draft)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Gagal Menyimpan Kontak', data.message || 'Periksa kembali format nomor WhatsApp.', 'warning');
        return;
      }
      if (data.contact) {
        setContacts((prev) => prev.map((c) => (c.id === contact.id ? data.contact : c)));
      }
      setContactEdits((prev) => {
        const next = { ...prev };
        delete next[contact.id];
        return next;
      });
      onNotify('Kontak Disimpan', `Data WA user PPPoE "${contact.pppoeUser}" tersimpan di MySQL.`, 'success');
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menyimpan kontak WhatsApp.', 'warning');
    } finally {
      setSavingContactId(null);
    }
  };

  const handleExportContactsCsv = () => {
    const header = [
      'router_id',
      'router_name',
      'cabang',
      'pppoe_user',
      'customer_name',
      'whatsapp_number',
      'notify_wa',
      'status',
      'last_ip',
      'last_uptime',
      'total_usage'
    ];
    const rows = filteredContacts.map((c) =>
      [
        c.routerId,
        c.routerName,
        c.cabang,
        c.pppoeUser,
        c.customerName,
        c.whatsappNumber,
        c.notifyWaEnabled ? '1' : '0',
        c.isOnline ? 'Online' : 'Offline',
        c.lastIp,
        c.lastUptime,
        formatDataBytes(c.lastRxBytes + c.lastTxBytes)
      ]
        .map(escapeCsvCell)
        .join(',')
    );

    const csvContent = '\uFEFF' + [header.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pppoe-users-hyperboost-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Export Berhasil', `${filteredContacts.length} user PPPoE berhasil diekspor ke CSV.`, 'success');
  };

  const handleDownloadImportTemplateCsv = () => {
    const header = ['router_id', 'router_name', 'cabang', 'pppoe_user', 'customer_name', 'whatsapp_number', 'notify_wa'];
    const sampleRows =
      contacts.length > 0
        ? contacts.map((c) =>
            [
              c.routerId,
              c.routerName,
              c.cabang,
              c.pppoeUser,
              c.customerName,
              c.whatsappNumber || '',
              c.notifyWaEnabled ? '1' : '0'
            ]
              .map(escapeCsvCell)
              .join(',')
          )
        : [
            [routers[0]?.id || 1, routers[0]?.namaRouter || 'MikroTik Core', routers[0]?.cabang || 'Garut', 'pelanggan_01@hb', 'Budi Santoso', '6281234567890', '1']
              .map(escapeCsvCell)
              .join(',')
          ];
    const csvContent = '\uFEFF' + [header.join(','), ...sampleRows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template-import-wa-pppoe.csv';
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Template Diunduh', 'Isi kolom whatsapp_number (format 628xxx) lalu unggah pada menu Import WA.', 'info');
  };

  const handleImportCsvSubmit = async () => {
    if (parsedImportPreview.length === 0) {
      onNotify('Data CSV Kosong', 'Tempel atau pilih file CSV yang memiliki kolom pppoe_user dan nomor WA.', 'warning');
      return;
    }
    setIsImportingCsv(true);
    try {
      const res = await fetch(buildApiUrl('api/mikrotik/contacts/import'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          routerId: importTargetRouterId,
          rows: parsedImportPreview
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Import Gagal', data.message || 'Gagal mengimpor file CSV nomor WhatsApp.', 'warning');
        return;
      }
      onNotify(
        'Import WhatsApp Selesai',
        `${data.updatedCount || 0} kontak diperbarui, ${data.skippedCount || 0} dilewati.`,
        'success'
      );
      setIsImportModalOpen(false);
      setImportCsvText('');
      await fetchContacts();
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal mengirim data import CSV.', 'warning');
    } finally {
      setIsImportingCsv(false);
    }
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingRules(true);
    try {
      const res = await fetch(buildApiUrl('api/mikrotik/notification-settings'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify(waSettings)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Simpan Peraturan Gagal', data.message || 'Periksa format nomor WhatsApp Admin NOC.', 'warning');
        return;
      }
      if (data.settings) setWaSettings(data.settings);
      isWaSettingsDirtyRef.current = false;
      setIsWaSettingsDirty(false);
      hasLoadedRulesRef.current = true;
      onNotify('Peraturan Tersimpan', 'Pengaturan notifikasi WhatsApp Connect/Disconnect diperbarui.', 'success');
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menyimpan peraturan monitoring.', 'warning');
    } finally {
      setIsSavingRules(false);
    }
  };

  const handleSendTestWa = async () => {
    if (!testWaReceiver.trim()) {
      onNotify('Nomor Tujuan Kosong', 'Masukkan nomor WhatsApp uji coba (mis. 6281234567890).', 'warning');
      return;
    }
    setIsSendingTestWa(true);
    try {
      const template =
        testWaEventType === 'Connect'
          ? waSettings.connectTemplate || defaultConnectTemplate
          : waSettings.disconnectTemplate || defaultDisconnectTemplate;
      const res = await fetch(buildApiUrl('api/mikrotik/notification-settings/test'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          receiver: testWaReceiver.trim(),
          eventType: testWaEventType,
          kirimiChannel: waSettings.kirimiChannel,
          kirimiDeviceId: waSettings.kirimiDeviceId,
          template
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        onNotify('Tes WA Terkirim', data.message || 'Pesan uji coba berhasil dikirim.', 'success');
        await fetchNotificationRules(false);
      } else {
        onNotify('Tes WA Gagal', data.message || 'Kirimi API menolak pengiriman uji coba.', 'warning');
      }
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghubungi Kirimi API.', 'warning');
    } finally {
      setIsSendingTestWa(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Top Control Toolbar (Sub-menu switched from left sidebar) */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs p-4 sm:p-5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-[#5b16f5] dark:text-indigo-300 text-xs font-bold">
              {activeSubTab === 'monitoring' && <Activity className="w-3.5 h-3.5 shrink-0" />}
              {activeSubTab === 'contacts' && <MessageSquare className="w-3.5 h-3.5 shrink-0" />}
              {activeSubTab === 'rules' && <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />}
              <span>
                {activeSubTab === 'monitoring'
                  ? `Monitoring ${monitoringScopeLabel}`
                  : activeSubTab === 'contacts'
                  ? 'Kontak & Import WA'
                  : 'Peraturan Monitoring'}
              </span>
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
            <div className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
              <Radio className={`w-4 h-4 ${isLivePolling ? 'text-emerald-600 animate-pulse' : 'text-amber-600'}`} />
              <span>{isLivePolling ? `Live Mikrotik ${monitoringScopeLabel} API (Port 8728/8729)` : 'Polling Dijeda'}</span>
            </div>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Update: <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{lastUpdatedAt}</strong>
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {totals.onlineRouters}/{totals.totalRouters} Router Online
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsLivePolling((prev) => !prev)}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {isLivePolling ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isLivePolling ? 'Jeda' : 'Lanjutkan'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void fetchRealtime(true);
                if (activeSubTab === 'contacts') void fetchContacts();
                if (activeSubTab === 'rules') void fetchNotificationRules(false);
              }}
              disabled={isRefreshing}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Sync Router</span>
            </button>
          </div>
        </div>

        {fetchError && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* SUBTAB 1: MONITORING PPPOE                                            */}
      {/* ===================================================================== */}
      {activeSubTab === 'monitoring' && (
        <>
          {/* Revised KPI Strip: User PPPoE Aktif (All Routers) + Dynamic Traffic Realtime per Router */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#6d28f6] via-[#5b16f5] to-[#4311cc] text-white shadow-md flex flex-col justify-between min-h-[128px]">
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-white/90">
                  {hasStaticRouters ? `User ${monitoringScopeLabel} Aktif` : 'User PPPoE Aktif'}
                </span>
                <Users className="w-5 h-5 text-white/50 shrink-0" />
              </div>
              <div className="mt-3">
                <p className="text-[11px] text-white/75">
                  Semua Router Terhubung ({totals.onlineRouters}/{totals.totalRouters} Online)
                </p>
                <p className="text-2xl font-extrabold font-mono tabular-nums mt-0.5">
                  {totals.totalActivePppoe.toLocaleString('id-ID')} Sesi
                </p>
              </div>
            </div>

            {routers.length === 0 ? (
              <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#2793fa] via-[#1279ef] to-[#085cd1] text-white shadow-md flex flex-col justify-between min-h-[128px]">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-white/90">Traffic Realtime Router</span>
                  <Activity className="w-5 h-5 text-white/50 shrink-0" />
                </div>
                <div className="mt-3 space-y-1">
                  <p className="text-xs text-white/85">Belum ada router terhubung.</p>
                  <button
                    type="button"
                    onClick={() => handleSelectSubTab('rules')}
                    className="text-[11px] font-bold underline cursor-pointer"
                  >
                    Buka Peraturan Monitoring →
                  </button>
                </div>
              </div>
            ) : (
              routers.map((rt, idx) => {
                const isDisabled = !rt.isEnabled;
                const isOnline = rt.isEnabled && rt.lastStatus === 'Online';
                const isStaticMode = rt.monitoringMode === 'ip_static';
                const cardGradient = isDisabled
                  ? 'from-slate-600 via-slate-700 to-slate-800'
                  : idx % 3 === 0
                  ? 'from-[#2793fa] via-[#1279ef] to-[#085cd1]'
                  : idx % 3 === 1
                  ? 'from-[#10b981] via-[#059669] to-[#047857]'
                  : 'from-[#fb9b43] via-[#f78223] to-[#ea6408]';
                return (
                  <div
                    key={rt.id}
                    onClick={() => setSelectedRouterId((prev) => (prev === rt.id ? 0 : rt.id))}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedRouterId((prev) => (prev === rt.id ? 0 : rt.id));
                      }
                    }}
                    className={`text-left relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br ${cardGradient} text-white shadow-md flex flex-col justify-between min-h-[144px] cursor-pointer transition-transform hover:-translate-y-0.5 ${
                      selectedRouterId === rt.id ? 'ring-2 ring-slate-900 dark:ring-white ring-offset-2' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-white block truncate">
                          Traffic · {rt.namaRouter}
                        </span>
                        <span className="text-[10px] text-white/85 block truncate">
                          Cabang {rt.cabang} · {isStaticMode ? 'IP Static' : 'PPPoE'} ·{' '}
                          {isDisabled
                            ? 'Maintenance / Off'
                            : isOnline
                            ? isStaticMode
                              ? `${rt.activeCount}/${rt.staticIps?.length || rt.activeCount} Online`
                              : `${rt.activeCount} Aktif`
                            : rt.lastStatus}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {effectiveCanManage && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleRouterMaintenance(rt);
                            }}
                            disabled={togglingRouterId === rt.id}
                            title={rt.isEnabled ? 'Matikan Sementara (Maintenance Off)' : 'Aktifkan Kembali Router'}
                            className={`px-2 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 border cursor-pointer transition-colors whitespace-nowrap disabled:opacity-60 ${
                              rt.isEnabled
                                ? 'bg-white/15 hover:bg-rose-500/80 border-white/25 text-white'
                                : 'bg-emerald-500 hover:bg-emerald-600 border-emerald-400 text-white'
                            }`}
                          >
                            {togglingRouterId === rt.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Power className="w-3 h-3" />
                            )}
                            <span>{rt.isEnabled ? 'Off' : 'On'}</span>
                          </button>
                        )}
                        <Activity className="w-5 h-5 text-white/50 shrink-0" />
                      </div>
                    </div>
                    <div className="mt-3 space-y-0.5">
                      <p className="text-lg sm:text-xl font-extrabold font-mono tabular-nums">
                        {isDisabled ? 'Maintenance' : `↓ ${formatBitsPerSec(rt.txBps)}`}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-white/90">
                        {isDisabled
                          ? 'Koneksi API dinonaktifkan sementara'
                          : `↑ Upload: ${formatBitsPerSec(rt.rxBps)}`}
                      </p>
                      <p className="text-[10px] font-mono tabular-nums text-white/80 flex items-center gap-1 pt-1 border-t border-white/15 mt-1.5">
                        <Clock className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          {isDisabled
                            ? 'Server Monitor: Standby Off'
                            : isOnline
                            ? `Uptime Monitor: ${rt.monitorUptime && rt.monitorUptime !== '-' ? rt.monitorUptime : 'Baru terhubung'}`
                            : 'Server Monitor: Terputus'}
                        </span>
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Per-Branch Separated Realtime Traffic Charts + Per-Router Data Usage */}
          {branchTraffic.length === 0 ? (
            <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs p-8 text-center space-y-3">
              <Router className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Belum Ada Grafik Traffic Cabang
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Hubungkan router MikroTik lokal di sub-menu <strong>Peraturan Monitoring</strong> untuk melihat grafik traffic per cabang dan data usage per router.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSelectSubTab('rules')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white text-xs font-semibold cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Buka Peraturan Monitoring</span>
              </button>
            </section>
          ) : (
            <div className={`grid grid-cols-1 ${branchTraffic.length > 1 ? 'xl:grid-cols-2' : ''} gap-5`}>
              {branchTraffic.map((branch) => (
                <React.Fragment key={branch.cabang}>
                  <BranchTrafficCard branch={branch} />
                </React.Fragment>
              ))}
            </div>
          )}

          {/* Main Data Grid: Active PPPoE Users + Connect/Disconnect Notification Log */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Left: PPPoE Active Sessions Table */}
            <section className="xl:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden flex flex-col">
              <div className="p-5 border-b border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      User Active {monitoringScopeLabel} · Traffic &amp; Data Usage
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Menampilkan {filteredSessions.length} sesi aktif secara realtime
                    </p>
                  </div>
                  {!isSuperadmin && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#5b16f5]" />
                      <span>Akses diatur oleh Superadmin</span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Cari user PPPoE, nama/IP Static, MAC..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 pl-8 pr-3 py-1.5 rounded-xl text-slate-800 dark:text-slate-200"
                    />
                  </div>

                  <select
                    value={selectedRouterId}
                    onChange={(e) => setSelectedRouterId(Number(e.target.value) || 0)}
                    className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <option value={0}>Semua Router ({routers.length})</option>
                    {routers.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.namaRouter} ({r.cabang} · {r.monitoringMode === 'ip_static' ? 'IP Static' : 'PPPoE'})
                      </option>
                    ))}
                  </select>

                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'traffic' | 'usage' | 'name' | 'uptime')}
                    className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <option value="traffic">Urutkan: Traffic Realtime Tertinggi</option>
                    <option value="usage">Urutkan: Data Usage Terbesar</option>
                    <option value="uptime">Urutkan: Uptime Terlama</option>
                    <option value="name">Urutkan: Username / Label A–Z</option>
                  </select>
                </div>
              </div>

              <div className="hidden md:block overflow-x-auto flex-1 max-h-[560px] overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse min-w-[700px]">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 z-10 border-b border-slate-200/80 dark:border-slate-800">
                    <tr className="text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4 font-semibold">User PPPoE / IP Static</th>
                      <th className="py-3 px-3 font-semibold">IP Address &amp; Caller-ID</th>
                      <th className="py-3 px-3 font-semibold">Uptime</th>
                      <th className="py-3 px-3 font-semibold text-right">Traffic Realtime</th>
                      <th className="py-3 px-4 font-semibold text-right">Data Usage Sesi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredSessions.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-slate-500 dark:text-slate-400">
                          {routers.length === 0
                            ? 'Tambahkan router MikroTik di sub-menu Peraturan Monitoring untuk menampilkan sesi aktif.'
                            : 'Tidak ada user aktif yang sesuai filter saat ini.'}
                        </td>
                      </tr>
                    ) : (
                      filteredSessions.map((sess) => {
                        const isStatic = sess.monitoringMode === 'ip_static';
                        const displayName =
                          isStatic && sess.customerLabel && sess.customerLabel !== sess.pppoeUser
                            ? sess.customerLabel
                            : sess.pppoeUser;
                        return (
                          <tr key={sess.key} className="hover:bg-slate-50/80 dark:hover:bg-slate-950/40 transition-colors">
                            <td className="py-3 px-4">
                              <div className="font-bold text-slate-900 dark:text-slate-100">{displayName}</div>
                              <div className="text-[11px] text-slate-400">
                                {sess.routerName} · Cabang {sess.cabang} · {isStatic ? 'IP Static' : 'PPPoE'}
                              </div>
                            </td>
                            <td className="py-3 px-3 font-mono tabular-nums text-[11px]">
                              <div className="font-semibold text-slate-800 dark:text-slate-200">{sess.address}</div>
                              <div className="text-slate-400">{sess.callerId}</div>
                            </td>
                            <td className="py-3 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {sess.uptime}
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="font-bold text-blue-600 dark:text-blue-400">
                                ↓ {formatBitsPerSec(sess.txBps)}
                              </div>
                              <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                                ↑ {formatBitsPerSec(sess.rxBps)}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="font-bold text-slate-900 dark:text-slate-100">
                                {formatDataBytes(sess.totalBytes)}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                DL {formatDataBytes(sess.txBytes)} · UL {formatDataBytes(sess.rxBytes)}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List */}
              <div className="block md:hidden divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
                {filteredSessions.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    Belum ada sesi aktif ditampilkan.
                  </div>
                ) : (
                  filteredSessions.map((sess) => {
                    const isStatic = sess.monitoringMode === 'ip_static';
                    const displayName =
                      isStatic && sess.customerLabel && sess.customerLabel !== sess.pppoeUser
                        ? sess.customerLabel
                        : sess.pppoeUser;
                    return (
                      <div key={sess.key} className="p-4 space-y-2 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-slate-900 dark:text-slate-100">{displayName}</p>
                            <p className="text-[11px] text-slate-400">
                              {sess.routerName} · {isStatic ? 'IP Static' : 'PPPoE'} · {sess.address}
                            </p>
                          </div>
                          <span className="font-mono tabular-nums text-[11px] text-slate-500">{sess.uptime}</span>
                        </div>
                      <div className="grid grid-cols-2 gap-2 pt-1 font-mono tabular-nums">
                        <div>
                          <span className="text-[10px] text-slate-400 block">Traffic Live</span>
                          <span className="font-bold text-blue-600 dark:text-blue-400 block">
                            ↓ {formatBitsPerSec(sess.txBps)}
                          </span>
                          <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                            ↑ {formatBitsPerSec(sess.rxBps)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-400 block">Data Usage</span>
                          <span className="font-bold text-slate-900 dark:text-slate-100 block">
                            {formatDataBytes(sess.totalBytes)}
                          </span>
                          <span className="text-[11px] text-slate-400">{sess.callerId}</span>
                        </div>
                      </div>
                    </div>
                  );
                  })
                )}
              </div>
            </section>

            {/* Right: Notifikasi Connect / Disconnect User PPPoE */}
            <section className="xl:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden flex flex-col">
              <div className="p-5 border-b border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      Log Connect / Disconnect
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Hari ini: +{totals.connectToday} Connect · -{totals.disconnectToday} Disconnect
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs">
                  {(['All', 'Connect', 'Disconnect'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setEventTypeFilter(tab)}
                      className={`flex-1 py-1.5 px-2.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        eventTypeFilter === tab
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {tab === 'All' ? 'Semua' : tab}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 flex-1 max-h-[560px] overflow-y-auto space-y-2.5">
                {filteredEvents.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    Belum ada log Connect/Disconnect tercatat. Log muncul otomatis saat ada user PPPoE masuk atau terputus.
                  </div>
                ) : (
                  filteredEvents.map((ev) => {
                    const isConnect = ev.eventType === 'Connect';
                    return (
                      <div
                        key={ev.id}
                        className="p-3 rounded-xl bg-slate-50/80 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 font-bold ${
                              isConnect ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {isConnect ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                            <span>{ev.eventType}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-900 dark:text-slate-100">{ev.pppoeUser}</span>
                          </span>
                          <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                            {ev.createdAt}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                          {ev.routerName} · IP <span className="font-mono">{ev.ipAddress}</span> · MAC{' '}
                          <span className="font-mono">{ev.callerId}</span>
                        </p>
                        <p className="text-[10px] text-slate-400 font-mono tabular-nums">
                          Uptime: {ev.uptime} · Usage: {formatDataBytes(ev.rxBytes + ev.txBytes)}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* SUBTAB 2: KONTAK & IMPORT WA PPPOE (MYSQL AUTO-SYNC + CSV TOOLS)       */}
      {/* ===================================================================== */}
      {activeSubTab === 'contacts' && (
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
          <div className="p-5 border-b border-slate-100 dark:border-slate-800 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Database User PPPoE &amp; IP Static · Nomor WhatsApp Pelanggan
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  User PPPoE maupun daftar IP Static tersimpan otomatis ke MySQL. Input nomor WhatsApp per pelanggan untuk notifikasi Connect &amp; Disconnect otomatis.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={handleDownloadImportTemplateCsv}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Template Import WA</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setImportTargetRouterId(contactRouterFilter || routers[0]?.id || 0);
                    setIsImportModalOpen(true);
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import Nomor WA (CSV)</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportContactsCsv}
                  disabled={filteredContacts.length === 0}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export User</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="relative sm:col-span-2">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Cari user PPPoE, IP Static, nama pelanggan, atau nomor WA..."
                  value={contactSearch}
                  onChange={(e) => setContactSearch(e.target.value)}
                  className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 pl-8 pr-3 py-1.5 rounded-xl text-slate-800 dark:text-slate-200"
                />
              </div>

              <select
                value={contactRouterFilter}
                onChange={(e) => setContactRouterFilter(Number(e.target.value) || 0)}
                className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <option value={0}>Semua Router Cabang ({routers.length})</option>
                {routers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.namaRouter} ({r.cabang})
                  </option>
                ))}
              </select>

              <select
                value={contactStatusFilter}
                onChange={(e) =>
                  setContactStatusFilter(e.target.value as 'all' | 'online' | 'offline' | 'no_wa')
                }
                className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <option value="all">Semua User ({contacts.length})</option>
                <option value="online">Sedang Online</option>
                <option value="offline">Sedang Offline</option>
                <option value="no_wa">Belum Ada Nomor WA</option>
              </select>
            </div>
          </div>

          {isLoadingContacts && contacts.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#5b16f5]" />
              Memuat database user PPPoE dari MySQL...
            </div>
          ) : filteredContacts.length === 0 ? (
            <div className="p-10 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
              <Users className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="font-semibold text-slate-700 dark:text-slate-300">
                Belum Ada Data User PPPoE Tersimpan
              </p>
              <p>
                Pastikan router MikroTik sudah terhubung dan klik <strong>Sync Router</strong> agar seluruh user PPPoE (aktif maupun secret) tersinkron ke MySQL.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[820px]">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 z-10 border-b border-slate-200/80 dark:border-slate-800">
                  <tr className="text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4 font-semibold">User PPPoE &amp; Router</th>
                    <th className="py-3 px-3 font-semibold">Status &amp; Terakhir Aktif</th>
                    <th className="py-3 px-3 font-semibold">Nama Pelanggan</th>
                    <th className="py-3 px-3 font-semibold">Nomor WhatsApp (628...)</th>
                    <th className="py-3 px-3 font-semibold text-center">Notif WA</th>
                    <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredContacts.map((c) => {
                    const draft = contactEdits[c.id];
                    const customerName = draft ? draft.customerName : c.customerName;
                    const whatsappNumber = draft ? draft.whatsappNumber : c.whatsappNumber;
                    const notifyWaEnabled = draft ? draft.notifyWaEnabled : c.notifyWaEnabled;
                    const isDirty = Boolean(draft);

                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-950/40">
                        <td className="py-2.5 px-4">
                          <div className="font-bold text-slate-900 dark:text-slate-100">{c.pppoeUser}</div>
                          <div className="text-[11px] text-slate-400">
                            {c.routerName} · Cabang {c.cabang}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[11px]">
                          <div
                            className={`font-bold ${
                              c.isOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                            }`}
                          >
                            {c.isOnline ? 'Online' : 'Offline'} · {c.lastIp}
                          </div>
                          <div className="text-slate-400">
                            Uptime: {c.lastUptime} · {formatDataBytes(c.lastRxBytes + c.lastTxBytes)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            placeholder="Nama Pelanggan..."
                            value={customerName}
                            onChange={(e) => handleContactFieldChange(c, { customerName: e.target.value })}
                            className="w-full min-w-[150px] min-h-[34px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-2.5 py-1 rounded-lg text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            placeholder="6281234567890"
                            value={whatsappNumber}
                            onChange={(e) => handleContactFieldChange(c, { whatsappNumber: e.target.value })}
                            className="w-full min-w-[155px] min-h-[34px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-2.5 py-1 rounded-lg font-mono text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={notifyWaEnabled}
                            onChange={(e) => handleContactFieldChange(c, { notifyWaEnabled: e.target.checked })}
                            aria-label={`Aktifkan notifikasi WA untuk ${c.pppoeUser}`}
                            className="w-4 h-4 rounded border-slate-300 text-[#5b16f5] cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => void handleSaveContact(c)}
                            disabled={savingContactId === c.id || !isDirty}
                            className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                              isDirty
                                ? 'bg-[#5b16f5] hover:bg-[#4c13e3] text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-default'
                            }`}
                          >
                            {savingContactId === c.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : isDirty ? (
                              <Save className="w-3.5 h-3.5" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            <span>{isDirty ? 'Simpan' : 'Tersimpan'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* SUBTAB 3: PERATURAN MONITORING (ROUTERS + LOCAL INDICATORS + NOTIF)   */}
      {/* ===================================================================== */}
      {activeSubTab === 'rules' && (
        <div className="space-y-5">
          {/* 1. Tambah Router MikroTik & Indikator Router MikroTik Lokal yang Terhubung */}
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Router className="w-4 h-4 text-[#5b16f5] dark:text-indigo-400" />
                  <span>Indikator Router MikroTik Lokal yang Terhubung (Port 8728 / 8729)</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Router tersimpan secara universal untuk role yang diberi akses dan dapat diatur tampil per cabang atau semua cabang.
                </p>
              </div>

              {effectiveCanManage && (
                <button
                  type="button"
                  onClick={openAddRouterModal}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Router MikroTik</span>
                </button>
              )}
            </div>

            <div className="p-5">
              {isLoadingInitial && routers.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#5b16f5]" />
                  Memuat daftar router MikroTik...
                </div>
              ) : routers.length === 0 ? (
                <div className="py-8 px-4 text-center space-y-3 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
                  <Router className="w-8 h-8 text-slate-400 mx-auto" />
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Belum Ada Router MikroTik Terhubung
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {effectiveCanManage
                        ? 'Tambahkan IP lokal / VPN MikroTik dengan port API 8728 (Plain) atau 8729 (API-SSL TLS).'
                        : 'Hubungi akun Superadmin untuk menambahkan koneksi API MikroTik.'}
                    </p>
                  </div>
                  {effectiveCanManage && (
                    <button
                      type="button"
                      onClick={openAddRouterModal}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Hubungkan MikroTik Pertama</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {routers.map((r) => {
                    const isOnline = r.lastStatus === 'Online';
                    const accessText = r.visibleCabangs.includes('Semua Cabang')
                      ? 'Universal (Semua Cabang)'
                      : `Cabang: ${r.visibleCabangs.join(', ')}`;
                    return (
                      <div
                        key={r.id}
                        className="p-4 rounded-xl bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                                {r.namaRouter}
                              </span>
                              <span
                                className={`text-[11px] font-semibold inline-flex items-center gap-1 ${
                                  !r.isEnabled
                                    ? 'text-slate-400'
                                    : isOnline
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {isOnline ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                                <span>{!r.isEnabled ? 'Nonaktif' : r.lastStatus}</span>
                              </span>
                            </div>

                            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums flex flex-wrap items-center gap-x-2">
                              <span>{r.host}:{r.port} ({r.useTls ? 'TLS' : 'API'})</span>
                              <span aria-hidden="true">·</span>
                              <span>Cabang Utama: {r.cabang}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-sans font-semibold text-[#5b16f5] dark:text-indigo-400">
                                {r.monitoringMode === 'ip_static'
                                  ? `Mode: IP Static (${r.staticIps?.length || 0} IP)`
                                  : 'Mode: User PPPoE'}
                              </span>
                            </div>
                          </div>

                          {effectiveCanManage && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleToggleRouterMaintenance(r)}
                                disabled={togglingRouterId === r.id}
                                title={r.isEnabled ? 'Matikan Sementara (Maintenance Off)' : 'Aktifkan Kembali Router'}
                                className={`min-h-[30px] px-2 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                                  r.isEnabled
                                    ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 hover:bg-amber-100'
                                    : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                                }`}
                              >
                                {togglingRouterId === r.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Power className="w-3 h-3" />
                                )}
                                <span>{r.isEnabled ? 'Off' : 'On'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleTestSavedRouter(r)}
                                disabled={testingRouterId === r.id || !r.isEnabled}
                                title="Uji Koneksi API MikroTik"
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                              >
                                {testingRouterId === r.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <RefreshCw className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditRouterModal(r)}
                                title="Edit Konfigurasi Router"
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingRouter(r)}
                                title="Hapus Router"
                                className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] border-t border-slate-200/70 dark:border-slate-800/80">
                          <div>
                            <span className="text-slate-400 block">Hak Tampil Cabang</span>
                            <span className="font-semibold text-slate-700 dark:text-slate-200">{accessText}</span>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <span className="text-slate-400 block font-sans">
                              {r.monitoringMode === 'ip_static' ? 'IP Static Aktif & Traffic' : 'PPPoE Aktif & Traffic'}
                            </span>
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                              {!r.isEnabled
                                ? 'Maintenance / Off'
                                : r.monitoringMode === 'ip_static'
                                ? `${r.activeCount}/${r.staticIps?.length || 0} IP · ↓${formatBitsPerSec(r.txBps)}`
                                : `${r.activeCount} User · ↓${formatBitsPerSec(r.txBps)}`}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Clock className="w-3 h-3 shrink-0 text-[#1279ef]" />
                            {!r.isEnabled
                              ? 'Uptime Monitor: Dimatikan sementara'
                              : isOnline
                              ? `Terhubung ke Server Monitor: ${r.monitorUptime && r.monitorUptime !== '-' ? r.monitorUptime : 'Baru terhubung'}`
                              : 'Terhubung ke Server Monitor: Terputus'}
                          </span>
                          {(r.routerIdentity || r.routerVersion) && (
                            <span className="truncate text-slate-400">
                              {r.routerIdentity || '-'} {r.routerVersion ? `· v${r.routerVersion}` : ''}
                            </span>
                          )}
                        </div>

                        {r.lastError && r.isEnabled && (
                          <p className="text-[11px] text-rose-600 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-950/30 rounded-lg px-2.5 py-1.5">
                            {r.lastError}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* 2. Peraturan Notifikasi (Bell Suara + Kirimi WhatsApp Pelanggan & Admin NOC + Template) */}
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <BellRing className="w-4 h-4 text-[#5b16f5] dark:text-indigo-400" />
                  <span>Peraturan Notifikasi Suara &amp; WhatsApp PPPoE</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Kirim notifikasi otomatis ke 2 tujuan (WhatsApp Pelanggan PPPoE + WhatsApp Admin NOC) setiap kali user Connect atau Disconnect.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isWaSettingsDirty && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 text-[11px] font-semibold">
                    Perubahan belum disimpan
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => void fetchNotificationRules(true)}
                  disabled={isLoadingRules}
                  title="Muat ulang pengaturan tersimpan dari database"
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRules ? 'animate-spin' : ''}`} />
                  <span>Muat Ulang</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    if (!isSoundEnabled) {
                      await unlockMonitoringAudio();
                      void playSoftBell(0.7);
                    }
                    setIsSoundEnabled((prev) => !prev);
                  }}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer transition-colors whitespace-nowrap ${
                    isSoundEnabled
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isSoundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  <span>{isSoundEnabled ? 'Bell Dasbor Aktif' : 'Bell Dasbor Bisu'}</span>
                </button>
              </div>
            </div>

            {isLoadingRules && !hasLoadedRulesRef.current ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#5b16f5]" />
                Memuat peraturan notifikasi...
              </div>
            ) : (
              <form onSubmit={handleSaveRules} className="p-5 space-y-5 text-xs">
                {/* Master Switches & NOC Number */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <Settings2 className="w-3.5 h-3.5 text-[#5b16f5]" />
                      <span>Aktivasi &amp; Pemicu WhatsApp</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!effectiveCanManage}
                          checked={waSettings.waEnabled}
                          onChange={(e) => updateWaSettings((prev) => ({ ...prev, waEnabled: e.target.checked }))}
                          className="w-4 h-4 rounded border-slate-300 text-[#5b16f5] cursor-pointer"
                        />
                        <span className="font-bold text-slate-800 dark:text-slate-200">Aktifkan Kirim WA Otomatis</span>
                      </label>

                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!effectiveCanManage}
                          checked={waSettings.notifyCustomerEnabled}
                          onChange={(e) =>
                            updateWaSettings((prev) => ({ ...prev, notifyCustomerEnabled: e.target.checked }))
                          }
                          className="w-4 h-4 rounded border-slate-300 text-[#5b16f5] cursor-pointer"
                        />
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Kirim ke Pelanggan PPPoE</span>
                      </label>

                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!effectiveCanManage}
                          checked={waSettings.notifyOnConnect}
                          onChange={(e) => updateWaSettings((prev) => ({ ...prev, notifyOnConnect: e.target.checked }))}
                          className="w-4 h-4 rounded border-slate-300 text-[#5b16f5] cursor-pointer"
                        />
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">Saat User Connect</span>
                      </label>

                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!effectiveCanManage}
                          checked={waSettings.notifyOnDisconnect}
                          onChange={(e) => updateWaSettings((prev) => ({ ...prev, notifyOnDisconnect: e.target.checked }))}
                          className="w-4 h-4 rounded border-slate-300 text-[#5b16f5] cursor-pointer"
                        />
                        <span className="font-semibold text-rose-700 dark:text-rose-400">Saat User Disconnect</span>
                      </label>

                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!effectiveCanManage}
                          checked={waSettings.notifyRouterDisconnect}
                          onChange={(e) =>
                            updateWaSettings((prev) => ({ ...prev, notifyRouterDisconnect: e.target.checked }))
                          }
                          className="w-4 h-4 rounded border-slate-300 text-[#5b16f5] cursor-pointer"
                        />
                        <span className="font-semibold text-amber-700 dark:text-amber-400">
                          Saat Router Putus dari Server
                        </span>
                      </label>

                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!effectiveCanManage}
                          checked={waSettings.notifyRouterReconnect}
                          onChange={(e) =>
                            updateWaSettings((prev) => ({ ...prev, notifyRouterReconnect: e.target.checked }))
                          }
                          className="w-4 h-4 rounded border-slate-300 text-[#5b16f5] cursor-pointer"
                        />
                        <span className="font-semibold text-sky-700 dark:text-sky-400">
                          Saat Router Kembali Terhubung
                        </span>
                      </label>

                      <label className="inline-flex items-center gap-2 cursor-pointer sm:col-span-2">
                        <input
                          type="checkbox"
                          disabled={!effectiveCanManage}
                          checked={waSettings.notifyNocEnabled}
                          onChange={(e) => updateWaSettings((prev) => ({ ...prev, notifyNocEnabled: e.target.checked }))}
                          className="w-4 h-4 rounded border-slate-300 text-[#5b16f5] cursor-pointer"
                        />
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          Kirim ke WhatsApp Admin NOC (Sesuai Cabang)
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="space-y-2">
                      <label className="block font-bold text-slate-800 dark:text-slate-200">
                        Nomor WA Admin NOC per Cabang (Dipisah per Cabang)
                      </label>
                      <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                        {Array.from(
                          new Set([
                            ...availableBranches,
                            ...routers.map((r) => r.cabang),
                            ...Object.keys(waSettings.nocBranchNumbers || {})
                          ])
                        )
                          .filter((b) => b && b.toLowerCase() !== 'semua cabang')
                          .sort((a, b) => a.localeCompare(b))
                          .map((branchName) => (
                            <div key={branchName} className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center">
                              <span className="sm:col-span-4 text-[11px] font-semibold text-slate-700 dark:text-slate-300 truncate">
                                Cabang {branchName}
                              </span>
                              <input
                                type="text"
                                disabled={!effectiveCanManage}
                                placeholder="62812xxxx, 120363xxxx@g.us"
                                value={waSettings.nocBranchNumbers?.[branchName] || ''}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  updateWaSettings((prev) => ({
                                    ...prev,
                                    nocBranchNumbers: {
                                      ...(prev.nocBranchNumbers || {}),
                                      [branchName]: nextVal
                                    }
                                  }));
                                }}
                                className="sm:col-span-8 min-h-[34px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1 rounded-lg font-mono text-[11px] text-slate-900 dark:text-slate-100"
                              />
                            </div>
                          ))}
                      </div>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        Notifikasi user &amp; router terputus akan dikirim khusus ke nomor Admin NOC cabang terkait. Pisahkan dengan koma jika lebih dari 1 nomor.
                      </p>
                    </div>

                    <div className="space-y-1 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        Nomor WA Cadangan / Default (Opsional jika cabang belum diisi)
                      </label>
                      <input
                        type="text"
                        disabled={!effectiveCanManage}
                        placeholder="Contoh: 6281234567890"
                        value={waSettings.nocWhatsappNumbers}
                        onChange={(e) => updateWaSettings((prev) => ({ ...prev, nocWhatsappNumbers: e.target.value }))}
                        className="w-full min-h-[34px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1 rounded-lg font-mono text-[11px] text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="space-y-1">
                        <label className="block font-semibold text-slate-700 dark:text-slate-300">Jalur Kirimi</label>
                        <select
                          disabled={!effectiveCanManage}
                          value={waSettings.kirimiChannel}
                          onChange={(e) =>
                            updateWaSettings((prev) => ({
                              ...prev,
                              kirimiChannel: e.target.value === 'qr_fast' ? 'qr_fast' : 'qr_standard'
                            }))
                          }
                          className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl font-semibold text-slate-800 dark:text-slate-200"
                        >
                          <option value="qr_standard">QR Standard (/v1/send-message)</option>
                          <option value="qr_fast">QR Fast (/v1/send-message-fast)</option>
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="block font-semibold text-slate-700 dark:text-slate-300">
                          Device ID Kirimi (Opsional)
                        </label>
                        <input
                          type="text"
                          disabled={!effectiveCanManage}
                          placeholder="Otomatis dari perangkat aktif"
                          value={waSettings.kirimiDeviceId}
                          onChange={(e) => updateWaSettings((prev) => ({ ...prev, kirimiDeviceId: e.target.value }))}
                          className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl font-mono text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Available Variables Bar */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="font-bold text-slate-700 dark:text-slate-300">
                    Variabel Template Tersedia (otomatis terisi saat Connect / Disconnect):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {WA_TEMPLATE_VARIABLES.map((v) => (
                      <span
                        key={v.token}
                        title={v.label}
                        className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300"
                      >
                        {v.token} <span className="font-sans text-slate-400">· {v.label}</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Connect & Disconnect Templates */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="font-bold text-emerald-700 dark:text-emerald-400">
                        Template Pesan WhatsApp · PPPoE Connect
                      </label>
                      {effectiveCanManage && defaultConnectTemplate && (
                        <button
                          type="button"
                          onClick={() =>
                            updateWaSettings((prev) => ({ ...prev, connectTemplate: defaultConnectTemplate }))
                          }
                          className="text-[11px] font-semibold text-slate-500 hover:text-[#5b16f5] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset Default</span>
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={9}
                      disabled={!effectiveCanManage}
                      value={waSettings.connectTemplate}
                      onChange={(e) => updateWaSettings((prev) => ({ ...prev, connectTemplate: e.target.value }))}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 rounded-xl font-mono text-[11px] leading-relaxed text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="font-bold text-rose-700 dark:text-rose-400">
                        Template Pesan WhatsApp · PPPoE Disconnect
                      </label>
                      {effectiveCanManage && defaultDisconnectTemplate && (
                        <button
                          type="button"
                          onClick={() =>
                            updateWaSettings((prev) => ({ ...prev, disconnectTemplate: defaultDisconnectTemplate }))
                          }
                          className="text-[11px] font-semibold text-slate-500 hover:text-[#5b16f5] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset Default</span>
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={9}
                      disabled={!effectiveCanManage}
                      value={waSettings.disconnectTemplate}
                      onChange={(e) => updateWaSettings((prev) => ({ ...prev, disconnectTemplate: e.target.value }))}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 rounded-xl font-mono text-[11px] leading-relaxed text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                {/* Router Disconnect Template */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-bold text-amber-700 dark:text-amber-400">
                      Template Pesan WhatsApp · Router MikroTik Terputus dari Server Monitoring (Khusus Admin NOC Cabang)
                    </label>
                    {effectiveCanManage && defaultRouterDisconnectTemplate && (
                      <button
                        type="button"
                        onClick={() =>
                          updateWaSettings((prev) => ({
                            ...prev,
                            routerDisconnectTemplate: defaultRouterDisconnectTemplate
                          }))
                        }
                        className="text-[11px] font-semibold text-slate-500 hover:text-[#5b16f5] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset Default</span>
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={6}
                    disabled={!effectiveCanManage}
                    value={waSettings.routerDisconnectTemplate}
                    onChange={(e) =>
                      updateWaSettings((prev) => ({ ...prev, routerDisconnectTemplate: e.target.value }))
                    }
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 rounded-xl font-mono text-[11px] leading-relaxed text-slate-900 dark:text-slate-100"
                  />
                  <p className="text-[10px] text-slate-400">
                    Variabel tersedia: {'{{status}}'}, {'{{router}}'}, {'{{cabang}}'}, {'{{host}}'}, {'{{tanggal}}'}, {'{{waktu}}'}, {'{{uptime_terakhir}}'}, {'{{keterangan}}'}.
                  </p>
                </div>

                {/* Save & Test WA Bar */}
                {effectiveCanManage && (
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        placeholder="Nomor WA Tes (mis. 6281234567890)"
                        value={testWaReceiver}
                        onChange={(e) => setTestWaReceiver(e.target.value)}
                        className="min-h-[38px] w-56 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl font-mono text-slate-900 dark:text-slate-100"
                      />
                      <select
                        value={testWaEventType}
                        onChange={(e) => setTestWaEventType(e.target.value === 'Disconnect' ? 'Disconnect' : 'Connect')}
                        className="min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl font-semibold text-slate-800 dark:text-slate-200"
                      >
                        <option value="Connect">Tes Template Connect</option>
                        <option value="Disconnect">Tes Template Disconnect</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleSendTestWa()}
                        disabled={isSendingTestWa}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isSendingTestWa ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                        <span>Uji Kirim WA</span>
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={isSavingRules}
                      className="min-h-[40px] px-5 py-2 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-xs"
                    >
                      {isSavingRules ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                      <span>Simpan Peraturan Monitoring</span>
                    </button>
                  </div>
                )}
              </form>
            )}

            {/* Recent WhatsApp Delivery Log */}
            {waLogs.length > 0 && (
              <div className="border-t border-slate-100 dark:border-slate-800 p-5 space-y-2.5">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Riwayat Pengiriman Notifikasi WhatsApp PPPoE Terbaru
                </h3>
                <div className="overflow-x-auto max-h-[240px] overflow-y-auto rounded-xl border border-slate-200/80 dark:border-slate-800">
                  <table className="w-full text-left text-[11px] border-collapse min-w-[640px]">
                    <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200/80 dark:border-slate-800 text-slate-500">
                      <tr>
                        <th className="py-2 px-3 font-semibold">Waktu</th>
                        <th className="py-2 px-3 font-semibold">Event &amp; User PPPoE</th>
                        <th className="py-2 px-3 font-semibold">Tujuan</th>
                        <th className="py-2 px-3 font-semibold">Status</th>
                        <th className="py-2 px-3 font-semibold">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {waLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {log.timestamp}
                          </td>
                          <td className="py-2 px-3 font-semibold text-slate-800 dark:text-slate-200">
                            {log.eventType} · {log.pppoeUser} ({log.cabang})
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">
                            {log.targetRole}: {log.receiver}
                          </td>
                          <td className="py-2 px-3 font-semibold">
                            <span className={log.success ? 'text-emerald-600' : 'text-rose-600'}>
                              {log.success ? 'Terkirim' : 'Gagal'}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-slate-500 dark:text-slate-400">{log.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL IMPORT NOMOR WHATSAPP VIA CSV                                   */}
      {/* ===================================================================== */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Import Nomor WhatsApp User PPPoE (CSV)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Unggah file CSV dari hasil edit <strong>Template Import WA</strong> atau tempel langsung isi tabel CSV.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Pilih File CSV (.csv / .txt)
                  </label>
                  <input
                    type="file"
                    accept=".csv,.txt,text/csv"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => setImportCsvText(String(reader.result || ''));
                      reader.readAsText(file);
                    }}
                    className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:bg-slate-100 dark:file:bg-slate-800 file:font-semibold file:text-slate-700 dark:file:text-slate-200 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Router Default (Jika CSV tanpa kolom router_id)
                  </label>
                  <select
                    value={importTargetRouterId}
                    onChange={(e) => setImportTargetRouterId(Number(e.target.value) || 0)}
                    className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl font-semibold text-slate-800 dark:text-slate-200"
                  >
                    <option value={0}>Cocokkan Otomatis per User PPPoE</option>
                    {routers.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.namaRouter} ({r.cabang})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Isi Data CSV (Mendukung pemisah koma atau titik koma)
                </label>
                <textarea
                  rows={7}
                  placeholder={'pppoe_user,customer_name,whatsapp_number\npelanggan01@hb,Budi Santoso,6281234567890'}
                  value={importCsvText}
                  onChange={(e) => setImportCsvText(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 rounded-xl font-mono text-[11px] text-slate-900 dark:text-slate-100"
                />
              </div>

              {parsedImportPreview.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <p className="font-bold text-slate-800 dark:text-slate-200">
                    Pratinjau Terbaca: {parsedImportPreview.length} baris user PPPoE
                  </p>
                  <div className="max-h-28 overflow-y-auto space-y-1 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                    {parsedImportPreview.slice(0, 6).map((row, idx) => (
                      <div key={`${row.pppoeUser}-${idx}`}>
                        {idx + 1}. {row.pppoeUser} · {row.customerName || '-'} · WA {row.whatsappNumber || '-'}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(false)}
                  className="min-h-[38px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isImportingCsv || parsedImportPreview.length === 0}
                  onClick={() => void handleImportCsvSubmit()}
                  className="min-h-[38px] px-5 py-2 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isImportingCsv ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  <span>Proses Import ({parsedImportPreview.length})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL TAMBAH / EDIT ROUTER MIKROTIK + PENGATURAN CABANG UNIVERSAL     */}
      {/* ===================================================================== */}
      {isRouterModalOpen && effectiveCanManage && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {editingRouter ? `Edit Router · ${editingRouter.namaRouter}` : 'Hubungkan Router MikroTik Lokal'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Debian mengakses RouterOS API secara lokal (port 8728 / 8729) lalu menampilkannya ke cabang yang dipilih.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsRouterModalOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRouter} className="p-5 sm:p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">Nama Router *</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: MikroTik Core Garut"
                    value={formNamaRouter}
                    onChange={(e) => setFormNamaRouter(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-slate-900 dark:text-slate-100 font-medium"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Cabang Pemilik Grafik *
                  </label>
                  <input
                    type="text"
                    required
                    list="mikrotik-branch-list"
                    placeholder="Contoh: Garut / Riung / Pusat"
                    value={formCabang}
                    onChange={(e) => setFormCabang(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-slate-900 dark:text-slate-100 font-medium"
                  />
                  <datalist id="mikrotik-branch-list">
                    {branchOptionsForRouterModal.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    IP Lokal / Host MikroTik *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: 192.168.88.1 atau 10.10.1.1"
                    value={formHost}
                    onChange={(e) => setFormHost(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Port API MikroTik (8728 / 8729) *
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      required
                      value={formPort}
                      onChange={(e) => {
                        const p = Number(e.target.value) || 8728;
                        setFormPort(p);
                        if (p === 8729) setFormUseTls(true);
                        if (p === 8728) setFormUseTls(false);
                      }}
                      className="w-28 min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-mono text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setFormPort(8728);
                        setFormUseTls(false);
                      }}
                      className={`px-2.5 py-2 rounded-lg font-semibold border cursor-pointer ${
                        formPort === 8728
                          ? 'bg-[#5b16f5] text-white border-[#5b16f5]'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      8728
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFormPort(8729);
                        setFormUseTls(true);
                      }}
                      className={`px-2.5 py-2 rounded-lg font-semibold border cursor-pointer ${
                        formPort === 8729
                          ? 'bg-[#5b16f5] text-white border-[#5b16f5]'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      8729 TLS
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">Username API *</label>
                  <input
                    type="text"
                    required
                    placeholder="contoh: api_monitor"
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-slate-900 dark:text-slate-100 font-medium"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Password API {editingRouter ? '(Kosongkan jika tetap)' : '*'}
                  </label>
                  <input
                    type="password"
                    required={!editingRouter}
                    placeholder={editingRouter ? '••••••••' : 'Password user API MikroTik'}
                    value={formPassword}
                    onChange={(e) => setFormPassword(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Monitoring Mode Selector: USER PPPoE vs USER IP STATIC */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div>
                  <label className="block font-bold text-slate-800 dark:text-slate-200">
                    Mode Monitoring Pelanggan Router Cabang *
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Pilih metode autentikasi/monitoring pelanggan yang digunakan pada router MikroTik cabang ini.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormMonitoringMode('pppoe')}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                      formMonitoringMode === 'pppoe'
                        ? 'bg-[#5b16f5] border-[#5b16f5] text-white shadow-xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="block font-bold text-xs">User PPPoE</span>
                    <span
                      className={`block text-[10px] ${
                        formMonitoringMode === 'pppoe' ? 'text-white/85' : 'text-slate-400'
                      }`}
                    >
                      Otomatis baca /ppp/active &amp; secrets
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormMonitoringMode('ip_static')}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                      formMonitoringMode === 'ip_static'
                        ? 'bg-[#5b16f5] border-[#5b16f5] text-white shadow-xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="block font-bold text-xs">User IP Static</span>
                    <span
                      className={`block text-[10px] ${
                        formMonitoringMode === 'ip_static' ? 'text-white/85' : 'text-slate-400'
                      }`}
                    >
                      Input daftar IP Address Static target
                    </span>
                  </button>
                </div>

                {formMonitoringMode === 'ip_static' && (
                  <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        Daftar IP Address Static Pelanggan ({formStaticIps.length} IP)
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setShowBulkStaticInput((prev) => !prev)}
                          className="text-[11px] font-semibold text-[#5b16f5] dark:text-indigo-400 hover:underline cursor-pointer whitespace-nowrap"
                        >
                          {showBulkStaticInput ? 'Tutup Input Massal' : '+ Tempel Banyak IP'}
                        </button>
                        {formStaticIps.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setFormStaticIps([])}
                            className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer whitespace-nowrap"
                          >
                            Hapus Semua
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="text"
                        placeholder="IP Static (mis. 192.168.10.25)"
                        value={staticIpInput}
                        onChange={(e) => setStaticIpInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddSingleStaticIp();
                          }
                        }}
                        className="sm:col-span-5 min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl font-mono text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        placeholder="Nama Pelanggan / Label (Opsional)"
                        value={staticLabelInput}
                        onChange={(e) => setStaticLabelInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddSingleStaticIp();
                          }
                        }}
                        className="sm:col-span-4 min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={handleAddSingleStaticIp}
                        className="sm:col-span-3 min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Tambah IP</span>
                      </button>
                    </div>

                    {showBulkStaticInput && (
                      <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                        <textarea
                          rows={4}
                          placeholder={'Tempel 1 IP per baris (opsional tambah label):\n192.168.10.25 - Toko Berkah\n192.168.10.26 - Klinik Sehat'}
                          value={staticBulkText}
                          onChange={(e) => setStaticBulkText(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5 rounded-lg font-mono text-[11px] text-slate-900 dark:text-slate-100"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={handleImportBulkStaticIps}
                            className="min-h-[34px] px-3 py-1 rounded-lg bg-[#5b16f5] hover:bg-[#4c13e3] text-white font-semibold cursor-pointer"
                          >
                            Tambahkan ke Daftar
                          </button>
                        </div>
                      </div>
                    )}

                    {formStaticIps.length === 0 ? (
                      <p className="text-[11px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900 rounded-lg px-3 py-2">
                        Belum ada IP Address Static yang ditambahkan. Masukkan minimal 1 IP Static pelanggan di atas.
                      </p>
                    ) : (
                      <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                        {formStaticIps.map((item) => (
                          <div
                            key={item.ip}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                                {item.ip}
                              </span>
                              {item.label && (
                                <span className="text-slate-500 dark:text-slate-400 truncate">
                                  · {item.label}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveStaticIp(item.ip)}
                              title={`Hapus ${item.ip}`}
                              className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Universal & Branch Visibility Selector */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div>
                  <p className="font-bold text-slate-800 dark:text-slate-200">
                    Tampilkan Router untuk Akun Cabang (Universal / Per Cabang)
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Pilih &ldquo;Semua Cabang (Universal)&rdquo; agar semua role berizin dapat memonitor router ini, atau centang cabang tertentu saja.
                  </p>
                </div>

                <div className="flex flex-wrap gap-3">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formVisibleCabangs.includes('Semua Cabang')}
                      onChange={() => toggleVisibleCabang('Semua Cabang')}
                      className="w-4 h-4 rounded border-slate-300 text-[#5b16f5]"
                    />
                    <span className="font-bold text-[#5b16f5] dark:text-indigo-400">
                      Semua Cabang (Universal)
                    </span>
                  </label>

                  {branchOptionsForRouterModal.map((branchName) => (
                    <label key={branchName} className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={
                          formVisibleCabangs.includes('Semua Cabang') ||
                          formVisibleCabangs.includes(branchName)
                        }
                        disabled={formVisibleCabangs.includes('Semua Cabang')}
                        onChange={() => toggleVisibleCabang(branchName)}
                        className="w-4 h-4 rounded border-slate-300 text-[#5b16f5]"
                      />
                      <span className="font-semibold text-slate-700 dark:text-slate-300">{branchName}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formUseTls}
                    onChange={(e) => setFormUseTls(e.target.checked)}
                    className="rounded border-slate-300 text-[#5b16f5] w-4 h-4"
                  />
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Gunakan API-SSL (TLS 8729)</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formIsEnabled}
                    onChange={(e) => setFormIsEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-[#5b16f5] w-4 h-4"
                  />
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Aktifkan Polling Otomatis</span>
                </label>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                <p className="font-bold text-slate-800 dark:text-slate-200">
                  Pastikan Service API Aktif di MikroTik:
                </p>
                <p className="font-mono text-[10px]">
                  /ip service enable api &nbsp;|&nbsp; /ip service enable api-ssl
                </p>
                <p>
                  {formMonitoringMode === 'ip_static' ? (
                    <>
                      Beri izin group user API minimal <code className="font-mono">read,test,api</code> agar dapat
                      membaca ARP, Simple Queue (/32 untuk traffic &amp; data usage), DHCP lease, dan melakukan ping
                      ke IP Static target.
                    </>
                  ) : (
                    <>
                      Beri izin group user API minimal <code className="font-mono">read,api</code> agar dapat membaca
                      PPPoE active, PPP secrets, interface bytes, dan monitor traffic.
                    </>
                  )}
                </p>
              </div>

              {testConnResult && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    testConnResult.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {testConnResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{testConnResult.message}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => void handleTestRouterForm()}
                  disabled={isTestingConn}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isTestingConn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5" />}
                  <span>Uji Koneksi API</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsRouterModalOpen(false)}
                    className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingRouter}
                    className="min-h-[40px] px-5 py-2 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {isSavingRouter ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    <span>Simpan Router</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Router Confirm Modal */}
      {deletingRouter && effectiveCanManage && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-100 dark:bg-rose-950/50 text-rose-600">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Hapus Koneksi MikroTik?</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Router <strong>{deletingRouter.namaRouter}</strong> ({deletingRouter.host}:{deletingRouter.port}) akan
                  dihapus dari daftar monitoring beserta daftar kontaknya.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingRouter(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeletingRouter}
                onClick={() => void handleConfirmDeleteRouter()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeletingRouter ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>Hapus Router</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
