import React, { useMemo, useState } from 'react';
import {
  Package,
  Plus,
  Search,
  FileDown,
  Send,
  AlertTriangle,
  Pencil,
  Trash2,
  X,
  Loader2,
  CheckCircle2,
  Banknote,
  Flame,
  Wrench,
  Cpu,
  UserPlus,
  RefreshCw,
  Users,
  History,
  ArrowRight
} from 'lucide-react';
import {
  AccountWaConfig,
  AssetCondition,
  AssetCustomerUsage,
  AssetItem,
  AssetReplacementLog,
  UserAccount
} from '../types';
import { computeAssetSummary, generateAssetReportPdf } from '../utils/assetPdf';
import { buildApiUrl } from '../utils/apiClient';
import { canPerformAction } from '../utils/permissions';
import { getTodayStr } from '../utils';

interface AssetManagementProps {
  assets: AssetItem[];
  assetUsages: AssetCustomerUsage[];
  assetReplacements: AssetReplacementLog[];
  currentUser: UserAccount;
  authToken: string;
  accountWaConfig: AccountWaConfig;
  onAssetsChanged: (nextAssets: AssetItem[]) => void;
  onAssetStateChanged: (next: {
    assets?: AssetItem[];
    usages?: AssetCustomerUsage[];
    replacements?: AssetReplacementLog[];
  }) => void;
  onRefreshDatabase: (silent?: boolean) => Promise<void>;
  onNotify: (title: string, message: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

const ASSET_CATEGORIES = [
  'Perangkat Jaringan',
  'Kabel Fiber Optik',
  'OLT / ONT / Router',
  'Tiang & ODP / Closure',
  'Aksesoris & Peralatan'
];

function formatRupiah(val: number): string {
  const num = Number(val) || 0;
  const hasDecimal = num % 1 !== 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: hasDecimal ? 2 : 0,
    maximumFractionDigits: 2
  }).format(num);
}

type DisposalModalTarget =
  | { kind: 'stock'; item: AssetItem }
  | { kind: 'replacement'; item: AssetReplacementLog };

export default function AssetManagement({
  assets,
  assetUsages,
  assetReplacements,
  currentUser,
  authToken,
  accountWaConfig,
  onAssetsChanged,
  onAssetStateChanged,
  onRefreshDatabase,
  onNotify
}: AssetManagementProps) {
  const canManage = canPerformAction(currentUser, 'manageAssets');
  const canDispose = canPerformAction(currentUser, 'disposeAssets');

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [kondisiFilter, setKondisiFilter] = useState<'All' | AssetCondition>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Aktif' | 'Dijual' | 'Dimusnahkan'>('All');
  const [customerSearch, setCustomerSearch] = useState('');
  const [replacementFilter, setReplacementFilter] = useState<'All' | 'Menunggu' | 'Dijual' | 'Dimusnahkan'>('All');

  // Add / Edit Stock Modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<AssetItem | null>(null);
  const [namaAsset, setNamaAsset] = useState('');
  const [kategori, setKategori] = useState('Perangkat Jaringan');
  const [macAddress, setMacAddress] = useState('');
  const [kondisi, setKondisi] = useState<AssetCondition>('Normal');
  const [qtyTerpakai, setQtyTerpakai] = useState<string>('0');
  const [qtyBelumTerpakai, setQtyBelumTerpakai] = useState<string>('1');
  const [hargaSatuan, setHargaSatuan] = useState<string>('');
  const [catatan, setCatatan] = useState('');
  const [isSavingForm, setIsSavingForm] = useState(false);

  // Assign Asset to Customer Modal ("Aksi & Tindak Lanjut" -> "Pasang ke Pelanggan")
  const [assignTarget, setAssignTarget] = useState<AssetItem | null>(null);
  const [assignNamaPelanggan, setAssignNamaPelanggan] = useState('');
  const [assignQty, setAssignQty] = useState<string>('1');
  const [assignMacAddress, setAssignMacAddress] = useState('');
  const [assignTanggalPasang, setAssignTanggalPasang] = useState<string>(getTodayStr());
  const [assignCatatan, setAssignCatatan] = useState('');
  const [isAssigningCustomer, setIsAssigningCustomer] = useState(false);

  // Replace Damaged Customer Asset Modal
  const [replaceTarget, setReplaceTarget] = useState<AssetCustomerUsage | null>(null);
  const [replaceNewAssetId, setReplaceNewAssetId] = useState<string>('');
  const [replaceQty, setReplaceQty] = useState<string>('1');
  const [replaceNewMac, setReplaceNewMac] = useState<string>('');
  const [replaceDate, setReplaceDate] = useState<string>(getTodayStr());
  const [replaceReason, setReplaceReason] = useState<string>('');
  const [isReplacingAsset, setIsReplacingAsset] = useState(false);

  // Disposal Modal (Dijual -> Kas Saldo Utama vs Dimusnahkan)
  const [disposalTarget, setDisposalTarget] = useState<DisposalModalTarget | null>(null);
  const [disposalAction, setDisposalAction] = useState<'Dijual' | 'Dimusnahkan'>('Dijual');
  const [disposalNominal, setDisposalNominal] = useState<string>('');
  const [disposalDate, setDisposalDate] = useState<string>(getTodayStr());
  const [disposalNote, setDisposalNote] = useState<string>('');
  const [isProcessingDisposal, setIsProcessingDisposal] = useState(false);

  // Delete Asset confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<AssetItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Delete Inactive Customer Usage confirmation modal
  const [deleteUsageTarget, setDeleteUsageTarget] = useState<AssetCustomerUsage | null>(null);
  const [isDeletingUsage, setIsDeletingUsage] = useState(false);

  // Send PDF Report via WA modal
  const [isWaModalOpen, setIsWaModalOpen] = useState(false);
  const [waReceiver, setWaReceiver] = useState('');
  const [isSendingWaPdf, setIsSendingWaPdf] = useState(false);

  const branchAssets = useMemo(
    () => assets.filter((item) => !item.cabang || item.cabang === currentUser.cabang),
    [assets, currentUser.cabang]
  );

  const branchUsages = useMemo(
    () => assetUsages.filter((u) => !u.cabang || u.cabang === currentUser.cabang),
    [assetUsages, currentUser.cabang]
  );

  const branchReplacements = useMemo(
    () => assetReplacements.filter((r) => !r.cabang || r.cabang === currentUser.cabang),
    [assetReplacements, currentUser.cabang]
  );

  const summary = useMemo(
    () => computeAssetSummary(branchAssets, branchReplacements),
    [branchAssets, branchReplacements]
  );

  // Map active customer names per assetId so "Asset Terpakai (PCS)" column shows clear breakdown
  const customerNamesByAssetId = useMemo(() => {
    const map = new Map<string, string[]>();
    branchUsages.forEach((u) => {
      if (u.replacementStatus !== 'Aktif') return;
      const list = map.get(u.assetId) || [];
      if (!list.includes(u.namaPelanggan)) {
        list.push(u.namaPelanggan);
      }
      map.set(u.assetId, list);
    });
    return map;
  }, [branchUsages]);

  const filteredAssets = useMemo(() => {
    return branchAssets.filter((item) => {
      if (kondisiFilter !== 'All' && item.kondisi !== kondisiFilter) return false;
      if (statusFilter !== 'All' && item.disposalStatus !== statusFilter) return false;
      if (searchTerm.trim() !== '') {
        const q = searchTerm.toLowerCase();
        const customers = (customerNamesByAssetId.get(item.id) || []).join(' ').toLowerCase();
        if (
          !item.namaAsset.toLowerCase().includes(q) &&
          !(item.macAddress || '').toLowerCase().includes(q) &&
          !(item.kategori || '').toLowerCase().includes(q) &&
          !(item.catatan || '').toLowerCase().includes(q) &&
          !customers.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [branchAssets, kondisiFilter, statusFilter, searchTerm, customerNamesByAssetId]);

  const activeCustomerUsages = useMemo(() => {
    const active = branchUsages.filter((u) => u.replacementStatus === 'Aktif');
    if (!customerSearch.trim()) return active;
    const q = customerSearch.toLowerCase();
    return active.filter(
      (u) =>
        u.namaPelanggan.toLowerCase().includes(q) ||
        u.namaAsset.toLowerCase().includes(q) ||
        (u.macAddress || '').toLowerCase().includes(q)
    );
  }, [branchUsages, customerSearch]);

  const filteredReplacements = useMemo(() => {
    return branchReplacements.filter((r) => {
      if (replacementFilter !== 'All' && r.disposalStatus !== replacementFilter) return false;
      if (customerSearch.trim()) {
        const q = customerSearch.toLowerCase();
        if (
          !r.namaPelanggan.toLowerCase().includes(q) &&
          !r.oldNamaAsset.toLowerCase().includes(q) &&
          !r.newNamaAsset.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [branchReplacements, replacementFilter, customerSearch]);

  const eligibleReplacementAssets = useMemo(() => {
    const neededQty = Math.max(1, Math.floor(Number(replaceQty) || 1));
    return branchAssets.filter(
      (item) => item.kondisi === 'Normal' && Number(item.qtyBelumTerpakai) >= neededQty
    );
  }, [branchAssets, replaceQty]);

  const previewTotalHarga = useMemo(() => {
    const qtyT = Math.max(0, Math.floor(Number(qtyTerpakai) || 0));
    const qtyB = Math.max(0, Math.floor(Number(qtyBelumTerpakai) || 0));
    const harga = Math.max(0, Number(hargaSatuan) || 0);
    return (qtyT + qtyB) * harga;
  }, [qtyTerpakai, qtyBelumTerpakai, hargaSatuan]);

  const openCreateModal = () => {
    setEditingAsset(null);
    setNamaAsset('');
    setKategori('Perangkat Jaringan');
    setMacAddress('');
    setKondisi('Normal');
    setQtyTerpakai('0');
    setQtyBelumTerpakai('1');
    setHargaSatuan('');
    setCatatan('');
    setIsFormOpen(true);
  };

  const openEditModal = (item: AssetItem) => {
    setEditingAsset(item);
    setNamaAsset(item.namaAsset);
    setKategori(item.kategori || 'Perangkat Jaringan');
    setMacAddress(item.macAddress || '');
    setKondisi(item.kondisi);
    setQtyTerpakai(String(item.qtyTerpakai ?? 0));
    setQtyBelumTerpakai(String(item.qtyBelumTerpakai ?? 0));
    setHargaSatuan(String(item.hargaSatuan ?? 0));
    setCatatan(item.catatan || '');
    setIsFormOpen(true);
  };

  const openAssignModal = (item: AssetItem) => {
    setAssignTarget(item);
    setAssignNamaPelanggan('');
    setAssignQty('1');
    setAssignMacAddress('');
    setAssignTanggalPasang(getTodayStr());
    setAssignCatatan('');
  };

  const openReplaceModal = (usage: AssetCustomerUsage) => {
    setReplaceTarget(usage);
    const needed = Math.max(1, Number(usage.qty) || 1);
    setReplaceQty(String(needed));
    const candidates = branchAssets.filter(
      (a) => a.kondisi === 'Normal' && Number(a.qtyBelumTerpakai) >= needed
    );
    const sameFirst = candidates.find((c) => c.id === usage.assetId) || candidates[0];
    setReplaceNewAssetId(sameFirst ? sameFirst.id : '');
    setReplaceNewMac('');
    setReplaceDate(getTodayStr());
    setReplaceReason('Perangkat/Asset pelanggan rusak, diganti unit baru/normal');
  };

  const openStockDisposalModal = (item: AssetItem, defaultAction: 'Dijual' | 'Dimusnahkan' = 'Dijual') => {
    setDisposalTarget({ kind: 'stock', item });
    setDisposalAction(defaultAction);
    setDisposalNominal(String(Math.round(Number(item.totalHarga) || 0)));
    setDisposalDate(getTodayStr());
    setDisposalNote('');
  };

  const openReplacementDisposalModal = (
    rep: AssetReplacementLog,
    defaultAction: 'Dijual' | 'Dimusnahkan' = 'Dijual'
  ) => {
    setDisposalTarget({ kind: 'replacement', item: rep });
    setDisposalAction(defaultAction);
    setDisposalNominal(String(Math.round(Number(rep.nominalRusak) || 0)));
    setDisposalDate(getTodayStr());
    setDisposalNote('');
  };

  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!namaAsset.trim()) {
      onNotify('Nama Asset Wajib Diisi', 'Masukkan nama perangkat atau barang asset.', 'warning');
      return;
    }
    const qt = editingAsset ? Math.max(0, Math.floor(Number(qtyTerpakai) || 0)) : 0;
    const qb = Math.max(0, Math.floor(Number(qtyBelumTerpakai) || 0));
    if (qt + qb <= 0) {
      onNotify('Jumlah Stok Kosong', 'Isi Asset Belum Terpakai minimal 1 PCS.', 'warning');
      return;
    }

    setIsSavingForm(true);
    try {
      const payload = {
        namaAsset: namaAsset.trim(),
        kategori: kategori.trim() || 'Perangkat Jaringan',
        macAddress: macAddress.trim(),
        kondisi: editingAsset ? kondisi : 'Normal',
        qtyTerpakai: qt,
        qtyBelumTerpakai: qb,
        hargaSatuan: Math.max(0, Number(hargaSatuan) || 0),
        catatan: catatan.trim()
      };

      const url = editingAsset
        ? buildApiUrl(`api/assets/${encodeURIComponent(editingAsset.id)}`)
        : buildApiUrl('api/assets');

      const res = await fetch(url, {
        method: editingAsset ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!res.ok || !data.success || !data.asset) {
        onNotify('Gagal Menyimpan Asset', data.message || 'Gagal menyimpan data asset ke MySQL.', 'warning');
        return;
      }

      if (editingAsset) {
        onAssetsChanged(branchAssets.map((a) => (a.id === editingAsset.id ? data.asset : a)));
        onNotify('Asset Diperbarui', `Asset "${data.asset.namaAsset}" berhasil diperbarui.`, 'success');
      } else {
        onAssetsChanged([data.asset, ...branchAssets]);
        onNotify(
          'Asset Stok Ditambahkan',
          `Asset "${data.asset.namaAsset}" (${qb} PCS belum terpakai) siap dialokasikan ke pelanggan.`,
          'success'
        );
      }
      setIsFormOpen(false);
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghubungi server MySQL.', 'warning');
    } finally {
      setIsSavingForm(false);
    }
  };

  const handleConfirmAssignCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTarget) return;

    const custName = assignNamaPelanggan.trim();
    const qtyNum = Math.floor(Number(assignQty) || 0);
    if (!custName) {
      onNotify('Nama Pelanggan Wajib Diisi', 'Masukkan nama pelanggan yang memakai asset ini.', 'warning');
      return;
    }
    if (qtyNum < 1 || qtyNum > assignTarget.qtyBelumTerpakai) {
      onNotify(
        'Jumlah PCS Tidak Valid',
        `Jumlah pasang harus antara 1 s/d ${assignTarget.qtyBelumTerpakai} PCS.`,
        'warning'
      );
      return;
    }

    setIsAssigningCustomer(true);
    try {
      const res = await fetch(buildApiUrl(`api/assets/${encodeURIComponent(assignTarget.id)}/assign-customer`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          namaPelanggan: custName,
          qty: qtyNum,
          macAddress: assignMacAddress.trim(),
          tanggalPasang: assignTanggalPasang || getTodayStr(),
          catatan: assignCatatan.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.asset || !data.usage) {
        onNotify('Gagal Memasang Asset', data.message || 'Gagal mencatat pemakaian pelanggan.', 'warning');
        return;
      }

      onAssetStateChanged({
        assets: branchAssets.map((a) => (a.id === assignTarget.id ? data.asset : a)),
        usages: [data.usage, ...branchUsages]
      });
      setAssignTarget(null);
      onNotify(
        'Asset Terpakai Pelanggan Tercatat',
        `${qtyNum} PCS "${data.asset.namaAsset}" terpasang ke pelanggan ${custName}.`,
        'success'
      );
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghubungi server MySQL.', 'warning');
    } finally {
      setIsAssigningCustomer(false);
    }
  };

  const handleConfirmReplaceAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replaceTarget) return;

    if (!replaceNewAssetId) {
      onNotify(
        'Pilih Asset Pengganti',
        'Pilih asset barang kondisi Normal yang memiliki stok belum terpakai.',
        'warning'
      );
      return;
    }

    const rQty = Math.floor(Number(replaceQty) || 0);
    if (rQty < 1 || rQty > replaceTarget.qty) {
      onNotify('Jumlah Tidak Valid', `Jumlah yang diganti harus 1 s/d ${replaceTarget.qty} PCS.`, 'warning');
      return;
    }

    setIsReplacingAsset(true);
    try {
      const res = await fetch(buildApiUrl(`api/asset-usages/${encodeURIComponent(replaceTarget.id)}/replace`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          newAssetId: replaceNewAssetId,
          replaceQty: rQty,
          newMacAddress: replaceNewMac.trim(),
          tanggalGanti: replaceDate || getTodayStr(),
          alasan: replaceReason.trim() || 'Pergantian perangkat/asset rusak pelanggan'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Gagal Mengganti Asset', data.message || 'Gagal memproses pergantian asset rusak.', 'warning');
        return;
      }

      onAssetStateChanged({
        assets: Array.isArray(data.assets) ? data.assets : undefined,
        usages: Array.isArray(data.usages) ? data.usages : undefined,
        replacements: Array.isArray(data.replacements) ? data.replacements : undefined
      });
      setReplaceTarget(null);
      onNotify(
        'Pergantian Asset Rusak Berhasil',
        `Asset rusak pelanggan ${replaceTarget.namaPelanggan} (${rQty} PCS) dicatat ke Riwayat Pergantian & Nominal Barang Rusak.`,
        'success'
      );
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghubungi server MySQL.', 'warning');
    } finally {
      setIsReplacingAsset(false);
    }
  };

  const handleConfirmDisposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disposalTarget) return;

    const nom = Math.max(0, Number(disposalNominal) || 0);
    if (disposalAction === 'Dijual' && nom <= 0) {
      onNotify(
        'Nominal Harga Jual Wajib',
        'Masukkan nominal harga jual (> Rp 0) agar otomatis menambah kas saldo utama.',
        'warning'
      );
      return;
    }

    setIsProcessingDisposal(true);
    try {
      if (disposalTarget.kind === 'replacement') {
        const rep = disposalTarget.item;
        const res = await fetch(buildApiUrl(`api/asset-replacements/${encodeURIComponent(rep.id)}/dispose`), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`
          },
          body: JSON.stringify({
            action: disposalAction,
            nominal: disposalAction === 'Dijual' ? nom : 0,
            tanggal: disposalDate || getTodayStr(),
            note: disposalNote.trim()
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success || !data.replacement) {
          onNotify('Gagal Memproses Asset Rusak', data.message || 'Tidak dapat memproses tindak lanjut asset rusak.', 'warning');
          return;
        }

        onAssetStateChanged({
          replacements: branchReplacements.map((r) => (r.id === rep.id ? data.replacement : r))
        });
        setDisposalTarget(null);

        if (disposalAction === 'Dijual') {
          await onRefreshDatabase(true);
          onNotify(
            'Asset Rusak Dijual -> Kas Saldo Utama Bertambah',
            `Penjualan asset rusak (${rep.oldNamaAsset} · ${rep.namaPelanggan}) senilai ${formatRupiah(nom)} otomatis ditambahkan ke Kas Saldo Utama cabang ${currentUser.cabang}.`,
            'success'
          );
        } else {
          onNotify(
            'Asset Rusak Dimusnahkan',
            `Asset rusak "${rep.oldNamaAsset}" (${rep.namaPelanggan}) ditandai dimusnahkan (tidak masuk saldo kas).`,
            'info'
          );
        }
      } else {
        const stockItem = disposalTarget.item;
        const res = await fetch(buildApiUrl(`api/assets/${encodeURIComponent(stockItem.id)}/dispose`), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`
          },
          body: JSON.stringify({
            action: disposalAction,
            nominal: disposalAction === 'Dijual' ? nom : 0,
            tanggal: disposalDate || getTodayStr(),
            note: disposalNote.trim()
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success || !data.asset) {
          onNotify('Gagal Memproses Asset Rusak', data.message || 'Tidak dapat memproses tindak lanjut asset.', 'warning');
          return;
        }

        onAssetsChanged(branchAssets.map((a) => (a.id === stockItem.id ? data.asset : a)));
        setDisposalTarget(null);

        if (disposalAction === 'Dijual') {
          await onRefreshDatabase(true);
          onNotify(
            'Asset Rusak Dijual -> Kas Saldo Utama Bertambah',
            `Hasil penjualan ${formatRupiah(nom)} otomatis dicatat ke Kas Saldo Utama cabang ${currentUser.cabang}.`,
            'success'
          );
        } else {
          onNotify(
            'Asset Rusak Dimusnahkan',
            `Asset "${stockItem.namaAsset}" ditandai dimusnahkan (tidak masuk ke saldo kas).`,
            'info'
          );
        }
      }
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghubungi server MySQL.', 'warning');
    } finally {
      setIsProcessingDisposal(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const res = await fetch(buildApiUrl(`api/assets/${encodeURIComponent(deleteTarget.id)}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Penghapusan Gagal', data.message || 'Gagal menghapus data asset.', 'warning');
        return;
      }
      onAssetsChanged(branchAssets.filter((a) => a.id !== deleteTarget.id));
      onNotify('Asset Dihapus', `Asset "${deleteTarget.namaAsset}" dihapus dari cabang ${currentUser.cabang}.`, 'success');
      setDeleteTarget(null);
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghapus data asset.', 'warning');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmDeleteUsage = async () => {
    if (!deleteUsageTarget) return;
    setIsDeletingUsage(true);
    try {
      const res = await fetch(buildApiUrl(`api/asset-usages/${encodeURIComponent(deleteUsageTarget.id)}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onNotify('Penghapusan Gagal', data.message || 'Gagal menghapus data pelanggan tidak aktif.', 'warning');
        return;
      }

      onAssetStateChanged({
        assets: Array.isArray(data.assets) ? data.assets : undefined,
        usages: Array.isArray(data.usages)
          ? data.usages
          : branchUsages.filter((u) => u.id !== deleteUsageTarget.id)
      });
      const returnedText =
        data.returnedQty && Number(data.returnedQty) > 0
          ? ` (${data.returnedQty} PCS dikembalikan ke stok Belum Terpakai)`
          : '';
      onNotify(
        'Pelanggan Tidak Aktif Dihapus',
        `Data pelanggan "${deleteUsageTarget.namaPelanggan}" telah dihapus${returnedText}.`,
        'success'
      );
      setDeleteUsageTarget(null);
    } catch (err: any) {
      onNotify('Kendala Jaringan', err?.message || 'Gagal menghapus data pelanggan dari MySQL.', 'warning');
    } finally {
      setIsDeletingUsage(false);
    }
  };

  const handleDownloadPdf = () => {
    const targetList = filteredAssets.length > 0 ? filteredAssets : branchAssets;
    const { blob, fileName } = generateAssetReportPdf({
      assets: targetList,
      usages: branchUsages,
      replacements: branchReplacements,
      cabang: currentUser.cabang,
      operatorName: currentUser.username
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify('PDF Asset Diunduh', `Laporan ${fileName} berhasil dibuat dan diunduh.`, 'success');
  };

  const openWaPdfModal = () => {
    const defaultReceiver =
      waReceiver ||
      accountWaConfig.receivers[0] ||
      currentUser.defaultWaReceiver ||
      '';
    setWaReceiver(defaultReceiver);
    setIsWaModalOpen(true);
  };

  const handleSendPdfViaWa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!waReceiver.trim()) {
      onNotify('Tujuan WA Kosong', 'Masukkan nomor WhatsApp atau ID grup (@g.us) penerima laporan PDF.', 'warning');
      return;
    }

    setIsSendingWaPdf(true);
    try {
      const targetList = filteredAssets.length > 0 ? filteredAssets : branchAssets;
      const { base64, fileName, summary: pdfSummary } = generateAssetReportPdf({
        assets: targetList,
        usages: branchUsages,
        replacements: branchReplacements,
        cabang: currentUser.cabang,
        operatorName: currentUser.username
      });

      const res = await fetch(buildApiUrl('api/kirimi/send-asset-report'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          receiver: waReceiver.trim(),
          deviceId: accountWaConfig.deviceId || '',
          pdfBase64: base64,
          fileName,
          summary: pdfSummary
        })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        onNotify(
          'Laporan PDF Asset Terkirim',
          data.message || `PDF inventaris asset terkirim ke WhatsApp ${waReceiver}.`,
          'success'
        );
        setIsWaModalOpen(false);
      } else {
        onNotify('Gagal Kirim PDF WA', data.message || 'Gagal mengirim lampiran PDF via API Kirimi.', 'warning');
      }
    } catch (err: any) {
      onNotify('Kendala Pengiriman WA', err?.message || 'Gagal menghubungi proxy Kirimi.', 'warning');
    } finally {
      setIsSendingWaPdf(false);
    }
  };

  const scrollToReplacementHistory = () => {
    setReplacementFilter('Menunggu');
    const el = document.getElementById('asset-replacement-history-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const pendingReplacementCount = useMemo(
    () => branchReplacements.filter((r) => r.disposalStatus === 'Menunggu').length,
    [branchReplacements]
  );

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Top 4 Gradient KPI Cards matching Dasbor */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#6d28f6] via-[#5b16f5] to-[#4311cc] text-white shadow-md flex flex-col justify-between min-h-[132px]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-white/90">Total Nilai Asset Aktif</span>
            <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
              {summary.totalItems} item
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 mt-4">
            <div className="min-w-0">
              <p className="text-[11px] text-white/75 font-medium truncate">
                {summary.totalQtyTerpakai + summary.totalQtyBelumTerpakai} PCS Normal · {currentUser.cabang}
              </p>
              <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                {formatRupiah(summary.totalAssetValue)}
              </p>
            </div>
            <Package className="w-8 h-8 text-white/30 shrink-0" />
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#2793fa] via-[#1279ef] to-[#085cd1] text-white shadow-md flex flex-col justify-between min-h-[132px]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-white/90">Terpakai Pelanggan &amp; Stok</span>
            <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
              {activeCustomerUsages.length} pelanggan aktif
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 mt-4">
            <div className="min-w-0">
              <p className="text-[11px] text-white/75 font-medium">Terpakai / Belum Terpakai</p>
              <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                {summary.totalQtyTerpakai} / {summary.totalQtyBelumTerpakai} PCS
              </p>
            </div>
            <Cpu className="w-8 h-8 text-white/30 shrink-0" />
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fc5a5a] via-[#f64343] to-[#e02828] text-white shadow-md flex flex-col justify-between min-h-[132px]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-white/90">Total Nominal Barang Rusak</span>
            <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
              {summary.totalRusakQty} PCS · Menunggu: {formatRupiah(summary.totalRusakAktifValue)}
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 mt-4">
            <div className="min-w-0">
              <p className="text-[11px] text-white/75 font-medium">Dari Pergantian Pelanggan &amp; Stok</p>
              <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                {formatRupiah(summary.totalRusakAllValue)}
              </p>
            </div>
            <AlertTriangle className="w-8 h-8 text-white/30 shrink-0" />
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fb9b43] via-[#f78223] to-[#ea6408] text-white shadow-md flex flex-col justify-between min-h-[132px]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-white/90">Hasil Jual Asset Rusak</span>
            <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
              Musnah: {formatRupiah(summary.totalDimusnahkanValue)}
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 mt-4">
            <div className="min-w-0">
              <p className="text-[11px] text-white/75 font-medium">Masuk ke Kas Saldo Utama</p>
              <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                {formatRupiah(summary.totalDijualMasukKas)}
              </p>
            </div>
            <Banknote className="w-8 h-8 text-white/30 shrink-0" />
          </div>
        </div>
      </div>

      {/* Pending Damaged Asset Action Banner */}
      {summary.totalRusakAktifValue > 0 && (
        <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Wrench className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="text-xs">
              <p className="font-bold text-rose-900 dark:text-rose-200">
                Ada Barang Asset Rusak Menunggu Tindak Lanjut Senilai {formatRupiah(summary.totalRusakAktifValue)}
                {pendingReplacementCount > 0 ? ` (${pendingReplacementCount} Pergantian Pelanggan)` : ''}
              </p>
              <p className="text-rose-700 dark:text-rose-300 mt-0.5 leading-relaxed">
                Pilih <strong>Dijual</strong> (input nominal harga jual dan otomatis menambah Kas Saldo Utama) atau{' '}
                <strong>Dimusnahkan</strong> (tidak masuk saldo kas).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={scrollToReplacementHistory}
            className="shrink-0 min-h-[36px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
          >
            Tindak Lanjuti Barang Rusak
          </button>
        </div>
      )}

      {/* SECTION 1: Main Stock Inventory Table */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                1. Inventaris Stok Asset Barang · Cabang {currentUser.cabang}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                Alur: Tambah Stok Asset (Belum Terpakai) → Klik <strong>Pasang ke Pelanggan</strong> di kolom Aksi &amp; Tindak Lanjut untuk mencatat Asset Terpakai.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:inline-flex items-center gap-2.5 shrink-0">
              {canManage && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="col-span-2 sm:col-span-1 h-10 bg-[#5b16f5] hover:bg-[#4c13e3] text-white text-xs font-semibold px-4 rounded-xl inline-flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Tambah Asset Barang</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleDownloadPdf}
                className="h-10 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold px-4 rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileDown className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" />
                <span>Report PDF</span>
              </button>

              <button
                type="button"
                onClick={openWaPdfModal}
                className="h-10 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-4 rounded-xl inline-flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span>Kirim PDF ke WA</span>
              </button>
            </div>
          </div>

          {/* Filters Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Cari nama barang, pelanggan, MAC address..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 pl-9 pr-8 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={kondisiFilter}
              onChange={(e) => setKondisiFilter(e.target.value as 'All' | AssetCondition)}
              className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
            >
              <option value="All">Semua Kondisi Stok</option>
              <option value="Normal">Kondisi Normal</option>
              <option value="Rusak">Kondisi Rusak (Stok Langsung)</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'All' | 'Aktif' | 'Dijual' | 'Dimusnahkan')}
              className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
            >
              <option value="All">Semua Status Inventaris</option>
              <option value="Aktif">Status Aktif / Tersimpan</option>
              <option value="Dijual">Rusak - Sudah Dijual (Kas)</option>
              <option value="Dimusnahkan">Rusak - Dimusnahkan</option>
            </select>
          </div>
        </div>

        {/* Desktop Stock Table */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[960px]">
            <thead>
              <tr className="bg-slate-50/80 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                <th className="py-3.5 px-4 pl-6 font-semibold">Nama Asset Barang</th>
                <th className="py-3.5 px-3 font-semibold">MAC Address</th>
                <th className="py-3.5 px-3 font-semibold">Kondisi</th>
                <th className="py-3.5 px-3 font-semibold text-right">Asset Terpakai (PCS)</th>
                <th className="py-3.5 px-3 font-semibold text-right">Asset Belum Terpakai (PCS)</th>
                <th className="py-3.5 px-3 font-semibold text-right">Harga Asset / PCS</th>
                <th className="py-3.5 px-3 font-semibold text-right">Total Harga Asset</th>
                <th className="py-3.5 px-4 pr-6 font-semibold text-right">Aksi &amp; Tindak Lanjut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredAssets.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-10 text-center text-slate-500 dark:text-slate-400">
                    <Package className="w-7 h-7 opacity-25 mx-auto mb-2" />
                    Belum ada data stok asset barang di Cabang {currentUser.cabang}. Klik <strong>Tambah Asset Barang</strong> untuk mulai mendata stok.
                  </td>
                </tr>
              ) : (
                filteredAssets.map((item) => {
                  const isRusakAktif = item.kondisi === 'Rusak' && item.disposalStatus === 'Aktif';
                  const canAssign = item.kondisi === 'Normal' && item.qtyBelumTerpakai > 0 && canManage;
                  const custList = customerNamesByAssetId.get(item.id) || [];
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-950/40 transition-colors">
                      <td className="py-3.5 px-4 pl-6">
                        <p className="font-bold text-slate-900 dark:text-slate-100">{item.namaAsset}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {item.kategori || 'Perangkat Jaringan'}
                          {item.catatan ? ` · ${item.catatan}` : ''}
                        </p>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {item.macAddress || <span className="text-slate-400 italic">- (Opsional)</span>}
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <div className="space-y-0.5">
                          <span
                            className={`font-bold ${
                              item.kondisi === 'Rusak'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {item.kondisi}
                          </span>
                          {item.kondisi === 'Rusak' && item.disposalStatus === 'Dijual' && (
                            <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                              Dijual: {formatRupiah(item.disposalNominal)}
                            </p>
                          )}
                          {item.kondisi === 'Rusak' && item.disposalStatus === 'Dimusnahkan' && (
                            <p className="text-[11px] font-semibold text-slate-500">Dimusnahkan</p>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-right">
                        <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                          {item.qtyTerpakai}
                        </span>
                        {custList.length > 0 && (
                          <p className="text-[10px] text-indigo-600 dark:text-indigo-400 font-medium truncate max-w-[160px] ml-auto mt-0.5" title={custList.join(', ')}>
                            {custList.length} pelanggan ({custList.slice(0, 2).join(', ')}{custList.length > 2 ? ', ...' : ''})
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                        {item.qtyBelumTerpakai}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatRupiah(item.hargaSatuan)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatRupiah(item.totalHarga)}
                      </td>
                      <td className="py-3.5 px-4 pr-6 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canAssign && (
                            <button
                              type="button"
                              onClick={() => openAssignModal(item)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#5b16f5] hover:bg-[#4c13e3] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>Pasang ke Pelanggan</span>
                            </button>
                          )}
                          {isRusakAktif && canDispose && (
                            <button
                              type="button"
                              onClick={() => openStockDisposalModal(item, 'Dijual')}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Dijual / Musnahkan
                            </button>
                          )}
                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(item)}
                                title="Edit Asset"
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(item)}
                                title="Hapus Asset"
                                className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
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

        {/* Mobile / Tablet Stock Card View */}
        <div className="block lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {filteredAssets.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada data stok asset barang yang sesuai filter.
            </div>
          ) : (
            filteredAssets.map((item) => {
              const isRusakAktif = item.kondisi === 'Rusak' && item.disposalStatus === 'Aktif';
              const canAssign = item.kondisi === 'Normal' && item.qtyBelumTerpakai > 0 && canManage;
              const custList = customerNamesByAssetId.get(item.id) || [];
              return (
                <div key={item.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">{item.namaAsset}</p>
                      <p className="text-[11px] text-slate-400">
                        {item.kategori || 'Perangkat Jaringan'} · MAC: {item.macAddress || '-'}
                      </p>
                    </div>
                    <span
                      className={`font-bold shrink-0 ${
                        item.kondisi === 'Rusak'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {item.kondisi}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 bg-slate-50 dark:bg-slate-950/60 rounded-xl p-2.5 font-mono tabular-nums">
                    <div>
                      <span className="block text-[10px] text-slate-400 font-sans">Terpakai</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200">{item.qtyTerpakai} PCS</span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-400 font-sans">Belum</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200">{item.qtyBelumTerpakai} PCS</span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-400 font-sans">Harga/PCS</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200">{formatRupiah(item.hargaSatuan)}</span>
                    </div>
                  </div>

                  {custList.length > 0 && (
                    <p className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">
                      Dipakai pelanggan: {custList.join(', ')}
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                    <div>
                      <span className="text-[11px] text-slate-400 block">Total Harga Asset</span>
                      <span className="text-sm font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatRupiah(item.totalHarga)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {canAssign && (
                        <button
                          type="button"
                          onClick={() => openAssignModal(item)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#5b16f5] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Pasang ke Pelanggan</span>
                        </button>
                      )}
                      {isRusakAktif && canDispose && (
                        <button
                          type="button"
                          onClick={() => openStockDisposalModal(item, 'Dijual')}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Dijual / Musnahkan
                        </button>
                      )}
                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            className="p-2 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* SECTION 2: Dedicated Table for Customer Asset Allocation (Nama Pelanggan & Asset Terpakai) */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                2. Daftar Asset Terpakai Pelanggan ({activeCustomerUsages.length} Pemakaian Aktif)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Menampilkan <strong>Nama Pelanggan</strong> dan <strong>Nama Asset Barang</strong> yang sedang terpakai. Jika perangkat pelanggan rusak, klik <strong>Ganti Asset Rusak</strong> untuk mengganti ke unit baru/normal.
              </p>
            </div>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Cari nama pelanggan / asset..."
              value={customerSearch}
              onChange={(e) => setCustomerSearch(e.target.value)}
              className="w-full min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 pl-9 pr-8 py-1.5 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
            {customerSearch && (
              <button
                type="button"
                onClick={() => setCustomerSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Desktop Customer Usage Table */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[880px]">
            <thead>
              <tr className="bg-slate-50/80 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                <th className="py-3.5 px-4 pl-6 font-semibold">Nama Pelanggan</th>
                <th className="py-3.5 px-3 font-semibold">Nama Asset Barang Terpakai</th>
                <th className="py-3.5 px-3 font-semibold">MAC Address</th>
                <th className="py-3.5 px-3 font-semibold text-right">Jumlah (PCS)</th>
                <th className="py-3.5 px-3 font-semibold">Tanggal Pasang</th>
                <th className="py-3.5 px-3 font-semibold">Kondisi</th>
                <th className="py-3.5 px-3 font-semibold text-right">Nilai Asset</th>
                <th className="py-3.5 px-4 pr-6 font-semibold text-right">Aksi Pergantian Asset</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {activeCustomerUsages.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-500 dark:text-slate-400">
                    Belum ada asset barang yang dialokasikan ke pelanggan. Klik tombol <strong>Pasang ke Pelanggan</strong> pada tabel stok di atas.
                  </td>
                </tr>
              ) : (
                activeCustomerUsages.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-950/40 transition-colors">
                    <td className="py-3.5 px-4 pl-6">
                      <p className="font-bold text-slate-900 dark:text-slate-100">{u.namaPelanggan}</p>
                      {u.catatan && (
                        <p className="text-[11px] text-slate-400 mt-0.5 truncate max-w-[200px]">{u.catatan}</p>
                      )}
                    </td>
                    <td className="py-3.5 px-3 font-semibold text-slate-800 dark:text-slate-200">
                      {u.namaAsset}
                    </td>
                    <td className="py-3.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {u.macAddress || '-'}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      {u.qty} PCS
                    </td>
                    <td className="py-3.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {u.tanggalPasang}
                    </td>
                    <td className="py-3.5 px-3">
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">{u.kondisi}</span>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatRupiah(u.totalNominal)}
                    </td>
                    <td className="py-3.5 px-4 pr-6 text-right">
                      {canManage ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openReplaceModal(u)}
                            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Ganti Asset Rusak</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteUsageTarget(u)}
                            title="Hapus pelanggan yang sudah tidak aktif"
                            className="px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Terpasang</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Customer Usage Cards */}
        <div className="block lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {activeCustomerUsages.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada data asset terpakai pelanggan.
            </div>
          ) : (
            activeCustomerUsages.map((u) => (
              <div key={u.id} className="p-4 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">{u.namaPelanggan}</p>
                    <p className="font-semibold text-indigo-600 dark:text-indigo-400">{u.namaAsset}</p>
                  </div>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">{u.kondisi}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  <span>{u.qty} PCS · MAC: {u.macAddress || '-'}</span>
                  <span>{u.tanggalPasang}</span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                    {formatRupiah(u.totalNominal)}
                  </span>
                  {canManage && (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openReplaceModal(u)}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Ganti Rusak</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteUsageTarget(u)}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* SECTION 3: Riwayat Pergantian Asset Pelanggan & Penanganan Barang Rusak (Dijual / Dimusnahkan) */}
      <section
        id="asset-replacement-history-section"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs overflow-hidden"
      >
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                3. Riwayat Pergantian Asset Pelanggan &amp; Barang Rusak ({branchReplacements.length} Catatan)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Barang berkondisi <strong>Rusak</strong> dihitung dari pergantian perangkat pelanggan di sini. Pilih <strong>Dijual</strong> (menambah Kas Saldo Utama) atau <strong>Dimusnahkan</strong>.
              </p>
            </div>
          </div>

          <select
            value={replacementFilter}
            onChange={(e) => setReplacementFilter(e.target.value as 'All' | 'Menunggu' | 'Dijual' | 'Dimusnahkan')}
            className="w-full lg:w-64 min-h-[38px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
          >
            <option value="All">Semua Status Barang Rusak</option>
            <option value="Menunggu">Menunggu Dijual / Dimusnahkan</option>
            <option value="Dijual">Sudah Dijual (Masuk Kas)</option>
            <option value="Dimusnahkan">Sudah Dimusnahkan</option>
          </select>
        </div>

        {/* Desktop Replacement History Table */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[920px]">
            <thead>
              <tr className="bg-slate-50/80 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                <th className="py-3.5 px-4 pl-6 font-semibold">Tanggal Ganti</th>
                <th className="py-3.5 px-3 font-semibold">Nama Pelanggan</th>
                <th className="py-3.5 px-3 font-semibold">Asset Rusak (Diganti)</th>
                <th className="py-3.5 px-3 font-semibold">Diganti ke Asset Baru (Normal)</th>
                <th className="py-3.5 px-3 font-semibold text-right">Qty</th>
                <th className="py-3.5 px-3 font-semibold text-right">Nominal Barang Rusak</th>
                <th className="py-3.5 px-4 pr-6 font-semibold text-right">Aksi (Dijual / Dimusnahkan)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredReplacements.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500 dark:text-slate-400">
                    Belum ada riwayat pergantian asset rusak pelanggan di Cabang {currentUser.cabang}.
                  </td>
                </tr>
              ) : (
                filteredReplacements.map((rep) => (
                  <tr key={rep.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-950/40 transition-colors">
                    <td className="py-3.5 px-4 pl-6 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {rep.tanggalGanti}
                    </td>
                    <td className="py-3.5 px-3 font-bold text-slate-900 dark:text-slate-100">
                      {rep.namaPelanggan}
                    </td>
                    <td className="py-3.5 px-3">
                      <p className="font-semibold text-rose-600 dark:text-rose-400">{rep.oldNamaAsset}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {rep.oldMacAddress ? `MAC: ${rep.oldMacAddress}` : 'Rusak'}
                        {rep.alasan ? ` · ${rep.alasan}` : ''}
                      </p>
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                        <span>{rep.newNamaAsset}</span>
                      </div>
                      {rep.newMacAddress && (
                        <p className="text-[11px] font-mono text-slate-400 mt-0.5">MAC: {rep.newMacAddress}</p>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                      {rep.qty} PCS
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                      {formatRupiah(rep.nominalRusak)}
                    </td>
                    <td className="py-3.5 px-4 pr-6 text-right">
                      {rep.disposalStatus === 'Menunggu' ? (
                        canDispose ? (
                          <button
                            type="button"
                            onClick={() => openReplacementDisposalModal(rep, 'Dijual')}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Dijual / Dimusnahkan
                          </button>
                        ) : (
                          <span className="text-[11px] font-semibold text-amber-600">Menunggu</span>
                        )
                      ) : rep.disposalStatus === 'Dijual' ? (
                        <div className="text-right">
                          <span className="inline-block text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                            Dijual · +Kas {formatRupiah(rep.disposalNominal)}
                          </span>
                          {rep.disposalDate && (
                            <p className="text-[10px] text-slate-400 font-mono">
                              {rep.disposalDate}{rep.disposalNote ? ` · ${rep.disposalNote}` : ''}
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="text-right">
                          <span className="inline-block text-[11px] font-bold text-slate-500">
                            Dimusnahkan (Non-Kas)
                          </span>
                          {rep.disposalDate && (
                            <p className="text-[10px] text-slate-400 font-mono">
                              {rep.disposalDate}{rep.disposalNote ? ` · ${rep.disposalNote}` : ''}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Replacement History Cards */}
        <div className="block lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {filteredReplacements.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada riwayat pergantian asset rusak pelanggan.
            </div>
          ) : (
            filteredReplacements.map((rep) => (
              <div key={rep.id} className="p-4 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">{rep.namaPelanggan}</p>
                    <p className="text-[11px] font-mono text-slate-400">{rep.tanggalGanti} · {rep.qty} PCS</p>
                  </div>
                  <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                    {formatRupiah(rep.nominalRusak)}
                  </span>
                </div>
                <div className="bg-slate-50 dark:bg-slate-950/60 rounded-xl p-2.5 space-y-1 text-[11px]">
                  <p className="text-rose-600 dark:text-rose-400 font-semibold">Rusak: {rep.oldNamaAsset}</p>
                  <p className="text-emerald-600 dark:text-emerald-400 font-semibold">Diganti: {rep.newNamaAsset}</p>
                </div>
                <div className="flex items-center justify-end pt-1">
                  {rep.disposalStatus === 'Menunggu' && canDispose ? (
                    <button
                      type="button"
                      onClick={() => openReplacementDisposalModal(rep, 'Dijual')}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Dijual / Dimusnahkan
                    </button>
                  ) : rep.disposalStatus === 'Dijual' ? (
                    <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                      Dijual · +Kas {formatRupiah(rep.disposalNominal)}
                    </span>
                  ) : (
                    <span className="text-[11px] font-bold text-slate-500">Dimusnahkan (Non-Kas)</span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* MODAL 1: Add / Edit Stock Asset Barang */}
      {isFormOpen && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {editingAsset ? 'Edit Stok Asset Barang' : 'Tambah Asset Barang Baru (Stok Gudang)'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Cabang {currentUser.cabang} · Input stok belum terpakai terlebih dahulu
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAsset} className="p-5 sm:p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2 space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Nama Asset Barang *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: ONT ZTE F609 / Mikrotik CCR1009 / Kabel FO 12 Core"
                    value={namaAsset}
                    onChange={(e) => setNamaAsset(e.target.value)}
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-[#5b16f5]/30"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Kategori Asset
                  </label>
                  <select
                    value={kategori}
                    onChange={(e) => setKategori(e.target.value)}
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-slate-900 dark:text-slate-100 font-semibold cursor-pointer"
                  >
                    {ASSET_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    MAC Address (Opsional)
                  </label>
                  <input
                    type="text"
                    placeholder="Contoh: D4:CA:6D:11:22:33"
                    value={macAddress}
                    onChange={(e) => setMacAddress(e.target.value)}
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#5b16f5]/30"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Asset Belum Terpakai (PCS) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={qtyBelumTerpakai}
                    onChange={(e) => setQtyBelumTerpakai(e.target.value)}
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl font-mono font-bold text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Harga Asset (Per PCS) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    placeholder="Contoh: 250000"
                    value={hargaSatuan}
                    onChange={(e) => setHargaSatuan(e.target.value)}
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl font-mono font-bold text-slate-900 dark:text-slate-100"
                  />
                </div>

                {editingAsset && (
                  <>
                    <div className="space-y-1.5">
                      <label className="block font-semibold text-slate-700 dark:text-slate-300">
                        Kondisi Stok
                      </label>
                      <select
                        value={kondisi}
                        onChange={(e) => setKondisi(e.target.value as AssetCondition)}
                        className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-bold text-slate-900 dark:text-slate-100 cursor-pointer"
                      >
                        <option value="Normal">Normal</option>
                        <option value="Rusak">Rusak</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block font-semibold text-slate-700 dark:text-slate-300">
                        Asset Terpakai (PCS)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={qtyTerpakai}
                        onChange={(e) => setQtyTerpakai(e.target.value)}
                        className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl font-mono font-bold text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </>
                )}

                <div className="sm:col-span-2 space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Catatan Lokasi / Keterangan (Opsional)
                  </label>
                  <input
                    type="text"
                    placeholder="Contoh: Gudang Cabang / Rak Perangkat ONT"
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {!editingAsset && (
                <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-900/50 text-[11px] text-blue-800 dark:text-blue-200">
                  Setelah stok tersimpan, gunakan tombol <strong>Pasang ke Pelanggan</strong> di kolom <strong>Aksi &amp; Tindak Lanjut</strong> untuk mendata Nama Pelanggan dan menambah angka Asset Terpakai secara otomatis.
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/50 flex items-center justify-between">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Total Harga Semua Asset ({(editingAsset ? Math.max(0, Math.floor(Number(qtyTerpakai) || 0)) : 0) + Math.max(0, Math.floor(Number(qtyBelumTerpakai) || 0))} PCS):
                </span>
                <span className="text-sm font-extrabold font-mono tabular-nums text-[#5b16f5] dark:text-indigo-300">
                  {formatRupiah(previewTotalHarga)}
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingForm}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isSavingForm && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{editingAsset ? 'Simpan Perubahan' : 'Simpan Stok Asset'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Pasang Asset Belum Terpakai ke Pelanggan */}
      {assignTarget && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Pasang Asset ke Pelanggan
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {assignTarget.namaAsset} · Stok Belum Terpakai: {assignTarget.qtyBelumTerpakai} PCS
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmAssignCustomer} className="p-5 sm:p-6 space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Nama Pelanggan *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Bpk. Ahmad Fauzi / Toko Maju Jaya"
                  value={assignNamaPelanggan}
                  onChange={(e) => setAssignNamaPelanggan(e.target.value)}
                  className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl text-slate-900 dark:text-slate-100 font-semibold focus:outline-none focus:ring-2 focus:ring-[#5b16f5]/30"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Jumlah Unit (PCS) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={assignTarget.qtyBelumTerpakai}
                    required
                    value={assignQty}
                    onChange={(e) => setAssignQty(e.target.value)}
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl font-mono font-bold text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Tanggal Pasang
                  </label>
                  <input
                    type="date"
                    required
                    value={assignTanggalPasang}
                    onChange={(e) => setAssignTanggalPasang(e.target.value)}
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  MAC Address Unit Pelanggan (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Contoh: A4:B1:C2:33:44:55"
                  value={assignMacAddress}
                  onChange={(e) => setAssignMacAddress(e.target.value)}
                  className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Catatan / Alamat Pemasangan (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Contoh: ODP-04 Jl. Merdeka"
                  value={assignCatatan}
                  onChange={(e) => setAssignCatatan(e.target.value)}
                  className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAssignTarget(null)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isAssigningCustomer}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isAssigningCustomer ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                  <span>Catat Asset Terpakai</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: Pergantian Asset Pelanggan yang Rusak ke Asset Baru/Normal */}
      {replaceTarget && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Ganti Asset Pelanggan yang Rusak
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pelanggan: <strong>{replaceTarget.namaPelanggan}</strong> · Unit Rusak: {replaceTarget.namaAsset}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReplaceTarget(null)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmReplaceAsset} className="p-5 sm:p-6 space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 space-y-1">
                <p className="font-bold text-rose-800 dark:text-rose-200">
                  Asset Lama Ditandai Rusak: {replaceTarget.namaAsset}
                </p>
                <p className="text-[11px] text-rose-700 dark:text-rose-300">
                  Nominal rusak tercatat: <strong>{formatRupiah((Math.floor(Number(replaceQty) || 1)) * replaceTarget.hargaSatuan)}</strong> ({Math.floor(Number(replaceQty) || 1)} PCS × {formatRupiah(replaceTarget.hargaSatuan)}). Akan masuk ke Riwayat Pergantian Asset untuk aksi Dijual / Dimusnahkan.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Jumlah Rusak Diganti (PCS) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={replaceTarget.qty}
                    required
                    value={replaceQty}
                    onChange={(e) => setReplaceQty(e.target.value)}
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl font-mono font-bold text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Tanggal Pergantian *
                  </label>
                  <input
                    type="date"
                    required
                    value={replaceDate}
                    onChange={(e) => setReplaceDate(e.target.value)}
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Pilih Asset Pengganti (Kondisi Normal · Stok Tersedia) *
                </label>
                {eligibleReplacementAssets.length === 0 ? (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-200 text-[11px]">
                    Tidak ada stok Asset Belum Terpakai (Normal) yang mencukupi. Tambahkan stok asset terlebih dahulu.
                  </div>
                ) : (
                  <select
                    required
                    value={replaceNewAssetId}
                    onChange={(e) => setReplaceNewAssetId(e.target.value)}
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
                  >
                    <option value="">-- Pilih Asset Pengganti Normal --</option>
                    {eligibleReplacementAssets.map((cand) => (
                      <option key={cand.id} value={cand.id}>
                        {cand.namaAsset} (Stok: {cand.qtyBelumTerpakai} PCS · {formatRupiah(cand.hargaSatuan)})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  MAC Address Pengganti (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Contoh: F0:9F:C2:AA:BB:CC"
                  value={replaceNewMac}
                  onChange={(e) => setReplaceNewMac(e.target.value)}
                  className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Keterangan / Alasan Kerusakan
                </label>
                <input
                  type="text"
                  value={replaceReason}
                  onChange={(e) => setReplaceReason(e.target.value)}
                  placeholder="Contoh: Tersambar petir / port LAN mati"
                  className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReplaceTarget(null)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isReplacingAsset || eligibleReplacementAssets.length === 0}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isReplacingAsset ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                  <span>Proses Pergantian Asset</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: Tindak Lanjut Barang Rusak (Dijual -> Kas Saldo Utama vs Dimusnahkan) */}
      {disposalTarget && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Tindak Lanjut Asset Rusak (Dijual / Dimusnahkan)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {disposalTarget.kind === 'replacement'
                    ? `${disposalTarget.item.oldNamaAsset} (${disposalTarget.item.namaPelanggan}) · Nilai Rusak ${formatRupiah(disposalTarget.item.nominalRusak)}`
                    : `${disposalTarget.item.namaAsset} · Nilai Tercatat ${formatRupiah(disposalTarget.item.totalHarga)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDisposalTarget(null)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDisposal} className="p-5 sm:p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setDisposalAction('Dijual')}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    disposalAction === 'Dijual'
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold">
                    <Banknote className="w-4 h-4 text-emerald-600" />
                    <span>1. Dijual</span>
                  </div>
                  <p className="text-[11px] opacity-80 mt-1 leading-snug">
                    Input nominal harga jual &amp; otomatis menambah kas saldo utama.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setDisposalAction('Dimusnahkan')}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    disposalAction === 'Dimusnahkan'
                      ? 'border-rose-500 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold">
                    <Flame className="w-4 h-4 text-rose-600" />
                    <span>2. Dimusnahkan</span>
                  </div>
                  <p className="text-[11px] opacity-80 mt-1 leading-snug">
                    Barang dimusnahkan &amp; tidak masuk ke kas saldo utama.
                  </p>
                </button>
              </div>

              {disposalAction === 'Dijual' && (
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Nominal Harga Jual (Otomatis Masuk Kas Saldo Utama) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={disposalNominal}
                    onChange={(e) => setDisposalNominal(e.target.value)}
                    placeholder="Contoh: 150000"
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-emerald-300 dark:border-emerald-800 px-3.5 py-2 rounded-xl font-mono font-bold text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Tanggal Tindak Lanjut
                  </label>
                  <input
                    type="date"
                    required
                    value={disposalDate}
                    onChange={(e) => setDisposalDate(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Catatan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={disposalNote}
                    onChange={(e) => setDisposalNote(e.target.value)}
                    placeholder={disposalAction === 'Dijual' ? 'Pembeli / Keterangan jual' : 'Alasan pemusnahan'}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDisposalTarget(null)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isProcessingDisposal}
                  className={`min-h-[40px] px-5 py-2 rounded-xl text-white font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                    disposalAction === 'Dijual'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {isProcessingDisposal ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>
                    {disposalAction === 'Dijual'
                      ? 'Simpan Harga Jual ke Kas Utama'
                      : 'Konfirmasi Musnahkan Asset'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: Send Asset PDF Report to WhatsApp */}
      {isWaModalOpen && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Kirim Report PDF Asset ke WhatsApp
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Mencakup stok, pemakaian pelanggan &amp; riwayat pergantian rusak
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsWaModalOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendPdfViaWa} className="p-5 space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Nomor WhatsApp / ID Grup (@g.us) Tujuan
                </label>
                <input
                  type="text"
                  required
                  value={waReceiver}
                  onChange={(e) => setWaReceiver(e.target.value)}
                  placeholder="6281234567890 atau 120363xxxx@g.us"
                  className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl font-mono text-slate-900 dark:text-slate-100"
                />
                {accountWaConfig.receivers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {accountWaConfig.receivers.map((rec) => (
                      <button
                        key={rec}
                        type="button"
                        onClick={() => setWaReceiver(rec)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 font-mono text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer"
                      >
                        {rec}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                <p>
                  <strong>Cabang:</strong> {currentUser.cabang}
                </p>
                <p>
                  <strong>Data PDF:</strong> {(filteredAssets.length > 0 ? filteredAssets : branchAssets).length} jenis asset, {activeCustomerUsages.length} pelanggan aktif, {branchReplacements.length} riwayat pergantian
                </p>
                <p>
                  <strong>Perangkat QR Kirimi:</strong> {accountWaConfig.deviceId || 'Otomatis / Default Server'}
                </p>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsWaModalOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSendingWaPdf}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isSendingWaPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span>Kirim Report PDF</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 6: Confirm Delete Asset */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-md p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Hapus Asset Barang?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Data asset <strong>{deleteTarget.namaAsset}</strong> akan dihapus permanen dari MySQL Cabang{' '}
                  {currentUser.cabang}.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[38px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Ya, Hapus Asset</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 7: Confirm Delete Inactive Customer Asset Usage */}
      {deleteUsageTarget && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-md p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Hapus Pelanggan Tidak Aktif?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Pelanggan <strong>{deleteUsageTarget.namaPelanggan}</strong> ({deleteUsageTarget.qty} PCS{' '}
                  <strong>{deleteUsageTarget.namaAsset}</strong>) akan dihapus dari Daftar Asset Terpakai Pelanggan dan stok dikembalikan ke <strong>Asset Belum Terpakai</strong>.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteUsageTarget(null)}
                className="min-h-[38px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeletingUsage}
                onClick={handleConfirmDeleteUsage}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeletingUsage && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Ya, Hapus Pelanggan</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
