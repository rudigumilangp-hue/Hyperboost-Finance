import type { MonitoringActivityEvent, MonitoringRealtimeMutation } from '../types';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export function getMonitoringAudioState(): 'running' | 'suspended' | 'unsupported' {
  const ctx = getAudioContext();
  if (!ctx) return 'unsupported';
  return ctx.state === 'running' ? 'running' : 'suspended';
}

export async function unlockMonitoringAudio(): Promise<boolean> {
  let unlocked = false;
  const ctx = getAudioContext();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      unlocked = ctx.state === 'running';
    } catch {
      unlocked = false;
    }
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.getVoices();
    } catch {
      // ignore
    }
  }
  return unlocked;
}

/**
 * Plays a gentle, warm two-tone "Soft Bell" chime using Web Audio API.
 */
export async function playSoftBell(volume = 0.85): Promise<{ played: boolean; state: 'running' | 'suspended' | 'unsupported' }> {
  const ctx = getAudioContext();
  if (!ctx) {
    return { played: false, state: 'unsupported' };
  }

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
  } catch {
    return { played: false, state: 'suspended' };
  }

  if (ctx.state !== 'running') {
    return { played: false, state: 'suspended' };
  }

  const clampedVol = Math.max(0.05, Math.min(1, Number(volume) || 0.85));
  const now = ctx.currentTime + 0.02;

  const scheduleBellPartial = (freq: number, startTime: number, peakGain: number, decaySec: number) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain * clampedVol, startTime + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + decaySec + 0.05);
  };

  // First soft bell note (C6 = 1046.50 Hz + soft octave/fifth shimmer)
  scheduleBellPartial(1046.5, now, 0.24, 0.85);
  scheduleBellPartial(2093.0, now, 0.06, 0.45);
  scheduleBellPartial(1567.98, now, 0.04, 0.5);

  // Second soft bell harmonic note (E6 = 1318.51 Hz) 180ms later
  scheduleBellPartial(1318.51, now + 0.18, 0.22, 0.95);
  scheduleBellPartial(2637.02, now + 0.18, 0.05, 0.5);

  return { played: true, state: 'running' };
}

const SATUAN = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];

function convertBelowThousand(n: number): string {
  const num = Math.floor(n);
  if (num <= 0) return '';
  if (num < 12) return SATUAN[num];
  if (num < 20) return `${SATUAN[num - 10]} belas`;
  if (num < 100) {
    const tens = Math.floor(num / 10);
    const rem = num % 10;
    return `${SATUAN[tens]} puluh${rem ? ` ${SATUAN[rem]}` : ''}`;
  }
  const hundreds = Math.floor(num / 100);
  const rem = num % 100;
  const prefix = hundreds === 1 ? 'seratus' : `${SATUAN[hundreds]} ratus`;
  return `${prefix}${rem ? ` ${convertBelowThousand(rem)}` : ''}`;
}

export function angkaKeTerbilang(rawNum: number): string {
  const num = Math.floor(Math.abs(Number(rawNum) || 0));
  if (num === 0) return 'nol';

  const scales: Array<{ value: number; label: string; singularSe?: boolean }> = [
    { value: 1_000_000_000_000, label: 'triliun' },
    { value: 1_000_000_000, label: 'miliar' },
    { value: 1_000_000, label: 'juta' },
    { value: 1_000, label: 'ribu', singularSe: true }
  ];

  let remainder = num;
  const parts: string[] = [];

  for (const scale of scales) {
    if (remainder >= scale.value) {
      const chunk = Math.floor(remainder / scale.value);
      remainder %= scale.value;
      if (chunk === 1 && scale.singularSe) {
        parts.push(`se${scale.label}`);
      } else {
        parts.push(`${angkaKeTerbilang(chunk)} ${scale.label}`);
      }
    }
  }

  if (remainder > 0) {
    parts.push(convertBelowThousand(remainder));
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function formatRupiahDisplay(nominal: number): string {
  const abs = Math.round(Math.abs(Number(nominal) || 0));
  return `Rp. ${abs.toLocaleString('id-ID')}`;
}

export function formatCabangDisplay(cabangRaw: string): string {
  const clean = String(cabangRaw || 'Default').trim() || 'Default';
  return /^cabang\b/i.test(clean) ? clean : `Cabang ${clean}`;
}

export interface MonitoringAnnouncement {
  id: string;
  kind: 'mutation' | 'activity';
  cabang: string;
  jenis?: string;
  nominal?: number;
  displayText: string;
  spokenText: string;
  createdAt: string;
}

export function buildMutationAnnouncement(mutation: MonitoringRealtimeMutation): MonitoringAnnouncement {
  const cabangLabel = formatCabangDisplay(mutation.cabang);
  const nominalNum = Math.round(Math.abs(Number(mutation.nominal) || 0));
  const nominalDisplay = formatRupiahDisplay(nominalNum);
  const nominalSpoken = `${angkaKeTerbilang(nominalNum)} rupiah`;

  let prefix = 'Mutasi Keluar';
  if (mutation.jenis === 'Masuk') {
    prefix = 'Mutasi Masuk';
  } else if (mutation.jenis === 'Gaji Karyawan') {
    prefix = 'Mutasi Keluar Gaji Karyawan';
  } else if (mutation.jenis === 'Kirim Token Listrik PLN') {
    prefix = 'Mutasi Keluar Token PLN';
  }

  return {
    id: `trx-${mutation.id}`,
    kind: 'mutation',
    cabang: mutation.cabang,
    jenis: mutation.jenis,
    nominal: nominalNum,
    displayText: `${prefix} ${cabangLabel} Sebesar ${nominalDisplay}`,
    spokenText: `${prefix} ${cabangLabel} sebesar ${nominalSpoken}`,
    createdAt: mutation.createdAt || mutation.tanggal
  };
}

export function buildActivityAnnouncement(activity: MonitoringActivityEvent): MonitoringAnnouncement {
  const cabangLabel = formatCabangDisplay(activity.cabang);
  const actionClean = String(activity.actionType || 'Update Aktivitas').trim();

  return {
    id: `act-${activity.id}`,
    kind: 'activity',
    cabang: activity.cabang,
    displayText: `Update Aktivitas ${cabangLabel}: ${actionClean}`,
    spokenText: `Update aktivitas ${cabangLabel}, ${actionClean}`,
    createdAt: activity.createdAt
  };
}

function pickIndonesianVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  return (
    voices.find((v) => v.lang.toLowerCase() === 'id-id') ||
    voices.find((v) => v.lang.toLowerCase().startsWith('id')) ||
    null
  );
}

function speakIndonesianText(text: string, volume = 0.95, rate = 1.0): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(safetyTimer);
      resolve();
    };

    // Safety timeout in case mobile/Chrome speechSynthesis never fires onend
    const safetyTimer = window.setTimeout(finish, Math.max(5500, text.length * 110));

    try {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'id-ID';
      utterance.volume = Math.max(0, Math.min(1, volume));
      utterance.rate = Math.max(0.75, Math.min(1.3, rate));
      utterance.pitch = 1.02;

      const idVoice = pickIndonesianVoice();
      if (idVoice) {
        utterance.voice = idVoice;
      }

      utterance.onend = finish;
      utterance.onerror = finish;

      window.speechSynthesis.speak(utterance);
    } catch {
      finish();
    }
  });
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export class MonitoringVoiceQueue {
  private queue: MonitoringAnnouncement[] = [];
  private isProcessing = false;
  private muted = false;
  private volume = 0.9;
  private speechRate = 1.0;
  private onSpeakingChange?: (current: MonitoringAnnouncement | null) => void;
  private onAudioBlocked?: () => void;

  constructor(options?: {
    onSpeakingChange?: (current: MonitoringAnnouncement | null) => void;
    onAudioBlocked?: () => void;
  }) {
    this.onSpeakingChange = options?.onSpeakingChange;
    this.onAudioBlocked = options?.onAudioBlocked;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.queue = [];
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
      this.onSpeakingChange?.(null);
    }
  }

  public setVolume(volume: number) {
    this.volume = Math.max(0.1, Math.min(1, volume));
  }

  public setSpeechRate(rate: number) {
    this.speechRate = Math.max(0.75, Math.min(1.25, rate));
  }

  public enqueue(items: MonitoringAnnouncement[]) {
    if (this.muted || !items.length) return;
    // Cap burst queue length to keep alerts timely
    const availableSlots = Math.max(0, 10 - this.queue.length);
    if (availableSlots <= 0) return;
    this.queue.push(...items.slice(0, availableSlots));
    void this.processNext();
  }

  public clear() {
    this.queue = [];
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    this.onSpeakingChange?.(null);
  }

  private async processNext() {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      while (this.queue.length > 0 && !this.muted) {
        const nextItem = this.queue.shift()!;
        this.onSpeakingChange?.(nextItem);

        const bellResult = await playSoftBell(this.volume);
        if (!bellResult.played && bellResult.state === 'suspended') {
          this.onAudioBlocked?.();
        }

        // Brief pause so the Soft Bell chime rings cleanly before voice begins
        await waitMs(520);
        if (this.muted) break;

        await speakIndonesianText(nextItem.spokenText, this.volume, this.speechRate);
        await waitMs(280);
      }
    } finally {
      this.isProcessing = false;
      this.onSpeakingChange?.(null);
    }
  }
}
