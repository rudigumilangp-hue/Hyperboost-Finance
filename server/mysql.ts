import crypto from 'crypto';
import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import mysql, { Pool, PoolConnection, PoolOptions, RowDataPacket } from 'mysql2/promise';

const require = createRequire(import.meta.url);

let cachedSupportsAllowPublicKeyRetrieval: boolean | null = null;

function supportsAllowPublicKeyRetrievalOption(): boolean {
  if (cachedSupportsAllowPublicKeyRetrieval !== null) {
    return cachedSupportsAllowPublicKeyRetrieval;
  }
  try {
    const pkgDir = path.dirname(require.resolve('mysql2/package.json'));
    const configFile = path.join(pkgDir, 'lib', 'connection_config.js');
    const pluginFile = path.join(pkgDir, 'lib', 'auth_plugins', 'caching_sha2_password.js');
    const hasInConfig =
      fs.existsSync(configFile) && fs.readFileSync(configFile, 'utf8').includes('allowPublicKeyRetrieval');
    const hasInPlugin =
      fs.existsSync(pluginFile) && fs.readFileSync(pluginFile, 'utf8').includes('allowPublicKeyRetrieval');
    cachedSupportsAllowPublicKeyRetrieval = hasInConfig || hasInPlugin;
  } catch {
    cachedSupportsAllowPublicKeyRetrieval = false;
  }
  return cachedSupportsAllowPublicKeyRetrieval;
}

function isLoopbackHost(host: string): boolean {
  const normalized = String(host || '').trim().toLowerCase();
  return normalized === '127.0.0.1' || normalized === 'localhost' || normalized === '::1' || normalized === '[::1]';
}

export interface DbConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  socketPath?: string;
  sslEnabled?: boolean;
  sslRejectUnauthorized?: boolean;
  allowPublicKeyRetrieval?: boolean;
}

export interface DbUserRow extends RowDataPacket {
  id: number;
  account_key: string;
  username: string;
  password_legacy: string | null;
  password_hash: string | null;
  role: string;
  cabang: string;
  default_wa_receiver: string | null;
  avatar_gender: string | null;
  wa_config_json: unknown;
  permissions_json: unknown;
  is_active: number | boolean | null;
  last_login_at: string | null;
}

let pool: Pool | null = null;
let poolConfigSignature = '';
let schemaInitialized = false;
let schemaInitPromise: Promise<void> | null = null;

function normalizeDbHostAndPort(rawHost: string, rawPortEnv?: string): { host: string; port: number } {
  const portEnv = Number(rawPortEnv || 3306);
  let port = Number.isFinite(portEnv) && portEnv > 0 ? portEnv : 3306;
  let cleaned = String(rawHost || '').trim();

  if (!cleaned) {
    return { host: '', port };
  }

  // Strip accidental URL schemes (e.g. https://, https:, http://, http:, mysql://)
  cleaned = cleaned.replace(/^(?:https?|mysql):(?:\/\/)?/i, '');
  // Strip any leading slashes or credentials if pasted
  cleaned = cleaned.replace(/^\/+/, '');
  if (cleaned.includes('@')) {
    cleaned = cleaned.split('@').pop() || '';
  }
  // Strip path/query/hash (e.g. hyperboost.my.id/keuangan -> hyperboost.my.id)
  cleaned = cleaned.split(/[/?#]/)[0].trim();

  // Extract optional :port suffix (e.g. hyperboost.my.id:3306)
  const colonIdx = cleaned.lastIndexOf(':');
  if (colonIdx > 0 && !cleaned.includes(']')) {
    const maybePort = Number(cleaned.slice(colonIdx + 1));
    if (Number.isFinite(maybePort) && maybePort > 0 && maybePort <= 65535) {
      port = maybePort;
      cleaned = cleaned.slice(0, colonIdx).trim();
    }
  }

  return { host: cleaned, port };
}

export function getDbConfig(): DbConfig {
  const { host, port } = normalizeDbHostAndPort(process.env.DB_HOST || '', process.env.DB_PORT);
  const user = (process.env.DB_USER || '').trim();
  const password = process.env.DB_PASSWORD || '';
  const database = (process.env.DB_NAME || 'hyperboost_finance').trim() || 'hyperboost_finance';
  const socketPath = (process.env.DB_SOCKET_PATH || '').trim() || undefined;

  const rawSsl = String(process.env.DB_SSL || '').trim().toLowerCase();
  const sslEnabled = rawSsl === 'true' || rawSsl === '1';
  const rawRejectUnauthorized = String(process.env.DB_SSL_REJECT_UNAUTHORIZED || '').trim().toLowerCase();
  const sslRejectUnauthorized = rawRejectUnauthorized !== 'false' && rawRejectUnauthorized !== '0';

  const rawAllowPk = String(process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL || '').trim().toLowerCase();
  const allowPublicKeyRetrieval =
    rawAllowPk === 'true' || rawAllowPk === '1'
      ? true
      : rawAllowPk === 'false' || rawAllowPk === '0'
        ? false
        : isLoopbackHost(host);

  return {
    host,
    port,
    user,
    password,
    database,
    socketPath,
    sslEnabled,
    sslRejectUnauthorized,
    allowPublicKeyRetrieval
  };
}

export function isMysqlConfigured(): boolean {
  const cfg = getDbConfig();
  return Boolean((cfg.host || cfg.socketPath) && cfg.user && cfg.database);
}

export function getMysqlPool(): Pool {
  const cfg = getDbConfig();
  if ((!cfg.host && !cfg.socketPath) || !cfg.user || !cfg.database) {
    throw new Error(
      'Konfigurasi database MySQL belum diisi di file .env (DB_HOST, DB_USER, DB_PASSWORD, DB_NAME).'
    );
  }

  const sig = `${cfg.host}:${cfg.port}:${cfg.socketPath || ''}:${cfg.user}:${cfg.database}:${cfg.sslEnabled ? 'ssl' : 'plain'}:${cfg.allowPublicKeyRetrieval ? 'pk' : 'nopk'}`;
  if (!pool || poolConfigSignature !== sig) {
    const poolOptions: PoolOptions & { allowPublicKeyRetrieval?: boolean } = {
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      connectTimeout: 8000,
      charset: 'utf8mb4',
      dateStrings: true,
      timezone: '+07:00'
    };

    if (cfg.socketPath) {
      poolOptions.socketPath = cfg.socketPath;
    }

    if (cfg.sslEnabled) {
      poolOptions.ssl = {
        rejectUnauthorized: cfg.sslRejectUnauthorized !== false
      };
    } else if (!cfg.socketPath && cfg.allowPublicKeyRetrieval && supportsAllowPublicKeyRetrievalOption()) {
      poolOptions.allowPublicKeyRetrieval = true;
    }

    pool = mysql.createPool(poolOptions);
    poolConfigSignature = sig;
    schemaInitialized = false;
    schemaInitPromise = null;
  }

  return pool;
}

async function columnExists(conn: PoolConnection, tableName: string, columnName: string): Promise<boolean> {
  const [rows] = await conn.execute<RowDataPacket[]>(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [tableName, columnName]
  );
  return rows.length > 0;
}

export async function ensureMysqlSchema(): Promise<void> {
  if (schemaInitialized) return;
  if (schemaInitPromise) return schemaInitPromise;

  schemaInitPromise = (async () => {
    const db = getMysqlPool();
    const conn = await db.getConnection();
    try {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`user_accounts\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`account_key\` VARCHAR(160) NOT NULL,
          \`username\` VARCHAR(100) NOT NULL,
          \`password_legacy\` VARCHAR(255) NULL,
          \`password_hash\` VARCHAR(255) NULL,
          \`role\` VARCHAR(60) NOT NULL DEFAULT 'User',
          \`cabang\` VARCHAR(100) NOT NULL DEFAULT 'Default',
          \`default_wa_receiver\` VARCHAR(120) NULL,
          \`wa_config_json\` JSON NULL,
          \`exported_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`uq_user_accounts_key\` (\`account_key\`),
          KEY \`idx_user_accounts_cabang\` (\`cabang\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      if (!(await columnExists(conn, 'user_accounts', 'password_hash'))) {
        await conn.query(
          `ALTER TABLE \`user_accounts\` ADD COLUMN \`password_hash\` VARCHAR(255) NULL AFTER \`password_legacy\``
        );
      }
      if (!(await columnExists(conn, 'user_accounts', 'permissions_json'))) {
        await conn.query(
          `ALTER TABLE \`user_accounts\` ADD COLUMN \`permissions_json\` JSON NULL AFTER \`wa_config_json\``
        );
      }
      if (!(await columnExists(conn, 'user_accounts', 'is_active'))) {
        await conn.query(
          `ALTER TABLE \`user_accounts\` ADD COLUMN \`is_active\` TINYINT(1) NOT NULL DEFAULT 1 AFTER \`permissions_json\``
        );
      }
      if (!(await columnExists(conn, 'user_accounts', 'last_login_at'))) {
        await conn.query(
          `ALTER TABLE \`user_accounts\` ADD COLUMN \`last_login_at\` DATETIME NULL AFTER \`is_active\``
        );
      }
      if (!(await columnExists(conn, 'user_accounts', 'avatar_gender'))) {
        await conn.query(
          `ALTER TABLE \`user_accounts\` ADD COLUMN \`avatar_gender\` VARCHAR(40) NULL AFTER \`default_wa_receiver\``
        );
      }

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`branch_balances\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`cabang\` VARCHAR(100) NOT NULL,
          \`total_masuk\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`total_keluar_operasional\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`total_gaji_karyawan\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`total_keluar_all\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`saldo_akhir\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`total_transaksi\` INT UNSIGNED NOT NULL DEFAULT 0,
          \`total_hutang\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`total_hutang_terbayar\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`sisa_hutang_aktif\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`snapshot_date\` DATE NOT NULL,
          \`exported_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`uq_branch_balances_cabang\` (\`cabang\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`transactions\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`legacy_id\` VARCHAR(100) NULL,
          \`tanggal\` DATE NOT NULL,
          \`keterangan\` TEXT NOT NULL,
          \`jenis\` ENUM('Masuk', 'Keluar', 'Gaji Karyawan', 'Kirim Token Listrik PLN') NOT NULL,
          \`nominal\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`cabang\` VARCHAR(100) NOT NULL DEFAULT 'Default',
          \`is_encrypted\` TINYINT(1) NOT NULL DEFAULT 0,
          \`payslip_details_json\` JSON NULL,
          \`pln_details_json\` JSON NULL,
          \`exported_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_transactions_legacy_id\` (\`legacy_id\`),
          KEY \`idx_transactions_cabang_tanggal\` (\`cabang\`, \`tanggal\`),
          KEY \`idx_transactions_jenis\` (\`jenis\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      if (!(await columnExists(conn, 'transactions', 'payslip_details_json'))) {
        await conn.query(
          `ALTER TABLE \`transactions\` ADD COLUMN \`payslip_details_json\` JSON NULL AFTER \`is_encrypted\``
        );
      }

      if (!(await columnExists(conn, 'transactions', 'pln_details_json'))) {
        await conn.query(
          `ALTER TABLE \`transactions\` ADD COLUMN \`pln_details_json\` JSON NULL AFTER \`payslip_details_json\``
        );
      }

      const [trxJenisCol] = await conn.execute<RowDataPacket[]>(
        `SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'transactions' AND COLUMN_NAME = 'jenis' LIMIT 1`
      );
      if (trxJenisCol[0]?.COLUMN_TYPE && !String(trxJenisCol[0].COLUMN_TYPE).includes('Kirim Token Listrik PLN')) {
        await conn.query(
          `ALTER TABLE \`transactions\` MODIFY COLUMN \`jenis\` ENUM('Masuk', 'Keluar', 'Gaji Karyawan', 'Kirim Token Listrik PLN') NOT NULL`
        );
      }

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`cash_mutations\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`mutation_seq\` INT UNSIGNED NOT NULL,
          \`transaction_legacy_id\` VARCHAR(100) NULL,
          \`tanggal\` DATE NOT NULL,
          \`cabang\` VARCHAR(100) NOT NULL DEFAULT 'Default',
          \`jenis\` ENUM('Masuk', 'Keluar', 'Gaji Karyawan', 'Kirim Token Listrik PLN') NOT NULL,
          \`keterangan\` TEXT NOT NULL,
          \`debit_masuk\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`kredit_keluar\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`saldo_sebelum\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`saldo_sesudah\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`exported_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_cash_mutations_cabang_seq\` (\`cabang\`, \`mutation_seq\`),
          KEY \`idx_cash_mutations_tanggal\` (\`tanggal\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      const [mutJenisCol] = await conn.execute<RowDataPacket[]>(
        `SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'cash_mutations' AND COLUMN_NAME = 'jenis' LIMIT 1`
      );
      if (mutJenisCol[0]?.COLUMN_TYPE && !String(mutJenisCol[0].COLUMN_TYPE).includes('Kirim Token Listrik PLN')) {
        await conn.query(
          `ALTER TABLE \`cash_mutations\` MODIFY COLUMN \`jenis\` ENUM('Masuk', 'Keluar', 'Gaji Karyawan', 'Kirim Token Listrik PLN') NOT NULL`
        );
      }

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`debts\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`legacy_id\` VARCHAR(100) NULL,
          \`tanggal\` DATE NOT NULL,
          \`pemberi_pinjaman\` VARCHAR(255) NOT NULL,
          \`keterangan\` TEXT NULL,
          \`jumlah_pokok\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`terbayar\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`sisa_hutang\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`status\` ENUM('Belum Lunas', 'Sebagian', 'Lunas') NOT NULL DEFAULT 'Belum Lunas',
          \`cabang\` VARCHAR(100) NOT NULL DEFAULT 'Default',
          \`exported_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_debts_legacy_id\` (\`legacy_id\`),
          KEY \`idx_debts_cabang_status\` (\`cabang\`, \`status\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`employees\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`nama\` VARCHAR(160) NOT NULL,
          \`jabatan\` VARCHAR(120) NOT NULL DEFAULT '',
          \`no_wa\` VARCHAR(40) NULL,
          \`status\` VARCHAR(80) NOT NULL DEFAULT 'Karyawan Tetap',
          \`gapok\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`komisi\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`cabang\` VARCHAR(100) NOT NULL DEFAULT 'Default',
          \`is_encrypted\` TINYINT(1) NOT NULL DEFAULT 0,
          \`exported_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_employees_cabang\` (\`cabang\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      if (!(await columnExists(conn, 'employees', 'no_wa'))) {
        await conn.query(
          `ALTER TABLE \`employees\` ADD COLUMN \`no_wa\` VARCHAR(40) NULL AFTER \`jabatan\``
        );
      }

      if (!(await columnExists(conn, 'employees', 'status'))) {
        await conn.query(
          `ALTER TABLE \`employees\` ADD COLUMN \`status\` VARCHAR(80) NOT NULL DEFAULT 'Karyawan Tetap' AFTER \`no_wa\``
        );
      }

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`assets\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`legacy_id\` VARCHAR(100) NULL,
          \`cabang\` VARCHAR(100) NOT NULL DEFAULT 'Default',
          \`nama_asset\` VARCHAR(255) NOT NULL,
          \`kategori\` VARCHAR(120) NOT NULL DEFAULT 'Perangkat Jaringan',
          \`mac_address\` VARCHAR(80) NULL,
          \`kondisi\` ENUM('Normal', 'Rusak') NOT NULL DEFAULT 'Normal',
          \`qty_terpakai\` INT UNSIGNED NOT NULL DEFAULT 0,
          \`qty_belum_terpakai\` INT UNSIGNED NOT NULL DEFAULT 0,
          \`harga_satuan\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`total_harga\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`disposal_status\` ENUM('Aktif', 'Dijual', 'Dimusnahkan') NOT NULL DEFAULT 'Aktif',
          \`disposal_nominal\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`disposal_date\` DATE NULL,
          \`disposal_note\` TEXT NULL,
          \`catatan\` TEXT NULL,
          \`created_by\` VARCHAR(100) NULL,
          \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_assets_legacy_id\` (\`legacy_id\`),
          KEY \`idx_assets_cabang\` (\`cabang\`),
          KEY \`idx_assets_kondisi\` (\`kondisi\`, \`disposal_status\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`asset_customer_usages\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`legacy_id\` VARCHAR(100) NULL,
          \`cabang\` VARCHAR(100) NOT NULL DEFAULT 'Default',
          \`asset_id\` BIGINT UNSIGNED NOT NULL,
          \`asset_legacy_id\` VARCHAR(100) NULL,
          \`nama_asset\` VARCHAR(255) NOT NULL,
          \`nama_pelanggan\` VARCHAR(200) NOT NULL,
          \`mac_address\` VARCHAR(80) NULL,
          \`qty\` INT UNSIGNED NOT NULL DEFAULT 1,
          \`harga_satuan\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`total_nominal\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`tanggal_pasang\` DATE NOT NULL,
          \`kondisi\` ENUM('Normal', 'Rusak') NOT NULL DEFAULT 'Normal',
          \`replacement_status\` ENUM('Aktif', 'Diganti') NOT NULL DEFAULT 'Aktif',
          \`disposal_status\` ENUM('None', 'Menunggu', 'Dijual', 'Dimusnahkan') NOT NULL DEFAULT 'None',
          \`disposal_nominal\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`disposal_date\` DATE NULL,
          \`disposal_note\` TEXT NULL,
          \`catatan\` TEXT NULL,
          \`created_by\` VARCHAR(100) NULL,
          \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_acu_legacy_id\` (\`legacy_id\`),
          KEY \`idx_acu_cabang\` (\`cabang\`),
          KEY \`idx_acu_asset_id\` (\`asset_id\`),
          KEY \`idx_acu_pelanggan\` (\`cabang\`, \`nama_pelanggan\`),
          KEY \`idx_acu_status\` (\`cabang\`, \`replacement_status\`, \`kondisi\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`asset_replacement_logs\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`legacy_id\` VARCHAR(100) NULL,
          \`cabang\` VARCHAR(100) NOT NULL DEFAULT 'Default',
          \`nama_pelanggan\` VARCHAR(200) NOT NULL,
          \`old_usage_id\` BIGINT UNSIGNED NULL,
          \`old_asset_id\` BIGINT UNSIGNED NULL,
          \`old_nama_asset\` VARCHAR(255) NOT NULL,
          \`old_mac_address\` VARCHAR(80) NULL,
          \`new_usage_id\` BIGINT UNSIGNED NULL,
          \`new_asset_id\` BIGINT UNSIGNED NULL,
          \`new_nama_asset\` VARCHAR(255) NOT NULL,
          \`new_mac_address\` VARCHAR(80) NULL,
          \`qty\` INT UNSIGNED NOT NULL DEFAULT 1,
          \`nominal_rusak\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`tanggal_ganti\` DATE NOT NULL,
          \`alasan\` TEXT NULL,
          \`disposal_status\` ENUM('Menunggu', 'Dijual', 'Dimusnahkan') NOT NULL DEFAULT 'Menunggu',
          \`disposal_nominal\` DECIMAL(18,2) NOT NULL DEFAULT 0.00,
          \`disposal_date\` DATE NULL,
          \`disposal_note\` TEXT NULL,
          \`created_by\` VARCHAR(100) NULL,
          \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_arl_legacy_id\` (\`legacy_id\`),
          KEY \`idx_arl_cabang\` (\`cabang\`),
          KEY \`idx_arl_status\` (\`cabang\`, \`disposal_status\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`app_settings\` (
          \`id\` TINYINT UNSIGNED NOT NULL,
          \`app_name\` VARCHAR(120) NOT NULL DEFAULT 'HYPERBOOST Finance',
          \`website_logo_data\` MEDIUMTEXT NULL,
          \`website_logo_mime\` VARCHAR(40) NULL,
          \`android_logo_data\` MEDIUMTEXT NULL,
          \`android_logo_mime\` VARCHAR(40) NULL,
          \`sync_version\` INT UNSIGNED NOT NULL DEFAULT 1,
          \`sync_note\` VARCHAR(255) NULL,
          \`last_synced_by\` VARCHAR(100) NULL,
          \`last_synced_at\` DATETIME NULL,
          \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await conn.execute(
        `INSERT IGNORE INTO \`app_settings\` (\`id\`, \`app_name\`, \`sync_version\`, \`sync_note\`, \`updated_at\`)
         VALUES (1, 'HYPERBOOST Finance', 1, 'Konfigurasi awal sistem', ?)`,
        [formatSqlNowWib()]
      );

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`user_login_logs\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`username\` VARCHAR(100) NOT NULL,
          \`role\` VARCHAR(60) NOT NULL DEFAULT 'User',
          \`cabang\` VARCHAR(100) NOT NULL DEFAULT 'Default',
          \`ip_address\` VARCHAR(120) NOT NULL DEFAULT '-',
          \`device_name\` VARCHAR(200) NOT NULL DEFAULT 'Unknown Device',
          \`user_agent\` TEXT NULL,
          \`login_status\` VARCHAR(40) NOT NULL DEFAULT 'Sukses',
          \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_login_logs_created\` (\`created_at\`),
          KEY \`idx_login_logs_cabang\` (\`cabang\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`app_activity_logs\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`username\` VARCHAR(100) NOT NULL,
          \`role\` VARCHAR(60) NOT NULL DEFAULT 'User',
          \`cabang\` VARCHAR(100) NOT NULL DEFAULT 'Default',
          \`action_type\` VARCHAR(80) NOT NULL,
          \`target_module\` VARCHAR(80) NOT NULL,
          \`description\` TEXT NOT NULL,
          \`ip_address\` VARCHAR(120) NOT NULL DEFAULT '-',
          \`device_name\` VARCHAR(200) NOT NULL DEFAULT 'Unknown Device',
          \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_activity_logs_created\` (\`created_at\`),
          KEY \`idx_activity_logs_cabang\` (\`cabang\`),
          KEY \`idx_activity_logs_module\` (\`target_module\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`mikrotik_routers\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`nama_router\` VARCHAR(120) NOT NULL,
          \`cabang\` VARCHAR(100) NOT NULL DEFAULT 'Pusat',
          \`monitoring_mode\` VARCHAR(20) NOT NULL DEFAULT 'pppoe',
          \`static_ips_json\` JSON NULL,
          \`visible_cabangs_json\` JSON NULL,
          \`host\` VARCHAR(190) NOT NULL,
          \`port\` INT UNSIGNED NOT NULL DEFAULT 8728,
          \`use_tls\` TINYINT(1) NOT NULL DEFAULT 0,
          \`username\` VARCHAR(120) NOT NULL,
          \`password_enc\` TEXT NOT NULL,
          \`is_enabled\` TINYINT(1) NOT NULL DEFAULT 1,
          \`last_status\` VARCHAR(40) NOT NULL DEFAULT 'Belum Diuji',
          \`last_error\` TEXT NULL,
          \`router_identity\` VARCHAR(160) NULL,
          \`router_version\` VARCHAR(120) NULL,
          \`last_polled_at\` DATETIME NULL,
          \`active_count\` INT UNSIGNED NOT NULL DEFAULT 0,
          \`created_by\` VARCHAR(100) NULL,
          \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_mikrotik_routers_cabang\` (\`cabang\`),
          KEY \`idx_mikrotik_routers_enabled\` (\`is_enabled\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      if (!(await columnExists(conn, 'mikrotik_routers', 'visible_cabangs_json'))) {
        await conn.query(
          `ALTER TABLE \`mikrotik_routers\` ADD COLUMN \`visible_cabangs_json\` JSON NULL AFTER \`cabang\``
        );
      }
      if (!(await columnExists(conn, 'mikrotik_routers', 'monitoring_mode'))) {
        await conn.query(
          `ALTER TABLE \`mikrotik_routers\` ADD COLUMN \`monitoring_mode\` VARCHAR(20) NOT NULL DEFAULT 'pppoe' AFTER \`cabang\``
        );
      }
      if (!(await columnExists(conn, 'mikrotik_routers', 'static_ips_json'))) {
        await conn.query(
          `ALTER TABLE \`mikrotik_routers\` ADD COLUMN \`static_ips_json\` JSON NULL AFTER \`monitoring_mode\``
        );
      }

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`mikrotik_session_events\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`router_id\` BIGINT UNSIGNED NOT NULL,
          \`router_name\` VARCHAR(120) NOT NULL,
          \`cabang\` VARCHAR(100) NOT NULL DEFAULT 'Pusat',
          \`pppoe_user\` VARCHAR(160) NOT NULL,
          \`event_type\` ENUM('Connect', 'Disconnect') NOT NULL,
          \`ip_address\` VARCHAR(64) NULL,
          \`caller_id\` VARCHAR(80) NULL,
          \`uptime\` VARCHAR(80) NULL,
          \`rx_bytes\` BIGINT UNSIGNED NOT NULL DEFAULT 0,
          \`tx_bytes\` BIGINT UNSIGNED NOT NULL DEFAULT 0,
          \`message\` VARCHAR(255) NULL,
          \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_mikrotik_events_created\` (\`created_at\`),
          KEY \`idx_mikrotik_events_router\` (\`router_id\`, \`id\`),
          KEY \`idx_mikrotik_events_cabang\` (\`cabang\`, \`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`mikrotik_pppoe_contacts\` (
          \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          \`router_id\` BIGINT UNSIGNED NOT NULL,
          \`router_name\` VARCHAR(120) NOT NULL,
          \`cabang\` VARCHAR(100) NOT NULL DEFAULT 'Pusat',
          \`pppoe_user\` VARCHAR(160) NOT NULL,
          \`customer_name\` VARCHAR(160) NULL,
          \`whatsapp_number\` VARCHAR(64) NULL,
          \`last_ip\` VARCHAR(64) NULL,
          \`last_caller_id\` VARCHAR(80) NULL,
          \`last_uptime\` VARCHAR(80) NULL,
          \`last_rx_bytes\` BIGINT UNSIGNED NOT NULL DEFAULT 0,
          \`last_tx_bytes\` BIGINT UNSIGNED NOT NULL DEFAULT 0,
          \`is_online\` TINYINT(1) NOT NULL DEFAULT 0,
          \`notify_wa_enabled\` TINYINT(1) NOT NULL DEFAULT 1,
          \`last_seen_at\` DATETIME NULL,
          \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`uq_mk_contact_router_user\` (\`router_id\`, \`pppoe_user\`),
          KEY \`idx_mk_contact_cabang\` (\`cabang\`),
          KEY \`idx_mk_contact_online\` (\`is_online\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`mikrotik_notification_settings\` (
          \`id\` TINYINT UNSIGNED NOT NULL,
          \`wa_enabled\` TINYINT(1) NOT NULL DEFAULT 0,
          \`notify_on_connect\` TINYINT(1) NOT NULL DEFAULT 1,
          \`notify_on_disconnect\` TINYINT(1) NOT NULL DEFAULT 1,
          \`notify_router_disconnect\` TINYINT(1) NOT NULL DEFAULT 1,
          \`notify_router_reconnect\` TINYINT(1) NOT NULL DEFAULT 1,
          \`notify_customer_enabled\` TINYINT(1) NOT NULL DEFAULT 1,
          \`notify_noc_enabled\` TINYINT(1) NOT NULL DEFAULT 1,
          \`noc_whatsapp_numbers\` TEXT NULL,
          \`noc_branch_numbers_json\` JSON NULL,
          \`kirimi_channel\` VARCHAR(30) NOT NULL DEFAULT 'qr_standard',
          \`kirimi_device_id\` VARCHAR(120) NULL,
          \`connect_template\` TEXT NOT NULL,
          \`disconnect_template\` TEXT NOT NULL,
          \`router_disconnect_template\` TEXT NULL,
          \`updated_by\` VARCHAR(100) NULL,
          \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      if (!(await columnExists(conn, 'mikrotik_notification_settings', 'notify_router_disconnect'))) {
        await conn.query(
          `ALTER TABLE \`mikrotik_notification_settings\` ADD COLUMN \`notify_router_disconnect\` TINYINT(1) NOT NULL DEFAULT 1 AFTER \`notify_on_disconnect\``
        );
      }
      if (!(await columnExists(conn, 'mikrotik_notification_settings', 'notify_router_reconnect'))) {
        await conn.query(
          `ALTER TABLE \`mikrotik_notification_settings\` ADD COLUMN \`notify_router_reconnect\` TINYINT(1) NOT NULL DEFAULT 1 AFTER \`notify_router_disconnect\``
        );
      }
      if (!(await columnExists(conn, 'mikrotik_notification_settings', 'noc_branch_numbers_json'))) {
        await conn.query(
          `ALTER TABLE \`mikrotik_notification_settings\` ADD COLUMN \`noc_branch_numbers_json\` JSON NULL AFTER \`noc_whatsapp_numbers\``
        );
      }
      if (!(await columnExists(conn, 'mikrotik_notification_settings', 'router_disconnect_template'))) {
        await conn.query(
          `ALTER TABLE \`mikrotik_notification_settings\` ADD COLUMN \`router_disconnect_template\` TEXT NULL AFTER \`disconnect_template\``
        );
      }

      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`app_kv_settings\` (
          \`setting_key\` VARCHAR(100) NOT NULL,
          \`setting_value_json\` JSON NULL,
          \`updated_by\` VARCHAR(100) NULL,
          \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (\`setting_key\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      schemaInitialized = true;
    } finally {
      conn.release();
    }
  })();

  try {
    await schemaInitPromise;
  } catch (err) {
    schemaInitPromise = null;
    throw err;
  }
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexDigest, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function timingSafeEqualText(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(String(a)).digest();
  const hashB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function normalizeSqlDate(raw: string): string {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const isoMatch = s.match(/^(\d{4}-\d{2}-\d{2})T/);
  if (isoMatch) return isoMatch[1];
  const dmyMatch = s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;

  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatSqlNowWib(): string {
  try {
    const parts = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(new Date());
    return parts.replace('T', ' ');
  } catch {
    return new Date().toISOString().slice(0, 19).replace('T', ' ');
  }
}

export function safeJsonParse<T = any>(raw: unknown): T | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as T;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Rebuilds chronological `cash_mutations` and `branch_balances` snapshot for a branch inside an active transaction.
 */
export async function rebuildBranchLedger(conn: PoolConnection, cabang: string): Promise<number> {
  const cleanCabang = (cabang || 'Default').trim() || 'Default';
  const nowSql = formatSqlNowWib();
  const todayDate = nowSql.slice(0, 10);

  const [trxRows] = await conn.execute<RowDataPacket[]>(
    `SELECT id, legacy_id, tanggal, keterangan, jenis, nominal
     FROM \`transactions\`
     WHERE \`cabang\` = ?
     ORDER BY \`tanggal\` ASC, \`id\` ASC`,
    [cleanCabang]
  );

  await conn.execute(`DELETE FROM \`cash_mutations\` WHERE \`cabang\` = ?`, [cleanCabang]);

  let runningBalance = 0;
  let totalMasuk = 0;
  let totalKeluarOps = 0;
  let totalGaji = 0;

  if (trxRows.length > 0) {
    const chunkSize = 100;
    for (let start = 0; start < trxRows.length; start += chunkSize) {
      const slice = trxRows.slice(start, start + chunkSize);
      const placeholders: string[] = [];
      const values: any[] = [];

      slice.forEach((row, offset) => {
        const seq = start + offset + 1;
        const nominal = Number(row.nominal) || 0;
        const jenis = String(row.jenis || 'Keluar');
        const isMasuk = jenis === 'Masuk';
        const debitMasuk = isMasuk ? nominal : 0;
        const kreditKeluar = isMasuk ? 0 : nominal;

        if (isMasuk) {
          totalMasuk += nominal;
        } else if (jenis === 'Gaji Karyawan') {
          totalGaji += nominal;
        } else {
          totalKeluarOps += nominal;
        }

        const saldoSebelum = runningBalance;
        const saldoSesudah = runningBalance + debitMasuk - kreditKeluar;
        runningBalance = saldoSesudah;

        placeholders.push('(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        values.push(
          seq,
          row.legacy_id ? String(row.legacy_id) : String(row.id),
          normalizeSqlDate(String(row.tanggal)),
          cleanCabang,
          jenis,
          String(row.keterangan || ''),
          debitMasuk.toFixed(2),
          kreditKeluar.toFixed(2),
          saldoSebelum.toFixed(2),
          saldoSesudah.toFixed(2),
          nowSql
        );
      });

      await conn.execute(
        `INSERT INTO \`cash_mutations\`
         (\`mutation_seq\`, \`transaction_legacy_id\`, \`tanggal\`, \`cabang\`, \`jenis\`, \`keterangan\`, \`debit_masuk\`, \`kredit_keluar\`, \`saldo_sebelum\`, \`saldo_sesudah\`, \`exported_at\`)
         VALUES ${placeholders.join(', ')}`,
        values
      );
    }
  }

  const [debtAggRows] = await conn.execute<RowDataPacket[]>(
    `SELECT
       COALESCE(SUM(\`jumlah_pokok\`), 0) AS total_hutang,
       COALESCE(SUM(\`terbayar\`), 0) AS total_terbayar
     FROM \`debts\`
     WHERE \`cabang\` = ?`,
    [cleanCabang]
  );

  const totalHutang = Number(debtAggRows[0]?.total_hutang) || 0;
  const totalHutangTerbayar = Number(debtAggRows[0]?.total_terbayar) || 0;
  const sisaHutangAktif = Math.max(0, totalHutang - totalHutangTerbayar);
  const totalKeluarAll = totalKeluarOps + totalGaji;
  const saldoAkhir = totalMasuk - totalKeluarAll;

  await conn.execute(
    `INSERT INTO \`branch_balances\`
     (\`cabang\`, \`total_masuk\`, \`total_keluar_operasional\`, \`total_gaji_karyawan\`, \`total_keluar_all\`, \`saldo_akhir\`, \`total_transaksi\`, \`total_hutang\`, \`total_hutang_terbayar\`, \`sisa_hutang_aktif\`, \`snapshot_date\`, \`exported_at\`)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       \`total_masuk\` = VALUES(\`total_masuk\`),
       \`total_keluar_operasional\` = VALUES(\`total_keluar_operasional\`),
       \`total_gaji_karyawan\` = VALUES(\`total_gaji_karyawan\`),
       \`total_keluar_all\` = VALUES(\`total_keluar_all\`),
       \`saldo_akhir\` = VALUES(\`saldo_akhir\`),
       \`total_transaksi\` = VALUES(\`total_transaksi\`),
       \`total_hutang\` = VALUES(\`total_hutang\`),
       \`total_hutang_terbayar\` = VALUES(\`total_hutang_terbayar\`),
       \`sisa_hutang_aktif\` = VALUES(\`sisa_hutang_aktif\`),
       \`snapshot_date\` = VALUES(\`snapshot_date\`),
       \`exported_at\` = VALUES(\`exported_at\`)`,
    [
      cleanCabang,
      totalMasuk.toFixed(2),
      totalKeluarOps.toFixed(2),
      totalGaji.toFixed(2),
      totalKeluarAll.toFixed(2),
      saldoAkhir.toFixed(2),
      trxRows.length,
      totalHutang.toFixed(2),
      totalHutangTerbayar.toFixed(2),
      sisaHutangAktif.toFixed(2),
      todayDate,
      nowSql
    ]
  );

  return saldoAkhir;
}
