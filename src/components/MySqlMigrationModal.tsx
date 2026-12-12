import React, { useEffect, useMemo, useState } from 'react';
import {
  Database,
  FileCode2,
  FileJson,
  Copy,
  Check,
  X,
  RefreshCw,
  Download,
  ShieldAlert,
  Table2,
  Layers
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AccountWaConfig, Employee, Transaction, UserAccount } from '../types';
import type { Debt } from './DebtManagement';
import {
  buildBranchBalances,
  buildCashMutations,
  ExportableUserAccount,
  generateMigrationJson,
  generateMySqlDump,
  MigrationDataset,
  MySqlExportOptions
} from '../utils/mysqlExport';
import { getTodayStr } from '../utils';

interface MySqlMigrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserAccount;
  accountWaConfig: AccountWaConfig;
  allTransactions: Transaction[];
  allEmployees: Employee[];
  debts: Debt[];
  onRefreshAccountsAndData: () => Promise<ExportableUserAccount[]>;
  onNotify: (title: string, message: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

export default function MySqlMigrationModal({
  isOpen,
  onClose,
  currentUser,
  accountWaConfig,
  allTransactions,
  allEmployees,
  debts,
  onRefreshAccountsAndData,
  onNotify
}: MySqlMigrationModalProps) {
  const isSuperadmin = currentUser.role.toLowerCase() === 'superadmin';

  const [scope, setScope] = useState<'active_branch' | 'all_branches'>('active_branch');
  const [databaseName, setDatabaseName] = useState('hyperboost_finance');
  const [includeCreateDatabase, setIncludeCreateDatabase] = useState(true);
  const [includeDropTables, setIncludeDropTables] = useState(false);
  const [includeLegacyPasswords, setIncludeLegacyPasswords] = useState(false);
  const [tables, setTables] = useState({
    userAccounts: true,
    branchBalances: true,
    transactions: true,
    cashMutations: true,
    debts: true,
    employees: true
  });

  const [fetchedAccounts, setFetchedAccounts] = useState<ExportableUserAccount[]>([]);
  const [isSyncingSnapshot, setIsSyncingSnapshot] = useState(false);
  const [activePreviewTab, setActivePreviewTab] = useState<'summary' | 'sql'>('summary');
  const [copiedSql, setCopiedSql] = useState(false);

  const loadLocalWaConfigMap = (): Record<string, AccountWaConfig> => {
    try {
      const raw = localStorage.getItem('hyperboost_wa_account_configs');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore invalid storage
    }
    return {};
  };

  const handleSyncLatestSnapshot = async () => {
    setIsSyncingSnapshot(true);
    try {
      const accounts = await onRefreshAccountsAndData();
      setFetchedAccounts(accounts);
      onNotify(
        'Snapshot Siap Diekspor',
        `Data terbaru berhasil disinkronkan (${accounts.length} akun terdeteksi).`,
        'success'
      );
    } catch {
      onNotify(
        'Menggunakan Data Memori',
        'Gagal mengambil snapshot terbaru dari server MySQL; menggunakan data yang sudah dimuat.',
        'warning'
      );
    } finally {
      setIsSyncingSnapshot(false);
    }
  };

  // Automatically fetch latest account snapshot on modal open
  useEffect(() => {
    if (!isOpen) return;
    setCopiedSql(false);
    let cancelled = false;
    setIsSyncingSnapshot(true);
    onRefreshAccountsAndData()
      .then((accounts) => {
        if (!cancelled) {
          setFetchedAccounts(accounts);
        }
      })
      .catch(() => {
        // Silent fallback to in-memory currentUser
      })
      .finally(() => {
        if (!cancelled) setIsSyncingSnapshot(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const migrationDataset: MigrationDataset = useMemo(() => {
    const effectiveScope: 'active_branch' | 'all_branches' =
      isSuperadmin && scope === 'all_branches' ? 'all_branches' : 'active_branch';

    const waConfigMap = loadLocalWaConfigMap();
    const activeKey = `${currentUser.username}::${currentUser.cabang}`.toLowerCase();

    const baseAccounts: ExportableUserAccount[] =
      fetchedAccounts.length > 0
        ? fetchedAccounts.map((acc) => {
            const key = `${acc.username}::${acc.cabang}`.toLowerCase();
            return {
              ...acc,
              waConfig: key === activeKey ? accountWaConfig : waConfigMap[key] || null
            };
          })
        : [
            {
              ...currentUser,
              waConfig: accountWaConfig
            }
          ];

    const scopedAccounts =
      effectiveScope === 'all_branches'
        ? baseAccounts
        : baseAccounts.filter((acc) => {
            if (!isSuperadmin) {
              return acc.username.toLowerCase() === currentUser.username.toLowerCase();
            }
            return acc.cabang === currentUser.cabang;
          });

    const ensuredAccounts =
      scopedAccounts.length > 0
        ? scopedAccounts
        : [{ ...currentUser, waConfig: accountWaConfig }];

    const scopedTransactions =
      effectiveScope === 'all_branches'
        ? allTransactions
        : allTransactions.filter((t) => (t.cabang || 'Default') === currentUser.cabang);

    const scopedDebts =
      effectiveScope === 'all_branches'
        ? debts
        : debts.filter((d) => (d.cabang || 'Default') === currentUser.cabang);

    const scopedEmployees =
      effectiveScope === 'all_branches'
        ? allEmployees
        : allEmployees.filter((e) => (e.cabang || 'Default') === currentUser.cabang);

    const cashMutations = buildCashMutations(scopedTransactions);
    const branchBalances = buildBranchBalances(
      scopedTransactions,
      scopedDebts,
      ensuredAccounts,
      currentUser.cabang
    );

    return {
      exportedAtIso: new Date().toISOString(),
      exportedBy: currentUser.username,
      scope: effectiveScope,
      activeCabang: currentUser.cabang,
      userAccounts: ensuredAccounts,
      branchBalances,
      transactions: scopedTransactions,
      cashMutations,
      debts: scopedDebts,
      employees: scopedEmployees
    };
  }, [
    isSuperadmin,
    scope,
    currentUser,
    accountWaConfig,
    fetchedAccounts,
    allTransactions,
    debts,
    allEmployees
  ]);

  const exportOptions: MySqlExportOptions = {
    databaseName,
    includeCreateDatabase,
    includeDropTables,
    includeLegacyPasswords,
    tables
  };

  const sqlOutput = useMemo(
    () => generateMySqlDump(migrationDataset, exportOptions),
    [migrationDataset, databaseName, includeCreateDatabase, includeDropTables, includeLegacyPasswords, tables]
  );

  const sqlPreviewSnippet = useMemo(() => {
    const lines = sqlOutput.split('\n');
    if (lines.length <= 140) return sqlOutput;
    return `${lines.slice(0, 140).join('\n')}\n\n-- ... (${lines.length - 140} baris lainnya akan tersimpan lengkap saat diunduh)`;
  }, [sqlOutput]);

  const formatRupiah = (val: number) => {
    const hasDecimal = val % 1 !== 0;
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: hasDecimal ? 2 : 0,
      maximumFractionDigits: 2
    }).format(val);
  };

  const triggerDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const getFileSlug = () => {
    const scopeSlug =
      migrationDataset.scope === 'all_branches'
        ? 'semua_cabang'
        : currentUser.cabang.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    return `hyperboost_mysql_${scopeSlug}_${getTodayStr()}`;
  };

  const handleDownloadSql = () => {
    const hasAnyTable = Object.values(tables).some(Boolean);
    if (!hasAnyTable) {
      onNotify('Pilih Minimal 1 Tabel', 'Centang minimal satu tabel data untuk diekspor ke MySQL.', 'warning');
      return;
    }
    const filename = `${getFileSlug()}.sql`;
    triggerDownload(sqlOutput, filename, 'application/sql;charset=utf-8');
    onNotify('File SQL Siap Migrasi', `Berhasil mengunduh ${filename} untuk diimpor ke MySQL.`, 'success');
  };

  const handleDownloadJson = () => {
    const hasAnyTable = Object.values(tables).some(Boolean);
    if (!hasAnyTable) {
      onNotify('Pilih Minimal 1 Tabel', 'Centang minimal satu tabel data untuk diekspor.', 'warning');
      return;
    }
    const jsonOutput = generateMigrationJson(migrationDataset, exportOptions);
    const filename = `${getFileSlug()}.json`;
    triggerDownload(jsonOutput, filename, 'application/json;charset=utf-8');
    onNotify('Bundle JSON Siap Migrasi', `Berhasil mengunduh ${filename} untuk skrip seeder developer.`, 'success');
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(sqlOutput);
      setCopiedSql(true);
      onNotify('SQL Disalin', 'Skrip migrasi MySQL berhasil disalin ke clipboard.', 'success');
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      onNotify('Gagal Menyalin', 'Silakan gunakan tombol Unduh .SQL untuk menyimpan file.', 'warning');
    }
  };

  const toggleTable = (key: keyof typeof tables) => {
    setTables((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const totalBranchBalance = migrationDataset.branchBalances.reduce((acc, b) => acc + b.saldoAkhir, 0);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="mysql-export-title"
            className="relative w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="p-5 sm:p-6 border-b border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200/70 dark:border-blue-800/60 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                  <Database className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 id="mysql-export-title" className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                    Export Data Akun untuk Migrasi MySQL
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Akun {currentUser.username} · {currentUser.role} · Cabang {currentUser.cabang}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleSyncLatestSnapshot()}
                  disabled={isSyncingSnapshot}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSnapshot ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">{isSyncingSnapshot ? 'Menarik...' : 'Refresh Snapshot'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup modal export MySQL"
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
              {/* 5-Item Record Summary Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Transaksi</p>
                  <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                    {migrationDataset.transactions.length} baris
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Mutasi Kas</p>
                  <p className="text-base font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-1">
                    {migrationDataset.cashMutations.length} baris
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Data Hutang</p>
                  <p className="text-base font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
                    {migrationDataset.debts.length} baris
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">User Akun</p>
                  <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                    {migrationDataset.userAccounts.length} akun
                  </p>
                </div>
                <div className="col-span-2 sm:col-span-1 p-3.5 rounded-xl bg-slate-900 dark:bg-blue-950/60 border border-slate-800 dark:border-blue-900/60 text-white">
                  <p className="text-[11px] font-semibold text-slate-300">Saldo Tercatat</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-white mt-1 truncate" title={formatRupiah(totalBranchBalance)}>
                    {formatRupiah(totalBranchBalance)}
                  </p>
                </div>
              </div>

              {/* View Switcher */}
              <div className="flex items-center justify-between gap-3 flex-wrap border-b border-slate-200/80 dark:border-slate-800 pb-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setActivePreviewTab('summary')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      activePreviewTab === 'summary'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Konfigurasi &amp; Tabel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePreviewTab('sql')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      activePreviewTab === 'sql'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    <span>Preview Skrip .SQL</span>
                  </button>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Kompatibel dengan MySQL 8.0+, MariaDB 10.6+, phpMyAdmin &amp; DBeaver
                </p>
              </div>

              {activePreviewTab === 'summary' ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Left Config Column */}
                  <div className="lg:col-span-5 space-y-4">
                    <div className="space-y-1.5">
                      <label htmlFor="mysql-db-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Nama Database Target MySQL
                      </label>
                      <input
                        id="mysql-db-name"
                        type="text"
                        value={databaseName}
                        onChange={(e) => setDatabaseName(e.target.value)}
                        placeholder="hyperboost_finance"
                        className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      />
                    </div>

                    {isSuperadmin && (
                      <div className="space-y-1.5">
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Cakupan Ekspor Data
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setScope('active_branch')}
                            className={`min-h-[38px] px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                              scope === 'active_branch'
                                ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                                : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Cabang {currentUser.cabang}
                          </button>
                          <button
                            type="button"
                            onClick={() => setScope('all_branches')}
                            className={`min-h-[38px] px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                              scope === 'all_branches'
                                ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                                : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Semua Cabang
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Opsi Pembuatan Skema SQL
                      </span>

                      <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeCreateDatabase}
                          onChange={(e) => setIncludeCreateDatabase(e.target.checked)}
                          className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 w-4 h-4"
                        />
                        <span>Sertakan CREATE DATABASE IF NOT EXISTS &amp; USE</span>
                      </label>

                      <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeDropTables}
                          onChange={(e) => setIncludeDropTables(e.target.checked)}
                          className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 w-4 h-4"
                        />
                        <span>Sertakan DROP TABLE IF EXISTS (untuk reset bersih saat import)</span>
                      </label>

                      <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeLegacyPasswords}
                          onChange={(e) => setIncludeLegacyPasswords(e.target.checked)}
                          className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 w-4 h-4"
                        />
                        <span>Sertakan password legacy akun (untuk migrasi kredensial login)</span>
                      </label>

                      {includeLegacyPasswords && (
                        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
                          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>
                            Simpan file hasil ekspor di tempat aman. Segera lakukan hash ulang (bcrypt/argon2) setelah data masuk ke MySQL.
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Tables Checklist Column */}
                  <div className="lg:col-span-7 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <Table2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        Tabel Relasional yang Diekspor
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Engine InnoDB · UTF8MB4
                      </span>
                    </div>

                    <div className="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden">
                      {[
                        {
                          key: 'transactions' as const,
                          table: 'transactions',
                          title: 'Data Transaksi',
                          desc: 'Seluruh catatan transaksi kas (id, tanggal, keterangan, jenis, nominal, cabang)',
                          count: `${migrationDataset.transactions.length} baris`
                        },
                        {
                          key: 'cashMutations' as const,
                          table: 'cash_mutations',
                          title: 'Data Mutasi Kas (Running Saldo)',
                          desc: 'Buku besar kronologis per cabang lengkap dengan debit, kredit, saldo_sebelum & saldo_sesudah',
                          count: `${migrationDataset.cashMutations.length} baris`
                        },
                        {
                          key: 'branchBalances' as const,
                          table: 'branch_balances',
                          title: 'Data Saldo Cabang',
                          desc: 'Rekap saldo akhir, total masuk, operasional, gaji, dan kewajiban hutang per cabang',
                          count: `${migrationDataset.branchBalances.length} cabang`
                        },
                        {
                          key: 'debts' as const,
                          table: 'debts',
                          title: 'Data Hutang',
                          desc: 'Daftar pinjaman modal, pemberi pinjaman, nominal terbayar, sisa hutang & status lunas',
                          count: `${migrationDataset.debts.length} baris`
                        },
                        {
                          key: 'userAccounts' as const,
                          table: 'user_accounts',
                          title: 'Data User Akun',
                          desc: 'Akun pengguna, role akses, cabang penempatan & konfigurasi notifikasi WhatsApp',
                          count: `${migrationDataset.userAccounts.length} akun`
                        },
                        {
                          key: 'employees' as const,
                          table: 'employees',
                          title: 'Data Karyawan & Gaji (Pelengkap)',
                          desc: 'Daftar staf cabang beserta gaji pokok dan komisi tetap',
                          count: `${migrationDataset.employees.length} staf`
                        }
                      ].map((item) => (
                        <label
                          key={item.key}
                          className="flex items-start justify-between gap-3 p-3.5 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-950/60 transition-colors cursor-pointer"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={tables[item.key]}
                              onChange={() => toggleTable(item.key)}
                              className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 w-4 h-4 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                  {item.title}
                                </span>
                                <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                                  {item.table}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                                {item.desc}
                              </p>
                            </div>
                          </div>
                          <span className="text-[11px] font-mono font-semibold tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                            {item.count}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Pratinjau Skrip SQL ({sqlOutput.split('\n').length} baris total)
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopySql()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                    >
                      {copiedSql ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedSql ? 'Tersalin' : 'Salin Semua SQL'}</span>
                    </button>
                  </div>
                  <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-[11px] leading-relaxed overflow-x-auto max-h-[340px] border border-slate-800">
                    {sqlPreviewSnippet}
                  </pre>
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="p-4 sm:p-5 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Developer dapat langsung mengimpor file <strong>.sql</strong> lewat phpMyAdmin, MySQL Workbench, atau CLI: <code className="font-mono text-slate-700 dark:text-slate-300">mysql -u root -p &lt; file.sql</code>
              </p>

              <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopySql()}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                >
                  {copiedSql ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedSql ? 'Tersalin' : 'Salin SQL'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <FileJson className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>Unduh .JSON</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadSql}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer shadow-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh .SQL MySQL</span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
