import React, { useState } from 'react';
import { Download, Smartphone, Share, MoreVertical, X, CheckCircle2, AlertTriangle, ExternalLink } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'subtle' | 'sidebar';
  onAfterTrigger?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header', onAfterTrigger }) => {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isAndroid,
    isInAppBrowser,
    isSecure,
    swActive,
    install
  } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  // Suppress install button when already launched inside installed standalone PWA
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        onAfterTrigger?.();
      }
      return;
    } else {
      setShowGuideModal(true);
    }
  };

  return (
    <>
      {variant === 'sidebar' ? (
        <button
          type="button"
          onClick={handleClick}
          title={
            isInstallable
              ? 'Pasang HYPERBOOST Finance sebagai aplikasi di Android / Desktop'
              : 'Cara install aplikasi HYPERBOOST Finance di HP Android / iOS'
          }
          className="w-full flex items-center gap-3 min-h-[42px] px-4 py-2.5 rounded-full text-xs font-semibold text-white/90 hover:text-white hover:bg-white/12 transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <Download className="w-4 h-4 shrink-0 text-amber-300" />
          <span className="truncate">{isInstallable ? 'Install Aplikasi' : 'Install App'}</span>
        </button>
      ) : variant === 'header' ? (
        <button
          type="button"
          onClick={handleClick}
          title={
            isInstallable
              ? 'Pasang HYPERBOOST Finance sebagai aplikasi di Android / Desktop'
              : 'Cara install aplikasi HYPERBOOST Finance di HP Android / iOS'
          }
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-blue-200 dark:border-blue-800/70 bg-blue-50/80 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">{isInstallable ? 'Install Aplikasi' : 'Install App'}</span>
          <span className="sm:hidden">Install</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <Smartphone className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          <span>{isInstallable ? 'Install Aplikasi Android' : 'Install di Android / HP'}</span>
        </button>
      )}

      <AnimatePresence>
        {showGuideModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowGuideModal(false)}
              className="absolute inset-0 bg-slate-950/50 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              role="dialog"
              aria-modal="true"
              aria-labelledby="pwa-install-title"
              className="relative w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl text-left"
            >
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Tutup panduan instalasi"
                className="absolute right-4 top-4 p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-3 pr-8">
                <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200/70 dark:border-blue-800/50 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="pwa-install-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Install HYPERBOOST Finance
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Pasang di layar utama HP tanpa bilah browser
                  </p>
                </div>
              </div>

              <div className="mt-5 space-y-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {!isSecure && (
                  <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Koneksi Bukan HTTPS</p>
                      <p className="mt-0.5">
                        Android Chrome mewajibkan akses melalui domain <strong>https://</strong> agar tombol instalasi otomatis muncul.
                      </p>
                    </div>
                  </div>
                )}

                {isInAppBrowser && (
                  <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 text-blue-800 dark:text-blue-300 flex items-start gap-2.5">
                    <ExternalLink className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Dibuka di Browser Bawaan Aplikasi</p>
                      <p className="mt-0.5">
                        Anda membuka tautan dari dalam WhatsApp/Instagram/Telegram. Ketuk menu titik tiga lalu pilih <strong>Buka di Chrome</strong> terlebih dahulu agar bisa menginstal aplikasi.
                      </p>
                    </div>
                  </div>
                )}

                {isIOS ? (
                  <div className="space-y-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                    <p className="font-bold text-slate-800 dark:text-slate-100">
                      Langkah di iPhone / iPad (Safari):
                    </p>
                    <ol className="space-y-2 list-decimal list-inside">
                      <li>
                        Ketuk ikon <strong className="inline-flex items-center gap-1 text-slate-900 dark:text-white"><Share className="w-3.5 h-3.5" /> Bagikan (Share)</strong> di bilah bawah Safari.
                      </li>
                      <li>
                        Gulir ke bawah lalu pilih <strong className="text-slate-900 dark:text-white">Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
                      </li>
                      <li>
                        Ketuk <strong className="text-slate-900 dark:text-white">Tambah (Add)</strong> di pojok kanan atas.
                      </li>
                    </ol>
                  </div>
                ) : (
                  <div className="space-y-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                    <p className="font-bold text-slate-800 dark:text-slate-100">
                      Langkah di Browser {isAndroid ? 'Android (Google Chrome / Edge)' : 'Chrome / Edge'}:
                    </p>
                    <ol className="space-y-2 list-decimal list-inside">
                      <li>
                        Pastikan halaman dibuka langsung di <strong>Google Chrome</strong> melalui URL <strong>https://</strong>.
                      </li>
                      <li>
                        Ketuk ikon menu <strong className="inline-flex items-center gap-0.5 text-slate-900 dark:text-white"><MoreVertical className="w-3.5 h-3.5" /> titik tiga</strong> di pojok kanan atas browser.
                      </li>
                      <li>
                        Pilih <strong className="text-slate-900 dark:text-white">Instal aplikasi</strong> atau <strong className="text-slate-900 dark:text-white">Tambahkan ke layar utama → Instal</strong>.
                      </li>
                      <li>
                        Konfirmasi dengan mengetuk <strong className="text-slate-900 dark:text-white">Instal</strong> — aplikasi HYPERBOOST siap dijalankan seperti aplikasi Android asli.
                      </li>
                    </ol>
                    <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>HTTPS: {isSecure ? 'Aktif' : 'Tidak aktif'}</span>
                      <span>Service Worker: {swActive ? 'Siap' : 'Memuat / Reload halaman'}</span>
                    </div>
                  </div>
                )}

                <div className="flex items-start gap-2 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Berjalan dalam mode layar penuh mandiri serta menyimpan aset antarmuka untuk akses cepat.</span>
                </div>
              </div>

              <div className="mt-5 flex justify-end gap-2">
                {isInstallable && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await install();
                      if (ok) setShowGuideModal(false);
                    }}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Install Sekarang
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowGuideModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Mengerti
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};

export const AndroidInstallBanner: React.FC = () => {
  const { isInstallable, isInstalled, isAndroid, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState(false);

  if (isInstalled || !isInstallable || !isAndroid || dismissed) {
    return null;
  }

  return (
    <div className="bg-white dark:bg-slate-900 border border-blue-200/80 dark:border-blue-900/60 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200/70 dark:border-blue-800/50 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
          <Smartphone className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
            Pasang Aplikasi HYPERBOOST Finance di Android
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Akses cepat langsung dari layar utama HP tanpa membuka browser
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          Nanti
        </button>
        <button
          type="button"
          onClick={() => void install()}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install Sekarang</span>
        </button>
      </div>
    </div>
  );
};
