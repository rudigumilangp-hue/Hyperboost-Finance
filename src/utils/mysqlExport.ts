import { AccountWaConfig, Employee, Transaction, TransactionJenis, UserAccount } from '../types';
import { getTodayStr, normalizeDate } from '../utils';
import type { Debt } from '../components/DebtManagement';

export interface ExportableUserAccount extends UserAccount {
  password?: string;
  waConfig?: AccountWaConfig | null;
}

export interface CashMutationRow {
  mutationSeq: number;
  transactionLegacyId: string;
  tanggal: string;
  cabang: string;
  jenis: TransactionJenis;
  keterangan: string;
  debitMasuk: number;
  kreditKeluar: number;
  saldoSebelum: number;
  saldoSesudah: number;
}

export interface BranchBalanceRow {
  cabang: string;
  totalMasuk: number;
  totalKeluarOperasional: number;
  totalGajiKaryawan: number;
  totalKeluarAll: number;
  saldoAkhir: number;
  totalTransaksi: number;
  totalHutang: number;
  totalHutangTerbayar: number;
  sisaHutangAktif: number;
  snapshotDate: string;
}

export interface MigrationDataset {
  exportedAtIso: string;
  exportedBy: string;
  scope: 'active_branch' | 'all_branches';
  activeCabang: string;
  userAccounts: ExportableUserAccount[];
  branchBalances: BranchBalanceRow[];
  transactions: Transaction[];
  cashMutations: CashMutationRow[];
  debts: Debt[];
  employees: Employee[];
}

export interface MySqlExportOptions {
  databaseName: string;
  includeCreateDatabase: boolean;
  includeDropTables: boolean;
  includeLegacyPasswords: boolean;
  tables: {
    userAccounts: boolean;
    branchBalances: boolean;
    transactions: boolean;
    cashMutations: boolean;
    debts: boolean;
    employees: boolean;
  };
}

function formatSqlDateTimeNow(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function sqlDate(raw: string): string {
  const norm = normalizeDate(raw);
  if (/^\d{4}-\d{2}-\d{2}$/.test(norm)) {
    return norm;
  }
  return getTodayStr();
}

function sqlStr(value: string | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  const escaped = String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\0/g, '\\0')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\x1a/g, '\\Z')
    .replace(/'/g, "''");
  return `'${escaped}'`;
}

function sqlIdent(name: string): string {
  return `\`${name.replace(/[^a-zA-Z0-9_]/g, '_')}\``;
}

function sqlDecimal(num: number): string {
  const val = Number(num);
  return Number.isFinite(val) ? val.toFixed(2) : '0.00';
}

function sqlBool(val?: boolean): string {
  return val ? '1' : '0';
}

export function buildCashMutations(transactions: Transaction[]): CashMutationRow[] {
  // Group chronologically by branch so running balance matches each branch's exact ledger
  const byBranch = new Map<string, Array<{ trx: Transaction; originalIdx: number; normDate: string }>>();

  transactions.forEach((trx, idx) => {
    const cabang = (trx.cabang || 'Default').trim() || 'Default';
    const list = byBranch.get(cabang) || [];
    list.push({
      trx,
      originalIdx: idx,
      normDate: sqlDate(trx.tanggal)
    });
    byBranch.set(cabang, list);
  });

  const mutations: CashMutationRow[] = [];

  Array.from(byBranch.keys())
    .sort((a, b) => a.localeCompare(b))
    .forEach((cabang) => {
      const items = (byBranch.get(cabang) || []).sort((a, b) => {
        if (a.normDate !== b.normDate) return a.normDate.localeCompare(b.normDate);
        return a.originalIdx - b.originalIdx;
      });

      let runningBalance = 0;
      items.forEach((item, seqIdx) => {
        const nominal = Number(item.trx.nominal) || 0;
        const isMasuk = item.trx.jenis === 'Masuk';
        const debitMasuk = isMasuk ? nominal : 0;
        const kreditKeluar = isMasuk ? 0 : nominal;
        const saldoSebelum = runningBalance;
        const saldoSesudah = runningBalance + debitMasuk - kreditKeluar;
        runningBalance = saldoSesudah;

        mutations.push({
          mutationSeq: seqIdx + 1,
          transactionLegacyId: item.trx.id || '',
          tanggal: item.normDate,
          cabang,
          jenis: item.trx.jenis,
          keterangan: item.trx.ket || '',
          debitMasuk,
          kreditKeluar,
          saldoSebelum,
          saldoSesudah
        });
      });
    });

  return mutations;
}

export function buildBranchBalances(
  transactions: Transaction[],
  debts: Debt[],
  userAccounts: ExportableUserAccount[],
  activeCabang: string
): BranchBalanceRow[] {
  const branchSet = new Set<string>();
  if (activeCabang) branchSet.add(activeCabang);
  transactions.forEach((t) => {
    if (t.cabang) branchSet.add(t.cabang);
  });
  debts.forEach((d) => {
    if (d.cabang) branchSet.add(d.cabang);
  });
  userAccounts.forEach((u) => {
    if (u.cabang) branchSet.add(u.cabang);
  });

  const today = getTodayStr();
  return Array.from(branchSet)
    .sort((a, b) => a.localeCompare(b))
    .map((cabang) => {
      const branchTrxs = transactions.filter((t) => (t.cabang || 'Default') === cabang);
      const branchDebts = debts.filter((d) => (d.cabang || 'Default') === cabang);

      let totalMasuk = 0;
      let totalKeluarOperasional = 0;
      let totalGajiKaryawan = 0;

      branchTrxs.forEach((t) => {
        const nom = Number(t.nominal) || 0;
        if (t.jenis === 'Masuk') {
          totalMasuk += nom;
        } else if (t.jenis === 'Gaji Karyawan') {
          totalGajiKaryawan += nom;
        } else {
          totalKeluarOperasional += nom;
        }
      });

      const totalKeluarAll = totalKeluarOperasional + totalGajiKaryawan;
      const saldoAkhir = totalMasuk - totalKeluarAll;
      const totalHutang = branchDebts.reduce((acc, d) => acc + (Number(d.jumlah) || 0), 0);
      const totalHutangTerbayar = branchDebts.reduce((acc, d) => acc + (Number(d.terbayar) || 0), 0);
      const sisaHutangAktif = Math.max(0, totalHutang - totalHutangTerbayar);

      return {
        cabang,
        totalMasuk,
        totalKeluarOperasional,
        totalGajiKaryawan,
        totalKeluarAll,
        saldoAkhir,
        totalTransaksi: branchTrxs.length,
        totalHutang,
        totalHutangTerbayar,
        sisaHutangAktif,
        snapshotDate: today
      };
    });
}

function buildBatchedInserts(tableName: string, columns: string[], rows: string[][]): string[] {
  if (rows.length === 0) {
    return [`-- Tidak ada baris data untuk tabel \`${tableName}\``];
  }
  const colList = columns.map(sqlIdent).join(', ');
  const statements: string[] = [];
  const CHUNK_SIZE = 100;

  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const slice = rows.slice(i, i + CHUNK_SIZE);
    const valuesBlock = slice.map((vals) => `  (${vals.join(', ')})`).join(',\n');
    statements.push(`INSERT INTO ${sqlIdent(tableName)} (${colList}) VALUES\n${valuesBlock};`);
  }
  return statements;
}

export function generateMySqlDump(dataset: MigrationDataset, options: MySqlExportOptions): string {
  const dbName = options.databaseName.replace(/[^a-zA-Z0-9_]/g, '_') || 'hyperboost_finance';
  const exportedAtSql = formatSqlDateTimeNow();
  const lines: string[] = [];

  lines.push('-- ============================================================================');
  lines.push('-- HYPERBOOST Finance - MySQL Migration Dump');
  lines.push(`-- Diekspor pada   : ${dataset.exportedAtIso}`);
  lines.push(`-- Diekspor oleh   : ${dataset.exportedBy} (Cabang: ${dataset.activeCabang})`);
  lines.push(`-- Cakupan Data    : ${dataset.scope === 'all_branches' ? 'Semua Cabang' : `Cabang ${dataset.activeCabang}`}`);
  lines.push('-- Target Engine   : MySQL 8.0+ / MariaDB 10.6+ (InnoDB, utf8mb4_unicode_ci)');
  lines.push('-- ============================================================================');
  lines.push('');
  lines.push('SET NAMES utf8mb4;');
  lines.push('SET TIME_ZONE = \'+07:00\';');
  lines.push('SET FOREIGN_KEY_CHECKS = 0;');
  lines.push('SET SQL_MODE = \'NO_AUTO_VALUE_ON_ZERO\';');
  lines.push('');

  if (options.includeCreateDatabase) {
    lines.push(`CREATE DATABASE IF NOT EXISTS ${sqlIdent(dbName)}`);
    lines.push('  CHARACTER SET utf8mb4');
    lines.push('  COLLATE utf8mb4_unicode_ci;');
    lines.push(`USE ${sqlIdent(dbName)};`);
    lines.push('');
  }

  // 1. DATA USER AKUN
  if (options.tables.userAccounts) {
    lines.push('-- ----------------------------------------------------------------------------');
    lines.push('-- 1. Tabel Data User Akun (`user_accounts`)');
    lines.push('-- Catatan: Disarankan melakukan hashing ulang `password_legacy` (bcrypt/argon2)');
    lines.push('--          saat user login pertama kali di sistem MySQL baru.');
    lines.push('-- ----------------------------------------------------------------------------');
    if (options.includeDropTables) {
      lines.push('DROP TABLE IF EXISTS `user_accounts`;');
    }
    lines.push('CREATE TABLE IF NOT EXISTS `user_accounts` (');
    lines.push('  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,');
    lines.push('  `account_key` VARCHAR(160) NOT NULL,');
    lines.push('  `username` VARCHAR(100) NOT NULL,');
    lines.push('  `password_legacy` VARCHAR(255) NULL COMMENT \'Kosong jika tidak diekspor; migrasikan ke hash\',');
    lines.push('  `role` VARCHAR(60) NOT NULL DEFAULT \'User\',');
    lines.push('  `cabang` VARCHAR(100) NOT NULL DEFAULT \'Default\',');
    lines.push('  `default_wa_receiver` VARCHAR(120) NULL,');
    lines.push('  `wa_config_json` JSON NULL,');
    lines.push('  `exported_at` DATETIME NOT NULL,');
    lines.push('  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,');
    lines.push('  PRIMARY KEY (`id`),');
    lines.push('  UNIQUE KEY `uq_user_accounts_key` (`account_key`),');
    lines.push('  KEY `idx_user_accounts_cabang` (`cabang`)');
    lines.push(') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;');
    lines.push('');

    const rows = dataset.userAccounts.map((acc) => {
      const accountKey = `${acc.username}::${acc.cabang}`.toLowerCase();
      const passwordVal = options.includeLegacyPasswords ? sqlStr(acc.password || null) : 'NULL';
      const waCfgVal = acc.waConfig ? sqlStr(JSON.stringify(acc.waConfig)) : 'NULL';
      return [
        sqlStr(accountKey),
        sqlStr(acc.username),
        passwordVal,
        sqlStr(acc.role || 'User'),
        sqlStr(acc.cabang || 'Default'),
        sqlStr(acc.defaultWaReceiver || null),
        waCfgVal,
        sqlStr(exportedAtSql)
      ];
    });

    lines.push(
      ...buildBatchedInserts(
        'user_accounts',
        [
          'account_key',
          'username',
          'password_legacy',
          'role',
          'cabang',
          'default_wa_receiver',
          'wa_config_json',
          'exported_at'
        ],
        rows
      )
    );
    lines.push('');
  }

  // 2. DATA SALDO
  if (options.tables.branchBalances) {
    lines.push('-- ----------------------------------------------------------------------------');
    lines.push('-- 2. Tabel Data Saldo Cabang (`branch_balances`)');
    lines.push('-- ----------------------------------------------------------------------------');
    if (options.includeDropTables) {
      lines.push('DROP TABLE IF EXISTS `branch_balances`;');
    }
    lines.push('CREATE TABLE IF NOT EXISTS `branch_balances` (');
    lines.push('  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,');
    lines.push('  `cabang` VARCHAR(100) NOT NULL,');
    lines.push('  `total_masuk` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `total_keluar_operasional` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `total_gaji_karyawan` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `total_keluar_all` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `saldo_akhir` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `total_transaksi` INT UNSIGNED NOT NULL DEFAULT 0,');
    lines.push('  `total_hutang` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `total_hutang_terbayar` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `sisa_hutang_aktif` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `snapshot_date` DATE NOT NULL,');
    lines.push('  `exported_at` DATETIME NOT NULL,');
    lines.push('  PRIMARY KEY (`id`),');
    lines.push('  UNIQUE KEY `uq_branch_balances_cabang` (`cabang`)');
    lines.push(') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;');
    lines.push('');

    const rows = dataset.branchBalances.map((b) => [
      sqlStr(b.cabang),
      sqlDecimal(b.totalMasuk),
      sqlDecimal(b.totalKeluarOperasional),
      sqlDecimal(b.totalGajiKaryawan),
      sqlDecimal(b.totalKeluarAll),
      sqlDecimal(b.saldoAkhir),
      String(Math.max(0, Math.floor(b.totalTransaksi))),
      sqlDecimal(b.totalHutang),
      sqlDecimal(b.totalHutangTerbayar),
      sqlDecimal(b.sisaHutangAktif),
      sqlStr(b.snapshotDate),
      sqlStr(exportedAtSql)
    ]);

    lines.push(
      ...buildBatchedInserts(
        'branch_balances',
        [
          'cabang',
          'total_masuk',
          'total_keluar_operasional',
          'total_gaji_karyawan',
          'total_keluar_all',
          'saldo_akhir',
          'total_transaksi',
          'total_hutang',
          'total_hutang_terbayar',
          'sisa_hutang_aktif',
          'snapshot_date',
          'exported_at'
        ],
        rows
      )
    );
    lines.push('');
  }

  // 3. DATA TRANSAKSI
  if (options.tables.transactions) {
    lines.push('-- ----------------------------------------------------------------------------');
    lines.push('-- 3. Tabel Data Transaksi (`transactions`)');
    lines.push('-- ----------------------------------------------------------------------------');
    if (options.includeDropTables) {
      lines.push('DROP TABLE IF EXISTS `transactions`;');
    }
    lines.push('CREATE TABLE IF NOT EXISTS `transactions` (');
    lines.push('  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,');
    lines.push('  `legacy_id` VARCHAR(100) NULL,');
    lines.push('  `tanggal` DATE NOT NULL,');
    lines.push('  `keterangan` TEXT NOT NULL,');
    lines.push('  `jenis` ENUM(\'Masuk\', \'Keluar\', \'Gaji Karyawan\', \'Kirim Token Listrik PLN\') NOT NULL,');
    lines.push('  `nominal` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `cabang` VARCHAR(100) NOT NULL DEFAULT \'Default\',');
    lines.push('  `is_encrypted` TINYINT(1) NOT NULL DEFAULT 0,');
    lines.push('  `exported_at` DATETIME NOT NULL,');
    lines.push('  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,');
    lines.push('  PRIMARY KEY (`id`),');
    lines.push('  KEY `idx_transactions_legacy_id` (`legacy_id`),');
    lines.push('  KEY `idx_transactions_cabang_tanggal` (`cabang`, `tanggal`),');
    lines.push('  KEY `idx_transactions_jenis` (`jenis`)');
    lines.push(') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;');
    lines.push('');

    const rows = dataset.transactions.map((t) => {
      const jenisVal =
        t.jenis === 'Masuk' ||
        t.jenis === 'Keluar' ||
        t.jenis === 'Gaji Karyawan' ||
        t.jenis === 'Kirim Token Listrik PLN'
          ? t.jenis
          : 'Keluar';
      return [
        sqlStr(t.id || null),
        sqlStr(sqlDate(t.tanggal)),
        sqlStr(t.ket || ''),
        sqlStr(jenisVal),
        sqlDecimal(Number(t.nominal) || 0),
        sqlStr(t.cabang || 'Default'),
        sqlBool(t.isEncrypted),
        sqlStr(exportedAtSql)
      ];
    });

    lines.push(
      ...buildBatchedInserts(
        'transactions',
        ['legacy_id', 'tanggal', 'keterangan', 'jenis', 'nominal', 'cabang', 'is_encrypted', 'exported_at'],
        rows
      )
    );
    lines.push('');
  }

  // 4. DATA MUTASI (LEDGER KRONOLOGIS + RUNNING SALDO)
  if (options.tables.cashMutations) {
    lines.push('-- ----------------------------------------------------------------------------');
    lines.push('-- 4. Tabel Data Mutasi Kas Kronologis (`cash_mutations`)');
    lines.push('-- Berisi debit, kredit, saldo_sebelum, dan saldo_sesudah per cabang');
    lines.push('-- ----------------------------------------------------------------------------');
    if (options.includeDropTables) {
      lines.push('DROP TABLE IF EXISTS `cash_mutations`;');
    }
    lines.push('CREATE TABLE IF NOT EXISTS `cash_mutations` (');
    lines.push('  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,');
    lines.push('  `mutation_seq` INT UNSIGNED NOT NULL,');
    lines.push('  `transaction_legacy_id` VARCHAR(100) NULL,');
    lines.push('  `tanggal` DATE NOT NULL,');
    lines.push('  `cabang` VARCHAR(100) NOT NULL DEFAULT \'Default\',');
    lines.push('  `jenis` ENUM(\'Masuk\', \'Keluar\', \'Gaji Karyawan\', \'Kirim Token Listrik PLN\') NOT NULL,');
    lines.push('  `keterangan` TEXT NOT NULL,');
    lines.push('  `debit_masuk` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `kredit_keluar` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `saldo_sebelum` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `saldo_sesudah` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `exported_at` DATETIME NOT NULL,');
    lines.push('  PRIMARY KEY (`id`),');
    lines.push('  KEY `idx_cash_mutations_cabang_seq` (`cabang`, `mutation_seq`),');
    lines.push('  KEY `idx_cash_mutations_tanggal` (`tanggal`)');
    lines.push(') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;');
    lines.push('');

    const rows = dataset.cashMutations.map((m) => [
      String(m.mutationSeq),
      sqlStr(m.transactionLegacyId || null),
      sqlStr(m.tanggal),
      sqlStr(m.cabang),
      sqlStr(m.jenis),
      sqlStr(m.keterangan),
      sqlDecimal(m.debitMasuk),
      sqlDecimal(m.kreditKeluar),
      sqlDecimal(m.saldoSebelum),
      sqlDecimal(m.saldoSesudah),
      sqlStr(exportedAtSql)
    ]);

    lines.push(
      ...buildBatchedInserts(
        'cash_mutations',
        [
          'mutation_seq',
          'transaction_legacy_id',
          'tanggal',
          'cabang',
          'jenis',
          'keterangan',
          'debit_masuk',
          'kredit_keluar',
          'saldo_sebelum',
          'saldo_sesudah',
          'exported_at'
        ],
        rows
      )
    );
    lines.push('');
  }

  // 5. DATA HUTANG
  if (options.tables.debts) {
    lines.push('-- ----------------------------------------------------------------------------');
    lines.push('-- 5. Tabel Data Hutang (`debts`)');
    lines.push('-- ----------------------------------------------------------------------------');
    if (options.includeDropTables) {
      lines.push('DROP TABLE IF EXISTS `debts`;');
    }
    lines.push('CREATE TABLE IF NOT EXISTS `debts` (');
    lines.push('  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,');
    lines.push('  `legacy_id` VARCHAR(100) NULL,');
    lines.push('  `tanggal` DATE NOT NULL,');
    lines.push('  `pemberi_pinjaman` VARCHAR(255) NOT NULL,');
    lines.push('  `keterangan` TEXT NULL,');
    lines.push('  `jumlah_pokok` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `terbayar` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `sisa_hutang` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `status` ENUM(\'Belum Lunas\', \'Sebagian\', \'Lunas\') NOT NULL DEFAULT \'Belum Lunas\',');
    lines.push('  `cabang` VARCHAR(100) NOT NULL DEFAULT \'Default\',');
    lines.push('  `exported_at` DATETIME NOT NULL,');
    lines.push('  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,');
    lines.push('  PRIMARY KEY (`id`),');
    lines.push('  KEY `idx_debts_legacy_id` (`legacy_id`),');
    lines.push('  KEY `idx_debts_cabang_status` (`cabang`, `status`)');
    lines.push(') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;');
    lines.push('');

    const rows = dataset.debts.map((d) => {
      const jumlah = Number(d.jumlah) || 0;
      const terbayar = Number(d.terbayar) || 0;
      const sisa = Math.max(0, jumlah - terbayar);
      const status = sisa <= 0 ? 'Lunas' : terbayar > 0 ? 'Sebagian' : 'Belum Lunas';
      return [
        sqlStr(d.id || null),
        sqlStr(sqlDate(d.tanggal)),
        sqlStr(d.pemberiPinjaman || ''),
        sqlStr(d.keterangan || ''),
        sqlDecimal(jumlah),
        sqlDecimal(terbayar),
        sqlDecimal(sisa),
        sqlStr(status),
        sqlStr(d.cabang || 'Default'),
        sqlStr(exportedAtSql)
      ];
    });

    lines.push(
      ...buildBatchedInserts(
        'debts',
        [
          'legacy_id',
          'tanggal',
          'pemberi_pinjaman',
          'keterangan',
          'jumlah_pokok',
          'terbayar',
          'sisa_hutang',
          'status',
          'cabang',
          'exported_at'
        ],
        rows
      )
    );
    lines.push('');
  }

  // 6. DATA KARYAWAN / STAF (OPSIONAL PENDUKUNG)
  if (options.tables.employees) {
    lines.push('-- ----------------------------------------------------------------------------');
    lines.push('-- 6. Tabel Data Karyawan / Staf (`employees`)');
    lines.push('-- ----------------------------------------------------------------------------');
    if (options.includeDropTables) {
      lines.push('DROP TABLE IF EXISTS `employees`;');
    }
    lines.push('CREATE TABLE IF NOT EXISTS `employees` (');
    lines.push('  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,');
    lines.push('  `nama` VARCHAR(160) NOT NULL,');
    lines.push('  `jabatan` VARCHAR(120) NOT NULL DEFAULT \'\',');
    lines.push('  `no_wa` VARCHAR(40) NULL,');
    lines.push('  `gapok` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `komisi` DECIMAL(18,2) NOT NULL DEFAULT 0.00,');
    lines.push('  `cabang` VARCHAR(100) NOT NULL DEFAULT \'Default\',');
    lines.push('  `is_encrypted` TINYINT(1) NOT NULL DEFAULT 0,');
    lines.push('  `exported_at` DATETIME NOT NULL,');
    lines.push('  PRIMARY KEY (`id`),');
    lines.push('  KEY `idx_employees_cabang` (`cabang`)');
    lines.push(') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;');
    lines.push('');

    const rows = dataset.employees.map((e) => [
      sqlStr(e.nama || ''),
      sqlStr(e.jabatan || ''),
      e.noWa ? sqlStr(e.noWa) : 'NULL',
      sqlDecimal(Number(e.gapok) || 0),
      sqlDecimal(Number(e.komisi) || 0),
      sqlStr(e.cabang || 'Default'),
      sqlBool(e.isEncrypted),
      sqlStr(exportedAtSql)
    ]);

    lines.push(
      ...buildBatchedInserts(
        'employees',
        ['nama', 'jabatan', 'no_wa', 'gapok', 'komisi', 'cabang', 'is_encrypted', 'exported_at'],
        rows
      )
    );
    lines.push('');
  }

  lines.push('SET FOREIGN_KEY_CHECKS = 1;');
  lines.push('-- Selesai: Export Migrasi MySQL HYPERBOOST Finance');
  return lines.join('\n');
}

export function generateMigrationJson(dataset: MigrationDataset, options: MySqlExportOptions): string {
  const bundle: Record<string, unknown> = {
    schemaVersion: '1.0.0',
    targetEngine: 'mysql',
    exportedAt: dataset.exportedAtIso,
    exportedBy: dataset.exportedBy,
    scope: dataset.scope,
    activeCabang: dataset.activeCabang,
    databaseName: options.databaseName.replace(/[^a-zA-Z0-9_]/g, '_') || 'hyperboost_finance',
    summary: {
      userAccounts: options.tables.userAccounts ? dataset.userAccounts.length : 0,
      branchBalances: options.tables.branchBalances ? dataset.branchBalances.length : 0,
      transactions: options.tables.transactions ? dataset.transactions.length : 0,
      cashMutations: options.tables.cashMutations ? dataset.cashMutations.length : 0,
      debts: options.tables.debts ? dataset.debts.length : 0,
      employees: options.tables.employees ? dataset.employees.length : 0
    }
  };

  if (options.tables.userAccounts) {
    bundle.userAccounts = dataset.userAccounts.map((u) => ({
      accountKey: `${u.username}::${u.cabang}`.toLowerCase(),
      username: u.username,
      passwordLegacy: options.includeLegacyPasswords ? u.password || null : null,
      role: u.role,
      cabang: u.cabang,
      defaultWaReceiver: u.defaultWaReceiver || null,
      waConfig: u.waConfig || null
    }));
  }

  if (options.tables.branchBalances) {
    bundle.branchBalances = dataset.branchBalances;
  }

  if (options.tables.transactions) {
    bundle.transactions = dataset.transactions.map((t) => ({
      legacyId: t.id || null,
      tanggal: sqlDate(t.tanggal),
      keterangan: t.ket,
      jenis: t.jenis,
      nominal: Number(t.nominal) || 0,
      cabang: t.cabang,
      isEncrypted: Boolean(t.isEncrypted)
    }));
  }

  if (options.tables.cashMutations) {
    bundle.cashMutations = dataset.cashMutations;
  }

  if (options.tables.debts) {
    bundle.debts = dataset.debts.map((d) => {
      const jumlah = Number(d.jumlah) || 0;
      const terbayar = Number(d.terbayar) || 0;
      const sisa = Math.max(0, jumlah - terbayar);
      return {
        legacyId: d.id,
        tanggal: sqlDate(d.tanggal),
        pemberiPinjaman: d.pemberiPinjaman,
        keterangan: d.keterangan,
        jumlahPokok: jumlah,
        terbayar,
        sisaHutang: sisa,
        status: sisa <= 0 ? 'Lunas' : terbayar > 0 ? 'Sebagian' : 'Belum Lunas',
        cabang: d.cabang
      };
    });
  }

  if (options.tables.employees) {
    bundle.employees = dataset.employees;
  }

  return JSON.stringify(bundle, null, 2);
}
