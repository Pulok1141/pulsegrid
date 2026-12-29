'use client';

import { useId } from 'react';

interface PulseGridLogoProps {
  size?: number;
  className?: string;
}

export function PulseGridLogo({ size = 40, className = '' }: PulseGridLogoProps) {
  const uid = useId().replace(/:/g, '');

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="PulseGrid Logo"
    >
      <defs>
        <linearGradient id={`${uid}-base`} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0f1c36" />
          <stop offset="48%" stopColor="#0b1327" />
          <stop offset="100%" stopColor="#171033" />
        </linearGradient>
        <linearGradient id={`${uid}-sheen`} x1="8" y1="6" x2="46" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
          <stop offset="55%" stopColor="#38bdf8" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-rim`} x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67e8f9" stopOpacity="0.95" />
          <stop offset="45%" stopColor="#3b82f6" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#c084fc" stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id={`${uid}-hex`} x1="16" y1="12" x2="48" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#818cf8" stopOpacity="0.22" />
        </linearGradient>
        <linearGradient id={`${uid}-pulse`} x1="10" y1="32" x2="54" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22d3ee" />
          <stop offset="48%" stopColor="#60a5fa" />
          <stop offset="100%" stopColor="#c084fc" />
        </linearGradient>
        <filter id={`${uid}-glow`} x="-35%" y="-35%" width="170%" height="170%">
          <feGaussianBlur stdDeviation="2.2" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Outer luxury obsidian-sapphire squircle */}
      <rect x="3" y="3" width="58" height="58" rx="16" fill={`url(#${uid}-base)`} />

      {/* Glass diagonal specular highlight */}
      <path
        d="M19 4H45C53.284 4 60 10.716 60 19V25C44 21 25 27 4 38V19C4 10.716 10.716 4 19 4Z"
        fill={`url(#${uid}-sheen)`}
      />

      {/* Precision rim highlight */}
      <rect
        x="3.75"
        y="3.75"
        width="56.5"
        height="56.5"
        rx="15.25"
        stroke={`url(#${uid}-rim)`}
        strokeWidth="1.5"
      />

      {/* Architectural hexagonal grid frame */}
      <path
        d="M32 11.5L49 21.25V42.75L32 52.5L15 42.75V21.25L32 11.5Z"
        stroke={`url(#${uid}-hex)`}
        strokeWidth="1.35"
        fill="#38bdf8"
        fillOpacity="0.04"
      />

      {/* Subtle corner grid nodes */}
      <g fill="#7dd3fc" opacity="0.55">
        <circle cx="32" cy="11.5" r="1.8" />
        <circle cx="49" cy="21.25" r="1.5" />
        <circle cx="49" cy="42.75" r="1.5" />
        <circle cx="32" cy="52.5" r="1.8" />
        <circle cx="15" cy="42.75" r="1.5" />
        <circle cx="15" cy="21.25" r="1.5" />
      </g>

      {/* Luminous Energy Pulse Waveform */}
      <path
        d="M11 32.5H20.5L25.2 20.5L31.8 44L37.8 26.8L42.2 32.5H53"
        stroke={`url(#${uid}-pulse)`}
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        filter={`url(#${uid}-glow)`}
      />

      {/* Crisp white core highlight inside pulse */}
      <path
        d="M20.5 32.5L25.2 20.5L31.8 44L37.8 26.8L42.2 32.5"
        stroke="#ffffff"
        strokeOpacity="0.65"
        strokeWidth="1.15"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Diamond/Orb Signal Terminals */}
      <circle cx="11.5" cy="32.5" r="2.7" fill="#22d3ee" />
      <circle cx="52.5" cy="32.5" r="2.7" fill="#c084fc" />
    </svg>
  );
}
