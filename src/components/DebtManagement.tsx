import React, { useState } from 'react';
import { Calendar, FileText, User, DollarSign, Wallet, CheckCircle2, Clock, Plus, RefreshCw, AlertCircle, AlertTriangle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { normalizeDate } from '../utils';

export interface Debt {
  id: string;
  tanggal: string;
  pemberiPinjaman: string;
  keterangan: string;
  jumlah: number;
  terbayar: number;
  cabang: string;
}

interface DebtManagementProps {
  debts: Debt[];
  currentCabang: string;
  totalSaldoCabang: number;
  onAddDebt: (debtData: Omit<Debt, 'id' | 'terbayar' | 'cabang'>, addToCashInflow: boolean) => Promise<void>;
  onPayDebt: (debtId: string, amount: number, date: string) => Promise<void>;
  isLoading: boolean;
  onSyncDebts?: () => Promise<void>;
  canManage?: boolean;
}

export default function DebtManagement({
  debts,
  currentCabang,
  totalSaldoCabang,
  onAddDebt,
  onPayDebt,
  isLoading,
  onSyncDebts,
  canManage = true
}: DebtManagementProps) {
  const [tanggal, setTanggal] = useState(new Date().toISOString().substring(0, 10));
  const [pemberiPinjaman, setPemberiPinjaman] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [jumlah, setJumlah] = useState('');
  const [addToCashInflow, setAddToCashInflow] = useState(true);
  const [addDebtError, setAddDebtError] = useState<string | null>(null);

  const [selectedDebtId, setSelectedDebtId] = useState('');
  const [bayarTanggal, setBayarTanggal] = useState(new Date().toISOString().substring(0, 10));
  const [bayarNominal, setBayarNominal] = useState('');
  const [payDebtError, setPayDebtError] = useState<string | null>(null);
  const [pendingOverdraftAmount, setPendingOverdraftAmount] = useState<number | null>(null);

  const [activeTab, setActiveTab] = useState<'aktif' | 'lunas'>('aktif');

  const formatRupiahInput = (value: string): string => {
    if (!value) return '';
    const parts = value.split(',');
    const integerPart = parts[0].replace(/\D/g, '');
    const decimalPart = parts.length > 1 ? parts[1].replace(/\D/g, '').substring(0, 2) : null;
    const formattedInteger = integerPart ? integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '';
    if (decimalPart !== null) {
      return formattedInteger + ',' + decimalPart;
    }
    return formattedInteger;
  };

  const parseRupiahInput = (formattedStr: string): number => {
    if (!formattedStr) return 0;
    const strippedDots = formattedStr.replace(/\./g, '');
    const standardDecimal = strippedDots.replace(',', '.');
    const num = parseFloat(standardDecimal);
    return isNaN(num) ? 0 : num;
  };

  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(val);
  };

  const activeCabangDebts = debts.filter(d => d.cabang === currentCabang);
  const activeDebtsList = activeCabangDebts.filter(d => d.jumlah - d.terbayar > 0);
  const resolvedDebtsList = activeCabangDebts.filter(d => d.jumlah - d.terbayar <= 0);
  const totalPokokHutang = activeCabangDebts.reduce((acc, d) => acc + (Number(d.jumlah) || 0), 0);
  const totalSisaHutang = activeDebtsList.reduce((acc, d) => acc + Math.max(0, (Number(d.jumlah) || 0) - (Number(d.terbayar) || 0)), 0);
  const totalSudahTerbayar = activeCabangDebts.reduce((acc, d) => acc + (Number(d.terbayar) || 0), 0);

  const handleSubmitAddDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddDebtError(null);
    const numericJumlah = parseRupiahInput(jumlah);
    if (!pemberiPinjaman.trim()) {
      setAddDebtError('Masukkan nama pemberi pinjaman terlebih dahulu.');
      return;
    }
    if (numericJumlah <= 0) {
      setAddDebtError('Masukkan nominal pinjaman yang valid.');
      return;
    }

    await onAddDebt({
      tanggal,
      pemberiPinjaman: pemberiPinjaman.trim(),
      keterangan: keterangan.trim() || 'Pinjaman modal usaha',
      jumlah: numericJumlah
    }, addToCashInflow);

    setPemberiPinjaman('');
    setKeterangan('');
    setJumlah('');
  };

  const executeDebtPayment = async (numericBayar: number) => {
    await onPayDebt(selectedDebtId, numericBayar, bayarTanggal);
    setBayarNominal('');
    setSelectedDebtId('');
    setPendingOverdraftAmount(null);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayDebtError(null);

    if (!selectedDebtId) {
      setPayDebtError('Pilih kontrak hutang yang akan dibayar terlebih dahulu.');
      return;
    }

    const targetDebt = debts.find(d => d.id === selectedDebtId);
    if (!targetDebt) return;

    const numericBayar = parseRupiahInput(bayarNominal);
    const sisaHutang = targetDebt.jumlah - targetDebt.terbayar;

    if (numericBayar <= 0) {
      setPayDebtError('Masukkan nominal pembayaran cicilan atau pelunasan yang valid.');
      return;
    }

    if (numericBayar > sisaHutang) {
      setPayDebtError(`Nominal pembayaran melebihi sisa hutang aktif (${formatRupiah(sisaHutang)}).`);
      return;
    }

    if (numericBayar > totalSaldoCabang && pendingOverdraftAmount !== numericBayar) {
      setPendingOverdraftAmount(numericBayar);
      return;
    }

    await executeDebtPayment(numericBayar);
  };

  return (
    <div id="debt-management-module" className="space-y-5 sm:space-y-6">
      {/* 4 Vibrant Gradient KPI Cards matching Dasbor */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#6d28f6] via-[#5b16f5] to-[#4311cc] text-white shadow-md flex flex-col justify-between min-h-[132px]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-white/90">Total Pokok Hutang</span>
            <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
              {activeCabangDebts.length} kontrak
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 mt-4">
            <div className="min-w-0">
              <p className="text-[11px] text-white/75 font-medium truncate">Cabang {currentCabang}</p>
              <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                {formatRupiah(totalPokokHutang)}
              </p>
            </div>
            <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
              <path d="M2 22 L12 18 L20 20 L29 12 L38 15 L47 8 L56 13 L66 5 L78 9" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fc5a5a] via-[#f64343] to-[#e02828] text-white shadow-md flex flex-col justify-between min-h-[132px]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-white/90">Sisa Hutang Aktif</span>
            <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
              {activeDebtsList.length} aktif
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 mt-4">
            <div className="min-w-0">
              <p className="text-[11px] text-white/75 font-medium truncate">Belum Terlunasi</p>
              <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                {formatRupiah(totalSisaHutang)}
              </p>
            </div>
            <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
              <path d="M2 20 L11 14 L21 18 L31 10 L42 15 L52 7 L64 11 L78 4" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#2793fa] via-[#1279ef] to-[#085cd1] text-white shadow-md flex flex-col justify-between min-h-[132px]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-white/90">Sudah Terbayar</span>
            <span className="text-[11px] font-mono font-semibold text-white/85 tabular-nums">
              {totalPokokHutang > 0 ? Math.min(100, Math.round((totalSudahTerbayar / totalPokokHutang) * 100)) : 0}%
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 mt-4">
            <div className="min-w-0">
              <p className="text-[11px] text-white/75 font-medium truncate">Akumulasi Cicilan</p>
              <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                {formatRupiah(totalSudahTerbayar)}
              </p>
            </div>
            <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
              <path d="M2 23 L14 19 L23 21 L34 11 L43 16 L54 9 L66 13 L78 6" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#fb9b43] via-[#f78223] to-[#ea6408] text-white shadow-md flex flex-col justify-between min-h-[132px]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-white/90">Kontrak Lunas</span>
            <span className="text-[11px] font-semibold text-white/85">Cabang {currentCabang}</span>
          </div>
          <div className="flex items-end justify-between gap-2 mt-4">
            <div className="min-w-0">
              <p className="text-[11px] text-white/75 font-medium truncate">
                Dari {activeCabangDebts.length} total kontrak
              </p>
              <p className="text-xl sm:text-[22px] font-extrabold font-mono tabular-nums tracking-tight mt-0.5 truncate">
                {resolvedDebtsList.length} Kontrak
              </p>
            </div>
            <svg viewBox="0 0 80 28" className="w-16 h-7 shrink-0 opacity-90" fill="none">
              <path d="M2 18 L12 22 L24 14 L35 19 L46 11 L57 14 L67 7 L78 10" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {canManage && (
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 p-5 sm:p-6 rounded-2xl shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[#5b16f5] text-white flex items-center justify-center shrink-0">
                <Plus className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Pencatatan Hutang Baru</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Tambahkan pinjaman baru untuk cabang</p>
              </div>
            </div>

            <form onSubmit={handleSubmitAddDebt} className="space-y-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-orange-500" /> Tanggal Pinjaman
                </label>
                <input
                  type="date"
                  required
                  value={tanggal}
                  onChange={(e) => setTanggal(e.target.value)}
                  className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-semibold text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-orange-500" /> Pemberi Pinjaman (Kreditur)
                </label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Bank Mandiri atau Nama Kreditur"
                  value={pemberiPinjaman}
                  onChange={(e) => {
                    setPemberiPinjaman(e.target.value);
                    if (addDebtError) setAddDebtError(null);
                  }}
                  className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 placeholder:text-slate-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <DollarSign className="w-3.5 h-3.5 text-orange-500" /> Jumlah Pinjaman (Rp)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="0"
                  value={jumlah}
                  onChange={(e) => {
                    setJumlah(formatRupiahInput(e.target.value));
                    if (addDebtError) setAddDebtError(null);
                  }}
                  className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-orange-500" /> Keterangan Pinjaman
                </label>
                <input
                  type="text"
                  placeholder="Misal: Modal belanja stok atau renovasi outlet"
                  value={keterangan}
                  onChange={(e) => setKeterangan(e.target.value)}
                  className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 placeholder:text-slate-400"
                />
              </div>

              <label
                htmlFor="add-inflow-toggle"
                className="flex items-start gap-2.5 bg-orange-50/70 dark:bg-orange-950/20 p-3 rounded-xl border border-orange-200/70 dark:border-orange-900/40 cursor-pointer select-none"
              >
                <input
                  id="add-inflow-toggle"
                  type="checkbox"
                  checked={addToCashInflow}
                  onChange={(e) => setAddToCashInflow(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-orange-600 focus:ring-orange-500 cursor-pointer w-4 h-4 mt-0.5"
                />
                <span className="text-xs font-semibold text-orange-800 dark:text-orange-300 leading-snug">
                  Masukkan dana ke kas cabang aktif (Mutasi Masuk)
                  <span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                    Nominal pinjaman otomatis menambah saldo kas cabang.
                  </span>
                </span>
              </label>

              {addDebtError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{addDebtError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-[42px] py-2.5 bg-[#5b16f5] hover:bg-[#4c13e3] text-white font-semibold text-xs rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                Simpan Transaksi Hutang
              </button>
            </form>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 p-5 sm:p-6 rounded-2xl shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[#fc5a5a] text-white flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Bayar Angsuran / Pelunasan</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Potong saldo kas untuk pembayaran hutang</p>
              </div>
            </div>

            <form onSubmit={handleSubmitPayment} className="space-y-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
                  Pilih Kontrak Hutang Aktif
                </label>
                <select
                  required
                  value={selectedDebtId}
                  onChange={(e) => {
                    setSelectedDebtId(e.target.value);
                    setPayDebtError(null);
                    setPendingOverdraftAmount(null);
                    const sel = debts.find(d => d.id === e.target.value);
                    if (sel) {
                      setBayarNominal(formatRupiahInput(String(sel.jumlah - sel.terbayar)));
                    } else {
                      setBayarNominal('');
                    }
                  }}
                  className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-500"
                >
                  <option value="">-- Pilih Kontrak Hutang --</option>
                  {activeDebtsList.map((d, index) => (
                    <option key={d.id || index} value={d.id}>
                      {d.pemberiPinjaman} (Sisa: {formatRupiah(d.jumlah - d.terbayar)})
                    </option>
                  ))}
                </select>
                {activeDebtsList.length === 0 && (
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium mt-1">
                    Tidak ada hutang aktif yang perlu dibayar saat ini.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-rose-500" /> Tanggal Pembayaran
                </label>
                <input
                  type="date"
                  required
                  value={bayarTanggal}
                  onChange={(e) => setBayarTanggal(e.target.value)}
                  className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl font-semibold text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-500 tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <DollarSign className="w-3.5 h-3.5 text-rose-500" /> Nominal Angsuran (Rp)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="0"
                  value={bayarNominal}
                  onChange={(e) => {
                    setBayarNominal(formatRupiahInput(e.target.value));
                    setPayDebtError(null);
                    setPendingOverdraftAmount(null);
                  }}
                  className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-500 tabular-nums"
                />
              </div>

              <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                <p className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  Integrasi Saldo Kas Cabang
                </p>
                <p className="leading-relaxed">
                  Setiap pembayaran otomatis menerbitkan mutasi Keluar ke database MySQL dan memotong saldo keseluruhan cabang.
                </p>
              </div>

              {payDebtError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{payDebtError}</span>
                </div>
              )}

              {pendingOverdraftAmount !== null && (
                <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs space-y-2.5">
                  <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200 font-semibold">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      Saldo cabang ({formatRupiah(totalSaldoCabang)}) lebih kecil dari nominal bayar ({formatRupiah(pendingOverdraftAmount)}). Lanjutkan dengan saldo minus?
                    </span>
                  </div>
                  <div className="flex gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => setPendingOverdraftAmount(null)}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => executeDebtPayment(pendingOverdraftAmount)}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
                    >
                      Ya, Tetap Bayar
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading || activeDebtsList.length === 0 || !selectedDebtId}
                className="w-full min-h-[42px] py-2.5 bg-[#fc5a5a] hover:bg-[#e02828] text-white font-semibold text-xs rounded-xl transition-colors cursor-pointer disabled:opacity-40"
              >
                Bayar Menggunakan Saldo
              </button>
            </form>
          </div>
        </div>
        )}

        <div className={canManage ? 'lg:col-span-7' : 'lg:col-span-12'}>
          <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden flex flex-col">
            <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Buku Register Hutang · {currentCabang}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Rekapitulasi kontrak pinjaman internal dan eksternal
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                {onSyncDebts && (
                  <button
                    type="button"
                    onClick={onSyncDebts}
                    disabled={isLoading}
                    className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    title="Sinkronisasi daftar hutang cabang aktif dengan database MySQL"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                    <span>Sync MySQL</span>
                  </button>
                )}

                <div className="relative flex bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200/70 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setActiveTab('aktif')}
                    className={`relative z-10 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                      activeTab === 'aktif'
                        ? 'text-slate-900 dark:text-white'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {activeTab === 'aktif' && (
                      <motion.span
                        layoutId="debtTabPill"
                        transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                        className="absolute inset-0 bg-white dark:bg-slate-800 rounded-lg shadow-xs border border-slate-200/70 dark:border-slate-700 -z-10"
                      />
                    )}
                    Belum Lunas ({activeDebtsList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('lunas')}
                    className={`relative z-10 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                      activeTab === 'lunas'
                        ? 'text-slate-900 dark:text-white'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {activeTab === 'lunas' && (
                      <motion.span
                        layoutId="debtTabPill"
                        transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                        className="absolute inset-0 bg-white dark:bg-slate-800 rounded-lg shadow-xs border border-slate-200/70 dark:border-slate-700 -z-10"
                      />
                    )}
                    Lunas ({resolvedDebtsList.length})
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto max-h-[640px]">
              <AnimatePresence mode="wait">
                {activeTab === 'aktif' ? (
                  <motion.div
                    key="debt-aktif"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="divide-y divide-slate-200/70 dark:divide-slate-800"
                  >
                    {activeDebtsList.length === 0 ? (
                      <div className="text-center py-16 px-6 text-slate-500 dark:text-slate-400 text-xs space-y-2">
                        <CheckCircle2 className="w-9 h-9 text-emerald-500 opacity-40 mx-auto" />
                        <p className="font-semibold text-slate-700 dark:text-slate-300">
                          Tidak ada tagihan hutang aktif di cabang {currentCabang}.
                        </p>
                      </div>
                    ) : (
                      activeDebtsList.map((d, index) => {
                        const progress = Math.min(100, Math.round((d.terbayar / d.jumlah) * 100));
                        return (
                          <div key={d.id || index} className="p-5 sm:p-6 space-y-3.5 hover:bg-slate-50/70 dark:hover:bg-slate-950/30 transition-colors">
                            <div className="flex flex-wrap justify-between items-start gap-2">
                              <div>
                                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                  {d.pemberiPinjaman}
                                </p>
                                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                  {normalizeDate(d.tanggal)} · Tenor Operasional
                                </p>
                              </div>
                              <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" />
                                Aktif
                              </span>
                            </div>

                            <p className="text-slate-600 dark:text-slate-300 text-xs leading-relaxed">
                              {d.keterangan}
                            </p>

                            <div className="grid grid-cols-2 gap-4 py-2.5 border-y border-slate-100 dark:border-slate-800/80 text-xs tabular-nums">
                              <div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">Hutang Pokok</p>
                                <p className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                                  {formatRupiah(d.jumlah)}
                                </p>
                              </div>
                              <div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">Sisa Angsuran</p>
                                <p className="font-mono font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                                  {formatRupiah(d.jumlah - d.terbayar)}
                                </p>
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 font-medium tabular-nums">
                                <span>Progres Pelunasan</span>
                                <span>
                                  {progress}% ({formatRupiah(d.terbayar)} terbayar)
                                </span>
                              </div>
                              <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-r from-orange-500 to-blue-600 rounded-full transition-all duration-500"
                                  style={{ width: `${progress}%` }}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="debt-lunas"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="divide-y divide-slate-200/70 dark:divide-slate-800"
                  >
                    {resolvedDebtsList.length === 0 ? (
                      <div className="text-center py-16 px-6 text-slate-500 dark:text-slate-400 text-xs space-y-2">
                        <Clock className="w-9 h-9 text-slate-300 dark:text-slate-700 mx-auto" />
                        <p className="font-semibold text-slate-700 dark:text-slate-300">
                          Belum ada kontrak hutang yang terlunasi di register ini.
                        </p>
                      </div>
                    ) : (
                      resolvedDebtsList.map((d, index) => (
                        <div key={d.id || index} className="p-5 sm:p-6 space-y-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-950/30 transition-colors">
                          <div className="flex justify-between items-start gap-2">
                            <div>
                              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                {d.pemberiPinjaman}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                {normalizeDate(d.tanggal)}
                              </p>
                            </div>
                            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              Lunas
                            </span>
                          </div>

                          <p className="text-slate-600 dark:text-slate-300 text-xs">
                            {d.keterangan}
                          </p>

                          <div className="flex justify-between text-xs pt-2 border-t border-slate-100 dark:border-slate-800 tabular-nums">
                            <span className="text-slate-500 dark:text-slate-400">Total Dana Terlunasi</span>
                            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                              {formatRupiah(d.jumlah)}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
