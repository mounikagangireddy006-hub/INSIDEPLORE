import React from 'react';
import { motion } from 'framer-motion';

interface InsidexLogoProps {
  size?: 'sm' | 'md' | 'lg';
  animate?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: 'w-8 h-8',
  md: 'w-11 h-11',
  lg: 'w-16 h-16',
};

export const InsidexLogo: React.FC<InsidexLogoProps> = ({
  size = 'md',
  animate = true,
  className = '',
}) => {
  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 ${SIZE_MAP[size]} ${className}`}
      aria-hidden="true"
    >
      {/* Subtle cyan aura */}
      <motion.div
        initial={animate ? { opacity: 0, scale: 0.7 } : false}
        animate={animate ? { opacity: 1, scale: 1 } : undefined}
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        className="absolute inset-0 rounded-xl bg-cyan-400/20 blur-md pointer-events-none"
      />
      <svg
        viewBox="0 0 64 64"
        fill="none"
        className="relative w-full h-full drop-shadow-[0_0_12px_rgba(34,211,238,0.45)]"
      >
        <defs>
          <linearGradient id="insidexCubeOuter" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#67E8F9" />
            <stop offset="50%" stopColor="#06B6D4" />
            <stop offset="100%" stopColor="#3B82F6" />
          </linearGradient>
          <linearGradient id="insidexCubeInner" x1="20" y1="18" x2="44" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#CFFAFE" />
            <stop offset="100%" stopColor="#22D3EE" />
          </linearGradient>
        </defs>

        {/* Outer isometric engineering hexagon shell */}
        <motion.path
          d="M32 5L55 18.2V45.8L32 59L9 45.8V18.2L32 5Z"
          stroke="url(#insidexCubeOuter)"
          strokeWidth="2.4"
          strokeLinejoin="round"
          initial={animate ? { pathLength: 0, opacity: 0 } : false}
          animate={animate ? { pathLength: 1, opacity: 1 } : undefined}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
        />

        {/* Cutaway structural axes revealing the inside */}
        <motion.path
          d="M32 5V21M55 18.2L41 26.5M9 18.2L23 26.5M32 59V43"
          stroke="rgba(103,232,249,0.5)"
          strokeWidth="1.6"
          strokeLinecap="round"
          initial={animate ? { pathLength: 0, opacity: 0 } : false}
          animate={animate ? { pathLength: 1, opacity: 1 } : undefined}
          transition={{ duration: 0.7, delay: 0.25, ease: [0.16, 1, 0.3, 1] }}
        />

        {/* Floating inner core cube (See Beyond the Surface) */}
        <motion.path
          d="M32 20L42.5 26V38L32 44L21.5 38V26L32 20Z"
          fill="rgba(6,182,212,0.16)"
          stroke="url(#insidexCubeInner)"
          strokeWidth="2"
          strokeLinejoin="round"
          initial={animate ? { scale: 0.5, opacity: 0 } : false}
          animate={animate ? { scale: 1, opacity: 1 } : undefined}
          transition={{ duration: 0.65, delay: 0.35, ease: [0.16, 1, 0.3, 1] }}
          style={{ transformOrigin: '32px 32px' }}
        />

        {/* Internal aperture diamond */}
        <motion.circle
          cx="32"
          cy="32"
          r="3.2"
          fill="#E0F2FE"
          initial={animate ? { scale: 0, opacity: 0 } : false}
          animate={animate ? { scale: 1, opacity: 1 } : undefined}
          transition={{ duration: 0.45, delay: 0.55 }}
        />
      </svg>
    </div>
  );
};
