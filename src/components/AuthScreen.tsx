import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Box,
  CheckCircle2,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Lock,
  Mail,
  ScanEye,
  User,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { InsidexLogo } from './InsidexLogo';

export type AuthMode = 'login' | 'register' | 'forgot';

interface AuthScreenProps {
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onBackToWelcome: () => void;
}

const EASE = [0.16, 1, 0.3, 1] as const;

interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  barClass: string;
  textClass: string;
  hasLength: boolean;
  hasCase: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
}

function evaluatePasswordStrength(pw: string): PasswordStrength {
  const hasLength = pw.length >= 8;
  const hasCase = /[a-z]/.test(pw) && /[A-Z]/.test(pw);
  const hasNumber = /\d/.test(pw);
  const hasSymbol = /[^A-Za-z0-9]/.test(pw);

  if (!pw) {
    return {
      score: 0,
      label: '',
      barClass: 'bg-slate-700',
      textClass: 'text-slate-400',
      hasLength,
      hasCase,
      hasNumber,
      hasSymbol,
    };
  }

  let score = 0;
  if (pw.length >= 6) score += 1;
  if (hasLength) score += 1;
  if (hasCase && hasNumber) score += 1;
  if (hasSymbol || (pw.length >= 12 && (hasCase || hasNumber))) score += 1;
  const clamped = Math.min(4, Math.max(1, score)) as 1 | 2 | 3 | 4;

  const meta: Record<1 | 2 | 3 | 4, { label: string; barClass: string; textClass: string }> = {
    1: { label: 'Weak', barClass: 'bg-rose-500', textClass: 'text-rose-400' },
    2: { label: 'Fair', barClass: 'bg-amber-400', textClass: 'text-amber-300' },
    3: { label: 'Good', barClass: 'bg-sky-400', textClass: 'text-sky-300' },
    4: { label: 'Strong', barClass: 'bg-cyan-400', textClass: 'text-cyan-300' },
  };

  return {
    score: clamped,
    ...meta[clamped],
    hasLength,
    hasCase,
    hasNumber,
    hasSymbol,
  };
}

const GoogleMark: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3.01h3.88c2.27-2.09 3.58-5.17 3.58-8.84Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3.01c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.29 14.29a7.2 7.2 0 0 1 0-4.58v-3.1H1.28a12 12 0 0 0 0 10.78l4.01-3.1Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4.01 3.1c.94-2.84 3.59-4.95 6.71-4.95Z"
    />
  </svg>
);

export const AuthScreen: React.FC<AuthScreenProps> = ({
  mode,
  onModeChange,
  onBackToWelcome,
}) => {
  const {
    authLoading,
    signInWithEmail,
    registerWithEmail,
    signInWithGoogle,
    sendPasswordReset,
    clearAuthError,
  } = useAuth();

  // Form fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberSession, setRememberSession] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Feedback states
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [submittingKind, setSubmittingKind] = useState<'primary' | 'google' | null>(null);

  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);

  const switchMode = (next: AuthMode) => {
    setFormError(null);
    setFormSuccess(null);
    clearAuthError();
    onModeChange(next);
  };

  const validateEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!validateEmail(email)) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setFormError('Please enter your password.');
      return;
    }

    setSubmittingKind('primary');
    const result = await signInWithEmail(email, password, rememberSession);
    setSubmittingKind(null);
    if (!result.ok) {
      setFormError(result.error || 'Unable to sign in. Please check your credentials.');
    } else {
      setFormSuccess('Signed in successfully. Opening INSIDEX…');
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (fullName.trim().length < 2) {
      setFormError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!validateEmail(email)) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setFormError('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setFormError('Passwords do not match. Please re-enter them carefully.');
      return;
    }

    setSubmittingKind('primary');
    const result = await registerWithEmail(fullName, email, password);
    setSubmittingKind(null);
    if (!result.ok) {
      setFormError(result.error || 'Unable to create your account.');
    } else {
      setFormSuccess(result.info || 'Account created. Entering INSIDEX…');
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!validateEmail(email)) {
      setFormError('Please enter the email address associated with your account.');
      return;
    }

    setSubmittingKind('primary');
    const result = await sendPasswordReset(email);
    setSubmittingKind(null);
    if (!result.ok) {
      setFormError(result.error || 'Could not send reset email.');
    } else {
      setFormSuccess(
        result.info || 'Password reset link sent. Please check your email inbox.',
      );
    }
  };

  const handleGoogleSignIn = async () => {
    setFormError(null);
    setFormSuccess(null);
    setSubmittingKind('google');
    const result = await signInWithGoogle(rememberSession);
    setSubmittingKind(null);
    if (!result.ok && result.code !== 'auth/popup-closed-by-user') {
      setFormError(result.error || 'Google sign-in failed.');
    } else if (!result.ok) {
      setFormError(result.error || 'Sign-in cancelled.');
    }
  };

  const isBusy = authLoading || submittingKind !== null;

  return (
    <motion.div
      key="auth-shell"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35, ease: EASE }}
      className="relative z-10 min-h-screen flex flex-col px-4 sm:px-8 py-5 sm:py-7 overflow-x-hidden"
    >
      {/* Minimal Header */}
      <header className="w-full max-w-[1280px] mx-auto flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackToWelcome}
          className="inline-flex items-center gap-2 min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-300 hover:text-cyan-300 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-lg"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        <button
          type="button"
          onClick={onBackToWelcome}
          className="inline-flex items-center gap-2.5 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-lg"
        >
          <InsidexLogo size="sm" animate={false} />
          <span className="font-display text-lg font-bold tracking-[0.06em] text-slate-100">
            INSIDEX
          </span>
        </button>
      </header>

      {/* Main Two-Column Responsive Layout */}
      <main className="w-full max-w-[1200px] mx-auto flex-1 grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-12 py-8 sm:py-10">
        {/* Left Futuristic Lab Branding Rail (Desktop) */}
        <motion.div
          initial={{ opacity: 0, x: -24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.65, ease: EASE }}
          className="hidden lg:flex lg:col-span-6 flex-col justify-center pr-6"
        >
          <div className="mb-6">
            <InsidexLogo size="lg" animate />
          </div>
          <p className="text-xs font-semibold tracking-[0.26em] text-cyan-300 uppercase">
            Explore Everything
          </p>
          <h1 className="mt-2 font-display text-5xl font-bold tracking-tight text-white leading-[1.06] text-balance">
            Enter the Research Workbench
          </h1>
          <p className="mt-4 text-base text-slate-300/90 leading-relaxed max-w-md">
            See beyond the surface. Sign in to unlock AI vision object dissection, interactive 3D architecture, 4K exploded CAD diagrams, and saved explorations.
          </p>

          <div className="mt-8 space-y-4 max-w-md border-t border-slate-800/80 pt-6">
            <div className="flex items-start gap-3.5">
              <div className="w-9 h-9 rounded-lg bg-cyan-500/10 border border-cyan-400/25 flex items-center justify-center text-cyan-300 shrink-0 mt-0.5">
                <ScanEye className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-100">AI Vision Component Analysis</h2>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Identify visible parts, infer internal architecture, and explain working principles across skill levels.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5">
              <div className="w-9 h-9 rounded-lg bg-blue-500/10 border border-blue-400/25 flex items-center justify-center text-sky-300 shrink-0 mt-0.5">
                <Box className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-100">Interactive 3D &amp; Assembly Engine</h2>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Inspect labeled 3D structures and step through synchronized assembly and disassembly animations.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5">
              <div className="w-9 h-9 rounded-lg bg-cyan-500/10 border border-cyan-400/25 flex items-center justify-center text-cyan-300 shrink-0 mt-0.5">
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-100">Synced Exploration Library</h2>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Save your analyzed objects, component notes, and learning progress securely to your account.
                </p>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Right Glassmorphism Auth Card with Animated Neon Border */}
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.6, ease: EASE }}
          className="w-full max-w-[460px] mx-auto lg:col-span-6 lg:ml-auto lg:mr-0"
        >
          {/* Neon gradient rim wrapper */}
          <div className="relative p-[1.5px] rounded-2xl insidex-neon-border shadow-[0_24px_80px_rgba(2,132,199,0.22)]">
            <div className="relative rounded-[14.5px] bg-[#080F1E]/88 backdrop-blur-2xl px-6 sm:px-8 py-7 sm:py-8 overflow-hidden">
              {/* Subtle inner top glow */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-24 inset-x-10 h-32 rounded-full bg-cyan-400/18 blur-3xl"
              />

              {/* Segmented Login / Register Mode Switch (hidden during Forgot view) */}
              {mode !== 'forgot' && (
                <div
                  role="tablist"
                  aria-label="Authentication Mode"
                  className="relative grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950/70 border border-slate-800/90 mb-6"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'login'}
                    onClick={() => switchMode('login')}
                    className={`relative z-10 min-h-[40px] rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      mode === 'login' ? 'text-slate-950' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {mode === 'login' && (
                      <motion.span
                        layoutId="auth-tab-indicator"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 -z-10 rounded-lg bg-gradient-to-r from-cyan-300 to-sky-400 shadow-[0_0_18px_rgba(34,211,238,0.35)]"
                      />
                    )}
                    Sign In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'register'}
                    onClick={() => switchMode('register')}
                    className={`relative z-10 min-h-[40px] rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      mode === 'register' ? 'text-slate-950' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {mode === 'register' && (
                      <motion.span
                        layoutId="auth-tab-indicator"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 -z-10 rounded-lg bg-gradient-to-r from-cyan-300 to-sky-400 shadow-[0_0_18px_rgba(34,211,238,0.35)]"
                      />
                    )}
                    Create Account
                  </button>
                </div>
              )}

              {/* Animated View Content */}
              <AnimatePresence mode="wait" initial={false}>
                {mode === 'login' && (
                  <motion.form
                    key="form-login"
                    onSubmit={handleLoginSubmit}
                    noValidate
                    initial={{ opacity: 0, x: -16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 16 }}
                    transition={{ duration: 0.25, ease: EASE }}
                    className="space-y-4"
                  >
                    <div className="mb-5">
                      <h2 className="font-display text-2xl font-bold text-white tracking-tight">
                        Welcome back
                      </h2>
                      <p className="text-sm text-slate-400 mt-1">
                        Sign in to continue exploring with INSIDEX.
                      </p>
                    </div>

                    {/* Alerts */}
                    <AnimatePresence>
                      {formError && (
                        <motion.div
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          role="alert"
                          className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/45 px-3.5 py-2.5 text-xs text-rose-200 leading-relaxed"
                        >
                          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                          <span>{formError}</span>
                        </motion.div>
                      )}
                      {formSuccess && (
                        <motion.div
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          role="status"
                          className="flex items-start gap-2.5 rounded-xl border border-cyan-400/40 bg-cyan-950/45 px-3.5 py-2.5 text-xs text-cyan-100 leading-relaxed"
                        >
                          <CheckCircle2 className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
                          <span>{formSuccess}</span>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Email */}
                    <div className="space-y-1.5">
                      <label htmlFor="login-email" className="block text-xs font-medium text-slate-300">
                        Email address
                      </label>
                      <div className="relative group">
                        <Mail className="w-4 h-4 text-slate-400 group-focus-within:text-cyan-300 transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="login-email"
                          type="email"
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-950/75 border border-slate-700/80 text-sm text-slate-100 placeholder:text-slate-500 transition-all focus:outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/25 focus:shadow-[0_0_20px_rgba(34,211,238,0.18)]"
                        />
                      </div>
                    </div>

                    {/* Password */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="login-password" className="block text-xs font-medium text-slate-300">
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-xs font-medium text-cyan-300 hover:text-cyan-200 transition-colors cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative group">
                        <Lock className="w-4 h-4 text-slate-400 group-focus-within:text-cyan-300 transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="login-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter your password"
                          className="w-full min-h-[46px] pl-10 pr-11 py-2.5 rounded-xl bg-slate-950/75 border border-slate-700/80 text-sm text-slate-100 placeholder:text-slate-500 transition-all focus:outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/25 focus:shadow-[0_0_20px_rgba(34,211,238,0.18)]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-slate-800/70 transition-colors cursor-pointer"
                        >
                          <motion.span
                            key={showPassword ? 'hide' : 'show'}
                            initial={{ scale: 0.75, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ duration: 0.16 }}
                            className="inline-flex"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </motion.span>
                        </button>
                      </div>
                    </div>

                    {/* Remember Session */}
                    <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer select-none pt-0.5">
                      <input
                        type="checkbox"
                        checked={rememberSession}
                        onChange={(e) => setRememberSession(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-600 bg-slate-950 accent-cyan-400 cursor-pointer"
                      />
                      Keep me signed in on this device
                    </label>

                    {/* Submit */}
                    <motion.button
                      type="submit"
                      disabled={isBusy}
                      whileHover={{ scale: isBusy ? 1 : 1.015 }}
                      whileTap={{ scale: isBusy ? 1 : 0.985 }}
                      className="w-full min-h-[48px] mt-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold text-slate-950 bg-gradient-to-r from-cyan-300 via-cyan-400 to-sky-400 hover:from-cyan-200 hover:to-sky-300 shadow-[0_0_24px_rgba(34,211,238,0.28)] hover:shadow-[0_0_32px_rgba(34,211,238,0.45)] disabled:opacity-60 disabled:cursor-not-allowed transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
                    >
                      {submittingKind === 'primary' ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Signing in…
                        </>
                      ) : (
                        <>
                          Login
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </motion.button>

                    {/* Divider */}
                    <div className="relative py-2 flex items-center gap-3 text-[11px] text-slate-500">
                      <span className="flex-1 h-px bg-slate-800" />
                      <span>OR</span>
                      <span className="flex-1 h-px bg-slate-800" />
                    </div>

                    {/* Google Sign-In */}
                    <motion.button
                      type="button"
                      disabled={isBusy}
                      whileHover={{ scale: isBusy ? 1 : 1.015 }}
                      whileTap={{ scale: isBusy ? 1 : 0.985 }}
                      onClick={() => void handleGoogleSignIn()}
                      className="w-full min-h-[46px] inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl text-sm font-medium text-slate-100 bg-slate-900/75 hover:bg-slate-800/90 border border-slate-700/90 hover:border-cyan-400/45 disabled:opacity-60 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                    >
                      {submittingKind === 'google' ? (
                        <Loader2 className="w-4 h-4 animate-spin text-cyan-300" />
                      ) : (
                        <GoogleMark />
                      )}
                      {submittingKind === 'google' ? 'Connecting Google…' : 'Continue with Google'}
                    </motion.button>

                    <p className="text-center text-xs text-slate-400 pt-2">
                      New to INSIDEX?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('register')}
                        className="font-semibold text-cyan-300 hover:text-cyan-200 underline-offset-4 hover:underline cursor-pointer"
                      >
                        Create an account
                      </button>
                    </p>
                  </motion.form>
                )}

                {mode === 'register' && (
                  <motion.form
                    key="form-register"
                    onSubmit={handleRegisterSubmit}
                    noValidate
                    initial={{ opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -16 }}
                    transition={{ duration: 0.25, ease: EASE }}
                    className="space-y-3.5"
                  >
                    <div className="mb-4">
                      <h2 className="font-display text-2xl font-bold text-white tracking-tight">
                        Create your account
                      </h2>
                      <p className="text-sm text-slate-400 mt-1">
                        Start analyzing objects and saving explorations.
                      </p>
                    </div>

                    <AnimatePresence>
                      {formError && (
                        <motion.div
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          role="alert"
                          className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/45 px-3.5 py-2.5 text-xs text-rose-200 leading-relaxed"
                        >
                          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                          <span>{formError}</span>
                        </motion.div>
                      )}
                      {formSuccess && (
                        <motion.div
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          role="status"
                          className="flex items-start gap-2.5 rounded-xl border border-cyan-400/40 bg-cyan-950/45 px-3.5 py-2.5 text-xs text-cyan-100 leading-relaxed"
                        >
                          <CheckCircle2 className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
                          <span>{formSuccess}</span>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Full Name */}
                    <div className="space-y-1">
                      <label htmlFor="register-name" className="block text-xs font-medium text-slate-300">
                        Full name
                      </label>
                      <div className="relative group">
                        <User className="w-4 h-4 text-slate-400 group-focus-within:text-cyan-300 transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="register-name"
                          type="text"
                          autoComplete="name"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Alex Rivera"
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl bg-slate-950/75 border border-slate-700/80 text-sm text-slate-100 placeholder:text-slate-500 transition-all focus:outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/25 focus:shadow-[0_0_20px_rgba(34,211,238,0.18)]"
                        />
                      </div>
                    </div>

                    {/* Email */}
                    <div className="space-y-1">
                      <label htmlFor="register-email" className="block text-xs font-medium text-slate-300">
                        Email address
                      </label>
                      <div className="relative group">
                        <Mail className="w-4 h-4 text-slate-400 group-focus-within:text-cyan-300 transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="register-email"
                          type="email"
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl bg-slate-950/75 border border-slate-700/80 text-sm text-slate-100 placeholder:text-slate-500 transition-all focus:outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/25 focus:shadow-[0_0_20px_rgba(34,211,238,0.18)]"
                        />
                      </div>
                    </div>

                    {/* Password + Strength Meter */}
                    <div className="space-y-1.5">
                      <label htmlFor="register-password" className="block text-xs font-medium text-slate-300">
                        Password
                      </label>
                      <div className="relative group">
                        <Lock className="w-4 h-4 text-slate-400 group-focus-within:text-cyan-300 transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="register-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="At least 6 characters"
                          className="w-full min-h-[44px] pl-10 pr-11 py-2 rounded-xl bg-slate-950/75 border border-slate-700/80 text-sm text-slate-100 placeholder:text-slate-500 transition-all focus:outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/25 focus:shadow-[0_0_20px_rgba(34,211,238,0.18)]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-slate-800/70 transition-colors cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>

                      {password.length > 0 && (
                        <div className="space-y-1 pt-0.5">
                          <div className="grid grid-cols-4 gap-1.5">
                            {[1, 2, 3, 4].map((step) => (
                              <span
                                key={step}
                                className={`h-1 rounded-full transition-colors ${
                                  strength.score >= step ? strength.barClass : 'bg-slate-800'
                                }`}
                              />
                            ))}
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className={`font-medium ${strength.textClass}`}>
                              Password strength: {strength.label}
                            </span>
                            <span className="text-slate-500">
                              {!strength.hasLength
                                ? 'Use 8+ chars'
                                : !strength.hasNumber
                                  ? 'Add a number'
                                  : !strength.hasCase
                                    ? 'Mix upper & lower'
                                    : !strength.hasSymbol
                                      ? 'Add a symbol'
                                      : 'Ready'}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Confirm Password */}
                    <div className="space-y-1">
                      <label htmlFor="register-confirm" className="block text-xs font-medium text-slate-300">
                        Confirm password
                      </label>
                      <div className="relative group">
                        <Lock className="w-4 h-4 text-slate-400 group-focus-within:text-cyan-300 transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="register-confirm"
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className={`w-full min-h-[44px] pl-10 pr-11 py-2 rounded-xl bg-slate-950/75 border text-sm text-slate-100 placeholder:text-slate-500 transition-all focus:outline-none focus:ring-2 ${
                            confirmPassword && confirmPassword !== password
                              ? 'border-rose-500/70 focus:border-rose-400 focus:ring-rose-500/20'
                              : 'border-slate-700/80 focus:border-cyan-400 focus:ring-cyan-400/25 focus:shadow-[0_0_20px_rgba(34,211,238,0.18)]'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-slate-800/70 transition-colors cursor-pointer"
                        >
                          {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {confirmPassword && confirmPassword !== password && (
                        <p className="text-[11px] text-rose-400">Passwords do not match.</p>
                      )}
                    </div>

                    {/* Submit */}
                    <motion.button
                      type="submit"
                      disabled={isBusy}
                      whileHover={{ scale: isBusy ? 1 : 1.015 }}
                      whileTap={{ scale: isBusy ? 1 : 0.985 }}
                      className="w-full min-h-[46px] mt-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-slate-950 bg-gradient-to-r from-cyan-300 via-cyan-400 to-sky-400 hover:from-cyan-200 hover:to-sky-300 shadow-[0_0_24px_rgba(34,211,238,0.28)] hover:shadow-[0_0_32px_rgba(34,211,238,0.45)] disabled:opacity-60 disabled:cursor-not-allowed transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
                    >
                      {submittingKind === 'primary' ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Creating account…
                        </>
                      ) : (
                        <>
                          Create Account
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </motion.button>

                    {/* Divider */}
                    <div className="relative py-1.5 flex items-center gap-3 text-[11px] text-slate-500">
                      <span className="flex-1 h-px bg-slate-800" />
                      <span>OR</span>
                      <span className="flex-1 h-px bg-slate-800" />
                    </div>

                    {/* Google Sign-In */}
                    <motion.button
                      type="button"
                      disabled={isBusy}
                      whileHover={{ scale: isBusy ? 1 : 1.015 }}
                      whileTap={{ scale: isBusy ? 1 : 0.985 }}
                      onClick={() => void handleGoogleSignIn()}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 px-4 py-2 rounded-xl text-sm font-medium text-slate-100 bg-slate-900/75 hover:bg-slate-800/90 border border-slate-700/90 hover:border-cyan-400/45 disabled:opacity-60 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                    >
                      {submittingKind === 'google' ? (
                        <Loader2 className="w-4 h-4 animate-spin text-cyan-300" />
                      ) : (
                        <GoogleMark />
                      )}
                      {submittingKind === 'google' ? 'Connecting Google…' : 'Continue with Google'}
                    </motion.button>

                    <p className="text-center text-xs text-slate-400 pt-1">
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        className="font-semibold text-cyan-300 hover:text-cyan-200 underline-offset-4 hover:underline cursor-pointer"
                      >
                        Sign in
                      </button>
                    </p>
                  </motion.form>
                )}

                {mode === 'forgot' && (
                  <motion.form
                    key="form-forgot"
                    onSubmit={handleForgotSubmit}
                    noValidate
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -12 }}
                    transition={{ duration: 0.25, ease: EASE }}
                    className="space-y-4"
                  >
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Back to Login
                    </button>

                    <div>
                      <h2 className="font-display text-2xl font-bold text-white tracking-tight">
                        Reset your password
                      </h2>
                      <p className="text-sm text-slate-400 mt-1">
                        Enter your account email and we will send you a secure password reset link.
                      </p>
                    </div>

                    <AnimatePresence>
                      {formError && (
                        <motion.div
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          role="alert"
                          className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/45 px-3.5 py-2.5 text-xs text-rose-200 leading-relaxed"
                        >
                          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                          <span>{formError}</span>
                        </motion.div>
                      )}
                      {formSuccess && (
                        <motion.div
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          role="status"
                          className="flex items-start gap-2.5 rounded-xl border border-cyan-400/40 bg-cyan-950/45 px-3.5 py-2.5 text-xs text-cyan-100 leading-relaxed"
                        >
                          <CheckCircle2 className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
                          <span>{formSuccess}</span>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div className="space-y-1.5">
                      <label htmlFor="forgot-email" className="block text-xs font-medium text-slate-300">
                        Account email
                      </label>
                      <div className="relative group">
                        <Mail className="w-4 h-4 text-slate-400 group-focus-within:text-cyan-300 transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="forgot-email"
                          type="email"
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-950/75 border border-slate-700/80 text-sm text-slate-100 placeholder:text-slate-500 transition-all focus:outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/25 focus:shadow-[0_0_20px_rgba(34,211,238,0.18)]"
                        />
                      </div>
                    </div>

                    <motion.button
                      type="submit"
                      disabled={isBusy}
                      whileHover={{ scale: isBusy ? 1 : 1.015 }}
                      whileTap={{ scale: isBusy ? 1 : 0.985 }}
                      className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold text-slate-950 bg-gradient-to-r from-cyan-300 via-cyan-400 to-sky-400 hover:from-cyan-200 hover:to-sky-300 shadow-[0_0_24px_rgba(34,211,238,0.28)] disabled:opacity-60 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
                    >
                      {submittingKind === 'primary' ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Sending link…
                        </>
                      ) : (
                        'Send Reset Link'
                      )}
                    </motion.button>
                  </motion.form>
                )}
              </AnimatePresence>
            </div>
          </div>
        </motion.div>
      </main>
    </motion.div>
  );
};
