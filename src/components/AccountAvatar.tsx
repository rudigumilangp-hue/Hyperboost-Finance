import React from 'react';
import { AvatarGender } from '../types';

export interface AvatarGenderOption {
  id: AvatarGender;
  group: 'Laki-laki' | 'Perempuan' | 'Default';
  label: string;
  subtitle: string;
  ringClass: string;
}

export const AVATAR_GENDER_OPTIONS: AvatarGenderOption[] = [
  {
    id: 'male',
    group: 'Laki-laki',
    label: 'Pria Formal',
    subtitle: 'Jas & dasi profesional',
    ringClass: 'from-sky-500 to-indigo-600'
  },
  {
    id: 'male_casual',
    group: 'Laki-laki',
    label: 'Pria Kasual',
    subtitle: 'Kemeja santai & rapi',
    ringClass: 'from-cyan-500 to-blue-600'
  },
  {
    id: 'female_hijab',
    group: 'Perempuan',
    label: 'Wanita Hijab',
    subtitle: 'Hijab elegan & modern',
    ringClass: 'from-emerald-400 to-teal-600'
  },
  {
    id: 'female',
    group: 'Perempuan',
    label: 'Wanita Modern',
    subtitle: 'Blazer rapi & profesional',
    ringClass: 'from-pink-500 to-purple-600'
  },
  {
    id: 'default',
    group: 'Default',
    label: 'Default (Logo / Inisial)',
    subtitle: 'Gunakan logo sistem / inisial',
    ringClass: 'from-[#5b16f5] to-[#4338ca]'
  }
];

export function normalizeAvatarGender(raw?: string | null): AvatarGender {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'male' || v === 'male_casual' || v === 'female' || v === 'female_hijab' || v === 'default') {
    return v;
  }
  return 'default';
}

export function getAvatarGenderLabel(raw?: string | null): string {
  const norm = normalizeAvatarGender(raw);
  return AVATAR_GENDER_OPTIONS.find((o) => o.id === norm)?.label || 'Default';
}

interface AccountAvatarProps {
  avatarGender?: AvatarGender | string | null;
  username?: string;
  websiteLogoUrl?: string | null;
  preferLogoOnDefault?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AccountAvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[10px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-10 h-10 text-xs',
  lg: 'w-14 h-14 text-sm',
  xl: 'w-20 h-20 text-lg'
};

function renderGenderSvg(kind: Exclude<AvatarGender, 'default'>) {
  if (kind === 'male') {
    return (
      <svg viewBox="0 0 64 64" className="w-full h-full" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="bgMaleFormal" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#4338ca" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="32" fill="url(#bgMaleFormal)" />
        {/* Shoulders & Suit */}
        <path d="M12 64C12 50.5 21 44 32 44C43 44 52 50.5 52 64H12Z" fill="#1e293b" />
        {/* White Shirt V + Tie */}
        <path d="M25 45L32 58L39 45H25Z" fill="#ffffff" />
        <path d="M30.4 47.5L32 59L33.6 47.5L32 45.5L30.4 47.5Z" fill="#ef4444" />
        {/* Neck */}
        <rect x="27.5" y="37" width="9" height="9" rx="4" fill="#f6c7a4" />
        {/* Ears */}
        <circle cx="20.5" cy="28.5" r="3" fill="#f0b68d" />
        <circle cx="43.5" cy="28.5" r="3" fill="#f0b68d" />
        {/* Face */}
        <path d="M21 26C21 19 25.8 14.5 32 14.5C38.2 14.5 43 19 43 26V30C43 36.2 38.2 40.5 32 40.5C25.8 40.5 21 36.2 21 30V26Z" fill="#fbd4b6" />
        {/* Short Neat Hair */}
        <path d="M20.5 26C20.5 16.8 25.5 11.5 32.5 11.5C39.2 11.5 43.8 16.5 43.5 25.5C41.8 20.5 38.5 18.8 32 18.8C26.5 18.8 22.8 20.8 20.5 26Z" fill="#1e1b4b" />
        {/* Eyes & Smile */}
        <circle cx="27.5" cy="27.5" r="1.6" fill="#1e293b" />
        <circle cx="36.5" cy="27.5" r="1.6" fill="#1e293b" />
        <path d="M28.5 33.5C29.8 35.1 34.2 35.1 35.5 33.5" stroke="#9a3412" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === 'male_casual') {
    return (
      <svg viewBox="0 0 64 64" className="w-full h-full" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="bgMaleCasual" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#22d3ee" />
            <stop offset="100%" stopColor="#2563eb" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="32" fill="url(#bgMaleCasual)" />
        {/* Polo / Collar Shirt */}
        <path d="M12 64C12 50.5 21 44 32 44C43 44 52 50.5 52 64H12Z" fill="#0f766e" />
        <path d="M24 44.5L32 53L40 44.5L36 43H28L24 44.5Z" fill="#f8fafc" />
        {/* Neck */}
        <rect x="27.5" y="37" width="9" height="9" rx="4" fill="#eec09b" />
        {/* Ears */}
        <circle cx="20.5" cy="28.5" r="3" fill="#e5b089" />
        <circle cx="43.5" cy="28.5" r="3" fill="#e5b089" />
        {/* Face */}
        <path d="M21 26C21 19 25.8 14.5 32 14.5C38.2 14.5 43 19 43 26V30C43 36.2 38.2 40.5 32 40.5C25.8 40.5 21 36.2 21 30V26Z" fill="#f7cda9" />
        {/* Styled Casual Hair */}
        <path d="M20.2 26.2C19.5 17 24.5 10.5 32.5 11C39.8 11.4 44.5 17 43.8 26C42 21 38.8 19.2 34.5 18.2C29.5 17 24 19.5 20.2 26.2Z" fill="#292524" />
        {/* Subtle Glasses */}
        <rect x="24" y="24.5" width="6.5" height="5.2" rx="1.8" stroke="#1e293b" strokeWidth="1.4" fill="#ffffff" fillOpacity="0.18" />
        <rect x="33.5" y="24.5" width="6.5" height="5.2" rx="1.8" stroke="#1e293b" strokeWidth="1.4" fill="#ffffff" fillOpacity="0.18" />
        <line x1="30.5" y1="27" x2="33.5" y2="27" stroke="#1e293b" strokeWidth="1.4" />
        <circle cx="27.3" cy="27.1" r="1.3" fill="#1e293b" />
        <circle cx="36.7" cy="27.1" r="1.3" fill="#1e293b" />
        <path d="M28.8 33.8C30.3 35.3 33.7 35.3 35.2 33.8" stroke="#9a3412" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === 'female_hijab') {
    return (
      <svg viewBox="0 0 64 64" className="w-full h-full" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="bgFemaleHijab" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#34d399" />
            <stop offset="100%" stopColor="#0f766e" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="32" fill="url(#bgFemaleHijab)" />
        {/* Hijab Outer Drape */}
        <path d="M13 64C13 48.5 20.5 41 32 41C43.5 41 51 48.5 51 64H13Z" fill="#f43f5e" />
        <path d="M18 32C18 18.5 24 11 32 11C40 11 46 18.5 46 32C46 42 42 48.5 32 48.5C22 48.5 18 42 18 32Z" fill="#e11d48" />
        {/* Inner Hijab Trim */}
        <path d="M21 27.5C21 19.8 25.8 14.5 32 14.5C38.2 14.5 43 19.8 43 27.5V31.5C43 37.5 38.2 41.5 32 41.5C25.8 41.5 21 37.5 21 31.5V27.5Z" fill="#ffe4e6" />
        {/* Face */}
        <path d="M22.2 28C22.2 21.4 26.5 16.8 32 16.8C37.5 16.8 41.8 21.4 41.8 28V30.8C41.8 36.2 37.5 40 32 40C26.5 40 22.2 36.2 22.2 30.8V28Z" fill="#fde0c7" />
        {/* Hijab Chest Fold */}
        <path d="M20 46C24 51 40 51 44 46C45 52 46 58 46 64H18C18 58 19 52 20 46Z" fill="#fb7185" opacity="0.7" />
        {/* Soft Blush & Eyes & Smile */}
        <circle cx="25.5" cy="31.5" r="2" fill="#fda4af" opacity="0.55" />
        <circle cx="38.5" cy="31.5" r="2" fill="#fda4af" opacity="0.55" />
        <circle cx="27.8" cy="27.8" r="1.6" fill="#1e293b" />
        <circle cx="36.2" cy="27.8" r="1.6" fill="#1e293b" />
        <path d="M29 33.4C30.4 34.8 33.6 34.8 35 33.4" stroke="#be123c" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  }

  // 'female' (Modern Blazer)
  return (
    <svg viewBox="0 0 64 64" className="w-full h-full" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="bgFemaleModern" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f472b6" />
          <stop offset="100%" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="32" fill="url(#bgFemaleModern)" />
      {/* Back Hair */}
      <path d="M17.5 29C17.5 16.8 23.8 11 32 11C40.2 11 46.5 16.8 46.5 29V42.5C46.5 45.5 43.8 47 41 47H23C20.2 47 17.5 45.5 17.5 42.5V29Z" fill="#311b47" />
      {/* Blazer & Top */}
      <path d="M12 64C12 50.5 21 44 32 44C43 44 52 50.5 52 64H12Z" fill="#3b0764" />
      <path d="M25.5 45L32 57L38.5 45H25.5Z" fill="#fdf2f8" />
      {/* Neck */}
      <rect x="28" y="37" width="8" height="9" rx="4" fill="#fcd5b5" />
      {/* Face */}
      <path d="M21.5 26.5C21.5 19.6 26.1 15 32 15C37.9 15 42.5 19.6 42.5 26.5V30.2C42.5 36.2 37.9 40.2 32 40.2C26.1 40.2 21.5 36.2 21.5 30.2V26.5Z" fill="#fde0c7" />
      {/* Front Hair Sweep */}
      <path d="M21.2 26.2C21.5 17.8 26.2 13.8 32.2 13.8C38.4 13.8 42.8 18 42.8 26.2C40.2 21.2 36.8 19.5 33.4 19.2C29 18.8 24.8 21 21.2 26.2Z" fill="#311b47" />
      {/* Earrings */}
      <circle cx="20.8" cy="31" r="1.4" fill="#facc15" />
      <circle cx="43.2" cy="31" r="1.4" fill="#facc15" />
      {/* Blush, Eyes & Smile */}
      <circle cx="25.2" cy="31.5" r="2" fill="#fda4af" opacity="0.55" />
      <circle cx="38.8" cy="31.5" r="2" fill="#fda4af" opacity="0.55" />
      <circle cx="27.6" cy="27.8" r="1.6" fill="#1e293b" />
      <circle cx="36.4" cy="27.8" r="1.6" fill="#1e293b" />
      <path d="M28.8 33.6C30.2 35.1 33.8 35.1 35.2 33.6" stroke="#be185d" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export default function AccountAvatar({
  avatarGender,
  username,
  websiteLogoUrl,
  preferLogoOnDefault = false,
  size = 'sm',
  className = ''
}: AccountAvatarProps) {
  const norm = normalizeAvatarGender(avatarGender);
  const sizeClass = SIZE_CLASSES[size];

  if (norm !== 'default') {
    return (
      <div
        className={`${sizeClass} rounded-full overflow-hidden shrink-0 shadow-xs flex items-center justify-center ${className}`}
      >
        {renderGenderSvg(norm)}
      </div>
    );
  }

  if (preferLogoOnDefault) {
    return (
      <div
        className={`${sizeClass} rounded-full bg-white/15 border border-white/25 flex items-center justify-center shrink-0 shadow-xs overflow-hidden ${className}`}
      >
        {websiteLogoUrl ? (
          <img src={websiteLogoUrl} alt={username || 'Avatar Akun'} className="w-full h-full object-cover" />
        ) : (
          <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none">
            <circle cx="12" cy="12" r="9" fill="#d9f99d" />
            <path d="M12 3A9 9 0 0 1 21 12H12V3Z" fill="#5b16f5" />
            <path d="M12 21A9 9 0 0 1 3 12H12V21Z" fill="#facc15" />
          </svg>
        )}
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-full bg-gradient-to-br from-[#5b16f5] to-[#4338ca] text-white font-bold flex items-center justify-center shadow-xs shrink-0 ${className}`}
    >
      {(username || 'HB').slice(0, 2).toUpperCase()}
    </div>
  );
}
