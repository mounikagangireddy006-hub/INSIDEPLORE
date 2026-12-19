import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, LogIn } from 'lucide-react';
import { InsidexLogo } from './InsidexLogo';

interface WelcomePageProps {
  onGetStarted: () => void;
  onLogin: () => void;
}

const EASE = [0.16, 1, 0.3, 1] as const;

export const WelcomePage: React.FC<WelcomePageProps> = ({
  onGetStarted,
  onLogin,
}) => {
  return (
    <motion.div
      key="welcome-view"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, y: -14, filter: 'blur(4px)' }}
      transition={{ duration: 0.45, ease: EASE }}
      className="relative z-10 min-h-screen flex flex-col justify-between px-5 sm:px-8 py-6 sm:py-8"
    >
      {/* Minimal Top Bar */}
      <header className="w-full max-w-[1320px] mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 shrink-0">
          <InsidexLogo size="sm" animate />
          <span className="font-display text-lg font-bold tracking-[0.06em] text-slate-100 whitespace-nowrap">
            INSIDEX
          </span>
        </div>

        <button
          type="button"
          onClick={onLogin}
          className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-xs sm:text-sm font-medium text-cyan-200 bg-slate-900/60 hover:bg-slate-800/80 border border-cyan-400/25 hover:border-cyan-300/60 rounded-lg backdrop-blur-md transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
        >
          <LogIn className="w-4 h-4" />
          Login
        </button>
      </header>

      {/* Centered Cinematic Hero */}
      <main className="w-full max-w-3xl mx-auto flex flex-col items-center text-center my-auto py-12 sm:py-16">
        <motion.div
          initial={{ opacity: 0, scale: 0.82, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.75, ease: EASE }}
          className="mb-7 insidex-float-slow"
        >
          <InsidexLogo size="lg" animate />
        </motion.div>

        <motion.p
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.14, ease: EASE }}
          className="text-xs sm:text-sm font-semibold tracking-[0.28em] text-cyan-300/95 uppercase mb-3"
        >
          Explore Everything
        </motion.p>

        <motion.h1
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.22, ease: EASE }}
          className="font-display font-bold tracking-[0.09em] text-transparent bg-clip-text bg-gradient-to-b from-white via-cyan-100 to-cyan-400 drop-shadow-[0_0_28px_rgba(34,211,238,0.28)]"
          style={{ fontSize: 'clamp(3rem, 9vw, 5.75rem)', lineHeight: 1.02 }}
        >
          INSIDEX
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.34, ease: EASE }}
          className="mt-5 text-lg sm:text-2xl font-medium text-slate-200/95 tracking-tight text-balance max-w-xl"
        >
          “See Beyond the Surface. Understand Everything.”
        </motion.p>

        <motion.p
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.44, ease: EASE }}
          className="mt-3 text-sm sm:text-base text-slate-400 leading-relaxed max-w-lg text-balance"
        >
          Analyze physical objects with AI vision, inspect interactive 3D architecture, generate 4K exploded CAD views, and follow guided assembly animations.
        </motion.p>

        {/* Primary Actions */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.56, ease: EASE }}
          className="mt-9 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3.5 w-full sm:w-auto"
        >
          <motion.button
            type="button"
            whileHover={{ scale: 1.03, y: -1 }}
            whileTap={{ scale: 0.98 }}
            onClick={onGetStarted}
            className="group relative inline-flex items-center justify-center gap-2.5 min-h-[48px] px-8 py-3 rounded-xl font-semibold text-sm tracking-wide text-slate-950 bg-gradient-to-r from-cyan-300 via-cyan-400 to-sky-400 shadow-[0_0_28px_rgba(34,211,238,0.35)] hover:shadow-[0_0_38px_rgba(34,211,238,0.55)] transition-shadow cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
          >
            GET STARTED
            <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ scale: 1.03, y: -1 }}
            whileTap={{ scale: 0.98 }}
            onClick={onLogin}
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-8 py-3 rounded-xl font-semibold text-sm tracking-wide text-slate-100 bg-slate-900/65 hover:bg-slate-800/80 border border-cyan-400/35 hover:border-cyan-300/70 backdrop-blur-md shadow-[0_0_22px_rgba(14,165,233,0.12)] transition-all cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            LOGIN
          </motion.button>
        </motion.div>
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="w-full max-w-[1320px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400/80 border-t border-slate-800/60 pt-4">
        <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
          <span>AI Vision Analysis</span>
          <span aria-hidden="true">·</span>
          <span>Interactive 3D &amp; 2D Models</span>
          <span aria-hidden="true">·</span>
          <span>4K Exploded CAD</span>
          <span aria-hidden="true">·</span>
          <span>Assembly Animations</span>
        </div>
        <div className="text-slate-500">INSIDEX Research Workbench</div>
      </footer>
    </motion.div>
  );
};
