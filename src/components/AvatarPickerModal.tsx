import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, UserCircle2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AvatarGender, UserAccount } from '../types';
import { buildApiUrl } from '../utils/apiClient';
import AccountAvatar, {
  AVATAR_GENDER_OPTIONS,
  getAvatarGenderLabel,
  normalizeAvatarGender
} from './AccountAvatar';

interface AvatarPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserAccount;
  authToken: string;
  websiteLogoUrl?: string | null;
  onUpdated: (nextGender: AvatarGender) => void;
}

export default function AvatarPickerModal({
  isOpen,
  onClose,
  currentUser,
  authToken,
  websiteLogoUrl,
  onUpdated
}: AvatarPickerModalProps) {
  const [selectedGender, setSelectedGender] = useState<AvatarGender>(() =>
    normalizeAvatarGender(currentUser.avatarGender)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedGender(normalizeAvatarGender(currentUser.avatarGender));
      setErrorMsg(null);
      setIsSaving(false);
    }
  }, [isOpen, currentUser.avatarGender]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsSaving(true);

    try {
      const res = await fetch(buildApiUrl('api/auth/avatar'), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({ avatarGender: selectedGender })
      });
      const rawText = await res.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!res.ok || !data?.success) {
        setErrorMsg(data?.message || `Gagal menyimpan avatar akun (HTTP ${res.status}).`);
        return;
      }

      onUpdated(normalizeAvatarGender(data.avatarGender || selectedGender));
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal menghubungi server saat menyimpan avatar.');
    } finally {
      setIsSaving(false);
    }
  };

  const maleOptions = AVATAR_GENDER_OPTIONS.filter((o) => o.group === 'Laki-laki');
  const femaleOptions = AVATAR_GENDER_OPTIONS.filter((o) => o.group === 'Perempuan');
  const defaultOption = AVATAR_GENDER_OPTIONS.find((o) => o.id === 'default');

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              if (!isSaving) onClose();
            }}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
          >
            <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#6d28f6] to-[#4311cc] text-white flex items-center justify-center shrink-0 shadow-xs">
                  <UserCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Avatar Profil Akun
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {currentUser.username} · {currentUser.role} · {currentUser.cabang}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSaving}
                onClick={onClose}
                aria-label="Tutup dialog avatar profil"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 sm:p-6 space-y-5 overflow-y-auto">
              {/* Live Circular Preview */}
              <div className="flex items-center gap-4 p-4 rounded-2xl bg-gradient-to-r from-[#5b16f5] via-[#4c13e3] to-[#3c0ecc] text-white shadow-sm">
                <div className="ring-3 ring-white/35 rounded-full">
                  <AccountAvatar
                    avatarGender={selectedGender}
                    username={currentUser.username}
                    websiteLogoUrl={websiteLogoUrl}
                    preferLogoOnDefault
                    size="xl"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-white/75">Pratinjau Icon Sidebar &amp; Header</p>
                  <p className="text-base font-extrabold truncate mt-0.5">{currentUser.username}</p>
                  <p className="text-xs text-white/85 mt-0.5">
                    Pilihan aktif: <span className="font-bold">{getAvatarGenderLabel(selectedGender)}</span>
                  </p>
                </div>
              </div>

              {/* Male Presets */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">Avatar Laki-laki</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {maleOptions.map((opt) => {
                    const active = selectedGender === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSelectedGender(opt.id)}
                        className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'border-[#5b16f5] bg-indigo-50/70 dark:bg-indigo-950/35 ring-2 ring-[#5b16f5]/25'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/60 dark:bg-slate-950/50'
                        }`}
                      >
                        <AccountAvatar avatarGender={opt.id} username={currentUser.username} size="lg" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">{opt.label}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">{opt.subtitle}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Female Presets */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">Avatar Perempuan</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {femaleOptions.map((opt) => {
                    const active = selectedGender === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSelectedGender(opt.id)}
                        className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'border-[#5b16f5] bg-indigo-50/70 dark:bg-indigo-950/35 ring-2 ring-[#5b16f5]/25'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/60 dark:bg-slate-950/50'
                        }`}
                      >
                        <AccountAvatar avatarGender={opt.id} username={currentUser.username} size="lg" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">{opt.label}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">{opt.subtitle}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Default Option */}
              {defaultOption && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-300">Bawaan Sistem</p>
                  <button
                    type="button"
                    onClick={() => setSelectedGender(defaultOption.id)}
                    className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      selectedGender === defaultOption.id
                        ? 'border-[#5b16f5] bg-indigo-50/70 dark:bg-indigo-950/35 ring-2 ring-[#5b16f5]/25'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/60 dark:bg-slate-950/50'
                    }`}
                  >
                    <AccountAvatar
                      avatarGender="default"
                      username={currentUser.username}
                      websiteLogoUrl={websiteLogoUrl}
                      preferLogoOnDefault
                      size="lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100">{defaultOption.label}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{defaultOption.subtitle}</p>
                    </div>
                  </button>
                </div>
              )}

              {errorMsg && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={onClose}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-[#5b16f5] hover:bg-[#4c13e3] text-white text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Simpan Avatar Akun</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
