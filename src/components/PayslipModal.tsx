import React, { useState, useEffect } from 'react';
import { X, FileDown, Send, Loader2, Smartphone, AlertCircle } from 'lucide-react';
import { PayslipDetails } from '../types';
import {
  formatPeriodeBulan,
  formatTanggalIndoLong,
  generatePayslipPdf,
  normalizeEmployeeWa,
  terbilangRupiah
} from '../utils/payslipPdf';

import HyperboostLogo from './HyperboostLogo';

interface PayslipModalProps {
  isOpen: boolean;
  initialDetails: PayslipDetails | null;
  onClose: () => void;
  onSaveEmployeeWa?: (nama: string, cabang: string, noWa: string) => void;
  onSendPayslipWa: (details: PayslipDetails) => Promise<boolean>;
  isSending?: boolean;
  websiteLogoUrl?: string | null;
  appName?: string;
}

export default function PayslipModal({
  isOpen,
  initialDetails,
  onClose,
  onSaveEmployeeWa,
  onSendPayslipWa,
  isSending = false,
  websiteLogoUrl = null,
  appName
}: PayslipModalProps) {
  const [draft, setDraft] = useState<PayslipDetails | null>(initialDetails);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  useEffect(() => {
    if (isOpen && initialDetails) {
      setDraft({ ...initialDetails });
      setErrorMsg(null);
    }
  }, [isOpen, initialDetails]);

  if (!isOpen || !draft) return null;

  const totalPenghasilan =
    (Number(draft.gapok) || 0) +
    (Number(draft.tunjanganJabatan) || 0) +
    (Number(draft.tunjanganKonsumsi) || 0) +
    (Number(draft.bonusTarget) || 0);
  const totalPotongan = (Number(draft.potonganPph21) || 0) + (Number(draft.potonganLain) || 0);
  const penerimaanBersih = Math.max(0, totalPenghasilan - totalPotongan);

  const currentDetails: PayslipDetails = {
    ...draft,
    penerimaanBersih,
    periode: draft.periode || formatPeriodeBulan(draft.tanggalBayar)
  };

  const formatNum = (val: number) =>
    val > 0 ? new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(val) : '-';

  const formatRp = (val: number) =>
    `Rp ${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(Math.max(0, val))}`;

  const handleNumChange = (field: keyof PayslipDetails, raw: string) => {
    const clean = raw.replace(/\D/g, '');
    const numeric = clean ? parseInt(clean, 10) : 0;
    setDraft((prev) => (prev ? { ...prev, [field]: numeric } : prev));
  };

  const handleDownloadPdf = async () => {
    setErrorMsg(null);
    setIsDownloadingPdf(true);
    try {
      const { blob, fileName } = await generatePayslipPdf(currentDetails, {
        websiteLogoUrl,
        appName
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal membuat PDF slip gaji.');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleSendWa = async () => {
    setErrorMsg(null);
    const check = normalizeEmployeeWa(draft.noWa);
    if (!check.valid) {
      setErrorMsg(check.error || 'Masukkan nomor WhatsApp karyawan yang valid terlebih dahulu.');
      return;
    }
    if (onSaveEmployeeWa) {
      onSaveEmployeeWa(draft.namaKaryawan, draft.cabang, check.value);
    }
    const ok = await onSendPayslipWa({ ...currentDetails, noWa: check.value });
    if (ok) {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5 bg-slate-950/65 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
              Slip Gaji Karyawan &amp; Lampiran PDF WhatsApp
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {draft.namaKaryawan} · {draft.jabatan} · Cabang {draft.cabang}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal slip gaji"
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Editable Inputs Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-950/70 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800">
            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1 mb-1">
                <Smartphone className="w-3 h-3 text-emerald-500" /> No. Telepon WA
              </label>
              <input
                type="tel"
                value={draft.noWa}
                onChange={(e) => {
                  setDraft({ ...draft, noWa: e.target.value });
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="6281234567890"
                className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                Periode Slip
              </label>
              <input
                type="text"
                value={draft.periode}
                onChange={(e) => setDraft({ ...draft, periode: e.target.value })}
                className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                Tanggal Slip
              </label>
              <input
                type="date"
                value={draft.tanggalBayar}
                onChange={(e) => setDraft({ ...draft, tanggalBayar: e.target.value })}
                className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                Status Karyawan
              </label>
              <input
                type="text"
                value={draft.statusKaryawan}
                onChange={(e) => setDraft({ ...draft, statusKaryawan: e.target.value })}
                className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                Gaji Pokok (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={draft.gapok ? draft.gapok.toLocaleString('id-ID') : ''}
                onChange={(e) => handleNumChange('gapok', e.target.value)}
                placeholder="0"
                className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                Tj. Jabatan (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={draft.tunjanganJabatan ? draft.tunjanganJabatan.toLocaleString('id-ID') : ''}
                onChange={(e) => handleNumChange('tunjanganJabatan', e.target.value)}
                placeholder="0"
                className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                Tj. Konsumsi (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={draft.tunjanganKonsumsi ? draft.tunjanganKonsumsi.toLocaleString('id-ID') : ''}
                onChange={(e) => handleNumChange('tunjanganKonsumsi', e.target.value)}
                placeholder="0"
                className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                Bonus Target / Komisi (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={draft.bonusTarget ? draft.bonusTarget.toLocaleString('id-ID') : ''}
                onChange={(e) => handleNumChange('bonusTarget', e.target.value)}
                placeholder="0"
                className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 block mb-1">
                Potongan PPh 21 (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={draft.potonganPph21 ? draft.potonganPph21.toLocaleString('id-ID') : ''}
                onChange={(e) => handleNumChange('potonganPph21', e.target.value)}
                placeholder="0"
                className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/50 px-3 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 block mb-1">
                Asuransi / Potongan Lain (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={draft.potonganLain ? draft.potonganLain.toLocaleString('id-ID') : ''}
                onChange={(e) => handleNumChange('potonganLain', e.target.value)}
                placeholder="0"
                className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/50 px-3 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                Penandatangan
              </label>
              <input
                type="text"
                value={draft.namaPenandatangan}
                onChange={(e) => setDraft({ ...draft, namaPenandatangan: e.target.value })}
                className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                Jabatan Penandatangan
              </label>
              <input
                type="text"
                value={draft.jabatanPenandatangan}
                onChange={(e) => setDraft({ ...draft, jabatanPenandatangan: e.target.value })}
                className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Formal Paper Preview matching attached slip layout */}
          <div className="bg-white text-slate-900 border border-slate-300 rounded-xl p-6 sm:p-8 shadow-xs text-xs overflow-x-auto">
            <div className="min-w-[540px] space-y-5">
              {/* Header with Website Logo */}
              <div className="flex items-center justify-between gap-4 border-b-2 border-slate-900 pb-3">
                <div className="shrink-0">
                  <HyperboostLogo
                    size="sm"
                    withText={true}
                    customLogoUrl={websiteLogoUrl}
                    alt={appName || 'HYPERBOOST'}
                  />
                </div>
                <div className="flex-1 text-center">
                  <p className="text-sm sm:text-base font-extrabold tracking-wide uppercase">
                    {(draft.namaPerusahaan || (appName ? `${appName.toUpperCase()} INDONESIA` : 'HYPERBOOST FINANCE INDONESIA')).toUpperCase()}
                  </p>
                  <p className="text-xs font-bold mt-0.5">
                    {draft.subJudulPerusahaan || 'Sistem Keuangan & Manajemen Operasional Cabang'}
                  </p>
                  <p className="text-[11px] text-slate-700 mt-0.5">
                    {draft.alamatPerusahaan || `Cabang Operasional ${draft.cabang}`}
                  </p>
                </div>
                <div className="w-16 hidden sm:block shrink-0" aria-hidden="true" />
              </div>

              <div className="text-center">
                <span className="text-xs sm:text-sm font-extrabold underline underline-offset-4">
                  SLIP GAJI KARYAWAN
                </span>
              </div>

              {/* Meta */}
              <div className="grid grid-cols-[90px_1fr] gap-y-1 text-xs">
                <span>Periode</span>
                <span className="font-bold">: {currentDetails.periode}</span>
                <span>Nama</span>
                <span className="font-bold uppercase">: {draft.namaKaryawan}</span>
                <span>Jabatan</span>
                <span className="font-bold">: {draft.jabatan}</span>
                <span>Status</span>
                <span className="font-bold">: {draft.statusKaryawan}</span>
              </div>

              {/* Two columns */}
              <div className="grid grid-cols-2 gap-10">
                <div>
                  <p className="font-bold underline mb-1.5">PENGHASILAN</p>
                  <div className="space-y-1 tabular-nums">
                    <div className="grid grid-cols-[1fr_14px_90px]">
                      <span>Gaji Pokok</span>
                      <span>=</span>
                      <span className="text-right font-mono">{formatNum(Number(draft.gapok) || 0)}</span>
                    </div>
                    <div className="grid grid-cols-[1fr_14px_90px]">
                      <span>Tj. Jabatan</span>
                      <span>=</span>
                      <span className="text-right font-mono">{formatNum(Number(draft.tunjanganJabatan) || 0)}</span>
                    </div>
                    <div className="grid grid-cols-[1fr_14px_90px]">
                      <span>Tj. Konsumsi</span>
                      <span>=</span>
                      <span className="text-right font-mono">{formatNum(Number(draft.tunjanganKonsumsi) || 0)}</span>
                    </div>
                    <div className="grid grid-cols-[1fr_14px_90px]">
                      <span>Bonus Target</span>
                      <span>=</span>
                      <span className="text-right font-mono">{formatNum(Number(draft.bonusTarget) || 0)}</span>
                    </div>
                  </div>
                  <div className="mt-1.5 pt-1 border-t border-slate-800 text-right font-bold font-mono tabular-nums">
                    {formatRp(totalPenghasilan)}
                  </div>
                </div>

                <div className="flex flex-col justify-between">
                  <div>
                    <p className="font-bold underline mb-1.5">POTONGAN</p>
                    <div className="space-y-1 tabular-nums">
                      <div className="grid grid-cols-[1fr_14px_90px]">
                        <span>PPh 21</span>
                        <span>=</span>
                        <span className="text-right font-mono">{formatNum(Number(draft.potonganPph21) || 0)}</span>
                      </div>
                      <div className="grid grid-cols-[1fr_14px_90px]">
                        <span>Asuransi / Lainnya</span>
                        <span>=</span>
                        <span className="text-right font-mono">{formatNum(Number(draft.potonganLain) || 0)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="mt-1.5 pt-1 border-t border-slate-800 flex items-center justify-between font-bold tabular-nums">
                    <span>Total (B)</span>
                    <span className="font-mono">{formatRp(totalPotongan)}</span>
                  </div>
                </div>
              </div>

              {/* Shaded Net Salary Bar */}
              <div className="border-y border-slate-800 bg-slate-200/80 divide-y divide-slate-400">
                <div className="px-4 py-1.5 flex items-center justify-center gap-6 font-bold">
                  <span>PENERIMAAN BERSIH (A - B)</span>
                  <span>=</span>
                  <span className="font-mono tabular-nums">{formatRp(penerimaanBersih)}</span>
                </div>
                <div className="px-4 py-1.5 text-center italic">
                  Terbilang: # {terbilangRupiah(penerimaanBersih)} #
                </div>
              </div>

              {/* Signature */}
              <div className="flex justify-end pt-2">
                <div className="w-60 space-y-1">
                  <p>
                    {draft.cabang}, {formatTanggalIndoLong(draft.tanggalBayar)}
                  </p>
                  <p>{draft.jabatanPenandatangan}</p>
                  <div className="h-12" />
                  <p className="font-bold underline underline-offset-2">{draft.namaPenandatangan}</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={isDownloadingPdf}
            onClick={handleDownloadPdf}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isDownloadingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
            <span>{isDownloadingPdf ? 'Menyiapkan PDF...' : 'Unduh PDF Slip Gaji'}</span>
          </button>
          <button
            type="button"
            disabled={isSending}
            onClick={handleSendWa}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>{isSending ? 'Mengirim PDF ke WA...' : 'Kirim PDF ke WA Karyawan'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
