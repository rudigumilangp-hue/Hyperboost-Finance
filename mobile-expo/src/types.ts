export type TransactionJenis =
  | 'Masuk'
  | 'Keluar'
  | 'Gaji Karyawan'
  | 'Kirim Token Listrik PLN';

export interface MobilePayslipDetails {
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
}

export interface MobilePlnTokenDetails {
  noWa: string;
  idPelanggan: string;
  nominalToken: number;
  tokenStroom: string;
  status: string;
  note: string;
  tanggal?: string;
  cabang?: string;
}

export interface MobileUser {
  id: number;
  username: string;
  role: string;
  cabang: string;
  avatarGender?: 'male' | 'female' | 'default';
  permissions?: {
    menus?: {
      monitoring?: boolean;
      dasbor?: boolean;
      mutasiKas?: boolean;
      dataKaryawan?: boolean;
      mikrotikSession?: boolean;
    };
    actions?: {
      createTransaction?: boolean;
      manageEmployees?: boolean;
      manageMikrotik?: boolean;
    };
  };
}

export interface MobileTransaction {
  id: string;
  tanggal: string;
  ket: string;
  jenis: TransactionJenis;
  nominal: number;
  cabang?: string;
  payslipDetails?: MobilePayslipDetails;
  plnDetails?: MobilePlnTokenDetails;
}

export interface MobileEmployee {
  id?: number;
  nama: string;
  jabatan: string;
  noWa?: string;
  status?: string;
  gapok: number;
  komisi: number;
  cabang?: string;
}

export interface MobileDebt {
  id: string;
  tanggal: string;
  pemberiPinjaman: string;
  keterangan: string;
  jumlah?: number;
  jumlahPokok?: number;
  terbayar: number;
  cabang?: string;
}

export interface MobileMikrotikRouter {
  id: number;
  namaRouter: string;
  cabang: string;
  monitoringMode: 'pppoe' | 'ip_static';
  isEnabled: boolean;
  lastStatus: string;
  lastError: string;
  activeCount: number;
  rxBps: number;
  txBps: number;
  rxBytes: number;
  txBytes: number;
  isConnected?: boolean;
  monitorUptime?: string;
  staticIps?: Array<{ ip: string; label: string }>;
}

export interface MobileMikrotikSession {
  key: string;
  routerId: number;
  routerName: string;
  cabang: string;
  monitoringMode?: 'pppoe' | 'ip_static';
  customerLabel?: string;
  pppoeUser: string;
  address: string;
  callerId: string;
  uptime: string;
  rxBps: number;
  txBps: number;
  totalBps: number;
  rxBytes: number;
  txBytes: number;
  totalBytes: number;
}

export interface MobileBranchTraffic {
  cabang: string;
  totalActiveUsers: number;
  currentRxBps: number;
  currentTxBps: number;
  totalRxBytes: number;
  totalTxBytes: number;
  routers: Array<{
    routerId: number;
    namaRouter: string;
    monitoringMode?: 'pppoe' | 'ip_static';
    lastStatus: string;
    isEnabled?: boolean;
    monitorUptime?: string;
    activeUsers: number;
    rxBytes: number;
    txBytes: number;
    totalBytes: number;
  }>;
}

export interface MobileMikrotikRealtime {
  success: boolean;
  canManage: boolean;
  routers: MobileMikrotikRouter[];
  sessions: MobileMikrotikSession[];
  branchTraffic: MobileBranchTraffic[];
  totals: {
    totalRouters: number;
    onlineRouters: number;
    totalActivePppoe: number;
    totalRxBps: number;
    totalTxBps: number;
    connectToday: number;
    disconnectToday: number;
  };
}
