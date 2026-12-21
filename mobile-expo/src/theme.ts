export const THEME = {
  // Primary Brand Palette: Elegant Blue + Vibrant Orange
  blue: '#1279EF',
  blueDark: '#085CD1',
  blueDeep: '#0B3E8C',
  blueLight: '#E8F2FE',
  blueBorder: '#BFDBFE',

  orange: '#F78223',
  orangeDark: '#EA6408',
  orangeLight: '#FFF3E8',
  orangeBorder: '#FED7AA',

  // Semantic accents
  emerald: '#10B981',
  emeraldDark: '#047857',
  emeraldLight: '#ECFDF5',
  rose: '#EF4444',
  roseDark: '#B91C1C',
  roseLight: '#FEF2F2',
  amber: '#F59E0B',
  amberLight: '#FFFBEB',

  // Crisp Neutral Surfaces
  bg: '#F4F7FB',
  surface: '#FFFFFF',
  surfaceAlt: '#F8FAFC',
  border: '#E2E8F0',
  borderSoft: '#EEF2F6',

  // Typography
  text: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#94A3B8',
  white: '#FFFFFF'
} as const;

export function formatRupiah(value: number): string {
  const num = Number(value) || 0;
  const abs = Math.abs(Math.round(num));
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return num < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

export function formatBitsPerSec(bpsRaw: number): string {
  const bps = Math.max(0, Number(bpsRaw) || 0);
  if (bps < 1_000) return `${Math.round(bps)} bps`;
  if (bps < 1_000_000) return `${(bps / 1_000).toFixed(1)} Kbps`;
  if (bps < 1_000_000_000) return `${(bps / 1_000_000).toFixed(2)} Mbps`;
  return `${(bps / 1_000_000_000).toFixed(2)} Gbps`;
}

export function formatDataBytes(bytesRaw: number): string {
  const bytes = Math.max(0, Number(bytesRaw) || 0);
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  if (gb < 1024) return `${gb.toFixed(2)} GB`;
  return `${(gb / 1024).toFixed(2)} TB`;
}
