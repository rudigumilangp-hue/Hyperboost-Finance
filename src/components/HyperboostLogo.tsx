import React, { useEffect, useState } from 'react';

interface HyperboostLogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  withText?: boolean;
  customLogoUrl?: string | null;
  alt?: string;
}

export default function HyperboostLogo({
  className = '',
  size = 'md',
  withText = true,
  customLogoUrl = null,
  alt = 'HYPERBOOST'
}: HyperboostLogoProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [customLogoUrl]);

  const scaleMap = {
    sm: { iconSize: 'w-6 h-6', imgHeight: 'h-7 max-w-[140px]', textClass: 'text-lg' },
    md: { iconSize: 'w-8 h-8', imgHeight: 'h-9 max-w-[180px]', textClass: 'text-2xl' },
    lg: { iconSize: 'w-11 h-11', imgHeight: 'h-12 max-w-[220px]', textClass: 'text-3xl' },
    xl: { iconSize: 'w-14 h-14', imgHeight: 'h-14 max-w-[260px]', textClass: 'text-4xl' }
  };

  const currentSize = scaleMap[size];

  if (customLogoUrl && !imgError) {
    return (
      <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
        <img
          src={customLogoUrl}
          alt={alt}
          onError={() => setImgError(true)}
          className={`${currentSize.imgHeight} w-auto object-contain rounded-lg`}
        />
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      {withText && (
        <span className={`font-extrabold tracking-tight ${currentSize.textClass} flex items-center whitespace-nowrap`}>
          <span className="text-rose-600 dark:text-rose-400">hyper</span>
          <span className="text-orange-500 dark:text-orange-400">boost</span>
        </span>
      )}

      {/* Precision Rocket & Wireless Waves SVG */}
      <div className={`relative ${currentSize.iconSize} shrink-0`}>
        <svg
          viewBox="0 0 100 100"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full"
          aria-hidden="true"
        >
          <path
            d="M20 50 A 40 40 0 0 1 80 20"
            stroke="url(#cyan-grad)"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M32 60 A 28 28 0 0 1 75 32"
            stroke="url(#cyan-grad)"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M44 70 A 16 16 0 0 1 70 44"
            stroke="url(#cyan-grad)"
            strokeWidth="6"
            strokeLinecap="round"
          />

          <g transform="translate(10, 10) rotate(15 50 50)">
            <path d="M45 72 C45 85 50 90 50 90 C50 90 55 85 55 72 Z" fill="#F97316" />
            <path d="M47 72 C47 80 50 83 50 83 C50 83 53 80 53 72 Z" fill="#FBBF24" />
            <path d="M35 62 L43 65 L43 52 Z" fill="#F97316" />
            <path d="M65 62 L57 65 L57 52 Z" fill="#F97316" />
            <path d="M47 62 L53 62 L50 72 Z" fill="#F97316" />
            <path
              d="M42 32 C42 32 42 16 50 10 C58 16 58 32 58 32 L58 64 C58 64 54 66 50 66 C46 66 42 64 42 64 Z"
              fill="#F8FAFC"
              stroke="#CBD5E1"
              strokeWidth="1.5"
            />
            <path d="M42 32 C42 32 42 16 50 10 C58 16 58 32 58 32 Z" fill="#F97316" />
            <circle cx="50" cy="45" r="5" fill="#06B6D4" stroke="#FFFFFF" strokeWidth="2" />
          </g>

          <defs>
            <linearGradient id="cyan-grad" x1="20" y1="20" x2="80" y2="50" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#06B6D4" />
              <stop offset="50%" stopColor="#0891B2" />
              <stop offset="100%" stopColor="#14B8A6" />
            </linearGradient>
          </defs>
        </svg>
      </div>
    </div>
  );
}
