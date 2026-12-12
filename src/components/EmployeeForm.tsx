import React, { useState } from 'react';
import { User, Award, UserPlus, AlertCircle, Smartphone, Briefcase } from 'lucide-react';
import { normalizeEmployeeWa } from '../utils/payslipPdf';

interface EmployeeFormProps {
  onSave: (data: {
    nama: string;
    jabatan: string;
    noWa: string;
    status: string;
  }) => Promise<void>;
  isLoading: boolean;
}

export default function EmployeeForm({ onSave, isLoading }: EmployeeFormProps) {
  const [nama, setNama] = useState('');
  const [jabatan, setJabatan] = useState('');
  const [noWa, setNoWa] = useState('');
  const [status, setStatus] = useState('Karyawan Tetap');
  const [formError, setFormError] = useState<string | null>(null);

  const waPreview = noWa.trim() ? normalizeEmployeeWa(noWa) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!nama.trim() || !jabatan.trim()) {
      setFormError('Lengkapi nama dan jabatan karyawan terlebih dahulu.');
      return;
    }

    const parsedWa = normalizeEmployeeWa(noWa);
    if (!parsedWa.valid) {
      setFormError(parsedWa.error || 'Masukkan nomor telepon WhatsApp karyawan yang valid.');
      return;
    }

    await onSave({
      nama: nama.trim(),
      jabatan: jabatan.trim(),
      noWa: parsedWa.value,
      status: status.trim() || 'Karyawan Tetap'
    });

    setNama('');
    setJabatan('');
    setNoWa('');
    setStatus('Karyawan Tetap');
  };

  return (
    <div
      id="new-employee-onboarding-card"
      className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 p-5 sm:p-6 rounded-2xl shadow-xs transition-colors"
    >
      <div className="flex items-center gap-3 mb-5">
        <div className="w-10 h-10 rounded-full bg-[#5b16f5] text-white flex items-center justify-center shrink-0">
          <User className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Registrasi Karyawan Baru
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Tambah data staf &amp; nomor WA penerima slip gaji
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
            <User className="w-3.5 h-3.5 text-blue-500" /> Nama Karyawan
          </label>
          <input
            type="text"
            required
            placeholder="Nama Lengkap"
            value={nama}
            onChange={(e) => {
              setNama(e.target.value);
              if (formError) setFormError(null);
            }}
            className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors text-xs font-semibold text-slate-800 dark:text-slate-200"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-amber-500" /> Jabatan / Peran
            </label>
            <input
              type="text"
              required
              placeholder="Contoh: Teknisi Senior"
              value={jabatan}
              onChange={(e) => {
                setJabatan(e.target.value);
                if (formError) setFormError(null);
              }}
              className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors text-xs font-semibold text-slate-800 dark:text-slate-200"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 text-violet-500" /> Status
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <option value="Karyawan Tetap">Karyawan Tetap</option>
              <option value="Karyawan Kontrak">Karyawan Kontrak</option>
              <option value="Freelance / Harian">Freelance / Harian</option>
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 text-emerald-500" /> Nomor Telepon WhatsApp
          </label>
          <input
            type="tel"
            required
            placeholder="Contoh: 081234567890 atau 6281234567890"
            value={noWa}
            onChange={(e) => {
              setNoWa(e.target.value);
              if (formError) setFormError(null);
            }}
            className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors text-xs font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums"
          />
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {waPreview
              ? waPreview.valid
                ? `Format WA siap kirim: ${waPreview.value}`
                : waPreview.error
              : 'Nominal gaji dan potongan diinput manual saat transaksi gajian di Mutasi Kas.'}
          </p>
        </div>

        {formError && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={isLoading}
          className="w-full min-h-[44px] bg-[#5b16f5] hover:bg-[#4c13e3] text-white px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <UserPlus className="w-4 h-4 shrink-0" />
          <span>{isLoading ? 'Menyimpan ke MySQL...' : 'Daftarkan Karyawan'}</span>
        </button>
      </form>
    </div>
  );
}
