import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertTriangle, Trash2, X, Lock, Info } from 'lucide-react';

interface ConfirmDeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (authPasscode: string) => void;
  count: number;
  isLoading?: boolean;
  externalError?: string | null;
}

export default function ConfirmDeleteModal({
  isOpen,
  onClose,
  onConfirm,
  count,
  isLoading = false,
  externalError = null
}: ConfirmDeleteModalProps) {
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPassword('');
      setErrorMsg(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (externalError) {
      setErrorMsg(externalError);
    }
  }, [externalError]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setErrorMsg('Harap masukkan kata sandi akun atau otoritas admin.');
      return;
    }
    onConfirm(password);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={isLoading ? undefined : onClose}
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-heading"
            className="relative w-full max-w-md overflow-hidden rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 dark:bg-slate-900 dark:border-slate-800 sm:p-7"
          >
            <button
              type="button"
              onClick={onClose}
              disabled={isLoading}
              aria-label="Tutup modal konfirmasi hapus"
              className="absolute right-4 top-4 rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex flex-col items-center text-center mt-1">
              <div className="flex items-center justify-center w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 mb-4">
                <AlertTriangle className="w-6 h-6" />
              </div>

              <h3 id="confirm-delete-heading" className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                Konfirmasi Hapus Mutasi
              </h3>

              <p className="mt-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                Anda akan menghapus permanen{' '}
                <span className="font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                  {count} catatan mutasi
                </span>{' '}
                terpilih dari buku kas cabang.
              </p>

              <div className="mt-4 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 text-left w-full text-xs">
                <p className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5 mb-1">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  Catatan Penting
                </p>
                <p className="text-amber-700 dark:text-amber-400 leading-relaxed">
                  Tindakan ini bersifat permanen dan langsung disinkronkan ke database MySQL. Data yang sudah dihapus tidak dapat dipulihkan.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="w-full mt-5 text-left">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-orange-500" />
                  Kata Sandi Akun / Otoritas Admin
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  disabled={isLoading}
                  required
                  placeholder="Masukkan sandi otoritas..."
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100 rounded-xl py-2.5 px-4 outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-500 transition-all placeholder:text-slate-400 dark:placeholder:text-slate-600 text-center tracking-wider"
                />

                <AnimatePresence>
                  {errorMsg && (
                    <motion.div
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      className="mt-2.5 text-xs text-rose-700 dark:text-rose-300 font-semibold bg-rose-50 dark:bg-rose-950/40 p-2.5 rounded-xl border border-rose-200 dark:border-rose-900/50 text-center"
                    >
                      {errorMsg}
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="grid grid-cols-2 gap-3 w-full mt-5">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={isLoading}
                    className="w-full min-h-[42px] py-2.5 px-4 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isLoading || !password}
                    className="w-full min-h-[42px] py-2.5 px-4 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {isLoading ? 'Menghapus...' : 'Ya, Hapus'}
                  </button>
                </div>
              </form>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
