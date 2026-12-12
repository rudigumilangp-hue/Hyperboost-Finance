import React, { useEffect, useMemo, useState } from 'react';
import {
  Users,
  Shield,
  Building2,
  UserPlus,
  Search,
  Pencil,
  Trash2,
  X,
  Loader2,
  CheckCircle2,
  Lock,
  RefreshCw,
  AlertTriangle
} from 'lucide-react';
import { AccountActionPermissions, AccountMenuPermissions, AccountPermissions, ManagedUserAccount } from '../types';
import { buildApiUrl } from '../utils/apiClient';
import { getDefaultPermissionsForRole } from '../utils/permissions';

interface AccountManagementPanelProps {
  authToken: string;
  currentUsername: string;
  onNotify: (title: string, message: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

const MENU_PERMISSION_LABELS: Array<{ key: keyof AccountMenuPermissions; label: string }> = [
  { key: 'monitoring', label: 'Monitoring Cabang Realtime' },
  { key: 'dasbor', label: 'Dasbor Utama' },
  { key: 'mutasiKas', label: 'Mutasi Kas' },
  { key: 'bukuHutang', label: 'Buku Hutang' },
  { key: 'dataKaryawan', label: 'Data Karyawan' },
  { key: 'assetBarang', label: 'Asset Barang' },
  { key: 'waSetting', label: 'Whatsapp API Setting' }
];

const ACTION_PERMISSION_LABELS: Array<{ key: keyof AccountActionPermissions; label: string }> = [
  { key: 'createTransaction', label: 'Tambah Mutasi Kas & Token PLN' },
  { key: 'deleteTransaction', label: 'Hapus Mutasi Kas' },
  { key: 'manageEmployees', label: 'Tambah Data Karyawan' },
  { key: 'manageDebts', label: 'Catat & Bayar Buku Hutang' },
  { key: 'manageAssets', label: 'Tambah / Edit / Hapus Asset Barang' },
  { key: 'disposeAssets', label: 'Tindak Lanjut Barang Rusak (Jual / Musnah)' },
  { key: 'exportMysql', label: 'Export / Migrasi MySQL' }
];

export default function AccountManagementPanel({
  authToken,
  currentUsername,
  onNotify
}: AccountManagementPanelProps) {
  const [accounts, setAccounts] = useState<ManagedUserAccount[]>([]);
  const [branches, setBranches] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [branchFilter, setBranchFilter] = useState('All');

  // Create form state
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'Superadmin' | 'Admin' | 'User' | 'Monitoring'>('Admin');
  const [branchMode, setBranchMode] = useState<'existing' | 'new'>('existing');
  const [selectedExistingBranch, setSelectedExistingBranch] = useState('');
  const [customNewBranch, setCustomNewBranch] = useState('');
  const [newDefaultWa, setNewDefaultWa] = useState('');
  const [newPermissions, setNewPermissions] = useState<AccountPermissions>(() =>
    getDefaultPermissionsForRole('Admin')
  );
  const [isCreating, setIsCreating] = useState(false);

  // Edit Modal state
  const [editingAccount, setEditingAccount] = useState<ManagedUserAccount | null>(null);
  const [editRole, setEditRole] = useState<'Superadmin' | 'Admin' | 'User' | 'Monitoring'>('Admin');
  const [editCabang, setEditCabang] = useState('');
  const [editDefaultWa, setEditDefaultWa] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [editNewPassword, setEditNewPassword] = useState('');
  const [editPermissions, setEditPermissions] = useState<AccountPermissions>(() =>
    getDefaultPermissionsForRole('Admin')
  );
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Delete Modal state
  const [deleteTarget, setDeleteTarget] = useState<ManagedUserAccount | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadAccounts = async () => {
    setIsLoading(true);
    try {
      const res = await fetch(buildApiUrl('api/admin/accounts'), {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Gagal Memuat Akun', data.message || 'Tidak dapat memuat daftar akun cabang.', 'warning');
        return;
      }
      const accs: ManagedUserAccount[] = Array.isArray(data.accounts) ? data.accounts : [];
      const brs: string[] = Array.isArray(data.branches) ? data.branches : [];
      setAccounts(accs);
      setBranches(brs);
      if (!selectedExistingBranch && brs.length > 0) {
        setSelectedExistingBranch(brs[0]);
      }
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghubungi server.', 'warning');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadAccounts();
  }, []);

  const stats = useMemo(() => {
    const superadminCount = accounts.filter((a) => a.role.toLowerCase() === 'superadmin').length;
    const adminCount = accounts.filter((a) => a.role.toLowerCase() === 'admin').length;
    const monitoringCount = accounts.filter((a) => a.role.toLowerCase() === 'monitoring').length;
    const userCount = accounts.filter((a) => a.role.toLowerCase() === 'user').length;
    return {
      total: accounts.length,
      branchCount: branches.filter((b) => b.toLowerCase() !== 'semua cabang').length,
      superadminAndAdmin: superadminCount + adminCount,
      monitoringCount,
      userCount
    };
  }, [accounts, branches]);

  const filteredAccounts = useMemo(() => {
    return accounts.filter((acc) => {
      if (branchFilter !== 'All' && acc.cabang !== branchFilter) return false;
      if (searchTerm.trim() !== '') {
        const q = searchTerm.toLowerCase();
        if (
          !acc.username.toLowerCase().includes(q) &&
          !acc.cabang.toLowerCase().includes(q) &&
          !acc.role.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [accounts, branchFilter, searchTerm]);

  const handleRoleChangeForCreate = (role: 'Superadmin' | 'Admin' | 'User' | 'Monitoring') => {
    setNewRole(role);
    setNewPermissions(getDefaultPermissionsForRole(role));
    if (role === 'Monitoring') {
      setBranchMode('new');
      setCustomNewBranch('Semua Cabang');
    } else if (customNewBranch.trim().toLowerCase() === 'semua cabang') {
      setCustomNewBranch('');
      if (branches.length > 0) setBranchMode('existing');
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetBranch =
      branchMode === 'new' ? customNewBranch.trim() : selectedExistingBranch.trim() || customNewBranch.trim();

    if (!newUsername.trim() || newUsername.trim().length < 3) {
      onNotify('Username Pendek', 'Username minimal 3 karakter.', 'warning');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      onNotify('Password Lemah', 'Password minimal 6 karakter.', 'warning');
      return;
    }
    if (!targetBranch) {
      onNotify('Cabang Kosong', 'Pilih cabang yang ada atau ketik nama cabang baru.', 'warning');
      return;
    }

    setIsCreating(true);
    try {
      const res = await fetch(buildApiUrl('api/admin/accounts'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          username: newUsername.trim(),
          password: newPassword,
          role: newRole,
          cabang: targetBranch,
          defaultWaReceiver: newDefaultWa.trim(),
          permissions: newPermissions,
          isActive: true
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Pembuatan Akun Gagal', data.message || 'Gagal menyimpan akun cabang baru.', 'warning');
        return;
      }

      onNotify(
        'Akun Cabang Dibuat',
        `Akun "${data.account.username}" (${data.account.role}) berhasil ditambahkan untuk Cabang ${data.account.cabang}.`,
        'success'
      );
      setNewUsername('');
      setNewPassword('');
      setNewDefaultWa('');
      setCustomNewBranch('');
      setBranchMode('existing');
      await loadAccounts();
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghubungi server MySQL.', 'warning');
    } finally {
      setIsCreating(false);
    }
  };

  const openEditModal = (acc: ManagedUserAccount) => {
    const roleLower = acc.role.toLowerCase();
    const normalizedRole: 'Superadmin' | 'Admin' | 'User' | 'Monitoring' =
      roleLower === 'superadmin'
        ? 'Superadmin'
        : roleLower === 'admin'
        ? 'Admin'
        : roleLower === 'monitoring'
        ? 'Monitoring'
        : 'User';
    setEditingAccount(acc);
    setEditRole(normalizedRole);
    setEditCabang(acc.cabang);
    setEditDefaultWa(acc.defaultWaReceiver || '');
    setEditIsActive(acc.isActive !== false);
    setEditNewPassword('');
    setEditPermissions(acc.permissions || getDefaultPermissionsForRole(normalizedRole));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;

    setIsSavingEdit(true);
    try {
      const res = await fetch(buildApiUrl(`api/admin/accounts/${editingAccount.id}`), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          role: editRole,
          cabang: editCabang.trim() || editingAccount.cabang,
          defaultWaReceiver: editDefaultWa.trim(),
          isActive: editIsActive,
          permissions: editPermissions,
          ...(editNewPassword.trim() ? { newPassword: editNewPassword.trim() } : {})
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Update Akun Gagal', data.message || 'Gagal memperbarui hak akses akun.', 'warning');
        return;
      }
      onNotify('Hak Akses Diperbarui', `Konfigurasi akun "${editingAccount.username}" berhasil disimpan.`, 'success');
      setEditingAccount(null);
      await loadAccounts();
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghubungi server MySQL.', 'warning');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const res = await fetch(buildApiUrl(`api/admin/accounts/${deleteTarget.id}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Penghapusan Ditolak', data.message || 'Gagal menghapus akun.', 'warning');
        return;
      }
      onNotify('Akun Dihapus', `Akun "${deleteTarget.username}" telah dihapus dari MySQL.`, 'success');
      setDeleteTarget(null);
      await loadAccounts();
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghapus akun.', 'warning');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#6d28f6] via-[#5b16f5] to-[#4311cc] text-white shadow-md flex flex-col justify-between min-h-[124px]">
          <span className="text-xs font-semibold text-white/90">Total Akun Terdaftar</span>
          <div className="flex items-end justify-between mt-4">
            <div>
              <p className="text-[11px] text-white/75">Database user_accounts</p>
              <p className="text-2xl font-extrabold font-mono tabular-nums mt-0.5">{stats.total} Akun</p>
            </div>
            <Users className="w-8 h-8 text-white/30" />
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#2793fa] via-[#1279ef] to-[#085cd1] text-white shadow-md flex flex-col justify-between min-h-[124px]">
          <span className="text-xs font-semibold text-white/90">Cabang Terisolasi</span>
          <div className="flex items-end justify-between mt-4">
            <div>
              <p className="text-[11px] text-white/75">Data Terpisah Per Cabang</p>
              <p className="text-2xl font-extrabold font-mono tabular-nums mt-0.5">{stats.branchCount} Cabang</p>
            </div>
            <Building2 className="w-8 h-8 text-white/30" />
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fb9b43] via-[#f78223] to-[#ea6408] text-white shadow-md flex flex-col justify-between min-h-[124px]">
          <span className="text-xs font-semibold text-white/90">Superadmin &amp; Admin</span>
          <div className="flex items-end justify-between mt-4">
            <div>
              <p className="text-[11px] text-white/75">Otoritas Pengelola</p>
              <p className="text-2xl font-extrabold font-mono tabular-nums mt-0.5">{stats.superadminAndAdmin} Akun</p>
            </div>
            <Shield className="w-8 h-8 text-white/30" />
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fc5a5a] via-[#f64343] to-[#e02828] text-white shadow-md flex flex-col justify-between min-h-[124px]">
          <span className="text-xs font-semibold text-white/90">User &amp; Monitoring</span>
          <div className="flex items-end justify-between mt-4">
            <div>
              <p className="text-[11px] text-white/75">{stats.monitoringCount} Akun Monitoring Realtime</p>
              <p className="text-2xl font-extrabold font-mono tabular-nums mt-0.5">{stats.userCount + stats.monitoringCount} Akun</p>
            </div>
            <Lock className="w-8 h-8 text-white/30" />
          </div>
        </div>
      </div>

      {/* Create New Account & New Branch Card */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#5b16f5] dark:text-indigo-400" />
              <span>Buat Akun Admin Cabang / Cabang Baru</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Akun cabang yang sudah ada tidak berubah. Cabang baru memiliki data keuangan, karyawan, hutang, dan asset terpisah.
            </p>
          </div>
        </div>

        <form onSubmit={handleCreateAccount} className="p-5 sm:p-6 space-y-5 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-300">Username *</label>
              <input
                type="text"
                required
                placeholder="contoh: admin_bandung"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl text-slate-900 dark:text-slate-100 font-medium"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-300">Password *</label>
              <input
                type="password"
                required
                placeholder="Minimal 6 karakter"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-300">Role Akun *</label>
              <select
                value={newRole}
                onChange={(e) =>
                  handleRoleChangeForCreate(e.target.value as 'Superadmin' | 'Admin' | 'User' | 'Monitoring')
                }
                className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-bold text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <option value="Superadmin">Superadmin (Akses Penuh)</option>
                <option value="Admin">Admin (Kelola Cabang)</option>
                <option value="User">User (Terbatas / Custom)</option>
                <option value="Monitoring">Monitoring (Pantau Semua Cabang Realtime)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-300">No. WA Default (Opsional)</label>
              <input
                type="text"
                placeholder="6281234567890"
                value={newDefaultWa}
                onChange={(e) => setNewDefaultWa(e.target.value)}
                className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Branch Picker vs Create New Branch */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800 dark:text-slate-200">Pilih atau Buat Cabang Baru</span>
              <div className="inline-flex rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5">
                <button
                  type="button"
                  onClick={() => setBranchMode('existing')}
                  className={`px-3 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                    branchMode === 'existing'
                      ? 'bg-[#5b16f5] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Pilih Cabang Ada
                </button>
                <button
                  type="button"
                  onClick={() => setBranchMode('new')}
                  className={`px-3 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                    branchMode === 'new'
                      ? 'bg-[#5b16f5] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  + Buat Cabang Baru
                </button>
              </div>
            </div>

            {branchMode === 'existing' ? (
              <select
                value={selectedExistingBranch}
                onChange={(e) => setSelectedExistingBranch(e.target.value)}
                className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                {branches.map((br) => (
                  <option key={br} value={br}>
                    Cabang {br}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                required={branchMode === 'new'}
                placeholder="Ketik nama cabang baru, misal: Bandung / Tasikmalaya / Ciamis"
                value={customNewBranch}
                onChange={(e) => setCustomNewBranch(e.target.value)}
                className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-[#5b16f5]/40 px-3.5 py-2 rounded-xl font-semibold text-slate-900 dark:text-slate-100"
              />
            )}
          </div>

          {/* Permissions Matrix */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
              <p className="font-bold text-slate-800 dark:text-slate-200">Hak Akses Menu Samping</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {MENU_PERMISSION_LABELS.map((m) => (
                  <label key={m.key} className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      disabled={newRole === 'Superadmin'}
                      checked={newRole === 'Superadmin' ? true : newPermissions.menus[m.key]}
                      onChange={(e) =>
                        setNewPermissions((prev) => ({
                          ...prev,
                          menus: { ...prev.menus, [m.key]: e.target.checked }
                        }))
                      }
                      className="rounded border-slate-300 text-[#5b16f5] w-4 h-4 cursor-pointer"
                    />
                    <span className="text-slate-700 dark:text-slate-300 font-medium">{m.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
              <p className="font-bold text-slate-800 dark:text-slate-200">Hak Aksi &amp; Fitur Operasional</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ACTION_PERMISSION_LABELS.map((act) => (
                  <label key={act.key} className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      disabled={newRole === 'Superadmin'}
                      checked={newRole === 'Superadmin' ? true : newPermissions.actions[act.key]}
                      onChange={(e) =>
                        setNewPermissions((prev) => ({
                          ...prev,
                          actions: { ...prev.actions, [act.key]: e.target.checked }
                        }))
                      }
                      className="rounded border-slate-300 text-[#5b16f5] w-4 h-4 cursor-pointer"
                    />
                    <span className="text-slate-700 dark:text-slate-300 font-medium">{act.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isCreating}
              className="min-h-[42px] px-5 py-2.5 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
              <span>Buat Akun Cabang</span>
            </button>
          </div>
        </form>
      </section>

      {/* Accounts Table Card */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Daftar Akun &amp; Kontrol Hak Akses
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Kelola peran, cabang isolasi data, dan hak fitur tiap akun tanpa mengubah data akun eksisting secara massal.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAccounts()}
            disabled={isLoading}
            className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="p-5 border-b border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Cari username, role, atau cabang..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 pl-9 pr-4 py-2 rounded-xl text-xs text-slate-800 dark:text-slate-200"
            />
          </div>
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
          >
            <option value="All">Semua Cabang ({branches.length})</option>
            {branches.map((br) => (
              <option key={br} value={br}>
                Cabang {br}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[760px]">
            <thead>
              <tr className="bg-slate-50/80 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                <th className="py-3.5 px-4 pl-6 font-semibold">Username</th>
                <th className="py-3.5 px-3 font-semibold">Role</th>
                <th className="py-3.5 px-3 font-semibold">Cabang Data</th>
                <th className="py-3.5 px-3 font-semibold">Status</th>
                <th className="py-3.5 px-3 font-semibold">Ringkasan Hak Akses</th>
                <th className="py-3.5 px-3 font-semibold">Login Terakhir</th>
                <th className="py-3.5 px-4 pr-6 font-semibold text-right">Kelola</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#5b16f5]" />
                    Memuat daftar akun cabang...
                  </td>
                </tr>
              ) : filteredAccounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    Tidak ada akun yang sesuai pencarian.
                  </td>
                </tr>
              ) : (
                filteredAccounts.map((acc) => {
                  const isSelf = acc.username.toLowerCase() === currentUsername.toLowerCase();
                  const allowedMenuCount = Object.values(acc.permissions?.menus || {}).filter(Boolean).length;
                  const allowedActionCount = Object.values(acc.permissions?.actions || {}).filter(Boolean).length;
                  return (
                    <tr key={acc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-950/40">
                      <td className="py-3.5 px-4 pl-6 font-bold text-slate-900 dark:text-slate-100">
                        {acc.username}
                        {isSelf && (
                          <span className="ml-1.5 text-[10px] font-semibold text-[#5b16f5] dark:text-indigo-400">
                            (Sedang Login)
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 font-semibold">
                        <span
                          className={
                            acc.role.toLowerCase() === 'superadmin'
                              ? 'text-[#5b16f5] dark:text-indigo-400'
                              : acc.role.toLowerCase() === 'admin'
                              ? 'text-blue-600 dark:text-blue-400'
                              : acc.role.toLowerCase() === 'monitoring'
                              ? 'text-teal-600 dark:text-teal-400'
                              : 'text-slate-600 dark:text-slate-300'
                          }
                        >
                          {acc.role}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 font-semibold text-slate-800 dark:text-slate-200">{acc.cabang}</td>
                      <td className="py-3.5 px-3">
                        <span className={acc.isActive ? 'text-emerald-600 font-semibold' : 'text-rose-600 font-semibold'}>
                          {acc.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {acc.role.toLowerCase() === 'superadmin'
                          ? 'Semua Menu & Kontrol Penuh'
                          : acc.role.toLowerCase() === 'monitoring' && allowedMenuCount === 1 && acc.permissions?.menus?.monitoring
                          ? 'Monitoring Semua Cabang Realtime (Read-Only)'
                          : `${allowedMenuCount}/${MENU_PERMISSION_LABELS.length} Menu · ${allowedActionCount}/${ACTION_PERMISSION_LABELS.length} Aksi`}
                      </td>
                      <td className="py-3.5 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {acc.lastLoginAt || '-'}
                      </td>
                      <td className="py-3.5 px-4 pr-6 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(acc)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Hak Akses</span>
                          </button>
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(acc)}
                              title="Hapus akun"
                              className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Edit Account & Permissions Modal */}
      {editingAccount && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Edit Akun &amp; Hak Akses · {editingAccount.username}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Perubahan hak akses langsung berlaku di server backend.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 sm:p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">Role</label>
                  <select
                    value={editRole}
                    onChange={(e) => {
                      const r = e.target.value as 'Superadmin' | 'Admin' | 'User' | 'Monitoring';
                      setEditRole(r);
                      setEditPermissions(getDefaultPermissionsForRole(r));
                    }}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-bold text-slate-900 dark:text-slate-100 cursor-pointer"
                  >
                    <option value="Superadmin">Superadmin</option>
                    <option value="Admin">Admin</option>
                    <option value="User">User</option>
                    <option value="Monitoring">Monitoring</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">Cabang</label>
                  <input
                    type="text"
                    required
                    value={editCabang}
                    onChange={(e) => setEditCabang(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-semibold text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">No. WA Default</label>
                  <input
                    type="text"
                    value={editDefaultWa}
                    onChange={(e) => setEditDefaultWa(e.target.value)}
                    placeholder="6281234567890"
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Reset Password (Opsional)
                  </label>
                  <input
                    type="password"
                    value={editNewPassword}
                    onChange={(e) => setEditNewPassword(e.target.value)}
                    placeholder="Kosongkan jika tidak ubah password"
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editIsActive}
                  onChange={(e) => setEditIsActive(e.target.checked)}
                  className="rounded border-slate-300 text-[#5b16f5] w-4 h-4"
                />
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Akun Aktif (dapat login &amp; mengakses sistem)
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="font-bold text-slate-800 dark:text-slate-200">Menu Samping</p>
                  {MENU_PERMISSION_LABELS.map((m) => (
                    <label key={m.key} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={editRole === 'Superadmin'}
                        checked={editRole === 'Superadmin' ? true : editPermissions.menus[m.key]}
                        onChange={(e) =>
                          setEditPermissions((prev) => ({
                            ...prev,
                            menus: { ...prev.menus, [m.key]: e.target.checked }
                          }))
                        }
                        className="rounded border-slate-300 text-[#5b16f5] w-4 h-4"
                      />
                      <span className="text-slate-700 dark:text-slate-300">{m.label}</span>
                    </label>
                  ))}
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="font-bold text-slate-800 dark:text-slate-200">Hak Aksi Fitur</p>
                  {ACTION_PERMISSION_LABELS.map((act) => (
                    <label key={act.key} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={editRole === 'Superadmin'}
                        checked={editRole === 'Superadmin' ? true : editPermissions.actions[act.key]}
                        onChange={(e) =>
                          setEditPermissions((prev) => ({
                            ...prev,
                            actions: { ...prev.actions, [act.key]: e.target.checked }
                          }))
                        }
                        className="rounded border-slate-300 text-[#5b16f5] w-4 h-4"
                      />
                      <span className="text-slate-700 dark:text-slate-300">{act.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingAccount(null)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isSavingEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>Simpan Perubahan Akun</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-100 dark:bg-rose-950/50 text-rose-600">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Hapus Akun Cabang?</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Akun <strong>{deleteTarget.username}</strong> (Cabang {deleteTarget.cabang}) tidak akan bisa login lagi.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDeleteAccount}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Ya, Hapus Akun</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
