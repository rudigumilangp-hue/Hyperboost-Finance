export interface AccountMenuPermissions {
  dasbor: boolean;
  mutasiKas: boolean;
  bukuHutang: boolean;
  dataKaryawan: boolean;
  assetBarang: boolean;
  waSetting: boolean;
  monitoring: boolean;
  mikrotikSession: boolean;
}

export interface AccountActionPermissions {
  createTransaction: boolean;
  deleteTransaction: boolean;
  manageEmployees: boolean;
  manageDebts: boolean;
  manageAssets: boolean;
  disposeAssets: boolean;
  exportMysql: boolean;
  manageMikrotik: boolean;
}

export interface AccountPermissions {
  menus: AccountMenuPermissions;
  actions: AccountActionPermissions;
}

export type AvatarGender = 'default' | 'male' | 'male_casual' | 'female' | 'female_hijab';

export interface UserAccount {
  id?: number;
  username: string;
  role: string;
  cabang: string;
  defaultWaReceiver?: string;
  avatarGender?: AvatarGender;
  permissions?: AccountPermissions;
  isActive?: boolean;
}

export interface ManagedUserAccount {
  id: number;
  accountKey: string;
  username: string;
  role: 'Superadmin' | 'Admin' | 'User' | 'Monitoring' | string;
  cabang: string;
  defaultWaReceiver?: string;
  avatarGender?: AvatarGender;
  permissions: AccountPermissions;
  isActive: boolean;
  lastLoginAt?: string | null;
  createdAt?: string | null;
}

export type TransactionJenis = 'Masuk' | 'Keluar' | 'Gaji Karyawan' | 'Kirim Token Listrik PLN';

export interface PlnTokenDetails {
  noWa: string;
  idPelanggan: string;
  nominalToken: number;
  tokenStroom: string;
  status: string;
  note: string;
  tanggal?: string;
  cabang?: string;
}

export interface Transaction {
  id?: string;
  tanggal: string;
  ket: string;
  jenis: TransactionJenis;
  nominal: number;
  cabang: string;
  isEncrypted?: boolean; // client-side flag if encrypted with key
  plnDetails?: PlnTokenDetails;
}

export interface Employee {
  nama: string;
  jabatan: string;
  gapok: number;
  komisi: number;
  cabang: string;
  noWa?: string;
  status?: string;
  isEncrypted?: boolean; // salary elements encryption flag
}

export type AssetCondition = 'Normal' | 'Rusak';
export type AssetDisposalStatus = 'Aktif' | 'Dijual' | 'Dimusnahkan';

export interface AssetItem {
  id: string;
  dbId?: number;
  cabang: string;
  namaAsset: string;
  kategori: string;
  macAddress: string;
  kondisi: AssetCondition;
  qtyTerpakai: number;
  qtyBelumTerpakai: number;
  hargaSatuan: number;
  totalHarga: number;
  disposalStatus: AssetDisposalStatus;
  disposalNominal: number;
  disposalDate?: string | null;
  disposalNote?: string;
  catatan?: string;
  createdBy?: string;
  updatedAt?: string;
}

export type CustomerUsageReplacementStatus = 'Aktif' | 'Diganti';
export type ReplacementDisposalStatus = 'Menunggu' | 'Dijual' | 'Dimusnahkan';

export interface AssetCustomerUsage {
  id: string;
  dbId?: number;
  cabang: string;
  assetId: string;
  assetDbId?: number;
  namaAsset: string;
  namaPelanggan: string;
  macAddress: string;
  qty: number;
  hargaSatuan: number;
  totalNominal: number;
  tanggalPasang: string;
  kondisi: AssetCondition;
  replacementStatus: CustomerUsageReplacementStatus;
  disposalStatus: 'None' | ReplacementDisposalStatus;
  disposalNominal: number;
  disposalDate?: string | null;
  disposalNote?: string;
  catatan?: string;
  createdBy?: string;
  updatedAt?: string;
}

export interface AssetReplacementLog {
  id: string;
  dbId?: number;
  cabang: string;
  namaPelanggan: string;
  oldUsageId?: string | null;
  oldAssetId?: string | null;
  oldNamaAsset: string;
  oldMacAddress: string;
  newUsageId?: string | null;
  newAssetId?: string | null;
  newNamaAsset: string;
  newMacAddress: string;
  qty: number;
  nominalRusak: number;
  tanggalGanti: string;
  alasan: string;
  disposalStatus: ReplacementDisposalStatus;
  disposalNominal: number;
  disposalDate?: string | null;
  disposalNote?: string;
  createdBy?: string;
  createdAt?: string;
}

export interface AppSettingsPublic {
  appName: string;
  hasWebsiteLogo: boolean;
  hasAndroidLogo: boolean;
  websiteLogoUrl: string | null;
  androidLogoUrl: string | null;
  syncVersion: number;
  syncNote: string;
  lastSyncedBy: string;
  lastSyncedAt: string | null;
}

export interface UserLoginLogItem {
  id: number;
  username: string;
  role: string;
  cabang: string;
  ipAddress: string;
  deviceName: string;
  userAgent: string;
  loginStatus: string;
  createdAt: string;
}

export interface AppActivityLogItem {
  id: number;
  username: string;
  role: string;
  cabang: string;
  actionType: string;
  targetModule: string;
  description: string;
  ipAddress: string;
  deviceName: string;
  createdAt: string;
}

export interface PayslipDetails {
  periode: string;
  namaKaryawan: string;
  jabatan: string;
  statusKaryawan: string;
  noWa: string;
  gapok: number;
  tunjanganJabatan: number;
  tunjanganKonsumsi: number;
  bonusTarget: number;
  potonganPph21: number;
  potonganLain: number;
  penerimaanBersih: number;
  tanggalBayar: string;
  cabang: string;
  namaPenandatangan: string;
  jabatanPenandatangan: string;
  namaPerusahaan?: string;
  subJudulPerusahaan?: string;
  alamatPerusahaan?: string;
}

export interface FinanceSummary {
  totalSaldo: number;
  totalMasuk: number;
  totalKeluar: number;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  timestamp: Date;
  type: 'success' | 'warning' | 'info' | 'error';
  isRead: boolean;
}

export type KirimiChannel = 'qr_standard' | 'qr_fast' | 'waba';

export interface WaMessageTemplates {
  createMutation: string;
  deleteMutation: string;
  debtMutation: string;
  payslip: string;
  plnToken: string;
}

export interface AccountWaConfig {
  enabled: boolean;
  receivers: string[];
  channel: KirimiChannel;
  deviceId: string;
  wabaId: string;
  wabaTemplateName: string;
  wabaLanguage: string;
  notifyOnCreate: boolean;
  notifyOnDelete: boolean;
  notifyOnDebtKas: boolean;
  includeRunningBalance: boolean;
  templates?: WaMessageTemplates;
}

export interface KirimiDeviceInfo {
  device_id: string;
  name: string;
  phone: string;
  status: string;
  engine: string;
}

export interface KirimiWabaAccount {
  waba_id: string;
  name: string;
  display_phone_number?: string;
  phone_number_id?: string;
  status?: string;
}

export interface WaDeliveryLogItem {
  id: string;
  timestamp: string;
  eventType: string;
  ket: string;
  nominal: number;
  jenis: string;
  receiver: string;
  targetKind: 'personal' | 'group' | 'lid';
  channel: KirimiChannel;
  deviceId?: string;
  success: boolean;
  state: string;
  messageId?: string | null;
  clientMsgId: string;
  message: string;
  deliveredAt?: string;
  readAt?: string;
}

export interface MonitoringBranchSummary {
  cabang: string;
  totalMasuk: number;
  totalKeluar: number;
  totalKeluarOperasional: number;
  totalGajiKaryawan: number;
  totalTokenPln: number;
  saldoAkhir: number;
  totalTransaksi: number;
  todayMasuk: number;
  todayKeluar: number;
  totalHutang: number;
  totalHutangTerbayar: number;
  sisaHutangAktif: number;
  lastTransactionId: number;
  lastTransactionAt: string | null;
}

export interface MonitoringGlobalTotals {
  totalBranches: number;
  globalSaldo: number;
  globalMasuk: number;
  globalKeluar: number;
  globalTodayMasuk: number;
  globalTodayKeluar: number;
  globalTotalTransaksi: number;
  globalSisaHutang: number;
}

export interface MonitoringRealtimeMutation {
  id: number;
  legacyId?: string;
  tanggal: string;
  ket: string;
  jenis: TransactionJenis;
  nominal: number;
  cabang: string;
  createdAt: string;
}

export interface MonitoringActivityEvent {
  id: number;
  username: string;
  role: string;
  cabang: string;
  actionType: string;
  targetModule: string;
  description: string;
  createdAt: string;
}

export interface MonitoringRealtimeResponse {
  success: boolean;
  serverTimeMs: number;
  todayDateWib: string;
  maxTransactionId: number;
  maxActivityId: number;
  renewedToken?: string;
  allBranches?: string[];
  visibleBranches?: string[];
  canManageMonitoringSettings?: boolean;
  totals: MonitoringGlobalTotals;
  branches: MonitoringBranchSummary[];
  mutations: MonitoringRealtimeMutation[];
  newMutations: MonitoringRealtimeMutation[];
  activities: MonitoringActivityEvent[];
  newActivities: MonitoringActivityEvent[];
}

export type MikrotikMonitoringMode = 'pppoe' | 'ip_static';

export interface MikrotikStaticIpTarget {
  ip: string;
  label: string;
}

export interface MikrotikRouterPublic {
  id: number;
  namaRouter: string;
  cabang: string;
  monitoringMode: MikrotikMonitoringMode;
  staticIps: MikrotikStaticIpTarget[];
  visibleCabangs: string[];
  host: string;
  port: number;
  useTls: boolean;
  username: string;
  hasPassword: boolean;
  isEnabled: boolean;
  lastStatus: 'Online' | 'Error' | 'Belum Diuji' | 'Nonaktif' | string;
  lastError: string;
  routerIdentity: string;
  routerVersion: string;
  lastPolledAt: string | null;
  activeCount: number;
  rxBps: number;
  txBps: number;
  rxBytes: number;
  txBytes: number;
  isConnected?: boolean;
  connectedSinceMs?: number | null;
  monitorUptimeSeconds?: number;
  monitorUptime?: string;
  createdBy: string;
  updatedAt: string | null;
}

export interface MikrotikActiveSession {
  key: string;
  routerId: number;
  routerName: string;
  cabang: string;
  monitoringMode?: MikrotikMonitoringMode;
  customerLabel?: string;
  sessionId: string;
  pppoeUser: string;
  service: string;
  callerId: string;
  address: string;
  uptime: string;
  uptimeSeconds: number;
  interfaceName: string;
  rxBytes: number;
  txBytes: number;
  totalBytes: number;
  rxBps: number;
  txBps: number;
  totalBps: number;
  encoding?: string;
}

export interface MikrotikSessionEventItem {
  id: number;
  routerId: number;
  routerName: string;
  cabang: string;
  pppoeUser: string;
  eventType: 'Connect' | 'Disconnect';
  ipAddress: string;
  callerId: string;
  uptime: string;
  rxBytes: number;
  txBytes: number;
  message: string;
  createdAt: string;
}

export interface MikrotikTrafficSample {
  timestampMs: number;
  timeLabel: string;
  dateTimeLabel: string;
  totalRxBps: number;
  totalTxBps: number;
  activeUsers: number;
}

export interface MikrotikBranchTrafficSeries {
  cabang: string;
  routerIds: number[];
  routers: Array<{
    routerId: number;
    namaRouter: string;
    monitoringMode?: MikrotikMonitoringMode;
    lastStatus: string;
    isEnabled?: boolean;
    isConnected?: boolean;
    monitorUptimeSeconds?: number;
    monitorUptime?: string;
    activeUsers: number;
    rxBps: number;
    txBps: number;
    rxBytes: number;
    txBytes: number;
    totalBytes: number;
  }>;
  totalActiveUsers: number;
  currentRxBps: number;
  currentTxBps: number;
  totalRxBytes: number;
  totalTxBytes: number;
  samples: MikrotikTrafficSample[];
}

export interface MikrotikPppoeContact {
  id: number;
  routerId: number;
  routerName: string;
  cabang: string;
  pppoeUser: string;
  customerName: string;
  whatsappNumber: string;
  lastIp: string;
  lastCallerId: string;
  lastUptime: string;
  lastRxBytes: number;
  lastTxBytes: number;
  isOnline: boolean;
  notifyWaEnabled: boolean;
  lastSeenAt: string | null;
  updatedAt: string | null;
}

export interface MikrotikWaNotificationSettings {
  waEnabled: boolean;
  notifyOnConnect: boolean;
  notifyOnDisconnect: boolean;
  notifyRouterDisconnect: boolean;
  notifyRouterReconnect: boolean;
  notifyCustomerEnabled: boolean;
  notifyNocEnabled: boolean;
  nocWhatsappNumbers: string;
  nocBranchNumbers: Record<string, string>;
  kirimiChannel: 'qr_standard' | 'qr_fast';
  kirimiDeviceId: string;
  connectTemplate: string;
  disconnectTemplate: string;
  routerDisconnectTemplate: string;
  updatedBy?: string;
  updatedAt?: string | null;
}

export interface MikrotikWaDeliveryLogItem {
  id: string;
  timestamp: string;
  eventType: 'Connect' | 'Disconnect' | 'Router Disconnect' | 'Router Reconnect' | 'Test';
  pppoeUser: string;
  routerName: string;
  cabang: string;
  targetRole: 'Pelanggan' | 'Admin NOC';
  receiver: string;
  success: boolean;
  message: string;
}

export interface MikrotikRealtimeTotals {
  totalRouters: number;
  onlineRouters: number;
  totalActivePppoe: number;
  totalRxBps: number;
  totalTxBps: number;
  totalRxBytes: number;
  totalTxBytes: number;
  connectToday: number;
  disconnectToday: number;
}

export interface MikrotikRealtimeResponse {
  success: boolean;
  serverTimeMs: number;
  canManage: boolean;
  availableBranches: string[];
  routers: MikrotikRouterPublic[];
  sessions: MikrotikActiveSession[];
  events: MikrotikSessionEventItem[];
  newEvents: MikrotikSessionEventItem[];
  maxEventId: number;
  trafficHistory: MikrotikTrafficSample[];
  branchTraffic: MikrotikBranchTrafficSeries[];
  totals: MikrotikRealtimeTotals;
}

